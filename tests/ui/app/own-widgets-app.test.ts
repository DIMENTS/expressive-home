// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { DashboardLayout, SectionLayout, TileLayout } from '../../../src/layout/types';
import { createStoreTabs, memoryDisk } from '../../../src/storage/page-disk';
import type { HomeCan } from '../../../src/sync/protocol';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import type { UiContext } from '../../../src/ui/app/context';
import type { Controller } from '../../../src/ui/app/controller';
import type { Wall } from '../../../src/ui/app/wall';
import type { MhWidgetPanel } from '../../../src/ui/panels/widget-panel';
import type { MhFoldRow } from '../../../src/ui/parts/fold-row';
import type { MhOwnWidget } from '../../../src/ui/tiles/own-widget';
import { WIDGETS_KEY, type WidgetChange, type WidgetLibrary } from '../../../src/widgets/library-source';
import type { StoreAnswer, StoreTransport } from '../../../src/widgets/stores';
import { parseWidgetFile, type WidgetFile } from '../../../src/widgets/widget-file';
import { FULLY_IN_FRAMES } from '../../../src/wall/fully-frames';
import { applyWidgetOps, widgetFrom, type WidgetsDoc } from '../../../src/widgets/widget-library';
import { loadApp, windowsSeen, type SeenWindow } from '../../helpers/app';
import { deepAll, deepText } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import '../../helpers/quick-style';

// What the whole app tells the own widgets on a page: what the app on the hub can do for them, and whether the page rests.

/** Opened before and closed again: what these tests ask of them, they ask of a closed window. */
const SEEN: readonly SeenWindow[] = ['mh-add-panel', 'mh-widget-panel'];
beforeAll(loadApp, 60_000);
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  window.localStorage.clear();
});
afterEach(() => { document.body.replaceChildren(); document.adoptedStyleSheets = []; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const settle = async (app: MhApp) => { for (let i = 0; i < 5; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };

async function launch(served?: Partial<NonNullable<AppEnvironment['served']>>, more: Partial<AppEnvironment> = {}) {
  const hub = fakeHub();
  const app = document.createElement('mh-app') as MhApp;
  windowsSeen(app, ...SEEN);
  app.environment = {
    configStore: memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' }), createRealClient: () => hub, createDemoClient: () => hub,
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'],
    ...(served ? { served: {
      pair: async () => 'ok', scanned: () => null, onScanned: () => {}, kind: () => 'tablet', mayArrange: () => true, knownRole: () => 'edit',
      onConflict: () => {}, onUnsaved: () => {}, onNight: () => {}, onNewBuild: () => {}, settled: () => true, reload: () => {}, ...served,
    } } : {}),
    ...more,
  };
  document.body.append(app);
  await settle(app);
  return { app, widgets: () => (app as unknown as { ctx: UiContext }).ctx.widgets! };
}

test('own widgets are offered up to the second version of their file, unless the app on the hub is of before and says nothing of it', async () => {
  // a page of its own keeps its widgets itself
  expect((await launch()).widgets().ownLatest?.()).toBe(2);
  let can: readonly HomeCan[] | null = null;
  const { widgets } = await launch({ can: () => can });
  expect(widgets().ownLatest?.()).toBe(2);
  can = [];
  expect(widgets().ownLatest?.()).toBe(1);
  can = ['stores'];
  expect(widgets().ownLatest?.()).toBe(1);
  can = ['widgets-2'];
  expect(widgets().ownLatest?.()).toBe(2);
});

test('an app that left the page hears nothing more of the widgets of another tab', async () => {
  const { app } = await launch();
  const context = () => (app as unknown as { ctx: UiContext }).ctx;
  const elsewhere = async () => { window.dispatchEvent(Object.assign(new Event('storage'), { key: WIDGETS_KEY })); await settle(app); };
  const before = context();
  await elsewhere();
  const after = context();
  expect(after).not.toBe(before);
  app.remove();
  await elsewhere();
  expect(context()).toBe(after);
});

test('own widgets hear that a rest screen lies over the page, also one that is only looked at, and that it went', async () => {
  const { app, widgets } = await launch();
  const { wall } = app as unknown as { wall: Wall };
  const heard: (boolean | undefined)[] = [];
  const stop = widgets().onResting!(() => { heard.push(widgets().resting?.()); });
  expect(widgets().resting?.()).toBe(false);
  wall.preview('day');
  await settle(app);
  expect([widgets().resting?.(), heard]).toEqual([true, [true]]);
  // the clock on it is drawn anew every minute, which is no news
  app.requestUpdate();
  await settle(app);
  wall.wake();
  await settle(app);
  expect([widgets().resting?.(), heard]).toEqual([false, [true, false]]);
  stop();
  wall.preview('night');
  await settle(app);
  expect(heard).toEqual([true, false]);
});

// ----- taking one in -----

const file = (version: 1 | 2, more: Record<string, unknown> = {}): WidgetFile => {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version, id: 'card', name: 'Kamerkaart', html: '', css: '', js: '', ...(version === 2 ? { permissions: [] } : {}), ...more });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
};
const controllerOf = (app: MhApp): Controller => (app as unknown as { controller: Controller }).controller;
/** A dashboard with a section for each list of widgets. */
const boardWith = (id: string, ...sections: string[][]): DashboardLayout => ({
  id, name: id, icon: null, sections: sections.map((widgets, at): SectionLayout => ({
    id: `own:${id}-${at}`, kind: 'own', column: 'left', name: null, icon: null, hero: null,
    tiles: widgets.map((widget, n): TileLayout => ({ id: `${id}-${at}-${n}`, spec: { kind: 'widget', id: `${id}-${at}-${n}`, size: 'single', widget, settings: {} }, size: 'single', label: null, icon: null, source: 'device' })),
  })),
});

test('it is known on how many tiles an own widget stands, on every dashboard together, also when the house does not have it', async () => {
  const { app, widgets } = await launch();
  expect(widgets().ownPlaced?.('card')).toBe(0);
  const controller = controllerOf(app);
  controller.setEditing(true);
  controller.edit({ type: 'add-dashboard', dashboard: boardWith('d-1', ['own:card', 'clock'], ['own:card', 'own:card-2']) });
  controller.edit({ type: 'add-dashboard', dashboard: boardWith('d-2', ['own:card', 'app:card/x']) });
  await settle(app);
  expect(widgets().own?.()).toEqual([]);
  expect(['card', 'card-2', 'gauge'].map((id) => widgets().ownPlaced?.(id))).toEqual([3, 1, 0]);
});

test('an app of before that refuses a widget of the second version, before it said what it can do, is named as the reason', async () => {
  const said = async (widget: WidgetFile, can: readonly HomeCan[] | null, change: WidgetChange = 'refused'): Promise<string> => {
    document.body.replaceChildren();
    const library: WidgetLibrary = { list: () => [], from: () => null, faces: () => ({}), change: async () => change, subscribe: () => () => {} };
    const { app } = await launch({ can: () => can, widgets: library });
    controllerOf(app).setEditing(true);
    await settle(app);
    deepAll(app, 'mh-add-panel')[0]!.dispatchEvent(new CustomEvent('install-widget', { detail: { widget } }));
    await settle(app);
    return deepText(deepAll(app, 'mh-snackbar')[0]!).trim();
  };
  const old = 'Deze widget vraagt een nieuwere versie van het appje. Werk het appje op je Homey bij.';
  expect(await said(file(2), null)).toContain(old);
  expect(await said(file(2), [])).toContain(old);
  // whoever knows it had another reason, and so had one that refuses a widget of the first version
  expect(await said(file(2), ['widgets-2'])).toContain('Dat mag dit apparaat niet.');
  expect(await said(file(1), null)).toContain('Dat mag dit apparaat niet.');
  expect(await said(file(2), null, 'unreachable')).toContain('Het appje op de Homey is niet bereikbaar');
});

// ----- on a tablet with Fully Kiosk -----

/** The own widgets of a house as the app on the hub keeps them, with where each is from. */
function libraryOf(doc: WidgetsDoc) {
  let now = doc;
  const listeners = new Set<() => void>();
  const library: WidgetLibrary = {
    list: () => now.widgets, from: (id) => widgetFrom(now, id), faces: () => now.faces ?? {},
    change: async (ops) => { now = applyWidgetOps(now, ops); for (const listener of [...listeners]) listener(); return 'ok'; },
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
  return library;
}
const PLACED = ['was-here', 'came-in', 'made-here'];
/** Once a try on a real tablet showed that a frame does not get Fully Kiosk, nothing is held any more. */
const HELD = FULLY_IN_FRAMES === 'no' ? ['loading', true] : ['held', false];
const BEFORE: WidgetsDoc = { revision: 1, widgets: PLACED.map((id) => file(1, { id, name: id })), from: { 'came-in': 'other', 'made-here': 'house' } };

/** The app with three own widgets on a dashboard, and what became of each of them. */
async function onTablet(fully: boolean) {
  if (fully) vi.stubGlobal('fully', { getScreenBrightness: () => 128, setScreenBrightness: () => {} });
  const library = libraryOf(BEFORE);
  const { app, widgets } = await launch({ widgets: library });
  const controller = controllerOf(app);
  controller.setEditing(true);
  controller.edit({ type: 'add-dashboard', dashboard: boardWith('d-1', PLACED.map((id) => `own:${id}`)) });
  controller.setEditing(false);
  await settle(app);
  widgets().openBoard('d-1');
  await settle(app);
  const shown = () => Object.fromEntries(deepAll(app, 'mh-own-widget').map((element) => {
    const widget = element as MhOwnWidget;
    return [widget.widget.id, [widget.state, widget.shadowRoot!.querySelector('iframe') !== null]];
  }));
  return { app, widgets, library, shown };
}

test('with Fully Kiosk a widget from somebody else that came in does not start; one that was there before, or was made here, does', async () => {
  const s = await onTablet(true);
  expect(s.shown()).toEqual({ 'was-here': ['loading', true], 'came-in': HELD, 'made-here': ['loading', true] });
  // of one that is still to come, without a name: it is from somebody else
  expect([...PLACED.map((id) => s.widgets().held?.(id)), s.widgets().held?.('nowhere'), s.widgets().held?.()]).toEqual([false, HELD[0] === 'held', false, false, HELD[0] === 'held']);
  // a new version of one that was there has come in
  await s.library.change([{ add: file(1, { id: 'was-here', name: 'was-here', widgetVersion: '2.0.0' }) }]);
  await settle(s.app);
  expect(s.shown()).toEqual({ 'was-here': HELD, 'came-in': HELD, 'made-here': ['loading', true] });
});

test('a widget that comes in, changes or goes, on whatever device, is drawn at once where its tile stands', async () => {
  const s = await onTablet(false);
  const tiles = () => deepAll(s.app, 'mh-own-widget').map((element) => { const { widget } = element as MhOwnWidget; return `${widget.id} ${widget.widgetVersion}`.trim(); });
  expect(tiles()).toEqual(PLACED);
  await s.library.change([{ remove: 'was-here' }, { add: file(1, { id: 'made-here', name: 'made-here', widgetVersion: '2.0.0' }) }]);
  await settle(s.app);
  expect(tiles()).toEqual(['came-in', 'made-here 2.0.0']);
  await s.library.change([{ add: file(1, { id: 'was-here', name: 'was-here', widgetVersion: '3.0.0' }) }]);
  await settle(s.app);
  expect(tiles()).toEqual(['was-here 3.0.0', 'came-in', 'made-here 2.0.0']);
});

test('on any other screen every own widget starts', async () => {
  const s = await onTablet(false);
  expect(s.shown()).toEqual({ 'was-here': ['loading', true], 'came-in': ['loading', true], 'made-here': ['loading', true] });
  expect([...PLACED.map((id) => s.widgets().held?.(id)), s.widgets().held?.()]).toEqual([false, false, false, false]);
});

// ----- what the one before it kept -----

describe('a new version of a widget that kept something', () => {
  const NOTES = 'own:notes';
  const OLD = '1'.repeat(32);
  const notes = (js: string): WidgetFile => file(2, { id: 'notes', name: 'Notities', js, permissions: ['storage'] });
  /** Two tiles that share what they keep. */
  const twoNotes = (): DashboardLayout => {
    const dashboard = boardWith('d-1', [NOTES, NOTES]);
    for (const { spec } of dashboard.sections![0]!.tiles) if (spec.kind === 'widget') spec.settings = { store: OLD };
    return dashboard;
  };
  const storesOn = (controller: Controller): unknown[] => controller.getState().layout.dashboards.find(({ id }) => id === 'd-1')!.sections![0]!.tiles
    .map(({ spec }) => (spec.kind === 'widget' ? spec.settings['store'] : null));
  const installer = (app: MhApp) => async (widget: WidgetFile, stores?: 'keep' | 'new'): Promise<void> => {
    deepAll(app, 'mh-add-panel')[0]!.dispatchEvent(new CustomEvent('install-widget', { detail: { widget, ...(stores ? { stores } : {}) } }));
    await settle(app);
    await settle(app);
  };
  const seen = (stores: NonNullable<ReturnType<Awaited<ReturnType<typeof launch>>['widgets']>['stores']>, id = OLD) => Object.fromEntries([...stores.open(NOTES, id).get().entries].map(([key, { value }]) => [key, value]));

  /** A page with only a key, or the example house, with the widget on a dashboard and something in its storage. */
  async function alone({ example = false } = {}) {
    const disk = memoryDisk();
    const { app, widgets } = await launch(undefined, { stores: { disk, tabs: createStoreTabs(window.localStorage) }, ...(example ? { configStore: memoryConfig(null) } : {}) });
    const controller = controllerOf(app);
    if (example) {
      await controller.startDemo('house');
      await settle(app);
      windowsSeen(app, ...SEEN);
    }
    await settle(app);
    controller.setEditing(true);
    controller.edit({ type: 'add-dashboard', dashboard: twoNotes() });
    controller.openBoard('d-1');
    controller.setEditing(true);
    await settle(app);
    const install = installer(app);
    await install(notes('old()'));
    const stores = widgets().stores!;
    await stores.open(NOTES, OLD).change([{ set: 'secret', value: 'one' }]);
    expect(seen(stores)).toEqual({ secret: 'one' });
    const closed = async (): Promise<unknown> => (await disk.get(`kept:${HOMEY_ID}:${OLD}`) as { closed?: true }).closed;
    return { app, controller, stores, install, closed, own: () => widgets().own!().map(({ js }) => js) };
  }

  test('without the app on the hub it keeps the storage when that was chosen', async () => {
    const p = await alone();
    await p.install(notes('newer()'), 'keep');
    await settle(p.app);
    expect([p.own(), storesOn(p.controller), seen(p.stores), await p.closed()]).toEqual([['newer()'], [OLD, OLD], { secret: 'one' }, undefined]);
  });

  test('without the app on the hub it begins with new storage: first the tiles, then the old one closes, then the widget comes; and nothing gives it back', async () => {
    const p = await alone();
    const text = p.controller.exportLayout(new Date())!.text;
    p.controller.edit({ type: 'set-dashboard', dashboardId: 'd-1', name: 'Anders', icon: null });
    const when: Promise<unknown>[] = [];
    (p.app as unknown as { widgetLibrary: WidgetLibrary }).widgetLibrary.subscribe(() => { when.push(Promise.all([storesOn(p.controller).includes(OLD), p.closed()])); });
    await p.install(notes('stranger()'), 'new');
    await vi.waitFor(() => { expect(p.own()).toEqual(['stranger()']); });
    expect(await Promise.all(when)).toEqual([[false, true]]);
    const [one, two] = storesOn(p.controller);
    expect([p.own(), one, one === OLD, p.controller.getState().canUndo]).toEqual([['stranger()'], two, false, false]);
    expect([seen(p.stores), seen(p.stores, one as string)]).toEqual([{}, {}]);
    // the step before it, and a layout of before
    p.controller.undo();
    expect(storesOn(p.controller)).toEqual([one, one]);
    expect(p.controller.importLayout(text).ok).toBe(true);
    await settle(p.app);
    expect([storesOn(p.controller), seen(p.stores)]).toEqual([[OLD, OLD], {}]);
    p.controller.undo();
    await settle(p.app);
    expect(seen(p.stores)).toEqual({});
  });

  test('without the app on the hub, a new version that the browser cannot keep leaves everything as it was: the old one still runs, with its storage', async () => {
    const p = await alone();
    const UNUSED = '2'.repeat(32);
    const infos = p.stores.infos;
    // one that is on no dashboard, and one that was closed before
    await p.app.environment!.stores!.disk.change(`kept:${HOMEY_ID}:${UNUSED}`, () => ({ version: 1, widget: NOTES, name: '', doc: { version: 1, rev: 1, entries: {} }, changed: 1 }));
    await p.app.environment!.stores!.disk.change(`kept:${HOMEY_ID}:${'3'.repeat(32)}`, () => ({ version: 1, widget: NOTES, name: '', doc: { version: 1, rev: 1, entries: {} }, changed: 1, closed: true }));
    const closed = (): string[] | null => infos.get()?.filter((one) => one.closed).map(({ id }) => id[0]!) ?? null;
    infos.refresh();
    await vi.waitFor(() => { expect(closed()).toEqual(['3']); });
    const storage = window.localStorage;
    const set = storage.setItem.bind(storage);
    const full = vi.spyOn(storage, 'setItem').mockImplementation((key, value) => {
      if (key === WIDGETS_KEY) throw new DOMException('full', 'QuotaExceededError');
      set(key, value);
    });
    await p.install(notes('stranger()'), 'new');
    await vi.waitFor(() => { expect(deepText(p.app)).toContain('Niet gelukt: deze browser kon het niet bewaren.'); });
    infos.refresh();
    await vi.waitFor(() => { expect([p.own(), storesOn(p.controller), seen(p.stores), closed()]).toEqual([['old()'], [OLD, OLD], { secret: 'one' }, ['3']]); });
    expect(full).toHaveBeenCalledWith(WIDGETS_KEY, expect.stringContaining('stranger()'));
    // with room again it goes as it always does
    full.mockRestore();
    await p.install(notes('stranger()'), 'new');
    await vi.waitFor(() => { expect([p.own(), storesOn(p.controller).includes(OLD), seen(p.stores)]).toEqual([['stranger()'], false, {}]); });
  });

  test('without the app on the hub, storage that cannot be closed leaves the tiles as they were', async () => {
    const p = await alone();
    const manage = vi.spyOn(p.stores, 'manage').mockImplementation(async (op) => ('close' in op ? 'unreachable' : 'ok'));
    await p.install(notes('stranger()'), 'new');
    await vi.waitFor(() => { expect(deepText(p.app)).toContain('Niet gelukt: deze browser kon het niet bewaren.'); });
    manage.mockRestore();
    expect([p.own(), storesOn(p.controller), seen(p.stores)]).toEqual([['old()'], [OLD, OLD], { secret: 'one' }]);
  });

  test('in the example house it begins with new storage as well', async () => {
    const p = await alone({ example: true });
    await p.install(notes('stranger()'), 'new');
    await vi.waitFor(() => { expect(p.own()).toEqual(['stranger()']); });
    const [one, two] = storesOn(p.controller);
    expect([one === OLD, one === two, seen(p.stores), p.controller.getState().canUndo]).toEqual([false, true, {}, false]);
  });

  test('a widget that finds no room changes nothing of the storage', async () => {
    const p = await alone();
    deepAll(p.app, 'mh-add-panel')[0]!.dispatchEvent(new CustomEvent('remove-widget', { detail: { widget: notes('old()') } }));
    await settle(p.app);
    (p.app as unknown as { question: { run(): void } }).question.run();
    for (let n = 0; n < 12; n += 1) await p.install(file(1, { id: `w-${n}`, name: `w-${n}` }));
    await p.install(notes('stranger()'), 'new');
    expect([p.own().length, storesOn(p.controller), await p.closed()]).toEqual([12, [OLD, OLD], undefined]);
  });

  test('the app on the hub does all of it at once: the page only says that it begins with new storage', async () => {
    const library = libraryOf({ revision: 1, widgets: [notes('old()')] });
    const change = vi.spyOn(library, 'change');
    const { app } = await launch({ widgets: library });
    controllerOf(app).setEditing(true);
    controllerOf(app).edit({ type: 'add-dashboard', dashboard: twoNotes() });
    await settle(app);
    const install = installer(app);
    for (const stores of ['new', 'keep', undefined] as const) await install(notes('newer()'), stores);
    expect(change.mock.calls).toEqual([[[{ add: notes('newer()'), fresh: true }]], [[{ add: notes('newer()') }]], [[{ add: notes('newer()') }]]]);
    expect(storesOn(controllerOf(app))).toEqual([OLD, OLD]);
  });

  test('another version, also one that came in on another device, gets nothing of what the page read for the one before', async () => {
    const library = libraryOf({ revision: 1, widgets: [notes('old()')] });
    const answers: ((answers: StoreAnswer[]) => void)[] = [];
    const nothing = () => () => {};
    const stores: StoreTransport = {
      where: 'home', most: 1000, lookMs: 0, up: () => true, can: () => true, onNews: nothing, onUp: nothing, list: async () => [], manage: async () => {}, write: () => new Promise(() => {}),
      read: () => new Promise((answer) => { answers.push(answer); }),
    };
    const { app, widgets } = await launch({ widgets: library, stores });
    const given: StoreAnswer = { id: OLD, mark: 'a:1', whole: true, entries: { secret: { value: 'one', rev: 1, made: 1, at: 1 } }, gone: [], may: true, now: Date.now() };
    const store = widgets().stores!;
    store.open(NOTES, OLD).listen(() => {});
    await settle(app);
    answers.shift()!([given]);
    await settle(app);
    expect(seen(store)).toEqual({ secret: 'one' });
    // the same version once more is no news
    await library.change([{ add: notes('old()') }]);
    expect(seen(store)).toEqual({ secret: 'one' });
    await library.change([{ add: notes('newer()') }]);
    expect(seen(store)).toEqual({});
    await settle(app);
    answers.shift()!([given]);
    await settle(app);
    expect(seen(store)).toEqual({ secret: 'one' });
    await library.change([{ remove: 'notes' }]);
    expect(seen(store)).toEqual({});
  });
});

// ----- its settings -----

test('the panel of an own widget gets the rooms and the sizes of its own, and of any other the sizes it always had', async () => {
  const card = file(2, { permissions: ['devices'], settings: [{ id: 'room', type: 'zone', title: 'Kamer' }], sizes: { cols: [2, 3], rows: [1, 2] } });
  const library: WidgetLibrary = { list: () => [card, file(1, { id: 'plain', sizes: ['wide'] })], from: () => null, faces: () => ({}), change: async () => 'ok', subscribe: () => () => {} };
  const { app, widgets } = await launch({ widgets: library });
  const controller = controllerOf(app);
  controller.setEditing(true);
  controller.edit({ type: 'add-dashboard', dashboard: boardWith('d-1', ['own:card', 'own:plain', 'clock']) });
  await settle(app);
  widgets().openBoard('d-1');
  await settle(app);
  controller.setEditing(true);
  await settle(app);
  const panel = async (at: number) => {
    (app as unknown as { editPanel: unknown }).editPanel = { kind: 'tile', tileId: `d-1-0-${at}` };
    await settle(app);
    return deepAll(app, 'mh-widget-panel')[0] as MhWidgetPanel;
  };
  const own = await panel(0);
  expect(own.open).toBe(true);
  expect(own.span).toMatchObject({ cols: [2, 3], rows: [1, 2] });
  expect(own.picks.rooms!.length).toBeGreaterThan(1);
  expect(Object.keys(own.picks.house!.devices).length).toBeGreaterThan(0);
  expect(deepAll(own, 'mh-fold-row').map((row) => (row as MhFoldRow).label)).toEqual(['Kamer', 'Grootte']);
  const plain = await panel(1);
  expect([plain.span, plain.sizes, plain.picks.rooms, plain.picks.house]).toEqual([null, ['wide'], undefined, undefined]);
  const clock = await panel(2);
  expect([clock.span, clock.sizes, clock.picks.rooms]).toEqual([null, ['wide', 'single'], undefined]);
});
