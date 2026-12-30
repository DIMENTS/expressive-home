import { expect, test, type Browser, type CDPSession, type ElementHandle, type LaunchOptions, type Page } from '@playwright/test';
import type { TileSpec } from '../src/dashboard/types';
import type { RawHomey } from '../src/homey/types';
import type { DashboardLayout, HubLayout, SectionLayout, TileLayout } from '../src/layout/types';
import { panelSectionId } from '../src/layout/types';
import type { TemplateLibrary } from '../src/templates/source';
import type { LiveTheme } from '../src/theme/live-file';
import { defaultWall } from '../src/wall/settings';
import { addFiles, styleOf } from './box-tools';
import { largeHouse } from './large-plan';
import { bundled, inMemory, median, onProcessor, settled, slowly } from './perf-tools';
import { addPhotos } from './pictures';
import { ID, openPlan, WALL } from './plan-tools';
import { PHOTOS, PICTURES, TEXTS } from './template-tools';
import { GAUGE, keptWidgets, RING, runningWidgets, SWITCH, WHOLE, widgetTile } from './widget-tools';

// All that can be made of a dashboard at the same time, on an old tablet on the wall: a processor six times slower. A theme with
// CSS, a letter, icons and a photo of its own, icons that move and colours that follow the sky and a lamp, over four dashboards:
// sixty templates, a floor plan with sixty points, widgets that draw tiles beside widgets of their own, and one over the whole
// screen. Every part is held to a limit of its own elsewhere; this holds them together to that of the tablet. Beside it, in turns,
// the same house with the same devices on the same four dashboards with nothing of all that, each in a browser of its own.
// Run with `npm run perf -- everything`; it prints its results as JSON.

const SLOWER = 6;
/**
 * What is asked for and not reached yet, as it was measured in this run: the last test holds it against the aim and is expected
 * to fail, so that it says so by itself once it is reached. Until then this says that it does not get worse.
 */
const reached = new Map<Board, number>();
const WORSE = 2.6;
const AIMS = { moreMb: 160, growth: 0.1, tapMs: 200, alarmMs: 1000, open: 1.25 } as const;
const MINUTE = 60_000;
const TILES = 60;
const CHARTS = 12;
const BOARDS = ['d-tiles', 'd-plan', 'd-widgets', 'd-full'] as const;
type Board = (typeof BOARDS)[number];
const THEME = 't-00000000000000aa';
const LAMP = 'plan-33';
const SMOKE = 'kitchen-smoke';
/** The lamp that the colours of a part of the page come from. */
const COLOURS = 'living-mood';
const START = new Date('2026-11-24T18:20:00+01:00');

/** What the CSS of a theme draws in the colour of that lamp. */
const LIT = '::part(section-count) { box-shadow: inset 0 0 0 2px var(--live-lamp-lamp, transparent); }';
/** Over a photo only the base colour goes on with the sky, and the lamp by the CSS that asks for it; the values wait for a page without one. */
const LIVE: LiveTheme = {
  seed: { source: 'sky', colours: { night: '#2b3a67', morning: '#c9706a', day: '#7b4fc4', evening: '#a6422a' } },
  light: {
    'page-bg': { source: 'sky', colours: { night: '#dfe3f2', morning: '#fdf0e2', day: '#eef6fd', evening: '#f6e8ef' } },
    'section-bg': { source: 'sky', colours: { night: '#eceff8', morning: '#fff8ef', day: '#f8fcff', evening: '#fbf3f7' } },
    'tile-on-bg': { source: 'lamp', slot: 'lamp', colours: {} },
  },
};
/** Twenty templates: twelve with a photo, and more than one of those with words and CSS of its own. */
const WRITTEN = 20 - Object.keys(TEXTS).length + 1;
const TEMPLATES: Record<string, string> = { ...TEXTS, ...Object.fromEntries(Array.from({ length: WRITTEN - 1 }, (_, at) => [`written-${at + 1}`, TEXTS['written']!.replace('Geschreven', `Geschreven ${at + 1}`).replace('0.04em', `0.0${at + 1}em`)])) };

interface App extends HTMLElement {
  controller: { openBoard(id: string): void; saveTheme(file: unknown, from: string, takenIn: boolean, live: unknown): boolean; setDeviceLook(change: unknown): boolean };
  templates: { library: TemplateLibrary };
  wall: { wake(): void };
}
/** What goes by the real time, also where the clock of the page is put on. */
interface Real { now(): number; frame(): Promise<void>; under(root: ParentNode): HTMLElement[]; wait(ms: number): Promise<void> }
declare global { interface Window { real: Real; kit: { mockWeather(now: number): unknown } } }

/** The devices and dashboards. `all`: with everything there is. */
function house(all: boolean): { raw: RawHomey; layout: HubLayout; board: string } {
  const { raw, layout: { dashboards: [, plans] } } = largeHouse(true);
  const devices = raw.devices as unknown as Record<string, { id: string; name: string; capabilitiesObj: Record<string, { value: unknown }> }>;
  // what is large is quiet at first: an alarm is what is measured
  for (const { capabilitiesObj } of Object.values(devices)) if (capabilitiesObj['alarm_smoke']) capabilitiesObj['alarm_smoke'].value = false;
  devices[COLOURS]!.capabilitiesObj['onoff']!.value = true;
  for (let at = 0; at < CHARTS; at += 1) devices[`warmth-${at}`] = { ...structuredClone(devices['garden-outside']!), id: `warmth-${at}`, name: `Buiten ${at + 1}` };

  const [plan] = plans!.sections!;
  const [lamps, warm] = (['light', 'climate'] as const).map((kind) => plan!.tiles.filter(({ spec }) => spec.kind === kind)) as [TileLayout[], TileLayout[]];
  const plain = ({ at: _, ...own }: TileLayout, id: string): TileLayout => ({ ...own, id, spec: { ...own.spec, id } as TileSpec });
  const of = (id: string, spec: object): TileLayout => ({ id, spec: { id, size: 'single', ...spec } as TileSpec, size: 'single', label: null, icon: null, source: 'device' });
  const tiles = Array.from({ length: TILES }, (_, at): TileLayout => {
    const [id, turn] = [`a-${at}`, Math.floor(at / 5)];
    // in every five of them a chart and a photo, so that they are all over the page; and one that can be in alarm in sight
    const use = at % 5 === 1 && turn < CHARTS ? 'chart' : at % 5 === 3 && turn < PHOTOS ? `photo-${turn}` : at % 5 === 4 ? ['written', ...Array.from({ length: WRITTEN - 1 }, (__, own) => `written-${own + 1}`)][turn % WRITTEN]! : 'dimmer';
    const own = at === 4 ? of(id, { kind: 'generic', deviceId: SMOKE, capabilityId: 'alarm_smoke' })
      : use === 'chart' ? of(id, { kind: 'sensor', deviceId: `warmth-${turn}`, capabilityId: 'measure_temperature', showCapabilityTitle: false })
        : plain(at === 0 ? lamps.find(({ spec }) => (spec as { deviceId?: string }).deviceId === LAMP)! : lamps[at % lamps.length]!, id);
    return all ? { ...own, template: { use: `tpl-start-${use}` } } : own;
  });
  const section = (id: string, own: TileLayout[], more: Partial<SectionLayout> = {}): SectionLayout => ({ id: `own:${id}`, kind: 'own', column: 'left', name: `Deel ${id}`, icon: 'lightbulb', hero: null, tiles: own, ...more });
  const board = (id: string, sections: SectionLayout[], more: Partial<DashboardLayout> = {}): DashboardLayout => ({ id, name: id, icon: 'bed', sections, ...more });
  const lampTile = (id: string): TileLayout => plain(lamps.find(({ spec }) => (spec as { deviceId?: string }).deviceId === LAMP)!, id);
  const whole = panelSectionId('d-full');
  const { plan: drawn, ...without } = plan!;
  return { raw, board: 'overview', layout: {
    known: [], names: {}, ...(all ? { themeSlots: { [THEME]: { lamp: { deviceId: COLOURS } } } } : {}),
    dashboards: [
      board('overview', [section('start', [lampTile('o-lamp')])]),
      board('d-tiles', Array.from({ length: 6 }, (_, part) => section(`tiles-${part}`, tiles.slice(part * 10, part * 10 + 10), { column: part % 2 === 0 ? 'left' : 'right' }))),
      board('d-plan', [all ? { ...without, plan: drawn! } : { ...without, tiles: plan!.tiles.map((own) => plain(own, own.id)) }], { arrangement: { kind: 'grid', columns: 1 } }),
      board('d-widgets', [section('widgets', [
        lampTile('w-lamp'), ...warm.slice(0, 8).map((own, at) => plain(own, `w-${at}`)),
        widgetTile('w-own-1', SWITCH, { device: 'living-plug', label: 'Meubel' }), widgetTile('w-own-2', GAUGE, { device: 'warmth-0', capability: 'measure_temperature', min: 0, max: 40 }), widgetTile('w-own-3', SWITCH, { device: 'living-ceiling', label: 'Tafel' }),
      ])]),
      { ...board('d-full', [section('panel', [widgetTile('f-own', all ? WHOLE : SWITCH, { device: LAMP })])]), arrangement: { kind: 'panel', ...(all ? { full: true } : {}) } } as DashboardLayout,
    ].map((own) => (own.id === 'd-full' ? { ...own, sections: [{ ...own.sections![0]!, id: whole }] } : own)),
  } };
}

/** The library of the hub knows the weather and the history of values here; and what measures goes by the real time. */
async function beside(page: Page, clock: boolean): Promise<void> {
  const context = page.context();
  await context.addInitScript(() => {
    const [now, raf, wait] = [performance.now.bind(performance), requestAnimationFrame.bind(window), setTimeout.bind(window)];
    const under = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('*')].flatMap((element) => [element, ...(element.shadowRoot ? under(element.shadowRoot) : [])]);
    window.real = { now, under, frame: () => new Promise((done) => { raf(() => done()); }), wait: (ms) => new Promise((done) => { wait(done, ms); }) };
    if (window !== window.top) return;
    let made: () => object;
    const entries = (id: string): object => {
      const [end, step] = [Date.now(), 300_000];
      return { values: Array.from({ length: 288 }, (_, at) => ({ t: new Date(end - (287 - at) * step).toISOString(), v: 12 + 6 * Math.sin((at + id.length * 7) / 30) })), step };
    };
    Object.defineProperty(window, 'HomeyAPIV3Local', {
      set(real: () => object) { made = real; },
      get: () => function () {
        const logs = Array.from({ length: 12 }, (_, at) => ({ id: `homey:device:warmth-${at}:measure_temperature`, type: 'number' }));
        return { ...made(), insights: { getLogs: async () => logs, getLogEntries: async ({ id }: { id: string }) => entries(id) }, weather: { getWeather: async () => window.kit.mockWeather(Date.now()) } };
      },
    });
  });
  await context.addInitScript(await (kit ??= bundled('kit', "export { mockWeather } from '/src/mock/weather-energy.ts';").then((code) => `${code}\nwindow.kit = kit;`)));
  if (clock) await page.clock.install({ time: START });
}
let kit: Promise<string> | undefined;

interface Seat { page: Page; cdp: CDPSession; whole: CDPSession; clean(): Promise<void> }
/** The tablet with that house, on its first dashboard, begun anew after everything was put in it. */
async function open(browser: Browser, baseURL: string, all: boolean, clock = false): Promise<Seat> {
  const own = house(all);
  const { page, clean } = await openPlan(browser, { ...WALL, baseURL, reducedMotion: 'no-preference' }, {
    house: own, before: (page) => beside(page, clock),
    kept: {
      'dashboard.config': {
        version: 3, theme: { seed: '#3b6939', mode: 'light', density: 'comfortable' }, language: 'nl', connection: { homeyId: ID, localAddress: null, apiKey: 'de-sleutel' }, layouts: { [ID]: own.layout }, sectionSeeds: {}, startBoard: 'overview',
        wall: { ...defaultWall(), on: true, after: 10, night: { ...defaultWall().night, on: false } },
      },
      // what the tablet finds of itself after a while would be found in the middle of measuring: here it draws all there is
      'dashboard.calm': { version: 1, hand: false, measured: {} },
      ...keptWidgets(ID, all ? [RING, WHOLE, GAUGE, SWITCH] : [GAUGE, SWITCH], all ? RING : undefined),
    },
  });
  await expect(page.locator('mh-dashboard mh-light-tile, mh-dashboard [data-tile-id]').first()).toBeAttached();
  if (all) {
    await addFiles(page, ['lake', 'shrikhand', 'bulb', 'snowflake']);
    await addPhotos(page, PICTURES);
    const { text, seed, values, knobs } = styleOf('glas');
    await page.evaluate(async ([texts, theme, live]) => {
      const app = document.querySelector<App>('mh-app')!;
      const kept = await app.templates.library.change(Object.entries(texts).map(([id, own]) => ({ save: { id: `tpl-start-${id}`, text: own } })));
      if (!kept.ok) throw new Error(kept.error);
      if (!app.controller.saveTheme(theme, 'house', false, live)) throw new Error('there is no room for the theme');
      app.controller.setDeviceLook({ theme: theme.id, followStyle: false, followMode: false, mode: 'light', seed: null });
    }, [
      TEMPLATES,
      {
        format: 2, id: THEME, name: 'Alles', maker: '', base: 'rustig', seed, userSeed: true, knobs, app: '1.9.0', css: { version: 2, text: `${text}\n${LIT}` },
        values: { both: { 'tile-radius': '20px', ...values, 'font-display': 'asset:shrikhand', 'icon-file-lightbulb': 'asset:bulb', 'icon-file-ac-unit': 'asset:snowflake', 'pick-living': 'on' } },
      }, LIVE,
    ] as const);
    await page.reload();
    await expect.poll(() => page.evaluate(() => [...document.fonts].some(({ family, status }) => family.includes('shrikhand') && status === 'loaded'))).toBe(true);
  }
  await expect(page.locator('mh-dashboard [data-tile-id]').first()).toBeAttached();
  await settled(page);
  return { page, clean, cdp: await page.context().newCDPSession(page), whole: await browser.newBrowserCDPSession() };
}

/** Opens a dashboard: until it has been painted. */
const opened = (page: Page, id: Board | 'overview'): Promise<number> => page.evaluate(async (own) => {
  const start = window.real.now();
  document.querySelector<App>('mh-app')!.controller.openBoard(own);
  await window.real.frame();
  await window.real.frame();
  return window.real.now() - start;
}, id);

/** Whether everything of a dashboard is there. */
async function there(page: Page, id: Board, all: boolean): Promise<void> {
  const of = (tag: string) => page.locator(`mh-dashboard ${tag}`);
  if (id === 'd-tiles') {
    await expect(of('[data-tile-id]')).toHaveCount(TILES);
    await expect(of('[templated]')).toHaveCount(all ? TILES : 0);
    await expect(of('mh-template-chart')).toHaveCount(all ? CHARTS : 0);
    await expect(of('mh-template-photo')).toHaveCount(all ? PHOTOS : 0);
  } else if (id === 'd-plan') await expect(of(all ? 'mh-plan-point' : '[data-tile-id]')).toHaveCount(TILES);
  // eight frames run on a small screen, and the three widgets with a tile of their own are among them
  else if (id === 'd-widgets') await expect.poll(() => runningWidgets(page), { timeout: 20_000 }).toEqual({ drawn: all ? 5 : 0, own: 3 });
  else await expect.poll(() => runningWidgets(page), { timeout: 20_000 }).toEqual({ drawn: 0, own: 1 });
}

/** Everything of every dashboard was in sight once. */
async function visited(page: Page, all: boolean): Promise<void> {
  for (const id of BOARDS) {
    await opened(page, id);
    await there(page, id, all);
    if (id !== 'd-tiles' && id !== 'd-plan') continue;
    await page.mouse.move(700, 450);
    for (let step = 0; step < 10; step += 1) {
      await page.mouse.wheel(0, step < 5 ? 700 : -700);
      await page.evaluate(() => window.real.wait(80));
    }
  }
}

/** What the page and the browser have in memory after everything nobody uses was thrown away. */
const cleared = async ({ cdp, whole }: Seat): Promise<{ heapMb: number; memoryMb: number }> => {
  for (let turn = 0; turn < 2; turn += 1) await cdp.send('HeapProfiler.collectGarbage');
  const { usedSize } = await cdp.send('Runtime.getHeapUsage');
  return { heapMb: usedSize / 1024 / 1024, memoryMb: (await inMemory(whole))! };
};

/** From a finger that is lifted on the lamp of a dashboard until what it touched is painted in its other state. */
async function tapped(page: Page, id: Board, all: boolean): Promise<number> {
  const handle = (await page.evaluateHandle(([board, tile]) => {
    const own = window.real.under(document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard')!.shadowRoot!)
      .find((one) => (board === 'd-full' ? one.localName === 'iframe' : one.dataset['tileId'] === tile || (one.localName === 'mh-plan-point' && (one as unknown as { view: { tileId: string } }).view.tileId === tile)));
    if (!own) throw new Error(`no lamp on ${board}`);
    own.scrollIntoView({ block: 'center' });
    return own;
  }, [id, id === 'd-tiles' ? 'a-0' : id === 'd-widgets' ? 'w-lamp' : 't-33'] as const)) as ElementHandle<HTMLElement>;
  const where = id === 'd-full' ? (await handle.contentFrame())! : page;
  const looked = id === 'd-full' ? await where.evaluateHandle(() => document.querySelector('button')!) : handle;
  await where.evaluate((element) => {
    const w = window as unknown as { answered: Promise<number> };
    // how it is told: the state of a tile, whether a button is pressed, or what is heard of a point
    const state = (): string => {
      const own = element as HTMLElement;
      return JSON.stringify([own.getAttribute('state'), own.getAttribute('aria-pressed'), own.shadowRoot?.querySelector('.touch')?.getAttribute('aria-label')]);
    };
    const before = state();
    w.answered = new Promise((done, failed) => {
      window.addEventListener('pointerup', ({ timeStamp }) => {
        void (async () => {
          while (state() === before) {
            if (window.real.now() - timeStamp > 10_000) { failed(new Error(`it does not answer: ${before}`)); return; }
            await window.real.frame();
          }
          await window.real.frame();
          done(window.real.now() - timeStamp);
        })();
      }, { capture: true, once: true });
    });
    w.answered.catch(() => {});
  }, looked);
  const box = (await handle.boundingBox())!;
  // of the template not on its dial, that would be turned
  const down = id === 'd-full' || (id === 'd-plan' && all) ? box.height / 2 : id === 'd-tiles' && all ? box.height - 24 : 20;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + down);
  return where.evaluate(() => (window as unknown as { answered: Promise<number> }).answered);
}

/**
 * From the news of smoke until it is in sight: said by the dashboard itself, and on a tile with a template as the plain tile in
 * red. `during`: it comes at the moment that a step of the colours is put on the page, or that a widget begins; and
 * while a dashboard opens.
 */
const alarmed = (page: Page, during: 'nothing' | 'step' | 'start', inTile: boolean): Promise<number> => page.evaluate(async ([when, tile, smoke]) => {
  const { real, hub } = window;
  const board = (): ShadowRoot => document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard')!.shadowRoot!;
  const inSight = (): boolean => {
    if (tile) return real.under(board()).some((one) => one.dataset['tileId'] === 'a-4' && one.getAttribute('state') === 'danger' && !one.hasAttribute('templated'));
    const over = board().querySelector('mh-full-alarm')?.shadowRoot?.querySelector('.bar');
    if (over) return over.getClientRects().length > 0;
    return [...(board().querySelector('mh-header')?.shadowRoot?.querySelectorAll('mh-chip[tone="alert"]') ?? []), ...board().querySelectorAll('.panel-alarms mh-chip[tone="alert"]')].some((chip) => chip.getClientRects().length > 0);
  };
  if (inSight()) throw new Error('there is an alarm already');
  let start = 0;
  const news = (): void => { start = real.now(); hub.says(smoke, 'alarm_smoke', true); };
  const until = async (what: () => boolean, name: string): Promise<void> => {
    const from = real.now();
    while (!what()) {
      if (real.now() - from > 45_000) throw new Error(`${name} does not come`);
      await real.frame();
    }
  };
  if (when === 'nothing') news();
  if (when === 'step') {
    const { style } = document.documentElement;
    const before = style.cssText;
    await until(() => style.cssText !== before, 'a step');
    news();
  }
  if (when === 'start') {
    document.querySelector<App>('mh-app')!.controller.openBoard('d-widgets');
    await until(() => real.under(board()).some(({ localName }) => localName === 'iframe'), 'a widget');
    news();
  }
  await until(inSight, 'the alarm');
  await real.frame();
  const took = real.now() - start;
  hub.says(smoke, 'alarm_smoke', false);
  await until(() => !inSight(), 'the end of it');
  return took;
}, [during, inTile, SMOKE] as const);

const whole = (value: number): number => Math.round(value);
const share = (value: number): number => Math.round(value * 100) / 100;
const every = <T,>(of: (id: Board) => T): Record<Board, T> => Object.fromEntries(BOARDS.map((id) => [id, of(id)])) as Record<Board, T>;
const launched = (launch: LaunchOptions) => ({ ...launch, headless: true });

test('all of it together opens soon, answers a tap and takes no more memory than an old tablet has', async ({ playwright, launchOptions, baseURL }) => {
  test.setTimeout(6 * MINUTE);
  const browsers = [await playwright.chromium.launch(launched(launchOptions)), await playwright.chromium.launch(launched(launchOptions))];
  const seats = [await open(browsers[0]!, baseURL!, false), await open(browsers[1]!, baseURL!, true)];
  const memory: { heapMb: number; memoryMb: number }[] = [];
  for (const [at, seat] of seats.entries()) {
    await visited(seat.page, at === 1);
    await opened(seat.page, 'overview');
    await seat.page.evaluate(() => window.real.wait(1500));
    memory.push(await cleared(seat));
  }
  const times = () => every(() => [[], []] as [number[], number[]]);
  const [processor, clock, taps] = [times(), times(), times()];
  const inTurns = async (rounds: number, measure: (seat: Seat, id: Board, at: 0 | 1) => Promise<void>): Promise<void> => {
    for (let round = 0; round < rounds; round += 1) {
      for (const id of BOARDS) {
        for (const at of (round % 2 === 0 ? [0, 1] : [1, 0]) as (0 | 1)[]) {
          await opened(seats[at]!.page, 'overview');
          await seats[at]!.page.evaluate(() => window.real.wait(300));
          await measure(seats[at]!, id, at);
        }
      }
    }
  };
  await inTurns(5, async ({ page, cdp }, id, at) => { processor[id][at].push((await onProcessor(cdp, () => opened(page, id))).allMs); });
  for (const { page } of seats) await slowly(page, SLOWER);
  await inTurns(3, async ({ page }, id, at) => {
    clock[id][at].push(await opened(page, id));
    await there(page, id, at === 1);
    // what is measured and fetched after opening is over
    await page.evaluate(() => window.real.wait(1500));
    for (let turn = 0; turn < 2; turn += 1) {
      taps[id][at].push(await tapped(page, id, at === 1));
      await page.evaluate(() => window.real.wait(300));
    }
  });
  for (const [at, { clean }] of seats.entries()) { await clean(); await browsers[at]!.close(); }
  const [plain, full] = memory as [(typeof memory)[number], (typeof memory)[number]];
  const beside = (of: Record<Board, [number[], number[]]>) => every((id) => ({ plain: whole(median(of[id][0])), all: whole(median(of[id][1])), share: share(median(of[id][1]) / median(of[id][0])) }));
  const together = (of: Record<Board, [number[], number[]]>): number => {
    const [a, b] = ([0, 1] as const).map((at) => BOARDS.reduce((sum, id) => sum + median(of[id][at]), 0));
    return share(b! / a!);
  };
  console.log(JSON.stringify({
    aims: AIMS, slower: SLOWER, memoryMb: { plain: whole(plain.memoryMb), all: whole(full.memoryMb), more: whole(full.memoryMb - plain.memoryMb) }, heapMb: { plain: whole(plain.heapMb), all: whole(full.heapMb) },
    openProcessorMs: beside(processor), openProcessorShare: together(processor), openClockMs: beside(clock), openClockShare: together(clock), tapMs: beside(taps), tapLongestMs: every((id) => whole(Math.max(...taps[id][1]))),
  }));
  expect.soft(full.memoryMb - plain.memoryMb, 'more memory').toBeLessThanOrEqual(AIMS.moreMb);
  for (const id of BOARDS) {
    expect.soft(median(taps[id][1]), `a tap on ${id}`).toBeLessThanOrEqual(AIMS.tapMs);
    reached.set(id, median(processor[id][1]) / median(processor[id][0]));
    expect.soft(reached.get(id), `opening ${id}`).toBeLessThanOrEqual(WORSE);
  }
});

test('after half an hour it takes as much memory as before, and an alarm is in sight at once', async ({ playwright, launchOptions, baseURL }) => {
  test.setTimeout(6 * MINUTE);
  const browser = await playwright.chromium.launch(launched(launchOptions));
  const seat = await open(browser, baseURL!, true, true);
  const { page } = seat;
  await visited(page, true);
  /** So many steps of ten seconds on the clock of the page, with five values that change in each, and another dashboard every minute. */
  const pass = async (steps: number): Promise<number> => {
    let shown = 0;
    for (let step = 0; step < steps; step += 1) {
      if (step % 6 === 0) {
        shown += 1;
        const id = BOARDS[shown % BOARDS.length]!;
        await opened(page, id);
        // a clock that goes on by itself is no widget that takes long to begin
        await there(page, id, true);
        await page.evaluate(() => { document.querySelector<App>('mh-app')!.wall.wake(); });
      }
      await page.evaluate(async ([at, colours]) => {
        const { hub, real } = window;
        hub.says(`plan-${(at % 20) * 3}`, 'dim', 0.2 + (at % 8) / 10);
        hub.says(`plan-${((at + 7) % 20) * 3}`, 'onoff', at % 2 === 0);
        hub.says(`warmth-${at % 12}`, 'measure_temperature', 10 + (at % 9));
        hub.says('living-thermostat', 'measure_temperature', 19 + (at % 5) / 2);
        // one that changes all the time is let go for a while
        if (at % 6 === 3) hub.says(colours, 'light_hue', ((at / 6) % 10) / 10);
        await real.frame();
      }, [step, COLOURS] as const);
      await page.clock.fastForward(10_000);
      await page.evaluate(async () => { await window.real.frame(); await window.real.wait(60); });
    }
    return shown;
  };
  // once round all of them first: what is only there once is no growth
  await pass(36);
  await opened(page, 'overview');
  const colours = (): Promise<string[]> => page.evaluate(() => ['--c-primary', '--live-lamp-lamp'].map((name) => document.documentElement.style.getPropertyValue(name)));
  await page.evaluate(() => window.real.wait(1500));
  const [before, seen] = [await cleared(seat), await colours()];
  const began = Date.now();
  await pass(180);
  const tookMs = Date.now() - began;
  await opened(page, 'overview');
  await page.evaluate(() => window.real.wait(1500));
  const after = await cleared(seat);
  // the sky went on meanwhile, and so did the lamp
  const now = await colours();
  for (const [at, was] of seen.entries()) expect(now[at]).not.toBe(was);

  await slowly(page, SLOWER);
  const alarms: Record<string, number[]> = {};
  const from = async (id: Board | 'overview'): Promise<void> => {
    await opened(page, id);
    if (id !== 'overview') await there(page, id, true);
    await page.clock.fastForward(20_000);
    await page.evaluate(() => { document.querySelector<App>('mh-app')!.wall.wake(); });
    await page.evaluate(() => window.real.wait(900));
  };
  /** A minute at a time, with news in each: a hub that is silent for longer is asked for everything again. */
  const towardsStep = async (): Promise<void> => {
    const looks = (): Promise<string> => page.evaluate(() => document.documentElement.style.cssText);
    const at = await looks();
    for (let minute = 0; minute < 30 && await looks() === at; minute += 1) {
      await page.evaluate(([lamp, warmth, hue]) => {
        window.hub.says('living-thermostat', 'measure_temperature', warmth);
        window.hub.says(lamp, 'light_hue', hue);
      }, [COLOURS, 19 + (minute % 5) / 2, (minute % 10) / 10] as const);
      await page.clock.fastForward(MINUTE);
    }
  };
  for (let round = 0; round < 3; round += 1) {
    for (const id of ['d-plan', 'd-widgets', 'd-full'] as const) {
      await from(id);
      (alarms[`on ${id}`] ??= []).push(await alarmed(page, 'nothing', false));
    }
    await from('d-tiles');
    (alarms['in a tile'] ??= []).push(await alarmed(page, 'nothing', true));
    await from('overview');
    const [took] = await Promise.all([alarmed(page, 'step', false), towardsStep()]);
    (alarms['with a step of the colours'] ??= []).push(took);
    await from('overview');
    (alarms['while a widget starts'] ??= []).push(await alarmed(page, 'start', false));
  }
  await seat.clean();
  await browser.close();
  const growth = after.memoryMb / before.memoryMb - 1;
  const heap = after.heapMb / before.heapMb - 1;
  console.log(JSON.stringify({
    aims: AIMS, halfAnHourTookMs: tookMs, memoryMb: [before, after].map(({ memoryMb }) => whole(memoryMb)), growth: share(growth), heapMb: [before, after].map(({ heapMb }) => share(heapMb)), heapGrowth: share(heap),
    alarmMs: Object.fromEntries(Object.entries(alarms).map(([what, all]) => [what, { median: whole(median(all)), longest: whole(Math.max(...all)) }])),
  }));
  expect.soft(growth, 'more memory in the browser').toBeLessThanOrEqual(AIMS.growth);
  expect.soft(heap, 'more memory in the page').toBeLessThanOrEqual(AIMS.growth);
  for (const [what, all] of Object.entries(alarms)) expect.soft(Math.max(...all), `an alarm ${what}`).toBeLessThanOrEqual(AIMS.alarmMs);
});

test('not reached yet: every dashboard with all of it opens nearly as soon as without', () => {
  test.skip(reached.size === 0, 'it was not measured in this run');
  test.fail();
  expect(Math.max(...reached.values())).toBeLessThanOrEqual(AIMS.open);
});
