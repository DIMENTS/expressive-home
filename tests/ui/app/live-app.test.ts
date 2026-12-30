// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { PopupTarget } from '../../../src/dashboard/types';
import { toSnapshot } from '../../../src/homey/map';
import type { HomeySnapshot } from '../../../src/homey/types';
import { ROOMS_ID, type HubLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import { createFollowStore, FOLLOW_KEY } from '../../../src/storage/follow-store';
import { INSIDE_KEY } from '../../../src/storage/inside-store';
import { createLooksStore, emptyStoredLooks, LIVE_LOOKS_KEY } from '../../../src/storage/looks-store';
import type { DeviceLook, HouseLook, LookRole } from '../../../src/theme/choose';
import { liveBytes, type LooksLive } from '../../../src/theme/live-doc';
import { LIVE_LIMITS, type LiveTheme, type LiveValue } from '../../../src/theme/live-file';
import type { ThemeFile, ThemeValues } from '../../../src/theme/look';
import type { LookOp } from '../../../src/theme/look-ops';
import { emptyLooksDoc } from '../../../src/theme/looks-doc';
import { lightMapOf, lightText } from '../../../src/theme/photo-light';
import { SKY_THEME } from '../../../src/theme/starters';
import { applyThemeTo } from '../../../src/ui/apply-theme';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import type { UiContext } from '../../../src/ui/app/context';
import { REBUILD_QUIET_MS, type Controller } from '../../../src/ui/app/controller';
import { livePlan } from '../../../src/ui/app/live-plan';
import type { MhThemePanel } from '../../../src/ui/panels/theme-panel';
import type { Slots } from '../../../src/value-text/types';
import type { MhPopup } from '../../../src/ui/parts/popup';
import { defaultWall } from '../../../src/wall/settings';
import { loadApp, windowsSeen } from '../../helpers/app';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { fakeFiles } from '../../helpers/files';
import { board, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../../helpers/layout';
import { drawn, eveningLake } from '../../helpers/light-photos';
import { BY_LAMP, BY_SKY, EVERYTHING_LIVE, PAGE_BY_SKY } from '../../helpers/live-themes';
import { backdrop, roomPhoto } from '../../helpers/photos';
import { fakeTemplates } from '../../helpers/templates';
import '../../helpers/quick-style';

// Colours that follow the sky or a lamp, in the whole app: what follows what and when nothing does, that a step reaches the
// page and nothing else, and what comes of what somebody chooses in the theme panel.

vi.mock('../../../src/ui/apply-theme', async (original) => {
  const real = await original<typeof import('../../../src/ui/apply-theme')>();
  return { ...real, applyThemeTo: vi.fn(real.applyThemeTo) };
});
vi.mock('../../../src/ui/app/live-plan', async (original) => {
  const real = await original<typeof import('../../../src/ui/app/live-plan')>();
  return { ...real, livePlan: vi.fn(real.livePlan) };
});

beforeAll(loadApp, 60_000);
const NOON = Date.parse('2026-06-10T12:00:00Z');
const MINUTE = 60_000;
let quiet: boolean;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOON });
  quiet = true;
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: quiet && query.includes('reduced-motion'), addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('scrollTo', () => {});
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.mocked(applyThemeTo).mockClear();
});
afterEach(() => {
  document.body.replaceChildren();
  document.adoptedStyleSheets = [];
  document.documentElement.removeAttribute('style');
  window.location.hash = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = async (app: MhApp) => { for (let i = 0; i < 6; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };
const pageValue = (name: string): string => document.documentElement.style.getPropertyValue(name);
/** What the page shows: its base colour, its ground, and the red of danger. */
const page = () => ({ base: pageValue('--c-primary'), ground: pageValue('--page-bg'), red: pageValue('--c-error') });

const LAMP = 'living-mood';
const OTHER_LAMP = 'living-ceiling';
const theme = (id: string, more: Partial<ThemeFile> = {}): ThemeFile =>
  ({ format: 2, id: `t-00000000000000${id}`, name: id, maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0', ...more });
/** Keeps a colour of its own, so that what it follows is of the theme. */
const SKY = theme('a1', { seed: '#5aa9e6', userSeed: false });
const PLAIN = theme('b2');
const LAYOUT = (): HubLayout => hubLayout([
  overview([ownSection('own:a', [tileLayout({ kind: 'light', id: 't-lamp', deviceId: OTHER_LAMP, size: 'wide', dimCapabilityId: 'dim', onoffCapabilityId: 'onoff' }), sensorTile('t-heat', 'garden-outside')])]),
  board('d-2', [ownSection('own:b', [sensorTile('t-there', 'garden-outside')])], { name: 'Boven' }),
]);
const lampSlots = (deviceId = LAMP) => ({ lamp: { deviceId } });

interface Inside { ctx: UiContext; controller: Controller; wall: { restNow(): void; wake(): void; night: boolean }; openPopup(target: PopupTarget): void; weatherSource: { listen: unknown } }
interface Options {
  role?: LookRole; live?: LooksLive; themes?: ThemeFile[]; house?: Partial<HouseLook>; device?: Partial<DeviceLook>; boards?: Record<string, string>;
  layout?: HubLayout; wall?: boolean; key?: boolean; more?: Partial<AppEnvironment>; change?(snapshot: HomeySnapshot): void;
}

async function start({ role = 'edit', live, themes = [SKY, PLAIN], house = {}, device, boards = {}, layout = LAYOUT(), wall = false, key = true, more = {}, change }: Options = {}) {
  const snapshot = toSnapshot(houseRaw('nl'));
  const lamp = snapshot.devices[LAMP]!.capabilities;
  Object.assign(lamp['onoff']!, { value: true });
  Object.assign(lamp['light_hue']!, { value: 0.6 });
  if (lamp['light_saturation']) lamp['light_saturation'].value = 1;
  if (lamp['light_mode']) lamp['light_mode'].value = 'color';
  change?.(snapshot);
  const hub = fakeHub({ ...snapshot, homeyId: HOMEY_ID, scopes: ['homey'] });
  hub.weather = { ...(hub.weather as object), iconId: 'clear_night', when: new Date(NOON).toISOString() };
  const config = memoryConfig(key ? { homeyId: HOMEY_ID, apiKey: 'k' } : null);
  Object.assign(config.stored(), { layouts: { [HOMEY_ID]: layout }, wall: { ...defaultWall(), on: wall } });
  const looksStore = createLooksStore(window.localStorage);
  const doc = { ...emptyLooksDoc(), revision: 1, themes, boards, ...(live ? { live } : {}) };
  const empty = emptyStoredLooks();
  if (role === 'own') looksStore.save({ ...empty, role: null, own: { ...empty.own, themes, boards, ...(live ? { live } : {}) } });
  else looksStore.save({ ...empty, role, hub: { ...doc, house: { ...doc.house, ...house } }, rescue: 0 });
  if (device) {
    const now = looksStore.load();
    const base: DeviceLook = { followStyle: true, followMode: true, theme: 'rustig', seed: null, mode: 'auto', fromBefore: false, helder: false, ignoreBoards: false };
    looksStore.save({ ...now, device: { ...base, ...device } });
  }
  const sent = vi.fn<(ops: LookOp[]) => void>();
  const app = document.createElement('mh-app') as MhApp;
  app.environment = {
    ...(role === 'own' ? {} : { served: {
      pair: async () => 'ok' as const, mayArrange: () => role === 'edit', knownRole: () => role, onConflict: () => {}, onUnsaved: () => {}, onNight: () => {}, onNewBuild: () => {},
      settled: () => true, reload: () => {}, scanned: () => null, onScanned: () => {}, kind: () => 'tablet' as const, canViewCameras: () => true, onCameras: () => () => {},
      sendLooks: sent, wall: { set: () => {}, onAction: () => {}, tryOff: async () => null, onName: () => {} },
    } }),
    configStore: config, looksStore, followStore: createFollowStore(window.localStorage), createRealClient: () => hub, createDemoClient: () => hub, files: fakeFiles([]),
    // once the hub is there the board is worked out again a while later, which draws tiles by itself: here at once
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms === REBUILD_QUIET_MS ? 0 : ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'], watchStored: () => () => {}, ...more,
  };
  document.body.append(app);
  windowsSeen(app, 'mh-theme-panel', 'mh-settings-panel');
  await settle(app);
  const inside = app as unknown as Inside;
  const act = async (run: () => unknown) => { run(); await settle(app); };
  const send = async (target: EventTarget, type: string, detail?: unknown) => { target.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); await settle(app); };
  const panel = () => deep(app, 'mh-theme-panel') as MhThemePanel;
  /** The clock goes on, and somebody looks at the page again: that is when it sees what counts by then. */
  const later = (minutes: number) => act(() => { vi.setSystemTime(Date.now() + minutes * MINUTE); document.dispatchEvent(new Event('visibilitychange')); });
  return {
    app, hub, sent, config, inside, act, send, panel, later,
    state: () => inside.controller.getState(),
    openTheme: () => act(() => { app.panel = 'theme'; }),
    lamp: (capabilityId: string, value: number | boolean) => act(() => hub.emit({ type: 'capability', deviceId: LAMP, capabilityId, value, at: null })),
    told: () => deepText(deep(app, 'mh-snackbar')),
    drawnTiles: () => {
      const spies = deepAll(app, '[data-tile-id]').map((one) => vi.spyOn(one as unknown as { render(): unknown }, 'render'));
      expect(spies.length).toBeGreaterThan(0);
      return () => spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0);
    },
  };
}
/** Whether there is a window over the page with a dashboard in it. */
const windowOpen = (app: MhApp): boolean => (deep(deep(app, 'mh-popup-screen'), 'mh-popup') as MhPopup).open;
const kept = (): Record<string, string> => Object.fromEntries(Object.entries({ ...window.localStorage }).filter(([name]) => name.startsWith('dashboard.')));

describe('while nothing follows anything', () => {
  test('no weather is asked, no lamp is heard, and the theme goes on the page as often as it changes', async () => {
    const s = await start();
    const heard = vi.spyOn((s.app as unknown as { store: { subscribeDevice(id: string, run: () => void): () => void } }).store, 'subscribeDevice');
    expect(s.hub.readWeather).not.toHaveBeenCalled();
    const before = vi.mocked(applyThemeTo).mock.calls.length;
    for (let i = 0; i < 3; i += 1) await s.act(() => s.app.requestUpdate());
    await s.later(60);
    expect(vi.mocked(applyThemeTo).mock.calls.length).toBe(before);
    await s.act(() => s.inside.controller.setHouse({ seed: '#aa3355' }));
    expect([vi.mocked(applyThemeTo).mock.calls.length - before, heard.mock.calls.filter(([id]) => id === LAMP)]).toEqual([1, []]);
  });
});

describe('the sky', () => {
  test('is followed by the house, also where light and dark do not go with the sun: a step is on the page, and nowhere else', async () => {
    const plain = await start();
    const fixed = page();
    plain.app.remove();
    const s = await start({ live: { house: { seed: BY_SKY } } });
    expect(s.hub.readWeather).toHaveBeenCalled();
    expect(s.state().look.house!.mode).toBe('auto');
    const night = page();
    expect([night.base === fixed.base, night.red === fixed.red]).toEqual([false, true]);
    // the morning comes: nobody saw it coming, so it begins now and takes a while
    const [before, drawnTiles, saved] = [kept(), s.drawnTiles(), vi.mocked(s.config.save).mock.calls.length];
    s.hub.weather = { ...(s.hub.weather as object), iconId: 'clear_day', when: new Date(NOON + 20 * MINUTE).toISOString() };
    await s.later(20);
    await s.later(20);
    const morning = page();
    expect([morning.base === night.base, morning.base === fixed.base]).toEqual([false, false]);
    for (let i = 0; i < 8; i += 1) await s.later(10);
    // by day the base colour itself
    expect(page()).toEqual(fixed);
    expect([drawnTiles(), s.sent.mock.calls, vi.mocked(s.config.save).mock.calls.length - saved]).toEqual([0, [], 0]);
    const { 'dashboard.sun': _sun, ...rest } = kept();
    const { 'dashboard.sun': _was, ...was } = before;
    expect(rest).toEqual(was);
  });

  test('fades over in the ground of the page, but not with less movement', async () => {
    quiet = false;
    const s = await start({ themes: [SKY], live: { house: { seed: BY_SKY }, themes: { [SKY.id]: PAGE_BY_SKY } }, house: { theme: SKY.id } });
    document.documentElement.style.setProperty('--motion-live', '900ms ease');
    /** The layers that fade away now, which go with this. */
    const layers = () => { const all = [...document.body.children].filter((one) => one.getAttribute('aria-hidden') === 'true' && one.localName === 'div'); all.forEach((one) => one.remove()); return all.length; };
    expect(layers()).toBe(0);
    s.hub.weather = { ...(s.hub.weather as object), iconId: 'clear_day' };
    await s.later(20);
    await s.later(20);
    const faded = layers();
    quiet = true;
    await s.later(10);
    expect([faded, layers()]).toEqual([1, 0]);
  });

  test.each<[string, Partial<ThemeFile>]>([
    ['a photo', { values: { both: { 'page-photo': 'asset:avondmeer' } } }],
    ['a drawing of own CSS', { css: { version: 2, text: '::part(page-backdrop) { background: linear-gradient(#204060, #102030) }' } }],
  ])('does not fade where %s lies over the ground of the page', async (_what, more) => {
    quiet = false;
    const covered = theme('a1', { ...SKY, ...more });
    const s = await start({ themes: [covered], live: { house: { seed: BY_SKY }, themes: { [SKY.id]: PAGE_BY_SKY } }, house: { theme: SKY.id }, more: { files: fakeFiles([{ name: 'avondmeer' }]) } });
    // of somebody else's CSS nothing is drawn there
    await s.act(() => s.inside.controller.saveTheme(covered, 'house'));
    document.documentElement.style.setProperty('--motion-live', '900ms ease');
    const [night, there] = [page(), document.body.children.length];
    s.hub.weather = { ...(s.hub.weather as object), iconId: 'clear_day' };
    await s.later(20);
    await s.later(20);
    expect([page().base === night.base, document.body.children.length]).toEqual([false, there]);
  });

  test('is heard on a dashboard that follows nothing too, for the rest screen has the colours of the house', async () => {
    const plain = await start({ boards: { overview: SKY.id } });
    const fixed = page();
    plain.app.remove();
    const s = await start({ live: { house: { seed: BY_SKY } }, boards: { overview: SKY.id }, wall: true });
    const asked = s.hub.readWeather.mock.calls.length;
    expect([page(), asked > 0]).toEqual([fixed, true]);
    await s.act(() => s.inside.wall.restNow());
    expect([page().base === fixed.base, s.hub.readWeather.mock.calls.length]).toEqual([false, asked]);
  });

  test('is that of the example house as well, with the weather it has there', async () => {
    const s = await start({ role: 'own', key: false });
    await s.send(deep(s.app, 'mh-connect-screen'), 'demo', { which: 'house' });
    const fixed = page();
    await s.act(() => s.inside.controller.setFollow('device', BY_SKY));
    expect([s.app.state.phase, page().base === fixed.base]).toEqual(['demo', false]);
    await s.act(() => s.inside.controller.leaveDemo());
    expect(window.localStorage.getItem(FOLLOW_KEY)).toBeNull();
  });
});

describe('a lamp', () => {
  test('is the only device that is listened to, and gives its colour until it goes', async () => {
    const s = await start({ live: { house: { seed: BY_LAMP } }, layout: { ...LAYOUT(), houseSlots: lampSlots() } });
    const blue = page();
    expect(s.hub.readWeather).not.toHaveBeenCalled();
    await s.lamp('light_hue', 0.02);
    await s.later(1);
    const red = page();
    expect([red.base === blue.base, red.red === blue.red]).toEqual([false, true]);
    // off: its last word is that it has no colour
    await s.lamp('onoff', false);
    await s.later(1);
    const off = page();
    await s.lamp('onoff', true);
    await s.later(1);
    expect(page()).toEqual(red);
    await s.act(() => s.hub.emit({ type: 'deviceRemoved', deviceId: LAMP }));
    await s.later(1);
    expect(page()).toEqual(off);
  });
});

describe('nothing is followed', () => {
  const LIVE: LooksLive = { house: { seed: BY_SKY } };
  const fixedOf = async (options: Options = {}) => { const s = await start({ ...options }); const now = page(); s.app.remove(); return now; };

  test('on the safe page, with high contrast, and where it was turned off on this device', async () => {
    const [fixed, contrast] = [await fixedOf(), await fixedOf({ device: { helder: true } })];
    window.location.hash = '#veilig';
    const safe = await start({ live: LIVE });
    expect([page(), safe.hub.readWeather.mock.calls]).toEqual([fixed, []]);
    safe.app.remove();
    window.location.hash = '';
    const high = await start({ live: LIVE, device: { helder: true } });
    expect([page(), high.hub.readWeather.mock.calls]).toEqual([contrast, []]);
    await high.act(() => high.inside.controller.setDeviceLook({ helder: false }));
    expect(page()).not.toEqual(fixed);
    const settings = () => deep(high.app, 'mh-settings-panel') as HTMLElement & { live: boolean | undefined };
    expect(settings().live).toBe(true);
    // a browser that keeps nothing still holds on to it for as long as the page is there
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    await high.send(settings(), 'live-change', { on: false });
    expect([settings().live, page()]).toEqual([false, fixed]);
    await high.send(settings(), 'live-change', { on: true });
    expect([settings().live, page().base === fixed.base]).toEqual([true, false]);
  });

  test('at night on a tablet on the wall, and on the pairing screen; by day the rest screen has the colours of the house', async () => {
    const s = await start({ live: LIVE, wall: true });
    const living = page();
    await s.act(() => s.inside.wall.restNow());
    expect(page()).toEqual(living);
    vi.spyOn(s.inside.wall, 'night', 'get').mockReturnValue(true);
    await s.act(() => s.app.requestUpdate());
    const night = page();
    expect(night).not.toEqual(living);
    vi.restoreAllMocks();
    await s.act(() => { s.inside.wall.wake(); s.app.requestUpdate(); });
    expect(page()).toEqual(living);
    await s.act(() => { void s.inside.controller.disconnect(); });
    expect([s.app.state.phase, page().base === living.base]).toEqual(['connect', false]);
  });

  test('while a theme is made or tried out; after that the colours of the moment are back at once', async () => {
    quiet = false;
    const s = await start({ live: LIVE });
    const living = page();
    // "Aanpassen" and "Alle waarden"
    for (const icon of ['tune', 'code']) {
      await s.openTheme();
      expect(page()).toEqual(living);
      await s.act(() => s.panel().shadowRoot!.querySelector(`mh-icon[name="${icon}"]`)!.closest('mh-button')!.click());
      expect(page().base).not.toBe(living.base);
      await s.act(() => { s.app.panel = 'none'; });
      expect(page()).toEqual(living);
    }
    await s.openTheme();
    await s.send(s.panel(), 'look-preview', { file: PLAIN, cssFrom: 'house' });
    expect(page().base).not.toBe(living.base);
    await s.later(10);
    expect(page().base).not.toBe(living.base);
    const before = document.body.children.length;
    await s.send(s.panel(), 'look-preview', { file: null });
    expect([page(), document.body.children.length]).toEqual([living, before]);
  });
});

describe('a dashboard with a theme of its own', () => {
  test('follows what that theme does, beside a house that follows a lamp; a window over it and the way back go along', async () => {
    const s = await start({ live: { house: { seed: BY_LAMP }, themes: { [SKY.id]: { seed: BY_SKY } } }, boards: { 'd-2': SKY.id }, layout: { ...LAYOUT(), houseSlots: lampSlots() } });
    const byLamp = page();
    await s.act(() => s.inside.openPopup({ boardId: 'd-2' }));
    expect([windowOpen(s.app), page()]).toEqual([true, byLamp]);
    await s.act(() => window.history.back());
    expect([windowOpen(s.app), page()]).toEqual([false, byLamp]);
    await s.act(() => s.inside.controller.openBoard('d-2'));
    const bySky = page();
    expect(bySky.base).not.toBe(byLamp.base);
    // the lamp is not heard here
    await s.lamp('light_hue', 0.02);
    await s.later(1);
    expect(page()).toEqual(bySky);
    const heard = vi.spyOn((s.app as unknown as { store: { subscribeDevice(id: string, run: () => void): () => void } }).store, 'subscribeDevice');
    await s.act(() => s.inside.controller.openBoard('overview'));
    expect([page().base === bySky.base, page().base === byLamp.base]).toEqual([false, false]);
    expect(heard.mock.calls.filter(([id]) => id === LAMP)).toHaveLength(1);
  });
});

describe('what goes along with the page', () => {
  test('the theme panel and the question about danger have the colour of the moment with the same red, and so has nothing of pairing', async () => {
    const s = await start({ live: { house: { seed: BY_SKY } } });
    await s.act(() => (s.app as unknown as { ask(question: object): void }).ask({ heading: 'x', text: 'x', ok: 'x', run: () => {} }));
    const parts = () => ['mh-theme-panel', 'mh-dialog.confirm'].map((which) => { const { style } = s.app.shadowRoot!.querySelector<HTMLElement>(which)!; return [style.getPropertyValue('--c-primary'), style.getPropertyValue('--c-error')]; });
    const night = parts();
    s.hub.weather = { ...(s.hub.weather as object), iconId: 'clear_day' };
    await s.later(20);
    await s.later(120);
    const day = parts();
    expect(day.map(([base]) => base)).not.toEqual(night.map(([base]) => base));
    expect(day.map(([, red]) => red)).toEqual(night.map(([, red]) => red));
  });

  test('a photo behind the page keeps its ground still, while the base colour goes on', async () => {
    const pixels = drawn(eveningLake);
    const files = fakeFiles([{ name: 'avondmeer' }], {}, { avondmeer: lightText(lightMapOf(pixels.pixels, pixels.width, pixels.height)) });
    const values: ThemeValues = { both: { 'page-photo': 'asset:avondmeer' } };
    const withPhoto = theme('a1', { ...SKY, values });
    const plain = await start({ themes: [withPhoto], house: { theme: SKY.id }, more: { files } });
    const fixed = page();
    plain.app.remove();
    const s = await start({ themes: [withPhoto], house: { theme: SKY.id }, live: { themes: { [SKY.id]: PAGE_BY_SKY } }, more: { files } });
    expect(page().base).not.toBe(fixed.base);
    const plan = (s.app as unknown as { livePlanNow(): { reads?: unknown; values: object } }).livePlanNow();
    expect([typeof plan.reads, plan.values]).toEqual(['function', {}]);
  });

  test('own CSS that draws the inside of tiles is measured anew under a name of its own, and nothing of that is kept', async () => {
    const free = theme('c3', { css: { version: 2, text: '::part(tile-icon kind-light) { rotate: 3deg }\n::part(tile kind-light free) { padding: 0 }' } });
    const s = await start({ themes: [free], house: { theme: free.id }, live: { house: { seed: BY_SKY } } });
    const app = s.app as unknown as { colours: string };
    const box = s.inside.ctx.box!;
    expect(box.cssKey).not.toBe('');
    // another colour for the same moment is another one, and the one of before is that again
    const first = app.colours;
    await s.act(() => s.inside.controller.setFollow('house', { ...BY_SKY, colours: { night: '#7a2f5d' } }));
    expect(app.colours).not.toBe(first);
    await s.act(() => s.inside.controller.setFollow('house', BY_SKY));
    expect(app.colours).toBe(first);
    const [night, before] = [app.colours, window.localStorage.getItem(INSIDE_KEY)];
    box.report(`${box.cssKey} comfortable light wide`, 'light', 'low');
    await new Promise((done) => { requestAnimationFrame(done); });
    await settle(s.app);
    expect(window.localStorage.getItem(INSIDE_KEY)).toBe(before);
    s.hub.weather = { ...(s.hub.weather as object), iconId: 'clear_day' };
    await s.later(20);
    await s.later(20);
    expect(app.colours).not.toBe(night);
    await s.later(120);
    const fixed = app.colours;
    s.inside.ctx.box!.report(`${box.cssKey} comfortable light wide`, 'light', 'low');
    await new Promise((done) => { requestAnimationFrame(done); });
    await settle(s.app);
    expect(window.localStorage.getItem(INSIDE_KEY)).toContain(fixed);
    expect(window.localStorage.getItem(INSIDE_KEY)).not.toContain(night);
  });
});

describe('a photo behind texts of the page', () => {
  const PHOTOS = ['avondmeer', 'strand', 'bos'];
  const { pixels, width, height } = drawn(eveningLake);
  const LIGHT = Object.fromEntries(PHOTOS.map((name) => [name, lightText(lightMapOf(pixels, width, height))]));
  const house = () => fakeFiles(PHOTOS.map((name) => ({ name })), {}, LIGHT);
  /** The photos that are reckoned with now: where each lies, and whether it is known how light it is. */
  const reckoned = () => vi.mocked(livePlan).mock.lastCall![0].photos.map(({ id, under, light }) => [id, under, light !== null]);
  const idOf = (files: ReturnType<typeof fakeFiles>, name: string) => files.view().files.find((file) => file.name === name)!.id;
  /** What is asked how light a photo is gives nothing, until the hub can be reached again. */
  const unreachable = (files: ReturnType<typeof fakeFiles>) => {
    const real = files.light.getMockImplementation()!;
    files.light.mockImplementation(async () => null);
    return () => { files.light.mockImplementation(real); files.say({}); };
  };
  const BEHIND = theme('a1', { ...SKY, values: { both: { 'page-photo': 'asset:avondmeer', 'page-veil': '45%' } } });
  const ofPage = (files: ReturnType<typeof fakeFiles>): Options =>
    ({ themes: [BEHIND], house: { theme: BEHIND.id, mode: 'light' }, live: { themes: { [BEHIND.id]: { seed: { source: 'sky', colours: { night: '#e08a4f' } } } } }, more: { files } });

  test('holds back a colour that cannot be read on it, also when how light it is came only at a later try', async () => {
    const fresh = await start(ofPage(house()));
    const held = page();
    fresh.app.remove();
    const files = house();
    const back = unreachable(files);
    const s = await start(ofPage(files));
    expect(page().base).not.toBe(held.base);
    await s.act(back);
    expect(page()).toEqual(held);
    expect(reckoned()).toEqual([[idOf(files, 'avondmeer'), 'page', true]]);
  });

  test('is reckoned with behind a section as well, in a window over the page too, but not where it is not drawn or has a colour of its own', async () => {
    const files = house();
    const back = unreachable(files);
    const layout = hubLayout([
      overview([
        ownSection('own:a', [sensorTile('t-heat', 'garden-outside')], { backdrop: backdrop('strand') }),
        ownSection('own:c', [sensorTile('t-bare', 'garden-outside')], { backdrop: backdrop('avondmeer'), frame: false }),
        ownSection('own:d', [sensorTile('t-own', 'garden-outside')], { backdrop: backdrop('avondmeer') }),
      ]),
      board('d-2', [ownSection('own:b', [sensorTile('t-there', 'garden-outside')], { backdrop: backdrop('bos') })], { name: 'Boven' }),
    ]);
    const s = await start({ live: { house: { seed: BY_SKY } }, layout, more: { files } });
    await s.act(() => s.inside.controller.setSectionSeed('own:d', '#aa3355'));
    const [beach, forest] = [idOf(files, 'strand'), idOf(files, 'bos')];
    expect(reckoned()).toEqual([[beach, 'section', false]]);
    await s.act(back);
    expect(reckoned()).toEqual([[beach, 'section', true]]);
    await s.act(() => s.inside.openPopup({ boardId: 'd-2' }));
    expect(reckoned()).toEqual([[beach, 'section', true], [forest, 'section', true]]);
  });

  test('is reckoned with on the cards of the rooms, while those are there', async () => {
    const files = house();
    const s = await start({ live: { house: { seed: BY_SKY } }, layout: { ...LAYOUT(), roomPhotos: { living: roomPhoto('strand') } }, more: { files } });
    expect(reckoned()).toEqual([]);
    await s.act(() => s.inside.controller.openBoard(ROOMS_ID));
    expect(reckoned()).toEqual((['card', 'card-lit'] as const).map((under) => [idOf(files, 'strand'), under, true]));
  });
});

describe('what somebody chooses', () => {
  test('the panel has what the choice in it follows, whatever this dashboard or high contrast shows', async () => {
    const s = await start({ live: { house: { seed: BY_SKY }, themes: { [SKY.id]: { seed: BY_LAMP } } }, boards: { overview: SKY.id }, device: { helder: true } });
    await s.openTheme();
    const { follow, live, liveOff, starters, snapshot } = s.panel();
    expect({ follow, live, liveOff: liveOff === true, starters }).toEqual({ follow: { value: BY_SKY, lamp: null, place: 'house' }, live: s.state().look.live, liveOff: false, starters: true });
    expect(snapshot!.devices[LAMP]).toBeDefined();
    await s.act(() => s.inside.controller.setDeviceLook({ helder: false }));
    expect(s.panel().stand).toEqual({ from: 'night', to: 'night', share: 0 });
  });

  test('for the house goes to the hub, with the lamp in the layout beside the devices that are there', async () => {
    const s = await start({ layout: { ...LAYOUT(), houseSlots: { klok: { deviceId: 'garden-outside' } } } });
    await s.openTheme();
    const fixed = page();
    s.panel().dispatchEvent(new CustomEvent('look-follow', { detail: { place: 'house', seed: BY_LAMP } }));
    s.panel().dispatchEvent(new CustomEvent('look-lamp', { detail: { place: 'house', deviceId: LAMP } }));
    await settle(s.app);
    expect(s.sent.mock.calls).toEqual([[[{ liveHouse: { seed: BY_LAMP } }]]]);
    expect(s.state().layout.houseSlots).toEqual({ klok: { deviceId: 'garden-outside' }, lamp: { deviceId: LAMP } });
    expect(page().base).not.toBe(fixed.base);
    await s.send(s.panel(), 'look-follow', { place: 'theme', themeId: SKY.id, seed: { ...BY_LAMP, slot: 'eigen' } });
    await s.send(s.panel(), 'look-lamp', { place: 'theme', themeId: SKY.id, deviceId: OTHER_LAMP });
    expect(s.state().layout.themeSlots).toEqual({ [SKY.id]: { eigen: { deviceId: OTHER_LAMP } } });
  });

  test('for this device gives it a style of its own with what the house has, and one with a style of its own goes on with what the house follows', async () => {
    const live: LooksLive = { house: { seed: BY_LAMP } };
    const s = await start({ live, house: { theme: PLAIN.id, seed: '#335577' }, layout: { ...LAYOUT(), houseSlots: lampSlots() }, device: { followMode: false } });
    await s.openTheme();
    await s.send(s.panel(), 'look-follow', { place: 'device', seed: BY_SKY });
    expect([s.state().look.device, s.state().look.follow]).toMatchObject([{ followStyle: false, theme: PLAIN.id, seed: '#335577' }, { seed: BY_SKY }]);
    await s.act(() => s.inside.controller.followHouse());
    expect(s.state().look.follow).toBeNull();
    await s.send(s.panel(), 'look-target', { target: 'device' });
    expect([s.state().look.device.followStyle, s.state().look.follow]).toEqual([false, { seed: BY_LAMP, lamp: { deviceId: LAMP } }]);
    await s.act(() => s.inside.controller.followHouse());
    await s.send(s.panel(), 'look-choose', { target: 'device', theme: 'glas' });
    expect(s.state().look.follow).toEqual({ seed: BY_LAMP, lamp: { deviceId: LAMP } });
    await s.act(() => s.inside.controller.followHouse());
    // who chooses a fixed colour follows nothing
    await s.send(s.panel(), 'look-choose', { target: 'device', seed: '#aa3355' });
    expect([s.state().look.device.seed, s.state().look.follow]).toEqual(['#aa3355', null]);
    // a base colour is what the rest goes back to: one chosen later ends nothing
    await s.send(s.panel(), 'look-follow', { place: 'device', seed: BY_SKY });
    await s.send(s.panel(), 'look-choose', { target: 'device', seed: '#33aa55' });
    expect(s.state().look.follow).toEqual({ seed: BY_SKY });
    expect(s.sent).not.toHaveBeenCalled();
  });

  test('is told of when there is no room for it, and then nothing changed', async () => {
    const full = Object.fromEntries(Array.from({ length: 8 }, (_, at) => [`plek-${at}`, { deviceId: 'garden-outside' }]));
    const s = await start({ live: { house: { seed: BY_LAMP } }, layout: { ...LAYOUT(), houseSlots: full } });
    await s.openTheme();
    await s.send(s.panel(), 'look-lamp', { place: 'house', deviceId: LAMP });
    expect([s.told(), s.state().layout.houseSlots]).toEqual([expect.stringContaining('Dit past er niet meer bij'), full]);
    await s.send(s.panel(), 'look-follow', { place: 'theme', themeId: 't-00000000000000ff', seed: BY_SKY });
    expect([s.told(), s.state().look.live]).toEqual([expect.stringContaining('Dit past er niet meer bij'), { house: { seed: BY_LAMP } }]);
    expect(s.sent).not.toHaveBeenCalled();
  });

  test('is told of when a copy of a theme follows more than there is room for, and then there is no copy', async () => {
    const all = Array.from({ length: 30 }, (_, at) => theme(`${at + 10}`));
    const many: NonNullable<LooksLive['themes']> = {};
    for (const { id } of all) if (liveBytes({ themes: { ...many, [id]: EVERYTHING_LIVE } }) <= LIVE_LIMITS.docBytes) many[id] = EVERYTHING_LIVE;
    const [first] = all;
    const s = await start({ themes: [first!, ...all.slice(1).filter(({ id }) => id in many)], live: { themes: many } });
    await s.openTheme();
    const [{ look: before }, shown] = [s.state(), page()];
    await s.send(s.panel(), 'look-save', { file: theme('d4'), poor: 0, cssFrom: 'house', from: first!.id });
    expect([s.told(), s.state().look, page()]).toEqual([expect.stringContaining('Dit past er niet meer bij'), before, shown]);
    expect(s.sent).not.toHaveBeenCalled();
  });

  test('a copy of a theme takes along what that follows, with its devices; a theme that went has no devices any more at the next step', async () => {
    const s = await start({ live: { themes: { [SKY.id]: PAGE_BY_SKY } }, layout: { ...LAYOUT(), themeSlots: { [SKY.id]: lampSlots() } } });
    await s.openTheme();
    const copy = theme('d4', { ...SKY, id: 't-00000000000000d4' });
    await s.send(s.panel(), 'look-save', { file: copy, poor: 0, cssFrom: 'house', from: SKY.id });
    expect(s.state().look.live!.themes![copy.id]).toEqual(PAGE_BY_SKY);
    expect(s.state().layout.themeSlots).toEqual({ [SKY.id]: lampSlots(), [copy.id]: lampSlots() });
    await s.send(s.panel(), 'look-remove', { id: SKY.id });
    expect(Object.keys(s.state().layout.themeSlots!)).toHaveLength(2);
    await s.act(() => s.inside.controller.edit({ type: 'set-house-slots', slots: lampSlots() }));
    expect(Object.keys(s.state().layout.themeSlots!)).toEqual([copy.id]);
  });

  test.each(['tune', 'category', 'code'])('a copy that is tried out goes with the house as the theme it is made from does (%s)', async (icon) => {
    const shows = { themes: [SKY], house: { theme: SKY.id } };
    const still = await start(shows);
    const fixed = page();
    still.app.remove();
    const s = await start({ ...shows, live: { themes: { [SKY.id]: PAGE_BY_SKY } } });
    const living = page();
    expect(living.base).not.toBe(fixed.base);
    await s.openTheme();
    await s.act(() => s.panel().shadowRoot!.querySelector(`mh-icon[name="${icon}"]`)!.closest('mh-button')!.click());
    const trying = (): string | undefined => (s.app as unknown as { draftLook: ThemeFile | null }).draftLook?.id;
    expect([trying() === undefined, trying() === SKY.id, page()]).toEqual([false, false, living]);
    // it goes on with the house as well
    s.hub.weather = { ...(s.hub.weather as object), iconId: 'clear_day' };
    for (let step = 0; step < 5; step += 1) await s.later(20);
    expect([trying() === undefined, page().ground]).toEqual([false, '#9fcbee']);
    await s.act(() => { s.app.panel = 'none'; });
    expect(page().ground).toBe('#9fcbee');
  });

  test('the theme to begin with is kept under its name, used, and alive at once', async () => {
    const s = await start();
    await s.openTheme();
    await s.send(s.panel(), 'look-starter', { id: SKY_THEME.file.id });
    const { look } = s.state();
    expect([look.themes.at(-1)!.name, look.house!.theme, look.live!.themes]).toEqual(['Lucht', SKY_THEME.file.id, { [SKY_THEME.file.id]: SKY_THEME.live }]);
    expect(s.panel().follow).toMatchObject({ place: 'theme', value: SKY_THEME.live.seed });
  });

  test('a layout file that brings a colour ends what this device follows, and undoing that brings it back', async () => {
    const s = await start({ role: 'own' });
    const { text } = s.inside.controller.exportLayout(new Date())!;
    await s.act(() => s.inside.controller.setFollow('device', BY_SKY));
    await s.act(() => s.inside.controller.importLayout(text));
    expect(s.state().look.follow).toBeNull();
    await s.act(() => s.inside.controller.undo());
    expect(s.state().look.follow).toEqual({ seed: BY_SKY });
  });
});

describe('values of a theme that follow the house', () => {
  const RED = '#f6d5d5';
  const by = (value: LiveValue): LooksLive => ({ themes: { [SKY.id]: { both: { 'page-bg': value } } } });
  const RAINY: LiveValue = { source: 'weather', colours: { rain: RED } };
  const HEAT: LiveValue = { source: 'value', colours: { low: '#dbe8f5', high: RED }, slot: 'buiten', prop: 'measure_temperature', from: 0, to: 25 };
  const shows = { house: { theme: SKY.id } };
  const heardOf = (s: { app: MhApp }) => vi.spyOn((s.app as unknown as { store: { subscribeDevice(id: string, run: () => void): () => void } }).store, 'subscribeDevice');
  const says = (s: Awaited<ReturnType<typeof start>>, deviceId: string, capabilityId: string, value: number) => s.act(() => s.hub.emit({ type: 'capability', deviceId, capabilityId, value, at: null }));

  test('the weather is heard for it, and only then', async () => {
    const plain = await start(shows);
    const fixed = page();
    expect(plain.hub.readWeather).not.toHaveBeenCalled();
    plain.app.remove();
    const s = await start({ ...shows, live: by(RAINY) });
    expect([s.hub.readWeather.mock.calls.length > 0, page()]).toEqual([true, fixed]);
    s.hub.weather = { ...(s.hub.weather as object), iconId: 'rain', when: new Date(NOON + 90 * MINUTE).toISOString() };
    for (let i = 0; i < 3; i += 1) await s.later(61);
    expect([page().ground, page().base]).toEqual([RED, fixed.base]);
  });

  test('a season asks for nothing, and in the south it is the other one', async () => {
    const summer: LiveValue = { source: 'season', colours: { summer: RED } };
    vi.setSystemTime(Date.parse('2026-07-20T12:00:00Z'));
    const s = await start({ ...shows, live: by(summer) });
    expect([page().ground, s.hub.readWeather.mock.calls]).toEqual([RED, []]);
    const settings = () => deep(s.app, 'mh-settings-panel') as HTMLElement & { south: boolean | undefined };
    await s.act(() => { s.app.panel = 'settings'; });
    expect(settings().south).toBe(false);
    await s.send(settings(), 'south-change', { on: true });
    expect([s.sent.mock.calls.at(-1), settings().south, page().ground === RED]).toEqual([[[{ liveHouse: { south: true } }]], true, false]);
  });

  test('a device that may only use has no say about the south', async () => {
    const s = await start({ role: 'use' });
    await s.act(() => { s.app.panel = 'settings'; });
    expect((deep(s.app, 'mh-settings-panel') as HTMLElement & { south: boolean | undefined }).south).toBeUndefined();
  });

  test('a number of the device in its place is heard of that device alone, until nothing follows it any more', async () => {
    const s = await start({ ...shows, themes: [SKY, PLAIN], layout: { ...LAYOUT(), themeSlots: { [SKY.id]: { buiten: { deviceId: 'garden-outside' } } } } });
    const heard = heardOf(s);
    await says(s, 'garden-outside', 'measure_temperature', 0);
    await s.act(() => s.inside.controller.saveTheme(SKY, 'house', false, by(HEAT).themes![SKY.id]));
    expect([...new Set(heard.mock.calls.map(([id]) => id))]).toEqual(['garden-outside']);
    expect(page().ground).toBe('#dbe8f5');
    await says(s, 'garden-outside', 'measure_temperature', 25);
    await s.later(1);
    expect(page().ground).toBe(RED);
    await s.act(() => s.inside.controller.setHouse({ theme: PLAIN.id }));
    const before = page();
    await says(s, 'garden-outside', 'measure_temperature', 0);
    await s.later(1);
    expect(page()).toEqual(before);
  });

  test('what the house has left of its sun is followed as well', async () => {
    const s = await start({ ...shows, live: by({ source: 'value', colours: { low: '#dbe8f5', high: RED }, prop: 'net', from: -100_000, to: -99_000 }) });
    expect(page().ground).toBe(RED);
  });

  test('the light in its place gives its colour, also to CSS that reads it by its name', async () => {
    const css = theme('a1', { ...SKY, id: SKY.id, css: { version: 2, text: '::part(tile) { color: var(--live-lamp-sfeer) }' } });
    const s = await start({ ...shows, themes: [css, PLAIN], live: by({ source: 'lamp', colours: {}, slot: 'sfeer' }), layout: { ...LAYOUT(), themeSlots: { [SKY.id]: { sfeer: { deviceId: LAMP } } } } });
    const blue = [page().ground, pageValue('--live-lamp-sfeer')];
    await s.lamp('light_hue', 0.02);
    await s.later(1);
    const red = [page().ground, pageValue('--live-lamp-sfeer')];
    expect([red[0] === blue[0], red[1] === blue[1], blue.includes(''), red.includes('')]).toEqual([false, false, false, false]);
  });

  test('a template of the theme that reads the light in its place has it there, and with no other template', async () => {
    const library = fakeTemplates();
    const text = '<template name="Lamp" for="light"><slot name="sfeer" label="Lamp" for="light"/><css>.blok { color: var(--live-lamp-sfeer) }</css><face size="small wide"><name class="blok"/></face></template>';
    const s = await start({ ...shows, more: { templates: library }, layout: { ...LAYOUT(), themeSlots: { [SKY.id]: { sfeer: { deviceId: LAMP } } } } });
    await s.act(() => library.change([{ save: { id: 'tpl-aaaaaaaaaaaaaaaa', text } }]));
    expect(pageValue('--live-lamp-sfeer')).toBe('');
    await s.act(() => library.change([{ kinds: { theme: SKY.id, kinds: { light: 'tpl-aaaaaaaaaaaaaaaa' } } }]));
    expect(pageValue('--live-lamp-sfeer')).not.toBe('');
  });

  test('the theme panel gets the house, its weather and the devices in the places, and a moment that is tried out is on the page until the panel closes', async () => {
    const themeSlots = { [SKY.id]: { sfeer: { deviceId: LAMP } } };
    const s = await start({ ...shows, live: by(RAINY), layout: { ...LAYOUT(), themeSlots } });
    await s.openTheme();
    const { house } = s.panel();
    expect([house!.ctx, house!.slots, house!.weather !== null, house!.lamps!(SKY.id)]).toEqual([s.inside.ctx, themeSlots, true, []]);
    const living = page();
    const live = by(RAINY).themes![SKY.id]!;
    await s.send(s.panel(), 'look-preview', { file: SKY, cssFrom: 'house', live, trial: null });
    expect(page().ground).not.toBe(RED);
    await s.send(s.panel(), 'look-preview', { file: SKY, cssFrom: 'house', live, trial: { layer: 'both', name: 'page-bg', moment: 'rain' } });
    expect(page().ground).toBe(RED);
    await s.act(() => { s.app.panel = 'none'; });
    expect(page()).toEqual(living);
    // and nothing of it is left for the next one
    await s.openTheme();
    await s.send(s.panel(), 'look-preview', { file: SKY, cssFrom: 'house', live, trial: null });
    expect(page().ground).not.toBe(RED);
  });

  test('a light or a number that is chosen for a theme that is being made colours the page before it is kept, and not after it is thrown away', async () => {
    const s = await start({ ...shows, role: 'edit' });
    await s.openTheme();
    const before = pageValue('--tile-on-bg');
    const file = theme('d5', { seed: SKY.seed!, userSeed: false });
    const live: LiveTheme = { both: { 'tile-on-bg': { source: 'lamp', colours: {}, slot: 'sfeer' } } };
    const trying = (slots: Slots, follows = live) => s.send(s.panel(), 'look-preview', { file, cssFrom: 'house', from: SKY.id, live: follows, slots, trial: null });
    await trying({});
    const fixed = pageValue('--tile-on-bg');
    await trying({ sfeer: { deviceId: LAMP } });
    const blue = pageValue('--tile-on-bg');
    expect(blue).not.toBe(fixed);
    // a number of a sensor, at the end of its scale
    await trying({ buiten: { deviceId: 'garden-outside' } }, { both: { 'page-bg': { source: 'value', slot: 'buiten', prop: 'measure_temperature', from: -60, to: -50, colours: { low: '#ffffff', high: '#f0f0ff' } } } });
    expect([pageValue('--page-bg'), pageValue('--tile-on-bg')]).toEqual(['#f0f0ff', fixed]);
    await s.send(s.panel(), 'look-preview', { file: null });
    expect([pageValue('--tile-on-bg'), s.state().layout.themeSlots]).toEqual([before, undefined]);
  });

  test('the weather is heard as soon as a theme that is being made follows it', async () => {
    const s = await start(shows);
    await s.openTheme();
    expect(s.hub.readWeather).not.toHaveBeenCalled();
    await s.send(s.panel(), 'look-preview', { file: SKY, cssFrom: 'house', live: by(RAINY).themes![SKY.id], trial: null });
    expect([s.hub.readWeather.mock.calls.length > 0, s.panel().house!.weather !== null]).toEqual([true, true]);
  });

  test('a theme is kept with what it follows and its devices, nothing being nothing', async () => {
    const s = await start(shows);
    await s.openTheme();
    const live = by(HEAT).themes![SKY.id]!;
    const slots = { buiten: { deviceId: 'garden-outside' } };
    const made = theme('d4', { ...SKY, id: 't-00000000000000d4' });
    await s.send(s.panel(), 'look-save', { file: made, poor: 0, cssFrom: 'house', from: SKY.id, live, slots });
    expect([s.state().look.live!.themes, s.state().layout.themeSlots]).toEqual([{ [made.id]: live }, { [made.id]: slots }]);
    await s.send(s.panel(), 'look-save', { file: made, poor: 0, cssFrom: 'house', from: made.id, live: null, slots: {} });
    expect([s.state().look.live?.themes, s.state().layout.themeSlots?.[made.id]]).toEqual([undefined, undefined]);
  });

  test('a theme that follows too much is told of, and nothing changed', async () => {
    const s = await start(shows);
    await s.openTheme();
    const made = theme('d4');
    const much = { ...EVERYTHING_LIVE, light: { 'page-bg': RAINY }, dark: { 'page-bg': RAINY } };
    await s.send(s.panel(), 'look-save', { file: made, poor: 0, cssFrom: 'house', from: SKY.id, live: much, slots: { buiten: { deviceId: 'garden-outside' } } });
    expect([s.state().look.themes.some(({ id }) => id === made.id), s.state().layout.themeSlots, s.told()]).toEqual([false, undefined, expect.stringContaining(s.inside.ctx.t('follow.failed'))]);
  });
});

test('off the page nothing is heard or worked out any more, and back on it all of it is there again', async () => {
  const s = await start({ live: { house: { seed: BY_SKY } } });
  const living = page();
  s.app.remove();
  const calls = [vi.mocked(applyThemeTo).mock.calls.length, s.hub.readWeather.mock.calls.length];
  s.hub.weather = { ...(s.hub.weather as object), iconId: 'clear_day' };
  vi.setSystemTime(NOON + 40 * MINUTE);
  document.dispatchEvent(new Event('visibilitychange'));
  await settle(s.app);
  expect([vi.mocked(applyThemeTo).mock.calls.length, s.hub.readWeather.mock.calls.length]).toEqual(calls);
  vi.setSystemTime(NOON);
  s.hub.weather = { ...(s.hub.weather as object), iconId: 'clear_night' };
  document.body.append(s.app);
  await settle(s.app);
  expect(page()).toEqual(living);
});

test.each([FOLLOW_KEY, LIVE_LOOKS_KEY])('another tab that writes %s is heard', async (key) => {
  const { browserEnvironment } = await import('../../../src/ui/app/app');
  const [environment, changed] = [browserEnvironment(), vi.fn()];
  const stop = environment.watchStored!(changed);
  window.dispatchEvent(Object.assign(new Event('storage'), { key }));
  stop();
  window.dispatchEvent(Object.assign(new Event('storage'), { key }));
  expect([changed.mock.calls.length, environment.followStore]).toEqual([1, expect.objectContaining({ load: expect.any(Function) as unknown })]);
});
