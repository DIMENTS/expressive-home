import { expect, test, type Browser, type BrowserContextOptions, type Locator, type Page } from '@playwright/test';
import { addWidgets, everyTileWide, notWide } from './fits';

// The dashboard on a phone, with the example hub, in Chromium and WebKit.

const BASE = 'http://localhost:5276/';
const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'nl-NL', timezoneId: 'Europe/Amsterdam', baseURL: BASE };

/** A phone with the example hub open; collects what must never happen. */
async function phone(browser: Browser, options: BrowserContextOptions = {}) {
  const context = await browser.newContext({ ...PHONE, ...options });
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') problems.push(`console: ${message.text()}`); });
  page.on('pageerror', (error) => problems.push(`error: ${error.message}`));
  await page.addInitScript(() => {
    (window as unknown as { violations: string[] }).violations = [];
    document.addEventListener('securitypolicyviolation', (event) => (window as unknown as { violations: string[] }).violations.push(`${event.violatedDirective} ${event.blockedURI}`));
  });
  await page.goto('/');
  const clean = async () => {
    expect(problems).toEqual([]);
    expect(await page.evaluate(() => (window as unknown as { violations: string[] }).violations)).toEqual([]);
  };
  const example = async () => {
    await page.getByRole('button', { name: /in een camper|camper van/i }).first().tap();
    await expect(page.locator('mh-nav-bar nav')).toBeVisible();
    await expect(page.locator('mh-light-tile')).toHaveCount(8);
  };
  return { context, page, clean, example };
}

// the width of the page, not that of the window: Chromium's grows along with what is too wide
const inside = (page: Page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, window.innerWidth) <= window.screen.width);
const state = (tile: Locator) => tile.locator('.state').innerText();
const pressed = (tile: Locator) => tile.locator('[role="button"]').getAttribute('aria-pressed');
const sheet = (page: Page, panel: string) => page.locator(`${panel} mh-sheet[open]`);
const middle = async (locator: Locator) => { const box = (await locator.boundingBox())!; return { x: box.x + box.width * 0.6, y: box.y + box.height / 2 }; };

/** Texts that stick out of the box they belong to. */
const textOver = (page: Page) => page.evaluate(() => {
  const found: string[] = [];
  const walk = (root: ParentNode): void => {
    for (const element of root.querySelectorAll<HTMLElement>('*')) {
      if (element.matches('.tile, .stat, .cell, .option, nav button, mh-flow-tile, .head') && element.offsetWidth > 0 && getComputedStyle(element).visibility !== 'hidden') {
        const box = element.getBoundingClientRect();
        for (const leaf of element.querySelectorAll<HTMLElement>('*')) {
          // what is not shown cannot stick out
          if (leaf.children.length > 0 || !leaf.textContent?.trim() || leaf.getClientRects().length === 0) continue;
          const text = leaf.getBoundingClientRect();
          if (text.left < box.left - 1 || text.right > box.right + 1) found.push(`${element.className}: ${leaf.textContent.trim().slice(0, 40)}`);
        }
      }
      if (element.shadowRoot) walk(element.shadowRoot);
    }
  };
  walk(document);
  return found;
});

/** A finger, over the protocol of Chromium: the only one that makes real touches. */
async function finger(page: Page) {
  const client = await page.context().newCDPSession(page);
  return (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) => client.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
}

for (const [width, colorScheme, locale] of [[320, 'light', 'nl-NL'], [320, 'dark', 'en-GB'], [360, 'light', 'en-GB'], [390, 'dark', 'nl-NL'], [430, 'light', 'nl-NL']] as const) {
  test(`nothing is outside the window: ${width} wide, ${colorScheme}, ${locale}`, async ({ browser }) => {
    const { context, page, clean, example } = await phone(browser, { viewport: { width, height: 800 }, screen: { width, height: 800 }, colorScheme, locale });
    expect(await inside(page)).toBe(true);
    await example();
    expect(await inside(page)).toBe(true);
    const more = page.locator('mh-nav-bar [aria-haspopup]');
    for (const [item, panel] of [[/^(Thema|Theme)$/, 'mh-theme-panel'], [/^(Instellingen|Settings)$/, 'mh-settings-panel']] as const) {
      await more.tap();
      await page.getByRole('menuitem', { name: item }).tap();
      await expect(sheet(page, panel)).toHaveCount(1);
      const box = (await page.locator(`${panel} aside`).boundingBox())!;
      expect([Math.round(box.x), Math.round(box.width)]).toEqual([0, width]);
      // nothing in it is wider than it is
      expect(await page.locator(`${panel} .body`).evaluate((body) => body.scrollWidth <= body.clientWidth)).toBe(true);
      await page.keyboard.press('Escape');
      await expect(sheet(page, panel)).toHaveCount(0);
    }
    // no text of a tile runs over the next
    expect(await textOver(page)).toEqual([]);
    await clean();
    await context.close();
  });
}

/** As a phone does that makes the text larger: every size of text twice, the rest as it is. */
const twice = (page: Page) => page.evaluate(() => {
  const { style } = document.documentElement;
  for (const name of Array.from(style)) {
    if (!/^--(?:type-.*-size|density-(?:greeting|hero|hero-title|section-title)-size|tile-value-small)$/.test(name)) continue;
    const size = /^([0-9.]+)px$/.exec(style.getPropertyValue(name).trim());
    if (size) style.setProperty(name, `${Number(size[1]) * 2}px`);
  }
});

for (const [width, locale] of [[320, 'nl-NL'], [360, 'en-GB'], [390, 'nl-NL']] as const) test(`text twice as large stays inside the window: ${width} wide, ${locale}`, async ({ browser }) => {
  const { context, page, clean, example } = await phone(browser, { viewport: { width, height: 800 }, screen: { width, height: 800 }, locale });
  await twice(page);
  await page.waitForTimeout(200);
  expect(await inside(page)).toBe(true);
  await example();
  const height = () => page.evaluate(() => document.documentElement.scrollHeight);
  expect(await height()).toBeGreaterThan(2600);
  expect(await inside(page)).toBe(true);
  // the panels, and the window of every device
  const fits = async (panel: string) => {
    await expect(sheet(page, panel)).toHaveCount(1);
    expect([panel, await page.locator(`${panel} .body`).evaluate((body) => body.scrollWidth - body.clientWidth)]).toEqual([panel, 0]);
    await page.keyboard.press('Escape');
    await expect(sheet(page, panel)).toHaveCount(0);
  };
  for (const [item, panel] of [[/^(Thema|Theme)$/, 'mh-theme-panel'], [/^(Instellingen|Settings)$/, 'mh-settings-panel']] as const) {
    await page.locator('mh-nav-bar [aria-haspopup]').tap();
    await page.getByRole('menuitem', { name: item }).tap();
    await fits(panel);
  }
  for (const tile of ['mh-multi-tile', 'mh-sensor-tile', 'mh-tank-tile']) {
    await page.locator(tile).first().scrollIntoViewIfNeeded();
    await page.locator(tile).first().tap();
    await fits('mh-device-panel');
  }
  expect(await textOver(page)).toEqual([]);
  await clean();
  await context.close();
});

test('looking and switching: all of it without scrolling', async ({ browser }) => {
  const { context, page, clean, example } = await phone(browser);
  await example();
  const bar = (await page.locator('mh-nav-bar nav').boundingBox())!;
  await expect(page.locator('mh-hero .number')).toBeInViewport();
  for (let i = 0; i < 8; i += 1) {
    const box = (await page.locator('mh-light-tile').nth(i).boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
  }
  // a tap switches; the connection is an icon with a name; there is nothing to arrange with
  const lamp = page.locator('mh-light-tile').first();
  const before = await pressed(lamp);
  await lamp.tap();
  await expect.poll(() => pressed(lamp)).toBe(before === 'true' ? 'false' : 'true');
  await expect(page.getByRole('img', { name: 'Lokaal verbonden' })).toBeVisible();
  await expect(page.locator('mh-rail')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Bewerken' })).toHaveCount(0);
  await expect(page.locator('mh-light-tile mh-slider')).toHaveCount(0);
  // a flow starts, above the bar
  await page.locator('mh-flow-tile').first().scrollIntoViewIfNeeded();
  await page.locator('mh-flow-tile').first().tap();
  await expect(page.locator('mh-flow-tile').first().locator('mh-icon[name="check_circle"]')).toHaveCount(1);
  await clean();
  await context.close();
});

test('scrolling over the lamps switches nothing, dims nothing and opens nothing', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'touch is sent through the DevTools protocol');
  const { context, page, clean, example } = await phone(browser);
  await example();
  const touch = await finger(page);
  const states = () => page.locator('mh-light-tile .state').allInnerTexts();
  const before = await states();
  const at = await middle(page.locator('mh-light-tile').nth(4));
  await touch('touchStart', at.x, at.y);
  for (let i = 1; i <= 12; i += 1) await touch('touchMove', at.x, at.y - i * 20);
  // the finger rests on what is under it now, before it is lifted
  await page.waitForTimeout(600);
  await touch('touchEnd');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(60);
  await page.waitForTimeout(300);
  expect([await states(), await page.locator('mh-dimmer').count(), await sheet(page, 'mh-device-panel').count()]).toEqual([before, 0, 0]);
  await clean();
  await context.close();
});

test('holding a lamp and swiping dims it; holding only opens its window, that is swept down again', async ({ browser, browserName }) => {
  const { context, page, clean, example } = await phone(browser);
  await example();
  const lamp = page.locator('mh-light-tile').filter({ hasText: 'Keuken' });
  const at = await middle(lamp);
  const touch = browserName === 'chromium' ? await finger(page) : null;
  const down = () => (touch ? touch('touchStart', at.x, at.y) : page.mouse.move(at.x, at.y).then(() => page.mouse.down()));
  const move = (y: number) => (touch ? touch('touchMove', at.x, y) : page.mouse.move(at.x, y));
  const up = () => (touch ? touch('touchEnd') : page.mouse.up());
  expect(await state(lamp)).toBe('Aan · 10%');

  // the page went to its top when it opened: a finger right after scrolling begins nothing
  await page.waitForTimeout(400);
  await down();
  await expect(page.locator('mh-dimmer')).toHaveCount(1);
  for (let i = 1; i <= 10; i += 1) { await move(at.y - i * 11.8); await page.waitForTimeout(20); }
  await expect(page.locator('mh-dimmer .value').first()).toHaveText(/^60\s*%$/);
  // it follows live, and the page stays where it is
  await expect.poll(() => state(lamp)).toBe('Aan · 60%');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await up();
  await expect(page.locator('mh-dimmer')).toHaveCount(0);
  expect([await state(lamp), await pressed(lamp), await sheet(page, 'mh-device-panel').count()]).toEqual(['Aan · 60%', 'true', 0]);

  // only holding: the window, which stays open when the finger is lifted
  await page.waitForTimeout(400);
  await down();
  await expect(page.locator('mh-dimmer')).toHaveCount(1);
  await up();
  await expect(sheet(page, 'mh-device-panel')).toHaveCount(1);
  await page.waitForTimeout(700);
  await expect(sheet(page, 'mh-device-panel')).toHaveCount(1);
  expect(await state(lamp)).toBe('Aan · 60%');

  // swept down by its top
  const top = (await page.locator('mh-device-panel aside > .top').boundingBox())!;
  const from = { x: top.x + top.width / 2, y: top.y + 12 };
  if (touch) {
    await touch('touchStart', from.x, from.y);
    for (let i = 1; i <= 8; i += 1) { await touch('touchMove', from.x, from.y + i * 20); await page.waitForTimeout(16); }
    await touch('touchEnd');
  } else {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, from.y + 160, { steps: 8 });
    await page.mouse.up();
  }
  await expect(sheet(page, 'mh-device-panel')).toHaveCount(0);
  await clean();
  await context.close();
});

test('the dashboards are in the bar, and the window can turn', async ({ browser }) => {
  // made on a wide screen, as the owner does
  const { context, page, clean, example } = await phone(browser, { viewport: { width: 1280, height: 800 }, isMobile: false });
  await page.getByRole('button', { name: /in een camper/i }).first().click();
  void example;
  await page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
  await page.locator('mh-rail').getByRole('button', { name: 'Nieuw', exact: true }).click();
  const dialog = page.locator('mh-name-icon-dialog.board');
  await dialog.getByRole('textbox', { name: 'Naam' }).fill('Slapen');
  await dialog.getByRole('button', { name: 'Maken' }).click();
  await expect(page.locator('mh-edit-bar')).toHaveCount(1);

  // a phone: the edit mode ends, the dashboards are in the bar
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('mh-edit-bar')).toHaveCount(0);
  const bar = page.locator('mh-nav-bar');
  await expect(bar.getByRole('button')).toHaveText(['Overzicht', 'Slapen', 'Kamers', 'Meer']);
  await expect(page.getByText('Je richt dit dashboard in op een laptop of tablet.')).toBeVisible();
  await bar.getByRole('button', { name: 'Overzicht' }).tap();
  await expect(page.locator('mh-light-tile')).toHaveCount(8);
  await expect(bar.getByRole('button', { name: 'Overzicht' })).toHaveAttribute('aria-current', 'page');
  expect(await inside(page)).toBe(true);

  // turned, and back, with a window and a menu open
  await bar.locator('[aria-haspopup]').tap();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('mh-rail')).toBeVisible();
  expect(await inside(page)).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(bar.locator('nav')).toBeVisible();
  await bar.locator('[aria-haspopup]').tap();
  await page.getByRole('menuitem', { name: 'Thema' }).tap();
  await expect(sheet(page, 'mh-theme-panel')).toHaveCount(1);
  await expect(page.locator('mh-theme-panel').getByText('Weergave')).toHaveCount(0);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('mh-theme-panel').getByText('Weergave')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('radio', { name: 'Donker' }).tap();
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', /^#[0-9a-f]{6}$/);
  await clean();
  await context.close();
});

test('it can be put on the home screen', async ({ page }) => {
  await page.goto('/');
  const manifest = await page.evaluate(async () => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!;
    const value = await (await fetch(link.href)).json() as { icons: { src: string }[]; display: string };
    const icons = await Promise.all(value.icons.map(async (icon) => (await fetch(new URL(icon.src, link.href))).status));
    return { display: value.display, icons };
  });
  expect(manifest).toEqual({ display: 'standalone', icons: [200, 200, 200] });
});

test('long names stay inside: the notice, and the choice of the dashboard to start with', async ({ browser }) => {
  for (const width of [320, 390]) {
    const { context, page, clean, example } = await phone(browser, { viewport: { width, height: 800 }, screen: { width, height: 800 } });
    await example();
    const bar = page.locator('mh-snackbar .bar');
    for (const name of ['Slaapkamerverlichting', 'Buitenverlichtingsschakelaarkast']) {
      await page.locator('mh-app').evaluate((app, text) => (app.shadowRoot!.querySelector('mh-snackbar') as HTMLElement & { show(m: unknown): void }).show({ text, icon: 'error', tone: 'error', action: { label: 'Opnieuw', run() {} } }), `${name} reageerde niet.`);
      await page.waitForTimeout(700);
      const box = (await bar.boundingBox())!;
      const button = (await bar.locator('mh-button').boundingBox())!;
      expect([box.x >= 0, box.x + box.width <= width, button.x + button.width <= box.x + box.width]).toEqual([true, true, true]);
    }
    await page.locator('mh-nav-bar [aria-haspopup]').tap();
    await page.getByRole('menuitem', { name: 'Instellingen' }).tap();
    await page.locator('mh-settings-panel').evaluate((panel) => {
      const settings = panel as HTMLElement & { boards: unknown; status: object };
      settings.status = { ...settings.status, demo: false };
      settings.boards = [{ id: 'overview', name: 'Overzicht' }, { id: 'd-1', name: 'Buitenverlichtingsschakelaarkastinstellingen en alles wat daarbij hoort' }];
    });
    await page.waitForTimeout(300);
    expect(await page.locator('mh-settings-panel .body').evaluate((body) => body.scrollWidth - body.clientWidth)).toBe(0);
    await clean();
    await context.close();
  }
});

test('the labels under the header have their whole touch target and do not move up and down', async ({ browser }) => {
  const { context, page, clean, example } = await phone(browser);
  await example();
  const row = page.locator('mh-header .chips');
  expect(await row.evaluate((chips) => chips.scrollHeight - chips.clientHeight)).toBe(0);
  const chip = (await page.locator('mh-header .chips mh-chip').first().boundingBox())!;
  const hit = (y: number) => page.evaluate(([x, at]) => {
    let element = document.elementFromPoint(x!, at!);
    while (element?.shadowRoot?.elementFromPoint(x!, at!) && element.shadowRoot.elementFromPoint(x!, at!) !== element) element = element.shadowRoot.elementFromPoint(x!, at!);
    return element?.closest('button.chip') !== null && element !== null;
  }, [chip.x + chip.width / 2, y]);
  expect([await hit(chip.y - 5), await hit(chip.y + chip.height + 5)]).toEqual([true, true]);
  await clean();
  await context.close();
});

test('an open colour menu stays clear of the bar, which stays in sight', async ({ browser }) => {
  const { context, page, clean, example } = await phone(browser);
  await example();
  const bar = (await page.locator('mh-nav-bar nav').boundingBox())!;
  // a section that runs under the bar
  await page.locator('mh-section').filter({ hasText: 'Stekkers' }).locator('mh-section-menu button').tap();
  await page.waitForTimeout(400);
  const menu = (await page.locator('mh-section-menu[open] .menu').boundingBox())!;
  expect(menu.y + menu.height).toBeLessThanOrEqual(bar.y);
  const top = await page.evaluate(([x, y]) => document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard')!.shadowRoot!.elementFromPoint(x!, y!)?.localName, [bar.x + 20, bar.y + 30]);
  expect(top).toBe('mh-nav-bar');
  await clean();
  await context.close();
});

// ----- with a keyboard or a screen reader the focus never lies under the bar -----

/** What has the focus, through the shadow roots: its box with its own ring, the top of the bar, and the scroll of the page. */
const focusNow = (page: Page) => page.evaluate(() => {
  let element = document.activeElement;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  if (element === null || element === document.body) return null;
  const tabbed = ((window as unknown as { tabbed?: Set<Element> }).tabbed ??= new Set<Element>());
  const again = tabbed.has(element);
  tabbed.add(element);
  const style = getComputedStyle(element);
  const out = style.outlineStyle === 'none' ? 0 : Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
  const box = element.getBoundingClientRect();
  let host: Node = element;
  while (host.getRootNode() instanceof ShadowRoot && (host as Element).localName !== 'mh-nav-bar') host = (host.getRootNode() as ShadowRoot).host;
  const bar = document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard')!.shadowRoot!.querySelector('mh-nav-bar')!.shadowRoot!.querySelector('nav')!.getBoundingClientRect();
  const name = element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 40) ?? element.localName;
  return { name, top: box.top - out, bottom: box.bottom + out, bar: bar.top, inBar: (host as Element).localName === 'mh-nav-bar', again, y: window.scrollY };
});

/** Tabs once round the page: how much got the focus, what lay (partly) under the bar, and where the page jumped when the bar got it. */
async function tabRound(page: Page) {
  await page.evaluate(() => { delete (window as unknown as { tabbed?: unknown }).tabbed; });
  const round = { count: 0, under: [] as string[], jumped: [] as string[] };
  for (let step = 0; step < 400; step += 1) {
    const before = await page.evaluate(() => window.scrollY);
    await page.keyboard.press('Tab');
    const now = await focusNow(page);
    if (now === null) continue;
    if (now.again) break;
    round.count += 1;
    if (now.inBar && now.y !== before) round.jumped.push(`${now.name}: from ${before} to ${now.y}`);
    if (!now.inBar && (now.bottom > now.bar + 0.5 || now.top < -0.5)) round.under.push(`${now.name}: ${Math.round(now.top)} to ${Math.round(now.bottom)}, the bar from ${Math.round(now.bar)}`);
  }
  return round;
}

const roomBelow = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingBottom);

test('tabbing through the example house, what has the focus never lies under the bar', async ({ browser, browserName }) => {
  const { context, page, clean } = await phone(browser);
  await page.getByRole('button', { name: 'Rondkijken in een voorbeeldhuis' }).tap();
  await expect(page.locator('mh-nav-bar nav')).toBeVisible();
  await expect(page.locator('mh-flow-tile')).toHaveCount(4);
  const round = await tabRound(page);
  expect(round.count).toBeGreaterThan(100);
  expect([round.under, round.jumped]).toEqual([[], []]);

  if (browserName === 'chromium') {
    // the bar grows with the edge of a phone without a button: the room grows along
    const client = await context.newCDPSession(page);
    await client.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: { bottom: 34 } } as never);
    await expect.poll(() => page.locator('mh-nav-bar nav').evaluate((nav) => nav.getBoundingClientRect().height)).toBeGreaterThan(100);
    await page.evaluate(() => window.scrollTo(0, 0));
    const higher = await tabRound(page);
    expect(higher.count).toBeGreaterThan(100);
    expect([higher.under, higher.jumped]).toEqual([[], []]);
  }

  // held sideways there is no bar, and no room for it
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('mh-rail')).toBeVisible();
  expect(await roomBelow(page)).toBe('auto');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('mh-nav-bar nav')).toBeVisible();
  await expect.poll(() => roomBelow(page)).not.toBe('auto');
  await clean();
  await context.close();
});

test('held sideways nothing lies under the island of the phone', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'the edges of a phone are set through the DevTools protocol');
  const { context, page, clean } = await phone(browser, { viewport: { width: 844, height: 390 }, screen: { width: 844, height: 390 } });
  const client = await context.newCDPSession(page);
  await client.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: { left: 47, right: 47, bottom: 21 } } as never);
  await page.getByRole('button', { name: /in een camper/i }).first().tap();
  await expect(page.locator('mh-rail')).toBeVisible();
  const rail = (await page.locator('mh-rail').getByRole('button', { name: 'Overzicht' }).boundingBox())!;
  const section = (await page.locator('mh-section').first().boundingBox())!;
  expect([rail.x >= 47, section.x + section.width <= 844 - 47]).toEqual([true, true]);
  await page.locator('mh-rail').getByRole('button', { name: 'Thema' }).tap();
  await page.waitForTimeout(800);
  const panel = (await page.locator('mh-theme-panel aside').boundingBox())!;
  expect([panel.x + panel.width <= 844 - 47, panel.y + panel.height <= 390 - 21]).toEqual([true, true]);
  await clean();
  await context.close();
});

// ----- wide on a phone -----

const KINDS = ['appliance', 'car', 'charger', 'climate', 'cooking', 'cover', 'fan', 'flow', 'fridge', 'generic', 'guard', 'humidity', 'light', 'media', 'mower', 'multi', 'sensor', 'switch', 'vacuum', 'widget'];

for (const [width, colorScheme] of [[320, 'light'], [390, 'dark']] as const) {
  test(`a tile of every kind made wide on a phone is wide, and stays inside: ${width} wide, ${colorScheme}`, async ({ browser }) => {
    const { context, page, clean } = await phone(browser, { viewport: { width, height: 800 }, screen: { width, height: 800 }, colorScheme });
    await page.getByRole('button', { name: /voorbeeldhuis/i }).first().tap();
    await expect(page.locator('mh-nav-bar nav')).toBeVisible();
    await page.waitForTimeout(600);
    await addWidgets(page);
    await page.waitForTimeout(400);
    expect(await everyTileWide(page)).toEqual(KINDS);
    await page.waitForTimeout(400);
    expect(await notWide(page)).toEqual([]);
    expect(await inside(page)).toBe(true);
    expect(await textOver(page)).toEqual([]);
    await clean();
    await context.close();
  });
}

test('Meer, "Tegels breder of smaller": a tap makes a tile wide and single again, and switches nothing', async ({ browser }) => {
  const { context, page, clean, example } = await phone(browser);
  await example();
  const lamps = () => page.locator('mh-light-tile .state').allInnerTexts();
  const before = await lamps();
  const lamp = page.locator('mh-light-tile').first();
  const width = async () => Math.round((await lamp.boundingBox())!.width);
  const single = await width();
  await page.locator('mh-nav-bar [aria-haspopup]').tap();
  await page.getByRole('menuitem', { name: 'Tegels breder of smaller' }).tap();
  const bar = page.getByRole('toolbar', { name: 'Tegels breder of smaller' });
  await expect(bar).toBeVisible();
  await lamp.tap();
  await expect.poll(width).toBeGreaterThan(single * 1.8);
  await lamp.tap();
  await expect.poll(width).toBe(single);
  // what cannot change says why
  await page.locator('mh-multi-tile').first().tap();
  await expect(page.locator('mh-snackbar').getByText('Altijd breed: drie waarden passen niet in een smalle tegel.')).toBeVisible();
  expect([await lamps(), await sheet(page, 'mh-device-panel').count(), await page.locator('mh-dimmer').count()]).toEqual([before, 0, 0]);
  await bar.getByRole('button', { name: 'Klaar' }).tap();
  await expect(bar).toHaveCount(0);
  expect(await width()).toBe(single);
  await clean();
  await context.close();
});

test('in "Tegels breder of smaller" the tile with the focus is never under the bar', async ({ browser }) => {
  const { context, page, clean } = await phone(browser, { hasTouch: false, isMobile: false });
  await page.getByRole('button', { name: /voorbeeldhuis/i }).first().click();
  await expect(page.locator('mh-nav-bar nav')).toBeVisible();
  await page.getByRole('button', { name: 'Meer', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Tegels breder of smaller' }).click();
  await expect(page.getByRole('toolbar', { name: 'Tegels breder of smaller' })).toBeVisible();
  const under = () => page.evaluate(() => {
    let element = document.activeElement;
    while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
    const host = (element!.getRootNode() as ShadowRoot).host as HTMLElement | undefined;
    if (!host?.dataset['tileId']) return null;
    const find = (root: ParentNode): Element | null => { for (const e of root.querySelectorAll('*')) { if (e.localName === 'mh-sizing-bar') return e; const inside = e.shadowRoot && find(e.shadowRoot); if (inside) return inside; } return null; };
    const bar = find(document)!.shadowRoot!.querySelector('.bar')!.getBoundingClientRect();
    const box = host.getBoundingClientRect();
    return box.top < bar.bottom - 1 && box.bottom > bar.top ? host.dataset['tileId'] : null;
  });
  const found: string[] = [];
  let tiles = 0;
  for (const key of [...Array<string>(40).fill('Tab'), ...Array<string>(40).fill('Shift+Tab')]) {
    await page.keyboard.press(key);
    const id = await under();
    tiles += await page.evaluate(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return ((e!.getRootNode() as ShadowRoot).host as HTMLElement | undefined)?.dataset['tileId'] ? 1 : 0; });
    if (id) found.push(id);
  }
  expect([tiles > 30, found]).toEqual([true, []]);
  await clean();
  await context.close();
});

test('in "Tegels breder of smaller" the focus stays on a tile made wide, also when the tile after it moves up', async ({ browser }) => {
  const { context, page, clean } = await phone(browser, { hasTouch: false, isMobile: false });
  await page.getByRole('button', { name: /voorbeeldhuis/i }).first().click();
  await expect(page.locator('mh-nav-bar nav')).toBeVisible();
  await page.getByRole('button', { name: 'Meer', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Tegels breder of smaller' }).click();
  await expect(page.getByRole('toolbar', { name: 'Tegels breder of smaller' })).toBeVisible();
  // a single tile on the right of its row, with a single one after it that moves up into the gap
  const id = await page.evaluate(() => {
    const walk = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('*')].flatMap((e) => [...(e.localName === 'mh-section' ? [e] : []), ...(e.shadowRoot ? walk(e.shadowRoot) : [])]);
    for (const section of walk(document)) {
      const tiles = [...section.shadowRoot!.querySelectorAll<HTMLElement & { wide: boolean; spec: { kind: string } }>('.tiles > [data-tile-id]')].filter((tile) => !tile.hidden);
      for (let i = 1; i + 1 < tiles.length; i += 1) {
        const [before, tile, after] = [tiles[i - 1]!, tiles[i]!, tiles[i + 1]!];
        const right = Math.round(before.getBoundingClientRect().top) === Math.round(tile.getBoundingClientRect().top);
        if (right && !before.wide && !tile.wide && !after.wide && !['multi', 'flow'].includes(tile.spec.kind)) {
          tile.scrollIntoView({ block: 'center' });
          tile.focus();
          return tile.dataset['tileId']!;
        }
      }
    }
    return null;
  });
  expect(id).not.toBeNull();
  const focused = () => page.evaluate(() => {
    let element = document.activeElement;
    while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
    const host = (element!.getRootNode() as ShadowRoot).host as HTMLElement | undefined;
    return host?.dataset['tileId'] ? [host.dataset['tileId'], host.hasAttribute('wide')] : null;
  });
  expect(await focused()).toEqual([id, false]);
  await page.keyboard.press('Enter');
  await expect.poll(focused).toEqual([id, true]);
  await page.keyboard.press('Enter');
  await expect.poll(focused).toEqual([id, false]);
  await clean();
  await context.close();
});

// ----- sliders under a finger: scrolling over them changes nothing, holding them does -----

/** Every slider in the window of a device: its place and its value. */
const slidersIn = (page: Page) => page.locator('mh-device-panel').evaluate((panel) => {
  const walk = (root: ParentNode): Element[] => [...root.querySelectorAll('*')].flatMap((e) => [...(e.localName === 'mh-slider' ? [e] : []), ...(e.shadowRoot ? walk(e.shadowRoot) : [])]);
  return walk(panel.shadowRoot!).map((slider) => {
    const control = slider.shadowRoot!.querySelector('[role="slider"]')!;
    const box = control.getBoundingClientRect();
    return { name: control.getAttribute('aria-label'), value: control.getAttribute('aria-valuenow'), x: box.left + box.width / 2, y: box.top + box.height / 2, width: box.width, bottom: box.bottom };
  });
});

test('in the window of a lamp a finger scrolls over every slider; held, a slider goes along with it', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium can be given real touches one by one');
  const { context, page, clean, example } = await phone(browser, { viewport: { width: 390, height: 600 }, screen: { width: 390, height: 600 } });
  await example();
  await page.waitForTimeout(400);
  const touch = await finger(page);
  const lamp = await middle(page.locator('mh-light-tile').filter({ hasText: 'Badkamer' }));
  await touch('touchStart', lamp.x, lamp.y);
  await expect(page.locator('mh-dimmer')).toHaveCount(1);
  await touch('touchEnd');
  await expect(sheet(page, 'mh-device-panel')).toHaveCount(1);
  await page.waitForTimeout(700);
  const values = async () => (await slidersIn(page)).map((s) => [s.name, s.value]);
  const before = await values();
  expect(before.length).toBeGreaterThan(2);
  const body = page.locator('mh-device-panel .body').first();
  const scrolled = () => body.evaluate((e) => e.scrollTop);

  let tried = 0;
  for (let i = 0; i < before.length; i += 1) {
    // up, and a little sideways, as a thumb does
    const place = (await slidersIn(page))[i]!;
    if (place.bottom > 590) continue;
    tried += 1;
    const from = await scrolled();
    const up = from < 60;
    await touch('touchStart', place.x, place.y);
    for (let step = 1; step <= 8; step += 1) { await touch('touchMove', place.x + step, place.y + (up ? -1 : 1) * step * 12); await page.waitForTimeout(16); }
    await touch('touchEnd');
    await page.waitForTimeout(500);
    expect([i, await values()]).toEqual([i, before]);
    expect([i, await scrolled() !== from]).toEqual([i, true]);
  }
  expect(tried).toBeGreaterThan(1);
  // a tap changes nothing either, and says how it works
  const first = (await slidersIn(page)).find((s) => s.y > 120 && s.bottom < 560)!;
  await touch('touchStart', first.x + first.width * 0.3, first.y);
  await touch('touchEnd');
  await expect(page.getByText('Houd een schuif even vast en veeg dan opzij.')).toBeVisible();
  expect(await values()).toEqual(before);

  // held, and swiped sideways: along with the finger, and the window stays where it is
  await page.waitForTimeout(400);
  const [from, start] = [await scrolled(), Number(first.value)];
  const back = start > 50 ? -1 : 1;
  await touch('touchStart', first.x, first.y);
  // a finger never lies perfectly still
  await touch('touchMove', first.x + 2, first.y + 2);
  await page.waitForTimeout(450);
  for (let step = 1; step <= 10; step += 1) { await touch('touchMove', first.x + back * (step * first.width * 0.03 + 8), first.y - step); await page.waitForTimeout(16); }
  await touch('touchEnd');
  await expect.poll(async () => Number((await slidersIn(page)).find((s) => s.name === first.name)!.value)).toBe(start + back * 30);
  expect([await scrolled(), await sheet(page, 'mh-device-panel').count()]).toEqual([from, 1]);
  // held and lifted only: nothing
  await touch('touchStart', first.x, first.y);
  await page.waitForTimeout(700);
  await touch('touchEnd');
  await page.waitForTimeout(300);
  expect([Number((await slidersIn(page)).find((s) => s.name === first.name)!.value), await sheet(page, 'mh-device-panel').count()]).toEqual([start + back * 30, 1]);
  await clean();
  await context.close();
});

test('on a tablet a finger scrolls over the sliders of the lamps too; held, a lamp is dimmed', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium can be given real touches one by one');
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, locale: 'nl-NL' });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: /in een camper/i }).first().tap();
  await expect(page.locator('mh-light-tile')).toHaveCount(8);
  await page.waitForTimeout(600);
  const touch = await finger(page);
  const lamps = () => page.locator('mh-light-tile .state').allInnerTexts();
  const before = await lamps();
  const slider = page.locator('mh-light-tile').nth(0).locator('mh-slider');
  const at = await middle(slider);
  await touch('touchStart', at.x, at.y);
  for (let step = 1; step <= 10; step += 1) { await touch('touchMove', at.x + step * 2, at.y - step * 20); await page.waitForTimeout(16); }
  await touch('touchEnd');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(40);
  await page.waitForTimeout(500);
  expect(await lamps()).toEqual(before);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(500);
  // held for long, as long as a window would need: it dims, and no window comes
  const box = (await slider.boundingBox())!;
  await touch('touchStart', box.x + box.width * 0.5, box.y + box.height / 2);
  await touch('touchMove', box.x + box.width * 0.5 + 3, box.y + box.height / 2);
  await page.waitForTimeout(900);
  const was = Number(/(\d+)/.exec(before[0]!)![1]);
  for (let step = 1; step <= 10; step += 1) { await touch('touchMove', box.x + box.width * (0.5 + step * 0.04) + 9, box.y + box.height / 2 - step); await page.waitForTimeout(16); }
  await touch('touchEnd');
  // from where it was, not to where the finger is
  await expect.poll(async () => Math.abs(Number(/(\d+)/.exec((await lamps())[0]!)![1]) - (was + 40))).toBeLessThanOrEqual(2);
  expect([await page.evaluate(() => window.scrollY), await page.locator('mh-device-panel mh-sheet[open]').count(), (await lamps()).slice(1)]).toEqual([0, 0, before.slice(1)]);
  await context.close();
});
