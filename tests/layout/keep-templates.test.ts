import { expect, test } from 'vitest';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { fromHub, hasLater, keepLater, keepTemplates, KNOWN_KINDS, knowsTemplates, withoutTemplates } from '../../src/layout/keep-widgets';
import type { HubLayout, SectionLayout, TileLayout } from '../../src/layout/types';
import { board, deepFreeze, flowTile, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';
import { asOlderPage } from '../helpers/older-page';
import { BIG_NUMBER, ROUND_DIAL, withEveryTemplate } from '../helpers/templates';

const ID = '5f2a00000000000000000c81';
const BEFORE = KNOWN_KINDS.filter((kind) => kind !== 'templates');

const current = (): HubLayout => deepFreeze(withEveryTemplate());
/** What the hub keeps when a page that does not know templates saves the layout after `change`. */
const saved = (change: (layout: HubLayout) => void, was = current()): HubLayout => {
  const layout = asOlderPage(was);
  change(layout);
  return keepTemplates({ [ID]: deepFreeze(layout) }, { [ID]: was })[ID]!;
};
const section = (layout: HubLayout, id: string): SectionLayout => layout.dashboards.flatMap((d) => d.sections ?? []).find((s) => s.id === id)!;
const tile = (layout: HubLayout, id: string): TileLayout => layout.dashboards.flatMap((d) => d.sections ?? []).flatMap((s) => s.tiles).find((t) => t.id === id)!;
/** The templates of a layout, by the id of the tile. */
const templates = (layout: HubLayout) => Object.fromEntries(layout.dashboards.flatMap((d) => d.sections ?? []).flatMap((s) => s.tiles).flatMap((t) => (t.template ? [[t.id, t.template]] : [])));

test('a page says it knows templates, after what came before them', () => {
  expect(KNOWN_KINDS.slice(KNOWN_KINDS.indexOf('screens')).slice(0, 2)).toEqual(['screens', 'templates']);
  expect([knowsTemplates({ knows: [...KNOWN_KINDS] }), knowsTemplates({ knows: BEFORE }), knowsTemplates({}), knowsTemplates(null)]).toEqual([true, false, false, false]);
});

test('a page of before has none of them, and keeps every one, also the plain tile, with the tile in another section too', () => {
  const plain = withoutTemplates({ [ID]: current() })[ID]!;
  expect(JSON.stringify(plain)).not.toMatch(/template|tpl-|widget:/);
  // the names of the devices for them are no use to it either, and come back
  expect(asOlderPage(current())).toEqual({ ...plain, names: { d1: 'Een' } });
  expect(saved(() => {})).toEqual(current());
  const moved = saved((layout) => { section(layout, 'own:b').tiles.unshift(...section(layout, 'own:a').tiles.splice(0, 2)); });
  const expected = withEveryTemplate();
  section(expected, 'own:b').tiles.unshift(...section(expected, 'own:a').tiles.splice(0, 2));
  expect(moved).toEqual(expected);
  // whatever else it changed on the tile, the template stays whole
  const other = saved((layout) => { Object.assign(tile(layout, 't-1'), { icon: 'bolt', label: 'Binnen', size: 'wide' }); });
  expect(tile(other, 't-1')).toMatchObject({ icon: 'bolt', label: 'Binnen', size: 'wide', template: tile(current(), 't-1').template });
});

test('a tile that such a page took away, or made another kind of, has no template any more', () => {
  const kept = saved((layout) => {
    section(layout, 'own:a').tiles.shift();
    layout.dashboards.pop();
  });
  expect(templates(kept)).toEqual({ 't-2': { use: false }, 't-3': { use: 'widget:ring' }, 't-4': { use: 'tpl-start-round-button' } });
  expect(kept.names).toEqual({ d1: 'Een' });
  const asSwitch = tileLayout({ kind: 'switch', id: 't-3', deviceId: 'd3', size: 'single', onoffCapabilityId: 'onoff', detailCapabilityId: null });
  const camera = tileLayout({ kind: 'camera', id: 't-2', deviceId: 'd2', size: 'wide' });
  const others = saved((layout) => { section(layout, 'own:a').tiles.splice(1, 2, camera, asSwitch); });
  expect(section(others, 'own:a').tiles.slice(1)).toEqual([camera, asSwitch, tile(current(), 't-4')]);
  // another value of the same kind is still the same tile
  const other = saved((layout) => { tile(layout, 't-1').spec = { ...sensorTile('t-1', 'd1', 'measure_humidity').spec }; });
  expect(tile(other, 't-1').template).toEqual(tile(current(), 't-1').template);
});

test('nothing a page of before sends along unread counts', () => {
  const stale = withEveryTemplate();
  Object.assign(tile(stale, 't-1'), { template: { use: BIG_NUMBER } });
  Object.assign(tile(stale, 't-5'), { template: { use: ROUND_DIAL } });
  expect(keepTemplates(withoutTemplates({ [ID]: stale }), { [ID]: current() })).toEqual({ [ID]: current() });
});

test('a house the hub did not know, and one without templates, come in as they are', () => {
  const plain = deepFreeze(hubLayout([overview([ownSection('own:a', [sensorTile('t-1', 'd1'), flowTile('t-2', 'f1')])]), board('d-2', []), board('d-3', null)], { names: { d1: 'Een' } }));
  expect(keepTemplates({ [ID]: plain }, {})).toEqual({ [ID]: plain });
  expect(JSON.stringify(keepTemplates({ [ID]: plain }, { [ID]: plain }))).toBe(JSON.stringify({ [ID]: plain }));
  expect(withoutTemplates({ [ID]: plain })[ID]).toBe(plain);
});

test('any template of a tile, the plain tile too, is worth a copy beside the layouts, and comes back from it', () => {
  const at = (partial: Partial<TileLayout>): boolean => hasLater({ [ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'd1', 'measure_temperature', partial)])])]) });
  expect([at({}), at({ template: { use: ROUND_DIAL } }), at({ template: { use: 'widget:ring' } }), at({ template: { use: false } })]).toEqual([false, true, true, true]);
  expect(keepLater({ [ID]: asOlderPage(current()) }, { [ID]: current() })).toEqual({ [ID]: current() });
});

test('through the hub: a page of before keeps every template, a page of now that leaves one out really takes it away', () => {
  const hub = createSharedLayouts({ load: () => undefined, save: () => {} });
  const put = (layout: HubLayout, knows: readonly string[]) => {
    const { doc } = hub.put(hub.get().revision, structuredClone({ layouts: { [ID]: layout }, sectionSeeds: {}, knows }));
    return { revision: doc.revision, layout: fromHub(doc.layouts)[ID]! };
  };
  put(withEveryTemplate(), KNOWN_KINDS);
  const older = asOlderPage(current());
  // left out or sent along unread: nothing changes, so there is no new version
  expect([put(older, BEFORE), put(current(), BEFORE), put(older, ['widget'])]).toEqual([1, 1, 1].map((revision) => ({ revision, layout: current() })));
  const fewer = withEveryTemplate();
  delete tile(fewer, 't-1').template;
  tile(fewer, 't-2').template = { use: BIG_NUMBER };
  expect(put(fewer, KNOWN_KINDS)).toEqual({ revision: 2, layout: fewer });
  // and what was taken away or chosen there meanwhile is not undone by a page of before that still has the old one
  expect(put(current(), BEFORE)).toEqual({ revision: 2, layout: fewer });
  expect(put(withoutTemplates({ [ID]: fewer })[ID]!, KNOWN_KINDS)).toEqual({ revision: 3, layout: withoutTemplates({ [ID]: fewer })[ID] });
});
