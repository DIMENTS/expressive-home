// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { FileSource } from '../../../src/files/source';
import type { Album, HubLayout } from '../../../src/layout/types';
import { createMockClient } from '../../../src/mock/mock-client';
import { colorTokens } from '../../../src/theme/engine';
import { demoRaw } from '../../../src/ui/app/demo';
import { REST_KEY, TRIED_KEY, type AppEnvironment, type MhApp } from '../../../src/ui/app/app';
import type { MhRestScreen } from '../../../src/ui/screens/rest-screen';
import { defaultWall, type WallSettings } from '../../../src/wall/settings';
import type { WallAction } from '../../../src/wall/message';
import { roomBoardId } from '../../../src/layout/types';
import { loadApp, windowsSeen, type SeenWindow } from '../../helpers/app';
import { camperSnapshot, fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { cameras as cameraDevices } from '../../helpers/cameras';
import { deep, deepAll } from '../../helpers/deep';
import { fakeHistory } from '../../helpers/fake-history';
import '../../helpers/shadow-focus';
import { board, heroSection, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../../helpers/layout';
import { fakeFiles } from '../../helpers/files';
import { album, backdrop } from '../../helpers/photos';
import '../../helpers/quick-style';

// A wall tablet, on the whole app.

const MINUTE = 60_000;
const at = (time: string): Date => new Date(`2026-11-23T${time}:00`);
const ON: WallSettings = { ...defaultWall(), on: true };

const phoneListeners = new Set<() => void>();
const phone = { matches: false, addEventListener: (_t: string, l: () => void) => { phoneListeners.add(l); }, removeEventListener: (_t: string, l: () => void) => { phoneListeners.delete(l); } };
const dark = { matches: false, addEventListener: () => {}, removeEventListener: () => {} };

/** Opened before and closed again: what these tests ask of them, they ask of a closed window. */
const SEEN: readonly SeenWindow[] = ['mh-board-look-panel', 'mh-theme-panel', 'mh-settings-panel', 'mh-wall-panel'];
beforeAll(loadApp, 60_000);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'requestAnimationFrame'] });
  vi.setSystemTime(at('12:00'));
  phone.matches = false;
  phoneListeners.clear();
  vi.stubGlobal('matchMedia', (query: string) => (query === '(width < 600px)' ? phone : dark));
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function settle(app: MhApp): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await vi.advanceTimersByTimeAsync(1);
    await app.updateComplete;
  }
}

const two = (): HubLayout => hubLayout([overview([heroSection(), ownSection('own:a')]), board('d-1', [], { name: 'Buiten' })]);

async function launch(options: { files?: FileSource; wall?: WallSettings; startBoard?: string | null; layout?: HubLayout; hub?: ReturnType<typeof fakeHub>; seeds?: Record<string, string>; change?: (stored: ReturnType<ReturnType<typeof memoryConfig>['stored']>) => void } = {}) {
  const hub = options.hub ?? fakeHub();
  const configStore = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  const stored = configStore.stored();
  stored.wall = options.wall ?? ON;
  stored.startBoard = options.startBoard ?? null;
  if (options.layout) stored.layouts = { [HOMEY_ID]: options.layout };
  if (options.seeds) stored.sectionSeeds = options.seeds;
  let fromOutside: () => void = () => {};
  const environment: AppEnvironment = {
    configStore, createRealClient: () => hub, createDemoClient: () => createMockClient(demoRaw()),
    schedule: (flush) => { setTimeout(flush, 0); },
    setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'],
    watchStored: (changed) => { fromOutside = changed; return () => {}; }, ...(options.files ? { files: options.files } : {}),
  };
  const app = document.createElement('mh-app') as MhApp;
  windowsSeen(app, ...SEEN);
  app.environment = environment;
  document.body.append(app);
  await settle(app);
  const rest = () => app.shadowRoot!.querySelector<MhRestScreen>('mh-rest-screen');
  const wait = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); await settle(app); };
  const dashboard = () => app.shadowRoot!.querySelector('mh-dashboard')! as HTMLElement & { boardName: string; mode: string };
  const go = async (to: string) => { dashboard().dispatchEvent(new CustomEvent('navigate', { detail: { to } })); await settle(app); };
  return { app, hub, configStore, rest, wait, dashboard, go, outside: async () => { fromOutside(); await settle(app); } };
}

function send(type: string, target: EventTarget, init: Record<string, unknown> = {}): void {
  const event = new Event(type, { bubbles: true, cancelable: true, composed: true });
  for (const [key, value] of Object.entries(init)) Object.defineProperty(event, key, { value });
  target.dispatchEvent(event);
}
function tap(target: EventTarget): void {
  send('pointerdown', target, { pointerType: 'mouse', pointerId: 1, isPrimary: true, button: 0 });
  send('pointerup', target, { pointerType: 'mouse', pointerId: 1, isPrimary: true, button: 0 });
  send('click', target);
}
const touchOnce = (): void => {
  send('pointerdown', document.body, { pointerType: 'touch', pointerId: 1 });
  send('pointerup', document.body, { pointerType: 'touch', pointerId: 1 });
};
const surface = () => document.documentElement.style.getPropertyValue('--c-surface');
const lampFace = (app: MhApp) => deepAll(app, 'mh-light-tile').flatMap((tile) => deepAll(tile, '[role="button"]'))[0]!;

test('after two minutes of silence the rest screen is there, with what this device shows', async () => {
  const s = await launch();
  expect(s.rest()).toBeNull();
  await s.wait(2 * MINUTE);
  const rest = s.rest()!;
  expect([rest.night, rest.away, rest.leaving, rest.hero?.kind, rest.battery?.deviceId === rest.hero?.primary.deviceId]).toEqual([false, false, false, 'battery', true]);
  expect(rest.shadowRoot!.querySelector('.clock')!.textContent).toBe('12:02');
  expect(s.dashboard().hasAttribute('inert')).toBe(true);
  await s.wait(MINUTE);
  expect(s.rest()!.shadowRoot!.querySelector('.clock')!.textContent).toBe('12:03');
});

test('a maintenance widget on a dashboard of the house: the rest screen counts what it counts; without one, nothing', async () => {
  const care = tileLayout({ kind: 'widget', id: 'w-care', size: 'single', widget: 'care', settings: { below: '30', unresponsive: false, skip: '' } });
  const s = await launch({ layout: hubLayout([overview([heroSection(), ownSection('own:a')]), board('d-1', [ownSection('own:b', [care])], { name: 'Buiten' })]) });
  await s.wait(2 * MINUTE);
  expect(s.rest()!.care).toEqual({ below: 30, unresponsive: false, skip: [] });
  document.body.replaceChildren();
  const plain = await launch();
  await plain.wait(2 * MINUTE);
  expect(plain.rest()!.care).toBeNull();
});

test('the rest screen has the look of this device and the house, not the theme of the dashboard', async () => {
  const s = await launch();
  s.app.shadowRoot!.querySelector('mh-board-look-panel')!.dispatchEvent(new CustomEvent('board-theme', { detail: { theme: 'glas' } }));
  await settle(s.app);
  expect(document.documentElement.dataset['look']).toBe('glas');
  await s.wait(2 * MINUTE);
  expect([s.rest() !== null, document.documentElement.dataset['look'], s.rest()!.look.base]).toEqual([true, 'rustig', 'rustig']);
  tap(lampFace(s.app));
  await s.wait(300);
  expect([s.rest(), document.documentElement.dataset['look']]).toEqual([null, 'glas']);
});

test('a device that is no wall tablet never rests', async () => {
  const s = await launch({ wall: defaultWall() });
  await s.wait(60 * MINUTE);
  expect([s.rest(), s.dashboard().hasAttribute('inert')]).toEqual([null, false]);
});

test('the touch that wakes switches nothing; the next one does', async () => {
  const s = await launch();
  await s.wait(2 * MINUTE);
  tap(lampFace(s.app));
  await s.wait(300);
  expect([s.rest(), s.hub.setCapability.mock.calls.length, s.dashboard().hasAttribute('inert')]).toEqual([null, 0, false]);
  tap(lampFace(s.app));
  await settle(s.app);
  expect(s.hub.setCapability.mock.calls.length).toBe(1);
});

test('what was open closes, and the dashboard this device starts with is there again, from its beginning', async () => {
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const s = await launch({ layout: two(), startBoard: 'd-1' });
  await s.go('board:overview');
  await s.go('settings');
  s.hub.emit({ type: 'route', route: 'local' });
  scroll.mockClear();
  await s.wait(2 * MINUTE);
  expect([s.app.panel, s.dashboard().boardName, scroll.mock.calls.length > 0]).toEqual(['none', 'Buiten', true]);
  scroll.mockRestore();
});

test('the window of a device closes too', async () => {
  const s = await launch();
  const id = Object.keys((await s.hub.connect()).devices)[0]!;
  (s.dashboard() as unknown as { ctx: { actions: { openDevice(id: string): void } } }).ctx.actions.openDevice(id);
  await settle(s.app);
  expect(s.app.state.openDeviceId).toBe(id);
  await s.wait(2 * MINUTE);
  expect(s.app.state.openDeviceId).toBeNull();
});

test('not while somebody arranges, however long', async () => {
  const s = await launch({ layout: two() });
  s.dashboard().dispatchEvent(new CustomEvent('toggle-edit'));
  await settle(s.app);
  expect(s.app.state.editing).toBe(true);
  await s.wait(60 * MINUTE);
  expect([s.rest(), s.app.state.editing]).toEqual([null, true]);
  s.dashboard().dispatchEvent(new CustomEvent('done'));
  await s.wait(1);
  expect(s.rest()).not.toBeNull();
});

test('not while something is asked', async () => {
  const s = await launch({ layout: two() });
  s.app.asking = true;
  await s.wait(10 * MINUTE);
  expect(s.rest()).toBeNull();
  s.app.asking = false;
  await s.wait(1);
  expect(s.rest()).not.toBeNull();
});

test('not while a theme is tried out, for ten minutes at the most', async () => {
  const s = await launch({ layout: two() });
  s.app.panel = 'theme';
  await settle(s.app);
  const panel = s.app.shadowRoot!.querySelector('mh-theme-panel')!;
  panel.dispatchEvent(new CustomEvent('look-preview', { detail: { file: { format: 2, id: 't-0000000000000001', name: '', maker: '', base: 'leeg', seed: null, userSeed: true, knobs: {}, app: '', values: {} } }, bubbles: true, composed: true }));
  await settle(s.app);
  await s.wait(9 * MINUTE);
  expect(s.rest()).toBeNull();
  // a change of the try-out: ten minutes again from now
  panel.dispatchEvent(new CustomEvent('look-preview', { detail: { file: { format: 2, id: 't-0000000000000001', name: '', maker: '', base: 'leeg', seed: null, userSeed: true, knobs: {}, app: '', values: { both: { 'tile-bg': '#ffffff' } } } }, bubbles: true, composed: true }));
  await settle(s.app);
  await s.wait(9 * MINUTE);
  expect(s.rest()).toBeNull();
  await s.wait(3 * MINUTE);
  expect(s.rest()).not.toBeNull();
});

test('not while the settings ask whether to disconnect', async () => {
  const s = await launch();
  await s.go('settings');
  const panel = s.app.shadowRoot!.querySelector('mh-settings-panel')!;
  panel.confirming = true;
  await s.wait(10 * MINUTE);
  expect([s.rest(), s.app.panel]).toEqual([null, 'settings']);
});

test('not in a window as narrow as a phone; one that becomes narrow loses it', async () => {
  const s = await launch();
  phone.matches = true;
  for (const listener of [...phoneListeners]) listener();
  await s.wait(10 * MINUTE);
  expect(s.rest()).toBeNull();
  phone.matches = false;
  for (const listener of [...phoneListeners]) listener();
  await s.wait(2 * MINUTE);
  expect(s.rest()).not.toBeNull();
  phone.matches = true;
  for (const listener of [...phoneListeners]) listener();
  await settle(s.app);
  expect([s.rest(), s.dashboard().hasAttribute('inert')]).toEqual([null, false]);
});

test('not on the connect screen; a device that loses its connection there loses it', async () => {
  const s = await launch();
  await s.wait(2 * MINUTE);
  expect(s.rest()).not.toBeNull();
  s.hub.emit({ type: 'authError' });
  await settle(s.app);
  expect([s.app.state.phase, s.rest()]).toEqual(['connect', null]);
  await s.wait(10 * MINUTE);
  expect(s.rest()).toBeNull();
});

test('while the hub is not there yet: the clock, and that it does not answer', async () => {
  const { ConnectionError } = await import('../../../src/homey/client');
  const hub = fakeHub();
  hub.connect.mockRejectedValue(new ConnectionError('unreachable'));
  const s = await launch({ hub });
  expect(s.app.state.phase).toBe('connecting');
  await s.wait(2 * MINUTE);
  const rest = s.rest()!;
  expect([rest.away, rest.hero, rest.shadowRoot!.querySelector('.clock')!.textContent, rest.shadowRoot!.querySelector('.pill')!.textContent!.trim()]).toEqual([true, null, '12:02', 'Je Homey antwoordt niet']);
});

test('while it is still being connected nothing is said of that', async () => {
  const hub = fakeHub();
  hub.connect.mockReturnValue(new Promise(() => {}));
  const s = await launch({ hub });
  await s.wait(2 * MINUTE);
  expect([s.rest()!.away, s.app.state.startUnreachable]).toEqual([false, false]);
});

test('a hub that goes away while it rests: that is said, and what is known stays', async () => {
  const s = await launch();
  await s.wait(2 * MINUTE);
  s.hub.emit({ type: 'route', route: null });
  await settle(s.app);
  expect([s.rest()!.away, s.rest()!.hero?.kind]).toEqual([true, 'battery']);
  s.hub.emit({ type: 'route', route: 'local' });
  await settle(s.app);
  expect(s.rest()!.away).toBe(false);
});

test('at night the dashboard is dark, whatever the theme; in the morning it is as it was', async () => {
  vi.setSystemTime(at('22:29'));
  const s = await launch();
  const light = colorTokens('#3b6939', 'light', 0)['--c-surface'];
  const night = colorTokens('#3b6939', 'dark', 0)['--c-surface'];
  expect([surface(), s.dashboard().mode]).toEqual([light, 'light']);
  // somebody uses it when the night begins
  touchOnce();
  await s.wait(59_000);
  touchOnce();
  await s.wait(1000);
  expect([surface(), s.dashboard().mode, document.documentElement.dataset['mode'], s.rest()]).toEqual([night, 'dark', 'dark', null]);
  await s.wait(30_000);
  expect(s.rest()!.night).toBe(true);
  tap(s.rest()!);
  await s.wait(300);
  expect([s.rest(), surface()]).toEqual([null, night]);
  vi.setSystemTime(at('07:29'));
  touchOnce();
  await s.wait(MINUTE);
  expect([surface(), s.app.state.theme.mode]).toEqual([light, 'auto']);
});

test('a phone, and a device that is no wall tablet, have no dark night', async () => {
  vi.setSystemTime(at('23:00'));
  const light = colorTokens('#3b6939', 'light', 0)['--c-surface'];
  await launch({ wall: defaultWall() });
  expect(surface()).toBe(light);
  document.body.replaceChildren();
  phone.matches = true;
  await launch();
  expect(surface()).toBe(light);
});

test('another tab turns it off: it goes', async () => {
  const s = await launch();
  await s.wait(2 * MINUTE);
  s.configStore.stored().wall = defaultWall();
  await s.outside();
  expect(s.rest()).toBeNull();
});

test('the colour of the hero is that of its section', async () => {
  const s = await launch({ seeds: { 'hero:main': '#a6422a' } });
  await s.wait(2 * MINUTE);
  expect(s.rest()!.heroSeed).toBe('#a6422a');
});

test('a dashboard without a hero, and one that loses it while it rests', async () => {
  const s = await launch({ layout: hubLayout([overview([ownSection('own:a')]), board('d-1', [heroSection('hero:d-1')])]), startBoard: 'd-1' });
  await s.wait(2 * MINUTE);
  expect(s.rest()!.hero).not.toBeNull();
  // another device takes it away
  s.configStore.stored().layouts = { [HOMEY_ID]: hubLayout([overview([ownSection('own:a')]), board('d-1', [])]) };
  await s.outside();
  expect([s.rest()!.hero, s.rest()!.shadowRoot!.querySelector('.clock')!.textContent]).toEqual([null, '12:02']);
  // the large battery is still watched
  expect(s.rest()!.battery).not.toBeNull();
});

test('the focus is on the rest screen, and afterwards where it was', async () => {
  const s = await launch();
  const face = lampFace(s.app);
  face.focus();
  await s.wait(2 * MINUTE);
  expect(s.rest()!.shadowRoot!.activeElement?.className).toBe('wake');
  send('click', s.rest()!);
  await s.wait(300);
  let active: Element | null = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  expect(active).toBe(face);
});

test('without a focus before, there is none to give back', async () => {
  const s = await launch();
  (document.activeElement as HTMLElement | null)?.blur();
  await s.wait(2 * MINUTE);
  send('click', s.rest()!);
  await s.wait(300);
  expect([document.body, null]).toContain(document.activeElement);
});

test('the dashboard underneath rests too, as long as it is covered', async () => {
  const s = await launch();
  await s.wait(2 * MINUTE);
  await s.wait(1000);
  expect(s.dashboard().hasAttribute('resting')).toBe(true);
  send('touchstart', s.rest()!, { touches: [{}] });
  await settle(s.app);
  expect([s.dashboard().hasAttribute('resting'), s.rest()!.leaving]).toEqual([false, true]);
  send('touchend', s.rest()!, { touches: [] });
  await s.wait(300);
  expect([s.rest(), s.dashboard().hasAttribute('resting')]).toEqual([null, false]);
});

test('an app that goes takes its listeners along', async () => {
  const s = await launch();
  await s.wait(2 * MINUTE);
  s.app.remove();
  let arrived = false;
  document.body.addEventListener('click', () => { arrived = true; }, { once: true });
  send('click', document.body);
  expect(arrived).toBe(true);
});

// ----- the panel -----

const wallPanel = (app: MhApp) => app.shadowRoot!.querySelector('mh-wall-panel')!;

test('the settings open the panel, with what this hub has', async () => {
  const s = await launch({ wall: defaultWall() });
  await s.go('settings');
  s.app.shadowRoot!.querySelector('mh-settings-panel')!.dispatchEvent(new CustomEvent('open-wall'));
  await settle(s.app);
  const panel = wallPanel(s.app);
  expect([s.app.panel, panel.open, panel.hasBattery, panel.tanks.length > 0, panel.sources.length > 0, panel.served]).toEqual(['wall', true, true, true, true, false]);
  panel.dispatchEvent(new CustomEvent('close'));
  await settle(s.app);
  expect([s.app.panel, panel.open]).toEqual(['none', false]);
});

test('what is chosen there counts at once and is kept, for this hub', async () => {
  const s = await launch({ wall: defaultWall() });
  wallPanel(s.app).dispatchEvent(new CustomEvent('change', { detail: { wall: ON } }));
  await settle(s.app);
  wallPanel(s.app).dispatchEvent(new CustomEvent('change', { detail: { hub: { inside: null, outside: null, tanks: { t1: 'low' } } } }));
  await settle(s.app);
  expect(s.configStore.stored().wall).toEqual({ ...ON, hubs: { [HOMEY_ID]: { inside: null, outside: null, tanks: { t1: 'low' } } } });
  expect(wallPanel(s.app).hub.tanks).toEqual({ t1: 'low' });
  await s.wait(2 * MINUTE);
  expect(s.rest()!.hub.tanks).toEqual({ t1: 'low' });
});

test.each(['day', 'night'] as const)('having a look at the %s from the panel; afterwards the panel is there again', async (look) => {
  const s = await launch({ layout: two() });
  await s.go('settings');
  s.app.shadowRoot!.querySelector('mh-settings-panel')!.dispatchEvent(new CustomEvent('open-wall'));
  await settle(s.app);
  wallPanel(s.app).dispatchEvent(new CustomEvent('preview', { detail: { look } }));
  await settle(s.app);
  expect([s.rest()!.night, s.app.panel, document.documentElement.dataset['mode']]).toEqual([look === 'night', 'none', 'light']);
  tap(s.rest()!);
  await s.wait(300);
  expect([s.rest(), s.app.panel, wallPanel(s.app).open]).toEqual([null, 'wall', true]);
});

test('the panel goes when the window becomes as narrow as a phone', async () => {
  const s = await launch();
  await s.go('settings');
  s.app.shadowRoot!.querySelector('mh-settings-panel')!.dispatchEvent(new CustomEvent('open-wall'));
  await settle(s.app);
  phone.matches = true;
  for (const listener of [...phoneListeners]) listener();
  await settle(s.app);
  expect(wallPanel(s.app).hidden).toBe(true);
});

test('an app that disappears while somebody has a look ends it', async () => {
  const s = await launch();
  wallPanel(s.app).dispatchEvent(new CustomEvent('preview', { detail: { look: 'day' } }));
  await settle(s.app);
  s.hub.emit({ type: 'authError' });
  await settle(s.app);
  expect([s.app.state.phase, s.rest(), s.app.panel]).toEqual(['connect', null, 'none']);
});

// ----- with the app on the hub -----

function servedLaunch(options: { wall?: WallSettings; hub?: ReturnType<typeof fakeHub>; peek?: boolean; paired?: boolean; layout?: HubLayout; cameras?: boolean } = {}) {
  const hub = options.hub ?? fakeHub();
  const configStore = memoryConfig(options.paired === false ? null : { homeyId: HOMEY_ID, apiKey: 'paired' });
  const stored = configStore.stored();
  stored.wall = options.wall ?? ON;
  if (options.layout) stored.layouts = { [HOMEY_ID]: options.layout };
  if (options.peek) (configStore as { peek?: () => unknown }).peek = () => ({ theme: stored.theme, language: stored.language, startBoard: stored.startBoard, wall: stored.wall });
  const reload = vi.fn();
  const state = { settled: true };
  let night: (flow: { night: boolean; at: number } | null) => void = () => {};
  let newBuild: () => void = () => {};
  /** What the page told of itself for the flows of the hub, and what a flow has it do. */
  const told: { rest: boolean; fully: boolean; dark: boolean }[] = [];
  /** The trials the app on the hub was asked to wake, and whether the stream lives. */
  const trials = { asked: [] as number[], taken: true, lives: true };
  let act: (action: WallAction) => boolean = () => false;
  let named: (name: string) => void = () => {};
  /** Whether this device may view cameras, as the app on the hub says, and who hears of it. */
  const sight = { allowed: options.cameras ?? true, heard: new Set<(allowed: boolean) => void>() };
  const app = document.createElement('mh-app') as MhApp;
  windowsSeen(app, ...SEEN);
  app.environment = {
    configStore, createRealClient: () => hub, createDemoClient: () => createMockClient(demoRaw()),
    schedule: (flush) => { setTimeout(flush, 0); },
    setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'],
    served: {
      pair: async () => 'ok' as const, mayArrange: () => true, knownRole: () => 'edit' as const, onConflict: () => {}, onUnsaved: () => {}, scanned: () => null, onScanned: () => {}, kind: () => 'tablet',
      onNight: (listener) => { night = listener; }, onNewBuild: (listener) => { newBuild = listener; }, settled: () => state.settled, reload,
      canViewCameras: () => sight.allowed, onCameras: (listener) => { sight.heard.add(listener); return () => { sight.heard.delete(listener); }; },
      wall: {
        set: (page) => { if (JSON.stringify(page) !== JSON.stringify(told.at(-1))) told.push(page); }, onAction: (listener) => { act = listener; },
        tryOff: async (seconds) => { trials.asked.push(seconds); return trials.taken ? { lived: () => trials.lives } : null; },
        onName: (listener) => { named = listener; },
      },
    },
  };
  document.body.append(app);
  const rest = () => app.shadowRoot!.querySelector<MhRestScreen>('mh-rest-screen');
  const wait = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); await settle(app); };
  const dashboard = () => app.shadowRoot!.querySelector('mh-dashboard')! as HTMLElement & { boardName: string };
  /** A flow on the hub has the tablet do something; whether it said it was done. */
  const does = async (action: WallAction) => { const done = act(action); await settle(app); return done; };
  /** The app on the hub says what this device is called in its flow cards. */
  const name = async (called: string) => { named(called); await settle(app); };
  /** The app on the hub gives or takes the right to view cameras. */
  const see = async (allowed: boolean) => { sight.allowed = allowed; for (const listener of [...sight.heard]) listener(allowed); await settle(app); };
  return { app, hub, reload, state, rest, wait, told, trials, dashboard, does, name, see, flow: async (on: boolean) => { night({ night: on, at: Date.now() }); await settle(app); }, build: async () => { newBuild(); await settle(app); } };
}

test('the page tells the flows of the hub whether it is a wall tablet: the rest screen on, no phone; and whether Fully is there', async () => {
  const s = servedLaunch();
  await settle(s.app);
  // before the settings are read it may say no rest screen for a moment: only the last word counts
  expect(s.told.at(-1)).toEqual({ rest: true, fully: false, dark: false });
  phone.matches = true;
  for (const listener of phoneListeners) listener();
  await settle(s.app);
  expect(s.told.at(-1)).toEqual({ rest: false, fully: false, dark: false });
  phone.matches = false;
  for (const listener of phoneListeners) listener();
  await settle(s.app);
  wallPanel(s.app).dispatchEvent(new CustomEvent('change', { detail: { wall: { ...ON, on: false } } }));
  await settle(s.app);
  expect(s.told.slice(-2)).toEqual([{ rest: true, fully: false, dark: false }, { rest: false, fully: false, dark: false }]);
  s.app.remove();
  fakeFully();
  const fully = servedLaunch();
  await settle(fully.app);
  expect(fully.told.at(-1)).toEqual({ rest: true, fully: true, dark: false });
});

test('a flow on the hub makes it night, and ends it', async () => {
  const s = servedLaunch();
  await settle(s.app);
  await s.wait(2 * MINUTE);
  await s.flow(true);
  expect([s.rest()!.night, document.documentElement.dataset['mode']]).toEqual([true, 'dark']);
  await s.flow(false);
  expect([s.rest()!.night, document.documentElement.dataset['mode']]).toEqual([false, 'light']);
});

test('the panel knows that there are flow cards', async () => {
  const s = servedLaunch();
  await settle(s.app);
  expect(wallPanel(s.app).served).toBe(true);
});

test('another version of the dashboard: a page that rests loads it, once; one in use waits until it rests', async () => {
  const s = servedLaunch();
  await settle(s.app);
  await s.build();
  expect(s.reload).not.toHaveBeenCalled();
  await s.wait(2 * MINUTE);
  expect([s.reload.mock.calls.length, window.sessionStorage.getItem(REST_KEY)]).toEqual([1, '1']);
  await s.wait(10 * MINUTE);
  expect(s.reload).toHaveBeenCalledTimes(1);
});

const updateBanner = (app: MhApp) => deepAll(app, 'mh-banner').find((el) => (el as HTMLElement & { heading: string }).heading === 'Er is een nieuwe versie');

test('a page that is in use says so, with a button that loads it; not while something is arranged', async () => {
  const s = servedLaunch({ wall: { ...ON, on: false } });
  await settle(s.app);
  expect(updateBanner(s.app)).toBeUndefined();
  await s.build();
  const button = updateBanner(s.app)!.querySelector('mh-button') as HTMLElement;
  expect([button.textContent!.trim(), s.reload.mock.calls.length]).toEqual(['Vernieuwen', 0]);
  deep(s.app, 'mh-rail').dispatchEvent(new CustomEvent('toggle-edit', { bubbles: true, composed: true }));
  await settle(s.app);
  expect(updateBanner(s.app)).toBeUndefined();
  deep(s.app, 'mh-rail').dispatchEvent(new CustomEvent('toggle-edit', { bubbles: true, composed: true }));
  await settle(s.app);
  (updateBanner(s.app)!.querySelector('mh-button') as HTMLElement).click();
  expect(s.reload).toHaveBeenCalledTimes(1);
});

test('what is wrong now comes before what is new', async () => {
  const s = servedLaunch({ wall: { ...ON, on: false } });
  await settle(s.app);
  await s.build();
  s.hub.emit({ type: 'route', route: null });
  await settle(s.app);
  expect([updateBanner(s.app), deepAll(s.app, 'mh-banner').length]).toEqual([undefined, 1]);
  s.hub.emit({ type: 'route', route: 'local' });
  await s.wait(4000);
  expect(updateBanner(s.app)).toBeDefined();
});

test('not at night: in the morning', async () => {
  vi.setSystemTime(at('23:00'));
  const s = servedLaunch();
  await settle(s.app);
  await s.build();
  await s.wait(30_000);
  expect([s.rest()!.night, s.reload.mock.calls.length]).toEqual([true, 0]);
  vi.setSystemTime(at('07:29'));
  await s.wait(2 * MINUTE);
  expect([s.rest()!.night, s.reload.mock.calls.length]).toEqual([false, 1]);
});

test('not while the hub does not answer, and not while something is not on it yet', async () => {
  const s = servedLaunch();
  await settle(s.app);
  await s.build();
  s.hub.emit({ type: 'route', route: null });
  s.state.settled = false;
  await s.wait(3 * MINUTE);
  expect([s.rest() !== null, s.reload.mock.calls.length]).toEqual([true, 0]);
  s.hub.emit({ type: 'route', route: 'local' });
  await s.wait(MINUTE);
  expect(s.reload).not.toHaveBeenCalled();
  s.state.settled = true;
  await s.wait(MINUTE);
  expect(s.reload).toHaveBeenCalledTimes(1);
});

test('not while somebody has a look, nor while a finger wakes it', async () => {
  const s = servedLaunch();
  await settle(s.app);
  wallPanel(s.app).dispatchEvent(new CustomEvent('preview', { detail: { look: 'day' } }));
  await settle(s.app);
  await s.build();
  await s.wait(MINUTE);
  expect(s.reload).not.toHaveBeenCalled();
  s.app.remove();
  const other = servedLaunch();
  await settle(other.app);
  await other.wait(2 * MINUTE);
  send('touchstart', other.rest()!, { touches: [{}] });
  await other.build();
  expect(other.reload).not.toHaveBeenCalled();
});

test('a device that is no wall tablet never loads itself anew', async () => {
  const s = servedLaunch({ wall: defaultWall() });
  await settle(s.app);
  await s.build();
  await s.wait(60 * MINUTE);
  expect(s.reload).not.toHaveBeenCalled();
});

test('after that it rests at once, before anything was read of the hub', async () => {
  window.sessionStorage.setItem(REST_KEY, '1');
  const hub = fakeHub();
  hub.connect.mockReturnValue(new Promise(() => {}));
  const s = servedLaunch({ peek: true, hub });
  await s.app.updateComplete;
  expect([s.rest()?.shadowRoot!.querySelector('.clock')?.textContent, window.sessionStorage.getItem(REST_KEY)]).toEqual(['12:00', null]);
  await settle(s.app);
  expect([s.app.state.phase, s.rest()!.away, s.rest()!.hero]).toEqual(['connecting', false, null]);
});

test('and shows what there is as soon as it was read', async () => {
  window.sessionStorage.setItem(REST_KEY, '1');
  const s = servedLaunch({ peek: true });
  await settle(s.app);
  expect([s.app.state.phase, s.rest()!.hero?.kind]).toEqual(['dashboard', 'battery']);
});

test('not when it is no wall tablet, or not paired any more', async () => {
  window.sessionStorage.setItem(REST_KEY, '1');
  const off = servedLaunch({ peek: true, wall: defaultWall() });
  await settle(off.app);
  expect(off.rest()).toBeNull();
  window.sessionStorage.setItem(REST_KEY, '1');
  const alone = servedLaunch({ peek: true, paired: false });
  await settle(alone.app);
  expect([alone.app.state.phase, alone.rest()]).toEqual(['connect', null]);
});

test('a tablet that starts in the night is dark before anything was read of the hub', async () => {
  vi.setSystemTime(at('23:30'));
  const hub = fakeHub();
  hub.connect.mockReturnValue(new Promise(() => {}));
  const s = servedLaunch({ peek: true, hub });
  await s.app.updateComplete;
  expect([document.documentElement.dataset['mode'], surface()]).toEqual(['dark', colorTokens('#3b6939', 'dark', 0)['--c-surface']]);
  await s.wait(30_000);
  expect(s.rest()!.night).toBe(true);
});

test('a browser that keeps nothing between two pages does not stop it', async () => {
  const broken = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
  const reading = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
  const s = servedLaunch();
  await settle(s.app);
  await s.wait(2 * MINUTE);
  await s.build();
  expect(s.reload).toHaveBeenCalledTimes(1);
  broken.mockRestore();
  reading.mockRestore();
});

// ----- found by the review -----

test('a menu that was left open closes', async () => {
  const s = await launch();
  const menus = () => deepAll(s.app, 'mh-section-menu').filter((menu) => (menu as unknown as { open: boolean }).open).length;
  (deepAll(s.app, 'mh-section-menu')[0] as unknown as { toggle(open: boolean): void }).toggle(true);
  await settle(s.app);
  expect(menus()).toBe(1);
  await s.wait(2 * MINUTE);
  expect([s.rest() !== null, menus()]).toEqual([true, 0]);
  send('click', s.rest()!);
  await s.wait(300);
  expect(menus()).toBe(0);
});

test('while somebody arranges there is nothing to look at', async () => {
  const s = await launch({ layout: two() });
  s.dashboard().dispatchEvent(new CustomEvent('toggle-edit'));
  await settle(s.app);
  await s.go('settings');
  s.app.shadowRoot!.querySelector('mh-settings-panel')!.dispatchEvent(new CustomEvent('open-wall'));
  await settle(s.app);
  expect(wallPanel(s.app).canPreview).toBe(false);
  s.dashboard().dispatchEvent(new CustomEvent('done'));
  await settle(s.app);
  expect(wallPanel(s.app).canPreview).toBe(true);
});

test('a look that ends because the window became narrow does not leave a panel behind', async () => {
  const s = await launch();
  wallPanel(s.app).dispatchEvent(new CustomEvent('preview', { detail: { look: 'day' } }));
  await settle(s.app);
  phone.matches = true;
  for (const listener of [...phoneListeners]) listener();
  await settle(s.app);
  expect([s.rest(), s.app.panel]).toEqual([null, 'none']);
  phone.matches = false;
  for (const listener of [...phoneListeners]) listener();
  await settle(s.app);
  expect(wallPanel(s.app).open).toBe(false);
});

test('a look that was left alone becomes the rest screen: touched, the dashboard is there and not the panel', async () => {
  const s = await launch();
  await s.go('settings');
  s.app.shadowRoot!.querySelector('mh-settings-panel')!.dispatchEvent(new CustomEvent('open-wall'));
  await settle(s.app);
  wallPanel(s.app).dispatchEvent(new CustomEvent('preview', { detail: { look: 'night' } }));
  await s.wait(2 * MINUTE);
  expect(s.rest()!.night).toBe(false);
  send('click', s.rest()!);
  await s.wait(300);
  expect([s.rest(), s.app.panel]).toEqual([null, 'none']);
});

// ----- the screen, with Fully Kiosk -----

function fakeFully(brightness = 200) {
  const calls: string[] = [];
  const fully = {
    getScreenBrightness: () => brightness,
    setScreenBrightness: (level: number) => { calls.push(`level ${level}`); },
  };
  vi.stubGlobal('fully', fully);
  return calls;
}

test('with Fully Kiosk the rest screen dims the screen, and the touch that wakes gives its brightness back', async () => {
  const calls = fakeFully();
  const s = await launch({ wall: { ...ON, screen: { ...ON.screen, rest: 25, night: 'dim' } } });
  expect(calls).toEqual([]);
  await s.wait(2 * MINUTE);
  expect(calls).toEqual(['level 64']);
  touchOnce();
  await s.wait(1000);
  expect([s.rest(), calls]).toEqual([null, ['level 64', 'level 200']]);
});

test('with Fully Kiosk the night is nearly off, a touch then is as bright as the rest screen, and the day gives the brightness back', async () => {
  vi.setSystemTime(at('22:00'));
  const calls = fakeFully();
  const s = await launch({ wall: { ...ON, screen: { ...ON.screen, rest: 25, night: 'dim' } } });
  await s.wait(2 * MINUTE);
  expect(calls).toEqual(['level 64']);
  await s.wait(30 * MINUTE);
  expect(calls).toEqual(['level 64', 'level 1']);
  touchOnce();
  await s.wait(1000);
  expect([s.rest(), calls.at(-1)]).toEqual([null, 'level 64']);
  await s.wait(MINUTE);
  expect(calls.at(-1)).toBe('level 1');
  vi.setSystemTime(at('07:29'));
  await s.wait(2 * MINUTE);
  expect(calls.at(-1)).toBe('level 64');
});

test('with Fully Kiosk an alarm of a limit at night keeps the rest screen lit, as an alarm of a device does', async () => {
  vi.setSystemTime(at('22:00'));
  const calls = fakeFully();
  const cold = sensorTile('t-cold', 'device-13', 'measure_temperature', { limits: { measure_temperature: { alarm: { below: 1000 } } } });
  const layout = hubLayout([overview([ownSection('own:a', [cold])])]);
  const s = await launch({ layout, wall: { ...ON, screen: { ...ON.screen, rest: 25, night: 'dim' } } });
  await s.wait(2 * MINUTE);
  await s.wait(30 * MINUTE);
  expect(s.rest()!.night).toBe(true);
  expect(calls.at(-1)).toBe('level 64');
});

test('with Fully Kiosk but nothing chosen, the screen is left alone', async () => {
  const calls = fakeFully();
  const s = await launch();
  await s.wait(2 * MINUTE);
  expect([s.rest() !== null, calls]).toEqual([true, []]);
});

test('without Fully Kiosk nothing of the screen is touched, and the panel tells how it could be', async () => {
  const s = await launch();
  await s.wait(2 * MINUTE);
  expect(s.rest()).not.toBeNull();
  expect((s.app.shadowRoot!.querySelector('mh-wall-panel') as HTMLElement & { fully: boolean }).fully).toBe(false);
});

test('with Fully Kiosk, arranging or a window as narrow as a phone at night is not dimmed: there is no rest screen there', async () => {
  vi.setSystemTime(at('23:00'));
  const calls = fakeFully();
  const s = await launch({ layout: two(), wall: { ...ON, screen: { ...ON.screen, rest: 25, night: 'dim' } } });
  // used at night on the wall: as bright as its rest screen
  expect(calls).toEqual(['level 64']);
  s.dashboard().dispatchEvent(new CustomEvent('toggle-edit'));
  await settle(s.app);
  expect(calls).toEqual(['level 64', 'level 200']);
  s.dashboard().dispatchEvent(new CustomEvent('done'));
  await settle(s.app);
  expect(calls).toEqual(['level 64', 'level 200', 'level 64']);
  // as narrow as a phone: as it was
  phone.matches = true;
  for (const listener of [...phoneListeners]) listener();
  await settle(s.app);
  expect(calls).toEqual(['level 64', 'level 200', 'level 64', 'level 200']);
});

// ----- the screen off at night -----

/** Off chosen, and tried on this tablet with success. */
const OFF: WallSettings = { ...ON, screen: { ...ON.screen, rest: 25, night: 'dim', off: true, offTried: { at: 1, ok: true } } };

/** Fully Kiosk that can switch the screen too; what was bound runs in the page when it happens, as Fully does. */
function switchingFully(brightness = 200) {
  const calls: string[] = [];
  const bound = new Map<string, string>();
  const screen = { on: true };
  /** What was kept of a trial on this device when the screen went off. */
  const kept: (string | null)[] = [];
  const fire = (event: string): void => { const code = bound.get(event); if (code !== undefined) new Function('window', code)(window); };
  vi.stubGlobal('fully', {
    getScreenBrightness: () => brightness,
    setScreenBrightness: (level: number) => { calls.push(`level ${level}`); },
    getScreenOn: () => { calls.push('ask'); return screen.on; },
    turnScreenOff: (keepAlive: boolean) => { calls.push(`off ${keepAlive}`); kept.push(window.localStorage.getItem(TRIED_KEY)); screen.on = false; },
    turnScreenOn: () => { calls.push('on'); screen.on = true; fire('screenOn'); },
    bind: (event: string, code: string) => { calls.push(`bind ${event}`); bound.set(event, code); },
  });
  /** What switched, without the brightness and the bindings. */
  const switched = () => calls.filter((call) => call === 'on' || call.startsWith('off '));
  return { calls, screen, switched, kept, press: () => { screen.on = true; fire('screenOn'); } };
}

test('with Off the screen goes off on the night image, and comes on for a flow and in the morning', async () => {
  vi.setSystemTime(at('23:00'));
  const f = switchingFully();
  const s = servedLaunch({ wall: OFF });
  await settle(s.app);
  // used at night: on, as bright as its rest screen
  expect([f.calls, f.screen.on]).toEqual([['level 64'], true]);
  await s.wait(30_000);
  expect([s.rest()!.night, f.calls.slice(1)]).toEqual([true, ['level 1', 'bind screenOn', 'off true']]);
  // it tells the hub, and listens on out of sight
  expect(s.told.at(-1)).toEqual({ rest: true, fully: true, dark: true });
  // a flow wakes it: first the brightness, then on
  expect(await s.does({ do: 'wake' })).toBe(true);
  expect([s.rest(), f.calls.slice(4), s.told.at(-1)]).toEqual([null, ['level 64', 'on'], { rest: true, fully: true, dark: false }]);
  await s.wait(30_000);
  expect([s.rest()!.night, f.switched()]).toEqual([true, ['off true', 'on', 'off true']]);
  // the morning: on, as bright as the rest screen of the day
  vi.setSystemTime(at('07:29'));
  await s.wait(2 * MINUTE);
  expect([s.rest()!.night, f.calls.slice(-2)]).toEqual([false, ['level 64', 'on']]);
});

test('a message at night lights the screen a minute at the most, and stays', async () => {
  vi.setSystemTime(at('23:00'));
  const f = switchingFully();
  const s = servedLaunch({ wall: OFF });
  await settle(s.app);
  await s.wait(30_000);
  expect(await s.does({ do: 'message', text: 'De deur', for: 'ok' })).toBe(true);
  expect([s.rest()!.message?.text, f.switched()]).toEqual(['De deur', ['off true', 'on']]);
  await s.wait(59_000);
  expect(f.switched()).toEqual(['off true', 'on']);
  await s.wait(1000);
  expect([s.rest()!.message?.text, f.switched()]).toEqual(['De deur', ['off true', 'on', 'off true']]);
  // one that goes sooner lights it as long as it stands
  await s.does({ do: 'message', text: 'De was', for: 10 });
  await s.wait(10_000);
  expect([s.rest()!.message, f.switched().length]).toEqual([null, 5]);
});

test('OK on a message at night is a touch: the night image stays half a minute, then the screen goes off', async () => {
  vi.setSystemTime(at('23:00'));
  const f = switchingFully();
  const s = servedLaunch({ wall: OFF });
  await settle(s.app);
  await s.wait(30_000);
  await s.does({ do: 'message', text: 'De deur', for: 'ok' });
  s.rest()!.dispatchEvent(new CustomEvent('message-ok', { bubbles: true, composed: true }));
  await s.wait(29_000);
  expect([s.rest()!.message, f.switched()]).toEqual([null, ['off true', 'on']]);
  await s.wait(1000);
  expect(f.switched()).toEqual(['off true', 'on', 'off true']);
});

test('the power button at night shows the night image for half a minute; its own switching on is no touch', async () => {
  vi.setSystemTime(at('23:00'));
  const f = switchingFully();
  const s = servedLaunch({ wall: OFF });
  await settle(s.app);
  await s.wait(30_000);
  f.press();
  await settle(s.app);
  expect([s.rest()!.night, f.switched()]).toEqual([true, ['off true']]);
  await s.wait(29_000);
  expect(f.switched()).toEqual(['off true']);
  await s.wait(1000);
  expect([s.rest()!.night, f.switched()]).toEqual([true, ['off true', 'off true']]);
});

test('an alarm at night switches it on as long as it is there, as bright as the rest screen of the day', async () => {
  vi.setSystemTime(at('23:00'));
  const f = switchingFully();
  const cold = sensorTile('t-cold', 'device-13', 'measure_temperature', { limits: { measure_temperature: { alarm: { below: 1000 } } } });
  const s = servedLaunch({ layout: hubLayout([overview([ownSection('own:a', [cold])])]), wall: OFF });
  await settle(s.app);
  await s.wait(30_000);
  expect([s.rest()!.night, f.switched(), f.calls.at(-1)]).toEqual([true, [], 'level 64']);
  s.hub.emit({ type: 'capability', deviceId: 'device-13', capabilityId: 'measure_temperature', value: 2000, at: null });
  // an alarm of a limit stays a minute after it is over
  await s.wait(59_000);
  expect(f.switched()).toEqual([]);
  await s.wait(2000);
  expect([f.switched(), f.calls.slice(-3)]).toEqual([['off true'], ['level 1', 'bind screenOn', 'off true']]);
  s.hub.emit({ type: 'capability', deviceId: 'device-13', capabilityId: 'measure_temperature', value: 3, at: null });
  await s.wait(1000);
  expect(f.calls.slice(-2)).toEqual(['level 64', 'on']);
});

test('never off while somebody has a look at the night, arranges, or in a window as narrow as a phone', async () => {
  vi.setSystemTime(at('23:00'));
  const f = switchingFully();
  const s = servedLaunch({ layout: two(), wall: OFF });
  await settle(s.app);
  s.app.panel = 'wall';
  await settle(s.app);
  wallPanel(s.app).dispatchEvent(new CustomEvent('preview', { detail: { look: 'night' } }));
  await s.wait(1000);
  expect([s.rest()!.night, f.switched()]).toEqual([true, []]);
  touchOnce();
  await s.wait(1000);
  s.app.panel = 'none';
  s.dashboard().dispatchEvent(new CustomEvent('toggle-edit'));
  await s.wait(3 * MINUTE);
  expect([s.app.state.editing, s.rest(), f.switched()]).toEqual([true, null, []]);
  // done arranging in a window as narrow as a phone
  phone.matches = true;
  for (const listener of [...phoneListeners]) listener();
  await settle(s.app);
  s.dashboard().dispatchEvent(new CustomEvent('done'));
  await s.wait(3 * MINUTE);
  expect([s.rest(), f.switched()]).toEqual([null, []]);
});

test('without Off, on a page with its own key, or without a trial that worked: nothing new is asked of Fully', async () => {
  vi.setSystemTime(at('23:00'));
  for (const wall of [{ ...OFF, screen: { ...OFF.screen, off: false } }, { ...OFF, screen: { ...OFF.screen, offTried: { at: 1, ok: false } } }]) {
    const f = switchingFully();
    const s = servedLaunch({ wall });
    await settle(s.app);
    await s.wait(2 * MINUTE);
    expect([s.rest()!.night, f.calls.every((call) => call.startsWith('level '))]).toEqual([true, true]);
    s.app.remove();
  }
  const f = switchingFully();
  const s = await launch({ wall: OFF });
  await s.wait(2 * MINUTE);
  expect([s.rest()!.night, f.calls.every((call) => call.startsWith('level '))]).toEqual([true, true]);
});

test('a page that starts in the night with Off and the screen off begins with the night image, and leaves it off', async () => {
  vi.setSystemTime(at('23:30'));
  const f = switchingFully();
  f.screen.on = false;
  const s = servedLaunch({ wall: OFF, peek: true });
  await settle(s.app);
  expect([s.rest()?.night, f.screen.on, f.switched()]).toEqual([true, false, ['off true']]);
  // it is taken as its own: a flow switches it on
  await s.does({ do: 'wake' });
  expect([f.screen.on, f.switched()]).toEqual([true, ['off true', 'on']]);
});

// ----- the trial -----

/** Off chosen, not tried yet. */
const UNTRIED: WallSettings = { ...ON, screen: { ...ON.screen, rest: 25, night: 'dim', off: true } };

async function trying(options: Parameters<typeof servedLaunch>[0] = {}) {
  const f = switchingFully();
  const s = servedLaunch({ wall: UNTRIED, ...options });
  await settle(s.app);
  s.app.panel = 'wall';
  await settle(s.app);
  const begun = Date.now();
  wallPanel(s.app).dispatchEvent(new CustomEvent('try-off'));
  await settle(s.app);
  const tried = () => s.app.state.wall.screen.offTried;
  const keptNow = () => JSON.parse(window.localStorage.getItem(TRIED_KEY) ?? 'null') as unknown;
  return { ...s, f, begun, tried, keptNow };
}

test('a trial: the mark is kept before the screen goes off, the app wakes it after ninety seconds, and then Off works', async () => {
  const s = await trying();
  expect([s.f.switched(), s.trials.asked, s.told.at(-1)]).toEqual([['off true'], [90], { rest: true, fully: true, dark: true }]);
  expect(s.f.kept.map((text) => JSON.parse(text!) as unknown)).toEqual([{ at: s.begun, ok: false }]);
  expect(s.tried()).toEqual({ at: s.begun, ok: false });
  await s.wait(90_000);
  // nothing comes in between, not the rest screen either
  expect([s.f.switched(), s.rest(), s.app.panel]).toEqual([['off true'], null, 'wall']);
  expect(await s.does({ do: 'wake', try: true })).toBe(true);
  // on at once; it counts once the screen is seen to be on a moment later
  expect([s.f.switched(), s.tried(), s.app.panel]).toEqual([['off true', 'on'], { at: s.begun, ok: false }, 'wall']);
  await s.wait(5000);
  expect([s.tried(), s.keptNow(), s.app.panel]).toEqual([{ at: s.begun, ok: true }, { at: s.begun, ok: true }, 'wall']);
});

test('after a trial the rest screen waits its whole time again, so that how it went can be read', async () => {
  const s = await trying({ wall: { ...UNTRIED, after: 1 } });
  await s.wait(90_000);
  expect(await s.does({ do: 'wake', try: true })).toBe(true);
  // not while the screen is looked at either
  await s.wait(5000);
  expect([s.tried()?.ok, s.rest(), s.app.panel]).toEqual([true, null, 'wall']);
  // the silence starts anew once it is over
  await s.wait(MINUTE - 1000);
  expect([s.rest(), s.app.panel]).toEqual([null, 'wall']);
  await s.wait(2000);
  expect(s.rest()).not.toBeNull();
});

test('a flow’s wake during a trial wakes and breaks it off; the wake of that trial, when it comes, does nothing', async () => {
  const s = await trying();
  await s.wait(30_000);
  expect(await s.does({ do: 'wake' })).toBe(true);
  expect([s.f.switched(), s.tried()]).toEqual([['off true', 'on'], null]);
  s.app.panel = 'none';
  await settle(s.app);
  await s.wait(2 * MINUTE);
  expect(s.rest()).not.toBeNull();
  // the wake the app on the hub still sends at the time of the trial
  expect(await s.does({ do: 'wake', try: true })).toBe(true);
  expect([s.rest() === null, s.tried(), s.f.switched()]).toEqual([false, null, ['off true', 'on']]);
});

test('an alarm during a trial switches the screen on and breaks the trial off', async () => {
  const hot = sensorTile('t-hot', 'device-13', 'measure_temperature', { limits: { measure_temperature: { alarm: { above: 1000 } } } });
  const s = await trying({ layout: hubLayout([overview([ownSection('own:a', [hot])])]) });
  expect(s.f.switched()).toEqual(['off true']);
  s.hub.emit({ type: 'capability', deviceId: 'device-13', capabilityId: 'measure_temperature', value: 2000, at: null });
  await s.wait(1000);
  expect([s.f.switched(), s.tried()]).toEqual([['off true', 'on'], null]);
});

test('Fully that will not switch the screen off: the trial did not work, at once', async () => {
  const f = switchingFully();
  (window as unknown as { fully: { turnScreenOff(): void } }).fully.turnScreenOff = () => { throw new Error('refused'); };
  const s = servedLaunch({ wall: UNTRIED });
  await settle(s.app);
  s.app.panel = 'wall';
  await settle(s.app);
  wallPanel(s.app).dispatchEvent(new CustomEvent('try-off'));
  await s.wait(1000);
  expect([s.app.state.wall.screen.offTried?.ok, wallPanel(s.app).trying, f.switched()]).toEqual([false, false, []]);
  await s.wait(90_000);
  expect(await s.does({ do: 'wake', try: true })).toBe(true);
  expect(s.app.state.wall.screen.offTried?.ok).toBe(false);
});

test('a trial without the wake of the app: the page switches the screen on itself, and Off did not work', async () => {
  const s = await trying();
  await s.wait(101_000);
  expect(s.f.switched()).toEqual(['off true']);
  await s.wait(1000);
  expect([s.f.switched(), s.tried(), s.keptNow()]).toEqual([['off true', 'on'], { at: s.begun, ok: false }, { at: s.begun, ok: false }]);
});

test('the power button during a trial: it did not work, and the screen is left on', async () => {
  const s = await trying();
  await s.wait(40_000);
  s.f.press();
  await settle(s.app);
  expect([s.f.switched(), s.tried(), s.f.screen.on]).toEqual([['off true'], { at: s.begun, ok: false }, true]);
  await s.wait(MINUTE);
  expect(s.f.switched()).toEqual(['off true']);
});

test('a flow or a touch during a trial breaks it off: it counts for nothing, and what came of the flow is done', async () => {
  const before = { at: 5, ok: true };
  const s = await trying({ wall: { ...UNTRIED, screen: { ...UNTRIED.screen, offTried: before } } });
  expect(await s.does({ do: 'message', text: 'De deur', for: 30 })).toBe(true);
  expect([s.f.switched(), s.tried(), s.keptNow(), s.app.wallMessage?.text]).toEqual([['off true', 'on'], before, before, 'De deur']);
  wallPanel(s.app).dispatchEvent(new CustomEvent('try-off'));
  await settle(s.app);
  touchOnce();
  await settle(s.app);
  expect([s.f.switched(), s.tried()]).toEqual([['off true', 'on', 'off true', 'on'], before]);
});

test('the app that does not take the trial: over at once, and Off did not work', async () => {
  const f = switchingFully();
  const s = servedLaunch({ wall: UNTRIED });
  s.trials.taken = false;
  await settle(s.app);
  s.app.panel = 'wall';
  await settle(s.app);
  wallPanel(s.app).dispatchEvent(new CustomEvent('try-off'));
  await settle(s.app);
  expect([f.switched(), s.app.state.wall.screen.offTried?.ok]).toEqual([['off true', 'on'], false]);
});

test('a page that starts and finds a trial that did not end on this device says that Off did not work', async () => {
  const mark = { at: Date.now() - 30_000, ok: false };
  window.localStorage.setItem(TRIED_KEY, JSON.stringify(mark));
  switchingFully();
  const s = servedLaunch({ wall: { ...UNTRIED, screen: { ...UNTRIED.screen, offTried: { at: 5, ok: true } } }, peek: true });
  await settle(s.app);
  expect(s.app.state.wall.screen.offTried).toEqual(mark);
  // what is kept that is not newer changes nothing
  document.body.replaceChildren();
  window.localStorage.setItem(TRIED_KEY, JSON.stringify({ at: 4, ok: false }));
  const older = servedLaunch({ wall: { ...UNTRIED, screen: { ...UNTRIED.screen, offTried: { at: 5, ok: true } } }, peek: true });
  await settle(older.app);
  expect(older.app.state.wall.screen.offTried).toEqual({ at: 5, ok: true });
});

test('no trial where the screen cannot be switched off: on a page with its own key, or with Fully that cannot', async () => {
  const f = switchingFully();
  const s = await launch({ wall: UNTRIED });
  s.app.panel = 'wall';
  await settle(s.app);
  wallPanel(s.app).dispatchEvent(new CustomEvent('try-off'));
  await s.wait(2 * MINUTE);
  expect([f.switched(), s.app.state.wall.screen.offTried]).toEqual([[], null]);
  s.app.remove();
  const calls = fakeFully();
  const plain = servedLaunch({ wall: UNTRIED });
  await settle(plain.app);
  plain.app.panel = 'wall';
  await settle(plain.app);
  wallPanel(plain.app).dispatchEvent(new CustomEvent('try-off'));
  await settle(plain.app);
  expect([plain.trials.asked, plain.app.state.wall.screen.offTried, calls.every((call) => call.startsWith('level '))]).toEqual([[], null, true]);
});

test('the panel knows whether Off can be there, whether a trial is under way, and what the tablet is called in the flows', async () => {
  const s = await trying();
  const panel = wallPanel(s.app);
  expect([panel.canOff, panel.trying, panel.tabletName]).toEqual([true, true, null]);
  await s.name('Tablet in de hal');
  await s.wait(90_000);
  await s.does({ do: 'wake', try: true });
  // busy until the screen was seen to be on again
  expect(panel.trying).toBe(true);
  await s.wait(5000);
  expect([panel.canOff, panel.trying, panel.tabletName]).toEqual([true, false, 'Tablet in de hal']);
  s.app.remove();
  fakeFully();
  const plain = servedLaunch({ wall: UNTRIED });
  await settle(plain.app);
  await plain.name('Tablet in de hal');
  expect([wallPanel(plain.app).canOff, wallPanel(plain.app).tabletName]).toEqual([false, 'Tablet in de hal']);
  plain.app.remove();
  switchingFully();
  const own = await launch({ wall: UNTRIED });
  expect([wallPanel(own.app).canOff, wallPanel(own.app).tabletName]).toEqual([false, null]);
});

// ----- kiosk mode -----

const confirm = (app: MhApp) => app.shadowRoot!.querySelector('mh-dialog.confirm') as HTMLElement & { open: boolean; heading: string };
const snackbar = (app: MhApp): string => app.shadowRoot!.querySelector('mh-snackbar')?.shadowRoot?.textContent ?? '';
const answer = async (app: MhApp, label: string) => {
  [...confirm(app).querySelectorAll<HTMLElement>('mh-button')].find((b) => b.textContent!.trim() === label)!.click();
  await settle(app);
};

test('kiosk mode: a short tap on the lock says how; held, it asks, and switched off everything is back', async () => {
  const KIOSK: WallSettings = { ...ON, kiosk: true };
  const s = await launch({ wall: KIOSK });
  const rail = () => deep(s.app, 'mh-rail') as HTMLElement & { kiosk: boolean };
  expect(rail().kiosk).toBe(true);
  const lock = () => deep(rail(), 'mh-kiosk-lock');
  lock().dispatchEvent(new CustomEvent('kiosk-hint', { bubbles: true, composed: true }));
  await settle(s.app);
  expect(snackbar(s.app)).toContain('Houd het slotje vijf seconden vast om de kioskstand uit te zetten.');
  expect(confirm(s.app)?.open ?? false).toBe(false);
  lock().dispatchEvent(new CustomEvent('kiosk-held', { bubbles: true, composed: true }));
  await settle(s.app);
  expect([confirm(s.app).open, confirm(s.app).heading]).toEqual([true, 'Kioskstand uitzetten?']);
  expect(confirm(s.app).textContent).toContain('Bewerken, Thema en Instellingen komen terug op deze tablet. Zet hem weer aan bij Instellingen → Wandtablet.');
  await answer(s.app, 'Annuleren');
  expect([confirm(s.app).open, s.configStore.stored().wall.kiosk, rail().kiosk]).toEqual([false, true, true]);
  lock().dispatchEvent(new CustomEvent('kiosk-held', { bubbles: true, composed: true }));
  await settle(s.app);
  await answer(s.app, 'Uitzetten');
  // the rest of what this tablet does stays as it was
  expect([confirm(s.app).open, s.configStore.stored().wall, rail().kiosk]).toEqual([false, ON, false]);
});

test('kiosk mode: the theme and the settings do not open by any way; one that is open closes when another tab switches it on', async () => {
  const s = await launch({ wall: { ...ON, kiosk: true } });
  await s.go('settings');
  await s.go('theme');
  expect(s.app.panel).toBe('none');
  document.body.replaceChildren();
  const other = await launch({ wall: ON });
  await other.go('settings');
  expect(other.app.panel).toBe('settings');
  other.configStore.stored().wall = { ...ON, kiosk: true };
  await other.outside();
  expect(other.app.panel).toBe('none');
});

test('a flow wakes the wall tablet as a touch does: the rest screen goes, and the time of silence starts anew', async () => {
  const s = servedLaunch();
  await settle(s.app);
  await s.wait(2 * MINUTE);
  expect(s.rest()).not.toBeNull();
  expect(await s.does({ do: 'wake' })).toBe(true);
  expect(s.rest()).toBeNull();
  // the rest screen comes after two minutes; a wake in between starts them anew
  await s.wait(MINUTE + 50 * 1000);
  expect(s.rest()).toBeNull();
  expect(await s.does({ do: 'wake' })).toBe(true);
  await s.wait(30 * 1000);
  expect(s.rest()).toBeNull();
  await s.wait(2 * MINUTE);
  expect(s.rest()).not.toBeNull();
});

test('a flow shows a dashboard: at the top, without windows, without the rest screen; one that is not there is refused', async () => {
  const s = servedLaunch({ layout: two() });
  await settle(s.app);
  const id = Object.keys((await s.hub.connect()).devices)[0]!;
  (s.dashboard() as unknown as { ctx: { actions: { openDevice(id: string): void } } }).ctx.actions.openDevice(id);
  await settle(s.app);
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  expect(await s.does({ do: 'show', board: 'd-1' })).toBe(true);
  expect([s.dashboard().boardName, s.app.state.openDeviceId, scroll.mock.calls.length > 0]).toEqual(['Buiten', null, true]);
  scroll.mockRestore();
  await s.wait(2 * MINUTE);
  expect(s.rest()).not.toBeNull();
  const room = (await s.hub.connect()).devices[id]!.zoneId!;
  expect(await s.does({ do: 'show', board: roomBoardId(room) })).toBe(true);
  expect([s.rest(), s.app.state.boardId]).toEqual([null, roomBoardId(room)]);
  for (const board of ['nowhere', roomBoardId('nowhere')]) expect(await s.does({ do: 'show', board })).toBe(false);
  expect(s.app.state.boardId).toBe(roomBoardId(room));
});

test('a question about something dangerous goes the way of Cancel, never of the answer', async () => {
  const s = servedLaunch({ layout: two() });
  await settle(s.app);
  for (const action of [{ do: 'wake' }, { do: 'show', board: 'd-1' }] as const) {
    const run = vi.fn();
    (s.app as unknown as { ask(question: { heading: string; text: string; ok: string; run(): void }): void }).ask({ heading: 'Voordeur ontgrendelen?', text: '', ok: 'Ontgrendelen', run });
    await settle(s.app);
    expect(confirm(s.app).open).toBe(true);
    expect(await s.does(action)).toBe(true);
    expect([confirm(s.app).open, run.mock.calls.length]).toEqual([false, 0]);
  }
});

test('a tablet that is being arranged does not jump to another dashboard', async () => {
  const s = servedLaunch({ layout: two() });
  await settle(s.app);
  s.dashboard().dispatchEvent(new CustomEvent('toggle-edit'));
  await settle(s.app);
  expect(s.app.state.editing).toBe(true);
  // it came: the tablet chose to stay
  expect(await s.does({ do: 'show', board: 'd-1' })).toBe(true);
  expect([s.app.state.editing, s.app.state.boardId]).toEqual([true, 'overview']);
});

const messageCard = (app: MhApp) => app.shadowRoot!.querySelector('mh-wall-message') as (HTMLElement & { look: string; message: unknown }) | null;
/** What a message over the dashboard says; null when none stands there. */
const messageOver = (app: MhApp): string | null => messageCard(app)?.shadowRoot?.querySelector('.card .text')?.textContent ?? null;
/** What has the focus, through every shadow root. */
const deepFocus = (): Element | null => {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
};

test('a flow shows a message over the dashboard: the focus stays where it is, and it goes when its time is over', async () => {
  const s = servedLaunch();
  await settle(s.app);
  expect(messageOver(s.app)).toBeNull();
  const lamp = lampFace(s.app) as HTMLElement;
  lamp.focus();
  const focus = deepFocus();
  expect(await s.does({ do: 'message', text: 'De wasmachine is klaar.', for: 30 })).toBe(true);
  expect([messageOver(s.app), messageCard(s.app)!.look, deepFocus() === focus]).toEqual(['De wasmachine is klaar.', 'over', true]);
  // it wakes nothing and closes nothing
  expect([s.rest(), s.app.state.boardId]).toEqual([null, 'overview']);
  await s.wait(29_000);
  expect(messageOver(s.app)).toBe('De wasmachine is klaar.');
  await s.wait(1000);
  expect(messageOver(s.app)).toBeNull();
});

test('a new message takes the place of the one before; the same again stays longer; OK closes it', async () => {
  const s = servedLaunch();
  await settle(s.app);
  await s.does({ do: 'message', text: 'De deur', for: 10 });
  await s.wait(5000);
  await s.does({ do: 'message', text: 'De deur', for: 30 });
  await s.wait(20_000);
  expect(messageOver(s.app)).toBe('De deur');
  await s.does({ do: 'message', text: 'De was', for: 'ok' });
  expect(messageOver(s.app)).toBe('De was');
  await s.wait(MINUTE);
  expect(messageOver(s.app)).toBe('De was');
  const ok = messageCard(s.app)!.shadowRoot!.querySelector<HTMLElement>('mh-button')!;
  ok.focus();
  ok.click();
  await settle(s.app);
  expect(messageOver(s.app)).toBeNull();
  // the focus was on OK: it goes to the dashboard, not to nowhere
  expect(deepFocus()).not.toBe(document.body);
});

test('a message never stands above a question about something dangerous, and leaves it be', async () => {
  const s = servedLaunch({ layout: two() });
  await settle(s.app);
  const run = vi.fn();
  (s.app as unknown as { ask(question: { heading: string; text: string; ok: string; run(): void }): void }).ask({ heading: 'Voordeur ontgrendelen?', text: '', ok: 'Ontgrendelen', run });
  await settle(s.app);
  expect(await s.does({ do: 'message', text: 'De deur', for: 30 })).toBe(true);
  expect([confirm(s.app).open, run.mock.calls.length, messageOver(s.app)]).toEqual([true, 0, 'De deur']);
  const layer = (name: string) => Number(document.documentElement.style.getPropertyValue(`--layer-${name}`));
  expect(layer('wall-message')).toBeGreaterThan(layer('sheet'));
  expect(layer('wall-message')).toBeLessThan(layer('dialog-scrim'));
});

test('a tablet that is being arranged gets the message too', async () => {
  const s = servedLaunch({ layout: two() });
  await settle(s.app);
  s.dashboard().dispatchEvent(new CustomEvent('toggle-edit'));
  await settle(s.app);
  expect(await s.does({ do: 'message', text: 'De deur', for: 30 })).toBe(true);
  expect([s.app.state.editing, messageOver(s.app)]).toEqual([true, 'De deur']);
});

/** The message on the rest screen; null when none stands there. */
const restMessage = (s: { rest(): MhRestScreen | null }) => {
  const card = s.rest()?.shadowRoot?.querySelector('mh-wall-message') as (HTMLElement & { look: string; message: unknown }) | null ?? null;
  return card?.message ? card : null;
};
/** What reads a message out on the rest screen, with or without one. */
const restRegion = (s: { rest(): MhRestScreen | null }) => s.rest()?.shadowRoot?.querySelector('mh-wall-message')?.shadowRoot?.querySelector('[role="status"]') ?? null;

test('a message that comes while the rest screen is there is read out: what reads it out was there before it came', async () => {
  const s = servedLaunch();
  await settle(s.app);
  await s.wait(2 * MINUTE);
  const region = restRegion(s);
  expect([s.rest() !== null, region?.isConnected, region?.textContent?.trim()]).toEqual([true, true, '']);
  expect(await s.does({ do: 'message', text: 'Er staat iemand aan de voordeur.', for: 'ok' })).toBe(true);
  expect(restRegion(s)).toBe(region);
  expect(region!.textContent).toContain('Er staat iemand aan de voordeur.');
});

test('on the rest screen a message stands in it; a tap on it closes it, and the rest screen stays', async () => {
  const s = servedLaunch();
  await settle(s.app);
  await s.wait(2 * MINUTE);
  expect(await s.does({ do: 'message', text: 'Er staat iemand aan de voordeur.', for: 'ok' })).toBe(true);
  expect([restMessage(s)?.look, messageOver(s.app)]).toEqual(['rest', null]);
  tap(restMessage(s)!.shadowRoot!.querySelector('.text')!);
  await s.wait(1000);
  expect([s.rest() !== null, restMessage(s), messageOver(s.app)]).toEqual([true, null, null]);
});

test('a tap beside it wakes, and the message is then over the dashboard until its time is over', async () => {
  const s = servedLaunch();
  await settle(s.app);
  await s.wait(2 * MINUTE);
  await s.does({ do: 'message', text: 'De wasmachine is klaar.', for: 60 });
  tap(s.rest()!.shadowRoot!.querySelector('.clock')!);
  await s.wait(1000);
  expect([s.rest(), messageOver(s.app)]).toEqual([null, 'De wasmachine is klaar.']);
  await s.wait(MINUTE);
  expect(messageOver(s.app)).toBeNull();
});

test('a message that stands when the rest screen comes goes along into it; at night it stands under the clock', async () => {
  vi.setSystemTime(at('23:30'));
  const s = servedLaunch();
  await settle(s.app);
  await s.does({ do: 'message', text: 'Het tuinhek staat nog open.', for: 'ok' });
  expect(messageOver(s.app)).toBe('Het tuinhek staat nog open.');
  await s.wait(MINUTE);
  expect([restMessage(s)?.look, messageOver(s.app)]).toEqual(['night', null]);
});

/** A house with a doorbell with two lenses beside what the camper has. */
const doorbellHub = () => {
  const camper = camperSnapshot();
  const door = cameraDevices.doorbellDual({ name: 'Voordeur' });
  return fakeHub({ ...camper, devices: { ...camper.devices, [door.id]: door } });
};
const DOOR = { do: 'camera', deviceId: 'doorbell-front', for: 30 } as const;
const cameraCard = (app: MhApp) => app.shadowRoot!.querySelector('mh-wall-camera') as (HTMLElement & { look: string; camera: { until: number | null } | null }) | null;
/** The name of the camera over the dashboard; null when none stands there. */
const cameraOver = (app: MhApp): string | null => cameraCard(app)?.shadowRoot?.querySelector('.card .name')?.textContent ?? null;
/** The camera on the rest screen; null when none stands there. */
const restCamera = (s: { rest(): MhRestScreen | null }) => s.rest()?.shadowRoot?.querySelector('mh-wall-camera') as (HTMLElement & { look: string }) | null ?? null;
const restCameraName = (s: { rest(): MhRestScreen | null }) => restCamera(s)?.shadowRoot?.querySelector('.card .name')?.textContent ?? null;
const ask = (app: MhApp, type: 'camera-close' | 'camera-longer') => {
  cameraCard(app)!.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true }));
};

test('a flow shows a camera over the dashboard: the focus stays where it is, nothing else changes, and it goes when its time is over', async () => {
  const s = servedLaunch({ hub: doorbellHub() });
  await settle(s.app);
  expect(cameraOver(s.app)).toBeNull();
  const lamp = lampFace(s.app) as HTMLElement;
  lamp.focus();
  const focus = deepFocus();
  expect(await s.does(DOOR)).toBe(true);
  expect([cameraOver(s.app), cameraCard(s.app)!.look, deepFocus() === focus]).toEqual(['Voordeur', 'over', true]);
  expect([s.rest(), s.app.state.boardId, s.app.state.openDeviceId]).toEqual([null, 'overview', null]);
  // the picture comes the way of every camera
  const view = cameraCard(s.app)!.shadowRoot!.querySelector('mh-camera-view')!;
  expect(view.shadowRoot!.querySelector('img.layer')!.getAttribute('src')).toMatch(/^api\/camera\/doorbell-front\/img-front\?/);
  await s.wait(29_000);
  expect(cameraOver(s.app)).toBe('Voordeur');
  await s.wait(1000);
  expect(cameraOver(s.app)).toBeNull();
});

test('not without the right to view cameras, nor a camera the page does not know, nor a device that is no camera', async () => {
  const s = servedLaunch({ hub: doorbellHub(), cameras: false });
  await settle(s.app);
  expect(await s.does(DOOR)).toBe(false);
  await s.see(true);
  const lamp = Object.values((await s.hub.connect()).devices).find((device) => device.deviceClass === 'light')!;
  for (const deviceId of ['gone', lamp.id]) expect(await s.does({ ...DOOR, deviceId })).toBe(false);
  expect(cameraOver(s.app)).toBeNull();
  expect(await s.does(DOOR)).toBe(true);
  expect(cameraOver(s.app)).toBe('Voordeur');
});

test('longer gives it half a minute more; the same camera again stays longer; Close closes it, and the focus goes to what is there', async () => {
  const s = servedLaunch({ hub: doorbellHub() });
  await settle(s.app);
  await s.does(DOOR);
  await s.wait(20_000);
  ask(s.app, 'camera-longer');
  await settle(s.app);
  await s.wait(30_000);
  expect(cameraOver(s.app)).toBe('Voordeur');
  await s.does({ ...DOOR, for: 'ok' });
  expect([cameraOver(s.app), cameraCard(s.app)!.camera!.until]).toEqual(['Voordeur', null]);
  const close = [...cameraCard(s.app)!.shadowRoot!.querySelectorAll<HTMLElement>('mh-button')].find((one) => one.textContent!.trim() === 'Sluiten')!;
  close.focus();
  close.click();
  await settle(s.app);
  expect(cameraOver(s.app)).toBeNull();
  expect(deepFocus()).not.toBe(document.body);
  // until somebody taps Close it stays, also on the rest screen that comes meanwhile
  await s.does({ ...DOOR, for: 'ok' });
  await s.wait(5 * MINUTE);
  expect([s.rest() !== null, restCameraName(s)]).toEqual([true, 'Voordeur']);
});

test('taking away the right to view cameras closes it at once; so does a camera that goes from the hub', async () => {
  const s = servedLaunch({ hub: doorbellHub() });
  await settle(s.app);
  await s.does({ ...DOOR, for: 'ok' });
  expect(cameraOver(s.app)).toBe('Voordeur');
  await s.see(false);
  expect(cameraOver(s.app)).toBeNull();
  await s.see(true);
  expect(cameraOver(s.app)).toBeNull();
  await s.does({ ...DOOR, for: 'ok' });
  s.hub.emit({ type: 'deviceRemoved', deviceId: 'doorbell-front' });
  await s.wait(100);
  expect(cameraOver(s.app)).toBeNull();
  expect(cameraCard(s.app)?.camera ?? null).toBeNull();
});

test('a camera breaks a trial off and a question about something dangerous goes the way of Cancel; a tablet being arranged stays so', async () => {
  const s = servedLaunch({ hub: doorbellHub(), layout: two() });
  await settle(s.app);
  const run = vi.fn();
  (s.app as unknown as { ask(question: { heading: string; text: string; ok: string; run(): void }): void }).ask({ heading: 'Voordeur ontgrendelen?', text: '', ok: 'Ontgrendelen', run });
  await settle(s.app);
  expect(await s.does(DOOR)).toBe(true);
  expect([confirm(s.app).open, run.mock.calls.length, cameraOver(s.app)]).toEqual([false, 0, 'Voordeur']);
  const layer = (name: string) => Number(document.documentElement.style.getPropertyValue(`--layer-${name}`));
  expect(layer('wall-camera')).toBeGreaterThan(layer('wall-message'));
  expect(layer('wall-camera')).toBeLessThan(layer('dialog-scrim'));
  ask(s.app, 'camera-close');
  s.dashboard().dispatchEvent(new CustomEvent('toggle-edit'));
  await settle(s.app);
  expect(await s.does(DOOR)).toBe(true);
  expect([s.app.state.editing, cameraOver(s.app)]).toEqual([true, 'Voordeur']);
});

test('on the rest screen it stands in it, and the rest screen stays; at night in the colours of the night', async () => {
  const s = servedLaunch({ hub: doorbellHub() });
  await settle(s.app);
  await s.wait(2 * MINUTE);
  expect(s.rest()).not.toBeNull();
  expect(await s.does(DOOR)).toBe(true);
  expect([s.rest() !== null, restCameraName(s), restCamera(s)!.look, cameraOver(s.app)]).toEqual([true, 'Voordeur', 'rest', null]);
  expect(restCamera(s)!.hasAttribute('data-rest-through')).toBe(true);
  // a tap on it is its own: the rest screen stays
  const card = restCamera(s)!.shadowRoot!.querySelector('.card')!;
  for (const type of ['pointerdown', 'pointerup', 'click']) card.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, pointerType: 'touch' }));
  await s.wait(1000);
  expect([s.rest() !== null, restCameraName(s)]).toEqual([true, 'Voordeur']);
  restCamera(s)!.dispatchEvent(new CustomEvent('camera-close', { bubbles: true, composed: true }));
  await settle(s.app);
  expect([s.rest() !== null, restCameraName(s)]).toEqual([true, null]);
  vi.setSystemTime(at('23:30'));
  await s.wait(MINUTE);
  expect(s.rest()!.night).toBe(true);
  await s.does(DOOR);
  expect(restCamera(s)!.look).toBe('night');
});

test('a camera at night lights the screen a minute at the most, as a message does', async () => {
  vi.setSystemTime(at('23:00'));
  const f = switchingFully();
  const s = servedLaunch({ hub: doorbellHub(), wall: OFF });
  await settle(s.app);
  await s.wait(30_000);
  expect(await s.does({ ...DOOR, for: 'ok' })).toBe(true);
  expect([restCameraName(s), f.switched()]).toEqual(['Voordeur', ['off true', 'on']]);
  await s.wait(59_000);
  expect(f.switched()).toEqual(['off true', 'on']);
  await s.wait(1000);
  expect([restCameraName(s), f.switched()]).toEqual(['Voordeur', ['off true', 'on', 'off true']]);
});

/** Whether the picture of the camera on the rest screen or over the dashboard is live; null when no camera stands there. */
const livePicture = (card: HTMLElement | null): boolean | null => {
  const view = card?.shadowRoot?.querySelector('.card mh-camera-view') as (HTMLElement & { active: boolean }) | null | undefined;
  return view ? view.active : null;
};

test('on the rest screen the picture is live while the screen is lit for it and after a touch on it; over the dashboard all the time', async () => {
  const s = servedLaunch({ hub: doorbellHub() });
  await settle(s.app);
  await s.does({ ...DOOR, for: 'ok' });
  await s.wait(110_000);
  expect([s.rest(), livePicture(cameraCard(s.app))]).toEqual([null, true]);
  await s.wait(10_000);
  expect([s.rest() !== null, restCameraName(s), livePicture(restCamera(s))]).toEqual([true, 'Voordeur', false]);
  // somebody touches it: live for half a minute, and the rest screen stays
  restCamera(s)!.shadowRoot!.querySelector('.card')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true, pointerType: 'touch' }));
  await settle(s.app);
  expect([s.rest() !== null, livePicture(restCamera(s))]).toEqual([true, true]);
  await s.wait(30_000);
  expect(livePicture(restCamera(s))).toBe(false);
  // it comes again: live for a minute
  await s.does({ ...DOOR, for: 'ok' });
  expect(livePicture(restCamera(s))).toBe(true);
  await s.wait(60_000);
  expect([restCameraName(s), livePicture(restCamera(s))]).toEqual(['Voordeur', false]);
});

test('a camera that is not in the house the hub tells anew, as after the connection was away, closes', async () => {
  const s = servedLaunch({ hub: doorbellHub() });
  await settle(s.app);
  await s.does({ ...DOOR, for: 'ok' });
  expect(cameraOver(s.app)).toBe('Voordeur');
  const store = (s.app as unknown as { store: { load(snapshot: unknown): void; getSnapshot(): { devices: Record<string, unknown> } | null } }).store;
  const house = store.getSnapshot()!;
  delete house.devices['doorbell-front'];
  store.load(house);
  await s.wait(100);
  expect([cameraOver(s.app), cameraCard(s.app)?.camera ?? null]).toEqual([null, null]);
});

// ----- a pop-up that is open -----

/** The start with a tile that opens a pop-up, the section in it with a tile that opens another, and a third dashboard. */
const withPopups = (): HubLayout => {
  const opens = (id: string, sectionId: string) => tileLayout({ kind: 'light', id, deviceId: 'device-1', size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, { tap: { do: 'popup', boardId: 'd-1', sectionId } });
  return hubLayout([
    overview([ownSection('own:a', [opens('t-1', 'own:b')])]),
    board('d-1', [ownSection('own:b', [opens('t-2', 'own:c')], { name: 'Lampen' }), ownSection('own:c', [tileLayout({ kind: 'light', id: 't-3', deviceId: 'device-2', size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' })], { name: 'Meer' })], { name: 'Buiten' }),
    board('d-2', [], { name: 'Elders' }),
  ]);
};
/** A browser that goes back later, as real ones do. */
function slowBrowser() {
  const browser = fakeHistory();
  vi.stubGlobal('history', browser.window.history);
  browser.window.addEventListener('popstate', () => window.dispatchEvent(new Event('popstate')));
  return browser;
}
const popup = (app: MhApp) => app.shadowRoot!.querySelector('mh-popup-screen')!.shadowRoot!.querySelector('mh-popup')!;
/** The name of the pop-up on top; null when none is open. */
const popupOpen = (app: MhApp): string | null => (popup(app).open ? popup(app).heading : null);
const tileWith = (root: ParentNode, id: string) => deepAll(root, '[data-tile-id]').find((tile) => tile.dataset['tileId'] === id)!;
async function tapTile(app: MhApp, root: ParentNode, id: string): Promise<void> {
  const face = deepAll(tileWith(root, id), '[role="button"]')[0]!;
  face.focus();
  face.click();
  await settle(app);
}
async function twoOpen(s: { app: MhApp; dashboard(): HTMLElement }): Promise<void> {
  await tapTile(s.app, s.dashboard(), 't-1');
  await tapTile(s.app, popup(s.app), 't-2');
  expect(popupOpen(s.app)).toBe('Meer');
}

test('the rest screen closes every pop-up at once, and the dashboard this device starts with opens when the steps are gone', async () => {
  const browser = slowBrowser();
  const s = await launch({ layout: withPopups(), startBoard: 'd-2' });
  await s.go('board:overview');
  await twoOpen(s);
  expect(browser.at).toBe(2);
  const tile = tileWith(popup(s.app), 't-3');
  await s.wait(2 * MINUTE);
  expect([s.rest() !== null, popupOpen(s.app), s.app.state.boardId, browser.at]).toEqual([true, null, 'overview', 2]);
  // nothing of it is kept: such a tablet stays on for months
  expect(tile.isConnected).toBe(false);
  browser.landAll();
  await settle(s.app);
  expect([s.rest() !== null, s.app.state.boardId, browser.at]).toEqual([true, 'd-2', 0]);
  // awake, the focus is on the dashboard
  touchOnce();
  await s.wait(1000);
  expect([s.rest(), popupOpen(s.app), deepFocus()?.localName]).toEqual([null, null, 'main']);
  await s.go('board:overview');
  await twoOpen(s);
  expect(tileWith(popup(s.app), 't-3')).not.toBe(tile);
});

test('a flow that shows a dashboard closes every pop-up at once, says it was done, and goes there when the steps are gone', async () => {
  const browser = slowBrowser();
  const s = servedLaunch({ layout: withPopups() });
  await settle(s.app);
  await twoOpen(s);
  expect(await s.does({ do: 'show', board: 'nowhere' })).toBe(false);
  expect(popupOpen(s.app)).toBe('Meer');
  expect(await s.does({ do: 'show', board: 'd-2' })).toBe(true);
  expect([popupOpen(s.app), s.app.state.boardId]).toEqual([null, 'overview']);
  browser.landAll();
  await settle(s.app);
  expect([popupOpen(s.app), s.app.state.boardId, browser.at]).toEqual([null, 'd-2', 0]);
});

test('waking the tablet, a message and a camera from a flow close no pop-up; the message and the camera stand over it', async () => {
  const s = servedLaunch({ hub: doorbellHub(), layout: withPopups() });
  await settle(s.app);
  await twoOpen(s);
  const focus = deepFocus();
  expect(await s.does({ do: 'wake' })).toBe(true);
  expect(await s.does({ do: 'message', text: 'De wasmachine is klaar.', for: 30 })).toBe(true);
  expect(await s.does(DOOR)).toBe(true);
  expect([popupOpen(s.app), messageOver(s.app), cameraOver(s.app), deepFocus() === focus]).toEqual(['Meer', 'De wasmachine is klaar.', 'Voordeur', true]);
  // going back is about the pop-up
  window.history.back();
  await settle(s.app);
  expect([popupOpen(s.app), messageOver(s.app), cameraOver(s.app)]).toEqual(['Lampen', 'De wasmachine is klaar.', 'Voordeur']);
  // Close of the camera: the focus goes into the pop-up, not to the page under it
  const close = [...cameraCard(s.app)!.shadowRoot!.querySelectorAll<HTMLElement>('mh-button')].find((one) => one.textContent!.trim() === 'Sluiten')!;
  close.focus();
  close.click();
  await settle(s.app);
  let host: Element | null = deepFocus();
  while (host && host !== popup(s.app)) host = host.assignedSlot ?? (host.parentElement ?? (host.getRootNode() as ShadowRoot).host ?? null);
  expect([cameraOver(s.app), host === popup(s.app), popupOpen(s.app)]).toEqual([null, true, 'Lampen']);
});

// ----- the photo frame: an album on the rest screen -----

const SUMMER = album('a-zomer', 'Zomer', 'kade', 'toren', 'weg');
const FILES = [{ name: 'kade' }, { name: 'toren', width: 900, height: 1600 }];
const framed = (chosen: string | undefined, more: Partial<WallSettings> = {}): WallSettings =>
  ({ ...ON, ...more, hubs: { [HOMEY_ID]: { inside: null, outside: null, tanks: {}, ...(chosen === undefined ? {} : { album: chosen }) } } });
const withAlbums = (...albums: Album[]): HubLayout => ({ ...two(), albums });

test('a wall tablet with an album shows its photos on the rest screen: those that are there, and which stand upright', async () => {
  const files = fakeFiles(FILES);
  const s = await launch({ files, wall: framed('a-zomer', { frame: { every: 15, order: 'order', name: false } }), layout: withAlbums(album('a-1', 'Winter', 'toren'), SUMMER) });
  await s.wait(2 * MINUTE);
  const rest = s.rest()!;
  expect(rest.frame).toEqual({ name: 'Zomer', photos: [{ file: 'asset:kade', upright: false }, { file: 'asset:toren', upright: true }], seed: 'a-zomer', settings: { every: 15, order: 'order', name: false }, pairs: true });
  expect([rest.baseSeed, deepAll(s.app, 'mh-photo-frame').length]).toEqual([(s.app as unknown as { shownSeed(): string }).shownSeed(), 1]);
  // one that comes in later goes along
  files.put([...FILES, { name: 'weg' }]);
  await settle(s.app);
  expect(s.rest()!.frame!.photos.map(({ file }) => file)).toEqual(SUMMER.photos);
});

test('until something else is chosen the photos follow each other as they do by default', async () => {
  const s = await launch({ files: fakeFiles(FILES), wall: framed('a-zomer'), layout: withAlbums(SUMMER) });
  await s.wait(2 * MINUTE);
  expect(s.rest()!.frame!.settings).toEqual({ every: 5, order: 'shuffle', name: true });
});

test.each([
  ['no album is chosen', undefined, [SUMMER], FILES], ['the album is empty', 'a-zomer', [album('a-zomer', 'Zomer')], FILES], ['the album is gone', 'a-zomer', [album('a-1', 'Winter', 'kade')], FILES],
  ['not one of its photos is here', 'a-zomer', [SUMMER], [{ name: 'strand' }]], ['its only photo is lost', 'a-zomer', [album('a-zomer', 'Zomer', 'kade')], [{ name: 'kade', lost: 'missing' as const }]],
])('the plain rest screen is there when %s', async (_what, chosen, albums, there) => {
  const s = await launch({ files: fakeFiles(there), wall: framed(chosen), layout: withAlbums(...albums) });
  await s.wait(2 * MINUTE);
  expect([s.rest()!.frame, deepAll(s.app, 'mh-photo-frame').length]).toEqual([null, 0]);
});

test('and with #veilig after the address', async () => {
  window.location.hash = '#veilig';
  const s = await launch({ files: fakeFiles(FILES), wall: framed('a-zomer'), layout: withAlbums(SUMMER) });
  window.location.hash = '';
  await s.wait(2 * MINUTE);
  expect([s.rest()!.frame, deepAll(s.app, 'mh-photo-frame').length]).toEqual([null, 0]);
});

test('a look at the rest screen from its settings shows the photos', async () => {
  const s = await launch({ files: fakeFiles(FILES), wall: framed('a-zomer'), layout: withAlbums(SUMMER) });
  const panel = s.app.shadowRoot!.querySelector('mh-wall-panel')!;
  panel.dispatchEvent(new CustomEvent('preview', { detail: { look: 'day' } }));
  await settle(s.app);
  expect([s.rest()!.frame?.seed, deepAll(s.app, 'mh-photo-frame').length]).toEqual(['a-zomer', 1]);
  tap(s.rest()!);
  await s.wait(300);
  panel.dispatchEvent(new CustomEvent('preview', { detail: { look: 'night' } }));
  await settle(s.app);
  expect([s.rest()!.night, deepAll(s.app, 'mh-photo-frame').length]).toEqual([true, 0]);
});

test('the album that is chosen in the settings is kept for this tablet, and is what it shows', async () => {
  const s = await launch({ files: fakeFiles(FILES), layout: withAlbums(SUMMER) });
  const panel = s.app.shadowRoot!.querySelector('mh-wall-panel')!;
  panel.dispatchEvent(new CustomEvent('change', { detail: { hub: { inside: null, outside: null, tanks: {}, album: 'a-zomer' } } }));
  await settle(s.app);
  expect(s.configStore.stored().wall.hubs[HOMEY_ID]!.album).toBe('a-zomer');
  await s.wait(2 * MINUTE);
  expect(s.rest()!.frame?.seed).toBe('a-zomer');
});

test('the page lets go of the photo behind it for as long as the rest screen covers it', async () => {
  const s = await launch({ files: fakeFiles(FILES), wall: framed('a-zomer'), layout: { ...withAlbums(SUMMER), backdrop: backdrop('kade') } });
  const behind = () => (deep(s.dashboard(), 'mh-backdrop mh-photo, mh-photo') as HTMLElement & { src: string | null; away: boolean });
  expect([behind().src, behind().away]).toEqual([expect.stringContaining('/api/file/'), false]);
  await s.wait(2 * MINUTE + 1000);
  expect(behind().away).toBe(true);
  touchOnce();
  await s.wait(1000);
  expect([s.rest(), behind().away]).toEqual([null, false]);
});
