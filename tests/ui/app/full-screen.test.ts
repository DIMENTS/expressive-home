// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import { toSnapshot } from '../../../src/homey/map';
import { ROOMS_ID, type BoardArrangement } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import type { DoorCan, HomeCan } from '../../../src/sync/protocol';
import { SWIPE_KEY, type AppEnvironment, type MhApp } from '../../../src/ui/app/app';
import type { UiContext } from '../../../src/ui/app/context';
import { REBUILD_QUIET_MS } from '../../../src/ui/app/controller';
import type { Wall } from '../../../src/ui/app/wall';
import type { MhBoardLayoutPanel } from '../../../src/ui/panels/board-layout-panel';
import type { MhDashboard } from '../../../src/ui/screens/dashboard-screen';
import { KIOSK_HOLD_MS } from '../../../src/ui/parts/kiosk-lock';
import type { FullyInFrames } from '../../../src/wall/fully-frames';
import type { WallAction } from '../../../src/wall/message';
import { defaultWall } from '../../../src/wall/settings';
import { parseWidgetFile, type WidgetFile } from '../../../src/widgets/widget-file';
import { loadApp, windowsSeen } from '../../helpers/app';
import { cameras } from '../../helpers/cameras';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { board, hubLayout, overview, ownSection, tileLayout } from '../../helpers/layout';
import '../../helpers/quick-style';
import '../../helpers/shadow-focus';

// A dashboard over the whole screen, in the whole app: how it is chosen, what leads away from it, and what lies over it.

/** What a try on a real tablet says of frames there: another outcome in a test. */
const frames = vi.hoisted(() => ({ told: 'unknown' as FullyInFrames }));
vi.mock('../../../src/wall/fully-frames', async (original) => {
  const real = await original<typeof import('../../../src/wall/fully-frames')>();
  return { ...real, get FULLY_IN_FRAMES() { return frames.told; } };
});

const sees = { narrow: false };
const media = (query: string) => ({ media: query, get matches() { return query === '(width < 600px)' ? sees.narrow : query === '(pointer: coarse)' || query.includes('prefers-reduced-motion'); }, addEventListener: () => {}, removeEventListener: () => {} });

beforeAll(loadApp, 60_000);
beforeEach(() => {
  sees.narrow = false;
  frames.told = 'unknown';
  vi.stubGlobal('matchMedia', media);
  vi.stubGlobal('scrollTo', () => {});
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
  window.localStorage.clear();
});
afterEach(() => {
  document.body.replaceChildren();
  window.location.hash = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const settle = async (app: MhApp) => { for (let i = 0; i < 8; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };

const widget = (id: string, full: boolean): WidgetFile => {
  const parsed = parseWidgetFile({
    format: 'expressive-home-widget', version: 2, id, name: id, html: '<p>Hi</p>', css: '', js: '', permissions: [], settings: [],
    sizes: { cols: [1, 4], rows: [1, 3], panel: true, ...(full ? { full } : {}) },
  });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
};
const own = (id: string, ref: string) => tileLayout({ kind: 'widget', id, size: 'single', widget: `own:${ref}`, settings: {} } as TileSpec);
const FULL: BoardArrangement = { kind: 'panel', full: true };

interface Options {
  arrangement?: BoardArrangement; tile?: 'night' | 'card'; rooms?: boolean; start?: string; example?: boolean; alarm?: boolean; phone?: boolean; kiosk?: boolean; wall?: boolean; fully?: boolean;
  /** What the app on the hub can do, at home; absent: a page with only a key. `role`: what it lets this device do. */
  can?: readonly HomeCan[] | null; role?: 'use' | 'edit';
  /** The same of its door, away from home. */
  door?: readonly DoorCan[];
}

/** Three dashboards and the rooms; the one in the middle is one own widget over the whole screen. */
async function start(o: Options = {}) {
  sees.narrow = o.phone ?? false;
  if (o.phone) { vi.stubGlobal('innerWidth', 390); vi.stubGlobal('screen', { width: 390, height: 844 }); }
  if (o.fully) vi.stubGlobal('fully', { getScreenBrightness: () => 128, setScreenBrightness: () => {} });
  const house = toSnapshot(houseRaw('nl'));
  const [door, lock] = [cameras.doorbellDual({ name: 'Voordeur' }), house.devices['hall-lock']!];
  const smoke = house.devices['kitchen-smoke']!;
  const devices = { ...house.devices, [door.id]: door };
  if (o.alarm) devices[smoke.id] = { ...smoke, capabilities: { ...smoke.capabilities, alarm_smoke: { ...smoke.capabilities['alarm_smoke']!, value: true } } };
  const hub = fakeHub({ ...house, devices, homeyId: HOMEY_ID, scopes: ['homey'] });
  const config = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  config.stored().layouts = { [HOMEY_ID]: { ...hubLayout([
    overview([ownSection('own:a', [tileLayout({ kind: 'light', id: 't-lamp', deviceId: 'living-ceiling', size: 'wide', dimCapabilityId: 'dim', onoffCapabilityId: 'onoff' })])]),
    board('d-pop', [ownSection('own:pop', [])], { name: 'Pop-ups', inBar: false }),
    board('d-night', [ownSection('own:night', [own('t-night', o.tile ?? 'night')])], { name: 'Nacht', arrangement: o.arrangement ?? FULL }),
    board('d-out', [ownSection('own:out', [])], { name: 'Tuin' }),
  ]), ...(o.rooms === false ? { rooms: false } : {}) } };
  config.stored().wall = { ...defaultWall(), on: o.wall ?? false, kiosk: o.kiosk ?? false };
  config.stored().startBoard = o.start ?? 'd-night';
  const library = { list: () => [widget('night', true), widget('card', false)], from: () => 'house' as const, faces: () => ({}), change: async () => 'ok' as const, subscribe: () => () => {} };
  let act: (action: WallAction) => boolean = () => false;
  const role = o.role ?? 'edit';
  const never = (): void => {};
  const environment = {
    configStore: config, createRealClient: () => hub, createDemoClient: () => hub, browserLanguages: ['nl-NL'],
    schedule: (flush: () => void) => { setTimeout(flush, 0); }, setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms === REBUILD_QUIET_MS ? 0 : ms), clearTimeout: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>),
    ...(o.can !== undefined || o.role || o.wall ? { served: {
      pair: async () => 'ok', scanned: () => null, onScanned: never, kind: () => 'tablet', mayArrange: () => role === 'edit', knownRole: () => role, onConflict: never, onUnsaved: never, onNight: never, onNewBuild: never,
      settled: () => true, reload: never, canViewCameras: () => true, onCameras: () => never, can: () => o.can ?? null, widgets: library,
      wall: { set: never, onAction: (listener: typeof act) => { act = listener; }, tryOff: async () => null, onName: never },
    } } : {}),
    ...(o.door ? { synced: {
      homeyId: HOMEY_ID, configStore: config, mayArrange: () => true, givenByHub: () => true, knownRole: () => 'edit', widgets: library, can: () => o.door, onCan: () => never,
      onConflict: never, onUnsaved: never, onUnpaired: never, onRefused: never, mismatch: () => null, up: () => true, appPage: () => null, appRow: async () => undefined, readCalendar: async () => null, readPeople: async () => null,
      link: { on: () => never, rest: never, up: () => true, can: () => o.door }, stop: never,
    } } : {}),
  } as unknown as AppEnvironment;
  const app = document.createElement('mh-app') as MhApp;
  windowsSeen(app, 'mh-board-layout-panel', 'mh-settings-panel', 'mh-theme-panel');
  app.environment = environment;
  // a page of its own keeps its widgets in the browser
  if (!environment.served && !environment.synced) window.localStorage.setItem('dashboard.widgets', JSON.stringify({ [HOMEY_ID]: { revision: 1, widgets: library.list() } }));
  document.body.append(app);
  await settle(app);
  const screen = () => deep(app, 'mh-dashboard') as MhDashboard;
  const part = (tag: string) => screen().shadowRoot!.querySelector<HTMLElement>(tag);
  const send = async (target: EventTarget, type: string, detail?: unknown) => { target.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); await settle(app); };
  const corner = () => part('mh-corner-button')!.shadowRoot!;
  const menu = async (): Promise<HTMLElement[]> => {
    if (!corner().querySelector('.item, mh-kiosk-lock')) corner().querySelector<HTMLElement>('.button')!.click();
    await settle(app);
    return [...corner().querySelectorAll<HTMLElement>('.item')];
  };
  return {
    app, config, screen, part, send, corner, menu, inside: app as unknown as { ctx: UiContext; wall: Wall },
    at: () => app.state.boardId,
    /** Whether the dashboard is over the whole screen, and whether its usual bar is there. */
    stands: () => [part('mh-corner-button') !== null, part('mh-rail, mh-nav-bar') !== null],
    go: (to: string) => send(screen(), 'navigate', { to }),
    choose: async (name: string) => { (await menu()).find((item) => item.querySelector('.name')!.textContent === name)!.click(); await settle(app); },
    act: async (action: WallAction) => { expect(act(action)).toBe(true); await settle(app); },
    /** The window with the arrangement of this dashboard, as its menu opens it. */
    arranging: async () => {
      if (!app.state.editing) await send(screen(), 'toggle-edit');
      await send(screen(), 'board-action', { id: 'layout' });
      return deep(app, 'mh-board-layout-panel') as MhBoardLayoutPanel;
    },
    lock,
  };
}
type App = Awaited<ReturnType<typeof start>>;
const names = (items: HTMLElement[]) => items.map((item) => item.querySelector('.name')!.textContent!.trim());
const WHOLE = [true, false];
const USUAL = [false, true];

test('a dashboard with a widget that fills the screen stands there without the bar, and its menu has the dashboards of the bar in the same order', async () => {
  const s = await start();
  expect(s.stands()).toEqual(WHOLE);
  const items = await s.menu();
  await s.go('board:overview');
  expect(s.stands()).toEqual(USUAL);
  const bar = [...s.part('mh-rail')!.shadowRoot!.querySelectorAll('button[aria-current]')].map((button) => button.textContent!.trim());
  expect(bar.slice(0, 4)).toEqual(['Overzicht', 'Nacht', 'Tuin', 'Kamers']);
  expect(names(items)).toEqual(['Overzicht', 'Nacht', 'Tuin', 'Kamers', 'Thema', 'Instellingen', 'Bewerken']);
});

test('the rooms are in that menu only when the bar shows them', async () => {
  const s = await start({ rooms: false });
  expect(names(await s.menu())).not.toContain('Kamers');
});

test('what is chosen in the menu does what the bar does', async () => {
  const s = await start();
  await s.choose('Tuin');
  expect([s.at(), s.stands()]).toEqual(['d-out', USUAL]);
  await s.go('board:d-night');
  await s.choose('Kamers');
  expect(s.at()).toBe(ROOMS_ID);
  await s.go('board:d-night');
  await s.choose('Instellingen');
  expect((deep(s.app, 'mh-settings-panel') as HTMLElement & { open: boolean }).open).toBe(true);
  // a dashboard closes it, as in the bar
  await s.choose('Nacht');
  expect((deep(s.app, 'mh-settings-panel') as HTMLElement & { open: boolean }).open).toBe(false);
  await s.choose('Thema');
  expect((deep(s.app, 'mh-theme-panel') as HTMLElement & { open: boolean }).open).toBe(true);
});

test('arranging happens in the usual panel, with the bar; done, the widget has the whole screen again', async () => {
  const s = await start();
  await s.choose('Bewerken');
  expect([s.app.state.editing, s.stands(), s.part('.panel-bar') !== null]).toEqual([true, USUAL, true]);
  await s.arranging();
  await s.send(s.screen(), 'done');
  expect([s.app.state.editing, s.stands(), (deep(s.app, 'mh-board-layout-panel') as MhBoardLayoutPanel).open]).toEqual([false, WHOLE, false]);
});

test('the switch for it is there where the app on the hub keeps the choice, at home and away; with only a key always', async () => {
  const offered = async (o: Options) => { document.body.replaceChildren(); return (await (await start({ arrangement: { kind: 'panel' }, ...o })).arranging()).full; };
  expect(await offered({})).toBe('yes');
  expect(await offered({ can: null })).toBe('none');
  expect(await offered({ can: ['widgets-2'] })).toBe('none');
  expect(await offered({ can: ['widgets-2', 'panel-full'] })).toBe('yes');
  expect(await offered({ door: ['files'] })).toBe('none');
  expect(await offered({ door: ['files', 'panel-full'] })).toBe('yes');
});

test('a dashboard for a small panel can be made where the app on the hub keeps it as one', async () => {
  const offered = async (o: Options): Promise<boolean> => {
    document.body.replaceChildren();
    const s = await start({ start: 'overview', ...o });
    await s.send(s.screen(), 'toggle-edit');
    await s.send(s.screen(), 'new-board');
    return (deep(s.app, 'mh-name-icon-dialog.board') as HTMLElement).shadowRoot!.querySelector('mh-switch[label="Voor een klein paneel"]') !== null;
  };
  expect(await offered({})).toBe(true);
  expect(await offered({ can: ['panel-full', 'faces'] })).toBe(false);
  expect(await offered({ can: ['panel-full', 'faces', 'pages'] })).toBe(true);
  expect(await offered({ door: ['panel-full'] })).toBe(false);
  expect(await offered({ door: ['panel-full', 'pages'] })).toBe(true);
});

test('who may not arrange never gets to that switch', async () => {
  const s = await start({ can: ['widgets-2', 'panel-full'], role: 'use' });
  expect(s.stands()).toEqual(WHOLE);
  expect(names(await s.menu())).not.toContain('Bewerken');
  expect([(await s.arranging()).open, s.app.state.editing]).toEqual([false, false]);
});

test('it is not offered for what cannot fill the screen; chosen before, the switch is still there to take it away', async () => {
  const card = await start({ arrangement: { kind: 'panel' }, tile: 'card' });
  expect((await card.arranging()).full).toBe('none');
  document.body.replaceChildren();
  const s = await start({ tile: 'card' });
  expect(s.stands()).toEqual(USUAL);
  const panel = await s.arranging();
  expect([panel.full, deepText(panel)]).toEqual(['tile', expect.stringContaining('dat het hele scherm niet kan vullen')]);
});

test('choosing it in the window is all it takes', async () => {
  const s = await start({ arrangement: { kind: 'panel' } });
  expect(s.stands()).toEqual(USUAL);
  const panel = await s.arranging();
  deepAll(panel, 'mh-switch').find((one) => one.getAttribute('label') === 'Heel scherm')!.dispatchEvent(new CustomEvent('change', { detail: { checked: true }, bubbles: true, composed: true }));
  await s.send(s.screen(), 'done');
  expect([s.stands(), s.config.stored().layouts[HOMEY_ID]!.dashboards.find(({ id }) => id === 'd-night')!.arrangement]).toEqual([WHOLE, FULL]);
});

test('in the safe look it is the usual panel, that says why its widget is off', async () => {
  window.location.hash = '#veilig';
  const s = await start();
  expect(s.stands()).toEqual(USUAL);
  expect(deepText(s.screen())).toContain('Eigen widgets staan uit in de veilige stand.');
});

test('on a tablet with Fully Kiosk it is the usual panel, and the window says so', async () => {
  const s = await start({ fully: true });
  expect(s.stands()).toEqual(USUAL);
  const panel = await s.arranging();
  expect([panel.full, deepText(panel)]).toEqual(['fully', expect.stringContaining('Op deze tablet met Fully Kiosk zie je het gewone paneel')]);
});

test('on such a tablet it has the whole screen once frames are known to be without Fully Kiosk', async () => {
  frames.told = 'no';
  const s = await start({ fully: true });
  expect(s.stands()).toEqual(WHOLE);
  expect((await s.arranging()).full).toBe('yes');
});

/** A finger that goes across to the left. */
async function swipe(s: App): Promise<void> {
  const main = s.screen().shadowRoot!.querySelector<HTMLElement>('main')!;
  const point = (type: string, x: number, at: number): void => {
    const event = new PointerEvent(type, { clientX: x, clientY: 300, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, bubbles: true, composed: true, cancelable: true });
    Object.defineProperty(event, 'timeStamp', { value: at });
    main.dispatchEvent(event);
  };
  point('pointerdown', 350, 0);
  for (let i = 1; i <= 10; i += 1) point('pointermove', 350 - 20 * i, 15 * i);
  await settle(s.app);
  point('pointerup', 150, 150);
  await settle(s.app);
}

test('on a phone a finger goes to it as to any dashboard, and does nothing on it, which nobody is told either', async () => {
  const s = await start({ phone: true, start: 'overview' });
  expect([s.stands(), s.part('mh-swipe-tip') !== null, window.localStorage.getItem(SWIPE_KEY)]).toEqual([USUAL, true, null]);
  await swipe(s);
  expect([s.at(), s.stands()]).toEqual(['d-night', WHOLE]);
  await swipe(s);
  expect(s.at()).toBe('d-night');
  document.body.replaceChildren();
  window.localStorage.clear();
  expect((await start({ phone: true })).part('mh-swipe-tip')).toBeNull();
});

test('an alarm stands over it, and leads to its device', async () => {
  const s = await start({ alarm: true });
  const layer = s.part('mh-full-alarm')!;
  expect(deepText(layer)).toContain('Rook');
  deep(layer, '.bar mh-button').click();
  await settle(s.app);
  expect(s.app.state.openDeviceId).toBe('kitchen-smoke');
});

/** Where this is in what the app draws: what comes later and is laid over the page lies over the dashboard. */
const after = (s: App, tag: string): boolean => {
  const one = s.app.shadowRoot!.querySelector(tag);
  return one !== null && (s.screen().compareDocumentPosition(one) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
};

test('the question of a widget about something dangerous, a message, a camera and the rest screen lie over it', async () => {
  const s = await start({ wall: true, can: ['widgets-2', 'panel-full'] });
  expect(s.stands()).toEqual(WHOLE);
  const answer = s.inside.ctx.widgets!.ask!(s.lock.id, 'locked', false, 'Nacht');
  await settle(s.app);
  const question = deepAll(s.app, 'mh-dialog').find((dialog) => (dialog as HTMLElement & { open: boolean }).open)!;
  expect([deepText(question).includes('Nacht'), s.screen().contains(question), s.stands()]).toEqual([true, false, WHOLE]);
  await s.send(question, 'cancel', { by: 'key' });
  expect(await answer).toBe(false);
  await s.act({ do: 'message', text: 'Het eten is klaar', for: 60 });
  expect([deepText(deep(s.app, 'mh-wall-message')), after(s, 'mh-wall-message'), s.stands()]).toEqual([expect.stringContaining('Het eten is klaar'), true, WHOLE]);
  await s.act({ do: 'camera', deviceId: 'doorbell-front', for: 60 });
  expect(after(s, 'mh-wall-camera')).toBe(true);
  s.inside.wall.restNow();
  await settle(s.app);
  expect([after(s, 'mh-rest-screen'), s.screen().hasAttribute('inert'), s.inside.ctx.widgets!.resting!()]).toEqual([true, true, true]);
});

test('whoever is busy in the widget puts off the rest screen', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-23T12:00:00') });
  const s = await start({ wall: true });
  const used = vi.spyOn(s.inside.wall, 'used');
  s.inside.ctx.widgets!.used!();
  expect(used).toHaveBeenCalledOnce();
});

test('a flow brings it to a wall tablet as any dashboard', async () => {
  const s = await start({ wall: true, start: 'overview' });
  await s.act({ do: 'show', board: 'd-night' });
  expect([s.at(), s.stands()]).toEqual(['d-night', WHOLE]);
});

test('in kiosk mode the menu has only the lock, that asks to end it after five seconds', async () => {
  const s = await start({ wall: true, kiosk: true });
  expect(names(await s.menu())).toEqual(['Overzicht', 'Nacht', 'Tuin', 'Kamers']);
  const button = s.corner().querySelector('mh-kiosk-lock')!.shadowRoot!.querySelector('button')!;
  const press = (type: string) => button.dispatchEvent(new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, bubbles: true, composed: true }));
  const question = () => deepAll(s.app, 'mh-dialog').some((dialog) => (dialog as HTMLElement & { open: boolean }).open);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  press('pointerdown');
  await vi.advanceTimersByTimeAsync(KIOSK_HOLD_MS - 100);
  expect(question()).toBe(false);
  await vi.advanceTimersByTimeAsync(200);
  vi.useRealTimers();
  await settle(s.app);
  expect(question()).toBe(true);
});

test('in a pop-up it is the usual panel, in the window', async () => {
  const s = await start({ start: 'overview' });
  s.inside.ctx.popups!.open({ boardId: 'd-night' });
  await settle(s.app);
  const popup = deep(s.app, 'mh-popup-screen').shadowRoot!;
  expect([popup.querySelector('mh-popup')!.textContent !== null, deepAll(popup as unknown as HTMLElement, 'mh-corner-button'), s.stands()]).toEqual([true, [], USUAL]);
});

test('nothing is drawn anew for it as long as nothing changes', async () => {
  const s = await start();
  const before = s.screen().fullScreen;
  s.app.requestUpdate();
  await settle(s.app);
  expect([before, s.screen().fullScreen === before]).toEqual([{ safe: false, fully: false, framesFully: 'unknown' }, true]);
});
