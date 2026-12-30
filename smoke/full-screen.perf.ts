import { expect, test, type Page } from '@playwright/test';
import { cornerOf, inside, openFull } from './full-tools';
import { median, settled, slowly } from './perf-tools';
import { WALL } from './plan-tools';

// A widget over the whole screen on a slow wall tablet: a processor six times slower, for the page and for the frame, which
// has a process of its own. From the tap on its dashboard until the widget says it is ready and has been painted, and the same
// after the rest screen, under which its frame was taken away.
//
// It has to be there within the aim. How long it takes says as much about the computer as about the widget, so on one that is
// busy it is judged against what the same page needs in the same minute to change its base colour, which restyles all of it: a
// widget that became slower to start takes longer than that, whatever else the computer does.

const SLOWER = 6;
const AIM_MS = 1500;
/** What the aim is in times another colour, on a computer with nothing else to do: that took 120 ms on the one it was first measured on. */
const SHARE = 12;
const PAGES = 4;
const FREEZE_AFTER_MS = 30_000;
const COLOURS = ['#3a5ba9', '#6750a4', '#a6422a'];

/** The half minute after which the rest screen takes the frame away is over at once. */
const soonAway = (page: Page): Promise<unknown> => page.addInitScript((half) => {
  const wait = window.setTimeout.bind(window);
  window.setTimeout = ((fn: () => void, ms?: number, ...rest: unknown[]) => wait(fn, ms === half ? 50 : ms, ...rest)) as typeof window.setTimeout;
}, FREEZE_AFTER_MS);

/** From what is done until the widget is ready and painted. */
const starting = (page: Page, how: 'open' | 'wake'): Promise<number> => page.evaluate(async (what) => {
  const under = (root: ParentNode, selector: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('*')].flatMap((element) => [...(element.matches(selector) ? [element] : []), ...(element.shadowRoot ? under(element.shadowRoot, selector) : [])]);
  const frame = () => new Promise((done) => { requestAnimationFrame(done); });
  const app = document.querySelector('mh-app') as unknown as { wall: { wake(): void } };
  const board = under(document, 'mh-rail').flatMap((rail) => under(rail.shadowRoot!, 'button')).find((button) => button.textContent!.includes('Nachtpaneel'));
  const start = performance.now();
  if (what === 'open') board!.click();
  else app.wall.wake();
  while ((under(document, 'mh-own-widget')[0] as unknown as { state: string } | undefined)?.state !== 'ready') {
    if (performance.now() - start > 20_000) throw new Error('it never became ready');
    await frame();
  }
  await frame();
  return performance.now() - start;
}, how);

/** From the choice of another base colour until the page has been painted in it. */
const recolouring = (page: Page, seed: string): Promise<number> => page.evaluate(async (colour) => {
  const { controller } = document.querySelector('mh-app') as unknown as { controller: { setDeviceLook(change: unknown): boolean } };
  const start = performance.now();
  controller.setDeviceLook({ seed: colour, followStyle: false });
  await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
  return performance.now() - start;
}, seed);

test('a widget over the whole screen starts soon on a slow tablet, and as soon after the rest screen', async ({ browser }) => {
  test.setTimeout(300_000);
  const [opened, woken, colours]: number[][] = [[], [], []];
  for (let round = 0; round < PAGES; round += 1) {
    const { page, clean } = await openFull(browser, WALL, { widget: 'night', wall: { on: true }, before: soonAway });
    // the rest screen goes back to the dashboard it began with, so that is this one
    await cornerOf(page).click();
    await page.locator('mh-dashboard mh-corner-button .item').filter({ hasText: 'Overzicht' }).click();
    await expect(page.locator('mh-dashboard mh-rail')).toBeVisible();
    await settled(page);
    const frames = await slowly(page, SLOWER);
    for (const seed of COLOURS) colours!.push(await recolouring(page, seed));
    opened!.push(await starting(page, 'open'));
    await inside(page);
    await expect(cornerOf(page)).toBeVisible();
    await page.evaluate(() => { (document.querySelector('mh-app') as unknown as { wall: { restNow(): void } }).wall.restNow(); });
    await expect(page.locator('mh-dashboard mh-own-widget iframe')).toHaveCount(0);
    woken!.push(await starting(page, 'wake'));
    await inside(page);
    // or it was measured on a fast one
    expect(frames()).toBe(2);
    await clean();
  }
  const told = (values: number[]) => ({ medianMs: Math.round(median(values)), fastestMs: Math.round(Math.min(...values)), slowestMs: Math.round(Math.max(...values)) });
  console.log(JSON.stringify({ aimMs: AIM_MS, opened: told(opened!), woken: told(woken!), colour: told(colours!) }));
  for (const [name, times] of [['opened', opened!], ['after the rest screen', woken!]] as const) expect(Math.min(median(times) / AIM_MS, median(times) / median(colours!) / SHARE), name).toBeLessThanOrEqual(1);
});
