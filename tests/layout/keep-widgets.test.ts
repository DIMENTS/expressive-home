import { expect, test } from 'vitest';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { fromHub, hasLater, KNOWN_KINDS } from '../../src/layout/keep-widgets';
import type { BoardArrangement, HubLayout, SectionLayout } from '../../src/layout/types';
import { board, hubLayout, overview, ownSection, sensorTile, tileIds, tileLayout } from '../helpers/layout';
import { listTile } from '../helpers/lists';
import { asOlderPage } from '../helpers/older-page';

const ID = '5f2a00000000000000000c81';
const BEFORE = KNOWN_KINDS.filter((kind) => kind !== 'widget:list');

const show = [{ value: { deviceId: 'raam', capabilityId: 'alarm_contact' }, is: true }];
const withList = (): HubLayout => hubLayout([overview(null), board('d-1', [
  ownSection('own:a', [sensorTile('t-1', 'd1'), listTile('t-list', undefined, undefined, { cols: 4, rows: 3, phoneSize: 'wide', show }), sensorTile('t-2', 'd2')]),
  ownSection('own:b', []),
])]);
const section = (layout: HubLayout, id: string): SectionLayout => layout.dashboards.flatMap((d) => d.sections ?? []).find((s) => s.id === id)!;

/** The hub with this layout, and what it keeps of the next one that a page saves. */
function hub(layout: HubLayout) {
  const shared = createSharedLayouts({ load: () => undefined, save: () => {} });
  const put = (next: HubLayout, knows: readonly string[]): HubLayout =>
    fromHub(shared.put(shared.get().revision, structuredClone({ layouts: { [ID]: next }, sectionSeeds: {}, knows })).doc.layouts)[ID]!;
  put(layout, KNOWN_KINDS);
  return { put, revision: () => shared.get().revision };
}
/** What the hub keeps when a page that does not know lists saves the layout after `change`. */
const saved = (change: (layout: HubLayout) => void, was = withList()): HubLayout => {
  const layout = asOlderPage(was);
  change(layout);
  return hub(was).put(layout, BEFORE);
};

test('a page says it knows lists, right after the chart', () => {
  expect(KNOWN_KINDS.slice(KNOWN_KINDS.indexOf('widget:chart')).slice(0, 3)).toEqual(['widget:chart', 'widget:list', 'house:mower']);
});

test('a page of before does not have the tile with a list, and what it saves keeps it whole and in its place', () => {
  expect(tileIds(asOlderPage(withList()), 'd-1', 'own:a')).toEqual(['t-1', 't-2']);
  const house = hub(withList());
  expect(house.put(asOlderPage(withList()), BEFORE)).toEqual(withList());
  expect(house.revision()).toBe(1);
  const kept = saved((layout) => { layout.dashboards[1]!.name = 'Keuken'; section(layout, 'own:b').tiles.push(section(layout, 'own:a').tiles.pop()!); });
  expect(kept.dashboards[1]!.name).toBe('Keuken');
  expect(section(kept, 'own:a')).toEqual({ ...section(withList(), 'own:a'), tiles: section(withList(), 'own:a').tiles.slice(0, 2) });
  expect(tileIds(kept, 'd-1', 'own:b')).toEqual(['t-2']);
});

test('a page that knows lists can take one away, and a section that a page of before took away takes its list along', () => {
  expect(hub(withList()).put(asOlderPage(withList()), KNOWN_KINDS)).toEqual(asOlderPage(withList()));
  expect(saved((layout) => { layout.dashboards[1]!.sections!.shift(); }).dashboards[1]!.sections!.map((s) => s.id)).toEqual(['own:b']);
});

test('a widget of version 2 keeps its settings and its size, whatever a page of before does around it', () => {
  const settings = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`s${i}`, ['7f000000-0000-4000-8000-000000000001/*', 'lights@here', 'asset:avondmeer', i, true, null][i % 6]!]));
  const own = tileLayout({ kind: 'widget', id: 't-own', size: 'wide', widget: 'own:planner', settings }, { cols: 3, rows: 3 });
  const kept = saved((layout) => { section(layout, 'own:a').tiles.reverse(); }, hubLayout([overview([ownSection('own:a', [own, sensorTile('t-1', 'd1')])])]));
  expect(section(kept, 'own:a').tiles).toEqual([sensorTile('t-1', 'd1'), own]);
});

// A page that the hub gave uses what it gets as it is: it has the tile, says that the widget is missing, and can move it.

test('a tile that such a page moved to another section or dashboard stands where it was put, and not twice', () => {
  const taken = (layout: HubLayout) => section(layout, 'own:a').tiles.splice(1, 1);
  const house = hub(withList());
  const below = withList();
  section(below, 'own:b').tiles.push(...taken(below));
  expect(house.put(below, BEFORE)).toEqual(below);
  const other = withList();
  other.dashboards.push(board('d-2', [ownSection('own:c', taken(other))]));
  expect(house.put(other, BEFORE)).toEqual(other);
});

test('another tile that such a page chose for a panel stays; one it left empty has its list back', () => {
  const panel = (...tiles: SectionLayout['tiles']): HubLayout => hubLayout([overview(null), board('d-1', [ownSection('own:panel:d-1', tiles)], { arrangement: { kind: 'panel' } })]);
  expect(saved(() => {}, panel(listTile('t-list')))).toEqual(panel(listTile('t-list')));
  expect(saved((layout) => { section(layout, 'own:panel:d-1').tiles = [sensorTile('t-1', 'd1')]; }, panel(listTile('t-list')))).toEqual(panel(sensorTile('t-1', 'd1')));
});

test('a panel over the whole screen alone is worth a copy beside the layouts', () => {
  const at = (arrangement: BoardArrangement): boolean => hasLater({ [ID]: hubLayout([overview(null), board('d-1', [], { arrangement })]) });
  expect([at({ kind: 'panel' }), at({ kind: 'panel', hideHeader: true }), at({ kind: 'grid', columns: 3 }), at({ kind: 'panel', full: true })]).toEqual([false, false, false, true]);
});
