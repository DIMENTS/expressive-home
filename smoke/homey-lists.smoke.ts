import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { CONTROL_PORT } from '../playwright.homey.config';
import { rowKey } from '../src/widgets/list';
import { brokenPolicy } from './policy';

// What widgets keep, on the hub itself: a list to tick off and an own widget with storage, over the real app with a stand-in
// for Homey. On two devices at once, without a connection, over a start of the app, through its door, and on a wall tablet.

/** The hand of the test: what the owner does in the Homey app, and what happens to the hub. */
async function hand<T = unknown>(action: string, body: unknown = {}): Promise<T> {
  return (await (await fetch(`http://127.0.0.1:${CONTROL_PORT}/${action}`, { method: 'POST', body: JSON.stringify(body) })).json()) as T;
}
const restart = async (between = async () => {}): Promise<void> => {
  await hand('stop');
  await between();
  await hand('start');
};

const LIST = 'c'.repeat(32);
const COUNT = 'd'.repeat(32);

test.beforeEach(async () => {
  await hand('reset');
  for (const { name } of await hand<{ name: string }[]>('devices')) await hand('remove', { name });
  await restart();
});

/** A browser of its own, as another device has, that is paired; collects what must never happen. */
async function paired(browser: Browser, role: 'use' | 'edit', name: string, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport });
  const broken = await brokenPolicy(context);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('request', (request) => { if (!['http://localhost:5279', 'null'].includes(new URL(request.url()).origin) && !request.url().startsWith('blob:')) problems.push(`request to ${request.url()}`); });
  await page.goto('/');
  const { code } = await hand<{ code: string }>('code', { role });
  await page.getByRole('textbox', { name: 'Naam van dit apparaat' }).fill(name);
  await page.getByRole('textbox', { name: 'Code' }).fill(code);
  await page.getByRole('button', { name: 'Koppelen' }).click();
  await expect(page.getByText('Lokaal verbonden')).toBeVisible();
  const clean = async () => {
    // what the page just told is here once it answers
    await page.evaluate(() => true);
    expect([problems, broken]).toEqual([[], []]);
    await context.close();
  };
  return { context, page, clean };
}

type App = { widgetLibrary: { change(ops: unknown[]): Promise<string> }; controller: { getState(): { boardId: string }; edit(change: unknown): void } };
/** Puts a section with widgets at the top of the dashboard, as somebody who may edit does. */
const place = (page: Page, ...widgets: { widget: string; settings: Record<string, string> }[]): Promise<void> => page.evaluate((widgets) => {
  const { controller } = document.querySelector('mh-app') as unknown as App;
  const tiles = widgets.map(({ widget, settings }, at) => ({ id: `t-${at}`, spec: { kind: 'widget', id: `t-${at}`, size: 'wide', widget, settings }, size: 'wide', label: null, icon: null, source: 'device' }));
  controller.edit({ type: 'add-section', dashboardId: controller.getState().boardId, index: 0, section: { id: 'own:kept', kind: 'own', column: 'left', name: 'Bewaard', icon: null, tiles, hero: null } });
}, widgets);
const list = { widget: 'list', settings: { title: 'Boodschappen', store: LIST } };

const face = (page: Page): Locator => page.locator('mh-list-face').first();
const line = (page: Page, text: string): Locator => face(page).getByRole('checkbox', { name: text, exact: true });
const lines = (page: Page): Promise<string[]> => face(page).getByRole('checkbox').allInnerTexts().then((texts) => texts.map((text) => text.split('\n')[0]!.trim()).sort());
async function put(page: Page, text: string): Promise<void> {
  const field = face(page).getByRole('combobox', { name: 'Toevoegen aan Boodschappen' });
  await field.fill(text);
  await field.press('Enter');
}

/** A widget that counts in a store of its own, and shows what is there. */
const counter = (version: string): string => JSON.stringify({
  format: 'expressive-home-widget', version: 2, id: 'counter', name: 'Teller', widgetVersion: version, permissions: ['storage'], settings: [{ id: 'store', type: 'store', title: 'Opslag' }],
  html: '<button id="more">Meer</button><p id="count"></p>', css: '',
  js: `const show = async () => { const { ok, value } = await Homey.store.get('count'); document.getElementById('count').textContent = '${version}: ' + (ok ? value.value ?? 'niets' : 'geen'); };
    Homey.on('store', show);
    document.getElementById('more').onclick = async () => { const { value } = await Homey.store.get('count'); await Homey.store.set('count', (value.value ?? 0) + 1); show(); };
    show();
    Homey.ready();`,
});

test('a list and an own widget keep the same on two devices at once', async ({ browser }) => {
  const laptop = await paired(browser, 'edit', 'Laptop');
  const tablet = await paired(browser, 'use', 'Tablet');
  expect(await laptop.page.evaluate((widget) => (document.querySelector('mh-app') as unknown as App).widgetLibrary.change([{ add: JSON.parse(widget) as unknown }]), counter('1.0'))).toBe('ok');
  await place(laptop.page, list, { widget: 'own:counter', settings: { store: COUNT } });
  await expect(face(tablet.page)).toContainText('Nog niets op de lijst.');

  // within a second, and from both at the same time each its own line
  await put(laptop.page, 'Melk');
  const began = Date.now();
  await line(tablet.page, 'Melk').waitFor();
  expect(Date.now() - began).toBeLessThan(1000);
  await Promise.all([put(laptop.page, 'Brood'), put(tablet.page, 'Kaas')]);
  for (const { page } of [laptop, tablet]) await expect.poll(() => lines(page)).toEqual(['Brood', 'Kaas', 'Melk']);

  const counted = (page: Page): Locator => page.locator('mh-own-widget').frameLocator('iframe').locator('#count');
  await expect(counted(tablet.page)).toHaveText('1.0: niets');
  await laptop.page.locator('mh-own-widget').frameLocator('iframe').getByRole('button', { name: 'Meer' }).click();
  await expect(counted(tablet.page)).toHaveText('1.0: 1');
  await tablet.page.locator('mh-own-widget').frameLocator('iframe').getByRole('button', { name: 'Meer' }).click();
  await expect(counted(laptop.page)).toHaveText('1.0: 2');

  // a later version of it that begins with new storage reads nothing of that, on either of them
  await laptop.page.getByRole('button', { name: 'Bewerken', exact: true }).first().click();
  await laptop.page.getByRole('button', { name: 'Tegel toevoegen' }).first().click();
  const add = laptop.page.locator('mh-add-panel');
  await add.getByRole('radio', { name: 'Widgets' }).click();
  await add.getByRole('button', { name: 'Widget toevoegen' }).click();
  await add.locator('mh-own-widgets textarea').fill(counter('1.1'));
  await add.getByRole('radio', { name: 'Nieuwe opslag beginnen' }).click();
  await add.getByRole('button', { name: 'Bijwerken', exact: true }).click();
  for (const { page } of [laptop, tablet]) await expect(counted(page)).toHaveText('1.1: niets');
  for (const { clean } of [laptop, tablet]) await clean();
});

test('of what was changed without a connection, a line that another device changed meanwhile stays as it is there, and that is told', async ({ browser }) => {
  const laptop = await paired(browser, 'edit', 'Laptop');
  const tablet = await paired(browser, 'use', 'Tablet');
  await place(laptop.page, list);
  for (const text of ['Melk', 'Brood']) await put(laptop.page, text);
  await expect(line(tablet.page, 'Brood')).toBeVisible();

  await laptop.context.setOffline(true);
  await line(laptop.page, 'Melk').click();
  await line(laptop.page, 'Brood').click();
  await put(laptop.page, 'Kaas');
  await expect(face(laptop.page)).toContainText('Geen verbinding · 3 wachten');
  await face(tablet.page).getByRole('button', { name: 'Menu van Brood' }).click();
  await tablet.page.getByRole('menuitem', { name: 'Wijzigen' }).click();
  const text = face(tablet.page).getByRole('textbox', { name: 'Tekst van Brood' });
  await text.fill('Volkorenbrood');
  await text.press('Enter');
  await expect(line(tablet.page, 'Volkorenbrood')).toBeVisible();

  await laptop.context.setOffline(false);
  await expect(laptop.page.getByText('Brood was intussen op een ander apparaat veranderd; jouw wijziging is niet doorgevoerd.')).toBeVisible({ timeout: 20_000 });
  for (const { page } of [laptop, tablet]) {
    await expect.poll(() => lines(page)).toEqual(['Kaas', 'Volkorenbrood']);
    await expect(face(page).getByRole('button', { name: /^Afgevinkt \(1\)/ })).toBeVisible();
  }
  await expect(face(laptop.page)).not.toContainText('Geen verbinding');
  for (const { clean } of [laptop, tablet]) await clean();
});

test('a list is there after a start of the app; without its key it cannot be read, and what is gone is put back by a device that still has it', async ({ browser }) => {
  const laptop = await paired(browser, 'edit', 'Laptop');
  await place(laptop.page, list);
  for (const text of ['Melk', 'Brood']) await put(laptop.page, text);
  await restart();
  const tablet = await paired(browser, 'use', 'Tablet');
  await expect.poll(() => lines(tablet.page)).toEqual(['Brood', 'Melk']);

  await restart(() => hand('files-key', { on: false }));
  await expect(face(laptop.page)).toContainText('Deze lijst is niet meer te lezen.', { timeout: 20_000 });
  await restart(async () => {
    await hand('files-key', { on: true });
    await hand('empty-stores');
  });
  await expect(face(laptop.page)).toContainText('De inhoud van deze lijst is weg van je Homey.', { timeout: 20_000 });
  await face(laptop.page).getByRole('button', { name: 'Zet terug wat hier nog staat' }).click();
  await expect(face(laptop.page)).not.toContainText('De inhoud van deze lijst is weg');
  for (const { page } of [laptop, tablet]) await expect.poll(() => lines(page), { timeout: 20_000 }).toEqual(['Brood', 'Melk']);
  for (const { clean } of [laptop, tablet]) await clean();
});

test('a list that is opened after an update of the app is there with the new version, without another tap', async ({ browser }) => {
  const { page, clean } = await paired(browser, 'edit', 'Laptop');
  await place(page, list);
  await put(page, 'Melk');
  await expect(line(page, 'Melk')).toBeVisible();
  await page.evaluate(() => { (window as unknown as { old: boolean }).old = true; });
  await restart(() => hand('rebuild'));
  await expect(page.getByText('Lokaal verbonden')).toBeVisible({ timeout: 30_000 });
  await face(page).getByRole('button', { name: 'Menu van Boodschappen' }).click();
  await page.getByRole('menuitem', { name: 'Hele lijst openen' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { old?: boolean }).old === true).catch(() => null), { timeout: 30_000 }).toBe(false);
  const whole = page.locator('mh-list-panel mh-sheet[open]');
  await expect(whole).toBeVisible();
  await expect(page.locator('mh-list-panel').getByRole('checkbox', { name: 'Melk', exact: true })).toBeVisible();
  await clean();
});

test('through the door a paired phone changes a list as long as that is on, and nobody arranges anything there', async ({ browser }) => {
  const laptop = await paired(browser, 'edit', 'Laptop');
  await place(laptop.page, list);
  await put(laptop.page, 'Melk');
  await expect(line(laptop.page, 'Melk')).toBeVisible();
  const door = (body: object) => hand<Record<string, unknown>>('door', body);
  const { code } = await hand<{ code: string }>('awaycode', { role: 'edit' });
  const { token } = await door({ call: 'pair', code, name: 'Telefoon' });
  const add = (text: string, by = token) => door({ call: 'store-ops', token: by, id: LIST, widget: 'list', ops: [{ set: rowKey(text), value: { text, done: false, order: 'n' } }] });

  expect(await add('Kaas')).toMatchObject({ answer: { may: true, results: ['ok'] } });
  await expect(line(laptop.page, 'Kaas')).toBeVisible();
  // without a pairing, and with something that is only done at home
  expect(await add('Boter', 'x'.repeat(43))).toEqual({ error: 'not-paired' });
  for (const manage of [{ remove: LIST }, { away: LIST, widget: 'list', on: true }]) expect(await door({ call: 'store-ops', token, manage })).toEqual({ error: 'at-home' });

  // switched off in the settings of the list
  await face(laptop.page).getByRole('button', { name: 'Menu van Boodschappen' }).click();
  await laptop.page.getByRole('menuitem', { name: 'Lijst instellen' }).click();
  const away = laptop.page.locator('mh-widget-panel').getByRole('switch', { name: 'Onderweg ook bijwerken' });
  await expect(away).toBeChecked();
  // the switch shows at once what was asked; the hub refuses only once it was told
  const told = laptop.page.waitForResponse((answer) => new URL(answer.url()).pathname === '/api/stores' && (answer.request().postData() ?? '').includes('"manage"'));
  await away.click();
  expect((await told).ok()).toBe(true);
  await expect(away).not.toBeChecked();
  const refused = await add('Boter');
  expect(refused).toMatchObject({ answer: { may: false } });
  expect(refused['answer']).not.toHaveProperty('results');
  await expect.poll(() => lines(laptop.page)).toEqual(['Kaas', 'Melk']);
  await laptop.clean();
});

test('a wall tablet that may only use, in kiosk mode, ticks off and clears, without a menu', async ({ browser }) => {
  const laptop = await paired(browser, 'edit', 'Laptop');
  await place(laptop.page, list);
  for (const text of ['Melk', 'Brood']) await put(laptop.page, text);
  const wall = await paired(browser, 'use', 'Tablet', { width: 1280, height: 800 });
  await expect(face(wall.page).getByRole('button', { name: /^Menu van/ })).toHaveCount(3);
  await wall.page.getByRole('button', { name: 'Instellingen', exact: true }).click();
  await wall.page.getByRole('button', { name: 'Instellen', exact: true }).click();
  const settings = wall.page.locator('mh-wall-panel');
  await settings.getByRole('switch', { name: 'Rustbeeld tonen' }).click();
  await settings.getByRole('switch', { name: 'Kioskstand' }).click();
  await wall.page.keyboard.press('Escape');

  await line(wall.page, 'Melk').click();
  await expect(face(laptop.page).getByRole('button', { name: /^Afgevinkt \(1\)/ })).toBeVisible();
  await expect(face(wall.page).getByRole('button', { name: /^Menu van/ })).toHaveCount(0);
  await face(wall.page).getByRole('button', { name: 'Wis wat is afgevinkt op Boodschappen' }).click();
  await expect(face(laptop.page).getByRole('button', { name: /^Afgevinkt/ })).toHaveCount(0);
  for (const { page } of [laptop, wall]) await expect.poll(() => lines(page)).toEqual(['Brood']);
  for (const { clean } of [laptop, wall]) await clean();
});
