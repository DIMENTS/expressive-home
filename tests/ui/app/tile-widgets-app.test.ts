// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { DeviceTileSpec } from '../../../src/dashboard/types';
import { toSnapshot } from '../../../src/homey/map';
import { t } from '../../../src/i18n';
import { houseRaw } from '../../../src/mock/house';
import type { MhApp } from '../../../src/ui/app/app';
import type { UiContext } from '../../../src/ui/app/context';
import type { Controller } from '../../../src/ui/app/controller';
import type { MhTemplateKinds } from '../../../src/ui/panels/template-kinds';
import { loadDrawing } from '../../../src/ui/tiles/widget-drawn';
import { defaultWall } from '../../../src/wall/settings';
import type { FramePool } from '../../../src/widgets/frame-pool';
import type { WidgetChange, WidgetLibrary } from '../../../src/widgets/library-source';
import type { WidgetFile } from '../../../src/widgets/widget-file';
import { applyWidgetOps, widgetFrom, type Faces, type WidgetOp, type WidgetsDoc } from '../../../src/widgets/widget-library';
import { loadApp } from '../../helpers/app';
import { deepAll, deepText, renderedText } from '../../helpers/deep';
import { drawing } from '../../helpers/drawing-widgets';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { fakeIdb } from '../../helpers/fake-idb';
import { hubLayout, overview, ownSection, tileLayout } from '../../helpers/layout';
import '../../helpers/quick-style';
import '../../helpers/shadow-focus';

// Own widgets that draw tiles, in the whole app: chosen in Theme, told with a way back, and gone again with the widget.

const sees = { narrow: false };
beforeAll(async () => { await loadApp(); await loadDrawing(); }, 60_000);
beforeEach(() => {
  sees.narrow = false;
  vi.stubGlobal('matchMedia', (query: string) => ({ media: query, get matches() { return query === '(width < 600px)' && sees.narrow; }, addEventListener: () => {}, removeEventListener: () => {} }));
  // every tile is in view at once, and none of them has a size here
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.stubGlobal('indexedDB', fakeIdb().idb);
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
  window.localStorage.clear();
});
afterEach(() => { document.body.replaceChildren(); document.adoptedStyleSheets = []; window.location.hash = ''; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const settle = async (app: MhApp) => { for (let i = 0; i < 6; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };
const RING = drawing('ring', 'Thermostaatring', ['climate']);
const DIAL = drawing('dial', 'Wijzer', ['climate', 'light']);
const climate = (id: string, deviceId: string) => tileLayout({ kind: 'climate', id, deviceId, size: 'single' } as DeviceTileSpec);

interface Options { widgets?: WidgetFile[]; faces?: Faces; how?: 'home' | 'key' | 'away'; can?: readonly string[] | null; phone?: boolean; wall?: boolean }

async function launch({ widgets = [RING], faces, how = 'home', can = ['widgets-2', 'faces'], phone = false, wall = false }: Options = {}) {
  sees.narrow = phone;
  const house = { doc: { revision: 1, widgets, ...(faces ? { faces } : {}) } as WidgetsDoc, answer: 'ok' as WidgetChange, asked: [] as WidgetOp[] };
  const heard = new Set<() => void>();
  const adopt = (ops: readonly WidgetOp[]): void => { house.doc = applyWidgetOps(house.doc, ops); for (const listener of [...heard]) listener(); };
  const library: WidgetLibrary = {
    list: () => house.doc.widgets, from: (id) => widgetFrom(house.doc, id), faces: () => house.doc.faces ?? {}, subscribe: (listener) => { heard.add(listener); return () => { heard.delete(listener); }; },
    change: async (ops) => {
      house.asked.push(...ops);
      if (house.answer === 'ok') adopt(ops);
      return house.answer;
    },
  };
  const config = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  config.stored().layouts = { [HOMEY_ID]: hubLayout([overview([ownSection('own:a', [climate('t-1', 'living-thermostat'), climate('t-2', 'bedroom-valve')])])]) };
  if (wall) config.stored().wall = { ...defaultWall(), on: true };
  const hub = fakeHub({ ...toSnapshot(houseRaw('nl')), homeyId: HOMEY_ID });
  if (how === 'key') {
    window.localStorage.setItem('dashboard.widgets', JSON.stringify({ [HOMEY_ID]: house.doc }));
    window.localStorage.setItem('dashboard.widgets.kept', JSON.stringify({ [HOMEY_ID]: house.doc }));
  }
  const app = document.createElement('mh-app') as MhApp;
  app.environment = {
    configStore: config, createRealClient: () => hub, createDemoClient: () => hub,
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'],
    ...(how === 'home' ? { served: {
      pair: async () => 'ok' as const, scanned: () => null, onScanned: () => {}, kind: () => 'tablet' as const, mayArrange: () => true, knownRole: () => 'edit' as const,
      onConflict: () => {}, onUnsaved: () => {}, onNight: () => {}, onNewBuild: () => {}, settled: () => true, reload: () => {}, can: () => can as never, widgets: library,
      wall: { set: () => {}, onAction: () => {}, tryOff: async () => null, onName: () => {} },
    } } : {}),
  };
  document.body.append(app);
  await settle(app);
  const one = <Tag extends keyof HTMLElementTagNameMap>(tag: Tag): HTMLElementTagNameMap[Tag] | undefined => deepAll(app, tag)[0] as HTMLElementTagNameMap[Tag] | undefined;
  const send = async (element: Element | undefined, type: string, detail: unknown = null): Promise<void> => {
    element!.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
    await settle(app);
  };
  const ctx = (): UiContext => (app as unknown as { ctx: UiContext }).ctx;
  return {
    app, house, one, send, ctx, adopt: async (...ops: WidgetOp[]) => { adopt(ops); await settle(app); },
    controller: (app as unknown as { controller: Controller }).controller,
    pool: (): FramePool | undefined => ctx().widgets!.pool,
    /** The widget that draws each of the two tiles, as far as there is a place for its frame. */
    drawn: () => ['t-1', 't-2'].map((id) => deepAll(app, 'mh-tile-widget').find((each) => (each as unknown as { tileId: string }).tileId === id) as unknown as { widget: WidgetFile } | undefined).map((found) => found?.widget.id ?? null),
    said: () => deepText(one('mh-snackbar')!).replace(/\s+/g, ' ').trim(),
    async undo() {
      (deepAll(one('mh-snackbar')!, 'button, mh-button').find((each) => each.textContent!.includes('Ongedaan maken')) as HTMLElement).click();
      await settle(app);
    },
    /** Adding, at the widgets. */
    async add() {
      this.controller.setEditing(true);
      await settle(app);
      await send(one('mh-dashboard'), 'open-add', { sectionId: 'own:a' });
      await send(deepAll(app, 'mh-choice-group').find((each) => each.getRootNode() === one('mh-add-panel')!.shadowRoot), 'change', { value: 'widgets' });
    },
    kinds: () => one('mh-template-kinds') as MhTemplateKinds | undefined,
  };
}

describe('choosing one for a kind', () => {
  test('from the window with the own widgets Theme opens at the kind, and the choice draws every tile of it and is told with a way back', async () => {
    const s = await launch();
    expect(s.drawn()).toEqual([null, null]);
    await s.add();
    await s.send(s.one('mh-own-widgets'), 'choose-face', { kind: 'climate' });
    expect([s.one('mh-add-panel')!.open, s.one('mh-theme-panel')!.open]).toEqual([false, true]);
    const row = deepAll(s.kinds()!, '[data-kind="climate"]')[0] as HTMLElement & { open: boolean };
    expect(row.open).toBe(true);
    const radio = deepAll(row, '[role="radio"]').find((each) => each.getAttribute('aria-label')?.includes('Thermostaatring')) as HTMLElement;
    radio.click();
    await settle(s.app);
    expect(s.house.doc.faces).toEqual({ climate: 'ring' });
    expect(s.drawn()).toEqual(['ring', 'ring']);
    expect(s.said()).toContain('Thermostaatring tekent nu deze tegels: Klimaat.');
    await s.undo();
    expect([s.house.doc.faces, s.drawn()]).toEqual([undefined, [null, null]]);
  });

  test('the way back is to the widget that was there, and never over a choice that came after it', async () => {
    const s = await launch({ widgets: [RING, DIAL], faces: { climate: 'ring' } });
    const panel = (): Element => s.one('mh-theme-panel')!;
    (s.app as unknown as { navigate(to: string): void }).navigate('theme');
    await settle(s.app);
    await s.send(panel(), 'set-face', { kind: 'climate', widget: 'dial' });
    expect(s.drawn()).toEqual(['dial', 'dial']);
    await s.undo();
    expect(s.drawn()).toEqual(['ring', 'ring']);
    await s.send(panel(), 'set-face', { kind: 'climate', widget: null });
    expect(s.said()).toContain('Deze tegels zien er weer uit zoals het thema: Klimaat.');
    await s.adopt({ face: { kind: 'climate', widget: 'dial' } });
    await s.undo();
    expect(s.drawn()).toEqual(['dial', 'dial']);
  });

  test('what the window told itself is not told twice, but that it failed is; the window hears of either', async () => {
    const s = await launch({ faces: { climate: 'ring' } });
    (s.app as unknown as { navigate(to: string): void }).navigate('theme');
    await settle(s.app);
    await s.send(s.one('mh-theme-panel'), 'set-face', { kind: 'climate', widget: null, told: true });
    expect([s.house.doc.faces, s.said()]).toEqual([undefined, '']);
    for (const [answer, says] of [['unreachable', 'Het appje op de Homey is niet bereikbaar'], ['refused', 'Dat mag dit apparaat niet.']] as const) {
      s.house.answer = answer;
      const before = s.ctx();
      await s.send(s.one('mh-theme-panel'), 'set-face', { kind: 'climate', widget: 'ring', told: true });
      expect([s.said().includes(says), s.ctx() === before, s.drawn()]).toEqual([true, false, [null, null]]);
    }
  });

  test('a choice made on another device comes by itself, and with the widget the tiles are the theme’s again', async () => {
    const s = await launch();
    await s.adopt({ face: { kind: 'climate', widget: 'ring' } });
    expect(s.drawn()).toEqual(['ring', 'ring']);
    await s.adopt({ remove: 'ring' });
    expect(s.drawn()).toEqual([null, null]);
  });

  test('Theme opened from the bar begins as it always does, also after that', async () => {
    const s = await launch();
    const go = (s.app as unknown as { navigate(to: string, at?: string): void }).navigate.bind(s.app);
    go('theme', 'climate');
    await settle(s.app);
    expect(s.kinds()).toBeDefined();
    await s.send(s.one('mh-theme-panel'), 'close');
    go('theme');
    await settle(s.app);
    expect(s.kinds()).toBeUndefined();
  });
});

describe('taking one away', () => {
  test('the question says how many tiles it draws', async () => {
    const s = await launch({ faces: { climate: 'ring' } });
    await s.add();
    await s.send(s.one('mh-own-widgets'), 'stand', { kind: 'share', id: 'ring' });
    const remove = deepAll(s.one('mh-own-widgets')!, 'mh-button').find((each) => each.textContent!.trim() === t('ownWidgets.remove')) as HTMLElement;
    remove.click();
    await settle(s.app);
    const question = deepAll(s.app, 'mh-dialog').map((each) => renderedText(each)).join(' ');
    expect(question).toContain('Hij tekent nu 2 tegels. Die zien er daarna weer uit zoals het thema.');
    expect(question).not.toContain('0 plek');
  });
});

describe('whether one can be chosen here', () => {
  test.each<[string, Options, boolean]>([
    ['the app on the hub that knows it', {}, true],
    ['one that does not', { can: ['widgets-2'] }, false],
    ['one that did not say yet', { can: null }, false],
    ['a key alone', { how: 'key' }, true],
  ])('%s', async (_, options, can) => {
    const s = await launch(options);
    expect(s.ctx().widgets!.canDraw!()).toBe(can);
    expect(s.ctx().widgets!.facesHeld!()).toBe(false);
  });

  test('with a key alone everything is in this browser', async () => {
    const s = await launch({ how: 'key', faces: { climate: 'ring' } });
    expect(s.drawn()).toEqual(['ring', 'ring']);
  });

  test('under Fully Kiosk none draws a tile', async () => {
    vi.stubGlobal('fully', { getScreenBrightness: () => 128, setScreenBrightness: () => {} });
    const s = await launch({ faces: { climate: 'ring' } });
    expect([s.ctx().widgets!.facesHeld!(), s.drawn()]).toEqual([true, [null, null]]);
  });

  test('with high contrast on this device none does', async () => {
    const s = await launch({ faces: { climate: 'ring' } });
    s.controller.setDeviceLook({ helder: true });
    await settle(s.app);
    expect([s.ctx().style?.plain, s.drawn()]).toEqual([true, [null, null]]);
  });

  test('on the safe page none does, and Theme says why', async () => {
    window.location.hash = '#veilig';
    const s = await launch({ faces: { climate: 'ring' } });
    expect(s.drawn()).toEqual([null, null]);
    (s.app as unknown as { navigate(to: string, at?: string): void }).navigate('theme', 'climate');
    await settle(s.app);
    expect(renderedText(s.kinds()!)).toContain('Eigen widgets staan nu uit; de tegel ziet eruit zoals het thema.');
  });
});

describe('the places for their frames', () => {
  /** How many of twenty that are in view begin, when each of them is ready at once. */
  const most = async (s: { pool(): FramePool | undefined }): Promise<number> => {
    let begun = 0;
    const seats = Array.from({ length: 20 }, () => {
      const seat = s.pool()!.join('one', { start: () => { begun += 1; queueMicrotask(() => seat.ready()); }, stop: () => { begun -= 1; } });
      return seat;
    });
    for (const seat of seats) seat.seen(true);
    // the two tiles of the page itself draw nothing, and the page is calm
    await new Promise((done) => { setTimeout(done, 350); });
    return begun;
  };

  test('nobody hands them out before the house has such a widget', async () => {
    const s = await launch({ widgets: [] });
    expect(s.pool()).toBeUndefined();
    await s.adopt({ add: RING });
    expect(s.pool()).toBeDefined();
  });

  test.each<[string, Options, number]>([['a laptop', {}, 16], ['a wall tablet', { wall: true }, 8], ['a phone', { phone: true }, 8]])('on %s', async (_, options, n) => {
    expect(await most(await launch(options))).toBe(n);
  });

  test('the clock of the device that is set back meanwhile, as when it hears the time, keeps no tile waiting', async () => {
    const s = await launch({ faces: { climate: 'ring' } });
    const start = vi.fn(), then = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(then);
    s.pool()!.join('one', { start, stop: () => {} }).seen(true);
    clock.mockReturnValue(then - 3_600_000);
    try { await vi.waitFor(() => { expect(start).toHaveBeenCalledOnce(); }); } finally { clock.mockRestore(); }
  });

  test('a dashboard that opens is drawn before the first of its tiles gets one', async () => {
    const s = await launch({ faces: { climate: 'ring' } });
    const start = vi.fn();
    s.pool()!.join('one', { start, stop: () => {} }).seen(true);
    await new Promise((done) => { setTimeout(done, 100); });
    expect(start).not.toHaveBeenCalled();
    await vi.waitFor(() => { expect(start).toHaveBeenCalledOnce(); });
  });

  test('scrolling, swiping and a window that opens put off the next one; the picture of rest stops them', async () => {
    const s = await launch({ wall: true });
    const [busy, rest] = [vi.spyOn(s.pool()!, 'busy'), vi.spyOn(s.pool()!, 'rest')];
    window.dispatchEvent(new Event('scroll'));
    s.one('mh-dashboard')!.dispatchEvent(new Event('touchmove', { bubbles: true, composed: true }));
    expect(busy).toHaveBeenCalledTimes(2);
    (s.app as unknown as { navigate(to: string): void }).navigate('theme');
    await settle(s.app);
    expect(busy).toHaveBeenCalledTimes(3);
    await s.send(s.one('mh-theme-panel'), 'close');
    expect(busy).toHaveBeenCalledTimes(3);
    (s.app as unknown as { wall: { restNow(): void } }).wall.restNow();
    await settle(s.app);
    expect(rest.mock.calls).toEqual([[true]]);
  });

  test('one that got stuck twice draws nothing here any more, until a new version of it comes', async () => {
    const s = await launch({ faces: { climate: 'ring' } });
    const seat = s.pool()!.join('ring', { start: () => {}, stop: () => {} });
    seat.failed();
    seat.failed();
    await settle(s.app);
    expect(s.drawn()).toEqual([null, null]);
    // another widget is no reason
    await s.adopt({ add: DIAL });
    expect(s.drawn()).toEqual([null, null]);
    await s.adopt({ add: drawing('ring', 'Thermostaatring', ['climate'], { widgetVersion: '1.3' }) });
    expect(s.drawn()).toEqual(['ring', 'ring']);
  });

  test('one that hung the page before is off and told so, with a way to try it again', async () => {
    window.sessionStorage.setItem('dashboard.widgetStarting', '["face:ring"]');
    const s = await launch({ faces: { climate: 'ring' } });
    expect([s.pool()!.off('ring'), s.drawn()]).toEqual([true, [null, null]]);
    expect(s.said()).toContain('Thermostaatring liet het dashboard vastlopen en staat hier nu uit. De tegels zien eruit zoals het thema.');
    (deepAll(s.one('mh-snackbar')!, 'button, mh-button').find((each) => each.textContent!.includes('Opnieuw')) as HTMLElement).click();
    await settle(s.app);
    expect([s.pool()!.off('ring'), s.drawn()]).toEqual([false, ['ring', 'ring']]);
    s.app.remove();
    window.sessionStorage.clear();
  });

  test('they go with the page, and a page that comes back has new ones', async () => {
    const s = await launch({ faces: { climate: 'ring' } });
    const before = s.pool()!;
    const end = vi.spyOn(before, 'end');
    s.app.remove();
    expect(end).toHaveBeenCalledTimes(1);
    document.body.append(s.app);
    await settle(s.app);
    expect(s.pool()).not.toBe(before);
    expect(s.drawn()).toEqual(['ring', 'ring']);
  });
});
