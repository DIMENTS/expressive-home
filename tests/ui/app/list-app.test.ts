// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import { placedStores, StoreNo, type StoreOp, type StoreTransport } from '../../../src/widgets/stores';
import type { HubLayout, TileLayout } from '../../../src/layout/types';
import { createStoreTabs, openPageDisk, STORES_DB, STORES_KEY } from '../../../src/storage/page-disk';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import type { UiContext } from '../../../src/ui/app/context';
import type { Controller } from '../../../src/ui/app/controller';
import type { Synced } from '../../../src/ui/app/synced';
import type { MhTakeLists } from '../../../src/ui/panels/take-lists';
import type { MhFoldRow } from '../../../src/ui/parts/fold-row';
import type { ChoiceOption } from '../../../src/ui/parts/choice-group';
import type { MhMenu } from '../../../src/ui/parts/menu';
import { MhSnackbar } from '../../../src/ui/parts/snackbar';
import { defaultWall } from '../../../src/wall/settings';
import { rowKey } from '../../../src/widgets/list';
import { STORE_ID } from '../../../src/widgets/stores';
import { loadApp, windowsSeen, type SeenWindow } from '../../helpers/app';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { fakeIdb } from '../../helpers/fake-idb';
import { hubStores } from '../../helpers/hub-stores';
import { board, hubLayout, overview, ownSection } from '../../helpers/layout';
import { listTile, OTHER_STORE, STORE } from '../../helpers/lists';
import '../../helpers/quick-style';
import '../../helpers/shadow-focus';

// A List in the whole app: on a page at home and away, on one with only a key, and in the example house; what becomes of it
// when a page is paired and unpaired; and everything that opens for it.

const OTHER_HOMEY = '5f2a00000000000000000c99';
const THIRD = '3'.repeat(32);

const media = { matches: false, addEventListener: () => {}, removeEventListener: () => {} };
/** Opened before and closed again: what these tests ask of them, they ask of a closed window. */
const SEEN: readonly SeenWindow[] = ['mh-list-panel', 'mh-add-panel', 'mh-widget-panel', 'mh-settings-panel'];
beforeAll(loadApp, 60_000);
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => media);
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => {
  document.body.replaceChildren();
  document.adoptedStyleSheets = [];
  window.location.hash = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = async (app: MhApp, turns = 8): Promise<void> => { for (let i = 0; i < turns; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };
const until = async (app: MhApp, what: () => boolean): Promise<void> => {
  for (let i = 0; i < 300 && !what(); i += 1) { await new Promise((r) => setTimeout(r, 5)); await app.updateComplete; }
  if (!what()) throw new Error('it never came to that');
  await settle(app, 3);
};

const line = (id: string, text: string, done = false): StoreOp => ({ set: rowKey(id), value: { text, done, order: `m${id}n` } });
const lines = (count: number, done = false): StoreOp[] => Array.from({ length: count }, (_, n) => line(String(n + 10), `Regel ${n + 1}`, done));

/** One list on the Overzicht, and another one on a dashboard that is not open. */
const house = (): HubLayout => hubLayout([
  overview([ownSection('own:home', [listTile('t-list', STORE, 'Boodschappen')], { name: 'Keuken' })]),
  board('d-shed', [ownSection('own:shed', [listTile('t-shed', OTHER_STORE, 'Klussen')], { name: 'Schuur' })], { name: 'Tuin' }),
]);
const without = (): HubLayout => hubLayout([overview([ownSection('own:home', [], { name: 'Keuken' })]), board('d-shed', [], { name: 'Tuin' })]);

/** The hub: what widgets keep there, and the ways to it. */
async function theHub(first: HubLayout = house()) {
  const now = { layout: first, up: true, can: true as boolean | null };
  const { stores } = await hubStores([], { placed: () => placedStores(now.layout) });
  const [news, ups] = [new Set<(id: string | null) => void>(), new Set<(up: boolean) => void>()];
  stores.subscribe((id) => { if (now.up) for (const listener of [...news]) listener(id); });
  const pass = async <T>(answer: () => T): Promise<T> => {
    if (!now.up) throw new StoreNo('lost');
    return JSON.parse(JSON.stringify(answer() ?? null)) as T;
  };
  const way = (away: boolean): StoreTransport => {
    const who = { device: 'phone', away };
    return {
      where: away ? 'away' : 'home', most: 256 * 1024, lookMs: 0,
      read: (asks) => pass(() => asks.map((ask) => stores.read(ask, who))),
      write: (ask, ops) => pass(() => stores.write(ask, ops, who)),
      list: () => pass(() => stores.infos(away)),
      manage: async (op) => { if (await pass(() => stores.manage(op)) !== 'ok') throw new StoreNo('not-allowed'); },
      onNews: (listener) => { news.add(listener); return () => { news.delete(listener); }; },
      onUp: (listener) => { ups.add(listener); return () => { ups.delete(listener); }; },
      up: () => now.up, can: () => now.can,
    };
  };
  const tablet = { device: 'tablet', away: false };
  return {
    now, way, stores,
    /** What another device does. */
    write: (id: string, ops: readonly StoreOp[]) => stores.write({ id, widget: 'list' }, ops, tablet),
    /** What is on a list, what is ticked off between brackets. */
    rows(id = STORE): string[] {
      const answer = stores.read({ id, widget: 'list' }, tablet);
      if ('error' in answer) return [answer.error];
      return Object.entries(answer.entries).filter(([key]) => key !== 'words').map(([, { value }]) => value as { text: string; done: boolean }).map(({ text, done }) => (done ? `(${text})` : text));
    },
    connect(up: boolean): void { now.up = up; for (const listener of [...ups]) listener(up); },
    took(layout: HubLayout): void {
      now.layout = layout;
      stores.layoutsChanged();
      for (const listener of [...news]) listener(null);
    },
  };
}
type Hub = Awaited<ReturnType<typeof theHub>>;

/** A browser: its database stays when a page of it closes. */
function browser() {
  const { state, idb } = fakeIdb();
  return {
    shelf: () => { const tabs = createStoreTabs(window.localStorage, window); return { disk: openPageDisk(STORES_DB, idb, tabs), tabs }; },
    kept: (): string[] => Object.keys(state.kept(STORES_DB)),
    /** What it has of a hub, not what it keeps by itself. */
    ofHubs(): string[] { return this.kept().filter((key) => !key.startsWith('kept:')); },
    opens: () => state.opens,
  };
}
type Browser = ReturnType<typeof browser>;

interface How {
  hub?: Hub; browser?: Browser; layout?: HubLayout; role?: 'use' | 'edit'; example?: boolean; can?: boolean | null;
  /** What the hub said this page at home is paired with; undefined: nothing. */
  paired?: string | null | undefined;
  /** The dashboards are those of the hub, as it said itself. */
  answered?: boolean;
  wall?: Partial<ReturnType<typeof defaultWall>>;
}

/** A page on a device: served by the app at home, paired from outside, or with only a key. */
async function launch(kind: 'home' | 'away' | 'key', how: How = {}) {
  const { hub, layout = hub?.now.layout ?? house(), role = 'edit', example = false } = how;
  const own = how.browser ?? browser();
  const device = fakeHub();
  const connected = how.paired !== null;
  const config = memoryConfig(example || !connected ? null : { homeyId: HOMEY_ID, apiKey: 'k' });
  config.stored().layouts = { [HOMEY_ID]: layout };
  config.stored().wall = { ...defaultWall(), ...how.wall };
  if (hub && kind !== 'key') {
    const save = config.save.bind(config);
    config.save = async (next) => {
      await save(next);
      const saved = next.layouts[HOMEY_ID];
      if (saved && JSON.stringify(saved) !== JSON.stringify(hub.now.layout)) hub.took(saved);
    };
  }
  let unpaired: (by: 'hub' | 'here') => void = () => {};
  let changed: () => void = () => {};
  const state = { answered: how.answered ?? true };
  // what the browser has when the page is loaded anew
  const reloads: string[][] = [];
  const unpair = vi.fn(async () => {});
  vi.stubGlobal('location', { ...window.location, hash: window.location.hash, href: 'http://localhost/', reload: () => { reloads.push(own.kept()); } });
  const nothing = { onConflict: () => {}, onUnsaved: () => {}, mayArrange: () => role === 'edit', knownRole: () => role, givenByHub: () => state.answered };
  const environment: AppEnvironment = {
    configStore: config, createRealClient: () => device, createDemoClient: () => device, stores: own.shelf(),
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'],
    watchStored: (heard) => { changed = heard; return () => {}; },
    ...(kind === 'home' ? { served: {
      ...nothing, pair: async () => 'ok' as const, scanned: () => null, onScanned: () => {}, kind: () => 'tablet' as const,
      onNight: () => {}, onNewBuild: () => {}, settled: () => true, reload: () => {},
      ...(hub ? { stores: hub.way(false) } : {}),
      pairedWith: () => ('paired' in how ? how.paired : HOMEY_ID), onUnpaired: (listener: () => void) => { unpaired = listener; },
    } } : {}),
    ...(kind === 'away' ? {
      synced: {
        ...nothing, configStore: config, homeyId: HOMEY_ID, stores: hub!.way(true), widgets: { list: () => [], change: async () => 'refused' as const, subscribe: () => () => {} },
        sendLooks: () => {}, onLooks: () => {}, onLooksRefused: () => {}, onLooksTooBig: () => {}, onUnpaired: (listener: typeof unpaired) => { unpaired = listener; }, onRefused: () => {},
        mismatch: () => null, up: () => true, unpair, flush: () => {}, link: { on: () => () => {}, rest: () => {} }, can: () => [], onCan: () => () => {},
      } as unknown as Synced,
      away: { pair: async () => 'ok' as const, paired: () => true, unpair },
    } : kind === 'key' ? { away: { pair: async () => 'ok' as const, paired: () => false, unpair } } : {}),
  };
  const app = document.createElement('mh-app') as MhApp;
  windowsSeen(app, ...SEEN);
  app.environment = environment;
  document.body.append(app);
  await settle(app);
  if (example) {
    deep(app, 'mh-connect-screen').dispatchEvent(new CustomEvent('demo', { detail: { which: 'house' } }));
    await settle(app);
  }
  const { controller } = app as unknown as { controller: Controller };
  const screen = () => deep(app, 'mh-dashboard');
  const face = (at: ParentNode = screen()) => deepAll(at, 'mh-list-face')[0];
  const names = (at: ParentNode | undefined = face(), which = '.open'): string[] => (at ? deepAll(at, `${which} [role="checkbox"] .text`) : []).map((one) => one.textContent!.trim());
  const sheet = () => deep(app, 'mh-list-panel') as HTMLElement & { spec: WidgetTileSpec | null; done: boolean };
  const tap = async (target: HTMLElement): Promise<void> => { target.click(); await settle(app); };
  const send = async (target: EventTarget, type: string, detail?: unknown): Promise<void> => { target.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); await settle(app); };
  const tiles = (): TileLayout[] => controller.getState().layout.dashboards.flatMap(({ sections }) => sections ?? []).flatMap((section) => section.tiles);
  return {
    app, controller, config, browser: own, screen, face, names, sheet, tap, send, tiles, reloads, unpair,
    ctx: () => (app as unknown as { ctx: UiContext }).ctx,
    tick: (text: string, at: ParentNode = face()!) => tap(deepAll(at, '[role="checkbox"]').find((one) => one.querySelector('.text')!.textContent!.trim() === text)!),
    settings: (id = 't-list') => (tiles().find((tile) => tile.id === id)!.spec as WidgetTileSpec).settings,
    until: (what: () => boolean) => until(app, what),
    settle: () => settle(app),
    menu: () => deepAll(deep(app, 'mh-float-menu'), 'mh-menu')[0] as MhMenu | undefined,
    snackbar: () => deep(app, 'mh-snackbar') as MhSnackbar,
    unpaired: (by: 'hub' | 'here' = 'hub') => { unpaired(by); },
    /** The hub answers after all, or has other dashboards by now. */
    async hubSays(layout: HubLayout): Promise<void> {
      state.answered = true;
      config.stored().layouts = { [HOMEY_ID]: layout };
      changed();
      await settle(app);
    },
    async close(): Promise<void> { app.remove(); await new Promise((done) => { setTimeout(done, 5); }); },
  };
}
type Page = Awaited<ReturnType<typeof launch>>;

describe('a list on a dashboard', () => {
  test('one that is added has a store of its own, and its settings open', async () => {
    const hub = await theHub(without());
    const p = await launch('home', { hub });
    p.controller.setEditing(true);
    await p.settle();
    await p.send(p.screen(), 'open-add', { sectionId: 'own:home' });
    const panel = deep(p.app, 'mh-add-panel');
    await p.send(deep(panel, 'mh-choice-group'), 'change', { value: 'widgets' });
    await p.tap(deep(panel, '[data-widget="list"] mh-button.add'));
    const [tile] = p.tiles();
    expect(tile!.spec).toMatchObject({ kind: 'widget', widget: 'list', settings: { store: expect.stringMatching(STORE_ID) } });
    const settings = deep(p.app, 'mh-widget-panel') as HTMLElement & { open: boolean; tile: TileLayout };
    expect([settings.open, settings.tile.id]).toEqual([true, tile!.id]);
  });

  test('ticking off reaches the hub, and what another device adds is there at once', async () => {
    const hub = await theHub();
    hub.write(STORE, [line('melk', 'Melk'), line('brood', 'Brood')]);
    const p = await launch('home', { hub });
    await p.until(() => p.names().length === 2);
    await p.tick('Melk');
    expect([p.names(), hub.rows()]).toEqual([['Brood'], expect.arrayContaining(['(Melk)', 'Brood'])]);
    hub.write(STORE, [line('kaas', 'Kaas')]);
    await p.until(() => p.names().includes('Kaas'));
  });

  test('away it is the same list, through the door', async () => {
    const hub = await theHub();
    hub.write(STORE, [line('melk', 'Melk')]);
    const p = await launch('away', { hub });
    await p.until(() => p.names().length === 1);
    expect(p.ctx().widgets!.stores!.offered()).toBe('yes');
    await p.tick('Melk');
    expect(hub.rows()).toEqual(['(Melk)']);
  });

  test('what does not fit on the tile opens as a sheet, which follows the name and the store of its tile and goes with it', async () => {
    const hub = await theHub();
    hub.write(STORE, lines(20));
    const p = await launch('home', { hub });
    await p.until(() => p.names().length > 0);
    expect(p.sheet().spec).toBeNull();
    const more = deep(p.face()!, '.more');
    expect(more.textContent!.trim()).toBe(`Nog ${20 - p.names().length} …`);
    await p.tap(more);
    expect(p.names(deep(p.sheet(), 'mh-list-face'))).toHaveLength(20);
    expect(deepText(p.sheet())).toContain('Boodschappen');
    // the name, and another list, as somebody chooses them meanwhile
    p.controller.edit({ type: 'set-store-title', store: STORE, title: 'Weekend' });
    await p.settle();
    expect([p.sheet().spec!.settings['title'], (deep(p.sheet(), 'mh-sheet') as HTMLElement & { heading: string }).heading]).toEqual(['Weekend', 'Weekend']);
    p.controller.edit({ type: 'remove-tile', dashboardId: 'overview', tileId: 't-list' });
    await p.settle();
    expect(p.sheet().spec).toBeNull();
    // it does not come back by itself with the tile
    p.controller.undo();
    await p.settle();
    expect(p.sheet().spec).toBeNull();
  });

  test('what was ticked off on a list too long for its tile opens there as well, unfolded', async () => {
    const hub = await theHub();
    const p = await launch('home', { hub });
    p.ctx().widgets!.lists!.open(p.tiles()[0]!.spec as WidgetTileSpec, { done: true });
    await p.settle();
    expect([p.sheet().spec?.id, p.sheet().done]).toEqual(['t-list', true]);
    await p.send(deep(p.sheet(), 'mh-sheet'), 'close');
    expect(p.sheet().spec).toBeNull();
  });

  test('the menu of the list opens it whole, or its settings: the edit mode, with the window of that tile', async () => {
    const hub = await theHub();
    const p = await launch('home', { hub });
    await p.until(() => p.face() !== undefined);
    await p.tap(deep(p.face()!, '.head .dots'));
    expect(p.menu()!.groups.flatMap((group) => (group.kind === 'items' ? group.items.map(({ label }) => label) : []))).toEqual(['Hele lijst openen', 'Lijst instellen']);
    p.menu()!.dispatchEvent(new CustomEvent('select', { detail: { id: 'settings' } }));
    await p.settle();
    const panel = deep(p.app, 'mh-widget-panel') as HTMLElement & { open: boolean; tile: TileLayout };
    expect([p.menu(), p.controller.getState().editing, panel.open, panel.tile.id]).toEqual([undefined, true, true, 't-list']);
  });

  test('going back closes the menu first, then the sheet, then the pop-up under it', async () => {
    const hub = await theHub();
    const p = await launch('home', { hub });
    p.ctx().popups!.open({ boardId: 'd-shed', sectionId: 'own:shed' });
    await p.settle();
    const popup = () => (deep(p.app, 'mh-popup-screen') as HTMLElement & { view: unknown }).view !== null;
    const { lists } = p.ctx().widgets!;
    lists!.open(p.tiles().find(({ id }) => id === 't-shed')!.spec as WidgetTileSpec);
    await p.settle();
    const answer = lists!.menu(deep(p.sheet(), 'mh-list-face'), 'Boodschappen', [{ kind: 'items', id: 'some', title: '', items: [{ id: 'one', label: 'Een', checked: null }] }]);
    await p.settle();
    const seen: unknown[] = [[p.menu() !== undefined, p.sheet().spec !== null, popup()]];
    for (let i = 0; i < 3; i += 1) {
      window.history.back();
      await p.settle();
      seen.push([p.menu() !== undefined, p.sheet().spec !== null, popup()]);
    }
    expect(seen).toEqual([[true, true, true], [false, true, true], [false, false, true], [false, false, false]]);
    expect(await answer).toBeNull();
  });

  test('the settings of a list in a pop-up are on the dashboard that has it', async () => {
    const hub = await theHub();
    const p = await launch('home', { hub });
    p.ctx().popups!.open({ boardId: 'd-shed', sectionId: 'own:shed' });
    await p.settle();
    p.ctx().widgets!.lists!.settings!(p.tiles().find(({ id }) => id === 't-shed')!.spec as WidgetTileSpec);
    await p.until(() => p.controller.getState().editing);
    const panel = deep(p.app, 'mh-widget-panel') as HTMLElement & { open: boolean; tile: TileLayout };
    expect([p.controller.getState().boardId, panel.open, panel.tile.id]).toEqual(['d-shed', true, 't-shed']);
  });

  test.each<[string, How, boolean]>([
    ['a device that may only use the dashboard', { role: 'use' }, false], ['kiosk mode', { wall: { kiosk: true } }, false], ['a phone', {}, true],
  ])('no settings from the menu on %s', async (_what, how, phone) => {
    if (phone) vi.stubGlobal('matchMedia', (query: string) => ({ ...media, matches: query === '(width < 600px)' }));
    const hub = await theHub();
    const p = await launch('home', { hub, ...how });
    const { lists } = p.ctx().widgets!;
    expect([typeof lists!.open, 'settings' in lists!]).toEqual(['function', false]);
  });

  test('kiosk mode that goes on or off draws the lists again', async () => {
    const hub = await theHub();
    hub.write(STORE, [line('melk', 'Melk')]);
    const p = await launch('home', { hub });
    await p.until(() => p.names().length === 1);
    const dots = () => deepAll(p.face()!, '.dots').length;
    expect(dots()).toBeGreaterThan(0);
    p.controller.setWall({ ...defaultWall(), kiosk: true });
    await p.settle();
    expect([dots(), 'settings' in p.ctx().widgets!.lists!]).toEqual([0, false]);
    p.controller.setWall({ ...defaultWall(), kiosk: false });
    await p.settle();
    expect([dots() > 0, 'settings' in p.ctx().widgets!.lists!]).toEqual([true, true]);
  });

  test('the address that leaves out own CSS and photos leaves the list as it is', async () => {
    window.location.hash = '#veilig';
    const hub = await theHub();
    hub.write(STORE, [line('melk', 'Melk')]);
    const p = await launch('home', { hub });
    await p.until(() => p.names().length === 1);
    expect(p.ctx().widgets!.safe!()).toBe(true);
    await p.tick('Melk');
    expect(hub.rows()).toEqual(['(Melk)']);
  });

  test('changed on another device meanwhile: one message, also of thirty lines', async () => {
    const hub = await theHub();
    hub.write(STORE, lines(30));
    const p = await launch('home', { hub });
    await p.until(() => p.names().length > 0);
    await p.tap(deep(p.face()!, '.more'));
    hub.connect(false);
    const store = p.ctx().widgets!.stores!.open('list', STORE);
    void store.change(lines(30, true));
    await p.settle();
    hub.write(STORE, lines(30).map((op) => ('set' in op ? { set: op.set, value: { ...(op.value as object), text: 'Anders' } as never } : op)));
    const show = vi.spyOn(MhSnackbar.prototype, 'show');
    hub.connect(true);
    await p.until(() => show.mock.calls.length > 0);
    await p.settle();
    expect(show.mock.calls.map(([{ text }]) => text)).toEqual(['30 regels waren intussen op een ander apparaat veranderd; die zijn gebleven zoals ze daar zijn.']);
  });
});

describe('where it is kept', () => {
  test('a page with only a key keeps it in its browser, for the next time', async () => {
    const own = browser();
    const first = await launch('key', { browser: own });
    expect(first.ctx().widgets!.stores!.offered()).toBe('yes');
    await first.ctx().widgets!.stores!.open('list', STORE).change([line('melk', 'Melk')]);
    await first.until(() => first.names().includes('Melk'));
    expect(own.kept()).toEqual([`kept:${HOMEY_ID}:${STORE}`]);
    await first.close();
    const second = await launch('key', { browser: own });
    await second.until(() => second.names().includes('Melk'));
  });

  test('the example house keeps nothing', async () => {
    const p = await launch('key', { example: true });
    p.controller.setEditing(true);
    p.controller.edit({ type: 'add-dashboard', dashboard: board('d-new', [ownSection('own:new', [listTile('t-new', THIRD)])], { name: 'Nieuw' }) });
    p.controller.openBoard('d-new');
    await p.settle();
    const store = p.ctx().widgets!.stores!.open('list', THIRD);
    expect(await store.change([line('melk', 'Melk')])).toEqual(['ok']);
    await p.until(() => p.names().includes('Melk'));
    expect([store.get().where, p.browser.kept(), p.browser.opens(), window.localStorage.getItem(STORES_KEY)]).toEqual(['demo', [], 0, null]);
    // not either for when somebody opens it once more
    p.controller.leaveDemo();
    await p.settle();
    expect(p.ctx().widgets!.stores).toBeUndefined();
  });

  test('a page that kept nothing for widgets makes no database, whatever it opens', async () => {
    const hub = await theHub(without());
    for (const kind of ['home', 'away', 'key'] as const) {
      const p = await launch(kind, { hub, layout: without() });
      expect([p.browser.opens(), window.localStorage.getItem(STORES_KEY)]).toEqual([0, null]);
      await p.close();
    }
  });

  /** A page that has seen the list, with a change that waits. */
  async function seen(kind: 'home' | 'away', hub: Hub, own: Browser): Promise<Page> {
    hub.write(STORE, [line('melk', 'Melk'), line('brood', 'Brood')]);
    const p = await launch(kind, { hub, browser: own });
    await p.until(() => p.names().length === 2 && own.ofHubs().length > 0);
    hub.connect(false);
    await p.tick('Melk');
    await p.until(() => own.ofHubs().some((key) => key.startsWith('wait:')));
    return p;
  }

  test('taken away on the hub: a page at home has nothing of it any more, on the page or in the browser', async () => {
    const [hub, own] = [await theHub(), browser()];
    const p = await seen('home', hub, own);
    p.unpaired();
    await p.until(() => own.kept().length === 0);
    expect([p.ctx().widgets!.stores, p.names()]).toEqual([undefined, []]);
  });

  test.each(['hub', 'here'] as const)('unpaired from outside, by the %s: nothing of the hub is left before the page is loaded anew', async (by) => {
    const [hub, own] = [await theHub(), browser()];
    const p = await seen('away', hub, own);
    if (by === 'hub') p.unpaired();
    else await p.send(deep(p.app, 'mh-settings-panel'), 'away-unpair');
    await p.until(() => p.reloads.length > 0);
    expect([p.reloads, p.unpair.mock.calls.length]).toEqual([[[]], by === 'hub' ? 0 : 1]);
  });

  test('a list of before it was paired that did not go along is there again after that', async () => {
    const [hub, own] = [await theHub(without()), browser()];
    const before = await launch('key', { browser: own });
    await before.ctx().widgets!.stores!.open('list', STORE).change([line('melk', 'Melk')]);
    await before.close();
    const paired = await launch('away', { hub, browser: own });
    await paired.until(() => paired.app.shadowRoot!.querySelector<MhTakeLists>('mh-take-lists')?.open ?? false);
    await paired.tap(deepAll(deep(paired.app, 'mh-take-lists'), 'mh-button')[0]!);
    await paired.until(() => own.kept().includes(`asked:${HOMEY_ID}`));
    paired.unpaired();
    await paired.until(() => paired.reloads.length > 0);
    expect(paired.reloads).toEqual([[`kept:${HOMEY_ID}:${STORE}`]]);
    await paired.close();
    const after = await launch('key', { browser: own });
    await after.until(() => after.names().includes('Melk'));
  });

  test('taken away while no page of it was open: nothing of the hub is left once it opens again', async () => {
    for (const kind of ['home', 'away'] as const) {
      const [hub, own] = [await theHub(), browser()];
      await (await seen(kind, hub, own)).close();
      expect(own.ofHubs().length).toBeGreaterThan(0);
      // at home the hub says so; from outside the browser was told already, and forgot its pairing
      const p = await launch(kind === 'home' ? 'home' : 'key', { hub, browser: own, paired: kind === 'home' ? null : HOMEY_ID });
      await p.until(() => own.ofHubs().length === 0);
      await p.close();
    }
  });

  test('without an answer of the hub everything stays', async () => {
    const [hub, own] = [await theHub(), browser()];
    await (await seen('home', hub, own)).close();
    const before = own.ofHubs();
    const p = await launch('home', { hub, browser: own, paired: undefined });
    await p.settle();
    expect(own.ofHubs()).toEqual(before);
    // the list is there as it was seen last, with what waits
    await p.until(() => p.names().length === 1);
    expect(p.names()).toEqual(['Brood']);
  });

  test('paired with another hub by now: of the first one nothing is left', async () => {
    const own = browser();
    const { disk } = own.shelf();
    for (const kind of ['seen', 'wait']) for (const hub of [OTHER_HOMEY, HOMEY_ID]) await disk.change(`${kind}:${hub}:${STORE}${kind === 'wait' ? ':x' : ''}`, () => ({ version: 0 }));
    for (const kind of ['home', 'away'] as const) {
      await disk.change(`seen:${OTHER_HOMEY}:${STORE}`, () => ({ version: 0 }));
      const p = await launch(kind, { hub: await theHub(without()), browser: own });
      await p.until(() => !own.kept().some((key) => key.includes(OTHER_HOMEY)));
      expect(own.kept().some((key) => key.includes(HOMEY_ID))).toBe(true);
      await p.close();
    }
  });
});

describe('setting it up', () => {
  /** The window of the list on the Overzicht. */
  async function setUp(hub: Hub, kind: 'home' | 'away' = 'home') {
    const p = await launch(kind, { hub });
    p.controller.setEditing(true);
    await p.settle();
    await p.send(p.screen(), 'open-tile', { tileId: 't-list' });
    const panel = deep(p.app, 'mh-widget-panel');
    const row = () => deep(panel, '[data-fold="store"]') as unknown as MhFoldRow;
    await p.until(() => deepAll(panel, '[data-fold="store"]').length > 0);
    return { ...p, panel, row, choices: () => deep(panel, '[data-fold="store"] mh-radio-list') as HTMLElement & { options: ChoiceOption[] } };
  }

  test('another list can be chosen, also one of another dashboard, and the tile shows that one', async () => {
    const hub = await theHub();
    hub.write(OTHER_STORE, [line('heg', 'Heg knippen')]);
    const p = await setUp(hub);
    await p.tap(deep(p.row(), 'summary'));
    const { id } = p.choices().options.find(({ label }) => label.startsWith('Klussen'))!;
    await p.tap(deep(p.choices(), `[data-id="${CSS.escape(id)}"]`));
    expect(p.settings()['store']).toBe(OTHER_STORE);
    await p.until(() => p.names().includes('Heg knippen'));
  });

  test('its name goes to every tile with that list, and the letters of one time typing are one step back', async () => {
    const hub = await theHub(hubLayout([overview([ownSection('own:home', [listTile('t-list', STORE, 'Boodschappen'), listTile('t-same', STORE, 'Boodschappen')], { name: 'Keuken' })])]));
    const p = await setUp(hub);
    for (const title of ['W', 'We', 'Week']) await p.send(p.panel, 'set-store-title', { store: STORE, title, typing: true });
    expect([p.settings()['title'], p.settings('t-same')['title']]).toEqual(['Week', 'Week']);
    p.controller.undo();
    expect([p.settings()['title'], p.settings('t-same')['title']]).toEqual(['Boodschappen', 'Boodschappen']);
  });

  test('whether a phone away from home may update it goes to the hub', async () => {
    const hub = await theHub();
    hub.write(STORE, [line('melk', 'Melk')]);
    const p = await setUp(hub);
    const toggle = () => deep(p.panel, '.fields mh-switch') as HTMLElement & { checked: boolean };
    await p.until(() => deepAll(p.panel, '.fields mh-switch').length > 0);
    const before = toggle().checked;
    await p.tap(deep(toggle(), '[role="switch"]'));
    await p.until(() => hub.stores.infos().find(({ id }) => id === STORE)!.away === !before);
  });

  test('a store that opened after its window was closed goes to that tile, on whatever dashboard it is; one that is gone is left alone', async () => {
    const hub = await theHub();
    const p = await setUp(hub);
    await p.send(p.panel, 'set-store', { tileId: 't-shed', store: THIRD });
    expect([p.settings('t-shed'), p.settings()['store']]).toEqual([{ title: 'Klussen', store: THIRD }, STORE]);
    const before = p.controller.getState().layout;
    await p.send(p.panel, 'set-store', { tileId: 't-gone', store: THIRD });
    expect(p.controller.getState().layout).toBe(before);
    await p.send(p.panel, 'told', 'Niet gelukt: dat mag hier niet.');
    expect(p.snackbar().message).toEqual({ text: 'Niet gelukt: dat mag hier niet.' });
  });

  test('a store is taken away in the settings, and put back', async () => {
    const hub = await theHub();
    hub.write(STORE, [line('melk', 'Melk')]);
    const p = await launch('home', { hub });
    await p.send(p.screen(), 'navigate', { to: 'settings' });
    const settings = deep(p.app, 'mh-settings-panel');
    const button = () => deepAll(settings, `mh-button[data-store="${STORE}"]`)[0];
    await p.until(() => button() !== undefined);
    expect(deepText(settings)).toContain('Opslag van widgets');
    await p.tap(button()!);
    const yes = deepAll(settings, 'mh-dialog mh-button').find((one) => one.textContent!.trim() === 'Weghalen')!;
    await p.tap(yes);
    await p.until(() => hub.rows()[0] === 'gone');
    await p.until(() => button()?.textContent?.trim() === 'Terugzetten');
    await p.tap(button()!);
    await p.until(() => hub.rows()[0] === 'Melk');
    await p.until(() => p.names().includes('Melk'));
  });
});

describe('a browser that kept a list by itself, and is paired', () => {
  /** The window that asks; it is on the page only where there is a list to ask about. */
  const taking = (p: Page) => p.app.shadowRoot!.querySelector<MhTakeLists>('mh-take-lists');
  const take = (p: Page) => taking(p)!;
  const asks = (p: Page) => taking(p)?.open ?? false;
  /** A browser with a list of its own. */
  async function withList(): Promise<Browser> {
    const own = browser();
    const p = await launch('key', { browser: own });
    await p.ctx().widgets!.stores!.open('list', STORE).change([line('melk', 'Melk'), line('brood', 'Brood')]);
    await p.close();
    return own;
  }
  const answer = (p: Page, which: 'along' | 'not') => p.tap(deepAll(take(p), 'mh-dialog mh-button')[which === 'not' ? 0 : 1]!);

  test('is asked once, and taking them along puts the lines on the hub', async () => {
    const [own, hub] = [await withList(), await theHub(without())];
    const p = await launch('away', { hub, browser: own });
    await p.until(() => asks(p));
    await answer(p, 'along');
    const placed = p.tiles().find(({ spec }) => spec.kind === 'widget' && spec.widget === 'list')!;
    const { store } = (placed.spec as WidgetTileSpec).settings;
    await p.until(() => hub.rows(store as string).length === 2);
    expect(hub.rows(store as string)).toEqual(expect.arrayContaining(['Melk', 'Brood']));
    await p.until(() => p.snackbar().message?.text === 'De lijst staat op je Homey.');
    expect(p.snackbar().message).toEqual({ text: 'De lijst staat op je Homey.' });
    await p.until(() => !own.kept().some((key) => key.startsWith('kept:')));
    await p.close();
    const again = await launch('away', { hub, browser: own });
    await again.settle();
    expect(asks(again)).toBe(false);
  });

  test('is not asked again after no; only when the list where the lines went is on no dashboard any more', async () => {
    const [own, hub] = [await withList(), await theHub(house())];
    hub.connect(true);
    const first = await launch('away', { hub, browser: own });
    await first.until(() => asks(first));
    // the lines do not arrive: the hub is away from here on
    hub.connect(false);
    await answer(first, 'along');
    await first.until(() => own.kept().includes(`asked:${HOMEY_ID}`));
    await first.close();
    hub.connect(true);
    hub.now.layout = without();
    hub.stores.layoutsChanged();
    const second = await launch('away', { hub, browser: own, layout: house(), answered: false });
    await second.until(() => taking(second) !== null);
    await second.settle();
    // the copy that this page kept of the dashboards says nothing
    expect([take(second).layout, take(second).open]).toEqual([null, false]);
    await second.hubSays(without());
    await second.until(() => asks(second));
    await answer(second, 'not');
    await second.close();
    const third = await launch('away', { hub, browser: own });
    await third.settle();
    expect(asks(third)).toBe(false);
  });

  test('the question waits for whatever else lies over the dashboard, and nothing swipes or rests under it', async () => {
    const [own, hub] = [await withList(), await theHub(without())];
    const p = await launch('away', { hub, browser: own, answered: false });
    await p.send(p.screen(), 'navigate', { to: 'settings' });
    await p.hubSays(without());
    await p.until(() => taking(p) !== null);
    await p.settle();
    expect([take(p).held, take(p).open]).toEqual([true, false]);
    await p.send(deep(p.app, 'mh-settings-panel'), 'close');
    await p.until(() => asks(p));
    const inside = p.app as unknown as { mayRest(): boolean };
    expect([(p.screen() as HTMLElement & { overlaid: boolean }).overlaid, inside.mayRest()]).toEqual([true, false]);
    await answer(p, 'not');
    expect([(p.screen() as HTMLElement & { overlaid: boolean }).overlaid, inside.mayRest()]).toEqual([false, true]);
  });

  test('is not asked with only a key, in the example house, or once it is unpaired', async () => {
    const own = await withList();
    const key = await launch('key', { browser: own });
    await key.settle();
    expect(taking(key)).toBeNull();
    await key.close();
    const example = await launch('key', { browser: own, example: true });
    await example.settle();
    expect(taking(example)).toBeNull();
    await example.close();
    const hub = await theHub(without());
    const p = await launch('away', { hub, browser: own });
    await p.until(() => taking(p) !== null);
    const { from } = take(p);
    expect(from).toMatchObject({ hub: HOMEY_ID, away: true });
    // a new object would begin all over
    p.controller.setEditing(true);
    await p.settle();
    expect(take(p).from).toBe(from);
    p.unpaired();
    await p.until(() => p.reloads.length > 0);
    expect([taking(p)?.from ?? null, asks(p)]).toEqual([null, false]);
  });
});
