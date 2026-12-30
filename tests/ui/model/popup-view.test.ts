import { expect, test } from 'vitest';
import { generateDashboard } from '../../../src/dashboard/generate';
import { NO_ROOM, type PopupTarget, type Section, type TapAction } from '../../../src/dashboard/types';
import { toSnapshot } from '../../../src/homey/map';
import type { Device, HomeySnapshot } from '../../../src/homey/types';
import { t } from '../../../src/i18n';
import type { Block, BoardView } from '../../../src/layout/board';
import { OVERVIEW_ID, ROOMS_ID, roomBoardId, type HubLayout, type SectionLayout, type TileLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import type { PlanRoomTap } from '../../../src/plan/types';
import { findPopup, MAX_POPUPS, popupChoices, popupKey, popupTiles, roomBoard, type PopupSource } from '../../../src/ui/model/popup-view';
import { cap, device, snapshot } from '../../helpers/build';
import { board, heroSection, hubLayout, overview, ownSection, sensorTile } from '../../helpers/layout';
import { aFloor, aPlan, aSpot } from '../../helpers/plans';

const house = (): HomeySnapshot => toSnapshot(houseRaw('nl'));
/** One value per device: enough for a tile that is drawn. */
const sensor = (id: string, extra: Partial<Device> = {}): Device => device({ id, deviceClass: 'sensor', caps: [cap('measure_temperature', { value: 20 })], ...extra });
/** A hub with a device per tile of the layout, in a kitchen, with an attic nothing is in. */
function source(layout: HubLayout, here?: HomeySnapshot): PopupSource {
  const ids = layout.dashboards.flatMap((d) => (d.sections ?? []).flatMap((s) => s.tiles.map((tile) => (tile.spec.kind === 'flow' ? '' : `device-${tile.id}`))));
  const zones = { kitchen: { id: 'kitchen', name: 'Keuken', parentId: null, icon: 'kitchen' }, attic: { id: 'attic', name: 'Zolder', parentId: null, icon: 'attic' } };
  const found = here ?? snapshot(ids.map((id) => sensor(id, { zoneId: 'kitchen' })), { zones });
  return { layout, dashboard: generateDashboard(found, { grouping: layout.grouping ?? 'type', locale: t.locale }), snapshot: found, t };
}
const plain = (id: string, partial: Partial<TileLayout> = {}): TileLayout => sensorTile(id, `device-${id}`, 'measure_temperature', partial);
/** A tile whose tap opens a pop-up. */
const opens = (id: string, target: PopupTarget): TileLayout => plain(id, { tap: { do: 'popup', ...target } as TapAction });

const nameOf = (block: Block): string => (block.type === 'hero' ? block.id : block.section.id);
const stacked = (view: BoardView): string[] => {
  expect(view.right).toEqual([]);
  return view.left.map(nameOf);
};
const onlySection = (view: BoardView): Section => {
  const [first, ...rest] = view.left;
  if (first?.type !== 'section' || rest.length > 0 || view.right.length > 0) throw new Error('not one section');
  return first.section;
};

test('a whole dashboard has the chart that was chosen for its hero, and nothing else has one', () => {
  const layout = hubLayout([{ ...overview([heroSection('hero:main'), ownSection('own:a', [plain('t-1')])]), chart: 'battery' }, board('d-2', [])]);
  const chart = (target: PopupTarget) => findPopup(source(layout), target)!.chart;
  expect([chart({ boardId: OVERVIEW_ID }), chart({ boardId: 'd-2' }), chart({ boardId: OVERVIEW_ID, sectionId: 'own:a' }), chart({ zoneId: 'kitchen' })]).toEqual(['battery', null, null, null]);
});

test('the tiles of a pop-up are those of its sections, or the one of a dashboard of one tile', () => {
  const layout = hubLayout([
    overview([heroSection('hero:main'), ownSection('own:a', [plain('t-1'), plain('t-2')]), ownSection('own:b', [plain('t-3')], { column: 'right' })]),
    board('d-2', [ownSection('own:c', [plain('t-4')])], { arrangement: { kind: 'panel' } }),
  ]);
  const ids = (target: PopupTarget) => popupTiles(findPopup(source(layout), target)!).map((spec) => spec.id);
  expect([ids({ boardId: OVERVIEW_ID }), ids({ boardId: OVERVIEW_ID, sectionId: 'own:b' }), ids({ boardId: 'd-2' })]).toEqual([['t-1', 't-2', 't-3'], ['t-3'], ['t-4']]);
});

test('the tiles of a dashboard that is one floor plan are all of its tiles', () => {
  const plan = ownSection('own:c', [plain('t-4', { at: [aSpot()] }), plain('t-5')], { plan: aPlan() });
  const layout = hubLayout([overview([]), board('d-2', [plan], { arrangement: { kind: 'panel' } })]);
  expect(popupTiles(findPopup(source(layout), { boardId: 'd-2' })!).map((spec) => spec.id)).toEqual(['t-4', 't-5']);
});

// ----- one section -----

test('a section is that section alone, without its own heading and never as one row', () => {
  const layout = hubLayout([
    overview([ownSection('own:other', [plain('t-9')])]),
    board('d-2', [heroSection('hero:d-2'), ownSection('own:garden', [plain('t-1'), plain('t-2')], { name: 'Tuin', icon: 'yard', folded: true, column: 'right' })], { name: 'Buiten' }),
  ]);
  const view = findPopup(source(layout), { boardId: 'd-2', sectionId: 'own:garden' })!;
  const section = onlySection(view.board);
  expect(view).toMatchObject({ target: { boardId: 'd-2', sectionId: 'own:garden' }, kind: 'section', name: 'Tuin', icon: 'yard', under: 'Buiten', room: null });
  expect([section.id, section.tiles.map((spec) => spec.id), section.heading, 'folded' in section]).toEqual(['own:garden', ['t-1', 't-2'], false, false]);
  expect(view.section).toBe(section);
  expect(view.board).toMatchObject({ id: 'd-2' });
});

test('a section with a floor plan keeps its plan in a pop-up, by itself and with its dashboard', () => {
  const layout = hubLayout([overview([ownSection('own:garden', [plain('t-1', { at: [aSpot()] }), plain('t-2')], { plan: aPlan() })])]);
  const [alone, whole] = [{ boardId: OVERVIEW_ID, sectionId: 'own:garden' }, { boardId: OVERVIEW_ID }].map((target) => onlySection(findPopup(source(layout), target)!.board));
  for (const section of [alone!, whole!]) expect([section.plan, section.tiles.length]).toEqual([{ view: aPlan(), spots: { 't-1': [aSpot()] }, gone: [] }, 2]);
});

test('a title with values and a hidden count stay with the section; its name is the plain one', () => {
  const title = { text: 'Buiten {temp}', slots: {} };
  const layout = hubLayout([overview([ownSection('own:garden', [plain('t-1')], { name: 'Tuin', title, counter: false })])]);
  const view = findPopup(source(layout), { boardId: OVERVIEW_ID, sectionId: 'own:garden' })!;
  expect([view.name, view.section!.title, view.section!.counter]).toEqual(['Tuin', title, false]);
});

test('a section of the Overzicht that fills itself opens too, per kind of device and per room', () => {
  const byKind = findPopup(source(hubLayout([overview(null)]), house()), { boardId: OVERVIEW_ID, sectionId: 'type:lights' })!;
  expect([byKind.name, byKind.icon, byKind.under]).toEqual([t('section.lights'), 'lightbulb', t('nav.overview')]);
  expect(onlySection(byKind.board).tiles.length).toBeGreaterThan(0);
  const byRoom = source(hubLayout([overview(null)], { grouping: 'zone' }), house());
  expect(findPopup(byRoom, { boardId: OVERVIEW_ID, sectionId: 'own:zone:kitchen' })).toMatchObject({ kind: 'section', name: 'Keuken', icon: 'countertops' });
  expect(findPopup(byRoom, { boardId: OVERVIEW_ID, sectionId: 'type:lights' })).toBeNull();
});

test('a section that is hidden by its conditions now is there all the same', () => {
  const show = [{ value: { deviceId: 'device-t-1', capabilityId: 'measure_temperature' }, above: 90 }];
  const layout = hubLayout([overview([ownSection('own:a', [plain('t-1')], { show })])]);
  expect(onlySection(findPopup(source(layout), { boardId: OVERVIEW_ID, sectionId: 'own:a' })!.board).tiles).toHaveLength(1);
});

// ----- a whole dashboard -----

test('a dashboard stands in one column: the hero, what is on the left, what is on the right', () => {
  const batteries = [device({ id: 'pv', deviceClass: 'solarpanel', caps: [cap('measure_power', { value: 200 })] })];
  const layout = hubLayout([overview([]), board('d-2', [
    ownSection('own:r', [plain('t-1')], { column: 'right', folded: true }), ownSection('own:l', [plain('t-2')]), heroSection('hero:d-2', { main: { deviceId: 'pv', capabilityId: 'measure_power' }, line: null, stats: [], name: null }), ownSection('own:l2', []),
  ], { name: 'Buiten', icon: 'yard' })]);
  const view = findPopup(source(layout, snapshot([...batteries, sensor('device-t-1'), sensor('device-t-2')])), { boardId: 'd-2' })!;
  expect(view).toMatchObject({ kind: 'board', name: 'Buiten', icon: 'yard', under: null, section: null, room: null, target: { boardId: 'd-2' } });
  expect(stacked(view.board)).toEqual(['hero:d-2', 'own:l', 'own:l2', 'own:r']);
  // its sections are drawn as on the page: with their own heading, and as one row when they are collapsed
  expect(view.board.left[1]).not.toHaveProperty('section.heading');
  expect(view.board.left[3]).toMatchObject({ section: { folded: true } });
});

test('a hero with nothing to show takes no place', () => {
  const layout = hubLayout([overview([]), board('d-2', [heroSection('hero:d-2'), ownSection('own:l', [plain('t-1')])])]);
  expect(stacked(findPopup(source(layout), { boardId: 'd-2' })!.board)).toEqual(['own:l']);
});

test('a grid keeps the order of the grid, a panel its one tile', () => {
  const layout = hubLayout([
    overview([]),
    board('d-grid', [ownSection('own:r', [plain('t-1')], { column: 'right', span: 'full' }), ownSection('own:l', [plain('t-2')])], { arrangement: { kind: 'grid', columns: 3 } }),
    board('d-panel', [ownSection('own:panel:d-panel', [plain('t-3')], { name: null })], { arrangement: { kind: 'panel', hideHeader: true } }),
  ]);
  const grid = findPopup(source(layout), { boardId: 'd-grid' })!.board;
  expect(stacked(grid)).toEqual(['own:r', 'own:l']);
  expect([grid.arrangement, grid.blocks]).toEqual([undefined, undefined]);
  expect(findPopup(source(layout), { boardId: 'd-panel' })!.board.panel).toMatchObject({ sectionId: 'own:panel:d-panel', tile: { id: 't-3' }, missing: false });
});

test('the Overzicht that fills itself opens whole, with the widths chosen on a phone', () => {
  const tile = source(hubLayout([overview(null)]), house()).dashboard!.sections.find((section) => section.kind === 'lights')!.tiles[0]!;
  const phoneSize = (sizes: Record<string, 'single' | 'wide'>) => {
    const view = findPopup(source(hubLayout([{ ...overview(null), phoneSizes: sizes }]), house()), { boardId: OVERVIEW_ID })!;
    expect([view.name, view.icon, view.under]).toEqual([t('nav.overview'), 'dashboard', null]);
    expect(stacked(view.board)).toContain('type:lights');
    return view.board.left.flatMap((block) => (block.type === 'section' ? block.section.tiles : [])).find((spec) => spec.id === tile.id)!.phoneSize;
  };
  expect([phoneSize({ [tile.id]: 'single' }), phoneSize({ [tile.id]: 'wide' })]).toEqual(['single', 'wide']);
});

// ----- a room -----

test('a room has the tiles of its page and the room itself, also while the screen with the rooms is hidden', () => {
  const here = source(hubLayout([overview(null)], { rooms: false }), house());
  const view = findPopup(here, { zoneId: 'living' })!;
  const page = roomBoard('living', here.snapshot, t.locale);
  expect(view).toMatchObject({ kind: 'room', target: { zoneId: 'living' }, name: 'Woonkamer', icon: 'weekend', under: null, section: null, room: { id: 'living', name: 'Woonkamer' } });
  expect(view.board).toEqual({ id: roomBoardId('living'), left: [...page.left, ...page.right], right: [] });
  expect(page.right.length).toBeGreaterThan(0);
  expect(view.room!.deviceIds.length).toBeGreaterThan(1);
});

test('a room without devices is an empty pop-up, not one that is gone', () => {
  const here = source(hubLayout([overview([ownSection('own:a', [plain('t-1')])])]));
  expect(findPopup(here, { zoneId: 'attic' })).toMatchObject({ name: 'Zolder', icon: 'roofing', room: { id: 'attic', deviceIds: [] }, board: { left: [], right: [] } });
  expect(findPopup(here, { zoneId: NO_ROOM })).toMatchObject({ name: t('rooms.none'), room: { deviceIds: [] } });
});

// ----- what is gone -----

test('a dashboard, section or room that is gone, and a hero, are no pop-up', () => {
  const layout = hubLayout([overview([heroSection(), ownSection('own:a', [plain('t-1')])])]);
  const here = source(layout);
  const gone: PopupTarget[] = [
    { boardId: 'd-gone' }, { boardId: 'd-gone', sectionId: 'own:a' }, { boardId: OVERVIEW_ID, sectionId: 'own:gone' }, { boardId: OVERVIEW_ID, sectionId: 'hero:main' }, { boardId: ROOMS_ID }, { zoneId: 'cellar' }, { zoneId: 'toString' },
  ];
  expect(gone.map((target) => findPopup(here, target))).toEqual(gone.map(() => null));
  expect(findPopup(here, { boardId: OVERVIEW_ID, sectionId: 'own:a' })).not.toBeNull();
  // before the hub answered there is nothing to fill it with
  expect(findPopup({ ...source(hubLayout([overview(null)])), dashboard: null }, { boardId: OVERVIEW_ID })).toBeNull();
});

test('every target has a key of its own, whatever else a stored tap says', () => {
  const targets: PopupTarget[] = [{ boardId: 'a' }, { boardId: 'a', sectionId: 'own:b' }, { boardId: 'b' }, { zoneId: 'a' }, { zoneId: 'b' }];
  expect(new Set(targets.map(popupKey)).size).toBe(targets.length);
  expect(popupKey({ do: 'popup', boardId: 'a', sectionId: 'own:b' } as PopupTarget)).toBe(popupKey({ sectionId: 'own:b', boardId: 'a' }));
  expect(findPopup(source(hubLayout([overview([])])), { boardId: OVERVIEW_ID })!.key).toBe(popupKey({ boardId: OVERVIEW_ID }));
});

// ----- how deep -----

const A: PopupTarget = { boardId: 'd-a' }, B: PopupTarget = { boardId: 'd-b' }, C: PopupTarget = { boardId: 'd-c' }, D: PopupTarget = { boardId: 'd-d' };
/** Dashboards a to d, each with one section and in it a tile that opens what is said. */
function chain(taps: Partial<Record<'page' | 'a' | 'b' | 'c' | 'd', PopupTarget>>, folded: readonly string[] = []): PopupSource {
  const section = (id: 'page' | 'a' | 'b' | 'c' | 'd') => {
    const target = taps[id];
    return ownSection(`own:${id}`, [target ? opens(`t-${id}`, target) : plain(`t-${id}`)], folded.includes(id) ? { folded: true } : {});
  };
  return source(hubLayout([overview([section('page')]), ...(['a', 'b', 'c', 'd'] as const).map((id) => board(`d-${id}`, [section(id)]))]));
}

/** Whether this tap on this tile is one too many, as the choices say it; what is gone is no choice, and never too many. */
function tooDeep(from: PopupSource, tileId: string, target: PopupTarget): boolean {
  const choice = popupChoices(from, tileId).flatMap(({ choices }) => choices).find((one) => popupKey(one.target) === popupKey(target));
  expect(choice === undefined).toBe(findPopup(from, target) === null);
  return choice?.tooDeep ?? false;
}

test('three on top of each other is what there can be', () => {
  expect(MAX_POPUPS).toBe(3);
  const three = chain({ page: A, a: B });
  expect([tooDeep(three, 't-b', C), tooDeep(three, 't-page', D)]).toEqual([false, false]);
  const four = chain({ page: A, a: B, b: C });
  expect(tooDeep(four, 't-c', D)).toBe(true);
  expect(tooDeep(four, 't-c', { zoneId: 'kitchen' })).toBe(true);
  // wherever in the row the new tap is
  expect(tooDeep(chain({ a: B, b: C, c: D }), 't-page', A)).toBe(true);
  expect(tooDeep(chain({ page: A, b: C, c: D }), 't-a', B)).toBe(true);
});

test('what is open already is gone back to, so that is not deeper', () => {
  const round = chain({ page: A, a: B, b: C });
  expect([tooDeep(round, 't-b', A), tooDeep(round, 't-c', A), tooDeep(round, 't-c', B), tooDeep(round, 't-c', C)]).toEqual([false, false, false, false]);
});

test('the tap a tile has now does not count: it is the one that is replaced', () => {
  const now = chain({ page: A, a: B, b: C, c: D });
  expect(tooDeep(now, 't-b', { zoneId: 'kitchen' })).toBe(false);
  expect(tooDeep(now, 't-a', C)).toBe(false);
});

test('a dashboard nobody opens in a pop-up is a page: its tiles begin at the first', () => {
  expect(tooDeep(chain({ b: C, c: D }), 't-a', B)).toBe(false);
  expect(tooDeep(chain({ page: A, b: C, c: D }), 't-a', B)).toBe(true);
});

test('a target, dashboard or tile that is gone is no step', () => {
  expect(tooDeep(chain({ page: A, a: B, b: { boardId: 'd-gone' } }), 't-c', D)).toBe(false);
  expect(tooDeep(chain({ page: A, a: B, b: C }), 't-c', { boardId: 'd-gone' })).toBe(false);
  expect(tooDeep(chain({ page: A, a: B, b: C }), 't-gone', D)).toBe(false);
});

test('a collapsed section is a step in the first and second pop-up, and not in the third', () => {
  // the third pop-up shows its sections whole
  expect(tooDeep(chain({ page: A }, ['b']), 't-a', B)).toBe(false);
  expect(tooDeep(chain({ page: A, a: B }, ['c']), 't-b', C)).toBe(false);
  // a, b, the section of b
  expect(tooDeep(chain({ page: A, a: B }, ['b']), 't-b', C)).toBe(true);
  // the tiles of a section that is whole in the third pop-up are of that third
  expect(tooDeep(chain({ page: A, a: B, b: C }, ['c']), 't-c', D)).toBe(true);
  // on a page it is the first pop-up itself
  const page = chain({ a: B }, ['page']);
  expect([tooDeep(page, 't-page', A), tooDeep(chain({ a: B, b: C }, ['page']), 't-page', A)]).toEqual([false, true]);
});

test('a section that is opened by itself shows its tiles, also when it is collapsed on its dashboard', () => {
  const direct = chain({ page: A, a: { boardId: 'd-b', sectionId: 'own:b' } }, ['b']);
  expect([tooDeep(direct, 't-b', C), tooDeep(chain({ page: A, a: { boardId: 'd-b', sectionId: 'own:b' }, c: D }, ['b']), 't-b', C)]).toEqual([false, true]);
});

/** The same with what holding a tile or a double tap opens; `target` is the one asked about, of this gesture. */
function alsoDeep(taps: Parameters<typeof chain>[0], more: Record<string, Partial<Record<'hold' | 'double', PopupTarget>>>, tileId: string, gesture: 'tap' | 'hold' | 'double', target: PopupTarget): boolean {
  const from = chain(taps);
  for (const tile of from.layout.dashboards.flatMap(({ sections }) => (sections ?? []).flatMap(({ tiles }) => tiles))) {
    for (const [of, to] of Object.entries(more[tile.id] ?? {})) Object.assign(tile, { [of]: { do: 'popup', ...to } });
  }
  return popupChoices(from, tileId, gesture).flatMap(({ choices }) => choices).find((one) => popupKey(one.target) === popupKey(target))!.tooDeep;
}

test('a pop-up under holding or a double tap is a step like one under a tap', () => {
  // the page opens a with a tap, a tile in it b with a double tap, a tile in that c by holding
  const more = { 't-a': { double: B }, 't-b': { hold: C } };
  for (const gesture of ['tap', 'hold', 'double'] as const) {
    expect([gesture, alsoDeep({ page: A }, more, 't-c', gesture, D)]).toEqual([gesture, true]);
    expect([gesture, alsoDeep({ page: A }, { 't-a': { double: B } }, 't-c', gesture, D)]).toEqual([gesture, false]);
    // going round is no step
    for (const open of [A, B, C]) expect([gesture, open, alsoDeep({ page: A }, more, 't-c', gesture, open)]).toEqual([gesture, open, false]);
  }
  // and what comes after it counts
  expect([alsoDeep({}, more, 't-page', 'double', A), alsoDeep({}, { ...more, 't-c': { double: D } }, 't-page', 'double', A)]).toEqual([false, true]);
});

test('only the gesture that is asked about is replaced: the others of the same tile go on as they are', () => {
  // from the page to a, to b, to the section of a by itself: there the tile of a is on top a second time
  const again: PopupTarget = { boardId: 'd-a', sectionId: 'own:a' };
  expect(alsoDeep({ page: A, a: B, b: again }, {}, 't-a', 'hold', D)).toBe(true);
  expect(alsoDeep({ page: A, a: B, b: again }, {}, 't-a', 'tap', D)).toBe(false);
  expect([alsoDeep({ page: A, b: again }, { 't-a': { double: B } }, 't-a', 'tap', D), alsoDeep({ page: A, b: again }, { 't-a': { double: B } }, 't-a', 'double', D)]).toEqual([true, false]);
});

// ----- the list to choose from -----

/** A section with a floor plan whose rooms open what is said; one of them is on a second floor. */
const planned = (id: string, taps: Record<string, PlanRoomTap | undefined>, tiles: TileLayout[] = []): SectionLayout => ownSection(id, tiles, {
  plan: { floors: [aFloor('f-1'), aFloor('f-2', { rooms: Object.entries(taps).map(([room, tap]) => ({ id: room, name: room, shape: { x: 0, y: 0, w: 100, h: 100 }, ...(tap ? { tap } : {}) })) })] },
});
/** The dashboards of `chain`, with a floor plan of its own on the page, or on the dashboard it is said to be on. */
function withRooms(taps: Parameters<typeof chain>[0], rooms: Record<string, PlanRoomTap | undefined>, on: string = OVERVIEW_ID): PopupSource {
  const from = chain(taps);
  from.layout.dashboards.find(({ id }) => id === on)!.sections!.push(planned('own:plan', rooms));
  return from;
}
const roomTooDeep = (from: PopupSource, roomId: string, target: PopupTarget, sectionId = 'own:plan'): boolean =>
  popupChoices(from, { sectionId, roomId }).flatMap(({ choices }) => choices).find((one) => popupKey(one.target) === popupKey(target))!.tooDeep;
const opening = (target: PopupTarget): PlanRoomTap => ({ do: 'popup', ...target });

test('the name of a room on a floor plan that opens a pop-up is a step like the tap of a tile', () => {
  // the page, its room, a and b: what the tile in b opens is the third
  const from = withRooms({ a: B }, { garage: opening(A), hall: undefined });
  expect([tooDeep(from, 't-b', C), tooDeep(withRooms({ a: B, b: C }, { garage: opening(A) }), 't-c', D)]).toEqual([false, true]);
  // and so in the middle of a row
  expect(tooDeep(withRooms({ page: A, b: C }, { garage: opening(B) }, 'd-a'), 't-c', D)).toBe(true);
  expect(tooDeep(withRooms({ page: A, b: C }, {}, 'd-a'), 't-c', D)).toBe(false);
  // what does not open a pop-up is no step, and neither is what is gone
  for (const tap of [{ do: 'room' }, { do: 'nothing' }, { do: 'board', boardId: 'd-a' }, opening({ boardId: 'd-gone' })] satisfies PlanRoomTap[]) {
    expect([tap, tooDeep(withRooms({ a: B, b: C }, { garage: tap }), 't-c', D)]).toEqual([tap, false]);
  }
});

test('for a room it is said as well when a pop-up is one too many', () => {
  expect([roomTooDeep(withRooms({ a: B, b: C }, { garage: undefined }), 'garage', A), roomTooDeep(withRooms({ a: B, b: C, c: D }, { garage: undefined }), 'garage', A)]).toEqual([false, true]);
  const third = withRooms({ page: A, a: B, b: C }, { garage: undefined }, 'd-c');
  expect([roomTooDeep(third, 'garage', D), roomTooDeep(third, 'garage', { zoneId: 'kitchen' }), roomTooDeep(third, 'garage', A)]).toEqual([true, true, false]);
  // a room that is not there, or of another section, is on no page
  expect([roomTooDeep(third, 'gone', D), roomTooDeep(third, 'garage', D, 'own:c')]).toEqual([false, false]);
});

test('the tap a room has now does not count, and that of a room beside it does', () => {
  // a tile in a opens the floor plan again, and the garage is what leads to a: page, a, floor plan, b, c
  const from = withRooms({ a: { boardId: OVERVIEW_ID, sectionId: 'own:plan' }, b: C }, { garage: opening(A), hall: undefined });
  expect([roomTooDeep(from, 'garage', B), roomTooDeep(from, 'hall', B)]).toEqual([false, true]);
  // whatever the gesture that is said, a room has one tap
  expect(popupChoices(from, { sectionId: 'own:plan', roomId: 'garage' }, 'hold')).toEqual(popupChoices(from, { sectionId: 'own:plan', roomId: 'garage' }));
});

test('a floor plan that fills a dashboard opens as a whole, and its rooms and tiles are steps', () => {
  const panel = (rooms: Record<string, PlanRoomTap | undefined>, taps: Parameters<typeof chain>[0] = { page: A, b: C, c: D }) => {
    const from = chain(taps);
    Object.assign(from.layout.dashboards.find(({ id }) => id === 'd-a')!, { arrangement: { kind: 'panel', hideHeader: true }, sections: [planned('own:panel:d-a', rooms, [plain('t-a')])] });
    return from;
  };
  expect(roomTooDeep(panel({ garage: undefined }), 'garage', B, 'own:panel:d-a')).toBe(true);
  expect(roomTooDeep(panel({ garage: undefined }, { page: A, b: C }), 'garage', B, 'own:panel:d-a')).toBe(false);
  expect(tooDeep(panel({ garage: opening(B) }, { page: A, b: C }), 't-c', D)).toBe(true);
});

test('the choices are the same for a room as for a tile', () => {
  const from = withRooms({ page: A }, { garage: undefined });
  const named = (groups: ReturnType<typeof popupChoices>) => groups.map(({ id, name, choices }) => [id, name, choices.map(({ target, name: own, icon }) => [target, own, icon])]);
  expect(named(popupChoices(from, { sectionId: 'own:plan', roomId: 'garage' }))).toEqual(named(popupChoices(from, 't-page')));
});

test('the choices are every dashboard with its sections, and the rooms last', () => {
  const title = { text: 'Buiten {temp}', slots: {} };
  const layout = hubLayout([
    overview([heroSection(), ownSection('own:a', [plain('t-1')], { name: 'Lampen', icon: 'lightbulb', title })]),
    board('d-2', [ownSection('own:b', [], { name: 'Tuin' })], { name: 'Pop-ups', icon: 'yard', inBar: false }),
    board('d-panel', [ownSection('own:panel:d-panel', [plain('t-3')], { name: null })], { name: 'Klok', arrangement: { kind: 'panel' } }),
  ], { rooms: false });
  const whole = t('smart.tap.popupWhole');
  expect(popupChoices(source(layout), 't-1')).toEqual([
    { id: OVERVIEW_ID, name: t('nav.overview'), choices: [
      { target: { boardId: OVERVIEW_ID }, name: whole, icon: 'dashboard', tooDeep: false },
      { target: { boardId: OVERVIEW_ID, sectionId: 'own:a' }, name: 'Lampen', icon: 'lightbulb', tooDeep: false },
    ] },
    { id: 'd-2', name: 'Pop-ups', choices: [
      { target: { boardId: 'd-2' }, name: whole, icon: 'yard', tooDeep: false },
      { target: { boardId: 'd-2', sectionId: 'own:b' }, name: 'Tuin', icon: 'view_agenda', tooDeep: false },
    ] },
    { id: 'd-panel', name: 'Klok', choices: [{ target: { boardId: 'd-panel' }, name: whole, icon: 'dashboard', tooDeep: false }] },
    { id: ROOMS_ID, name: t('nav.rooms'), choices: [{ target: { zoneId: 'kitchen' }, name: 'Keuken', icon: 'countertops', tooDeep: false }] },
  ]);
});

test('the sections of an Overzicht that fills itself are among the choices, and what is in no room is no room', () => {
  const here = house();
  const loose = { ...here, devices: { ...here.devices, 'hall-lamp': { ...here.devices['hall-lamp']!, zoneId: null } } };
  const groups = popupChoices(source(hubLayout([overview(null)]), loose), 'kitchen-ceiling');
  expect(groups.map((group) => group.id)).toEqual([OVERVIEW_ID, ROOMS_ID]);
  expect(groups[0]!.choices.map((choice) => choice.name)).toContain(t('section.lights'));
  const rooms = groups[1]!.choices.map((choice) => ('zoneId' in choice.target ? choice.target.zoneId : null));
  expect([rooms.includes('living'), rooms.includes(NO_ROOM)]).toEqual([true, false]);
  // a hub without rooms has no such group
  expect(popupChoices(source(hubLayout([overview([])]), snapshot([])), 't-1').map((group) => group.id)).toEqual([OVERVIEW_ID]);
});

test('a panel opens whole only: what was a section before it became one is gone, for a tap and for the choices alike', () => {
  const inA: PopupTarget = { boardId: 'd-a', sectionId: 'own:a' };
  const columns = chain({ page: inA, a: B, b: C });
  const panel = structuredClone({ ...columns, t: null });
  panel.layout.dashboards.find(({ id }) => id === 'd-a')!.arrangement = { kind: 'panel' };
  const told = (from: PopupSource) => [
    findPopup(from, inA) !== null, popupChoices(from, 't-page').flatMap(({ choices }) => choices).some(({ target }) => popupKey(target) === popupKey(inA)),
    // from the page to it, to B, to C and to D
    tooDeep(from, 't-c', D),
  ];
  expect([told(columns), told({ ...panel, t })]).toEqual([[true, true, true], [false, false, false]]);
  expect(findPopup({ ...panel, t }, A)).not.toBeNull();
});

test('every choice says itself whether it is too deep', () => {
  const four = chain({ page: A, a: B, b: C }, ['d']);
  const page: PopupTarget = { boardId: OVERVIEW_ID }, itsSection: PopupTarget = { ...page, sectionId: 'own:page' };
  const sectionOf = (id: string): PopupTarget => ({ boardId: `d-${id}`, sectionId: `own:${id}` });
  const every = [page, itsSection, A, sectionOf('a'), B, sectionOf('b'), C, sectionOf('c'), D, sectionOf('d'), { zoneId: 'kitchen' }];
  const choices = (id: string) => popupChoices(four, id).flatMap((group) => group.choices);
  const deep = (id: string): PopupTarget[] => choices(id).filter((choice) => choice.tooDeep).map((choice) => choice.target);
  for (const id of ['t-page', 't-a', 't-b', 't-c', 't-d']) expect([id, choices(id).map((choice) => choice.target)]).toEqual([id, every]);
  expect(['t-page', 't-a', 't-b'].map(deep)).toEqual([[], [], []]);
  // it can only go back to what is open by then
  const open: PopupTarget[] = [A, B, C];
  expect(deep('t-c')).toEqual(every.filter((target) => !open.includes(target)));
  // its collapsed section is the first, and what goes on to b and c from there is one too many
  expect(deep('t-d')).toEqual([page, itsSection, A, sectionOf('a')]);
});

test('a dashboard for a small panel is not offered as a pop-up, and one that was chosen still opens', () => {
  const layout = hubLayout([overview([ownSection('own:a', [plain('t-1')])]), board('d-panel', [ownSection('own:p', [plain('t-2')])], { arrangement: { kind: 'pages' } })]);
  expect(popupChoices(source(layout), 't-1').map(({ id }) => id)).not.toContain('d-panel');
  expect(findPopup(source(layout), { boardId: 'd-panel' })).not.toBeNull();
});
