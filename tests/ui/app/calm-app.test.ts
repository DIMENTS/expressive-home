// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { toSnapshot } from '../../../src/homey/map';
import type { HubLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import { createLooksStore, emptyStoredLooks } from '../../../src/storage/looks-store';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import { emptyLooksDoc } from '../../../src/theme/looks-doc';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import type { UiContext } from '../../../src/ui/app/context';
import type { MhSettingsPanel } from '../../../src/ui/panels/settings-panel';
import { defaultWall } from '../../../src/wall/settings';
import { loadApp, windowsSeen, type SeenWindow } from '../../helpers/app';
import { deepAll } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { board, heroSection, hubLayout, overview, ownSection } from '../../helpers/layout';
import '../../helpers/quick-style';
import '../../helpers/shadow-focus';

// Drawing sparingly, in the whole app: what the switch in the settings does, and when a device finds out for itself that it needs it.

/** Opened before and closed again: what these tests ask of them, they ask of a closed window. */
const SEEN: readonly SeenWindow[] = ['mh-settings-panel', 'mh-theme-panel', 'mh-wall-panel'];
beforeAll(loadApp, 60_000);
const written = new Map<CSSStyleSheet, string>();
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  window.localStorage.clear();
  written.clear();
  vi.spyOn(CSSStyleSheet.prototype, 'replaceSync').mockImplementation(function put(this: CSSStyleSheet, text: string) { written.set(this, text); });
});
afterEach(() => { document.body.replaceChildren(); document.adoptedStyleSheets = []; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const settle = async (app: MhApp) => { for (let i = 0; i < 5; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };

const theme = (id: string, text: string, version = 2): ThemeFile => ({ format: 2, id: `t-00000000000000${id}`, name: id, maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0', css: { version, text } });
const GLASS = theme('f1', '::part(tile-backdrop kind-light) { background: #11223344; backdrop-filter: blur(9px) } ::part(tile-icon) { rotate: 3deg }');
const GLOW = theme('f2', '@keyframes glow { to { color: #fff } } ::part(tile) { box-shadow: 0 0 4px #3f3; animation: glow 4s infinite }', 1);

/** A device with a browser of its own; or one that is paired with the hub and may only use, whose house has the first of these themes. */
interface Options { uses?: ThemeFile[]; wall?: boolean; layout?: HubLayout; /** The house of the example, which has devices that raise an alarm. */ house?: boolean }

async function launch({ uses, wall = false, layout, house = false }: Options = {}) {
  const hub = house ? fakeHub({ ...toSnapshot(houseRaw('nl')), homeyId: HOMEY_ID }) : fakeHub();
  const configStore = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  configStore.stored().wall = { ...defaultWall(), on: wall };
  if (layout) configStore.stored().layouts = { [HOMEY_ID]: layout };
  if (uses) {
    const doc = { ...emptyLooksDoc(), revision: 5, themes: uses, cssFrom: Object.fromEntries(uses.map(({ id }) => [id, 'house' as const])) };
    createLooksStore(window.localStorage).save({ ...emptyStoredLooks(), role: 'use', hub: { ...doc, house: { ...doc.house, theme: uses[0]!.id } } });
  }
  const environment: AppEnvironment = {
    ...(uses ? { served: {
      pair: async () => 'ok' as const, mayArrange: () => false, knownRole: () => 'use' as const, onConflict: () => {}, onUnsaved: () => {}, onNight: () => {}, onNewBuild: () => {},
      settled: () => true, reload: () => {}, scanned: () => null, onScanned: () => {}, kind: () => 'tablet' as const, canViewCameras: () => true, onCameras: () => () => {},
      wall: { set: () => {}, onAction: () => {}, tryOff: async () => null, onName: () => {} },
    } } : {}),
    configStore, createRealClient: () => hub, createDemoClient: () => hub, looksStore: createLooksStore(window.localStorage),
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'], watchStored: () => () => {},
  };
  const app = document.createElement('mh-app') as MhApp;
  windowsSeen(app, ...SEEN);
  app.environment = environment;
  document.body.append(app);
  await settle(app);
  const send = async (selector: string, type: string, detail: unknown = null): Promise<void> => {
    app.shadowRoot!.querySelector(selector)!.dispatchEvent(new CustomEvent(type, { detail }));
    await settle(app);
  };
  const settings = () => app.shadowRoot!.querySelector<MhSettingsPanel>('mh-settings-panel')!;
  return {
    app, send,
    box: () => (app as unknown as { ctx: UiContext }).ctx.box!,
    use: (file: ThemeFile): Promise<void> => send('mh-theme-panel', 'look-save', { file, poor: 0, cssFrom: 'house' }),
    /** The switch in the settings, as somebody finds it and taps it. */
    toggle: async (): Promise<void> => {
      await send('mh-dashboard', 'navigate', { to: 'settings' });
      const own = deepAll(settings(), 'mh-switch').find((one) => one.getAttribute('label') === 'Zuinig tekenen')!;
      own.shadowRoot!.querySelector<HTMLElement>('[role="switch"]')!.click();
      await settle(app);
      await send('mh-settings-panel', 'close');
    },
    calm: () => settings().calm,
    leaks: async (value: boolean): Promise<void> => { hub.emit({ type: 'capability', deviceId: 'kitchen-leak', capabilityId: 'alarm_water', value, at: null }); await settle(app); },
    sheets: () => document.adoptedStyleSheets.map((sheet) => written.get(sheet) ?? ''),
  };
}
const kept = (): unknown => JSON.parse(window.localStorage.getItem('dashboard.calm') ?? 'null');

test('glass and filters make way for a plain colour and come back, and nothing is made anew: no tile, no sheet', async () => {
  const s = await launch();
  await s.use(GLASS);
  const [before, box] = [s.sheets(), s.box()];
  expect(before.at(-1)).toContain('backdrop-filter:blur(9px)');
  expect([s.calm(), box.calm]).toEqual([{ on: false, suggest: false }, false]);
  const tiles = deepAll(s.app, '[data-tile-id]');
  expect(tiles.length).toBeGreaterThan(0);
  const calls = vi.mocked(CSSStyleSheet.prototype.replaceSync).mock.calls.length;

  await s.toggle();
  expect([s.calm(), s.box().calm]).toEqual([{ on: true, suggest: false }, true]);
  expect(s.sheets().slice(0, -1)).toEqual(before.slice(0, -1));
  expect(s.sheets().at(-1)).toBe('mh-app::part(tile-backdrop kind-light free){background:var(--_bg,var(--tile-bg))}');
  expect(s.sheets().join()).not.toContain('blur');
  // the same places are free, and what was found of the glass does not count for what stands in its place
  expect(s.box()).toEqual({ ...box, calm: true, cssKey: s.box().cssKey });
  expect(s.box().cssKey).not.toBe(box.cssKey);
  expect(kept()).toEqual({ version: 1, hand: true, measured: {} });

  await s.toggle();
  expect([s.sheets(), s.box(), s.calm()]).toEqual([before, box, { on: false, suggest: false }]);
  expect(vi.mocked(CSSStyleSheet.prototype.replaceSync).mock.calls).toHaveLength(calls);
  expect(deepAll(s.app, '[data-tile-id]').every((tile, at) => tile === tiles[at])).toBe(true);
  // somebody chose it, so it stays what was chosen
  expect(kept()).toEqual({ version: 1, hand: false, measured: {} });
});

test('it is a choice of this device: there after a new start, from the first drawing on, for every theme', async () => {
  const first = await launch();
  await first.use(GLASS);
  await first.toggle();
  first.app.remove();
  document.adoptedStyleSheets = [];
  written.clear();
  const again = await launch();
  expect([again.calm().on, again.box().calm]).toEqual([true, true]);
  expect([...written.values()].join()).toContain('background:var(--_bg,var(--tile-bg))');
  expect(again.sheets().join()).not.toContain('blur');
  await again.use(GLOW);
  expect(again.calm().on).toBe(true);
});

test('CSS of version 1 loses what moves by itself and nothing else', async () => {
  const s = await launch();
  await s.use(GLOW);
  const before = s.sheets();
  expect(before.join()).toContain('animation:');
  await s.toggle();
  expect(s.sheets().filter((sheet) => sheet !== '')).toEqual(['mh-app::part(tile){box-shadow:0 0 4px #3f3}']);
  await s.toggle();
  expect(s.sheets()).toEqual(before);
});

test('without own CSS the switch changes nothing that is to be seen', async () => {
  const s = await launch();
  const [before, look] = [s.sheets(), document.documentElement.style.cssText];
  await s.toggle();
  expect([s.sheets(), document.documentElement.style.cssText, s.app.style.cssText]).toEqual([before, look, '']);
  expect(s.box()).toMatchObject({ free: NOTHING_FREE, version: 0, cssKey: '', calm: true });
});

test('nothing is kept until somebody chooses', async () => {
  const s = await launch();
  await s.use(GLASS);
  expect(kept()).toBeNull();
});

describe('a device that measures for itself', () => {
  const HEAVIER = theme('f3', '::part(tile-backdrop kind-light) { background: #11223344; backdrop-filter: blur(12px) }');
  /** Only drawn another way: nothing that costs a device much. */
  const EASY = theme('f4', '@keyframes comes { from { opacity: 0 } } ::part(tile-icon) { rotate: 3deg; animation: comes 1s }');

  /** A browser that draws when the test has it do so. */
  function pictures() {
    let [at, id] = [1000, 0];
    const asked = new Map<number, FrameRequestCallback>();
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => { asked.set(id += 1, run); return id; });
    vi.stubGlobal('cancelAnimationFrame', (own: number) => { asked.delete(own); });
    vi.spyOn(performance, 'now').mockImplementation(() => at);
    const draw = (gap: number, times: number): void => {
      for (let time = 0; time < times; time += 1) {
        at += gap;
        const now = [...asked.values()];
        asked.clear();
        for (const run of now) run(at);
      }
    };
    return {
      /** Every so many ms a picture, for so long. */
      go: async (app: MhApp, gap: number, ms: number): Promise<void> => { draw(gap, Math.ceil(ms / gap)); await settle(app); },
      /** Whether anything waits for a picture, also after what was asked for once has come. */
      measures: async (app: MhApp): Promise<boolean> => { draw(16, 20); await settle(app); return asked.size > 0; },
    };
  }
  const [MINUTE, SLOW, SMOOTH] = [63_000, 60, 1000 / 60];
  const message = (app: MhApp): string => app.shadowRoot!.querySelector('mh-snackbar')!.message?.text ?? '';
  const HEAVY = 'Zuinig tekenen staat aan: dit thema is zwaar voor dit apparaat';
  const hidden = (on: boolean): void => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(on ? 'hidden' : 'visible');
    document.dispatchEvent(new Event('visibilitychange'));
  };

  test('measures nothing, and listens to nothing, without own CSS that is heavy to draw', async () => {
    const p = pictures();
    const listens = vi.spyOn(document, 'addEventListener');
    const s = await launch();
    expect(await p.measures(s.app)).toBe(false);
    const before = listens.mock.calls.length;
    for (const { id } of BUILT_IN) {
      await s.send('mh-theme-panel', 'look-choose', { target: 'device', theme: id });
      expect([id, await p.measures(s.app)]).toEqual([id, false]);
    }
    for (const file of [EASY, GLOW]) {
      await s.use(file);
      expect([file.id, await p.measures(s.app)]).toEqual([file.id, false]);
    }
    await p.go(s.app, SLOW, MINUTE);
    expect([kept(), listens.mock.calls.length]).toEqual([null, before]);
  });

  test('measures each theme once, for a minute; a device somebody set up suggests it in the settings and leaves it at that', async () => {
    const p = pictures();
    const s = await launch();
    await s.use(GLASS);
    const sheets = s.sheets();
    expect(await p.measures(s.app)).toBe(true);
    await p.go(s.app, SLOW, MINUTE);
    expect([s.calm(), s.box().calm, s.sheets(), message(s.app)]).toEqual([{ on: false, suggest: true }, false, sheets, '']);
    expect(kept()).toEqual({ version: 1, hand: null, measured: { [s.box().cssKey]: 'heavy' } });
    expect(await p.measures(s.app)).toBe(false);
    // another theme begins anew
    await s.use(HEAVIER);
    expect([s.calm(), await p.measures(s.app)]).toEqual([{ on: false, suggest: false }, true]);
    await p.go(s.app, SMOOTH, MINUTE);
    expect([s.calm(), Object.values((kept() as { measured: object }).measured)]).toEqual([{ on: false, suggest: false }, ['heavy', 'light']]);
    // and what was measured is known, also after a new start
    await s.use(GLASS);
    expect([s.calm().suggest, await p.measures(s.app)]).toEqual([true, false]);
    s.app.remove();
    const again = await launch();
    expect([again.calm().suggest, await p.measures(again.app)]).toEqual([true, false]);
  });

  test('a tablet on the wall that may only use turns it on by itself, and says so once', async () => {
    const p = pictures();
    const s = await launch({ uses: [GLASS], wall: true });
    expect(s.sheets().join()).toContain('blur(9px)');
    await p.go(s.app, SLOW, MINUTE);
    expect([s.calm(), s.box().calm, s.sheets().join().includes('blur'), message(s.app)]).toEqual([{ on: true, suggest: false }, true, false, HEAVY]);
    expect(await p.measures(s.app)).toBe(false);
    s.app.remove();
    // from the first drawing on, and nothing is told again
    const again = await launch({ uses: [GLASS], wall: true });
    expect([again.calm().on, again.sheets().join().includes('blur'), message(again.app)]).toEqual([true, false, '']);
    again.app.remove();
    // the house gets another theme: that one is drawn in full until it was measured, too
    const other = await launch({ uses: [HEAVIER, GLASS], wall: true });
    expect([other.calm().on, other.sheets().join().includes('blur(12px)'), await p.measures(other.app)]).toEqual([false, true, true]);
    await p.go(other.app, SMOOTH, MINUTE);
    expect([other.calm(), message(other.app)]).toEqual([{ on: false, suggest: false }, '']);
  });

  test('what may only use and is no tablet on the wall changes nothing by itself', async () => {
    const p = pictures();
    const s = await launch({ uses: [GLASS] });
    await p.go(s.app, SLOW, MINUTE);
    expect([s.calm(), s.sheets().join().includes('blur(9px)'), message(s.app)]).toEqual([{ on: false, suggest: true }, true, '']);
  });

  test('where somebody chose, that stays, for every theme: nothing is measured, also not what was being measured', async () => {
    const p = pictures();
    const s = await launch({ uses: [GLASS], wall: true });
    await p.go(s.app, SLOW, MINUTE / 2);
    await s.toggle();
    await s.toggle();
    expect([s.calm(), await p.measures(s.app)]).toEqual([{ on: false, suggest: false }, false]);
    await p.go(s.app, SLOW, MINUTE);
    expect([s.calm().on, message(s.app), kept()]).toEqual([false, '', { version: 1, hand: false, measured: {} }]);
    s.app.remove();
    const other = await launch({ uses: [HEAVIER], wall: true });
    expect([other.calm(), await p.measures(other.app)]).toEqual([{ on: false, suggest: false }, false]);
  });

  test.each([true, false])('what somebody chose in another window meanwhile (%s) holds, and is not told as if the tablet did it', async (hand) => {
    const p = pictures();
    const s = await launch({ uses: [GLASS], wall: true });
    await p.go(s.app, SLOW, MINUTE / 2);
    window.localStorage.setItem('dashboard.calm', JSON.stringify({ version: 1, hand, measured: {} }));
    await p.go(s.app, SLOW, MINUTE);
    expect([s.calm(), message(s.app)]).toEqual([{ on: hand, suggest: false }, '']);
    expect(kept()).toMatchObject({ hand });
  });

  test('somebody who turns off what the tablet turned on keeps it off', async () => {
    const p = pictures();
    const s = await launch({ uses: [GLASS], wall: true });
    await p.go(s.app, SLOW, MINUTE);
    expect(s.calm().on).toBe(true);
    await s.toggle();
    expect([s.calm(), s.sheets().join().includes('blur(9px)'), await p.measures(s.app)]).toEqual([{ on: false, suggest: false }, true, false]);
  });

  test('only the dashboard in view counts: not under a window, a pop-up or the rest screen, nor while arranging or on a hidden page', async () => {
    const p = pictures();
    const s = await launch({ wall: true, layout: hubLayout([overview([heroSection(), ownSection('own:a')]), board('d-pop', [], { name: 'Buiten', inBar: false })]) });
    await s.use(GLASS);
    const inner = s.app as unknown as { ctx: UiContext; popups: { closeAll(): Promise<void> }; wall: { preview(look: 'day'): void }; wallMessage: unknown; controller: { setEditing(on: boolean): void } };
    const covers: Record<string, [on: () => unknown, off: () => unknown]> = {
      settings: [() => s.send('mh-dashboard', 'navigate', { to: 'settings' }), () => s.send('mh-settings-panel', 'close')],
      'pop-up': [() => inner.ctx.popups!.open({ boardId: 'd-pop' }), () => inner.popups.closeAll()],
      message: [() => { inner.wallMessage = { text: 'De was is klaar', at: Date.now(), until: null }; }, () => { inner.wallMessage = null; }],
      // looked at from its own window, which is there again after it
      'rest screen': [() => inner.wall.preview('day'), async () => { s.app.shadowRoot!.querySelector('mh-rest-screen')!.dispatchEvent(new Event('click', { bubbles: true, cancelable: true, composed: true })); await vi.waitFor(() => { expect(s.app.shadowRoot!.querySelector('mh-rest-screen')).toBeNull(); }); await s.send('mh-wall-panel', 'close'); }],
      arranging: [() => inner.controller.setEditing(true), () => inner.controller.setEditing(false)],
      hidden: [() => hidden(true), () => hidden(false)],
    };
    for (const [what, [on, off]] of Object.entries(covers)) {
      expect([what, 'before', await p.measures(s.app)]).toEqual([what, 'before', true]);
      await on();
      await settle(s.app);
      expect([what, await p.measures(s.app)]).toEqual([what, false]);
      await p.go(s.app, SLOW, MINUTE);
      await off();
      await settle(s.app);
    }
    expect(kept()).toBeNull();
    await p.go(s.app, SMOOTH, MINUTE);
    expect([Object.values((kept() as { measured: object }).measured), s.calm()]).toEqual([['light'], { on: false, suggest: false }]);
  });

  describe('with a theme that is heavy by what it keeps moving', () => {
    const TURN = '@keyframes turn { to { rotate: 1turn } }';
    const TURNS = theme('f5', `${TURN} ::part(tile-icon) { animation: turn 4s infinite }`);
    const found = (): string[] => Object.values((kept() as { measured: Record<string, string> } | null)?.measured ?? {});
    const plays = (app: MhApp): string => app.style.getPropertyValue('--own-play');
    /** The clock of the device; whatever waits goes on by itself. */
    const at = (time: string): void => { vi.useFakeTimers({ toFake: ['Date'], now: new Date(`2026-11-23T${time}:00`) }); };
    /** The device looks at its clock, as it does every minute; and somebody uses it, so no rest screen lies over the dashboard. */
    const minutePasses = async (app: MhApp): Promise<void> => {
      const { wall } = app as unknown as { wall: { setFlow(of: null): void; wake(): void; shown: string } };
      wall.setFlow(null);
      await settle(app);
      wall.wake();
      await vi.waitFor(() => { expect([wall.shown, app.shadowRoot!.querySelector('mh-rest-screen')]).toEqual(['none', null]); });
      await settle(app);
    };
    afterEach(() => { vi.useRealTimers(); });

    test('what stands still at night is not measured then: the tablet finds out by day', async () => {
      at('23:00');
      const p = pictures();
      const s = await launch({ uses: [TURNS], wall: true });
      expect([plays(s.app), await p.measures(s.app)]).toEqual(['paused', false]);
      await p.go(s.app, SMOOTH, MINUTE);
      expect([kept(), s.calm()]).toEqual([null, { on: false, suggest: false }]);
      // it goes on by itself in the morning, and nothing of the night makes up for what comes late by day
      at('07:31');
      await minutePasses(s.app);
      expect([plays(s.app), await p.measures(s.app)]).toEqual(['', true]);
      await p.go(s.app, SLOW, MINUTE);
      expect([found(), s.calm(), message(s.app)]).toEqual([['heavy'], { on: true, suggest: false }, HEAVY]);
    });

    test('a night in the middle of it does not count, and what was seen before still does', async () => {
      at('22:00');
      const p = pictures();
      const s = await launch({ uses: [TURNS], wall: true });
      await p.go(s.app, SLOW, MINUTE / 2);
      at('22:31');
      await minutePasses(s.app);
      expect([plays(s.app), await p.measures(s.app)]).toEqual(['paused', false]);
      await p.go(s.app, SMOOTH, 10 * MINUTE);
      expect(found()).toEqual([]);
      at('07:31');
      await minutePasses(s.app);
      await p.go(s.app, SLOW, MINUTE / 2 + 2000);
      expect(found()).toEqual(['heavy']);
    });

    test('nor is it measured while an alarm goes on, from the moment it begins until it is over', async () => {
      const p = pictures();
      const s = await launch({ house: true });
      await s.use(TURNS);
      expect(await p.measures(s.app)).toBe(true);
      await s.leaks(true);
      expect([plays(s.app), await p.measures(s.app)]).toEqual(['paused', false]);
      await p.go(s.app, SMOOTH, 10 * MINUTE);
      expect(found()).toEqual([]);
      await s.leaks(false);
      expect([plays(s.app), await p.measures(s.app)]).toEqual(['', true]);
      await p.go(s.app, SLOW, MINUTE);
      expect(found()).toEqual(['heavy']);
    });

    test('glass is as heavy at night and in an alarm as by day: where nothing stands still, it is measured', async () => {
      at('23:00');
      const p = pictures();
      const s = await launch({ uses: [GLASS], wall: true, house: true });
      await s.leaks(true);
      expect([plays(s.app), await p.measures(s.app)]).toEqual(['', true]);
      await p.go(s.app, SLOW, MINUTE);
      expect(found()).toEqual(['heavy']);
    });
  });

  test('a try-out is not measured, and drawing sparingly neither; an app that is gone asks for nothing', async () => {
    const p = pictures();
    const s = await launch();
    await s.use(EASY);
    await s.send('mh-dashboard', 'navigate', { to: 'theme' });
    await s.send('mh-theme-panel', 'look-preview', { file: GLASS, cssFrom: 'house' });
    expect(s.sheets().join()).toContain('blur(9px)');
    expect(await p.measures(s.app)).toBe(false);
    await s.send('mh-theme-panel', 'look-preview', { file: null });
    await s.send('mh-theme-panel', 'close');
    await s.use(GLASS);
    expect(await p.measures(s.app)).toBe(true);
    await s.toggle();
    expect([s.calm().on, await p.measures(s.app)]).toEqual([true, false]);
    s.app.remove();
    window.localStorage.removeItem('dashboard.calm');
    const other = await launch();
    expect(await p.measures(other.app)).toBe(true);
    // also when it had something to draw as it went
    void other.app.requestUpdate();
    other.app.remove();
    expect(await p.measures(other.app)).toBe(false);
  });
});
