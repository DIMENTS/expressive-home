import { expect, test } from '@playwright/test';
import { asked, says, section } from './plan-tools';
import type { TileLayout } from '../src/layout/types';
import { hallTiles, openPanel, panelBoard, upstairs } from './panel-tools';
import { finger } from './touch';

// A small panel on the wall, with a hub.

const SHOTS = process.env['PANEL_SHOTS'];
const shot = async (page: import('@playwright/test').Page, name: string) => { if (SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };

test('its first page fills the screen, and a finger brings the next', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium has loose touches');
  const { page, clean } = await openPanel(browser);
  const screen = page.locator('mh-pages-screen');
  await expect(screen.locator('mh-light-tile')).toHaveCount(2);
  await expect(page.locator('mh-nav-bar, mh-rail, mh-header')).toHaveCount(0);
  await expect(screen.getByText(/^Woonkamer \d/)).toBeVisible();
  await shot(page, 'een');
  // nothing scrolls
  expect(await screen.locator('mh-page').evaluate((one) => one.scrollHeight - one.clientHeight)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
  const touch = await finger(page);
  const across = async (from: number, to: number) => {
    await touch('touchStart', from, 300);
    for (let step = 1; step <= 5; step += 1) await touch('touchMove', from + ((to - from) * step) / 5, 300);
    await touch('touchEnd');
  };
  await across(400, 100);
  await expect(screen.locator('mh-media-tile')).toHaveCount(1);
  await expect(screen.getByRole('main', { name: /Boven/ })).toBeVisible();
  await shot(page, 'twee');
  await across(400, 100);
  await expect(screen.locator('mh-light-tile')).toHaveCount(0);
  await shot(page, 'drie');
  // the last one stays, and nothing was switched
  await across(400, 100);
  await expect(screen.getByRole('main', { name: /Warmte/ })).toBeVisible();
  expect(await asked(page)).toEqual([]);
  await clean();
});

test('an alarm takes the place of the time on every page, and the menu leads on', async ({ browser }) => {
  const { page, clean } = await openPanel(browser, { colorScheme: 'dark' }, { boards: [panelBoard(), panelBoard({ id: 'd-boven', name: 'Paneel boven', sections: [] })], mode: 'dark' });
  const screen = page.locator('mh-pages-screen');
  await expect(screen.locator('mh-light-tile')).toHaveCount(2);
  await screen.getByRole('button', { name: /Menu van dit paneel/ }).click();
  await expect(screen.getByRole('menuitemradio', { name: 'Paneel boven' })).toBeVisible();
  await shot(page, 'menu');
  await page.keyboard.press('Escape');
  await says(page, 'kitchen-smoke', 'alarm_smoke', true);
  await expect(screen.locator('.alarm')).toContainText('Rook');
  await shot(page, 'alarm');
  await screen.locator('.alarm').click();
  await expect(page.locator('mh-device-panel mh-sheet[open]')).toBeVisible();
  await shot(page, 'alarm-venster');
  await clean();
});

test('a lock asks first', async ({ browser }) => {
  const { page, clean } = await openPanel(browser);
  await page.locator('mh-pages-screen').getByRole('button', { name: /Voordeur/ }).first().click();
  await page.waitForTimeout(300);
  await shot(page, 'slot');
  expect(await asked(page)).toEqual([]);
  await clean();
});


test('it is made and arranged on a laptop', async ({ browser }) => {
  const { page, clean } = await openPanel(browser, { viewport: { width: 1280, height: 800 }, screen: { width: 1280, height: 800 }, hasTouch: false, isMobile: false }, { boards: [], start: null });
  await expect(page.locator('mh-light-tile').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Panelen' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Bewerken', exact: true }).click();
  await page.locator('mh-rail').getByRole('button', { name: 'Nieuw' }).click();
  const dialog = page.locator('mh-name-icon-dialog.board');
  await dialog.getByRole('textbox', { name: 'Naam' }).fill('Paneel gang');
  await dialog.getByRole('switch', { name: 'Voor een klein paneel' }).click();
  await expect(dialog.getByRole('radiogroup', { name: 'Indeling' })).toHaveCount(0);
  await shot(page, 'maken');
  await dialog.getByRole('button', { name: 'Maken' }).click();
  const editor = page.locator('mh-pages-editor');
  await expect(editor.getByRole('button', { name: 'Tegel toevoegen' })).toHaveCount(6);
  await editor.getByRole('button', { name: 'Tegel toevoegen' }).first().click();
  await expect(page.locator('mh-add-panel mh-sheet[open]')).toBeVisible();
  await shot(page, 'toevoegen');
  await page.keyboard.press('Escape');
  await editor.getByRole('button', { name: 'Pagina toevoegen' }).click();
  await expect(editor.locator('mh-page')).toHaveCount(2);
  await expect(page.locator('mh-rail').getByRole('button', { name: 'Panelen' })).toBeVisible();
  await expect(page.locator('mh-rail').getByRole('button', { name: 'Paneel gang' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Klaar' }).click();
  await page.locator('mh-rail').getByRole('button', { name: 'Overzicht' }).click();
  await expect(page.locator('mh-rail').getByRole('button', { name: 'Panelen' })).toHaveCount(0);
  await clean();
});

test('tiles are dragged to another page, and a full page takes nothing in', async ({ browser }) => {
  const { page, clean } = await openPanel(browser, { viewport: { width: 1280, height: 800 }, screen: { width: 1280, height: 800 }, hasTouch: false, isMobile: false }, { start: null });
  await page.getByRole('button', { name: 'Bewerken', exact: true }).click();
  await page.locator('mh-rail').getByRole('button', { name: 'Panelen' }).click();
  const editor = page.locator('mh-pages-editor');
  const on = (index: number) => editor.locator('mh-page').nth(index).locator('.take').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')!.split(' ')[0]!.replace(/,$/, '')));
  await shot(page, 'inrichten');
  await expect.poll(() => on(0)).toHaveLength(6);
  const middle = async (name: string) => { const box = (await editor.getByRole('button', { name: new RegExp(`^${name}`) }).first().boundingBox())!; return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
  const drag = async (from: { x: number; y: number }, to: { x: number; y: number }, picture?: string) => {
    await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 }); await page.mouse.move(to.x, to.y, { steps: 4 });
    if (picture) await shot(page, picture);
    await page.mouse.up();
  };
  // to a full one
  const target = await middle('Eettafel');
  await drag(await middle('Televisie'), { x: target.x - 40, y: target.y }, 'slepen-vol');
  await expect(page.getByText('Die pagina is vol.')).toBeVisible();
  expect(await on(0)).toHaveLength(6);
  // and out of it
  const tv = await middle('Televisie');
  await drag(await middle('Gordijn'), { x: tv.x - 40, y: tv.y }, 'slepen');
  await expect.poll(() => on(0)).toHaveLength(5);
  expect((await on(1)).indexOf('Gordijn')).toBeLessThan((await on(1)).indexOf('Televisie'));
  // the same from the menu, with the keyboard
  await editor.getByRole('button', { name: 'Gordijn, menu openen' }).press('Enter');
  await shot(page, 'tegelmenu');
  await editor.getByRole('menuitem', { name: 'Gang' }).press('Enter');
  await expect.poll(() => on(0)).toHaveLength(6);
  await page.getByRole('button', { name: 'Ongedaan maken' }).click();
  await expect.poll(() => on(0)).toHaveLength(5);
  await editor.getByRole('button', { name: /^Tekst naast de tijd/ }).first().click();
  await expect(page.getByRole('dialog', { name: 'Naast de tijd' })).toBeVisible();
  await shot(page, 'waarde');
  await clean();
});

test('asked once which panel it is, and never on a phone', async ({ browser }) => {
  const { page, clean } = await openPanel(browser, {}, { start: null });
  const ask = page.locator('mh-panel-ask');
  await expect(page.getByRole('dialog', { name: 'Welk paneel is dit?' })).toBeVisible();
  await shot(page, 'vraag');
  await ask.getByRole('button', { name: 'Paneel gang' }).click();
  await expect(page.locator('mh-pages-screen')).toBeVisible();
  await page.reload();
  await expect(page.locator('mh-pages-screen')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Welk paneel is dit?' })).toHaveCount(0);
  await clean();
  const phone = await openPanel(browser, { viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 } }, { start: null });
  await expect(phone.page.locator('mh-light-tile').first()).toBeVisible();
  await phone.page.waitForTimeout(500);
  await expect(phone.page.getByRole('dialog', { name: 'Welk paneel is dit?' })).toHaveCount(0);
  await phone.clean();
});

test('it rests as a wall tablet, and wakes up on its first page without switching anything', async ({ browser }) => {
  const { page, clean } = await openPanel(browser, {}, { wall: { on: true, after: 1 }, before: async (page) => { await page.clock.install({ time: new Date('2026-12-29T14:00:00+01:00') }); } });
  const screen = page.locator('mh-pages-screen');
  await expect(screen.locator('mh-light-tile')).toHaveCount(2);
  await screen.getByRole('button', { name: 'Volgende pagina' }).focus();
  await page.keyboard.press('Enter');
  await expect(screen.getByRole('main', { name: /Boven/ })).toBeVisible();
  await page.clock.runFor(70_000);
  await expect(page.locator('mh-rest-screen')).toBeVisible();
  await shot(page, 'rust');
  await page.touchscreen.tap(100, 150);
  await page.clock.runFor(2_000);
  await expect(page.locator('mh-rest-screen')).toHaveCount(0);
  await expect(screen.getByRole('main', { name: /Gang/ })).toBeVisible();
  expect(await asked(page)).toEqual([]);
  await clean();
});

/** Texts and tiles that stick out of their place on the page that is shown. */
const sticksOut = (page: import('@playwright/test').Page) => page.locator('mh-pages-screen mh-page').first().evaluate((one) => {
  const found: string[] = [];
  const walk = (root: ParentNode, box: DOMRect, name: string): void => {
    for (const element of root.querySelectorAll<HTMLElement>('*')) {
      if (element.shadowRoot) walk(element.shadowRoot, box, name);
      if (element.children.length > 0 || !element.textContent?.trim() || element.getClientRects().length === 0 || getComputedStyle(element).visibility === 'hidden') continue;
      const { left, right, top, bottom } = element.getBoundingClientRect();
      if (left < box.left - 1 || right > box.right + 1 || top < box.top - 1 || bottom > box.bottom + 1) found.push(`${name}: ${element.textContent.trim().slice(0, 30)}`);
    }
  };
  for (const place of one.shadowRoot!.querySelectorAll('.place')) walk(place, place.getBoundingClientRect(), place.getAttribute('data-place')!);
  return found;
});
const widget = (id: string, kind: string, settings: object, size: 'single' | 'wide', rows?: 2 | 3) => ({ id, spec: { kind: 'widget', id, size, widget: kind, settings }, size, label: null, icon: null, source: 'device', ...(rows ? { rows } : {}) }) as never;

for (const [width, height, language, mode] of [[480, 480, 'nl', 'light'], [480, 480, 'en', 'dark'], [320, 320, 'nl', 'dark'], [720, 720, 'en', 'light'], [800, 480, 'nl', 'light']] as const) {
  test(`every kind of tile stays in its place: ${width} by ${height}, ${language}, ${mode}`, async ({ browser }) => {
    const device = (id: string, kind: string, deviceId: string, more: object = {}) => ({ id, spec: { kind, id, size: 'single', deviceId, ...more }, size: 'single', label: null, icon: null, source: 'device' }) as never;
    const pages = [
      [device('a1', 'fan', 'bedroom-fan'), device('a2', 'vacuum', 'living-robot'), device('a3', 'appliance', 'bathroom-washer'), device('a4', 'car', 'garage-car'), device('a5', 'charger', 'garage-charger'), device('a6', 'guard', 'hall-lock')],
      [widget('b1', 'clock', {}, 'single'), widget('b2', 'weather', {}, 'single'), widget('b3', 'clock', {}, 'wide'), widget('b4', 'note', { text: 'Vergeet de sleutel niet als je weggaat' }, 'wide')],
      [widget('c1', 'weather', {}, 'wide', 3)],
      [device('e1', 'sensor', 'garden-outside', { capabilityId: 'measure_temperature', showCapabilityTitle: true }), device('e2', 'humidity', 'bathroom-dry'), device('e3', 'mower', 'garden-mower'), device('e4', 'fridge', 'kitchen-fridge'), device('e5', 'cooking', 'kitchen-oven'), device('e6', 'cover', 'garage-door')],
      [widget('d1', 'energy', {}, 'wide', 2), widget('d2', 'care', {}, 'wide')],
    ];
    const board = panelBoard({ sections: pages.map((tiles, at) => ({ id: `own:p${at}`, kind: 'own', column: 'left', name: `Een pagina met een lange naam ${at}`, icon: 'home', hero: null, tiles })) });
    const { page, clean } = await openPanel(browser, { viewport: { width, height }, screen: { width, height } }, { boards: [board, panelBoard()], start: board.id, language, mode });
    const screen = page.locator('mh-pages-screen');
    for (let at = 0; at < pages.length; at += 1) {
      await expect(screen.locator('mh-page')).toHaveCount(1);
      await page.waitForTimeout(250);
      await shot(page, `maat-${width}x${height}-${at}`);
      expect([at, await sticksOut(page)]).toEqual([at, []]);
      if (width === 480) expect([at, await screen.locator('mh-page').evaluate((one) => one.scrollHeight - one.clientHeight)]).toEqual([at, 0]);
      if (at < pages.length - 1) { await screen.getByRole('button', { name: /Volgende pagina|Next page/ }).focus(); await page.keyboard.press('Enter'); }
    }
    await clean();
  });
}

test('in kiosk mode only the lock stands behind the strip, and settings lead back to another start', async ({ browser }) => {
  const kiosk = await openPanel(browser, {}, { wall: { kiosk: true } });
  await kiosk.page.locator('mh-pages-screen').getByRole('button', { name: /Menu van dit paneel/ }).click();
  await expect(kiosk.page.locator('mh-pages-screen mh-kiosk-lock button')).toBeVisible();
  await expect(kiosk.page.locator('mh-pages-screen mh-menu')).toHaveCount(0);
  await shot(kiosk.page, 'kiosk');
  await kiosk.clean();
  const { page, clean } = await openPanel(browser);
  const menu = page.locator('mh-pages-screen').getByRole('button', { name: /Menu van dit paneel/ });
  await menu.click();
  await page.getByRole('menuitem', { name: 'Instellingen' }).click();
  await expect(page.getByRole('radio', { name: /^Voor een klein paneel, Paneel gang|Paneel gang/ })).toBeChecked();
  await expect(page.locator('mh-settings-panel').getByRole('button', { name: 'Instellen', exact: true })).toBeVisible();
  await shot(page, 'instellingen');
  await page.keyboard.press('Escape');
  await menu.click();
  await page.getByRole('menuitem', { name: 'Gewone weergave' }).click();
  await expect(page.locator('mh-nav-bar nav')).toBeVisible();
  await expect(page.locator('mh-pages-screen')).toHaveCount(0);
  // and back
  await page.locator('mh-nav-bar').getByRole('button', { name: 'Paneel gang' }).click();
  await expect(page.locator('mh-pages-screen')).toBeVisible();
  await clean();
});

test('where the script of the panel cannot be had, everything on it can still be used', async ({ browser }) => {
  const { page } = await openPanel(browser, {}, { mayTell: 'Failed to load', before: (page) => page.route(/\/assets\/pages-(?:screen|editor)-/, (route) => route.abort()) });
  await expect(page.locator('mh-dashboard mh-section mh-light-tile').first()).toBeVisible();
  await expect(page.locator('mh-nav-bar nav')).toBeVisible();
  await page.context().close();
});

const LAPTOP = { viewport: { width: 1280, height: 800 }, screen: { width: 1280, height: 800 }, hasTouch: false, isMobile: false };
/** What has the focus, all the way down. */
const focused = (page: import('@playwright/test').Page) => page.evaluate(() => { let one = document.activeElement; while (one?.shadowRoot?.activeElement) one = one.shadowRoot.activeElement; return one === null || one === document.body ? 'body' : one.getAttribute('aria-label') ?? one.localName; });

test('kiosk mode can be left during an alarm, and the lock goes away by itself', async ({ browser }) => {
  const { page, clean } = await openPanel(browser, {}, { wall: { kiosk: true }, before: async (one) => { await one.clock.install(); } });
  const screen = page.locator('mh-pages-screen');
  const lock = screen.locator('mh-kiosk-lock button');
  const opener = screen.getByRole('button', { name: /Menu van dit paneel/ });
  await opener.click();
  await expect(lock).toBeVisible();
  // the time stays, and a tap beside it closes it without switching anything
  await expect(screen.locator('.time')).toBeVisible();
  await page.touchscreen.tap(120, 390);
  await expect(lock).toHaveCount(0);
  expect(await asked(page)).toEqual([]);
  await opener.click();
  await expect(lock).toBeVisible();
  await page.clock.runFor(15_000);
  await expect(lock).toHaveCount(0);
  await says(page, 'kitchen-smoke', 'alarm_smoke', true);
  await page.clock.runFor(1_000);
  await expect(screen.locator('.alarm')).toBeVisible();
  await opener.click();
  await expect(lock).toBeVisible();
  await expect(screen.locator('.alarm')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(lock).toHaveCount(0);
  await clean();
});

test('an alarm is there while the script of the panel is on its way, which is not waited for without end', async ({ browser }) => {
  const { page } = await openPanel(browser, {}, { before: (one) => one.route(/\/assets\/pages-screen-/, () => {}) });
  await expect.poll(() => page.evaluate(() => typeof window.hub?.says)).toBe('function');
  await page.waitForTimeout(700);
  await says(page, 'kitchen-smoke', 'alarm_smoke', true);
  await expect(page.locator('mh-dashboard').getByText(/Rook/).first()).toBeVisible({ timeout: 2_000 });
  await expect(page.locator('mh-dashboard mh-section mh-light-tile').first()).toBeVisible({ timeout: 6_000 });
  await page.context().close();
});

test('a laptop that starts with a panel can still arrange its other dashboards', async ({ browser }) => {
  const { page, clean } = await openPanel(browser, LAPTOP);
  await page.locator('mh-pages-screen').getByRole('button', { name: /Menu van dit paneel/ }).click();
  await page.getByRole('menuitem', { name: 'Gewone weergave' }).click();
  await page.getByRole('button', { name: 'Bewerken', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Klaar' })).toBeVisible();
  await clean();
});

test('the focus stays with what is arranged', async ({ browser }) => {
  const { page, clean } = await openPanel(browser, LAPTOP, { start: null });
  await page.getByRole('button', { name: 'Bewerken', exact: true }).click();
  await page.locator('mh-rail').getByRole('button', { name: 'Panelen' }).click();
  const editor = page.locator('mh-pages-editor');
  const choose = async (tile: string, item: string) => { await editor.getByRole('button', { name: tile }).press('Enter'); await page.getByRole('menuitem', { name: item, exact: true }).press('Enter'); };
  await choose('Gordijn, menu openen', 'Een plek later');
  await expect.poll(() => focused(page)).toBe('Gordijn, menu openen');
  await choose('Gordijn, menu openen', 'Boven');
  await expect.poll(() => focused(page)).toBe('Gordijn, menu openen');
  await choose('Gordijn, menu openen', 'Weghalen');
  await expect.poll(() => focused(page)).toMatch(/menu openen|Tegel toevoegen/);
  await choose('Menu van Boven', 'Naar links');
  await expect.poll(() => focused(page)).toBe('Menu van Boven');
  await editor.getByRole('button', { name: 'Pagina toevoegen' }).press('Enter');
  await expect.poll(() => focused(page)).toMatch(/^Menu van Pagina 4/);
  await clean();
});

test('a size there is no room for is said, and not shown as chosen', async ({ browser }) => {
  const { page, clean } = await openPanel(browser, LAPTOP, { start: null });
  await page.getByRole('button', { name: 'Bewerken', exact: true }).click();
  await page.locator('mh-rail').getByRole('button', { name: 'Panelen' }).click();
  await page.locator('mh-pages-editor').getByRole('button', { name: 'Gordijn, menu openen' }).press('Enter');
  await page.getByRole('menuitem', { name: 'Instellen…' }).press('Enter');
  const width = page.locator('mh-tile-panel').getByRole('radiogroup', { name: 'Breedte' });
  await expect(width.getByRole('radio')).toHaveCount(2);
  await width.getByRole('radio', { name: '2' }).click();
  await expect(page.getByText('Die pagina is vol.')).toBeVisible();
  await expect(width.getByRole('radio', { name: '1' })).toBeChecked();
  await clean();
});

test('a page is made once, and the buttons for the next and the one before keep the focus', async ({ browser }) => {
  const { page, clean } = await openPanel(browser);
  const screen = page.locator('mh-pages-screen');
  await expect(screen.locator('mh-page')).toHaveCount(1);
  await page.evaluate(() => {
    const root = document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard')!.shadowRoot!.querySelector('mh-pages-screen')!.shadowRoot!;
    const made = new Set<Node>();
    (window as unknown as { made: Set<Node> }).made = made;
    new MutationObserver((records) => { for (const record of records) for (const node of record.addedNodes) if (node.nodeName === 'MH-PAGE') made.add(node); }).observe(root, { subtree: true, childList: true });
  });
  const touch = await finger(page);
  await touch('touchStart', 400, 300);
  for (let step = 1; step <= 5; step += 1) await touch('touchMove', 400 - step * 60, 300);
  await touch('touchEnd');
  await expect(screen.getByRole('main', { name: /Boven/ })).toBeVisible();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as unknown as { made: Set<Node> }).made.size)).toBe(1);
  await screen.getByRole('button', { name: 'Volgende pagina' }).focus();
  await page.keyboard.press('Enter');
  await expect(screen.getByRole('main', { name: /Warmte/ })).toBeVisible();
  expect(await focused(page)).toBe('Volgende pagina');
  await clean();
});

test('the question which panel it is comes again when it could not be asked', async ({ browser }) => {
  let blocked = true;
  const { page } = await openPanel(browser, {}, { start: null, before: (one) => one.route(/\/assets\/panel-ask-/, (route) => (blocked ? route.abort() : route.continue())) });
  await expect(page.locator('mh-light-tile').first()).toBeVisible();
  await page.waitForTimeout(1_000);
  blocked = false;
  await page.reload();
  await expect(page.getByRole('dialog', { name: 'Welk paneel is dit?' })).toBeVisible();
  await page.context().close();
});

type App = HTMLElement & { controller: { edit(edit: object): boolean; undo(): void; getState(): { startBoard: string | null } } };
const edit = (page: import('@playwright/test').Page, change: object) => page.evaluate((one) => (document.querySelector('mh-app') as unknown as App).controller.edit(one), change);

test('a screen reader hears an alarm once, and the focus stays on the strip', async ({ browser }) => {
  const { page, clean } = await openPanel(browser);
  const screen = page.locator('mh-pages-screen');
  await screen.locator('.strip').focus();
  await says(page, 'kitchen-leak', 'alarm_water', true);
  await expect(screen.getByRole('alert')).toContainText('Keuken');
  await expect.poll(() => focused(page)).toBe('Menu van dit paneel');
  // a fire comes first, whatever came after it
  await says(page, 'kitchen-smoke', 'alarm_smoke', true);
  await expect(screen.getByRole('alert')).toContainText('Rook');
  await says(page, 'kitchen-leak', 'alarm_water', false);
  await says(page, 'kitchen-leak', 'alarm_water', true);
  await expect(screen.locator('.alarm')).toContainText('Rook');
  await clean();
});

test('another panel, as a flow can show it, is one here too', async ({ browser }) => {
  const { page, clean } = await openPanel(browser, {}, { boards: [panelBoard(), panelBoard({ id: 'd-boven', name: 'Paneel boven' })] });
  await expect(page.locator('mh-pages-screen')).toBeVisible();
  await page.evaluate(() => (document.querySelector('mh-app') as unknown as { controller: { openBoard(id: string): void } }).controller.openBoard('d-boven'));
  await expect(page.locator('mh-pages-screen')).toBeVisible();
  await expect(page.locator('mh-pages-editor, mh-nav-bar')).toHaveCount(0);
  await clean();
});

test('a device whose panel is taken away keeps its rest screen, gets it back, and is asked again when there is another', async ({ browser }) => {
  const { page, clean } = await openPanel(browser, {}, { wall: { on: true } });
  const screen = page.locator('mh-pages-screen');
  const rest = () => page.evaluate(() => { (document.querySelector('mh-app') as unknown as { wall: { restNow(): void } }).wall.restNow(); });
  await expect(screen).toBeVisible();
  await edit(page, { type: 'remove-dashboard', dashboardId: 'd-gang' });
  await expect(page.locator('mh-nav-bar nav')).toBeVisible();
  await page.evaluate(() => (document.querySelector('mh-app') as unknown as App).controller.undo());
  await expect(screen).toBeVisible();
  await edit(page, { type: 'remove-dashboard', dashboardId: 'd-gang' });
  await expect(screen).toHaveCount(0);
  await rest();
  await expect(page.locator('mh-rest-screen')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('mh-rest-screen')).toHaveCount(0);
  await edit(page, { type: 'add-dashboard', dashboard: { ...panelBoard({ id: 'd-nieuw', name: 'Paneel nieuw' }) } });
  await expect(page.getByRole('dialog', { name: 'Welk paneel is dit?' })).toBeVisible();
  await page.locator('mh-panel-ask').getByRole('button', { name: 'Paneel nieuw' }).click();
  await expect(screen).toBeVisible();
  await clean();
});

test('a dimmable lamp fits in the last place, and what does not is said of the page', async ({ browser }) => {
  const wide = { ...upstairs()[0]!, id: 'p-last' };
  const { page, clean } = await openPanel(browser, LAPTOP, { start: null, boards: [panelBoard({ sections: [section('own:hall', 'Gang', 'home', hallTiles().slice(0, 5)), section('own:plain', null as unknown as string, 'home', upstairs())] })] });
  await page.getByRole('button', { name: 'Bewerken', exact: true }).click();
  await page.locator('mh-rail').getByRole('button', { name: 'Panelen' }).click();
  const editor = page.locator('mh-pages-editor');
  await expect(editor.locator('mh-page').first().locator('.place')).toHaveCount(5);
  const add = () => page.evaluate((tile) => { (document.querySelector('mh-app') as unknown as { onAddTiles(section: string, tiles: object[], name: string): void }).onAddTiles('own:hall', [tile], 'Lamp'); }, wide);
  await add();
  await expect(editor.locator('mh-page').first().locator('.place')).toHaveCount(6);
  wide.id = 'p-more';
  await add();
  await expect(page.getByText('Die pagina is vol.')).toBeVisible();
  // the text beside the time is as large under a finger as anything else, and a page without a name goes by its number
  for (const strip of await editor.locator('button.strip').all()) expect((await strip.boundingBox())!.height).toBeGreaterThanOrEqual(47.9);
  await editor.getByRole('button', { name: 'Menu van Pagina 2' }).click();
  await page.getByRole('menuitem', { name: 'Pagina weghalen…' }).click();
  await expect(page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: 'Pagina 2' }).first()).toBeVisible();
  await clean();
});

test('a tile that is on a wall only stands on the page that is arranged, one for a phone only is faded', async ({ browser }) => {
  const [table, kitchen, ...rest] = hallTiles();
  const only = (one: TileLayout, screens: string[]) => ({ ...one, screens }) as TileLayout;
  const { page, clean } = await openPanel(browser, LAPTOP, { start: null, boards: [panelBoard({ sections: [section('own:hall', 'Gang', 'home', [only(table!, ['wall']), only(kitchen!, ['phone']), ...rest])] })] });
  await page.getByRole('button', { name: 'Bewerken', exact: true }).click();
  await page.locator('mh-rail').getByRole('button', { name: 'Panelen' }).click();
  const lamps = page.locator('mh-pages-editor mh-light-tile');
  await expect(lamps).toHaveCount(2);
  await expect.poll(() => lamps.evaluateAll((all) => (all as HTMLElement[]).map((one) => [one.offsetHeight > 40, one.hasAttribute('concealed')]))).toEqual([[true, false], [true, true]]);
  await clean();
});
