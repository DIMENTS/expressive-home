import { expect, test } from 'vitest';
import { applyEdit } from '../../src/layout/edit';
import { defaultHubLayout, panelSectionId, type HubLayout } from '../../src/layout/types';
import { board, deepFreeze, flowTile, heroSection, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';

const multiTile = (id: string) => tileLayout({ kind: 'multi', id, deviceId: 'air', size: 'wide', capabilityIds: ['measure_co2', 'measure_humidity'] });

const sample = (): HubLayout => deepFreeze(hubLayout([
  overview([
    heroSection('hero:main'),
    ownSection('own:s-l1', [sensorTile('t-1', 'd1'), multiTile('t-2')]),
    ownSection('own:s-r1', [flowTile('t-3', 'f1')], { column: 'right' }),
    ownSection('own:s-l2', [sensorTile('t-4', 'd2')]),
    ownSection('own:s-r2', [], { column: 'right' }),
  ]),
  board('d-empty', []),
]));

test('set-tile keeps size, cols, rows and phoneSize in sync', () => {
  let layout = sample();
  // single -> cols: 3 promotes size and phoneSize to wide
  layout = applyEdit(layout, { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { cols: 3, rows: 2 } });
  let t1 = layout.dashboards[0]!.sections![1]!.tiles[0]!;
  expect(t1).toMatchObject({ size: 'wide', cols: 3, rows: 2, phoneSize: 'wide' });

  // cols: 4 keeps size wide without overwriting explicit phoneSize
  layout = applyEdit(layout, { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { phoneSize: 'single' } });
  layout = applyEdit(layout, { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { cols: 4 } });
  t1 = layout.dashboards[0]!.sections![1]!.tiles[0]!;
  expect(t1).toMatchObject({ size: 'wide', cols: 4, rows: 2, phoneSize: 'single' });

  // cols: 2 omits cols and keeps size wide
  layout = applyEdit(layout, { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { cols: 2 } });
  t1 = layout.dashboards[0]!.sections![1]!.tiles[0]!;
  expect(t1.size).toBe('wide');
  expect(Object.hasOwn(t1, 'cols')).toBe(false);

  // cols: 1 sets size single and updates phoneSize
  layout = applyEdit(layout, { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { cols: 1, rows: 1 } });
  t1 = layout.dashboards[0]!.sections![1]!.tiles[0]!;
  expect(t1.size).toBe('single');
  expect(t1.phoneSize).toBe('single');
  expect(Object.hasOwn(t1, 'cols')).toBe(false);
  expect(Object.hasOwn(t1, 'rows')).toBe(false);

  // changing size via legacy patch clears stale cols
  layout = applyEdit(layout, { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { cols: 4, rows: 3 } });
  layout = applyEdit(layout, { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { size: 'single' } });
  t1 = layout.dashboards[0]!.sections![1]!.tiles[0]!;
  expect(t1.size).toBe('single');
  expect(Object.hasOwn(t1, 'cols')).toBe(false);
  expect(t1.rows).toBe(3);

  // rows: null clears rows
  layout = applyEdit(layout, { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { rows: null } });
  t1 = layout.dashboards[0]!.sections![1]!.tiles[0]!;
  expect(Object.hasOwn(t1, 'rows')).toBe(false);
});

test('set-tile enforces kind rules for multi and flow tiles', () => {
  let layout = sample();
  // multi clamps cols: 1 to wide (omitted cols)
  layout = applyEdit(layout, { type: 'set-tile', dashboardId: 'overview', tileId: 't-2', patch: { cols: 3 } });
  expect(layout.dashboards[0]!.sections![1]!.tiles[1]).toMatchObject({ size: 'wide', cols: 3 });
  layout = applyEdit(layout, { type: 'set-tile', dashboardId: 'overview', tileId: 't-2', patch: { cols: 1 } });
  const t2 = layout.dashboards[0]!.sections![1]!.tiles[1]!;
  expect(t2.size).toBe('wide');
  expect(Object.hasOwn(t2, 'cols')).toBe(false);

  // flow preserves explicit cols 1..4 (including 1 and 2), keeps size single, and ignores rows
  layout = applyEdit(layout, { type: 'set-tile', dashboardId: 'overview', tileId: 't-3', patch: { cols: 1, rows: 2 } });
  let t3 = layout.dashboards[0]!.sections![2]!.tiles[0]!;
  expect(t3.size).toBe('single');
  expect(t3.cols).toBe(1);
  expect(Object.hasOwn(t3, 'rows')).toBe(false);

  layout = applyEdit(layout, { type: 'set-tile', dashboardId: 'overview', tileId: 't-3', patch: { cols: null } });
  t3 = layout.dashboards[0]!.sections![2]!.tiles[0]!;
  expect(Object.hasOwn(t3, 'cols')).toBe(false);
});

test('set-arrangement switches standard -> grid in reading order while keeping column values', () => {
  const grid = applyEdit(sample(), { type: 'set-arrangement', dashboardId: 'overview', arrangement: { kind: 'grid', columns: 3 } });
  const ov = grid.dashboards[0]!;
  expect(ov.arrangement).toEqual({ kind: 'grid', columns: 3 });
  expect(ov.sections!.map((s) => s.id)).toEqual(['hero:main', 'own:s-l1', 'own:s-l2', 'own:s-r1', 'own:s-r2']);
  expect(ov.sections!.map((s) => s.column)).toEqual(['left', 'left', 'left', 'right', 'right']);

  // updating columns while already grid does not re-sort sections
  const reordered = applyEdit(grid, { type: 'reorder-section', dashboardId: 'overview', sectionId: 'own:s-r1', index: 1 });
  const grid4 = applyEdit(reordered, { type: 'set-arrangement', dashboardId: 'overview', arrangement: { kind: 'grid', columns: 4 } });
  expect(grid4.dashboards[0]!.arrangement).toEqual({ kind: 'grid', columns: 4 });
  expect(grid4.dashboards[0]!.sections!.map((s) => s.id)).toEqual(['hero:main', 'own:s-r1', 'own:s-l1', 'own:s-l2', 'own:s-r2']);

  // returning to standard removes arrangement
  const back = applyEdit(grid4, { type: 'set-arrangement', dashboardId: 'overview', arrangement: null });
  expect(Object.hasOwn(back.dashboards[0]!, 'arrangement')).toBe(false);
});

test('set-arrangement is a no-op on an automatic dashboard', () => {
  const auto = deepFreeze(defaultHubLayout());
  expect(applyEdit(auto, { type: 'set-arrangement', dashboardId: 'overview', arrangement: { kind: 'grid', columns: 2 } })).toBe(auto);
});

test('set-arrangement to panel keeps the chosen or first tile in panelSectionId, or empty sections', () => {
  const picked = applyEdit(sample(), { type: 'set-arrangement', dashboardId: 'overview', arrangement: { kind: 'panel' }, keepTileId: 't-4' });
  expect(picked.dashboards[0]!.arrangement).toEqual({ kind: 'panel' });
  expect(picked.dashboards[0]!.sections).toHaveLength(1);
  expect(picked.dashboards[0]!.sections![0]).toMatchObject({ id: panelSectionId('overview'), kind: 'own', column: 'left', name: null, icon: null, hero: null });
  expect(picked.dashboards[0]!.sections![0]!.tiles.map((t) => t.id)).toEqual(['t-4']);

  // without keepTileId, keeps first tile
  const first = applyEdit(sample(), { type: 'set-arrangement', dashboardId: 'overview', arrangement: { kind: 'panel', hideHeader: true } });
  expect(first.dashboards[0]!.arrangement).toEqual({ kind: 'panel', hideHeader: true });
  expect(first.dashboards[0]!.sections![0]!.tiles.map((t) => t.id)).toEqual(['t-1']);

  // null: none of them can fill a panel, so none stays
  const none = applyEdit(sample(), { type: 'set-arrangement', dashboardId: 'overview', arrangement: { kind: 'panel' }, keepTileId: null });
  expect(none.dashboards[0]).toMatchObject({ arrangement: { kind: 'panel' }, sections: [] });

  // already panel: toggling hideHeader leaves sections untouched
  const shownHeader = applyEdit(picked, { type: 'set-arrangement', dashboardId: 'overview', arrangement: { kind: 'panel', hideHeader: true } });
  expect(shownHeader.dashboards[0]!.arrangement).toEqual({ kind: 'panel', hideHeader: true });
  expect(shownHeader.dashboards[0]!.sections![0]!.tiles.map((t) => t.id)).toEqual(['t-4']);

  // empty dashboard -> empty panel sections
  const emptyPanel = applyEdit(sample(), { type: 'set-arrangement', dashboardId: 'd-empty', arrangement: { kind: 'panel' } });
  expect(emptyPanel.dashboards[1]!.arrangement).toEqual({ kind: 'panel' });
  expect(emptyPanel.dashboards[1]!.sections).toEqual([]);
});

test('set-section-display updates span, frame and heading with hero guards', () => {
  let layout = sample();
  layout = applyEdit(layout, { type: 'set-section-display', dashboardId: 'overview', sectionId: 'hero:main', span: 2, frame: false, heading: false });
  const hero = layout.dashboards[0]!.sections![0]!;
  expect(hero.span).toBe(2);
  expect(Object.hasOwn(hero, 'frame')).toBe(false);
  expect(Object.hasOwn(hero, 'heading')).toBe(false);

  layout = applyEdit(layout, { type: 'set-section-display', dashboardId: 'overview', sectionId: 'own:s-l1', span: 'full', frame: false, heading: false });
  let sec = layout.dashboards[0]!.sections![1]!;
  expect(sec).toMatchObject({ span: 'full', frame: false, heading: false });

  // resetting back to defaults omits the keys
  layout = applyEdit(layout, { type: 'set-section-display', dashboardId: 'overview', sectionId: 'own:s-l1', span: 1, frame: true, heading: true });
  sec = layout.dashboards[0]!.sections![1]!;
  expect(Object.hasOwn(sec, 'span')).toBe(false);
  expect(Object.hasOwn(sec, 'frame')).toBe(false);
  expect(Object.hasOwn(sec, 'heading')).toBe(false);
});

test('reorder-section moves a section without changing its column', () => {
  const moved = applyEdit(sample(), { type: 'reorder-section', dashboardId: 'overview', sectionId: 'own:s-r2', index: 0 });
  expect(moved.dashboards[0]!.sections!.map((s) => s.id)).toEqual(['own:s-r2', 'hero:main', 'own:s-l1', 'own:s-r1', 'own:s-l2']);
  expect(moved.dashboards[0]!.sections![0]!.column).toBe('right');
});

test('set-panel-tile replaces or clears the single tile on a panel dashboard and guards panel invariants', () => {
  let layout = applyEdit(sample(), { type: 'set-arrangement', dashboardId: 'd-empty', arrangement: { kind: 'panel' } });
  // add-section and add-tiles are refused on a panel dashboard
  expect(applyEdit(layout, { type: 'add-section', dashboardId: 'd-empty', section: ownSection('own:extra'), index: 0 })).toBe(layout);

  // set-panel-tile puts a tile into panelSectionId
  const fresh = sensorTile('t-panel', 'd9', 'measure_temperature', { label: '  Groot  ' });
  layout = applyEdit(layout, { type: 'set-panel-tile', dashboardId: 'd-empty', tile: fresh });
  expect(layout.dashboards[1]!.sections).toHaveLength(1);
  expect(layout.dashboards[1]!.sections![0]!.id).toBe(panelSectionId('d-empty'));
  expect(layout.dashboards[1]!.sections![0]!.tiles[0]).toMatchObject({ id: 't-panel', label: 'Groot' });

  // add-tiles is refused on a panel dashboard even when its section exists
  expect(applyEdit(layout, { type: 'add-tiles', dashboardId: 'd-empty', sectionId: panelSectionId('d-empty'), tiles: [sensorTile('t-extra', 'd9')] })).toBe(layout);

  // duplicate tile id from another dashboard is refused
  expect(applyEdit(layout, { type: 'set-panel-tile', dashboardId: 'd-empty', tile: sensorTile('t-1', 'd1') })).toBe(layout);

  // replacing with another tile replaces in one step
  layout = applyEdit(layout, { type: 'set-panel-tile', dashboardId: 'd-empty', tile: sensorTile('t-panel-2', 'd9') });
  expect(layout.dashboards[1]!.sections![0]!.tiles.map((t) => t.id)).toEqual(['t-panel-2']);

  // null clears sections
  layout = applyEdit(layout, { type: 'set-panel-tile', dashboardId: 'd-empty', tile: null });
  expect(layout.dashboards[1]!.sections).toEqual([]);

  // non-panel dashboard ignores set-panel-tile
  expect(applyEdit(layout, { type: 'set-panel-tile', dashboardId: 'overview', tile: sensorTile('t-nope', 'd9') })).toBe(layout);
});
