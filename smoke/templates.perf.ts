import { expect, test, type Browser, type CDPSession, type Page } from '@playwright/test';
import type { TemplateLibrary } from '../src/templates/source';
import { inMemory, median, most, onProcessor, settled, timeFrames } from './perf-tools';
import { addPhotos } from './pictures';
import { PHOTOS, PICTURES, TEXTS } from './template-tools';
import { tipSeen } from './touch';

// Templates on a slow device, such as an old tablet on the wall: Chromium with a four times slower processor. A dashboard with
// sixty tiles that have one, twelve of them a chart and twelve a photo of its own, beside the same sixty as plain tiles: opened,
// a value that changes, the memory, and scrolled; and the window in which a template is written while it is on sixty tiles.
// Run with `npm run perf -- templates`; it prints its results as JSON. What is held to is what the page takes of the processor,
// for that is the same on a computer that is busy or slow; the time that passes is printed.

const SLOWER = 4;
const MINUTE = 60_000;
/** So many tiles, and how many of them have a chart. */
const [TILES, CHARTS] = [60, 12];
const LAMP = 'living-ceiling';
/** All sixty of one lamp: plain, with a template of words and a bar, and with one that has a dial to turn. */
const OF_ONE_LAMP = ['d-lamp', 'd-lamp-written', 'd-lamp-dimmer'] as const;

interface Spec { id: string; kind: string; deviceId?: string }
interface App extends HTMLElement {
  /** Whether this device draws sparingly. */
  chooseCalm(on: boolean): void;
  controller: { edit(change: unknown): boolean; openBoard(id: string): void };
  templates: { library: TemplateLibrary };
  boardBlocks(): { type: string; section: { tiles: Spec[] } }[];
  store: { apply(event: unknown): void };
}
type Board = 'd-plain' | 'd-templates' | 'd-written' | (typeof OF_ONE_LAMP)[number];

/** The example house with those photos and templates, and dashboards of sixty tiles: plain ones, one with a template on each, one where that is the same on all, and those of one lamp. */
async function house(browser: Browser): Promise<{ page: Page; cdp: CDPSession }> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await tipSeen(context);
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeeldhuis/ }).click();
  await expect(page.locator('mh-dashboard mh-light-tile').first()).toBeVisible();
  await addPhotos(page, PICTURES);
  await page.evaluate(async ([texts, count, charts, photos, lamp]) => {
    const app = document.querySelector<App>('mh-app')!;
    const done = await app.templates.library.change(Object.entries(texts).map(([id, text]) => ({ save: { id: `tpl-start-${id}`, text } })));
    if (!done.ok) throw new Error(done.error);
    const specs = app.boardBlocks().filter(({ type }) => type === 'section').flatMap(({ section }) => section.tiles);
    const of = (kind: string): Spec[] => specs.filter((spec) => spec.kind === kind);
    const [lamps, sensors] = [of('light'), of('sensor')];
    // in every five of them a chart and a photo, so that they are all over the page
    const tiles = Array.from({ length: count }, (_, at) => {
      const turn = Math.floor(at / 5);
      const what = at % 5 === 1 && turn < charts ? 'chart' : at % 5 === 3 && turn < photos ? `photo-${turn}` : at % 5 === 4 ? 'written' : 'dimmer';
      const from = what === 'chart' ? sensors : lamps;
      return { what, spec: from[turn % from.length]! };
    });
    for (const board of ['d-plain', 'd-templates', 'd-written', 'd-lamp', 'd-lamp-written', 'd-lamp-dimmer'] as const) {
      const sections = Array.from({ length: 6 }, (_, part) => ({
        id: `own:${board}-${part}`, kind: 'own', column: part % 2 === 0 ? 'left' : 'right', name: `Deel ${part + 1}`, icon: 'lightbulb', hero: null,
        tiles: tiles.slice(part * 10, part * 10 + 10).map(({ what, spec }, at) => {
          const [id, use] = [`${board}-${part}-${at}`, board.endsWith('-written') ? 'written' : board === 'd-lamp-dimmer' ? 'dimmer' : what];
          const own = board.startsWith('d-lamp') ? lamps.find(({ deviceId }) => deviceId === lamp)! : spec;
          return { id, spec: { ...own, id, size: 'single' }, size: 'single', label: null, icon: null, source: 'device', ...(board === 'd-plain' || board === 'd-lamp' ? {} : { template: { use: `tpl-start-${use}` } }) };
        }),
      }));
      if (!app.controller.edit({ type: 'add-dashboard', dashboard: { id: board, name: board, icon: 'bed', sections } })) throw new Error('not taken');
    }
  }, [TEXTS, TILES, CHARTS, PHOTOS, LAMP] as const);
  await settled(page);
  return { page, cdp: await context.newCDPSession(page) };
}

/** Opens a dashboard: until it has been painted. */
const opened = (page: Page, id: Board | 'overview'): Promise<number> => page.evaluate(async (id) => {
  const frame = () => new Promise((done) => { requestAnimationFrame(done); });
  const start = performance.now();
  document.querySelector<App>('mh-app')!.controller.openBoard(id);
  await frame();
  await frame();
  return performance.now() - start;
}, id);

/** Whether everything of the templates is there: sixty tiles with one, every chart, and every photo of those. */
async function whole(page: Page, id: Board): Promise<void> {
  await expect(page.locator('mh-dashboard [data-tile-id]')).toHaveCount(TILES);
  await expect(page.locator('mh-dashboard [templated]')).toHaveCount(id === 'd-plain' || id === 'd-lamp' ? 0 : TILES);
  await expect(page.locator('mh-dashboard mh-template-chart')).toHaveCount(id === 'd-templates' ? CHARTS : 0);
  await expect(page.locator('mh-dashboard mh-template-photo')).toHaveCount(id === 'd-templates' ? PHOTOS : 0);
}

const slower = (cdp: CDPSession, rate: number) => cdp.send('Emulation.setCPUThrottlingRate', { rate });
const BESIDE = ['d-plain', 'd-templates'] as const;
/** One dashboard after the other, in turns, each time from the first one of the house. */
async function inTurns(page: Page, count: number, measure: (id: (typeof BESIDE)[number]) => Promise<void>): Promise<void> {
  for (let turn = 0; turn < count; turn += 1) {
    for (const id of turn % 2 === 0 ? BESIDE : [...BESIDE].reverse()) {
      await opened(page, 'overview');
      await page.waitForTimeout(500);
      await measure(id);
    }
  }
}
const both = () => ({ 'd-plain': [] as number[], 'd-templates': [] as number[] });
const told = (values: Record<string, number[]>, digits = 0) => Object.fromEntries(Object.entries(values).map(([what, all]) => [what, Number(median(all).toFixed(digits))]));

test('a dashboard with sixty templates is opened for at most 15% more than one of plain tiles, and a value that changes takes at most 2 ms for each tile', async ({ browser }) => {
  test.setTimeout(5 * MINUTE);
  const { page, cdp } = await house(browser);
  for (const id of BESIDE) { await opened(page, id); await whole(page, id); }
  const [first, rest, clock] = [both(), both(), both()];
  await inTurns(page, 9, async (id) => {
    first[id].push((await onProcessor(cdp, () => opened(page, id))).allMs);
    // the charts and the photos that are in sight come after that
    rest[id].push((await onProcessor(cdp, () => page.waitForTimeout(1200))).allMs);
  });
  // one lamp on all sixty, so that what the page does once for a change counts for little: changed, and then nothing until all of it is there
  const changing = async (): Promise<number> => {
    const rounds: number[] = [];
    for (let round = 0; round < 7; round += 1) {
      // the browser keeps every movement that ended until it clears its memory, and is slower for it: that is not of the tiles
      await cdp.send('HeapProfiler.collectGarbage');
      const { allMs } = await onProcessor(cdp, () => page.evaluate(async (deviceId) => {
        const app = document.querySelector<App>('mh-app')!;
        for (let step = 0; step < 10; step += 1) {
          app.store.apply({ type: 'capability', deviceId, capabilityId: 'dim', value: 0.3 + step / 20, at: null });
          await new Promise((done) => { setTimeout(done, 350); });
        }
      }, LAMP));
      rounds.push(allMs / 10 / TILES);
    }
    return Number((median(rounds) * SLOWER).toFixed(2));
  };
  const change: Record<string, number> = {};
  for (const id of OF_ONE_LAMP) {
    await opened(page, id);
    await whole(page, id);
    await page.waitForTimeout(1200);
    change[id] = await changing();
  }
  await page.evaluate(() => { document.querySelector<App>('mh-app')!.chooseCalm(true); });
  await page.waitForTimeout(1200);
  const sparingly = await changing();
  await page.evaluate(() => { document.querySelector<App>('mh-app')!.chooseCalm(false); });
  await slower(cdp, SLOWER);
  await inTurns(page, 5, async (id) => { clock[id].push(await opened(page, id)); });
  await page.context().close();
  const share = median(first['d-templates']) / median(first['d-plain']);
  console.log(JSON.stringify({
    openProcessorMs: told(first), aimShare: 1.15, share: Number(share.toFixed(2)), afterwardsProcessorMs: told(rest), openClockMs: told(clock),
    aimEachMs: 2, changeEachTileMs: { ...change, dimmerSparingly: sparingly },
  }));
  expect.soft(share, 'what the page takes to open it, beside plain tiles').toBeLessThanOrEqual(1.15);
  expect.soft(change['d-lamp-written'], 'a value that changes, for each tile with words and a bar, on a slow processor').toBeLessThanOrEqual(2);
  expect.soft(change['d-lamp-dimmer'], 'the same for each tile with a dial').toBeLessThanOrEqual(2);
});

test('sixty templates with twelve charts and twelve photos take at most 40 MB more memory than sixty plain tiles', async ({ browser }) => {
  test.setTimeout(5 * MINUTE);
  const all = await browser.newBrowserCDPSession();
  const [heap, memory] = [both(), both()];
  const { page, cdp } = await house(browser);
  await inTurns(page, 4, async (id) => {
    await opened(page, id);
    // everything has been in sight once
    for (let step = 0; step < 12; step += 1) {
      await page.mouse.wheel(0, step < 6 ? 500 : -500);
      await page.waitForTimeout(150);
    }
    await whole(page, id);
    if (id === 'd-templates') await expect(page.locator('mh-dashboard mh-template-photo img')).toHaveCount(PHOTOS);
    await page.waitForTimeout(500);
    await cdp.send('HeapProfiler.collectGarbage');
    heap[id].push((await cdp.send('Runtime.getHeapUsage')).usedSize / 1024 / 1024);
    const now = await inMemory(all);
    if (now !== null) memory[id].push(now);
  });
  await page.context().close();
  const more = (of: ReturnType<typeof both>): number => Number((median(of['d-templates']) - median(of['d-plain'])).toFixed(1));
  console.log(JSON.stringify({ aimMoreMb: 40, heapMb: told(heap, 1), moreHeapMb: more(heap), memoryMb: told(memory), moreMemoryMb: more(memory), each: { heap, memory } }));
  expect.soft(more(heap), 'what the page itself has in memory').toBeLessThanOrEqual(40);
  expect.soft(more(memory), 'what the browser has in memory for it').toBeLessThanOrEqual(40);
});

test('ten seconds of scrolling over sixty templates, and writing one that is on sixty tiles, without a picture that takes over 100 ms', async ({ browser }) => {
  test.setTimeout(5 * MINUTE);
  const { page, cdp } = await house(browser);
  const scrolling = async (): Promise<number[]> => {
    const stop = await timeFrames(page);
    await page.mouse.move(700, 450);
    for (let step = 0; step < 100; step += 1) {
      await page.mouse.wheel(0, Math.floor(step / 15) % 2 === 0 ? 160 : -160);
      await page.waitForTimeout(100);
    }
    return stop();
  };
  const frames = { 'd-plain': [] as number[], 'd-templates': [] as number[] };
  for (const id of BESIDE) {
    await opened(page, id);
    await whole(page, id);
    await slower(cdp, SLOWER);
    frames[id].push(...await scrolling());
    await slower(cdp, 1);
  }
  await opened(page, 'd-written');
  await whole(page, 'd-written');
  await page.evaluate(([id, text]) => {
    void (document.querySelector('mh-app') as unknown as { openTemplate(open: unknown): Promise<void> }).openTemplate({ id, text });
  }, ['tpl-start-written', TEXTS['written']!] as const);
  const editor = page.locator('mh-template-editor');
  await editor.getByRole('tab', { name: 'Tekst' }).click();
  const area = editor.locator('textarea');
  await area.focus();
  await area.evaluate((field) => { const at = (field as HTMLTextAreaElement).value.indexOf('Aan {dim}') + 3; (field as HTMLTextAreaElement).setSelectionRange(at, at); });
  const typed = async (word: string): Promise<number[]> => {
    const stop = await timeFrames(page);
    for (const letter of word) { await page.keyboard.press(letter); await page.waitForTimeout(250); }
    await page.waitForTimeout(700);
    return stop();
  };
  const key = (await onProcessor(cdp, () => typed('gestoken'))).allMs / 8;
  await expect(page.locator('mh-dashboard mh-template-face').first()).toContainText(/Aangestoken/i);
  await slower(cdp, SLOWER);
  const writing = await typed('lampen');
  await page.context().close();
  const of = (all: number[]) => ({ medianMs: Math.round(median(all)), mostMs: Math.round(most(all)), longestMs: Math.round(Math.max(...all)), over100: all.filter((ms) => ms > 100).length });
  console.log(JSON.stringify({ aimMs: 100, scrolling: { plain: of(frames['d-plain']), templates: of(frames['d-templates']) }, writing: { ...of(writing), processorMsOfAKey: Math.round(key) } }));
  expect.soft(Math.max(...frames['d-templates']), 'while it scrolls').toBeLessThanOrEqual(100);
  expect.soft(Math.max(...writing), 'while one is written').toBeLessThanOrEqual(100);
});
