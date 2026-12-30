import { describe, expect, test } from 'vitest';
import type { TileCols, TileRows, TileSpec } from '../../src/dashboard/types';
import { boardFromLayout } from '../../src/layout/board';
import { applyEdit, type LayoutEdit } from '../../src/layout/edit';
import { fitsPage, isPages, ontoPage, PAGES_MAX, placed, placesLeft } from '../../src/layout/pages';
import type { DashboardLayout, HubLayout, TileLayout } from '../../src/layout/types';
import { normalizeDashboards, normalizeLayouts } from '../../src/storage/layout-normalize';
import { board, deepFreeze, flowTile, heroSection, hubLayout, overview, ownSection, sensorTile, tileIds } from '../helpers/layout';

const one = (id: string): TileLayout => sensorTile(id, `d-${id}`);
/** A tile of so many places. */
const of = (id: string, cols: 1 | 2, rows: 1 | 2 | 3 = 1): TileLayout => sensorTile(id, `d-${id}`, 'measure_temperature', { size: cols === 2 ? 'wide' : 'single', spec: { ...one(id).spec, size: cols === 2 ? 'wide' : 'single' } as TileSpec, ...(rows > 1 ? { rows: rows as TileRows } : {}) });
const singles = (from: string, count: number): TileLayout[] => Array.from({ length: count }, (_, at) => one(`${from}${at}`));
const at = (tiles: TileLayout[]): string[] => placed(tiles).places.map(({ id, col, row }) => `${id}:${col},${row}`);

describe('where the tiles of a page stand', () => {
  test('two beside each other, three below each other', () => {
    expect(at(singles('a', 6))).toEqual(['a0:0,0', 'a1:1,0', 'a2:0,1', 'a3:1,1', 'a4:0,2', 'a5:1,2']);
    expect(placed(singles('a', 6)).rows).toBe(3);
    expect(placed([]).rows).toBe(0);
  });

  test('a wide one leaves the place before it empty, and what comes after it never goes back', () => {
    expect(at([one('a'), of('b', 2), one('c')])).toEqual(['a:0,0', 'b:0,1', 'c:0,2']);
  });

  test('beside a tall one there is room for as many as it is high', () => {
    expect(at([of('a', 1, 2), one('b'), one('c'), one('d')])).toEqual(['a:0,0', 'b:1,0', 'c:1,1', 'd:0,2']);
    expect(at([one('a'), of('b', 1, 3), one('c'), one('d')])).toEqual(['a:0,0', 'b:1,0', 'c:0,1', 'd:0,2']);
  });

  test('widths of other dashboards are two places here, and a flow is one', () => {
    const four: TileLayout = { ...of('a', 2), cols: 4 as TileCols };
    expect(placed([four]).places[0]).toMatchObject({ cols: 2, rows: 1 });
    expect(placed([flowTile('f', 'flow-1')]).places[0]).toMatchObject({ cols: 1, rows: 1 });
    expect(placed([{ ...flowTile('f', 'flow-1'), cols: 2 as TileCols }]).places[0]).toMatchObject({ cols: 2, rows: 1 });
  });

  test('a page is full with six places, or with less when a wide tile leaves some empty', () => {
    expect([fitsPage(singles('a', 5), one('b')), fitsPage(singles('a', 6), one('b')), fitsPage([of('a', 2, 3)]), fitsPage([of('a', 2, 3)], one('b'))]).toEqual([true, false, true, false]);
    expect(fitsPage([one('a'), of('b', 2), one('c'), one('d')])).toBe(true);
    expect(fitsPage([one('a'), of('b', 2), one('c'), one('d'), one('e')])).toBe(false);
    expect([placesLeft([]), placesLeft(singles('a', 4)), placesLeft([one('a'), of('b', 2)]), placesLeft([of('a', 1, 2)]), placesLeft(singles('a', 6))]).toEqual([6, 2, 2, 4, 0]);
  });
});

const VALUE = { text: '{a}', slots: { a: { deviceId: 'd-warm', capabilityId: 'measure_temperature' } } };
const panel = (partial: Partial<DashboardLayout> = {}): DashboardLayout =>
  board('d-panel', [ownSection('own:1', singles('a', 6), { name: 'Gang' }), ownSection('own:2', singles('b', 2))], { arrangement: { kind: 'pages', value: VALUE }, inBar: false, ...partial });
const layout = (partial: Partial<DashboardLayout> = {}): HubLayout => deepFreeze(hubLayout([overview(null), board('d-1', [ownSection('own:x', singles('x', 8))]), panel(partial)]));
const edit = (change: Record<string, unknown>, from = layout()): HubLayout => applyEdit(from, { dashboardId: 'd-panel', ...change } as LayoutEdit);

describe('what can be done with them', () => {
  test('a full page takes nothing in, by adding, moving or making a tile larger', () => {
    const from = layout();
    expect(edit({ type: 'add-tiles', sectionId: 'own:1', tiles: [one('new')] }, from)).toBe(from);
    expect(edit({ type: 'move-tile', tileId: 'b0', toSectionId: 'own:1', index: 0 }, from)).toBe(from);
    expect(edit({ type: 'set-tile', tileId: 'a0', patch: { size: 'wide' } }, from)).toBe(from);
    expect(edit({ type: 'set-tile', tileId: 'a0', patch: { rows: 2 } }, from)).toBe(from);
  });

  test('a page with room does, and within a full page tiles change places', () => {
    expect(tileIds(edit({ type: 'add-tiles', sectionId: 'own:2', tiles: [one('new')] }), 'd-panel', 'own:2')).toEqual(['b0', 'b1', 'new']);
    expect(tileIds(edit({ type: 'move-tile', tileId: 'a5', toSectionId: 'own:2', index: 1 }), 'd-panel', 'own:2')).toEqual(['b0', 'a5', 'b1']);
    expect(tileIds(edit({ type: 'move-tile', tileId: 'a5', toSectionId: 'own:1', index: 0 }), 'd-panel', 'own:1')).toEqual(['a5', 'a0', 'a1', 'a2', 'a3', 'a4']);
  });

  test('pages are added as sections, no more than there can be, and never a hero, a floor plan or a photo', () => {
    const add = (section: object, index = 1) => edit({ type: 'add-section', section: { ...ownSection('own:3'), ...section }, index });
    expect(add({ name: ' Boven ' }).dashboards[2]!.sections!.map(({ id, name }) => [id, name])).toEqual([['own:1', 'Gang'], ['own:3', 'Boven'], ['own:2', 'own:2']]);
    expect(add(heroSection('hero:d-panel'))).toEqual(layout());
    const full = layout({ sections: Array.from({ length: PAGES_MAX }, (_, n) => ownSection(`own:p${n}`)) });
    expect(edit({ type: 'add-section', section: ownSection('own:more'), index: 0 }, full)).toBe(full);
    const from = layout();
    expect(edit({ type: 'set-section-backdrop', sectionId: 'own:1', backdrop: { file: 'asset:zee', focus: [50, 50], phone: true } }, from)).toBe(from);
  });

  test('a page with too much on it can only get less', () => {
    const from = layout({ sections: [ownSection('own:1', singles('a', 9)), ownSection('own:2')] });
    expect(edit({ type: 'add-tiles', sectionId: 'own:1', tiles: [one('m'), one('n')] }, from)).toBe(from);
    expect(tileIds(edit({ type: 'move-tile', tileId: 'a8', toSectionId: 'own:2', index: 0 }, from), 'd-panel', 'own:1')).toHaveLength(8);
    expect(edit({ type: 'set-section', sectionId: 'own:1', name: 'Vol', icon: null }, from).dashboards[2]!.sections![0]!.name).toBe('Vol');
  });

  test('it stays what it is: no other arrangement, not in the bar, and no other dashboard becomes one', () => {
    const from = layout();
    expect(edit({ type: 'set-arrangement', arrangement: { kind: 'grid', columns: 2 } }, from)).toBe(from);
    expect(edit({ type: 'set-arrangement', arrangement: null }, from)).toBe(from);
    expect(edit({ type: 'set-arrangement', arrangement: { kind: 'pages' }, dashboardId: 'd-1' }, from)).toBe(from);
    expect(edit({ type: 'set-in-bar', shown: true }, from)).toBe(from);
  });

  test('a new one is never in the bar, and what stands beside the time can be chosen and taken away', () => {
    const made = applyEdit(hubLayout([overview(null)]), { type: 'add-dashboard', dashboard: { id: 'd-new', name: 'Paneel', icon: null, sections: [ownSection('own:n')], arrangement: { kind: 'pages' } } });
    expect(made.dashboards[1]).toMatchObject({ arrangement: { kind: 'pages' }, inBar: false });
    const chosen = applyEdit(made, { type: 'set-pages-value', dashboardId: 'd-new', value: VALUE });
    expect(chosen.dashboards[1]!.arrangement).toEqual({ kind: 'pages', value: VALUE });
    expect(applyEdit(chosen, { type: 'set-pages-value', dashboardId: 'd-new', value: null }).dashboards[1]!.arrangement).toEqual({ kind: 'pages' });
    expect(applyEdit(chosen, { type: 'set-pages-value', dashboardId: 'd-new', value: { text: 'x'.repeat(5000) } })).toBe(chosen);
    // the device of that text goes, and with it only its place in the text
    expect(applyEdit(chosen, { type: 'forget-gone', refs: ['d-warm'] }).dashboards[1]!.arrangement).toEqual({ kind: 'pages', value: { text: '{a}' } });
  });
});

describe('as it is stored', () => {
  const read = (partial: Partial<DashboardLayout>): DashboardLayout => normalizeDashboards(JSON.parse(JSON.stringify([overview(null), panel(partial)])))![1]!;
  test('it comes back as it was, also with too many pages and with too much on one', () => {
    expect(read({})).toEqual(panel());
    expect(read({ sections: Array.from({ length: 14 }, (_, n) => ownSection(`own:p${n}`, singles(`p${n}-`, 9))) }).sections!.map(({ tiles }) => tiles.length)).toEqual(Array(14).fill(9));
  });

  test('it is never in the bar, the Overzicht is never one, and a value that is none falls away', () => {
    const { inBar: _none, ...loose } = panel();
    expect(normalizeDashboards([overview(null), loose])![1]!.inBar).toBe(false);
    expect(normalizeDashboards([{ ...overview([]), arrangement: { kind: 'pages' } }])![0]).toEqual(overview([]));
    expect(read({ arrangement: { kind: 'pages', value: 7 } as never }).arrangement).toEqual({ kind: 'pages' });
    expect(isPages(normalizeLayouts({ '5f2a00000000000000000c81': layout() })['5f2a00000000000000000c81']!.dashboards[2])).toBe(true);
  });

  test('a hero that an older version put on it is kept, and not drawn', () => {
    const board_ = read({ sections: [heroSection('hero:d-panel'), ownSection('own:1')] });
    expect(board_.sections).toHaveLength(2);
    const view = boardFromLayout(board_, { devices: {}, zones: {}, flows: [] } as never, 'nl');
    expect(view.left.map(({ type }) => type)).toEqual(['section']);
    expect(view.arrangement).toEqual({ kind: 'pages', value: VALUE });
  });
});

describe('a new tile on a page', () => {
  const light = (id: string): TileLayout => ({ ...one(id), size: 'wide', spec: { kind: 'light', id, deviceId: id, size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' } });
  const sizes = (tiles: TileLayout[]) => tiles.map(({ size, spec, rows }) => [size, spec.size, rows ?? 1]);

  test('a lamp takes one place, so that six fit', () => {
    const six = ontoPage([], ['a', 'b', 'c', 'd', 'e', 'f'].map(light));
    expect(sizes(six)).toEqual(Array.from({ length: 6 }, () => ['single', 'single', 1]));
    expect(fitsPage(six)).toBe(true);
  });

  test('another one keeps its size while there is room, and gets smaller in the last place', () => {
    expect(sizes(ontoPage([], [of('a', 2, 2)]))).toEqual([['wide', 'wide', 2]]);
    expect(sizes(ontoPage(singles('a', 3), [of('b', 2, 2)]))).toEqual([['single', 'single', 2]]);
    expect(sizes(ontoPage(singles('a', 5), [of('b', 2, 2)]))).toEqual([['single', 'single', 1]]);
  });

  test('where nothing fits it stays as it was, to be refused', () => {
    expect(sizes(ontoPage(singles('a', 6), [of('b', 2)]))).toEqual([['wide', 'wide', 1]]);
  });
});
