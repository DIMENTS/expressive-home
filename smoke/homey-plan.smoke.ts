import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { CONTROL_PORT } from '../playwright.homey.config';
import type { FileSource } from '../src/files/source';
import type { LayoutEdit } from '../src/layout/edit';
import { panelSectionId, type DashboardLayout, type HubLayout, type SectionLayout, type TileLayout } from '../src/layout/types';
import type { PlanFloor } from '../src/plan/types';
import { asOlderPage, KNOWS_1_8_1 } from '../tests/helpers/older-page';
import { picture } from './pictures';
import { settled } from './plan-tools';
import { brokenPolicy } from './policy';

// A floor plan in the app on the hub, over the real app with a stand-in for Homey: what is left of it when a page of before floor
// plans saves the dashboards, and of what is drawn while the hub cannot keep it.

interface App extends HTMLElement { ctx: { files: { source: FileSource } }; controller: { getState(): { layout: HubLayout }; edit(change: LayoutEdit): boolean } }

/** The hand of the test: what the owner does in the Homey app, and what happens to the hub. */
async function hand<T = unknown>(action: string, body: unknown = {}): Promise<T> {
  return (await (await fetch(`http://127.0.0.1:${CONTROL_PORT}/${action}`, { method: 'POST', body: JSON.stringify(body) })).json()) as T;
}

test.beforeEach(async () => {
  await hand('reset');
  for (const { name } of await hand<{ name: string }[]>('devices')) await hand('remove', { name });
  await hand('stop');
  await hand('start');
});

/** A browser of its own, as another device has, that is paired; collects what must never happen. `mayTell`: what the browser itself may say of it. */
async function paired(browser: Browser, name: string, { before, mayTell }: { before?: (page: Page) => Promise<unknown>; mayTell?: RegExp } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const broken = await brokenPolicy(context);
  const problems: string[] = [];
  context.on('weberror', (error) => problems.push(error.error().message));
  context.on('console', (message) => { if (message.type() === 'error' && !mayTell?.test(message.text())) problems.push(message.text()); });
  context.on('request', (request) => { if (!/^(?:data|blob):/.test(request.url()) && new URL(request.url()).hostname !== 'localhost') problems.push(`request to ${request.url()}`); });
  const page = await context.newPage();
  await before?.(page);
  await page.goto('/');
  const { code } = await hand<{ code: string }>('code', { role: 'edit' });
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

const edit = (page: Page, change: LayoutEdit): Promise<boolean> => page.evaluate((change) => document.querySelector<App>('mh-app')!.controller.edit(change), change);
const boardOf = (page: Page, id: string): Promise<DashboardLayout | undefined> => page.evaluate((id) => document.querySelector<App>('mh-app')!.controller.getState().layout.dashboards.find((board) => board.id === id), id);
const goTo = (page: Page, name: string): Promise<void> => page.locator('mh-rail').getByRole('button', { name, exact: true }).click();
const planOf = (page: Page): Locator => page.locator('mh-dashboard mh-plan-section');

const PANEL = 'd-plan';
const HOUSE = Object.entries((JSON.parse(readFileSync(new URL('../src/mock/fixtures/camper.raw.json', import.meta.url), 'utf8')) as { devices: Record<string, { class: string; capabilities: string[] }> }).devices);
const LAMPS = HOUSE.filter(([, { class: kind, capabilities }]) => kind === 'light' && capabilities.includes('onoff')).map(([id]) => id).slice(0, 4);
const VAN = (JSON.parse(readFileSync(new URL('../src/plan/starters/van.json', import.meta.url), 'utf8')) as { floors: PlanFloor[] }).floors;

/** What the first of the lamps has more on it: the room it is in takes its colour, and it has a text of its own. */
const BY_HAND = { look: 'area' as const, area: VAN[0]!.rooms[0]!.shape, label: { text: 'Lamp: {value}' } };

/** A section with the lamps of the van on a drawing of it, each in its own place. */
const planned = (id: string, ground?: string): SectionLayout => ({
  id, kind: 'own', column: 'left', name: 'Camper', icon: 'airport_shuttle', hero: null,
  plan: { floors: VAN.map((floor) => ({ ...floor, name: 'Binnen', ...(ground ? { ground: { file: ground, fit: 'contain' as const, opacity: 1, dark: 'keep' as const } } : {}) })) },
  tiles: LAMPS.map((deviceId, i): TileLayout => ({
    id: `t-${i}`, spec: { id: `t-${i}`, kind: 'light', deviceId, size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, size: 'single', label: null, icon: null, source: 'device',
    at: [{ floor: VAN[0]!.id, x: 180 + 160 * i, y: 150, look: 'dot', ...(i === 0 ? BY_HAND : {}) }],
  })),
});

test('a panel with a floor plan keeps every point and tile when a page of 1.8.1 saves the dashboards, and its photo comes from the hub', async ({ browser }) => {
  const laptop = await paired(browser, 'Laptop');
  let said = '';
  const old = await paired(browser, 'Oude tablet', { before: (page) => page.route('**/api/layouts', async (route) => {
    if (route.request().method() !== 'PUT') { await route.continue(); return; }
    const body = JSON.parse(route.request().postData()!) as { layouts: Record<string, HubLayout> };
    said = JSON.stringify({ ...body, layouts: Object.fromEntries(Object.entries(body.layouts).map(([homey, layout]) => [homey, asOlderPage(layout)])), knows: KNOWS_1_8_1 });
    await route.continue({ postData: said });
  }) });
  const { page } = laptop;
  const photo = (await picture(page, { width: 1000, height: 400, type: 'image/jpeg' }))!;
  expect(await page.evaluate(async (text) => {
    const done = await document.querySelector<App>('mh-app')!.ctx.files.source.add({ name: 'omtrek', kind: 'photo', whole: Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0)) });
    return 'no' in done ? done.no : done.file.name;
  }, photo.toString('base64'))).toBe('omtrek');
  expect(LAMPS).toHaveLength(4);
  const section = planned(panelSectionId(PANEL), 'asset:omtrek');
  expect(await edit(page, { type: 'add-dashboard', dashboard: { id: PANEL, name: 'Plattegrond', icon: 'map', arrangement: { kind: 'panel' }, sections: [section] } })).toBe(true);
  await expect.poll(async () => (await boardOf(old.page, PANEL))?.sections?.[0]?.tiles.length).toBe(4);
  const made = (await boardOf(page, PANEL))!;

  expect(await edit(old.page, { type: 'set-dashboard', dashboardId: PANEL, name: 'Hal', icon: null })).toBe(true);
  await expect.poll(async () => (await boardOf(page, PANEL))?.name).toBe('Hal');
  // it told the hub of one tile, and of no plan
  const told = Object.values((JSON.parse(said) as { layouts: Record<string, HubLayout> }).layouts)[0]!.dashboards.find(({ id }) => id === PANEL)!;
  expect([told.sections![0]!.tiles.length, 'plan' in told.sections![0]!, 'at' in told.sections![0]!.tiles[0]!]).toEqual([1, false, false]);
  await page.reload();
  await goTo(page, 'Hal');
  expect((await boardOf(page, PANEL))!.sections).toEqual(made.sections);
  await settled(planOf(page));
  await expect(planOf(page).locator('mh-plan-point')).toHaveCount(4);
  expect((await boardOf(page, PANEL))!.sections![0]!.tiles[0]!.at).toMatchObject([BY_HAND]);
  await expect(planOf(page).locator('mh-plan-drawing .label', { hasText: /^Lamp: ./ })).toHaveCount(1);
  const ground = planOf(page).locator('mh-plan-drawing img').first();
  await expect.poll(() => ground.evaluate((own) => [(own as HTMLImageElement).naturalWidth > 0, new URL((own as HTMLImageElement).currentSrc).pathname.startsWith('/api/file/')])).toEqual([true, true]);
  await page.screenshot({ path: test.info().outputPath('kept.png'), animations: 'disabled' });
  await laptop.clean();
  await old.clean();
});

test('what is drawn while the hub is away is kept once it is back, and nothing goes without a word', async ({ browser }) => {
  const { page, clean } = await paired(browser, 'Laptop', { mayTell: /Failed to load resource|ERR_/ });
  const other = await paired(browser, 'Tablet', { mayTell: /Failed to load resource|ERR_/ });
  expect(await edit(page, { type: 'add-dashboard', dashboard: { id: PANEL, name: 'Plattegrond', icon: 'map', sections: [planned('own:van')] } })).toBe(true);
  await expect.poll(async () => (await boardOf(other.page, PANEL))?.name).toBe('Plattegrond');
  await goTo(page, 'Plattegrond');
  await page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
  await page.locator('mh-dashboard mh-section mh-section-menu button').first().click();
  await page.getByRole('menuitem', { name: 'Plattegrond bewerken' }).click();
  const editor = page.locator('mh-plan-editor');
  await expect(editor.locator('.thing.point')).toHaveCount(4);
  const said = page.locator('mh-snackbar[open]');
  const rooms = async (from: Page): Promise<number> => (await boardOf(from, PANEL))!.sections![0]!.plan!.floors[0]!.rooms.length;
  /** A room in the middle, with the keys. */
  const newRoom = async (): Promise<void> => {
    await editor.getByRole('toolbar', { name: 'Gereedschap' }).getByRole('button', { name: 'Kamer', exact: true }).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
  };
  const drawn = editor.locator('.thing.room');
  await expect(drawn).toHaveCount(7);

  await test.step('away: that is told, and drawing goes on', async () => {
    await hand('stop');
    await newRoom();
    await expect(said).toContainText('Nog niet bewaard op de Homey.');
    await expect(drawn).toHaveCount(8);
    await page.screenshot({ path: test.info().outputPath('away.png') });
    await hand('start');
    await expect.poll(() => rooms(other.page), { timeout: 20_000 }).toBe(8);
    await expect(drawn).toHaveCount(8);
  });

  await test.step('another device was first: that is told too', async () => {
    let go = (): void => {};
    const held = new Promise<void>((done) => { go = done; });
    let waits = 0;
    await page.route('**/api/layouts', async (route) => {
      if (route.request().method() === 'PUT') { waits += 1; await held; }
      await route.continue();
    });
    await newRoom();
    await expect.poll(() => waits).toBeGreaterThan(0);
    expect(await edit(other.page, { type: 'set-dashboard', dashboardId: PANEL, name: 'Camper', icon: 'map' })).toBe(true);
    await expect.poll(async () => JSON.stringify(await hand('setting', { key: 'sharedLayouts' })).includes('"name":"Camper","icon":"map"')).toBe(true);
    go();
    await expect(said).toContainText('Wat je hier net wijzigde, is niet bewaard.');
    await expect(page.locator('mh-rail').getByRole('button', { name: 'Camper', exact: true })).toBeVisible();
    // it goes on with what the hub has
    await expect(drawn).toHaveCount(8);
    await newRoom();
    await expect.poll(() => rooms(other.page)).toBe(9);
    await page.screenshot({ path: test.info().outputPath('conflict.png') });
  });

  await test.step('this device may not arrange any more', async () => {
    await hand('role', { name: 'Laptop', role: 'use' });
    await expect(editor).toHaveCount(0);
    await expect(said).toContainText('Dit apparaat mag de plattegrond niet meer bewerken.');
    await expect(planOf(page)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('role.png') });
  });
  await clean();
  await other.clean();
});
