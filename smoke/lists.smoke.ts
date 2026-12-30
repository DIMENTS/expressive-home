import { expect, test, type Browser, type BrowserContext, type Locator, type Page, type Route } from '@playwright/test';
import { SHARED_FORMAT } from '../src/sync/protocol';
import { rowKey } from '../src/widgets/list';
import { parseStoreOps, type StoreAsk } from '../src/widgets/stores';
import { hubStores, storeId } from '../tests/helpers/hub-stores';
import { brokenPolicy } from './policy';
import { tipSeen } from './touch';

// A list to tick off, on a page with a key as on github.io: kept by the browser itself, over the keyboard of a phone, and
// through the door of the app on the hub once that is paired. The cloud of the hub and its own library are made here; what
// the hub keeps of the list, and who may change it, is the code of the app itself.

const ID = '5f2a00000000000000000c82';
const CLOUD = `https://${ID}.connect.athom.com`;
const TOKEN = 'b'.repeat(43);
/** The list this browser has by itself, and the one of the house. */
const [OWN, HOUSE] = [storeId(0xa1), storeId(0xb2)];

/** Athom's library, as far as the dashboard uses it: a hub with one lamp. */
const LIBRARY = `
window.HomeyAPIV3Local = function () {
  const none = async () => ({});
  const lamp = { id: 'd-1', name: 'Lamp', zone: 'z-1', class: 'light', capabilities: ['onoff'], available: true, ready: true,
    capabilitiesObj: { onoff: { id: 'onoff', type: 'boolean', value: true, setable: true, getable: true, title: 'Aan' } } };
  return {
    sessions: { getSessionMe: async () => ({ scopes: ['homey'] }) },
    devices: { getDevices: async () => ({ 'd-1': lamp }), connect: async () => {}, on: () => {}, setCapabilityValue: none },
    zones: { getZones: async () => ({ 'z-1': { id: 'z-1', name: 'Woonkamer', parent: null } }) }, system: { getInfo: none },
    flow: { getFlows: none, getAdvancedFlows: none, triggerFlow: none, triggerAdvancedFlow: none },
    insights: { getLogs: none, getLogEntries: async () => [] },
    on: () => {}, destroy: () => {},
  };
};`;

const listTile = (store: string, title: string) => ({ id: `t-${title}`, spec: { kind: 'widget', id: `t-${title}`, size: 'wide', widget: 'list', settings: { title, store } }, size: 'wide', label: null, icon: null, source: 'device' });
const note = (id: string) => ({ id, spec: { kind: 'widget', id, size: 'wide', widget: 'note', settings: { title: id, text: '' } }, size: 'wide', rows: 3, label: null, icon: null, source: 'device' });
const dashboards = (...tiles: object[]) => ({ dashboards: [{ id: 'overview', name: null, icon: null, sections: [{ id: 'own:a', kind: 'own', column: 'left', name: 'Thuis', icon: null, tiles, hero: null }] }], known: [], names: {} });

/** What a browser keeps for the lists, as text; empty when it never made a database for them. */
const onTheDisk = (page: Page): Promise<string> => page.evaluate(async () => {
  if (!(await indexedDB.databases()).some(({ name }) => name === 'expressive-home-stores')) return '';
  const asked = indexedDB.open('expressive-home-stores');
  const db = await new Promise<IDBDatabase>((done) => { asked.onsuccess = () => done(asked.result); });
  const shelf = db.transaction('kept').objectStore('kept');
  const read = <T>(of: IDBRequest<T>): Promise<T> => new Promise((done) => { of.onsuccess = () => done(of.result); });
  const all = JSON.stringify([await read(shelf.getAllKeys()), await read(shelf.getAll())]);
  db.close();
  return all;
});

/** The door of the app on the hub, as far as these pages ask it, over what the app keeps of its lists. */
async function house() {
  const { stores } = await hubStores([{ id: HOUSE, widget: 'list', title: 'Van iedereen', boards: 1 }]);
  const home = { device: 'home', away: false };
  const add = (id: string, text: string) => stores.write({ id: HOUSE, widget: 'list' }, [{ set: rowKey(id), value: { text, done: false, order: id } }], home);
  let paired = false;
  function answer(body: Record<string, unknown>): unknown {
    if (body['call'] === 'pair') {
      paired = true;
      return { token: TOKEN, device: { name: 'Telefoon', role: 'use' } };
    }
    if (!paired || body['token'] !== TOKEN) return { error: 'not-paired' };
    const who = { device: 'phone', away: true };
    switch (body['call']) {
      case 'session': return { device: { name: 'Telefoon', role: 'use' }, format: SHARED_FORMAT, boot: 'b-1', revisions: { layouts: 1, looks: 0, rescue: 0, widgets: 0, stores: stores.revision() }, can: ['stores'] };
      case 'layouts': return { revision: 1, layouts: { [ID]: dashboards(listTile(HOUSE, 'Van iedereen')) }, sectionSeeds: {} };
      case 'looks': return { revision: 0, house: { theme: 'rustig', seed: null, mode: 'auto' }, themes: [], boards: {}, rescue: 0 };
      case 'widgets': return { revision: 0, widgets: [] };
      case 'stores': return body['of'] === undefined ? { stores: stores.infos(true) } : { answers: (body['of'] as StoreAsk[]).map((ask) => stores.read(ask, who)) };
      case 'store-ops': return { answer: stores.write({ id: String(body['id']), widget: String(body['widget']) }, parseStoreOps(body['ops'])!, who) };
      case 'unpair': { paired = false; return {}; }
      default: return { error: 'bad' };
    }
  }
  return {
    add,
    /** What the hub has of the list: each line, and whether it was ticked off. */
    lines: () => {
      const read = stores.read({ id: HOUSE, widget: 'list' }, home);
      return 'error' in read ? read.error : Object.fromEntries(Object.values(read.entries).map(({ value }) => value as { text?: string; done?: boolean }).filter(({ text }) => text !== undefined).map(({ text, done }) => [text, done]));
    },
    /** Whether a phone away from home may change it. */
    away: (on: boolean) => stores.manage({ away: HOUSE, widget: 'list', on }),
    answer: (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(answer(JSON.parse(route.request().postData() ?? '{}') as Record<string, unknown>)) }),
  };
}

/** A browser with a key, and a list of its own on its dashboard, under what is `above` it. */
async function keyed(browser: Browser, options: Parameters<Browser['newContext']>[0] = {}, above: object[] = []) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options });
  await tipSeen(context);
  const broken = await brokenPolicy(context);
  const problems: string[] = [];
  const config = { version: 3, connection: { homeyId: ID, localAddress: null, apiKey: 'de-sleutel' }, layouts: { [ID]: dashboards(...above, listTile(OWN, 'Boodschappen')) } };
  await context.addInitScript((config) => {
    if (localStorage.getItem('dashboard.config') === null) localStorage.setItem('dashboard.config', config);
  }, JSON.stringify(config));
  await context.route('**/vendor/homey-api.js', (route) => route.fulfill({ contentType: 'text/javascript', body: LIBRARY }));
  await context.route(`${CLOUD}/api/manager/system/ping`, (route) => route.fulfill({ status: 200, body: 'ok', headers: { 'access-control-allow-origin': '*' } }));
  const open = async (path = '/'): Promise<Page> => {
    const page = await context.newPage();
    page.on('pageerror', (error) => problems.push(error.message));
    await page.goto(path);
    return page;
  };
  /** Nothing went wrong, and from the first page to the last nothing was tried that its policy does not allow. */
  const clean = async () => {
    // what a page just told is here once it answers
    for (const page of context.pages()) await page.evaluate(() => true);
    expect([problems, broken]).toEqual([[], []]);
    await context.close();
  };
  return { context, open, clean };
}

const face = (page: Page): Locator => page.locator('mh-list-face').first();
const field = (page: Page, name = 'Boodschappen'): Locator => face(page).getByRole('combobox', { name: `Toevoegen aan ${name}` });
const line = (page: Page, text: string): Locator => face(page).getByRole('checkbox', { name: text });

async function put(page: Page, ...texts: string[]): Promise<void> {
  for (const text of texts) {
    await field(page).fill(text);
    await field(page).press('Enter');
    await expect(line(page, text)).toBeVisible();
  }
}

test('with only a key a list is kept by the browser: it is there after a reload, the same in two tabs, and with the safe look', async ({ browser }) => {
  const { open, clean } = await keyed(browser);
  const page = await open();
  await expect(face(page)).toContainText('Alleen op dit apparaat');
  await put(page, 'Melk', 'Brood');
  const other = await open();
  await expect(line(other, 'Melk')).toBeVisible();
  await put(other, 'Kaas');
  await expect(line(page, 'Kaas')).toBeVisible();
  await line(page, 'Melk').click();
  await expect(face(other).getByRole('button', { name: /^Afgevinkt \(1\)/ })).toBeVisible();

  await page.reload();
  await expect(line(page, 'Kaas')).toBeVisible();
  await expect(face(page)).toContainText('2 open');
  await other.goto('/#veilig');
  await other.reload();
  await put(other, 'Eieren');
  await expect(face(other)).toContainText('3 open');
  await expect(line(page, 'Eieren')).toBeVisible();
  await clean();
});

/** The keyboard of a phone lies over the page from so high down, or is gone: the page keeps its size, and hears what is left to see of it. */
const keyboard = (page: Page, high: number): Promise<void> => page.evaluate((high) => {
  Object.defineProperty(VisualViewport.prototype, 'height', { configurable: true, get: () => window.innerHeight - high });
  window.visualViewport!.dispatchEvent(new Event('resize'));
}, high);

test('on a phone the field of a list stays above the keyboard, on the tile and in the whole list', async ({ browser }) => {
  const { open, clean } = await keyed(browser, { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true }, [note('Een'), note('Twee')]);
  const page = await open();
  await put(page, 'Appels', 'Boter', 'Cacao', 'Druiven', 'Eieren', 'Feta', 'Gember', 'Havermout', 'Ijs', 'Jam');
  const LEFT = 780 - 420;
  /** Where the field ends on the screen, and where what is around it was scrolled to. */
  const bottom = (input: Locator) => input.evaluate((element) => element.getBoundingClientRect().bottom);

  // the tile, with its field low on the screen
  const input = field(page);
  await input.evaluate((element) => { window.scrollTo(0, window.scrollY + element.getBoundingClientRect().bottom - window.innerHeight + 40); });
  const scrolled = await page.evaluate(() => window.scrollY);
  expect(await bottom(input)).toBeGreaterThan(LEFT);
  await input.tap();
  await keyboard(page, 420);
  await expect.poll(() => bottom(input)).toBeLessThanOrEqual(LEFT);
  await page.keyboard.type('Kaas');
  await page.keyboard.press('Enter');
  await expect(line(page, 'Kaas')).toBeVisible();
  expect(await bottom(input)).toBeLessThanOrEqual(LEFT);
  await keyboard(page, 0);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThanOrEqual(scrolled + 1);

  // the whole list, as a sheet
  await face(page).getByRole('button', { name: /^Open de hele lijst Boodschappen/ }).tap();
  const sheet = page.locator('mh-list-panel');
  const whole = sheet.getByRole('combobox', { name: 'Toevoegen aan Boodschappen' });
  await whole.tap();
  await keyboard(page, 420);
  await expect.poll(() => bottom(whole)).toBeLessThanOrEqual(LEFT);
  await page.keyboard.type('Limoen');
  await page.keyboard.press('Enter');
  await expect(sheet.getByRole('checkbox', { name: 'Limoen' })).toBeInViewport();
  // the end of the list can be reached above the keyboard as well
  const last = sheet.getByRole('checkbox', { name: 'Appels' });
  await last.scrollIntoViewIfNeeded();
  expect(await bottom(last)).toBeLessThanOrEqual(LEFT);
  await clean();
});

test('paired with the hub from outside, a list goes through its door; unpaired, nothing of it stays and the list of the browser is back', async ({ browser }) => {
  const home = await house();
  home.add('n1', 'Afwasblokjes');
  home.add('n2', 'Zeep');
  const { context, open, clean } = await keyed(browser);
  await context.route(`${CLOUD}/api/app/app.expressive.home/sync`, (route) => home.answer(route));
  const page = await open();
  await put(page, 'Verrassing');

  // what this browser has by itself does not go along
  await page.getByRole('button', { name: 'Instellingen', exact: true }).click();
  await page.getByRole('button', { name: 'Koppelen met je Homey' }).click();
  await page.getByRole('textbox', { name: 'Code' }).fill('12345678');
  await page.getByRole('button', { name: 'Koppelen', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Lijsten meenemen naar je Homey?' })).toBeVisible();
  await page.locator('mh-take-lists').getByRole('button', { name: 'Niet meenemen' }).click();

  // ticking off goes to the hub, and what somebody adds at home is here after the next look, which is every five seconds
  await line(page, 'Zeep').click();
  await expect.poll(home.lines).toEqual({ Afwasblokjes: false, Zeep: true });
  home.add('n3', 'Koffiefilters');
  await expect(line(page, 'Koffiefilters')).toBeVisible({ timeout: 8000 });
  await expect(face(page)).toContainText(/Onderweg · bijgewerkt om \d\d:\d\d/);
  home.away(false);
  await expect(face(page)).toContainText('Onderweg: alleen kijken', { timeout: 8000 });
  await line(page, 'Koffiefilters').click({ force: true });
  await expect(field(page, 'Van iedereen')).toHaveCount(0);
  expect(home.lines()).toEqual({ Afwasblokjes: false, Zeep: true, Koffiefilters: false });

  // unpaired
  const both = await onTheDisk(page);
  expect([HOUSE, 'Koffiefilters', OWN, 'Verrassing'].filter((one) => !both.includes(one))).toEqual([]);
  await page.getByRole('button', { name: 'Instellingen', exact: true }).click();
  await page.getByRole('button', { name: 'Ontkoppelen' }).click();
  await expect(face(page)).toContainText('Alleen op dit apparaat');
  await expect(face(page)).toContainText('Nog niets op de lijst.');
  const left = await onTheDisk(page);
  expect([HOUSE, 'Afwasblokjes', 'Zeep', 'Koffiefilters'].filter((one) => left.includes(one))).toEqual([]);
  // the dashboards stay as they were on the hub: the list of this browser can be put on them again
  await page.getByRole('button', { name: 'Bewerken', exact: true }).first().click();
  await page.getByRole('button', { name: 'Tegel toevoegen' }).first().click();
  await page.locator('mh-add-panel').getByRole('radio', { name: 'Widgets' }).click();
  await page.locator('mh-add-panel').getByRole('button', { name: 'Lijstje toevoegen' }).click();
  const settings = page.locator('mh-widget-panel');
  await settings.locator('mh-fold-row[label="Welke lijst"] summary').click();
  await settings.getByRole('radio', { name: 'Boodschappen, niet in gebruik' }).click();
  await expect(page.locator('mh-list-face').getByRole('checkbox', { name: 'Verrassing' })).toBeAttached();
  await clean();
});

test('with only the keyboard what was wiped comes back, from the whole list as well: its button is within reach and waits, and then the focus is where it was', async ({ browser }) => {
  const { open, clean } = await keyed(browser);
  const page = await open();
  await put(page, 'Melk', 'Brood', 'Kaas');
  await line(page, 'Melk').press('Space');
  await face(page).getByRole('button', { name: 'Menu van Boodschappen' }).press('Enter');
  await page.getByRole('menuitem', { name: 'Hele lijst openen' }).press('Enter');
  const whole = page.locator('mh-list-panel mh-sheet');
  const undo = page.locator('mh-snackbar').getByRole('button', { name: 'Ongedaan maken' });
  const wipe = whole.getByRole('button', { name: /^Wis / });
  await wipe.press('Enter');
  await expect(undo).toBeVisible();
  await expect(whole.getByRole('dialog')).toHaveAttribute('aria-modal', 'false');
  await whole.getByRole('button', { name: 'Menu van Brood' }).focus();
  await page.keyboard.press('Tab');
  await expect(undo).toBeFocused();
  // longer than a message stays by itself
  await page.waitForTimeout(5000);
  await page.keyboard.press('Enter');
  await expect(wipe).toBeVisible();
  await expect(undo).toBeHidden();
  await expect(whole.getByRole('button', { name: 'Menu van Brood' })).toBeFocused();
  await expect(whole.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
  await clean();
});
