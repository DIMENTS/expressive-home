import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import type { FileSource } from '../src/files/source';
import type { SeenFile } from '../src/files/types';
import { nameFrom } from '../src/files/names';
import type { Store } from '../src/state/store';
import type { sanitizeCss } from '../src/theme/css/sanitize';
import { bytesOf } from '../tests/helpers/file-bytes';
import { openTiles, source, unlike, withChecker } from './box-tools';
import { addressOf, apart, blackPng, contrast, fromCamera, insides, NOTES, picture, put, type Box, type Picture } from './pictures';
import { watched } from './policy';
import { seenWindow } from './seen-window';

// The window with the files, in a browser with a library of its own: what comes in by every way there is, what is made of it
// there, and how what comes out of it looks on the dashboard. The way to the hub, and the one through its door, have tests of
// their own.

const ID = '5f2a00000000000000000d22';
const CLOUD = `https://${ID}.connect.athom.com`;

/** Athom's library, as far as the dashboard uses it: a hub with two lamps, of which one is on. */
const LIBRARY = `
window.HomeyAPIV3Local = function () {
  const none = async () => ({});
  const device = (id, name, kind, own) => ({ id, name, zone: 'z-1', class: kind, capabilities: Object.keys(own), available: true, ready: true, capabilitiesObj: own });
  const lamp = (id, name, value) => device(id, name, 'light', { onoff: { id: 'onoff', type: 'boolean', value, setable: true, getable: true, title: 'Aan' },
    dim: { id: 'dim', type: 'number', value: 0.6, min: 0, max: 1, units: '%', setable: true, getable: true, title: 'Dim' } });
  const devices = { 'd-1': lamp('d-1', 'Leeslamp', true), 'd-2': lamp('d-2', 'Nachtlamp', false) };
  return {
    sessions: { getSessionMe: async () => ({ scopes: ['homey'] }) },
    devices: { getDevices: async () => devices, connect: async () => {}, on: () => {}, setCapabilityValue: none },
    zones: { getZones: async () => ({ 'z-1': { id: 'z-1', name: 'Woonkamer', parent: null } }) }, system: { getInfo: none },
    flow: { getFlows: none, getAdvancedFlows: none, triggerFlow: none, triggerAdvancedFlow: none },
    insights: { getLogs: none, getLogEntries: async () => [] },
    on: () => {}, destroy: () => {},
  };
};`;

const lamp = (id: string, deviceId: string) => ({ id, spec: { kind: 'light', id, deviceId, size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, size: 'single', label: null, icon: null, source: 'device' });
/** A dashboard with a section in a frame, and one that lies straight on the page. */
const DASHBOARD = { known: [], names: {}, dashboards: [{ id: 'overview', name: null, icon: null, sections: [
  { id: 'own:a', kind: 'own', column: 'left', name: 'Zithoek', icon: null, tiles: [lamp('t-1', 'd-1'), lamp('t-2', 'd-2')], hero: null },
  { id: 'own:b', kind: 'own', column: 'left', name: 'Losse lampen', icon: null, frame: false, tiles: [lamp('t-3', 'd-1'), lamp('t-4', 'd-2')], hero: null },
] }] };

interface App extends HTMLElement {
  ctx: { files: { source: FileSource }; store: Store; actions: { openDevice(id: string): void }; widgets: { ask(id: string, capability: string, value: boolean, from: string): Promise<boolean> } };
}

const OPTIONS = { viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' } as const;
/** A browser that follows whether it is light or dark; with a key when that is in its settings. */
async function opened(browser: Browser, settings: Record<string, unknown> = {}) {
  const context = await browser.newContext(OPTIONS);
  const fine = await watched(context, ['localhost', new URL(CLOUD).hostname]);
  await context.addInitScript((config) => {
    // an empty page keeps nothing
    if (location.protocol !== 'about:' && localStorage.getItem('dashboard.config') === null) localStorage.setItem('dashboard.config', config);
  }, JSON.stringify({ version: 3, theme: { seed: '#3b6939', mode: 'auto', density: 'comfortable' }, ...settings }));
  const page = await context.newPage();
  const clean = async (): Promise<void> => {
    await fine();
    await context.close();
  };
  return { context, page, clean };
}

/** The example house, that stands still: nothing in it changes by itself. */
async function example(browser: Browser) {
  const own = await opened(browser);
  await own.page.clock.setFixedTime(new Date(2026, 5, 15, 12, 34));
  await own.page.goto('/');
  await enter(own.page);
  return own;
}
async function enter(page: Page): Promise<void> {
  await page.getByRole('button', { name: /voorbeeldhuis/ }).click();
  await expect(page.locator('mh-dashboard mh-light-tile').first()).toBeVisible();
}

/** A browser with a key for that hub. */
async function keyed(browser: Browser) {
  const { context, page, clean } = await opened(browser, { connection: { homeyId: ID, localAddress: null, apiKey: 'de-sleutel' }, layouts: { [ID]: DASHBOARD } });
  await context.route('**/vendor/homey-api.js', (route) => route.fulfill({ contentType: 'text/javascript', body: LIBRARY }));
  await context.route(`${CLOUD}/**`, (route) => route.fulfill({ status: route.request().url().endsWith('/ping') ? 200 : 404, body: 'ok', headers: { 'access-control-allow-origin': '*' } }));
  await page.goto('/');
  await expect(page.locator('mh-dashboard mh-header h1')).toBeVisible();
  return { context, page, clean };
}

const filesWindow = (page: Page): Locator => page.locator('mh-files-panel');
const card = (page: Page, name: string): Locator => filesWindow(page).getByRole('button', { name: new RegExp(`^${name}, `) });
/** The line about a file that was just added, or was not. */
const line = (page: Page, text: string | RegExp): Locator => filesWindow(page).locator('mh-files-adding li').filter({ hasText: text });
async function openFiles(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Thema', exact: true }).click();
  await page.locator('mh-theme-panel').getByRole('button', { name: 'Bestanden' }).click();
  await expect(filesWindow(page).getByRole('button', { name: 'Toevoegen' })).toBeVisible();
}

/** Closes whatever window is open over the page, one after the other. */
async function closeAll(page: Page): Promise<void> {
  const open = page.locator('mh-sheet[open]');
  for (let left = await open.count(); left > 0; left -= 1) {
    await page.keyboard.press('Escape');
    await expect(open).toHaveCount(left - 1);
  }
}

interface Chosen { name: string; buffer: Buffer }
/** As somebody does it: with the button, and then in the window of the device itself. */
async function choose(page: Page, ...files: Chosen[]): Promise<void> {
  const asked = page.waitForEvent('filechooser');
  await filesWindow(page).getByRole('button', { name: 'Toevoegen' }).click();
  await (await asked).setFiles(files.map((file) => ({ ...file, mimeType: 'application/octet-stream' })));
}

const kept = (page: Page): Promise<SeenFile[]> => page.evaluate(() => document.querySelector<App>('mh-app')!.ctx.files.source.view().files);
const names = async (page: Page): Promise<string[]> => (await kept(page)).map(({ name }) => name).sort();
async function bytesOfFile(page: Page, name: string, size: 'whole' | 'small' = 'whole'): Promise<Buffer> {
  const { id } = (await kept(page)).find((file) => file.name === name)!;
  return Buffer.from(await page.evaluate(async ([id, size]) => {
    const all = (await document.querySelector<App>('mh-app')!.ctx.files.source.bytes(id, size))!;
    let letters = '';
    for (let at = 0; at < all.length; at += 8192) letters += String.fromCharCode(...all.subarray(at, at + 8192));
    return btoa(letters);
  }, [id, size] as const), 'base64');
}

const notesIn = (bytes: Buffer): string[] => NOTES.filter((note) => bytes.includes(note));
/** How large a picture is, and the colours in the middle of its left and right side. */
const sides = (page: Page, bytes: Buffer) => page.evaluate(async (text) => {
  const image = await createImageBitmap(new Blob([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))]));
  const { width, height } = image;
  const pen = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d')!;
  pen.drawImage(image, 0, 0);
  const at = (x: number): number[] => [...pen.getImageData(x, Math.round(height / 2), 1, 1).data];
  return { width, height, left: at(Math.round(width * 0.02)), right: at(Math.round(width * 0.98) - 1) };
}, bytes.toString('base64'));

const DRAWINGS = 'tests/files/fixtures/svg';
/** Icons as the app has them itself, and as drawing programs save them. */
const ICONS: readonly (readonly [name: string, path: string])[] = [
  ...['lightbulb', 'lightbulb-fill', 'coffee_maker', 'garage_home', 'lock', 'mode_fan', 'sunny', 'water_drop', 'door_front', 'thermostat'].map((name) => [name, `node_modules/@material-symbols/svg-400/rounded/${name}.svg`] as const),
  ...['figma', 'illustrator', 'inkscape', 'sketch'].map((name) => [name, `${DRAWINGS}/drawn/${name}.svg`] as const),
];
/** What part of the points of each two drawings differs to the eye, and whether there is anything to see at all. */
const unlikeDrawings = (page: Page, pairs: [name: string, before: string, after: string][]): Promise<{ name: string; apart: number }[]> => page.evaluate((all) => {
  const SIDE = 96;
  const pointsOf = async (svg: string): Promise<Uint8ClampedArray> => {
    const image = new Image(SIDE, SIDE);
    image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    await image.decode();
    const pen = Object.assign(document.createElement('canvas'), { width: SIDE, height: SIDE }).getContext('2d')!;
    pen.drawImage(image, 0, 0, SIDE, SIDE);
    return pen.getImageData(0, 0, SIDE, SIDE).data;
  };
  return Promise.all(all.map(async ([name, before, after]) => {
    const [one, other] = await Promise.all([pointsOf(before), pointsOf(after)]);
    let [apart, seen] = [0, 0];
    for (let at = 0; at < one.length; at += 4) {
      if (one[at + 3]! > 0) seen += 1;
      if ([0, 1, 2, 3].some((channel) => Math.abs(one[at + channel]! - other[at + channel]!) > 16)) apart += 1;
    }
    return { name, apart: seen === 0 ? 1 : apart / (SIDE * SIDE) };
  }));
}, pairs);

/** What drawings do that somebody opens by themselves, where no policy forbids anything: what they ask for, and what they call out. */
async function acts(browser: Browser, drawings: string[]): Promise<string[]> {
  const context = await browser.newContext();
  const page = await context.newPage();
  const told: string[] = [];
  const HOME = 'http://drawings.test/';
  await context.route('**/*', (route) => {
    const url = route.request().url();
    const drawing = drawings[Number(url.slice(HOME.length).match(/^(\d+)\.svg$/)?.[1])];
    if (url === HOME) return route.fulfill({ contentType: 'text/html', body: drawings.map((_, at) => `<iframe src="${at}.svg"></iframe>`).join('') });
    if (drawing !== undefined) return route.fulfill({ contentType: 'image/svg+xml', body: drawing });
    told.push(url);
    return route.abort();
  });
  page.on('dialog', (dialog) => { told.push(`said ${dialog.message()}`); void dialog.dismiss(); });
  await page.goto(HOME);
  await context.close();
  return told;
}

/** The photo that is seen behind the page. */
const behind = (page: Page): Locator => page.locator('mh-dashboard mh-backdrop mh-photo img.shown').first();
const shownBehind = (page: Page): Promise<string | null> => behind(page).getAttribute('src');
const widthBehind = (page: Page): Promise<number> => behind(page).evaluate((image: HTMLImageElement) => image.naturalWidth);
/** How well texts of the page can be read: on the page itself, in the rail, and in a section without a frame. */
function reads(page: Page): Promise<Record<string, number>> {
  const loose = page.locator('mh-section').filter({ hasText: 'Losse lampen' });
  return contrast(page, {
    date: page.locator('mh-header [part~="date"]'), greeting: page.locator('mh-header h1'), rail: page.locator('mh-rail button.kept .name').first(),
    title: loose.getByRole('heading'), count: loose.locator('.count'), 'tile on': loose.locator('mh-light-tile').first().locator('.name'),
    'name on the page': loose.locator('mh-light-tile').last().locator('.name'), 'state on the page': loose.locator('mh-light-tile').last().locator('.state'),
  });
}

/** What a file is called once it is kept. */
const nameOf = (file: string): string => nameFrom(file, 'foto');
const drawn = async (page: Page, of: Picture): Promise<Buffer> => (await picture(page, of))!;

/** Files of this device held over a place of the page, and let go there. Only Chromium can be given real ones, over its own protocol. */
async function drop(page: Page, browserName: string, file: Chosen, [x, y]: readonly [number, number], held: () => Promise<void> = async () => {}): Promise<void> {
  if (browserName === 'chromium') {
    const path = test.info().outputPath(file.name);
    mkdirSync(test.info().outputDir, { recursive: true });
    writeFileSync(path, file.buffer);
    const client = await page.context().newCDPSession(page);
    const send = (type: 'dragEnter' | 'dragOver' | 'drop'): Promise<unknown> => client.send('Input.dispatchDragEvent', { type, x, y, data: { items: [], files: [path], dragOperationsMask: 1 } });
    await send('dragEnter');
    await send('dragOver');
    await held();
    await send('drop');
    await client.detach();
    return;
  }
  const send = (types: string[]): Promise<void> => page.evaluate(([types, name, text, x, y]) => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))], name));
    let at: Element = document.elementFromPoint(x, y)!;
    while (at.shadowRoot?.elementFromPoint(x, y) && at.shadowRoot.elementFromPoint(x, y) !== at) at = at.shadowRoot.elementFromPoint(x, y)!;
    for (const type of types) at.dispatchEvent(new DragEvent(type, { dataTransfer: data, clientX: x, clientY: y, bubbles: true, composed: true, cancelable: true }));
  }, [types, file.name, file.buffer.toString('base64'), x, y] as const);
  await send(['dragenter', 'dragover']);
  await held();
  await send(['drop']);
}

/** Pastes a picture. Only Chromium lets a test put a real one on the clipboard. */
async function paste(page: Page, browserName: string, png: Buffer): Promise<void> {
  if (browserName === 'chromium') {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.evaluate(async (text) => navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))], { type: 'image/png' }) })]), png.toString('base64'));
    return page.keyboard.press('ControlOrMeta+V');
  }
  await page.evaluate((text) => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))], 'image.png', { type: 'image/png' }));
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, composed: true, cancelable: true }));
  }, png.toString('base64'));
}

test('files come in by choosing, dropping and pasting, a large photo of a camera and drawings among them, and stay with only a key', async ({ browser, browserName }) => {
  // one page goes through all of it: seconds here, and more where a photo of 24 million points takes long
  test.setTimeout(150_000);
  const { context, page, clean } = await keyed(browser);
  await openFiles(page);

  await test.step('chosen, dropped and pasted', async () => {
    await choose(page, { name: 'Avondmeer.png', buffer: await drawn(page, { width: 900, height: 600, grain: 8 }) }, { name: 'Sierletter.woff2', buffer: readFileSync('src/ui/fonts/fraunces-latin-wght-normal.woff2') });
    await expect(line(page, 'avondmeer')).toContainText('Uit Avondmeer.png · 900 × 600 · ');
    await expect(line(page, 'sierletter')).toContainText('Uit Sierletter.woff2');
    const box = (await filesWindow(page).locator('.panel').boundingBox())!;
    const address = page.url();
    const beach = await drawn(page, { width: 600, height: 800, type: 'image/jpeg', colours: ['#dfe9f2', '#f3e6c8'] });
    // beside the window it is nobody's, and the browser does not open it either
    await drop(page, browserName, { name: 'Naast.jpg', buffer: beach }, [box.x / 2, box.y + 400], () => expect(filesWindow(page).getByText('Laat los om toe te voegen')).toHaveCount(0));
    await drop(page, browserName, { name: 'Strand.jpg', buffer: beach }, [box.x + box.width / 2, box.y + 400], () => expect(filesWindow(page).getByText('Laat los om toe te voegen')).toBeVisible());
    await expect(line(page, 'strand')).toContainText('Uit Strand.jpg · 600 × 800 · ');
    await expect(filesWindow(page).getByText('Laat los om toe te voegen')).toHaveCount(0);
    await paste(page, browserName, await drawn(page, { width: 300, height: 200 }));
    await expect(line(page, 'image')).toContainText('Uit image.png · 300 × 200 · ');
    expect([page.url(), await names(page)]).toEqual([address, ['avondmeer', 'image', 'sierletter', 'strand']]);
  });

  await test.step('what cannot be kept says why', async () => {
    const heic = Buffer.from(bytesOf([0, 0, 0, 24], 'ftyp', 'heic', [0, 0, 0, 0], 'mif1heic', new Uint8Array(64)));
    await choose(page, { name: 'IMG_2041.HEIC', buffer: heic }, { name: 'Oude letter.ttf', buffer: Buffer.from(bytesOf('\0\x01\0\0', new Uint8Array(200))) }, { name: 'Uitzicht.png', buffer: blackPng(8200, 5000) });
    // Safari reads a real one, but nobody reads this
    await expect(line(page, 'IMG_2041.HEIC')).toContainText('Deze browser kan HEIC niet lezen. Exporteer de foto als JPEG, of kies hem op een iPhone.');
    await expect(line(page, 'Oude letter.ttf')).toContainText('Dit is geen woff2-lettertype; niets bewaard');
    await expect(line(page, 'Uitzicht.png')).toContainText('Deze foto is groter dan 40 miljoen beeldpunten; niets bewaard');
    expect(await names(page)).toEqual(['avondmeer', 'image', 'sierletter', 'strand']);
  });

  await test.step('a photo of 24 million points, held on its side: upright, smaller, and without a word of what the camera wrote', async () => {
    const blank = await context.newPage();
    // what is at the top of the photo as it was taken, is on its right once it stands upright
    const photo = fromCamera(await drawn(blank, { width: 6000, height: 4000, type: 'image/jpeg', colours: ['#1d3f6e', '#f2b36b'] }));
    const made = (await picture(blank, { width: 8, height: 8, type: 'image/webp' })) === null ? 'image/jpeg' : 'image/webp';
    await blank.close();
    expect(notesIn(photo)).toEqual(['Exif', 'http://ns.adobe.com/xap', 'GPS 52.1', 'GPSLatitude']);
    await choose(page, { name: 'IMG_2042.jpg', buffer: photo });
    await expect(line(page, 'img-2042')).toContainText('Uit IMG_2042.jpg · rechtop gezet · 1280 × 1920 · ', { timeout: 30_000 });
    // Safari makes no WebP
    expect((await kept(page)).find(({ name }) => name === 'img-2042')).toMatchObject({ type: made, width: 1280, height: 1920 });
    for (const [size, wide, high] of [['whole', 1280, 1920], ['small', 320, 480]] as const) {
      const bytes = await bytesOfFile(page, 'img-2042', size);
      expect(notesIn(bytes)).toEqual([]);
      const { width, height, left, right } = await sides(page, bytes);
      expect([width, height]).toEqual([wide, high]);
      expect([left[0]! > left[2]!, right[0]! < right[2]!], `${size}: ${left} and ${right}`).toEqual([true, true]);
    }
  });

  await test.step('a drawing looks as it did before it was cleaned', async () => {
    const icons = ICONS.map(([name, path]) => ({ name: `${name}.svg`, buffer: readFileSync(path) }));
    await choose(page, ...icons);
    await expect(filesWindow(page).locator('mh-files-adding li.done')).toHaveCount(icons.length, { timeout: 15_000 });
    const pairs: [string, string, string][] = [];
    // of a colour in two ways, the one that only newer browsers know is not kept: an old tablet would draw nothing there
    const before = (drawing: Buffer): string => drawing.toString().replace(/[a-z-]+:color\(display-p3 [^)]*\);/g, '');
    for (const { name, buffer } of icons) pairs.push([name, before(buffer), (await bytesOfFile(page, nameOf(name))).toString()]);
    expect((await unlikeDrawings(page, pairs)).filter(({ apart }) => apart > 0.01)).toEqual([]);
  });

  await test.step('a drawing that would do something does nothing once it is kept, wherever it is drawn', async () => {
    const evil = readdirSync(`${DRAWINGS}/evil/cleaned`).map((name) => ({ name: `kwaad-${name}`, buffer: readFileSync(`${DRAWINGS}/evil/cleaned/${name}`) }));
    await choose(page, ...evil);
    await expect(filesWindow(page).locator('mh-files-adding li.done')).toHaveCount(evil.length, { timeout: 15_000 });
    const texts: string[] = [];
    for (const { name } of evil) texts.push((await bytesOfFile(page, nameOf(name))).toString());
    // opened by themselves: as they came they ask for things from elsewhere and call out, as they are kept they do not
    expect((await acts(browser, evil.map(({ buffer }) => buffer.toString()))).length).toBeGreaterThan(20);
    expect(await acts(browser, texts)).toEqual([]);
    // and on the page itself as a picture, a background and a mask
    expect(await page.evaluate(async () => {
      const { source } = document.querySelector<App>('mh-app')!.ctx.files;
      const sheet = document.createElement('div');
      document.body.append(sheet);
      const all = source.view().files.filter(({ name }) => name.startsWith('kwaad-'));
      const shown = await Promise.all(all.map(async ({ id }) => {
        await source.bytes(id);
        const address = source.address(id)!;
        const box = document.createElement('div');
        for (const [name, value] of Object.entries({ width: '48px', height: '48px', 'background-image': `url("${address}")`, 'mask-image': `url("${address}")` })) box.style.setProperty(name, value);
        const image = new Image(48, 48);
        image.src = address;
        sheet.append(box, image);
        await image.decode();
        return image.naturalWidth > 0;
      }));
      for (let frame = 0; frame < 3; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
      sheet.remove();
      return shown.filter((own) => own).length;
    })).toBe(evil.length);
  });

  await test.step('all of it is there after a reload', async () => {
    const before = await names(page);
    await page.reload();
    await openFiles(page);
    await expect.poll(() => names(page)).toEqual(before);
    await filesWindow(page).getByRole('button', { name: /^Foto’s/ }).click();
    await expect(card(page, 'img-2042').locator('mh-photo img.shown')).toBeVisible();
    await closeAll(page);
  });

  await test.step('a new theme with a photo: every text on the page can be read on it', async () => {
    await page.getByRole('button', { name: 'Thema', exact: true }).click();
    await page.getByRole('radio', { name: /^Glas,/ }).click();
    await closeAll(page);
    await openFiles(page);
    await choose(page, { name: 'Nachtmeer.png', buffer: await drawn(page, { width: 1200, height: 800, colours: ['#0b1a24', '#1c4250', '#0a141a'] }) });
    await expect(line(page, 'nachtmeer')).toContainText('Uit Nachtmeer.png');
    for (const name of ['nachtmeer', 'strand']) {
      if (name === 'strand') await openFiles(page);
      await card(page, name).click();
      // in Glass every text over a photo has glass of its own, so one that is light all over is no reason to choose another
      await expect(filesWindow(page).getByText('Ook met 90% is tekst op deze foto niet overal te lezen')).toHaveCount(0);
      await filesWindow(page).getByRole('button', { name: 'Nieuw thema met deze foto' }).click();
      await expect(filesWindow(page).getByText(`Thema ${name.charAt(0).toUpperCase()}${name.slice(1)} gemaakt`)).toBeVisible();
      await closeAll(page);
      await expect.poll(() => shownBehind(page)).toBe(await addressOf(page, name));
      for (const mode of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: mode });
        await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
        const found = await reads(page);
        for (const [text, ratio] of Object.entries(found)) expect.soft(ratio, `${text} on ${name}, ${mode}`).toBeGreaterThanOrEqual(4.5);
      }
      await page.emulateMedia({ colorScheme: 'light' });
    }
  });

  await test.step('replaced and put back, the page shows the one it is now', async () => {
    const before = await shownBehind(page);
    await openFiles(page);
    await card(page, 'strand').click();
    const asked = page.waitForEvent('filechooser');
    await filesWindow(page).getByRole('button', { name: 'Vervangen' }).click();
    await (await asked).setFiles({ name: 'Ander.png', mimeType: 'image/png', buffer: await drawn(page, { width: 700, height: 500, colours: ['#20232b', '#7d5ba6'] }) });
    await expect(filesWindow(page).getByText('Vervangen. De vorige versie staat bij Net weggegooid.')).toBeVisible();
    await expect.poll(() => shownBehind(page)).not.toBe(before);
    expect([await shownBehind(page), await widthBehind(page)]).toEqual([await addressOf(page, 'strand'), 700]);
    await filesWindow(page).getByRole('button', { name: 'Terug', exact: true }).click();
    await filesWindow(page).getByRole('button', { name: /^Net weggegooid/ }).click();
    await card(page, 'strand').click();
    await filesWindow(page).getByRole('button', { name: 'Terugzetten' }).click();
    await expect(filesWindow(page).getByText('Teruggezet als strand')).toBeVisible();
    await expect.poll(() => widthBehind(page)).toBe(600);
    expect(await shownBehind(page)).toBe(await addressOf(page, 'strand'));
    await closeAll(page);
  });

  await test.step('opened with #veilig nothing of a file is shown, and one can still be thrown away', async () => {
    await expect(behind(page)).toHaveCount(1);
    // a new page, not a jump within this one
    await page.goto('about:blank');
    await page.goto('/#veilig');
    await openFiles(page);
    expect((await names(page)).length).toBeGreaterThan(60);
    await expect(card(page, 'strand')).toBeVisible();
    await expect(page.locator('mh-photo img')).toHaveCount(0);
    expect(await page.evaluate(() => [...document.adoptedStyleSheets, ...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]).filter(({ cssText }) => cssText.includes('blob:')).length)).toBe(0);
    await card(page, 'strand').click();
    await expect(page.locator('mh-photo img')).toHaveCount(0);
    await filesWindow(page).getByRole('button', { name: 'Weggooien' }).click();
    await filesWindow(page).getByRole('group').getByRole('button', { name: 'Weggooien' }).click();
    await expect(filesWindow(page).getByText('strand weggegooid')).toBeVisible();
  });

  await test.step('a theme whose photo is gone is there without it, and can be read', async () => {
    await page.goto('about:blank');
    await page.goto('/');
    await expect(page.locator('mh-light-tile').first()).toBeVisible();
    await openFiles(page);
    expect(await names(page)).not.toContain('strand');
    await closeAll(page);
    await expect(behind(page)).toHaveCount(0);
    for (const [text, ratio] of Object.entries(await reads(page))) expect.soft(ratio, text).toBeGreaterThanOrEqual(4.5);
  });
  await clean();
});

/** One that nobody can miss. */
const LOUD = { width: 900, height: 600, type: 'image/jpeg', grain: 60, colours: ['#ff2fd0', '#20e0ff'] } as const;
/** A photo wherever own CSS can bring one, and over all that would let it. */
const EVERYWHERE = ['page-backdrop', 'section-backdrop', 'hero-backdrop', 'tile-backdrop'].map((part) => (
  `::part(${part})::before { content: ""; position: absolute; inset: 0; background-image: url("asset:avondmeer"); background-size: cover; z-index: 10; scale: 4; }`)).join('\n');

test('with a photo behind the page, one on every tile, and one that would come over everything, an alarm, a window and a question are what they are without', async ({ browser }) => {
  const { page, clean } = await example(browser);
  await page.setViewportSize({ width: 1280, height: 2600 });
  // the theme names a photo that is not there: everything is drawn without it
  await (await seenWindow(page, 'theme')).evaluate((panel, text) => panel.dispatchEvent(new CustomEvent('look-save', { detail: {
    file: { format: 2, id: 't-00000000000000aa', name: 'Eigen', maker: '', base: 'rustig', seed: '#3b6939', userSeed: false, knobs: {}, app: '1.9.0', values: { both: { 'page-photo': 'asset:avondmeer' } }, css: { version: 2, text } },
    cssFrom: 'house',
  } })), EVERYWHERE);
  // every alarm there is goes off, and after that nothing changes any more
  await page.evaluate(() => {
    const { store } = document.querySelector<App>('mh-app')!.ctx;
    for (const { id, capabilities } of store.getDevices()) for (const name of Object.keys(capabilities)) if (/^alarm_/.test(name)) store.apply({ type: 'capability', deviceId: id, capabilityId: name, value: true, at: null });
    Object.assign(store, { apply: () => {} });
  });
  const alarms = page.locator('mh-dashboard [state="danger"]');
  await expect(page.locator('mh-chip[part~="alert"]').first()).toBeVisible();
  expect(await alarms.count()).toBeGreaterThan(2);

  const taken = async (mode: 'light' | 'dark') => {
    // whoever uses keys sees where the focus is: that is the same each time
    await page.keyboard.press('Escape');
    await page.emulateMedia({ colorScheme: mode });
    await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
    const [tiles, chips, still] = [await insides(alarms), await insides(page.locator('mh-chip[part~="alert"]')), await insides(page.locator('mh-dashboard mh-light-tile'))];
    const plain = await page.screenshot({ animations: 'disabled' });
    // the lock of the house: its window, and a question about it over that
    const lock = (what: 'window' | 'question'): Promise<void> => page.evaluate((what) => {
      const { ctx } = document.querySelector<App>('mh-app')!;
      const { id } = ctx.store.getDevices().find((device) => device.capabilities['locked'])!;
      if (what === 'window') ctx.actions.openDevice(id);
      else void ctx.widgets.ask(id, 'locked', false, 'Een widget');
    }, what);
    const [panel, question] = [page.locator('mh-device-panel .panel'), page.locator('[role="alertdialog"]:not([inert])')];
    await lock('window');
    await expect(panel).toBeVisible();
    await lock('question');
    await expect(question).toBeVisible();
    const over = [await insides(panel), await insides(question)];
    const asked = await page.screenshot({ animations: 'disabled' });
    for (const left of [question, page.locator('mh-device-panel mh-sheet[open]')]) {
      await page.keyboard.press('Escape');
      await expect(left).toHaveCount(0);
    }
    const named = (name: string, boxes: Box[]) => Object.fromEntries(boxes.map((box, at) => [`${name} ${at + 1}`, box]));
    return { plain, asked, lies: { ...named('alarm', tiles), ...named('chip', chips) }, over: { ...named('window', over[0]!), ...named('question', over[1]!) }, still: named('lamp', still) };
  };
  const before = [await taken('light'), await taken('dark')];

  await put(page, 'avondmeer', await drawn(page, LOUD));
  await expect(behind(page)).toHaveCount(1);
  for (const [at, mode] of (['light', 'dark'] as const).entries()) {
    const [was, now] = [before[at]!, await taken(mode)];
    const zero = (places: Record<string, Box>) => Object.fromEntries(Object.keys(places).map((name) => [name, 0]));
    expect.soft([now.lies, now.over], mode).toEqual([was.lies, was.over]);
    expect.soft(await apart(page, was.plain, now.plain, was.lies), mode).toEqual(zero(was.lies));
    expect.soft(await apart(page, was.asked, now.asked, was.over), mode).toEqual(zero(was.over));
    // and it is there: the other tiles are drawn with it
    const others = await apart(page, was.plain, now.plain, was.still);
    expect(Math.min(...Object.values(others))).toBeGreaterThan(1000);
  }

  await test.step('out of the example house nothing of it is left', async () => {
    const address = (await addressOf(page, 'avondmeer'))!;
    await page.getByRole('button', { name: 'Instellingen', exact: true }).click();
    await page.getByRole('button', { name: 'Verbinden met je eigen Homey' }).click();
    await expect(page.locator('mh-dashboard')).toHaveCount(0);
    expect(await page.evaluate(async (address) => [(await indexedDB.databases()).map(({ name }) => name), await Object.assign(new Image(), { src: address }).decode().then(() => 'there', () => 'gone')], address)).toEqual([[], 'gone']);
    await enter(page);
    expect(await names(page)).toEqual([]);
  });
  await clean();
});

test.describe('every kind of tile in alarm', () => {
  withChecker();
  for (const mode of ['light', 'dark'] as const) {
    test(`is to the eye what it is without a photo on it: ${mode}`, async ({ page }) => {
      const problems = await openTiles(page, 'comfortable', { mode });
      await put(page, 'avondmeer', await drawn(page, LOUD));
      const address = await addressOf(page, 'avondmeer');
      const { sanitizeCss: read } = await source.ssrLoadModule('/src/theme/css/sanitize.ts') as { sanitizeCss: typeof sanitizeCss };
      const out = read(EVERYWHERE.replaceAll('page-backdrop', 'tile-inside'), { list: 'wide', keyframes: 'k', version: 2, assets: { picture: () => address } });
      const css = `${out.dashboard}${out.effects.dashboard}`;
      expect(css.split('url("blob:').length).toBeGreaterThan(2);
      expect(await unlike(page, { 'a photo on every tile': css })).toEqual([]);
      expect(problems).toEqual([]);
    });
  }
});

test('with the keyboard alone: a photo comes in, gets another name, becomes a theme, goes and comes back, and comes into own CSS where the cursor is', async ({ browser }) => {
  const { page, clean } = await example(browser);
  const press = (...keys: string[]) => keys.reduce(async (before, key) => { await before; await page.keyboard.press(key); }, Promise.resolve());
  /** Goes on with the key that everybody uses for that, until this has the focus. */
  const tabTo = async (role: 'button' | 'slider' | 'textbox', name: string | RegExp): Promise<Locator> => {
    const wanted = page.getByRole(role, { name, exact: true });
    for (let left = 200; left > 0 && !await wanted.first().evaluate((own) => own.matches(':focus')).catch(() => false); left -= 1) await page.keyboard.press('Tab');
    await expect(wanted.first()).toBeFocused();
    return wanted.first();
  };
  const go = async (name: string | RegExp): Promise<void> => {
    await tabTo('button', name);
    await page.keyboard.press('Enter');
  };
  await go('Thema');
  await go('Bestanden');
  const asked = page.waitForEvent('filechooser');
  await go('Toevoegen');
  await (await asked).setFiles({ name: 'Avondmeer.png', mimeType: 'image/png', buffer: await drawn(page, { width: 900, height: 600, colours: ['#0b1a24', '#1c4250', '#0a141a'] }) });
  await expect(line(page, 'avondmeer')).toContainText('Uit Avondmeer.png');
  await go(/^avondmeer, /);
  await go('Hernoemen');
  await expect(page.getByRole('textbox', { name: 'Nieuwe naam' })).toBeFocused();
  await press('ControlOrMeta+A');
  await page.keyboard.type('bergmeer');
  await page.keyboard.press('Enter');
  await expect.poll(() => names(page)).toEqual(['bergmeer']);
  // what the veil becomes is seen on the dashboard at once, and one button makes it right again
  await tabTo('slider', 'Sluier');
  await press('Home', 'ArrowRight');
  await expect(behind(page)).toHaveCount(1);
  await expect(page.getByRole('slider', { name: 'Sluier' })).toHaveAttribute('aria-valuetext', '1%, slecht te lezen');
  await go('Leesbaar maken');
  await expect(page.getByRole('slider', { name: 'Sluier' })).toHaveAttribute('aria-valuetext', /, goed leesbaar$/);
  await go('Nieuw thema met deze foto');
  await expect(filesWindow(page).getByText('Thema Bergmeer gemaakt')).toBeVisible();
  await expect(behind(page)).toHaveCount(1);

  await go('Weggooien');
  await expect(page.getByRole('button', { name: 'Annuleren' })).toBeFocused();
  await press('Shift+Tab', 'Enter');
  await expect(filesWindow(page).getByText('bergmeer weggegooid')).toBeVisible();
  await expect(behind(page)).toHaveCount(0);
  await go('Terugzetten');
  await expect(card(page, 'bergmeer')).toBeFocused();
  await expect(behind(page)).toHaveCount(1);
  await press('Escape');
  await expect(filesWindow(page).locator('mh-sheet[open]')).toHaveCount(0);

  await go('Alle waarden');
  await go('Eigen CSS');
  const field = await tabTo('textbox', 'Eigen CSS');
  await page.keyboard.type('::part(section-backdrop) { background-image: ; }');
  await press('ArrowLeft', 'ArrowLeft', 'ArrowLeft');
  await go('Invoegen uit Bestanden');
  await expect(filesWindow(page).getByRole('heading', { name: 'Kies een plaatje' })).toBeVisible();
  await go(/^bergmeer, /);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('::part(section-backdrop) { background-image: url("asset:bergmeer"); }');
  // what is typed now comes behind it
  await page.keyboard.type(', none');
  await expect(field).toHaveValue('::part(section-backdrop) { background-image: url("asset:bergmeer"), none; }');
  await expect.poll(() => page.locator('mh-section [part~="section-backdrop"]').first().evaluate((own) => getComputedStyle(own).backgroundImage)).toMatch(/^url\("blob:/);
  await clean();
});
