import { expect, test } from 'vitest';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { fromHub, hasLater, keepLater, keepPanelFull, KNOWN_KINDS, knowsPanelFull, withoutPanelFull } from '../../src/layout/keep-widgets';
import type { BoardArrangement, DashboardLayout, HubLayout } from '../../src/layout/types';
import { normalizeLayouts } from '../../src/storage/layout-normalize';
import { board, deepFreeze, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';
import { listTile, OTHER_STORE, STORE } from '../helpers/lists';
import { KNOWS_1_8_1 } from '../helpers/older-page';

const ID = '5f2a00000000000000000c81';

const panel = (id: string, tiles: ReturnType<typeof sensorTile>[], arrangement: BoardArrangement): DashboardLayout =>
  board(id, [ownSection(`own:panel:${id}`, tiles, { name: null })], { arrangement });
const list = () => listTile('t-list', STORE, 'Boodschappen', { rows: 3 });
const planner = () => tileLayout({ kind: 'widget', id: 't-own', size: 'wide', widget: 'own:planner', settings: { title: 'Week', store: OTHER_STORE } }, { cols: 4 });

/** Two panels over the whole screen: a list with the button at the top left, and an own widget that keeps something. */
const current = (): HubLayout => deepFreeze(hubLayout([
  overview(null),
  panel('d-list', [list()], { kind: 'panel', hideHeader: true, full: true, corner: 'tl' }),
  panel('d-own', [planner()], { kind: 'panel', full: true }),
]));

/** The same as a page of 1.8.1 reads and writes it, letter by letter: it knows no list, no whole screen and no corner. */
const FROM_1_8_1 = '{"dashboards":[{"id":"overview","name":null,"icon":null,"sections":null},{"id":"d-list","name":null,"icon":null,"sections":[{"id":"own:panel:d-list","kind":"own","column":"left","name":null,"icon":null,"tiles":[],"hero":null}],"arrangement":{"kind":"panel","hideHeader":true}},{"id":"d-own","name":null,"icon":null,"sections":[{"id":"own:panel:d-own","kind":"own","column":"left","name":null,"icon":null,"tiles":[{"id":"t-own","spec":{"kind":"widget","id":"t-own","size":"wide","widget":"own:planner","settings":{"title":"Week","store":"fedcba9876543210fedcba9876543210"}},"size":"wide","label":null,"icon":null,"source":"device","cols":4}],"hero":null}],"arrangement":{"kind":"panel"}}],"known":[],"names":{}}';
const old = (change: (layout: HubLayout) => void = () => {}): HubLayout => {
  const layout = JSON.parse(FROM_1_8_1) as HubLayout;
  change(layout);
  return layout;
};

/** The hub with those two panels, and what it keeps of the next layout that a page saves. */
function hub(layout = current()) {
  const shared = createSharedLayouts({ load: () => undefined, save: () => {} });
  const put = (next: HubLayout, knows: readonly string[] = KNOWS_1_8_1): HubLayout =>
    fromHub(shared.put(shared.get().revision, structuredClone({ layouts: { [ID]: next }, sectionSeeds: {}, knows })).doc.layouts)[ID]!;
  put(layout, KNOWN_KINDS);
  return { put, revision: () => shared.get().revision };
}

test('a page says it knows a panel over the whole screen, after the icons of the library', () => {
  expect(KNOWN_KINDS[KNOWN_KINDS.indexOf('icon-file') + 1]).toBe('panel-full');
  expect([knowsPanelFull({ knows: [...KNOWN_KINDS] }), knowsPanelFull({ knows: KNOWS_1_8_1 }), knowsPanelFull({}), knowsPanelFull(null)]).toEqual([true, false, false, false]);
});

test('what a page of 1.8.1 saves has the whole screen, the corner, the list and what a widget keeps again', () => {
  const house = hub();
  expect(house.put(old())).toEqual(current());
  // nothing changed, so there is no new version either
  expect(house.revision()).toBe(1);
  // and so has a browser with its own key, where an older tab saved
  expect(normalizeLayouts(keepLater({ [ID]: old() }, { [ID]: current() }))).toEqual({ [ID]: current() });
});

test('the header follows what such a page says of it', () => {
  const swapped = hub().put(old((layout) => {
    layout.dashboards[1]!.arrangement = { kind: 'panel' };
    layout.dashboards[2]!.arrangement = { kind: 'panel', hideHeader: true };
  }));
  expect(swapped.dashboards.slice(1).map((d) => d.arrangement)).toEqual([{ kind: 'panel', full: true, corner: 'tl' }, { kind: 'panel', hideHeader: true, full: true }]);
});

test('a dashboard that is no longer a panel, or is gone, gets nothing back', () => {
  const changed = hub().put(old((layout) => {
    layout.dashboards[1]!.arrangement = { kind: 'grid', columns: 3 };
    layout.dashboards.pop();
    layout.dashboards.push(panel('d-new', [sensorTile('t-9', 'd9')], { kind: 'panel' }));
  }));
  expect(changed.dashboards.map((d) => [d.id, d.arrangement])).toEqual([['overview', undefined], ['d-list', { kind: 'grid', columns: 3 }], ['d-new', { kind: 'panel' }]]);
  const usual = hub().put(old((layout) => { for (const dashboard of layout.dashboards) delete dashboard.arrangement; layout.dashboards[1]!.sections!.push(ownSection('own:b', [])); }));
  expect(usual.dashboards[1]).not.toHaveProperty('arrangement');
});

test('a page that knows it and takes it away does not get it back', () => {
  const fewer = structuredClone(current()) as HubLayout;
  fewer.dashboards[1]!.arrangement = { kind: 'panel', hideHeader: true };
  fewer.dashboards[2]!.arrangement = { kind: 'panel', full: true, corner: 'bl' };
  const house = hub();
  expect(house.put(fewer, KNOWN_KINDS)).toEqual(fewer);
  // and a page of before after it brings nothing of before back
  expect(house.put(old())).toEqual(fewer);
});

test('what a page of before sends along unread does not count, and a layout without it stays the same object', () => {
  const stale = structuredClone(current()) as HubLayout;
  stale.dashboards[1]!.arrangement = { kind: 'panel', hideHeader: true, full: true, corner: 'bl' };
  delete (stale.dashboards[2]!.arrangement as { full?: true }).full;
  expect(keepPanelFull(withoutPanelFull({ [ID]: stale }), { [ID]: current() })).toEqual({ [ID]: current() });
  const plain = deepFreeze(hubLayout([overview(null), panel('d-1', [sensorTile('t-1', 'd1')], { kind: 'panel', hideHeader: true }), board('d-2', [], { arrangement: { kind: 'grid', columns: 2 } }), board('d-3', [])]));
  expect(withoutPanelFull({ [ID]: plain })[ID]).toBe(plain);
  expect(hasLater({ [ID]: plain })).toBe(false);
  expect(keepPanelFull({ [ID]: plain }, {})).toEqual({ [ID]: plain });
  expect(JSON.stringify(keepPanelFull({ [ID]: plain }, { [ID]: plain }))).toBe(JSON.stringify({ [ID]: plain }));
});
