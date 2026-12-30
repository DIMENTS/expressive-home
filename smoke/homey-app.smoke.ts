import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { CONTROL_PORT } from '../playwright.homey.config';
import type { LayoutEdit } from '../src/layout/edit';
import type { HubLayout } from '../src/layout/types';
import type { Store } from '../src/state/store';
import { SHARED_FORMAT } from '../src/sync/protocol';
import { asOlderPage } from '../tests/helpers/older-page';
import { addTexts } from './fits';
import { addPhotos, addressOf } from './pictures';

// The app on the hub from start to finish: pairing, controlling, live, the shared dashboards and the rights.

/** The hand of the test: what the owner does in the Homey app, and what the hub reports. */
async function hand<T = unknown>(action: string, body: unknown = {}): Promise<T> {
  return (await (await fetch(`http://127.0.0.1:${CONTROL_PORT}/${action}`, { method: 'POST', body: JSON.stringify(body) })).json()) as T;
}

/** A browser of its own, as another device has; collects what must never happen. */
async function device(browser: Browser, path = '/', viewport = { width: 1440, height: 900 }, init?: () => void) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  if (init) await page.addInitScript(init);
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('request', (request) => { if (new URL(request.url()).hostname !== 'localhost') problems.push(`request to ${request.url()}`); });
  await page.addInitScript(() => {
    (window as unknown as { violations: string[] }).violations = [];
    document.addEventListener('securitypolicyviolation', (event) => (window as unknown as { violations: string[] }).violations.push(`${event.violatedDirective} ${event.blockedURI}`));
  });
  await page.goto(path);
  return { page, context, problems, violations: () => page.evaluate(() => (window as unknown as { violations: string[] }).violations) };
}

async function pair(page: Page, role: 'use' | 'edit', name: string): Promise<void> {
  const { code } = await hand<{ code: string }>('code', { role });
  await page.getByRole('textbox', { name: 'Naam van dit apparaat' }).fill(name);
  await page.getByRole('textbox', { name: 'Code' }).fill(code);
  await page.getByRole('button', { name: 'Koppelen' }).click();
  await expect(page.getByText('Lokaal verbonden')).toBeVisible();
}

/** Without the rooms, which stand after them. */
const boards = (page: Page) => page.locator('mh-rail .boards button').allTextContents().then((names) => names.map((name) => name.trim()).filter((name) => name !== 'Kamers'));
const lampOf = (page: Page) => page.locator('mh-light-tile').first().locator('[role="button"]');

async function closeAll(page: Page): Promise<void> {
  const open = page.locator('mh-sheet[open]');
  for (let left = await open.count(); left > 0; left -= 1) {
    await page.keyboard.press('Escape');
    await expect(open).toHaveCount(left - 1);
  }
}

test.beforeEach(async () => {
  await hand('refuse', { on: false });
  await hand('unflow');
  await hand('reset');
  for (const { name } of await hand<{ name: string }[]>('devices')) await hand('remove', { name });
  await hand('stop');
  await hand('start');
});

test('pairing, controlling and following what happens elsewhere', async ({ browser }) => {
  const d = await device(browser);
  await expect(d.page.getByRole('heading', { name: 'Koppel dit apparaat' })).toBeVisible();
  await expect(d.page.getByText('API-sleutel')).toHaveCount(0);
  // a wrong code is said, and does nothing
  await d.page.getByRole('textbox', { name: 'Code' }).fill('000000');
  await d.page.getByRole('button', { name: 'Koppelen' }).click();
  await expect(d.page.getByText('Deze code klopt niet of is verlopen.')).toBeVisible();
  await pair(d.page, 'edit', 'Tablet');
  expect(await hand('devices')).toMatchObject([{ name: 'Tablet', role: 'edit' }]);

  // a lamp, and one that is turned elsewhere
  const lamp = lampOf(d.page);
  const before = await lamp.getAttribute('aria-pressed');
  await lamp.click();
  await expect(lamp).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true');
  const other = await device(browser);
  await pair(other.page, 'use', 'Telefoon');
  await expect(lampOf(other.page)).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true');
  await lampOf(other.page).click();
  await expect(lamp).toHaveAttribute('aria-pressed', before ?? 'false');

  // the hub refuses: the tile turns back and it is said
  await hand('refuse', { on: true });
  await lamp.click();
  await expect(d.page.getByText(/reageerde niet.$/)).toBeVisible();
  await expect(lamp).toHaveAttribute('aria-pressed', before ?? 'false');
  await hand('refuse', { on: false });

  // it opens by itself the next time, and nothing of the hub stays in the storage of the browser
  await d.page.reload();
  await expect(d.page.getByText('Lokaal verbonden')).toBeVisible();
  const stored = await d.page.evaluate(() => JSON.stringify(localStorage) + document.cookie);
  expect(stored).not.toContain('mh_device');
  // a refused command is the only thing a browser may complain about
  expect(d.problems.filter((text) => !text.includes('502') && !text.includes('403'))).toEqual([]);
  expect([await d.violations(), await other.violations()]).toEqual([[], []]);
  await d.context.close();
  await other.context.close();
});

test('a scanned code: one tap, and the dashboard is there', async ({ browser }) => {
  const { code } = await hand<{ code: string }>('code', { role: 'edit' });
  const d = await device(browser, `/#pair=${code}`);
  await expect(d.page.getByText('De code is gescand.')).toBeVisible();
  expect(new URL(d.page.url()).hash).toBe('');
  await expect(d.page.getByRole('textbox')).toHaveCount(1);
  await expect(d.page.getByRole('textbox', { name: 'Naam van dit apparaat' })).toHaveValue('Laptop');
  await d.page.getByRole('button', { name: 'Koppelen' }).dblclick();
  await expect(d.page.getByText('Lokaal verbonden')).toBeVisible();
  expect(await hand('devices')).toMatchObject([{ name: 'Laptop', role: 'edit' }]);
  expect(await d.page.evaluate(() => JSON.stringify(localStorage))).not.toContain(code);

  // the same code on another device: it was used
  const late = await device(browser, `/#pair=${code}`);
  await late.page.getByRole('button', { name: 'Koppelen' }).click();
  await expect(late.page.getByRole('heading', { name: 'Deze code werkt niet meer' })).toBeVisible();
  const next = await hand<{ code: string }>('code', { role: 'use' });
  // a device that is paired opens, and the code is still good
  await d.page.goto('about:blank');
  await d.page.goto(`/#pair=${next.code}`);
  await expect(d.page.getByText('Lokaal verbonden')).toBeVisible();
  // typed over
  await late.page.getByRole('button', { name: 'Code typen' }).click();
  await late.page.getByRole('textbox', { name: 'Code' }).fill(next.code);
  await late.page.getByRole('button', { name: 'Koppelen' }).click();
  await expect(late.page.getByText('Lokaal verbonden')).toBeVisible();
  expect(await hand('devices')).toMatchObject([{ name: 'Laptop', role: 'edit' }, { name: 'Laptop', role: 'use' }]);

  // scanned again in the tab where the pair screen is open
  const open = await device(browser);
  await expect(open.page.getByRole('heading', { name: 'Koppel dit apparaat' })).toBeVisible();
  const third = await hand<{ code: string }>('code', { role: 'use' });
  await open.page.evaluate((hash) => { window.location.hash = hash; }, `#pair=${third.code}`);
  await open.page.getByRole('button', { name: 'Koppelen' }).click();
  await expect(open.page.getByText('Lokaal verbonden')).toBeVisible();

  expect([await d.violations(), await late.violations(), await open.violations()]).toEqual([[], [], []]);
  for (const each of [d, late, open]) {
    expect(each.problems.filter((text) => !text.includes('403'))).toEqual([]);
    await each.context.close();
  }
});

test('too many wrong codes: the scanned one is kept to try again', async ({ browser }) => {
  const { code } = await hand<{ code: string }>('code', { role: 'use' });
  const d = await device(browser, `/#pair=${code}`, { width: 390, height: 844 });
  for (let i = 0; i < 5; i += 1) await d.page.evaluate(async (wrong) => { await fetch('api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: wrong, name: 'x' }) }); }, code === '999999' ? '888888' : '999999');
  await d.page.getByRole('button', { name: 'Koppelen' }).click();
  await expect(d.page.getByText('Te vaak een verkeerde code.')).toBeVisible();
  await expect(d.page.getByRole('button', { name: 'Opnieuw proberen' })).toBeVisible();
  // nothing sticks out on a phone
  expect(await d.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await d.context.close();
});

test('a smart display without a keyboard: the code is tapped on the page itself, with real touches', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1024, height: 600 }, screen: { width: 1024, height: 600 }, hasTouch: true });
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await page.goto('/');
  const field = page.getByRole('textbox', { name: 'Code' });
  const digits = page.getByRole('group', { name: 'Cijfers' });
  await expect(page.getByRole('listitem')).toHaveCount(3);
  await expect(digits).toHaveCount(0);
  await field.tap();
  await expect(digits).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveCount(0);
  // the keyboard of the device was told to stay away before the field got the focus, and the field keeps the focus
  await expect(field).toHaveAttribute('inputmode', 'none');
  // everything is in sight at once, and every key is large enough for a finger
  expect(await page.evaluate(() => [document.documentElement.scrollHeight - window.innerHeight, document.documentElement.scrollWidth - window.innerWidth])).toEqual([0, 0]);
  for (const key of await digits.getByRole('button').all()) {
    const box = (await key.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
  }
  const tap = async (code: string) => { for (const one of code) await digits.getByRole('button', { name: one, exact: true }).tap(); };
  const { code } = await hand<{ code: string }>('code', { role: 'use' });
  // a wrong one first; the next digit begins anew
  await tap(code === '999999' ? '888888' : '999999');
  await expect(field).toBeFocused();
  await page.getByRole('button', { name: 'Koppelen' }).tap();
  await expect(page.getByText('Deze code klopt niet of is verlopen.')).toBeVisible();
  await tap('12');
  await expect(field).toHaveValue('12');
  await digits.getByRole('button', { name: 'Laatste cijfer wissen' }).tap();
  await digits.getByRole('button', { name: 'Laatste cijfer wissen' }).tap();
  await tap(code);
  await expect(field).toHaveValue(code);
  await page.getByRole('button', { name: 'Koppelen' }).tap();
  await expect(page.getByText('Lokaal verbonden')).toBeVisible();
  expect(problems).toEqual([]);
  await context.close();
});

test('the right of a device changes while its page is open', async ({ browser }) => {
  const d = await device(browser);
  await pair(d.page, 'use', 'Tablet');
  const edit = d.page.locator('mh-rail').getByRole('button', { name: 'Bewerken' });
  await expect(edit).toHaveCount(0);
  await hand('role', { name: 'Tablet', role: 'edit' });
  await expect(edit).toBeVisible();
  await edit.click();
  await expect(d.page.getByRole('button', { name: 'Sectie toevoegen' }).first()).toBeVisible();
  // taken back in the middle of it
  await hand('role', { name: 'Tablet', role: 'use' });
  await expect(d.page.getByRole('button', { name: 'Sectie toevoegen' })).toHaveCount(0);
  await expect(edit).toHaveCount(0);
  await d.context.close();
});

test('high contrast switched on while the device could only use can be switched off after it may edit', async ({ browser }) => {
  const d = await device(browser);
  await pair(d.page, 'use', 'Tablet');
  const look = () => d.page.evaluate(() => document.documentElement.dataset['look']);
  const helder = d.page.getByRole('switch', { name: 'Helder: hoog contrast' });
  await d.page.getByRole('button', { name: 'Thema', exact: true }).click();
  await helder.click();
  await expect.poll(look).toBe('helder');
  await d.page.keyboard.press('Escape');
  await hand('role', { name: 'Tablet', role: 'edit' });
  await expect(d.page.locator('mh-rail').getByRole('button', { name: 'Bewerken' })).toBeVisible();
  await d.page.getByRole('button', { name: 'Thema', exact: true }).click();
  await expect(helder).toHaveAttribute('aria-checked', 'true');
  await helder.click();
  await expect.poll(look).toBe('rustig');
  expect(d.problems).toEqual([]);
  expect(await d.violations()).toEqual([]);
  await d.context.close();
});

test('the dashboards are the same on every device, at once', async ({ browser }) => {
  const laptop = await device(browser);
  const tablet = await device(browser);
  await pair(laptop.page, 'edit', 'Laptop');
  await pair(tablet.page, 'use', 'Tablet');

  // the tablet may only use it
  const rail = tablet.page.locator('mh-rail');
  await expect(rail.getByRole('button', { name: 'Thema' })).toBeVisible();
  await expect(rail.getByRole('button', { name: 'Bewerken' })).toHaveCount(0);
  await expect(tablet.page.getByRole('button', { name: /^Menu van / })).toHaveCount(0);

  // the laptop makes a dashboard; the tablet shows it
  await laptop.page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
  await laptop.page.locator('mh-rail').getByRole('button', { name: 'Nieuw' }).click();
  const dialog = laptop.page.locator('mh-name-icon-dialog.board');
  await dialog.getByRole('textbox', { name: 'Naam' }).fill('Buiten');
  await dialog.getByRole('button', { name: 'Maken' }).click();
  await laptop.page.getByRole('button', { name: 'Sectie toevoegen' }).first().click();
  const section = laptop.page.locator('mh-name-icon-dialog:not(.board)');
  await section.getByRole('textbox', { name: 'Naam' }).fill('Terras');
  await section.getByRole('button', { name: 'Toevoegen' }).click();
  await expect.poll(() => boards(tablet.page)).toEqual(['Overzicht', 'Buiten']);
  await rail.getByRole('button', { name: 'Buiten' }).click();
  await expect(tablet.page.locator('mh-section h2 .title')).toHaveText('Terras');

  // the tablet follows the house; the laptop may choose a look of its own
  await laptop.page.getByRole('button', { name: 'Klaar' }).click();
  await laptop.page.locator('mh-rail').getByRole('button', { name: 'Thema' }).click();
  await laptop.page.getByRole('radiogroup', { name: 'Voor wie' }).getByRole('radio', { name: 'Dit apparaat' }).click();
  await laptop.page.getByRole('radio', { name: 'Donker' }).click();
  await expect(laptop.page.locator('html')).toHaveAttribute('data-mode', 'dark');
  await expect(tablet.page.locator('html')).toHaveAttribute('data-mode', 'light');
  await laptop.page.keyboard.press('Escape');

  // and it is all still there when the app on the hub starts again
  await hand('stop');
  await expect(tablet.page.getByText('Geen verbinding').first()).toBeVisible({ timeout: 20_000 });
  await hand('start');
  await expect(tablet.page.getByText('Lokaal verbonden')).toBeVisible({ timeout: 20_000 });
  await laptop.page.reload();
  await expect.poll(() => boards(laptop.page)).toEqual(['Overzicht', 'Buiten']);
  await laptop.context.close();
  await tablet.context.close();
});

/** What a page of 1.8.1 knows, and what it leaves out when it saves: the texts with values. */
const KNEW_1_8_1 = [
  'widget', 'widget:weather', 'widget:energy', 'widget:calendar', 'widget:mood', 'widget:logic', 'widget:care', 'widget:people', 'widget:timeline', 'widget:chart',
  'house:mower', 'house:fridge', 'house:cooking', 'house:humidity', 'house:camera', 'phone-size', 'smart', 'free-layout',
];
const LEFT_OUT = ['greeting', 'title', 'counter', 'nameText', 'lineText', 'values', 'themeSlots', 'houseSlots'];

test('texts with values stay when a page of 1.8.1 that is still open somewhere saves the dashboards', async ({ browser }) => {
  const laptop = await device(browser);
  const old = await device(browser);
  await pair(laptop.page, 'edit', 'Laptop');
  await pair(old.page, 'edit', 'Tablet');
  let said = '';
  await old.page.route('**/api/layouts', async (route) => {
    if (route.request().method() !== 'PUT') { await route.continue(); return; }
    const body = JSON.parse(route.request().postData()!) as Record<string, unknown>;
    said = JSON.stringify({ ...body, knows: KNEW_1_8_1 }, function (this: Record<string, unknown>, key, value: unknown) {
      // the title of a note is among its settings, which every page knows
      return LEFT_OUT.includes(key) && !(key === 'title' && 'text' in this) ? undefined : value;
    });
    await route.continue({ postData: said });
  });
  const texts = async (page: Page) => {
    await expect(page.locator('mh-dashboard mh-header h1')).toHaveText(/^Goede\S+\. Het is \d?\d:\d\d op .*, buiten [\d,−]+°, de accu staat op \d+%/);
    await expect(page.locator('mh-dashboard mh-section h2 .title', { hasText: /^Licht: \d van \d aan$/ })).toBeVisible();
    await expect(page.locator('mh-dashboard mh-section h2 .title', { hasText: /^Buiten [\d,−]+ °C, en het/ })).toBeVisible();
    await expect(page.locator('mh-dashboard mh-hero h2 .title')).toHaveText(/^De accu van het hele huis om \d?\d:\d\d: \d+%$/);
    await expect(page.locator('mh-dashboard mh-hero .line')).toHaveText(/^Buiten [\d,−]+ °C, en over is op dit moment/);
    await expect(page.locator('mh-dashboard mh-widget-tile .text')).toContainText('De accu is op');
  };
  await addTexts(laptop.page, ['Sensor 5', 'Accu 1']);
  await texts(old.page);

  // the old page changes something of its own
  await old.page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
  await old.page.locator('mh-light-tile').first().getByRole('button', { name: /menu openen$/ }).click();
  await old.page.getByRole('menuitem', { name: 'Tegel instellen…' }).click();
  await old.page.locator('mh-tile-panel').getByRole('textbox', { name: 'Naam op de tegel' }).fill('Buitenkeuken');
  await expect(laptop.page.locator('mh-light-tile').first()).toContainText('Buitenkeuken');
  // it really said nothing of them
  expect(said).toContain('Buitenkeuken');
  expect(said).not.toMatch(/\{(?:greeting|buiten|accu|value|line|on|net)\b/);
  await texts(laptop.page);
  // and they are kept on the hub, not only on this page
  await laptop.page.reload();
  await expect(laptop.page.locator('mh-light-tile').first()).toContainText('Buitenkeuken');
  await texts(laptop.page);
  expect([laptop.problems, await laptop.violations(), await old.violations()]).toEqual([[], [], []]);
  await laptop.context.close();
  await old.context.close();
});

/** What it leaves out as well: every photo and album. */
const PHOTOS_LEFT_OUT = [...LEFT_OUT, 'backdrop', 'roomPhotos', 'albums', 'photo'];

interface App extends HTMLElement { controller: { edit(edit: LayoutEdit): boolean }; state: { layout: HubLayout }; store: Store }

test('every photo and album stays when a page of 1.8.1 that is still open somewhere saves the dashboards', async ({ browser }) => {
  const laptop = await device(browser);
  const old = await device(browser);
  await pair(laptop.page, 'edit', 'Laptop');
  await pair(old.page, 'edit', 'Tablet');
  let said = '';
  await old.page.route('**/api/layouts', async (route) => {
    if (route.request().method() !== 'PUT') { await route.continue(); return; }
    const body = JSON.parse(route.request().postData()!) as Record<string, unknown>;
    said = JSON.stringify({ ...body, knows: KNEW_1_8_1 }, (key, value: unknown) => (PHOTOS_LEFT_OUT.includes(key) ? undefined : value));
    await route.continue({ postData: said });
  });
  await addPhotos(laptop.page, { avondmeer: { width: 1200, height: 800 }, strand: { width: 600, height: 900, colours: ['#9cc9ee', '#fffdf6'] } });

  // one in every place there is
  const chosen = await laptop.page.evaluate(() => {
    const app = document.querySelector<App>('mh-app')!;
    // the overview arranges itself until somebody changes something
    app.controller.edit({ type: 'set-section', dashboardId: 'overview', sectionId: 'type:lights', name: 'Lampen', icon: null });
    const section = app.state.layout.dashboards[0]!.sections!.find(({ id }) => id === 'type:lights')!;
    const photo = (name: string) => ({ file: `asset:${name}` as const, focus: [30, 60] as [number, number], phone: true });
    const roomId = Object.values(app.store.getSnapshot()!.zones)[0]!.id;
    const edits: LayoutEdit[] = [
      { type: 'set-backdrop', dashboardId: 'overview', backdrop: photo('avondmeer'), all: photo('strand') },
      { type: 'set-section-backdrop', dashboardId: 'overview', sectionId: section.id, backdrop: photo('strand') },
      { type: 'set-tile', dashboardId: 'overview', tileId: section.tiles[0]!.id, patch: { photo: 'asset:avondmeer' } },
      { type: 'set-room-photo', roomId, photo: { file: 'asset:strand', focus: [50, 50] } },
      { type: 'set-album', album: { id: 'a-zomer', name: 'Zomer', photos: ['asset:strand', 'asset:avondmeer'] } },
    ];
    return [edits.map((edit) => app.controller.edit(edit)), section.id, section.tiles[0]!.id, roomId] as const;
  });
  expect(chosen[0]).toEqual([true, true, true, true, true]);
  const photos = (page: Page) => page.evaluate(([section, tile, room]) => {
    const { dashboards, backdrop, roomPhotos, albums } = document.querySelector<App>('mh-app')!.state.layout;
    const own = dashboards[0]!.sections?.find(({ id }) => id === section);
    return { board: dashboards[0]!.backdrop, house: backdrop, section: own?.backdrop, tile: own?.tiles.find(({ id }) => id === tile)?.photo, room: roomPhotos?.[room], albums };
  }, [chosen[1], chosen[2], chosen[3]] as const);
  const behind = (page: Page) => page.locator('mh-dashboard mh-backdrop mh-photo img.shown').first();
  const all = await photos(laptop.page);
  expect(Object.values(all).filter((one) => one === undefined)).toEqual([]);
  expect(all.albums).toEqual([{ id: 'a-zomer', name: 'Zomer', photos: ['asset:strand', 'asset:avondmeer'] }]);
  await expect.poll(() => photos(old.page)).toEqual(all);

  // the old page changes something of its own
  await old.page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
  await old.page.locator('mh-light-tile').first().getByRole('button', { name: /menu openen$/ }).click();
  await old.page.getByRole('menuitem', { name: 'Tegel instellen…' }).click();
  await old.page.locator('mh-tile-panel').getByRole('textbox', { name: 'Naam op de tegel' }).fill('Buitenkeuken');
  await expect(laptop.page.locator('mh-light-tile').first()).toContainText('Buitenkeuken');
  // it really said nothing of them
  expect(said).toContain('Buitenkeuken');
  expect(said).not.toContain('asset:');
  // and they are kept on the hub, that serves each itself, not only on this page
  await laptop.page.reload();
  await expect(laptop.page.locator('mh-light-tile').first()).toContainText('Buitenkeuken');
  expect(await photos(laptop.page)).toEqual(all);
  await expect(behind(laptop.page)).toHaveAttribute('src', /^\/api\/file\/[\w-]+$/);
  expect(await behind(laptop.page).getAttribute('src')).toBe(await addressOf(laptop.page, 'avondmeer'));
  expect([laptop.problems, old.problems, await laptop.violations(), await old.violations()]).toEqual([[], [], [], []]);
  await laptop.context.close();
  await old.context.close();
});

/** What it leaves out as well: the template of a tile. */
const TEMPLATES_LEFT_OUT = [...PHOTOS_LEFT_OUT, 'template'];

test('a template is the same on every device; one from outside waits for a yes at home, a page of 1.8.1 takes none away, and going back to Rustig stops them all', async ({ browser }) => {
  const laptop = await device(browser);
  const tablet = await device(browser);
  await pair(laptop.page, 'edit', 'Laptop');
  await pair(tablet.page, 'edit', 'Tablet');
  let said = '';
  await tablet.page.route('**/api/layouts', async (route) => {
    if (route.request().method() !== 'PUT') { await route.continue(); return; }
    const body = JSON.parse(route.request().postData()!) as Record<string, unknown>;
    said = JSON.stringify({ ...body, knows: KNEW_1_8_1 }, (key, value: unknown) => (TEMPLATES_LEFT_OUT.includes(key) ? undefined : value));
    await route.continue({ postData: said });
  });
  const words = (page: Page, at = 0) => page.locator('mh-light-tile').nth(at).locator('mh-template-face .text');
  const openTemplates = async (page: Page) => {
    await page.locator('mh-rail').getByRole('button', { name: 'Thema' }).click();
    await page.locator('mh-theme-panel .templates-open').click();
    return page.locator('mh-templates');
  };

  await test.step('made at home, and chosen on a tile: the other screen shows it by itself', async () => {
    const list = await openTemplates(laptop.page);
    await list.getByRole('button', { name: 'Leeg sjabloon' }).click();
    const editor = laptop.page.locator('mh-template-editor');
    await editor.getByRole('tab', { name: 'Tekst' }).click();
    const area = editor.locator('textarea');
    await area.fill('<template name="Proef" for="light"><face size="small wide"><text>van het huis</text></face></template>');
    await editor.getByRole('button', { name: 'Bewaren' }).click();
    await expect(editor.getByText('Proef is bewaard.')).toBeVisible();
    await closeAll(laptop.page);
    await laptop.page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
    await laptop.page.locator('mh-light-tile').first().getByRole('button', { name: /menu openen$/ }).click();
    await laptop.page.getByRole('menuitem', { name: 'Tegel instellen…' }).click();
    const panel = laptop.page.locator('mh-tile-panel');
    await panel.locator('mh-tile-look').getByRole('button', { name: /Uiterlijk/ }).click();
    await panel.getByRole('radio', { name: /Proef/ }).click();
    for (const { page } of [laptop, tablet]) await expect(words(page)).toHaveText('van het huis');
    await closeAll(laptop.page);
    await laptop.page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
  });

  await test.step('a page of 1.8.1 that changes the tile beside it leaves the choice', async () => {
    await tablet.page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
    await tablet.page.locator('mh-light-tile').nth(1).getByRole('button', { name: /menu openen$/ }).click();
    await tablet.page.getByRole('menuitem', { name: 'Tegel instellen…' }).click();
    await tablet.page.locator('mh-tile-panel').getByRole('textbox', { name: 'Naam op de tegel' }).fill('Buitenkeuken');
    await expect(laptop.page.locator('mh-light-tile').nth(1)).toContainText('Buitenkeuken');
    expect(said).toContain('Buitenkeuken');
    expect(said).not.toContain('"template"');
    await closeAll(tablet.page);
    await laptop.page.reload();
    await expect(laptop.page.locator('mh-light-tile').nth(1)).toContainText('Buitenkeuken');
    for (const { page } of [laptop, tablet]) await expect(words(page)).toHaveText('van het huis');
  });

  await test.step('changed through the door it waits, and every screen shows the plain tile until somebody at home says yes', async () => {
    const door = (body: object) => hand<{ token: string; error?: string; items: { id: string; text: string }[] }>('door', { format: SHARED_FORMAT, ...body });
    const { code } = await hand<{ code: string }>('awaycode', { role: 'edit' });
    const { token } = await door({ call: 'pair', code, name: 'Telefoon' });
    const [entry] = (await door({ call: 'templates', token })).items;
    const done = await door({ call: 'templates-ops', token, ops: [{ save: { id: entry!.id, text: entry!.text.replace('van het huis', 'van onderweg') } }] });
    expect(done.error).toBeUndefined();
    for (const { page } of [laptop, tablet]) {
      await expect(page.locator('mh-light-tile').first()).not.toHaveAttribute('templated', '');
      await expect(page.locator('mh-light-tile').first()).toBeVisible();
    }
    // a yes is only said at home
    expect((await door({ call: 'templates-ops', token, ops: [{ consent: { id: entry!.id, rev: 99 } }] })).error).toBe('at-home');
    const list = await openTemplates(laptop.page);
    await expect(list.getByText('1 sjabloon wacht op je ja')).toBeVisible();
    await list.locator('li.item .row-main').click();
    await expect(list.locator('mh-template-review')).toContainText('van onderweg');
    await list.getByRole('button', { name: 'Ja, gebruiken' }).click();
    for (const { page } of [laptop, tablet]) await expect(words(page)).toHaveText('van onderweg');
  });

  await test.step('every device back to Rustig: they all stand still, until they are put on again', async () => {
    await hand('looks-reset');
    for (const { page } of [laptop, tablet]) await expect(page.locator('mh-light-tile').first()).not.toHaveAttribute('templated', '');
    const list = laptop.page.locator('mh-templates');
    await expect(list.getByText('Alle sjablonen staan stil', { exact: false })).toBeVisible();
    await list.getByRole('button', { name: 'Weer aanzetten' }).click();
    for (const { page } of [laptop, tablet]) await expect(words(page)).toHaveText('van onderweg');
  });
  // kept on the hub, not only on a page
  await tablet.page.reload();
  await expect(words(tablet.page)).toHaveText('van onderweg');
  expect([laptop.problems, tablet.problems, await laptop.violations(), await tablet.violations()]).toEqual([[], [], [], []]);
  await laptop.context.close();
  await tablet.context.close();
});

test('a widget made in the workbench goes into the house as made there, on every device; over a whole screen it stays so when a page of 1.8.1 saves the dashboards, and one that draws tiles does so on all of them', async ({ browser }) => {
  const laptop = await device(browser);
  await pair(laptop.page, 'edit', 'Laptop');
  await laptop.page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
  await laptop.page.getByRole('button', { name: 'Tegel toevoegen' }).first().click();
  await laptop.page.locator('mh-add-panel').getByRole('radio', { name: 'Widgets' }).click();
  await laptop.page.locator('mh-add-panel').getByRole('button', { name: 'Nieuwe widget maken' }).click();
  const bench = laptop.page.locator('mh-workbench');
  await bench.locator('.starters button').filter({ hasText: 'Heel dashboard' }).click();
  await expect(bench.locator('.log li').filter({ hasText: /klaar na/ })).toHaveCount(1);
  await bench.getByRole('button', { name: 'Installeren in dit huis' }).click();
  await expect(laptop.page.locator('mh-snackbar')).toContainText('staat bij de eigen widgets');
  const kept = JSON.stringify(await hand('setting', { key: 'sharedWidgets' }));
  expect(kept).toContain('"mijn-widget"');
  expect(kept).toContain('"house"');

  const old = await device(browser);
  await pair(old.page, 'edit', 'Tablet');
  let said = '';
  await old.page.route('**/api/layouts', async (route) => {
    if (route.request().method() !== 'PUT') { await route.continue(); return; }
    const body = JSON.parse(route.request().postData()!) as { layouts: Record<string, HubLayout> };
    said = JSON.stringify({ ...body, layouts: Object.fromEntries(Object.entries(body.layouts).map(([homey, layout]) => [homey, asOlderPage(layout)])), knows: KNEW_1_8_1 });
    await route.continue({ postData: said });
  });
  await old.page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
  await old.page.getByRole('button', { name: 'Tegel toevoegen' }).first().click();
  await old.page.locator('mh-add-panel').getByRole('radio', { name: 'Widgets' }).click();
  await expect(old.page.locator('mh-own-widgets [data-own="mijn-widget"]')).toContainText('Gemaakt in dit huis');

  // a dashboard with it over the whole screen
  const edit = (page: Page, change: LayoutEdit) => page.evaluate((change) => document.querySelector<App>('mh-app')!.controller.edit(change), change);
  const spec = { kind: 'widget' as const, id: 'w-whole', size: 'wide' as const, cols: 4 as const, rows: 3 as const, widget: 'own:mijn-widget', settings: {} };
  expect(await edit(laptop.page, { type: 'add-dashboard', dashboard: { id: 'd-whole', name: 'Paneel', icon: null, arrangement: { kind: 'panel', full: true, corner: 'tl' }, sections: [] } })).toBe(true);
  expect(await edit(laptop.page, { type: 'set-panel-tile', dashboardId: 'd-whole', tile: { id: 'w-whole', spec, size: 'wide', label: null, icon: null, source: 'device' } })).toBe(true);
  const arranged = (page: Page) => page.evaluate(() => document.querySelector<App>('mh-app')!.state.layout.dashboards.find(({ id }) => id === 'd-whole'));
  await expect.poll(() => arranged(old.page)).toMatchObject({ name: 'Paneel', arrangement: { full: true, corner: 'tl' }, sections: [{ tiles: [{ id: 'w-whole' }] }] });

  // the old page gives that very dashboard another name, and says nothing of how it is shown
  expect(await edit(old.page, { type: 'set-dashboard', dashboardId: 'd-whole', name: 'Hal', icon: null })).toBe(true);
  await expect.poll(() => arranged(laptop.page)).toMatchObject({ name: 'Hal', arrangement: { kind: 'panel', full: true, corner: 'tl' } });
  expect(said).toContain('"Hal"');
  expect(said).not.toMatch(/"(?:full|corner)":/);
  await laptop.page.reload();
  await laptop.page.locator('mh-rail').getByRole('button', { name: 'Hal' }).click();
  await expect(laptop.page.locator('mh-dashboard mh-corner-button')).toHaveCount(1);
  await expect(laptop.page.locator('mh-rail')).toHaveCount(0);
  await expect(laptop.page.frameLocator('mh-dashboard mh-own-widget iframe').locator('.time')).toHaveText(/^\d\d:\d\d$/);

  // one that draws the lamps, taken in and chosen on the laptop: the other page has it by itself, and so has the hub
  const lamps = {
    format: 'expressive-home-widget', version: 2, id: 'lamp-words', name: 'Lampwoord', widgetVersion: '1.0.0', permissions: [], draws: { kinds: ['light'] }, sizes: { cols: [1, 4], rows: [1, 3] }, settings: [], html: '<b></b>', css: '',
    js: "function onHomeyReady(Homey) { const show = () => { const tile = Homey.tile.get(); if (tile) document.querySelector('b').textContent = 'getekend: ' + tile.name; }; Homey.on('tile', show); show(); Homey.ready(); }",
  };
  const lampIn = (page: Page) => page.locator('mh-dashboard mh-light-tile').first();
  await laptop.page.goto('/');
  await expect(lampIn(laptop.page)).toBeVisible();
  await closeAll(old.page);
  await expect(lampIn(old.page)).toBeVisible();
  await expect(old.page.locator('mh-tile-widget')).toHaveCount(0);
  await laptop.page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
  await laptop.page.getByRole('button', { name: 'Tegel toevoegen' }).first().click();
  const add = laptop.page.locator('mh-add-panel');
  await add.getByRole('radio', { name: 'Widgets' }).click();
  await add.getByRole('button', { name: 'Widget toevoegen' }).click();
  await add.locator('mh-own-widgets textarea').fill(JSON.stringify(lamps));
  await add.getByRole('button', { name: 'Toevoegen', exact: true }).click();
  await add.locator('mh-own-widgets').getByRole('button', { name: /^Kiezen in Thema/ }).click();
  await laptop.page.locator('mh-theme-panel mh-template-kinds [data-kind="light"]').getByRole('radio', { name: /Lampwoord/ }).click();
  await closeAll(laptop.page);
  await laptop.page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
  await old.page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
  for (const { page } of [laptop, old]) {
    // only what is in sight has a frame, and each of these pages stands where it was arranged last
    await lampIn(page).scrollIntoViewIfNeeded();
    await expect(lampIn(page).locator('.tile.by-widget')).toHaveCount(1);
    await expect(lampIn(page).frameLocator('mh-tile-widget iframe').locator('b')).toHaveText(/^getekend: ./);
  }
  expect(JSON.stringify(await hand('setting', { key: 'sharedWidgets' }))).toMatch(/faces.{0,8}:\{.{0,2}light.{0,8}lamp-words/);
  expect([laptop.problems, old.problems, await laptop.violations(), await old.violations()]).toEqual([[], [], [], []]);
  await laptop.context.close();
  await old.context.close();
});

test('per room and the rooms are chosen for every device, and kept', async ({ browser }) => {
  const laptop = await device(browser);
  const tablet = await device(browser);
  await pair(laptop.page, 'edit', 'Laptop');
  await pair(tablet.page, 'use', 'Tablet');
  const bar = (page: Page) => page.locator('mh-rail');
  // a device that only uses it has the rooms, and nothing to choose
  await bar(tablet.page).getByRole('button', { name: 'Kamers' }).click();
  await expect(tablet.page.locator('mh-room-card').first()).toBeVisible();
  await bar(tablet.page).getByRole('button', { name: 'Instellingen' }).click();
  await expect(tablet.page.locator('mh-settings-panel').getByRole('radio', { name: 'Per kamer' })).toHaveCount(0);
  await tablet.page.keyboard.press('Escape');
  await bar(tablet.page).getByRole('button', { name: 'Overzicht' }).click();
  const perKind = await tablet.page.locator('mh-section').count();

  await bar(laptop.page).getByRole('button', { name: 'Instellingen' }).click();
  await laptop.page.locator('mh-settings-panel').getByRole('radio', { name: 'Per kamer' }).click();
  await laptop.page.locator('mh-settings-panel').getByRole('switch', { name: 'Kamers in de balk' }).click();
  await expect(bar(tablet.page).getByRole('button', { name: 'Kamers' })).toHaveCount(0);
  await expect.poll(() => tablet.page.locator('mh-section').filter({ has: tablet.page.locator('mh-light-tile') }).count()).toBeGreaterThan(1);
  expect(perKind).toBeGreaterThan(1);
  // and it is still so when the app on the hub starts again
  await hand('stop');
  await hand('start');
  await laptop.page.reload();
  await expect(laptop.page.getByText('Lokaal verbonden')).toBeVisible();
  await expect(bar(laptop.page).getByRole('button', { name: 'Kamers' })).toHaveCount(0);
  await expect.poll(() => laptop.page.locator('mh-section').filter({ has: laptop.page.locator('mh-light-tile') }).count()).toBeGreaterThan(1);
  expect([await laptop.violations(), await tablet.violations()]).toEqual([[], []]);
  await laptop.context.close();
  await tablet.context.close();
});

test('a device that the owner takes away is out at once, and can be paired again', async ({ browser }) => {
  const d = await device(browser);
  await pair(d.page, 'edit', 'Oude tablet');
  await hand('remove', { name: 'Oude tablet' });
  await expect(d.page.getByText('Dit apparaat is losgekoppeld.')).toBeVisible();
  await d.page.reload();
  await expect(d.page.getByRole('heading', { name: 'Koppel dit apparaat' })).toBeVisible();
  await pair(d.page, 'use', 'Oude tablet');

  // and it can take itself away
  await d.page.getByRole('button', { name: 'Instellingen' }).click();
  await expect(d.page.getByText('Dit apparaat mag alleen gebruiken.')).toBeVisible();
  await d.page.getByRole('button', { name: 'Dit apparaat ontkoppelen' }).click();
  await d.page.locator('mh-settings-panel mh-dialog').getByRole('button', { name: 'Ontkoppelen' }).click();
  await expect(d.page.getByRole('heading', { name: 'Koppel dit apparaat' })).toBeVisible();
  expect(await hand('devices')).toEqual([]);
  await d.context.close();
});

test('"Nu proberen" works, and the page follows afterwards as it did before', async ({ browser }) => {
  const d = await device(browser);
  await pair(d.page, 'edit', 'Tablet');
  const lamp = lampOf(d.page);
  for (const moment of ['while it is away', 'when it is back']) {
    await hand('stop');
    await expect(d.page.getByText('Geen verbinding').first()).toBeVisible({ timeout: 20_000 });
    if (moment === 'when it is back') await hand('start');
    await d.page.getByRole('button', { name: 'Nu proberen' }).click();
    if (moment === 'while it is away') {
      await d.page.waitForTimeout(500);
      await hand('start');
    }
    await expect(d.page.getByText('Lokaal verbonden')).toBeVisible({ timeout: 20_000 });
    // a lamp that is turned on another device
    const other = await device(browser);
    await pair(other.page, 'use', 'Telefoon');
    const before = await lamp.getAttribute('aria-pressed');
    await lampOf(other.page).click();
    await expect(lamp).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true');
    await hand('remove', { name: 'Telefoon' });
    await other.context.close();
  }
  await d.context.close();
});

test('letters that are typed stay, also when they are saved meanwhile, and are one step to undo', async ({ browser }) => {
  const laptop = await device(browser);
  const tablet = await device(browser);
  await pair(laptop.page, 'edit', 'Laptop');
  await pair(tablet.page, 'use', 'Tablet');
  let puts = 0;
  laptop.page.on('request', (request) => { if (request.method() === 'PUT') puts += 1; });
  await laptop.page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
  await laptop.page.locator('mh-light-tile').first().getByRole('button', { name: /menu openen$/ }).click();
  await laptop.page.getByRole('menuitem', { name: 'Tegel instellen…' }).click();
  const field = laptop.page.locator('mh-tile-panel').getByRole('textbox', { name: 'Naam op de tegel' });
  await field.click();
  await field.pressSequentially('Buitenkeuken links', { delay: 60 });
  await expect(field).toHaveValue('Buitenkeuken links');
  await expect(tablet.page.locator('mh-light-tile').first()).toContainText('Buitenkeuken links');
  // not one for every letter
  expect(puts).toBeLessThan(10);
  await expect(field).toHaveValue('Buitenkeuken links');
  await laptop.page.keyboard.press('Escape');
  await expect(field).toBeHidden();
  await laptop.page.locator('mh-edit-bar').getByRole('button', { name: /Ongedaan/ }).click();
  await expect(laptop.page.locator('mh-light-tile').first()).not.toContainText('Buitenkeuken');
  await expect(tablet.page.locator('mh-light-tile').first()).not.toContainText('Buitenkeuken');
  await laptop.context.close();
  await tablet.context.close();
});

test('a device that is paired again shows what the others made meanwhile, and leaves it be', async ({ browser }) => {
  const laptop = await device(browser);
  const tablet = await device(browser);
  await pair(laptop.page, 'edit', 'Laptop');
  await pair(tablet.page, 'edit', 'Tablet');
  const make = async (page: Page, name: string) => {
    await page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
    await page.locator('mh-rail').getByRole('button', { name: 'Nieuw', exact: true }).click();
    const dialog = page.locator('mh-name-icon-dialog.board');
    await dialog.getByRole('textbox', { name: 'Naam' }).fill(name);
    await dialog.getByRole('button', { name: 'Maken' }).click();
    await page.locator('mh-edit-bar').getByRole('button', { name: 'Klaar' }).click();
  };
  await make(laptop.page, 'Oud');
  await expect.poll(() => boards(tablet.page)).toEqual(['Overzicht', 'Oud']);
  await hand('remove', { name: 'Tablet' });
  await expect(tablet.page.getByText('Dit apparaat is losgekoppeld.')).toBeVisible();
  await make(laptop.page, 'Nieuw werk');
  await pair(tablet.page, 'edit', 'Tablet');
  await expect.poll(() => boards(tablet.page)).toEqual(['Overzicht', 'Oud', 'Nieuw werk']);
  await make(tablet.page, 'Van de tablet');
  await expect.poll(() => boards(laptop.page)).toEqual(['Overzicht', 'Oud', 'Nieuw werk', 'Van de tablet']);
  await laptop.context.close();
  await tablet.context.close();
});

test('a flow that was made after the app started is there for who opens the page', async ({ browser }) => {
  const d = await device(browser);
  await pair(d.page, 'edit', 'Laptop');
  // ordinary flows are only offered with a key
  await hand('flowkey');
  await hand('flow', { name: 'Nieuwe flow' });
  // what was read a moment ago is not read again at once
  await d.page.waitForTimeout(10_500);
  await d.page.reload();
  await expect(d.page.locator('mh-flow-tile').filter({ hasText: 'Nieuwe flow' })).toHaveCount(1);
  await d.context.close();
});

test('the settings in the Homey app take a key, and keep the focus where it is', async ({ page }) => {
  const texts = (JSON.parse(readFileSync('homey-app/locales/nl.json', 'utf8')) as { settings: Record<string, string> }).settings;
  await page.route('**/settings-page', (route) => route.fulfill({ contentType: 'text/html', body: readFileSync('homey-app/settings/index.html', 'utf8') }));
  await page.route('**/homey.js', (route) => route.fulfill({ contentType: 'text/javascript', body: `
    const texts = ${JSON.stringify(texts)};
    window.asked = [];
    window.flowKey = 'none';
    window.answer = 'no-right';
    window.devices = [{ id: 'a1', name: '<b>Tablet</b>', role: 'use', lastSeen: '2026-11-23T10:00:00.000Z' }];
    window.hasCameras = true;
    addEventListener('load', () => {
      for (const element of document.querySelectorAll('[data-i18n]')) element.textContent = texts[element.dataset.i18n.replace('settings.', '')];
      onHomeyReady({
        __: (key, tokens) => (texts[key.replace('settings.', '')] ?? key).replace('__name__', tokens?.name ?? ''),
        ready() {}, alert() {}, confirm: (text, icon, done) => { window.question = text; done(null, true); },
        api(method, path, body, done) {
          window.asked.push([method, path, body]);
          if (path === '/state') done(null, { running: true, connected: true, address: 'http://192.168.1.20:8790', devices: window.devices, hasCameras: window.hasCameras, flowKey: window.flowKey, buttons: [], codes: { scan: { open: null, used: null }, here: { open: null, used: null } } });
          else if (path === '/code') done(null, { code: '123456', role: 'edit', serial: 'x', expiresAt: Date.now() + 600000, address: null, link: null, qr: null });
          else if (path === '/flow-key' && method === 'POST') { if (window.answer === 'works') window.flowKey = 'works'; done(null, { result: window.answer }); }
          else if (path === '/flow-key') { window.flowKey = 'none'; done(null, true); }
          else { window.devices = []; done(null, true); }
        },
      });
    });` }));
  // Homey styles its buttons; what is hidden stays hidden
  await page.addInitScript(() => addEventListener('DOMContentLoaded', () => { const style = document.createElement('style'); style.textContent = '[class^="homey-button"] { display: block; }'; document.head.append(style); }));
  await page.goto('/settings-page');
  // a name is text, never markup: in the field to rename it, and in the labels
  await expect(page.locator('.device input[type="text"]')).toHaveValue('<b>Tablet</b>');
  await expect(page.locator('.device b')).toHaveCount(0);
  // a device paired before cameras came may view them, until the owner says otherwise
  await expect(page.getByRole('checkbox', { name: 'Mag <b>Tablet</b> camera’s bekijken?' })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Ontkoppelen' })).toHaveAttribute('aria-label', /<b>Tablet<\/b>/);
  // the list is only drawn anew when something changed: the focus stays where it is
  await page.getByRole('button', { name: 'Ontkoppelen' }).focus();
  await page.waitForTimeout(3500);
  await expect(page.getByRole('button', { name: 'Ontkoppelen' })).toBeFocused();
  // on a hub without cameras the right to view them is not asked
  await page.evaluate(() => { (window as unknown as { hasCameras: boolean }).hasCameras = false; });
  await expect(page.getByRole('checkbox', { name: 'Mag <b>Tablet</b> camera’s bekijken?' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Ontkoppelen' })).toBeFocused();
  // nothing is made while nobody asks for it
  expect(await page.evaluate(() => (window as unknown as { asked: unknown[] }).asked.some((a) => (a as string[])[1] === '/code'))).toBe(false);
  await page.getByRole('button', { name: 'Ontkoppelen' }).click();
  await expect(page.locator('#code')).toHaveText('123 456');
  expect(await page.evaluate(() => (window as unknown as { asked: unknown[] }).asked.some((a) => (a as string[])[1] === '/devices/a1'))).toBe(true);
  expect(await page.evaluate(() => (window as unknown as { asked: unknown[] }).asked.find((a) => (a as string[])[1] === '/code'))).toEqual(['POST', '/code', { slot: 'scan' }]);

  // the key for flows: one that is refused is said and stays to be looked at, one that works is gone from the page
  await page.getByRole('radio', { name: /^Alleen flows starten/ }).check();
  const key = page.getByLabel('Plak hier de nieuwe sleutel');
  await expect(page.getByText('Nu: geen sleutel.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sleutel verwijderen' })).toBeHidden();
  await key.fill('een-sleutel-zonder-recht');
  // with the keyboard: a click on a button does not focus it in every browser
  await page.getByRole('button', { name: 'Bewaren' }).focus();
  await page.keyboard.press('Enter');
  const result = page.locator('#keyResult');
  await expect(result).toHaveText('Deze sleutel mag geen flows starten. Maak er een met het recht Flows starten.');
  await expect(key).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: 'Bewaren' })).toBeFocused();
  await expect(key).toHaveValue('een-sleutel-zonder-recht');
  await page.evaluate(() => { (window as unknown as { answer: string }).answer = 'works'; });
  await key.fill('een-goede-sleutel');
  await key.press('Enter');
  await expect(page.getByText('Nu: een sleutel die alleen flows mag starten.', { exact: false })).toBeVisible();
  await expect(key).toHaveValue('');
  await expect(result).toHaveText('De sleutel is bewaard.');
  await expect(key).toHaveAttribute('aria-invalid', 'false');
  await expect(page.getByText('my.homey.app')).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as { asked: unknown[] }).asked.filter((a) => (a as string[])[1] === '/flow-key'))).toEqual([['POST', '/flow-key', { key: 'een-sleutel-zonder-recht' }], ['POST', '/flow-key', { key: 'een-goede-sleutel' }]]);
  await page.getByRole('button', { name: 'Sleutel verwijderen' }).click();
  await expect(page.getByText('Nu: geen sleutel.', { exact: false })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { question: string }).question)).toContain('verwijder hem daar ook');
  await expect(result).toHaveText('');
  // the focus goes to the choice that is now true
  await expect(page.getByRole('radio', { name: /^Geen sleutel/ })).toBeChecked();
  await expect(page.getByRole('radio', { name: /^Geen sleutel/ })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Sleutel verwijderen' })).toBeHidden();
});

test('flows start with a key that only the hub has, and the page follows what may be done', async ({ browser }) => {
  const d = await device(browser);
  await pair(d.page, 'use', 'Tablet');
  const why = d.page.getByText('De grijze flows kunnen hier niet starten.');
  const flow = d.page.locator('mh-flow-tile button').first();
  // without a key there is nothing that cannot be started
  await expect(flow).toHaveCount(0);
  await expect(why).toHaveCount(0);
  expect(await hand('flowkey', { key: 'geen sleutel' })).toEqual({ result: 'not-a-key' });
  expect(await hand('flowkey', { key: 'x'.repeat(40) })).toEqual({ result: 'refused' });
  await expect(flow).toHaveCount(0);

  expect(await hand('flowkey')).toEqual({ result: 'works' });
  await expect(flow).toBeEnabled();
  await expect(why).toHaveCount(0);
  await flow.click();
  await expect.poll(() => hand('started')).toEqual([expect.stringMatching(/^\/api\/manager\/flow\/(advanced)?flow\/[^/]+\/trigger$/)]);

  // after a restart of the app, without doing anything, it still works
  await hand('stop');
  await hand('start');
  await d.page.reload();
  await expect(d.page.getByText('Lokaal verbonden')).toBeVisible();
  await flow.click();
  await expect.poll(async () => (await hand<string[]>('started')).length).toBe(2);
  expect(await d.page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]))).not.toContain('aaaaaaaa-bbbb');

  // the owner takes the key away in Homey itself
  const before = [...d.problems];
  await hand('revoke');
  await flow.click();
  await expect(d.page.getByText(/kon niet starten/)).toBeVisible();
  await expect(d.page.getByText('De Homey accepteert de sleutel voor flows niet meer.')).toBeVisible();
  await expect(flow).toBeDisabled();
  // a browser writes that a request was refused in its own log; nothing else
  expect([before, d.problems.filter((problem) => !/502/.test(problem)), await d.violations()]).toEqual([[], [], []]);
  await d.context.close();
});

// ----- the wall tablet -----

/** Makes a paired device a wall tablet, as somebody does it. */
async function wallTablet(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Instellingen', exact: true }).click();
  await page.getByRole('button', { name: 'Instellen', exact: true }).click();
  await page.locator('mh-wall-panel').getByRole('switch', { name: 'Rustbeeld tonen' }).click();
  await expect(page.getByText('Een flow op je Homey kan de nacht eerder aan- of uitzetten.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Wandtablet' })).toBeHidden();
}
/** Nobody touches it for two minutes. */
const silence = (page: Page) => page.evaluate(() => (document.querySelector('mh-app') as unknown as { wall: { restNow(): void } }).wall.restNow());
const rest = (page: Page) => page.locator('mh-rest-screen');

test('a flow on the hub makes it night on the wall tablet and ends it; an alarm is told', async ({ browser }) => {
  test.setTimeout(150_000);
  const d = await device(browser);
  // the middle of the day, so only the flow can make it night
  await d.page.clock.setSystemTime(new Date('2026-11-23T13:00:00'));
  await d.page.reload();
  await pair(d.page, 'use', 'Tablet');
  await wallTablet(d.page);
  await hand('night', { on: true });
  await expect(d.page.locator('html')).toHaveAttribute('data-mode', 'dark');
  // a real silence: half a minute at night
  await expect(rest(d.page).locator('.screen.night')).toBeVisible({ timeout: 45_000 });
  // one that comes later knows it too
  await d.page.reload();
  await expect(d.page.getByText('Lokaal verbonden')).toBeVisible();
  await expect(d.page.locator('html')).toHaveAttribute('data-mode', 'dark');
  await silence(d.page);
  const alarm = (value: boolean) => hand('report', { deviceId: 'device-22', capabilityId: 'alarm_generic', value });
  await alarm(true);
  await expect(rest(d.page).locator('.faint')).toHaveCount(1);
  await hand('night', { on: false });
  await expect(rest(d.page).locator('.screen.night')).toHaveCount(0);
  await expect(rest(d.page).locator('.number')).toBeVisible();
  await expect(rest(d.page).locator('.pill.alarm')).toHaveCount(1);
  await alarm(false);
  await expect(rest(d.page).locator('.pill')).toHaveCount(0);
  // it is not told to who is no wall tablet
  const laptop = await device(browser);
  await pair(laptop.page, 'edit', 'Laptop');
  await hand('night', { on: true });
  await expect(rest(d.page).locator('.screen.night')).toBeVisible();
  await expect(laptop.page.locator('html')).toHaveAttribute('data-mode', 'light');
  expect([d.problems, await d.violations(), laptop.problems]).toEqual([[], [], []]);
  await d.context.close();
  await laptop.context.close();
});

type Choice = { id: string; name: string; description?: string };
/** A card of the wall tablets, as a flow runs it. */
const card = (name: string, action: unknown) => hand<{ ok: boolean; why?: string }>('wall', { name, action });
const boardOf = (page: Page) => page.evaluate(() => (document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard') as unknown as { boardName: string }).boardName);

test('the cards of the wall tablets: a dashboard, a wake and a message reach the right tablet, also all three in a row', async ({ browser }) => {
  test.setTimeout(120_000);
  const tablet = await device(browser, '/', { width: 1280, height: 800 });
  await pair(tablet.page, 'use', 'Tablet in de hal');
  await wallTablet(tablet.page);
  const laptop = await device(browser);
  await pair(laptop.page, 'edit', 'Laptop');
  const { tablets, boards } = await hand<{ tablets: Choice[]; boards: Choice[] }>('wall-choices');
  // the stand-in for Homey speaks English
  expect(tablets.map((choice) => choice.name)).toEqual(['All wall tablets', 'Tablet in de hal (wall tablet)', 'Laptop']);
  // a device without a rest screen is no wall tablet
  expect(await card('Laptop', { do: 'wake' })).toEqual({ ok: false, why: 'not-wall' });
  await silence(tablet.page);
  await expect(rest(tablet.page)).toHaveCount(1);
  expect(await card('Tablet in de hal', { do: 'wake' })).toEqual({ ok: true });
  await expect(rest(tablet.page)).toHaveCount(0);
  const room = boards.find((choice) => choice.description !== undefined)!;
  await silence(tablet.page);
  expect(await card('Tablet in de hal', { do: 'show', board: room.id })).toEqual({ ok: true });
  await expect(rest(tablet.page)).toHaveCount(0);
  await expect(tablet.page.getByRole('heading', { name: room.name, level: 2 })).toBeVisible();
  expect(await card('Tablet in de hal', { do: 'show', board: 'gone' })).toEqual({ ok: false, why: 'unknown-board' });
  // the doorbell: all three at once, as a flow runs them one after the other
  await silence(tablet.page);
  for (const action of [{ do: 'wake' }, { do: 'show', board: boards[0]!.id }, { do: 'message', text: 'Er staat iemand aan de voordeur.', for: 30 }]) {
    expect(await card('all', action)).toEqual({ ok: true });
  }
  await expect(rest(tablet.page)).toHaveCount(0);
  await expect(tablet.page.getByRole('button', { name: /^Terug naar / })).toHaveCount(0);
  // the first dashboard of the house, in the language of the page
  await expect.poll(() => boardOf(tablet.page)).toBe('Overzicht');
  await expect(tablet.page.getByText('Er staat iemand aan de voordeur.')).toBeVisible();
  await expect(tablet.page.getByText('Bericht van een flow')).toBeVisible();
  await expect(laptop.page.getByText('Er staat iemand aan de voordeur.')).toHaveCount(0);
  await tablet.page.getByRole('button', { name: 'Oké' }).click();
  await expect(tablet.page.getByText('Er staat iemand aan de voordeur.')).toHaveCount(0);
  expect([tablet.problems, await tablet.violations(), laptop.problems, await laptop.violations()]).toEqual([[], [], [], []]);
  await tablet.context.close();
  await laptop.context.close();
});

/** Fully Kiosk with its JavaScript interface, as it is in every frame of the page: it can dim and switch the screen. */
function switchingFully(): void {
  const state = { calls: [] as string[], on: true, level: 200, bound: {} as Record<string, string> };
  (window as unknown as { fakeFully: typeof state }).fakeFully = state;
  (window as unknown as { fully: unknown }).fully = {
    getScreenBrightness: () => state.level,
    setScreenBrightness: (level: number) => { state.level = level; },
    getScreenOn: () => state.on,
    turnScreenOff: (keepAlive: boolean) => { state.calls.push(`off ${keepAlive}`); state.on = false; },
    turnScreenOn: () => { state.calls.push('on'); state.on = true; },
    bind: (event: string, code: string) => { state.bound[event] = code; },
  };
}
const switched = (page: Page) => page.evaluate(() => (window as unknown as { fakeFully: { calls: string[] } }).fakeFully.calls);
/** The power button of the tablet: the screen comes on, and Fully runs in the page what was bound to it. */
async function powerButton(page: Page): Promise<void> {
  const code = await page.evaluate(() => {
    const fake = (window as unknown as { fakeFully: { on: boolean; bound: Record<string, string> } }).fakeFully;
    fake.on = true;
    return fake.bound['screenOn'] ?? '';
  });
  expect(code).not.toBe('');
  // as Fully does it: past the rules of the page
  await page.evaluate(code);
}

test('with Fully on a wall tablet: a trial of the screen off, then off at night; on for an alarm, the power button and a flow', async ({ browser }) => {
  test.setTimeout(240_000);
  const d = await device(browser, '/', { width: 1280, height: 800 }, switchingFully);
  await pair(d.page, 'use', 'Tablet in de hal');
  await wallTablet(d.page);
  await d.page.getByRole('button', { name: 'Instellingen', exact: true }).click();
  await d.page.getByRole('button', { name: 'Instellen', exact: true }).click();
  const panel = d.page.locator('mh-wall-panel');
  await expect(panel.getByText('In flows heet deze tablet')).toBeVisible();
  await expect(panel.getByText('Tablet in de hal')).toBeVisible();
  const off = panel.getByRole('radio', { name: 'Uit' });
  await expect(off).toHaveAttribute('aria-disabled', 'true');
  await expect(panel.getByText('Komt het niet terug, druk dan op de aan-knop van de tablet')).toBeVisible();
  expect(await switched(d.page)).toEqual([]);
  // the trial: off at once, and woken by the app on the hub after a minute and a half
  await panel.getByRole('button', { name: 'Probeer het uitzetten' }).click();
  await expect.poll(() => switched(d.page)).toEqual(['off true']);
  await expect.poll(() => switched(d.page), { timeout: 110_000, intervals: [2000] }).toEqual(['off true', 'on']);
  // it counts once the screen is seen to be on a moment later; the rest screen waits meanwhile
  await expect(panel.getByText(/Werkt op deze tablet · \d+ [a-z]+/)).toBeVisible({ timeout: 10_000 });
  await off.click();
  await expect(off).toHaveAttribute('aria-checked', 'true');
  await expect(panel.getByText('Uit: aanraken maakt het scherm niet wakker.')).toBeVisible();
  await d.page.keyboard.press('Escape');
  await expect(d.page.getByRole('dialog', { name: 'Wandtablet' })).toBeHidden();
  // the night, and nobody there: off
  await hand('night', { on: true });
  await silence(d.page);
  await expect(rest(d.page).locator('.screen.night')).toBeVisible();
  await expect.poll(() => switched(d.page)).toEqual(['off true', 'on', 'off true']);
  // an alarm switches it on, and when it is over off again
  const alarm = (value: boolean) => hand('report', { deviceId: 'device-22', capabilityId: 'alarm_generic', value });
  await alarm(true);
  await expect.poll(() => switched(d.page)).toEqual(['off true', 'on', 'off true', 'on']);
  await alarm(false);
  await expect.poll(() => switched(d.page)).toEqual(['off true', 'on', 'off true', 'on', 'off true']);
  // the power button: the night picture for half a minute, then off again
  await powerButton(d.page);
  await expect(rest(d.page).locator('.screen.night')).toBeVisible();
  await d.page.waitForTimeout(5000);
  expect(await switched(d.page)).toEqual(['off true', 'on', 'off true', 'on', 'off true']);
  await expect.poll(() => switched(d.page), { timeout: 45_000, intervals: [2000] }).toEqual(['off true', 'on', 'off true', 'on', 'off true', 'off true']);
  // a flow wakes it
  expect(await card('Tablet in de hal', { do: 'wake' })).toEqual({ ok: true });
  await expect.poll(() => switched(d.page)).toEqual(['off true', 'on', 'off true', 'on', 'off true', 'off true', 'on']);
  await expect(rest(d.page)).toHaveCount(0);
  expect([d.problems, await d.violations()]).toEqual([[], []]);
  await d.context.close();
});

test('a wall tablet with another version of the app on the hub loads it when nobody is there, and rests again', async ({ browser }) => {
  const [tablet, other] = [await device(browser), await device(browser)];
  for (const { page } of [tablet, other]) {
    await page.clock.setSystemTime(new Date('2026-11-23T13:00:00'));
    await page.reload();
  }
  await pair(tablet.page, 'use', 'Tablet');
  await pair(other.page, 'use', 'Nog een');
  for (const { page } of [tablet, other]) {
    await wallTablet(page);
    await page.evaluate(() => { (window as unknown as { old: boolean }).old = true; });
  }
  await silence(tablet.page);
  await expect(rest(tablet.page)).toBeVisible();
  const old = (page: Page) => page.evaluate(() => (window as unknown as { old?: boolean }).old === true).catch(() => null);
  // the same version again: nothing happens
  await hand('stop');
  await expect(rest(tablet.page).getByText('Je Homey antwoordt niet')).toBeVisible();
  await hand('start');
  await expect(rest(tablet.page).getByText('Je Homey antwoordt niet')).toHaveCount(0, { timeout: 20_000 });
  expect(await old(tablet.page)).toBe(true);
  // another one
  await hand('stop');
  await hand('rebuild');
  await hand('start');
  await expect.poll(() => old(tablet.page), { timeout: 30_000 }).toBe(false);
  await expect(rest(tablet.page)).toBeVisible();
  await expect(rest(tablet.page).locator('.number')).toBeVisible();
  // the one in use goes on as it is
  await expect(other.page.getByText('Lokaal verbonden')).toBeVisible({ timeout: 20_000 });
  expect([await old(other.page), await rest(other.page).count()]).toEqual([true, 0]);
  await tablet.page.mouse.click(400, 400);
  await expect(rest(tablet.page)).toHaveCount(0);
  await expect(tablet.page.getByText('Lokaal verbonden')).toBeVisible();
  await tablet.context.close();
  await other.context.close();
});

/** Marks the page, so that it can be told from one that was loaded anew. */
const mark = (page: Page) => page.evaluate(() => { (window as unknown as { old: boolean }).old = true; });
const marked = (page: Page) => page.evaluate(() => (window as unknown as { old?: boolean }).old === true).catch(() => null);
const update = async (): Promise<void> => { await hand('stop'); await hand('rebuild'); await hand('start'); };
const railButton = (page: Page, name: string) => page.locator('mh-rail').getByRole('button', { name, exact: true });
const openSheet = (page: Page, window: string) => page.locator(`${window} mh-sheet[open]`);

test('a page that had stood still opens every window after an update of the app, without being loaded anew', async ({ browser }) => {
  test.setTimeout(150_000);
  const d = await device(browser);
  await pair(d.page, 'edit', 'Laptop');
  await mark(d.page);
  await expect.poll(() => d.page.evaluate(() => {
    const names = document.querySelector('meta[name="window-scripts"]')!.getAttribute('content')!.split(' ');
    const there = performance.getEntriesByType('resource').map(({ name }) => name);
    return names.filter((name) => !there.some((url) => url.endsWith(name.slice(1)))).length;
  }), { timeout: 90_000 }).toBe(0);
  await update();
  await expect(d.page.getByText('Er is een nieuwe versie')).toBeVisible({ timeout: 30_000 });
  for (const [name, window] of [['Instellingen', 'mh-settings-panel'], ['Thema', 'mh-theme-panel']] as const) {
    await railButton(d.page, name).click();
    await expect(openSheet(d.page, window)).toBeVisible();
    await d.page.keyboard.press('Escape');
    await expect(openSheet(d.page, window)).toHaveCount(0);
  }
  expect(await marked(d.page)).toBe(true);
  await d.context.close();
});

test('after an update a window that did not come yet brings the new version by itself, and opens there', async ({ browser }) => {
  const d = await device(browser);
  await pair(d.page, 'edit', 'Laptop');
  await mark(d.page);
  await update();
  await expect(d.page.getByText('Lokaal verbonden')).toBeVisible({ timeout: 30_000 });
  await railButton(d.page, 'Instellingen').click();
  await expect.poll(() => marked(d.page), { timeout: 30_000 }).toBe(false);
  await expect(openSheet(d.page, 'mh-settings-panel')).toBeVisible();
  await d.page.keyboard.press('Escape');
  await expect(openSheet(d.page, 'mh-settings-panel')).toHaveCount(0);
  await d.context.close();
});

test('while somebody arranges the dashboard the new version waits: it is told, and a button brings it', async ({ browser }) => {
  const d = await device(browser);
  await pair(d.page, 'edit', 'Laptop');
  await mark(d.page);
  await railButton(d.page, 'Bewerken').click();
  await update();
  await expect(d.page.getByText('Lokaal verbonden')).toBeVisible({ timeout: 30_000 });
  await railButton(d.page, 'Nieuw').click();
  const notice = d.page.locator('mh-snackbar[open]');
  await expect(notice).toContainText('Er is een nieuwe versie van het dashboard.');
  expect(await marked(d.page)).toBe(true);
  await notice.getByRole('button', { name: 'Vernieuwen' }).click();
  await expect.poll(() => marked(d.page), { timeout: 30_000 }).toBe(false);
  await expect(d.page.getByText('Lokaal verbonden')).toBeVisible();
  await d.context.close();
});

test('a script the hub cannot give for a while is told, and the next tap has it', async ({ browser }) => {
  const d = await device(browser);
  await pair(d.page, 'edit', 'Laptop');
  await mark(d.page);
  await hand('script', { name: 'settings-panel', there: false });
  try {
    await railButton(d.page, 'Instellingen').click();
    await expect(d.page.locator('mh-snackbar[open]')).toContainText('Dit venster kon niet worden geladen. Probeer het nog eens, of vernieuw de pagina.');
  } finally {
    await hand('script', { name: 'settings-panel', there: true });
  }
  await railButton(d.page, 'Instellingen').click();
  await expect(openSheet(d.page, 'mh-settings-panel')).toBeVisible();
  expect(await marked(d.page)).toBe(true);
  await d.context.close();
});

test('themes: the laptop chooses for the house and the phone follows; flow cards and the rescue reach every device', async ({ browser }) => {
  const laptop = await device(browser);
  await pair(laptop.page, 'edit', 'Laptop');
  const phone = await device(browser);
  await pair(phone.page, 'use', 'Telefoon');
  const look = (page: Page) => page.evaluate(() => [document.documentElement.dataset['look'], document.documentElement.dataset['mode']].join(' '));

  await laptop.page.getByRole('button', { name: 'Thema', exact: true }).click();
  await expect(laptop.page.getByRole('radio', { name: 'Hele huis' })).toHaveAttribute('aria-checked', 'true');
  await laptop.page.getByRole('radio', { name: /^Glas,/ }).click();
  await laptop.page.getByRole('radio', { name: 'Donker' }).click();
  await expect.poll(() => look(laptop.page)).toBe('glas dark');
  await expect.poll(() => look(phone.page)).toBe('glas dark');

  // the phone may only use: it says so, and the hub refuses a change sent by hand
  await phone.page.getByRole('button', { name: 'Thema', exact: true }).click();
  await expect(phone.page.getByText(/^Dit apparaat volgt het huis\./)).toBeVisible();
  await expect(phone.page.getByRole('button', { name: 'Bijstellen' })).toHaveCount(0);
  const refused = await phone.page.evaluate(async () => (await fetch('/api/looks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ops: [{ house: { theme: 'helder', seed: null, mode: 'light' } }] }) })).status);
  expect(refused).toBe(403);
  // the browser says so of that refusal, which was meant
  phone.problems.splice(0, phone.problems.length, ...phone.problems.filter((problem) => !problem.includes('403')));
  await phone.page.keyboard.press('Escape');

  // the cards of a flow
  await hand('theme', { id: 'helder' });
  await hand('mode', { mode: 'light' });
  await expect.poll(() => look(phone.page)).toBe('helder light');
  await expect.poll(() => look(laptop.page)).toBe('helder light');
  expect(await hand('theme', { id: 't-gone000000000000' })).toBe(false);

  // "Alle apparaten weer in Rustig"
  await hand('looks-reset');
  await expect.poll(() => look(phone.page)).toBe('rustig light');
  await expect.poll(() => look(laptop.page)).toBe('rustig light');

  for (const one of [laptop, phone]) {
    expect(one.problems).toEqual([]);
    expect(await one.violations()).toEqual([]);
    await one.context.close();
  }
});

test('a widget of another app, through the app with a key that may do everything, in its sandbox (a trial)', async ({ browser }) => {
  const d = await device(browser);
  await pair(d.page, 'edit', 'Laptop');
  await hand('widekey');
  await d.page.getByRole('button', { name: 'Bewerken', exact: true }).first().click();
  await d.page.getByRole('button', { name: 'Tegel toevoegen' }).first().click();
  const panel = d.page.locator('mh-add-panel');
  await panel.getByRole('radio', { name: 'Widgets' }).click();
  await panel.getByRole('button', { name: 'Weer vandaag toevoegen' }).click();
  // its setting with a search list: what is typed goes to the app on the hub, the choice stays with the tile
  const settings = d.page.locator('mh-widget-panel');
  await settings.getByLabel('Zoek Stad').fill('Utr');
  await settings.locator('[data-choice]').filter({ hasText: 'Utrecht' }).click();
  await expect(settings).toContainText('Gekozen: Utrecht');
  await settings.getByRole('button', { name: 'Sluiten' }).click();
  await d.page.getByRole('button', { name: 'Klaar' }).first().click();
  await expect(d.page.frameLocator('mh-app-widget iframe').locator('#out')).toHaveText('Vandaag in Utrecht 7 graden');
  await hand('unflowkey');
  expect(d.problems).toEqual([]);
  expect(await d.violations()).toEqual([]);
  await d.context.close();
});

test('the theme gallery is a link on the hub too, with its address to type over; nothing is fetched from it', async ({ browser }) => {
  const laptop = await device(browser);
  await pair(laptop.page, 'edit', 'Laptop');
  await laptop.page.getByRole('button', { name: 'Thema', exact: true }).click();
  await laptop.page.getByRole('button', { name: 'Thema van een ander' }).click();
  await expect(laptop.page.getByText('diments.github.io/expressive-home-themes')).toBeVisible();
  const open = laptop.page.getByRole('link', { name: /^Galerij openen/ });
  await expect(open).toHaveAttribute('href', 'https://diments.github.io/expressive-home-themes/');
  await expect(open).toHaveAttribute('target', '_blank');
  const box = (await open.boundingBox())!;
  expect([box.width >= 48, box.height >= 48]).toEqual([true, true]);
  expect(laptop.problems).toEqual([]);
  expect(await laptop.violations()).toEqual([]);
  await laptop.context.close();
});

test('a theme taken in on one device is someone else\'s on every device: only a theme made here can be sent in to the gallery', async ({ browser }) => {
  const laptop = await device(browser);
  await pair(laptop.page, 'edit', 'Laptop');
  const tablet = await device(browser);
  await pair(tablet.page, 'edit', 'Tablet');
  // a theme made here, and its code, taken in as someone else's under another name on the other device
  await laptop.page.getByRole('button', { name: 'Thema', exact: true }).click();
  await laptop.page.getByRole('button', { name: 'Bijstellen' }).click();
  await laptop.page.getByRole('radio', { name: 'Hoekig' }).click();
  await laptop.page.getByRole('textbox', { name: 'Naam van het thema' }).fill('Zeewind');
  await laptop.page.getByRole('button', { name: 'Bewaren als mijn thema' }).click();
  await laptop.page.getByRole('button', { name: /^Zeewind/ }).click();
  await expect(laptop.page.getByRole('link', { name: /^Insturen bij de galerij/ })).toBeVisible();
  const code = (await laptop.page.locator('mh-share-panel .code').textContent())!;
  await tablet.page.getByRole('button', { name: 'Thema', exact: true }).click();
  await tablet.page.getByRole('button', { name: 'Thema van een ander' }).click();
  await tablet.page.getByRole('textbox', { name: 'Plak een deelcode' }).fill(code);
  await tablet.page.getByRole('radio', { name: 'Erbij' }).click();
  await tablet.page.getByRole('button', { name: 'Bewaren en gebruiken' }).click();
  // the copy on the laptop, which never took it in itself, knows it is someone else's
  await laptop.page.getByRole('button', { name: 'Terug' }).click();
  await expect.poll(() => laptop.page.locator('mh-theme-panel').evaluate((panel) => panel.shadowRoot!.querySelectorAll('.theme-row').length)).toBe(2);
  const rows = laptop.page.locator('mh-theme-panel').getByRole('button', { name: /^Zeewind/ });
  await rows.nth(1).click();
  await expect(laptop.page.getByText('Deelcode')).toBeVisible();
  await expect(laptop.page.getByRole('link', { name: /^Insturen bij de galerij/ })).toHaveCount(0);
  for (const one of [laptop, tablet]) {
    expect(one.problems).toEqual([]);
    expect(await one.violations()).toEqual([]);
    await one.context.close();
  }
});

test('the widgets of the hub itself, through the app: a mood is set, a variable changed, who is home and the timeline read', async ({ browser }) => {
  const d = await device(browser);
  await pair(d.page, 'edit', 'Laptop');
  await d.page.evaluate(() => {
    type Block = { type: string; section: { id: string } };
    const { controller } = document.querySelector('mh-app') as unknown as { controller: { getState(): { boardId: string; board: { left: Block[]; right: Block[] } }; edit(change: unknown): void; setEditing(on: boolean): void } };
    const { board, boardId } = controller.getState();
    const first = [...board.left, ...board.right].find((block) => block.type === 'section')!;
    const widgets = [
      { id: 'mood', size: 'wide', widget: 'mood', settings: { zone: 'zone-6' } },
      { id: 'logic', size: 'single', widget: 'logic', settings: { variables: 'var-pump', adjust: true } },
      { id: 'people', size: 'wide', widget: 'people', settings: {} },
      { id: 'timeline', size: 'single', widget: 'timeline', settings: {} },
    ];
    controller.setEditing(true);
    controller.edit({ type: 'add-tiles', dashboardId: boardId, sectionId: first.section.id,
      tiles: widgets.map(({ id, size, widget, settings }) => ({ id, size, label: null, icon: null, source: 'device', spec: { kind: 'widget', id, size, widget, settings } })) });
    controller.setEditing(false);
  });
  await d.page.getByRole('button', { name: 'Mood Avond, Zone 6', exact: true }).click();
  await expect(d.page.locator('mh-mood-face [role="status"]').filter({ hasText: 'Avond is gezet.' })).toHaveCount(1);
  await expect.poll(() => hand('value', { deviceId: 'device-1', capabilityId: 'dim' })).toBe(0.4);
  const pump = d.page.getByRole('switch', { name: 'Waterpomp' });
  await expect(pump).toBeChecked();
  await pump.click();
  await expect(pump).not.toBeChecked();
  await expect.poll(async () => (await hand<{ variables: Record<string, { value: unknown }> }>('widgets')).variables['var-pump']?.value).toBe(false);
  await expect(d.page.locator('mh-people-face .unseen')).toHaveText('Wie is thuis: Robin thuis, Sam weg');
  await d.page.locator('button:has(mh-timeline-face)').click();
  await expect(d.page.locator('mh-timeline-panel')).toContainText('Walstroom aangesloten');
  await d.page.keyboard.press('Escape');
  await hand('report', { deviceId: 'device-1', capabilityId: 'dim', value: 0.1 });
  expect(d.problems).toEqual([]);
  expect(await d.violations()).toEqual([]);
  await d.context.close();
});
