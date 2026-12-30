import { expect, test, type Browser, type LaunchOptions, type Page } from '@playwright/test';
import type { RawHomey } from '../src/homey/types';
import { defaultWall } from '../src/wall/settings';
import type { WidgetLibrary } from '../src/widgets/library-source';
import { inMemory, median, settled, slowly } from './perf-tools';
import { hubRaw, ID, lamp, openPlan, section, tile, WALL } from './plan-tools';
import { keptWidgets, RING, runningWidgets } from './widget-tools';

// What it costs an old tablet on the wall when a widget draws as many tiles as run at a time there: how long it takes until they
// all draw, with a processor four times slower, whether another tile still answers a finger meanwhile, and what they take of the
// memory. Every turn is a page of its own, so nothing is there already. Run with `npm run perf -- tile-widgets`; it prints its
// results as JSON.

const SLOWER = 4;
const TILES = 8;
const TURNS = 5;
const LAMP = 'living-ceiling';
/** `startMs`: from the first frame until all of them draw. */
const AIMS = { startMs: 2000, tapMs: 200, moreMb: 80 } as const;

interface App extends HTMLElement { widgetLibrary: WidgetLibrary }

/** A page of the tablet with eight thermostats and a lamp; the widget is in the house. `draws`: it draws them already. */
async function open(browser: Browser, baseURL: string, draws: boolean): Promise<{ page: Page; clean: () => Promise<void> }> {
  const raw: RawHomey = hubRaw();
  const devices = raw.devices as unknown as Record<string, { id: string; name: string; capabilitiesObj: Record<string, { value: unknown }> }>;
  for (let at = 0; at < TILES; at += 1) {
    const own = devices[`warm-${at}`] = { ...structuredClone(devices['living-thermostat']!), id: `warm-${at}`, name: `Kamer ${at + 1}` };
    own.capabilitiesObj['measure_temperature']!.value = 17 + at / 2;
  }
  const layout = { known: [], names: {}, dashboards: [{ id: 'overview', name: 'Overzicht', icon: 'dashboard', arrangement: { kind: 'grid' as const, columns: 1 as const }, sections: [
    section('own:lamp', 'Licht', 'lightbulb', [lamp('t-lamp', LAMP)]),
    section('own:warm', 'Klimaat', 'thermostat', Array.from({ length: TILES }, (_, at) => tile(`t-${at}`, { kind: 'climate', deviceId: `warm-${at}` }))),
  ] }] };
  const { page, clean } = await openPlan(browser, { ...WALL, baseURL }, {
    house: { raw, layout, board: 'overview' },
    kept: {
      'dashboard.config': {
        version: 3, theme: { seed: '#3b6939', mode: 'light', density: 'comfortable' }, language: 'nl', connection: { homeyId: ID, localAddress: null, apiKey: 'de-sleutel' }, layouts: { [ID]: layout }, sectionSeeds: {}, startBoard: 'overview',
        wall: { ...defaultWall(), on: true, after: 10, night: { ...defaultWall().night, on: false } },
      },
      ...keptWidgets(ID, [RING], draws ? RING : undefined),
    },
  });
  await expect(page.locator('mh-dashboard mh-climate-tile')).toHaveCount(TILES);
  await settled(page);
  return { page, clean };
}

/** From a finger that is lifted on the lamp until that is painted in its other state. */
async function tapped(page: Page): Promise<number> {
  const own = page.locator('mh-dashboard [data-tile-id="t-lamp"]');
  await own.evaluate((element) => {
    const before = element.getAttribute('state');
    (window as unknown as { answered: Promise<number> }).answered = new Promise((done) => {
      window.addEventListener('pointerup', ({ timeStamp }) => {
        const look = (): void => { if (element.getAttribute('state') === before) requestAnimationFrame(look); else requestAnimationFrame(() => done(performance.now() - timeStamp)); };
        look();
      }, { capture: true, once: true });
    });
  });
  const { x, y, width } = (await own.boundingBox())!;
  await page.touchscreen.tap(x + width / 2, y + 24);
  return page.evaluate(() => (window as unknown as { answered: Promise<number> }).answered);
}

/** Has the widget draw them from now on. What it gives tells how long that took from the choice, and from the first frame, until the last one draws. */
const begin = (page: Page): Promise<void> => page.evaluate(([kind, widget, count]) => {
  const start = performance.now();
  const board = document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard')!.shadowRoot!;
  const under = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('*')].flatMap((element) => [element, ...(element.shadowRoot ? under(element.shadowRoot) : [])]);
  const tiles = under(board).filter(({ localName }) => localName === 'mh-climate-tile');
  const w = window as unknown as { begun: Promise<{ wholeMs: number; startMs: number; most: number }> };
  w.begun = new Promise((done, failed) => {
    let [first, most] = [0, 0];
    const look = (): void => {
      const now = performance.now();
      const own = tiles.map((one) => one.shadowRoot!.querySelector('mh-tile-widget'));
      const [frames, drawn] = [own.filter((one) => one?.shadowRoot?.querySelector('iframe')).length, tiles.filter((one) => one.shadowRoot!.querySelector('.tile.by-widget')).length];
      if (frames > 0) first ||= now;
      most = Math.max(most, frames - drawn);
      if (drawn === count) requestAnimationFrame(() => done({ wholeMs: performance.now() - start, startMs: performance.now() - first, most }));
      else if (now - start > 30_000) failed(new Error(`${drawn} of them draw`));
      else requestAnimationFrame(look);
    };
    look();
  });
  void document.querySelector<App>('mh-app')!.widgetLibrary.change([{ face: { kind, widget } }]);
}, ['climate', RING.id, TILES] as const);

const whole = (values: number[]): number[] => values.map(Math.round);

test('eight tiles that a widget draws begin soon on an old tablet, and another tile answers meanwhile', async ({ browser, baseURL }) => {
  test.setTimeout(150_000);
  const [starts, chosen, busy, calm]: [number[], number[], number[], number[]] = [[], [], [], []];
  for (let turn = 0; turn < TURNS; turn += 1) {
    const { page, clean } = await open(browser, baseURL!, false);
    const frames = await slowly(page, SLOWER);
    calm.push(await tapped(page), await tapped(page));
    await begin(page);
    let done = false;
    const all = page.evaluate(() => (window as unknown as { begun: Promise<{ wholeMs: number; startMs: number; most: number }> }).begun).finally(() => { done = true; });
    while (!done) {
      const took = await tapped(page);
      if (!done) busy.push(took);
    }
    const { wholeMs, startMs, most } = await all;
    starts.push(startMs);
    chosen.push(wholeMs);
    expect([frames(), await runningWidgets(page)]).toEqual([TILES, { drawn: TILES, own: 0 }]);
    // one that is ready is drawn two pictures later, when the next has begun
    expect(most).toBeLessThanOrEqual(4);
    await clean();
  }
  console.log(JSON.stringify({ aims: AIMS, slower: SLOWER, startMs: whole(starts), fromTheChoiceMs: whole(chosen), tapMeanwhileMs: whole(busy), tapBeforeMs: whole(calm) }));
  expect.soft(median(starts), 'until all of them draw').toBeLessThanOrEqual(AIMS.startMs);
  expect.soft(Math.max(...busy), 'a tap meanwhile').toBeLessThanOrEqual(AIMS.tapMs);
});

test('eight tiles that a widget draws take no more memory than an old tablet has', async ({ playwright, launchOptions, baseURL }) => {
  test.setTimeout(150_000);
  const taken: [number[], number[]] = [[], []];
  for (let turn = 0; turn < 3; turn += 1) {
    for (const draws of turn % 2 === 0 ? [false, true] : [true, false]) {
      // a browser of its own, with nothing left of the page before
      const browser = await playwright.chromium.launch({ ...(launchOptions as LaunchOptions), headless: true });
      const { page, clean } = await open(browser, baseURL!, draws);
      await expect.poll(() => runningWidgets(page), { timeout: 20_000 }).toEqual({ drawn: draws ? TILES : 0, own: 0 });
      await page.waitForTimeout(1500);
      const cdp = await page.context().newCDPSession(page);
      for (let at = 0; at < 2; at += 1) await cdp.send('HeapProfiler.collectGarbage');
      const memory = await inMemory(await browser.newBrowserCDPSession());
      test.skip(memory === null, 'this computer does not tell what a browser takes');
      taken[draws ? 1 : 0].push(memory!);
      await clean();
      await browser.close();
    }
  }
  const more = median(taken[1]) - median(taken[0]);
  console.log(JSON.stringify({ aims: AIMS, withoutMb: whole(taken[0]), withMb: whole(taken[1]), moreMb: Math.round(more) }));
  expect(more, 'more memory').toBeLessThanOrEqual(AIMS.moreMb);
});
