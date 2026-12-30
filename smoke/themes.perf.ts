import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type CDPSession, type Page } from '@playwright/test';
import type { FileSource } from '../src/files/source';
import type { LiveTheme, LiveValue } from '../src/theme/live-file';
import { segment } from '../tests/helpers/file-bytes';
import { lineOf } from '../tests/helpers/style-packs';
import { addFiles, keepThemes, styleOf } from './box-tools';
import { bundled, drawing, median, most, onProcessor, settled, timeFrames, type Spent } from './perf-tools';
import { addPhotos, picture, type Picture } from './pictures';

// Themes on a slow device: Chromium with a six times slower processor. Switching a style may take no longer than
// switching the base colour, which the dashboard could always do; both restyle the whole page. Scrolling with Glas, which
// lets the page show through, must stay as smooth as with Rustig. Prints its results, with the aim of 200 ms beside them.
// What a switch may take is held to by what the page takes of the processor, one after the other in turns, for that is the same
// on a computer that is busy; the time that passes is printed.
//
// A whole style in own CSS makes every tile anew and measures it before it is shown, and has the plain one under it, unseen:
// putting it on takes more than another colour, and scrolling takes the page a little more than with Glas.
// What the browser takes to draw it is measured apart: a blur costs the page nothing, and the drawing much.

const SLOWER = 6;
const SEEDS = ['#3a5ba9', '#6750a4', '#a6422a', '#3b6939'];
const BUILT_IN = ['uitbundig', 'glas', 'helder', 'rustig'];
const STYLES = ['andere-indeling', 'retro', 'glas'] as const;
/**
 * How many times as much as with the built-in Glas the browser may take to draw each of them while it scrolls. That one blurs
 * nothing; the glass of own CSS blurs what lies behind every tile, which is what it is made of, and takes some four times as
 * much. So it is not as smooth as Glas where the drawing is what is slow, as on an old tablet on the wall: look there first.
 */
const DRAWN: Record<(typeof STYLES)[number], number> = { 'andere-indeling': 1.5, retro: 1.5, glas: 6 };
const idOf = (at: number): string => `t-00000000000000a${at}`;

async function exampleHouse(page: Page, slower = SLOWER): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeeldhuis/ }).click();
  await expect(page.locator('mh-dashboard')).toBeVisible();
  await settled(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: slower });
  return cdp;
}

/** From the choice until the page with the new style (or colour) has been painted. `drawn`: how many tiles own CSS draws in it. */
const switchTo = (page: Page, change: Record<string, string>, drawn = 0): Promise<number> => page.evaluate(async ([look, count]) => {
  const { controller } = document.querySelector('mh-app') as unknown as { controller: { setDeviceLook(change: unknown): boolean } };
  const under = (root: ParentNode): Element[] => [...root.querySelectorAll('*')].flatMap((element) => [element, ...(element.shadowRoot ? under(element.shadowRoot) : [])]);
  const own = (): number => under(document).filter((element) => element.classList.contains('inside')).length;
  const start = performance.now();
  controller.setDeviceLook({ ...look, followStyle: false });
  for (let frame = 0; frame < 2 || (count > 0 && own() < count); frame += 1) {
    if (performance.now() - start > 20_000) throw new Error(`own CSS draws ${own()} of ${count} tiles`);
    await new Promise((done) => { requestAnimationFrame(done); });
  }
  return performance.now() - start;
}, [change, drawn] as const);

/** The time between frames while the page is scrolled down and up for a few seconds. */
async function scrolling(page: Page): Promise<number[]> {
  const stop = await timeFrames(page);
  await page.mouse.move(700, 450);
  for (let i = 0; i < 30; i += 1) {
    await page.mouse.wheel(0, i < 15 ? 160 : -160);
    await page.waitForTimeout(100);
  }
  return stop();
}
const told = (frames: number[]): number[] => [median(frames), most(frames)].map(Math.round);
/** Of the clock the quickest time over: the others can have waited for something else. */
const quickest = (times: number[][]): number[] => times.reduce((best, own) => (median(own) < median(best) ? own : best));

test('switching a style takes no more than switching the colour, and Glas scrolls as smoothly as Rustig on a slow device', async ({ page }) => {
  test.setTimeout(240_000);
  const cdp = await exampleHouse(page, 1);
  /** Puts on a style from which something is measured, and waits until its colours are there: they come in over some pictures, and would be in what is measured. */
  const from = async (theme: string): Promise<void> => {
    await switchTo(page, { theme });
    await page.waitForTimeout(700);
  };
  /** Each style after the one before it, and each time right after it another colour, always in Rustig: what gets slower on the way does so for both. */
  const inTurns = async <T,>(count: number, measure: (change: Record<string, string>) => Promise<T>): Promise<{ styles: T[]; colours: T[] }> => {
    const [styles, colours] = [[] as T[], [] as T[]];
    for (let round = 0; round < count; round += 1) {
      for (const [at, theme] of BUILT_IN.entries()) {
        await from(BUILT_IN.at(at - 1)!);
        styles.push(await measure({ theme }));
        await from('rustig');
        colours.push(await measure({ seed: SEEDS[at]! }));
      }
    }
    return { styles, colours };
  };
  // what the page takes of the processor, at full speed; and the time that passes, on a slow one
  const spent = await inTurns(6, (change) => onProcessor(cdp, () => switchTo(page, change)));
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWER });
  const { styles, colours } = await inTurns(2, (change) => switchTo(page, change));
  const [style, colour] = [spent.styles, spent.colours].map((times) => median(times.map(({ allMs }) => allMs))) as [number, number];
  const frames = { rustig: [] as number[][], glas: [] as number[][] };
  for (let round = 0; round < 3; round += 1) {
    for (const theme of ['rustig', 'glas'] as const) {
      await switchTo(page, { theme });
      frames[theme].push(await scrolling(page));
    }
  }
  const [rustig, glas] = [quickest(frames.rustig), quickest(frames.glas)];
  const result = {
    aimMs: 200, styleMedianMs: Math.round(median(styles)), styleSlowestMs: Math.round(Math.max(...styles)), colourMedianMs: Math.round(median(colours)),
    styleProcessorMs: Math.round(style), colourProcessorMs: Math.round(colour), share: Number((style / colour).toFixed(2)),
    rustigFrameMs: told(rustig), glasFrameMs: told(glas),
  };
  console.log(JSON.stringify(result));
  expect(style).toBeLessThanOrEqual(colour * 1.15);
  expect(median(glas)).toBeLessThanOrEqual(median(rustig) * 1.25 + 2);
});

test('a whole style in own CSS is put on for no more than four other colours, and scrolling it takes the page and the drawing no more than so many times what Glas does', async ({ page, browser }) => {
  test.setTimeout(600_000);
  await keepThemes(page, STYLES.map((name, at) => { const { text, ...theme } = styleOf(name); return { id: idOf(at), css: text, ...theme }; }), {}, 'rustig');
  const cdp = await exampleHouse(page, 1);
  await addFiles(page);
  // all of them but the few that tell what is real, and the one that is in alarm
  const drawn = await page.evaluate(() => {
    const under = (root: ParentNode): Element[] => [...root.querySelectorAll('*')].flatMap((element) => [element, ...(element.shadowRoot ? under(element.shadowRoot) : [])]);
    return under(document).filter((element) => element.hasAttribute('data-tile-id')).length;
  }) - 5;
  /** Each of them a few times, from the plain dashboard on, and another colour as often. */
  const rounds = async <T,>(count: number, measure: (change: Record<string, string>, tiles: number) => Promise<T>): Promise<{ own: T[][]; colours: T[] }> => {
    const [own, colours] = [STYLES.map((): T[] => []), [] as T[]];
    for (let round = 0; round < count; round += 1) {
      for (const [at, times] of own.entries()) {
        times.push(await measure({ theme: idOf(at) }, drawn));
        await switchTo(page, { theme: 'rustig' });
        colours.push(await measure({ seed: SEEDS[(round + at) % SEEDS.length]! }, 0));
      }
    }
    return { own, colours };
  };
  // what the page takes of the processor, at full speed
  const spent = await rounds(4, (change, tiles): Promise<Spent> => onProcessor(cdp, () => switchTo(page, change, tiles)));
  /** Scrolls in Glas and in each of them in turn, and that so many times. */
  const scrolled = async <T,>(count: number, measure: () => Promise<T>): Promise<{ glas: T[]; own: T[][] }> => {
    const [glas, own] = [[] as T[], STYLES.map((): T[] => [])];
    for (let round = 0; round < count; round += 1) {
      await switchTo(page, { theme: 'glas' });
      glas.push(await measure());
      for (const [at, times] of own.entries()) {
        await switchTo(page, { theme: idOf(at) }, drawn);
        times.push(await measure());
      }
    }
    await switchTo(page, { theme: 'rustig' });
    return { glas, own };
  };
  const whole = await browser.newBrowserCDPSession();
  const work = await scrolled(3, async (): Promise<Spent & { drawMs: number }> => {
    let itself: Spent | null = null;
    const drawMs = await drawing(whole, async () => { itself = await onProcessor(cdp, () => scrolling(page)); });
    return { ...itself!, drawMs };
  });
  // the time that passes, on a slow one
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWER });
  const passed = await rounds(3, (change, tiles) => switchTo(page, change, tiles));
  const frames = await scrolled(2, () => scrolling(page));
  const all = (times: Spent[]): number => median(times.map(({ allMs }) => allMs));
  const colour = all(spent.colours);
  const shares = spent.own.map((times) => all(times) / colour);
  const works = work.own.map((times) => all(times) / all(work.glas));
  const draws = [work.glas, ...work.own].map((times) => median(times.map(({ drawMs }) => drawMs)));
  const beside = draws.slice(1).map((own) => own / draws[0]!);
  console.log(JSON.stringify({
    aimMs: 200, colour: { ms: Math.round(median(passed.colours)), processorMs: Math.round(colour) }, builtInGlas: { scrollPageMs: Math.round(all(work.glas)), scrollDrawMs: Math.round(draws[0]!), frameMs: told(quickest(frames.glas)) },
    own: Object.fromEntries(STYLES.map((name, at) => [name, {
      ms: Math.round(median(passed.own[at]!)), slowestMs: Math.round(Math.max(...passed.own[at]!)), processorMs: Math.round(all(spent.own[at]!)), share: Number(shares[at]!.toFixed(2)),
      scrollPageMs: Math.round(all(work.own[at]!)), scrollPageShare: Number(works[at]!.toFixed(2)), scrollDrawMs: Math.round(draws[at + 1]!), scrollDrawShare: Number(beside[at]!.toFixed(2)), frameMs: told(quickest(frames.own[at]!)),
    }])),
  }));
  for (const [at, name] of STYLES.entries()) {
    expect(shares[at], `${name}: what it takes of the processor, as so many other colours`).toBeLessThanOrEqual(4);
    expect(works[at], `${name}: what scrolling takes of the page itself, beside Glas`).toBeLessThanOrEqual(1.5);
    expect.soft(beside[at], `${name}: what the browser takes to draw it while it scrolls, beside Glas`).toBeLessThanOrEqual(DRAWN[name]);
  }
});

// ----- colours that follow the sky -----

/** So long a step of the sky may take on a slow device; one that takes longer makes them rarer (`live-look.ts`). */
const STEP_MS = 100;
/** So long may be worked at a time on the steps that are to come, while the device has nothing else to do. */
const SPARE_MS = 50;
interface Clocked { goOn(ms: number): void; spare: { waits: boolean; busy: number; took: number[] } }

/**
 * What steps of the sky take, worked out beforehand or not, and another colour as often, in turns. `wear`: puts the theme on that
 * follows it; `mark`: what of the page changes with every step.
 */
async function skySteps({ browser, baseURL }: { browser: Browser; baseURL: string | undefined }, beforehand: boolean, wear: (page: Page) => Promise<void>, mark: readonly string[], rounds = 5) {
  // another one each time, or it would be there already
  const [seeds, slowSeeds] = rounds > 2 ? [SEEDS.slice(0, 3), SEEDS.slice(0, 3)] : [SEEDS.slice(0, 1), SEEDS.slice(1, 2)];
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'nl-NL', timezoneId: 'Europe/Amsterdam', baseURL: baseURL! });
  const page = await context.newPage();
  await page.addInitScript((waits) => {
    // the time of the day can be put on; everything that measures goes by the real one
    const [Real, own] = [Date, window as unknown as Clocked];
    let ahead = new Real('2026-11-24T05:41:00+01:00').getTime() - Real.now();
    own.goOn = (ms) => { ahead += ms; };
    window.Date = new Proxy(Real, {
      construct: (target, given: unknown[]) => (given.length === 0 ? Reflect.construct(target, [Real.now() + ahead]) : Reflect.construct(target, given)),
      get: (target, name) => (name === 'now' ? () => Real.now() + ahead : Reflect.get(target, name)),
    });
    // what is done in spare time, and how long each piece takes; or none of it
    const spare = window.requestIdleCallback.bind(window);
    own.spare = { waits, busy: 0, took: [] };
    window.requestIdleCallback = (run, options) => {
      if (own.spare.waits) return 0;
      own.spare.busy += 1;
      return spare((deadline) => {
        const began = performance.now();
        run(deadline);
        own.spare.took.push(performance.now() - began);
        own.spare.busy -= 1;
      }, options);
    };
    window.cancelIdleCallback = () => { /* called off or not, it is counted; what was called off finds nothing to do */ };
  }, !beforehand);
  const cdp = await exampleHouse(page, 1);
  const slower = (rate: number) => cdp.send('Emulation.setCPUThrottlingRate', { rate });
  /** The sky goes on by five minutes: from the news of it until the page has been painted; tells whether the page changed. */
  const step = () => page.evaluate(async (names) => {
    const { live, weatherSource } = document.querySelector('mh-app') as unknown as { live: { weather(state: unknown, kept: null): void }; weatherSource: { get(): { value: object } } };
    const all = (): string[] => names.map((name) => document.documentElement.style.getPropertyValue(name));
    (window as unknown as Clocked).goOn(5 * 60_000);
    // the weather as it is read anew every while
    const state = weatherSource.get();
    const read = { ...state, at: Date.now(), value: { ...state.value, at: Date.now() } };
    const [before, start] = [all(), performance.now()];
    live.weather(read, null);
    for (let frame = 0; frame < 2; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
    const now = all();
    return { ms: performance.now() - start, changed: now.filter((value, at) => value !== before[at]).length };
  }, mark);
  /** Until everything that is likely to come has been worked out, and what faded is gone. */
  const rested = async (): Promise<void> => {
    await page.waitForTimeout(beforehand ? 400 : 1500);
    // not looked at with every picture: that would leave a slow device no time to spare
    await page.waitForFunction(() => (window as unknown as Clocked).spare.busy === 0, undefined, { polling: 200 });
    await page.waitForFunction(() => document.body.children.length === 1);
  };
  const colours: { ms: number[]; processor: number[] } = { ms: [], processor: [] };
  const other = async (rate: number, others: readonly string[]): Promise<void> => {
    await slower(rate);
    for (const seed of others) {
      await page.waitForTimeout(700);
      if (rate === 1) colours.processor.push((await onProcessor(cdp, () => switchTo(page, { seed }))).allMs);
      else colours.ms.push(await switchTo(page, { seed }));
    }
  };
  await switchTo(page, { theme: 'rustig', mode: 'light' });
  await other(1, seeds);
  await other(SLOWER, slowSeeds);
  await wear(page);
  await rested();
  const steps: { ms: number[]; processor: number[] } = { ms: [], processor: [] };
  // the first of them stands still: the morning has not begun
  expect((await step()).changed).toBe(0);
  for (const rate of [SLOWER, 1] as number[]) {
    await slower(rate);
    for (let round = 0; round < rounds; round += 1) {
      await rested();
      let took = { ms: 0, changed: 0 };
      const { allMs } = await onProcessor(cdp, async () => { took = await step(); });
      expect(took.changed).toBe(mark.length);
      if (rate === 1) steps.processor.push(allMs);
      else steps.ms.push(took.ms);
    }
  }
  const spare = await page.evaluate(() => (window as unknown as Clocked).spare.took);
  await page.getByRole('button', { name: 'Thema', exact: true }).click();
  await page.getByRole('radio', { name: /^Rustig/ }).click();
  await page.keyboard.press('Escape');
  await other(1, seeds);
  await other(SLOWER, slowSeeds.slice(0, 2));
  await context.close();
  return { colours, steps, spare };
}

/** Prints what they took, and holds them to what another colour takes; what is worked out beforehand comes in pieces. */
function heldSteps(ready: Awaited<ReturnType<typeof skySteps>>, not: Awaited<ReturnType<typeof skySteps>>, also: object = {}): void {
  const colour = { ms: median([...ready.colours.ms, ...not.colours.ms]), processor: median([...ready.colours.processor, ...not.colours.processor]) };
  const of = ({ steps }: typeof ready) => ({ ms: Math.round(median(steps.ms)), slowestMs: Math.round(Math.max(...steps.ms)), processorMs: Math.round(median(steps.processor)) });
  console.log(JSON.stringify({
    ...also, aimMs: STEP_MS, aimOfPageMs: 200, colour: { ms: Math.round(colour.ms), processorMs: Math.round(colour.processor) }, beforehand: of(ready), atOnce: of(not),
    spareAimMs: SPARE_MS, spare: { pieces: ready.spare.length, medianMs: Math.round(median(ready.spare)), mostMs: Math.round(most(ready.spare)), longestMs: Math.round(Math.max(...ready.spare)) },
  }), JSON.stringify([ready, not]));
  expect(not.spare).toEqual([]);
  expect.soft(median(ready.steps.processor), 'worked out beforehand').toBeLessThanOrEqual(colour.processor * 1.1);
  expect.soft(median(not.steps.processor), 'worked out at once').toBeLessThanOrEqual(colour.processor * 1.1);
  expect.soft(most(ready.spare), 'a piece of what is worked out beforehand').toBeLessThanOrEqual(SPARE_MS);
}

test('a step of the sky takes no more than another colour, worked out beforehand or not, and what is worked out beforehand holds no picture up', async ({ browser, baseURL }) => {
  test.setTimeout(150_000);
  const measured = (beforehand: boolean) => skySteps({ browser, baseURL }, beforehand, async (page) => {
    // the theme of the sky, as its card gives it
    await page.getByRole('button', { name: 'Thema', exact: true }).click();
    await page.getByRole('radio', { name: /^Lucht/ }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('mh-theme-panel mh-sheet[open]')).toHaveCount(0);
  }, ['--c-primary-container']);
  heldSteps(await measured(true), await measured(false));
});

/** Six grounds of the page that are light at every moment of the sky, so that everything on them reads and none is drawn back. */
const SIX: Record<string, readonly [night: string, morning: string, day: string, evening: string]> = {
  'page-bg': ['#dfe3f2', '#fdf0e2', '#eef6fd', '#f6e8ef'], 'section-bg': ['#eceff8', '#fff8ef', '#f8fcff', '#fbf3f7'], 'tile-bg': ['#dde2f0', '#f8eedf', '#e6f0f8', '#f0e4ec'],
  'tile-on-bg': ['#c3cdec', '#d5e3c0', '#bfe0ee', '#cfd0ec'], 'flow-bg': ['#cdd5ec', '#e0e6cc', '#cde6ee', '#d8d8ee'], 'camera-bg': ['#d6dbe8', '#eee6d8', '#dde8ee', '#e6dfe8'],
};
const [FOLLOWS, COUNTS] = [idOf(9), 't-000000000000ab00'];
const livingTheme = (id: string) => ({ format: 2, id, name: 'Zes', maker: '', base: 'rustig', seed: '#3b6939', userSeed: true, knobs: {}, app: '1.9.0', values: { both: { 'tile-radius': '20px' } } });
const inLight = (each: (of: (typeof SIX)[string]) => LiveValue): LiveTheme => ({ light: Object.fromEntries(Object.entries(SIX).map(([name, of]) => [name, each(of)])) });

/** Keeps a theme of the house with what follows something in it, and wears it. */
const wearLiving = (page: Page, id: string, live: LiveTheme, slots?: Record<string, { deviceId: string }>): Promise<void> => page.evaluate(async ([file, live, slots]) => {
  const { controller } = document.querySelector('mh-app') as unknown as { controller: { saveTheme(file: unknown, from: string, takenIn: boolean, live: unknown): boolean; edit(edit: unknown): unknown; setDeviceLook(change: unknown): boolean } };
  if (!controller.saveTheme(file, 'house', false, live)) throw new Error('there is no room for the theme');
  if (slots) controller.edit({ type: 'set-theme-slots', themeId: file.id, slots });
  controller.setDeviceLook({ theme: file.id, followStyle: false });
  await new Promise((done) => { requestAnimationFrame(done); });
}, [livingTheme(id), live, slots] as const);

test('a step of six values that follow the sky takes no more than another colour either', async ({ browser, baseURL }) => {
  test.setTimeout(150_000);
  const live = inLight(([night, morning, day, evening]) => ({ source: 'sky', colours: { night, morning, day, evening } }));
  const measured = (beforehand: boolean) => skySteps({ browser, baseURL }, beforehand, (page) => wearLiving(page, FOLLOWS, live), Object.keys(SIX).map((name) => `--${name}`), 2);
  heldSteps(await measured(true), await measured(false), { values: 6 });
});

test('where a step takes long the next one of a number waits a minute, and not where it is quick', async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    const [Real, own] = [Date, window as unknown as Pick<Clocked, 'goOn'>];
    let ahead = 0;
    own.goOn = (ms) => { ahead += ms; };
    window.Date = new Proxy(Real, {
      construct: (target, given: unknown[]) => (given.length === 0 ? Reflect.construct(target, [Real.now() + ahead]) : Reflect.construct(target, given)),
      get: (target, name) => (name === 'now' ? () => Real.now() + ahead : Reflect.get(target, name)),
    });
    // nothing is worked out beforehand: this is about a device that has no time to spare
    window.requestIdleCallback = () => 0;
  });
  const cdp = await exampleHouse(page, 1);
  await switchTo(page, { theme: 'rustig', mode: 'light' });
  await wearLiving(page, COUNTS, inLight(([night, , day]) => ({ source: 'value', slot: 'lamp', prop: 'dim', from: 0, to: 100, colours: { low: night, high: day } })), { lamp: { deviceId: 'living-ceiling' } });
  /** The number becomes another one and stands still for so long: what the step took, or null when there was none. */
  const says = (value: number, still: number): Promise<number | null> => page.evaluate(async ([value, still]) => {
    const { store, live, weatherSource } = document.querySelector('mh-app') as unknown as { store: { apply(event: unknown): void }; live: { weather(state: unknown, kept: null): void }; weatherSource: { get(): unknown } };
    const shown = (): string => document.documentElement.style.getPropertyValue('--page-bg');
    const frames = async (count: number): Promise<void> => { for (let frame = 0; frame < count; frame += 1) await new Promise((done) => { requestAnimationFrame(done); }); };
    store.apply({ type: 'capability', at: null, deviceId: 'living-ceiling', capabilityId: 'dim', value });
    await frames(2);
    (window as unknown as Clocked).goOn(still);
    const [before, start] = [shown(), performance.now()];
    live.weather(weatherSource.get(), null);
    await frames(2);
    const ms = performance.now() - start;
    // the page counts how long it took once it is drawn
    await frames(3);
    return shown() === before ? null : ms;
  }, [value, still] as const);
  await says(0.1, 61_000);
  const quick = [await says(0.3, 61_000), await says(0.5, 12_000)];
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 20 });
  const slow = [await says(0.7, 61_000), await says(0.9, 12_000), await says(0.9, 50_000)];
  console.log(JSON.stringify({ aimMs: STEP_MS, quickMs: quick.map((ms) => ms && Math.round(ms)), slowMs: slow.map((ms) => ms && Math.round(ms)) }));
  expect(quick[0]).toBeLessThan(STEP_MS);
  expect(quick[1], 'after twelve seconds').not.toBeNull();
  expect(slow[0]).toBeGreaterThan(STEP_MS);
  expect(slow[1], 'after twelve seconds').toBeNull();
  expect(slow[2], 'after a minute').not.toBeNull();
});

// ----- icons that move -----

test('forty tiles with an icon that moves scroll for a tenth more of the processor at most, and out of sight they take nothing', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const [STILL, MOVES] = [idOf(4), idOf(5)];
  await keepThemes(page, [[STILL, {}], [MOVES, { 'pick-living': 'on' }]].map(([id, values]) => ({ id: id as string, css: '', values: values as Record<string, string> })), {}, 'rustig');
  const cdp = await exampleHouse(page, 1);
  await page.evaluate(() => {
    interface Tile { id: string }
    const { controller } = document.querySelector('mh-app') as unknown as { controller: { getState(): { boardId: string }; setEditing(on: boolean): void; edit(edit: unknown): unknown } };
    controller.setEditing(true);
    const { boardId } = controller.getState();
    // the first change makes the dashboard one of the house, with its tiles in it
    controller.edit({ type: 'set-tile', dashboardId: boardId, tileId: 'bedroom-fan:fan', patch: { size: 'small' } });
    const { layout } = controller.getState() as unknown as { layout: { dashboards: { id: string; sections: { tiles: Tile[] }[] }[] } };
    const fan = layout.dashboards.find(({ id }) => id === boardId)!.sections.flatMap(({ tiles }) => tiles).find(({ id }) => id === 'bedroom-fan:fan')!;
    controller.edit({ type: 'add-section', dashboardId: boardId, index: 0, section: { id: 'own:fans', kind: 'own', column: 'left', name: 'Veertig', icon: null, hero: null, tiles: Array.from({ length: 40 }, (_, at) => ({ ...fan, id: `t-fan-${at}`, size: 'small' })) } });
    controller.setEditing(false);
    const { store } = document.querySelector('mh-app') as unknown as { store: { apply(event: unknown): void } };
    for (const [capabilityId, value] of [['onoff', true]] as const) store.apply({ type: 'capability', at: null, deviceId: 'bedroom-fan', capabilityId, value });
  });
  await expect(page.locator('mh-dashboard [data-tile-id^="t-fan-"]')).toHaveCount(40);
  await settled(page);
  /** How many icons move now. */
  const moving = (): Promise<number> => page.locator('mh-dashboard [data-tile-id^="t-fan-"]').evaluateAll((all) => (
    all.filter((own) => [...own.shadowRoot!.querySelectorAll('mh-icon')].some((icon) => [...icon.shadowRoot!.querySelectorAll('*')].some((part) => part.getAnimations().some(({ playState }) => playState === 'running')))).length));
  const away = (on: boolean) => page.evaluate((far) => { document.querySelector<HTMLElement>('mh-app')!.style.marginTop = far ? '4000px' : ''; window.scrollTo(0, 0); }, on);
  const whole = await browser.newBrowserCDPSession();
  const kinds = { still: { theme: STILL, scrollMs: [] as number[], scrollDrawMs: [] as number[], awayMs: [] as number[], awayDrawMs: [] as number[] } };
  const all = { ...kinds, moves: { ...structuredClone(kinds.still), theme: MOVES } };
  const seen = { near: 0, away: -1 };
  for (let round = 0; round < 2; round += 1) {
    for (const [kind, own] of Object.entries(all)) {
      await switchTo(page, { theme: own.theme });
      await page.waitForTimeout(700);
      if (kind === 'moves') { await expect.poll(moving).toBeGreaterThan(5); seen.near = await moving(); } else expect(await moving()).toBe(0);
      own.scrollDrawMs.push(await drawing(whole, async () => { own.scrollMs.push((await onProcessor(cdp, () => scrolling(page))).allMs); }));
      await away(true);
      await page.waitForTimeout(500);
      if (kind === 'moves') seen.away = await moving();
      own.awayDrawMs.push(await drawing(whole, async () => { own.awayMs.push((await onProcessor(cdp, () => page.waitForTimeout(3000))).allMs); }));
      await away(false);
    }
  }
  const told = Object.fromEntries(Object.entries(all).map(([kind, { theme: _, ...own }]) => [kind, Object.fromEntries(Object.entries(own).map(([what, times]) => [what, Math.round(median(times))]))]));
  const [still, moves] = [told['still']!, told['moves']!];
  console.log(JSON.stringify({ seen, ...told, scrollShare: Number((moves['scrollMs']! / still['scrollMs']!).toFixed(2)), awayMoreMs: moves['awayMs']! - still['awayMs']! }));
  expect(seen.away).toBe(0);
  expect.soft(moves['scrollMs']!, 'what the page takes to scroll').toBeLessThanOrEqual(still['scrollMs']! * 1.1);
  // the values of the example house go on, and take a little more or less each time: a hundredth of these three seconds
  expect.soft(moves['awayMs']!, 'three seconds with all of them out of sight').toBeLessThanOrEqual(still['awayMs']! + 30);
});

// ----- a package that comes in -----

test('the largest package that may come in is on the page to be looked at within a second on a slow device', async ({ page }) => {
  test.setTimeout(120_000);
  const cdp = await exampleHouse(page, 1);
  const photo = (await picture(page, { width: 1920, height: 1280, type: 'image/jpeg', quality: 0.7, colours: ['#182447', '#c9706a', '#f7cf8c', '#1c1a30'], grain: 10 }))!;
  // each of them another file, filled up with a note to just under a megabyte
  const photos = Array.from({ length: 8 }, (_, at) => {
    const parts: Buffer[] = [photo.subarray(0, 2)];
    for (let left = 1024 * 1024 - 2048 - photo.length; left > 0; left -= 60_004) parts.push(Buffer.from(segment(0xfe, Buffer.alloc(Math.min(left, 60_000), 65 + at))));
    return Buffer.concat([...parts, photo.subarray(2)]);
  });
  const rule = (at: number): string => `::part(own-${at}) { color: var(--c-primary); padding: 4px; border-radius: ${at}px; }`;
  const text = (at: number): string => {
    const css = Array.from({ length: 105 }, (_, line) => rule((at + line) % 12)).join('\n');
    return `<template name="Groot ${at + 1}" for="light generic"><face size="small wide"><stack><image src="asset:foto-${(at % 8) + 1}"/><name/><state/>${Array.from({ length: 12 }, (_, part) => `<text part="own-${part}">{name} ${part}</text>`).join('')}</stack></face><css>${css}</css></template>`;
  };
  const items = Array.from({ length: 20 }, (_, at) => ({ id: `tpl-${String(at).padStart(2, '0')}aaaaaaaaaaaaaa`, text: text(at) }));
  // as a file has it
  const whole = `${JSON.stringify({
    ...livingTheme('t-4k2p9x0q7m1c8z3r'), format: 3, maker: 'voorbeeldmaker', css: { version: 2, text: '::part(tile) { border-radius: 7px; }' },
    live: inLight(([night, morning, day, evening]) => ({ source: 'sky', colours: { night, morning, day, evening } })), templates: { version: 1, items, kinds: { light: items[0]!.id } },
    files: photos.map((bytes, at) => lineOf(`foto-${at + 1}`, 'photo', bytes, 'image/jpeg')), embedded: Object.fromEntries(photos.map((bytes, at) => [`foto-${at + 1}`, bytes.toString('base64')])),
  }, null, 2)}\n`;
  await page.getByRole('button', { name: 'Thema', exact: true }).click();
  await page.locator('mh-theme-panel').getByRole('button', { name: 'Thema van een ander' }).click();
  await page.locator('mh-theme-panel input[type="file"]').waitFor({ state: 'attached' });
  /** From the choice of the file until the window with it is painted, and until all of its files were looked at; the longest time without a picture. */
  const open = (): Promise<{ openMs: number; readyMs: number; longestMs: number; templates: number; files: number }> => page.evaluate(async (whole) => {
    const panel = document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-theme-panel')!;
    const input = panel.shadowRoot!.querySelector<HTMLInputElement>('input[type="file"]')!;
    const chosen = new DataTransfer();
    chosen.items.add(new File([whole], 'groot.json', { type: 'application/json' }));
    input.files = chosen.files;
    const view = () => panel.shadowRoot!.querySelector('mh-import-panel') as (HTMLElement & { pack: { templates?: { items: unknown[] }; bytes: Map<string, unknown> } }) | null;
    const until = async (there: () => boolean): Promise<number> => {
      let [last, longest] = [performance.now(), 0];
      while (!there()) {
        await new Promise((done) => { requestAnimationFrame(done); });
        longest = Math.max(longest, performance.now() - last);
        last = performance.now();
        if (last - start > 60_000) throw new Error('it does not open');
      }
      return longest;
    };
    const start = performance.now();
    input.dispatchEvent(new Event('change', { bubbles: true }));
    const first = await until(() => !!view()?.shadowRoot?.querySelector('.stack'));
    await new Promise((done) => { requestAnimationFrame(done); });
    const openMs = performance.now() - start;
    const second = await until(() => !view()!.shadowRoot!.querySelector('[aria-busy="true"]'));
    const { templates, bytes } = view()!.pack;
    return { openMs, readyMs: performance.now() - start, longestMs: Math.max(first, second), templates: templates!.items.length, files: bytes.size };
  }, whole);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWER });
  const took = await open();
  console.log(JSON.stringify({ aimMs: 1000, fileMb: Number((whole.length / 1024 / 1024).toFixed(1)), ...Object.fromEntries(Object.entries(took).map(([what, value]) => [what, Math.round(value)])) }));
  expect([took.templates, took.files]).toEqual([20, 8]);
  expect.soft(took.openMs, 'until the window with it is there').toBeLessThanOrEqual(1000);
});

// ----- a photo behind the page -----

/** Photos as large as the house keeps them, with the grain of a camera: an evening over a lake, a white beach, and a wood. */
const PHOTOS: Record<string, Picture> = {
  avondmeer: { width: 1920, height: 1280, colours: ['#182447', '#4a3f6e', '#c9706a', '#f7cf8c', '#d99a78', '#3d3456', '#1c1a30'], grain: 14 },
  strand: { width: 1920, height: 1280, colours: ['#9cc9ee', '#eaf5fc', '#fbf6ea', '#fffdf6', '#f1e6cf'], grain: 14 },
  bos: { width: 1920, height: 1280, colours: ['#dfe9c8', '#7d9a5c', '#2f4a2b', '#1a2a18'], grain: 14 },
};
/** Two themes of the house that differ in nothing but the photo, and two with another one. */
const [BARE, ...PICTURED] = [idOf(4), idOf(5), idOf(6), idOf(7)] as const;

/** From the choice of a theme until the page has been painted in it, and until its photo is there too, if it has one. */
const wear = (page: Page, theme: string, pictured: boolean): Promise<{ page: number; photo: number }> => page.evaluate(async ([theme, pictured]) => {
  const { controller, shadowRoot } = document.querySelector('mh-app') as unknown as HTMLElement & { controller: { setDeviceLook(change: unknown): boolean } };
  const frame = () => new Promise((done) => { requestAnimationFrame(done); });
  // there is a layer behind the page only with a theme that has something for it
  const behind = () => shadowRoot!.querySelector('mh-dashboard')!.shadowRoot!.querySelector('mh-backdrop')?.shadowRoot!.querySelector('mh-photo')?.shadowRoot!.querySelector('img.shown') ?? null;
  const before = behind();
  const start = performance.now();
  controller.setDeviceLook({ theme, followStyle: false });
  await frame();
  await frame();
  const painted = performance.now() - start;
  while (pictured && (behind() === null || behind() === before)) {
    if (performance.now() - start > 20_000) throw new Error('its photo does not come');
    await frame();
  }
  await frame();
  return { page: painted, photo: performance.now() - start };
}, [theme, pictured] as const);

test('putting on a theme with a photo takes the page no more than so many times what one without does, and scrolling over the photo and its veil is as smooth', async ({ page, browser }) => {
  test.setTimeout(600_000);
  const names = Object.keys(PHOTOS);
  // each of them is another look for the whole page, as a theme is: beside one that changes nothing a photo would pay for that too
  const values = { 'tile-radius': '14px' };
  await keepThemes(page, [{ id: BARE, css: '', values }, ...PICTURED.map((id, at) => ({ id, css: '', values: { ...values, 'page-photo': `asset:${names[at]}` } }))], {}, 'rustig');
  const cdp = await exampleHouse(page, 1);
  await addPhotos(page, PHOTOS);
  await settled(page);
  const slower = (rate: number) => cdp.send('Emulation.setCPUThrottlingRate', { rate });
  // the first time each has to be fetched, measured and decoded: on a slow processor, as is what follows of the clock
  await slower(SLOWER);
  const first: { page: number; photo: number }[] = [];
  for (const theme of PICTURED) {
    first.push(await wear(page, theme, true));
    await switchTo(page, { theme: BARE });
  }
  const again = { bare: [] as number[], page: [] as number[], photo: [] as number[] };
  const inTurns = async (count: number, measure: (theme: string, pictured: boolean) => Promise<void>): Promise<void> => {
    for (let round = 0; round < count; round += 1) {
      for (const theme of PICTURED) {
        for (const [own, pictured] of [[BARE, false], [theme, true]] as const) {
          await switchTo(page, { theme: 'rustig' });
          await page.waitForTimeout(700);
          await measure(own, pictured);
        }
      }
    }
  };
  await inTurns(2, async (theme, pictured) => {
    const took = await wear(page, theme, pictured);
    if (!pictured) again.bare.push(took.page);
    else { again.page.push(took.page); again.photo.push(took.photo); }
  });
  await slower(1);
  const spent = { bare: [] as number[], photo: [] as number[] };
  await inTurns(3, async (theme, pictured) => { spent[pictured ? 'photo' : 'bare'].push((await onProcessor(cdp, () => wear(page, theme, pictured))).allMs); });

  const whole = await browser.newBrowserCDPSession();
  const scrolled = { bare: { pageMs: [] as number[], drawMs: [] as number[], frames: [] as number[][] }, photo: { pageMs: [] as number[], drawMs: [] as number[], frames: [] as number[][] } };
  for (let round = 0; round < 4; round += 1) {
    for (const what of round % 2 === 0 ? ['bare', 'photo'] as const : ['photo', 'bare'] as const) {
      await slower(1);
      await switchTo(page, { theme: 'rustig' });
      await wear(page, what === 'bare' ? BARE : PICTURED[0]!, what === 'photo');
      await page.waitForTimeout(700);
      const own = scrolled[what];
      own.drawMs.push(await drawing(whole, async () => { own.pageMs.push((await onProcessor(cdp, () => scrolling(page))).allMs); }));
      await slower(SLOWER);
      own.frames.push(await scrolling(page));
    }
  }
  const round = (values: number[]): number => Math.round(median(values));
  const of = ({ pageMs, drawMs, frames }: typeof scrolled.bare) => ({ pageMs: round(pageMs), drawMs: round(drawMs), frameMs: told(quickest(frames)) });
  const [bare, photo] = [of(scrolled.bare), of(scrolled.photo)];
  console.log(JSON.stringify({
    aimMs: 200, firstTime: first.map((own) => [own.page, own.photo].map(Math.round)),
    again: Object.fromEntries(Object.entries(again).map(([what, times]) => [what, { ms: round(times), quickestMs: Math.round(Math.min(...times)) }])),
    processorMs: { bare: round(spent.bare), photo: round(spent.photo) }, scrolling: { bare, photo },
  }));
  // the photo itself comes with it: its layer, the picture and the veil that fade in; the colours of the page cost what they always do
  expect.soft(median(spent.photo), 'what the page takes to put it on, beside a theme without a photo').toBeLessThanOrEqual(median(spent.bare) * 1.75);
  expect.soft(photo.pageMs, 'what the page takes to scroll').toBeLessThanOrEqual(bare.pageMs * 1.35);
  expect.soft(photo.drawMs, 'what the browser takes to draw it while it scrolls').toBeLessThanOrEqual(bare.drawMs * 1.75);
  expect.soft(photo.frameMs[0], 'from one picture to the next while it scrolls').toBeLessThanOrEqual(bare.frameMs[0]! * 1.25 + 2);
});

// ----- what is worked out of a photo -----

/** What the page has for it, by the names it has there: they are bundled for a page with nothing else on it. */
const WORKED_OUT = `
export { averaged } from '/src/files/image-shrink.ts';
export { mainColoursInPieces, seedsOf } from '/src/files/palette.ts';
export { lightFrom, lightMapOf, lightText } from '/src/theme/photo-light.ts';
export { BUILT_IN } from '/src/theme/look.ts';
export { styleOf } from '/src/theme/styles.ts';
export { coloursOn, veilUnder } from '/src/ui/model/backdrop-view.ts';`;
interface WorkedOut {
  averaged: typeof import('../src/files/image-shrink').averaged;
  mainColoursInPieces: typeof import('../src/files/palette').mainColoursInPieces;
  seedsOf: typeof import('../src/files/palette').seedsOf;
  lightFrom: typeof import('../src/theme/photo-light').lightFrom;
  lightMapOf: typeof import('../src/theme/photo-light').lightMapOf;
  lightText: typeof import('../src/theme/photo-light').lightText;
  BUILT_IN: typeof import('../src/theme/look').BUILT_IN;
  styleOf: typeof import('../src/theme/styles').styleOf;
  coloursOn: typeof import('../src/ui/model/backdrop-view').coloursOn;
  veilUnder: typeof import('../src/ui/model/backdrop-view').veilUnder;
}

/**
 * Each thing that is worked out of a photo, the first time on a page that was never there: how light it is everywhere, the
 * weakest veil in each style of the app by light and by dark, its colours, and which of them suit a theme. The page does them
 * one at a time, so on a processor that is six times slower none of them alone may keep it busy for long.
 */
test('nothing that is worked out of a photo keeps a slow device busy for long', async ({ browser }) => {
  test.setTimeout(300_000);
  const code = await bundled('workedOut', WORKED_OUT);
  const rounds: Record<string, number>[] = [];
  for (let round = 0; round < 5; round += 1) {
    for (const of of Object.values(PHOTOS)) {
      const context = await browser.newContext();
      const page = await context.newPage();
      const png = (await picture(page, { ...of, width: 480, height: 320 }))!.toString('base64');
      await page.addScriptTag({ content: code });
      await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: SLOWER });
      rounds.push(await page.evaluate(async (png) => {
        const own = (window as unknown as { workedOut: WorkedOut }).workedOut;
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
        const pen = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height }).getContext('2d')!;
        pen.drawImage(bitmap, 0, 0);
        const small = pen.getImageData(0, 0, bitmap.width, bitmap.height);
        const took: Record<string, number> = {};
        const timed = async <T,>(what: string, work: () => T): Promise<T> => {
          await new Promise((done) => { setTimeout(done, 20); });
          const began = performance.now();
          const out = work();
          took[what] = performance.now() - began;
          return out;
        };
        const points = await timed('points for the light', () => own.averaged(small, 96));
        const map = await timed('light', () => own.lightMapOf(points.data, points.width, points.height));
        const text = own.lightText(map);
        const read = (await timed('light that was kept', () => own.lightFrom(text)))!;
        const larger = await timed('points for the colours', () => own.averaged(small, 128));
        const work = own.mainColoursInPieces(larger);
        for (let piece = 1; !(await timed(`colours, piece ${piece}`, () => work.next())).done; piece += 1);
        await timed('colours for a theme', () => own.seedsOf(larger));
        for (const file of own.BUILT_IN) {
          for (const mode of ['light', 'dark'] as const) {
            const tokens = await timed(`${file.id} ${mode}`, () => own.coloursOn(own.styleOf(file), '#3b6939', mode));
            await timed(`veil page ${file.id} ${mode}`, () => own.veilUnder(read, tokens, 'page'));
            await timed(`veil section ${file.id} ${mode}`, () => own.veilUnder(read, tokens, 'section'));
          }
        }
        return took;
      }, png));
      await context.close();
    }
  }
  const all = Object.fromEntries(Object.keys(rounds[0]!).map((what) => [what, Number(median(rounds.map((own) => own[what]!)).toFixed(1))]));
  console.log(JSON.stringify({ workedOutMs: all }));
  for (const [what, ms] of Object.entries(all)) expect.soft(ms, what).toBeLessThanOrEqual(150);
});

// ----- letters, icons, shapes and motion of its own -----

const [PLAIN, EVERYTHING, ...SETS] = [idOf(4), idOf(5), idOf(6), idOf(7), idOf(8)] as const;
const LEAF = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 21C3 9 9 3 21 3c0 12-6 18-18 18z"/></svg>';

/** The example house with a letter and an icon of the house, and the themes that use them: at full speed, on a dashboard where nothing was put on yet. */
async function furnished(page: Page): Promise<CDPSession> {
  const own: Record<string, Record<string, string>> = {
    // another look for the whole page, as a theme is: beside one that changes nothing the other would pay for that too
    [PLAIN]: {},
    [EVERYTHING]: { 'font-family': 'asset:sierletter', 'font-display': 'asset:sierletter', 'pick-icons': 'tabler', 'pick-tile-shape': 'cookie-12', 'pick-icon-off': 'cookie-12', 'pick-icon-on': 'flower', 'pick-motion': 'spring 70 40', 'icon-file-lightbulb': 'asset:blad' },
    ...Object.fromEntries((['tabler', 'phosphor', 'lucide'] as const).map((set, at) => [SETS[at]!, { 'pick-icons': set }])),
  };
  await keepThemes(page, Object.entries(own).map(([id, values]) => ({ id, css: '', values: { 'tile-radius': '14px', ...values } })), {}, 'rustig');
  const cdp = await exampleHouse(page, 1);
  const files = { sierletter: ['font', readFileSync('src/ui/fonts/fraunces-latin-wght-normal.woff2').toString('base64')], blad: ['icon', Buffer.from(LEAF).toString('base64')] } as const;
  await page.evaluate(async (files) => {
    const { source } = (document.querySelector('mh-app') as unknown as { ctx: { files: { source: FileSource } } }).ctx.files;
    for (const [name, [kind, text]] of Object.entries(files)) {
      const done = await source.add({ name, kind, whole: Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0)) });
      if ('no' in done) throw new Error(`${name}: ${done.no}`);
    }
  }, files);
  await settled(page);
  return cdp;
}

/** Whether all that the theme chose is on the page: a slow one is not measured while it still waits for something. */
async function dressed(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => [...document.fonts].some(({ family, status }) => family.includes('sierletter') && status === 'loaded'))).toBe(true);
  const lamp = page.locator('mh-dashboard mh-light-tile').first();
  await expect.poll(() => lamp.locator('.tile').evaluate((tile) => getComputedStyle(tile).fontFamily.includes('sierletter'))).toBe(true);
}

test('a theme with a letter, icons, a shape and a motion of its own is put on and scrolled beside one with none of them', async ({ page, browser }) => {
  test.setTimeout(300_000);
  const cdp = await furnished(page);
  const slower = (rate: number) => cdp.send('Emulation.setCPUThrottlingRate', { rate });
  const none = () => ({ bare: [] as number[], all: [] as number[], colour: [] as number[] });
  const KINDS = [['bare', { theme: PLAIN }], ['all', { theme: EVERYTHING }], ['colour', null]] as const;
  // the first time the letter, the drawing and the set are fetched
  await slower(SLOWER);
  const first = await switchTo(page, { theme: EVERYTHING });
  await dressed(page);
  const inTurns = async (count: number, into: ReturnType<typeof none>, measure: (change: Record<string, string>) => Promise<number>): Promise<void> => {
    for (let round = 0; round < count; round += 1) {
      for (const [kind, change] of KINDS) {
        await switchTo(page, { theme: 'rustig' });
        await page.waitForTimeout(700);
        into[kind].push(await measure(change ?? { seed: SEEDS[round % SEEDS.length]! }));
      }
    }
  };
  const [clock, spent] = [none(), none()];
  await inTurns(3, clock, (change) => switchTo(page, change));
  await slower(1);
  await inTurns(5, spent, async (change) => (await onProcessor(cdp, () => switchTo(page, change))).allMs);
  const whole = await browser.newBrowserCDPSession();
  const scrolled = { bare: { pageMs: [] as number[], drawMs: [] as number[], frames: [] as number[][] }, all: { pageMs: [] as number[], drawMs: [] as number[], frames: [] as number[][] } };
  for (let round = 0; round < 3; round += 1) {
    for (const [kind, theme] of [['bare', PLAIN], ['all', EVERYTHING]] as const) {
      await slower(1);
      await switchTo(page, { theme });
      await page.waitForTimeout(700);
      const own = scrolled[kind];
      own.drawMs.push(await drawing(whole, async () => { own.pageMs.push((await onProcessor(cdp, () => scrolling(page))).allMs); }));
      await slower(SLOWER);
      own.frames.push(await scrolling(page));
    }
  }
  const round = (times: number[]): number => Math.round(median(times));
  const of = ({ pageMs, drawMs, frames }: typeof scrolled.bare) => ({ pageMs: round(pageMs), drawMs: round(drawMs), frameMs: told(quickest(frames)) });
  const [bare, all] = [of(scrolled.bare), of(scrolled.all)];
  const each = (times: ReturnType<typeof none>) => Object.fromEntries(Object.entries(times).map(([kind, own]) => [kind, round(own)]));
  console.log(JSON.stringify({ aimMs: 200, firstTimeMs: Math.round(first), clockMs: each(clock), processorMs: each(spent), scrolling: { bare, all } }));
  expect.soft(median(spent.all), 'what the page takes to put it on').toBeLessThanOrEqual(median(spent.bare) * 1.5);
  expect.soft(all.pageMs, 'what the page takes to scroll').toBeLessThanOrEqual(bare.pageMs * 1.1);
  expect.soft(all.drawMs, 'what the browser takes to draw it while it scrolls').toBeLessThanOrEqual(bare.drawMs * 1.5);
  expect.soft(all.frameMs[0], 'from one picture to the next while it scrolls').toBeLessThanOrEqual(bare.frameMs[0]! * 1.1 + 1);
});

test('going from one set of icons to another takes the page no longer than another look of the whole page', async ({ page }) => {
  test.setTimeout(180_000);
  const cdp = await furnished(page);
  const slower = (rate: number) => cdp.send('Emulation.setCPUThrottlingRate', { rate });
  /** From the choice until its last icon has been drawn: what the page takes of the processor, and the longest time between two frames. */
  const change = async (theme: string): Promise<{ allMs: number; longest: number }> => {
    let frames: number[] = [];
    const { allMs } = await onProcessor(cdp, async () => {
      const stop = await timeFrames(page);
      await page.waitForTimeout(100);
      await switchTo(page, { theme });
      await page.waitForTimeout(700);
      frames = await stop();
    });
    return { allMs, longest: Math.max(...frames) };
  };
  const took = { first: [] as number[], sets: [] as number[], none: [] as number[], setsLongest: [] as number[], noneLongest: [] as number[] };
  await slower(SLOWER);
  // the first time each of them is fetched and read
  for (const theme of SETS) took.first.push((await change(theme)).longest);
  for (let round = 0; round < 3; round += 1) {
    for (const theme of SETS) took.setsLongest.push((await change(theme)).longest);
    for (const theme of ['rustig', PLAIN]) took.noneLongest.push((await change(theme)).longest);
  }
  await slower(1);
  for (let round = 0; round < 4; round += 1) {
    for (const theme of SETS) took.sets.push((await change(theme)).allMs);
    for (const theme of ['rustig', PLAIN]) took.none.push((await change(theme)).allMs);
  }
  const round = (times: number[]): number => Math.round(median(times));
  console.log(JSON.stringify({ aimLongestMs: 100, firstTimeLongestMs: took.first.map(Math.round), longestMs: { sets: round(took.setsLongest), none: round(took.noneLongest) }, processorMs: { sets: round(took.sets), none: round(took.none) } }));
  expect.soft(median(took.sets), 'what the page takes of the processor').toBeLessThanOrEqual(median(took.none) * 1.25);
});
