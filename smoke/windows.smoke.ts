import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { WINDOW_TAGS } from '../src/ui/app/windows';
import { tipSeen } from './touch';

// The windows that come later, with the real files of a build: what is there when the dashboard opens, what somebody sees when
// a file cannot be had, and that everything is there once the page has stood still, also when the server has nothing any more.

/**
 * What the page is made of before the first screen and with the example house on it: elements with a tree of their own, each
 * with its sheets. They say on every computer the same what opening costs. A window that is drawn before anybody asked for it
 * shows here at once; a tile or a part more of the page itself is no reason to be alarmed.
 */
const MOST = { first: 30, dashboard: 290 };

async function open(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'nl-NL', timezoneId: 'Europe/Amsterdam' });
  await tipSeen(context);
  const page = await context.newPage();
  const violations: string[] = [];
  page.on('console', (message) => { if (message.text().includes('Content Security Policy')) violations.push(message.text()); });
  await page.goto('/');
  const enter = async (): Promise<void> => {
    await page.getByRole('button', { name: /voorbeeldhuis/i }).first().click();
    await expect(page.locator('mh-dashboard mh-light-tile').first()).toBeVisible();
  };
  return { context, page, enter, violations };
}
/** How many elements have a tree of their own, through every one of them. */
const trees = (page: Page): Promise<number> => page.evaluate(() => {
  const count = (root: ParentNode): number => [...root.querySelectorAll('*')].reduce((sum, element) => sum + (element.shadowRoot ? 1 + count(element.shadowRoot) : 0), 0);
  return count(document);
});
const made = (page: Page): Promise<string[]> => page.evaluate((tags) => tags.filter((tag) => customElements.get(tag) !== undefined), WINDOW_TAGS as string[]);
const names = (page: Page): Promise<string[]> => page.evaluate(() => document.querySelector('meta[name="window-scripts"]')!.getAttribute('content')!.split(' '));
const button = (page: Page, name: string) => page.locator('mh-rail').getByRole('button', { name, exact: true });
const sheet = (page: Page, window: string) => page.locator(`${window} mh-sheet[open]`);
const notice = (page: Page) => page.locator('mh-snackbar[open]');

test('the dashboard opens without any window, and with no more on the page than it shows', async ({ browser }) => {
  const { context, page, enter, violations } = await open(browser);
  const asked: string[] = [];
  page.on('request', (request) => { if (request.url().endsWith('.js')) asked.push(request.url()); });
  const first = await trees(page);
  await enter();
  const dashboard = await trees(page);
  console.log(JSON.stringify({ trees: { first, dashboard } }));
  expect(first).toBeLessThanOrEqual(MOST.first);
  expect(dashboard).toBeLessThanOrEqual(MOST.dashboard);
  expect(await made(page)).toEqual([]);
  // only what the page fetches for itself, as a chart does: no file of a window
  const windows = await page.evaluate(() => performance.getEntriesByType('resource').filter(({ name }) => /-(?:panel|dialog)-[\w-]+\.js/.test(name)).length);
  expect(windows).toBe(0);
  expect(violations).toEqual([]);
  await context.close();
});

// a server that gives the page itself for a file it does not have, as `npm start` does, answers as good as nothing
for (const [how, answer] of [['does not answer', null], ['gives the page itself for it', '<!doctype html><title>x</title>']] as const) test(`a window whose file cannot be had, as the server ${how}, says what to do, and comes with the next tap`, async ({ browser }) => {
  const { context, page, enter } = await open(browser);
  await enter();
  let up = false;
  await page.route(/\/assets\/settings-panel-/, (route) => (up ? route.continue() : answer === null ? route.abort() : route.fulfill({ contentType: 'text/html', body: answer })));
  await button(page, 'Instellingen').click();
  await expect(notice(page)).toContainText('Dit venster kon niet worden geladen.');
  await expect(sheet(page, 'mh-settings-panel')).toHaveCount(0);
  await expect(button(page, 'Instellingen')).toBeFocused();
  up = true;
  await button(page, 'Instellingen').click();
  await expect(sheet(page, 'mh-settings-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet(page, 'mh-settings-panel')).toHaveCount(0);
  await expect(button(page, 'Instellingen')).toBeFocused();
  await context.close();
});

test('who waits for a file is told so, can go on, and has the window when it is there', async ({ browser }) => {
  const { context, page, enter } = await open(browser);
  await enter();
  let go = (): void => {};
  const held = new Promise<void>((done) => { go = done; });
  await page.route(/\/assets\/theme-panel-/, async (route) => { await held; await route.continue(); });
  await button(page, 'Thema').click();
  await expect(notice(page)).toContainText('Het venster wordt geladen…');
  // left again: nothing opens
  await page.keyboard.press('Escape');
  await expect(notice(page)).toHaveCount(0);
  await button(page, 'Thema').click();
  await expect(notice(page)).toContainText('Het venster wordt geladen…');
  go();
  await expect(sheet(page, 'mh-theme-panel')).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await context.close();
});

/** A file that comes when the test says so. */
async function heldBack(page: Page, file: string): Promise<() => void> {
  let go = (): void => {};
  const held = new Promise<void>((done) => { go = done; });
  await page.route(new RegExp(`/assets/${file}-`), async (route) => { await held; await route.continue(); });
  return go;
}
/** Gives the example house a calendar, and the lock with its buttons on the tile. */
async function arrange(page: Page): Promise<void> {
  await page.evaluate(() => {
    type Block = { type: string; section: { id: string; tiles: { id: string; kind: string }[] } };
    const { controller } = document.querySelector('mh-app') as unknown as { controller: { setEditing(on: boolean): void; getState(): { boardId: string; board: { left: Block[]; right: Block[] } }; edit(change: unknown): void } };
    controller.setEditing(true);
    const { board, boardId: dashboardId } = controller.getState();
    const sections = [...board.left, ...board.right].flatMap((block) => (block.type === 'section' ? [block.section] : []));
    for (const { id: tileId } of sections.flatMap(({ tiles }) => tiles).filter(({ kind }) => kind === 'guard')) controller.edit({ type: 'set-tile', dashboardId, tileId, patch: { size: 'wide' } });
    controller.edit({ type: 'add-tiles', dashboardId, sectionId: sections[0]!.id, tiles: [{ id: 'cal', size: 'wide', label: null, icon: null, source: 'device', spec: { kind: 'widget', id: 'cal', size: 'wide', widget: 'calendar', settings: {} } }] });
    controller.setEditing(false);
  });
  await expect(calendar(page)).toBeVisible();
}
const calendar = (page: Page) => page.getByRole('button', { name: /^Agenda openen/ });
const lock = (page: Page) => page.locator('mh-guard-tile').filter({ hasText: 'Voordeur' }).first();
/** Holds a button as long as opening a lock asks, and lets `during` happen meanwhile. */
async function hold(page: Page, target: Locator, during: () => void): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  // a press that stops the scrolling begins nothing
  await page.waitForTimeout(300);
  await target.hover();
  await page.mouse.down();
  await page.waitForTimeout(150);
  during();
  await page.waitForTimeout(1200);
  await page.mouse.up();
}

test('a window that comes late does not break off the opening of a lock in its window, and does not come over it', async ({ browser }) => {
  const { context, page, enter } = await open(browser);
  await enter();
  await arrange(page);
  const go = await heldBack(page, 'calendar-panel');
  await calendar(page).click();
  await expect(notice(page)).toContainText('Het venster wordt geladen…');
  await lock(page).locator('button').first().click();
  await expect(sheet(page, 'mh-device-panel')).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  const came = page.waitForResponse(/\/assets\/calendar-panel-/);
  await hold(page, page.locator('mh-device-panel').getByRole('button', { name: 'Voordeur ontgrendelen' }), go);
  await came;
  await expect(lock(page)).toContainText('Van slot');
  await expect(sheet(page, 'mh-device-panel')).toBeVisible();
  await expect(sheet(page, 'mh-calendar-panel')).toHaveCount(0);
  // and with the next tap it is there
  await page.keyboard.press('Escape');
  await calendar(page).click();
  await expect(sheet(page, 'mh-calendar-panel')).toBeVisible();
  await context.close();
});

test('nor on its tile: there it waits until the button is let go of', async ({ browser }) => {
  const { context, page, enter } = await open(browser);
  await enter();
  await arrange(page);
  const unlock = lock(page).getByRole('button', { name: 'Voordeur ontgrendelen' });
  await expect(unlock).toBeVisible();
  const go = await heldBack(page, 'calendar-panel');
  await calendar(page).click();
  await expect(notice(page)).toContainText('Het venster wordt geladen…');
  const came = page.waitForResponse(/\/assets\/calendar-panel-/);
  await hold(page, unlock, () => { go(); void came.then(() => expect(page.locator('mh-calendar-panel')).toHaveCount(0)); });
  await expect(lock(page)).toContainText('Van slot');
  await expect(sheet(page, 'mh-calendar-panel')).toBeVisible();
  await context.close();
});

test('once the page has stood still every window is there, without any of them having run, and opens when the server has nothing any more', async ({ browser }) => {
  test.setTimeout(120_000);
  const { context, page, enter, violations } = await open(browser);
  await enter();
  const all = await names(page);
  const fetched = (): Promise<string[]> => page.evaluate(() => performance.getEntriesByType('resource').map(({ name }) => name));
  await expect.poll(async () => { const there = await fetched(); return all.filter((name) => !there.some((url) => url.endsWith(name.slice(1)))); }, { timeout: 90_000 }).toEqual([]);
  if (await page.evaluate(() => document.createElement('link').relList.supports('modulepreload'))) expect(await made(page)).toEqual([]);
  await context.route('**/*', (route) => route.abort());
  for (const [name, window] of [['Instellingen', 'mh-settings-panel'], ['Thema', 'mh-theme-panel']] as const) {
    await button(page, name).click();
    await expect(sheet(page, window)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet(page, window)).toHaveCount(0);
  }
  await page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
  await page.locator('mh-rail').getByRole('button', { name: 'Nieuw', exact: true }).click();
  await expect(page.locator('mh-name-icon-dialog.board mh-dialog[open]')).toHaveCount(1);
  expect(violations).toEqual([]);
  await context.close();
});
