import { expect, test, type Browser, type CDPSession, type Page } from '@playwright/test';
import type { LayoutEdit } from '../src/layout/edit';
import { LIMITS } from '../src/layout/types';
import type { FrameSettings } from '../src/wall/settings';
import { bundled, drawing, inMemory, median, most, onProcessor, settled, timeFrames } from './perf-tools';
import { addPhotos, picture, type Picture } from './pictures';
import { busyTime } from '../tests/helpers/busy-for';
import { album, backdrop, roomPhoto } from '../tests/helpers/photos';
import { board, heroSection, hubLayout, overview, ownSection, sensorTile } from '../tests/helpers/layout';
import { seenWindow } from './seen-window';
import { tipSeen } from './touch';

// The photos of the house on a slow device: Chromium with a four times slower processor. The veil of a page and four sections;
// a dashboard with a photo behind all of those beside the same one without, opened and scrolled; the photo frame of a wall
// tablet that goes over from one to the next, and what it takes of the memory in an hour and in three days; and the largest
// layout as the hub goes through it. Run with `npm run perf -- photos`; it prints its results as JSON.

const SLOWER = 4;
const MINUTE = 60_000;

/** As large as the house keeps them, with the grain of a camera. */
const LYING = { width: 1920, height: 1280, grain: 14 } as const;
const STANDING = { width: 1280, height: 1920, grain: 14 } as const;
const PHOTOS = {
  avondmeer: { ...LYING, colours: ['#182447', '#4a3f6e', '#c9706a', '#f7cf8c', '#d99a78', '#3d3456', '#1c1a30'] },
  strand: { ...LYING, colours: ['#9cc9ee', '#eaf5fc', '#fbf6ea', '#fffdf6', '#f1e6cf'] },
  bos: { ...LYING, colours: ['#dfe9c8', '#7d9a5c', '#2f4a2b', '#1a2a18'] },
  duinen: { ...LYING, colours: ['#b9d4e8', '#e9dfc6', '#cbb98a', '#8f8f5a'] },
  heide: { ...LYING, colours: ['#f2d6c4', '#a9779b', '#5b3b5e', '#2c2233'] },
} satisfies Record<string, Picture>;

interface App extends HTMLElement {
  controller: { edit(edit: LayoutEdit): boolean; openBoard(id: string): void };
  wall: { restNow(): void };
}

const round = (value: number, digits = 0): number => Number(value.toFixed(digits));

// ----- how strong the veils have to be -----

const VEILS = `
export { averaged } from '/src/files/image-shrink.ts';
export { lightMapOf } from '/src/theme/photo-light.ts';
export { BUILT_IN } from '/src/theme/look.ts';
export { styleOf } from '/src/theme/styles.ts';
export { coloursOn, veilUnder } from '/src/ui/model/backdrop-view.ts';`;
interface Veils {
  averaged: typeof import('../src/files/image-shrink').averaged;
  lightMapOf: typeof import('../src/theme/photo-light').lightMapOf;
  BUILT_IN: typeof import('../src/theme/look').BUILT_IN;
  styleOf: typeof import('../src/theme/styles').styleOf;
  coloursOn: typeof import('../src/ui/model/backdrop-view').coloursOn;
  veilUnder: typeof import('../src/ui/model/backdrop-view').veilUnder;
}

/**
 * The veil of a page and of four sections, each with a photo of its own, on a page that was never there: as when a dashboard
 * is opened. What is asked once more has to be there already.
 */
test('the veils of a page and four sections are worked out one at a time, and after that they are known', async ({ browser }) => {
  test.setTimeout(5 * MINUTE);
  const code = await bundled('veils', VEILS);
  const took: Record<string, { first: number[][]; again: number[] }> = {};
  for (let turn = 0; turn < 5; turn += 1) {
    for (const [style, mode] of [['rustig', 'light'], ['rustig', 'dark'], ['glas', 'light'], ['glas', 'dark']] as const) {
      const context = await browser.newContext();
      const page = await context.newPage();
      const photos: string[] = [];
      for (const of of Object.values(PHOTOS)) photos.push((await picture(page, { ...of, width: 480, height: 320 }))!.toString('base64'));
      await page.addScriptTag({ content: code });
      await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: SLOWER });
      const [first, again] = await page.evaluate(async ([style, mode, photos]) => {
        const own = (window as unknown as { veils: Veils }).veils;
        const maps = await Promise.all(photos.map(async (photo) => {
          const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${photo}`)).blob());
          const pen = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height }).getContext('2d')!;
          pen.drawImage(bitmap, 0, 0);
          const points = own.averaged(pen.getImageData(0, 0, bitmap.width, bitmap.height), 96);
          return own.lightMapOf(points.data, points.width, points.height);
        }));
        const file = own.BUILT_IN.find(({ id }) => id === style)!;
        // the page has its colours before anything of a photo is asked
        const tokens = own.coloursOn(own.styleOf(file), '#3b6939', mode);
        const all = async (): Promise<number[]> => {
          const times: number[] = [];
          for (const [at, map] of maps.entries()) {
            await new Promise((done) => { setTimeout(done, 20); });
            const began = performance.now();
            own.veilUnder(map, tokens, at === 0 ? 'page' : 'section');
            times.push(performance.now() - began);
          }
          return times;
        };
        return [await all(), await all()];
      }, [style, mode, photos] as const);
      const kept = took[`${style} ${mode}`] ??= { first: [], again: [] };
      kept.first.push(first!);
      kept.again.push(Math.max(...again!));
      await context.close();
    }
  }
  const all = Object.fromEntries(Object.entries(took).map(([what, { first, again }]) => {
    const of = (one: (times: number[]) => number) => first[0]!.map((_, at) => round(one(first.map((times) => times[at]!)), 1));
    return [what, { firstMs: of(median), bestMs: of((times) => Math.min(...times)), againMs: round(median(again), 2) }];
  }));
  console.log(JSON.stringify({ aimMs: 10, veils: all }));
  // whatever else the computer does can only make it take longer: of five times the best counts. The very first one also pays
  // for code that never ran before; on a processor that is not slowed down all of them stay under the aim
  for (const [what, { bestMs: [first, ...next], againMs }] of Object.entries(all)) {
    expect.soft(first, `${what}: the page, first of all`).toBeLessThanOrEqual(4 * 10);
    expect.soft(Math.max(...next), `${what}: each section`).toBeLessThanOrEqual(15);
    expect.soft(againMs, `${what}: once it is known`).toBeLessThanOrEqual(1);
  }
});

// ----- a dashboard with photos -----

/** Two dashboards that are the same, but for a photo behind the page and behind four sections of one of them. */
const furnish = (page: Page): Promise<void> => page.evaluate((names) => {
  const { controller } = document.querySelector<App>('mh-app')!;
  const lamps = ['living-ceiling', 'living-reading', 'living-mood', 'kitchen-counter', 'study-desk', 'bedroom-ceiling', 'bathroom-mirror', 'bedroom-night', 'hall-lamp'];
  for (const [id, pictured] of [['d-bare', false], ['d-photos', true]] as const) {
    const photo = (at: number) => (pictured ? { backdrop: { file: `asset:${names[at]}`, focus: [50, 50], phone: true } } : {});
    const sections = Array.from({ length: 6 }, (_, at) => ({
      id: `own:${id}-${at}`, kind: 'own', column: at % 2 === 0 ? 'left' : 'right', name: `Deel ${at + 1}`, icon: 'lightbulb', hero: null, ...(at < 4 ? photo(at + 1) : {}),
      tiles: lamps.map((deviceId) => ({ id: `${id}-${at}-${deviceId}`, spec: { id: `${id}-${at}-${deviceId}`, size: 'single', kind: 'light', deviceId, onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, size: 'single', label: null, icon: null, source: 'device' })),
    }));
    if (!controller.edit({ type: 'add-dashboard', dashboard: { id, name: id, icon: 'bed', ...photo(0), sections } } as unknown as LayoutEdit)) throw new Error('not taken');
  }
}, Object.keys(PHOTOS));

/** Opens a dashboard: until it has been painted, and until every photo it has is there. */
const opened = (page: Page, id: string, photos: number): Promise<{ page: number; photos: number }> => page.evaluate(async ([id, count]) => {
  const under = (root: ParentNode): Element[] => [...root.querySelectorAll('*')].flatMap((element) => [element, ...(element.shadowRoot ? under(element.shadowRoot) : [])]);
  const frame = () => new Promise((done) => { requestAnimationFrame(done); });
  const { controller, shadowRoot } = document.querySelector<App>('mh-app')!;
  const start = performance.now();
  controller.openBoard(id);
  await frame();
  await frame();
  const painted = performance.now() - start;
  while (under(shadowRoot!.querySelector('mh-dashboard')!.shadowRoot!).filter((element) => element.matches('img.shown') && (element.getRootNode() as ShadowRoot).host.localName === 'mh-photo').length < count) {
    if (performance.now() - start > 20_000) throw new Error('the photos do not come');
    await frame();
  }
  await frame();
  return { page: painted, photos: performance.now() - start };
}, [id, photos] as const);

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

test('a dashboard with a photo behind the page and four sections takes the page no longer to open and to scroll than the same one without, and no more than so many times as much to draw', async ({ browser }) => {
  test.setTimeout(10 * MINUTE);
  const context = await browser.newContext({ viewport: { width: 1280, height: 1600 } });
  await tipSeen(context);
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeeldhuis/ }).click();
  await expect(page.locator('mh-dashboard mh-light-tile').first()).toBeVisible();
  await addPhotos(page, PHOTOS);
  await furnish(page);
  await settled(page);
  const cdp = await context.newCDPSession(page);
  const whole = await browser.newBrowserCDPSession();
  const slower = (rate: number) => cdp.send('Emulation.setCPUThrottlingRate', { rate });
  type Kind = 'bare' | 'photos';
  const kinds: Record<Kind, readonly [string, number]> = { bare: ['d-bare', 0], photos: ['d-photos', 5] };
  const inTurns = async (count: number, measure: (kind: Kind) => Promise<void>): Promise<void> => {
    for (let turn = 0; turn < count; turn += 1) {
      for (const kind of turn % 2 === 0 ? ['bare', 'photos'] as const : ['photos', 'bare'] as const) {
        await opened(page, 'overview', 0);
        await page.waitForTimeout(700);
        await measure(kind);
      }
    }
  };
  const none = () => ({ openPageMs: [] as number[], clockMs: [] as number[], thereMs: [] as number[], scrollPageMs: [] as number[], scrollDrawMs: [] as number[], frames: [] as number[][] });
  const took: Record<Kind, ReturnType<typeof none>> = { bare: none(), photos: none() };
  await slower(SLOWER);
  // the first time every photo is measured and decoded
  await opened(page, 'overview', 0);
  const first = await opened(page, ...kinds.photos);
  await inTurns(6, async (kind) => {
    const { page: painted, photos } = await opened(page, ...kinds[kind]);
    took[kind].clockMs.push(painted);
    took[kind].thereMs.push(photos);
  });
  await slower(1);
  await inTurns(10, async (kind) => {
    const [id, count] = kinds[kind];
    // for as long with photos as without: to look all the time whether they are there takes more than they do
    took[kind].openPageMs.push((await onProcessor(cdp, async () => {
      await opened(page, id, 0);
      await page.waitForTimeout(1000);
    })).allMs);
    await expect(page.locator('mh-dashboard mh-photo img.shown')).toHaveCount(count);
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await inTurns(6, async (kind) => {
    await opened(page, ...kinds[kind]);
    await page.waitForTimeout(700);
    const own = took[kind];
    await slower(1);
    own.scrollDrawMs.push(await drawing(whole, async () => { own.scrollPageMs.push((await onProcessor(cdp, () => scrolling(page))).allMs); }));
    await slower(SLOWER);
    own.frames.push(await scrolling(page));
    await slower(1);
  });
  const of = ({ frames, ...times }: ReturnType<typeof none>) => ({
    ...Object.fromEntries(Object.entries(times).map(([what, all]) => [what, round(median(all))])) as Record<Exclude<keyof ReturnType<typeof none>, 'frames'>, number>,
    frameMs: [median(frames.map(median)), median(frames.map(most))].map((ms) => round(ms)),
  });
  const [bare, photos] = [of(took.bare), of(took.photos)];
  const times = Object.fromEntries((['openPageMs', 'scrollPageMs', 'scrollDrawMs'] as const).map((what) => [what, round(photos[what] / bare[what], 2)]));
  console.log(JSON.stringify({ aimTimes: 1.1, times, firstTimeMs: [first.page, first.photos].map((ms) => round(ms)), bare, photos }));
  await context.close();
  // five photos that come in take the page some 10 to 40 ms, however quick the computer is: on a quick one that is over a tenth
  expect.soft(photos.openPageMs, 'what the page takes to open it').toBeLessThanOrEqual(bare.openPageMs * 1.1);
  expect.soft(photos.scrollPageMs, 'what the page takes to scroll').toBeLessThanOrEqual(bare.scrollPageMs * 1.1);
  // not within the tenth that the rest is held to: the five photos and their veils are more to draw than one colour. On this
  // processor that is a quarter to a half more, and it may not become a good deal more than that
  expect.soft(photos.scrollDrawMs, 'what the browser takes to draw it while it scrolls').toBeLessThanOrEqual(bare.scrollDrawMs * 1.75);
  expect.soft(photos.frameMs[0], 'from one picture to the next while it scrolls').toBeLessThanOrEqual(bare.frameMs[0]! * 1.1 + 1);
});

// ----- the photo frame of a wall tablet -----

/** Two pairs that stand, which is as much as is ever shown and fetched at one time, and two that lie down. */
const ALBUM: Record<string, Picture> = {
  toren: { ...STANDING, colours: ['#ffffff', '#c9d6e2', '#5c6b7a'] }, laan: { ...STANDING, colours: ['#dfe9c8', '#7d9a5c', '#1a2a18'] },
  steeg: { ...STANDING, colours: ['#f2d6c4', '#a9779b', '#2c2233'] }, trap: { ...STANDING, colours: ['#fbf6ea', '#cbb98a', '#4a3f2e'] },
  avondmeer: PHOTOS.avondmeer, strand: PHOTOS.strand,
};
const SLIDES = ['toren', 'steeg', 'avondmeer', 'strand'] as const;

/** The clock of the browser itself, for what is measured: that of the page runs ahead when the test says so. */
interface Real { real: { frame(done: (now: number) => void): void; now(): number } }

/** A wall tablet at rest with that album, in the afternoon; `every`: after so many minutes the next. */
async function frame(browser: Browser, every: FrameSettings['every']) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true });
  await tipSeen(context);
  await context.addInitScript(() => { Object.assign(window, { real: { frame: window.requestAnimationFrame.bind(window), now: performance.now.bind(performance) } }); });
  const page = await context.newPage();
  await page.clock.install({ time: new Date('2026-11-24T14:40:00+01:00') });
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeeldhuis/ }).click();
  await expect(page.locator('mh-dashboard mh-light-tile').first()).toBeVisible();
  await addPhotos(page, ALBUM);
  await seenWindow(page, 'wall');
  await page.evaluate(([frame, photos]) => {
    const app = document.querySelector<App>('mh-app')!;
    app.controller.edit({ type: 'set-backdrop', dashboardId: 'overview', backdrop: { file: 'asset:avondmeer', focus: [50, 50], phone: true } });
    app.controller.edit({ type: 'set-album', album: { id: 'a-zomer', name: 'Zomer', photos } });
    const panel = app.shadowRoot!.querySelector('mh-wall-panel')!;
    for (const detail of [{ wall: { ...panel.wall!, on: true, frame } }, { hub: { ...panel.hub, album: 'a-zomer' } }]) panel.dispatchEvent(new CustomEvent('change', { detail }));
  }, [{ every, order: 'order', name: true } satisfies FrameSettings, Object.keys(ALBUM).map((name) => `asset:${name}`)] as const);
  await page.evaluate(() => { document.querySelector<App>('mh-app')!.wall.restNow(); });
  await expect(page.locator('mh-rest-screen .layer.on img.shown').first()).toBeVisible();
  // the photo behind the dashboard is let go of once nobody can see it
  await expect(page.locator('mh-dashboard mh-backdrop img[src]')).toHaveCount(0);
  return { page, context };
}

/** Goes on with the clock of the page until so many milliseconds before the next photo; what comes back is the moment that one comes. */
async function before(page: Page, every: number, ms: number): Promise<void> {
  const left = await page.evaluate((step) => step - (Date.now() % step), every * MINUTE);
  if (left > ms) await page.clock.fastForward(left - ms);
}
/** Waits until the next one is decoded, unseen under the one that is shown. */
const ready = (page: Page): Promise<unknown> => page.waitForFunction(() => {
  const root = document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-rest-screen')!.shadowRoot!.querySelector('mh-photo-frame')!.shadowRoot!;
  const coming = [...root.querySelectorAll('.layer:not(.on) mh-photo')];
  return coming.length > 0 && coming.every((photo) => photo.shadowRoot!.querySelector('img.shown'));
}, undefined, { polling: 100 });

/** The time between pictures from now until the next one is all there, and how long it took to come over the one before. */
const goingOver = (page: Page): Promise<{ frames: number[]; tookMs: number }> => page.evaluate(() => new Promise((done, fail) => {
  const { real } = window as unknown as Real;
  const root = document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-rest-screen')!.shadowRoot!.querySelector('mh-photo-frame')!.shadowRoot!;
  const began = real.now();
  const frames: number[] = [];
  let [last, over, count] = [0, 0, 0];
  const tick = (now: number): void => {
    if (count > 1) frames.push(now - last);
    count += 1;
    last = now;
    const seen = root.querySelectorAll('.layer.on').length;
    if (seen > 1 && over === 0) over = now;
    if (over > 0 && seen === 1) done({ frames, tookMs: now - over });
    else if (real.now() - began > 20_000) fail(new Error('the next photo does not come'));
    else real.frame(tick);
  };
  real.frame(tick);
}));

test('the photo frame goes over from one to the next without a hitch, also with two that stand beside each other', async ({ browser }) => {
  test.setTimeout(10 * MINUTE);
  const { page, context } = await frame(browser, 1);
  const cdp = await context.newCDPSession(page);
  const whole = await browser.newBrowserCDPSession();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWER });
  const took: Record<string, { longest: number[]; middle: number[]; overMs: number[]; drawMs: number[] }> = {};
  for (let turn = 0; turn < 3 * SLIDES.length; turn += 1) {
    await before(page, 1, 29_000);
    await ready(page);
    await before(page, 1, 1500);
    // what is behind the corners is measured before it begins
    await page.waitForTimeout(500);
    let over: { frames: number[]; tookMs: number } | null = null;
    const drawMs = await drawing(whole, async () => { over = await goingOver(page); });
    const { frames, tookMs } = over!;
    const to = (await page.locator('mh-rest-screen .corner.place').textContent())!.replace('Zomer · ', '');
    const own = took[to] ??= { longest: [], middle: [], overMs: [], drawMs: [] };
    own.longest.push(Math.max(...frames));
    own.middle.push(median(frames));
    own.overMs.push(tookMs);
    own.drawMs.push(drawMs);
  }
  // whatever else the computer does can only make a picture come later: of three times the best counts
  const all = Object.fromEntries(Object.entries(took).map(([to, { longest, middle, overMs, drawMs }]) => [to, {
    longestMs: longest.map((ms) => round(ms)), middleMs: round(median(middle)), overMs: round(median(overMs)), drawMs: round(median(drawMs)),
  }]));
  console.log(JSON.stringify({ aimMs: 50, goingOver: all }));
  await context.close();
  expect(Object.keys(all)).toHaveLength(SLIDES.length);
  for (const [to, { longestMs }] of Object.entries(all)) expect.soft(Math.min(...longestMs), `to ${to}`).toBeLessThanOrEqual(50);
});

/** `memoryMb` has every photo in it that the browser keeps decoded for as long as there is room: it grows to what that may be, and stays there. `needed` tells what is left without. */
interface Sample { heapMb: number; nodes: number; memoryMb: number | null }
/** The wall tablet of `frame` with everything on it that says what it takes. */
async function watched(browser: Browser, every: FrameSettings['every']) {
  const { page, context } = await frame(browser, every);
  const cdp = await context.newCDPSession(page);
  const whole = await browser.newBrowserCDPSession();
  // every picture, how many photos the page holds: with an address the browser keeps one decoded
  await page.evaluate(() => {
    const { real } = window as unknown as Real;
    const own = Object.assign(window as unknown as { most: number }, { most: 0 });
    const count = (root: ParentNode): number => [...root.querySelectorAll('*')].reduce((sum, element) => sum + (element.matches('img[src]') && (element.getRootNode() as ShadowRoot).host?.localName === 'mh-photo' ? 1 : 0) + (element.shadowRoot ? count(element.shadowRoot) : 0), 0);
    const tick = (): void => {
      own.most = Math.max(own.most, count(document));
      real.frame(tick);
    };
    real.frame(tick);
  });
  return {
    page, context,
    /** The next photo, all there at once: how it comes over the one before is measured elsewhere. False once the night has come: it shows none. */
    async next(): Promise<boolean> {
      await before(page, every, 29_000);
      await page.waitForFunction(() => {
        const rest = document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-rest-screen')!.shadowRoot!;
        const coming = [...rest.querySelector('mh-photo-frame')?.shadowRoot!.querySelectorAll('.layer:not(.on) mh-photo') ?? []];
        return rest.querySelector('.screen.night') !== null || (coming.length > 0 && coming.every((photo) => photo.shadowRoot!.querySelector('img.shown')));
      }, undefined, { polling: 50, timeout: 20_000 });
      await before(page, every, 0);
      return page.evaluate(() => new Promise<boolean>((done, fail) => {
        const { real } = window as unknown as Real;
        const rest = document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-rest-screen')!.shadowRoot!;
        const began = real.now();
        let over = false;
        const tick = (): void => {
          const layers = [...rest.querySelector('mh-photo-frame')?.shadowRoot!.querySelectorAll('.layer.on') ?? []];
          over ||= layers.length > 1;
          for (const layer of layers) for (const own of layer.getAnimations()) own.finish();
          if (rest.querySelector('.screen.night')) done(false);
          else if (over && layers.length === 1) done(true);
          else if (real.now() - began > 20_000) fail(new Error('the next photo does not come'));
          else real.frame(tick);
        };
        real.frame(tick);
      }));
    },
    async sample(): Promise<Sample> {
      await page.waitForTimeout(1000);
      await cdp.send('HeapProfiler.collectGarbage');
      const { usedSize } = await cdp.send('Runtime.getHeapUsage');
      const { nodes } = await cdp.send('Memory.getDOMCounters');
      const memory = await inMemory(whole);
      return { heapMb: round(usedSize / 1024 / 1024, 2), nodes, memoryMb: memory === null ? null : round(memory) };
    },
    /** What is left in memory once the browser is asked to give back what it only keeps to be quick, such as decoded photos. */
    async needed(): Promise<number | null> {
      await cdp.send('Memory.simulatePressureNotification', { level: 'critical' });
      await page.waitForTimeout(3000);
      const memory = await inMemory(whole);
      return memory === null ? null : round(memory);
    },
    mostHeld: (): Promise<number> => page.evaluate(() => (window as unknown as { most: number }).most),
  };
}

/** How much more the last one is than the first, in percent. */
const grown = (samples: readonly Sample[]) => Object.fromEntries((['heapMb', 'nodes', 'memoryMb'] as const).map((what) => {
  const [from, to] = [samples[0]![what], samples.at(-1)![what]];
  return [what, from === null || to === null ? null : round((to / from - 1) * 100, 1)];
})) as Record<keyof Sample, number | null>;

function expectSteady(samples: readonly Sample[], held: number): void {
  const { heapMb, nodes } = grown(samples);
  expect.soft(held, 'large photos at one time').toBe(4);
  expect.soft(heapMb, 'what the page keeps').toBeLessThanOrEqual(5);
  expect.soft(nodes, 'what stands on the page').toBeLessThanOrEqual(5);
}

test('an hour of the photo frame, with another one every minute: no more than four large photos at any time, and no more memory', async ({ browser }) => {
  test.setTimeout(20 * MINUTE);
  const { context, next, sample, needed, mostHeld } = await watched(browser, 1);
  const samples: Sample[] = [];
  // the first ten minutes warm everything up
  for (let minute = 1; minute <= 60; minute += 1) {
    expect(await next()).toBe(true);
    if (minute % 10 === 0) samples.push(await sample());
  }
  const held = await mostHeld();
  console.log(JSON.stringify({ hour: samples, neededMb: await needed(), mostHeld: held, grownPercent: grown(samples) }));
  await context.close();
  expectSteady(samples, held);
});

test('three days and nights of the photo frame, with another one every five minutes: the third takes no more memory than the second', async ({ browser }) => {
  test.setTimeout(40 * MINUTE);
  const { page, context, next, sample, needed, mostHeld } = await watched(browser, 5);
  const samples: Sample[] = [];
  const changes: number[] = [];
  // each day ends at the time it began: the first, with the first night, warms everything up
  for (let day = 0; day < 3; day += 1) {
    const until = await page.evaluate((ms) => Date.now() + ms, 24 * 60 * MINUTE);
    let count = 0;
    while (await page.evaluate(() => Date.now()) < until) {
      if (await next()) count += 1;
      // the night goes by a quarter of an hour at a time
      else while (await page.locator('mh-rest-screen .screen.night').count() > 0) await page.clock.fastForward(15 * MINUTE);
    }
    changes.push(count);
    samples.push(await sample());
  }
  const held = await mostHeld();
  const after = samples.slice(1);
  console.log(JSON.stringify({ days: samples, neededMb: await needed(), changes, mostHeld: held, grownPercent: grown(after) }));
  await context.close();
  expect(Math.min(...changes)).toBeGreaterThan(150);
  expectSteady(after, held);
});

// ----- the layout on the hub -----

/** The processor of a hub of some years ago is so many times slower than that of a computer, and may take so long each time a page saves. */
const [HUB_SLOWER, HUB_MS] = [6, 50];

/**
 * The hub goes through the whole layout each time a page saves it. The largest that photos make of it: as many albums as there
 * can be, all of them full, and as many dashboards, each with a photo behind it and behind three of its eight sections, and
 * one on every tenth tile; and a photo of forty rooms.
 */
test('the hub goes through a layout with as many photos as there can be in no more than fifty milliseconds', async () => {
  // as the app of the hub has it: put together, and run by Node
  const code = await bundled('layouts', "export { normalizeLayouts } from '/src/storage/layout-normalize.ts';");
  const { normalizeLayouts } = new Function(`${code}\nreturn layouts;`)() as typeof import('../src/storage/layout-normalize');
  const file = (of: string, at: number): string => `${of}-${at}`;
  const layout = hubLayout([overview(null), ...Array.from({ length: LIMITS.dashboards - 1 }, (_, b) => board(`d-${b}`, [heroSection(`hero:d-${b}`), ...Array.from({ length: 8 }, (_, s) => ownSection(`own:${b}-${s}`,
    Array.from({ length: 10 }, (_, t) => sensorTile(`t-${b}-${s}-${t}`, `device-${b}-${s}-${t}`, 'measure_temperature', t === 0 ? { photo: `asset:${file('tegel', s)}` } : {})),
    s < 3 ? { backdrop: backdrop(file('sectie', s), { veil: 40 }) } : {}))], { backdrop: backdrop(file('bord', b)) }))], {
    backdrop: backdrop('huis'),
    roomPhotos: Object.fromEntries(Array.from({ length: 40 }, (_, at) => [`zone-${at}`, roomPhoto(file('kamer', at))])),
    albums: Array.from({ length: LIMITS.albums }, (_, a) => album(`a-${a}`, `Album ${a + 1}`, ...Array.from({ length: LIMITS.albumPhotos }, (_, at) => file(`album-${a}`, at)))),
  });
  const id = 'a'.repeat(24);
  const text = JSON.stringify({ [id]: layout });
  const once = (): number => {
    const raw: unknown = JSON.parse(text);
    const began = busyTime();
    const kept = normalizeLayouts(raw)[id]!;
    const took = busyTime() - began;
    // nothing of it fell away, or it would say nothing
    expect([kept.dashboards.length, kept.albums!.length, kept.albums!.at(-1)!.photos.length, kept.dashboards.at(-1)!.sections!.filter((own) => own.backdrop).length]).toEqual([LIMITS.dashboards, LIMITS.albums, LIMITS.albumPhotos, 3]);
    return took;
  };
  const first = once();
  const times = Array.from({ length: 60 }, once);
  const usual = median(times.slice(20));
  console.log(JSON.stringify({ aimMs: round(HUB_MS / HUB_SLOWER, 1), kb: round(text.length / 1024), firstMs: round(first, 1), usualMs: round(usual, 1), slowestMs: round(Math.max(...times.slice(20)), 1) }));
  expect(usual).toBeLessThanOrEqual(HUB_MS / HUB_SLOWER);
});
