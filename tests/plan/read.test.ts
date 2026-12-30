import { expect, test } from 'vitest';
import type { TileSpec } from '../../src/dashboard/types';
import { fitPlan } from '../../src/plan/read';
import { planBytes } from '../../src/plan/size';
import { ITEM_KINDS, PLAN_LIMITS, type PlanFloor, type PlanOutline, type PlanSpot, type PlanView } from '../../src/plan/types';
import { planOf, spotsOf } from '../../src/storage/layout-normalize';
import { deepFreeze, flowTile, sensorTile, tileLayout } from '../helpers/layout';
import { aFloor, aPlan, aPlanSection, aSpot, biggestPlan } from '../helpers/plans';

const round = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const many = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index));

/** The first floor as it is read with these parts on it, on a plan of two. */
const floorWith = (parts: Record<string, unknown>): PlanFloor => planOf({ floors: [{ ...aFloor('f-in'), ...parts }, aFloor('f-up')] })!.floors[0]!;
const roomWith = (partial: Record<string, unknown>) => floorWith({ rooms: [{ id: 'r-1', name: 'Garage', shape: { x: 0, y: 0, w: 100, h: 100 }, ...partial }] }).rooms[0];
const outline = (shape: unknown): PlanOutline | undefined => roomWith({ shape })?.shape;
const doorWith = (partial: Record<string, unknown>) => floorWith({ doors: [{ id: 'o-1', kind: 'door', x1: 0, y1: 0, x2: 80, y2: 0, hinge: 'start', side: 1, ...partial }] }).doors[0];
const itemWith = (partial: Record<string, unknown>) => floorWith({ items: [{ id: 'i-1', kind: 'stairs', x: 0, y: 0, w: 60, h: 120, turn: 0, ...partial }] }).items[0];
const groundWith = (partial: Record<string, unknown>) => floorWith({ ground: { file: 'asset:camper', fit: 'cover', opacity: 0.5, dark: 'dim', ...partial } }).ground;

const sensor: TileSpec = sensorTile('t-1', 'd1').spec;
const spots = (raw: unknown, spec: TileSpec = sensor, plan: PlanView = aPlan()): PlanSpot[] | undefined => spotsOf(raw, plan, spec);

test('a plan and its places that are right come back letter by letter as they were', () => {
  expect(JSON.stringify(planOf(round(aPlan())))).toBe(JSON.stringify(aPlan()));
  for (const { spec, at } of aPlanSection().tiles) expect(JSON.stringify(spots(round(at ?? []), spec))).toBe(JSON.stringify(at));
  expect(JSON.stringify(planOf(round(biggestPlan())))).toBe(JSON.stringify(biggestPlan()));
});

test('without a floor there is no plan', () => {
  for (const raw of [undefined, null, 5, 'x', [], {}, { floors: [] }, { floors: 'x' }, { floors: [null, {}, { id: 'f' }, aFloor(''), { ...aFloor(), w: 0 }, { ...aFloor(), h: -4 }, { ...aFloor(), w: 'breed' }] }]) {
    expect([raw, planOf(raw)]).toEqual([raw, null]);
  }
});

test('a place is a whole number on its floor, and what is no number has no place', () => {
  expect(floorWith({ texts: [{ id: 'x-1', x: 12.6, y: -5, text: 'a' }, { id: 'x-2', x: 1200, y: 401, text: 'b' }] }).texts).toEqual([{ id: 'x-1', x: 13, y: 0, text: 'a' }, { id: 'x-2', x: 1000, y: 400, text: 'b' }]);
  for (const wrong of [NaN, Infinity, -Infinity, '12', null, undefined, [12]]) {
    expect([wrong, floorWith({ texts: [{ id: 'x-1', x: wrong, y: 5, text: 'a' }] }).texts]).toEqual([wrong, []]);
    expect([wrong, outline({ x: 0, y: wrong, w: 10, h: 10 }), outline({ points: [[0, 0], [10, wrong], [10, 10]] }), doorWith({ x2: wrong }), spots([aSpot({ x: wrong as number })])]).toEqual([wrong, undefined, undefined, undefined, undefined]);
  }
});

test('a shape is cut off at the edge of its floor, and one with nothing left falls away', () => {
  expect(outline({ x: -50, y: 300.4, w: 100, h: 400 })).toEqual({ x: 0, y: 300, w: 50, h: 100 });
  for (const gone of [{ x: 1000, y: 0, w: 50, h: 50 }, { x: 10, y: 10, w: 0, h: 50 }, { x: 10, y: 10, w: -20, h: 50 }, { x: 10, y: 10, w: 20 }, { points: many(4, () => [2000, 2000]) }, null, 'x', {}]) expect([gone, outline(gone)]).toEqual([gone, undefined]);
  // no rounder than half of its short side
  expect(outline({ x: 0, y: 0, w: 100, h: 60, round: 80 })).toEqual({ x: 0, y: 0, w: 100, h: 60, round: 30 });
  expect(outline({ x: 0, y: 0, w: 100, h: 60, round: -3 })).toEqual({ x: 0, y: 0, w: 100, h: 60 });
});

test('a shape has 3 to 64 corners', () => {
  const corners = (count: number) => outline({ points: many(count, (i) => [i, (i * 7) % 90]) });
  expect([corners(2), corners(65)]).toEqual([undefined, undefined]);
  expect([corners(3), corners(64)].map((shape) => shape && 'points' in shape && shape.points.length)).toEqual([3, 64]);
  expect(outline({ points: [[0, 0, 7], [10, 0], [10, 10]] })).toEqual({ points: [[0, 0], [10, 0], [10, 10]] });
});

test('the long side of a floor becomes 1000, with everything on it', () => {
  const small: PlanFloor = aFloor('f-in', {
    w: 200, h: 500, rooms: [{ id: 'r-1', name: 'Hal', shape: { x: 20, y: 50, w: 100, h: 100, round: 5 } }], shapes: [{ id: 's-1', shape: { points: [[0, 0], [200, 0], [200, 500]] }, line: 'wall' }],
    items: [{ id: 'i-1', kind: 'bed', x: 10, y: 10, w: 40, h: 50, turn: 0 }], doors: [{ id: 'o-1', kind: 'door', x1: 0, y1: 10, x2: 0, y2: 50, hinge: 'start', side: 1 }], texts: [{ id: 'x-1', x: 100, y: 250, text: 'Hal' }],
  });
  const raw = { floors: [small] };
  const plan = planOf(raw)!;
  expect(plan.floors[0]).toEqual({
    ...small, w: 400, h: 1000, rooms: [{ id: 'r-1', name: 'Hal', shape: { x: 40, y: 100, w: 200, h: 200, round: 10 } }], shapes: [{ id: 's-1', shape: { points: [[0, 0], [400, 0], [400, 1000]] }, line: 'wall' }],
    items: [{ id: 'i-1', kind: 'bed', x: 20, y: 20, w: 80, h: 100, turn: 0 }], doors: [{ id: 'o-1', kind: 'door', x1: 0, y1: 20, x2: 0, y2: 100, hinge: 'start', side: 1 }], texts: [{ id: 'x-1', x: 200, y: 500, text: 'Hal' }],
  });
  // the places of the tiles too, as long as it is said what the plan was
  const at = [aSpot({ x: 100, y: 250, look: 'area', strip: { length: 50, turn: 90 }, area: { x: 20, y: 50, w: 100, h: 100 } })];
  expect(spotsOf(at, plan, sensor, raw)).toEqual([aSpot({ x: 200, y: 500, look: 'area', strip: { length: 100, turn: 90 }, area: { x: 40, y: 100, w: 200, h: 200 } })]);
  expect(spotsOf([aSpot({ x: 200, y: 500 })], plan, sensor)).toEqual([aSpot({ x: 200, y: 500 })]);
  // and a floor is never so narrow that nothing can be done with it
  expect(planOf({ floors: [{ ...aFloor(), w: 1, h: 5000 }] })!.floors[0]).toMatchObject({ w: 100, h: 1000 });
  expect(planOf({ floors: [{ ...aFloor(), w: 5e-324, h: 5e-324 }] })).toBeNull();
});

test('every id is there once: a second one gets another, always the same, and one that cannot be takes its part along', () => {
  const text = (id: unknown) => ({ id, x: 0, y: 0, text: 'a' });
  const raw = { floors: [
    aFloor('f', { rooms: [{ id: 'r', name: 'Een', shape: { x: 0, y: 0, w: 10, h: 10 } }], texts: [text('r'), text('x'), text('x'), text('x-2')] as never }),
    aFloor('f', { items: [{ id: 'trap', kind: 'stairs', x: 0, y: 0, w: 10, h: 10, turn: 0, to: 'f' }], rooms: [{ id: 'r', name: 'Twee', shape: { x: 0, y: 0, w: 10, h: 10 } }] }),
    aFloor('f-2'),
  ] };
  const plan = planOf(raw)!;
  const ids = plan.floors.flatMap((floor) => [floor.id, ...[...floor.rooms, ...floor.shapes, ...floor.items, ...floor.doors, ...floor.texts].map((part) => part.id)]);
  expect([new Set(ids).size, ids.length]).toEqual([10, 10]);
  // the first of two keeps its own, and so does a floor whose id another one could have had
  expect([plan.floors[0]!.id, plan.floors[2]!.id, plan.floors[0]!.rooms[0]!.id, plan.floors[0]!.texts[1]!.id]).toEqual(['f', 'f-2', 'r', 'x']);
  // stairs on the second floor still lead to the first
  expect(plan.floors[1]!.items[0]!.to).toBe('f');
  expect(planOf(raw)).toEqual(plan);
  expect(planOf(round(plan))).toEqual(plan);
  for (const wrong of ['', 'a'.repeat(201), '__proto__', 'constructor', 5, null, undefined]) expect([wrong, floorWith({ texts: [text(wrong)] }).texts]).toEqual([wrong, []]);
});

test('no more floors, rooms and other parts than a plan takes, and the first ones stay', () => {
  const plan = planOf({ floors: many(7, (i) => aFloor(`f-${i}`)) })!;
  expect(plan.floors.map((floor) => floor.id)).toEqual(many(6, (i) => `f-${i}`));
  const rooms = floorWith({ rooms: many(41, (i) => ({ id: `r-${i}`, name: 'x', shape: { x: 0, y: 0, w: 10, h: 10 } })) }).rooms;
  expect([rooms.length, rooms.at(-1)!.id]).toEqual([40, 'r-39']);
  const line = (i: number) => ({ id: `s-${i}`, shape: { x: 0, y: 0, w: 10, h: 10 }, line: 'thin' });
  const chair = (i: number) => ({ id: `i-${i}`, kind: 'chair', x: 0, y: 0, w: 10, h: 10, turn: 0 });
  const window = (i: number) => ({ id: `o-${i}`, kind: 'window', x1: 0, y1: 0, x2: 10, y2: 0, hinge: 'end', side: -1 });
  const word = (i: number) => ({ id: `x-${i}`, x: 0, y: 0, text: 'a' });
  const { shapes, items, doors, texts } = floorWith({ shapes: many(50, line), items: many(50, chair), doors: many(50, window), texts: many(51, word) });
  expect([shapes.length, items.length, doors.length, texts.length, texts.at(-1)!.id]).toEqual([50, 50, 50, 50, 'x-49']);
  // what is wrong takes no place of what is right
  expect(floorWith({ shapes: [...many(300, () => null), ...many(3, line)] }).shapes).toHaveLength(3);
});

test('names and texts have at most 60 letters, and a text without any falls away', () => {
  const long = `  ${'é'.repeat(59)}🚐🚐 `;
  expect([floorWith({ name: long }).name, roomWith({ name: long })!.name]).toEqual(many(2, () => `${'é'.repeat(59)}🚐`));
  expect(floorWith({ texts: [{ id: 'x-1', x: 0, y: 0, text: long }, { id: 'x-2', x: 0, y: 0, text: '  ' }, { id: 'x-3', x: 0, y: 0 }] }).texts.map(({ text }) => text)).toEqual([`${'é'.repeat(59)}🚐`]);
  // a room without a name is still a room
  expect(roomWith({ name: 7 })).toEqual({ id: 'r-1', name: '', shape: { x: 0, y: 0, w: 100, h: 100 } });
});

test('only a name of the library can lie under the rooms, never an address', () => {
  expect(groundWith({})).toEqual({ file: 'asset:camper', fit: 'cover', opacity: 0.5, dark: 'dim' });
  for (const file of [undefined, null, 5, '', 'camper', 'asset:', 'asset:Camper', 'https://example.org/a.jpg', 'data:image/png;base64,AA', '//example.org/a.jpg']) expect([file, groundWith({ file })]).toEqual([file, undefined]);
  expect(groundWith({ fit: 'stretch', opacity: 'x', dark: 'blauw', darkFile: 'https://example.org/a.jpg' })).toEqual({ file: 'asset:camper', fit: 'contain', opacity: 1, dark: 'keep' });
  expect([0, 0.004, 0.333, 4].map((opacity) => groundWith({ opacity })!.opacity)).toEqual([0.1, 0.1, 0.33, 1]);
  // one of its own for the dark needs one; the other choices leave it for later
  expect(['other', 'invert', 'dim'].map((dark) => groundWith({ dark })!.dark)).toEqual(['keep', 'keep', 'dim']);
  expect(['other', 'invert', 'dim'].map((dark) => groundWith({ dark, darkFile: 'asset:nacht' }))).toEqual(['other', 'invert', 'dim'].map((dark) => ({ file: 'asset:camper', fit: 'cover', opacity: 0.5, dark, darkFile: 'asset:nacht' })));
});

test('the tap on a room, its zone and the contact of a door go by the rules of a tile', () => {
  const tap = (raw: unknown) => roomWith({ tap: raw })!.tap;
  for (const good of [{ do: 'room' }, { do: 'nothing' }, { do: 'board', boardId: 'd-2' }, { do: 'popup', boardId: 'd-2' }, { do: 'popup', boardId: 'd-2', sectionId: 'own:a' }, { do: 'popup', zoneId: 'z-1' }]) expect(tap(good)).toEqual(good);
  for (const wrong of [null, 'room', {}, { do: 'board' }, { do: 'board', boardId: 'not good!' }, { do: 'popup', boardId: 'd-2', sectionId: 'geen id' }, { do: 'popup' }, { do: 'flow', flowId: 'f', flowKind: 'flow' }, { do: 'open' }, { do: 'rooms' }, { do: 'self' }]) expect([wrong, tap(wrong)]).toEqual([wrong, undefined]);
  expect(tap({ do: 'room', zoneId: 'z-1', more: 1 })).toEqual({ do: 'room' });
  expect([roomWith({ zone: 'z-1' })!.zone, roomWith({ zone: '__proto__' })!.zone, roomWith({ zone: 5 })!.zone]).toEqual(['z-1', undefined, undefined]);
  expect([roomWith({ dash: 1, floorTap: 'ja' }), roomWith({ dash: true, floorTap: true })!]).toEqual([roomWith({}), { ...roomWith({}), dash: true, floorTap: true }]);
  const contact = { deviceId: 'c', capabilityId: 'alarm_contact' };
  expect([doorWith({ contact: { ...contact, more: 1 } })!.contact, doorWith({ contact: { deviceId: 'c' } })!.contact]).toEqual([contact, undefined]);
});

test('stairs and a door lead to another floor that is there', () => {
  expect(['f-up', 'f-in', 'f-dak', '', null].map((to) => [doorWith({ to })!.to, itemWith({ to })!.to])).toEqual([['f-up', 'f-up'], ...many(4, () => [undefined, undefined])]);
  expect(itemWith({ kind: 'bed', to: 'f-up' })).toEqual({ id: 'i-1', kind: 'bed', x: 0, y: 0, w: 60, h: 120, turn: 0 });
});

test('a part of an unknown sort falls away, and how it lies has a usual one', () => {
  expect(ITEM_KINDS.map((kind) => itemWith({ kind })?.kind)).toEqual([...ITEM_KINDS]);
  expect([itemWith({ kind: 'piano' }), doorWith({ kind: 'luik' }), doorWith({ x2: 0 }), floorWith({ shapes: [{ id: 's-1', shape: { x: 0, y: 0, w: 10, h: 10 }, line: 'krul' }] }).shapes[0]]).toEqual(many(4, () => undefined));
  expect([itemWith({ turn: 270 })!.turn, itemWith({ turn: 45 })!.turn, itemWith({ turn: '90' })!.turn]).toEqual([270, 0, 0]);
  expect(doorWith({ hinge: 'midden', side: 0 })).toMatchObject({ hinge: 'start', side: 1 });
  expect(floorWith({ texts: [{ id: 'x-1', x: 0, y: 0, text: 'a', size: 'reus' }] }).texts).toEqual([{ id: 'x-1', x: 0, y: 0, text: 'a' }]);
  expect([planOf({ ...aPlan(), turn: 'auto' })!.turn, planOf({ ...aPlan(), turn: 5 })!.turn]).toEqual([undefined, undefined]);
});

test('a field nobody knows falls away, and a name every object has does nothing', () => {
  const plan = aPlan() as unknown as Record<string, unknown> & PlanView;
  const more = (value: object): object => Object.assign(value, { colour: '#fff', style: 'x', onclick: 'y' });
  more(plan);
  for (const floor of plan.floors) {
    for (const part of [...floor.rooms, ...floor.shapes]) more(more(part) && part.shape);
    for (const part of [floor, ...(floor.ground ? [floor.ground] : []), ...floor.items, ...floor.doors, ...floor.texts]) more(part);
  }
  expect(planOf(round(plan))).toEqual(aPlan());
  expect(planOf(JSON.parse(`{"__proto__":${JSON.stringify(aPlan())}}`))).toBeNull();
  const raw = JSON.parse('{"__proto__":{"floor":"f-in","x":5,"y":5,"look":"dot"},"floor":"__proto__","x":5,"y":5,"look":"dot"}') as unknown;
  expect([spots([raw]), spots({ __proto__: [aSpot()] }), ({} as Record<string, unknown>)['floors']]).toEqual([undefined, undefined, undefined]);
});

test('a tile has at most four places, each on a floor that is there', () => {
  expect(spots(many(5, (i) => aSpot({ x: i })))).toEqual(many(4, (i) => aSpot({ x: i })));
  expect(spots([aSpot({ floor: 'f-weg' }), aSpot({ look: 'ster' as never }), null, 'x', aSpot({ x: 7 })])).toEqual([aSpot({ x: 7 })]);
  for (const none of [undefined, null, [], {}, [aSpot({ floor: 'f-weg' })]]) expect([none, spots(none)]).toEqual([none, undefined]);
  expect(spots([aSpot({ x: 700, y: 990, floor: 'f-up' })])).toEqual([aSpot({ x: 500, y: 990, floor: 'f-up' })]);
});

test('a flow can have a place and a widget cannot', () => {
  expect(spots([aSpot()], flowTile('t-1', 'f1').spec)).toEqual([aSpot()]);
  expect(spots([aSpot()], tileLayout({ kind: 'widget', id: 't-1', size: 'wide', widget: 'clock', settings: {} }).spec)).toBeUndefined();
});

test('a place keeps only what it can have, the usual ones left out', () => {
  expect(spots([aSpot({ size: 'reus' as never, text: 'name', glow: true as never, strip: { length: 0, turn: 0 } })])).toEqual([aSpot()]);
  expect(spots([aSpot({ strip: { length: 5000, turn: 45 as never } }), aSpot({ strip: { length: 5000, turn: 90 } }), aSpot({ strip: 'x' as never })])).toEqual([aSpot({ strip: { length: 1000, turn: 0 } }), aSpot({ strip: { length: 400, turn: 90 } }), aSpot()]);
  // a coloured shape goes with that look alone, and that look without a shape is an icon
  const area = { x: 0, y: 0, w: 10, h: 10 };
  expect(spots([aSpot({ area }), aSpot({ look: 'area', area }), aSpot({ look: 'area' }), aSpot({ look: 'area', area: { points: [] } })])).toEqual([aSpot(), aSpot({ look: 'area', area }), aSpot(), aSpot()]);
});

test('a text of its own under a place has at most 120 letters and names no other device', () => {
  const label = (text: unknown, slots?: unknown) => spots([aSpot({ label: { text, slots } as never })])![0]!.label;
  expect(label('{value}\nbuiten')).toEqual({ text: '{value} buiten' });
  expect([label('a'.repeat(120)), label('a'.repeat(121)), label('  '), label(5)]).toEqual([{ text: 'a'.repeat(120) }, undefined, undefined, undefined]);
  expect(label('{outside}', { outside: { deviceId: 'd9' } })).toEqual({ text: '{outside}' });
});

// ----- too large -----

test('what fits is left alone', () => {
  const plan = deepFreeze(biggestPlan());
  const fitted = fitPlan(plan, [])!;
  expect(fitted.view).toBe(plan);
});

test('what does not fit loses its texts first, then shapes, furniture, doors and rooms, from the last floor on, and never a place', () => {
  const view = biggestPlan();
  const places = many(PLAN_LIMITS.tiles, (i) => [aSpot({ floor: 'f-0', x: i })]);
  const fitted = fitPlan(deepFreeze(view), places)!;
  expect(planBytes(fitted.view, fitted.spots)).toBeLessThanOrEqual(PLAN_LIMITS.bytes);
  expect(fitted.spots).toEqual(places);
  const count = (plan: PlanView, of: 'texts' | 'shapes' | 'rooms') => plan.floors.map((floor) => floor[of].length);
  expect(count(fitted.view, 'texts')).toEqual(count(view, 'texts').map(() => 0));
  // the shapes of the last floor went, those of the first are all there still
  expect([count(fitted.view, 'shapes')[0], count(fitted.view, 'rooms')]).toEqual([count(view, 'shapes')[0], count(view, 'rooms')]);
  expect(count(fitted.view, 'shapes').at(-1)).toBeLessThan(count(view, 'shapes').at(-1)!);
  // no more than was needed: the last thing that went did not fit
  const gone = count(fitted.view, 'shapes').findIndex((left, floor) => left < count(view, 'shapes')[floor]!);
  const back = structuredClone(fitted.view);
  back.floors[gone]!.shapes.push(view.floors[gone]!.shapes[back.floors[gone]!.shapes.length]!);
  expect(planBytes(back, places)).toBeGreaterThan(PLAN_LIMITS.bytes);
  expect(fitPlan(fitted.view, fitted.spots)).toEqual(fitted);
});

test('with places that hardly fit by themselves the rooms go too, then the shapes and texts of the places; what is left over is no plan', () => {
  const corners = { points: many(64, (i): [number, number] => [i * 10, 1000 - i]) };
  const heavy = many(PLAN_LIMITS.tiles, () => many(2, (i) => aSpot({ x: i, look: 'area', area: corners, label: { text: 'a'.repeat(120) } })));
  const fitted = fitPlan(aPlan(), heavy)!;
  expect(fitted.view.floors.map(({ rooms, shapes, items, doors, texts }) => [rooms, shapes, items, doors, texts].flat())).toEqual([[], []]);
  expect(fitted.view.floors[0]!.ground).toEqual(aPlan().floors[0]!.ground);
  expect(fitted.spots).toEqual(many(PLAN_LIMITS.tiles, () => many(2, (i) => aSpot({ x: i }))));
  const id = 'f'.repeat(200);
  expect(fitPlan({ floors: [aFloor(id)] }, many(PLAN_LIMITS.tiles, () => many(4, () => aSpot({ floor: id }))))).toBeNull();
});
