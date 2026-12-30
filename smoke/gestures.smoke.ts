import { expect, test, type Browser, type BrowserContextOptions, type Locator, type Page } from '@playwright/test';
import { finger, tipSeen, type Point } from './touch';

// What holding and a double tap do on a tile that has a choice of its own for them, and on which screens a tile is shown: in
// the example house on a phone with real fingers, and on a laptop with a mouse and with only the keys. The clock of the page
// stands still and is taken along by hand, so a press takes exactly as long as is said here, on a busy computer too.

const WIDE: BrowserContextOptions = { viewport: { width: 1440, height: 900 }, locale: 'nl-NL', timezoneId: 'Europe/Amsterdam' };
const PHONE: BrowserContextOptions = { ...WIDE, viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
/** Within the time of a double tap, longer than that, just not held, held, and longer than anything on a tile waits. */
const [SOON, ALONE, JUST_NOT, HELD, LONG] = [120, 320, 480, 540, 1100];

type Tile = Record<string, unknown> & { id: string };
interface App extends HTMLElement {
  controller: { edit(change: unknown): void; setEditing(on: boolean): void };
  store: { apply(event: unknown): void; getDevice(id: string): { capabilities: Record<string, { value: unknown }> }; subscribeDevice(id: string, listener: () => void): () => void };
}

const tileOf = (id: string, spec: Record<string, unknown>, more: Record<string, unknown> = {}): Tile => ({ id, spec: { id, size: 'single', ...spec }, size: 'single', label: null, icon: null, source: 'device', ...more });
const lampOf = (id: string, deviceId: string, more?: Record<string, unknown>): Tile => tileOf(id, { kind: 'light', deviceId, onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, more);
const LIGHTS = { do: 'popup', boardId: 'overview', sectionId: 'type:lights' };

/** The example house with sections of its own at the top, each with these tiles; the clock stands still once it is there. */
async function house(browser: Browser, options: BrowserContextOptions, sections: Record<string, { tiles: Tile[]; screens?: string[] }>) {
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
  await page.clock.install({ time: new Date('2026-12-06T14:00:00+01:00') });
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeeldhuis/i }).first().click();
  await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
  await page.evaluate((given) => {
    const { controller } = document.querySelector<App>('mh-app')!;
    for (const [index, [id, { tiles, screens }]] of Object.entries(given).entries()) {
      controller.edit({ type: 'add-section', dashboardId: 'overview', index, section: { id: `own:${id}`, kind: 'own', column: 'left', name: id, icon: 'lightbulb', tiles, hero: null, ...(screens ? { screens } : {}) } });
    }
  }, sections);
  // what the app does by itself after opening is over
  await page.clock.runFor(4000);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  const clean = async () => {
    expect(problems).toEqual([]);
    expect(await page.evaluate(() => (window as unknown as { violations: string[] }).violations)).toEqual([]);
    await context.close();
  };
  return { page, clean, pass: (ms: number) => page.clock.runFor(ms) };
}

const tile = (page: Page, id: string): Locator => page.locator(`mh-dashboard [data-tile-id="${id}"]`);
const popup = (page: Page): Locator => page.locator('mh-popup[open]');
const deviceWindow = (page: Page): Locator => page.locator('mh-device-panel mh-sheet[open]');
const question = (page: Page): Locator => page.locator('mh-dialog.confirm[open]');
const menu = (page: Page): Locator => page.locator('mh-float-menu[open] mh-menu');
const started = (page: Page, name: string): Locator => page.getByText(`Flow ‘${name}’ is gestart.`);
/** Its name: where a finger taps a lamp, for its slider can be in the middle. */
async function nameOf(where: Locator): Promise<Point> {
  const box = (await where.locator('.name').first().boundingBox())!;
  return { x: box.x + 10, y: box.y + box.height / 2 };
}

/**
 * Until the page stands still and knows it: a finger that is lifted leaves it going, and one that comes down then, or right
 * after the page heard that it was scrolled, does nothing. The clock has to go on after this.
 */
async function stands(page: Page): Promise<void> {
  let from = -1;
  await expect.poll(async () => {
    const [before, now] = [from, await page.evaluate(() => window.scrollY)];
    from = now;
    return before === now;
  }, { intervals: [100] }).toBe(true);
}

/** Notes every value a device gets from now on; what it returns tells them. */
async function watched(page: Page, deviceId: string, capabilityId: string): Promise<() => Promise<unknown[]>> {
  await page.evaluate(([device, capability]) => {
    const own = window as unknown as { values: Record<string, unknown[]> };
    const { store } = document.querySelector<App>('mh-app')!;
    const now = (): unknown => store.getDevice(device).capabilities[capability]!.value;
    const values = [now()];
    (own.values ??= {})[device] = values;
    store.subscribeDevice(device, () => { if (now() !== values.at(-1)) values.push(now()); });
  }, [deviceId, capabilityId] as const);
  return () => page.evaluate((device) => (window as unknown as { values: Record<string, unknown[]> }).values[device]!, deviceId);
}

/** The button for the menu of a tile: 48 by 48, beside its name, and its menu whole within the window. The menu is closed again. */
async function menuFits(page: Page, own: Locator, where: string, tap: (at: Point) => Promise<void>): Promise<void> {
  const more = own.locator('button.more');
  const [button, name] = [(await more.boundingBox())!, (await own.locator('.name').first().boundingBox())!];
  expect([button.width, button.height], `${where}: the button`).toEqual([48, 48]);
  expect(name.x + name.width <= button.x + 0.5 || name.y >= button.y + button.height - 0.5, `${where}: the name is free of it`).toBe(true);
  await tap({ x: button.x + 24, y: button.y + 24 });
  await expect(menu(page).getByRole('menuitem'), where).not.toHaveCount(0);
  await expect.poll(() => menu(page).evaluate((element) => {
    const lines = [...element.shadowRoot!.querySelectorAll('[role="menuitem"]')].map((line) => line.getBoundingClientRect());
    return lines.every(({ left, top, right, bottom }) => left >= 0 && top >= 0 && right <= window.innerWidth && bottom <= window.innerHeight);
  }), `${where}: every line lies on the screen`).toBe(true);
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
}

test('on a phone: holding opens a pop-up, a double tap and a tap switch once, and a lamp without a choice is dimmed as ever', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium can be given real fingers');
  const { page, clean, pass } = await house(browser, PHONE, {
    Gebaren: { tiles: [
      lampOf('own', 'living-mood', { hold: LIGHTS, double: { do: 'self' } }), lampOf('beside', 'bedroom-night'),
      lampOf('dims', 'kitchen-ceiling'), lampOf('window', 'living-ceiling', { hold: { do: 'open' } }),
    ] },
  });
  const touch = await finger(page);
  const tap = async ({ x, y }: Point): Promise<void> => { await touch('touchStart', x, y); await touch('touchEnd'); };

  await test.step('holding opens the pop-up, and nothing switches', async () => {
    const values = await watched(page, 'living-mood', 'onoff');
    const at = await nameOf(tile(page, 'own'));
    await touch('touchStart', at.x, at.y);
    await pass(JUST_NOT);
    await expect(popup(page)).toHaveCount(0);
    await pass(HELD - JUST_NOT);
    await expect(popup(page).locator('h2').first()).toHaveText('Verlichting');
    await touch('touchEnd');
    await pass(LONG);
    await expect(popup(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await pass(LONG);
    await expect(popup(page)).toHaveCount(0);

    // twice is one time on, and one tap waits whether another one comes
    await tap(at);
    await expect(tile(page, 'own').locator('.tile')).toHaveClass(/waiting/);
    await pass(SOON);
    await tap(at);
    await pass(LONG);
    expect(await values()).toEqual([false, true]);
    await tap(at);
    await pass(SOON);
    expect(await values()).toEqual([false, true]);
    await pass(ALONE - SOON);
    await pass(LONG);
    expect(await values()).toEqual([false, true, false]);
    expect(await page.evaluate(() => [window.visualViewport!.scale, window.scrollY])).toEqual([1, 0]);
  });

  await test.step('held and moved a lamp is dimmed; the one beside it opens its window; scrolling over either does nothing', async () => {
    const [dims, still] = [await watched(page, 'kitchen-ceiling', 'dim'), await watched(page, 'living-ceiling', 'dim')];
    for (const id of ['dims', 'window']) {
      const at = await nameOf(tile(page, id));
      await touch('touchStart', at.x, at.y);
      await pass(HELD);
      await expect(page.locator('mh-dimmer')).toHaveCount(id === 'dims' ? 1 : 0);
      await expect(deviceWindow(page)).toHaveCount(id === 'dims' ? 0 : 1);
      for (let step = 1; step <= 5; step += 1) { await touch('touchMove', at.x, at.y + step * 20); await pass(20); }
      await touch('touchEnd');
      await pass(LONG);
    }
    await expect(page.locator('mh-dimmer')).toHaveCount(0);
    expect((await dims()).at(-1)).toBeLessThan(0.7);
    expect(await still()).toHaveLength(1);
    await expect(deviceWindow(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await pass(LONG);
    await expect(deviceWindow(page)).toHaveCount(0);

    const before = [await dims(), await still()];
    for (const id of ['dims', 'window']) {
      const at = await nameOf(tile(page, id));
      await touch('touchStart', at.x, at.y);
      for (let step = 1; step <= 8; step += 1) await touch('touchMove', at.x, at.y - step * 20);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(60);
      await pass(LONG);
      await touch('touchEnd');
      await stands(page);
      await pass(LONG);
      expect([await page.locator('mh-dimmer').count(), await deviceWindow(page).count()]).toEqual([0, 0]);
      await page.evaluate(() => window.scrollTo(0, 0));
      await stands(page);
      await pass(LONG);
    }
    expect([await dims(), await still()]).toEqual(before);
  });

  await test.step('its button and its menu fit at the top, at the bottom and in a pop-up; a tile without a choice is as large as before', async () => {
    const size = async (id: string) => { const { width, height } = (await tile(page, id).boundingBox())!; return [width, height]; };
    await menuFits(page, tile(page, 'own'), 'at the top', tap);
    // a gesture on one: a name that no longer fits beside its button makes its own row higher, and nothing else another size
    const [beside, dims] = [await size('beside'), await size('dims')];
    await page.evaluate(() => document.querySelector<App>('mh-app')!.controller.edit({ type: 'set-tile', dashboardId: 'overview', tileId: 'dims', patch: { double: { do: 'self' } } }));
    await expect(tile(page, 'dims')).toHaveAttribute('gestures', 'double');
    expect([await size('beside'), (await size('dims'))[0]]).toEqual([beside, dims[0]]);

    // as low as a tile still lies free of the bar
    const last = page.locator('mh-dashboard mh-light-tile').last();
    const id = (await last.getAttribute('data-tile-id'))!;
    await page.evaluate((tileId) => document.querySelector<App>('mh-app')!.controller.edit({ type: 'set-tile', dashboardId: 'overview', tileId, patch: { hold: { do: 'self' }, double: { do: 'open' } } }), id);
    const bar = (await page.getByRole('navigation', { name: 'Navigatie' }).boundingBox())!;
    const box = (await last.boundingBox())!;
    await page.evaluate((by) => window.scrollBy(0, by), box.y + box.height - bar.y + 4);
    await stands(page);
    await pass(LONG);
    await menuFits(page, last, 'at the bottom', tap);
    await page.evaluate(() => window.scrollTo(0, 0));
    await stands(page);
    await pass(LONG);

    const at = await nameOf(tile(page, 'own'));
    await touch('touchStart', at.x, at.y);
    await pass(HELD);
    await touch('touchEnd');
    await expect(popup(page)).toHaveCount(1);
    await pass(LONG);
    const inside = page.locator(`mh-popup [data-tile-id="${id}"]`);
    await inside.evaluate((element) => element.scrollIntoView({ block: 'end' }));
    await pass(LONG);
    await expect.poll(async () => { const { y } = (await inside.boundingBox())!; await pass(100); return (await inside.boundingBox())!.y - y; }).toBe(0);
    await menuFits(page, inside, 'in a pop-up', tap);
    await expect(popup(page)).toHaveCount(1);
  });
  await clean();
});

test('on a laptop: a flow on a lock starts only by holding to the end, the keys reach everything, and a tile keeps to its screens', async ({ browser }) => {
  const { page, clean, pass } = await house(browser, WIDE, {
    Gebaren: { tiles: [
      tileOf('lock', { kind: 'guard', deviceId: 'hall-lock' }, { hold: { do: 'flow', flowId: 'flow-1', flowKind: 'flow' }, double: { do: 'flow', flowId: 'flow-0', flowKind: 'flow' } }),
      lampOf('own', 'living-mood', { hold: LIGHTS, double: { do: 'self' } }),
    ] },
    Schermen: { tiles: [lampOf('first', 'hall-lamp'), lampOf('second', 'study-desk'), lampOf('third', 'bedroom-night')] },
    Elders: { screens: ['phone'], tiles: [lampOf('elsewhere', 'bedroom-ceiling'), tileOf('smoke', { kind: 'generic', deviceId: 'kitchen-smoke', capabilityId: 'alarm_smoke' })] },
  });
  const edit = (change: Record<string, unknown>) => page.evaluate((what) => document.querySelector<App>('mh-app')!.controller.edit(what), { dashboardId: 'overview', ...change });

  await test.step('a lock with a flow', async () => {
    const lock = tile(page, 'lock');
    const locked = await watched(page, 'hall-lock', 'locked');
    const at = await nameOf(lock);
    const press = async (ms: number): Promise<void> => {
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await pass(ms);
      await page.mouse.up();
      await pass(ALONE);
    };
    const nothing = async (): Promise<void> => {
      expect([await question(page).count(), await deviceWindow(page).count(), await page.getByText(/is gestart/).count()]).toEqual([0, 0, 0]);
    };
    const no = async (name: string): Promise<void> => {
      await expect(page.getByRole('heading', { name: `${name} starten?` })).toBeVisible();
      // a question takes no answer from the press that brought it
      await pass(LONG);
      await page.getByRole('button', { name: 'Annuleren' }).last().click();
      await pass(LONG);
      await nothing();
    };
    await press(600);
    await nothing();
    await page.mouse.dblclick(at.x, at.y);
    await pass(ALONE);
    await no('Goedemorgen');
    for (const [line, name] of [['Vasthouden: Welterusten starten', 'Welterusten'], ['Dubbeltik: Goedemorgen starten', 'Goedemorgen']] as const) {
      await lock.locator('button.more').click();
      await menu(page).getByRole('menuitem', { name: line }).click();
      await pass(SOON);
      await no(name);
    }
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect(deviceWindow(page)).toHaveCount(1);
    await expect(question(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await pass(LONG);
    await nothing();
    await press(900);
    await expect(started(page, 'Welterusten')).toBeVisible();
    expect([await question(page).count(), await deviceWindow(page).count()]).toEqual([0, 0]);
    expect(await locked()).toEqual([true]);
  });

  await test.step('only the keys', async () => {
    const own = tile(page, 'own');
    const face = own.getByRole('button', { name: /^Sfeerlamp/ }).first();
    const focused = () => own.evaluate((element) => element.shadowRoot!.activeElement !== null);
    await expect(face).toHaveAccessibleDescription('Vasthouden: Verlichting openen. Dubbeltik: aan of uit.');
    const values = await watched(page, 'living-mood', 'onoff');
    await face.focus();
    await page.keyboard.press('Enter');
    // one picture later, long before a second tap could come
    await pass(20);
    expect(await values()).toEqual([false, true]);
    await page.keyboard.press('Shift+F10');
    await expect(menu(page).getByRole('menuitem')).toHaveText([/Het venster openen/, /Vasthouden: Verlichting openen/, /Dubbeltik: Aan of uit/]);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await pass(LONG);
    await expect(menu(page)).toHaveCount(0);
    expect([await values(), await focused()]).toEqual([[false, true, false], true]);
    await page.keyboard.press('Shift+F10');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(popup(page).locator('h2').first()).toHaveText('Verlichting');
    await page.keyboard.press('Escape');
    await pass(LONG);
    await expect(popup(page)).toHaveCount(0);
    expect(await focused()).toBe(true);
  });

  await test.step('a tile and a section for a phone only', async () => {
    const section = page.locator('mh-section').filter({ hasText: 'Elders' });
    const place = async (id: string) => { const { x, y } = (await tile(page, id).boundingBox())!; return [x, y].map(Math.round); };
    const [first, second] = [await place('first'), await place('second')];
    await edit({ type: 'set-tile', tileId: 'first', patch: { screens: ['phone'] } });
    await pass(LONG);
    await expect(tile(page, 'first')).toBeHidden();
    expect([await place('second'), await place('third')]).toEqual([first, second]);

    await expect(section).toBeHidden();
    const smoke = (value: boolean) => page.evaluate((on) => document.querySelector<App>('mh-app')!.store.apply({ type: 'capability', at: null, deviceId: 'kitchen-smoke', capabilityId: 'alarm_smoke', value: on }), value);
    await smoke(true);
    await pass(LONG);
    await expect(tile(page, 'smoke')).toBeVisible();
    await expect(tile(page, 'smoke')).toHaveAttribute('state', 'danger');
    await expect(tile(page, 'elsewhere')).toBeHidden();
    // it stays for a minute after the alarm
    await smoke(false);
    await pass(20);
    await page.clock.fastForward(50_000);
    await expect(tile(page, 'smoke')).toBeVisible();
    await page.clock.fastForward(12_000);
    await pass(LONG);
    await expect(section).toBeHidden();

    await page.getByRole('button', { name: 'Instellingen', exact: true }).click();
    const settings = page.locator('mh-settings-panel');
    await expect(settings.getByRole('radio', { name: 'Automatisch (nu: laptop)' })).toBeChecked();
    await settings.getByRole('radio', { name: 'Telefoon', exact: true }).click();
    await page.keyboard.press('Escape');
    await pass(LONG);
    for (const id of ['first', 'elsewhere', 'smoke']) await expect(tile(page, id)).toBeVisible();
    expect([await place('first'), await place('second')]).toEqual([first, second]);
  });

  await test.step('what a tile does, in its settings, as a picture in light and in dark', async () => {
    await page.getByRole('button', { name: 'Bewerken', exact: true }).first().click();
    await tile(page, 'own').getByRole('button', { name: 'Sfeerlamp, menu openen' }).click();
    await page.getByRole('menuitem', { name: 'Tegel instellen…' }).click();
    const panel = page.locator('mh-tile-panel');
    await panel.getByRole('radio', { name: 'Vasthouden', exact: true }).click();
    const does = panel.locator('mh-gesture-part');
    await expect(does.locator('.chosen')).toContainText('Verlichting');
    await expect(does).toContainText('Op de telefoon dimt vasthouden deze lamp nu niet meer');
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await panel.locator('mh-screens-part').evaluate((part) => part.scrollIntoView({ block: 'start' }));
      await pass(LONG);
      await page.screenshot({ path: test.info().outputPath(`tile-settings-${colorScheme}.png`), animations: 'disabled' });
    }
  });
  await clean();
});
