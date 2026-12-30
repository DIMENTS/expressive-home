import { expect, test, type Browser, type BrowserContextOptions, type Locator, type Page } from '@playwright/test';
import type { LayoutEdit } from '../src/layout/edit';
import type { Store } from '../src/state/store';
import { addPhotos, addressOf, apart, contrast, insides, picture, type Box, type Picture } from './pictures';
import { watched } from './policy';
import { drag, finger, tipSeen } from './touch';

// The photos that somebody chooses for the house, in a browser: behind a dashboard, a section and a room, and in the place
// of the icon of a tile. How strong each veil has to be is worked out for every theme in tests of its own; here is seen what
// becomes of it on the page. All of it is in the example house, with photos that the browser draws itself.

interface App extends HTMLElement {
  controller: { edit(edit: LayoutEdit): boolean; openBoard(id: string): void; setEditing(on: boolean): void };
  store: Store;
  ctx: { actions: { openDevice(id: string): void } };
}

/** An evening over a lake, and a white beach at noon: the darkest and the lightest that somebody may choose. */
const LAKE: Picture = { width: 1200, height: 800, colours: ['#182447', '#4a3f6e', '#c9706a', '#f7cf8c', '#d99a78', '#3d3456', '#1c1a30'] };
const BEACH: Picture = { width: 1200, height: 800, colours: ['#9cc9ee', '#eaf5fc', '#fbf6ea', '#fffdf6', '#f1e6cf'] };
const LAMP: Picture = { width: 300, height: 300, colours: ['#ffcf70', '#50321a'] };
const HOUSE = { avondmeer: LAKE, strand: BEACH, lampje: LAMP };

const WIDE: BrowserContextOptions = { viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' };
/** The example house, that stands still where no finger is used, on a page that follows whether it is light or dark; `at`: how it is opened. */
async function example(browser: Browser, { options = WIDE, at = '/' }: { options?: BrowserContextOptions; at?: string } = {}) {
  const context = await browser.newContext(options);
  const fine = await watched(context);
  await tipSeen(context);
  if (options.isMobile) await context.addInitScript(() => {
    // a browser may be told that it has a touch screen, and still say that it is used with a mouse
    const asked = window.matchMedia.bind(window);
    if (!asked('(pointer: coarse)').matches) window.matchMedia = (query) => asked(query === '(pointer: coarse)' ? 'all' : query);
  });
  await context.addInitScript(() => {
    if (location.protocol !== 'about:') localStorage.setItem('dashboard.config', JSON.stringify({ version: 3, theme: { seed: '#3b6939', mode: 'auto', density: 'comfortable' } }));
  });
  const page = await context.newPage();
  // how fast a finger goes is told by the clock, which then has to run
  if (!options.isMobile) await page.clock.setFixedTime(new Date(2026, 5, 15, 12, 34));
  await page.goto(at);
  await page.getByRole('button', { name: /voorbeeldhuis/ }).click();
  await expect(page.locator('mh-dashboard mh-light-tile').first()).toBeVisible();
  return { page, clean: async () => { await fine(); await context.close(); } };
}

/**
 * Every place a photo can have, in one go. `d-photos`: one behind the page; a section without a frame; four sections with a
 * photo, of which one is folded, and one without; a lamp, a lock and a smoke alarm with a photo; and tiles that open the
 * other one, `d-popup`, as a pop-up. That one has a photo of its own, and a section with one below what is first in view.
 */
const furnish = (page: Page): Promise<void> => page.evaluate(() => {
  const { controller } = document.querySelector<App>('mh-app')!;
  const edit = (change: unknown): void => { if (!controller.edit(change as LayoutEdit)) throw new Error(`not taken: ${JSON.stringify(change)}`); };
  const photo = (name: string) => ({ file: `asset:${name}`, focus: [50, 50], phone: true });
  const tile = (id: string, spec: Record<string, unknown>, more = {}) => ({ id, spec: { id, size: 'single', ...spec }, size: 'single', label: null, icon: null, source: 'device', ...more });
  const lamp = (id: string, deviceId: string, more = {}) => tile(id, { kind: 'light', deviceId, onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, more);
  const section = (id: string, name: string, tiles: unknown[], more = {}) => ({ id: `own:${id}`, kind: 'own', column: 'left', name, icon: 'lightbulb', tiles, hero: null, ...more });
  const many = (from: string) => ['living-reading', 'living-mood', 'kitchen-counter', 'study-desk', 'bedroom-ceiling', 'bathroom-mirror', 'bedroom-night', 'hall-lamp'].map((id) => lamp(`${from}-${id}`, id));
  edit({ type: 'add-dashboard', dashboard: { id: 'd-popup', name: 'Boven', icon: 'bed', inBar: false, backdrop: photo('strand'), sections: [
    section('p-first', 'Eerst dit', [...many('p1'), ...many('p2'), ...many('p3')]), section('p-far', 'Verderop', many('p4'), { backdrop: photo('avondmeer') }),
  ] } });
  edit({ type: 'add-dashboard', dashboard: { id: 'd-photos', name: 'Avond', icon: 'bed', backdrop: photo('avondmeer'), sections: [
    section('loose', 'Losse lampen', [lamp('l-on', 'living-reading'), lamp('l-off', 'hall-lamp')], { frame: false }),
    section('tiles', 'Met een foto', [lamp('t-on', 'living-ceiling', { photo: 'asset:lampje' }), lamp('t-off', 'living-mood', { photo: 'asset:lampje' }),
      tile('t-lock', { kind: 'guard', deviceId: 'hall-lock' }, { photo: 'asset:strand' }), tile('t-smoke', { kind: 'generic', deviceId: 'kitchen-smoke', capabilityId: 'alarm_smoke' }, { photo: 'asset:strand' }),
      lamp('t-popup', 'study-desk', { tap: { do: 'popup', boardId: 'd-popup' } }), lamp('t-section', 'bedroom-night', { tap: { do: 'popup', boardId: 'd-photos', sectionId: 'own:light' } })]),
    section('light', 'Strand', [...many('light').slice(0, 2), tile('light-leak', { kind: 'generic', deviceId: 'kitchen-leak', capabilityId: 'alarm_water' }, { photo: 'asset:lampje' })], { backdrop: photo('strand') }),
    section('dark', 'Avondmeer', many('dark').slice(0, 3), { column: 'right', backdrop: photo('avondmeer') }),
    section('folded', 'Ingeklapt', many('folded').slice(0, 3), { column: 'right', folded: true, backdrop: photo('strand') }),
    section('fourth', 'De vierde', many('fourth').slice(0, 2), { column: 'right', backdrop: photo('strand') }),
    section('fifth', 'De vijfde', many('fifth').slice(0, 2), { column: 'right' }),
  ] } });
  edit({ type: 'set-backdrop', dashboardId: 'overview', backdrop: null, all: photo('strand') });
  for (const [roomId, name] of [['living', 'avondmeer'], ['kitchen', 'strand'], ['hall', 'strand'], ['study', 'avondmeer']] as const) edit({ type: 'set-room-photo', roomId, photo: { file: `asset:${name}`, focus: [50, 50] } });
});
const open = (page: Page, board: string): Promise<void> => page.evaluate((id) => document.querySelector<App>('mh-app')!.controller.openBoard(id), board);
const arrange = (page: Page, on: boolean): Promise<void> => page.evaluate((on) => document.querySelector<App>('mh-app')!.controller.setEditing(on), on);

/** The photo that is seen behind the page itself, and where it lies; null: there is none. */
const behind = (page: Page): Promise<{ src: string; at: number[] } | null> => page.evaluate(() => {
  const inside = (root: Element | null | undefined, selector: string): Element | null => root?.shadowRoot?.querySelector(selector) ?? null;
  const image = inside(inside(inside(inside(document.querySelector('mh-app'), 'mh-dashboard'), 'mh-backdrop'), 'mh-photo'), 'img.shown');
  const box = image?.getBoundingClientRect();
  return image && { src: image.getAttribute('src')!, at: [box!.x, box!.y, box!.width, box!.height] };
});
/** Waits until that one is behind the page, or none. */
const shows = (page: Page, name: string | null): Promise<void> => expect.poll(async () => {
  const src = (await behind(page))?.src ?? null;
  return src !== null && name !== null && src === await addressOf(page, name) ? name : src;
}).toBe(name);
const section = (page: Page, name: string): Locator => page.locator('mh-dashboard mh-section').filter({ has: page.getByRole('heading', { name }) });
const tile = (page: Page, id: string): Locator => page.locator(`mh-dashboard [data-tile-id="${id}"]`);

/** What lies straight on the photo of the page: how it is called there, and the bar. */
const onPage = (page: Page): Record<string, Locator> => ({ date: page.locator('mh-header [part~="date"]'), greeting: page.locator('mh-header h1'), rail: page.locator('mh-rail button.kept .name').first() });
async function readable(page: Page, texts: Record<string, Locator>, mode: 'light' | 'dark'): Promise<void> {
  await page.emulateMedia({ colorScheme: mode });
  await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
  for (const [text, ratio] of Object.entries(await contrast(page, texts))) expect.soft(ratio, `${text}, ${mode}`).toBeGreaterThanOrEqual(4.5);
}

const popup = (page: Page): Locator => page.locator('mh-popup[open]');
const change = (page: Page, edit: LayoutEdit): Promise<boolean> => page.evaluate((edit) => document.querySelector<App>('mh-app')!.controller.edit(edit), edit);
/** Another photo behind the dashboard that is open, and with none also not the one of the whole house. */
const behindBoard = (page: Page, name: string | null): Promise<boolean> => {
  const photo = (of: string) => (name === null ? null : { file: `asset:${of}`, focus: [50, 50] as [number, number], phone: true });
  return change(page, { type: 'set-backdrop', dashboardId: 'd-photos', backdrop: photo(name ?? ''), all: photo('strand') });
};
/** At which places of something, spread over it, something else is on top; `across`: so many beside and under each other, one is its middle. */
const seen = (of: Locator, across = 5): Promise<string[]> => of.evaluate((own, across) => {
  const { x, y, width, height } = own.getBoundingClientRect();
  const places = Array.from({ length: across ** 2 }, (_, at) => [x + (width * (at % across + 0.5)) / across, y + (height * (Math.floor(at / across) + 0.5)) / across] as const);
  return places.flatMap(([left, top]) => {
    let at = document.elementFromPoint(left, top);
    while (at && at !== own && at.shadowRoot?.elementFromPoint(left, top) && at.shadowRoot.elementFromPoint(left, top) !== at) at = at.shadowRoot.elementFromPoint(left, top);
    for (let up: Node | null = at; up; up = up instanceof ShadowRoot ? up.host : (up as Element).assignedSlot ?? up.parentNode) if (up === own) return [];
    return [`${Math.round(left)}, ${Math.round(top)}: ${at?.localName}.${at?.className}`];
  });
}, across);

/** Chooses with the window of the device itself, once this asks for it. */
async function hand(page: Page, name: string, of: Picture, ask: () => Promise<void>): Promise<void> {
  const [buffer, asked] = [(await picture(page, of))!, page.waitForEvent('filechooser')];
  await ask();
  await (await asked).setFiles({ name, mimeType: 'image/png', buffer });
}

test('a photo comes behind the dashboard from its window: the veil goes down and is made right again, in light and in dark, and it is there on a phone or not', async ({ browser }) => {
  const { page, clean } = await example(browser);
  const [sheet, files] = [page.locator('mh-backdrop-panel'), page.locator('mh-files-panel')];
  const veil = sheet.getByRole('slider', { name: 'Sluier' });
  const phone = async (on: boolean): Promise<void> => {
    await page.setViewportSize(on ? { width: 390, height: 844 } : WIDE.viewport!);
    await expect(page.locator(on ? 'mh-nav-bar nav' : 'mh-rail button.kept').first()).toBeVisible();
  };

  await test.step('chosen', async () => {
    await page.getByRole('button', { name: 'Bewerken' }).click();
    await page.getByRole('button', { name: /^Menu van Overzicht/ }).click();
    await page.getByRole('menuitem', { name: 'Uiterlijk…' }).click();
    await page.locator('mh-board-look-panel').getByRole('button', { name: 'Achtergrond wijzigen' }).click();
    await sheet.getByRole('button', { name: 'Foto kiezen' }).click();
    // one that is added to be chosen is chosen
    await hand(page, 'Avondmeer.png', LAKE, () => files.getByRole('button', { name: 'Toevoegen' }).click());
    await shows(page, 'avondmeer');
    await expect(sheet.getByRole('button', { name: 'Andere' })).toBeFocused();
    await expect(sheet.getByText('Goed leesbaar')).toBeVisible();
    await readable(page, onPage(page), 'light');
  });

  await test.step('its veil', async () => {
    await veil.focus();
    await page.keyboard.press('Home');
    await expect(veil).toHaveAttribute('aria-valuetext', '0%, slecht te lezen');
    await expect(sheet.getByText('Slecht te lezen', { exact: true })).toBeVisible();
    // which is true
    expect(Math.min(...Object.values(await contrast(page, onPage(page))))).toBeLessThan(3);
    await sheet.getByRole('button', { name: 'Leesbaar maken' }).click();
    await expect(veil).toHaveAttribute('aria-valuetext', /, goed leesbaar$/);
    for (const mode of ['light', 'dark'] as const) await readable(page, onPage(page), mode);
  });

  await test.step('on a phone, or not', async () => {
    const also = sheet.getByRole('switch', { name: 'Ook op de telefoon' });
    await phone(true);
    await shows(page, 'avondmeer');
    expect((await behind(page))!.at).toEqual([0, 0, 390, 844]);
    const { rail: _rail, ...head } = onPage(page);
    for (const mode of ['light', 'dark'] as const) await readable(page, head, mode);
    await phone(false);
    await also.click();
    await expect(also).not.toBeChecked();
    await shows(page, 'avondmeer');
    await phone(true);
    await shows(page, null);
  });
  await clean();
});

test('in every place at once: behind a section, over it a pop-up and a window, on the rooms, on glass, and on tiles of which none has one in an alarm', async ({ browser }) => {
  test.setTimeout(120_000);
  const { page, clean } = await example(browser);
  await addPhotos(page, HOUSE);
  await furnish(page);
  await open(page, 'd-photos');
  await shows(page, 'avondmeer');

  await test.step('behind a section, also where that is a pop-up; not in the row of one that is folded', async () => {
    const photo = (name: string): Locator => section(page, name).locator('mh-backdrop img.shown');
    for (const [name, count] of [['Strand', 1], ['Avondmeer', 1], ['De vierde', 1], ['De vijfde', 0], ['Ingeklapt', 0], ['Losse lampen', 0]] as const) await expect(photo(name), name).toHaveCount(count);
    const texts = (name: string): Record<string, Locator> => ({ [`${name}, title`]: section(page, name).locator('h2 .title'), [`${name}, count`]: section(page, name).locator('.count') });
    for (const mode of ['dark', 'light'] as const) await readable(page, { ...texts('Strand'), ...texts('Avondmeer') }, mode);

    await section(page, 'Ingeklapt').locator('button.row').click();
    await expect(popup(page).getByRole('heading', { name: 'Ingeklapt' })).toBeVisible();
    await expect(popup(page).locator('mh-backdrop img.shown')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(popup(page)).toHaveCount(0);
  });

  await test.step('its menu is whole over it, and there is no fifth', async () => {
    await arrange(page, true);
    const menu = page.getByRole('menu');
    const item = menu.getByRole('menuitem', { name: 'Achtergrond…' });
    for (const [name, why] of [['Strand', null], ['De vijfde', 'Er staan al 4 foto’s op dit dashboard.'], ['Losse lampen', 'Zet eerst het kader aan.']] as const) {
      await section(page, name).getByRole('button', { name: new RegExp(`^Menu van ${name}`) }).click();
      await expect(menu).toBeVisible();
      expect(await seen(menu), name).toEqual([]);
      if (why === null) await expect(item).not.toHaveAttribute('aria-disabled', 'true');
      else await expect(item).toHaveAttribute('aria-disabled', 'true');
      if (why !== null) await expect(item).toContainText(why);
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
    }
    await arrange(page, false);
  });

  await test.step('nothing of it comes over a pop-up or a window, and what is further down in a pop-up has its photo already', async () => {
    await tile(page, 't-popup').locator('.name').click();
    const far = popup(page).locator('mh-section').filter({ has: page.getByRole('heading', { name: 'Verderop' }) });
    await expect(far.locator('mh-backdrop img.shown')).toHaveCount(1);
    const { bottom } = await popup(page).locator('.panel').evaluate((panel) => panel.getBoundingClientRect());
    expect(await far.evaluate((own) => own.getBoundingClientRect().top)).toBeGreaterThan(bottom);
    // that dashboard has one behind it as a page; its pop-up does not
    await expect(popup(page).locator('mh-backdrop')).toHaveCount(1);
    const strip = { x: 0, y: 300, width: 80, height: 100 };
    const lies = async (panel: Locator): Promise<Record<string, Box>> => ({ over: (await insides(panel))[0]!, strip });
    const shot = (): Promise<Buffer> => page.screenshot({ animations: 'disabled' });
    /** How many points of it are others without the photo, and that those beside it are. */
    const without = async (panel: Locator): Promise<number> => {
      const [places, before] = [await lies(panel), await shot()];
      await behindBoard(page, null);
      await shows(page, null);
      const { over, strip: beside } = await apart(page, before, await shot(), places);
      expect(beside).toBeGreaterThan(1000);
      await behindBoard(page, 'avondmeer');
      await shows(page, 'avondmeer');
      return over!;
    };
    expect(await without(popup(page).locator('.panel'))).toBe(0);
    await page.keyboard.press('Escape');
    await expect(popup(page)).toHaveCount(0);

    const own = page.locator('mh-device-panel');
    await page.evaluate(() => { document.querySelector<App>('mh-app')!.ctx.actions.openDevice('hall-lock'); });
    await expect(own.locator('.panel')).toBeVisible();
    expect(await without(own.locator('.panel'))).toBe(0);
    await page.keyboard.press('Escape');
    await expect(own.locator('mh-sheet[open]')).toHaveCount(0);
  });

  await test.step('on the cards of the rooms, also of one where a light is on, and behind the page of a room', async () => {
    await open(page, 'view:rooms');
    await shows(page, 'strand');
    const card = (name: string): Locator => page.locator('mh-room-card').filter({ has: page.getByRole('button', { name: new RegExp(`^${name}, `) }) });
    await expect(page.locator('mh-room-card .photo.shown')).toHaveCount(4);
    expect(await Promise.all(['Woonkamer', 'Keuken', 'Hal', 'Werkkamer'].map((name) => card(name).evaluate((own) => own.hasAttribute('lit'))))).toEqual([true, true, false, false]);
    const texts = Object.fromEntries(['Woonkamer', 'Keuken', 'Hal', 'Werkkamer'].flatMap((name) => [[name, card(name).locator('b')], [`${name}, below`, card(name).locator('.fact').first()]]));
    for (const mode of ['light', 'dark'] as const) await readable(page, texts, mode);
    await card('Woonkamer').click();
    await shows(page, 'avondmeer');
    await change(page, { type: 'set-room-photo', roomId: 'living', photo: { file: 'asset:avondmeer', focus: [50, 50], page: false } });
    await shows(page, 'strand');
  });

  await test.step('on tiles, chosen in their own window', async () => {
    await open(page, 'd-photos');
    await arrange(page, true);
    const [panel, files] = [page.locator('mh-tile-panel'), page.locator('mh-files-panel mh-sheet[open]')];
    const [face, picked] = [panel.getByRole('radio', { name: 'Foto' }), (id: string): Locator => tile(page, id).locator('img.picture')];
    for (const id of ['l-off', 't-lock']) {
      await change(page, { type: 'set-tile', dashboardId: 'd-photos', tileId: id, patch: { photo: null } });
      await expect(picked(id)).toHaveCount(0);
      await tile(page, id).getByRole('button', { name: /menu openen$/ }).click();
      await page.getByRole('menuitem', { name: 'Tegel instellen…' }).click();
      await face.click();
      await expect(files).toBeVisible();
      // nothing comes of it, and it goes back to where one was
      await page.keyboard.press('Escape');
      await expect(files).toHaveCount(0);
      await expect(panel.getByRole('radio', { name: 'Icoon' })).toBeChecked();
      await expect(panel.getByRole('radio', { name: 'Icoon' })).toBeFocused();
      await face.click();
      await page.locator('mh-files-panel').getByRole('button', { name: /^lampje, / }).click();
      await expect(files).toHaveCount(0);
      await expect(face).toBeChecked();
      await expect(face).toBeFocused();
      await expect(picked(id)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(panel.locator('mh-sheet[open]')).toHaveCount(0);
    }
    await arrange(page, false);
  });

  await test.step('in an alarm no tile has one, and nothing lies over it', async () => {
    const alarm = (on: boolean): Promise<void> => page.evaluate((on) => {
      const { store } = document.querySelector<App>('mh-app')!;
      for (const { id, capabilities } of store.getDevices()) for (const name of Object.keys(capabilities)) if (/^alarm_/.test(name)) store.apply({ type: 'capability', deviceId: id, capabilityId: name, value: on, at: null });
    }, on);
    const loud = page.locator('mh-dashboard mh-section [data-tile-id][state="danger"]');
    const [smoke, leak] = [tile(page, 't-smoke').locator('img.picture'), tile(page, 'light-leak').locator('img.picture')];
    for (const one of [smoke, leak]) await expect(one).toBeVisible();
    await alarm(true);
    await expect(loud).toHaveCount(2);
    for (const board of ['d-photos', 'overview']) {
      await open(page, board);
      await expect(loud.first()).toBeVisible();
      await expect(loud.locator('img')).toHaveCount(0);
      for (const own of await loud.all()) {
        await own.scrollIntoViewIfNeeded();
        expect(await seen(own, 1)).toEqual([]);
      }
    }
    await open(page, 'd-photos');
    // a lamp has none, and keeps its photo
    await expect(tile(page, 't-on').locator('img.picture')).toBeVisible();
    await alarm(false);
    for (const one of [smoke, leak]) await expect(one).toBeVisible();
  });

  await test.step('on glass, over a white beach', async () => {
    await page.getByRole('button', { name: 'Thema', exact: true }).click();
    await page.getByRole('radio', { name: /^Glas,/ }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('mh-theme-panel mh-sheet[open]')).toHaveCount(0);
    await behindBoard(page, 'strand');
    await shows(page, 'strand');
    const loose = section(page, 'Losse lampen');
    const texts = { ...onPage(page), title: loose.locator('h2 .title'), count: loose.locator('.count'), 'state of a lamp': tile(page, 'l-off').locator('.state') };
    for (const mode of ['light', 'dark'] as const) await readable(page, texts, mode);
  });
  await clean();
});

test('a phone: swiping to the next dashboard the photo lies still, and then it is the one of that dashboard', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only its protocol makes real touches');
  const phone = { width: 390, height: 844 };
  const { page, clean } = await example(browser, { options: { ...WIDE, viewport: phone, screen: phone, hasTouch: true, isMobile: true, reducedMotion: 'no-preference' } });
  await addPhotos(page, { avondmeer: LAKE, strand: BEACH, lampje: LAMP });
  await furnish(page);
  await shows(page, 'strand');
  const touch = await finger(page);
  await drag(page, touch, { x: 350, y: 500 }, { x: 130, y: 500 }, { steps: 8 });
  const main = page.locator('mh-dashboard main');
  await expect.poll(async () => (await main.boundingBox())!.x).toBeLessThan(-100);
  expect(await behind(page)).toEqual({ src: await addressOf(page, 'strand'), at: [0, 0, 390, 844] });
  await touch('touchEnd');
  await shows(page, 'avondmeer');
  await expect.poll(async () => (await main.boundingBox())!.x).toBe(0);
  expect((await behind(page))!.at).toEqual([0, 0, 390, 844]);
  await clean();
});

test('opened with #veilig there is no photo of the house anywhere', async ({ browser }) => {
  const { page, clean } = await example(browser, { at: '/#veilig' });
  await addPhotos(page, HOUSE);
  await furnish(page);
  const own = page.locator('img[src^="blob:"]');
  for (const board of ['overview', 'd-photos', 'view:rooms', 'room:living']) {
    await open(page, board);
    await expect(page.locator(board === 'view:rooms' ? 'mh-room-card' : 'mh-dashboard mh-section').first()).toBeVisible();
    await expect(own, board).toHaveCount(0);
  }
  await open(page, 'd-photos');
  await tile(page, 't-section').locator('.name').click();
  await expect(popup(page).getByRole('heading', { name: 'Strand' })).toBeVisible();
  await expect(own).toHaveCount(0);
  await clean();
});
