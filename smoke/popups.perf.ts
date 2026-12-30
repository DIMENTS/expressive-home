import { expect, test, type Page } from '@playwright/test';
import { median, settled } from './perf-tools';

// Pop-ups on a fast and on a slow device: Chromium as it is, and with a six times slower processor. From the tap until a
// pop-up with every lamp of the example house in it has been painted, for the first time on a page and for the second.
// And one that is closed costs nothing: there is no tile of it anywhere.
//
// How many milliseconds it takes says as much about the computer as about the pop-up, so they are printed, with the aims
// beside them, and judged against what the same page needs a moment later to change its base colour. The dashboard could
// always do that, and it restyles the whole page, as an opening does. On a computer twice as slow both take twice as
// long; a pop-up that became slower takes longer than the colour.

const AIMS = [{ name: 'normal', slower: 1, aimMs: 150 }, { name: 'slow', slower: 6, aimMs: 400 }];
// an opening is measured once a page, and one of them alone can be half or twice the usual
const PAGES = 9;
const COLOURS = ['#3a5ba9', '#6750a4', '#a6422a'];

/** The example house with a dashboard outside the bar, whose one section has every lamp, and a tile on the page that opens it. */
async function house(page: Page): Promise<number> {
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeeldhuis/ }).click();
  await expect(page.locator('mh-dashboard')).toBeVisible();
  const lamps = await page.evaluate(() => {
    const { controller, store } = document.querySelector('mh-app') as unknown as { controller: { edit(change: unknown): void }; store: { getDevices(): { id: string; deviceClass: string }[] } };
    const ids = store.getDevices().filter((device) => device.deviceClass === 'light').map((device) => device.id);
    const tile = (id: string, deviceId: string, more = {}) => ({ id, spec: { kind: 'light', id, size: 'wide', deviceId }, size: 'wide', label: null, icon: null, source: 'device', ...more });
    const section = (id: string, name: string, tiles: unknown[]) => ({ id: `own:${id}`, kind: 'own', column: 'left', name, icon: null, tiles, hero: null });
    controller.edit({ type: 'add-dashboard', dashboard: { id: 'd-lamps', name: 'Beneden', icon: 'home', inBar: false, sections: [section('lamps', 'Lampen', ids.map((id, at) => tile(`p-${at}`, id)))] } });
    controller.edit({ type: 'add-section', dashboardId: 'overview', index: 0, section: section('start', 'Begin', [tile('to-lamps', ids[0]!, { tap: { do: 'popup', boardId: 'd-lamps', sectionId: 'own:lamps' } })]) });
    return ids.length;
  });
  await expect(page.locator('mh-dashboard [data-tile-id="to-lamps"]')).toBeVisible();
  await settled(page);
  return lamps;
}

/** How many tiles there are: on the page, and in the screen of the pop-ups. */
const tiles = (page: Page) => page.evaluate(() => {
  const under = (root: ParentNode): Element[] => [...root.querySelectorAll('*')].flatMap((element) => [element, ...(element.shadowRoot ? under(element.shadowRoot) : [])]);
  const isTile = (element: Element): boolean => /^mh-.*-tile$/.test(element.localName);
  return { all: under(document).filter(isTile).length, over: under(document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-popup-screen')!.shadowRoot!).filter(isTile).length };
});

/** From the tap until it has been painted with all that is in it. */
const opening = (page: Page, count: number): Promise<number> => page.evaluate(async (wanted) => {
  const under = (root: ParentNode, selector: string): Element | null => {
    const here = root.querySelector(selector);
    if (here) return here;
    for (const element of root.querySelectorAll('*')) {
      const found = element.shadowRoot && under(element.shadowRoot, selector);
      if (found) return found;
    }
    return null;
  };
  const frame = () => new Promise((done) => { requestAnimationFrame(done); });
  const target = under(under(document, '[data-tile-id="to-lamps"]')!.shadowRoot!, '.name')!;
  const screen = under(document, 'mh-popup-screen')!;
  const start = performance.now();
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }));
  const drawn = () => [...(screen.shadowRoot!.querySelector('mh-popup[open] mh-section')?.shadowRoot?.querySelectorAll('[data-tile-id]') ?? [])].filter((tile) => tile.shadowRoot?.textContent?.trim()).length;
  while (drawn() < wanted) {
    if (performance.now() - start > 20_000) throw new Error(`only ${drawn()} of ${wanted} tiles came`);
    await frame();
  }
  // it was found at the beginning of a frame, which paints it; the next one begins after that
  await frame();
  return performance.now() - start;
}, count);

/** From the choice of another base colour until the page has been painted in it. */
const recolouring = (page: Page, seed: string): Promise<number> => page.evaluate(async (colour) => {
  const { controller } = document.querySelector('mh-app') as unknown as { controller: { setDeviceLook(change: unknown): boolean } };
  const start = performance.now();
  controller.setDeviceLook({ seed: colour, followStyle: false });
  await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
  return performance.now() - start;
}, seed);

test('a pop-up opens in no more time than another colour takes, also on a slow device, and one that is closed has no tiles', async ({ browser }) => {
  test.setTimeout(600_000);
  const result: Record<string, unknown> = {};
  const shares: Record<string, number> = {};
  for (const { name, slower, aimMs } of AIMS) {
    const first: number[] = [];
    const second: number[] = [];
    const colours: number[] = [];
    for (let round = 0; round < PAGES; round += 1) {
      const context = await browser.newContext();
      const page = await context.newPage();
      const lamps = await house(page);
      const before = await tiles(page);
      expect(before.over).toBe(0);
      const cdp = await context.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: slower });
      for (const times of [first, second]) {
        times.push(await opening(page, lamps));
        expect(await tiles(page)).toEqual({ all: before.all + lamps, over: lamps });
        await page.keyboard.press('Escape');
        await expect(page.locator('mh-popup[open]')).toHaveCount(0);
        await expect.poll(() => tiles(page)).toEqual(before);
      }
      for (const seed of COLOURS) colours.push(await recolouring(page, seed));
      await context.close();
    }
    const told = (values: number[]) => ({ medianMs: Math.round(median(values)), fastestMs: Math.round(Math.min(...values)), slowestMs: Math.round(Math.max(...values)) });
    result[name] = { aimMs, first: told(first), second: told(second), colour: told(colours) };
    shares[`${name}, first time`] = median(first) / median(colours);
    shares[`${name}, second time`] = median(second) / median(colours);
  }
  console.log(JSON.stringify({ ...result, shares: Object.fromEntries(Object.entries(shares).map(([which, share]) => [which, Number(share.toFixed(2))])) }));
  for (const [which, share] of Object.entries(shares)) expect(share, `${which}: as a share of another colour`).toBeLessThanOrEqual(1);
});
