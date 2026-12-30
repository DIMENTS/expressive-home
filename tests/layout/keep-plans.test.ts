import { expect, test } from 'vitest';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { boardFromLayout } from '../../src/layout/board';
import { fromHub, hasLater, keepLater, keepPlans, KNOWN_KINDS, knowsPlans, toPages, withoutPlans } from '../../src/layout/keep-widgets';
import { valueRef, type HubLayout, type SectionLayout, type TileLayout } from '../../src/layout/types';
import { normalizeLayouts } from '../../src/storage/layout-normalize';
import { cap, device, snapshot } from '../helpers/build';
import { board, deepFreeze, hubLayout, overview, ownSection, sensorTile, tileIds, tileLayout } from '../helpers/layout';
import { listTile, STORE } from '../helpers/lists';
import { asOlderPage } from '../helpers/older-page';
import { aPlan, aPlanSection, aSpot } from '../helpers/plans';

const ID = '5f2a00000000000000000c81';
const PANEL = 'own:panel:d-p';
/** What a page of before floor plans says it knows. */
const BEFORE = KNOWN_KINDS.filter((kind) => kind !== 'plan');

/** That section on a dashboard of its own, with tiles of their own names. */
const panelSection = (partial: Partial<SectionLayout> = {}): SectionLayout => {
  const section = aPlanSection(PANEL, { name: null, ...partial });
  return { ...section, tiles: section.tiles.map((tile) => ({ ...tile, id: `q${tile.id}`, spec: { ...tile.spec, id: `q${tile.id}` } })) };
};
/** A floor plan among other sections, and one that is a dashboard by itself. */
const current = (partial: Partial<SectionLayout> = {}): HubLayout => deepFreeze(normalizeLayouts({ [ID]: hubLayout([
  overview(null),
  board('d-1', [aPlanSection('own:plan'), ownSection('own:b', [sensorTile('t-9', 'd9')])]),
  board('d-p', [panelSection(partial)], { arrangement: { kind: 'panel', hideHeader: true } }),
], { names: { contact: 'Voordeur', [valueRef('contact', 'alarm_contact')]: 'Contact', lamp: 'Plafond', d1: 'Buiten' } }) })[ID]!);

/** What the hub has left of the next layout that a page saves. */
function hub(layout = current()) {
  const shared = createSharedLayouts({ load: () => undefined, save: () => {} });
  const put = (next: HubLayout, knows: readonly string[] = BEFORE): HubLayout =>
    fromHub(shared.put(shared.get().revision, structuredClone({ layouts: { [ID]: next }, sectionSeeds: {}, knows })).doc.layouts)[ID]!;
  put(layout, KNOWN_KINDS);
  return { put, revision: () => shared.get().revision };
}

/** A page that sends along what it does not know, as it was given it. */
const asGiven = (layout: HubLayout): HubLayout => structuredClone(layout) as HubLayout;
/** That one, and one that leaves out what it does not know. */
const PAGES = [asGiven, asOlderPage] as const;
const changed = (layout: HubLayout, change: (layout: HubLayout) => void): HubLayout => { change(layout); return layout; };

const sectionIn = (layout: HubLayout, id: string): SectionLayout | undefined => layout.dashboards.flatMap((d) => d.sections ?? []).find((section) => section.id === id);
const tileIn = (layout: HubLayout, id: string): TileLayout | undefined => layout.dashboards.flatMap((d) => (d.sections ?? []).flatMap((s) => s.tiles)).find((tile) => tile.id === id);

test('a page says it knows floor plans, after panels over the whole screen', () => {
  expect(KNOWN_KINDS.slice(KNOWN_KINDS.indexOf('panel-full'))).toEqual(['panel-full', 'plan', 'places', 'pages']);
  expect([knowsPlans({ knows: [...KNOWN_KINDS] }), knowsPlans({ knows: BEFORE }), knowsPlans({}), knowsPlans(null)]).toEqual([true, false, false, false]);
});

test('what a page of before saves has every floor plan and every place again, whatever it does with what it does not know', () => {
  // its colour, its own text, its strip and what lies under the rooms are all in there
  expect(JSON.stringify(current())).toMatch(/"look":"area".*"area":/);
  expect(JSON.stringify(current())).toMatch(/"strip":.*"label":.*"ground":.*"darkFile":/);
  for (const page of PAGES) {
    const house = hub();
    expect(house.put(page(current()))).toEqual(current());
    // nothing changed, so there is no new version either
    expect(house.revision()).toBe(1);
  }
});

test('a floor plan that such a page still has of before does not win from the one of now', () => {
  const stale = changed(asGiven(current()), (layout) => {
    for (const id of ['own:plan', PANEL]) {
      const section = sectionIn(layout, id)!;
      section.plan = { floors: [{ ...aPlan().floors[0]!, name: 'Van toen', rooms: [] }] };
      section.tiles[0]!.at = [aSpot({ x: 1, y: 1 })];
      section.tiles[4]!.at = [aSpot({ x: 2, y: 2 })];
    }
    sectionIn(layout, 'own:b')!.plan = aPlan();
  });
  expect(hub().put(stale)).toEqual(current());
});

test('a panel keeps every tile and every point when such a page saves the one tile it draws', () => {
  const older = changed(asOlderPage(current()), (layout) => { layout.dashboards[2]!.arrangement = { kind: 'panel' }; });
  expect(tileIds(older, 'd-p', PANEL)).toEqual(['qp-1']);
  const saved = hub().put(older);
  expect(sectionIn(saved, PANEL)).toEqual(sectionIn(current(), PANEL));
  expect(saved.dashboards[2]!.arrangement).toEqual({ kind: 'panel' });
  // what it changed on that tile stays, beside its places
  const named = hub().put(changed(asOlderPage(current()), (layout) => { tileIn(layout, 'qp-1')!.label = 'Keuken'; }));
  expect(tileIn(named, 'qp-1')).toEqual({ ...tileIn(current(), 'qp-1')!, label: 'Keuken' });
  expect(tileIds(named, 'd-p', PANEL)).toEqual(tileIds(current(), 'd-p', PANEL));
});

test('the tiles before the one such a page draws come back in their place', () => {
  const listFirst = deepFreeze(changed(asGiven(current()), (layout) => { sectionIn(layout, PANEL)!.tiles.unshift(listTile('t-list', STORE, 'Boodschappen')); }));
  const older = asOlderPage(listFirst);
  expect(tileIds(older, 'd-p', PANEL)).toEqual(['qp-1']);
  expect(hub(listFirst).put(older, BEFORE.filter((kind) => kind !== 'widget:list'))).toEqual(listFirst);
  // and with only a list on the plan, which it does not know at all
  const only = deepFreeze(changed(asGiven(current()), (layout) => { sectionIn(layout, PANEL)!.tiles = [listTile('t-list', STORE, 'Boodschappen')]; }));
  expect(tileIds(asOlderPage(only), 'd-p', PANEL)).toEqual([]);
  expect(hub(only).put(asOlderPage(only), BEFORE.filter((kind) => kind !== 'widget:list'))).toEqual(only);
});

test('another tile in a panel is a choice for the whole of it, and so is nothing at all', () => {
  for (const page of PAGES) {
    const other = hub().put(changed(page(current()), (layout) => { sectionIn(layout, PANEL)!.tiles = [sensorTile('t-new', 'd5')]; }));
    expect(sectionIn(other, PANEL)).toEqual(ownSection(PANEL, [sensorTile('t-new', 'd5')], { name: null }));
    const none = hub().put(changed(page(current()), (layout) => { layout.dashboards[2]!.sections = []; }));
    expect(none.dashboards[2]!.sections).toEqual([]);
    // the plan on the other dashboard has nothing to do with it
    expect(sectionIn(none, 'own:plan')).toEqual(sectionIn(current(), 'own:plan'));
  }
});

/** That page or app after it, when there is an older one between two of this version: by the hub, or by the copy beside the layouts. */
const WAYS: readonly ((older: HubLayout, layout?: HubLayout) => HubLayout)[] = [
  (older, layout) => hub(layout).put(older, BEFORE.filter((kind) => kind !== 'widget:list')),
  (older, layout = current()) => normalizeLayouts(keepLater({ [ID]: older }, { [ID]: layout }))[ID]!,
];

test('a panel that such a page made a dashboard as any other keeps every tile, also beside one that was added there', () => {
  const add = (layout: HubLayout): HubLayout => changed(layout, (next) => {
    delete next.dashboards[2]!.arrangement;
    sectionIn(next, PANEL)!.tiles.push(sensorTile('t-new', 'd5'));
  });
  const listFirst = deepFreeze(changed(asGiven(current()), (layout) => { sectionIn(layout, PANEL)!.tiles.unshift(listTile('t-list', STORE, 'Boodschappen')); }));
  for (const way of WAYS) {
    const older = add(asOlderPage(current()));
    expect(tileIds(older, 'd-p', PANEL)).toEqual(['qp-1', 't-new']);
    // what is new there has no place on the plan
    expect(way(older)).toEqual(add(asGiven(current())));
    // a tile it does not know at all comes back beside the others
    expect(way(add(asOlderPage(listFirst)), listFirst)).toEqual(add(asGiven(listFirst)));
  }
  expect(hub().put(add(asGiven(current())))).toEqual(add(asGiven(current())));
});

test('the one tile such a page draws of a panel can go there, and only that one goes', () => {
  const without = (layout: HubLayout, ...ids: string[]): HubLayout => changed(asGiven(layout), (next) => { const section = sectionIn(next, PANEL)!; section.tiles = section.tiles.filter(({ id }) => !ids.includes(id)); });
  const listFirst = deepFreeze(changed(asGiven(current()), (layout) => { sectionIn(layout, PANEL)!.tiles.unshift(listTile('t-list', STORE, 'Boodschappen')); }));
  for (const way of WAYS) {
    for (const layout of [current(), listFirst]) {
      // its device was gone, and somebody there said that it may be forgotten
      const older = changed(asOlderPage(layout), (next) => { sectionIn(next, PANEL)!.tiles = []; });
      expect(way(older, layout)).toEqual(without(layout, 'qp-1'));
    }
    // moved elsewhere it is there, and not in the panel as well
    const moved = way(changed(asOlderPage(current()), (next) => { sectionIn(next, 'own:b')!.tiles.push(sectionIn(next, PANEL)!.tiles.pop()!); }));
    expect([tileIds(moved, 'd-1', 'own:b'), tileIds(moved, 'd-p', PANEL), tileIn(moved, 'qp-1')!.at]).toEqual([['t-9', 'qp-1'], ['qp-2', 'qp-3', 'qp-4', 'qp-5', 'qp-6'], undefined]);
  }
});

test('what a page that has every tile of a panel forgets stays away, however many are left', () => {
  const all = tileIds(current(), 'd-p', PANEL);
  for (const left of [all.slice(2), all.slice(0, 1), all.slice(3, 4), []]) {
    const house = hub();
    const forgot = changed(asGiven(current()), (layout) => { const section = sectionIn(layout, PANEL)!; section.tiles = section.tiles.filter(({ id }) => left.includes(id)); });
    expect(house.put(forgot)).toEqual(forgot);
    // and it is not told of them again, since saving once more brings none of them back
    expect(house.put(asGiven(forgot))).toEqual(forgot);
    expect(house.revision()).toBe(2);
  }
});

test('a panel with a floor plan that has no tiles yet keeps it', () => {
  const drawing = deepFreeze(changed(asGiven(current()), (layout) => { sectionIn(layout, PANEL)!.tiles = []; }));
  for (const page of PAGES) expect(hub(drawing).put(page(drawing))).toEqual(drawing);
});

test('what such a page removes from another dashboard stays removed, and a tile it moves or adds has no place', () => {
  for (const page of PAGES) {
    const saved = hub().put(changed(page(current()), (layout) => {
      const [plan, other] = layout.dashboards[1]!.sections!;
      plan!.tiles.shift();
      other!.tiles.push(plan!.tiles.shift()!);
      plan!.tiles.push(sensorTile('t-new', 'd5'));
    }));
    expect([tileIds(saved, 'd-1', 'own:plan'), tileIds(saved, 'd-1', 'own:b')]).toEqual([['p-3', 'p-4', 'p-5', 'p-6', 't-new'], ['t-9', 'p-2']]);
    expect(sectionIn(saved, 'own:plan')!.plan).toEqual(aPlan());
    expect(['p-2', 'p-3', 'p-4', 't-new'].map((id) => tileIn(saved, id)!.at)).toEqual([undefined, tileIn(current(), 'p-3')!.at, tileIn(current(), 'p-4')!.at, undefined]);
    const fewer = hub().put(changed(page(current()), (layout) => { layout.dashboards[1]!.sections!.shift(); layout.dashboards.pop(); }));
    expect(fewer.dashboards.map((d) => (d.sections ?? []).map((s) => s.id))).toEqual([[], ['own:b']]);
    expect(JSON.stringify(fewer)).not.toMatch(/"plan"|"at"/);
  }
});

test('a tile that such a page put elsewhere is not in the panel as well', () => {
  const saved = hub().put(changed(asOlderPage(current()), (layout) => { sectionIn(layout, 'own:b')!.tiles.push(structuredClone(tileIn(current(), 'qp-2')!)); }));
  expect([tileIds(saved, 'd-p', PANEL), tileIds(saved, 'd-1', 'own:b')]).toEqual([['qp-1', 'qp-3', 'qp-4', 'qp-5', 'qp-6'], ['t-9', 'qp-2']]);
});

test('a panel stays one for a page that knows no panels, as long as something of the floor plan is there', () => {
  const older = BEFORE.filter((kind) => kind !== 'free-layout');
  /** Such a page draws the section as any other, with all of its tiles. */
  const loose = (change: (section: SectionLayout) => void = () => {}): HubLayout => changed(withoutPlans({ [ID]: asGiven(current()) })[ID]!, (layout) => {
    delete layout.dashboards[2]!.arrangement;
    change(sectionIn(layout, PANEL)!);
  });
  expect(hub().put(loose(), older)).toEqual(current());
  const more = hub().put(loose((section) => { section.tiles.push(sensorTile('t-new', 'd5')); }), older);
  expect(more.dashboards[2]!.arrangement).toEqual({ kind: 'panel', hideHeader: true });
  expect([tileIds(more, 'd-p', PANEL), sectionIn(more, PANEL)!.plan]).toEqual([['qp-1', 'qp-2', 'qp-3', 'qp-4', 'qp-5', 'qp-6', 't-new'], aPlan()]);
  // with nothing of it left there are more tiles than a panel has, and none of them goes
  const others = hub().put(loose((section) => { section.tiles = [sensorTile('t-1', 'd5'), sensorTile('t-2', 'd6')]; }), older);
  expect([others.dashboards[2]!.arrangement, tileIds(others, 'd-p', PANEL), sectionIn(others, PANEL)!.plan]).toEqual([undefined, ['t-1', 't-2'], undefined]);
});

test('a page that knows floor plans and takes one away does not get it back', () => {
  const fewer = changed(asGiven(current()), (layout) => {
    delete sectionIn(layout, 'own:plan')!.plan;
    for (const tile of sectionIn(layout, 'own:plan')!.tiles) delete tile.at;
    delete tileIn(layout, 'qp-1')!.at;
  });
  const house = hub();
  expect(house.put(fewer, KNOWN_KINDS)).toEqual(fewer);
  // and a page of before after it brings nothing of before back
  for (const page of PAGES) expect(house.put(page(fewer))).toEqual(fewer);
});

test('the names of what a floor plan stands on come back with it', () => {
  // such a page has no use for the name of a contact in a door, nor for those of tiles it leaves out
  const older = changed(asOlderPage(current()), (layout) => { layout.names = {}; layout.dashboards.splice(1, 1); });
  expect(hub().put(older).names).toEqual({ contact: 'Voordeur', [valueRef('contact', 'alarm_contact')]: 'Contact', d1: 'Buiten' });
  const newer = changed(asOlderPage(current()), (layout) => { layout.names = { contact: 'Achterdeur' }; });
  expect(hub().put(newer).names).toMatchObject({ contact: 'Achterdeur' });
});

test('a layout without floor plans stays the same object, and only one with them has something to keep', () => {
  const plain = deepFreeze(hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'd1')])])]));
  expect(withoutPlans({ [ID]: plain })[ID]).toBe(plain);
  expect(keepPlans({ [ID]: plain }, { [ID]: plain })).toEqual({ [ID]: plain });
  expect(keepPlans({ [ID]: plain }, {})).toEqual({ [ID]: plain });
  expect([hasLater({ [ID]: plain }), hasLater({ [ID]: current() }), hasLater(withoutPlans({ [ID]: current() }))]).toEqual([false, true, false]);
  expect(JSON.stringify(withoutPlans({ [ID]: current() }))).not.toMatch(/"plan"|"at"/);
  // without its plan the section has all of its tiles
  expect(tileIds(withoutPlans({ [ID]: current() })[ID]!, 'd-p', PANEL)).toEqual(tileIds(current(), 'd-p', PANEL));
});

test('a browser with its own key has them again after an older tab saved', () => {
  expect(normalizeLayouts(keepLater({ [ID]: asOlderPage(current()) }, { [ID]: current() }))).toEqual({ [ID]: current() });
  // and what this version saved itself is not changed by the copy
  const moved = changed(asGiven(current()), (layout) => { tileIn(layout, 'p-1')!.at = [aSpot({ x: 7 })]; });
  expect(keepLater({ [ID]: moved }, { [ID]: current() })).toEqual({ [ID]: moved });
});

test('the hub gives a floor plan to every page as it is, and one that does not know it draws the tiles, or the first of a panel', () => {
  const layouts = { [ID]: current() };
  expect(toPages(layouts)).toBe(layouts);
  const lamp = device({ id: 'lamp', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true }), cap('dim', { setable: true })] });
  const here = snapshot([lamp, device({ id: 'd3', deviceClass: 'sensor', caps: [cap('measure_temperature')] })]);
  const [first, whole] = asOlderPage(current()).dashboards.slice(1).map((dashboard) => boardFromLayout(dashboard, here, 'nl'));
  const [section] = first!.left;
  expect(section?.type === 'section' && [section.section.tiles.map((spec) => spec.id), section.section.plan]).toEqual([['p-1', 'p-5', 'p-6'], undefined]);
  expect([whole!.panel!.tile?.id, whole!.panel!.missing, whole!.panel!.plan]).toEqual(['qp-1', false, undefined]);
});

test('a flow, a widget and a lamp on a floor plan come back whole in a panel', () => {
  const saved = hub().put(asOlderPage(current()));
  expect(tileIn(saved, 'qp-2')).toEqual(tileIn(current(), 'qp-2'));
  expect(tileIn(saved, 'qp-6')).toEqual(tileLayout({ kind: 'widget', id: 'qp-6', size: 'wide', widget: 'clock', settings: {} }));
});
