import { expect, test } from 'vitest';
import type { DrawnPlan, Section } from '../../src/dashboard/types';
import { boardFromLayout } from '../../src/layout/board';
import { tileRefs } from '../../src/layout/refs';
import { panelSectionId, valueRef, type SectionLayout, type TileLayout } from '../../src/layout/types';
import { cap, device, snapshot } from '../helpers/build';
import { board, flowTile, ownSection, sensorTile, tileLayout } from '../helpers/layout';
import { aPlan, aPlanSection, aSpot } from '../helpers/plans';

const flows = [{ id: 'f1', name: 'Avond', kind: 'flow' as const, startable: true }];
const lamp = device({ id: 'lamp', name: 'Plafond', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true }), cap('dim', { setable: true })] });
const sensor = (id: string, value = 'measure_temperature') => device({ id, deviceClass: 'sensor', caps: [cap(value, value.startsWith('alarm') ? { type: 'boolean' } : {})] });
const all = [lamp, sensor('d1'), sensor('d2', 'alarm_motion'), sensor('d3')];
const hub = snapshot(all, { flows, scopes: ['homey'] });
const without = (...ids: string[]) => snapshot(all.filter(({ id }) => !ids.includes(id)), { flows, scopes: ['homey'] });

const drawn = (section: SectionLayout, here = hub): Section => {
  const [block] = boardFromLayout(board('d-1', [section]), here, 'nl').left;
  if (block?.type !== 'section') throw new Error('not a section');
  return block.section;
};
const planOf = (section: SectionLayout, here = hub): DrawnPlan => drawn(section, here).plan!;
const ids = (section: Section | undefined): string[] => section!.tiles.map((spec) => spec.id);

test('a section with a floor plan has the plan and the places of each tile that stands on it', () => {
  const stored = aPlanSection();
  const section = drawn(stored);
  expect(section.plan).toEqual({ view: aPlan(), spots: Object.fromEntries(stored.tiles.flatMap(({ id, at }) => (at ? [[id, at]] : []))), gone: [] });
  expect(Object.keys(section.plan!.spots)).toEqual(['p-1', 'p-2', 'p-3', 'p-4']);
  // the tiles beneath it stay tiles of the section
  expect(ids(section)).toEqual(['p-1', 'p-2', 'p-3', 'p-4', 'p-5', 'p-6']);
});

test('a tile does not know where it stands, so a point that is moved is the same tile', () => {
  const at = (x: number) => drawn(ownSection('own:plan', [sensorTile('t-1', 'd1', 'measure_temperature', { at: [aSpot({ x })] })], { plan: aPlan() }));
  expect(at(100).tiles).toEqual(at(900).tiles);
  expect(at(100).tiles.some((spec) => 'at' in spec)).toBe(false);
  expect([at(100), at(900)].map((section) => section.plan!.spots['t-1']![0]!.x)).toEqual([100, 900]);
});

test('a tile of a device or flow that is gone is not among the tiles, and is kept beside them with its places', () => {
  const stored = aPlanSection();
  const [lampTile, flow] = stored.tiles as [TileLayout, TileLayout];
  const section = drawn({ ...stored, tiles: [{ ...lampTile, label: 'Boven de tafel' }, ...stored.tiles.slice(1)] }, { ...without('lamp'), flows: [] });
  expect(ids(section)).toEqual(['p-3', 'p-4', 'p-5', 'p-6']);
  expect(section.plan!.gone).toEqual([
    { tileId: 'p-1', ref: 'lamp', label: 'Boven de tafel', spots: lampTile.at },
    { tileId: 'p-2', ref: tileRefs(flow)[0], label: null, spots: flow.at },
  ]);
  expect(Object.keys(section.plan!.spots)).toEqual(['p-3', 'p-4']);
});

test('a tile of a value that is gone names that value, not its device', () => {
  const stored = ownSection('own:plan', [sensorTile('t-1', 'd1', 'measure_humidity', { source: 'value', at: [aSpot()] })], { plan: aPlan() });
  expect(planOf(stored).gone).toEqual([{ tileId: 't-1', ref: valueRef('d1', 'measure_humidity'), label: null, spots: [aSpot()] }]);
  expect(planOf(stored, without('d1')).gone).toMatchObject([{ ref: 'd1' }]);
});

test('what is gone and has no place, waits for its value or is of a later version is no point on the plan', () => {
  expect(planOf(ownSection('own:plan', [sensorTile('t-1', 'd1')], { plan: aPlan() }), without('d1')).gone).toEqual([]);
  // two values of one device, of which one is gone: the tile of the other shows it already
  const waiting = ownSection('own:plan', [sensorTile('t-1', 'd1'), sensorTile('t-2', 'd1', 'measure_humidity', { at: [aSpot()] })], { plan: aPlan() });
  expect([ids(drawn(waiting)), planOf(waiting).spots, planOf(waiting).gone]).toEqual([['t-1'], {}, []]);
  const later = tileLayout({ kind: 'hologram', id: 't-1', size: 'single', deviceId: 'd1' } as never, { at: [aSpot()] });
  expect(planOf(ownSection('own:plan', [later], { plan: aPlan() }))).toMatchObject({ spots: {}, gone: [] });
});

test('what the key may not read is not taken for gone, as with any other tile', () => {
  const stored = aPlanSection();
  const devices = ['homey.device.readonly', 'homey.zone.readonly'];
  // no flow is in the list, since the key may not see them
  const plan = planOf(stored, snapshot(all, { scopes: devices }));
  expect([plan.gone, Object.keys(plan.spots)]).toEqual([[], ['p-1', 'p-3', 'p-4']]);
  expect(planOf(stored, snapshot(all.slice(1), { scopes: devices })).gone.map(({ ref }) => ref)).toEqual(['lamp']);
  expect(planOf(stored, snapshot([], { scopes: ['homey.flow.readonly'] })).gone.map(({ ref }) => ref)).toEqual(['flow:f1']);
  expect(planOf(stored, snapshot([])).gone).toEqual([]);
});

test('a section without a floor plan is drawn as it was', () => {
  const { plan: _plan, ...plain } = aPlanSection();
  expect(Object.hasOwn(drawn(plain), 'plan')).toBe(false);
  expect(drawn(plain).tiles).toEqual(drawn(aPlanSection()).tiles);
});

// ----- a dashboard of one tile -----

const panelOf = (section: SectionLayout | null, here = hub) =>
  boardFromLayout(board('d-p', section ? [section] : [], { arrangement: { kind: 'panel', hideHeader: true, full: true, corner: 'tl' } }), here, 'nl');

test('a panel with a floor plan shows the whole section, also when its first tile is gone', () => {
  const stored = aPlanSection(panelSectionId('d-p'));
  const { panel, left } = panelOf(stored);
  expect(panel).toMatchObject({ hideHeader: true, full: true, corner: 'tl', sectionId: panelSectionId('d-p'), tile: null, missing: false });
  expect(ids(panel!.plan)).toEqual(['p-1', 'p-2', 'p-3', 'p-4', 'p-5', 'p-6']);
  // it is the section that stands on the dashboard, not another one like it
  expect(left).toEqual([{ type: 'section', section: panel!.plan }]);
  expect(left[0]?.type === 'section' && left[0].section === panel!.plan).toBe(true);
  const gone = panelOf(stored, without('lamp')).panel!;
  expect([gone.tile, gone.missing, ids(gone.plan)[0], gone.plan!.plan!.gone.length]).toEqual([null, false, 'p-2', 1]);
  const bare = panelOf({ ...stored, tiles: [] }).panel!;
  expect([bare.tile, bare.missing, ids(bare.plan)]).toEqual([null, false, []]);
});

test('a floor plan that was one row on its page is drawn whole in a panel', () => {
  const { panel } = panelOf(aPlanSection(panelSectionId('d-p'), { folded: true, name: 'Camper' }));
  expect([panel!.plan!.name, Object.hasOwn(panel!.plan!, 'folded')]).toEqual(['Camper', false]);
});

test('a photo behind the section of a floor plan is not in a panel, and stays with the section', () => {
  const photo = { file: 'asset:avondmeer', focus: [50, 50], phone: true } as const;
  const { panel, left } = panelOf(aPlanSection(panelSectionId('d-p'), { backdrop: { ...photo, focus: [50, 50] } }));
  expect([Object.hasOwn(panel!.plan!, 'backdrop'), left[0]?.type === 'section' && left[0].section.backdrop]).toEqual([false, photo]);
});

test('a panel without a floor plan is what it was', () => {
  const plain = panelOf(ownSection(panelSectionId('d-p'), [flowTile('t-1', 'f1')])).panel!;
  expect([Object.hasOwn(plain, 'plan'), plain.tile?.id, plain.missing]).toEqual([false, 't-1', false]);
  expect(panelOf(null).panel).toEqual({ hideHeader: true, full: true, corner: 'tl', sectionId: null, tile: null, missing: false });
});
