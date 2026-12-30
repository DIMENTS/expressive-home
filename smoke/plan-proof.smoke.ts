import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { drag, finger, pinch, type Point } from './touch';

// Whether a browser draws and zooms a floor plan as it should: a page of its own (`fixtures/plan-proof.html`), without anything
// of the app. It has the same two rooms twice, with the light of a lamp in each: A as a gradient and a clip in an SVG, B as
// layers of HTML. Somebody can open that page on a tablet or phone too; what it can measure itself it says there.

test.describe.configure({ timeout: 30_000 });
test.use({ viewport: { width: 820, height: 760 }, deviceScaleFactor: 1, hasTouch: true });

const PAGE = readFileSync(new URL('./fixtures/plan-proof.html', import.meta.url), 'utf8');
const FLOOR = '#f3edf7';
const ROOM = '#ffffff';
const WARM = '#ffb74d';
const COOL = '#6ea0ff';

/** Places on the drawing, which is 1000 by 700, with the colour that belongs there. Between the rooms lies a corridor. */
const PLACES: readonly [name: string, x: number, y: number, colour: string][] = [
  ['beside the first lamp', 480, 330, WARM],
  ['in the first room, near the corridor', 500, 345, WARM],
  ['in the corridor, right of the first room', 580, 350, FLOOR],
  ['in the corridor, between the two lamps', 500, 380, FLOOR],
  ['beside the second lamp', 500, 440, COOL],
  ['in the second room, near the corridor', 480, 415, COOL],
];
/** Only to be seen while the whole drawing is. */
const FAR: typeof PLACES = [
  ['in the second room, near the first lamp', 650, 250, ROOM],
  ['left of the first room', 40, 300, FLOOR],
];

/** What is wrong with the colours of a drawing: the places where another one is seen. */
async function wrong(page: Page, stage: Locator, places: typeof PLACES): Promise<string[]> {
  const box = (await stage.locator('.zoom').boundingBox())!;
  const at = places.map(([name, x, y, colour]) => ({ name, x: box.x + (x / 1000) * box.width, y: box.y + (y / 700) * box.height, colour }));
  const shot = `data:image/png;base64,${(await page.screenshot()).toString('base64')}`;
  return page.evaluate(async ([source, spots]) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const pen = canvas.getContext('2d')!;
    pen.drawImage(image, 0, 0);
    return spots.flatMap(({ name, x, y, colour }) => {
      const seen = [...pen.getImageData(Math.round(x), Math.round(y), 1, 1).data].slice(0, 3);
      const meant = [1, 3, 5].map((from) => parseInt(colour.slice(from, from + 2), 16));
      return seen.some((value, i) => Math.abs(value - meant[i]!) > 3) ? [`${name}: rgb(${seen.join(' ')}) instead of rgb(${meant.join(' ')})`] : [];
    });
  }, [shot, at] as const);
}

/** Whether what lies on top in the middle of the label is the label. */
const labelOnTop = (stage: Locator): Promise<boolean> => stage.evaluate((element) => {
  const label = element.querySelector('.label')!;
  const { left, top, width, height } = label.getBoundingClientRect();
  return (element.getRootNode() as ShadowRoot).elementFromPoint(left + width / 2, top + height / 2) === label;
});

const drawn = (page: Page): Promise<void> => page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(() => done())); }));

const verdict = (page: Page, name: string): Locator => page.locator(`[data-check="${name}"] output`);

test('light stays between the walls of its own room, also at four times the size, and a label lies above it', async ({ page }) => {
  await page.setContent(PAGE);
  // everything that is wrong is named, not only the first; the page says what it measured before anybody touches it
  for (const name of ['clip-a', 'clip-b', 'label']) await expect.soft(verdict(page, name)).toHaveText('goed · good');

  for (const way of ['a', 'b']) {
    const box = page.locator(`#${way}`);
    const stage = box.locator('.stage');
    await test.step(`drawing ${way}, whole`, async () => {
      expect.soft(await wrong(page, stage, [...PLACES, ...FAR])).toEqual([]);
      expect.soft(await labelOnTop(stage)).toBe(true);
    });
    await test.step(`drawing ${way}, four times as large`, async () => {
      const whole = (await stage.locator('.zoom').boundingBox())!.width;
      await box.getByRole('button', { name: '4×' }).click();
      expect((await stage.locator('.zoom').boundingBox())!.width).toBeCloseTo(4 * whole, 0);
      expect.soft(await wrong(page, stage, PLACES)).toEqual([]);
      expect.soft(await labelOnTop(stage)).toBe(true);
      await box.getByRole('button', { name: 'Passend' }).click();
    });
  }
});

test('two fingers zoom, whole and zoomed in; one finger scrolls the page past a whole drawing and moves one that is zoomed in', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can be given real fingers');
  await page.setContent(PAGE);
  const touch = await finger(page);
  const scrolled = (): Promise<number> => page.evaluate(() => window.scrollY);

  for (const way of ['a', 'b']) {
    const stage = page.locator(`#${way} .stage`);
    const size = async (): Promise<{ x: number; y: number; width: number }> => (await stage.locator('.zoom').boundingBox())!;
    const middle = async (): Promise<{ x: number; y: number }> => { const box = (await stage.boundingBox())!; return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
    const whole = await size();

    await test.step(`drawing ${way}: one finger up on a whole drawing`, async () => {
      const from = await middle();
      const before = await scrolled();
      await drag(page, touch, from, { x: from.x, y: from.y - 90 });
      // it stands still before it is lifted, or the page goes on by itself
      for (let i = 0; i < 6; i += 1) { await touch('touchMove', from.x, from.y - 90); await drawn(page); }
      await touch('touchEnd');
      await expect.poll(scrolled).toBeGreaterThan(before + 40);
      expect((await size()).width).toBeCloseTo(whole.width, 0);
      await page.evaluate(() => window.scrollTo(0, 0));
    });
    await test.step(`drawing ${way}: two fingers`, async () => {
      await pinch(page, await middle(), 60, 120);
      const once = (await size()).width;
      expect(once).toBeGreaterThan(1.5 * whole.width);
      await pinch(page, await middle(), 60, 90);
      expect((await size()).width).toBeGreaterThan(1.2 * once);
      expect(await scrolled()).toBe(0);
    });
    await test.step(`drawing ${way}: one finger up on a drawing that is zoomed in`, async () => {
      const from = await middle();
      const before = await size();
      await drag(page, touch, from, { x: from.x, y: from.y - 60 });
      await touch('touchEnd');
      expect((await size()).y).toBeCloseTo(before.y - 60, 0);
      expect(await scrolled()).toBe(0);
    });
  }
  // the page saw the same
  for (const name of ['scroll', 'pinch-whole', 'pinch-zoomed', 'slide']) await expect(verdict(page, name)).toHaveText('goed · good');
});

test('a drawing that is dragged on when it lies against its edge does not count as one that cannot be dragged', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can be given real fingers');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setContent(PAGE);
  const touch = await finger(page);
  const said = verdict(page, 'slide');

  for (const way of ['a', 'b']) {
    const stage = page.locator(`#${way} .stage`);
    await stage.scrollIntoViewIfNeeded();
    const scrolled = await page.evaluate(() => window.scrollY);
    // looked up every time: the words of a verdict can take another line, and then everything below them moves
    const middle = async (): Promise<Point> => { const box = (await stage.boundingBox())!; return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
    /** How far the drawing goes on below and above its place. */
    const over = async (): Promise<{ below: number; above: number }> => {
      const [box, { y, height }] = [(await stage.boundingBox())!, (await stage.locator('.zoom').boundingBox())!];
      return { below: y + height - box.y - box.height, above: box.y - y };
    };
    const pull = async (by: number): Promise<void> => {
      const from = await middle();
      await drag(page, touch, from, { x: from.x, y: from.y + by });
      await touch('touchEnd');
    };

    await pinch(page, await middle(), 60, 108);
    for (let i = 0; i < 4; i += 1) {
      await pull(-60);
      await expect.soft(said, `drawing ${way}, up ${i + 1}`).toHaveText('goed · good');
    }
    expect((await over()).below).toBeCloseTo(0, 0);
    // down again is dragging as well, as far as it goes and then once more
    for (let i = 0; i < 5; i += 1) {
      await pull(60);
      await expect.soft(said, `drawing ${way}, down ${i + 1}`).toHaveText('goed · good');
    }
    expect((await over()).above).toBeCloseTo(0, 0);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);

    // a browser that keeps the finger for the page is told apart, also from there
    await stage.evaluate((element: HTMLElement) => element.style.setProperty('touch-action', 'pan-y'));
    await pull(-60);
    await expect(said).toHaveText('niet goed · not good');
    await stage.evaluate((element: HTMLElement) => element.style.removeProperty('touch-action'));
    await page.evaluate((to) => window.scrollTo(0, to), scrolled);
    await pull(-60);
    await expect(said).toHaveText('goed · good');
  }
});
