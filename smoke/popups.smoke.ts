import { expect, test, type Browser, type BrowserContextOptions, type Locator, type Page } from '@playwright/test';
import { drag, finger, tipSeen } from './touch';

// Pop-ups in the example house: a section, a dashboard and a room in a window over the page. What opens and closes them,
// the way back with the browser, the windows and the alarms over them, on a large window and on a phone.

const WIDE: BrowserContextOptions = { viewport: { width: 1280, height: 800 }, locale: 'nl-NL', timezoneId: 'Europe/Amsterdam' };
const PHONE: BrowserContextOptions = { ...WIDE, viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
/** Longer than holding takes. */
const HELD = 950;

interface App extends HTMLElement {
  controller: { edit(change: unknown): void; openBoard(id: string): void; getState(): { boardId: string; openDeviceId: string | null } };
  store: { apply(event: unknown): void };
}

/**
 * On the overview tiles that open a pop-up, and a collapsed section with values in its title; a dashboard outside the bar
 * with what is in them: lamps, a lock and, far down, a smoke alarm. A second dashboard is long too.
 */
const furnish = (page: Page) => page.evaluate(() => {
  const { controller } = document.querySelector<App>('mh-app')!;
  const tile = (id: string, spec: Record<string, unknown>, more = {}) => ({ id, spec: { id, size: 'wide', ...spec }, size: 'wide', label: null, icon: null, source: 'device', ...more });
  const lamp = (id: string, deviceId: string, tap?: unknown) => tile(id, { kind: 'light', deviceId, onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, tap ? { tap } : {});
  const section = (id: string, name: string, tiles: unknown[], more = {}) => ({ id: `own:${id}`, kind: 'own', column: 'left', name, icon: 'lightbulb', tiles, hero: null, ...more });
  const popup = (sectionId?: string) => ({ do: 'popup', boardId: 'd-house', ...(sectionId ? { sectionId: `own:${sectionId}` } : {}) });
  const many = (from: string) => ['living-reading', 'living-mood', 'kitchen-counter', 'hall-lamp', 'study-desk', 'bedroom-ceiling', 'bathroom-mirror'].map((id) => lamp(`${from}-${id}`, id));
  controller.edit({ type: 'add-dashboard', dashboard: { id: 'd-house', name: 'Beneden', icon: 'home', inBar: false, sections: [
    section('lamps', 'Lampen', [lamp('in-lamp', 'kitchen-ceiling'), tile('in-lock', { kind: 'guard', deviceId: 'hall-lock' }), lamp('to-more', 'living-ceiling', popup('more')), lamp('to-else', 'hall-lamp', { do: 'board', boardId: 'd-else' }),
      ...many('m'), ...many('n'), tile('in-smoke', { kind: 'generic', deviceId: 'kitchen-smoke', capabilityId: 'alarm_smoke' })]),
    section('more', 'Meer', [lamp('to-third', 'living-ceiling', popup('third')), lamp('more-lamp', 'bedroom-night')]),
    section('third', 'Nog meer', [lamp('to-first', 'living-ceiling', popup('lamps'))]),
  ] } });
  controller.edit({ type: 'add-dashboard', dashboard: { id: 'd-else', name: 'Elders', icon: 'bed', sections: ['a', 'b', 'c'].map((id) => section(`else-${id}`, `Elders ${id}`, many(`e-${id}`))) } });
  controller.edit({ type: 'add-section', dashboardId: 'overview', index: 1, section: section('start', 'Hier begint het', [lamp('to-lamps', 'living-ceiling', popup('lamps')), lamp('to-house', 'living-reading', popup()), lamp('plain', 'living-mood')]) });
  const warm = (deviceId: string) => tile(`limit-${deviceId}`, { kind: 'sensor', deviceId, capabilityId: 'measure_temperature' }, { limits: { measure_temperature: { alarm: { above: 90 } } } });
  controller.edit({ type: 'add-section', dashboardId: 'overview', index: 3, section: section('limits', 'Te warm', ['garden-outside', 'bedroom-climate'].map(warm)) });
  controller.edit({ type: 'add-section', dashboardId: 'overview', index: 2, section: section('sleep', 'Slapen', [lamp('s-1', 'bedroom-ceiling'), lamp('s-2', 'bedroom-night')], { folded: true, title: { text: 'Slapen: {on} van {count} aan', slots: {} }, counter: false }) });
  controller.openBoard('overview');
});

/** The example house with its pop-ups, on a page after another one; collects what must never happen. */
async function open(browser: Browser, options: BrowserContextOptions = WIDE) {
  const context = await browser.newContext(options);
  await tipSeen(context);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') problems.push(`console: ${message.text()}`); });
  page.on('pageerror', (error) => problems.push(`error: ${error.message}`));
  await page.addInitScript(() => {
    (window as unknown as { violations: string[] }).violations = [];
    document.addEventListener('securitypolicyviolation', (event) => (window as unknown as { violations: string[] }).violations.push(`${event.violatedDirective} ${event.blockedURI}`));
  });
  await page.goto('/?eerder');
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeeldhuis/i }).first().click();
  await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
  await furnish(page);
  await expect(tile(page, 'to-lamps')).toHaveCount(1);
  const clean = async () => {
    expect(problems).toEqual([]);
    expect(await page.evaluate(() => (window as unknown as { violations: string[] }).violations)).toEqual([]);
    await context.close();
  };
  return { page, clean };
}

const tile = (page: Page, id: string): Locator => page.locator(`mh-dashboard [data-tile-id="${id}"]`);
const inside = (page: Page, id: string): Locator => page.locator(`mh-popup [data-tile-id="${id}"]`);
/** Where a finger taps a tile: at its name, as a lamp has its slider in the middle. */
const nameOf = (where: Locator): Locator => where.locator('.name').first();
const popup = (page: Page): Locator => page.locator('mh-popup[open]');
const heading = (page: Page): Locator => popup(page).locator('h2').first();
const row = (page: Page): Locator => page.locator('mh-dashboard mh-section button.row');
const deviceWindow = (page: Page): Locator => page.locator('mh-device-panel mh-sheet[open]');
const labels = (page: Page): Locator => page.locator('mh-popup-screen .alarms mh-chip');
const says = (page: Page, deviceId: string, capabilityId: string, value: unknown) => page.evaluate((event) => {
  document.querySelector<App>('mh-app')!.store.apply({ type: 'capability', at: null, ...event });
}, { deviceId, capabilityId, value });

/** What has the focus: the tile, row, room or window it is in. */
const focused = (page: Page) => page.evaluate(() => {
  let element = document.activeElement;
  let found = element?.localName ?? '';
  for (; element; element = element.shadowRoot?.activeElement ?? null) {
    const { tileId } = (element.closest<HTMLElement>('[data-tile-id]') ?? document.body).dataset;
    if (tileId) return `tile ${tileId}`;
    if (element.matches('button.row')) return `row ${element.querySelector('.title')!.textContent}`;
    if (element.localName === 'mh-room-card') return `room ${(element as unknown as { room: { name: string } }).room.name}`;
    if (element.matches('.panel[role="dialog"]')) return `window ${element.getAttribute('aria-label')}`;
    found = element.localName;
  }
  return found;
});

/** Whether the window stands within the screen, or on a phone at its bottom over the whole width; and that the page under it cannot be used. */
const stands = (page: Page) => page.evaluate(() => {
  const app = document.querySelector('mh-app')!.shadowRoot!;
  const frame = app.querySelector('mh-popup-screen')!.shadowRoot!.querySelector('mh-popup')!;
  const panel = frame.shadowRoot!.querySelector('.panel')!;
  if (panel.getAnimations().length > 0) return null;
  const { left, top, right, bottom, width } = panel.getBoundingClientRect();
  const [w, h] = [window.innerWidth, window.innerHeight];
  const middle = Math.abs(left + right - w) < 1.5 && Math.abs(top + bottom - h) < 1.5 && left > 0 && top > 0;
  const below = Math.abs(width - w) < 1 && Math.abs(bottom - h) < 1 && top > 0;
  return { as: middle ? 'window' : below ? 'sheet' : `${left} ${top} ${right} ${bottom}`, inert: app.querySelector('mh-dashboard')!.hasAttribute('inert') };
});
/** Until it is where it goes. */
const settled = (page: Page, as: 'window' | 'sheet') => expect.poll(() => stands(page)).toEqual({ as, inert: true });

/** Holds a place for as long as it takes to open something. */
async function hold(page: Page, where: Locator, ms = HELD): Promise<void> {
  const box = (await where.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

for (const [size, options, as] of [['on a large window', WIDE, 'window'], ['on a phone', PHONE, 'sheet']] as const) {
  test(`from a tile, a collapsed section and a room; Escape, going back and the close button lead to the same place: ${size}`, async ({ browser }) => {
    test.setTimeout(90_000);
    const { page, clean } = await open(browser, options);
    const nav = page.getByRole('navigation', { name: 'Navigatie' });
    // a room as a pop-up is chosen in the settings
    if (as === 'sheet') await nav.getByRole('button', { name: 'Meer' }).click();
    await page.getByRole(as === 'sheet' ? 'menuitem' : 'button', { name: 'Instellingen', exact: true }).click();
    await page.locator('mh-settings-panel').getByRole('radio', { name: 'Als pop-up' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('mh-settings-panel mh-sheet[open]')).toHaveCount(0);

    const ways: [string, () => Promise<unknown>][] = [
      ['Escape', () => page.keyboard.press('Escape')], ['back', () => page.goBack()],
      ['the close button', () => popup(page).getByRole('button', { name: 'Sluiten', exact: true }).click()], ['beside it', () => page.mouse.click(8, 8)],
    ];
    for (const [opener, name, focus] of [
      [nameOf(tile(page, 'to-lamps')), 'Lampen', 'tile to-lamps'], [row(page), 'Slapen: 1 van 2 aan', 'row Slapen: 1 van 2 aan'], [page.locator('mh-room-card').filter({ hasText: 'Slaapkamer' }).locator('b'), 'Slaapkamer', 'room Slaapkamer'],
    ] as const) {
      if (name === 'Slaapkamer') await nav.getByRole('button', { name: 'Kamers' }).click();
      await opener.evaluate((element) => element.scrollIntoView({ block: 'center' }));
      const y = await page.evaluate(() => window.scrollY);
      for (const [way, close] of ways) {
        await opener.click();
        await expect(heading(page)).toHaveText(name);
        await settled(page, as);
        expect(await focused(page)).toBe(`window ${name}, venster`);
        await close();
        await expect(popup(page)).toHaveCount(0);
        expect([way, await focused(page), await page.evaluate(() => window.scrollY)]).toEqual([way, focus, y]);
      }
      expect(y > 0 || name === 'Slaapkamer').toBe(true);
    }
    // every step is gone: the next one leaves the page
    await page.goBack();
    await expect(page).toHaveURL(/eerder/);
    await clean();
  });
}

for (const [size, options, as] of [['a laptop', WIDE, 'window'], ['a phone, as with the back button of Android', PHONE, 'sheet']] as const) {
  test(`going back on ${size}: the window over it, a pop-up on top of another, that one, and only then the page before`, async ({ browser }) => {
    const { page, clean } = await open(browser, options);
    const start = async () => {
      await nameOf(tile(page, 'to-lamps')).click();
      await settled(page, as);
      await nameOf(inside(page, 'to-more')).click();
      await expect(heading(page)).toHaveText('Meer');
    };
    await start();
    // holding opens the window of the lamp, whatever a tap does
    await hold(page, nameOf(inside(page, 'to-third')));
    await expect(deviceWindow(page)).toHaveCount(1);
    const seen: unknown[] = [];
    for (let step = 0; step < 3; step += 1) {
      await page.goBack();
      await page.waitForTimeout(150);
      seen.push([await deviceWindow(page).count(), await popup(page).count() > 0 ? await heading(page).textContent() : null, await focused(page)]);
    }
    expect(seen).toEqual([[0, 'Meer', 'tile to-third'], [0, 'Lampen', 'window Lampen, venster'], [0, null, 'tile to-lamps']]);
    await expect(page).not.toHaveURL(/eerder/);
    await page.goBack();
    await expect(page).toHaveURL(/eerder/);

    // loaded anew with two of them open: nothing is open any more, and going back once leaves the page
    await page.goForward();
    await page.getByRole('button', { name: /voorbeeldhuis/i }).first().click();
    await furnish(page);
    await start();
    expect(await page.evaluate(() => (history.state as { mhPopup: { step: number } }).mhPopup.step)).toBe(2);
    await page.reload();
    await expect(page.getByRole('button', { name: /voorbeeldhuis/i }).first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => (history.state as { mhPopup?: unknown } | null)?.mhPopup ?? null)).toBeNull();
    await page.goBack();
    await expect(page).toHaveURL(/eerder/);
    await clean();
  });
}

test('without a way to go back, as from the home screen, the arrow leads to the one before and the close button to the page', async ({ browser }) => {
  const { page, clean } = await open(browser, PHONE);
  await nameOf(tile(page, 'to-lamps')).click();
  await settled(page, 'sheet');
  await expect(popup(page).getByRole('button', { name: 'Terug', exact: true })).toHaveCount(0);
  await nameOf(inside(page, 'to-more')).click();
  await expect(heading(page)).toHaveText('Meer');
  await popup(page).getByRole('button', { name: 'Terug', exact: true }).click();
  await expect(heading(page)).toHaveText('Lampen');
  expect(await focused(page)).toBe('window Lampen, venster');
  await nameOf(inside(page, 'to-more')).click();
  await nameOf(inside(page, 'to-third')).click();
  await expect(heading(page)).toHaveText('Nog meer');
  await popup(page).getByRole('button', { name: 'Sluiten', exact: true }).click();
  await expect(popup(page)).toHaveCount(0);
  expect([await focused(page), await page.evaluate(() => history.state as unknown)]).toEqual(['tile to-lamps', null]);
  await clean();
});

test('a tile in a pop-up opens another dashboard, at its top however far the page was scrolled', async ({ browser }) => {
  const { page, clean } = await open(browser, PHONE);
  const y = () => page.evaluate(() => window.scrollY);
  for (const from of ['to-lamps', 'to-house']) {
    await tile(page, from).evaluate((element) => { window.scrollBy(0, element.getBoundingClientRect().top - 120); });
    const before = await y();
    expect(before).toBeGreaterThan(100);
    await nameOf(tile(page, from)).click();
    await settled(page, 'sheet');
    expect(await y()).toBe(before);
    await nameOf(inside(page, 'to-else')).click();
    await expect(tile(page, 'e-a-hall-lamp')).toHaveCount(1);
    // the browser puts a page back at its old height a moment after the step is gone
    for (const at of [0, 200, 600]) {
      await page.waitForTimeout(at);
      expect([from, at, await y(), await popup(page).count()]).toEqual([from, at, 0, 0]);
    }
    await page.evaluate(() => document.querySelector<App>('mh-app')!.controller.openBoard('overview'));
    await expect(tile(page, from)).toHaveCount(1);
  }
  await clean();
});

test('a phone that is turned: the sheet becomes a window and back, with the focus in the same place', async ({ browser }) => {
  const { page, clean } = await open(browser, PHONE);
  await nameOf(tile(page, 'to-lamps')).click();
  await settled(page, 'sheet');
  await inside(page, 'in-lock').locator('[role="button"], button').first().focus();
  for (const [width, height, as] of [[844, 390, 'window'], [390, 844, 'sheet']] as const) {
    await page.setViewportSize({ width, height });
    await settled(page, as);
    expect([as, await focused(page), await heading(page).textContent()]).toEqual([as, 'tile in-lock', 'Lampen']);
  }
  // and it is one step still
  await page.goBack();
  await expect(popup(page)).toHaveCount(0);
  await clean();
});

const lockState = (page: Page): Promise<unknown> => page.evaluate(() => (document.querySelector('mh-app') as unknown as { store: { getDevice(id: string): { capabilities: Record<string, { value: unknown }> } } }).store.getDevice('hall-lock').capabilities['locked']!.value);

test('in a pop-up a lock has to be held or asks first', async ({ browser }) => {
  const { page, clean } = await open(browser);
  await nameOf(tile(page, 'to-lamps')).click();
  await settled(page, 'window');
  // the lock: let go too soon it asks, held it opens
  const unlock = inside(page, 'in-lock').getByRole('button', { name: 'Voordeur ontgrendelen', exact: true });
  await unlock.click();
  const question = page.locator('mh-dialog.confirm[open]');
  await expect(question).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Voordeur ontgrendelen?' })).toBeVisible();
  await page.goBack();
  await expect(question).toHaveCount(0);
  expect([await lockState(page), await heading(page).textContent(), await focused(page)]).toEqual([true, 'Lampen', 'tile in-lock']);
  await hold(page, unlock);
  await expect.poll(() => lockState(page)).toBe(false);
  await expect(question).toHaveCount(0);
  await clean();
});

test('on a phone a lamp held in a pop-up is dimmed over the whole screen, with nothing cut off', async ({ browser }) => {
  const { page, clean } = await open(browser, PHONE);
  await nameOf(tile(page, 'to-lamps')).click();
  await settled(page, 'sheet');
  const box = (await nameOf(inside(page, 'in-lamp')).boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 8);
  await page.mouse.down();
  await expect(page.locator('mh-dimmer')).toHaveCount(1);
  await page.mouse.move(box.x + 10, box.y - 20, { steps: 4 });
  const whole = () => page.locator('mh-dimmer').evaluate((dimmer) => {
    const root = dimmer.shadowRoot!;
    const [scrim, bar] = ['.scrim', '.dimmer'].map((part) => root.querySelector<HTMLElement>(part)!);
    // it lets every tap through: for a moment not, to ask what is seen in a place
    const seen = (x: number, y: number): boolean => {
      let element = document.elementFromPoint(x, y);
      while (element?.shadowRoot) { const next: Element | null = element.shadowRoot.elementFromPoint(x, y); if (!next || next === element) break; element = next; }
      return element !== null && element.getRootNode() === root;
    };
    for (const part of [scrim!, bar!]) part.style.setProperty('pointer-events', 'auto');
    const { left, top, right, bottom } = bar!.getBoundingClientRect();
    const [w, h] = [window.innerWidth, window.innerHeight];
    const places = [[2, 2], [w - 2, 2], [2, h - 2], [w - 2, h - 2], [left + 20, top + 20], [right - 20, bottom - 20]].map(([x, y]) => seen(x!, y!));
    for (const part of [scrim!, bar!]) part.style.removeProperty('pointer-events');
    return { places, within: left >= 0 && top >= 0 && right <= w && bottom <= h, tall: bottom - top > 150 };
  });
  await expect.poll(whole).toEqual({ places: [true, true, true, true, true, true], within: true, tall: true });
  await page.mouse.up();
  await expect(page.locator('mh-dimmer')).toHaveCount(0);
  await expect(heading(page)).toHaveText('Lampen');
  await clean();
});

test('a collapsed section with values in its title counts along, in its row and in its window', async ({ browser }) => {
  const { page, clean } = await open(browser, PHONE);
  await expect(row(page)).toHaveAccessibleName('Slapen: 1 van 2 aan, openen');
  await row(page).click();
  await settled(page, 'sheet');
  await nameOf(inside(page, 's-1')).click();
  await expect(heading(page)).toHaveText('Slapen: 2 van 2 aan');
  await expect(page.getByRole('dialog', { name: 'Slapen: 2 van 2 aan, venster' })).toHaveCount(1);
  await page.goBack();
  await expect(popup(page)).toHaveCount(0);
  await expect(row(page)).toHaveAccessibleName('Slapen: 2 van 2 aan, openen');
  await expect(page.locator('mh-dashboard [data-tile-id="s-1"]')).toHaveCount(0);
  await clean();
});

test('on a phone a finger in an open pop-up does not swipe to another dashboard; down by its top it closes', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only its protocol makes real touches');
  const { page, clean } = await open(browser, PHONE);
  const touch = await finger(page);
  const facts = () => page.evaluate(() => [document.querySelector<App>('mh-app')!.controller.getState().boardId, window.scrollY, document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard')!.shadowRoot!.querySelector('.app')!.className]);
  const before = await facts();
  await nameOf(tile(page, 'to-lamps')).click();
  await settled(page, 'sheet');
  const { y } = (await popup(page).locator('.top').boundingBox())!;
  for (const at of [y + 20, y + 130, 700, 30]) {
    await drag(page, touch, { x: 340, y: at }, { x: 60, y: at }, { steps: 8 });
    await touch('touchEnd');
    await page.waitForTimeout(at === 30 ? 50 : 350);
    expect([at, await facts()]).toEqual([at, before]);
    // a tap beside it, and a sweep there, may close it
    if (at !== 30) await expect(popup(page)).toHaveCount(1);
  }
  if (await popup(page).count() === 0) { await nameOf(tile(page, 'to-lamps')).click(); await settled(page, 'sheet'); }
  await drag(page, touch, { x: 160, y: y + 10 }, { x: 160, y: y + 420 }, { steps: 10 });
  await touch('touchEnd');
  await expect(popup(page)).toHaveCount(0);
  expect([await facts(), await focused(page), await page.evaluate(() => history.state as unknown)]).toEqual([before, 'tile to-lamps', null]);
  await clean();
});

// ----- chosen in the settings of a tile -----

/** What a screen reader calls what has the focus, and what stands under it to be read. */
const spoken = (page: Page) => page.evaluate(() => {
  let element = document.activeElement;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  const words = (node: Node | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const root = element?.getRootNode() as ShadowRoot | undefined;
  const reason = element?.getAttribute('aria-describedby');
  return { name: element?.getAttribute('aria-label') ?? (words(element) || words(root?.host)), off: element?.getAttribute('aria-disabled') === 'true', reason: reason ? words(root?.getElementById(reason)) : '', group: element?.closest('[role="group"]')?.getAttribute('aria-label') ?? '' };
});

/** Goes on with a key until the focus is on what is called so. */
async function until(page: Page, key: string, name: string | RegExp, group?: string): Promise<Awaited<ReturnType<typeof spoken>>[]> {
  const past: Awaited<ReturnType<typeof spoken>>[] = [];
  for (let step = 0; step < 90; step += 1) {
    const now = await spoken(page);
    if ((typeof name === 'string' ? now.name === name : name.test(now.name)) && (group === undefined || now.group === group)) return past;
    past.push(now);
    await page.keyboard.press(key);
  }
  throw new Error(`the focus never got to ${name}: ${JSON.stringify(past.slice(0, 12))}`);
}

test('with only the keys a tile is given a pop-up, past one that cannot be chosen, and opens it', async ({ browser }) => {
  const { page, clean } = await open(browser);
  // a hub without flows to start
  await page.evaluate(() => {
    const { store } = document.querySelector('mh-app') as unknown as { store: { apply(event: unknown): void; getSnapshot(): { zones: unknown } } };
    store.apply({ type: 'structure', zones: store.getSnapshot().zones, flows: [] });
  });
  await until(page, 'Shift+Tab', 'Bewerken');
  await page.keyboard.press('Enter');
  await until(page, 'Tab', /^Sfeerlamp, menu openen$/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Tegel instellen…' })).toBeVisible();
  await until(page, 'ArrowDown', 'Tegel instellen…');
  await page.keyboard.press('Enter');
  const settings = page.locator('mh-tile-panel');
  await expect(settings.locator('mh-sheet[open]')).toHaveCount(1);
  // the list of what a tap can do has one place for Tab; the arrows go through it
  await until(page, 'Tab', /^Aan of uit/);
  // a flow cannot be chosen, and is passed by; what has a list of its own opens it, and the arrows go on from there
  await expect(settings.locator('mh-gesture-part').getByRole('radio', { name: 'Een flow starten' })).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('ArrowDown');
  expect((await spoken(page)).name).toBe('Het venster openen');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('dialog', { name: 'Een dashboard of kamer kiezen' })).toBeVisible();
  await until(page, 'Tab', 'Terug');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await spoken(page)).name).toBe('Naar een dashboard of kamer');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('dialog', { name: 'Kies een pop-up' })).toBeVisible();
  const past = await until(page, 'Tab', 'Lampen', 'Beneden');
  expect(past.at(-1)).toEqual({ name: 'Het hele dashboard', off: true, reason: 'Dan komen er meer dan drie pop-ups boven elkaar.', group: 'Beneden' });
  // on that one Enter does nothing
  await page.keyboard.press('Shift+Tab');
  expect((await spoken(page)).off).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Kies een pop-up' })).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  // back in the settings, on the choice it was made for, with what was chosen in sight
  await expect(settings.locator('mh-gesture-part .chosen')).toContainText('Beneden · Lampen');
  await expect.poll(async () => (await spoken(page)).name).toMatch(/^Een pop-up openen/);
  const inSight = await settings.locator('mh-gesture-part').evaluate((part) => {
    let scroller: Element | null = part;
    while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.assignedSlot ?? scroller.parentElement ?? ((scroller.getRootNode() as ShadowRoot).host ?? null);
    const [room, chosen, option] = [scroller!, part.shadowRoot!.querySelector('.chosen')!, part.shadowRoot!.querySelector('mh-radio-list')!.shadowRoot!.querySelector('[data-id="popup"]')!].map((element) => element.getBoundingClientRect());
    return [chosen!, option!].map((box) => box.top >= room!.top - 1 && box.bottom <= room!.bottom + 1);
  });
  expect(inSight).toEqual([true, true]);
  await page.keyboard.press('Escape');
  await expect(settings.locator('mh-sheet[open]')).toHaveCount(0);
  await until(page, 'Shift+Tab', 'Klaar');
  await page.keyboard.press('Enter');
  await until(page, 'Tab', /^Sfeerlamp, .*tik: opent pop-up Lampen/);
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Lampen');
  await settled(page, 'window');
  await page.keyboard.press('Escape');
  await expect(popup(page)).toHaveCount(0);
  expect(await focused(page)).toBe('tile plain');
  await clean();
});

// ----- alarms -----

const SMOKE = 'Rookmelder · Rookalarm';
const LEAK = 'Lekmelder · Wateralarm';

test('a new alarm is told over an open pop-up: of what is not in it, and of a tile in it once that is not in sight', async ({ browser }) => {
  const { page, clean } = await open(browser, PHONE);
  await nameOf(tile(page, 'to-lamps')).click();
  await settled(page, 'sheet');
  const smoke = inside(page, 'in-smoke');
  const sight = (block: ScrollLogicalPosition) => smoke.evaluate((element, where) => element.scrollIntoView({ block: where }), block);

  // seen as a red tile it has no label; out of sight it gets one, which stays
  await sight('end');
  await says(page, 'kitchen-smoke', 'alarm_smoke', true);
  await expect(smoke).toHaveAttribute('state', 'danger');
  await page.waitForTimeout(300);
  await expect(labels(page)).toHaveCount(0);
  await inside(page, 'in-lamp').evaluate((element) => element.scrollIntoView({ block: 'end' }));
  await expect(labels(page)).toHaveText([SMOKE]);
  await sight('end');
  await page.waitForTimeout(300);
  await expect(labels(page)).toHaveText([SMOKE]);
  await says(page, 'kitchen-smoke', 'alarm_smoke', false);
  await expect(labels(page)).toHaveCount(0);

  // a tap on that of something in it opens its window over it
  await inside(page, 'in-lamp').evaluate((element) => element.scrollIntoView({ block: 'end' }));
  await says(page, 'kitchen-smoke', 'alarm_smoke', true);
  await expect(labels(page)).toHaveText([SMOKE]);
  await labels(page).click();
  await expect(deviceWindow(page)).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => document.querySelector('mh-app')!.shadowRoot!.elementFromPoint(window.innerWidth / 2, window.innerHeight - 40)?.localName)).toBe('mh-device-panel');
  await page.goBack();
  await expect(deviceWindow(page)).toHaveCount(0);
  await expect(heading(page)).toHaveText('Lampen');
  await says(page, 'kitchen-smoke', 'alarm_smoke', false);

  // one of something that is not in it: the page is no longer covered, and that device is open
  await says(page, 'kitchen-leak', 'alarm_water', true);
  await expect(labels(page)).toHaveText([LEAK]);
  await labels(page).click();
  await expect(popup(page)).toHaveCount(0);
  await expect(deviceWindow(page)).toHaveCount(1);
  expect(await page.evaluate(() => [document.querySelector<App>('mh-app')!.controller.getState().openDeviceId, history.state as unknown])).toEqual(['kitchen-leak', null]);
  await clean();
});

test('a phone that is turned: a red tile that is no longer in sight has its label', async ({ browser }) => {
  const { page, clean } = await open(browser, PHONE);
  await nameOf(tile(page, 'to-lamps')).click();
  await settled(page, 'sheet');
  // in sight at the bottom of a sheet that is high
  await page.evaluate(() => { document.querySelector<App>('mh-app')!.controller.edit({ type: 'move-tile', dashboardId: 'd-house', tileId: 'in-smoke', toSectionId: 'own:lamps', index: 6 }); });
  await inside(page, 'in-lamp').evaluate((element) => element.scrollIntoView({ block: 'end' }));
  await says(page, 'kitchen-smoke', 'alarm_smoke', true);
  await expect(inside(page, 'in-smoke')).toHaveAttribute('state', 'danger');
  await page.waitForTimeout(300);
  await expect(labels(page)).toHaveCount(0);
  await page.setViewportSize({ width: 844, height: 390 });
  await settled(page, 'window');
  await expect(labels(page)).toHaveText([SMOKE]);
  await clean();
});

test('many alarms are one row that moves sideways, with every label in reach of the keys, and the head and the tiles in their place', async ({ browser }) => {
  for (const [options, as] of [[PHONE, 'sheet'], [WIDE, 'window']] as const) {
    const { page, clean } = await open(browser, options);
    await says(page, 'kitchen-leak', 'alarm_water', true);
    await nameOf(tile(page, 'to-lamps')).click();
    await settled(page, as);
    await expect(labels(page)).toHaveText([LEAK]);
    const measure = () => page.locator('mh-popup-screen .alarms').evaluate((alarms) => {
      const panel = document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-popup-screen')!.shadowRoot!.querySelector('mh-popup')!.shadowRoot!;
      const box = alarms.getBoundingClientRect();
      const [head, body] = [panel.querySelector('.top')!.getBoundingClientRect(), panel.querySelector('.body')!.getBoundingClientRect()];
      return { height: Math.round(box.height), more: alarms.scrollWidth > alarms.clientWidth, start: alarms.scrollLeft, below: box.top >= head.bottom - 7, above: box.bottom <= body.top + 7, wide: box.right - box.left <= window.innerWidth, room: body.height > 200 };
    });
    const one = await measure();
    expect(one).toEqual({ height: one.height, more: false, start: 0, below: true, above: true, wide: true, room: true });
    await says(page, 'hall-alarm', 'alarm_burglar', true);
    await says(page, 'kitchen-smoke', 'alarm_smoke', true);
    // and too warm where the owner set a limit
    for (const id of ['garden-outside', 'bedroom-climate']) await says(page, id, 'measure_temperature', 95);
    await expect(labels(page)).toHaveCount(5);
    const all = await labels(page).allTextContents();
    expect(await measure()).toEqual({ ...one, more: true });
    // from the first to the last with the keys, each in sight as it has the focus
    await labels(page).first().getByRole('button').focus();
    for (let at = 0; at < all.length; at += 1) {
      const seen = () => labels(page).nth(at).evaluate((chip) => {
        const [box, row] = [chip.getBoundingClientRect(), chip.parentElement!.getBoundingClientRect()];
        return [chip.shadowRoot!.activeElement !== null, box.left >= row.left - 1 && box.right <= row.right + 1];
      });
      await expect.poll(seen, { message: all[at] }).toEqual([true, true]);
      await page.keyboard.press('ArrowRight');
    }
    await page.keyboard.press('Home');
    await page.keyboard.press('Enter');
    await expect(deviceWindow(page)).toHaveCount(1);
    await clean();
  }
});

test('on a phone a finger that stops the scrolling of a pop-up, and one it closes under, hold nothing in it', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only its protocol makes real touches');
  const { page, clean } = await open(browser, PHONE);
  const touch = await finger(page);
  await nameOf(tile(page, 'to-lamps')).click();
  await settled(page, 'sheet');
  const unlock = inside(page, 'in-lock').getByRole('button', { name: 'Voordeur ontgrendelen', exact: true });
  const middle = async () => { const box = (await unlock.boundingBox())!; return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
  // whether a finger came down on the lock right after the pop-up scrolled, how often one was held to the end or tapped the page under
  // it, and what else happens a moment after one came down
  await popup(page).locator('.body').evaluate((body) => {
    const seen = Object.assign(window, { stopped: false, went: 0, under: 0, meanwhile: () => {} });
    let scrolled = Number.NEGATIVE_INFINITY;
    body.addEventListener('scroll', () => { scrolled = performance.now(); });
    window.addEventListener('go', () => { seen.went += 1; }, true);
    document.addEventListener('click', (event) => { if (event.composedPath().some((on) => (on as Element).localName === 'mh-dashboard')) seen.under += 1; }, true);
    window.addEventListener('pointerdown', (event) => {
      seen.stopped = performance.now() - scrolled < 100 && event.composedPath().some((on) => (on as Element).localName === 'mh-hold-button');
      setTimeout(seen.meanwhile, 300);
    }, true);
  });
  const seen = () => page.evaluate(() => { const { stopped, went, under } = window as unknown as { stopped: boolean; went: number; under: number }; return { stopped, went, under }; });

  // up and down by turns, until the finger is there soon enough: on a busy computer it can come late
  for (let turn = 0; ; turn += 1) {
    const way = turn % 2 === 0 ? -1 : 1;
    await drag(page, touch, { x: 195, y: 600 }, { x: 195, y: 600 + 60 * way }, { steps: 5 });
    const { x, y } = await middle();
    for (const more of [66, 72]) await touch('touchMove', 195, 600 + more * way);
    await touch('touchEnd');
    await touch('touchStart', x, y + 12 * way);
    if ((await seen()).stopped) break;
    await touch('touchEnd');
    expect(turn).toBeLessThan(12);
    await page.waitForTimeout(400);
  }
  const { went } = await seen();
  await page.waitForTimeout(HELD + 200);
  await touch('touchEnd');
  expect(await seen()).toEqual({ stopped: true, went, under: 0 });

  // held to the end in one that stands still it opens
  await page.waitForTimeout(400);
  const still = await middle();
  await touch('touchStart', still.x, still.y);
  await expect.poll(async () => (await seen()).went).toBe(went + 1);
  await touch('touchEnd');
  await expect.poll(() => lockState(page)).toBe(false);
  await says(page, 'hall-lock', 'locked', true);
  await expect(unlock).toHaveCount(1);

  // and held while the pop-up closes it does not: the window is on its way out by the time it would. Lifted, the finger is over the page
  await page.evaluate(() => { Object.assign(window, { meanwhile: () => history.back() }); });
  const { x, y } = await middle();
  await touch('touchStart', x, y);
  await expect(popup(page)).toHaveCount(0);
  await page.waitForTimeout(HELD);
  await touch('touchEnd');
  await page.waitForTimeout(200);
  expect([(await seen()).went, await lockState(page), (await seen()).under, await deviceWindow(page).count()]).toEqual([went + 1, true, 0, 0]);
  await clean();
});

test('on a phone a finger that holds a tile open a pop-up does nothing with what lies under it there', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium can be given real fingers');
  const { page, clean } = await open(browser, PHONE);
  const touch = await finger(page);
  await page.evaluate(() => {
    const { controller } = document.querySelector<App>('mh-app')!;
    controller.edit({ type: 'set-tile', dashboardId: 'overview', tileId: 'plain', patch: { hold: { do: 'popup', boardId: 'd-house', sectionId: 'own:lamps' } } });
  });
  const [held, lamp] = [tile(page, 'plain'), inside(page, 'in-lamp')];
  await expect(held).toHaveAttribute('gestures', '');
  const middle = async (where: Locator) => { const box = (await nameOf(where).boundingBox())!; return { x: box.x + 10, y: box.y + box.height / 2 }; };
  const hold = async (): Promise<void> => {
    const { x, y } = await middle(held);
    await touch('touchStart', x, y);
    await expect(popup(page)).toHaveCount(1);
    // it comes from below: nothing in it lies where it will until it stands still
    await expect.poll(async () => { const from = (await middle(lamp)).y; await page.waitForTimeout(100); return (await middle(lamp)).y - from; }).toBe(0);
  };
  await hold();
  const there = await middle(lamp);
  await touch('touchEnd');
  await page.keyboard.press('Escape');
  await expect(popup(page)).toHaveCount(0);

  // now that lamp comes to lie under the finger
  await page.evaluate((by) => window.scrollBy(0, by), (await middle(held)).y - there.y);
  await page.waitForTimeout(400);
  expect(Math.abs((await middle(held)).y - there.y)).toBeLessThan(4);
  const isOn = () => page.evaluate(() => (document.querySelector('mh-app') as unknown as { store: { getDevice(id: string): { capabilities: Record<string, { value: unknown }> } } }).store.getDevice('kitchen-ceiling').capabilities['onoff']!.value);
  const before = await isOn();
  await hold();
  const under = await middle(lamp);
  expect(Math.abs((await middle(held)).y - under.y)).toBeLessThan(4);
  await touch('touchEnd');
  await page.waitForTimeout(300);
  expect([await isOn(), await deviceWindow(page).count(), await popup(page).count()]).toEqual([before, 0, 1]);

  // the next tap there is one of its own
  await touch('touchStart', under.x, under.y);
  await touch('touchEnd');
  await expect(lamp).toHaveAttribute('state', before === true ? 'off' : 'on');
  await clean();
});
