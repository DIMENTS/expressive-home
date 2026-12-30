import { expect, test } from 'vitest';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { fromHub, hasLater, keepLater, KNOWN_KINDS, knowsPages } from '../../src/layout/keep-widgets';
import type { DashboardLayout, HubLayout } from '../../src/layout/types';
import { normalizeLayouts } from '../../src/storage/layout-normalize';
import { createLocalConfigStore, KEPT_KEY, STORAGE_KEY } from '../../src/storage/local-store';
import { board, deepFreeze, heroSection, hubLayout, overview, ownSection, sensorTile } from '../helpers/layout';
import { asOlderPage, KNOWS_1_8_1 } from '../helpers/older-page';

// A tablet with an older version saves its layout: what it does not know of a small panel comes back, and no tile is lost.

const ID = '5f2a00000000000000000c91';
/** What a page that does not know panels says it knows. */
const KNOWS_1_9_0 = KNOWN_KINDS.filter((kind) => kind !== 'pages');
const tiles = (from: string, count: number) => Array.from({ length: count }, (_, at) => sensorTile(`${from}${at}`, `d-${from}${at}`));
const VALUE = { text: '{a} buiten', slots: { a: { deviceId: 'd-warm', capabilityId: 'measure_temperature' } } };

const current = (): HubLayout => deepFreeze(normalizeLayouts({ [ID]: hubLayout([
  overview(null),
  board('d-1', [ownSection('own:x', tiles('x', 3))]),
  board('d-panel', [ownSection('own:1', tiles('a', 6), { name: 'Gang' }), ownSection('own:2', tiles('b', 2))], { arrangement: { kind: 'pages', value: VALUE } }),
], { names: { 'd-warm': 'Buitenmeter' } }) })[ID]!);

/** As such a page reads it and saves it: without the arrangement, and without a name it has no use for. */
const old = (change: (panel: DashboardLayout, layout: HubLayout) => void = () => {}): HubLayout => {
  const { names: _none, ...layout } = structuredClone(current()) as HubLayout;
  const read: HubLayout = { ...layout, names: {} };
  delete read.dashboards[2]!.arrangement;
  change(read.dashboards[2]!, read);
  return read;
};
function hub(layout = current()) {
  const shared = createSharedLayouts({ load: () => undefined, save: () => {} });
  const put = (next: HubLayout, knows: readonly string[] = KNOWS_1_9_0): HubLayout =>
    fromHub(shared.put(shared.get().revision, structuredClone({ layouts: { [ID]: next }, sectionSeeds: {}, knows })).doc.layouts)[ID]!;
  put(layout, KNOWN_KINDS);
  return { put, revision: () => shared.get().revision };
}

test('a page says that it knows them, last of all', () => {
  expect(KNOWN_KINDS.at(-1)).toBe('pages');
  expect([knowsPages({ knows: [...KNOWN_KINDS] }), knowsPages({ knows: KNOWS_1_9_0 }), knowsPages(null)]).toEqual([true, false, false]);
});

test('what a page of before panels or 1.8.1 saves without changing anything makes no new version', () => {
  const house = hub();
  expect(house.put(old())).toEqual(current());
  expect(house.put(asOlderPage(old()), KNOWS_1_8_1)).toEqual(current());
  expect(house.revision()).toBe(1);
});

test('whatever such a page made of it, it is a small panel again, outside the bar', () => {
  for (const change of [
    (panel) => { panel.arrangement = { kind: 'grid', columns: 3 }; },
    (panel) => { delete panel.inBar; },
  ] satisfies ((panel: DashboardLayout) => void)[]) expect(hub().put(old(change))).toEqual(current());
});

test('every tile that it added stays, also above what fits, and so does what is no page', () => {
  const kept = hub().put(old((panel) => {
    panel.sections![0]!.tiles.push(...tiles('new', 3));
    panel.sections!.push(heroSection('hero:d-panel'), ownSection('own:right', tiles('r', 2), { column: 'right' }));
  })).dashboards[2]!;
  expect(kept.arrangement).toEqual({ kind: 'pages', value: VALUE });
  expect(kept.sections!.map(({ id, tiles: on }) => [id, on.length])).toEqual([['own:1', 9], ['own:2', 2], ['hero:d-panel', 0], ['own:right', 2]]);
});

test('what it removed stays removed: a tile, a page, or the whole panel', () => {
  expect(hub().put(old((panel) => { panel.sections![0]!.tiles.pop(); panel.sections!.pop(); })).dashboards[2]!.sections!.map(({ tiles: on }) => on.length)).toEqual([5]);
  expect(hub().put(old((_, layout) => { layout.dashboards.pop(); })).dashboards.map(({ id }) => id)).toEqual(['overview', 'd-1']);
});

test('a page that knows them says itself what they are', () => {
  const changed = structuredClone(current()) as HubLayout;
  changed.dashboards[2]!.arrangement = { kind: 'pages' };
  expect(hub().put(changed, KNOWN_KINDS).dashboards[2]!.arrangement).toEqual({ kind: 'pages' });
});

test('who went back to an older version and forward again has them back', () => {
  expect(hasLater({ [ID]: current() })).toBe(true);
  expect(hasLater({ [ID]: hubLayout([overview(null), board('d-1', [ownSection('own:x', tiles('x', 1))])]) })).toBe(false);
  expect(normalizeLayouts(keepLater({ [ID]: old() }, { [ID]: current() }))).toEqual({ [ID]: current() });
});

/** A place where something is kept, as a hub and a browser have. */
const place = () => { const at: { value: unknown } = { value: null }; return { at, load: () => structuredClone(at.value), save: (value: unknown) => { at.value = structuredClone(value); } }; };

test('and also when that older version saved, over the copy it knows as well', () => {
  const [main, kept, panels] = [place(), place(), place()];
  const start = () => createSharedLayouts({ load: main.load, save: main.save, kept, panels });
  const first = start();
  first.put(first.get().revision, { layouts: { [ID]: current() }, sectionSeeds: {}, knows: KNOWN_KINDS });
  // a version without panels reads both without what it does not know, and writes both again with something else changed
  const saved = old((_, layout) => { layout.dashboards[1]!.name = 'Beneden'; });
  main.save({ revision: 2, layouts: { [ID]: saved }, sectionSeeds: {} });
  kept.save({ [ID]: saved });
  const back = start().get().layouts[ID]!;
  expect(back.dashboards[1]!.name).toBe('Beneden');
  expect(back.dashboards[2]).toEqual(current().dashboards[2]);
  expect(back.names).toEqual(current().names);
});

test('a panel that is gone leaves nothing behind to bring it back', () => {
  const [main, kept, panels] = [place(), place(), place()];
  const store = createSharedLayouts({ load: main.load, save: main.save, kept, panels });
  store.put(store.get().revision, { layouts: { [ID]: current() }, sectionSeeds: {}, knows: KNOWN_KINDS });
  expect(panels.at.value).not.toBeNull();
  const less = structuredClone(current()) as HubLayout;
  less.dashboards.pop();
  store.put(store.get().revision, { layouts: { [ID]: less }, sectionSeeds: {}, knows: KNOWN_KINDS });
  expect(panels.at.value).toBeNull();
});

test('the same in a browser with its own key', async () => {
  const items = new Map<string, string>();
  const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); }, removeItem: (key: string) => { items.delete(key); } };
  const store = createLocalConfigStore(storage);
  await store.save({ ...await store.load(), layouts: { [ID]: structuredClone(current()) as HubLayout } });
  const saved = old((_, layout) => { layout.dashboards[1]!.name = 'Beneden'; });
  items.set(STORAGE_KEY, JSON.stringify({ ...JSON.parse(items.get(STORAGE_KEY)!) as object, layouts: { [ID]: saved } }));
  items.set(KEPT_KEY, JSON.stringify({ [ID]: saved }));
  const back = (await store.load()).layouts[ID]!;
  expect([back.dashboards[1]!.name, back.dashboards[2]]).toEqual(['Beneden', current().dashboards[2]]);
});
