import { expect, test } from 'vitest';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { fromHub, hasLater, keepGestures, keepScreens, KNOWN_KINDS, knowsGestures, knowsScreens, withoutGestures, withoutScreens } from '../../src/layout/keep-widgets';
import type { HubLayout, SectionLayout, TileLayout } from '../../src/layout/types';
import { withEveryGesture } from '../helpers/gestures';
import { board, deepFreeze, flowTile, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';
import { asOlderPage } from '../helpers/older-page';

const ID = '5f2a00000000000000000c81';
const BEFORE = KNOWN_KINDS.filter((kind) => kind !== 'gestures' && kind !== 'screens');

const current = (): HubLayout => deepFreeze(withEveryGesture());
/** What a page without them sends: a photo it does know. */
const plain = (layout = current()): HubLayout => withoutScreens(withoutGestures({ [ID]: layout }))[ID]!;
/** What the hub keeps when a page that knows neither saves the layout after `change`. */
const saved = (change: (layout: HubLayout) => void, was = current()): HubLayout => {
  const layout = structuredClone(plain(was));
  change(layout);
  const incoming = { [ID]: deepFreeze(layout) };
  return keepScreens(keepGestures(incoming, { [ID]: was }), { [ID]: was })[ID]!;
};
const section = (layout: HubLayout, id: string): SectionLayout => layout.dashboards.flatMap((d) => d.sections ?? []).find((s) => s.id === id)!;
const tile = (layout: HubLayout, id: string): TileLayout => layout.dashboards.flatMap((d) => d.sections ?? []).flatMap((s) => s.tiles).find((t) => t.id === id)!;

test('a page says it knows own gestures and a choice of screens, after what came before them', () => {
  expect(KNOWN_KINDS.slice(KNOWN_KINDS.indexOf('photo')).slice(0, 3)).toEqual(['photo', 'gestures', 'screens']);
  const said = (knows: (doc: unknown) => boolean) => [knows({ knows: [...KNOWN_KINDS] }), knows({ knows: BEFORE }), knows({}), knows(null)];
  expect([said(knowsGestures), said(knowsScreens)]).toEqual([[true, false, false, false], [true, false, false, false]]);
  expect([knowsGestures({ knows: ['screens'] }), knowsScreens({ knows: ['gestures'] })]).toEqual([false, false]);
});

test('a page of before has none of them, and keeps every one, with the tile in another section too', () => {
  expect(JSON.stringify(plain())).not.toMatch(/"(hold|double|screens)"/);
  expect(tile(plain(), 't-1')).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { tap: { do: 'rooms' } }));
  expect(saved(() => {})).toEqual(current());
  const moved = saved((layout) => { section(layout, 'own:b').tiles.unshift(...section(layout, 'own:a').tiles.splice(0, 2)); });
  const expected = withEveryGesture();
  section(expected, 'own:b').tiles.unshift(...section(expected, 'own:a').tiles.splice(0, 2));
  expect(moved).toEqual(expected);
  // in the order it is always written in, so that no page takes it for something new
  expect(Object.keys(tile(moved, 't-1'))).toEqual(['id', 'spec', 'size', 'label', 'icon', 'source', 'tap', 'hold', 'double', 'screens']);
});

test('a tile or a section that such a page took away does not come back, and what it had neither', () => {
  const kept = saved((layout) => {
    section(layout, 'own:a').tiles = [];
    layout.dashboards.pop();
  });
  expect(kept).toEqual(hubLayout([overview([current().dashboards[0]!.sections![0]!, ownSection('own:a', [], { heading: false, screens: ['tablet', 'wall', 'laptop'] }), ownSection('own:b', [sensorTile('t-5', 'd5')])])]));
  expect(JSON.stringify(saved((layout) => { layout.dashboards[0]!.sections = layout.dashboards[0]!.sections!.filter((s) => s.id !== 'own:a'); }).dashboards[0])).not.toMatch(/hold|double|screens/);
});

test('what such a page changed itself counts, and a tile that is no longer of a device has no gesture', () => {
  const kept = saved((layout) => {
    Object.assign(tile(layout, 't-1'), { tap: { do: 'nothing' }, size: 'wide' });
    section(layout, 'own:a').tiles[1] = { ...flowTile('t-2', 'f9') };
    section(layout, 'own:a').name = 'Klimaat';
  });
  expect(tile(kept, 't-1')).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { size: 'wide', tap: { do: 'nothing' }, hold: { do: 'self' }, double: { do: 'popup', boardId: 'd-2', sectionId: 'own:c' }, screens: ['wall'] }));
  expect(tile(kept, 't-2')).toEqual(flowTile('t-2', 'f9'));
  expect(section(kept, 'own:a')).toMatchObject({ name: 'Klimaat', screens: ['tablet', 'wall', 'laptop'] });
});

test('a choice of screens never comes on a hero, and nothing a page of before sends along unread counts', () => {
  expect(section(saved((layout) => { Object.assign(section(layout, 'own:a'), { kind: 'hero' }); }), 'own:a')).not.toHaveProperty('screens');
  const stale = structuredClone(plain());
  Object.assign(tile(stale, 't-5'), { hold: { do: 'open' }, double: { do: 'rooms' }, screens: ['phone'] });
  Object.assign(section(stale, 'own:b'), { screens: ['phone'] });
  expect(keepScreens(keepGestures(withoutScreens(withoutGestures({ [ID]: stale })), { [ID]: current() }), { [ID]: current() })).toEqual({ [ID]: current() });
});

test('a house the hub did not know, and one without them, come in as they are', () => {
  const layout = deepFreeze(hubLayout([overview([ownSection('own:a', [sensorTile('t-1', 'd1')])]), board('d-2', []), board('d-3', null)]));
  for (const keep of [keepGestures, keepScreens]) {
    expect(keep({ [ID]: layout }, {})).toEqual({ [ID]: layout });
    expect(JSON.stringify(keep({ [ID]: layout }, { [ID]: layout }))).toBe(JSON.stringify({ [ID]: layout }));
  }
  expect([withoutGestures({ [ID]: layout })[ID], withoutScreens({ [ID]: layout })[ID]].map((same) => same === layout)).toEqual([true, true]);
});

test('each of them alone is worth a copy beside the layouts', () => {
  const at = (partial: Partial<TileLayout>, more: Partial<SectionLayout> = {}): boolean => hasLater({ [ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'd1', 'measure_temperature', partial)], more)])]) });
  expect([at({}), at({ tap: { do: 'rooms' } }), at({ hold: { do: 'self' } }), at({ double: { do: 'open' } }), at({ screens: ['wall'] }), at({}, { screens: ['phone'] })]).toEqual([false, false, true, true, true, true]);
  const clock = tileLayout({ kind: 'widget', id: 't-1', size: 'single', widget: 'clock', settings: {} }, { screens: ['wall'] });
  expect(hasLater({ [ID]: hubLayout([overview([ownSection('own:a', [clock])])]) })).toBe(true);
});

test('through the hub: a page of before keeps them, a page of now that leaves them out really takes them away', () => {
  const hub = createSharedLayouts({ load: () => undefined, save: () => {} });
  const put = (layout: HubLayout, knows: readonly string[]) => {
    const { doc } = hub.put(hub.get().revision, structuredClone({ layouts: { [ID]: layout }, sectionSeeds: {}, knows }));
    return { revision: doc.revision, layout: fromHub(doc.layouts)[ID]! };
  };
  put(withEveryGesture(), KNOWN_KINDS);
  // left out or sent along unread: nothing changes, so there is no new version
  expect([put(plain(), BEFORE), put(current(), BEFORE), put(asOlderPage(current()), ['widget'])]).toEqual([1, 1, 1].map((revision) => ({ revision, layout: current() })));
  const fewer = withEveryGesture();
  delete tile(fewer, 't-1').hold;
  delete tile(fewer, 't-4').screens;
  delete section(fewer, 'own:a').screens;
  expect(put(fewer, KNOWN_KINDS)).toEqual({ revision: 2, layout: fewer });
  // a page that knows only the one keeps the other
  const wall = structuredClone(fewer);
  delete tile(wall, 't-2').hold;
  delete tile(wall, 't-1').screens;
  const half = structuredClone(fewer);
  delete tile(half, 't-2').hold;
  expect(put(wall, KNOWN_KINDS.filter((kind) => kind !== 'screens'))).toEqual({ revision: 3, layout: half });
  expect(put(plain(), KNOWN_KINDS)).toEqual({ revision: 4, layout: plain() });
});
