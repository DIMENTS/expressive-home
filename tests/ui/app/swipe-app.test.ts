// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import { toSnapshot } from '../../../src/homey/map';
import type { HomeySnapshot } from '../../../src/homey/types';
import { OVERVIEW_ID, roomBoardId, ROOMS_ID, type HubLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import { SWIPE_KEY, SWIPE_TIP_KEY, type AppEnvironment, type MhApp } from '../../../src/ui/app/app';
import type { UiContext } from '../../../src/ui/app/context';
import { REBUILD_QUIET_MS } from '../../../src/ui/app/controller';
import type { Wall } from '../../../src/ui/app/wall';
import type { MhSettingsPanel } from '../../../src/ui/panels/settings-panel';
import type { MhTakeLists } from '../../../src/ui/panels/take-lists';
import type { MhFloatMenu } from '../../../src/ui/parts/float-menu';
import type { MhBoardSketch } from '../../../src/ui/screens/board-sketch';
import { SWIPE_SETTLE_MS } from '../../../src/ui/screens/dashboard-screen';
import type { WallAction } from '../../../src/wall/message';
import { defaultWall } from '../../../src/wall/settings';
import type { Variable } from '../../../src/widgets/logic';
import { loadApp, windowsSeen, type SeenWindow } from '../../helpers/app';
import { cameras } from '../../helpers/cameras';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { fakeFiles } from '../../helpers/files';
import { board, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../../helpers/layout';
import { listTile } from '../../helpers/lists';
import '../../helpers/quick-style';
import '../../helpers/shadow-focus';

// Swiping to another dashboard, in the whole app: on which screens, in which order, and never under something that is open.

/** What the browser says of the screen: the window is as narrow as a phone, a finger is the main pointer, and less movement is asked for. */
const sees = { narrow: true, finger: true, still: true };
const listeners = new Set<() => void>();
const media = (query: string) => ({
  media: query,
  get matches() { return query === '(width < 600px)' ? sees.narrow : query === '(pointer: coarse)' ? sees.finger : query.includes('prefers-reduced-motion') && sees.still; },
  addEventListener: (_type: string, listener: () => void) => { if (query === '(width < 600px)') listeners.add(listener); },
  removeEventListener: (_type: string, listener: () => void) => { listeners.delete(listener); },
});

/** The height of the page is put back by the browser, which counts as scrolling: nothing here is about that. */
const scrollTo = vi.fn();
/** Opened before and closed again: what these tests ask of them, they ask of a closed window. */
const SEEN: readonly SeenWindow[] = ['mh-settings-panel', 'mh-news-panel', 'mh-wall-panel', 'mh-backdrop-panel', 'mh-theme-panel'];
beforeAll(loadApp, 60_000);
beforeEach(() => {
  Object.assign(sees, { narrow: true, finger: true, still: true });
  listeners.clear();
  scrollTo.mockClear();
  vi.stubGlobal('matchMedia', media);
  vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('screen', { width: 390, height: 844 });
  vi.stubGlobal('scrollTo', scrollTo);
  window.localStorage.clear();
});
afterEach(() => {
  document.body.replaceChildren();
  window.location.hash = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = async (app: MhApp) => { for (let i = 0; i < 6; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };

const lamp = (id: string) => tileLayout({ kind: 'light', id, deviceId: 'living-ceiling', size: 'wide', dimCapabilityId: 'dim', onoffCapabilityId: 'onoff' });
/** Shown while it is hotter outside than it ever is. */
const NEVER = [{ value: { deviceId: 'garden-outside', capabilityId: 'measure_temperature' }, above: 90 }];
/** Three in the bar with the rooms after them, and one for pop-ups that does not stand there. */
const house = (): HubLayout => hubLayout([
  overview([ownSection('own:a', [lamp('t-lamp')])]),
  board('d-pop', [ownSection('own:pop', [sensorTile('t-pop', 'garden-outside')], { name: 'Buitenlucht' })], { name: 'Pop-ups', inBar: false }),
  board('d-up', [
    ownSection('own:sleep', [lamp('t-sleep')], { name: 'Slapen', icon: 'bed' }),
    ownSection('own:hot', [lamp('t-hot')], { name: 'Hittegolf', show: NEVER }),
    ownSection('own:lamps', [lamp('t-l1'), lamp('t-l2')], { name: 'Verlichting', title: { text: '{count} lampen om {time}' } }),
  ], { name: 'Boven' }),
  board('d-out', [ownSection('own:out', [listTile('t-list')])], { name: 'Tuin' }),
]);

const snapshotOf = (): HomeySnapshot => {
  const raw = toSnapshot(houseRaw('nl'));
  const door = cameras.doorbellDual({ name: 'Voordeur' });
  return { ...raw, devices: { ...raw.devices, [door.id]: door }, homeyId: HOMEY_ID, scopes: ['homey'] };
};

interface Options { example?: boolean; layout?: HubLayout; role?: 'use' | 'edit'; wall?: Partial<ReturnType<typeof defaultWall>>; startBoard?: string }
/** What a test reaches for of the app itself: how something opens that nothing on this page opens. */
interface Inside {
  ctx: UiContext;
  wall: Wall;
  mayRest(): boolean;
}

let clock = 0;

async function start({ example = false, layout = house(), role = 'edit', wall = {}, startBoard }: Options = {}) {
  const hub = fakeHub(snapshotOf());
  const config = memoryConfig(example ? null : { homeyId: HOMEY_ID, apiKey: 'k' });
  config.stored().layouts = { [HOMEY_ID]: layout };
  config.stored().wall = { ...defaultWall(), ...wall };
  if (startBoard) config.stored().startBoard = startBoard;
  let act: (action: WallAction) => boolean = () => false;
  const app = document.createElement('mh-app') as MhApp;
  windowsSeen(app, ...SEEN);
  const environment: AppEnvironment = {
    // the example house is there without the app on a hub
    configStore: config, createRealClient: () => hub, createDemoClient: () => hub,
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms === REBUILD_QUIET_MS ? 0 : ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'], files: fakeFiles([]),
    ...(example ? {} : { served: {
      pair: async () => 'ok' as const, mayArrange: () => role !== 'use', knownRole: () => role, onConflict: () => {}, onUnsaved: () => {}, onNight: () => {}, onNewBuild: () => {},
      settled: () => true, reload: () => {}, scanned: () => null, onScanned: () => {}, kind: () => 'phone' as const, canViewCameras: () => true, onCameras: () => () => {},
      wall: { set: () => {}, onAction: (listener: (action: WallAction) => boolean) => { act = listener; }, tryOff: async () => null, onName: () => {} },
    } }),
  };
  app.environment = environment;
  // whoever listens to fingers on the page tells the browser itself what it does with one
  const listening = new Map<EventTarget, number>();
  const [listen, stop] = [HTMLElement.prototype.addEventListener, HTMLElement.prototype.removeEventListener];
  const count = (target: EventTarget, type: string, by: number): void => { if (type === 'touchmove' && target instanceof HTMLElement && target.localName === 'main') listening.set(target, (listening.get(target) ?? 0) + by); };
  vi.spyOn(HTMLElement.prototype, 'addEventListener').mockImplementation(function (this: HTMLElement, ...args: Parameters<HTMLElement['addEventListener']>) { count(this, args[0], 1); listen.apply(this, args); });
  vi.spyOn(HTMLElement.prototype, 'removeEventListener').mockImplementation(function (this: HTMLElement, ...args: Parameters<HTMLElement['removeEventListener']>) { count(this, args[0], -1); stop.apply(this, args); });
  document.body.append(app);
  await settle(app);
  if (example) {
    deep(app, 'mh-connect-screen').dispatchEvent(new CustomEvent('demo', { detail: { which: 'house' } }));
    await settle(app);
  }

  const screen = () => deep(app, 'mh-dashboard');
  const main = () => screen().shadowRoot!.querySelector<HTMLElement>('main')!;
  const point = (type: string, x: number): void => {
    const event = new PointerEvent(type, { clientX: x, clientY: 300, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, bubbles: true, composed: true, cancelable: true });
    Object.defineProperty(event, 'timeStamp', { value: clock });
    main().dispatchEvent(event);
  };
  /** A finger that goes far enough to the left, or to the right, and is not lifted. */
  const drag = async (to: 'left' | 'right') => {
    const [from, step] = to === 'left' ? [350, -20] : [40, 20];
    clock += 10_000;
    point('pointerdown', from);
    for (let i = 1; i <= 10; i += 1) {
      clock += 15;
      point('pointermove', from + step * i);
    }
    await settle(app);
    return from + step * 10;
  };
  const sketch = () => screen().shadowRoot!.querySelector<MhBoardSketch>('mh-board-sketch');
  const tip = () => screen().shadowRoot!.querySelector<HTMLElement>('mh-swipe-tip');
  const send = async (target: EventTarget, type: string, detail?: unknown) => { target.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); await settle(app); };
  return {
    app, hub, config, screen, point, drag, sketch, tip, send,
    /** "Begrepen", with a finger. */
    known: async () => { deep(tip()!, 'button').click(); await settle(app); },
    inside: app as unknown as Inside,
    act: async (action: WallAction) => { expect(act(action)).toBe(true); await settle(app); },
    at: () => app.state.boardId,
    /** What stands in the bar, in its order. */
    bar: () => [...deep(app, 'mh-nav-bar').shadowRoot!.querySelectorAll('.boards button .name')].map((name) => name.textContent),
    lift: async (x: number) => { point('pointerup', x); await settle(app); },
    swipe: async (to: 'left' | 'right') => { point('pointerup', await drag(to)); await settle(app); },
    /** Whether a finger that goes across takes the page along now; it is taken away again. */
    takes: async () => {
      await drag('left');
      const took = sketch()?.label ?? null;
      point('pointercancel', 150);
      await settle(app);
      return took;
    },
    listening: () => [...listening.values()].reduce((sum, count) => sum + count, 0),
    turn: async (narrow: boolean) => {
      sees.narrow = narrow;
      for (const listener of [...listeners]) listener();
      await settle(app);
    },
    stored: () => JSON.stringify(config.stored().layouts),
    saves: () => vi.mocked(config.save).mock.calls.length,
  };
}
type App = Awaited<ReturnType<typeof start>>;

describe('on a phone', () => {
  test('swiping is on without a choice: a finger to the left opens the next dashboard, and there is no need to tell about it any more', async () => {
    sees.still = false;
    const s = await start();
    expect([s.at(), window.localStorage.getItem(SWIPE_TIP_KEY), s.listening()]).toEqual([OVERVIEW_ID, null, 1]);
    const before = [s.stored(), s.saves()];
    scrollTo.mockClear();
    const x = await s.drag('left');
    expect([s.sketch()!.label, s.sketch()!.ready, s.at(), window.localStorage.getItem(SWIPE_TIP_KEY)]).toEqual(['Boven', true, OVERVIEW_ID, null]);
    await s.lift(x);
    await new Promise((done) => setTimeout(done, SWIPE_SETTLE_MS + 20));
    await settle(s.app);
    expect([s.at(), s.sketch(), window.localStorage.getItem(SWIPE_TIP_KEY)]).toEqual(['d-up', null, 'seen']);
    // from its beginning, and nothing of it is for the hub
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    expect([s.stored(), s.saves()]).toEqual(before);
    expect(s.hub.setCapability).not.toHaveBeenCalled();
  });

  test('one that is not far enough changes nothing, and tells nothing', async () => {
    const s = await start();
    expect(await s.takes()).toBe('Boven');
    expect([s.at(), window.localStorage.getItem(SWIPE_TIP_KEY)]).toEqual([OVERVIEW_ID, null]);
  });

  test('the order is that of the bar, with the rooms last; it does not go round', async () => {
    const s = await start();
    const seen = [s.at()];
    for (let i = 0; i < 4; i += 1) {
      await s.swipe('left');
      seen.push(s.at());
    }
    expect(seen).toEqual([OVERVIEW_ID, 'd-up', 'd-out', ROOMS_ID, ROOMS_ID]);
    expect(s.bar()).toEqual(['Overzicht', 'Boven', 'Tuin', 'Kamers']);
    await s.swipe('right');
    expect(s.at()).toBe('d-out');
  });

  test('without the rooms in the bar the last dashboard is the last', async () => {
    const s = await start({ layout: { ...house(), rooms: false }, startBoard: 'd-out' });
    await s.swipe('left');
    expect([s.at(), s.bar()]).toEqual(['d-out', ['Overzicht', 'Boven', 'Tuin']]);
    await s.swipe('right');
    expect(s.at()).toBe('d-up');
  });

  test('a dashboard outside the bar has nothing beside it, and nor does a room', async () => {
    const s = await start();
    for (const id of ['d-pop', roomBoardId('living')]) {
      await s.send(s.screen(), 'navigate', { to: `board:${id}` });
      expect([s.at(), await s.takes()]).toEqual([id, null]);
      await s.swipe('right');
      expect(s.at()).toBe(id);
    }
    await s.send(s.screen(), 'navigate', { to: `board:${OVERVIEW_ID}` });
    expect(await s.takes()).toBe('Boven');
  });

  test('also with only the right to use it', async () => {
    const s = await start({ role: 'use' });
    await s.swipe('left');
    expect(s.at()).toBe('d-up');
  });
});

describe('it is told once', () => {
  const seen = () => window.localStorage.getItem(SWIPE_TIP_KEY);

  test('until "Begrepen", and never again on this phone', async () => {
    const s = await start();
    expect([deepText(s.tip()!).includes('Veeg naar links of rechts voor een ander dashboard.'), seen()]).toEqual([true, null]);
    const before = [s.stored(), s.saves()];
    await s.known();
    expect([s.tip(), seen(), s.at()]).toEqual([null, 'seen', OVERVIEW_ID]);
    // only here: nothing of it is for the hub
    expect([s.stored(), s.saves()]).toEqual(before);
    expect(await s.takes()).toBe('Boven');
    s.app.remove();
    vi.restoreAllMocks();
    const again = await start();
    expect([again.tip(), await again.takes()]).toEqual([null, 'Boven']);
  });

  test('or until the first time somebody does it; when the page comes back it stays', async () => {
    const s = await start();
    expect(await s.takes()).toBe('Boven');
    expect([s.tip() !== null, seen()]).toEqual([true, null]);
    await s.swipe('left');
    expect([s.at(), s.tip(), seen()]).toEqual(['d-up', null, 'seen']);
    await s.swipe('right');
    expect([s.at(), s.tip()]).toEqual([OVERVIEW_ID, null]);
  });

  test('going there with the bar is not swiping: it stands on every dashboard, and not where nothing is beside it', async () => {
    const s = await start();
    for (const [id, told] of [['d-out', true], [ROOMS_ID, true], ['d-pop', false], [roomBoardId('living'), false], ['d-up', true]] as const) {
      await s.send(s.screen(), 'navigate', { to: `board:${id}` });
      expect([s.at(), s.tip() !== null]).toEqual([id, told]);
    }
    expect(seen()).toBeNull();
  });

  test('not with one dashboard and no rooms, where there is nowhere to go', async () => {
    const s = await start({ layout: { ...hubLayout([overview([ownSection('own:a', [lamp('t-lamp')])])]), rooms: false } });
    expect([s.at(), s.tip(), await s.takes()]).toEqual([OVERVIEW_ID, null, null]);
  });

  test('not while tiles are made wider or narrower', async () => {
    const s = await start();
    await s.send(s.screen(), 'start-sizing');
    expect([deepAll(s.app, 'mh-sizing-bar').length, s.tip()]).toEqual([1, null]);
    await s.send(s.screen(), 'sizing-done');
    expect(s.tip()).not.toBeNull();
  });

  test('a browser that keeps nothing forgets it only when the page is loaded anew', async () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new Error('refused'); });
    const s = await start();
    await s.known();
    expect(s.tip()).toBeNull();
    await s.send(s.screen(), 'navigate', { to: 'board:d-out' });
    expect([s.at(), s.tip()]).toEqual(['d-out', null]);
  });
});

describe('what shows of the dashboard that comes', () => {
  test('its name and its sections as they stand there now: with the values in their titles, and without one that is hidden', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 5, 2, 9, 15) });
    const s = await start();
    vi.setSystemTime(new Date(2026, 5, 2, 10, 42));
    await s.drag('left');
    expect(s.sketch()!.sketch).toEqual({ name: 'Boven', heads: [{ icon: 'bed', title: 'Slapen' }, { icon: expect.any(String), title: '2 lampen om 10:42' }] });
  });

  test('a section that does not belong on this screen counts what is there of it, as it will on the page', async () => {
    const s = await start();
    vi.spyOn((s.app as unknown as Inside).ctx.smart!, 'sectionOnly').mockImplementation((id) => (id === 'own:lamps' ? new Set(['t-l2']) : null));
    await s.drag('left');
    expect(s.sketch()!.sketch.heads.map((head) => head.title)).toEqual(['Slapen', expect.stringMatching(/^1 lampen om /)]);
  });

  test.each([[true, true], [false, undefined]])('a title that says whether something is locked is marked for a theme with letters of its own: %s', async (ownLetters, real) => {
    const door = ownSection('own:door', [lamp('t-door')], { name: 'Deur', title: { text: 'Op slot: {deur}', slots: { deur: { deviceId: 'hall-lock', capabilityId: 'locked' } } } });
    const s = await start({ layout: hubLayout([overview([ownSection('own:a', [lamp('t-lamp')])]), board('d-up', [door, ownSection('own:sleep', [lamp('t-sleep')], { name: 'Slapen' })], { name: 'Boven' })]) });
    const inside = s.app as unknown as Inside;
    inside.ctx = { ...inside.ctx, style: { iconFiles: {}, shape: null, ownLetters } };
    await s.drag('left');
    expect(s.sketch()!.sketch.heads.map((head) => [head.title, head.real])).toEqual([['Op slot: Ja', real], ['Slapen', undefined]]);
  });

  test('in the safe look a title is the plain name', async () => {
    window.location.hash = '#veilig';
    const s = await start();
    await s.drag('left');
    expect(s.sketch()!.sketch.heads.map((head) => head.title)).toEqual(['Slapen', 'Verlichting']);
  });

  test('of the rooms a card for each', async () => {
    const s = await start({ startBoard: 'd-out' });
    await s.drag('left');
    const { name, heads } = s.sketch()!.sketch;
    expect([name, heads[0], heads.length]).toEqual(['Kamers', { icon: 'weekend', title: 'Woonkamer' }, 8]);
  });
});

describe('where it is not', () => {
  const never = async (s: App) => {
    expect([await s.takes(), s.listening(), s.tip()]).toEqual([null, 0, null]);
    await s.swipe('left');
    expect([s.at(), window.localStorage.getItem(SWIPE_TIP_KEY)]).toEqual([OVERVIEW_ID, null]);
  };

  test('on a phone that switched it off', async () => {
    window.localStorage.setItem(SWIPE_KEY, 'off');
    await never(await start());
  });

  test('with the lock of a kiosk', async () => { await never(await start({ wall: { kiosk: true } })); });
  test('on a wall tablet, however small', async () => { await never(await start({ wall: { on: true } })); });

  test('in a narrow window on a laptop', async () => {
    sees.finger = false;
    vi.stubGlobal('screen', { width: 1920, height: 1080 });
    await never(await start());
  });

  test('in a narrow window on a tablet', async () => {
    vi.stubGlobal('screen', { width: 820, height: 1180 });
    await never(await start());
  });

  test('on a phone held sideways, with the bar beside the page; upright again it is there', async () => {
    const s = await start();
    expect(s.listening()).toBe(1);
    await s.turn(false);
    await never(s);
    await s.turn(true);
    expect([await s.takes(), s.listening()]).toEqual(['Boven', 1]);
  });
});

describe('switched off and on in the settings', () => {
  const settings = (s: App) => deep(s.app, 'mh-settings-panel') as MhSettingsPanel;
  const toggle = (s: App) => deepAll(settings(s), 'mh-switch').find((one) => one.getAttribute('label') === 'Vegen tussen dashboards');
  const press = async (s: App) => {
    await s.send(s.screen(), 'navigate', { to: 'settings' });
    deep(toggle(s)!, '[role="switch"]').click();
    await settle(s.app);
    const [on] = [settings(s).swipe];
    await s.send(settings(s), 'close');
    return on;
  };

  test('off it does nothing at once, on it works again, without loading the page anew', async () => {
    const s = await start();
    const before = [s.stored(), s.saves()];
    expect(await press(s)).toBe(false);
    expect([window.localStorage.getItem(SWIPE_KEY), await s.takes(), s.listening(), s.tip()]).toEqual(['off', null, 0, null]);
    await s.swipe('left');
    expect(s.at()).toBe(OVERVIEW_ID);
    expect(await press(s)).toBe(true);
    expect([window.localStorage.getItem(SWIPE_KEY), s.listening(), s.tip() !== null]).toEqual([null, 1, true]);
    await s.swipe('left');
    expect(s.at()).toBe('d-up');
    // only for this phone: nothing of it is for the hub
    expect([s.stored(), s.saves()]).toEqual(before);
  });

  test('also with only the right to use it', async () => {
    const s = await start({ role: 'use' });
    expect([await press(s), await s.takes()]).toEqual([false, null]);
  });

  test('also in the example house', async () => {
    const s = await start({ example: true });
    expect([s.app.state.phase, await s.takes()]).toEqual(['demo', 'Kamers']);
    expect([await press(s), await s.takes(), await press(s), await s.takes()]).toEqual([false, null, true, 'Kamers']);
  });

  test('a phone held sideways has it too, and it counts once it is upright', async () => {
    const s = await start();
    await s.turn(false);
    expect(await press(s)).toBe(false);
    await s.turn(true);
    expect(await s.takes()).toBeNull();
  });

  test('a browser that keeps nothing keeps it until the page is loaded anew', async () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new Error('refused'); });
    const s = await start();
    expect([await press(s), await s.takes(), await press(s), await s.takes()]).toEqual([false, null, true, 'Boven']);
  });

  test.each<[string, () => void, Options]>([
    ['a laptop', () => { Object.assign(sees, { narrow: false, finger: false }); vi.stubGlobal('screen', { width: 1920, height: 1080 }); }, {}],
    ['a narrow window on a laptop', () => { sees.finger = false; vi.stubGlobal('screen', { width: 1920, height: 1080 }); }, {}],
    ['a tablet', () => { sees.narrow = false; vi.stubGlobal('screen', { width: 1180, height: 820 }); }, {}],
    ['a wall tablet, however small', () => { sees.narrow = false; }, { wall: { on: true } }],
  ])('%s has no such switch', async (_what, screen, options) => {
    screen();
    const s = await start(options);
    await s.send(s.screen(), 'navigate', { to: 'settings' });
    expect([settings(s).open, settings(s).swipe, toggle(s)]).toEqual([true, null, undefined]);
  });
});

describe('never under something that is open', () => {
  const spec: WidgetTileSpec = { kind: 'widget', id: 't-w', widget: 'calendar', size: 'wide', settings: {} } as WidgetTileSpec;
  const variable = { id: 'v-1', name: 'Doel', type: 'number', value: 20 } as Variable;

  /** Every window, question and message the app can put over the page, and how it comes. */
  const OPENS: Record<string, (s: App) => unknown> = {
    'the settings': (s) => s.send(s.screen(), 'navigate', { to: 'settings' }),
    'the theme': (s) => s.send(s.screen(), 'navigate', { to: 'theme' }),
    'a theme of somebody else that comes in': async (s) => {
      await s.send(s.screen(), 'navigate', { to: 'theme' });
      Object.assign(deep(s.app, 'mh-theme-panel'), { view: { kind: 'import' } });
    },
    'a theme that is shared': async (s) => {
      await s.send(s.screen(), 'navigate', { to: 'theme' });
      Object.assign(deep(s.app, 'mh-theme-panel'), { view: { kind: 'share', id: 'rustig' } });
    },
    'the wall tablet': (s) => { s.app.panel = 'wall'; },
    'the settings of a tile': (s) => s.send(s.screen(), 'open-tile', { tileId: 't-lamp' }),
    'what is new': (s) => s.send(s.screen(), 'view-all'),
    'the name of a section': (s) => s.send(s.screen(), 'open-section-dialog', { sectionId: 'own:a', column: 'left' }),
    'a new dashboard': (s) => s.send(s.screen(), 'new-board'),
    'the greeting': (s) => s.send(s.screen(), 'board-action', { id: 'greeting' }),
    'the look of a dashboard': (s) => s.send(s.screen(), 'board-action', { id: 'look' }),
    'the photo behind a dashboard': (s) => { s.app.backdropOpen = { kind: 'board', dashboardId: OVERVIEW_ID }; },
    'the question which tile stays': (s) => { s.app.panelConfirm = { dashboardId: OVERVIEW_ID, arrangement: { kind: 'panel' }, tileId: 't-lamp', options: [] }; },
    'a question before something goes': (s) => s.send(s.screen(), 'board-action', { id: 'reset' }),
    'a question about something dangerous': (s) => s.send(s.app, 'confirm-danger', { deviceId: 'hall-lock', capabilityId: 'locked', value: false }),
    'a step of the first days': (s) => s.send(s.screen(), 'next-step', { step: 'pair' }),
    'a device, also with its camera over the whole screen': (s) => s.inside.ctx.actions.openDevice('living-ceiling'),
    'the calendar': (s) => s.inside.ctx.widgets!.openCalendar!(spec),
    'the maintenance': (s) => s.inside.ctx.widgets!.openCare!(spec),
    'a chart': (s) => s.inside.ctx.widgets!.openChart!(spec),
    'the moods': (s) => s.inside.ctx.widgets!.openMoods!(spec),
    'the variables': (s) => s.inside.ctx.widgets!.openLogic!(spec),
    'who is home': (s) => s.inside.ctx.widgets!.openPeople!(spec),
    'the timeline': (s) => s.inside.ctx.widgets!.openTimeline!(spec),
    'a number to fill in': (s) => { void s.inside.ctx.widgets!.askNumber!(variable); },
    'a pop-up': (s) => s.inside.ctx.popups!.open({ boardId: 'd-pop', sectionId: 'own:pop' }),
    'a message of a flow': (s) => s.act({ do: 'message', text: 'De was is klaar', for: 'ok' }),
    'a camera of a flow': (s) => s.act({ do: 'camera', deviceId: cameras.doorbellDual({}).id, for: 'ok' }),
    'the files of the house': (s) => s.send(s.app, 'open-files', { start: 'list' }),
    'a template that is being written': (s) => { s.app.templateOpen = { id: 'tpl-aaaaaaaaaaaaaaaa', text: '<template name="Strak" for="any"><face size="small wide"><name/></face></template>' }; },
    'the own widgets, to read their code': (s) => { s.app.editPanel = { kind: 'own' }; },
    'the workbench': (s) => { s.app.benchOpen = { new: true }; },
    'a floor plan that is drawn on': (s) => { s.app.planEdit = { boardId: OVERVIEW_ID, sectionId: 'own:plan' }; },
    'the whole list': (s) => s.inside.ctx.widgets!.lists!.open(listTile('t-list').spec as WidgetTileSpec),
    'taking lists along': async (s) => {
      // as in a browser that kept a list by itself
      Object.assign(s.app, { takes: true });
      s.app.requestUpdate();
      await settle(s.app);
      (deep(s.app, 'mh-take-lists') as MhTakeLists).open = true;
    },
    'the rest screen': (s) => { vi.spyOn(s.inside, 'mayRest').mockReturnValue(true); s.inside.wall.preview('day'); },
  };

  test.each(Object.entries(OPENS))('%s', async (_what, open) => {
    const s = await start();
    expect([await s.takes(), s.tip() !== null]).toEqual(['Boven', true]);
    await open(s);
    await settle(s.app);
    expect([await s.takes(), s.tip()]).toEqual([null, null]);
    await s.swipe('left');
    expect([s.at(), window.localStorage.getItem(SWIPE_TIP_KEY)]).toEqual([OVERVIEW_ID, null]);
  });

  test('the menu with what a tile does: the finger that closes it takes nothing along, and the next one does', async () => {
    const s = await start();
    const [tile, menu] = [deep(s.app, 'mh-light-tile'), deep(s.app, 'mh-float-menu') as MhFloatMenu];
    await s.send(tile, 'tile-menu', { anchor: deep(tile.shadowRoot!, '.more'), label: 'Wat de lamp doet', items: [{ id: 'window', label: 'Het venster openen', checked: null }], choose: vi.fn() });
    expect([menu.open, s.tip()]).toEqual([true, null]);
    // it is closed as soon as the finger comes down, and the page is drawn again before that goes on
    s.point('pointerdown', 350);
    await settle(s.app);
    expect(menu.open).toBe(false);
    for (let x = 330; x >= 150; x -= 20) s.point('pointermove', x);
    await settle(s.app);
    expect(s.sketch()).toBeNull();
    s.point('pointerup', 150);
    await settle(s.app);
    expect([s.at(), window.localStorage.getItem(SWIPE_TIP_KEY), s.tip() !== null]).toEqual([OVERVIEW_ID, null, true]);
    await s.swipe('left');
    expect(s.at()).toBe('d-up');
  });

  test('once it is closed, it is there again', async () => {
    const s = await start();
    await s.send(s.screen(), 'navigate', { to: 'settings' });
    await s.send(deep(s.app, 'mh-settings-panel'), 'close');
    expect(await s.takes()).toBe('Boven');
    s.inside.ctx.popups!.open({ boardId: 'd-pop', sectionId: 'own:pop' });
    await settle(s.app);
    await s.send(deep(s.app, 'mh-popup-screen'), 'close');
    expect(await s.takes()).toBe('Boven');
  });

  /** What only a wide window shows, such as that of a phone held sideways, and how it comes there. */
  const WIDE: [string, string, (s: App) => Promise<void>][] = [
    ['what is new', 'mh-news-panel', async (s) => {
      const known = snapshotOf().devices['garden-outside']!;
      for (const id of ['new-1', 'new-2']) s.hub.emit({ type: 'device', device: { ...known, id, name: `Nieuw ${id}` } });
      await settle(s.app);
      deep(deep(s.app, 'mh-news-card'), 'mh-button').click();
    }],
    ['the wall tablet', 'mh-wall-panel', async (s) => {
      await s.send(s.screen(), 'navigate', { to: 'settings' });
      await s.send(deep(s.app, 'mh-settings-panel'), 'open-wall');
    }],
    ['the photo behind a dashboard', 'mh-backdrop-panel', (s) => s.send(s.screen(), 'open-backdrop', { kind: 'board' })],
  ];

  test.each(WIDE)('%s, open when the phone is turned upright, is hidden there and in the way of nothing', async (_what, tag, open) => {
    const s = await start();
    // a window that is always about something is open while it is
    const panel = () => deep(s.app, tag) as HTMLElement & { open?: boolean; subject?: object | null };
    const lies = () => [(panel().open ?? panel().subject !== null) && !panel().hidden, (s.screen() as HTMLElement & { overlaid: boolean }).overlaid];
    await s.turn(false);
    await open(s);
    await settle(s.app);
    expect(lies()).toEqual([true, true]);
    await s.turn(true);
    expect([lies(), await s.takes(), s.tip() !== null]).toEqual([[false, false], 'Boven', true]);
    // sideways again it is where it was
    await s.turn(false);
    expect(lies()).toEqual([true, true]);
    await s.turn(true);
    // what opens meanwhile does lie over the page
    await s.send(s.screen(), 'navigate', { to: 'theme' });
    expect([await s.takes(), s.tip()]).toEqual([null, null]);
    await s.send(deep(s.app, 'mh-theme-panel'), 'close');
    expect(await s.takes()).toBe('Boven');
  });

  test('also not on another dashboard, opened with the bar', async () => {
    for (const [, , open] of WIDE) {
      const s = await start();
      await s.turn(false);
      await open(s);
      await settle(s.app);
      await s.turn(true);
      await s.send(s.screen(), 'navigate', { to: 'board:d-up' });
      expect([await s.takes(), s.tip() !== null]).toEqual(['Tuin', true]);
      await s.swipe('left');
      expect([s.at(), window.localStorage.getItem(SWIPE_TIP_KEY)]).toEqual(['d-out', 'seen']);
      s.app.remove();
      vi.restoreAllMocks();
      window.localStorage.clear();
    }
  });

  test('arranging goes on while the phone is held upright for a moment: nobody swipes away from it', async () => {
    const s = await start();
    await s.turn(false);
    await s.send(s.screen(), 'toggle-edit');
    await s.turn(true);
    expect([s.app.state.editing, deepAll(s.app, 'mh-edit-bar').length, await s.takes()]).toEqual([true, 0, null]);
    await s.turn(false);
    await s.send(s.screen(), 'done');
    await s.turn(true);
    expect([s.app.state.editing, await s.takes()]).toEqual([false, 'Boven']);
  });
});
