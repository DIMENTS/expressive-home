import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { tipSeen } from './touch';

// The weather and the energy with the example hub: both widgets in every size, on a laptop, a tablet and a phone, light,
// dark and compact, and the weather on the rest screen.

const BASE: BrowserContextOptions = { locale: 'nl-NL', timezoneId: 'Europe/Amsterdam', baseURL: 'http://localhost:5276/' };
const LAPTOP: BrowserContextOptions = { ...BASE, viewport: { width: 1280, height: 900 } };
const TABLET: BrowserContextOptions = { ...BASE, viewport: { width: 1024, height: 768 }, hasTouch: true };
const PHONE: BrowserContextOptions = { ...BASE, viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const SMALL_PHONE: BrowserContextOptions = { ...BASE, viewport: { width: 320, height: 640 }, screen: { width: 320, height: 640 }, hasTouch: true, isMobile: true };
/**
 * The example hub makes up its weather and energy around the clock, so every run has the same moment: a Monday evening.
 * The week has only begun, so its use still has a decimal ("5,2"), the widest number a narrow tile shows in that week.
 */
const MONDAY_EVENING = new Date('2026-12-07T21:30:00+01:00');

async function open(browser: Browser, options: BrowserContextOptions, theme: { mode?: 'light' | 'dark'; density?: 'comfortable' | 'compact' } = {}) {
  const context = await browser.newContext(options);
  await tipSeen(context);
  const page = await context.newPage();
  await page.clock.setSystemTime(MONDAY_EVENING);
  const problems: string[] = [];
  const outside: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') problems.push(`console: ${message.text()}`); });
  page.on('pageerror', (error) => problems.push(`error: ${error.message}`));
  page.on('request', (request) => { if (!request.url().startsWith('http://localhost:5276/') && !request.url().startsWith('data:')) outside.push(request.url()); });
  await page.addInitScript((stored) => {
    (window as unknown as { violations: string[] }).violations = [];
    document.addEventListener('securitypolicyviolation', (event) => (window as unknown as { violations: string[] }).violations.push(`${event.violatedDirective} ${event.blockedURI}`));
    if (stored) localStorage.setItem('dashboard.config', stored);
  }, theme.mode || theme.density ? JSON.stringify({ version: 3, connection: { homeyId: null, localAddress: null, apiKey: null }, theme: { seed: '#3b6939', mode: theme.mode ?? 'light', density: theme.density ?? 'comfortable' }, sectionSeeds: {}, language: 'nl', layouts: {}, startBoard: null }) : null);
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeeldhuis/i }).click();
  await page.locator('mh-dashboard').waitFor();
  const clean = async () => {
    expect(problems).toEqual([]);
    expect(outside).toEqual([]);
    expect(await page.evaluate(() => (window as unknown as { violations: string[] }).violations)).toEqual([]);
    await context.close();
  };
  return { page, clean };
}

/** A section on top with the weather and the energy in their sizes. */
async function place(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { controller } = document.querySelector('mh-app') as unknown as { controller: { getState(): { boardId: string }; edit(change: unknown): void; setEditing(on: boolean): void } };
    const { boardId } = controller.getState();
    const tile = (id: string, widget: string, size: 'single' | 'wide', settings: Record<string, unknown>) => ({ id, spec: { kind: 'widget', id, size, widget, settings }, size, label: null, icon: null, source: 'device' });
    controller.setEditing(true);
    controller.edit({ type: 'add-section', dashboardId: boardId, index: 0, section: { id: 'own:buiten', kind: 'own', column: 'left', name: 'Weer en energie', icon: null, tiles: [], hero: null } });
    controller.edit({ type: 'add-tiles', dashboardId: boardId, sectionId: 'own:buiten', tiles: [
      tile('w-wide', 'weather', 'wide', { days: true }), tile('w-one', 'weather', 'single', {}), tile('e-week', 'energy', 'single', { period: 'week' }),
      tile('e-wide', 'energy', 'wide', { devices: true }),
    ] });
    controller.setEditing(false);
  });
  await expect(page.locator('mh-widget-tile .weather .temp').first()).toHaveText(/°$/);
}

/** Nothing of a widget is cut off sideways, and the page does not scroll sideways. */
async function fits(page: Page): Promise<void> {
  const over = await page.evaluate(() => [...document.querySelectorAll('mh-app')].flatMap((app) => {
    const tiles: Element[] = [];
    const walk = (root: Element | ShadowRoot): void => { for (const child of root.querySelectorAll('*')) { if (child.tagName === 'MH-WIDGET-TILE') tiles.push(child); if (child.shadowRoot) walk(child.shadowRoot); } };
    walk(app.shadowRoot ?? app);
    return tiles.flatMap((tile) => [...(tile.shadowRoot?.querySelectorAll('.face') ?? [])].filter((face) => face.scrollWidth > face.clientWidth + 1).map((face) => `${tile.getAttribute('data-id') ?? '?'} ${face.className}`));
  }));
  expect(over).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test('on a laptop: the weather with hours and days, the energy with bars and devices, one row higher where asked', async ({ browser }) => {
  const { page, clean } = await open(browser, LAPTOP);
  await place(page);
  const wide = page.locator('mh-widget-tile').filter({ has: page.locator('.weather .days') });
  await expect(wide.locator('.hours li')).toHaveCount(4);
  await expect(wide.locator('.days li')).toHaveCount(5);
  const tall = await wide.boundingBox();
  const narrow = await page.locator('mh-widget-tile').filter({ has: page.locator('.weather') }).filter({ hasNot: page.locator('.hours') }).boundingBox();
  expect(tall!.height).toBeGreaterThan(narrow!.height * 1.8);
  const energy = page.locator('mh-widget-tile').filter({ has: page.locator('.energy .devices') });
  await expect(energy.locator('svg rect.use').first()).toBeAttached();
  expect(await energy.locator('.devices li').count()).toBeGreaterThanOrEqual(3);
  await expect(page.locator('mh-widget-tile .energy .used').filter({ hasText: /^deze week$/ })).toHaveCount(1);
  await fits(page);
  await clean();
});

/** A house with a smart meter: the hub also knows the grid in and out. The example hub does not, so its numbers are given here. */
async function meter(page: Page, totals: Record<string, number>): Promise<void> {
  await page.evaluate(async (given) => {
    type Tile = HTMLElement & { read: { value: { totals: Record<string, number> } | null } | null; requestUpdate(): void; updateComplete: Promise<boolean> };
    const tiles: Tile[] = [];
    const walk = (root: ParentNode): void => { for (const child of root.querySelectorAll('*')) { if (child.tagName === 'MH-WIDGET-TILE') tiles.push(child as Tile); if (child.shadowRoot) walk(child.shadowRoot); } };
    walk(document.querySelector('mh-app')!.shadowRoot ?? document);
    const energy = tiles.filter((tile) => tile.shadowRoot?.querySelector('.energy') && tile.read?.value);
    for (const tile of energy) { Object.assign(tile.read!.value!.totals, given); tile.requestUpdate(); }
    await Promise.all(energy.map((tile) => tile.updateComplete));
  }, totals);
}

test('a house with a smart meter: a wide energy keeps its bars, with the grid on a line of its own and the number whole', async ({ browser }) => {
  for (const options of [LAPTOP, TABLET, PHONE]) {
    const { page, clean } = await open(browser, options);
    await place(page);
    const wide = page.locator('mh-widget-tile').filter({ has: page.locator('.energy .devices') });
    const room = () => wide.evaluate((tile) => {
      const root = tile.shadowRoot!;
      const face = root.querySelector('.face')!;
      const cut = (selector: string) => [...root.querySelectorAll(selector)].filter((node) => node.scrollWidth > node.clientWidth).length;
      return { face: face.clientWidth, over: face.scrollWidth - face.clientWidth, chart: root.querySelector('.top svg')!.getBoundingClientRect().width,
        number: cut('.top .now > *'), lines: cut('.top .used, .top .extra') };
    });
    await meter(page, { consumed: 1234.5, generated: 1234.5, imported: 890.2, exported: 456.7 });
    await expect(wide.locator('.main .extra')).toHaveText([/^zon 1\.235 · accu /, 'net 890 · terug 457']);
    // the bars keep a good part of the row, and at these numbers nothing is cut
    const usual = await room();
    expect(usual.chart).toBeGreaterThan(usual.face * 0.3);
    expect([usual.over, usual.number, usual.lines]).toEqual([0, 0, 0]);
    // a line too long for its share ends in an ellipsis instead of pushing the bars away; the number stays whole
    await meter(page, { generated: 1234567.8, imported: 1234567.8, exported: 1234567.8 });
    await expect(wide.locator('.main .extra')).toHaveText([/^zon 1\.234\.568 · accu /, 'net 1.234.568 · terug 1.234.568']);
    const long = await room();
    expect(long.chart).toBeGreaterThan(long.face * 0.3);
    expect([long.over, long.number]).toEqual([0, 0]);
    if (options === LAPTOP) expect(long.lines).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await clean();
  }
});

test('without the grid, as in the camper, a wide energy keeps its lines whole, also on a small phone', async ({ browser }) => {
  const { page, clean } = await open(browser, SMALL_PHONE);
  await page.evaluate(() => {
    const { controller } = document.querySelector('mh-app') as unknown as { controller: { getState(): { boardId: string }; edit(change: unknown): void; setEditing(on: boolean): void } };
    const { boardId } = controller.getState();
    const tile = (period: string) => ({ id: `e-${period}`, spec: { kind: 'widget', id: `e-${period}`, size: 'wide', widget: 'energy', settings: { period } }, size: 'wide', label: null, icon: null, source: 'device' });
    controller.setEditing(true);
    controller.edit({ type: 'add-section', dashboardId: boardId, index: 0, section: { id: 'own:energie', kind: 'own', column: 'left', name: 'Energie', icon: null, tiles: [], hero: null } });
    controller.edit({ type: 'add-tiles', dashboardId: boardId, sectionId: 'own:energie', tiles: [tile('day'), tile('week'), tile('month')] });
    controller.setEditing(false);
  });
  const wide = page.locator('mh-widget-tile').filter({ has: page.locator('.energy .top svg') });
  await expect(wide).toHaveCount(3);
  await meter(page, { consumed: 345.6, generated: 456.7, batteryCharged: 12.3, batteryDischarged: 8.9 });
  await expect(wide.locator('.main .used')).toHaveText(['verbruikt vandaag', 'verbruikt deze week', 'verbruikt deze maand']);
  const cut = await wide.evaluateAll((tiles) => tiles.flatMap((tile) => [...tile.shadowRoot!.querySelectorAll('.top .used, .top .extra')]
    .filter((node) => node.scrollWidth > node.clientWidth).map((node) => node.textContent)));
  expect(cut).toEqual([]);
  await clean();
});

test('on a tablet and on a phone everything fits; on a phone a widget with a second row has the whole width', async ({ browser }) => {
  for (const options of [TABLET, PHONE]) {
    const { page, clean } = await open(browser, options);
    await place(page);
    await fits(page);
    if (options === PHONE) {
      const wide = page.locator('mh-widget-tile').filter({ has: page.locator('.weather .days') });
      const box = await wide.boundingBox();
      expect(box!.width).toBeGreaterThan(300);
    }
    await clean();
  }
});

test('dark and compact: each widget one line, nothing cut off', async ({ browser }) => {
  const { page, clean } = await open(browser, LAPTOP, { mode: 'dark', density: 'compact' });
  await place(page);
  await expect(page.locator('mh-widget-tile .weather.line')).toHaveCount(2);
  await expect(page.locator('mh-widget-tile .energy.line')).toHaveCount(2);
  await fits(page);
  await clean();
});

test('the rest screen shows the weather under the date', async ({ browser }) => {
  const { page, clean } = await open(browser, LAPTOP);
  await page.evaluate(() => (document.querySelector('mh-app') as unknown as { wall: { preview(look: string): void } }).wall.preview('day'));
  await expect(page.locator('mh-rest-screen .weather')).toHaveText(/° · |·/);
  await clean();
});
