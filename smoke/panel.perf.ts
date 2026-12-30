import { expect, test } from '@playwright/test';
import { says } from './plan-tools';
import { openPanel } from './panel-tools';
import { median, most, settled, slowly, timeFrames } from './perf-tools';
import { finger } from './touch';

// A small panel with a processor six times slower than this one: at rest it takes nothing, and a finger that goes to another
// page does so without a hitch that anybody sees.

const SLOWER = 6;
const SWIPES = 100;

test('a small panel swipes smoothly on a slow processor, and does nothing when nothing happens', async ({ browser }) => {
  test.setTimeout(420_000);
  const { page, clean } = await openPanel(browser, {}, { at: 'http://localhost:5277/' });
  const screen = page.locator('mh-pages-screen');
  await expect(screen.locator('mh-page')).toBeVisible();
  await settled(page);
  await slowly(page, SLOWER);
  const cdp = await page.context().newCDPSession(page);
  const heap = async (): Promise<number> => { await cdp.send('HeapProfiler.collectGarbage'); return (await cdp.send('Runtime.getHeapUsage')).usedSize; };
  await page.evaluate(() => {
    const w = window as unknown as { long: number[] };
    w.long = [];
    new PerformanceObserver((list) => { for (const entry of list.getEntries()) w.long.push(entry.duration); }).observe({ entryTypes: ['longtask'] });
  });
  const long = () => page.evaluate(() => { const w = window as unknown as { long: number[] }; const all = w.long; w.long = []; return all; });
  const touch = await finger(page);
  const swipe = async (to: 'next' | 'previous') => {
    const way = to === 'next' ? -1 : 1;
    await touch('touchStart', 240 - way * 150, 300);
    for (let step = 1; step <= 6; step += 1) { await touch('touchMove', 240 - way * 150 + way * step * 50, 300); await page.waitForTimeout(16); }
    await touch('touchEnd');
    await page.waitForTimeout(260);
  };
  // the first make the pages, and the browser compiles what it uses more often: that is memory too, once
  for (let count = 0; count < 40; count += 1) await swipe(count % 4 < 2 ? 'next' : 'previous');
  const before = await heap();
  await long();
  const ends = await timeFrames(page);
  for (let count = 0; count < SWIPES; count += 1) await swipe(count % 4 < 2 ? 'next' : 'previous');
  const frames = await ends();
  const hitches = await long();
  const after = await heap();
  await expect(screen.getByRole('main', { name: /Gang/ })).toBeVisible();
  // a minute with a value now and then, as a house tells them
  for (let second = 0; second < 60; second += 1) { await says(page, 'living-thermostat', 'measure_temperature', 20 + (second % 10) / 10); await page.waitForTimeout(1000); }
  const quiet = await long();
  console.log(JSON.stringify({ swipes: SWIPES, frame: { median: Math.round(median(frames)), most: Math.round(most(frames)), worst: Math.round(Math.max(...frames)) }, hitches: hitches.length, longest: Math.round(Math.max(0, ...hitches)), quiet: quiet.map(Math.round), heapMB: [before, after].map((size) => Number((size / 1e6).toFixed(1))) }));
  expect(median(frames)).toBeLessThanOrEqual(20);
  expect(Math.max(0, ...hitches)).toBeLessThan(250);
  expect(quiet).toEqual([]);
  expect(after / before).toBeLessThan(1.05);
  await clean();
});
