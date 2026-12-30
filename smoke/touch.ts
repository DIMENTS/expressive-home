import type { BrowserContext, Page } from '@playwright/test';

// Real fingers on a phone. Only Chromium can be given them, over its own protocol; what uses them is skipped elsewhere.

export type Finger = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) => Promise<unknown>;
export interface Point { x: number; y: number }

/** A finger, over the protocol of Chromium: the only one that makes real touches. */
export async function finger(page: Page): Promise<Finger> {
  const client = await page.context().newCDPSession(page);
  return (type, x = 0, y = 0) => client.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
}

/**
 * Brings a finger down and takes it along in a straight line, `wait` milliseconds between two steps; it is not lifted. On a
 * busy machine a step takes longer than that: a quick one has few steps.
 */
export async function drag(page: Page, touch: Finger, from: Point, to: Point, { steps = 10, wait = 16 }: { steps?: number; wait?: number } = {}): Promise<void> {
  await touch('touchStart', from.x, from.y);
  for (let step = 1; step <= steps; step += 1) {
    await touch('touchMove', from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps);
    await page.waitForTimeout(wait);
  }
}

/**
 * A finger that quickly goes to the left and is lifted, and waits for nobody, as a real one: each place has its own moment,
 * however late a busy page hears of it. `heard` is when it has.
 */
export async function thrown(page: Page, from: Point, across = 150, steps = 5): Promise<{ heard: Promise<unknown> }> {
  const client = await page.context().newCDPSession(page);
  const began = Date.now();
  const told: Promise<unknown>[] = [];
  for (let step = 0; step <= steps + 1; step += 1) {
    const type = step === 0 ? 'touchStart' : step > steps ? 'touchEnd' : 'touchMove';
    told.push(client.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: from.x - (across * step) / steps, y: from.y }], timestamp: (began + step * 16) / 1000 }));
    await page.waitForTimeout(16);
  }
  return { heard: Promise.all(told).then(() => client.detach()) };
}

/**
 * Two fingers, one on either side of a place, that go from so far apart to so far apart, and are lifted. Each step waits
 * until the page has drawn: on a busy computer the browser takes steps that come too soon together, and zooms another amount.
 */
export async function pinch(page: Page, at: Point, from: number, to: number, steps = 10): Promise<void> {
  const client = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', apart: number) => client.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ x: at.x, y: at.y - apart / 2, id: 0 }, { x: at.x, y: at.y + apart / 2, id: 1 }],
  });
  const drawn = () => page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => requestAnimationFrame(() => done())); }));
  await send('touchStart', from);
  await drawn();
  for (let step = 1; step <= steps; step += 1) {
    await send('touchMove', from + ((to - from) * step) / steps);
    await drawn();
  }
  await send('touchEnd', to);
  await client.detach();
}

/** A phone on which somebody knows of swiping between dashboards: the tip about it, which comes once, does not come. */
export async function tipSeen(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    try { localStorage.setItem('dashboard.swipe.tip', 'seen'); } catch { /* the frame of an own widget keeps nothing */ }
  });
}
