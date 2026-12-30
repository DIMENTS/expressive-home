import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { tipSeen } from './touch';

// The lawnmower, oven, hob, fridge-freezer, cooker hood and dehumidifier of the example house, and its calendar: narrow and
// wide on a laptop, a tablet and a phone, light, dark and compact; switching on what gets hot asks first; the calendar's window.

const BASE: BrowserContextOptions = { locale: 'nl-NL', timezoneId: 'Europe/Amsterdam', baseURL: 'http://localhost:5276/' };
const LAPTOP: BrowserContextOptions = { ...BASE, viewport: { width: 1280, height: 900 } };
const TABLET: BrowserContextOptions = { ...BASE, viewport: { width: 1024, height: 768 }, hasTouch: true };
const PHONE: BrowserContextOptions = { ...BASE, viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const KINDS = [['mower', 'garden-mower'], ['cooking', 'kitchen-oven'], ['fridge', 'kitchen-fridge'], ['humidity', 'bathroom-dry'], ['fan', 'kitchen-hood']] as const;
const TAGS = [...KINDS.map(([kind]) => `mh-${kind}-tile`), 'mh-widget-tile'];

async function open(browser: Browser, options: BrowserContextOptions, theme: { mode?: 'light' | 'dark'; density?: 'comfortable' | 'compact' } = {}) {
  const context = await browser.newContext(options);
  await tipSeen(context);
  const page = await context.newPage();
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

/** A section on top with each of them wide, and a calendar with the days ahead. */
async function place(page: Page): Promise<void> {
  await page.evaluate((kinds) => {
    const { controller } = document.querySelector('mh-app') as unknown as { controller: { getState(): { boardId: string }; edit(change: unknown): void; setEditing(on: boolean): void } };
    const { boardId } = controller.getState();
    controller.setEditing(true);
    controller.edit({ type: 'add-section', dashboardId: boardId, index: 0, section: { id: 'own:keuken', kind: 'own', column: 'left', name: 'Keuken en tuin', icon: null, tiles: [], hero: null } });
    const tiles = kinds.map(([kind, deviceId]) => ({ id: `wide-${kind}`, spec: { kind, id: `wide-${kind}`, deviceId, size: 'wide' }, size: 'wide', label: null, icon: null, source: 'device' }));
    const calendar = { id: 'wide-calendar', spec: { kind: 'widget', id: 'wide-calendar', size: 'wide', widget: 'calendar', settings: { days: true, location: true } }, size: 'wide', label: null, icon: null, source: 'device' };
    controller.edit({ type: 'add-tiles', dashboardId: boardId, sectionId: 'own:keuken', tiles: [...tiles, calendar] });
    controller.setEditing(false);
  }, KINDS);
  await expect(page.locator('mh-section:has-text("Keuken en tuin") mh-mower-tile').first()).toBeVisible();
}

/** Nothing of the row of buttons or of the calendar is cut off sideways, and the page does not scroll sideways. */
async function fits(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => page.evaluate((tags) => {
    const found: Element[] = [];
    const walk = (root: Element | ShadowRoot): void => { for (const child of root.querySelectorAll('*')) { if (tags.includes(child.tagName.toLowerCase())) found.push(child); if (child.shadowRoot) walk(child.shadowRoot); } };
    walk(document.body);
    const parts = (tile: Element) => [...(tile.shadowRoot?.querySelectorAll('.controls, .controls .line, .calendar li.event') ?? [])];
    // the number of a stepper in a row must have room between its buttons
    const values = (tile: Element) => [...(tile.shadowRoot?.querySelectorAll('mh-stepper') ?? [])].flatMap((stepper) => [...(stepper.shadowRoot?.querySelectorAll('.value') ?? [])]);
    return found.flatMap((tile) => [...parts(tile), ...values(tile)].filter((part) => part.scrollWidth > part.clientWidth + 1).map((part) => `${tile.tagName} ${part.className} ${part.scrollWidth}/${part.clientWidth}`));
  }, TAGS)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test('on a laptop: each wide with its buttons; the fridge is in Huishouden, not in Beveiliging; switching the oven on asks first', async ({ browser }) => {
  const { page, clean } = await open(browser, LAPTOP);
  await expect(page.locator('mh-section').filter({ hasText: 'Huishouden' }).locator('mh-fridge-tile')).toHaveCount(1);
  await expect(page.locator('mh-section').filter({ hasText: 'Beveiliging' }).locator('mh-fridge-tile, mh-generic-tile').filter({ hasText: 'Koelkast' })).toHaveCount(0);
  await place(page);
  // a fridge-freezer is aimed in its window: two steppers do not fit a tile
  for (const [kind] of KINDS) await expect(page.locator(`mh-section:has-text("Keuken en tuin") mh-${kind}-tile .controls`)).toHaveCount(kind === 'fridge' ? 0 : 1);
  await fits(page);
  const oven = page.locator('mh-section:has-text("Keuken en tuin") mh-cooking-tile');
  await oven.locator('mh-hold-button').click();
  await expect(page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: 'Oven aanzetten?' })).toBeVisible();
  await clean();
});

test('the oven goes on after the question and off with one tap; the mower starts after the question, and pauses and goes home with one tap', async ({ browser }) => {
  const { page, clean } = await open(browser, LAPTOP);
  await place(page);
  const oven = page.locator('mh-section:has-text("Keuken en tuin") mh-cooking-tile');
  await oven.locator('mh-hold-button').click();
  await expect(page.getByRole('alertdialog', { name: 'Oven aanzetten?' })).toBeVisible();
  // a question about something dangerous takes no answer the moment it comes, which would be the second tap of a double one
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Aanzetten', exact: true }).last().click();
  await expect(oven.locator('.state')).toHaveText(/^(Aan|Opwarmen)/);
  // on: its temperature and its off button side by side, the number between the steps
  await fits(page);
  await oven.getByRole('button', { name: 'Oven uitzetten' }).click();
  await expect(oven.locator('.state')).toHaveText('Uit');
  const mower = page.locator('mh-section:has-text("Keuken en tuin") mh-mower-tile');
  await mower.locator('mh-hold-button').click();
  await expect(page.getByRole('alertdialog', { name: 'Grasmaaier starten?' })).toBeVisible();
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Starten', exact: true }).last().click();
  await expect(mower.locator('.state')).toHaveText(/^Maait/);
  await mower.getByRole('button', { name: 'Grasmaaier pauzeren' }).click();
  await expect(mower.locator('.state')).toHaveText(/^Gepauzeerd/);
  await mower.getByRole('button', { name: 'Grasmaaier naar huis' }).click();
  await expect(mower.locator('.state')).toHaveText(/^In het laadstation/);
  await clean();
});

test('the calendar: today and the days ahead, and its window with seven days', async ({ browser }) => {
  const { page, clean } = await open(browser, LAPTOP);
  await place(page);
  const widget = page.locator('mh-section:has-text("Keuken en tuin") mh-widget-tile').filter({ has: page.locator('.calendar') });
  await expect(widget.locator('.day').first()).toHaveText('Vandaag');
  await expect(widget.getByText('Tandarts')).toBeVisible();
  await widget.getByRole('button', { name: /Agenda openen/ }).click();
  const panel = page.locator('mh-calendar-panel');
  await expect(panel.locator('.day')).toHaveCount(7);
  // from and until stand in their own column, beside the title
  expect(await panel.evaluate((element) => [...element.shadowRoot!.querySelectorAll('li.event .time')].filter((time) => time.scrollWidth > time.clientWidth + 1).map((time) => time.textContent))).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(panel.locator('mh-sheet[open]')).toHaveCount(0);
  await clean();
});

test('on a phone the times of the calendar are as large as on a laptop, beside the dot and the title, not over them', async ({ browser }) => {
  const measure = async (options: BrowserContextOptions) => {
    const { page, clean } = await open(browser, options);
    await place(page);
    const widget = page.locator('mh-section:has-text("Keuken en tuin") mh-widget-tile').filter({ has: page.locator('.calendar') });
    await expect(widget.getByText('Tandarts')).toBeVisible();
    const rows = await widget.evaluate((tile) => [...tile.shadowRoot!.querySelectorAll('li.event')].map((row) => {
      // the text itself, which can stand out of its box
      const text = (selector: string) => { const range = document.createRange(); range.selectNodeContents(row.querySelector(selector)!); return range.getBoundingClientRect(); };
      const [time, dot, title] = [text('.time'), row.querySelector('.dot')!.getBoundingClientRect(), text('.title')];
      return { size: getComputedStyle(row.querySelector('.time')!).fontSize, apart: time.right <= dot.left + 0.5 && dot.right <= title.left + 0.5 };
    }));
    await clean();
    return rows;
  };
  const laptop = await measure(LAPTOP);
  const phone = await measure(PHONE);
  expect(phone.length).toBeGreaterThan(0);
  expect(phone).toEqual(phone.map(() => ({ size: laptop[0]!.size, apart: true })));
});

test('on a tablet and on a phone everything fits', async ({ browser }) => {
  for (const options of [TABLET, PHONE]) {
    const { page, clean } = await open(browser, options);
    await place(page);
    await fits(page);
    await clean();
  }
});

test('dark and compact: nothing cut off', async ({ browser }) => {
  const { page, clean } = await open(browser, LAPTOP, { mode: 'dark', density: 'compact' });
  await place(page);
  await fits(page);
  await clean();
});
