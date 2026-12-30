// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { HOLD_MS } from '../../../src/smart/clock';
import type { ScreenKind } from '../../../src/smart/screens';
import type { GestureAction, TapAction } from '../../../src/dashboard/types';
import { toSnapshot } from '../../../src/homey/map';
import type { HomeySnapshot } from '../../../src/homey/types';
import { OVERVIEW_ID, ROOMS_ID, type HubLayout, type SectionLayout, type TileLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import { ASK_MS, LIVE_KEY, SCREEN_KIND_KEY, SURE_MS, SWIPE_KEY, type AppEnvironment, type MhApp } from '../../../src/ui/app/app';
import type { UiContext } from '../../../src/ui/app/context';
import type { Controller } from '../../../src/ui/app/controller';
import type { Wall } from '../../../src/ui/app/wall';
import type { MhSettingsPanel } from '../../../src/ui/panels/settings-panel';
import type { MhShowPanel } from '../../../src/ui/panels/show-panel';
import type { MhTilePanel } from '../../../src/ui/panels/tile-panel';
import type { MhWidgetPanel } from '../../../src/ui/panels/widget-panel';
import { POPUP_CLOSE_MS } from '../../../src/ui/screens/popup-screen';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { MhFloatMenu } from '../../../src/ui/parts/float-menu';
import { defaultWall } from '../../../src/wall/settings';
import { loadApp, windowsSeen } from '../../helpers/app';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { board, flowTile, hubLayout, overview, ownSection, tileIds, tileLayout } from '../../helpers/layout';
import '../../helpers/quick-style';
import '../../helpers/shadow-focus';

// What a tile does for holding and a double tap, the menu with all of it, and what is on some screens only, in the whole app.

/** What the browser says of the screen: a window as narrow as a phone, a finger as the main pointer. */
const sees = { narrow: false, finger: false };
const listeners = new Map<string, Set<() => void>>();
const media = (query: string) => ({
  media: query,
  get matches() { return query === '(width < 600px)' ? sees.narrow : query === '(pointer: coarse)' ? sees.finger : query.includes('prefers-reduced-motion'); },
  addEventListener: (_type: string, listener: () => void) => { listeners.set(query, (listeners.get(query) ?? new Set()).add(listener)); },
  removeEventListener: (_type: string, listener: () => void) => { listeners.get(query)?.delete(listener); },
});
const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1440, height: 900 };

beforeAll(loadApp, 60_000);
beforeEach(() => {
  Object.assign(sees, { narrow: false, finger: false });
  listeners.clear();
  vi.stubGlobal('matchMedia', media);
  vi.stubGlobal('screen', LAPTOP);
  vi.stubGlobal('scrollTo', () => {});
  window.localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
  window.location.hash = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = async (app: MhApp) => {
  for (let i = 0; i < 6; i += 1) {
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(1);
    else await new Promise((r) => setTimeout(r, 0));
    await app.updateComplete;
  }
};

const LEAVE = { do: 'flow', flowId: 'flow-3', flowKind: 'flow' } as const;
const FILM = { do: 'flow', flowId: 'flow-2', flowKind: 'flow' } as const;
const LAMPS = { do: 'popup', boardId: 'd-pop', sectionId: 'own:pop' } as const;

interface Chosen { tap?: TapAction; hold?: GestureAction; double?: GestureAction; screens?: ScreenKind[] }
const lock = (id: string, chosen: Chosen = {}): TileLayout => tileLayout({ kind: 'guard', id, deviceId: 'hall-lock', size: 'single' }, chosen);
const lamp = (id: string, chosen: Chosen = {}): TileLayout =>
  tileLayout({ kind: 'light', id, deviceId: 'living-ceiling', size: 'wide', dimCapabilityId: 'dim', onoffCapabilityId: 'onoff' }, chosen);
const KINDS: readonly ScreenKind[] = ['phone', 'tablet', 'wall', 'laptop'];

/** One dashboard with these tiles, and one that is only opened as a pop-up. */
const house = (tiles: TileLayout[], more: Partial<SectionLayout> = {}): HubLayout => hubLayout([
  overview([ownSection('own:a', tiles, more)]),
  board('d-pop', [ownSection('own:pop', [lamp('t-in', { double: FILM })], { name: 'Verlichting' })], { name: 'Pop-ups', inBar: false }),
  board('d-up', [ownSection('own:up', [lamp('t-up')])], { name: 'Boven' }),
]);

const snapshotOf = (): HomeySnapshot => {
  const raw = toSnapshot(houseRaw('nl'));
  return { ...raw, flows: [...raw.flows, { id: 'flow-less', name: ' ', kind: 'flow', startable: true }], homeyId: HOMEY_ID, scopes: ['homey'] };
};

interface Inside {
  ctx: UiContext;
  controller: Controller;
  wall: Wall;
  popups: { isOpen: boolean };
  screenNow(): ScreenKind;
  mayRest(): boolean;
}
type Panel = 'mh-tile-panel' | 'mh-widget-panel' | 'mh-show-panel' | 'mh-settings-panel';

async function start(layout: HubLayout, { example = false, wall = {} }: { example?: boolean; wall?: Partial<ReturnType<typeof defaultWall>> } = {}) {
  const hub = fakeHub(snapshotOf());
  const config = memoryConfig(example ? null : { homeyId: HOMEY_ID, apiKey: 'k' });
  config.stored().layouts = { [HOMEY_ID]: layout };
  config.stored().wall = { ...defaultWall(), ...wall };
  const app = document.createElement('mh-app') as MhApp;
  const environment: AppEnvironment = {
    configStore: config, createRealClient: () => hub, createDemoClient: () => hub,
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'],
  };
  app.environment = environment;
  document.body.append(app);
  windowsSeen(app, 'mh-tile-panel', 'mh-widget-panel', 'mh-show-panel', 'mh-settings-panel');
  await settle(app);
  if (example) {
    deep(app, 'mh-connect-screen').dispatchEvent(new CustomEvent('demo', { detail: { which: 'house' } }));
    await settle(app);
  }
  const inside = app as unknown as Inside;
  const send = async (target: EventTarget, type: string, detail?: unknown) => { target.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); await settle(app); };
  const tile = (id: string) => deepAll(app, '*').find((one) => (one as unknown as { spec?: { id?: string } }).spec?.id === id && one.localName.endsWith('-tile')) as HTMLElement;
  const more = (id: string) => tile(id).shadowRoot!.querySelector<HTMLElement>('button.more')!;
  const dialog = () => app.shadowRoot!.querySelector('mh-dialog.confirm') as HTMLElement & { open: boolean; heading: string };
  const menu = () => app.shadowRoot!.querySelector<MhFloatMenu>('mh-float-menu')!;
  const lines = () => deepAll(menu(), '[role="menuitem"]');
  /** A finger on something, or a mouse, for so long. */
  const press = async (on: HTMLElement, ms: number) => {
    const point = (type: string, buttons: number) => on.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, cancelable: true, pointerId: 1, isPrimary: true, button: 0, buttons, clientX: 40, clientY: 40 }));
    point('pointerdown', 1);
    await vi.advanceTimersByTimeAsync(ms);
    point('pointerup', 0);
    on.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true, detail: 1, clientX: 40, clientY: 40 }));
  };
  /** One gesture on a tile, on a clock that the test steers from then on. */
  const does = async (id: string, gesture: 'tap' | 'hold' | 'double' | 'menu key') => {
    if (!vi.isFakeTimers()) vi.useFakeTimers();
    const box = tile(id).shadowRoot!.querySelector<HTMLElement>('.tile')!;
    if (gesture === 'menu key') {
      const keyed = box.matches('[role="button"]') ? box : box.querySelector<HTMLElement>('[role="button"], button')!;
      keyed.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, composed: true, cancelable: true }));
    } else {
      await press(box, gesture === 'hold' ? 900 : 60);
      if (gesture === 'double') {
        await vi.advanceTimersByTimeAsync(100);
        await press(box, 60);
      }
    }
    // a tap that can be the first of two waits for the second
    await vi.advanceTimersByTimeAsync(400);
    await settle(app);
  };
  return {
    app, hub, config, inside, send, tile, more, dialog, menu, lines, does,
    screen: () => deep(app, 'mh-dashboard') as HTMLElement & { swipe: boolean; overlaid: boolean },
    panel: <T extends HTMLElement>(name: Panel) => deep(app, name) as T,
    started: () => hub.startFlow.mock.calls.map((call: unknown[]) => (call[0] as { id: string }).id),
    said: () => (app.shadowRoot!.querySelector('mh-snackbar') as HTMLElement & { message: { text: string } }).message.text,
    /** The button of a tile for more, and what the menu that comes says. */
    opened: async (id: string) => {
      if (!vi.isFakeTimers()) vi.useFakeTimers();
      await press(more(id), 60);
      await settle(app);
      return lines().map((line) => deepText(line).trim());
    },
    choose: async (label: string) => { lines().find((line) => deepText(line).trim() === label)!.click(); await settle(app); },
    answer: async (which: 0 | 1) => {
      // sooner it could be the second tap of a double one
      await vi.advanceTimersByTimeAsync(SURE_MS);
      dialog().querySelectorAll<HTMLElement>('mh-button')[which]!.click();
      await settle(app);
    },
    stored: (id: string): TileLayout => app.state.layout.dashboards.flatMap(({ sections }) => sections ?? []).flatMap(({ tiles }) => tiles).find((one) => one.id === id)!,
    /** Which of the tiles that are named after a kind of screen are there. */
    seen: () => KINDS.filter((kind) => inside.ctx.smart!.tile(`t-${kind}`)?.hidden === false),
    /** The screen itself and what it is used with; every window hears of that by itself. */
    becomes: async (what: Partial<typeof sees>, size?: { width: number; height: number }) => {
      const before = { ...sees };
      Object.assign(sees, what);
      if (size) {
        vi.stubGlobal('screen', size);
        window.dispatchEvent(new Event('resize'));
      }
      if (before.narrow !== sees.narrow) for (const heard of [...listeners.get('(width < 600px)') ?? []]) heard();
      if (before.finger !== sees.finger) for (const heard of [...listeners.get('(pointer: coarse)') ?? []]) heard();
      await settle(app);
    },
    /** Arranging, with the settings of a tile or a section open. */
    arrange: async (what: string, detail: unknown) => {
      inside.controller.setEditing(true);
      await settle(app);
      await send(deep(app, 'mh-dashboard'), what, detail);
    },
  };
}
type App = Awaited<ReturnType<typeof start>>;

describe('a flow of a tile on a lock', () => {
  const chosen = { tap: LEAVE, hold: LEAVE, double: LEAVE };

  test('starts at once when it is held to the end', async () => {
    const s = await start(house([lock('t-lock', chosen)]));
    await s.does('t-lock', 'hold');
    expect([s.dialog().open, s.started()]).toEqual([false, ['flow-3']]);
    expect(s.said()).toBe('Flow ‘Iedereen weg’ is gestart.');
  });

  const asks: Record<string, (s: App) => Promise<void>> = {
    'a tap': (s) => s.does('t-lock', 'tap'),
    'a double tap': (s) => s.does('t-lock', 'double'),
    'holding, chosen in the menu': async (s) => { await s.opened('t-lock'); await s.choose('Vasthouden: Iedereen weg starten'); },
    'the double tap, chosen in the menu': async (s) => { await s.opened('t-lock'); await s.choose('Dubbeltik: Iedereen weg starten'); },
  };
  test.each(Object.entries(asks))('%s asks first, and names the lock; only Starten starts it', async (_what, ask) => {
    // with a double tap a tap means the same as without one
    const s = await start(house([lock('t-lock', chosen)]));
    await ask(s);
    expect([s.dialog().open, s.dialog().heading, s.started(), s.menu().open]).toEqual([true, 'Iedereen weg starten?', [], false]);
    expect(s.dialog().textContent).toContain('Deze knop zit op Voordeur.');
    await s.answer(1);
    expect([s.dialog().open, s.started()]).toEqual([false, ['flow-3']]);
  });

  const ways: Record<string, (s: App) => Promise<void>> = {
    Annuleren: (s) => s.answer(0),
    'Escape or beside it': (s) => s.send(s.dialog(), 'cancel', { by: 'key' }),
    'no answer at all': async (s) => { await vi.advanceTimersByTimeAsync(ASK_MS); await settle(s.app); },
  };
  test.each(Object.entries(ways))('and not after %s', async (_what, leave) => {
    const s = await start(house([lock('t-lock', chosen)]));
    await s.opened('t-lock');
    await s.choose('Dubbeltik: Iedereen weg starten');
    expect(s.dialog().open).toBe(true);
    await leave(s);
    expect([s.dialog().open, s.started()]).toEqual([false, []]);
  });

  test('one without a name is asked for, and told of, as it is in the menu and in the settings', async () => {
    const nameless = { ...LEAVE, flowId: 'flow-less' } as const;
    const s = await start(house([lock('t-lock', { tap: nameless, double: nameless }), lamp('t-lamp', { double: nameless })]));
    expect(await s.opened('t-lock')).toEqual(['Het venster openen', 'Vasthouden: Naamloze flow starten', 'Dubbeltik: Naamloze flow starten']);
    await s.choose('Dubbeltik: Naamloze flow starten');
    expect(s.dialog().heading).toBe('Naamloze flow starten?');
    await s.answer(0);
    await s.does('t-lamp', 'double');
    expect([s.started(), s.said()]).toEqual([['flow-less'], 'Flow ‘Naamloze flow’ is gestart.']);
  });
});

describe('the menu with what a tile does', () => {
  const LAMP = { hold: LAMPS, double: FILM };

  test('hangs from the button for more, and does what is chosen; then it is gone', async () => {
    const s = await start(house([lamp('t-lamp', LAMP)]));
    const ask = vi.spyOn(s.menu(), 'ask');
    expect(await s.opened('t-lamp')).toEqual(['Het venster openen', 'Vasthouden: Verlichting openen', 'Dubbeltik: Film kijken starten']);
    expect([ask.mock.calls[0]![0], ask.mock.calls[0]![1]]).toEqual([s.more('t-lamp'), expect.stringContaining('Wat ')]);
    await s.choose('Dubbeltik: Film kijken starten');
    expect([s.menu().open, s.started()]).toEqual([false, ['flow-2']]);
    await s.opened('t-lamp');
    await s.choose('Vasthouden: Verlichting openen');
    expect([s.menu().open, s.inside.popups.isOpen]).toEqual([false, true]);
  });

  test('in a pop-up and from the keyboard too; Escape closes the menu alone and gives the focus back', async () => {
    const s = await start(house([lamp('t-lamp', LAMP)]));
    s.inside.ctx.popups!.open({ boardId: 'd-pop', sectionId: 'own:pop' });
    await settle(s.app);
    await s.does('t-in', 'menu key');
    expect(s.lines()).toHaveLength(2);
    s.lines()[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }));
    await settle(s.app);
    expect([s.menu().open, s.inside.popups.isOpen, deepActiveElement(), s.started()]).toEqual([false, true, s.more('t-in'), []]);
  });

  test('on a phone nothing is swiped under it, and the rest screen does not come over it', async () => {
    Object.assign(sees, { narrow: true, finger: true });
    vi.stubGlobal('screen', PHONE);
    const s = await start(house([lamp('t-lamp', LAMP)]));
    expect([s.screen().swipe, s.screen().overlaid]).toEqual([true, false]);
    await s.opened('t-lamp');
    expect([s.menu().open, s.screen().overlaid]).toEqual([true, true]);
    vi.spyOn(s.inside, 'mayRest').mockReturnValue(true);
    s.inside.wall.preview('day');
    await settle(s.app);
    expect([s.menu().open, s.inside.wall.shown]).toEqual([false, 'preview']);
  });

  test('goes with the tile when somebody else takes that away, and stays while something else changes', async () => {
    const s = await start(house([lamp('t-lamp', LAMP), lamp('t-other', LAMP)]));
    await s.opened('t-lamp');
    s.inside.controller.edit({ type: 'remove-tile', dashboardId: OVERVIEW_ID, tileId: 't-other' });
    await settle(s.app);
    expect([tileIds(s.app.state.layout, OVERVIEW_ID, 'own:a'), s.menu().open]).toEqual([['t-lamp'], true]);
    s.inside.controller.edit({ type: 'remove-tile', dashboardId: OVERVIEW_ID, tileId: 't-lamp' });
    await settle(s.app);
    expect([s.menu().open, s.screen().overlaid]).toEqual([false, false]);
  });

  test('goes with the pop-up it is in when what that shows is taken away, while the window still leaves the screen', async () => {
    const s = await start(house([lamp('t-lamp', LAMP)]));
    s.inside.ctx.popups!.open({ boardId: 'd-pop', sectionId: 'own:pop' });
    await settle(s.app);
    await s.opened('t-in');
    const button = s.more('t-in');
    expect([s.menu().open, s.inside.popups.isOpen]).toEqual([true, true]);
    // the page in these tests does not say which slot something is in
    Object.defineProperty(deep(s.app, 'mh-popup mh-section'), 'assignedSlot', { value: deep(s.app, 'mh-popup').shadowRoot!.querySelector('.body slot') });
    s.inside.controller.edit({ type: 'remove-section', dashboardId: 'd-pop', sectionId: 'own:pop' });
    await settle(s.app);
    expect([button.isConnected, s.inside.popups.isOpen, s.menu().open, s.screen().overlaid]).toEqual([true, false, false, false]);
    expect(deepActiveElement()).toBe(deep(s.app, 'mh-dashboard').shadowRoot!.querySelector('main'));
    await vi.advanceTimersByTimeAsync(POPUP_CLOSE_MS);
    expect([button.isConnected, s.started()]).toEqual([false, []]);
  });

  const ON_LAPTOP: ScreenKind[] = ['laptop'];
  test.each([
    ['its tile', house([lamp('t-lamp', { ...LAMP, screens: ON_LAPTOP }), lamp('t-other')])],
    ['its section', house([lamp('t-lamp', LAMP)], { screens: ON_LAPTOP })],
  ])('goes when this becomes a screen that %s is not on; what has the focus is there then', async (_what, layout) => {
    const s = await start(layout);
    await s.opened('t-lamp');
    await s.becomes({ finger: true }, { width: 1180, height: 820 });
    expect([s.inside.screenNow(), s.menu().open, s.screen().overlaid]).toEqual(['tablet', false, false]);
    expect(deepActiveElement()).toBe(deep(s.app, 'mh-dashboard').shadowRoot!.querySelector('main'));
  });

  test('goes when the conditions of its tile hide it, and stays when they hide another', async () => {
    const s = await start(house([{ ...lamp('t-lamp', LAMP), show: [{ self: 'active' }] }, { ...lock('t-lock', LAMP), show: [{ self: 'active' }] }]));
    vi.useFakeTimers();
    const set = async (deviceId: string, capabilityId: string, value: boolean) => {
      s.hub.emit({ type: 'capability', deviceId, capabilityId, value, at: null });
      await settle(s.app);
    };
    await set('living-ceiling', 'onoff', true);
    await set('hall-lock', 'locked', false);
    const there = () => ['t-lamp', 't-lock'].map((id) => s.inside.ctx.smart!.tile(id)!.hidden === false);
    expect(there()).toEqual([true, true]);
    await s.opened('t-lamp');
    await set('hall-lock', 'locked', true);
    await vi.advanceTimersByTimeAsync(HOLD_MS);
    await settle(s.app);
    expect([there(), s.menu().open]).toEqual([[true, false], true]);
    await set('living-ceiling', 'onoff', false);
    await vi.advanceTimersByTimeAsync(HOLD_MS - 1000);
    expect([there(), s.menu().open]).toEqual([[true, false], true]);
    await vi.advanceTimersByTimeAsync(1000);
    await settle(s.app);
    expect([there(), s.menu().open, s.screen().overlaid]).toEqual([[false, false], false, false]);
  });

  test('goes when arranging begins: the button for more has another menu then', async () => {
    const s = await start(house([lamp('t-lamp', LAMP)]));
    await s.opened('t-lamp');
    s.inside.controller.setEditing(true);
    await settle(s.app);
    expect(s.menu().open).toBe(false);
  });

  test('a menu with a tick at what is on now, as of a control on a template, is shown as it comes', async () => {
    const s = await start(house([lamp('t-lamp', LAMP)]));
    const choose = vi.fn();
    await s.send(s.tile('t-lamp'), 'tile-menu', { anchor: s.more('t-lamp'), label: 'Stand', items: [{ id: 'warm', label: 'Warm', checked: true }, { id: 'cool', label: 'Koel', checked: false }], choose });
    const [warm, cool] = deepAll(s.menu(), '[role^="menuitem"]') as [HTMLElement, HTMLElement];
    expect([deep(s.menu(), '[role="dialog"]').getAttribute('aria-label'), warm.getAttribute('aria-checked'), cool.getAttribute('aria-checked')]).toEqual(['Stand', 'true', 'false']);
    cool.click();
    await settle(s.app);
    expect([choose.mock.calls, s.menu().open]).toEqual([[['cool']], false]);
  });
});

describe('what kind of screen this is', () => {
  const each = () => house(KINDS.map((kind) => lamp(`t-${kind}`, { screens: [kind] })));
  /** The kind, and what every other part makes of it. */
  const agrees = (s: App, kind: ScreenKind) => {
    const { ctx } = s.inside;
    expect([s.inside.screenNow(), s.seen()]).toEqual([kind, [kind]]);
    expect(ctx.screen).toEqual({ wall: kind === 'wall', phone: sees.narrow || kind === 'phone' });
    expect(s.panel<MhSettingsPanel>('mh-settings-panel').swipe === null).toBe(kind !== 'phone');
  };

  test.each([['a laptop', 'laptop', false, LAPTOP], ['a tablet', 'tablet', true, { width: 1180, height: 820 }], ['a phone held sideways', 'phone', true, { width: 844, height: 390 }]] as const)('%s is seen to be one', async (_what, kind, finger, size) => {
    sees.finger = finger;
    vi.stubGlobal('screen', size);
    const s = await start(each());
    agrees(s, kind);
    expect(s.panel<MhSettingsPanel>('mh-settings-panel').screen).toEqual({ chosen: null, guess: kind, wall: false });
  });

  test('somebody can say otherwise, and this device keeps that: a phone that is a tablet does not swipe and shows what is for a tablet', async () => {
    Object.assign(sees, { narrow: true, finger: true });
    vi.stubGlobal('screen', PHONE);
    const s = await start(each());
    agrees(s, 'phone');
    expect(s.screen().swipe).toBe(true);
    const settings = s.panel<MhSettingsPanel>('mh-settings-panel');
    await s.send(settings, 'screen-kind', { kind: 'tablet' });
    agrees(s, 'tablet');
    expect([s.screen().swipe, window.localStorage.getItem(SCREEN_KIND_KEY), settings.screen]).toEqual([false, 'tablet', { chosen: 'tablet', guess: 'phone', wall: false }]);
    // held sideways the window has no bar below, and it is still what somebody said
    await s.becomes({ narrow: false }, { width: 844, height: 390 });
    agrees(s, 'tablet');
    s.app.remove();
    const again = await start(each());
    agrees(again, 'tablet');
    await again.send(again.panel('mh-settings-panel'), 'screen-kind', { kind: null });
    agrees(again, 'phone');
    expect(window.localStorage.getItem(SCREEN_KIND_KEY)).toBeNull();
  });

  test.each(['wall', 'fridge', '', '{"kind":"tablet"}'])('what is kept and is no choice counts as none: %j', async (kept) => {
    window.localStorage.setItem(SCREEN_KIND_KEY, kept);
    const s = await start(each());
    agrees(s, 'laptop');
    expect(s.panel<MhSettingsPanel>('mh-settings-panel').screen?.chosen).toBeNull();
  });

  test('a browser that keeps nothing keeps it until the page is loaded anew', async () => {
    const s = await start(each());
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    await s.send(s.panel('mh-settings-panel'), 'screen-kind', { kind: 'phone' });
    agrees(s, 'phone');
  });

  test('a wall tablet that is switched on goes before all of it, and off again it is what it was', async () => {
    window.localStorage.setItem(SCREEN_KIND_KEY, 'tablet');
    const s = await start(each());
    agrees(s, 'tablet');
    await s.send(s.panel('mh-settings-panel'), 'open-wall');
    s.inside.controller.setWall({ ...defaultWall(), on: true });
    await settle(s.app);
    agrees(s, 'wall');
    expect(s.panel<MhSettingsPanel>('mh-settings-panel').screen).toEqual({ chosen: 'tablet', guess: 'laptop', wall: true });
    s.inside.controller.setWall({ ...defaultWall(), on: false });
    await settle(s.app);
    agrees(s, 'tablet');
  });

  test('a mouse, another screen and turning it are looked at anew, and only what makes another kind of it draws again', async () => {
    sees.finger = true;
    vi.stubGlobal('screen', { width: 1180, height: 820 });
    const s = await start(each());
    agrees(s, 'tablet');
    const heard = vi.fn();
    s.inside.ctx.smart!.subscribe(heard);
    const [draw, { ctx }] = [vi.spyOn(s.app, 'requestUpdate'), s.inside];
    await s.becomes({}, { width: 820, height: 1180 });
    window.dispatchEvent(new Event('resize'));
    await settle(s.app);
    expect([draw.mock.calls.length, heard.mock.calls.length, s.inside.ctx === ctx]).toEqual([0, 0, true]);
    agrees(s, 'tablet');
    // a mouse becomes the main pointer
    await s.becomes({ finger: false });
    agrees(s, 'laptop');
    expect(heard).toHaveBeenCalledTimes(1);
    // a page that is folded shut on its small screen
    await s.becomes({ finger: true }, { width: 390, height: 844 });
    agrees(s, 'phone');
  });

  test('of a page that left nothing listens any more', async () => {
    const asked = () => ['(pointer: coarse)', '(width < 600px)'].map((query) => listeners.get(query)?.size ?? 0);
    const s = await start(each());
    expect(asked()).toEqual([1, 1]);
    s.app.remove();
    expect(asked()).toEqual([0, 0]);
    const draw = vi.spyOn(s.app, 'requestUpdate');
    await s.becomes({ finger: true }, PHONE);
    expect(draw).not.toHaveBeenCalled();
    // and when it is there again it looks at once
    document.body.append(s.app);
    windowsSeen(s.app, 'mh-settings-panel');
    await settle(s.app);
    agrees(s, 'phone');
  });

  test('what is in alarm is there on every screen', async () => {
    const s = await start(house([{ ...lamp('t-phone', { screens: ['phone'] }), spec: { kind: 'sensor', id: 't-phone', deviceId: 'garden-outside', size: 'single', capabilityId: 'measure_temperature', showCapabilityTitle: false }, limits: { measure_temperature: { alarm: { above: -50 } } } }]));
    expect([s.inside.screenNow(), s.seen()]).toEqual(['laptop', ['phone']]);
  });
});

describe('in the settings', () => {
  test('of a tile every gesture can be chosen, with the pop-ups there are for it, and the screens it is on; all of it is kept', async () => {
    const s = await start(house([lamp('t-lamp')]));
    expect(s.panel<MhTilePanel>('mh-tile-panel').gestures).toBeUndefined();
    await s.arrange('open-tile', { tileId: 't-lamp' });
    const panel = s.panel<MhTilePanel>('mh-tile-panel');
    expect([panel.now, panel.gestures!.popups('double').map(({ id }) => id)]).toEqual(['laptop', [OVERVIEW_ID, 'd-pop', 'd-up', ROOMS_ID]]);
    expect([panel.gestures!.popupName(LAMPS), panel.gestures!.popupName({ boardId: 'd-gone' })]).toEqual(['Verlichting', null]);
    for (const patch of [{ hold: LAMPS }, { double: { do: 'self' } }, { screens: ['tablet', 'laptop'] }]) await s.send(panel, 'set-tile', { patch });
    expect(s.stored('t-lamp')).toMatchObject({ hold: LAMPS, double: { do: 'self' }, screens: ['tablet', 'laptop'] });
    expect(panel.tile).toMatchObject({ hold: LAMPS, screens: ['tablet', 'laptop'] });
    expect(deepText(panel)).toContain('Vasthouden: Verlichting openen.');
    const { sections } = s.config.stored().layouts[HOMEY_ID]!.dashboards[0]!;
    expect(sections![0]!.tiles[0]).toMatchObject({ hold: LAMPS, double: { do: 'self' }, screens: ['tablet', 'laptop'] });
    await s.send(panel, 'set-tile', { patch: { hold: null, double: null, screens: null } });
    expect(Object.keys(s.stored('t-lamp')).filter((key) => ['hold', 'double', 'screens'].includes(key))).toEqual([]);
  });

  test('of a widget, a flow button and a section the screens are chosen too', async () => {
    const s = await start(house([tileLayout({ kind: 'widget', id: 't-clock', size: 'single', widget: 'clock', settings: {} }), flowTile('t-flow', 'flow-0'), lamp('t-lamp')]));
    await s.arrange('open-tile', { tileId: 't-clock' });
    const widget = s.panel<MhWidgetPanel>('mh-widget-panel');
    expect([widget.open, widget.now]).toEqual([true, 'laptop']);
    await s.send(widget, 'set-tile', { patch: { screens: ['wall'] } });
    expect(s.stored('t-clock').screens).toEqual(['wall']);

    const show = s.panel<MhShowPanel>('mh-show-panel');
    await s.send(s.screen(), 'open-show', { kind: 'tile', id: 't-flow' });
    expect([show.open, show.section, show.now, show.screens]).toEqual([true, false, 'laptop', undefined]);
    await s.send(show, 'set-screens', { screens: ['phone'] });
    expect([s.stored('t-flow').screens, show.screens]).toEqual([['phone'], ['phone']]);

    await s.send(s.screen(), 'open-show', { kind: 'section', id: 'own:a' });
    expect([show.section, show.screens]).toEqual([true, undefined]);
    await s.send(show, 'set-screens', { screens: ['phone', 'laptop'] });
    const section = () => s.app.state.layout.dashboards[0]!.sections![0]!;
    expect([section().screens, show.screens, s.stored('t-flow').screens]).toEqual([['phone', 'laptop'], ['phone', 'laptop'], ['phone']]);
    await s.send(show, 'set-screens', { screens: null });
    expect('screens' in section()).toBe(false);
  });

  test('living colours can be switched off for this device, and are on again without anything kept', async () => {
    const s = await start(house([lamp('t-lamp')]));
    const settings = s.panel<MhSettingsPanel>('mh-settings-panel');
    expect(settings.live).toBe(true);
    await s.send(settings, 'live-change', { on: false });
    expect([settings.live, window.localStorage.getItem(LIVE_KEY)]).toEqual([false, 'off']);
    await s.send(settings, 'live-change', { on: true });
    expect([settings.live, window.localStorage.getItem(LIVE_KEY)]).toEqual([true, null]);
  });
});

test('the safe page keeps the gestures of a tile: they are no theme', async () => {
  window.location.hash = '#veilig';
  const s = await start(house([lamp('t-lamp', { double: FILM, screens: ['laptop'] }), lamp('t-phone', { screens: ['phone'] })]));
  await s.does('t-lamp', 'double');
  expect([s.started(), s.seen()]).toEqual([['flow-2'], []]);
  expect(await s.opened('t-lamp')).toEqual(['Het venster openen', 'Dubbeltik: Film kijken starten']);
});

test('the example house does what is chosen there, and keeps none of it', async () => {
  const s = await start(house([]), { example: true });
  const saved = JSON.stringify(s.config.stored().layouts);
  const { id } = s.app.state.board!.left.concat(s.app.state.board!.right).flatMap((block) => (block.type === 'section' ? block.section.tiles : [])).find(({ kind }) => kind === 'light')!;
  await s.arrange('open-tile', { tileId: id });
  await s.send(s.panel('mh-tile-panel'), 'set-tile', { patch: { double: FILM } });
  s.inside.controller.setEditing(false);
  await settle(s.app);
  await s.does(id, 'double');
  expect([s.started(), JSON.stringify(s.config.stored().layouts)]).toEqual([['flow-2'], saved]);
  expect(window.localStorage.getItem(SWIPE_KEY)).toBeNull();
});
