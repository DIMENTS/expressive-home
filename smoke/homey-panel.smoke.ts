import { expect, test, type Browser, type Page } from '@playwright/test';
import { CONTROL_PORT } from '../playwright.homey.config';
import type { LayoutEdit } from '../src/layout/edit';

// A small panel on the wall with the app on the hub: pairing on its small screen, and a laptop that arranges it meanwhile.

const SHOTS = process.env['PANEL_SHOTS'];
const shot = async (page: Page, name: string) => { if (SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };
async function hand<T = unknown>(action: string, body: unknown = {}): Promise<T> {
  return (await (await fetch(`http://127.0.0.1:${CONTROL_PORT}/${action}`, { method: 'POST', body: JSON.stringify(body) })).json()) as T;
}
const PANEL = { viewport: { width: 480, height: 480 }, screen: { width: 480, height: 480 }, hasTouch: true, isMobile: true };
async function device(browser: Browser, options: object) {
  const context = await browser.newContext({ locale: 'nl-NL', timezoneId: 'Europe/Amsterdam', ...options });
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  page.on('pageerror', (error) => problems.push(error.message));
  await page.goto('/');
  return { page, context, problems };
}
type App = HTMLElement & { controller: { edit(edit: LayoutEdit): boolean; getState(): { boardId: string; layout: { dashboards: { id: string; arrangement?: { kind: string }; sections: { id: string; tiles: { id: string }[] }[] | null }[] } } } };
const edit = (page: Page, change: LayoutEdit) => page.evaluate((one) => (document.querySelector('mh-app') as unknown as App).controller.edit(one), change);

test.beforeEach(async () => {
  await hand('refuse', { on: false });
  await hand('reset');
  for (const { name } of await hand<{ name: string }[]>('devices')) await hand('remove', { name });
  await hand('stop');
  await hand('start');
});

test('it is paired on its small screen, asks which panel it is, and follows the laptop that arranges it', async ({ browser }) => {
  const laptop = await device(browser, { viewport: { width: 1440, height: 900 } });
  const pair = async (page: Page, role: string, name: string) => {
    const { code } = await hand<{ code: string }>('code', { role });
    await page.getByRole('textbox', { name: 'Naam van dit apparaat' }).fill(name);
    await page.getByRole('textbox', { name: 'Code' }).fill(code);
    await page.getByRole('button', { name: 'Koppelen' }).click();
  };
  await pair(laptop.page, 'edit', 'Laptop');
  await expect(laptop.page.getByText('Lokaal verbonden')).toBeVisible();
  const ids = await laptop.page.evaluate(() => { const { store } = document.querySelector('mh-app') as unknown as { store: { getDevices(): { id: string; capabilities: Record<string, { baseId: string }> }[] } }; return store.getDevices().filter(({ capabilities }) => 'onoff' in capabilities).map(({ id }) => id).slice(0, 7); });
  expect(ids.length).toBeGreaterThan(3);
  const tile = (id: string, at: number) => ({ id: `t-p${at}`, spec: { kind: 'switch', id: `t-p${at}`, size: 'single', deviceId: id, capabilityId: 'onoff' }, size: 'single', label: null, icon: null, source: 'device' }) as never;
  expect(await edit(laptop.page, { type: 'add-dashboard', dashboard: { id: 'd-panel', name: 'Paneel gang', icon: null, arrangement: { kind: 'pages' }, sections: [{ id: 'own:p1', kind: 'own', column: 'left', name: 'Gang', icon: null, hero: null, tiles: ids.slice(0, 2).map(tile) }, { id: 'own:p2', kind: 'own', column: 'left', name: 'Boven', icon: null, hero: null, tiles: [] }] } })).toBe(true);

  const panel = await device(browser, PANEL);
  await expect(panel.page.getByRole('heading', { name: 'Koppel dit apparaat' })).toBeVisible();
  // nothing sticks out sideways, and what has to be filled in can be reached
  expect(await panel.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await shot(panel.page, 'koppelen');
  await panel.page.getByRole('textbox', { name: 'Code' }).scrollIntoViewIfNeeded();
  await shot(panel.page, 'koppelen-code');
  await pair(panel.page, 'use', 'Paneel');
  await expect(panel.page.getByRole('dialog', { name: 'Welk paneel is dit?' })).toBeVisible();
  await panel.page.getByRole('button', { name: 'Paneel gang' }).last().click();
  const screen = panel.page.locator('mh-pages-screen');
  await expect(screen.locator('mh-switch-tile, mh-light-tile, mh-generic-tile')).toHaveCount(2);

  // the laptop goes on while the panel is in use on its second page
  await screen.getByRole('button', { name: 'Volgende pagina' }).focus();
  await panel.page.keyboard.press('Enter');
  await expect(screen.getByRole('main', { name: /Boven/ })).toBeVisible();
  expect(await edit(laptop.page, { type: 'add-tiles', dashboardId: 'd-panel', sectionId: 'own:p2', tiles: [tile(ids[2]!, 7)] })).toBe(true);
  await expect(screen.locator('mh-page').first().locator('[data-tile-id="t-p7"]')).toHaveCount(1);
  // two laptops at the very same moment: as for any dashboard the first counts, everywhere, and it stays a panel
  const other = await device(browser, { viewport: { width: 1280, height: 800 } });
  await pair(other.page, 'edit', 'Tweede');
  await expect(other.page.getByText('Lokaal verbonden')).toBeVisible();
  const pages = (page: Page) => page.evaluate(() => { const board = (document.querySelector('mh-app') as unknown as App).controller.getState().layout.dashboards.find(({ id }) => id === 'd-panel')!; return JSON.stringify([board.arrangement?.kind, ...board.sections!.map((one) => one.tiles.map(({ id }) => id))]); });
  await expect.poll(async () => new Set([await pages(laptop.page), await pages(other.page)]).size).toBe(1);
  await Promise.all([[laptop.page, 8], [other.page, 9]].map(([page, at]) => edit(page as Page, { type: 'add-tiles', dashboardId: 'd-panel', sectionId: 'own:p2', tiles: [tile(ids[3]!, at as number)] })));
  await panel.page.waitForTimeout(1500);
  await expect.poll(async () => new Set([await pages(laptop.page), await pages(other.page), await pages(panel.page)]).size).toBe(1);
  expect(await pages(panel.page)).toMatch(/^\["pages",\["t-p0","t-p1"\],\["t-p7","t-p[89]"\]\]$/);
  // one after the other nothing is lost
  expect(await edit(other.page, { type: 'add-tiles', dashboardId: 'd-panel', sectionId: 'own:p1', tiles: [tile(ids[2]!, 10)] })).toBe(true);
  await expect.poll(() => pages(laptop.page)).toContain('t-p10');

  // a flow shows another dashboard on it, and the panel comes back by itself after that
  await panel.page.evaluate(() => { const { controller } = document.querySelector('mh-app') as unknown as { controller: { getState(): { wall: object }; setWall(wall: object): void } }; controller.setWall({ ...controller.getState().wall, on: true }); });
  await expect.poll(() => hand<{ ok: boolean }>('wall', { name: 'Paneel', action: { do: 'show', board: 'overview' } })).toMatchObject({ ok: true });
  await expect(screen).toHaveCount(0);
  await panel.page.evaluate(() => { (document.querySelector('mh-app') as unknown as { wall: { restNow(): void } }).wall.restNow(); });
  await expect(panel.page.locator('mh-rest-screen')).toBeVisible();
  await expect.poll(() => hand<{ ok: boolean }>('wall', { name: 'Paneel', action: { do: 'show', board: 'd-panel' } })).toMatchObject({ ok: true });
  await expect(screen.locator('mh-page')).toBeVisible();
  // the page the panel is on goes away under it
  expect(await edit(laptop.page, { type: 'remove-section', dashboardId: 'd-panel', sectionId: 'own:p2' })).toBe(true);
  await expect(screen.getByRole('main')).toHaveCount(1);
  await expect(screen.locator('[data-tile-id="t-p0"]')).toHaveCount(1);
  // and the whole panel: then the usual dashboard is there
  expect(await edit(laptop.page, { type: 'remove-dashboard', dashboardId: 'd-panel' })).toBe(true);
  await expect(screen).toHaveCount(0);
  await expect(panel.page.locator('mh-nav-bar nav')).toBeVisible();
  for (const { problems, context } of [laptop, panel, other]) { // two that save at once: the hub says so to the later one, which then saves again
    expect(problems.filter((problem) => !problem.includes('409'))).toEqual([]); await context.close(); }
});
