import { afterEach, expect, test, vi } from 'vitest';
import { applyEdit, newLayoutId, type LayoutEdit, type TilePatch } from '../../src/layout/edit';
import { photosIn } from '../../src/layout/photos';
import { createUndoStack } from '../../src/layout/undo';
import { defaultHubLayout, flowRef, LIMITS, valueRef, type BoardArrangement, type DashboardLayout, type HeroChoice, type HubLayout } from '../../src/layout/types';
import type { TileSpec } from '../../src/dashboard/types';
import { board, column, deepFreeze, flowTile, heroSection, hubLayout, overview, ownSection, sensorTile, tileIds, tileLayout } from '../helpers/layout';
import { listTile, OTHER_STORE, STORE } from '../helpers/lists';
import { album, backdrop, roomPhoto, withEveryPhoto } from '../helpers/photos';
import { BIG_NUMBER, ROUND_DIAL, withEveryTemplate } from '../helpers/templates';

afterEach(() => { vi.unstubAllGlobals(); });

/** Two boards: the overview with a hero and two sections left and one right, and "Buiten" with one section. */
const sample = (hero: HeroChoice | null = null): HubLayout => deepFreeze(hubLayout([
  overview([
    heroSection('hero:main', hero),
    ownSection('own:s-a', [sensorTile('t-1', 'd1'), sensorTile('t-2', 'd2'), sensorTile('t-3', 'd1')]),
    ownSection('own:s-b', [flowTile('t-4', 'f1')]),
    ownSection('own:s-c', [], { column: 'right' }),
  ]),
  board('d-buiten', [ownSection('own:s-x', [sensorTile('t-5', 'd1', 'measure_humidity', { source: 'value' })])], { name: 'Buiten' }),
], { known: ['d1'], names: { d1: 'Een', d2: 'Twee', [flowRef('f1')]: 'Flow' } }));

const tileMove = (tileId: string, toSectionId: string, index: number): LayoutEdit => ({ type: 'move-tile', dashboardId: 'overview', tileId, toSectionId, index });

test('moving a tile within a section and to another section', () => {
  expect(tileIds(applyEdit(sample(), tileMove('t-1', 'own:s-a', 2)), 'overview', 'own:s-a')).toEqual(['t-2', 't-3', 't-1']);
  expect(tileIds(applyEdit(sample(), tileMove('t-3', 'own:s-a', 0)), 'overview', 'own:s-a')).toEqual(['t-3', 't-1', 't-2']);
  const moved = applyEdit(sample(), tileMove('t-2', 'own:s-b', 0));
  expect(tileIds(moved, 'overview', 'own:s-a')).toEqual(['t-1', 't-3']);
  expect(tileIds(moved, 'overview', 'own:s-b')).toEqual(['t-2', 't-4']);
});

test('an index outside the section is kept within it', () => {
  expect(tileIds(applyEdit(sample(), tileMove('t-1', 'own:s-a', 99)), 'overview', 'own:s-a')).toEqual(['t-2', 't-3', 't-1']);
  expect(tileIds(applyEdit(sample(), tileMove('t-2', 'own:s-a', -5)), 'overview', 'own:s-a')).toEqual(['t-2', 't-1', 't-3']);
});

test('an edit that changes nothing or does not apply gives the same layout back', () => {
  const layout = sample();
  const edits: LayoutEdit[] = [
    tileMove('t-1', 'own:s-a', 0), tileMove('t-9', 'own:s-a', 0), tileMove('t-1', 'own:s-z', 0), tileMove('t-1', 'hero:main', 0),
    { type: 'remove-tile', dashboardId: 'd-nope', tileId: 't-1' },
    { type: 'add-tiles', dashboardId: 'overview', sectionId: 'hero:main', tiles: [sensorTile('t-9', 'd1')] },
    { type: 'add-tiles', dashboardId: 'overview', sectionId: 'own:s-a', tiles: [] },
    { type: 'set-tile', dashboardId: 'overview', tileId: 't-9', patch: { label: 'x' } },
    { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { label: '  ' } },
    { type: 'move-section', dashboardId: 'overview', sectionId: 'own:s-a', column: 'left', index: 1 },
    { type: 'set-section', dashboardId: 'overview', sectionId: 'own:s-a', name: 'own:s-a', icon: null },
    { type: 'remove-section', dashboardId: 'overview', sectionId: 'own:s-z' },
    { type: 'set-hero', dashboardId: 'd-buiten', hero: null },
    { type: 'set-dashboard', dashboardId: 'd-nope', name: 'x', icon: null },
    { type: 'move-dashboard', dashboardId: 'overview', index: -3 },
    { type: 'know', refs: ['d1'] },
    { type: 'forget-gone', refs: ['d-none'] },
  ];
  for (const edit of edits) expect([edit, applyEdit(layout, edit) === layout]).toEqual([edit, true]);
});

test('removing one copy of a device keeps its other copies', () => {
  const layout = applyEdit(sample(), { type: 'remove-tile', dashboardId: 'overview', tileId: 't-1' });
  expect(tileIds(layout, 'overview', 'own:s-a')).toEqual(['t-2', 't-3']);
  expect(tileIds(layout, 'd-buiten', 'own:s-x')).toEqual(['t-5']);
});

test('an edit on an automatic dashboard changes nothing', () => {
  const layout = deepFreeze(defaultHubLayout());
  const edits: LayoutEdit[] = [
    { type: 'remove-tile', dashboardId: 'overview', tileId: 't-1' },
    { type: 'add-tiles', dashboardId: 'overview', sectionId: 'type:lights', tiles: [sensorTile('t-9', 'd1')] },
    { type: 'add-section', dashboardId: 'overview', section: ownSection('own:s-n'), index: 0 },
    { type: 'set-hero', dashboardId: 'overview', hero: null },
  ];
  for (const edit of edits) expect([edit, applyEdit(layout, edit) === layout]).toEqual([edit, true]);
});

test('the overview can be renamed and moved in the rail while it is automatic', () => {
  const layout = applyEdit(applyEdit(deepFreeze(defaultHubLayout()), { type: 'set-dashboard', dashboardId: 'overview', name: ' Thuis ', icon: 'home' }),
    { type: 'add-dashboard', dashboard: board('d-n', []) });
  expect(layout.dashboards[0]).toEqual({ id: 'overview', name: 'Thuis', icon: 'home', sections: null });
  expect(applyEdit(layout, { type: 'move-dashboard', dashboardId: 'overview', index: 1 }).dashboards.map((d) => d.id)).toEqual(['d-n', 'overview']);
});

test('adding tiles goes to the end of the section', () => {
  const layout = applyEdit(sample(), { type: 'add-tiles', dashboardId: 'overview', sectionId: 'own:s-b', tiles: [sensorTile('t-8', 'd1'), sensorTile('t-9', 'd1')] });
  expect(tileIds(layout, 'overview', 'own:s-b')).toEqual(['t-4', 't-8', 't-9']);
});

test('a tile with an id that is already somewhere is refused', () => {
  const layout = sample();
  expect(applyEdit(layout, { type: 'add-tiles', dashboardId: 'overview', sectionId: 'own:s-b', tiles: [sensorTile('t-5', 'd1')] })).toBe(layout);
  expect(applyEdit(layout, { type: 'add-tiles', dashboardId: 'overview', sectionId: 'own:s-b', tiles: [sensorTile('t-8', 'd1'), sensorTile('t-8', 'd1')] })).toBe(layout);
});

test('a tile takes a new size, name, icon or choice', () => {
  const layout = applyEdit(sample(), { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { size: 'wide', label: ' Buiten ', icon: 'park' } });
  expect(layout.dashboards[0]!.sections![1]!.tiles[0]).toMatchObject({ id: 't-1', size: 'wide', label: 'Buiten', icon: 'park', source: 'device' });
});

test('a second hero on the same dashboard is refused', () => {
  const layout = sample();
  expect(applyEdit(layout, { type: 'add-section', dashboardId: 'overview', section: heroSection('hero:two'), index: 0 })).toBe(layout);
  const other = applyEdit(layout, { type: 'add-section', dashboardId: 'd-buiten', section: heroSection('hero:d-buiten'), index: 0 });
  expect(column(other, 'd-buiten', 'left')).toEqual(['hero:d-buiten', 'own:s-x']);
});

test('a section is added at its place in its column; an id in use is refused', () => {
  const layout = sample();
  const added = applyEdit(layout, { type: 'add-section', dashboardId: 'overview', section: ownSection('own:s-n'), index: 1 });
  expect(column(added, 'overview', 'left')).toEqual(['hero:main', 'own:s-n', 'own:s-a', 'own:s-b']);
  const last = applyEdit(layout, { type: 'add-section', dashboardId: 'overview', section: ownSection('own:s-n', [], { column: 'right' }), index: 99 });
  expect(column(last, 'overview', 'right')).toEqual(['own:s-c', 'own:s-n']);
  expect(applyEdit(layout, { type: 'add-section', dashboardId: 'd-buiten', section: ownSection('own:s-a'), index: 0 })).toBe(layout);
});

test('a removed section takes its tiles; moving a section to the other column', () => {
  const removed = applyEdit(sample(), { type: 'remove-section', dashboardId: 'overview', sectionId: 'own:s-a' });
  expect(column(removed, 'overview', 'left')).toEqual(['hero:main', 'own:s-b']);
  expect(JSON.stringify(removed)).not.toContain('"t-1"');
  const moved = applyEdit(sample(), { type: 'move-section', dashboardId: 'overview', sectionId: 'own:s-a', column: 'right', index: 0 });
  expect(column(moved, 'overview', 'right')).toEqual(['own:s-a', 'own:s-c']);
  expect(column(moved, 'overview', 'left')).toEqual(['hero:main', 'own:s-b']);
  const down = applyEdit(sample(), { type: 'move-section', dashboardId: 'overview', sectionId: 'own:s-a', column: 'left', index: 2 });
  expect(column(down, 'overview', 'left')).toEqual(['hero:main', 'own:s-b', 'own:s-a']);
});

test('names are trimmed to 60 characters and an empty name becomes null', () => {
  const long = 'é'.repeat(100);
  const layout = applyEdit(sample(), { type: 'set-section', dashboardId: 'overview', sectionId: 'own:s-a', name: `  ${long}`, icon: 'park' });
  expect(layout.dashboards[0]!.sections![1]).toMatchObject({ name: 'é'.repeat(LIMITS.nameLength), icon: 'park' });
  expect(applyEdit(layout, { type: 'set-section', dashboardId: 'overview', sectionId: 'own:s-a', name: '   ', icon: null }).dashboards[0]!.sections![1]).toMatchObject({ name: null, icon: null });
  expect(applyEdit(sample(), { type: 'add-dashboard', dashboard: board('d-n', [], { name: long }) }).dashboards[2]!.name).toBe('é'.repeat(60));
  expect(applyEdit(sample(), { type: 'add-section', dashboardId: 'overview', section: ownSection('own:s-n', [], { name: long }), index: 0 }).dashboards[0]!.sections![0]!.name).toBe('é'.repeat(60));
});

test('adding beyond the limits is refused', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => sensorTile(`t-m${i}`, 'd1'));
  const layout = sample();
  expect(applyEdit(layout, { type: 'add-tiles', dashboardId: 'overview', sectionId: 'own:s-b', tiles: many(LIMITS.tilesPerDashboard - 4) })).not.toBe(layout);
  expect(applyEdit(layout, { type: 'add-tiles', dashboardId: 'overview', sectionId: 'own:s-b', tiles: many(LIMITS.tilesPerDashboard - 3) })).toBe(layout);
  let boards: HubLayout = hubLayout([overview([])]);
  for (let i = 1; i < LIMITS.dashboards; i += 1) boards = applyEdit(boards, { type: 'add-dashboard', dashboard: board(`d-${i}`, []) });
  expect(boards.dashboards).toHaveLength(LIMITS.dashboards);
  expect(applyEdit(boards, { type: 'add-dashboard', dashboard: board('d-x', []) })).toBe(boards);
  let sections: HubLayout = hubLayout([overview([])]);
  for (let i = 0; i < LIMITS.sectionsPerDashboard; i += 1) sections = applyEdit(sections, { type: 'add-section', dashboardId: 'overview', section: ownSection(`own:s-${i}`), index: i });
  expect(sections.dashboards[0]!.sections).toHaveLength(LIMITS.sectionsPerDashboard);
  expect(applyEdit(sections, { type: 'add-section', dashboardId: 'overview', section: ownSection('own:s-x'), index: 0 })).toBe(sections);
});

test('the hero takes an own choice and goes back to automatic', () => {
  const choice: HeroChoice = { main: { deviceId: 'd1', capabilityId: 'tank_level' }, line: null, stats: [1, 2, 3, 4, 5].map((n) => ({ deviceId: `d${n}`, capabilityId: 'x' })), name: '  ' };
  const own = applyEdit(sample(), { type: 'set-hero', dashboardId: 'overview', hero: choice });
  expect(own.dashboards[0]!.sections![0]!.hero).toEqual({ ...choice, stats: choice.stats.slice(0, LIMITS.heroStats), name: null });
  expect(applyEdit(own, { type: 'set-hero', dashboardId: 'overview', hero: null }).dashboards[0]!.sections![0]!.hero).toBeNull();
});

test('the overview cannot be removed', () => {
  const layout = sample();
  expect(applyEdit(layout, { type: 'remove-dashboard', dashboardId: 'overview' })).toBe(layout);
  expect(applyEdit(layout, { type: 'remove-dashboard', dashboardId: 'd-buiten' }).dashboards.map((d) => d.id)).toEqual(['overview']);
});

test('a dashboard that is added is always an own one', () => {
  expect(applyEdit(sample(), { type: 'add-dashboard', dashboard: board('d-n', null) }).dashboards[2]).toMatchObject({ id: 'd-n', sections: [] });
  const layout = sample();
  expect(applyEdit(layout, { type: 'add-dashboard', dashboard: board('d-buiten', []) })).toBe(layout);
});

test('what the app knows grows without duplicates', () => {
  expect(applyEdit(sample(), { type: 'know', refs: ['d2', 'd1', 'd2', flowRef('f1')] }).known).toEqual(['d1', 'd2', 'flow:f1']);
});

test('forget-gone removes every tile of a gone device on every dashboard', () => {
  const layout = applyEdit(sample(), { type: 'forget-gone', refs: ['d1'] });
  expect(tileIds(layout, 'overview', 'own:s-a')).toEqual(['t-2']);
  expect(tileIds(layout, 'd-buiten', 'own:s-x')).toEqual([]);
  expect(layout.names).toEqual({ d2: 'Twee', [flowRef('f1')]: 'Flow' });
  expect(tileIds(applyEdit(sample(), { type: 'forget-gone', refs: [flowRef('f1')] }), 'overview', 'own:s-b')).toEqual([]);
});

test('forget-gone of one value removes only the tiles of that value', () => {
  const layout = applyEdit(sample(), { type: 'forget-gone', refs: [valueRef('d1', 'measure_humidity')] });
  expect(tileIds(layout, 'd-buiten', 'own:s-x')).toEqual([]);
  expect(tileIds(layout, 'overview', 'own:s-a')).toEqual(['t-1', 't-2', 't-3']);
  // a tile of the whole device is not a tile of one of its values
  expect(tileIds(applyEdit(sample(), { type: 'forget-gone', refs: [valueRef('d1', 'measure_temperature')] }), 'overview', 'own:s-a')).toEqual(['t-1', 't-2', 't-3']);
});

const ref = (deviceId: string, capabilityId: string) => ({ deviceId, capabilityId });

test('forget-gone sends the hero back to automatic when its main value is gone', () => {
  const choice: HeroChoice = { main: ref('d7', 'tank_level'), line: null, stats: [], name: 'Water' };
  expect(applyEdit(sample(choice), { type: 'forget-gone', refs: ['d7'] }).dashboards[0]!.sections![0]!.hero).toBeNull();
  expect(applyEdit(sample(choice), { type: 'forget-gone', refs: [valueRef('d7', 'tank_level')] }).dashboards[0]!.sections![0]!.hero).toBeNull();
});

test('forget-gone drops only a gone stat or line of an own hero', () => {
  const choice: HeroChoice = { main: ref('d7', 'tank_level'), line: ref('d8', 'time_to_go'), stats: [ref('d8', 'x'), { net: true }, ref('d9', 'x')], name: 'Water' };
  expect(applyEdit(sample(choice), { type: 'forget-gone', refs: ['d8'] }).dashboards[0]!.sections![0]!.hero)
    .toEqual({ main: ref('d7', 'tank_level'), line: null, stats: [{ net: true }, ref('d9', 'x')], name: 'Water' });
});

test('applyEdit never changes the layout it gets', () => {
  const layout = sample({ main: ref('d1', 'x'), line: null, stats: [], name: null });
  const before = JSON.stringify(layout);
  const edits: LayoutEdit[] = [
    tileMove('t-1', 'own:s-b', 0), { type: 'remove-tile', dashboardId: 'overview', tileId: 't-1' },
    { type: 'add-tiles', dashboardId: 'overview', sectionId: 'own:s-c', tiles: [sensorTile('t-8', 'd1')] },
    { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { label: 'x' } },
    { type: 'add-section', dashboardId: 'overview', section: ownSection('own:s-n'), index: 0 },
    { type: 'move-section', dashboardId: 'overview', sectionId: 'own:s-a', column: 'right', index: 0 },
    { type: 'set-section', dashboardId: 'overview', sectionId: 'own:s-a', name: 'x', icon: 'park' },
    { type: 'remove-section', dashboardId: 'overview', sectionId: 'own:s-a' },
    { type: 'set-hero', dashboardId: 'overview', hero: null },
    { type: 'add-dashboard', dashboard: board('d-n', []) }, { type: 'set-dashboard', dashboardId: 'd-buiten', name: 'x', icon: null },
    { type: 'move-dashboard', dashboardId: 'd-buiten', index: 0 }, { type: 'remove-dashboard', dashboardId: 'd-buiten' },
    { type: 'know', refs: ['d9'] }, { type: 'forget-gone', refs: ['d1'] },
  ];
  for (const edit of edits) expect([edit.type, applyEdit(layout, edit) !== layout]).toEqual([edit.type, true]);
  expect(JSON.stringify(layout)).toBe(before);
});

test('ids are unique and do not use randomUUID', () => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto), randomUUID: () => { throw new Error('only on a secure origin'); } });
  const ids = Array.from({ length: 1000 }, () => newLayoutId('t'));
  expect(new Set(ids).size).toBe(1000);
  for (const id of ids) expect(id).toMatch(/^t-[0-9a-z]{8}$/);
  expect(newLayoutId('s')).toMatch(/^s-/);
  expect(newLayoutId('d')).toMatch(/^d-/);
});

test('the chart of a hero is chosen per dashboard, also on the automatic Overzicht, which stays automatic', () => {
  const layout = defaultHubLayout();
  const chosen = applyEdit(layout, { type: 'set-chart', dashboardId: 'overview', chart: 'battery' });
  expect(chosen.dashboards[0]).toMatchObject({ id: 'overview', sections: null, chart: 'battery' });
  const none = applyEdit(chosen, { type: 'set-chart', dashboardId: 'overview', chart: null });
  expect(none.dashboards[0]).not.toHaveProperty('chart');
  expect(applyEdit(layout, { type: 'set-chart', dashboardId: 'nope', chart: 'solar' })).toEqual(layout);
});

test('another size on a laptop is the width on a phone too; a name changes neither', () => {
  const wide = applyEdit(sample(), { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { size: 'wide' } });
  const tile = wide.dashboards[0]!.sections![1]!.tiles[0]!;
  expect([tile.size, tile.phoneSize]).toEqual(['wide', 'wide']);
  const named = applyEdit(wide, { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { label: 'Binnen' } });
  expect(named.dashboards[0]!.sections![1]!.tiles[0]!.phoneSize).toBe('wide');
  const back = applyEdit(named, { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { size: 'single' } });
  expect(back.dashboards[0]!.sections![1]!.tiles[0]!.phoneSize).toBe('single');
});

test('the size a tile already has, chosen again, changes nothing: not its width on a phone either', () => {
  const phone = applyEdit(sample(), { type: 'set-phone-size', dashboardId: 'overview', tileId: 't-1', size: 'wide' });
  expect(phone.dashboards[0]!.sections![1]!.tiles[0]!.size).toBe('single');
  expect(applyEdit(phone, { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { size: 'single' } })).toBe(phone);
  const named = applyEdit(phone, { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { size: 'single', label: 'Binnen' } });
  expect(named.dashboards[0]!.sections![1]!.tiles[0]!).toMatchObject({ size: 'single', phoneSize: 'wide', label: 'Binnen' });
});

test('a width on a phone changes only the phone, follows what the kind can be, and keeps the automatic overview automatic', () => {
  const phone = applyEdit(sample(), { type: 'set-phone-size', dashboardId: 'overview', tileId: 't-2', size: 'wide' });
  const tile = phone.dashboards[0]!.sections![1]!.tiles[1]!;
  expect([tile.size, tile.phoneSize]).toEqual(['single', 'wide']);
  const flow = applyEdit(sample(), { type: 'set-phone-size', dashboardId: 'overview', tileId: 't-4', size: 'wide' });
  expect(flow.dashboards[0]!.sections![2]!.tiles[0]!.phoneSize).toBe('single');
  const automatic = deepFreeze(hubLayout([overview(null)]));
  const remembered = applyEdit(automatic, { type: 'set-phone-size', dashboardId: 'overview', tileId: 'd1:light', size: 'wide' });
  expect(remembered.dashboards[0]).toEqual({ id: 'overview', name: null, icon: null, sections: null, phoneSizes: { 'd1:light': 'wide' } });
  const again = applyEdit(remembered, { type: 'set-phone-size', dashboardId: 'overview', tileId: 'd1:light', size: 'single' });
  expect(again.dashboards[0]!.phoneSizes).toEqual({ 'd1:light': 'single' });
  const same = sample();
  expect(applyEdit(same, { type: 'set-phone-size', dashboardId: 'overview', tileId: 'nope', size: 'wide' })).toBe(same);
  expect(applyEdit(same, { type: 'set-phone-size', dashboardId: 'nope', tileId: 't-1', size: 'wide' })).toBe(same);
});

const window = [{ value: ref('raam', 'alarm_contact'), is: true }];
const smartTile = (sample: HubLayout) => sample.dashboards[0]!.sections![1]!.tiles[0]!;

test('set-tile sets conditions, an own tap and limits, and null takes them away', () => {
  const set = applyEdit(sample(), { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { show: window, tap: { do: 'rooms' }, limits: { measure_temperature: { warn: { above: 25 } } } } });
  expect(smartTile(set)).toMatchObject({ show: window, tap: { do: 'rooms' }, limits: { measure_temperature: { warn: { above: 25 } } } });
  const gone = applyEdit(set, { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { show: null, tap: null, limits: null } });
  expect(gone).toEqual(sample());
  expect(applyEdit(set, { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { show: [] } }).dashboards[0]!.sections![1]!.tiles[0]).not.toHaveProperty('show');
});

test('another main value, or a value taken off the tile, takes its limits along', () => {
  const limits = { measure_temperature: { warn: { above: 25 } }, measure_humidity: { alarm: { above: 80 } } };
  const set = applyEdit(sample(), { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { limits } });
  expect(smartTile(set).limits).toEqual({ measure_temperature: limits.measure_temperature });
  const spec = { ...sensorTile('t-1', 'd1').spec, capabilityId: 'measure_humidity' } as TileSpec;
  expect(smartTile(applyEdit(set, { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { spec } }))).not.toHaveProperty('limits');
  const multi: TileSpec = { kind: 'multi', id: 't-1', deviceId: 'd1', size: 'wide', capabilityIds: ['measure_temperature', 'measure_humidity'] };
  const both = applyEdit(applyEdit(sample(), { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { spec: multi } }), { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { limits } });
  expect(smartTile(both).limits).toEqual(limits);
  const one = applyEdit(both, { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { spec: { ...multi, capabilityIds: ['measure_humidity'] } } });
  expect(smartTile(one).limits).toEqual({ measure_humidity: limits.measure_humidity });
});

test('a flow or widget never gets a tap of its own', () => {
  const flow = applyEdit(sample(), { type: 'set-tile', dashboardId: 'overview', tileId: 't-4', patch: { tap: { do: 'rooms' }, show: window } });
  expect(flow.dashboards[0]!.sections![2]!.tiles[0]).toMatchObject({ show: window });
  expect(flow.dashboards[0]!.sections![2]!.tiles[0]).not.toHaveProperty('tap');
});

test('set-section-show sets and takes away the conditions of a section, never of the hero, never on the tile itself', () => {
  const show = (layout: HubLayout, at: number) => layout.dashboards[0]!.sections![at]!.show;
  const set = applyEdit(sample(), { type: 'set-section-show', dashboardId: 'overview', sectionId: 'own:s-a', show: [{ self: 'active' }, ...window] });
  expect(show(set, 1)).toEqual(window);
  expect(applyEdit(set, { type: 'set-section-show', dashboardId: 'overview', sectionId: 'own:s-a', show: null })).toEqual(sample());
  const plain = sample();
  expect(applyEdit(plain, { type: 'set-section-show', dashboardId: 'overview', sectionId: 'hero:main', show: window })).toBe(plain);
  const automatic = deepFreeze(defaultHubLayout());
  expect(applyEdit(automatic, { type: 'set-section-show', dashboardId: 'overview', sectionId: 'own:s-a', show: window })).toBe(automatic);
});

test('forget-gone takes the conditions on a gone device, and a tap of a gone flow, but not the tile', () => {
  const tapped = applyEdit(applyEdit(sample(), { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { show: [...window, { self: 'active' }], tap: { do: 'flow', flowId: 'f1', flowKind: 'flow' } } }),
    { type: 'set-section-show', dashboardId: 'overview', sectionId: 'own:s-a', show: window });
  const forgot = applyEdit(tapped, { type: 'forget-gone', refs: ['raam'] });
  expect(smartTile(forgot).show).toEqual([{ self: 'active' }]);
  expect(forgot.dashboards[0]!.sections![1]).not.toHaveProperty('show');
  expect(smartTile(applyEdit(tapped, { type: 'forget-gone', refs: [valueRef('raam', 'alarm_contact')] })).show).toEqual([{ self: 'active' }]);
  const flowGone = applyEdit(tapped, { type: 'forget-gone', refs: [flowRef('f1')] });
  expect(smartTile(flowGone)).not.toHaveProperty('tap');
  expect(tileIds(flowGone, 'overview', 'own:s-a')).toEqual(['t-1', 't-2', 't-3']);
});

// ----- holding, a double tap, and on which screens -----

const setTile = (layout: HubLayout, tileId: string, patch: TilePatch): HubLayout => applyEdit(layout, { type: 'set-tile', dashboardId: 'overview', tileId, patch });

test('set-tile sets what holding and a double tap do and on which screens a tile belongs, and null takes them away', () => {
  const chosen: TilePatch = { hold: { do: 'self' }, double: { do: 'popup', zoneId: 'z-1' }, screens: ['laptop', 'wall', 'wall'] };
  const set = setTile(sample(), 't-1', chosen);
  expect(smartTile(set)).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { hold: { do: 'self' }, double: { do: 'popup', zoneId: 'z-1' }, screens: ['wall', 'laptop'] }));
  // the same again is no step to undo
  expect(setTile(set, 't-1', chosen)).toBe(set);
  // one of them leaves the others, and so does another tap or size
  expect(smartTile(setTile(set, 't-1', { hold: { do: 'nothing' } }))).toMatchObject({ hold: { do: 'nothing' }, double: { do: 'popup', zoneId: 'z-1' }, screens: ['wall', 'laptop'] });
  expect(smartTile(setTile(set, 't-1', { tap: { do: 'rooms' }, size: 'wide' }))).toMatchObject({ tap: { do: 'rooms' }, hold: { do: 'self' }, screens: ['wall', 'laptop'] });
  expect(smartTile(setTile(set, 't-1', { double: null }))).not.toHaveProperty('double');
  expect(setTile(set, 't-1', { hold: null, double: null, screens: null })).toEqual(sample());
  // every screen, or none, is no choice
  for (const screens of [[], ['phone', 'tablet', 'wall', 'laptop']] as TilePatch['screens'][]) expect(setTile(set, 't-1', { screens: screens! }).dashboards[0]!.sections![1]!.tiles[0]).not.toHaveProperty('screens');
});

test('a flow button gets no gesture of its own, but can belong on some screens; a tile that becomes a widget loses its gestures', () => {
  const flow = setTile(sample(), 't-4', { hold: { do: 'rooms' }, double: { do: 'open' }, screens: ['phone'] });
  expect(flow.dashboards[0]!.sections![2]!.tiles[0]).toEqual({ ...flowTile('t-4', 'f1'), screens: ['phone'] });
  const set = setTile(sample(), 't-1', { hold: { do: 'open' }, screens: ['phone'] });
  const widget = setTile(set, 't-1', { spec: { kind: 'widget', id: 't-1', size: 'single', widget: 'clock', settings: {} } });
  expect(smartTile(widget)).not.toHaveProperty('hold');
  expect(smartTile(widget).screens).toEqual(['phone']);
});

test('a tile with them that is moved, or put on a dashboard for one tile, keeps them', () => {
  const tile = sensorTile('t-9', 'd1', 'measure_temperature', { hold: { do: 'self' }, double: { do: 'open' }, screens: ['wall'] });
  const set = setTile(sample(), 't-1', { hold: { do: 'self' }, screens: ['wall'] });
  expect(applyEdit(set, tileMove('t-1', 'own:s-c', 0)).dashboards[0]!.sections![3]!.tiles[0]).toEqual(smartTile(set));
  const panel = deepFreeze(hubLayout([overview(null), board('d-1', [], { arrangement: { kind: 'panel' } })]));
  expect(applyEdit(panel, { type: 'set-panel-tile', dashboardId: 'd-1', tile }).dashboards[1]!.sections![0]!.tiles).toEqual([tile]);
});

test('set-section-screens says on which screens a section belongs, never the hero', () => {
  const screens = (layout: HubLayout, at: number) => layout.dashboards[0]!.sections![at]!.screens;
  const choose = (layout: HubLayout, sectionId: string, chosen: ('phone' | 'tablet' | 'wall' | 'laptop')[] | null): HubLayout =>
    applyEdit(layout, { type: 'set-section-screens', dashboardId: 'overview', sectionId, screens: chosen });
  const set = choose(sample(), 'own:s-a', ['laptop', 'phone']);
  expect(screens(set, 1)).toEqual(['phone', 'laptop']);
  // the same choice is the same layout, whatever was set after it
  const shown = applyEdit(set, { type: 'set-section-show', dashboardId: 'overview', sectionId: 'own:s-a', show: window });
  expect([choose(set, 'own:s-a', ['phone', 'laptop']), choose(shown, 'own:s-a', ['laptop', 'phone'])]).toEqual([set, shown]);
  expect(choose(shown, 'own:s-a', ['laptop', 'phone'])).toBe(shown);
  expect(choose(set, 'own:s-a', null)).toEqual(sample());
  expect(choose(set, 'own:s-a', ['phone', 'tablet', 'wall', 'laptop'])).toEqual(sample());
  const plain = sample();
  expect([choose(plain, 'hero:main', ['phone']), choose(plain, 'own:nope', ['phone']), choose(plain, 'own:s-a', null)].map((layout) => layout === plain)).toEqual([true, true, true]);
  // how a section is shown and its title leave it
  const other = applyEdit(applyEdit(set, { type: 'set-section-display', dashboardId: 'overview', sectionId: 'own:s-a', span: 2 }), { type: 'set-section', dashboardId: 'overview', sectionId: 'own:s-a', name: 'Klimaat', icon: null });
  expect(screens(other, 1)).toEqual(['phone', 'laptop']);
});

test('forget-gone takes a hold and a double tap of a gone flow, but not those of another, nor the tile', () => {
  const start = (flowId: string) => ({ do: 'flow', flowId, flowKind: 'flow' }) as const;
  const set = setTile(setTile(sample(), 't-1', { hold: start('f1'), double: start('f2'), screens: ['wall'] }), 't-2', { hold: start('f2'), double: start('f1') });
  const [first, second] = applyEdit(set, { type: 'forget-gone', refs: [flowRef('f1')] }).dashboards[0]!.sections![1]!.tiles;
  expect(first).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { double: start('f2'), screens: ['wall'] }));
  expect(second).toEqual(sensorTile('t-2', 'd2', 'measure_temperature', { hold: start('f2') }));
});

// ----- texts with values -----

const greeting = { text: 'Hallo, buiten {out}', slots: { out: { deviceId: 'd1' } } };

test('set-greeting sets the greeting of a dashboard and takes it away, also of the overview that fills itself', () => {
  for (const start of [sample(), deepFreeze(defaultHubLayout())]) {
    const set = applyEdit(start, { type: 'set-greeting', dashboardId: 'overview', greeting });
    expect(set.dashboards[0]).toEqual({ ...start.dashboards[0], greeting });
    expect(set.dashboards.slice(1)).toEqual(start.dashboards.slice(1));
    expect(applyEdit(set, { type: 'set-greeting', dashboardId: 'overview', greeting: structuredClone(greeting) })).toBe(set);
    expect(applyEdit(set, { type: 'set-greeting', dashboardId: 'overview', greeting: null })).toEqual(start);
    expect(applyEdit(start, { type: 'set-greeting', dashboardId: 'overview', greeting: null })).toBe(start);
    expect(applyEdit(start, { type: 'set-greeting', dashboardId: 'd-nope', greeting })).toBe(start);
  }
});

test('a greeting that is too long does not get in, and leaves the one there was', () => {
  const set = applyEdit(sample(), { type: 'set-greeting', dashboardId: 'd-buiten', greeting });
  expect(applyEdit(set, { type: 'set-greeting', dashboardId: 'd-buiten', greeting: { text: 'x'.repeat(161) } })).toBe(set);
  const added = applyEdit(sample(), { type: 'add-dashboard', dashboard: board('d-n', [], { greeting: { text: 'x'.repeat(161) } }) });
  expect(added.dashboards[2]).toEqual(board('d-n', []));
  expect(applyEdit(sample(), { type: 'add-dashboard', dashboard: board('d-n', [], { greeting }) }).dashboards[2]).toEqual(board('d-n', [], { greeting }));
});

test('set-section without a title or a counter leaves them, and null takes them away', () => {
  const name = { type: 'set-section', dashboardId: 'overview', sectionId: 'own:s-a', name: 'Licht', icon: 'lightbulb' } as const;
  const title = { text: 'Licht: {on} van {count}' };
  const at = (layout: HubLayout) => layout.dashboards[0]!.sections![1]!;
  const set = applyEdit(sample(), { ...name, title, counter: false });
  expect(at(set)).toEqual({ ...at(sample()), name: 'Licht', icon: 'lightbulb', title, counter: false });
  expect(at(applyEdit(set, { ...name, name: 'Lampen' }))).toEqual({ ...at(set), name: 'Lampen' });
  expect(at(applyEdit(set, { ...name, title: null }))).toEqual({ ...at(sample()), name: 'Licht', icon: 'lightbulb', counter: false });
  expect(at(applyEdit(set, { ...name, counter: null }))).toEqual({ ...at(sample()), name: 'Licht', icon: 'lightbulb', title });
  expect(applyEdit(set, { ...name, title: { ...title }, counter: false })).toBe(set);
  // too long: the title there was stays
  expect(at(applyEdit(set, { ...name, name: 'Lampen', title: { text: 'x'.repeat(121) } }))).toEqual({ ...at(set), name: 'Lampen' });
});

test('a hero has no title and no counter', () => {
  const layout = applyEdit(sample(), { type: 'set-section', dashboardId: 'overview', sectionId: 'hero:main', name: 'Accu', icon: null, title: { text: '{time}' }, counter: false });
  expect(layout.dashboards[0]!.sections![0]).toEqual({ ...sample().dashboards[0]!.sections![0], name: 'Accu' });
});

test('an own hero and a new section keep their texts, except one that is too long', () => {
  const long = { text: 'x'.repeat(121) };
  const nameText = { text: 'Accu {net}', slots: { out: { deviceId: 'd1' } } };
  const choice: HeroChoice = { main: { deviceId: 'd1', capabilityId: 'tank_level' }, line: null, stats: [], name: 'Accu' };
  const hero = (layout: HubLayout) => layout.dashboards[0]!.sections![0]!.hero;
  expect(hero(applyEdit(sample(), { type: 'set-hero', dashboardId: 'overview', hero: { ...choice, nameText, lineText: { text: 'Nog {line}' } } }))).toEqual({ ...choice, nameText, lineText: { text: 'Nog {line}' } });
  expect(hero(applyEdit(sample(), { type: 'set-hero', dashboardId: 'overview', hero: { ...choice, nameText: long, lineText: long } }))).toEqual(choice);
  const add = (section: ReturnType<typeof ownSection>) => applyEdit(sample(), { type: 'add-section', dashboardId: 'd-buiten', section, index: 9 }).dashboards[1]!.sections!.at(-1);
  expect(add(ownSection('own:s-n', [], { title: nameText, counter: false }))).toEqual(ownSection('own:s-n', [], { title: nameText, counter: false }));
  expect(add(ownSection('own:s-n', [], { title: long }))).toEqual(ownSection('own:s-n'));
  expect(add(heroSection('hero:d-buiten', { ...choice, nameText: long }))).toEqual(heroSection('hero:d-buiten', choice));
});

// ----- collapsed, and outside the bar -----

test('collapsing a section and back leaves how its heading is shown', () => {
  const at = (layout: HubLayout) => layout.dashboards[0]!.sections![1]!;
  const set = (folded: boolean): LayoutEdit => ({ type: 'set-section-display', dashboardId: 'overview', sectionId: 'own:s-a', folded });
  const before = applyEdit(sample(), { type: 'set-section-display', dashboardId: 'overview', sectionId: 'own:s-a', heading: false });
  const folded = applyEdit(before, set(true));
  expect(at(folded)).toEqual({ ...at(before), folded: true });
  expect(applyEdit(folded, set(true))).toBe(folded);
  // the other choices leave it
  expect(at(applyEdit(folded, { type: 'set-section-display', dashboardId: 'overview', sectionId: 'own:s-a', heading: true, span: 2 }))).toEqual({ ...at(sample()), folded: true, span: 2 });
  expect(applyEdit(folded, set(false))).toEqual(before);
  expect(applyEdit(before, set(false))).toBe(before);
});

test('a section that is shown as it was is the same layout, whatever else it has', () => {
  const layout = deepFreeze(hubLayout([overview([
    ownSection('own:s-a', [], { span: 2, heading: false, title: { text: '{time}' }, counter: false, show: [{ value: { deviceId: 'd1', capabilityId: 'onoff' }, is: true }] }),
  ])]));
  for (const edit of [{ span: 2 }, { heading: false }, { frame: true }, { folded: false }, {}] as const) {
    expect([edit, applyEdit(layout, { type: 'set-section-display', dashboardId: 'overview', sectionId: 'own:s-a', ...edit }) === layout]).toEqual([edit, true]);
  }
});

test('a hero cannot be collapsed: the same layout', () => {
  const layout = sample();
  for (const folded of [true, false]) expect(applyEdit(layout, { type: 'set-section-display', dashboardId: 'overview', sectionId: 'hero:main', folded })).toBe(layout);
});

test('a dashboard goes out of the bar and back in; the overview never goes', () => {
  const layout = sample();
  const hidden = applyEdit(layout, { type: 'set-in-bar', dashboardId: 'd-buiten', shown: false });
  expect(hidden.dashboards[1]).toEqual({ ...layout.dashboards[1], inBar: false });
  expect(applyEdit(hidden, { type: 'set-in-bar', dashboardId: 'd-buiten', shown: false })).toBe(hidden);
  expect(applyEdit(hidden, { type: 'set-in-bar', dashboardId: 'd-buiten', shown: true })).toEqual(layout);
  expect(applyEdit(layout, { type: 'set-in-bar', dashboardId: 'd-buiten', shown: true })).toBe(layout);
  // the greeting it has already stays the same layout, also when something came after it
  const greeted = applyEdit(applyEdit(layout, { type: 'set-greeting', dashboardId: 'd-buiten', greeting }), { type: 'set-in-bar', dashboardId: 'd-buiten', shown: false });
  expect(applyEdit(greeted, { type: 'set-greeting', dashboardId: 'd-buiten', greeting: structuredClone(greeting) })).toBe(greeted);
  for (const shown of [true, false]) {
    expect(applyEdit(layout, { type: 'set-in-bar', dashboardId: 'overview', shown })).toBe(layout);
    expect(applyEdit(layout, { type: 'set-in-bar', dashboardId: 'd-nope', shown })).toBe(layout);
  }
});

// ----- photos -----

const photographed = (): HubLayout => deepFreeze(withEveryPhoto());
const manySections = (count: number): HubLayout => deepFreeze(hubLayout([overview(Array.from({ length: 6 }, (_, i) => ownSection(`own:s-${i}`, [], i < count ? { backdrop: backdrop(`foto-${i}`) } : {})))]));

test('a photo goes behind a dashboard and away again, also behind the overview that fills itself, which stays automatic', () => {
  const layout = deepFreeze(hubLayout([overview(null), board('d-1', [])]));
  const next = applyEdit(layout, { type: 'set-backdrop', dashboardId: 'overview', backdrop: backdrop('meer', { veil: 40 }) });
  expect(next).toEqual(hubLayout([{ ...overview(null), backdrop: backdrop('meer', { veil: 40 }) }, board('d-1', [])]));
  expect(applyEdit(deepFreeze(next), { type: 'set-backdrop', dashboardId: 'overview', backdrop: null })).toEqual(layout);
  expect(applyEdit(next, { type: 'set-backdrop', dashboardId: 'overview', backdrop: null }).dashboards[0]).not.toHaveProperty('backdrop');
});

test('what stands behind every dashboard changes together with that of one, and only when it is said', () => {
  const layout = photographed();
  const everywhere = applyEdit(layout, { type: 'set-backdrop', dashboardId: 'd-1', backdrop: null, all: backdrop('duinen') });
  expect([everywhere.dashboards[1]!.backdrop, everywhere.backdrop]).toEqual([undefined, backdrop('duinen')]);
  expect(everywhere.dashboards[0]).toBe(layout.dashboards[0]);
  const back = applyEdit(everywhere, { type: 'set-backdrop', dashboardId: 'd-1', backdrop: backdrop('duinen'), all: null });
  expect([back.dashboards[1]!.backdrop, Object.hasOwn(back, 'backdrop')]).toEqual([backdrop('duinen'), false]);
  expect(applyEdit(layout, { type: 'set-backdrop', dashboardId: 'd-1', backdrop: null }).backdrop).toEqual(layout.backdrop);
});

test('a photo goes behind a section and away again, never behind a hero', () => {
  const layout = photographed();
  const at = (next: HubLayout, id: string) => next.dashboards[1]!.sections!.find((section) => section.id === id)!;
  const next = applyEdit(layout, { type: 'set-section-backdrop', dashboardId: 'd-1', sectionId: 'own:b', backdrop: backdrop('bos', { phone: false }) });
  expect(at(next, 'own:b').backdrop).toEqual(backdrop('bos', { phone: false }));
  expect(at(next, 'own:a')).toBe(at(layout, 'own:a'));
  expect(at(applyEdit(next, { type: 'set-section-backdrop', dashboardId: 'd-1', sectionId: 'own:a', backdrop: null }), 'own:a')).not.toHaveProperty('backdrop');
  expect(applyEdit(layout, { type: 'set-section-backdrop', dashboardId: 'd-1', sectionId: 'hero:d-1', backdrop: backdrop('bos') })).toBe(layout);
});

test('a fifth section of a dashboard gets no photo; one that has a photo can get another', () => {
  const set = (layout: HubLayout, sectionId: string) => applyEdit(layout, { type: 'set-section-backdrop', dashboardId: 'overview', sectionId, backdrop: backdrop('bos') });
  const full = manySections(4);
  expect(set(full, 'own:s-4')).toBe(full);
  expect(set(full, 'own:s-3').dashboards[0]!.sections![3]!.backdrop).toEqual(backdrop('bos'));
  expect(set(manySections(3), 'own:s-3').dashboards[0]!.sections![3]!.backdrop).toEqual(backdrop('bos'));
});

test('a photo in the place of the icon leaves the own icon, another icon takes the photo away', () => {
  const tileOf = (layout: HubLayout) => layout.dashboards[1]!.sections![1]!.tiles[0]!;
  const patch = (layout: HubLayout, change: TilePatch) => tileOf(applyEdit(layout, { type: 'set-tile', dashboardId: 'd-1', tileId: 't-1', patch: change }));
  const layout = photographed();
  expect(patch(layout, { photo: 'asset:lamp' })).toMatchObject({ icon: 'park', photo: 'asset:lamp' });
  expect(patch(layout, { photo: null })).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { icon: 'park' }));
  expect(patch(layout, { icon: 'cabin' })).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { icon: 'cabin' }));
  expect(patch(layout, { icon: null })).toEqual(sensorTile('t-1', 'd1', 'measure_temperature'));
  expect(patch(layout, { icon: 'cabin', photo: 'asset:lamp' })).toMatchObject({ icon: 'cabin', photo: 'asset:lamp' });
  expect(patch(layout, { label: 'Hanglamp', cols: 3 })).toMatchObject({ icon: 'park', photo: 'asset:hanglamp', cols: 3 });
});

test('a tile that cannot have a photo does not get one', () => {
  const tank = tileLayout({ kind: 'tank', id: 't-1', deviceId: 'd', size: 'single', levelCapabilityId: null, volumeCapabilityId: null, capacityCapabilityId: null });
  const layout = deepFreeze(hubLayout([overview([ownSection('own:a', [tank, flowTile('t-2', 'f1')])])]));
  for (const tileId of ['t-1', 't-2']) expect(applyEdit(layout, { type: 'set-tile', dashboardId: 'overview', tileId, patch: { photo: 'asset:lamp' } })).toBe(layout);
});

test('a room gets a photo, another one, and none', () => {
  const layout = deepFreeze(hubLayout([overview(null)]));
  const one = deepFreeze(applyEdit(layout, { type: 'set-room-photo', roomId: 'z-1', photo: roomPhoto('keuken') }));
  expect(one).toEqual(hubLayout([overview(null)], { roomPhotos: { 'z-1': roomPhoto('keuken') } }));
  const two = deepFreeze(applyEdit(one, { type: 'set-room-photo', roomId: 'z-2', photo: roomPhoto('zolder', { page: false }) }));
  expect(applyEdit(two, { type: 'set-room-photo', roomId: 'z-1', photo: roomPhoto('fornuis') }).roomPhotos).toEqual({ 'z-1': roomPhoto('fornuis'), 'z-2': roomPhoto('zolder', { page: false }) });
  expect(applyEdit(two, { type: 'set-room-photo', roomId: 'z-1', photo: null }).roomPhotos).toEqual({ 'z-2': roomPhoto('zolder', { page: false }) });
  expect(applyEdit(one, { type: 'set-room-photo', roomId: 'z-1', photo: null })).not.toHaveProperty('roomPhotos');
});

test('an album is added at the end, replaced in its place and thrown away; a twenty-first is not added', () => {
  const layout = deepFreeze(hubLayout([overview(null)], { albums: [album('a-1', 'Een', 'zee'), album('a-2', 'Twee')] }));
  expect(applyEdit(layout, { type: 'set-album', album: album('a-3', 'Drie') }).albums!.map(({ id }) => id)).toEqual(['a-1', 'a-2', 'a-3']);
  expect(applyEdit(layout, { type: 'set-album', album: album('a-1', '  Eerste ', 'zee', 'kade', 'zee') }).albums).toEqual([album('a-1', 'Eerste', 'zee', 'kade'), album('a-2', 'Twee')]);
  expect(applyEdit(layout, { type: 'remove-album', id: 'a-1' }).albums).toEqual([album('a-2', 'Twee')]);
  expect(applyEdit(applyEdit(layout, { type: 'remove-album', id: 'a-1' }), { type: 'remove-album', id: 'a-2' })).not.toHaveProperty('albums');
  const full = deepFreeze(hubLayout([overview(null)], { albums: Array.from({ length: LIMITS.albums }, (_, i) => album(`a-${i}`, `${i}`)) }));
  expect(applyEdit(full, { type: 'set-album', album: album('a-nog', 'Nog een') })).toBe(full);
  expect(applyEdit(full, { type: 'set-album', album: album('a-7', 'Zeven', 'zee') }).albums![7]).toEqual(album('a-7', 'Zeven', 'zee'));
});

test('a photo with another name goes along to every place it stands', () => {
  const layout = deepFreeze({ ...withEveryPhoto(), backdrop: backdrop('zee') });
  const next = applyEdit(layout, { type: 'rename-photo', from: 'asset:zee', to: 'asset:noordzee' });
  expect([next.backdrop, next.albums]).toEqual([backdrop('noordzee'), [album('a-zomer', 'Zomer', 'noordzee', 'kade'), album('a-leeg', '')]]);
  expect(next.dashboards).toBe(layout.dashboards);
});

test('a photo that cannot be kept, or that is there already, gives the same layout', () => {
  const layout = photographed();
  const wrong = { ...backdrop('meer'), file: 'https://example.org/meer.jpg' };
  const edits: LayoutEdit[] = [
    { type: 'set-backdrop', dashboardId: 'overview', backdrop: { phone: true, focus: [30, 65], veil: 70, file: 'asset:avondmeer' } },
    { type: 'set-backdrop', dashboardId: 'overview', backdrop: wrong },
    // the two go together: when one cannot be kept neither changes
    { type: 'set-backdrop', dashboardId: 'overview', backdrop: null, all: wrong },
    { type: 'set-backdrop', dashboardId: 'overview', backdrop: wrong, all: null },
    { type: 'set-backdrop', dashboardId: 'd-nope', backdrop: backdrop('meer'), all: backdrop('meer') },
    { type: 'set-section-backdrop', dashboardId: 'd-1', sectionId: 'own:a', backdrop: wrong },
    { type: 'set-section-backdrop', dashboardId: 'd-1', sectionId: 'own:a', backdrop: backdrop('tuin', { phone: false }) },
    { type: 'set-section-backdrop', dashboardId: 'd-1', sectionId: 'own:b', backdrop: null },
    { type: 'set-section-backdrop', dashboardId: 'd-1', sectionId: 'own:nope', backdrop: backdrop('meer') },
    { type: 'set-section-backdrop', dashboardId: 'overview', sectionId: 'own:a', backdrop: backdrop('meer') },
    { type: 'set-tile', dashboardId: 'd-1', tileId: 't-1', patch: { photo: 'data:image/png;base64,AA' } },
    { type: 'set-tile', dashboardId: 'd-1', tileId: 't-2', patch: { photo: null } },
    { type: 'set-room-photo', roomId: 'z-1', photo: { ...roomPhoto('keuken'), file: 'keuken' } },
    { type: 'set-room-photo', roomId: 'z-9', photo: null },
    { type: 'set-room-photo', roomId: 'none', photo: roomPhoto('keuken') },
    { type: 'set-room-photo', roomId: '__proto__', photo: roomPhoto('keuken') },
    { type: 'set-room-photo', roomId: 'constructor', photo: roomPhoto('keuken') },
    { type: 'set-album', album: album('a-zomer', 'Zomer', 'zee', 'kade') },
    { type: 'set-album', album: album('a b', 'Zomer') },
    { type: 'remove-album', id: 'a-nope' },
    { type: 'rename-photo', from: 'asset:nergens', to: 'asset:meer' },
    { type: 'rename-photo', from: 'asset:zee', to: 'asset:Noordzee' },
    { type: 'rename-photo', from: 'asset:zee', to: 'asset:zee' },
  ];
  for (const edit of edits) expect([edit, applyEdit(layout, edit) === layout]).toEqual([edit, true]);
});

test('photos stay when a section, tile or device around them changes', () => {
  const layout = photographed();
  const photos = photosIn(layout).map(({ file }) => file).sort();
  const edits: LayoutEdit[] = [
    { type: 'set-section', dashboardId: 'd-1', sectionId: 'own:a', name: 'Tuin', icon: null },
    { type: 'set-section-display', dashboardId: 'd-1', sectionId: 'own:a', frame: false, folded: true },
    { type: 'set-section-show', dashboardId: 'd-1', sectionId: 'own:a', show: [{ value: { deviceId: 'd1', capabilityId: 'onoff' }, is: true }] },
    { type: 'move-tile', dashboardId: 'd-1', tileId: 't-1', toSectionId: 'own:b', index: 0 },
    { type: 'set-arrangement', dashboardId: 'd-1', arrangement: { kind: 'grid', columns: 2 } },
    { type: 'set-greeting', dashboardId: 'overview', greeting: { text: 'Hoi' } },
    { type: 'forget-gone', refs: ['d2'] },
  ];
  for (const edit of edits) {
    const next = applyEdit(layout, edit);
    expect([edit.type, next !== layout, photosIn(next).map(({ file }) => file).sort()]).toEqual([edit.type, true, photos]);
  }
});

test('an album has an id of its own kind', () => {
  expect(newLayoutId('a')).toMatch(/^a-[a-z0-9]{8}$/);
});

// ----- the name of what a widget keeps -----

const lists = (title: string): HubLayout => deepFreeze(hubLayout([
  overview([ownSection('own:s-a', [listTile('t-1', STORE, title, { cols: 3 }), sensorTile('t-2', 'd2'), listTile('t-3', OTHER_STORE, 'Klussen')])]),
  board('d-1', [ownSection('own:s-b', []), ownSection('own:s-c', [listTile('t-4', STORE, title)])]),
]));

test('a store gets its name on every tile that shows it, on every dashboard; another store keeps its own', () => {
  const layout = lists('Boodschappen');
  const next = applyEdit(layout, { type: 'set-store-title', store: STORE, title: 'Winkel ' });
  // as it is typed: a space at the end can be the start of a next word
  expect(next).toEqual(lists('Winkel '));
  expect(next.dashboards[1]!.sections![0]).toBe(layout.dashboards[1]!.sections![0]);
  expect(applyEdit(next, { type: 'set-store-title', store: STORE, title: '' })).toEqual(lists(''));
  // no longer than a setting can be
  const long = applyEdit(layout, { type: 'set-store-title', store: STORE, title: 'x'.repeat(600) });
  expect(long).toEqual(lists('x'.repeat(500)));
});

test('a name that a store has already, or one of a store that stands nowhere, gives the same layout', () => {
  const layout = lists('Boodschappen');
  expect(applyEdit(layout, { type: 'set-store-title', store: STORE, title: 'Boodschappen' })).toBe(layout);
  expect(applyEdit(layout, { type: 'set-store-title', store: '0'.repeat(32), title: 'Winkel' })).toBe(layout);
  // the overview fills itself: there is no tile to name
  const empty = deepFreeze(defaultHubLayout());
  expect(applyEdit(empty, { type: 'set-store-title', store: STORE, title: 'Winkel' })).toBe(empty);
});

// ----- a template of a tile -----

test('set-tile sets the template of a tile, another one, the plain tile, and null is as the theme again', () => {
  const chosen = setTile(sample(), 't-1', { template: { use: ROUND_DIAL } });
  expect(smartTile(chosen)).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { template: { use: ROUND_DIAL } }));
  for (const template of [{ use: BIG_NUMBER }, { use: 'widget:ring' }, { use: false as const }]) expect(smartTile(setTile(chosen, 't-1', { template })).template).toEqual(template);
  // the plain tile is a choice of its own, and no choice is another
  expect(setTile(setTile(chosen, 't-1', { template: { use: false } }), 't-1', { template: null })).toEqual(sample());
  // the same again is no step to undo, and neither is taking away what is not there
  expect([setTile(chosen, 't-1', { template: { use: ROUND_DIAL } }), setTile(sample(), 't-1', { template: null })]).toEqual([chosen, sample()]);
  expect(setTile(chosen, 't-1', { template: { use: ROUND_DIAL } })).toBe(chosen);
});

test('a template and an icon go together in one edit, and another change of the tile leaves the template', () => {
  const both = setTile(sample(), 't-1', { icon: 'park', template: { use: ROUND_DIAL } });
  expect(smartTile(both)).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { icon: 'park', template: { use: ROUND_DIAL } }));
  for (const patch of [{ icon: 'cabin' }, { photo: 'asset:lamp' }, { size: 'wide' }, { cols: 3, rows: 2 }, { label: 'Binnen' }, { tap: { do: 'rooms' } }, { hold: { do: 'self' } }] as TilePatch[]) {
    expect([patch, smartTile(setTile(both, 't-1', patch)).template]).toEqual([patch, { use: ROUND_DIAL }]);
  }
  expect(smartTile(applyEdit(both, tileMove('t-1', 'own:s-b', 0)))).not.toMatchObject({ id: 't-1' });
  expect(applyEdit(both, tileMove('t-1', 'own:s-c', 0)).dashboards[0]!.sections![3]!.tiles[0]).toEqual(smartTile(both));
});

test('choosing a device for a template is one edit, and the layout from before it is there to go back to', () => {
  const steps = createUndoStack<HubLayout>();
  let layout = deepFreeze(setTile(sample(), 't-1', { template: { use: ROUND_DIAL } }));
  const edit = (template: TilePatch['template']): void => {
    const next = deepFreeze(setTile(layout, 't-1', { template: template! }));
    if (next !== layout) steps.push(layout);
    layout = next;
  };
  edit({ use: ROUND_DIAL, slots: { outside: { deviceId: 'd2' } } });
  expect(smartTile(layout).template).toEqual({ use: ROUND_DIAL, slots: { outside: { deviceId: 'd2' } } });
  edit({ use: ROUND_DIAL, slots: { outside: { deviceId: 'd2' } } });
  edit({ use: ROUND_DIAL, slots: { outside: { deviceId: 'd2', capabilityId: 'measure_humidity' }, power: { deviceId: 'd3' } } });
  expect(steps.size).toBe(2);
  expect([smartTile(steps.pop()!).template, smartTile(steps.pop()!).template]).toEqual([{ use: ROUND_DIAL, slots: { outside: { deviceId: 'd2' } } }, { use: ROUND_DIAL }]);
});

test('a template that cannot be kept leaves what there is, and of its devices only what is wrong goes', () => {
  const chosen = setTile(sample(), 't-1', { template: { use: ROUND_DIAL } });
  for (const use of ['', 'tpl-', 'round-dial', 'widget:', '__proto__']) expect([use, setTile(chosen, 't-1', { template: { use } }) === chosen]).toEqual([use, true]);
  expect(smartTile(setTile(chosen, 't-1', { template: { use: BIG_NUMBER, slots: { outside: { deviceId: 'd2' }, 'No name': { deviceId: 'd2' } } } })).template).toEqual({ use: BIG_NUMBER, slots: { outside: { deviceId: 'd2' } } });
});

test('a camera and a widget get no template, and a tile that becomes one loses it; a flow button and a tank can have one', () => {
  const clock = tileLayout({ kind: 'widget', id: 't-1', size: 'single', widget: 'clock', settings: {} });
  const camera = tileLayout({ kind: 'camera', id: 't-2', deviceId: 'd', size: 'wide' });
  const tank = tileLayout({ kind: 'tank', id: 't-3', deviceId: 'd', size: 'single', levelCapabilityId: null, volumeCapabilityId: null, capacityCapabilityId: null });
  const layout = deepFreeze(hubLayout([overview([ownSection('own:a', [clock, camera, tank, flowTile('t-4', 'f1')])])]));
  const at = (next: HubLayout) => next.dashboards[0]!.sections![0]!.tiles;
  for (const tileId of ['t-1', 't-2']) expect([tileId, setTile(layout, tileId, { template: { use: ROUND_DIAL } }) === layout]).toEqual([tileId, true]);
  expect(at(setTile(layout, 't-3', { template: { use: ROUND_DIAL } }))[2]!.template).toEqual({ use: ROUND_DIAL });
  expect(at(setTile(layout, 't-4', { template: { use: ROUND_DIAL } }))[3]!.template).toEqual({ use: ROUND_DIAL });
  const chosen = setTile(sample(), 't-1', { template: { use: ROUND_DIAL } });
  expect(smartTile(setTile(chosen, 't-1', { spec: clock.spec }))).not.toHaveProperty('template');
});

test('a tile with a template that is put on a dashboard for one tile keeps it', () => {
  const tile = withEveryTemplate().dashboards[0]!.sections![0]!.tiles[0]!;
  const panel = deepFreeze(hubLayout([overview(null), board('d-1', [], { arrangement: { kind: 'panel' } })]));
  expect(applyEdit(panel, { type: 'set-panel-tile', dashboardId: 'd-1', tile }).dashboards[1]!.sections![0]!.tiles).toEqual([tile]);
});

test('a panel keeps that it takes the whole screen and in which corner, beside a hidden header, with its tile', () => {
  const tile = sensorTile('t-1', 'd1');
  const start = deepFreeze(hubLayout([overview(null), board('d-p', [ownSection('own:panel:d-p', [tile])], { arrangement: { kind: 'panel' } })]));
  const choose = (layout: HubLayout, arrangement: BoardArrangement | null) => applyEdit(layout, { type: 'set-arrangement', dashboardId: 'd-p', arrangement });
  const kept = (arrangement: BoardArrangement): DashboardLayout => choose(start, arrangement).dashboards[1]!;
  expect(kept({ kind: 'panel', full: true, corner: 'tl' })).toEqual({ ...start.dashboards[1]!, arrangement: { kind: 'panel', full: true, corner: 'tl' } });
  expect(kept({ kind: 'panel', hideHeader: true, full: true, corner: 'bl' })).toEqual({ ...start.dashboards[1]!, arrangement: { kind: 'panel', hideHeader: true, full: true, corner: 'bl' } });
  // the usual corner is not written down, and a corner alone says nothing
  expect(kept({ kind: 'panel', full: true, corner: 'br' }).arrangement).toEqual({ kind: 'panel', full: true });
  expect(kept({ kind: 'panel', corner: 'tl' }).arrangement).toEqual({ kind: 'panel' });
  // a grid has no whole screen, and a panel after it starts without one
  const full = choose(start, { kind: 'panel', full: true, corner: 'tl' });
  const grid = choose(full, { kind: 'grid', columns: 2 });
  expect(grid.dashboards[1]!.arrangement).toEqual({ kind: 'grid', columns: 2 });
  expect(choose(grid, { kind: 'panel' }).dashboards[1]).toEqual({ ...start.dashboards[1]!, sections: [{ ...ownSection('own:panel:d-p', [tile]), name: null }], arrangement: { kind: 'panel' } });
});
