// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TileSpec, WidgetTileSpec } from '../../../src/dashboard/types';
import { toSnapshot } from '../../../src/homey/map';
import { houseRaw } from '../../../src/mock/house';
import { defaultChoices, PROGRESS_KEY, writeProgress } from '../../../src/onboarding/choices';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import type { UiContext } from '../../../src/ui/app/context';
import { GIVE_UP_MS, SLOW_MS } from '../../../src/ui/app/open-windows';
import type { ServedPage } from '../../../src/ui/app/start-again';
import { AT_ONCE, WINDOW_TAGS, type AnyWindow, type WindowScripts } from '../../../src/ui/app/windows';
import { SNACKBAR_ERROR_MS, type SnackbarMessage } from '../../../src/ui/parts/snackbar';
import { loadApp, windowsSeen, type SeenWindow } from '../../helpers/app';
import '../../helpers/shadow-focus';
import { deep, deepAll } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { board, hubLayout, overview, ownSection, tileLayout } from '../../helpers/layout';
import '../../helpers/quick-style';

// The windows of which the script still has to come: what somebody asks for is never lost, comes as soon as it can, and can be
// left meanwhile. When it does not come somebody hears what can be done, and an old page goes on with the new version by itself.

beforeAll(loadApp, 60_000);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'requestAnimationFrame'] });
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

/** Scripts that come when the test says so. */
function heldBack() {
  const there = new Set<AnyWindow>(AT_ONCE);
  const asked: AnyWindow[] = [];
  const waiting = new Map<AnyWindow, { yes(): void; no(error: Error): void }>();
  const coming = new Map<AnyWindow, Promise<void>>();
  const scripts: WindowScripts = {
    isThere: (tag) => there.has(tag),
    load(tag) {
      const known = coming.get(tag);
      if (known) return known;
      asked.push(tag);
      const loading = new Promise<void>((yes, no) => { waiting.set(tag, { yes, no }); });
      coming.set(tag, loading);
      return loading;
    },
  };
  return {
    scripts, asked,
    come: (tag: AnyWindow) => { there.add(tag); waiting.get(tag)?.yes(); },
    fail: (tag: AnyWindow) => { coming.delete(tag); waiting.get(tag)!.no(new Error('no such file')); },
  };
}

const lamp = (id: string) => tileLayout({ kind: 'light', id, deviceId: 'living-ceiling', size: 'wide' } as TileSpec);
const widget = (id: string, name: string) => tileLayout({ kind: 'widget', id, size: 'wide', widget: name, settings: {} });
const layout = () => hubLayout([overview([ownSection('own:main', [lamp('lamp'), widget('w', 'calendar'), widget('l', 'list')])]), board('d-2', [ownSection('own:lamps', [lamp('in')], { name: 'Lampen' })], { name: 'Buiten' })]);
const spec: WidgetTileSpec = { kind: 'widget', id: 'w', size: 'wide', widget: 'calendar', settings: {} };

interface Options { served?: boolean; page?: () => ServedPage; settled?: () => boolean; scripts?: ReturnType<typeof heldBack> }
async function start({ served = false, page = () => 'same', settled = () => true, scripts = heldBack() }: Options = {}) {
  const hub = fakeHub({ ...toSnapshot(houseRaw('nl')), homeyId: HOMEY_ID, scopes: ['homey'] });
  const config = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  config.stored().layouts = { [HOMEY_ID]: layout() };
  const reload = vi.fn();
  const app = document.createElement('mh-app') as MhApp;
  const environment: AppEnvironment = {
    configStore: config, createRealClient: () => hub, createDemoClient: () => hub, windows: scripts.scripts, servedPage: async () => page(),
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'],
    ...(served ? { served: {
      pair: async () => 'ok' as const, mayArrange: () => true, knownRole: () => 'edit' as const, onConflict: () => {}, onUnsaved: () => {}, onNight: () => {}, onNewBuild: () => {},
      settled, reload, scanned: () => null, onScanned: () => {}, kind: () => 'tablet' as const,
    } } : {}),
  };
  app.environment = environment;
  document.body.append(app);
  const settle = async (ms = 1) => { for (let i = 0; i < 8; i += 1) { await vi.advanceTimersByTimeAsync(i === 0 ? ms : 1); await app.updateComplete; } };
  await settle();
  const root = app.shadowRoot!;
  const find = (tag: string) => root.querySelector<HTMLElement & { open: boolean; spec?: unknown }>(tag);
  const bar = () => root.querySelector('mh-snackbar') as HTMLElement & { open: boolean; message: SnackbarMessage | null };
  const dashboard = () => find('mh-dashboard')!;
  return {
    app, hub, root, scripts, reload, settle, find, dashboard,
    ctx: () => (dashboard() as unknown as { ctx: UiContext }).ctx,
    /** The button in the bar that opens a window, as somebody presses it. */
    press: async (to: 'settings' | 'theme') => {
      const button = deepAll(dashboard(), 'mh-rail')[0]!.shadowRoot!.querySelectorAll<HTMLButtonElement>('button.kept')[to === 'theme' ? 0 : 1]!;
      button.focus();
      button.click();
      await settle();
      return button;
    },
    come: async (tag: AnyWindow) => { scripts.come(tag); await settle(); },
    fail: async (tag: AnyWindow) => { scripts.fail(tag); await settle(); },
    key: async (key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true });
      (focused() ?? document.body).dispatchEvent(event);
      await settle();
    },
    said: () => (bar().open ? bar().message!.text : null),
    act: async () => { bar().message!.action!.run(); await settle(); },
    windows: () => [...WINDOW_TAGS, ...AT_ONCE].filter((tag) => find(tag) !== null),
  };
}
type App = Awaited<ReturnType<typeof start>>;

function focused(): Element | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}
function within(host: Element, node: Node | null): boolean {
  for (let at: Node | null = node; at; at = at instanceof ShadowRoot ? at.host : at.parentNode) if (at === host) return true;
  return false;
}

describe('opening', () => {
  test('nothing of any window is on the page, and no script is asked for, until somebody opens one', async () => {
    const s = await start();
    expect([s.windows(), s.scripts.asked]).toEqual([[], []]);
    await s.press('settings');
    await s.come('mh-settings-panel');
    expect([s.windows(), s.scripts.asked]).toEqual([['mh-settings-panel'], ['mh-settings-panel']]);
  });

  test('a tap before the script is there opens the window once it is; it has the focus, and closed it gives that back', async () => {
    const s = await start();
    const button = await s.press('settings');
    expect([s.find('mh-settings-panel'), focused() === button]).toEqual([null, true]);
    await s.come('mh-settings-panel');
    expect(s.find('mh-settings-panel')!.open).toBe(true);
    expect(within(s.find('mh-settings-panel')!, focused())).toBe(true);
    await s.key('Escape');
    expect([s.find('mh-settings-panel')!.open, focused() === button]).toEqual([false, true]);
    // the next time it is there at once
    await s.press('settings');
    expect([s.find('mh-settings-panel')!.open, s.scripts.asked]).toEqual([true, ['mh-settings-panel']]);
  });

  test('it is on the page closed before it opens, so that it comes in as it always did', async () => {
    const s = await start();
    await s.press('settings');
    s.scripts.come('mh-settings-panel');
    const stands: boolean[] = [];
    const watch = new MutationObserver(() => { const panel = s.find('mh-settings-panel'); if (panel) stands.push(panel.open); });
    watch.observe(s.root, { childList: true, subtree: true });
    await s.settle();
    watch.disconnect();
    expect([stands[0], s.find('mh-settings-panel')!.open]).toEqual([false, true]);
  });

  test('two taps ask once and open one', async () => {
    const s = await start();
    await s.press('settings');
    await s.press('settings');
    await s.come('mh-settings-panel');
    expect([s.scripts.asked, deepAll(s.app, 'mh-settings-panel').length, s.find('mh-settings-panel')!.open]).toEqual([['mh-settings-panel'], 1, true]);
  });

  test('who asks for another window gets that one', async () => {
    const s = await start();
    await s.press('settings');
    await s.press('theme');
    await s.come('mh-settings-panel');
    expect(s.find('mh-settings-panel')?.open ?? false).toBe(false);
    await s.come('mh-theme-panel');
    expect([s.find('mh-settings-panel')?.open ?? false, s.find('mh-theme-panel')!.open]).toEqual([false, true]);
  });

  test('Escape leaves a window that is waited for: it does not open any more when it comes', async () => {
    const s = await start();
    const button = await s.press('settings');
    await s.key('Escape');
    await s.come('mh-settings-panel');
    expect([s.find('mh-settings-panel'), focused() === button]).toEqual([null, true]);
    // Escape is as it was again
    const heard = vi.fn();
    window.addEventListener('keydown', heard);
    await s.key('Escape');
    window.removeEventListener('keydown', heard);
    expect(heard).toHaveBeenCalledOnce();
  });

  test('over a pop-up it has its step in the history at once: going back leaves it, and the pop-up stays', async () => {
    const s = await start();
    s.ctx().popups!.open({ boardId: 'd-2', sectionId: 'own:lamps' });
    await s.settle();
    const popup = () => deep(s.app, 'mh-popup') as HTMLElement & { open: boolean };
    const open = () => { s.ctx().widgets!.openCalendar!(spec); return s.settle(); };
    await open();
    window.history.back();
    await s.settle();
    await s.come('mh-calendar-panel');
    expect([s.find('mh-calendar-panel'), popup().open]).toEqual([null, true]);
    await open();
    expect(s.find('mh-calendar-panel')!.spec).toBe(spec);
    window.history.back();
    await s.settle();
    expect([s.find('mh-calendar-panel')!.spec, popup().open]).toEqual([null, true]);
  });

  test('Escape leaves the window that is waited for and not the pop-up under it', async () => {
    const s = await start();
    s.ctx().popups!.open({ boardId: 'd-2', sectionId: 'own:lamps' });
    await s.settle();
    s.ctx().widgets!.openCalendar!(spec);
    await s.settle();
    await s.key('Escape');
    await s.come('mh-calendar-panel');
    expect([s.find('mh-calendar-panel'), (deep(s.app, 'mh-popup') as HTMLElement & { open: boolean }).open]).toEqual([null, true]);
  });

  test('a question for a number that is left before it came is answered with nothing', async () => {
    const s = await start();
    const answer = s.ctx().widgets!.askNumber!({ id: 'v', name: 'Teller', type: 'number', value: 3 });
    await s.settle();
    await s.key('Escape');
    await expect(answer).resolves.toBeNull();
  });

  test('the window of a device waits for no file: a lock, a door or an alarm can always be reached', async () => {
    const s = await start();
    s.ctx().actions.openDevice('hall-lock');
    await s.settle();
    const panel = s.find('mh-device-panel') as unknown as { deviceId: string };
    expect([panel.deviceId, s.scripts.asked]).toEqual(['hall-lock', []]);
    expect(within(s.find('mh-device-panel')!, focused())).toBe(true);
  });

  test('a window that was waited for does not come once the dashboard is left', async () => {
    const s = await start();
    await s.press('settings');
    s.hub.emit({ type: 'authError' });
    await s.settle();
    expect(s.app.state.phase).toBe('connect');
    await s.come('mh-settings-panel');
    await s.settle(GIVE_UP_MS);
    expect([s.find('mh-settings-panel'), s.said()]).toEqual([null, null]);
  });
});

describe('who goes on meanwhile', () => {
  const calendar = async (s: App) => { s.ctx().widgets!.openCalendar!(spec); await s.settle(); };
  /** What somebody can go on to, with what then has to be there still. */
  const ON: [string, (s: App) => unknown, (s: App) => unknown][] = [
    ['opens a lock', (s) => s.ctx().actions.openDevice('hall-lock'), (s) => (s.find('mh-device-panel') as unknown as { deviceId: string }).deviceId === 'hall-lock'],
    ['is asked about a lock', (s) => { s.app.dispatchEvent(new CustomEvent('confirm-danger', { detail: { deviceId: 'hall-lock', capabilityId: 'locked', value: false } })); }, (s) => (s.root.querySelector('mh-dialog.confirm') as unknown as { open: boolean }).open],
    ['opens the window of another widget', (s) => s.ctx().widgets!.openCare!(spec), (s) => s.scripts.asked.includes('mh-care-panel')],
    ['goes to another dashboard', (s) => { s.dashboard().dispatchEvent(new CustomEvent('navigate', { detail: { to: 'board:d-2' } })); }, (s) => s.app.state.boardId === 'd-2'],
    ['swipes to another dashboard', (s) => { (s.app as unknown as { controller: { openBoard(id: string): void } }).controller.openBoard('d-2'); }, (s) => s.app.state.boardId === 'd-2'],
    ['begins to arrange', (s) => { s.dashboard().dispatchEvent(new CustomEvent('toggle-edit')); }, (s) => s.app.state.editing],
    ['opens a pop-up', (s) => { s.ctx().popups!.open({ boardId: 'd-2', sectionId: 'own:lamps' }); }, (s) => (deep(s.app, 'mh-popup') as unknown as { open: boolean }).open],
  ];
  test.each(ON)('to another thing leaves the window that is waited for: somebody %s', async (_what, go, there) => {
    const s = await start();
    await calendar(s);
    await s.settle(SLOW_MS);
    await go(s);
    await s.settle();
    // only who waits for another one is still told so
    expect([there(s), s.said()]).toEqual([true, s.scripts.asked.length > 1 ? 'Het venster wordt geladen…' : null]);
    await s.come('mh-calendar-panel');
    expect([s.find('mh-calendar-panel'), there(s)]).toEqual([null, true]);
  });

  test('nor does a template that is to be written, also over the question about a lock', async () => {
    for (const lock of [(s: App) => s.ctx().actions.openDevice('hall-lock'), (s: App) => { s.app.dispatchEvent(new CustomEvent('confirm-danger', { detail: { deviceId: 'hall-lock', capabilityId: 'locked', value: false } })); }]) {
      const s = await start();
      s.app.templateOpen = { id: 'tpl-aaaaaaaaaaaaaaaa', text: '<template name="Strak" for="any"><face size="small wide"><name/></face></template>' };
      await s.settle();
      expect(s.scripts.asked).toEqual(['mh-template-editor']);
      lock(s);
      await s.settle();
      await s.come('mh-template-editor');
      expect([s.app.templateOpen, s.find('mh-template-editor')]).toEqual([null, null]);
      s.app.remove();
    }
  });

  test('the settings do not come over a lock that was opened since, and one Escape closes that lock', async () => {
    const s = await start();
    await s.press('settings');
    s.ctx().actions.openDevice('hall-lock');
    await s.settle();
    await s.key('Escape');
    expect(s.app.state.openDeviceId).toBeNull();
    await s.come('mh-settings-panel');
    expect([s.find('mh-settings-panel'), s.app.panel]).toEqual([null, 'none']);
  });

  test('of two windows that are asked for one after the other only the last opens, whichever comes first', async () => {
    const s = await start();
    await calendar(s);
    s.ctx().widgets!.openCare!(spec);
    await s.settle();
    await s.come('mh-care-panel');
    await s.come('mh-calendar-panel');
    expect([s.find('mh-calendar-panel'), s.find('mh-care-panel')!.spec]).toEqual([null, spec]);
  });

  test('a window that is asked for in the window under it comes over that one', async () => {
    const s = await start();
    s.ctx().widgets!.openLogic!(spec);
    await s.settle();
    await s.come('mh-logic-panel');
    void s.ctx().widgets!.askNumber!({ id: 'v', name: 'Teller', type: 'number', value: 3 });
    await s.settle();
    await s.come('mh-number-dialog');
    expect([s.find('mh-logic-panel')!.spec, s.find('mh-number-dialog')!.open]).toEqual([spec, true]);
  });

  const popupOpen = (s: App) => (deep(s.app, 'mh-popup') as HTMLElement & { open: boolean }).open;
  /** What a window is asked for from, with how that is left. */
  const FROM: [string, AnyWindow, (s: App) => unknown, (s: App) => unknown, (s: App) => boolean][] = [
    ['the window under it', 'mh-number-dialog', async (s) => {
      s.ctx().widgets!.openLogic!(spec);
      await s.settle();
      await s.come('mh-logic-panel');
      void s.ctx().widgets!.askNumber!({ id: 'v', name: 'Teller', type: 'number', value: 3 });
    }, (s) => s.find('mh-logic-panel')!.dispatchEvent(new CustomEvent('close')), (s) => s.find('mh-logic-panel')!.spec !== null],
    ['the pop-up under it', 'mh-calendar-panel', async (s) => {
      s.ctx().popups!.open({ boardId: 'd-2', sectionId: 'own:lamps' });
      await s.settle();
      s.ctx().widgets!.openCalendar!(spec);
    }, (s) => (s.app as unknown as { popups: { back(): void } }).popups.back(), popupOpen],
  ];
  test.each(FROM)('who closes %s leaves the window that was asked for from there as well', async (_what, tag, ask, leave, under) => {
    const s = await start();
    await ask(s);
    await s.settle();
    expect([s.scripts.asked.includes(tag), under(s)]).toEqual([true, true]);
    await leave(s);
    await s.settle();
    await s.come(tag);
    expect([s.find(tag), under(s)]).toEqual([null, false]);
  });

  test('the same window for something else is that window still', async () => {
    const s = await start();
    await calendar(s);
    const other = { ...spec, id: 'w2' };
    s.ctx().widgets!.openCalendar!(other);
    await s.settle();
    await s.come('mh-calendar-panel');
    expect(s.find('mh-calendar-panel')!.spec).toBe(other);
  });

  const HOLDS: [string, () => Event, () => Event][] = [
    ['a finger', () => new PointerEvent('pointerdown', { bubbles: true, composed: true, pointerId: 1 }), () => new PointerEvent('pointerup', { bubbles: true, composed: true, pointerId: 1 })],
    ['a key', () => new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }), () => new KeyboardEvent('keyup', { key: 'Enter', bubbles: true, composed: true })],
  ];
  test.each(HOLDS)('%s that holds something on the page is not broken off: the window comes when it lets go', async (_what, down, up) => {
    const s = await start({ page: () => 'unreachable' });
    await calendar(s);
    s.dashboard().dispatchEvent(down());
    await s.come('mh-calendar-panel');
    expect(s.find('mh-calendar-panel')).toBeNull();
    // however long that takes
    await s.settle(GIVE_UP_MS);
    expect([s.find('mh-calendar-panel'), s.said() === null || s.said() === 'Het venster wordt geladen…']).toEqual([null, true]);
    s.dashboard().dispatchEvent(up());
    await s.settle();
    expect([s.find('mh-calendar-panel')!.spec, s.said()]).toEqual([spec, null]);
  });

  test('nor is what somebody begins to hold just when the window is about to open', async () => {
    const s = await start();
    await calendar(s);
    s.scripts.come('mh-calendar-panel');
    while (!s.find('mh-calendar-panel')) await Promise.resolve();
    s.dashboard().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true, pointerId: 1 }));
    await s.settle();
    expect(s.find('mh-calendar-panel')!.spec).toBeNull();
    s.dashboard().dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true, pointerId: 1 }));
    await s.settle();
    expect(s.find('mh-calendar-panel')!.spec).toBe(spec);
  });

  test('nor by the page that starts anew for a newer version: that waits for a button then', async () => {
    const s = await start({ served: true, page: () => 'newer' });
    await calendar(s);
    s.dashboard().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true, pointerId: 1 }));
    await s.fail('mh-calendar-panel');
    expect([s.said(), s.reload.mock.calls.length]).toEqual(['Er is een nieuwe versie van het dashboard. Vernieuw de pagina om dit venster te openen.', 0]);
  });
});

test('an app that was taken off the page opens no window there, which would keep the focus of the page to itself; back on it the window is there', async () => {
  const s = await start();
  await s.press('settings');
  await s.come('mh-settings-panel');
  s.app.remove();
  s.app.requestUpdate();
  await s.settle();
  expect(s.find('mh-settings-panel')).toBeNull();
  document.body.append(s.app);
  await s.settle();
  expect([s.app.panel, s.find('mh-settings-panel')!.open]).toEqual(['settings', true]);
});

describe('waiting', () => {
  test('who waits a while is told so, until the window is there', async () => {
    const s = await start();
    await s.press('settings');
    expect(s.said()).toBeNull();
    await s.settle(SLOW_MS);
    expect(s.said()).toBe('Het venster wordt geladen…');
    // as long as it takes
    await s.settle(SNACKBAR_ERROR_MS);
    expect(s.said()).toBe('Het venster wordt geladen…');
    await s.come('mh-settings-panel');
    expect([s.said(), s.find('mh-settings-panel')!.open]).toEqual([null, true]);
  });

  test('and until nobody waits any more', async () => {
    const s = await start();
    await s.press('settings');
    await s.settle(SLOW_MS);
    await s.key('Escape');
    expect(s.said()).toBeNull();
  });

  test('what takes too long is told as something that did not come, and is there the next time', async () => {
    const s = await start({ page: () => 'unreachable' });
    await s.press('settings');
    await s.settle(GIVE_UP_MS);
    expect([s.said(), s.find('mh-settings-panel')]).toEqual(['Dit venster kon niet worden geladen. Kijk of er verbinding is en probeer het nog eens.', null]);
    await s.come('mh-settings-panel');
    expect(s.find('mh-settings-panel')).toBeNull();
    await s.press('settings');
    expect(s.find('mh-settings-panel')!.open).toBe(true);
  });
});

describe('a script that does not come', () => {
  test('without a connection somebody hears so, and the next tap tries again', async () => {
    const s = await start({ served: true, page: () => 'unreachable' });
    await s.press('settings');
    await s.fail('mh-settings-panel');
    expect([s.said(), s.app.panel, s.reload.mock.calls.length]).toEqual(['Dit venster kon niet worden geladen. Kijk of er verbinding is en probeer het nog eens.', 'none', 0]);
    await s.press('settings');
    expect(s.scripts.asked).toEqual(['mh-settings-panel', 'mh-settings-panel']);
    await s.come('mh-settings-panel');
    expect(s.find('mh-settings-panel')!.open).toBe(true);
  });

  test('of the version that is there still, a button loads the page anew', async () => {
    const s = await start({ served: true });
    await s.press('settings');
    await s.fail('mh-settings-panel');
    expect([s.said(), s.reload.mock.calls.length]).toEqual(['Dit venster kon niet worden geladen. Probeer het nog eens, of vernieuw de pagina.', 0]);
    await s.act();
    expect(s.reload).toHaveBeenCalledOnce();
  });

  test('when there is a newer version the page goes on with that by itself, with the window that was asked for', async () => {
    const s = await start({ served: true, page: () => 'newer' });
    await s.press('settings');
    await s.fail('mh-settings-panel');
    expect(s.reload).toHaveBeenCalledOnce();
    s.app.remove();
    const again = await start({ served: true });
    await again.come('mh-settings-panel');
    expect(again.find('mh-settings-panel')!.open).toBe(true);
    // it counts once
    again.app.remove();
    const later = await start({ served: true });
    expect(later.app.panel).toBe('none');
  });

  test('the dashboard and the window of a device come back as well', async () => {
    const first = await start({ served: true, page: () => 'newer' });
    first.dashboard().dispatchEvent(new CustomEvent('navigate', { detail: { to: 'board:d-2' } }));
    await first.settle();
    window.sessionStorage.setItem('dashboard.window', JSON.stringify({ at: Date.now(), board: 'd-2', panel: null, device: 'hall-lock' }));
    first.app.remove();
    const s = await start({ served: true });
    expect([s.app.state.boardId, s.app.state.openDeviceId]).toEqual(['d-2', 'hall-lock']);
  });

  type Widgets = NonNullable<UiContext['widgets']>;
  /** Every window of a widget, by what the widget asks for. */
  const OF_WIDGETS: [AnyWindow, (widgets: Widgets, of: WidgetTileSpec) => void][] = [
    ['mh-calendar-panel', (widgets, of) => widgets.openCalendar!(of)],
    ['mh-care-panel', (widgets, of) => widgets.openCare!(of)],
    ['mh-chart-panel', (widgets, of) => widgets.openChart!(of)],
    ['mh-mood-panel', (widgets, of) => widgets.openMoods!(of)],
    ['mh-logic-panel', (widgets, of) => widgets.openLogic!(of)],
    ['mh-people-panel', (widgets, of) => widgets.openPeople!(of)],
    ['mh-timeline-panel', (widgets, of) => widgets.openTimeline!(of)],
    ['mh-list-panel', (widgets, of) => widgets.lists!.open({ ...of, id: 'l', widget: 'list' }, { done: true })],
  ];
  test.each(OF_WIDGETS)('and so does %s, of the same widget', async (tag, ask) => {
    const s = await start({ served: true, page: () => 'newer' });
    ask(s.ctx().widgets!, spec);
    await s.settle();
    await s.fail(tag);
    expect([s.reload.mock.calls.length, s.said()]).toEqual([1, null]);
    s.app.remove();
    const again = await start({ served: true });
    expect(again.scripts.asked).toEqual([tag]);
    await again.come(tag);
    expect(again.find(tag)!.spec).toMatchObject({ id: tag === 'mh-list-panel' ? 'l' : 'w' });
    if (tag === 'mh-list-panel') expect((again.find(tag) as unknown as { done: boolean }).done).toBe(true);
    again.app.remove();
    const later = await start({ served: true });
    expect(later.scripts.asked).toEqual([]);
  });

  test('a window that cannot come back is not lost without a word: it is told, with a button', async () => {
    const s = await start({ served: true, page: () => 'newer' });
    const answer = s.ctx().widgets!.askNumber!({ id: 'v', name: 'Teller', type: 'number', value: 3 });
    await s.settle();
    await s.fail('mh-number-dialog');
    await expect(answer).resolves.toBeNull();
    expect([s.said(), s.reload.mock.calls.length]).toEqual(['Er is een nieuwe versie van het dashboard. Vernieuw de pagina om dit venster te openen.', 0]);
  });

  test('a widget that is gone from every dashboard brings no window back', async () => {
    window.sessionStorage.setItem('dashboard.window', JSON.stringify({ at: Date.now(), board: null, panel: null, device: null, widget: { window: 'mh-calendar-panel', tile: 'gone', done: false } }));
    const s = await start({ served: true });
    expect([s.scripts.asked, s.app.state.phase]).toEqual([[], 'dashboard']);
  });

  const LOSES: [string, (s: App) => unknown, Partial<Options>?][] = [
    ['somebody arranges the dashboard', (s) => { s.dashboard().dispatchEvent(new CustomEvent('toggle-edit')); }],
    ['a pop-up is open', (s) => { s.ctx().popups!.open({ boardId: 'd-2', sectionId: 'own:lamps' }); }],
    ['something is on its way to the hub', () => {}, { settled: () => false }],
    ['somebody typed something', (s) => { const field = document.createElement('input'); field.value = 'melk'; s.dashboard().shadowRoot!.append(field); }],
    ['the page was loaded anew for it just now', () => {}],
  ];
  test.each(LOSES)('it does not when %s: then it is told, with a button', async (what, before, options = {}) => {
    if (what.includes('just now')) window.sessionStorage.setItem('dashboard.window', JSON.stringify({ at: Date.now(), board: null, panel: null, device: null }));
    const s = await start({ served: true, page: () => 'newer', ...options });
    await before(s);
    await s.settle();
    s.ctx().widgets!.openCalendar!(spec);
    await s.settle();
    await s.fail('mh-calendar-panel');
    expect([s.said(), s.reload.mock.calls.length]).toEqual(['Er is een nieuwe versie van het dashboard. Vernieuw de pagina om dit venster te openen.', 0]);
    await s.act();
    expect(s.reload).toHaveBeenCalledOnce();
  });
});

describe('the first start', () => {
  const inside = () => { window.localStorage.setItem(PROGRESS_KEY, writeProgress({ hub: HOMEY_ID, step: 'first', choices: defaultChoices('#3a5ba9'), since: Date.now() })); };

  test('comes as soon as its script is there, with the look of a dashboard that is on its way until then, and has the focus', async () => {
    inside();
    const s = await start({ served: true });
    expect([s.find('mh-onboarding'), s.scripts.asked, deepAll(s.app, 'mh-skeleton').length]).toEqual([null, ['mh-onboarding'], 1]);
    await s.come('mh-onboarding');
    expect(s.find('mh-onboarding')).not.toBeNull();
    expect(s.find('mh-dashboard')).toBeNull();
  });

  test('that does not come leaves the dashboard, says so, and goes on the next time', async () => {
    inside();
    const s = await start({ served: true });
    await s.fail('mh-onboarding');
    expect([s.find('mh-onboarding'), deepAll(s.app, 'mh-skeleton').length, s.said()]).toEqual([null, 0, 'De eerste stappen konden niet worden geladen. Vernieuw de pagina om ze te doorlopen.']);
    s.app.remove();
    const again = await start({ served: true });
    await again.come('mh-onboarding');
    expect(again.find('mh-onboarding')).not.toBeNull();
  });
});

describe('the helper of the other tests', () => {
  test.each<[SeenWindow, 'settings' | 'theme']>([['mh-settings-panel', 'settings'], ['mh-theme-panel', 'theme']])('leaves %s as somebody does who opened and closed it', async (tag, to) => {
    const looks = (s: App) => { const panel = s.find(tag)!; return [panel.open, panel.outerHTML, s.windows(), panel.shadowRoot!.querySelectorAll('*').length > 0]; };
    const opened = await start();
    opened.scripts.come(tag as AnyWindow);
    await opened.press(to);
    await opened.key('Escape');
    const real = looks(opened);
    opened.app.remove();
    const seen = await start();
    seen.scripts.come(tag as AnyWindow);
    windowsSeen(seen.app, tag);
    await seen.settle();
    expect(looks(seen)).toEqual(real);
  });
});
