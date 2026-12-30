import { describe, expect, it } from 'vitest';
import { createTranslate } from '../../src/i18n';
import { doorArea } from '../../src/plan/area';
import { addDoor, addItem, addShape, addText, setCorner, setPart, settle, swapKind, type Drawn, type PlanPart, type SpotsOf } from '../../src/plan/draw';
import { boxAround } from '../../src/plan/geometry';
import { planBytes } from '../../src/plan/size';
import { startFrom, STARTERS } from '../../src/plan/starters';
import { ITEM_KINDS, PLAN_LIMITS, type PlanDoor, type PlanFloor, type PlanItem, type PlanOutline, type PlanPoint, type PlanRoom, type PlanShape, type PlanSpot, type PlanView } from '../../src/plan/types';
import { planOf, spotsOf } from '../../src/storage/layout-normalize';
import { sensorTile } from '../helpers/layout';
import { aFloor, aPlan, aSpot, biggestPlan } from '../helpers/plans';

/** Nothing in it can be changed. */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }
  return value;
}
const NONE: SpotsOf = {};
const room = (id: string, shape: PlanOutline, partial: Partial<PlanRoom> = {}): PlanRoom => ({ id, name: id, shape, ...partial });
const shape = (id: string, outline: PlanOutline, line: PlanShape['line'] = 'wall'): PlanShape => ({ id, shape: outline, line });
const door = (id: string, x1: number, y1: number, x2: number, y2: number, partial: Partial<PlanDoor> = {}): PlanDoor => ({ id, kind: 'door', x1, y1, x2, y2, hinge: 'start', side: 1, ...partial });
const item = (id: string, x: number, y: number, w: number, h: number, partial: Partial<PlanItem> = {}): PlanItem => ({ id, kind: 'table', x, y, w, h, turn: 0, ...partial });
const plan = (floor: Partial<PlanFloor> = {}): PlanView => frozen({ floors: [aFloor('f-in', floor), aFloor('f-up', { name: 'Boven' })] });

/** The plan it gives; the test fails when it gives none. */
function viewOf(drawn: Drawn): PlanView {
  if (!drawn.ok) throw new Error(`refused: ${drawn.no}`);
  return drawn.view;
}
const partOf = (drawn: Drawn): PlanPart | undefined => (drawn.ok ? drawn.part : undefined);
const floorOf = (drawn: Drawn, index = 0): PlanFloor => viewOf(drawn).floors[index]!;
const refused = (no: string) => ({ ok: false, no });

const HALL: PlanOutline = { x: 100, y: 100, w: 400, h: 200 };
const CORNERS: PlanPoint[] = [[100, 100], [500, 100], [500, 300], [100, 300]];
const TRIANGLE: PlanPoint[] = [[100, 100], [300, 100], [200, 300]];

describe('something new on a floor', () => {
  it('is chosen, and has an id that is nowhere else in the plan', () => {
    // each of these is taken, on whichever floor and by whatever it is
    const taken = frozen<PlanView>({
      floors: [aFloor('shape-1', { texts: [{ id: 'item-2', x: 0, y: 0, text: 'a' }] }), aFloor('door-1', { rooms: [room('shape-2', HALL)], shapes: [shape('item-1', HALL)], items: [item('text-1', 0, 0, 20, 20)], doors: [door('shape-3', 100, 100, 200, 100)] })],
    });
    const made = [
      addShape(taken, 'door-1', TRIANGLE, 'thin', NONE), addDoor(taken, 'door-1', [300, 100], 'door', NONE), addDoor(taken, 'door-1', [300, 100], 'window', NONE),
      addItem(taken, 'door-1', 'bed', [500, 200], NONE), addText(taken, 'door-1', [500, 200], 'Kelderluik', NONE),
    ];
    expect(made.map((one) => partOf(one)?.kind)).toEqual(['shape', 'door', 'door', 'item', 'text']);
    for (const one of made) {
      const ids = viewOf(one).floors.flatMap(({ id, rooms, shapes, items, doors, texts }) => [id, ...[...rooms, ...shapes, ...items, ...doors, ...texts].map((part) => part.id)]);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toContain(partOf(one)!.id);
      // so it is still the one that was chosen after it was stored
      expect(planOf(viewOf(one))).toEqual(viewOf(one));
      expect(viewOf(one).floors[0]).toBe(taken.floors[0]);
    }
  });

  it('is a shape with its corners and its line', () => {
    const drawn = addShape(plan(), 'f-in', TRIANGLE, 'dash', NONE);
    expect(floorOf(drawn).shapes).toEqual([{ id: partOf(drawn)!.id, shape: { points: TRIANGLE }, line: 'dash' }]);
    // no further than the edge, in whole units
    expect(floorOf(addShape(plan(), 'f-in', [[-20, 10.4], [1200, 10], [500, 900]], 'thin', NONE)).shapes[0]!.shape).toEqual({ points: [[0, 10], [1000, 10], [500, 400]] });
  });

  it('is no shape without anything within it, or with more corners than there can be', () => {
    for (const points of [[], TRIANGLE.slice(0, 2), [[0, 0], [100, 100], [300, 300]], [[5, 5], [5, 5], [5, 5]], [[100, -10], [200, -20], [300, -30]]] as PlanPoint[][]) {
      expect([points, addShape(plan(), 'f-in', points, 'thin', NONE)]).toEqual([points, refused('small')]);
    }
    const many = (count: number) => Array.from({ length: count }, (_, i): PlanPoint => [i * 10, i % 2 === 0 ? 0 : 100]);
    expect(addShape(plan(), 'f-in', many(PLAN_LIMITS.corners + 1), 'thin', NONE)).toEqual(refused('corners'));
    expect(floorOf(addShape(plan(), 'f-in', many(PLAN_LIMITS.corners), 'thin', NONE)).shapes).toHaveLength(1);
  });

  it('is a door in the wall that is closest', () => {
    const drawn = addDoor(plan({ rooms: [room('hall', HALL)] }), 'f-in', [300, 110], 'door', NONE);
    expect(floorOf(drawn).doors).toEqual([{ id: partOf(drawn)!.id, kind: 'door', x1: 255, y1: 100, x2: 345, y2: 100, hinge: 'start', side: 1 }]);
    expect(floorOf(addDoor(plan({ shapes: [shape('outside', HALL)] }), 'f-in', [500, 200], 'window', NONE)).doors[0]).toMatchObject({ kind: 'window', x1: 500, y1: 155, x2: 500, y2: 245 });
  });

  it('is a door that opens into the room, whichever way round its corners were put down', () => {
    // 1 is the right of whoever goes from its first end to its second
    const opens = (points: PlanPoint[], at: PlanPoint) => floorOf(addDoor(plan({ rooms: [room('hall', { points })] }), 'f-in', at, 'door', NONE)).doors[0];
    expect(opens(CORNERS, [300, 300])).toMatchObject({ x1: 345, x2: 255, side: 1 });
    expect(opens([...CORNERS].reverse(), [300, 300])).toMatchObject({ x1: 255, x2: 345, side: -1 });
  });

  it('is no door without a wall near there, or in one that is too short', () => {
    const view = plan({ rooms: [room('hall', HALL), room('nook', { x: 700, y: 100, w: 20, h: 20 })], shapes: [shape('mat', { x: 700, y: 250, w: 200, h: 100 }, 'thin')] });
    expect(addDoor(view, 'f-in', [300, 200], 'door', NONE)).toEqual(refused('wall'));
    expect(addDoor(view, 'f-in', [800, 250], 'door', NONE)).toEqual(refused('wall'));
    expect(addDoor(view, 'f-in', [710, 100], 'door', NONE)).toEqual(refused('wall-short'));
    // how near is for whoever knows how large a unit is on the screen
    expect(addDoor(view, 'f-in', [300, 200], 'door', NONE, 100)).toMatchObject({ ok: true });
    expect(addDoor(view, 'f-in', [300, 110], 'door', NONE, 5)).toEqual(refused('wall'));
  });

  it('is furniture with its middle there, wholly on the floor', () => {
    const drawn = addItem(plan({ items: [item('one', 0, 0, 160, 90)] }), 'f-in', 'bed', [500, 200], NONE);
    expect(floorOf(drawn).items[1]).toEqual({ id: partOf(drawn)!.id, kind: 'bed', x: 420, y: 100, w: 160, h: 200, turn: 0 });
    expect(floorOf(addItem(plan({ items: [item('one', 0, 0, 160, 90)] }), 'f-in', 'bed', [990, 5], NONE)).items[1]).toMatchObject({ x: 840, y: 0, w: 160, h: 200 });
  });

  it('is a text of so many letters, without what is around it', () => {
    const drawn = addText(plan(), 'f-in', [1200, 20.6], '  Kelderluik ', NONE);
    expect(floorOf(drawn).texts).toEqual([{ id: partOf(drawn)!.id, x: 1000, y: 21, text: 'Kelderluik' }]);
    expect([...floorOf(addText(plan(), 'f-in', [0, 0], '🚪'.repeat(80), NONE)).texts[0]!.text]).toHaveLength(PLAN_LIMITS.text);
    // nothing to read is nothing to put down
    const view = plan();
    expect(addText(view, 'f-in', [0, 0], '  ', NONE)).toEqual({ ok: true, view });
  });

  it('is not put on a floor that is not there', () => {
    const view = plan({ rooms: [room('hall', HALL)] });
    for (const drawn of [addShape(view, 'f-9', TRIANGLE, 'thin', NONE), addDoor(view, 'f-9', [300, 100], 'door', NONE), addItem(view, 'f-9', 'bed', [0, 0], NONE), addText(view, 'f-9', [0, 0], 'a', NONE)]) expect(drawn).toEqual(refused('gone'));
  });
});

describe('how much there can be', () => {
  const texts = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `x-${i}`, x: i, y: 0, text: 'a' }));
  const almost = plan({ rooms: [room('hall', HALL)], shapes: [shape('s', HALL)], items: [item('i', 0, 0, 20, 20)], doors: [door('o', 200, 100, 260, 100)], texts: texts(PLAN_LIMITS.parts - 4) });
  const adding = [
    (view: PlanView, floor: string) => addShape(view, floor, TRIANGLE, 'thin', NONE), (view: PlanView, floor: string) => addItem(view, floor, 'chair', [500, 200], NONE),
    (view: PlanView, floor: string) => addText(view, floor, [0, 0], 'b', NONE), (view: PlanView, floor: string) => addDoor(view, floor, [400, 100], 'window', NONE),
  ];

  it('is a number of shapes, furniture, doors and texts together, for each floor', () => {
    for (const add of adding) {
      const last = add(almost, 'f-in');
      expect(last).toMatchObject({ ok: true });
      for (const again of adding) expect(again(viewOf(last), 'f-in')).toEqual(refused('count'));
      expect(addText(viewOf(last), 'f-up', [0, 0], 'b', NONE)).toMatchObject({ ok: true });
    }
  });

  it('is a number of rooms of their own', () => {
    const rooms = Array.from({ length: PLAN_LIMITS.rooms - 1 }, (_, i) => room(`r-${i}`, HALL));
    const view = plan({ rooms, shapes: [shape('s-1', HALL), shape('s-2', HALL)], texts: texts(PLAN_LIMITS.parts - 2) });
    const last = swapKind(view, 'f-in', { kind: 'shape', id: 's-1' }, 'Kamer 40', NONE);
    expect(last).toMatchObject({ ok: true });
    expect(swapKind(viewOf(last), 'f-in', { kind: 'shape', id: 's-2' }, 'Kamer 41', NONE)).toEqual(refused('rooms'));
    // and the other way round there has to be room among the shapes
    expect(swapKind(view, 'f-in', { kind: 'room', id: 'r-0' }, '', NONE)).toEqual(refused('count'));
  });

  describe('is a size to store', () => {
    const { floors } = biggestPlan();
    const view = frozen<PlanView>({ floors: floors.map((floor, i) => (i === floors.length - 1 ? { ...floor, shapes: [] } : floor)) });
    /** Places that fill it up to so many bytes in all. */
    const filled = (bytes: number, others: SpotsOf = {}): SpotsOf => {
      const spots = (letters: number): SpotsOf => ({ ...others, 't-1': [aSpot({ floor: 'f-0', label: { text: 'a'.repeat(letters) } })] });
      return frozen(spots(bytes - planBytes(view, Object.values(spots(0)))));
    };
    const full = filled(PLAN_LIMITS.bytes);

    it('with the places of the tiles in it', () => {
      expect(planBytes(view, Object.values(full))).toBe(PLAN_LIMITS.bytes);
      expect(addText(view, 'f-1', [0, 0], 'b', NONE)).toMatchObject({ ok: true });
      expect(addText(view, 'f-1', [0, 0], 'b', full)).toEqual(refused('full'));
      expect(addItem(view, 'f-1', 'bed', [0, 0], full)).toEqual(refused('full'));
      expect(setPart(view, 'f-1', { kind: 'room', id: 'r-1-1' }, { name: 'A longer name' }, full)).toEqual(refused('full'));
      expect(setCorner(view, 'f-1', { kind: 'room', id: 'r-1-1' }, 0, 'add', full)).toEqual(refused('full'));
    });

    it('and what becomes less is always possible, also when it was too large already', () => {
      for (const spots of [full, filled(PLAN_LIMITS.bytes + 500)]) {
        expect(setPart(view, 'f-1', { kind: 'room', id: 'r-1-1' }, { name: 'K' }, spots)).toMatchObject({ ok: true });
        // of the same size
        expect(setPart(view, 'f-1', { kind: 'room', id: 'r-1-1' }, { name: 'Kamer 9' }, spots)).toMatchObject({ ok: true });
        expect(setCorner(view, 'f-0', { kind: 'shape', id: 's-0' }, 3, 'remove', spots)).toMatchObject({ ok: true });
        expect(setPart(view, 'f-0', { kind: 'text', id: 'x-1' }, { text: '' }, spots)).toMatchObject({ ok: true });
      }
    });

    it('counts what goes along with it', () => {
      const corner = (spots: SpotsOf) => setCorner(view, 'f-1', { kind: 'room', id: 'r-1-1' }, 0, 'add', spots);
      const grows = planBytes(viewOf(corner(NONE)), []) - planBytes(view, []);
      const area = (outline: PlanOutline): SpotsOf => filled(PLAN_LIMITS.bytes - grows, { 't-2': [aSpot({ floor: 'f-1', look: 'area', area: outline })] });
      expect(corner(area({ x: 100, y: 0, w: 100, h: 90 }))).toMatchObject({ ok: true });
      // the area that is this very room gets its corners as well
      expect(corner(area({ x: 100, y: 0, w: 100, h: 100 }))).toEqual(refused('full'));
    });
  });
});

describe('something changed', () => {
  const view = frozen(aPlan());
  const [r1, s1, bed, stairs, o1, o2, x1] = [
    { kind: 'room', id: 'r-1' }, { kind: 'shape', id: 's-1' }, { kind: 'item', id: 'i-1' }, { kind: 'item', id: 'i-2' }, { kind: 'door', id: 'o-1' }, { kind: 'door', id: 'o-2' }, { kind: 'text', id: 'x-1' },
  ] as const;

  it('is that field and nothing else', () => {
    const drawn = setPart(view, 'f-in', r1, { name: ' Schuur ' }, NONE);
    expect(viewOf(drawn)).toEqual({ ...view, floors: [{ ...view.floors[0]!, rooms: view.floors[0]!.rooms.map((one) => (one.id === 'r-1' ? { ...one, name: 'Schuur' } : one)) }, view.floors[1]!] });
    expect(viewOf(drawn).floors[1]).toBe(view.floors[1]);
    expect(partOf(drawn)).toEqual(r1);
    expect(floorOf(setPart(view, 'f-in', s1, { line: 'thin', fill: null }, NONE)).shapes[0]).toEqual({ id: 's-1', shape: { x: 0, y: 0, w: 1000, h: 400, round: 40 }, line: 'thin' });
    expect(floorOf(setPart(view, 'f-in', o2, { kind: 'door', hinge: 'start', side: -1 }, NONE)).doors[1]).toEqual({ id: 'o-2', kind: 'door', x1: 500, y1: 0, x2: 600, y2: 0, hinge: 'start', side: -1 });
    expect(floorOf(setPart(view, 'f-in', x1, { text: 'Accu', size: 'large' }, NONE)).texts).toEqual([{ id: 'x-1', x: 640, y: 380, text: 'Accu', size: 'large' }]);
  });

  it('loses the field that is null', () => {
    expect(floorOf(setPart(view, 'f-in', r1, { zone: null, tap: null, floorTap: null }, NONE)).rooms[0]).toEqual({ id: 'r-1', name: 'Garage', shape: { x: 0, y: 0, w: 300, h: 400 } });
    expect(Object.keys(floorOf(setPart(view, 'f-in', o1, { contact: null }, NONE)).doors[0]!)).not.toContain('contact');
    expect(Object.keys(floorOf(setPart(view, 'f-in', x1, { size: null }, NONE)).texts[0]!)).not.toContain('size');
    expect(Object.keys(floorOf(setPart(view, 'f-in', stairs, { to: null }, NONE)).items[1]!)).not.toContain('to');
  });

  it('is the same plan when there is nothing else about it', () => {
    const same = [
      setPart(view, 'f-in', r1, {}, NONE), setPart(view, 'f-in', r1, { name: 'Garage ', zone: 'z-1', tap: { do: 'popup', boardId: 'd-2', sectionId: 'own:c' }, floorTap: true }, NONE),
      setPart(view, 'f-in', { kind: 'room', id: 'r-2' }, { zone: null }, NONE), setPart(view, 'f-in', o1, { contact: { deviceId: 'contact', capabilityId: 'alarm_contact' }, slide: 0 }, NONE),
      setPart(view, 'f-in', bed, { x: 20, y: 20.2, w: 140, h: 190 }, NONE), setPart(view, 'f-in', x1, { x: 640 }, NONE),
      setCorner(view, 'f-in', bed, 0, [20, 20], NONE), setCorner(view, 'f-in', { kind: 'shape', id: 's-2' }, 1, [50, 10], NONE), setCorner(view, 'f-in', r1, 2, [300, 400], NONE),
    ];
    for (const drawn of same) expect(viewOf(drawn)).toBe(view);
  });

  it('is said to be gone when it is not there', () => {
    const gone = [
      setPart(view, 'f-in', { kind: 'room', id: 'r-9' }, { name: 'a' }, NONE), setPart(view, 'f-9', r1, { name: 'a' }, NONE), setPart(view, 'f-up', r1, { name: 'a' }, NONE),
      // that id is of something else
      setPart(view, 'f-in', { kind: 'shape', id: 'r-1' }, { line: 'thin' }, NONE),
      setCorner(view, 'f-in', { kind: 'text', id: 'x-9' }, 0, 'add', NONE), setCorner(view, 'f-in', { kind: 'shape', id: 's-9' }, 0, 'add', NONE), setCorner(view, 'f-in', { kind: 'shape', id: 's-2' }, 4, 'remove', NONE), setCorner(view, 'f-in', r1, 4, [0, 0], NONE), setCorner(view, 'f-in', bed, 4, [0, 0], NONE),
      swapKind(view, 'f-in', { kind: 'shape', id: 's-9' }, 'a', NONE), swapKind(view, 'f-9', r1, 'a', NONE),
    ];
    for (const drawn of gone) expect(drawn).toEqual(refused('gone'));
  });

  describe('of furniture', () => {
    it('is its place and size, on the floor and never too small to take hold of', () => {
      const set = (change: Parameters<typeof setPart<'item'>>[3], part: { kind: 'item'; id: string } = bed) => floorOf(setPart(view, 'f-in', part, change, NONE)).items.find(({ id }) => id === part.id);
      expect(set({ x: 100.4, y: 30 })).toMatchObject({ x: 100, y: 30, w: 140, h: 190, turn: 90 });
      expect(set({ x: 2000, y: -5 })).toMatchObject({ x: 860, y: 0, w: 140, h: 190 });
      // as large as was asked: it moves in from the edge
      expect(set({ x: 900, w: 300 })).toMatchObject({ x: 700, w: 300 });
      expect(set({ w: 5, h: 5000 })).toMatchObject({ x: 20, y: 0, w: 20, h: 400 });
      // what was drawn smaller only becomes larger when its size is changed
      const peg = plan({ items: [item('peg', 995, 0, 5, 5)] });
      const of = (change: Parameters<typeof setPart<'item'>>[3]) => floorOf(setPart(peg, 'f-in', { kind: 'item', id: 'peg' }, change, NONE)).items[0];
      expect([of({ y: 10 }), of({ w: 6 })]).toEqual([item('peg', 995, 10, 5, 5), item('peg', 980, 0, 20, 5)]);
      // a field that is still empty is no number
      expect(set({ x: NaN, w: NaN })).toEqual(view.floors[0]!.items[0]);
    });

    it('is a quarter turn to the right, with all of it on the floor', () => {
      const turned = setPart(view, 'f-in', bed, { quarter: true }, NONE);
      expect(floorOf(turned).items[0]).toEqual({ id: 'i-1', kind: 'bed', x: 0, y: 45, w: 190, h: 140, turn: 180 });
      // longer than the floor is wide: it is as long as fits
      const counter = plan({ items: [item('i', 200, 380, 600, 20)] });
      expect(floorOf(setPart(counter, 'f-in', { kind: 'item', id: 'i' }, { quarter: true }, NONE)).items[0]).toEqual({ id: 'i', kind: 'table', x: 490, y: 0, w: 20, h: 400, turn: 90 });
    });

    it('leads to another floor only when it is a staircase, and only to one that is there', () => {
      const to = (part: { kind: 'item'; id: string }, floor: string) => floorOf(setPart(plan({ items: [item('t', 0, 0, 90, 90), item('s', 0, 0, 90, 90, { kind: 'stairs' })] }), 'f-in', part, { to: floor }, NONE)).items.find(({ id }) => id === part.id)!.to;
      expect(['f-up', 'f-in', 'f-9'].map((floor) => to({ kind: 'item', id: 's' }, floor))).toEqual(['f-up', undefined, undefined]);
      expect(to({ kind: 'item', id: 't' }, 'f-up')).toBeUndefined();
    });
  });

  describe('of a door', () => {
    const hall = plan({ rooms: [room('hall', HALL)], doors: [door('o', 200, 100, 260, 100), door('away', 700, 50, 760, 50)] });
    const set = (change: Parameters<typeof setPart<'door'>>[3], id = 'o', view = hall) => setPart(view, 'f-in', { kind: 'door', id }, change, NONE);
    const at = (drawn: Drawn, index = 0) => { const { x1, y1, x2, y2 } = floorOf(drawn).doors[index]!; return [x1, y1, x2, y2]; };

    it('goes along its wall and never out of it', () => {
      expect(at(set({ slide: 30 }))).toEqual([230, 100, 290, 100]);
      expect(at(set({ slide: -500 }))).toEqual([100, 100, 160, 100]);
      // dragged: as near to the finger as the wall lets it
      expect(at(set({ at: [350, 260] }))).toEqual([320, 100, 380, 100]);
      expect(at(set({ at: [900, 0] }))).toEqual([440, 100, 500, 100]);
      expect(at(set({ width: 100 }))).toEqual([180, 100, 280, 100]);
      expect(at(set({ width: 100, slide: 30 }))).toEqual([210, 100, 310, 100]);
      expect(at(set({ width: 1 }))).toEqual([215, 100, 245, 100]);
      expect(at(set({ width: NaN, slide: NaN }))).toEqual([200, 100, 260, 100]);
    });

    it('is the same plan when it is as wide as it was, also just beside the line of its wall', () => {
      const beside = plan({ rooms: [room('hall', HALL)], doors: [door('o', 200, 101, 260, 101)] });
      expect(viewOf(set({ width: 60 }, 'o', beside))).toBe(beside);
      expect(at(set({ width: 80 }, 'o', beside))).toEqual([190, 100, 270, 100]);
    });

    it('that is in no wall says so, and goes into the one it is brought to', () => {
      expect([set({ slide: 30 }, 'away'), set({ width: 100 }, 'away'), set({ at: [700, 200] }, 'away')]).toEqual([refused('wall'), refused('wall'), refused('wall')]);
      expect(at(set({ at: [300, 290] }, 'away'), 1)).toEqual([330, 300, 270, 300]);
      expect(at(set({ at: [300, 290], width: 100 }, 'away'), 1)).toEqual([350, 300, 250, 300]);
      expect(floorOf(set({ hinge: 'end' }, 'away')).doors[1]).toMatchObject({ hinge: 'end', x1: 700 });
    });

    it('leads to another floor that is there; a window leads nowhere', () => {
      const to = (change: Parameters<typeof setPart<'door'>>[3], partial: Partial<PlanDoor> = {}) => floorOf(set(change, 'o', plan({ doors: [door('o', 200, 100, 260, 100, partial)] }))).doors[0]!.to;
      expect(['f-up', 'f-in', 'f-9'].map((floor) => to({ to: floor }))).toEqual(['f-up', undefined, undefined]);
      expect(to({ kind: 'window' }, { to: 'f-up' })).toBeUndefined();
      expect(to({ to: 'f-up' }, { kind: 'window' })).toBeUndefined();
      expect(to({ side: -1 }, { to: 'f-up' })).toBe('f-up');
    });
  });

  it('of a text is its place, and one without anything left to read goes', () => {
    expect(floorOf(setPart(view, 'f-in', x1, { x: -4, y: 900 }, NONE)).texts[0]).toMatchObject({ x: 0, y: 400 });
    const emptied = setPart(view, 'f-in', x1, { text: ' ' }, NONE);
    expect(floorOf(emptied).texts).toEqual([]);
    expect(partOf(emptied)).toBeUndefined();
  });
});

describe('a corner', () => {
  const view = plan({
    rooms: [room('hall', { ...HALL, round: 60 } as PlanOutline)], shapes: [shape('nook', { points: [...CORNERS, [50, 200]] }), shape('tent', { points: TRIANGLE }), shape('sign', { x: 960, y: 0, w: 8, h: 8 })],
    items: [item('desk', 600, 100, 100, 60), item('peg', 995, 395, 5, 5)], doors: [door('o', 200, 100, 260, 100)], texts: [{ id: 'x', x: 0, y: 0, text: 'a' }],
  });
  const [hall, nook, tent, desk] = [{ kind: 'room', id: 'hall' }, { kind: 'shape', id: 'nook' }, { kind: 'shape', id: 'tent' }, { kind: 'item', id: 'desk' }] as const;
  const shaped = (drawn: Drawn, index = 0) => floorOf(drawn).shapes[index]!.shape;

  it('of a shape goes where it is put, on the floor', () => {
    expect(shaped(setCorner(view, 'f-in', nook, 4, [-30, 150.6], NONE))).toEqual({ points: [...CORNERS, [0, 151]] });
  });

  it('of a rectangle takes both sides along: it stays a rectangle, no more rounded off than it has room for', () => {
    expect(floorOf(setCorner(view, 'f-in', hall, 0, [150, 50], NONE)).rooms[0]!.shape).toEqual({ x: 150, y: 50, w: 350, h: 250, round: 60 });
    expect(floorOf(setCorner(view, 'f-in', hall, 2, [900, 160], NONE)).rooms[0]!.shape).toEqual({ x: 100, y: 100, w: 800, h: 60, round: 30 });
    // the one across from it stays, and it cannot be pulled past that
    expect(floorOf(setCorner(view, 'f-in', hall, 1, [0, 390], NONE)).rooms[0]!.shape).toEqual({ x: 100, y: 280, w: 20, h: 20, round: 10 });
    expect(shaped(setCorner(view, 'f-in', { kind: 'shape', id: 'sign' }, 0, [965, 0], NONE), 2)).toEqual({ x: 948, y: 0, w: 20, h: 20 });
  });

  it('of furniture does the same, and stays on the floor', () => {
    expect(floorOf(setCorner(view, 'f-in', desk, 2, [1200, 300], NONE)).items[0]).toEqual({ id: 'desk', kind: 'table', x: 600, y: 100, w: 400, h: 200, turn: 0 });
    expect(floorOf(setCorner(view, 'f-in', { kind: 'item', id: 'peg' }, 2, [1000, 400], NONE)).items[1]).toMatchObject({ x: 980, y: 380, w: 20, h: 20 });
  });

  it('more comes in the middle of the side after the one that was chosen', () => {
    expect(shaped(setCorner(view, 'f-in', nook, 1, 'add', NONE))).toEqual({ points: [[100, 100], [500, 100], [500, 200], [500, 300], [100, 300], [50, 200]] });
    // after the last one comes the first
    expect(shaped(setCorner(view, 'f-in', nook, 4, 'add', NONE))).toEqual({ points: [...CORNERS, [50, 200], [75, 150]] });
    // a rectangle is one of so many corners from then on
    expect(floorOf(setCorner(view, 'f-in', hall, 0, 'add', NONE)).rooms[0]).toEqual({ id: 'hall', name: 'hall', shape: { points: [[100, 100], [300, 100], [500, 100], [500, 300], [100, 300]] } });
  });

  it('less is one that goes, down to three that have something within them', () => {
    expect(shaped(setCorner(view, 'f-in', nook, 4, 'remove', NONE))).toEqual({ points: CORNERS });
    expect(floorOf(setCorner(view, 'f-in', hall, 3, 'remove', NONE)).rooms[0]!.shape).toEqual({ points: CORNERS.slice(0, 3) });
    expect(setCorner(view, 'f-in', tent, 0, 'remove', NONE)).toEqual(refused('small'));
    const kite = plan({ shapes: [shape('kite', { points: [[0, 0], [100, 0], [200, 0], [100, 50]] })] });
    expect(setCorner(kite, 'f-in', { kind: 'shape', id: 'kite' }, 3, 'remove', NONE)).toEqual(refused('small'));
    expect(setCorner(view, 'f-in', tent, 2, [200, 100], NONE)).toEqual(refused('small'));
  });

  it('more than there can be is refused', () => {
    const points = Array.from({ length: PLAN_LIMITS.corners }, (_, i): PlanPoint => [i * 10, i % 2 === 0 ? 0 : 100]);
    const most = plan({ shapes: [shape('comb', { points })] });
    expect(setCorner(most, 'f-in', { kind: 'shape', id: 'comb' }, 0, 'add', NONE)).toEqual(refused('corners'));
    expect(setCorner(most, 'f-in', { kind: 'shape', id: 'comb' }, 0, [5, 5], NONE)).toMatchObject({ ok: true });
  });

  it('is nothing that furniture, a door or a text gets or loses', () => {
    for (const part of [desk, { kind: 'door', id: 'o' }, { kind: 'text', id: 'x' }] as const) for (const how of ['add', 'remove'] as const) expect(viewOf(setCorner(view, 'f-in', part, 0, how, NONE))).toBe(view);
    for (const part of [{ kind: 'door', id: 'o' }, { kind: 'text', id: 'x' }] as const) expect(viewOf(setCorner(view, 'f-in', part, 0, [500, 200], NONE))).toBe(view);
  });
});

describe('a shape that becomes a room, and a room that becomes a shape', () => {
  const NOOK: PlanOutline = { x: 100, y: 100, w: 400, h: 200, round: 40 };

  it('keep their outline, and stay the one that was chosen', () => {
    const view = plan({ shapes: [{ ...shape('s', NOOK, 'thin'), fill: true }, shape('other', HALL)] });
    const made = swapKind(view, 'f-in', { kind: 'shape', id: 's' }, ' Kamer 3 ', NONE);
    expect(floorOf(made)).toMatchObject({ rooms: [{ id: partOf(made)!.id, name: 'Kamer 3', shape: NOOK }], shapes: [{ id: 'other' }] });
    expect(floorOf(made).rooms[0]).toEqual({ id: partOf(made)!.id, name: 'Kamer 3', shape: NOOK });
    expect(partOf(made)!.kind).toBe('room');
    const back = swapKind(viewOf(made), 'f-in', partOf(made)!, '', NONE);
    expect(floorOf(back).rooms).toEqual([]);
    // it looks as the room did: with walls, and a floor
    expect(floorOf(back).shapes[1]).toEqual({ id: partOf(back)!.id, shape: NOOK, line: 'wall', fill: true });
    expect(partOf(back)!.kind).toBe('shape');
  });

  it('are outside when their line is dashed, and a shape has nothing of what only a room can have', () => {
    const awning = swapKind(plan({ shapes: [shape('s', HALL, 'dash')] }), 'f-in', { kind: 'shape', id: 's' }, 'Luifel', NONE);
    expect(floorOf(awning).rooms[0]).toMatchObject({ dash: true });
    const back = swapKind(plan({ rooms: [room('r', HALL, { dash: true, zone: 'z-1', tap: { do: 'room' }, floorTap: true })] }), 'f-in', { kind: 'room', id: 'r' }, '', NONE);
    expect(floorOf(back).shapes[0]).toEqual({ id: partOf(back)!.id, shape: HALL, line: 'dash' });
  });

  it('leave their doors where they are', () => {
    const view = plan({ rooms: [room('hall', HALL)], doors: [door('o', 200, 100, 260, 100)] });
    const back = swapKind(view, 'f-in', { kind: 'room', id: 'hall' }, '', NONE);
    expect(settle(view, viewOf(back), NONE).view).toBe(viewOf(back));
    // and it still goes along its wall
    expect(floorOf(setPart(viewOf(back), 'f-in', { kind: 'door', id: 'o' }, { slide: 10 }, NONE)).doors[0]!.x1).toBe(210);
  });

  it('cannot be furniture, a door or a text', () => {
    expect(swapKind(plan({ items: [item('i', 0, 0, 20, 20)] }), 'f-in', { kind: 'item', id: 'i' }, 'a', NONE)).toEqual(refused('gone'));
  });
});

describe('what goes along with a change', () => {
  const ROOM: PlanOutline = { x: 100, y: 100, w: 200, h: 200 };
  const NEXT: PlanOutline = { x: 500, y: 100, w: 200, h: 200 };
  const window = door('o-window', 100, 150, 100, 250, { kind: 'window' });
  const before = plan({ rooms: [room('hall', ROOM), room('next', NEXT)], shapes: [shape('rug', { points: TRIANGLE }, 'thin')], doors: [door('o', 150, 100, 210, 100), window, door('o-next', 550, 100, 610, 100)] });
  const on = (area: PlanOutline, partial: Partial<PlanSpot> = {}): PlanSpot => aSpot({ look: 'area', area, ...partial });
  const spots: SpotsOf = frozen({
    't-hall': [on(ROOM)], 't-corners': [aSpot(), on({ points: [[300, 300], [100, 300], [100, 100], [300, 100]] }, { label: { text: '{state}' } })], 't-next': [on(NEXT)], 't-own': [on({ x: 100, y: 100, w: 200, h: 199 })],
    't-window': [on(doorArea(window, before.floors[0]!))], 't-rug': [on({ points: TRIANGLE })], 't-up': [on(ROOM, { floor: 'f-up' })], 't-plain': [aSpot()],
  });
  /** The first floor with this room, moved. */
  const moved = (id: string, shape: PlanOutline): PlanView => ({ ...before, floors: before.floors.map((floor, i) => (i === 0 ? { ...floor, rooms: floor.rooms.map((one) => (one.id === id ? { ...one, shape } : one)) } : floor)) });

  it('is, with a room that is moved, its doors and every area that was that very outline', () => {
    const { view, at } = settle(before, moved('hall', { x: 120, y: 160, w: 200, h: 200 }), spots);
    const [first] = view.floors;
    expect(first!.doors).toEqual([{ ...before.floors[0]!.doors[0]!, x1: 170, y1: 160, x2: 230, y2: 160 }, { ...window, x1: 120, y1: 210, x2: 120, y2: 310 }, before.floors[0]!.doors[2]]);
    expect(at).toEqual({
      't-hall': [on({ x: 120, y: 160, w: 200, h: 200 })], 't-corners': [aSpot(), on({ x: 120, y: 160, w: 200, h: 200 }, { label: { text: '{state}' } })],
      // the area of a window goes along with the window
      't-window': [on(doorArea(first!.doors[1]!, first!))],
    });
    expect(view.floors[1]).toBe(before.floors[1]);
  });

  it('is an area with a shape, and with a door or a window that is moved itself', () => {
    const tent = setCorner(before, 'f-in', { kind: 'shape', id: 'rug' }, 2, [200, 350], spots);
    expect(settle(before, viewOf(tent), spots)).toEqual({ view: viewOf(tent), at: { 't-rug': [on({ points: [[100, 100], [300, 100], [200, 350]] })] } });
    const slid = setPart(before, 'f-in', { kind: 'door', id: 'o-window' }, { slide: 20 }, spots);
    const { view, at } = settle(before, viewOf(slid), spots);
    expect(view.floors[0]!.doors[1]).toMatchObject({ y1: 170, y2: 270 });
    expect(at).toEqual({ 't-window': [on(doorArea(view.floors[0]!.doors[1]!, view.floors[0]!))] });
  });

  it('is an area that lies at the edge of the floor as well, as it was stored', () => {
    for (const [side, end] of [[0, [0, 100, 0, 160]], [1, [1000, 100, 1000, 160]], [2, [100, 0, 160, 0]], [3, [100, 400, 160, 400]]] as const) {
      const [x1, y1, x2, y2] = end;
      const view = plan({ rooms: [room('all', { x: 0, y: 0, w: 1000, h: 400 })], doors: [door('o', x1, y1, x2, y2)] });
      const stored = spotsOf([on(doorArea(view.floors[0]!.doors[0]!, view.floors[0]!))], view, sensorTile('t', 'd').spec)!;
      const slid = setPart(view, 'f-in', { kind: 'door', id: 'o' }, { slide: 40 }, NONE);
      const { at } = settle(view, viewOf(slid), { t: stored });
      expect([side, at?.['t']?.[0]?.area]).toEqual([side, doorArea(floorOf(slid).doors[0]!, view.floors[0]!)]);
    }
  });

  it('is nothing when a room only gets another name', () => {
    const named = setPart(before, 'f-in', { kind: 'room', id: 'hall' }, { name: 'Hal' }, spots);
    expect(settle(before, viewOf(named), spots)).toEqual({ view: viewOf(named) });
    expect(settle(before, viewOf(named), spots).view).toBe(viewOf(named));
    expect(settle(before, before, spots)).toEqual({ view: before });
  });

  it('is nothing when a room is taken away: its area is a shape of its own then', () => {
    const without: PlanView = { ...before, floors: [{ ...before.floors[0]!, rooms: before.floors[0]!.rooms.slice(1) }, before.floors[1]!] };
    expect(settle(before, without, spots)).toEqual({ view: without });
    const none: PlanView = { ...before, floors: before.floors.slice(1) };
    expect(settle(before, none, spots)).toEqual({ view: none });
  });

  it('is not a door that is moved in the same step, and it is there once: asked again, nothing is left to do', () => {
    const wide = moved('hall', { x: 100, y: 100, w: 400, h: 200 });
    const both: PlanView = { ...wide, floors: [{ ...wide.floors[0]!, doors: [{ ...wide.floors[0]!.doors[0]!, x1: 110, x2: 170 }, ...wide.floors[0]!.doors.slice(1), door('o-new', 300, 100, 360, 100)] }, wide.floors[1]!] };
    const once = settle(before, both, spots);
    expect(once.view.floors[0]!.doors.map(({ id, x1 }) => [id, x1])).toEqual([['o', 110], ['o-window', 100], ['o-next', 550], ['o-new', 300]]);
    const gone = settle(before, moved('hall', { x: 120, y: 160, w: 200, h: 200 }), spots);
    const again = settle(before, gone.view, spots);
    expect(again.view).toBe(gone.view);
    expect(again.at).toEqual(gone.at);
  });
});

describe('whatever is done to a plan', () => {
  /** The same numbers every time. */
  function dice(seed: number): (sides: number) => number {
    let state = seed;
    return (sides) => {
      state = (state * 48271) % 2147483647;
      return state % sides;
    };
  }

  it.each(STARTERS)('leaves one that is stored as it is, with everything on its floor: $id', ({ id: starter }) => {
    const roll = dice(7 + starter.length);
    let count = 0;
    let view: PlanView = frozen({ floors: startFrom(starter, createTranslate('nl'), () => `n-${(count += 1)}`) });
    let done = 0;
    const kinds = { room: 'rooms', shape: 'shapes', item: 'items', door: 'doors', text: 'texts' } as const;
    for (let i = 0; i < 200; i += 1) {
      const floor = view.floors[roll(view.floors.length)]!;
      const point = (): PlanPoint => [roll(1400) - 200, roll(1400) - 200];
      const some = <K extends keyof typeof kinds>(kind: K): { kind: K; id: string } => ({ kind, id: floor[kinds[kind]][roll(Math.max(1, floor[kinds[kind]].length))]?.id ?? 'none' });
      const outlined = (): PlanPart => (roll(2) === 0 ? some('room') : some('shape'));
      const steps: (() => Drawn)[] = [
        () => addShape(view, floor.id, Array.from({ length: roll(6) }, point), (['wall', 'thin', 'dash'] as const)[roll(3)]!, NONE), () => addDoor(view, floor.id, point(), roll(2) === 0 ? 'door' : 'window', NONE, 300),
        () => addItem(view, floor.id, ITEM_KINDS[roll(ITEM_KINDS.length)]!, point(), NONE), () => addText(view, floor.id, point(), 'x'.repeat(roll(70)), NONE),
        () => setCorner(view, floor.id, outlined(), roll(5), point(), NONE), () => setCorner(view, floor.id, some('item'), roll(4), point(), NONE), () => setCorner(view, floor.id, outlined(), roll(5), roll(2) === 0 ? 'add' : 'remove', NONE),
        () => setPart(view, floor.id, some('item'), { x: roll(1200) - 100, h: roll(1200), quarter: true, to: view.floors[roll(view.floors.length)]!.id }, NONE), () => setPart(view, floor.id, some('door'), { width: roll(400), slide: roll(400) - 200 }, NONE),
        () => setPart(view, floor.id, some('door'), { at: point(), to: view.floors[roll(view.floors.length)]!.id }, NONE), () => setPart(view, floor.id, some('text'), { x: roll(1200), text: 'y'.repeat(roll(3)) }, NONE), () => swapKind(view, floor.id, outlined(), 'Kamer', NONE),
      ];
      const drawn = steps[roll(steps.length)]!();
      if (!drawn.ok) continue;
      done += 1;
      const settled = settle(view, drawn.view, NONE).view;
      expect(planOf(settled)).toEqual(settled);
      for (const { w, h, rooms, shapes, items } of settled.floors) {
        for (const box of [...items, ...[...rooms, ...shapes].map((one) => boxAround(one.shape))]) expect(box.x >= 0 && box.y >= 0 && box.x + box.w <= w && box.y + box.h <= h).toBe(true);
      }
      view = frozen(settled);
    }
    expect(done).toBeGreaterThan(100);
  });
});
