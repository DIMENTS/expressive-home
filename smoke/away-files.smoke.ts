import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page, type Route } from '@playwright/test';
import { viewOf } from '../src/files';
import { FILE_LIMITS } from '../src/files/limits';
import type { FileSource } from '../src/files/source';
import type { FilesDoc, FileType, StoredFile } from '../src/files/types';
import type { SectionLayout } from '../src/layout/types';
import { SHARED_FORMAT } from '../src/sync/protocol';
import type { ThemeFile } from '../src/theme/look';
import { ownSection, tileLayout } from '../tests/helpers/layout';
import { picture } from './pictures';
import { brokenPolicy } from './policy';

// The files of the house on a phone away from home, on a page with a key as on github.io: they come through the door of the
// app on the hub in pieces, and stay in the database of the browser until the phone is no longer paired. The cloud of the
// hub, its door (as the tests of the app hold it to) and its own library are made here.

const ID = '5f2a00000000000000000c83';
const CLOUD = `https://${ID}.connect.athom.com`;

/** Athom's library, as far as the dashboard uses it: a hub with one lamp. */
const LIBRARY = `
window.HomeyAPIV3Local = function () {
  const none = async () => ({});
  const lamp = { id: 'd-1', name: 'Lamp', zone: 'z-1', class: 'light', capabilities: ['onoff', 'dim'], available: true, ready: true,
    capabilitiesObj: { onoff: { id: 'onoff', type: 'boolean', value: true, setable: true, getable: true, title: 'Aan' },
      dim: { id: 'dim', type: 'number', value: 0.6, min: 0, max: 1, setable: true, getable: true, title: 'Helderheid' } } };
  return {
    sessions: { getSessionMe: async () => ({ scopes: ['homey'] }) },
    devices: { getDevices: async () => ({ 'd-1': lamp }), connect: async () => {}, on: () => {}, setCapabilityValue: none },
    zones: { getZones: async () => ({ 'z-1': { id: 'z-1', name: 'Woonkamer', parent: null } }) }, system: { getInfo: none },
    flow: { getFlows: none, getAdvancedFlows: none, triggerFlow: none, triggerAdvancedFlow: none },
    insights: { getLogs: none, getLogEntries: async () => [] },
    on: () => {}, destroy: () => {},
  };
};`;

/** The door of the app on the hub, as far as these pages ask it: a dashboard with a photo of the house behind it, as soon as there is one, and with these sections; and the theme of the house. */
function house({ sections = [], theme }: { sections?: SectionLayout[]; theme?: ThemeFile } = {}) {
  const layout = { dashboards: [{ id: 'overview', name: null, icon: null, sections, backdrop: { file: 'asset:avondmeer', focus: [50, 50], phone: true } }], known: [], names: {} };
  const doc: FilesDoc = { version: 1, revision: 0, files: [], trash: [] };
  const contents = new Map<string, Buffer>();
  const light = Buffer.alloc(2 + 6 * 24 * 16, 9).toString('base64');
  /** Each piece of a file that was asked for, by what it is of. */
  const pieces: string[] = [];
  let token: string | null = null;
  let last = 0;
  let reached = true;
  function answer(body: Record<string, unknown>): unknown {
    if (body['call'] === 'pair') {
      last += 1;
      token = String(last).repeat(43);
      return { token, device: { name: 'Telefoon', role: 'use' } };
    }
    if (token === null || body['token'] !== token) return { error: 'not-paired' };
    switch (body['call']) {
      case 'session': return { device: { name: 'Telefoon', role: 'use' }, format: SHARED_FORMAT, boot: 'b-1', revisions: { layouts: 1, looks: 0, rescue: 0, widgets: 0, files: doc.revision }, can: ['files'] };
      case 'layouts': return { revision: 1, layouts: { [ID]: layout }, sectionSeeds: {} };
      case 'looks': return { revision: 0, house: { theme: theme?.id ?? 'rustig', seed: null, mode: 'auto' }, themes: theme ? [theme] : [], boards: {}, rescue: 0 };
      case 'widgets': return { revision: 0, widgets: [] };
      case 'files': return { view: viewOf(doc, 'away') };
      case 'file': {
        const [part, piece] = [String(body['part']), Number(body['piece'])];
        pieces.push(`${part} ${piece}`);
        if (part === 'light') return { light };
        const all = contents.get(`${String(body['id'])}/${part}`);
        if (!all) return { error: 'none' };
        return { data: all.subarray(piece * FILE_LIMITS.piece, (piece + 1) * FILE_LIMITS.piece).toString('base64'), piece, pieces: Math.ceil(all.length / FILE_LIMITS.piece), type: doc.files.find(({ id }) => id === body['id'])!.type, total: all.length };
      }
      case 'unpair': { token = null; return {}; }
      default: return { error: 'bad' };
    }
  }
  function keep(id: string, name: string, type: FileType, whole: Buffer, more: Pick<StoredFile, 'kind'> & Partial<StoredFile>): string {
    contents.set(`${id}/whole`, whole);
    doc.files.push({ id, name, aliases: [], type, bytes: whole.length, small: 0, light: false, added: '2026-12-01T10:00:00.000Z', hash: 'b'.repeat(64), seal: '', by: 'laptop', from: 'house', ...more });
    doc.revision += 1;
    return id;
  }
  return {
    pieces,
    /** Somebody at home adds a photo; gives its number. */
    add(name: string, whole: Buffer, small: Buffer): string {
      const id = 'a1'.repeat(16);
      contents.set(`${id}/small`, small);
      return keep(id, name, 'image/jpeg', whole, { kind: 'photo', small: small.length, light: true, width: 1600, height: 1000 });
    },
    /** The same with a letter that changes by degrees, or a drawing. */
    addLetter: (name: string, whole: Buffer): string => keep('b2'.repeat(16), name, 'font/woff2', whole, { kind: 'font', variable: true }),
    addIcon: (name: string, whole: Buffer): string => keep('c3'.repeat(16), name, 'image/svg+xml', whole, { kind: 'icon' }),
    /** What the owner does with the phone in the settings of the app. */
    takeAway: () => { token = null; },
    paired: () => token !== null,
    /** Whether there is any connection with it. */
    reach: (now: boolean) => { reached = now; },
    answer: (route: Route) => (reached
      ? route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(answer(JSON.parse(route.request().postData() ?? '{}') as Record<string, unknown>)) })
      : route.abort('internetdisconnected')),
  };
}

/** A browser with a key for that hub. */
async function keyed(browser: Browser, home: ReturnType<typeof house>) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const broken = await brokenPolicy(context);
  const problems: string[] = [];
  await context.addInitScript((config) => {
    if (localStorage.getItem('dashboard.config') === null) localStorage.setItem('dashboard.config', config);
  }, JSON.stringify({ version: 3, connection: { homeyId: ID, localAddress: null, apiKey: 'de-sleutel' } }));
  await context.route('**/vendor/homey-api.js', (route) => route.fulfill({ contentType: 'text/javascript', body: LIBRARY }));
  await context.route(`${CLOUD}/api/manager/system/ping`, (route) => route.fulfill({ status: 200, body: 'ok', headers: { 'access-control-allow-origin': '*' } }));
  await context.route(`${CLOUD}/api/app/app.expressive.home/sync`, (route) => home.answer(route));
  const open = async (): Promise<Page> => {
    const page = await context.newPage();
    page.on('pageerror', (error) => problems.push(error.message));
    await page.goto('/');
    return page;
  };
  /** Nothing went wrong, and from the first page to the last nothing was tried that its policy does not allow. */
  const clean = async () => {
    // what a page just told is here once it answers
    for (const page of context.pages()) await page.evaluate(() => true);
    expect([problems, broken]).toEqual([[], []]);
    await context.close();
  };
  return { open, clean };
}

interface App extends HTMLElement { ctx: { files: { source: FileSource } } }
const library = (page: Page) => page.evaluate(() => {
  const { source } = document.querySelector<App>('mh-app')!.ctx.files;
  return { where: source.where, names: source.view().files.map(({ name }) => name) };
});

/** What this browser really has: every name in its two shelves, with how many bytes there are under it. */
const shelves = (page: Page): Promise<{ away: Record<string, number>; own: Record<string, number> }> => page.evaluate(async () => {
  const asked = indexedDB.open('expressive-home-files');
  const db = await new Promise<IDBDatabase>((done, fail) => { asked.onsuccess = () => done(asked.result); asked.onerror = () => fail(asked.error); });
  const read = <T>(of: IDBRequest<T>): Promise<T> => new Promise((done) => { of.onsuccess = () => done(of.result); });
  const all = async (name: string): Promise<Record<string, number>> => {
    const shelf = db.transaction(name).objectStore(name);
    const [keys, values] = await Promise.all([read(shelf.getAllKeys()), read(shelf.getAll())]);
    return Object.fromEntries(keys.map((key, at) => [String(key), values[at] instanceof Uint8Array ? values[at].length : 0]));
  };
  const found = { away: await all('away'), own: await all('own') };
  db.close();
  return found;
});

/** How wide the photo is that is seen behind the dashboard; 0 without one. The small version stands for one that is on its way. */
const behind = (page: Page): Promise<number> => page.locator('mh-dashboard mh-backdrop mh-photo img.shown').evaluateAll((all) => (all as HTMLImageElement[]).reduce((most, { naturalWidth }) => Math.max(most, naturalWidth), 0));

/** Waits for the photo of the house; a page that pairs, or is no longer paired, begins anew by itself. */
const photo = (page: Page): Promise<void> => expect.poll(() => behind(page).catch(() => 0), { timeout: 10_000 }).toBe(1600);

async function pair(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Instellingen', exact: true }).click();
  await page.getByRole('button', { name: 'Koppelen met je Homey' }).click();
  await page.getByRole('textbox', { name: 'Code' }).fill('12345678');
  await page.getByRole('button', { name: 'Koppelen', exact: true }).click();
}

/** A photo of about a megabyte: as large as the hub takes one, and more than two pieces of it. */
async function large(page: Page): Promise<Buffer> {
  for (const quality of [0.95, 0.9, 0.85, 0.8, 0.7, 0.6, 0.5]) {
    const made = await picture(page, { width: 1600, height: 1000, type: 'image/jpeg', grain: 40, quality });
    if (made!.length <= FILE_LIMITS.photo) return made!;
  }
  throw new Error('every one of them is too large');
}

test('a photo of the house comes through the door once, and is there without a connection; unpaired nothing of it is left, and what the browser had itself is', async ({ browser }) => {
  const home = house();
  const { open, clean } = await keyed(browser, home);
  const page = await open();
  await expect(page.locator('mh-dashboard mh-header h1')).toBeVisible();

  // a file of this browser alone
  const own = await picture(page, { width: 320, height: 200, type: 'image/jpeg' });
  expect(await page.evaluate(async (text) => {
    const done = await document.querySelector<App>('mh-app')!.ctx.files.source.add({ name: 'eigen', kind: 'photo', whole: Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0)) });
    return 'no' in done ? done.no : done.file.name;
  }, own!.toString('base64'))).toBe('eigen');
  const kept = await shelves(page);
  expect([Object.keys(kept.away), Object.values(kept.own).sort()]).toEqual([[], [0, own!.length].sort()]);

  const whole = await large(page);
  expect(whole.length).toBeGreaterThan(2 * FILE_LIMITS.piece);
  const small = (await picture(page, { width: 480, height: 300, type: 'image/jpeg' }))!;
  const id = home.add('avondmeer', whole, small);
  await pair(page);
  await photo(page);
  expect(home.pieces.filter((piece) => piece.startsWith('whole')).sort()).toEqual(['whole 0', 'whole 1', 'whole 2']);
  expect(await library(page)).toEqual({ where: 'door', names: ['avondmeer'] });
  await expect.poll(async () => Object.keys((await shelves(page)).away).sort()).toEqual([`${ID}/${id}/light`, `${ID}/${id}/small`, `${ID}/${id}/whole`, `${ID}/list`].sort());
  expect(await shelves(page)).toMatchObject({ away: { [`${ID}/${id}/whole`]: whole.length, [`${ID}/${id}/small`]: small.length }, own: kept.own });

  // opened again: nothing of the photo is asked for any more; and it is there when the door gives nothing at all
  home.pieces.length = 0;
  await page.reload();
  await photo(page);
  home.reach(false);
  await page.reload();
  await photo(page);
  expect(home.pieces).toEqual([]);

  // unpaired on this page: also the other one has nothing left, as soon as it looks again
  home.reach(true);
  const other = await open();
  await photo(other);
  await page.getByRole('button', { name: 'Instellingen', exact: true }).click();
  await page.getByRole('button', { name: 'Ontkoppelen' }).click();
  await expect.poll(home.paired).toBe(false);
  await other.evaluate(() => { window.dispatchEvent(new Event('online')); });
  for (const one of [page, other]) {
    await expect.poll(() => library(one).catch(() => null), { timeout: 10_000 }).toEqual({ where: 'browser', names: ['eigen'] });
    expect(await behind(one)).toBe(0);
    expect(await shelves(one)).toEqual({ away: {}, own: kept.own });
  }
  await other.close();

  // paired again, and taken away by the owner while no page was open
  await page.keyboard.press('Escape');
  await pair(page);
  await photo(page);
  await expect.poll(async () => Object.keys((await shelves(page)).away).length).toBe(4);
  await page.close();
  home.takeAway();
  const later = await open();
  await expect.poll(() => library(later).catch(() => null), { timeout: 10_000 }).toEqual({ where: 'browser', names: ['eigen'] });
  expect(await behind(later)).toBe(0);
  expect(await shelves(later)).toEqual({ away: {}, own: kept.own });
  // and what was there from before is still to be seen
  expect(await later.evaluate(async () => {
    const { source } = document.querySelector<App>('mh-app')!.ctx.files;
    return (await source.bytes(source.view().files[0]!.id))?.length;
  })).toBe(own!.length);
  await clean();
});

test('the letter and the icon of the house that its theme uses are on a phone away from home, also without a connection, and are gone once it is no longer paired', async ({ browser }) => {
  const lampTile = tileLayout({ kind: 'light', id: 'd-1:light', deviceId: 'd-1', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' });
  const home = house({
    sections: [ownSection('own:lamps', [lampTile])],
    theme: {
      format: 2, id: 't-00000000000000c1', name: 'Eigen', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0',
      values: { both: { 'font-family': 'asset:sierletter', 'icon-file-lightbulb': 'asset:blad' } },
    },
  });
  const letter = readFileSync('src/ui/fonts/fraunces-latin-wght-normal.woff2');
  const ids = [
    home.addLetter('sierletter', letter),
    home.addIcon('blad', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 21C3 9 9 3 21 3c0 12-6 18-18 18z"/></svg>')),
  ];
  const { open, clean } = await keyed(browser, home);
  const page = await open();
  await expect(page.locator('mh-dashboard mh-header h1')).toBeVisible();

  /** What the tile of the lamp is written in and shows, and which letters of the house are on the page. */
  const seen = async (one: Page) => {
    const tile = one.locator('mh-dashboard mh-light-tile').first();
    return {
      written: await tile.locator('.tile').evaluate((element) => getComputedStyle(element).fontFamily.includes('own-')),
      letters: await one.evaluate(() => [...document.fonts].filter(({ family }) => family.includes('own-')).map(({ status }) => status)),
      drawn: await tile.locator('.icon mh-icon .mask').count(),
    };
  };
  const [PLAIN, DRESSED] = [{ written: false, letters: [] as string[], drawn: 0 }, { written: true, letters: ['loaded'], drawn: 1 }];
  const shows = (one: Page, what: typeof PLAIN) => expect.poll(() => seen(one).catch(() => null), { timeout: 15_000 }).toEqual(what);
  await shows(page, PLAIN);
  await pair(page);
  await shows(page, DRESSED);
  const kept = [`${ID}/list`, ...ids.map((id) => `${ID}/${id}/whole`)].sort();
  await expect.poll(async () => Object.keys((await shelves(page)).away).sort()).toEqual(kept);
  expect((await shelves(page)).away[`${ID}/${ids[0]}/whole`]).toBe(letter.length);

  // opened again without the door: from what the phone kept
  home.pieces.length = 0;
  home.reach(false);
  await page.reload();
  await shows(page, DRESSED);
  expect(home.pieces).toEqual([]);

  home.reach(true);
  await page.reload();
  await shows(page, DRESSED);
  await page.getByRole('button', { name: 'Instellingen', exact: true }).click();
  await page.getByRole('button', { name: 'Ontkoppelen' }).click();
  await expect.poll(home.paired).toBe(false);
  await shows(page, PLAIN);
  await expect.poll(() => shelves(page).catch(() => null)).toEqual({ away: {}, own: {} });
  await page.reload();
  await shows(page, PLAIN);
  await clean();
});
