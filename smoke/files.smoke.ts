import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { CONTROL_PORT } from '../playwright.homey.config';
import type { FileSource } from '../src/files/source';
import type { FileOp, FilesView } from '../src/files/types';
import { KNOWN_KINDS } from '../src/layout/keep-widgets';
import { asOlderPage, KNOWS_1_8_1 } from '../tests/helpers/older-page';
import { jpegOf } from '../tests/helpers/file-bytes';
import { picture, type Picture } from './pictures';
import { brokenPolicy } from './policy';

// The files of the house on the hub itself, over the real app with a stand-in for Homey: a photo, a drawing and a letter that
// go there from the window with the files, what every device sees of them, and what is left on a device that was taken away.

/** The hand of the test: what the owner does in the Homey app, and what happens to the hub. */
async function hand<T = unknown>(action: string, body: unknown = {}): Promise<T> {
  return (await (await fetch(`http://127.0.0.1:${CONTROL_PORT}/${action}`, { method: 'POST', body: JSON.stringify(body) })).json()) as T;
}
const restart = async (between = async () => {}): Promise<void> => {
  await hand('stop');
  await between();
  await hand('start');
};

test.beforeEach(async () => {
  await hand('reset');
  for (const { name } of await hand<{ name: string }[]>('devices')) await hand('remove', { name });
  await restart();
});

/** A browser of its own, as another device has, that is paired; collects what must never happen. */
async function paired(browser: Browser, role: 'use' | 'edit', name: string, before: (page: Page) => Promise<void> = async () => {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const broken = await brokenPolicy(context);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  context.on('request', (request) => { if (new URL(request.url()).origin !== 'http://localhost:5279' && !/^(?:data|blob):/.test(request.url())) problems.push(`request to ${request.url()}`); });
  await before(page);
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

interface App extends HTMLElement {
  ctx: { files: { source: FileSource } };
  controller: { getState(): { boardId: string }; edit(change: unknown): void };
}
const view = (page: Page): Promise<FilesView> => page.evaluate(() => document.querySelector<App>('mh-app')!.ctx.files.source.view());
const names = async (page: Page): Promise<string[]> => (await view(page)).files.map(({ name }) => name).sort();
const fileOf = async (page: Page, name: string) => (await view(page)).files.find((file) => file.name === name)!;
/** Adds a file and changes some as the windows do, straight to the hub. */
const change = (page: Page, ops: FileOp[]) => page.evaluate((ops) => document.querySelector<App>('mh-app')!.ctx.files.source.change(ops), ops);
const add = (page: Page, name: string, kind: 'photo' | 'icon', bytes: Buffer) => page.evaluate(async ([name, kind, text]) => {
  const done = await document.querySelector<App>('mh-app')!.ctx.files.source.add({ name, kind, whole: Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0)) });
  return 'no' in done ? done.no : done.file.type;
}, [name, kind, bytes.toString('base64')] as const);

/** What the hub says to who asks for an address, as the browser gets it: `how` as in the options of a request. */
const asked = (page: Page, address: string, how: RequestCache = 'reload') => page.evaluate(async ([address, cache]) => {
  const answer = await fetch(address, { cache, ...(cache === 'only-if-cached' ? { mode: 'same-origin' } : {}) }).catch(() => null);
  const bytes = answer?.ok ? new Uint8Array(await answer.arrayBuffer()) : null;
  return { status: answer?.status ?? 0, type: answer?.headers.get('content-type'), policy: answer?.headers.get('content-security-policy'), kept: answer?.headers.get('cache-control'), bytes: bytes?.length ?? 0 };
}, [address, how] as const);
/** How wide the picture at an address is; 0 when there is none to see. */
const seen = (page: Page, address: string): Promise<number> => page.evaluate((address) => new Promise<number>((done) => {
  const image = new Image();
  image.onload = () => done(image.naturalWidth);
  image.onerror = () => done(0);
  image.src = address;
}), address);

const behind = (page: Page, file: string): Promise<void> => page.evaluate((file) => {
  const { controller } = document.querySelector<App>('mh-app')!;
  controller.edit({ type: 'set-backdrop', dashboardId: controller.getState().boardId, backdrop: { file: `asset:${file}`, focus: [50, 50], phone: false } });
}, file);
/** The photo that is seen behind the dashboard. */
const backdrop = (page: Page) => page.locator('mh-dashboard mh-backdrop mh-photo img.shown');
const pathOf = (page: Page): Promise<string | null> => backdrop(page).getAttribute('src');

const drawn = async (page: Page, of: Picture): Promise<Buffer> => (await picture(page, of))!;
const upload = (page: Page, where: string, ...files: { name: string; buffer: Buffer }[]): Promise<void> => (
  page.locator(`${where} input[type=file]`).setInputFiles(files.map((file) => ({ ...file, mimeType: 'application/octet-stream' }))));
const filesWindow = (page: Page) => page.locator('mh-files-panel');
const card = (page: Page, name: string) => filesWindow(page).getByRole('button', { name: new RegExp(`^${name}, `) });
async function openFiles(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Thema', exact: true }).click();
  await page.locator('mh-theme-panel').getByRole('button', { name: 'Bestanden' }).click();
}

/** A drawing as somebody finds it: with a script in it, and something from elsewhere. */
const LEAF = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" onload="parent.hurt=1"><script>parent.hurt=1</script><image href="https://example.com/a.png"/><path fill="#2f7d32" d="M2 2h20v20H2z"/></svg>';

test('photos, a drawing and a letter go to the hub and are seen on every device; one that is taken away has nothing left, and all is there after a start', async ({ browser, browserName }) => {
  test.setTimeout(120_000);
  const laptop = await paired(browser, 'edit', 'Laptop');
  const { page } = laptop;

  await test.step('the hub takes every kind of picture that this browser makes of a canvas', async () => {
    const [jpeg, webp, png] = ['image/jpeg', 'image/webp', 'image/png'] as const;
    const kinds: Picture[] = [
      { width: 1920, height: 1080, type: webp }, { width: 640, height: 480, type: webp, grain: 60, quality: 0.6 }, { width: 301, height: 199, type: webp, quality: 1 },
      { width: 300, height: 200, type: webp, half: true }, { width: 300, height: 200, type: webp, half: true, quality: 1 }, { width: 1, height: 1, type: webp },
      { width: 1919, height: 7, type: jpeg }, { width: 640, height: 480, type: jpeg, grain: 60, quality: 1 }, { width: 640, height: 480, type: jpeg, quality: 0.1 }, { width: 1, height: 1, type: jpeg },
      { width: 300, height: 200, type: png, half: true },
    ];
    const [asked, took]: [unknown[], unknown[]] = [[], []];
    for (const [at, kind] of kinds.entries()) {
      const bytes = await picture(page, kind);
      // not every browser makes a WebP
      if (bytes === null) continue;
      asked.push([at, kind.type]);
      took.push([at, await add(page, `proef-${at}`, 'photo', bytes)]);
    }
    expect(took).toEqual(asked);
    expect(await change(page, (await names(page)).map((name) => ({ do: 'remove', name })))).toBeNull();
    expect(await change(page, (await view(page)).trash.map(({ key }) => ({ do: 'forget', key })))).toBeNull();
    expect(await view(page)).toMatchObject({ files: [], trash: [], used: { bytes: 0, files: 0 } });
  });

  await test.step('from the window to the hub, and back in it', async () => {
    const made = (await picture(page, { width: 8, height: 8, type: 'image/webp' })) === null ? 'image/jpeg' : 'image/webp';
    const lake = await drawn(page, { width: 2000, height: 1250, grain: 12 });
    const beach = await drawn(page, { width: 900, height: 1400, type: 'image/jpeg', colours: ['#f4e3c1', '#4aa3c7'] });
    await openFiles(page);
    await upload(page, 'mh-files-panel', { name: 'Avondmeer.png', buffer: lake }, { name: 'Blad.svg', buffer: Buffer.from(LEAF) }, { name: 'Sierletter.woff2', buffer: readFileSync('src/ui/fonts/fraunces-latin-wght-normal.woff2') });
    await expect.poll(() => names(page), { timeout: 15_000 }).toEqual(['avondmeer', 'blad', 'sierletter']);
    // Safari makes no WebP of a canvas: it gives a PNG, and says so
    await page.evaluate(() => {
      const make = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function toBlob(done, type, quality) { make.call(this, done, type === 'image/webp' ? 'image/png' : type, quality); };
    });
    await upload(page, 'mh-files-panel', { name: 'Strand.jpg', buffer: beach });
    await expect.poll(() => names(page), { timeout: 15_000 }).toEqual(['avondmeer', 'blad', 'sierletter', 'strand']);

    const { files } = await view(page);
    expect(files.map(({ name, type, width, height }) => [name, type, width, height]).sort()).toEqual([
      ['avondmeer', made, 1920, 1200], ['blad', 'image/svg+xml', undefined, undefined], ['sierletter', 'font/woff2', undefined, undefined], ['strand', 'image/jpeg', 900, 1400],
    ]);
    for (const { id, type, bytes } of files) {
      // whatever is in it, it does nothing by itself, also when somebody opens it
      expect(await asked(page, `/api/file/${id}`)).toEqual({ status: 200, type, policy: "sandbox; default-src 'none'", kept: 'private, max-age=86400', bytes });
    }
    const [lakeId, leafId, beachId] = [(await fileOf(page, 'avondmeer')).id, (await fileOf(page, 'blad')).id, (await fileOf(page, 'strand')).id];
    expect([await seen(page, `/api/file/${lakeId}`), await seen(page, `/api/file/${lakeId}?size=small`), await seen(page, `/api/file/${beachId}`)]).toEqual([1920, 480, 900]);
    expect(await seen(page, `/api/file/${leafId}`)).toBeGreaterThan(0);
    expect(await page.evaluate(() => 'hurt' in window)).toBe(false);

    // an example of each in the window; the letter comes from its bytes
    for (const name of ['avondmeer', 'strand']) await expect(card(page, name).locator('mh-photo img.shown')).toBeVisible();
    await expect(card(page, 'blad').locator('mh-icon').first()).toBeVisible();
    await expect(card(page, 'sierletter').locator('.letters')).toBeVisible();
    expect(await page.evaluate(() => [...document.fonts].filter(({ family }) => family.includes('seen-')).map(({ status }) => status))).toEqual(['loaded']);
  });

  await test.step('behind the dashboard, whatever happens to it in the window', async () => {
    await behind(page, 'avondmeer');
    await expect(backdrop(page)).toHaveCount(1);
    const first = await pathOf(page);
    expect(first).toBe(`/api/file/${(await fileOf(page, 'avondmeer')).id}`);

    // another name: what called it by the old one still finds it
    await card(page, 'avondmeer').click();
    const files = filesWindow(page);
    await files.getByRole('button', { name: 'Hernoemen' }).click();
    await files.getByRole('textbox', { name: 'Nieuwe naam' }).fill('bergmeer');
    await files.getByRole('button', { name: 'Hernoemen' }).click();
    await expect.poll(() => fileOf(page, 'bergmeer').then((file) => file?.aliases)).toEqual(['avondmeer']);
    expect(await pathOf(page)).toBe(first);

    await upload(page, 'mh-file-page', { name: 'Ander.png', buffer: await drawn(page, { width: 1200, height: 800, colours: ['#20232b', '#7d5ba6'] }) });
    await expect(files.getByText('Vervangen. De vorige versie staat bij Net weggegooid.')).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => pathOf(page)).not.toBe(first);
    expect(await pathOf(page)).toBe(`/api/file/${(await fileOf(page, 'bergmeer')).id}`);
    expect((await view(page)).trash.map(({ name, why }) => [name, why])).toEqual([['bergmeer', 'replaced']]);

    await files.getByRole('button', { name: 'Weggooien' }).click();
    await files.getByRole('group').getByRole('button', { name: 'Weggooien' }).click();
    await expect(files.getByText('bergmeer weggegooid')).toBeVisible();
    await expect(backdrop(page)).toHaveCount(0);
    await files.getByRole('button', { name: 'Terugzetten' }).click();
    await expect(backdrop(page)).toHaveCount(1);
    expect(await names(page)).toEqual(['bergmeer', 'blad', 'sierletter', 'strand']);
    for (let open = 0; open < 2; open += 1) await page.keyboard.press('Escape');
    await expect(filesWindow(page).locator('mh-sheet[open]')).toHaveCount(0);
  });

  await test.step('a device that may only use sees all of it and changes nothing', async () => {
    const tablet = await paired(browser, 'use', 'Tablet');
    await expect(backdrop(tablet.page)).toHaveCount(1);
    const [here, there] = [await view(tablet.page), await view(page)];
    expect(here.files.map(({ id, name }) => [name, id])).toEqual(there.files.map(({ id, name }) => [name, id]));
    // what was thrown away, and who added what, is for who may put it back
    expect([here.trash, here.files.filter((file) => 'by' in file), there.trash.length]).toEqual([[], [], 1]);
    await tablet.page.getByRole('button', { name: 'Thema', exact: true }).click();
    await expect(tablet.page.locator('mh-theme-panel').getByText(/^Dit apparaat volgt het huis\./)).toBeVisible();
    await expect(tablet.page.locator('mh-theme-panel').getByRole('button', { name: 'Bestanden' })).toHaveCount(0);
    await tablet.page.keyboard.press('Escape');
    expect(await change(tablet.page, [{ do: 'remove', name: 'strand' }])).toEqual({ no: 'role' });
    // nor when it asks the hub itself
    const refused = await tablet.page.evaluate(async () => Promise.all([['files', { name: 'x', kind: 'photo', data: '' }], ['files-ops', { ops: [{ do: 'remove', name: 'strand' }] }]].map(async ([path, body]) => (
      (await fetch(`/api/${path as string}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status))));
    expect(refused).toEqual([403, 403]);
    expect((await view(page)).revision).toBe(there.revision);

    // taken away by the owner, in the settings of the app: what the browser kept by itself goes as well
    const address = (await pathOf(tablet.page))!;
    const strand = await tablet.page.evaluate((id) => document.querySelector<App>('mh-app')!.ctx.files.source.address(id, 'small')!, (await fileOf(page, 'strand')).id);
    expect(await seen(tablet.page, strand)).toBe(309);
    // not every browser keeps something, or says so, in a window that is forgotten
    if (browserName === 'chromium') for (const one of [address, strand]) expect(await asked(tablet.page, one, 'only-if-cached')).toMatchObject({ status: 200 });
    await hand('remove', { name: 'Tablet' });
    await expect(tablet.page.getByText('Dit apparaat is losgekoppeld.')).toBeVisible();
    const other = await tablet.context.newPage();
    await other.goto('/');
    await expect(other.getByRole('heading', { name: 'Koppel dit apparaat' })).toBeVisible();
    for (const one of [address, strand]) {
      await expect.poll(() => asked(tablet.page, one, 'only-if-cached')).not.toMatchObject({ status: 200 });
      for (const where of [tablet.page, other]) expect([await seen(where, one), (await asked(where, one, 'force-cache')).status]).toEqual([0, 401]);
    }
    await tablet.page.reload();
    await expect(tablet.page.getByRole('heading', { name: 'Koppel dit apparaat' })).toBeVisible();
    expect(await seen(tablet.page, address)).toBe(0);
    await tablet.clean();
  });

  await test.step('after a start of the app all of it is there; without its key it is lost, and the dashboard goes on without', async () => {
    const before = await view(page);
    await restart();
    await page.reload();
    await expect(backdrop(page)).toHaveCount(1);
    expect(await view(page)).toEqual(before);
    for (const { id, bytes } of before.files) expect(await asked(page, `/api/file/${id}`)).toMatchObject({ status: 200, bytes });

    await restart(() => hand('files-key', { on: false }));
    await expect.poll(async () => (await view(page)).files.map(({ lost }) => lost), { timeout: 20_000 }).toEqual(['key', 'key', 'key', 'key']);
    for (const again of [false, true]) {
      if (again) await page.reload();
      await expect(page.locator('mh-dashboard mh-header h1')).toBeVisible();
      await expect(page.getByText('Lokaal verbonden')).toBeVisible();
      await expect(page.locator('mh-dashboard mh-backdrop mh-photo')).toHaveCount(0);
    }
    await openFiles(page);
    await expect(filesWindow(page).getByText(/^Deze bestanden zijn niet meer te lezen\./)).toBeVisible();
    for (let open = 0; open < 2; open += 1) await page.keyboard.press('Escape');

    await restart(() => hand('files-key', { on: true }));
    await expect(backdrop(page)).toHaveCount(1, { timeout: 20_000 });
    expect(await view(page)).toEqual(before);
  });
  await laptop.clean();
});

test('a name that own CSS cuts with a picture stays to be read until the hub gives that picture', async ({ browser }) => {
  const laptop = await paired(browser, 'edit', 'Laptop', (page) => page.clock.install());
  const { page } = laptop;
  expect(await add(page, 'streep', 'icon', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v16H0z"/></svg>'))).toBe('image/svg+xml');
  const address = `/api/file/${(await fileOf(page, 'streep')).id}`;
  let busy = 0;
  await page.route(`**${address}`, (route) => {
    busy += 1;
    return route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"busy"}' });
  });
  const id = 't-0000000000000f11';
  const ops = [
    { save: { format: 2, id, name: 'Streep', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0' } },
    { css: { id, text: '::part(tile-name) { color: rgb(1, 2, 3); mask-image: url("asset:streep"); }', from: 'house', version: 2 } },
    { house: { theme: id, seed: null, mode: 'light' } },
  ];
  expect(await page.evaluate(async (ops) => (await fetch('/api/looks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ops }) })).status, ops)).toBe(200);
  const name = page.locator('mh-light-tile [part~="tile-name"]').first();
  const mask = (): Promise<string> => name.evaluate((element) => getComputedStyle(element).maskImage);
  // the CSS is there, all but the mask of which the picture did not come
  await expect(name).toHaveCSS('color', 'rgb(1, 2, 3)');
  await expect.poll(() => busy).toBeGreaterThan(0);
  expect(await mask()).toBe('none');
  await expect(name).toBeVisible();

  // it is tried again after five seconds, by itself
  await page.unroute(`**${address}`);
  expect(await mask()).toBe('none');
  await page.clock.fastForward(5000);
  await expect.poll(mask).toBe(`url("http://localhost:5279${address}")`);
  await laptop.clean();
});

test('a page of 1.8.1 that saves the dashboards and the looks leaves the files alone', async () => {
  const { code } = await hand<{ code: string }>('code', { role: 'edit' });
  const origin = 'http://localhost:5279';
  let cookie = '';
  const ask = async (method: string, path: string, body?: unknown): Promise<Record<string, unknown>> => {
    const answer = await fetch(`${origin}/api/${path}`, { method, headers: { origin, cookie, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    expect([path, answer.status]).toEqual([path, 200]);
    cookie = answer.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return await answer.json() as Record<string, unknown>;
  };
  await ask('POST', 'pair', { code, name: 'Oude tablet' });
  for (const [name, width] of [['avondmeer', 1200], ['strand', 1000]] as const) await ask('POST', 'files', { name, kind: 'photo', data: Buffer.from(jpegOf(width, 800)).toString('base64') });
  await ask('POST', 'files-ops', { ops: [{ do: 'remove', name: 'strand' }] });
  const kept = await hand('setting', { key: 'sharedFiles' });
  expect(kept).toMatchObject({ files: [{ name: 'avondmeer' }], trash: [{ name: 'strand' }] });
  const seen = await ask('GET', 'files');

  // a dashboard with the photo behind it, and then as such a page has it: without
  const { homeyId } = await ask('GET', 'session') as { homeyId: string };
  const layout = { dashboards: [{ id: 'overview', name: 'Thuis', icon: null, sections: [], backdrop: { file: 'asset:avondmeer', focus: [50, 50], phone: true } }], known: [], names: {} };
  const { revision } = await ask('GET', 'layouts');
  const saved = await ask('PUT', 'layouts', { base: revision, layouts: { [homeyId]: layout }, sectionSeeds: {}, knows: KNOWN_KINDS });
  expect(JSON.stringify(saved)).toContain('asset:avondmeer');
  const older = asOlderPage(layout as unknown as Parameters<typeof asOlderPage>[0]);
  older.dashboards[0]!.name = 'Woonkamer';
  expect(JSON.stringify(older)).not.toContain('asset:');
  const after = await ask('PUT', 'layouts', { base: saved['revision'], layouts: { [homeyId]: older }, sectionSeeds: {}, knows: KNOWS_1_8_1 });
  expect(after['layouts']).toMatchObject({ [homeyId]: { dashboards: [{ name: 'Woonkamer', backdrop: { file: 'asset:avondmeer' } }] } });
  await ask('POST', 'looks', { ops: [{ house: { theme: 'glas', seed: '#3b6939', mode: 'dark' } }] });

  expect(await hand('setting', { key: 'sharedFiles' })).toEqual(kept);
  expect(await ask('GET', 'files')).toEqual(seen);
});

test('the letters and the sets of icons to choose from come out of the app itself: each is asked for once it is chosen, and nobody else is asked for anything', async ({ browser }) => {
  // `clean` tells of everything that was asked of another address than the hub
  const { context, page, clean } = await paired(browser, 'edit', 'Laptop');
  const asked: string[] = [];
  context.on('request', (request) => { asked.push(new URL(request.url()).pathname); });
  await expect(page.locator('mh-dashboard mh-light-tile').first()).toBeVisible();
  const LETTERS = { classic: 'Fraunces Variable', mono: 'JetBrains Mono Variable', sleek: 'Outfit Variable', legible: 'Atkinson Hyperlegible Next Variable', rounded: 'Nunito Variable', narrow: 'Oswald Variable' };
  /** The letters that were loaded, of those there are to choose from. */
  const loaded = () => page.evaluate((all) => [...new Set([...document.fonts].filter(({ family, status }) => status === 'loaded' && all.includes(family.replaceAll('"', ''))).map(({ family }) => family.replaceAll('"', '')))].sort(), Object.values(LETTERS));
  const icon = page.locator('mh-dashboard mh-light-tile .icon mh-icon').first();
  const drawing = (): Promise<string> => icon.evaluate((own) => own.shadowRoot!.querySelector('span')!.innerHTML);
  const wear = (both: Record<string, string>) => page.evaluate(async (both) => {
    const id = 't-0000000000000f12';
    const ops = [{ save: { format: 2, id, name: 'Eigen', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0', values: { both } } }, { house: { theme: id, seed: null, mode: 'light' } }];
    return (await fetch('/api/looks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ops }) })).status;
  }, both);
  const plain = await drawing();
  expect(await loaded()).toEqual([]);

  const come: string[] = [];
  for (const [name, family] of Object.entries(LETTERS)) {
    expect(await wear({ 'pick-letter': name })).toBe(200);
    await expect.poll(() => page.locator('mh-dashboard mh-light-tile .tile').first().evaluate((tile) => getComputedStyle(tile).fontFamily)).toContain(family);
    come.push(family);
    await expect.poll(loaded).toEqual([...come].sort());
  }
  expect(await drawing()).toBe(plain);
  const drawings = new Set([plain]);
  for (const set of ['phosphor', 'lucide', 'tabler']) {
    const before = asked.length;
    expect(await wear({ 'pick-icons': set })).toBe(200);
    await expect.poll(async () => drawings.has(await drawing())).toBe(false);
    drawings.add(await drawing());
    // its script came from the hub just then
    expect(asked.slice(before).filter((path) => new RegExp(`/${set}[^/]*\\.js$`).test(path))).toHaveLength(1);
  }
  expect(asked.filter((path) => path.endsWith('.woff2')).length).toBeGreaterThanOrEqual(6);
  await clean();
});
