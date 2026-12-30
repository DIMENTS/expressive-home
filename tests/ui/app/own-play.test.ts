// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { toSnapshot } from '../../../src/homey/map';
import type { CapabilityValue } from '../../../src/homey/types';
import type { HubLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import type { Store } from '../../../src/state/store';
import { createLooksStore } from '../../../src/storage/looks-store';
import type { ThemeFile } from '../../../src/theme/look';
import { withPicks } from '../../../src/theme/picks';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import type { UiContext } from '../../../src/ui/app/context';
import { defaultWall, type WallSettings } from '../../../src/wall/settings';
import { loadApp, windowsSeen, type SeenWindow } from '../../helpers/app';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { board, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../../helpers/layout';
import '../../helpers/quick-style';
import '../../helpers/shadow-focus';

// What own CSS keeps moving stands still at night, on a device that draws sparingly, and while an alarm goes on: said once,
// on the app itself, so that the dashboard, a pop-up and the rest screen all follow it.

const MINUTE = 60_000;
const at = (time: string): Date => new Date(`2026-11-23T${time}:00`);
const ON: WallSettings = { ...defaultWall(), on: true };
const narrow = { matches: false };

/** Opened before and closed again: what these tests ask of them, they ask of a closed window. */
const SEEN: readonly SeenWindow[] = ['mh-theme-panel', 'mh-wall-panel', 'mh-settings-panel'];
beforeAll(loadApp, 60_000);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  vi.setSystemTime(at('12:00'));
  narrow.matches = false;
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(width < 600px)' && narrow.matches, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('scrollTo', () => {});
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => {
  document.body.replaceChildren();
  document.adoptedStyleSheets = [];
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function settle(app: MhApp): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await vi.advanceTimersByTimeAsync(1);
    await app.updateComplete;
  }
}

/** One lamp on the page, and one more in a window over it: the devices with an alarm have no tile. */
const lamp = (id: string) => tileLayout({ kind: 'light', id, deviceId: 'living-ceiling', size: 'wide', dimCapabilityId: 'dim', onoffCapabilityId: 'onoff' });
const house = (...more: ReturnType<typeof tileLayout>[]): HubLayout => hubLayout([
  overview([ownSection('own:a', [lamp('t-lamp'), ...more])]), board('d-pop', [ownSection('own:pop', [lamp('t-pop')])], { name: 'Pop-up', inBar: false }),
]);
const theme = (text: string, version = 2): ThemeFile => ({ format: 2, id: 't-00000000000000e1', name: 'e1', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0', css: { version, text } });
const TURN = '@keyframes turn { to { rotate: 1turn } }';
const TURNS = theme(`${TURN} ::part(tile-icon) { animation: turn 4s infinite }`);
const GLASS = theme('::part(tile-icon) { filter: blur(1px); rotate: 3deg }');

async function launch({ file = TURNS as ThemeFile | null, wall = defaultWall(), layout = house() } = {}) {
  const hub = fakeHub({ ...toSnapshot(houseRaw('nl')), homeyId: HOMEY_ID });
  const configStore = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  Object.assign(configStore.stored(), { wall, layouts: { [HOMEY_ID]: layout } });
  const environment: AppEnvironment = {
    configStore, createRealClient: () => hub, createDemoClient: () => hub, looksStore: createLooksStore(window.localStorage),
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'], watchStored: () => () => {},
  };
  const app = document.createElement('mh-app') as MhApp;
  windowsSeen(app, ...SEEN);
  app.environment = environment;
  document.body.append(app);
  const inner = app as unknown as { store: Store; ctx: UiContext };
  /** How many hear of each device now. */
  const heard = new Map<string, number>();
  const { subscribeDevice } = inner.store;
  inner.store.subscribeDevice = (id, listener) => {
    heard.set(id, (heard.get(id) ?? 0) + 1);
    const stop = subscribeDevice.call(inner.store, id, listener);
    return () => { heard.set(id, heard.get(id)! - 1); stop(); };
  };
  await settle(app);
  const send = async (selector: string, type: string, detail: unknown = null): Promise<void> => {
    app.shadowRoot!.querySelector(selector)!.dispatchEvent(new CustomEvent(type, { detail }));
    await settle(app);
  };
  const use = (own: ThemeFile): Promise<void> => send('mh-theme-panel', 'look-save', { file: own, poor: 0, cssFrom: 'house' });
  if (file) await use(file);
  return {
    app, heard, send, use, ctx: () => inner.ctx,
    play: () => app.style.getPropertyValue('--own-play'),
    says: async (deviceId: string, capabilityId: string, value: CapabilityValue) => { hub.emit({ type: 'capability', deviceId, capabilityId, value, at: null }); await settle(app); },
    wait: async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); await settle(app); },
    rest: () => app.shadowRoot!.querySelector('mh-rest-screen'),
  };
}

const touch = (): void => {
  for (const type of ['pointerdown', 'pointerup']) document.body.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true, composed: true }), { pointerType: 'touch', pointerId: 1 }));
};

test('own motion plays by day', async () => {
  const s = await launch();
  expect(s.play()).toBe('');
});

test('it stands still at night on a wall tablet, used or at rest, and plays again in the morning', async () => {
  vi.setSystemTime(at('22:29'));
  const s = await launch({ wall: ON });
  expect(s.play()).toBe('');
  // somebody uses it when the night begins
  await s.wait(59_000);
  touch();
  await s.wait(1000);
  expect([s.rest(), s.play()]).toEqual([null, 'paused']);
  await s.wait(MINUTE);
  expect([s.rest() !== null, s.play()]).toEqual([true, 'paused']);
  vi.setSystemTime(at('07:29'));
  await s.wait(MINUTE);
  expect(s.play()).toBe('');
});

test('it stands still while somebody has a look at the night of the rest screen by day, and not for the look by day', async () => {
  const s = await launch({ wall: ON });
  for (const [look, play] of [['day', ''], ['night', 'paused']] as const) {
    await s.send('mh-wall-panel', 'preview', { look });
    expect([look, s.rest() !== null, s.play()]).toEqual([look, true, play]);
    s.rest()!.dispatchEvent(new Event('click', { bubbles: true, cancelable: true, composed: true }));
    await s.wait(1000);
    expect([look, s.rest(), s.play()]).toEqual([look, null, '']);
  }
});

test('a phone, and what is no wall tablet, have no night', async () => {
  vi.setSystemTime(at('23:00'));
  const s = await launch();
  expect(s.play()).toBe('');
  s.app.remove();
  narrow.matches = true;
  expect((await launch({ wall: ON })).play()).toBe('');
});

test('it stands still as long as the device draws sparingly, also while a pop-up is open', async () => {
  const s = await launch();
  s.ctx().popups!.open({ boardId: 'd-pop' });
  await settle(s.app);
  await s.send('mh-settings-panel', 'calm', { on: true });
  expect(s.play()).toBe('paused');
  await s.send('mh-settings-panel', 'calm', { on: false });
  expect(s.play()).toBe('');
});

test('it stands still from the moment an alarm begins until it is over, on the dashboard, in a pop-up that was open and on the rest screen', async () => {
  const s = await launch({ wall: ON });
  const alarms = async (where: string): Promise<void> => {
    expect([where, s.play()]).toEqual([where, '']);
    await s.says('kitchen-leak', 'alarm_water', true);
    await s.says('kitchen-smoke', 'alarm_smoke', true);
    expect([where, s.play()]).toEqual([where, 'paused']);
    await s.says('kitchen-leak', 'alarm_water', false);
    expect([where, s.play()]).toEqual([where, 'paused']);
    await s.says('kitchen-smoke', 'alarm_smoke', false);
    expect([where, s.play()]).toEqual([where, '']);
  };
  await alarms('dashboard');
  s.ctx().popups!.open({ boardId: 'd-pop' });
  await settle(s.app);
  await alarms('pop-up');
  await s.wait(3 * MINUTE);
  expect(s.rest()).not.toBeNull();
  await alarms('rest screen');
});

test('an empty battery is no alarm that stops it, for it can be there for weeks', async () => {
  const s = await launch();
  await s.says('kitchen-smoke', 'alarm_battery', true);
  expect(s.play()).toBe('');
});

test('an alarm of a limit somebody chose counts as well, attention does not', async () => {
  const limited = (limits: object) => sensorTile('t-out', 'garden-outside', 'measure_temperature', { limits: { measure_temperature: limits } });
  const warm = await launch({ layout: house(limited({ alarm: { above: 60 }, warn: { above: 40 } })) });
  expect(warm.play()).toBe('');
  await warm.says('garden-outside', 'measure_temperature', 45);
  expect(warm.play()).toBe('');
  await warm.says('garden-outside', 'measure_temperature', 65);
  expect(warm.play()).toBe('paused');
  // its colour holds a minute longer, and as long as it does the tile is red
  await warm.says('garden-outside', 'measure_temperature', 20);
  await warm.wait(MINUTE);
  expect(warm.play()).toBe('');
});

test('where no own CSS keeps moving it is never said, and the app hears of no device more than it did', async () => {
  const s = await launch({ file: null });
  const watched = ['kitchen-leak', 'kitchen-smoke'];
  const hears = () => watched.map((id) => s.heard.get(id) ?? 0);
  const before = hears();
  for (const own of [GLASS, theme(`${TURN} ::part(tile) { box-shadow: 0 0 4px #3f3 }`), theme('@keyframes glow { to { color: #fff } } ::part(tile) { animation: glow 4s infinite }', 1)]) {
    await s.use(own);
    expect(hears()).toEqual(before);
    await s.says('kitchen-leak', 'alarm_water', true);
    expect(s.play()).toBe('');
    await s.says('kitchen-leak', 'alarm_water', false);
  }
  await s.use(TURNS);
  expect(hears()).toEqual(before.map((own) => own + 1));
  // standing still already, it does not have to hear of an alarm
  await s.send('mh-settings-panel', 'calm', { on: true });
  expect(hears()).toEqual(before);
  await s.send('mh-settings-panel', 'calm', { on: false });
  await s.send('mh-theme-panel', 'look-choose', { target: 'device', theme: 'rustig' });
  expect([hears(), s.play()]).toEqual([before, '']);
});

test('a theme that is chosen while an alarm goes on stands still at once, and one without motion takes it away', async () => {
  const s = await launch({ file: null });
  await s.says('kitchen-leak', 'alarm_water', true);
  expect(s.play()).toBe('');
  await s.use(TURNS);
  expect(s.play()).toBe('paused');
  await s.send('mh-theme-panel', 'look-choose', { target: 'device', theme: 'rustig' });
  expect(s.play()).toBe('');
});

test('icons that move stand still in the same way, without any CSS of the theme', async () => {
  const { css: _none, ...plain } = TURNS;
  const s = await launch({ file: withPicks(plain, { living: true }) });
  expect(s.play()).toBe('');
  await s.says('kitchen-smoke', 'alarm_smoke', true);
  expect(s.play()).toBe('paused');
  await s.says('kitchen-smoke', 'alarm_smoke', false);
  expect(s.play()).toBe('');
  await s.use(plain);
  await s.says('kitchen-smoke', 'alarm_smoke', true);
  expect(s.play()).toBe('');
});
