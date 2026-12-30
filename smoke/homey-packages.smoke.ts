import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { CONTROL_PORT } from '../playwright.homey.config';
import type { FileSource } from '../src/files/source';
import type { TemplateLibrary } from '../src/templates/source';
import type { ThemeFile } from '../src/theme/look';
import { picture } from './pictures';
import { brokenPolicy } from './policy';

// A theme with all that belongs to it goes from one house to another as a file, over the real app on two hubs with a
// stand-in for Homey: what the file holds, what the other house has of it before and after the yes, and how it goes again.

interface House { port: number; control: number }
const HERE: House = { port: 5279, control: CONTROL_PORT };
/** The other house: only this test has one. */
const THERE: House = { port: 5285, control: 5286 };
const addressOf = ({ port }: House): string => `http://localhost:${port}`;

/** The hand of the test in a house: what the owner does in the Homey app, and what happens to the hub. */
async function hand<T = unknown>({ control }: House, action: string, body: unknown = {}): Promise<T> {
  return (await (await fetch(`http://127.0.0.1:${control}/${action}`, { method: 'POST', body: JSON.stringify(body) })).json()) as T;
}

let other: ChildProcess | null = null;
test.beforeAll(async () => {
  other = spawn(process.execPath, [fileURLToPath(new URL('homey-server.mjs', import.meta.url)), String(THERE.port), String(THERE.control)], { stdio: 'ignore' });
  await expect.poll(() => hand(THERE, 'devices').then(() => true, () => false), { timeout: 20_000 }).toBe(true);
});
test.afterAll(async () => {
  if (!other || other.exitCode !== null) return;
  const gone = new Promise((done) => { other!.once('exit', done); });
  other.kill();
  await gone;
});

test.beforeEach(async () => {
  for (const house of [HERE, THERE]) {
    await hand(house, 'reset');
    for (const { name } of await hand<{ name: string }[]>(house, 'devices')) await hand(house, 'remove', { name });
    await hand(house, 'stop');
    await hand(house, 'start');
  }
});

/** A browser of its own, as another device has, that is paired with a house; collects what must never happen. */
async function paired(browser: Browser, house: House, role: 'use' | 'edit', name: string) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', baseURL: addressOf(house) });
  const broken = await brokenPolicy(context);
  const problems: string[] = [];
  await context.addInitScript(() => { if (window === window.top && location.protocol !== 'about:') localStorage.setItem('dashboard.swipe.tip', 'seen'); });
  context.on('weberror', (error) => problems.push(error.error().message));
  context.on('request', (request) => { if (!/^(?:data|blob):/.test(request.url()) && new URL(request.url()).origin !== addressOf(house)) problems.push(`request to ${request.url()}`); });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto('/');
  const { code } = await hand<{ code: string }>(house, 'code', { role });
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
  return { page, clean };
}

interface App extends HTMLElement {
  ctx: { files: { source: FileSource } };
  templates: { library: TemplateLibrary };
  controller: { edit(change: unknown): boolean; saveTheme(file: ThemeFile): boolean; setHouse(change: { theme: string }): boolean; looksKept(run: () => boolean): Promise<boolean> };
}

const LAMP = 'tpl-aaaaaaaaaaaaaaaa';
const SENSOR = 'tpl-bbbbbbbbbbbbbbbb';
const THEME: ThemeFile = { format: 2, id: 't-00000000000000aa', name: 'Avondhuis', maker: 'voorbeeldmaker', base: 'rustig', seed: '#3a5ba9', userSeed: false, knobs: {}, app: '1.9.0', values: { both: { 'tile-radius': '6px' } } };
const TEXTS = {
  [LAMP]: '<template name="Maanlamp" for="light"><slot name="buiten" label="Buiten" for="sensor" optional/><face size="small wide"><row><icon src="asset:maan"/><stack><name/><state/><value of="buiten"/></stack></row></face></template>',
  [SENSOR]: '<template name="Uitzicht" for="sensor"><face size="small wide"><layer><image src="asset:uitzicht"/><stack><name/><value/></stack></layer></face></template>',
};
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 10 10A8 8 0 0 1 12 2z"/></svg>';

/** The theme with its templates and its files, as somebody made them in a house, with one of its devices in it. */
const make = (page: Page, photo: Buffer, slot: string): Promise<void> => page.evaluate(async ([theme, texts, icon, bytes, deviceId]) => {
  const { ctx, templates, controller } = document.querySelector<App>('mh-app')!;
  const kept = (done: object, what: string): void => { if ('no' in done || ('ok' in done && !done.ok)) throw new Error(`${what}: ${JSON.stringify(done)}`); };
  kept(await ctx.files.source.add({ name: 'maan', kind: 'icon', whole: new TextEncoder().encode(icon) }), 'icon');
  kept(await ctx.files.source.add({ name: 'uitzicht', kind: 'photo', whole: Uint8Array.from(atob(bytes), (letter) => letter.charCodeAt(0)) }), 'photo');
  if (!await controller.looksKept(() => controller.saveTheme(theme) && controller.setHouse({ theme: theme.id }))) throw new Error('theme');
  const [lamp, sensor] = Object.keys(texts) as [string, string];
  kept(await templates.library.change([...Object.entries(texts).map(([id, text]) => ({ save: { id, text } })), { kinds: { theme: theme.id, kinds: { light: lamp, sensor } } }]), 'templates');
  if (!controller.edit({ type: 'set-theme-slots', themeId: theme.id, slots: { buiten: { deviceId } } })) throw new Error('slots');
}, [THEME, TEXTS, ICON, photo.toString('base64'), slot] as const);

const drawnBy = (page: Page, kind: 'light' | 'sensor'): Locator => page.locator(`mh-dashboard mh-${kind}-tile[templated]`);
const opened = async (page: Page): Promise<Locator> => {
  await page.getByRole('button', { name: 'Thema', exact: true }).click();
  const panel = page.locator('mh-theme-panel');
  await expect(panel.locator('mh-sheet[open]')).toHaveCount(1);
  return panel;
};
const closed = async (page: Page): Promise<void> => {
  await page.keyboard.press('Escape');
  await expect(page.locator('mh-sheet[open]')).toHaveCount(0);
};
/** All a hub has of files, templates and looks. */
const has = async (house: House): Promise<unknown[]> => [await hand(house, 'disk'), ...await Promise.all(['sharedFiles', 'sharedTemplates', 'sharedLooks', 'sharedLooksFull', 'sharedLooksTemplates'].map((key) => hand(house, 'setting', { key })))];

test('a theme goes to another house as a file: nothing before the yes, all of it after, and gone again', async ({ browser }) => {
  test.setTimeout(75_000);
  const raw = JSON.parse(readFileSync(new URL('../src/mock/fixtures/camper.raw.json', import.meta.url), 'utf8')) as { devices: Record<string, { name: string; class: string }>; zones: Record<string, { name: string }> };
  const sensor = Object.keys(raw.devices).find((id) => raw.devices[id]!.class === 'sensor')!;
  let file = '';

  await test.step('the file has the theme, both templates, the icon and the photo, and nothing of a device', async () => {
    const { page, clean } = await paired(browser, HERE, 'edit', 'Laptop');
    await make(page, (await picture(page, { width: 320, height: 200, type: 'image/jpeg' }))!, sensor);
    await expect(drawnBy(page, 'light').first()).toBeVisible();
    const panel = await opened(page);
    await panel.locator('button.theme-row', { hasText: 'Avondhuis' }).click();
    const share = panel.locator('mh-share-panel');
    await share.getByRole('radio', { name: 'Als bestand' }).click();
    // a photo goes along only when somebody says so
    const photo = share.getByRole('checkbox', { name: /^Foto ‘uitzicht’/ });
    await expect(photo).toHaveAttribute('aria-checked', 'false');
    await photo.click();
    const [download] = await Promise.all([page.waitForEvent('download'), share.getByRole('button', { name: 'Bewaren als bestand' }).click()]);
    file = readFileSync(await download.path(), 'utf8');
    const { embedded, ...told } = JSON.parse(file) as { embedded: Record<string, string>; name: string; templates: { items: { text: string }[] }; files: { name: string; kind: string }[] };
    expect([told.name, told.templates.items.length, told.files.map(({ name, kind }) => `${kind} ${name}`).sort(), Object.keys(embedded).sort()]).toEqual(['Avondhuis', 2, ['icon maan', 'photo uitzicht'], ['maan', 'uitzicht']]);
    const said = JSON.stringify(told);
    const own = [...Object.entries(raw.devices).flatMap(([id, { name }]) => [id, name]), ...Object.entries(raw.zones).flatMap(([id, { name }]) => [id, name]), 'Laptop'];
    expect(own.filter((word) => said.includes(word))).toEqual([]);
    await clean();
  });

  const one = await paired(browser, THERE, 'edit', 'Tablet');
  const two = await paired(browser, THERE, 'use', 'Telefoon');
  const { page } = one;
  const both = async (kind: 'light' | 'sensor', there: boolean, timeout = 5000): Promise<void> => {
    for (const own of [page, two.page]) await (there ? expect(drawnBy(own, kind).first()).toBeVisible({ timeout }) : expect(drawnBy(own, kind)).toHaveCount(0, { timeout }));
  };

  await test.step('in the other house it waits in the browser until the yes, and then works on every screen within a second', async () => {
    const before = await has(THERE);
    const panel = await opened(page);
    await panel.getByRole('radio', { name: 'Hele huis' }).click();
    await panel.getByRole('button', { name: 'Thema van een ander' }).click();
    await panel.locator('input[type="file"]').setInputFiles({ name: 'avondhuis.json', mimeType: 'application/json', buffer: Buffer.from(file) });
    const incoming = panel.locator('mh-import-panel');
    await expect(incoming.locator('mh-pack-preview [templated]')).toHaveCount(1);
    await expect(incoming).toContainText('1 icoon en 1 foto');
    await incoming.getByRole('checkbox', { name: /^Sjablonen en bestanden toestaan/ }).click();
    expect(await has(THERE)).toEqual(before);
    await both('light', false);

    await incoming.getByRole('button', { name: 'Toestaan en gebruiken' }).click();
    await expect(page.getByText('Avondhuis is binnen en in gebruik.').first()).toBeVisible();
    await both('light', true, 1000);
    await both('sensor', true, 1000);
    await closed(page);
    for (const own of [page, two.page]) {
      await expect(drawnBy(own, 'light').first().locator('mh-template-face mh-icon img, mh-template-face mh-icon .mask').first()).toBeVisible();
      const seen = drawnBy(own, 'sensor').first();
      await seen.scrollIntoViewIfNeeded();
      await expect.poll(() => seen.locator('mh-template-photo img').first().evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    }
    expect((await hand<string[]>(THERE, 'disk')).length).toBeGreaterThan((before[0] as string[]).length);
  });

  await test.step('opened with #veilig nothing of it is drawn, and without that it is there again', async () => {
    await two.page.goto('/?safe#veilig');
    await expect(two.page.locator('mh-dashboard mh-light-tile').first()).toBeVisible();
    await expect(two.page.locator('mh-dashboard [templated]')).toHaveCount(0);
    await two.page.goto('/');
    await expect(drawnBy(two.page, 'light').first()).toBeVisible();
  });

  await test.step('a yes that is taken back gives plain tiles, on every screen', async () => {
    const panel = await opened(page);
    await panel.locator('.templates-open').click();
    await panel.getByRole('button', { name: 'Meer voor Maanlamp' }).click();
    await page.getByRole('menuitem', { name: 'Toestemming intrekken' }).click();
    await panel.getByRole('button', { name: 'Toestemming intrekken' }).click();
    await both('light', false);
    await both('sensor', true);
    await closed(page);
  });

  await test.step('the package goes with its files, and comes back when that is undone', async () => {
    const before = await has(THERE);
    const panel = await opened(page);
    await panel.locator('button.theme-row', { hasText: 'Avondhuis' }).click();
    await panel.getByRole('button', { name: 'Pakket verwijderen' }).click();
    await panel.getByRole('checkbox', { name: /bestanden van dit pakket weggooien/ }).click();
    await panel.getByRole('button', { name: 'Ja, verwijderen' }).click();
    const told = page.locator('mh-snackbar[open]');
    await expect(told).toContainText('Avondhuis is weg.');
    await both('sensor', false);
    const files = (): Promise<string[]> => page.evaluate(() => document.querySelector<App>('mh-app')!.ctx.files.source.view().files.map(({ name }) => name).sort());
    expect(await files()).toEqual([]);
    await told.getByRole('button', { name: 'Ongedaan maken' }).click();
    await both('sensor', true);
    await both('light', false);
    expect(await files()).toEqual(['maan', 'uitzicht']);
    expect((await has(THERE))[0]).toEqual(before[0]);
    // the button that was touched has the focus for as long as the message fades
    await expect(page.locator('mh-snackbar .bar')).toBeHidden();
    await closed(page);
  });

  await test.step('all devices back in Rustig: every tile is the plain one', async () => {
    await hand(THERE, 'looks-reset');
    for (const own of [page, two.page]) await expect(own.locator('mh-dashboard [templated]')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--tile-radius'))).not.toBe('6px');
  });
  await one.clean();
  await two.clean();
});
