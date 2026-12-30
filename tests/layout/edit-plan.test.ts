import { expect, test } from 'vitest';
import { applyEdit, type LayoutEdit } from '../../src/layout/edit';
import { tileRefs } from '../../src/layout/refs';
import { flowRef, panelSectionId, valueRef, type HubLayout, type SectionLayout, type TileLayout } from '../../src/layout/types';
import { createUndoStack } from '../../src/layout/undo';
import { housePlans, planBytes } from '../../src/plan/size';
import { PLAN_LIMITS, type PlanSpot, type PlanView } from '../../src/plan/types';
import { normalizeLayouts } from '../../src/storage/layout-normalize';
import { board, deepFreeze, heroSection, hubLayout, overview, ownSection, sensorTile, tileIds, tileLayout } from '../helpers/layout';
import { aFloor, aPlan, aPlanSection, aSpot, biggestPlan } from '../helpers/plans';

const ID = '5f2a00000000000000000c81';
const PLAN = 'own:plan';
/** A dashboard with a floor plan, a section beside it and a hero, and one that shows a single tile. */
const sample = (section: SectionLayout = aPlanSection(PLAN)): HubLayout => deepFreeze(hubLayout([
  overview(null),
  board('d-1', [heroSection('hero:d-1'), section, ownSection('own:b', [sensorTile('t-9', 'd9')]), { ...ownSection('own:lights'), id: 'type:lights', kind: 'lights' }]),
  board('d-p', [ownSection(panelSectionId('d-p'), [sensorTile('t-8', 'd8')], { name: null })], { arrangement: { kind: 'panel' } }),
], { names: { contact: 'Voordeur', [valueRef('contact', 'alarm_contact')]: 'Contact', lamp: 'Plafond' } }));

const sectionIn = (layout: HubLayout, id = PLAN): SectionLayout => layout.dashboards.flatMap((d) => d.sections ?? []).find((section) => section.id === id)!;
const places = (layout: HubLayout, id = PLAN): (readonly PlanSpot[] | undefined)[] => sectionIn(layout, id).tiles.map((tile) => tile.at);
const setPlan = (chosen: { plan?: PlanView | null; at?: Record<string, PlanSpot[]>; sectionId?: string; dashboardId?: string }): LayoutEdit => ({ type: 'set-plan', dashboardId: 'd-1', sectionId: PLAN, ...chosen });
/** What comes out is what is read back from the storage: nothing falls away there that the dashboard showed. */
const asRead = (layout: HubLayout): HubLayout => { expect(normalizeLayouts({ [ID]: layout })[ID]).toEqual(layout); return layout; };
const edited = (layout: HubLayout, edit: LayoutEdit): HubLayout => asRead(deepFreeze(applyEdit(layout, edit)));
const moved = (x: number): PlanView => { const plan = aPlan(); plan.floors[0]!.texts[0]!.x = x; return plan; };

// ----- a floor plan on a section -----

test('a section of tiles gets a floor plan, and no other sort does', () => {
  const next = edited(sample(), setPlan({ sectionId: 'own:b', plan: aPlan(), at: { 't-9': [aSpot()] } }));
  expect(sectionIn(next, 'own:b')).toEqual(ownSection('own:b', [sensorTile('t-9', 'd9', 'measure_temperature', { at: [aSpot()] })], { plan: aPlan() }));
  expect(sectionIn(next)).toEqual(sectionIn(sample()));
  const layout = sample();
  for (const sectionId of ['hero:d-1', 'type:lights', 'own:nowhere']) expect(applyEdit(layout, setPlan({ sectionId, plan: aPlan() }))).toBe(layout);
  expect(applyEdit(layout, setPlan({ dashboardId: 'overview', plan: aPlan() }))).toBe(layout);
});

test('taking a floor plan away takes every place with it, and the tiles stay', () => {
  const next = edited(sample(), setPlan({ plan: null }));
  expect([sectionIn(next).plan, places(next)]).toEqual([undefined, new Array(6).fill(undefined)]);
  expect(tileIds(next, 'd-1', PLAN)).toEqual(tileIds(sample(), 'd-1', PLAN));
  expect(JSON.stringify(next)).not.toMatch(/"plan"|"at"/);
  expect(applyEdit(next, setPlan({ plan: null }))).toBe(next);
});

test('a plan and places are one change, and one step back brings both back', () => {
  const steps = createUndoStack<HubLayout>();
  const layout = sample();
  steps.push(layout);
  const next = edited(layout, setPlan({ plan: moved(10), at: { 'p-2': [aSpot({ x: 1 })], 'p-5': [aSpot({ x: 2 }), aSpot({ floor: 'f-up' })], 'p-1': [] } }));
  expect(sectionIn(next).plan).toEqual(moved(10));
  // an empty list takes a tile off the plan, one that is not named stays where it is
  expect(places(next)).toEqual([undefined, [aSpot({ x: 1 })], places(layout)[2], places(layout)[3], [aSpot({ x: 2 }), aSpot({ floor: 'f-up' })], undefined]);
  expect(steps.pop()).toBe(layout);
});

test('only places leave the plan as it is, and need one to stand on', () => {
  const next = edited(sample(), setPlan({ at: { 'p-5': [aSpot()], nobody: [aSpot()] } }));
  expect(sectionIn(next).plan).toEqual(aPlan());
  expect(places(next)[4]).toEqual([aSpot()]);
  const plain = applyEdit(sample(), setPlan({ plan: null }));
  expect(applyEdit(plain, setPlan({ at: { 'p-5': [aSpot()] } }))).toBe(plain);
});

test('what would fall away when it is read again is not kept either', () => {
  const plan = aPlan();
  plan.floors[0]!.rooms[0]!.shape = { x: 900, y: 0, w: 500, h: 900 };
  plan.floors[0]!.texts.push({ id: 'x-2', x: 1, y: 1, text: '  ' }, { id: 'x-3', x: 5, y: 5, text: ' Dak ' });
  const next = edited(sample(), setPlan({ plan, at: { 'p-5': [aSpot({ x: 5000 })], 'p-6': [aSpot()] } }));
  expect(sectionIn(next).plan!.floors[0]!.rooms[0]!.shape).toEqual({ x: 900, y: 0, w: 100, h: 400 });
  expect(sectionIn(next).plan!.floors[0]!.texts.map(({ id, text }) => [id, text])).toEqual([['x-1', 'Zonnepanelen'], ['x-3', 'Dak']]);
  // a widget has no place on a plan
  expect(places(next).slice(4)).toEqual([[aSpot({ x: 1000 })], undefined]);
});

test('without a floor the places on it go too, and a plan without any floor is none', () => {
  const { floors: [inside], ...rest } = aPlan();
  const next = edited(sample(), setPlan({ plan: { ...rest, floors: [{ ...inside!, items: [] }] } }));
  expect(places(next)[0]).toEqual([places(sample())[0]![0]]);
  const layout = sample();
  expect(applyEdit(layout, setPlan({ plan: { floors: [] } }))).toBe(layout);
});

test('a change that changes nothing gives the same layout', () => {
  const layout = sample();
  const at = Object.fromEntries(sectionIn(layout).tiles.flatMap((tile) => (tile.at ? [[tile.id, structuredClone(tile.at) as PlanSpot[]]] : [])));
  expect(applyEdit(layout, setPlan({}))).toBe(layout);
  expect(applyEdit(layout, setPlan({ plan: aPlan(), at }))).toBe(layout);
});

test('a section with a floor plan keeps it through everything else that is set on it', () => {
  let layout = sample();
  const said = sectionIn(layout).plan;
  for (const edit of [
    { type: 'set-section', dashboardId: 'd-1', sectionId: PLAN, name: 'Camper', icon: 'map' },
    { type: 'set-section-display', dashboardId: 'd-1', sectionId: PLAN, folded: true, frame: false },
    { type: 'set-section-screens', dashboardId: 'd-1', sectionId: PLAN, screens: ['wall'] },
    { type: 'move-section', dashboardId: 'd-1', sectionId: PLAN, column: 'right', index: 0 },
    { type: 'set-tile', dashboardId: 'd-1', tileId: 'p-1', patch: { label: 'Tafel' } },
    { type: 'set-arrangement', dashboardId: 'd-1', arrangement: { kind: 'grid', columns: 3 } },
  ] satisfies LayoutEdit[]) layout = edited(layout, edit);
  expect(sectionIn(layout)).toMatchObject({ name: 'Camper', folded: true, column: 'right', plan: said });
  expect(places(layout)).toEqual(places(sample()));
  // a tile that becomes a widget has no place any more
  const clock = edited(layout, { type: 'set-tile', dashboardId: 'd-1', tileId: 'p-1', patch: { spec: { kind: 'widget', id: 'p-1', size: 'single', widget: 'clock', settings: {} } } });
  expect(places(clock)[0]).toBeUndefined();
});

// ----- tiles -----

test('a tile that goes to another section has no place there, and one that stays keeps it', () => {
  const move = (tileId: string, toSectionId: string, index = 0): HubLayout => edited(sample(), { type: 'move-tile', dashboardId: 'd-1', tileId, toSectionId, index });
  const away = move('p-1', 'own:b');
  expect(sectionIn(away, 'own:b').tiles[0]).toEqual({ ...sectionIn(sample()).tiles[0]!, at: undefined });
  expect(sectionIn(away, 'own:b').tiles[0]).not.toHaveProperty('at');
  expect(sectionIn(move('p-1', PLAN, 3)).tiles.map(({ id, at }) => [id, at?.length])).toEqual([['p-2', 1], ['p-3', 1], ['p-4', 1], ['p-1', 2], ['p-5', undefined], ['p-6', undefined]]);
  expect(tileIds(move('t-9', PLAN, 9), 'd-1', PLAN)).toEqual(['p-1', 'p-2', 'p-3', 'p-4', 'p-5', 'p-6', 't-9']);
});

test('removing a tile, the section and going back work as they did', () => {
  const layout = sample();
  const fewer = edited(layout, { type: 'remove-tile', dashboardId: 'd-1', tileId: 'p-1' });
  expect([tileIds(fewer, 'd-1', PLAN)[0], sectionIn(fewer).plan]).toEqual(['p-2', aPlan()]);
  const none = edited(fewer, { type: 'remove-section', dashboardId: 'd-1', sectionId: PLAN });
  expect(housePlans(none)).toEqual({ plans: 0, bytes: 0 });
});

test('a tile that is added to a floor plan has no place yet, also in a panel; any other panel takes none', () => {
  const add = (layout: HubLayout, dashboardId: string, sectionId: string): HubLayout =>
    applyEdit(layout, { type: 'add-tiles', dashboardId, sectionId, tiles: [sensorTile('t-new', 'd5', 'measure_temperature', { at: [aSpot()] })] });
  const last = (layout: HubLayout, id = PLAN): TileLayout => sectionIn(layout, id).tiles.at(-1)!;
  expect(last(asRead(add(sample(), 'd-1', PLAN)))).toEqual(sensorTile('t-new', 'd5'));
  expect(last(asRead(add(sample(), 'd-1', 'own:b')), 'own:b')).toEqual(sensorTile('t-new', 'd5'));
  const plain = sample();
  expect(add(plain, 'd-p', panelSectionId('d-p'))).toBe(plain);
  const panel = edited(sample(), { type: 'set-arrangement', dashboardId: 'd-1', arrangement: { kind: 'panel' }, keepPlanId: PLAN });
  expect(last(asRead(add(panel, 'd-1', PLAN)))).toEqual(sensorTile('t-new', 'd5'));
});

// ----- a panel -----

test('a dashboard becomes a panel of its floor plan with all tiles; without saying so it keeps one tile, as before', () => {
  const panel = (chosen: { keepPlanId?: string; keepTileId?: string | null }) => edited(sample(), { type: 'set-arrangement', dashboardId: 'd-1', arrangement: { kind: 'panel', hideHeader: true }, ...chosen }).dashboards[1]!;
  expect(panel({ keepPlanId: PLAN })).toMatchObject({ arrangement: { kind: 'panel', hideHeader: true }, sections: [sectionIn(sample())] });
  expect(panel({ keepPlanId: PLAN, keepTileId: 't-9' }).sections).toEqual([sectionIn(sample())]);
  const { at: _at, ...lamp } = sectionIn(sample()).tiles[0]!;
  const single = [ownSection(panelSectionId('d-1'), [lamp], { name: null })];
  expect(panel({}).sections).toEqual(single);
  // a section without a plan, or none at all, is no plan to keep
  for (const keepPlanId of ['own:b', 'own:nowhere']) expect(panel({ keepPlanId }).sections).toEqual(single);
  expect(panel({ keepTileId: 't-9' }).sections).toEqual([ownSection(panelSectionId('d-1'), [sensorTile('t-9', 'd9')], { name: null })]);
});

test('a panel shows a copy of a floor plan of elsewhere, whose tiles are its own', () => {
  const next = edited(sample(), { type: 'set-panel-plan', dashboardId: 'd-p', section: sectionIn(sample()) });
  const [copy, ...others] = next.dashboards[2]!.sections!;
  expect(others).toEqual([]);
  expect(copy).toMatchObject({ id: panelSectionId('d-p'), name: PLAN, plan: aPlan() });
  expect(copy!.tiles.map(({ at, label, spec: { kind } }) => [kind, label, at])).toEqual(sectionIn(sample()).tiles.map(({ at, label, spec: { kind } }) => [kind, label, at]));
  const ids = copy!.tiles.map((tile) => tile.id);
  expect(ids.filter((id) => tileIds(sample(), 'd-1', PLAN).includes(id))).toEqual([]);
  expect([new Set(ids).size, copy!.tiles.every((tile) => tile.spec.id === tile.id)]).toEqual([6, true]);
  // the one it was made of is as it was
  expect(sectionIn(next)).toEqual(sectionIn(sample()));
  // the same step made anew gives the same, and a tile that is nowhere else keeps its id
  expect(applyEdit(sample(), { type: 'set-panel-plan', dashboardId: 'd-p', section: sectionIn(sample()) })).toEqual(next);
  const fresh = edited(sample(), { type: 'set-panel-plan', dashboardId: 'd-p', section: ownSection('own:x', [sensorTile('t-8', 'd8', 'measure_temperature', { at: [aSpot()] }), sensorTile('t-9', 'd9'), sensorTile('t-9-2', 'd9')], { plan: aPlan() }) });
  expect(tileIds(fresh, 'd-p', panelSectionId('d-p'))).toEqual(['t-8', 't-9-3', 't-9-2']);
});

test('only a panel can be made one floor plan, and only of a section that has one', () => {
  const layout = sample();
  expect(applyEdit(layout, { type: 'set-panel-plan', dashboardId: 'd-1', section: sectionIn(layout) })).toBe(layout);
  expect(applyEdit(layout, { type: 'set-panel-plan', dashboardId: 'd-p', section: sectionIn(layout, 'own:b') })).toBe(layout);
});

test('a panel whose floor plan goes keeps every tile, and with more than a panel has it is a dashboard as any other', () => {
  const id = panelSectionId('d-p');
  const planned = edited(sample(), { type: 'set-panel-plan', dashboardId: 'd-p', section: sectionIn(sample()) });
  const panel = edited(planned, { type: 'set-arrangement', dashboardId: 'd-p', arrangement: { kind: 'panel', hideHeader: true, full: true } });
  const bare = edited(panel, setPlan({ dashboardId: 'd-p', sectionId: id, plan: null }));
  expect(sectionIn(bare, id)).toEqual({ ...sectionIn(panel, id), plan: undefined, tiles: sectionIn(panel, id).tiles.map((tile) => ({ ...tile, at: undefined })) });
  expect(tileIds(bare, 'd-p', id)).toHaveLength(6);
  expect(Object.hasOwn(bare.dashboards[2]!, 'arrangement')).toBe(false);
  // the other dashboards are not touched, and a grid stays one
  expect(bare.dashboards.slice(0, 2)).toEqual(panel.dashboards.slice(0, 2));
  const grid = edited(sample(), { type: 'set-arrangement', dashboardId: 'd-1', arrangement: { kind: 'grid', columns: 2 } });
  expect(edited(grid, setPlan({ plan: null })).dashboards[1]!.arrangement).toEqual({ kind: 'grid', columns: 2 });
});

test('a panel whose floor plan goes stays one with the only tile of it, and with none', () => {
  const id = panelSectionId('d-p');
  for (const tiles of [[sensorTile('t-8', 'd8', 'measure_temperature', { at: [aSpot()] })], []]) {
    const panel = edited(sample(), { type: 'set-panel-plan', dashboardId: 'd-p', section: ownSection('own:x', tiles, { plan: aPlan() }) });
    const bare = edited(panel, setPlan({ dashboardId: 'd-p', sectionId: id, plan: null }));
    expect([bare.dashboards[2]!.arrangement, tileIds(bare, 'd-p', id), sectionIn(bare, id).plan]).toEqual([{ kind: 'panel' }, tiles.map((tile) => tile.id), undefined]);
  }
});

test('another tile in a panel takes the place of its floor plan', () => {
  const panel = edited(sample(), { type: 'set-panel-plan', dashboardId: 'd-p', section: sectionIn(sample()) });
  const [first] = sectionIn(panel, panelSectionId('d-p')).tiles;
  const other = edited(panel, { type: 'set-panel-tile', dashboardId: 'd-p', tile: first! });
  expect(sectionIn(other, panelSectionId('d-p'))).toEqual(ownSection(panelSectionId('d-p'), [{ ...first!, at: undefined } as TileLayout], { name: null }));
  expect(JSON.stringify(other.dashboards[2])).not.toMatch(/"plan"|"at"/);
});

// ----- how much there can be -----

/** A plan that weighs exactly this much by itself, in bytes: without some shapes, and with longer texts. */
const heavy = (bytes: number): PlanView => {
  const plan = biggestPlan();
  for (const floor of plan.floors) while (floor.shapes.length > 0 && planBytes(plan, []) > bytes) floor.shapes.pop();
  let left = bytes - planBytes(plan, []);
  for (const text of plan.floors[0]!.texts) {
    const more = Math.min(left, PLAN_LIMITS.text - text.text.length);
    text.text += 'x'.repeat(more);
    left -= more;
  }
  expect(planBytes(plan, [])).toBe(bytes);
  return plan;
};

test('a floor plan that weighs too much is refused, with its places counted, and one that is smaller is not', () => {
  // room for one place, and not for four with a text of their own
  const layout = sample(ownSection(PLAN, [sensorTile('p-1', 'd1')], { plan: heavy(PLAN_LIMITS.bytes - 100) }));
  const four = [1, 2, 3, 4].map((x) => aSpot({ floor: 'f-0', x, label: { text: 'x'.repeat(50) } }));
  expect(applyEdit(layout, setPlan({ at: { 'p-1': four } }))).toBe(layout);
  expect(places(edited(layout, setPlan({ at: { 'p-1': [aSpot({ floor: 'f-0' })] } })))[0]).toHaveLength(1);
  expect(applyEdit(layout, setPlan({ plan: heavy(PLAN_LIMITS.bytes + 1) }))).toBe(layout);
  expect(sectionIn(edited(layout, setPlan({ plan: heavy(PLAN_LIMITS.bytes) }))).plan).toEqual(heavy(PLAN_LIMITS.bytes));
  // one that is too full already can get smaller, and be called something else, but not grow
  const full = sample(ownSection(PLAN, [], { plan: heavy(PLAN_LIMITS.bytes + 500) }));
  expect(sectionIn(applyEdit(full, setPlan({ plan: heavy(PLAN_LIMITS.bytes + 499) }))).plan).toEqual(heavy(PLAN_LIMITS.bytes + 499));
  expect(sectionIn(applyEdit(full, { type: 'set-section', dashboardId: 'd-1', sectionId: PLAN, name: 'Huis', icon: null })).name).toBe('Huis');
  expect(applyEdit(full, setPlan({ plan: heavy(PLAN_LIMITS.bytes + 501) }))).toBe(full);
});

test('nothing goes above what a floor and a tile can have', () => {
  const layout = sample();
  const room = (i: number) => ({ id: `r-${i}`, name: '', shape: { x: 0, y: 0, w: 10, h: 10 } });
  const text = (i: number) => ({ id: `x-${i}`, x: 0, y: 0, text: 'a' });
  const point = (i: number): [number, number] => [i, i % 7];
  const of = <T>(count: number, make: (i: number) => T): T[] => Array.from({ length: count }, (_, i) => make(i));
  const plans = (extra: number): PlanView[] => [
    { floors: of(PLAN_LIMITS.floors + extra, (i) => aFloor(`f-${i}`)) },
    { floors: [aFloor('f-in', { rooms: of(PLAN_LIMITS.rooms + extra, room) })] },
    { floors: [aFloor('f-in', { texts: of(PLAN_LIMITS.parts - 1, text), doors: of(1 + extra, (i) => ({ id: `o-${i}`, kind: 'door', x1: 0, y1: 0, x2: 9, y2: 0, hinge: 'start', side: 1 })) })] },
    { floors: [aFloor('f-in', { shapes: [{ id: 's-1', shape: { points: of(PLAN_LIMITS.corners + extra, point) }, line: 'thin' }] })] },
  ];
  for (const plan of plans(0)) expect(sectionIn(edited(layout, setPlan({ plan }))).plan).toEqual(plan);
  for (const plan of plans(1)) expect(applyEdit(layout, setPlan({ plan }))).toBe(layout);
  const spots = (count: number) => setPlan({ at: { 'p-5': of(count, (x) => aSpot({ x })) } });
  expect(places(edited(layout, spots(PLAN_LIMITS.spots)))[4]).toHaveLength(PLAN_LIMITS.spots);
  expect(applyEdit(layout, spots(PLAN_LIMITS.spots + 1))).toBe(layout);
});

test('a floor plan has at most so many tiles, whichever way they come', () => {
  const tiles = (count: number) => Array.from({ length: count }, (_, i) => sensorTile(`q-${i}`, 'd1'));
  const full = sample(ownSection(PLAN, tiles(PLAN_LIMITS.tiles), { plan: aPlan() }));
  expect(applyEdit(full, { type: 'add-tiles', dashboardId: 'd-1', sectionId: PLAN, tiles: [sensorTile('t-new', 'd5')] })).toBe(full);
  expect(applyEdit(full, { type: 'move-tile', dashboardId: 'd-1', tileId: 't-9', toSectionId: PLAN, index: 0 })).toBe(full);
  const over = sample(ownSection(PLAN, tiles(PLAN_LIMITS.tiles + 2)));
  expect(applyEdit(over, setPlan({ plan: aPlan() }))).toBe(over);
  // one that has too many already can lose them one by one
  const more = sample(ownSection(PLAN, tiles(PLAN_LIMITS.tiles + 2), { plan: aPlan() }));
  expect(sectionIn(applyEdit(more, { type: 'remove-tile', dashboardId: 'd-1', tileId: 'q-0' })).tiles).toHaveLength(PLAN_LIMITS.tiles + 1);
  expect(sectionIn(applyEdit(more, setPlan({ plan: moved(3) }))).plan).toEqual(moved(3));
});

test('a house has at most so many floor plans, and they weigh at most so much together', () => {
  const house = (plans: number, plan: PlanView): HubLayout => deepFreeze(hubLayout([overview(null), board('d-1', [
    ...Array.from({ length: plans }, (_, i) => ownSection(`own:${i}`, [], { plan })), ownSection(PLAN, []),
  ]), board('d-p', [], { arrangement: { kind: 'panel' } })]));
  const more: LayoutEdit[] = [
    setPlan({ plan: aPlan() }),
    { type: 'add-section', dashboardId: 'd-1', section: ownSection('own:new', [], { plan: aPlan() }), index: 0 },
    { type: 'set-panel-plan', dashboardId: 'd-p', section: ownSection('own:new', [], { plan: aPlan() }) },
    { type: 'add-dashboard', dashboard: board('d-new', [ownSection('own:new', [], { plan: aPlan() })]) },
  ];
  const [some, full] = [house(PLAN_LIMITS.plans - 1, aPlan()), house(PLAN_LIMITS.plans, aPlan())];
  for (const edit of more) {
    expect([edit.type, housePlans(edited(some, edit)).plans]).toEqual([edit.type, PLAN_LIMITS.plans]);
    expect(applyEdit(full, edit)).toBe(full);
  }
  // what is there can still be changed and taken away
  expect(sectionIn(edited(full, setPlan({ sectionId: 'own:0', plan: moved(3) })), 'own:0').plan).toEqual(moved(3));
  expect(housePlans(edited(full, setPlan({ sectionId: 'own:0', plan: null }))).plans).toBe(PLAN_LIMITS.plans - 1);
  // eight that are as heavy as can be are just as much as a house takes; a house that is over it already takes less, and no more
  const over = house(PLAN_LIMITS.plans + 1, heavy(60 * 1024));
  expect(housePlans(over).bytes).toBeGreaterThan(PLAN_LIMITS.houseBytes);
  expect(sectionIn(applyEdit(over, setPlan({ sectionId: 'own:0', plan: heavy(59 * 1024) })), 'own:0').plan).toEqual(heavy(59 * 1024));
  expect(applyEdit(over, setPlan({ sectionId: 'own:0', plan: heavy(63 * 1024) }))).toBe(over);
});

test('a section and a dashboard that come with a floor plan are read as from the storage', () => {
  const lost = aSpot({ floor: 'f-gone' });
  const section = { ...aPlanSection('own:new'), tiles: [sensorTile('t-new', 'd1', 'measure_temperature', { at: [aSpot(), lost] })] };
  const loose = ownSection('own:loose', [sensorTile('t-loose', 'd1', 'measure_temperature', { at: [aSpot()] })]);
  const next = edited(edited(sample(), { type: 'add-section', dashboardId: 'd-1', section, index: 0 }), { type: 'add-dashboard', dashboard: board('d-new', [loose]) });
  expect(sectionIn(next, 'own:new').tiles[0]!.at).toEqual([aSpot()]);
  expect(sectionIn(next, 'own:loose').tiles[0]).not.toHaveProperty('at');
});

// ----- what is gone -----

test('forgetting a contact that is gone leaves the door, and one of a device takes its points along', () => {
  const layout = sample();
  const door = (next: HubLayout) => sectionIn(next).plan!.floors[0]!.doors[0]!;
  const { contact: _contact, ...plain } = door(layout);
  for (const refs of [['contact'], [valueRef('contact', 'alarm_contact')]]) {
    const next = edited(layout, { type: 'forget-gone', refs });
    expect(door(next)).toEqual(plain);
    expect(sectionIn(next).tiles).toEqual(sectionIn(layout).tiles);
    expect(next.names).not.toHaveProperty([refs[0]!]);
  }
  const lamp = edited(layout, { type: 'forget-gone', refs: ['lamp', ...tileRefs(sectionIn(layout).tiles[1]!)] });
  expect(tileIds(lamp, 'd-1', PLAN)).toEqual(['p-3', 'p-4', 'p-5', 'p-6']);
  expect(door(lamp)).toEqual(door(layout));
  expect(applyEdit(layout, { type: 'forget-gone', refs: ['nobody', flowRef('f9')] })).toBe(layout);
});

test('a tile layout without a place is the one it was', () => {
  const clock = tileLayout({ kind: 'widget', id: 'w-1', size: 'wide', widget: 'clock', settings: {} });
  const next = edited(sample(), { type: 'add-tiles', dashboardId: 'd-1', sectionId: PLAN, tiles: [clock] });
  expect(sectionIn(next).tiles.at(-1)).toEqual(clock);
});
