import { expect, test, type Browser, type CDPSession, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { preview } from 'vite';
import { median, most, onProcessor, settled, timeFrames, type Spent } from './perf-tools';
import { picture } from './pictures';
import { rowKey } from '../src/widgets/list';
import { drag, finger, tipSeen } from './touch';

// The speed measurement: Chromium with a four times slower processor and the example hub sending
// 17 reports a second, on an Overzicht that was made an own one first: the edit mode, one tile moved, Klaar.
// One minute of measuring long tasks while a slider is dragged, half a minute of dragging a tile back and forth in the
// edit mode, then an hour open with the heap measured every five minutes. Run on its own with `npm run perf`; it
// prints its results as JSON.

const MINUTE = 60_000;
const SOAK_MINUTES = Number(process.env['SOAK_MINUTES'] ?? 60);
const SAMPLE_MINUTES = 5;

interface Measured { longTasks: number; longestTaskMs: number; longTasksWhileDragging: number; longestWhileDraggingMs: number; slideToTileMs: number[] }

/** Starts counting long tasks and the time from a slide to the new state on its tile, in the page. */
async function startMeasuring(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { measured: Measured & { dragging: boolean; lastSlide: number | null } };
    w.measured = { longTasks: 0, longestTaskMs: 0, longTasksWhileDragging: 0, longestWhileDraggingMs: 0, slideToTileMs: [], dragging: false, lastSlide: null };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        w.measured.longTasks += 1;
        w.measured.longestTaskMs = Math.max(w.measured.longestTaskMs, entry.duration);
        if (w.measured.dragging) {
          w.measured.longTasksWhileDragging += 1;
          w.measured.longestWhileDraggingMs = Math.max(w.measured.longestWhileDraggingMs, entry.duration);
        }
      }
    }).observe({ type: 'longtask', buffered: false });
    document.addEventListener('slide', () => { w.measured.lastSlide = performance.now(); }, true);
  });
}

/** Watches the text of the tile of the lamp being dragged; each change after a slide is one measurement. */
async function watchTile(page: Page, name: string): Promise<void> {
  await page.evaluate((lamp) => {
    const w = window as unknown as { measured: Measured & { lastSlide: number | null } };
    const deep = (root: Document | ShadowRoot): Element[] => [...root.querySelectorAll('*')].flatMap((el) => [el, ...(el.shadowRoot ? deep(el.shadowRoot) : [])]);
    const face = deep(document).find((el) => el.getAttribute('role') === 'button' && (el.getAttribute('aria-label') ?? '').startsWith(lamp));
    if (!face) throw new Error(`no tile for ${lamp}`);
    new MutationObserver(() => {
      if (w.measured.lastSlide === null) return;
      w.measured.slideToTileMs.push(performance.now() - w.measured.lastSlide);
      w.measured.lastSlide = null;
    }).observe(face, { attributes: true, attributeFilter: ['aria-label'] });
  }, name);
}

interface EditDrag { editModeOnMs: number; longTasks: number; longestTaskMs: number; frames: number; medianFrameMs: number; slowFrameMs: number; longestFrameMs: number }

/** Half a minute of dragging a tile between two columns in the edit mode: long tasks and the time between frames. */
async function dragATile(page: Page): Promise<EditDrag> {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    const w = window as unknown as { edit: { tasks: number[]; frames: number[]; on: boolean } };
    w.edit = { tasks: [], frames: [], on: true };
    new PerformanceObserver((list) => { if (w.edit.on) w.edit.tasks.push(...list.getEntries().map((entry) => entry.duration)); }).observe({ type: 'longtask', buffered: false });
  });
  // the edit mode coming on is one longer task; it is measured by itself
  await page.getByRole('button', { name: 'Bewerken', exact: true }).click();
  await page.waitForTimeout(2000);
  const editModeOnMs = await page.evaluate(() => {
    const w = window as unknown as { edit: { tasks: number[] } };
    const longest = Math.round(Math.max(0, ...w.edit.tasks));
    w.edit.tasks = [];
    return longest;
  });
  const tile = (await page.locator('mh-section').filter({ has: page.locator('h2 .title', { hasText: /^Klimaat$/ }) }).locator('mh-sensor-tile').first().boundingBox())!;
  const left = (await page.locator('.col[data-column="left"]').boundingBox())!;
  await page.evaluate(() => {
    const w = window as unknown as { edit: { tasks: number[]; frames: number[]; on: boolean } };
    let last = performance.now();
    const frame = (now: number): void => {
      if (!w.edit.on) return;
      w.edit.frames.push(now - last);
      last = now;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  const from = { x: tile.x + tile.width / 3, y: tile.y + tile.height / 3 };
  const to = { x: left.x + left.width / 3, y: 700 };
  const started = Date.now();
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  while (Date.now() - started < MINUTE / 2) {
    await page.mouse.move(to.x, to.y, { steps: 40 });
    await expect(page.locator('mh-dashboard .lifted')).toHaveCount(1);
    await page.mouse.move(from.x, from.y, { steps: 40 });
  }
  const dragged = await page.evaluate(() => {
    const w = window as unknown as { edit: { tasks: number[]; frames: number[]; on: boolean } };
    w.edit.on = false;
    const frames = w.edit.frames.slice(1).sort((a, b) => a - b);
    const at = (part: number): number => Math.round(frames[Math.min(frames.length - 1, Math.floor(frames.length * part))] ?? 0);
    return { longTasks: w.edit.tasks.length, longestTaskMs: Math.round(Math.max(0, ...w.edit.tasks)), frames: frames.length, medianFrameMs: at(0.5), slowFrameMs: at(0.95), longestFrameMs: at(1) };
  });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Klaar' }).click();
  return { editModeOnMs, ...dragged };
}

async function heap(cdp: CDPSession): Promise<number> {
  await cdp.send('HeapProfiler.collectGarbage');
  const usage = await cdp.send('Runtime.getHeapUsage');
  return usage.usedSize;
}

test('the dashboard stays fluent at 17 reports a second on a slow processor', async ({ page }) => {
  test.setTimeout((SOAK_MINUTES + 10) * MINUTE);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('HeapProfiler.enable');
  await page.goto('/?simulatie=17');
  await page.getByRole('button', { name: 'Of in een camper' }).click();
  await expect(page.getByText('Voorbeeld', { exact: true })).toBeVisible();

  // the Overzicht becomes an own one: one tile moved
  await page.getByRole('button', { name: 'Bewerken', exact: true }).click();
  await page.getByRole('button', { name: 'Grijs water, menu openen' }).click();
  await page.getByRole('menuitem', { name: 'Naar achteren' }).click();
  await expect(page.getByText('Je eerste aanpassing maakt van dit Overzicht')).toBeHidden();
  await page.getByRole('button', { name: 'Klaar' }).click();

  await startMeasuring(page);
  await watchTile(page, 'Badkamer');

  // one minute: half of it dragging the slider of a lamp back and forth
  const slider = page.getByRole('slider', { name: 'Helderheid Badkamer' });
  const box = (await slider.boundingBox())!;
  const started = Date.now();
  await page.evaluate(() => { (window as unknown as { measured: { dragging: boolean } }).measured.dragging = true; });
  while (Date.now() - started < MINUTE / 2) {
    await page.mouse.move(box.x + box.width * 0.1, box.y + box.height / 2);
    await page.mouse.down();
    for (let i = 0; i <= 20; i += 1) await page.mouse.move(box.x + box.width * (0.1 + 0.04 * i), box.y + box.height / 2, { steps: 2 });
    await page.mouse.up();
  }
  await page.evaluate(() => { (window as unknown as { measured: { dragging: boolean } }).measured.dragging = false; });
  await page.waitForTimeout(MINUTE / 2);
  const minute = await page.evaluate(() => (window as unknown as { measured: Measured }).measured);

  // half a minute in the edit mode, dragging a tile
  const editDrag = await dragATile(page);

  // an hour open: the heap after a garbage collection, every five minutes
  const samples: { minute: number; bytes: number }[] = [];
  for (let at = SAMPLE_MINUTES; at <= SOAK_MINUTES; at += SAMPLE_MINUTES) {
    await page.waitForTimeout(SAMPLE_MINUTES * MINUTE);
    samples.push({ minute: at, bytes: await heap(cdp) });
  }

  const slowest = Math.max(0, ...minute.slideToTileMs);
  const growth = samples.length > 1 ? samples.at(-1)!.bytes / samples[0]!.bytes - 1 : 0;
  console.log(JSON.stringify({ minute: { ...minute, slideToTileMs: undefined, slides: minute.slideToTileMs.length, slowestSlideToTileMs: Math.round(slowest) }, editDrag, samples, growth }, null, 2));
  expect(minute.longestWhileDraggingMs).toBeLessThanOrEqual(200);
  expect(slowest).toBeLessThanOrEqual(100);
  expect(editDrag.longestTaskMs).toBeLessThanOrEqual(200);
  expect(editDrag.editModeOnMs).toBeLessThanOrEqual(500);
  expect(growth).toBeLessThanOrEqual(0.2);
});

// ----- swiping -----

const SLOWER = 4;
const SWEEPS = 9;
const SCROLLS = 4;
interface SwipeApp extends HTMLElement { chooseSwipe(on: boolean): void }

/**
 * Swiping between the dashboards on a phone that is four times slower. The aim is 100 ms, from the movement in which the
 * swipe is recognised until the next dashboard has been painted as a sketch, and scrolling that costs no more than with
 * swiping switched off. What is held to is what the page takes of the processor, which is the same on a busy computer; of
 * the clock only the quickest swipe is, for the others can have waited for something else. Run it alone with
 * `npm run perf -- performance -g swipe`.
 */
test('a swipe shows the next dashboard at once on a slow phone, and costs scrolling nothing', async ({ browser }) => {
  test.setTimeout(6 * MINUTE);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await tipSeen(context);
  await context.addInitScript(() => {
    // a browser may be told that it has a touch screen, and still say that it is used with a mouse
    const asked = window.matchMedia.bind(window);
    if (!asked('(pointer: coarse)').matches) window.matchMedia = (query) => asked(query === '(pointer: coarse)' ? 'all' : query);
    // before the page hears of it
    window.addEventListener('pointermove', () => { (window as unknown as { movedAt: number }).movedAt = performance.now(); }, true);
    window.addEventListener('touchmove', () => { const w = window as unknown as { touched?: number }; w.touched = (w.touched ?? 0) + 1; }, { capture: true, passive: true });
  });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeeldhuis/i }).first().tap();
  await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
  await settled(page);
  const cdp = await context.newCDPSession(page);
  const slower = (rate: number) => cdp.send('Emulation.setCPUThrottlingRate', { rate });
  const touch = await finger(page);
  const sketch = page.locator('mh-dashboard mh-board-sketch');

  /** One finger goes across far enough and stays there; from that movement until the sketch has been painted, in milliseconds. */
  const sweep = async (measure: (move: () => Promise<unknown>) => Promise<unknown>): Promise<number> => {
    await touch('touchStart', 350, 500);
    let ms = 0;
    await measure(async () => {
      await touch('touchMove', 310, 500);
      ms = await page.evaluate(async () => {
        const frame = () => new Promise((done) => { requestAnimationFrame(done); });
        const board = document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard')!.shadowRoot!;
        const { movedAt } = window as unknown as { movedAt: number };
        while (!board.querySelector('mh-board-sketch')?.shadowRoot?.querySelector('.card')) {
          if (performance.now() - movedAt > 10_000) throw new Error('no sketch came');
          await frame();
        }
        // it was found at the beginning of a frame, which paints it; the next one begins after that
        await frame();
        return performance.now() - movedAt;
      });
    });
    // it rests, so it is not thrown: the page comes back
    await page.waitForTimeout(150);
    await touch('touchEnd');
    await expect(sketch).toHaveCount(0);
    return ms;
  };
  const spent: Spent[] = [];
  // the first draws letters and pictures that are kept after that
  await sweep((move) => move());
  for (let round = 0; round < SWEEPS; round += 1) await sweep(async (move) => { spent.push(await onProcessor(cdp, move)); });
  await slower(SLOWER);
  const passed: number[] = [];
  for (let round = 0; round < SWEEPS; round += 1) passed.push(await sweep((move) => move()));

  /** A finger takes the page down twice, and up again. */
  const scroll = async (): Promise<void> => {
    for (const [from, to] of [[700, 150], [700, 150], [150, 700], [150, 700]] as const) {
      // a finger that comes down while the page scrolls stops that, and is never a swipe
      await page.waitForTimeout(300);
      await drag(page, touch, { x: 200, y: from }, { x: 200, y: to }, { steps: 30 });
      await touch('touchEnd');
    }
  };
  const choose = async (on: boolean): Promise<void> => {
    await page.evaluate((own) => { document.querySelector<SwipeApp>('mh-app')!.chooseSwipe(own); }, on);
    await expect.poll(() => page.locator('mh-dashboard').evaluate((board) => (board as HTMLElement & { swipe: boolean }).swipe)).toBe(on);
  };
  const scrolls = { on: { spent: [] as Spent[], frames: [] as number[] }, off: { spent: [] as Spent[], frames: [] as number[] } };
  for (const rate of [1, SLOWER]) {
    await slower(rate);
    for (let round = 0; round < SCROLLS; round += 1) {
      // in turns the one and the other first
      for (const on of round % 2 === 0 ? [true, false] : [false, true]) {
        await choose(on);
        const own = scrolls[on ? 'on' : 'off'];
        if (rate === 1) own.spent.push(await onProcessor(cdp, scroll));
        else {
          const stop = await timeFrames(page);
          await scroll();
          own.frames.push(...await stop());
        }
      }
    }
  }
  const touched = await page.evaluate(() => (window as unknown as { touched: number }).touched);
  await context.close();

  const [all, script] = [median(spent.map(({ allMs }) => allMs)) * SLOWER, median(spent.map(({ scriptMs }) => scriptMs)) * SLOWER];
  const of = ({ spent: own, frames }: (typeof scrolls)['on']) => ({ processorMs: Math.round(median(own.map(({ allMs }) => allMs))), scriptMs: Number(median(own.map(({ scriptMs }) => scriptMs)).toFixed(1)), frameMs: [median(frames), most(frames)].map(Math.round) });
  const [on, off] = [of(scrolls.on), of(scrolls.off)];
  console.log(JSON.stringify({
    aimMs: 100, sketch: { processorMs: Math.round(all), scriptMs: Number(script.toFixed(1)), clockMs: { quickest: Math.round(Math.min(...passed)), median: Math.round(median(passed)), slowest: Math.round(Math.max(...passed)) } }, scrolling: { on, off },
  }));
  expect(touched, 'a real finger scrolled').toBeGreaterThan(100);
  expect(all, 'the processor, until the sketch is there').toBeLessThanOrEqual(100);
  expect(Math.min(...passed), 'the clock, until the sketch is there').toBeLessThanOrEqual(100);
  expect(on.processorMs, 'the processor, while the page scrolls').toBeLessThanOrEqual(off.processorMs * 1.25);
  expect(on.frameMs[0], 'between two frames, while the page scrolls').toBeLessThanOrEqual(off.frameMs[0]! * 1.25 + 2);
});

// ----- a list to tick off -----

const PAGES = 5;
const TYPED = [...'aardappel'];
/** All but one of the three hundred lines a list holds, as somebody has to be able to type; and a list of which every line is drawn at once. */
const LISTS = { full: 299, short: 24 };
const STORE = 'e'.repeat(32);
/** What is on such a list, with as many words from before as it keeps, to offer while somebody types. */
const onTheList = (lines: number) => [
  ...Array.from({ length: lines }, (_, at) => ({ set: rowKey(`r${at}`), value: { text: `Boodschap ${at + 1}`, done: false, order: `${String(at).padStart(3, '0')}1` } })),
  { set: 'words', value: Array.from({ length: 150 }, (_, at) => `Aardappelen soort ${at + 1}`) },
];
interface ListApp extends HTMLElement {
  ctx: { widgets: { stores: { open(widget: string, id: string): { change(ops: unknown[]): Promise<string[]> } } } };
  controller: { edit(change: unknown): void };
  state: { layout: { dashboards: { id: string; sections: { tiles: { spec: object }[] }[] }[] } };
}
/** What the measurements of a list use in the page: finding something under every shadow root, and waiting until what a frame draws has been drawn. */
interface ListTools { under(root: ParentNode, selector: string): HTMLElement | null; painted(): Promise<void> }

/** The example house with a list on a dashboard that is not shown, so that the page never drew one. */
async function listHouse(browser: Browser, lines: number): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await tipSeen(context);
  await context.addInitScript(() => {
    const under: ListTools['under'] = (root, selector) => {
      const here = root.querySelector<HTMLElement>(selector);
      if (here) return here;
      for (const element of root.querySelectorAll('*')) {
        const found = element.shadowRoot && under(element.shadowRoot, selector);
        if (found) return found;
      }
      return null;
    };
    const painted = () => new Promise<void>((done) => {
      requestAnimationFrame(() => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => done(); port2.postMessage(null); });
    });
    Object.assign(window, { under, painted });
  });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeeldhuis/i }).first().click();
  await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
  const said = await page.evaluate(async ({ store, ops }) => {
    const { ctx, controller } = document.querySelector('mh-app') as unknown as ListApp;
    const tile = { id: 't-list', spec: { kind: 'widget', id: 't-list', size: 'wide', widget: 'list', settings: { title: 'Lijst', store } }, size: 'wide', label: null, icon: null, source: 'device' };
    controller.edit({ type: 'add-dashboard', dashboard: { id: 'd-list', name: 'Lijst', icon: 'home', inBar: true, sections: [{ id: 'own:list', kind: 'own', column: 'left', name: 'Lijst', icon: null, tiles: [tile], hero: null }] } });
    return [...new Set(await ctx.widgets.stores.open('list', store).change(ops))];
  }, { store: STORE, ops: onTheList(lines) });
  expect(said).toEqual(['ok']);
  await settled(page);
  return page;
}

/** Draws the list as a tile, or opens the window with all of it: how long until so many lines of it have been painted, for each of the numbers. */
const drawList = (page: Page, what: 'tile' | 'sheet', lines: number[]): Promise<number[]> => page.evaluate(async ({ what, lines }) => {
  const { under, painted } = window as unknown as ListTools;
  const app = document.querySelector('mh-app') as unknown as ListApp;
  const root = app.shadowRoot!;
  const place = under(root, 'mh-section')!.shadowRoot!;
  const { spec } = app.state.layout.dashboards.find(({ id }) => id === 'd-list')!.sections[0]!.tiles[0]!;
  const more = what === 'sheet' ? under(root, 'mh-list-face')!.shadowRoot!.querySelector<HTMLElement>('.more')! : null;
  await painted();
  const began = performance.now();
  if (more) more.click();
  else place.append(Object.assign(document.createElement('mh-widget-tile'), { ctx: app.ctx, spec, wide: true }));
  let list: HTMLElement | null = null;
  const there = (): number => (list ??= under(root, more ? 'mh-list-face[whole]' : 'mh-list-face'))?.shadowRoot?.querySelectorAll('.item').length ?? 0;
  const took: number[] = [];
  for (const wanted of lines) {
    do {
      if (performance.now() - began > 20_000) throw new Error(`only ${there()} of ${wanted} lines came`);
      await painted();
    } while (there() < wanted);
    took.push(performance.now() - began);
  }
  return took;
}, { what, lines });

/** Types a word in the field that has the focus: how long until the list has answered each key, and until that has been painted. */
async function typeOnList(page: Page, where: 'tile' | 'sheet'): Promise<{ answered: number; painted: number }[]> {
  await page.evaluate((selector) => {
    const { under, painted } = window as unknown as ListTools;
    const list = under(document, selector) as HTMLElement & { updateComplete: Promise<boolean> };
    const w = window as unknown as { keys: { answered: number; painted: number }[]; pressed: number };
    w.keys = [];
    list.addEventListener('keydown', () => { w.pressed = performance.now(); }, { capture: true });
    list.addEventListener('input', () => {
      const from = w.pressed;
      void (async () => {
        while (!await list.updateComplete);
        const answered = performance.now() - from;
        await painted();
        w.keys.push({ answered, painted: performance.now() - from });
      })();
    });
  }, where === 'sheet' ? 'mh-list-face[whole]' : 'mh-list-face');
  const keys = () => page.evaluate(() => (window as unknown as { keys: { answered: number; painted: number }[] }).keys);
  for (const [at, key] of TYPED.entries()) {
    await page.keyboard.press(key);
    await expect.poll(async () => (await keys()).length).toBe(at + 1);
  }
  return keys();
}

/**
 * A list on a processor that is four times slower: drawn for the first time on a page, as a tile and in its window, and typed in. The
 * aims are 50 ms until the first lines are there and 16 ms for a key; the window draws the lines out of sight a part at a time after
 * that, and until the last of them is there is told as well. As with a pop-up, how many milliseconds a drawing takes says as much
 * about the computer as about the list, so they are printed with the aims beside them, and what is held to is that a full list takes
 * no longer than one of a few lines; a key is held to its aim, until the list has answered it. Run it alone with
 * `npm run perf -- performance -g list`.
 */
test('a full list is drawn as quickly as a short one, and typing in it does not lag, on a slow processor', async ({ browser }) => {
  test.setTimeout(10 * MINUTE);
  const empty = () => ({ tile: [] as number[], sheet: [] as number[], wholeSheet: [] as number[], tileKey: [] as number[], tileKeyPainted: [] as number[], sheetKey: [] as number[], sheetKeyPainted: [] as number[] });
  const took = { full: empty(), short: empty() };
  for (let round = 0; round < PAGES * 2; round += 1) {
    const which = (['full', 'short'] as const)[round % 2]!;
    const [own, lines] = [took[which], LISTS[which]];
    const page = await listHouse(browser, lines);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWER });
    own.tile.push(...await drawList(page, 'tile', [8]));
    await settled(page);
    const tile = page.locator('mh-list-face').first();
    await tile.getByRole('combobox').focus();
    for (const { answered, painted } of await typeOnList(page, 'tile')) { own.tileKey.push(answered); own.tileKeyPainted.push(painted); }
    await expect(tile.getByRole('option')).toHaveCount(3);
    await page.keyboard.press('Escape');
    await settled(page);

    const [first, all] = await drawList(page, 'sheet', [LISTS.short, lines]);
    own.sheet.push(first!);
    own.wholeSheet.push(all!);
    const sheet = page.locator('mh-list-face[whole]');
    await expect(sheet.getByRole('checkbox')).toHaveCount(lines);
    await sheet.getByRole('combobox').focus();
    await settled(page);
    for (const { answered, painted } of await typeOnList(page, 'sheet')) { own.sheetKey.push(answered); own.sheetKeyPainted.push(painted); }
    await page.context().close();
  }
  const told = (values: number[]) => ({ quickestMs: Math.round(Math.min(...values)), medianMs: Math.round(median(values)), mostMs: Math.round(most(values)) });
  const all = (own: ReturnType<typeof empty>) => Object.fromEntries(Object.entries(own).map(([what, values]) => [what, told(values)]));
  console.log(JSON.stringify({ aimMs: { drawing: 50, key: 16 }, full: all(took.full), short: all(took.short) }));
  for (const what of ['tile', 'sheet'] as const) expect(median(took.full[what]), `${what}: a full list beside a short one`).toBeLessThanOrEqual(median(took.short[what]) * 1.5);
  for (const what of ['tileKey', 'sheetKey'] as const) expect(median(took.full[what]), `${what}: until the list has answered`).toBeLessThanOrEqual(16);
});

// ----- opening -----

/** The folder of a build of another version, to open beside this one: what `vite build --outDir` made of it. */
const BESIDE = process.env['PERF_BESIDE'];
const OPENED = 10;

/**
 * Opening the example house, in a browser that was never there and with no file, theme or widget of its own: how much of the
 * processor the page takes until its first screen has been painted, and from the choice until the dashboard stands still. With
 * PERF_BESIDE another version is opened in turns with it, and this one may take no more than that. Without it
 * the numbers are told and nothing is compared, so the test counts as skipped and not as passed. Run it alone with
 * `PERF_BESIDE=... npm run perf -- performance -g opens`.
 */
test('the dashboard opens as quickly as that of another version, while nobody chose anything new', async ({ browser, baseURL }) => {
  test.setTimeout(6 * MINUTE);
  const other = BESIDE === undefined ? null : await preview({ configFile: false, logLevel: 'error', build: { outDir: BESIDE }, preview: { port: 0 } });
  const painted = (page: Page) => page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => { requestAnimationFrame(() => done()); }); }));
  const opening = async (url: string): Promise<{ first: number; board: number }> => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    // another page of the same place: what goes on from there is counted in one go
    await page.goto(new URL('icons/icon.svg', url).href);
    const house = page.getByRole('button', { name: /voorbeeldhuis/ });
    const first = await onProcessor(cdp, async () => { await page.goto(url); await house.waitFor(); await painted(page); });
    const board = await onProcessor(cdp, async () => { await house.click(); await page.locator('mh-dashboard mh-light-tile').first().waitFor(); await settled(page); });
    await context.close();
    return { first: first.allMs, board: board.allMs };
  };
  const took = { here: [] as { first: number; board: number }[], beside: [] as { first: number; board: number }[] };
  try {
    // the first of all is not counted: the browser itself still has to get going
    await opening(baseURL!);
    for (let round = 0; round < OPENED; round += 1) {
      if (other && round % 2 === 0) took.beside.push(await opening(other.resolvedUrls!.local[0]!));
      took.here.push(await opening(baseURL!));
      if (other && round % 2 === 1) took.beside.push(await opening(other.resolvedUrls!.local[0]!));
    }
  } finally {
    await other?.close();
  }
  const told = (own: typeof took.here) => ({ firstMs: Math.round(median(own.map(({ first }) => first))), boardMs: Math.round(median(own.map(({ board }) => board))) });
  const [here, beside] = [told(took.here), other && told(took.beside)];
  console.log(JSON.stringify({ processor: here, beside: beside ?? 'nothing compared: PERF_BESIDE names no build of another version' }));
  if (!beside) return test.skip(true, 'nothing to compare with: PERF_BESIDE names no build of another version');
  for (const what of ['firstMs', 'boardMs'] as const) expect.soft(here[what], what).toBeLessThanOrEqual(beside[what]);
});

// ----- adding a photo -----

/** With the grain of a camera: as large as a photo is kept, as large as most phones make it, and as large as some do. */
const ADDED = { ordinary: { width: 1920, height: 1280 }, phone: { width: 4000, height: 3000 }, large: { width: 6000, height: 4000 } } as const;
/** For so long the page may stand still at any time; with a large photo on a slow processor so long once, and so long after that. */
const [STILL_MS, ONCE_MS, AFTER_MS] = [200, 1000, 300];
const EVENING = { type: 'image/jpeg', quality: 0.9, colours: ['#182447', '#4a3f6e', '#c9706a', '#f7cf8c', '#d99a78', '#3d3456', '#1c1a30'], grain: 24 } as const;

/**
 * Adding a photo in the window with the files, from the choice of it until it is one of the house: the longest that the page
 * stands still, on this processor and on one that is six times slower. All that is measured of a photo goes in pieces, so it
 * never stands still for long; what a browser takes to draw the first smaller picture of a large photo cannot be cut up, and
 * the next one takes less. That is once for each photo, while the window says what it is doing. Every time on a page of its own,
 * and of three times the best counts: whatever else the computer does can only make it longer.
 */
test('while a photo is added the page never stands still for long, but once for a large one on a slow processor', async ({ browser }, info) => {
  test.setTimeout(10 * MINUTE);
  const paths = {} as Record<keyof typeof ADDED, string>;
  const adding = async (what: keyof typeof ADDED, rate: number): Promise<{ frames: number[]; tookMs: number }> => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto('/');
    await page.getByRole('button', { name: /voorbeeldhuis/ }).click();
    await expect(page.locator('mh-dashboard')).toBeVisible();
    // from a folder: handed over by the test, all of its bytes would go through the page itself
    if (!paths[what]) writeFileSync(paths[what] = info.outputPath(`${what}.jpg`), (await picture(page, { ...EVENING, ...ADDED[what] }))!);
    await settled(page);
    await page.evaluate(() => document.querySelector('mh-app')!.dispatchEvent(new CustomEvent('open-files', { detail: { start: 'list' } })));
    const files = page.locator('mh-files-panel');
    await expect(files.locator('mh-sheet[open]')).toBeVisible();
    await page.waitForTimeout(700);
    await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate });
    const stop = await timeFrames(page);
    const began = Date.now();
    await files.locator('input[type="file"]').first().setInputFiles(paths[what]);
    await expect(files.locator('mh-files-adding li.done')).toHaveCount(1, { timeout: MINUTE });
    const tookMs = Date.now() - began;
    const frames = (await stop()).map(Math.round).sort((a, b) => b - a);
    await context.close();
    return { frames, tookMs };
  };
  const took: Record<string, { longestMs: number; nextMs: number; tookMs: number }> = {};
  for (const what of ['ordinary', 'phone', 'large'] as const) {
    for (const rate of [1, 6]) {
      const rounds: Awaited<ReturnType<typeof adding>>[] = [];
      for (let round = 0; round < 3; round += 1) rounds.push(await adding(what, rate));
      const best = (of: (round: Awaited<ReturnType<typeof adding>>) => number): number => Math.min(...rounds.map(of));
      took[`${what} x${rate}`] = { longestMs: best(({ frames }) => frames[0]!), nextMs: best(({ frames }) => frames[1]!), tookMs: best(({ tookMs }) => tookMs) };
    }
  }
  console.log(JSON.stringify({ standsStill: took }));
  for (const what of ['ordinary x1', 'phone x1', 'large x1', 'ordinary x6']) expect.soft(took[what]!.longestMs, what).toBeLessThanOrEqual(STILL_MS);
  for (const what of ['phone x6', 'large x6']) {
    expect.soft(took[what]!.longestMs, `${what}: once`).toBeLessThanOrEqual(ONCE_MS);
    expect.soft(took[what]!.nextMs, `${what}: any other time`).toBeLessThanOrEqual(AFTER_MS);
  }
});
