// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { TapAction, TileSpec, WidgetTileSpec } from '../../../src/dashboard/types';
import { toSnapshot } from '../../../src/homey/map';
import type { HomeySnapshot } from '../../../src/homey/types';
import { OVERVIEW_ID, roomBoardId, ROOMS_ID, type HubLayout, type SectionLayout, type TileLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import type { WallAction } from '../../../src/wall/message';
import { defaultWall } from '../../../src/wall/settings';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import type { MhTilePanel } from '../../../src/ui/panels/tile-panel';
import type { UiContext } from '../../../src/ui/app/context';
import { REBUILD_QUIET_MS } from '../../../src/ui/app/controller';
import { UNWIND_MS } from '../../../src/ui/app/popup-history';
import { HOLD_GO_MS } from '../../../src/ui/parts/hold-button';
import type { MhPopup } from '../../../src/ui/parts/popup';
import type { MhPopupScreen } from '../../../src/ui/screens/popup-screen';
import { pickedValue } from '../../../src/widgets/picked';
import { loadApp, windowsSeen, type SeenWindow } from '../../helpers/app';
import '../../helpers/shadow-focus';
import { cameras } from '../../helpers/cameras';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { fakeHistory, mark } from '../../helpers/fake-history';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { board, hubLayout, overview, ownSection, tileLayout } from '../../helpers/layout';
import { key } from '../../helpers/mount';
import { fakeSight } from '../../helpers/sight';
import '../../helpers/quick-style';

// Pop-ups in the whole app: what opens and closes them, and what happens around them meanwhile.

const phoneListeners = new Set<() => void>();
const phoneMedia = {
  matches: false,
  addEventListener: (_type: string, listener: () => void) => { phoneListeners.add(listener); },
  removeEventListener: (_type: string, listener: () => void) => { phoneListeners.delete(listener); },
};
const media = { matches: false, addEventListener: () => {}, removeEventListener: () => {} };

/** Opened before and closed again: what these tests ask of them, they ask of a closed window. */
const SEEN: readonly SeenWindow[] = ['mh-device-panel', 'mh-board-look-panel', 'mh-settings-panel', 'mh-calendar-panel', 'mh-care-panel', 'mh-chart-panel', 'mh-mood-panel', 'mh-logic-panel', 'mh-people-panel', 'mh-timeline-panel', 'mh-number-dialog', 'mh-tile-panel'];
beforeAll(loadApp, 60_000);
/** Set by a test whose browser goes back only when it is told to. */
let browserWaits = false;

beforeEach(() => {
  phoneMedia.matches = false;
  browserWaits = false;
  phoneListeners.clear();
  vi.stubGlobal('matchMedia', (query: string) => (query === '(width < 600px)' ? phoneMedia : media));
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = async (app: MhApp) => { for (let i = 0; i < 8; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };

/** A lamp that goes on and off when it is tapped, unless its tap does something else. */
const lamp = (id: string, tap?: TapAction, deviceId = 'living-ceiling') => tileLayout({ kind: 'light', id, deviceId, size: 'wide' } as TileSpec, tap ? { tap } : {});
const camera = (id: string, imageId?: string): TileLayout => tileLayout({ kind: 'camera', id, deviceId: 'doorbell-front', size: 'wide', refreshMode: 'manual', ...(imageId ? { imageId } : {}) });
const popup = (sectionId: string): TapAction => ({ do: 'popup', boardId: 'd-2', sectionId });
/** Shown while it is hotter outside than it ever is. */
const NEVER = [{ value: { deviceId: 'garden-outside', capabilityId: 'measure_temperature' }, above: 90 }];

const first = (): SectionLayout => ownSection('own:main', [
  lamp('to-lamps', popup('own:lamps')), lamp('to-more', popup('own:more')), lamp('to-all', { do: 'popup', boardId: 'd-2' }), lamp('to-study', { do: 'popup', zoneId: 'study' }),
  lamp('to-cold', popup('own:cold')), lamp('to-gone', popup('own:gone')), lamp('plain'), camera('cam-page', 'img-front'),
]);
const house = (): HubLayout => hubLayout([
  overview([first()]),
  board('d-2', [
    ownSection('own:lamps', [lamp('in-1', undefined, 'kitchen-ceiling'), lamp('deeper', popup('own:more')), lamp('to-board', { do: 'board', boardId: 'd-3' }), lamp('to-room', { do: 'room', zoneId: 'study' }), camera('cam-popup', 'img-package')], { name: 'Lampen' }),
    ownSection('own:more', [lamp('deepest', popup('own:third'))], { name: 'Meer' }),
    ownSection('own:third', [lamp('too-deep', { do: 'popup', boardId: 'd-2' }), lamp('round', popup('own:lamps'))], { name: 'Nog meer' }),
    ownSection('own:cold', [tileLayout({ kind: 'light', id: 'cold', deviceId: 'hall-lamp', size: 'wide' } as TileSpec, { show: NEVER })], { name: 'Koud' }),
  ], { name: 'Buiten', inBar: false }),
  board('d-3', [ownSection('own:else', [])], { name: 'Elders' }),
]);

const snapshotOf = (): HomeySnapshot => {
  const raw = toSnapshot(houseRaw('nl'));
  const door = cameras.doorbellDual({ name: 'Voordeur' });
  return { ...raw, devices: { ...raw.devices, [door.id]: door }, homeyId: HOMEY_ID, scopes: ['homey'] };
};

type Tile = HTMLElement & { spec: TileSpec; ctx: UiContext; editing: boolean };

interface Options { layout?: HubLayout; served?: 'use' | 'edit'; kiosk?: boolean }

async function start({ layout = house(), served, kiosk = false }: Options = {}) {
  const hub = fakeHub(snapshotOf());
  const config = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  const stored = config.stored();
  stored.layouts = { [HOMEY_ID]: layout };
  stored.wall = { ...defaultWall(), kiosk };
  const reload = vi.fn();
  let fromOutside: () => void = () => {};
  let act: (action: WallAction) => boolean = () => false;
  const app = document.createElement('mh-app') as MhApp;
  windowsSeen(app, ...SEEN);
  const environment: AppEnvironment = {
    configStore: config, createRealClient: () => hub, createDemoClient: () => hub,
    schedule: (flush) => { setTimeout(flush, 0); }, clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    // a browser that is made to wait is waited for, however long the machine takes: what happens when it never comes is for the tests of its steps
    setTimeout: (fn, ms) => (browserWaits && ms === UNWIND_MS ? 0 : setTimeout(fn, ms === REBUILD_QUIET_MS ? 0 : ms)),
    browserLanguages: ['nl-NL'], watchStored: (changed) => { fromOutside = changed; return () => {}; },
    ...(served ? { served: {
      pair: async () => 'ok' as const, mayArrange: () => served !== 'use', knownRole: () => served, onConflict: () => {}, onUnsaved: () => {}, onNight: () => {}, onNewBuild: () => {},
      settled: () => true, reload, scanned: () => null, onScanned: () => {}, kind: () => 'tablet' as const, canViewCameras: () => true, onCameras: () => () => {},
      wall: { set: () => {}, onAction: (listener) => { act = listener; }, tryOff: async () => null, onName: () => {} },
    } } : {}),
  };
  app.environment = environment;
  document.body.append(app);
  await settle(app);
  const root = app.shadowRoot!;
  const dashboard = () => root.querySelector('mh-dashboard')!;
  const screen = () => root.querySelector<MhPopupScreen>('mh-popup-screen')!;
  const frame = () => screen().shadowRoot!.querySelector<MhPopup>('mh-popup')!;
  const tileIn = (where: ParentNode, id: string) => {
    const found = deepAll(where, '[data-tile-id]').find((el) => el.dataset['tileId'] === id);
    if (!found) throw new Error(`there is no tile ${id}`);
    return found as Tile;
  };
  const face = (tile: Tile) => tile.shadowRoot!.querySelector<HTMLElement>('[role="button"], button')!;
  const press = async (tile: Tile) => { face(tile).focus(); face(tile).click(); await settle(app); };
  const send = async (target: EventTarget, type: string, detail?: unknown) => { target.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); await settle(app); };
  return {
    app, hub, config, reload, dashboard, screen, popup: frame, face, press, send,
    /** A tile on the page, and one in the pop-up. */
    tile: (id: string) => tileIn(dashboard(), id), inside: (id: string) => tileIn(frame(), id),
    /** The names of what is open: the pop-up on top, or null. */
    open: () => (frame().open ? frame().heading : null),
    onPage: (id: string) => press(tileIn(dashboard(), id)), inPopup: (id: string) => press(tileIn(frame(), id)),
    back: async () => { window.history.back(); await settle(app); },
    button: async (label: string) => { [...frame().shadowRoot!.querySelectorAll<HTMLElement>('mh-button')].find((b) => b.getAttribute('label') === label)!.click(); await settle(app); },
    notice: () => { const bar = root.querySelector('mh-snackbar') as HTMLElement & { open: boolean; message: { text: string } | null }; return bar.open ? bar.message?.text ?? null : null; },
    /** A flow on the hub has the tablet do something. */
    flow: async (action: WallAction) => { act(action); await settle(app); },
    outside: async (next: HubLayout) => { config.stored().layouts = { [HOMEY_ID]: next }; fromOutside(); await settle(app); },
    device: () => root.querySelector('mh-device-panel') as HTMLElement & { deviceId: string | null; cameraTile: { id: string } | null; ctx: UiContext },
    question: () => root.querySelector('mh-dialog.confirm') as HTMLElement & { open: boolean; heading: string },
  };
}
type App = Awaited<ReturnType<typeof start>>;

/** What has the focus, through every shadow root. */
function focused(): Element | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}
function within(host: Element, node: Node | null): boolean {
  for (let at: Node | null = node; at; at = at instanceof ShadowRoot ? at.host : at.parentNode) if (at === host) return true;
  return false;
}
/** How far the page is above itself in the history of the browser. */
const depth = (): number => (window.history.state as { mhPopup?: { step: number } } | null)?.mhPopup?.step ?? 0;

/** A browser that goes back later, as real ones do. */
function slowBrowser(...entries: unknown[]) {
  browserWaits = true;
  const browser = fakeHistory(...entries);
  vi.stubGlobal('history', browser.window.history);
  browser.window.addEventListener('popstate', () => window.dispatchEvent(new Event('popstate')));
  return browser;
}

// ----- opening and closing -----

test('a tap on a tile opens its pop-up over a page that cannot be used meanwhile; closed, the focus is back on that tile', async () => {
  const s = await start();
  expect([s.open(), s.dashboard().hasAttribute('inert')]).toEqual([null, false]);
  await s.onPage('to-lamps');
  expect([s.open(), s.dashboard().hasAttribute('inert'), s.popup().canBack]).toEqual(['Lampen', true, false]);
  expect(within(s.popup(), focused())).toBe(true);
  // the lamp of the tile itself was left as it was
  expect(s.hub.setCapability).not.toHaveBeenCalled();
  await s.button('Sluiten');
  expect([s.open(), s.dashboard().hasAttribute('inert'), depth()]).toEqual([null, false, 0]);
  expect(focused()).toBe(s.face(s.tile('to-lamps')));
});

test('a tile in it does what it does on the page', async () => {
  const s = await start();
  await s.onPage('to-lamps');
  await s.inPopup('in-1');
  expect(s.hub.setCapability.mock.calls).toEqual([['kitchen-ceiling', 'onoff', false]]);
  expect(s.open()).toBe('Lampen');
});

test('the look of the pop-up is that of the dashboard under it', async () => {
  const s = await start();
  s.app.shadowRoot!.querySelector('mh-board-look-panel')!.dispatchEvent(new CustomEvent('board-theme', { detail: { theme: 'glas' } }));
  await settle(s.app);
  await s.onPage('to-lamps');
  const page = s.dashboard() as unknown as MhPopupScreen;
  expect(s.screen().look.base).toBe('glas');
  expect([s.screen().look, s.screen().mode, s.screen().baseSeed, s.screen().density, s.screen().sectionSeeds]).toEqual([page.look, page.mode, page.baseSeed, page.density, page.sectionSeeds]);
});

test.each<[string, (s: App) => Promise<void>]>([
  ['going back', (s) => s.back()],
  ['Escape', async (s) => { key(focused()!, 'Escape'); await settle(s.app); }],
  ['the close button', (s) => s.button('Sluiten')],
  ['a tap beside it', async (s) => { s.popup().shadowRoot!.querySelector<HTMLElement>('.scrim')!.click(); await settle(s.app); }],
])('%s closes it, and leaves nothing in the history', async (_how, close) => {
  const s = await start();
  const before = window.history.state as unknown;
  await s.onPage('to-lamps');
  expect(depth()).toBe(1);
  await close(s);
  expect([s.open(), depth(), window.history.state]).toEqual([null, 0, before]);
});

test('a pop-up from a pop-up: the arrow and going back lead to the one before, the others close everything', async () => {
  const s = await start();
  await s.onPage('to-lamps');
  await s.inPopup('deeper');
  expect([s.open(), s.popup().canBack, depth()]).toEqual(['Meer', true, 2]);
  await s.button('Terug');
  expect([s.open(), s.popup().canBack, depth()]).toEqual(['Lampen', false, 1]);
  await s.inPopup('deeper');
  await s.back();
  expect([s.open(), depth()]).toEqual(['Lampen', 1]);
  await s.inPopup('deeper');
  await s.button('Sluiten');
  expect([s.open(), depth()]).toEqual([null, 0]);
  expect(focused()).toBe(s.face(s.tile('to-lamps')));
});

test('one that is open already is gone back to; a fourth does not open, and it is said', async () => {
  const s = await start();
  for (const open of [() => s.onPage('to-lamps'), () => s.inPopup('deeper'), () => s.inPopup('deepest')]) await open();
  expect([s.open(), depth(), s.notice()]).toEqual(['Nog meer', 3, null]);
  await s.inPopup('too-deep');
  expect([s.open(), depth(), s.notice()]).toEqual(['Nog meer', 3, 'Er kan geen pop-up meer bij.']);
  await s.inPopup('round');
  expect([s.open(), depth(), s.popup().canBack]).toEqual(['Lampen', 1, false]);
  expect(s.hub.setCapability).not.toHaveBeenCalled();
});

test('a pop-up that is no longer there does not open, and it is said; the tile switches nothing', async () => {
  const s = await start();
  await s.onPage('to-gone');
  expect([s.open(), depth(), s.notice(), s.dashboard().hasAttribute('inert')]).toEqual([null, 0, 'Deze pop-up bestaat niet meer.', false]);
  expect(s.hub.setCapability).not.toHaveBeenCalled();
  // the tile says so too
  expect(s.face(s.tile('to-gone')).getAttribute('aria-label')).toContain('tik: deze pop-up bestaat niet meer');
  expect(s.face(s.tile('to-lamps')).getAttribute('aria-label')).toContain('Lampen');
});

test('one that another device takes away meanwhile closes, with what was opened from it', async () => {
  const s = await start();
  await s.onPage('to-lamps');
  await s.inPopup('deeper');
  const next = house();
  next.dashboards[1]!.sections = next.dashboards[1]!.sections!.filter((section) => section.id !== 'own:more');
  await s.outside(next);
  expect([s.open(), depth()]).toEqual(['Lampen', 1]);
  // another name is seen at once
  next.dashboards[1]!.sections![0]!.name = 'Alle lampen';
  await s.outside(structuredClone(next));
  expect(s.open()).toBe('Alle lampen');
  await s.outside(hubLayout([overview([first()])]));
  expect([s.open(), depth(), s.dashboard().hasAttribute('inert')]).toEqual([null, 0, false]);
});

test('a room opens too, and closes when the hub no longer has it', async () => {
  const s = await start();
  await s.onPage('to-study');
  expect([s.open(), s.popup().sub.startsWith('Kamer')]).toEqual(['Werkkamer', true]);
  const zones = Object.fromEntries(Object.entries(snapshotOf().zones).filter(([id]) => id !== 'study'));
  s.hub.emit({ type: 'structure', zones, flows: [] });
  for (const id of Object.keys(snapshotOf().devices).filter((d) => snapshotOf().devices[d]!.zoneId === 'study')) s.hub.emit({ type: 'deviceRemoved', deviceId: id });
  await settle(s.app);
  expect([s.open(), depth()]).toEqual([null, 0]);
});

test('a whole dashboard outside the bar opens', async () => {
  const s = await start();
  await s.onPage('to-all');
  expect([s.open(), s.popup().size]).toEqual(['Buiten', 'board']);
});

test('with every tile hidden by its own conditions there is nothing to see, under the name of the section', async () => {
  const s = await start();
  await s.onPage('to-cold');
  expect([s.open(), deepText(s.popup()).includes('Hier is nu niets te zien.')]).toEqual(['Koud', true]);
  s.hub.emit({ type: 'capability', deviceId: 'garden-outside', capabilityId: 'measure_temperature', value: 95 as never, at: null });
  await vi.waitFor(() => expect(deepText(s.popup())).not.toContain('Hier is nu niets te zien.'), 3000);
});

test('a phone turned to a wide window: the sheet becomes a window, with the focus in the same place', async () => {
  phoneMedia.matches = true;
  const s = await start();
  await s.onPage('to-lamps');
  expect([s.popup().phone, s.open()]).toEqual([true, 'Lampen']);
  const at = s.face(s.inside('in-1'));
  at.focus();
  phoneMedia.matches = false;
  for (const listener of [...phoneListeners]) listener();
  await settle(s.app);
  expect([s.popup().phone, s.open(), focused() === at, depth()]).toEqual([false, 'Lampen', true, 1]);
});

// ----- to somewhere else -----

test.each([['to-board', 'd-3'], ['to-room', roomBoardId('study')]])('a tile in a pop-up that goes somewhere else (%s): every pop-up is gone first', async (tile, boardId) => {
  const browser = slowBrowser();
  const s = await start();
  await s.onPage('to-lamps');
  await s.inPopup(tile);
  // off the screen at once; the page waits until the browser went back
  expect([s.open(), s.app.state.boardId, browser.at]).toEqual([null, OVERVIEW_ID, 1]);
  browser.landAll();
  await settle(s.app);
  expect([s.open(), s.app.state.boardId, browser.at]).toEqual([null, boardId, 0]);
  // the tile the focus went back to is not there: it goes to what is
  expect(focused()?.localName).toBe('main');
});

test('an own widget in a pop-up that opens a dashboard: every pop-up is gone first', async () => {
  const guide = { format: 'expressive-home-widget', version: 2, id: 'guide', name: 'Wegwijzer', html: '<button>Verder</button>', css: '', js: '', permissions: ['boards'], settings: [{ id: 'to', type: 'board', title: 'Dashboard' }] };
  window.localStorage.setItem('dashboard.widgets', JSON.stringify({ [HOMEY_ID]: { revision: 1, widgets: [guide] } }));
  const layout = house();
  layout.dashboards.find(({ id }) => id === 'd-2')!.sections!.find(({ id }) => id === 'own:lamps')!.tiles.push(tileLayout({ kind: 'widget', id: 'guide', size: 'wide', widget: 'own:guide', settings: { to: pickedValue('board', 'd-3') } }));
  const browser = slowBrowser();
  const s = await start({ layout });
  await s.onPage('to-lamps');
  const frame = deep(s.inside('guide'), 'iframe');
  const page = { postMessage: () => {} };
  Object.defineProperty(frame, 'contentWindow', { configurable: true, value: page });
  const say = async (data: object) => { window.dispatchEvent(new MessageEvent('message', { data: { eh: 'widget', ...data }, source: page as unknown as Window })); await settle(s.app); };
  await say({ type: 'hello' });
  await say({ type: 'ready' });
  frame.focus();
  await say({ type: 'call', id: 1, method: 'openBoard', args: ['d-3'] });
  expect([s.open(), s.app.state.boardId, browser.at]).toEqual([null, OVERVIEW_ID, 1]);
  browser.landAll();
  await settle(s.app);
  expect([s.open(), s.app.state.boardId, browser.at]).toEqual([null, 'd-3', 0]);
});

test('two in a row go there one after the other', async () => {
  const browser = slowBrowser();
  const s = await start();
  await s.onPage('to-lamps');
  await s.inPopup('to-board');
  // before the browser is ready somebody goes on
  await s.send(s.dashboard(), 'navigate', { to: `board:${OVERVIEW_ID}` });
  browser.landAll();
  await settle(s.app);
  expect(s.app.state.boardId).toBe(OVERVIEW_ID);
});

test('one that waits to open while another goes does not open over what comes next', async () => {
  const browser = slowBrowser();
  const s = await start();
  await s.onPage('to-lamps');
  await s.button('Sluiten');
  await s.onPage('to-more');
  expect(s.open()).toBeNull();
  await s.send(s.dashboard(), 'navigate', { to: 'board:d-3' });
  browser.landAll();
  await settle(s.app);
  expect([s.open(), s.app.state.boardId, browser.at]).toEqual([null, 'd-3', 0]);
});

test('arranging closes every pop-up; meanwhile a tap on the tile is about the tile', async () => {
  const s = await start();
  await s.onPage('to-lamps');
  await s.send(s.dashboard(), 'toggle-edit');
  expect([s.open(), depth(), s.app.state.editing]).toEqual([null, 0, true]);
  await s.onPage('to-lamps');
  expect([s.open(), depth()]).toEqual([null, 0]);
});

test('making tiles wider or narrower on a phone closes it too', async () => {
  phoneMedia.matches = true;
  const s = await start();
  await s.onPage('to-lamps');
  await s.send(s.dashboard(), 'start-sizing');
  expect([s.open(), depth(), s.app.sizing]).toEqual([null, 0, true]);
});

test('arranging goes on when a window that was narrow for a moment is wide again: what opened meanwhile closes', async () => {
  const s = await start();
  await s.send(s.dashboard(), 'toggle-edit');
  phoneMedia.matches = true;
  for (const listener of [...phoneListeners]) listener();
  await settle(s.app);
  await s.onPage('to-lamps');
  expect(s.open()).toBe('Lampen');
  s.hub.emit({ type: 'capability', deviceId: 'hall-lamp', capabilityId: 'onoff', value: true as never, at: null });
  await settle(s.app);
  expect(s.open()).toBe('Lampen');
  phoneMedia.matches = false;
  for (const listener of [...phoneListeners]) listener();
  await settle(s.app);
  expect([s.open(), s.app.state.editing, depth()]).toEqual([null, true, 0]);
});

test.each<['use' | 'edit', boolean]>([['use', false], ['edit', true], ['use', true]])('pop-ups work on a device that may only %s, with kiosk mode %s', async (served, kiosk) => {
  const s = await start({ served, kiosk });
  await s.onPage('to-lamps');
  expect(s.open()).toBe('Lampen');
  await s.back();
  expect(s.open()).toBeNull();
});

test('the page starts anew only once the steps are gone', async () => {
  const browser = slowBrowser();
  const s = await start({ served: 'edit' });
  await s.onPage('to-lamps');
  await s.send(s.dashboard(), 'reload');
  expect([s.open(), s.reload.mock.calls.length]).toEqual([null, 0]);
  browser.landAll();
  await settle(s.app);
  expect([s.reload.mock.calls.length, browser.at]).toEqual([1, 0]);
  // without one it does so at once
  s.dashboard().dispatchEvent(new CustomEvent('reload'));
  expect(s.reload).toHaveBeenCalledTimes(2);
});

test('leaving the hub closes them', async () => {
  const s = await start();
  await s.onPage('to-lamps');
  await s.send(s.app.shadowRoot!.querySelector('mh-settings-panel')!, 'disconnect');
  expect([s.app.state.phase, s.app.shadowRoot!.querySelector('mh-popup-screen'), depth()]).toEqual(['connect', null, 0]);
});

// ----- windows and questions over it -----

test('going back first closes the window of a device, then the pop-up it was opened from', async () => {
  const s = await start();
  await s.onPage('to-lamps');
  const tile = s.inside('in-1');
  s.face(tile).focus();
  tile.ctx.actions.openDevice('kitchen-ceiling', 'in-1');
  await settle(s.app);
  expect([s.device().deviceId, s.open(), depth()]).toEqual(['kitchen-ceiling', 'Lampen', 2]);
  await s.back();
  expect([s.app.state.openDeviceId, s.open(), depth()]).toEqual([null, 'Lampen', 1]);
  expect(within(s.popup(), focused())).toBe(true);
  await s.back();
  expect([s.open(), depth()]).toEqual([null, 0]);
  expect(focused()).toBe(s.face(s.tile('to-lamps')));
});

test('a window that closes by its own button takes its step along', async () => {
  const s = await start();
  await s.onPage('to-lamps');
  s.inside('in-1').ctx.actions.openDevice('kitchen-ceiling', 'in-1');
  await settle(s.app);
  await s.send(s.device(), 'close');
  expect([s.app.state.openDeviceId, s.open(), depth()]).toEqual([null, 'Lampen', 1]);
  await s.back();
  expect([s.open(), depth()]).toEqual([null, 0]);
});

test('without a pop-up a window has no step: going back is as it always was', async () => {
  const s = await start();
  s.tile('plain').ctx.actions.openDevice('living-ceiling', 'plain');
  await settle(s.app);
  expect([s.app.state.openDeviceId, depth()]).toEqual(['living-ceiling', 0]);
});

const widget = (id: string): WidgetTileSpec => ({ kind: 'widget', id: 'w', size: 'wide', widget: id, settings: {} });
const variable = { id: 'v', name: 'Teller', type: 'number' as const, value: 3 };
test.each<[string, (ctx: UiContext) => unknown, string]>([
  ['the calendar', (ctx) => ctx.widgets!.openCalendar!(widget('calendar')), 'mh-calendar-panel'],
  ['maintenance', (ctx) => ctx.widgets!.openCare!(widget('care')), 'mh-care-panel'],
  ['a chart', (ctx) => ctx.widgets!.openChart!(widget('chart')), 'mh-chart-panel'],
  ['the moods', (ctx) => ctx.widgets!.openMoods!(widget('moods')), 'mh-mood-panel'],
  ['Logic', (ctx) => ctx.widgets!.openLogic!(widget('logic')), 'mh-logic-panel'],
  ['who is home', (ctx) => ctx.widgets!.openPeople!(widget('people')), 'mh-people-panel'],
  ['the timeline', (ctx) => ctx.widgets!.openTimeline!(widget('timeline')), 'mh-timeline-panel'],
  ['a number', (ctx) => ctx.widgets!.askNumber!(variable as never), 'mh-number-dialog'],
])('going back closes the window of %s before the pop-up', async (_name, open, tag) => {
  const s = await start();
  await s.onPage('to-lamps');
  void open(s.inside('in-1').ctx);
  await settle(s.app);
  const shown = () => { const panel = s.app.shadowRoot!.querySelector(tag) as HTMLElement & { spec?: unknown; open?: boolean }; return tag === 'mh-number-dialog' ? panel.open === true : panel.spec !== null; };
  expect([shown(), s.open(), depth()]).toEqual([true, 'Lampen', 2]);
  await s.back();
  expect([shown(), s.open(), depth()]).toEqual([false, 'Lampen', 1]);
  await s.back();
  expect([s.open(), depth()]).toEqual([null, 0]);
});

test('a question about something dangerous stands over it, and going back is no: the window, then the pop-up after it', async () => {
  const s = await start();
  await s.onPage('to-lamps');
  const tile = s.inside('in-1');
  tile.ctx.actions.openDevice('hall-lock', 'in-1');
  await settle(s.app);
  await s.send(tile, 'confirm-danger', { deviceId: 'hall-lock', capabilityId: 'locked', value: false });
  expect([s.question().open, s.question().heading, depth()]).toEqual([true, 'Voordeur ontgrendelen?', 3]);
  // at once, as Escape
  await s.back();
  expect([s.question().open, s.app.state.openDeviceId, s.open(), depth()]).toEqual([false, 'hall-lock', 'Lampen', 2]);
  await s.back();
  expect([s.app.state.openDeviceId, s.open(), depth()]).toEqual([null, 'Lampen', 1]);
  expect(s.hub.setCapability).not.toHaveBeenCalled();
});

test('a long way back closes what lies on top, one for every step', async () => {
  const s = await start();
  await s.onPage('to-lamps');
  await s.inPopup('deeper');
  const tile = s.inside('deepest');
  tile.ctx.actions.openDevice('hall-lock', 'deepest');
  await settle(s.app);
  await s.send(tile, 'confirm-danger', { deviceId: 'hall-lock', capabilityId: 'locked', value: false });
  expect(depth()).toBe(4);
  window.history.go(-3);
  await settle(s.app);
  expect([s.question().open, s.app.state.openDeviceId, s.open(), depth()]).toEqual([false, null, 'Lampen', 1]);
  expect(s.hub.setCapability).not.toHaveBeenCalled();
});

test('what a screen reader should hear is said in the pop-up, as the page is not heard', async () => {
  const s = await start();
  s.dashboard().dispatchEvent(new CustomEvent('toggle-edit'));
  await settle(s.app);
  await s.send(s.dashboard(), 'layout-edit', { edit: { type: 'remove-tile', dashboardId: OVERVIEW_ID, tileId: 'plain' } });
  await s.send(s.dashboard(), 'toggle-edit');
  await s.onPage('to-lamps');
  // the notice of before still stands, and can be used
  const bar = s.app.shadowRoot!.querySelector('mh-snackbar') as HTMLElement & { message: { action?: { run(): void } } };
  bar.message.action!.run();
  await settle(s.app);
  const said = (host: Element) => host.shadowRoot!.querySelector('[aria-live="polite"].unseen')?.textContent ?? '';
  expect([said(s.popup()), said(s.dashboard()).includes('Ongedaan gemaakt.')]).toEqual(['Ongedaan gemaakt.', false]);
  expect(s.open()).toBe('Lampen');
});

// ----- alarms -----

const SMOKE = 'Rookmelder · Rookalarm';
/** The same house with the smoke alarm of the kitchen in the first pop-up. */
const withSmoke = (): HubLayout => {
  const layout = house();
  const smoke = tileLayout({ kind: 'generic', id: 'smoke', deviceId: 'kitchen-smoke', size: 'wide', capabilityId: 'alarm_smoke' });
  return { ...layout, dashboards: layout.dashboards.map((one) => ({ ...one, sections: one.sections!.map((section) => (section.id === 'own:lamps' ? { ...section, tiles: [...section.tiles, smoke] } : section)) })) };
};
const raise = (s: App, on = true): void => { s.hub.emit({ type: 'capability', deviceId: 'kitchen-smoke', capabilityId: 'alarm_smoke', value: on as never, at: null }); };
const chips = (where: Element) => deepAll(where, 'mh-chip[tone="alert"]');
const labels = (where: Element) => chips(where).map((chip) => chip.textContent!.trim());
const tapLabel = (where: Element) => chips(where)[0]!.shadowRoot!.querySelector('button')!.click();

test('a tap on the label of an alarm outside the pop-up closes them all, and only then opens the window of that device', async () => {
  const browser = slowBrowser();
  const s = await start();
  await s.onPage('to-lamps');
  await s.inPopup('deeper');
  raise(s);
  await settle(s.app);
  expect([s.open(), labels(s.popup())]).toEqual(['Meer', [SMOKE]]);
  tapLabel(s.popup());
  await settle(s.app);
  expect([s.open(), s.device().deviceId]).toEqual([null, null]);
  browser.landAll();
  await settle(s.app);
  // the window has no step of its own, as no pop-up is under it
  expect([s.open(), s.device().deviceId, browser.at]).toEqual([null, 'kitchen-smoke', 0]);
});

test('a tap on that of something in it opens the window over the pop-up, which stays', async () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  const s = await start({ layout: withSmoke() });
  await s.onPage('to-lamps');
  raise(s);
  await settle(s.app);
  tapLabel(s.popup());
  await settle(s.app);
  expect([s.device().deviceId, s.open(), depth()]).toEqual(['kitchen-smoke', 'Lampen', 2]);
  await s.back();
  expect([s.device().deviceId, s.open(), labels(s.popup())]).toEqual([null, 'Lampen', [SMOKE]]);
});

test('an alarm that begins while a pop-up opens is in its head, and one while it closes in that of the page', async () => {
  const s = await start();
  s.face(s.tile('to-lamps')).click();
  raise(s);
  await settle(s.app);
  expect([s.open(), labels(s.popup())]).toEqual(['Lampen', [SMOKE]]);
  raise(s, false);
  await settle(s.app);
  expect(labels(s.popup())).toEqual([]);
  s.popup().dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  raise(s);
  await settle(s.app);
  expect([s.open(), labels(s.dashboard()), s.dashboard().hasAttribute('inert')]).toEqual([null, [SMOKE], false]);
});

test('it is there in a second and a third pop-up too, and after going back', async () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  const s = await start({ layout: withSmoke() });
  await s.onPage('to-lamps');
  await s.inPopup('deeper');
  raise(s);
  await settle(s.app);
  const seen: [string | null, string[]][] = [[s.open(), labels(s.popup())]];
  await s.inPopup('deepest');
  seen.push([s.open(), labels(s.popup())]);
  await s.back();
  seen.push([s.open(), labels(s.popup())]);
  // here it is of a tile in it that cannot be seen
  await s.back();
  seen.push([s.open(), labels(s.popup())]);
  await s.back();
  expect(seen).toEqual([['Meer', [SMOKE]], ['Nog meer', [SMOKE]], ['Meer', [SMOKE]], ['Lampen', [SMOKE]]]);
  expect([s.open(), labels(s.dashboard())]).toEqual([null, [SMOKE]]);
});

test('an alarm outside a room stands over it, and that of a room is a tile in it', async () => {
  const sight = fakeSight();
  const s = await start({ layout: hubLayout([overview([ownSection('own:main', [lamp('to-study', { do: 'popup', zoneId: 'study' }), lamp('to-kitchen', { do: 'popup', zoneId: 'kitchen' })])])]) });
  await s.onPage('to-study');
  raise(s);
  await settle(s.app);
  expect(labels(s.popup())).toEqual([SMOKE]);
  await s.back();
  await s.onPage('to-kitchen');
  const body = s.popup().shadowRoot!.querySelector('.body')!;
  const [tile, ...more] = sight.watched(body) as Tile[];
  expect([more, 'deviceId' in tile!.spec && tile!.spec.deviceId, labels(s.popup())]).toEqual([[], 'kitchen-smoke', []]);
  sight.tell(body, tile!, 0);
  await settle(s.app);
  expect(labels(s.popup())).toEqual([SMOKE]);
});

// ----- cameras -----

test('a camera in a pop-up opens its window with the lens of that tile, and one on the page with that of the page', async () => {
  const s = await start({ served: 'edit' });
  await s.onPage('to-lamps');
  await s.inPopup('cam-popup');
  const lens = () => deep(s.device(), 'mh-camera-view').shadowRoot!.querySelector('.lens[aria-pressed="true"]')!.textContent!.trim();
  expect([s.device().deviceId, s.device().cameraTile?.id, lens()]).toEqual(['doorbell-front', 'cam-popup', 'Package']);
  await s.back();
  await s.back();
  await s.onPage('cam-page');
  expect([s.device().cameraTile?.id, lens()]).toEqual(['cam-page', 'Front door']);
});

test('the cameras on the page stand still while a pop-up is open, those in it and in a window over it do not', async () => {
  const s = await start({ served: 'edit' });
  const page = s.tile('cam-page').ctx.camera!;
  const heard: boolean[] = [];
  const stop = page.onStill!(() => { heard.push(page.still!()); });
  expect(page.still!()).toBe(false);
  await s.onPage('to-lamps');
  expect([page.still!(), heard]).toEqual([true, [true]]);
  expect(s.inside('cam-popup').ctx.camera!.still).toBeUndefined();
  const above = s.device().ctx;
  expect([above.camera!.still, above.camera!.mode]).toEqual([undefined, 'served']);
  // another one on top is no beginning
  await s.inPopup('deeper');
  await s.back();
  expect(heard).toEqual([true]);
  // the same one every time, or the window is drawn anew
  expect(s.device().ctx).toBe(above);
  await s.back();
  expect([page.still!(), heard]).toEqual([false, [true, false]]);
  stop();
  await s.onPage('to-lamps');
  expect(heard).toHaveLength(2);
});

test('the same on a page with its own key', async () => {
  const s = await start();
  const page = s.tile('cam-page').ctx.camera!;
  expect([page.mode, page.still!()]).toEqual(['blob', false]);
  await s.onPage('to-lamps');
  expect(page.still!()).toBe(true);
});

// ----- the history of before -----

test('loaded anew while a pop-up was open, going back once always does something', async () => {
  const browser = slowBrowser(null, mark('before', 1), mark('before', 2));
  const s = await start();
  browser.landAll();
  await settle(s.app);
  // the steps of before are gone: going back now leaves the page
  expect([s.open(), browser.at]).toEqual([null, 0]);
  await s.onPage('to-lamps');
  expect([s.open(), browser.at]).toEqual(['Lampen', 1]);
  browser.pressed(-1);
  await settle(s.app);
  expect([s.open(), browser.at]).toEqual([null, 0]);
});

test('taken off the page it leaves no step behind and hears nothing more; put back, pop-ups work again', async () => {
  const s = await start();
  await s.onPage('to-lamps');
  s.app.remove();
  expect(depth()).toBe(0);
  document.body.append(s.app);
  await settle(s.app);
  expect(s.open()).toBeNull();
  await s.onPage('to-lamps');
  expect([s.open(), depth()]).toEqual(['Lampen', 1]);
  await s.back();
  expect([s.open(), depth()]).toEqual([null, 0]);
});

// ----- the settings of a tile -----

test('the pop-ups to choose from are worked out only while the settings of a tile are open', async () => {
  const s = await start();
  const panel = () => s.app.shadowRoot!.querySelector('mh-tile-panel') as MhTilePanel;
  const groups = () => panel().gestures?.popups('tap') ?? [];
  expect(groups()).toEqual([]);
  await s.send(s.dashboard(), 'toggle-edit');
  await s.send(s.dashboard(), 'open-tile', { tileId: 'plain' });
  expect(groups().map(({ id }) => id)).toEqual([OVERVIEW_ID, 'd-2', 'd-3', ROOMS_ID]);
  expect(groups()[1]!.choices.map(({ name }) => name)).toEqual(['Het hele dashboard', 'Lampen', 'Meer', 'Nog meer', 'Koud']);
});

// ----- a collapsed section -----

const folded = (): HubLayout => {
  const layout = house();
  layout.dashboards[0]!.sections!.push(ownSection('own:rest', [lamp('rest-1', undefined, 'hall-lamp'), lamp('rest-2', popup('own:more'))], { name: 'Overig', folded: true }));
  layout.dashboards[1]!.sections!.push(ownSection('own:low', [lamp('low-1', undefined, 'hall-lamp')], { name: 'Onderaan', folded: true }));
  return layout;
};
const sectionIn = (where: ParentNode, id: string) => deepAll(where, 'mh-section').find((el) => (el as HTMLElement & { section: { id: string } }).section.id === id) as HTMLElement & { folded: boolean };
const rowOf = (where: ParentNode, id: string) => sectionIn(where, id).shadowRoot!.querySelector<HTMLElement>('button.row')!;
const tilesOf = (where: ParentNode, id: string) => deepAll(sectionIn(where, id), '[data-tile-id]').map((el) => el.dataset['tileId']);

test('a collapsed section opens over the page, with a pop-up of its own from there; closed, the focus is back on its row', async () => {
  const s = await start({ layout: folded() });
  expect(tilesOf(s.dashboard(), 'own:rest')).toEqual([]);
  // a tap gives a button no focus in every browser
  rowOf(s.dashboard(), 'own:rest').click();
  await settle(s.app);
  expect([s.open(), s.popup().sub.startsWith('Overzicht'), tilesOf(s.popup(), 'own:rest'), depth()]).toEqual(['Overig', true, ['rest-1', 'rest-2'], 1]);
  await s.inPopup('rest-1');
  expect(s.hub.setCapability.mock.calls.map(([id]) => id)).toEqual(['hall-lamp']);
  await s.inPopup('rest-2');
  expect([s.open(), depth()]).toEqual(['Meer', 2]);
  await s.back();
  await s.back();
  expect([s.open(), depth()]).toEqual([null, 0]);
  expect(focused()).toBe(rowOf(s.dashboard(), 'own:rest'));
});

test('an alarm under the row that is over while its window is open: closed, the focus is on the row', async () => {
  const layout = folded();
  layout.dashboards[0]!.sections!.at(-1)!.tiles.push(tileLayout({ kind: 'generic', id: 'smoke', deviceId: 'kitchen-smoke', size: 'wide', capabilityId: 'alarm_smoke' }));
  const s = await start({ layout });
  raise(s);
  await settle(s.app);
  expect(tilesOf(s.dashboard(), 'own:rest')).toEqual(['smoke']);
  await s.onPage('smoke');
  expect([s.device().deviceId, within(s.device(), focused())]).toEqual(['kitchen-smoke', true]);
  raise(s, false);
  await settle(s.app);
  expect([tilesOf(s.dashboard(), 'own:rest'), within(s.device(), focused())]).toEqual([[], true]);
  key(focused()!, 'Escape');
  await settle(s.app);
  expect([s.device().deviceId, focused()]).toEqual([null, rowOf(s.dashboard(), 'own:rest')]);
});

test('a row that is gone when its pop-up closes: the focus is where its section starts, or on the page when that is gone too', async () => {
  const s = await start({ layout: folded() });
  const open = async () => { rowOf(s.dashboard(), 'own:rest').click(); await settle(s.app); expect(s.open()).toBe('Overig'); };
  await open();
  const whole = folded();
  delete whole.dashboards[0]!.sections!.at(-1)!.folded;
  await s.outside(whole);
  expect([s.open(), within(s.popup(), focused())]).toEqual(['Overig', true]);
  await s.back();
  expect([s.open(), within(sectionIn(s.dashboard(), 'own:rest'), focused())]).toEqual([null, true]);
  await s.outside(folded());
  await open();
  await s.outside(house());
  expect([s.open(), focused()]).toEqual([null, s.dashboard().shadowRoot!.querySelector('main')]);
});

test('in a dashboard over the page it is a row too, but in the third pop-up it stands whole', async () => {
  const s = await start({ layout: folded() });
  await s.onPage('to-all');
  expect([sectionIn(s.popup(), 'own:low').folded, tilesOf(s.popup(), 'own:low')]).toEqual([true, []]);
  rowOf(s.popup(), 'own:low').click();
  await settle(s.app);
  expect([s.open(), depth()]).toEqual(['Onderaan', 2]);
  await s.button('Sluiten');
  const layout = folded();
  layout.dashboards[1]!.sections![2]!.tiles.push(lamp('whole', { do: 'popup', boardId: 'd-3' }));
  layout.dashboards[2]!.sections![0]! = ownSection('own:else', [lamp('else-1', undefined, 'hall-lamp')], { name: 'Verderop', folded: true });
  await s.outside(layout);
  await s.onPage('to-more');
  await s.inPopup('deepest');
  await s.inPopup('whole');
  expect([s.open(), depth(), sectionIn(s.popup(), 'own:else').folded, tilesOf(s.popup(), 'own:else')]).toEqual(['Elders', 3, false, ['else-1']]);
});

test('its menu collapses a section, and undo opens it out again', async () => {
  const s = await start();
  await s.send(s.dashboard(), 'toggle-edit');
  const saved = () => s.config.stored().layouts[HOMEY_ID]!.dashboards[0]!.sections!.find((section) => section.id === 'own:main')!.folded;
  const menu = () => sectionIn(s.dashboard(), 'own:main').shadowRoot!.querySelector('mh-section-menu')!;
  await s.send(menu(), 'select', { group: 'display', id: 'toggle-folded' });
  expect([saved(), sectionIn(s.dashboard(), 'own:main').hasAttribute('unfolded')]).toEqual([true, true]);
  await s.send(deep(s.app, 'mh-edit-bar'), 'undo');
  expect([saved(), sectionIn(s.dashboard(), 'own:main').hasAttribute('unfolded')]).toEqual([undefined, false]);
  await s.send(menu(), 'select', { group: 'display', id: 'toggle-folded' });
  await s.send(deep(s.app, 'mh-edit-bar'), 'done');
  expect([sectionIn(s.dashboard(), 'own:main').folded, tilesOf(s.dashboard(), 'own:main')]).toEqual([true, []]);
});

// ----- chosen in the settings of a tile -----

test('a pop-up chosen in the settings of a tile opens with a tap once arranging is over, and going back closes it', async () => {
  const layout = house();
  // three on top of each other from here, so one more under them is too many
  layout.dashboards[1]!.sections!.find(({ id }) => id === 'own:third')!.tiles.shift();
  const s = await start({ layout });
  const settings = deep(s.app, 'mh-tile-panel') as HTMLElement & { open: boolean };
  const stored = () => s.config.stored().layouts[HOMEY_ID]!.dashboards[0]!.sections![0]!.tiles.find((tile) => tile.id === 'plain')!.tap;
  const push = async (button: HTMLElement | undefined) => { button!.click(); await settle(s.app); };
  const saying = (what: HTMLElement[], text: string) => what.find((el) => deepText(el).trim().startsWith(text));
  /** What can be chosen of one dashboard. */
  const rows = (of: string) => [...deepAll(settings, '[role="group"]').find((el) => el.getAttribute('aria-label') === of)!.querySelectorAll<HTMLElement>('.row-main')];

  await s.send(deep(s.app, 'mh-rail'), 'toggle-edit');
  // while arranging a tap on a tile gives its menu
  await s.onPage('plain');
  await push(saying(deepAll(s.dashboard(), '[role="menuitem"]'), 'Tegel instellen'));
  expect(settings.open).toBe(true);
  await push(deep(settings, '[role="radio"][data-id="popup"]'));
  await push(saying(rows('Buiten'), 'Het hele dashboard'));
  // nothing is stored before one is chosen that can be
  expect(stored()).toBeUndefined();
  await push(saying(rows('Buiten'), 'Lampen'));
  expect(stored()).toEqual({ do: 'popup', boardId: 'd-2', sectionId: 'own:lamps' });
  expect(deepText(deep(settings, 'mh-gesture-part'))).toContain('Buiten · Lampen');
  await s.onPage('plain');
  expect(s.open()).toBeNull();

  await s.send(deep(s.app, 'mh-edit-bar'), 'done');
  expect(settings.open).toBe(false);
  await s.onPage('plain');
  expect([s.open(), s.popup().sub.startsWith('Buiten'), depth(), s.dashboard().hasAttribute('inert')]).toEqual(['Lampen', true, 1, true]);
  await s.back();
  expect([s.open(), depth(), s.dashboard().hasAttribute('inert')]).toEqual([null, 0, false]);
  expect(focused()).toBe(s.face(s.tile('plain')));
  // the lamp of the tile was left as it was all the time
  expect(s.hub.setCapability).not.toHaveBeenCalled();
});

// ----- while something in it is held -----

test.each<[string, (s: App) => Promise<void>, boolean]>([
  ['nothing', async () => {}, true],
  ['going back', (s) => s.back(), false],
  ['Escape', async (s) => { key(s.popup(), 'Escape'); await settle(s.app); }, false],
  ['another device, that takes it away', (s) => s.outside(hubLayout([overview([first()])])), false],
  ['a flow that shows a dashboard', (s) => s.flow({ do: 'show', board: OVERVIEW_ID }), false],
])('a lock that is held in it opens only when it was held to the end, with the pop-up closed meanwhile by %s', async (_what, closes, opens) => {
  const layout = house();
  layout.dashboards[1]!.sections![0]!.tiles.push(tileLayout({ kind: 'guard', id: 'lock', deviceId: 'hall-lock', size: 'wide' } as TileSpec));
  const s = await start({ layout, served: 'use' });
  await s.onPage('to-lamps');
  const button = deep(s.inside('lock'), 'mh-hold-button').shadowRoot!.querySelector('button')!;
  const finger = (on: Element, type: string) => on.dispatchEvent(new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, pointerType: 'touch', bubbles: true, composed: true, cancelable: true }));
  finger(button, 'pointerdown');
  await new Promise((done) => setTimeout(done, HOLD_GO_MS / 2));
  await closes(s);
  expect(s.open()).toBe(opens ? 'Lampen' : null);
  await new Promise((done) => setTimeout(done, HOLD_GO_MS));
  finger(document.body, 'pointerup');
  await settle(s.app);
  expect(s.hub.setCapability.mock.calls).toEqual(opens ? [['hall-lock', 'locked', false]] : []);
});
