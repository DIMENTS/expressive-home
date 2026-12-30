import { readFile } from 'node:fs/promises';
import { expect, test, type Browser, type BrowserContextOptions, type Locator, type Page } from '@playwright/test';
import { openWithCss } from './box-tools';
import { addTexts, IN_CAMPER, IN_HOUSE, sticksOut, textsOutside } from './fits';
import { tipSeen } from './touch';

// Texts with values between braces, in the example hub: written in their windows with the mouse and with the keys, and
// standing on the dashboard, on the rest screen and on a phone.

const HOUSE = /voorbeeldhuis/i;
const CAMPER = /in een camper/i;
const AT = (time: string): Date => new Date(`2026-11-24T${time}:00+01:00`);

/** The example hub in a window; collects what must never happen: a mistake, a request to elsewhere, something the policy stops. */
async function open(browser: Browser, { which = HOUSE, time = '17:55', hash = '', ...options }: BrowserContextOptions & { which?: RegExp; time?: string; hash?: string } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'nl-NL', timezoneId: 'Europe/Amsterdam', ...options });
  await tipSeen(context);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') problems.push(`console: ${message.text()}`); });
  page.on('pageerror', (error) => problems.push(`error: ${error.message}`));
  page.on('request', (request) => { if (!/^(http:\/\/localhost:|data:|blob:)/.test(request.url())) problems.push(`outside: ${request.url()}`); });
  await page.addInitScript(() => {
    (window as unknown as { violations: string[] }).violations = [];
    document.addEventListener('securitypolicyviolation', (event) => (window as unknown as { violations: string[] }).violations.push(`${event.violatedDirective} ${event.blockedURI}`));
  });
  await page.clock.install({ time: AT(time) });
  await page.goto(`/${hash}`);
  await page.getByRole('button', { name: which }).first().click();
  await expect(page.locator('mh-dashboard mh-section')).not.toHaveCount(0);
  const clean = async () => {
    expect(problems).toEqual([]);
    expect(await page.evaluate(() => (window as unknown as { violations: string[] }).violations)).toEqual([]);
  };
  return { context, page, clean };
}

const greetingWindow = (page: Page) => page.locator('mh-greeting-dialog');
const bar = (page: Page) => page.getByRole('toolbar', { name: 'Bewerken' });
const heading = (page: Page) => page.locator('mh-dashboard mh-header h1');
const area = (window: Locator, name = 'Tekst') => window.getByRole('textbox', { name, exact: true });

async function openGreeting(page: Page): Promise<Locator> {
  const edit = page.getByRole('navigation', { name: 'Navigatie' }).getByRole('button', { name: 'Bewerken' });
  if (await edit.getAttribute('aria-pressed') !== 'true') await edit.click();
  await bar(page).getByRole('button', { name: 'Menu van Overzicht' }).click();
  await bar(page).getByRole('menuitem', { name: 'Begroeting…' }).click();
  await expect(page.getByRole('dialog', { name: 'Begroeting' })).toBeVisible();
  return greetingWindow(page);
}

/** What has the focus, however deep it is, as a screen reader would call it. */
const focused = (page: Page) => page.evaluate(() => {
  let element = document.activeElement;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  const words = (node: Node | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (!element) return '';
  const label = (element.getRootNode() as ShadowRoot).querySelector(`label[for="${element.id || '-'}"]`);
  return element.getAttribute('aria-label') ?? (words(label) || words(element) || words((element.getRootNode() as ShadowRoot).host));
});

async function tabTo(page: Page, name: string | RegExp, key: 'Tab' | 'Shift+Tab' = 'Tab'): Promise<void> {
  for (let step = 0; step < 80; step += 1) {
    const now = await focused(page);
    if (typeof name === 'string' ? now === name : name.test(now)) return;
    await page.keyboard.press(key);
  }
  expect(await focused(page), 'the focus got there').toMatch(name);
}

/** Goes down in the list that is open to the choice that begins so, and takes it. */
async function take(page: Page, window: Locator, begin: string): Promise<void> {
  const chosen = window.getByRole('option', { selected: true });
  await expect(chosen).toHaveCount(1);
  for (let step = 0; step < 40 && !(await chosen.innerText()).trim().startsWith(begin); step += 1) await page.keyboard.press('ArrowDown');
  await expect(chosen).toContainText(begin);
  await page.keyboard.press('Enter');
}

/** Where a piece of the text stands on the screen, as the colours behind it say. */
const spotOf = (window: Locator, text: string, end: boolean) => window.locator('mh-value-text-field .layer').first().evaluate((layer, [piece, atEnd]) => {
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  const all = nodes.map((node) => node.data).join('');
  let at = all.indexOf(piece as string) + (atEnd ? (piece as string).length : 0);
  for (const node of nodes) {
    if (at > node.data.length) { at -= node.data.length; continue; }
    const range = document.createRange();
    range.setStart(node, Math.max(0, at - 1));
    range.setEnd(node, Math.max(1, at));
    const rect = range.getBoundingClientRect();
    return { x: at === 0 ? rect.left : rect.right, y: rect.top + rect.height / 2 };
  }
  throw new Error('not in the text');
}, [text, end] as const);

const GREETING = '{greeting}. Buiten {buiten:number}°, accu {accu}';

test('a greeting is made with the mouse, with only its words and names typed; it follows the clock and is undone in one step', async ({ browser }) => {
  const { context, page, clean } = await open(browser);
  await expect(heading(page)).toHaveText('Goedemiddag');
  const window = await openGreeting(page);
  const text = area(window);
  const device = async (name: string, called: string) => {
    await window.getByRole('button', { name: 'Apparaat toevoegen' }).click();
    await expect(page.getByRole('dialog', { name: 'Kies een apparaat' })).toBeVisible();
    await window.getByRole('button', { name: new RegExp(`^${name}`) }).click();
    await window.locator('[data-main]').getByRole('button', { name: 'Kiezen' }).click();
    // it takes the name of the device; another one fits better in this text
    await window.getByRole('button', { name: `${name.toLowerCase()} wijzigen` }).click();
    await window.getByRole('textbox', { name: 'Naam in de tekst' }).click({ clickCount: 3 });
    await page.keyboard.type(called);
    await window.getByRole('button', { name: 'Terug' }).click();
    await expect(text).toHaveValue(new RegExp(`\\{${called}\\}$`));
  };
  await window.getByRole('button', { name: '{greeting} invoegen' }).click();
  await page.keyboard.type('. Buiten ');
  await device('Buitensensor', 'buiten');
  // only its number: the caret goes between the braces, where the letters are
  const { x, y } = await spotOf(window, '{buiten', true);
  await page.mouse.click(x, y);
  await window.getByRole('button', { name: /^Aanvullen/ }).click();
  await window.getByRole('option', { name: /^:number\}/ }).click();
  await page.keyboard.type('°, accu ');
  await device('Thuisaccu', 'accu');
  await expect(text).toHaveValue(GREETING);
  // what it says now, at eight, and without the first of its devices
  await expect(window.locator('.preview p')).toHaveText(['Goedemiddag. Buiten 11,4°, accu 76%', 'Om 8 uur: Goedemorgen. Buiten 11,4°, accu 76%', 'Buitensensor onbereikbaar: Goedemiddag. Buiten –°, accu 76%']);
  await window.getByRole('button', { name: 'Bewaren' }).click();
  await expect(page.getByRole('dialog', { name: 'Begroeting' })).toBeHidden();
  await expect(heading(page)).toHaveText('Goedemiddag. Buiten 11,4°, accu 76%');

  // the time goes on, and a value changes
  const date = page.locator('mh-dashboard mh-header p');
  const minute = Number((await date.innerText()).slice(-2));
  await page.clock.fastForward(60_000);
  await expect(date).toHaveText(new RegExp(` · 17:${String(minute + 1).padStart(2, '0')}$`));
  await page.clock.fastForward(5 * 60_000);
  await expect(heading(page)).toHaveText('Goedenavond. Buiten 11,4°, accu 76%');
  await page.evaluate(() => (document.querySelector('mh-app') as unknown as { store: { apply(event: unknown): void } }).store.apply({ type: 'capability', deviceId: 'garden-outside', capabilityId: 'measure_temperature', value: -3.25, at: null }));
  await expect(heading(page)).toHaveText(/^Goedenavond\. Buiten [-−]3,3°, accu 76%$/);
  await bar(page).getByRole('button', { name: 'Ongedaan maken' }).click();
  await expect(heading(page)).toHaveText('Goedenavond');
  await clean();
  await context.close();
});

test('a greeting is made with only the keys', async ({ browser }) => {
  const { context, page, clean } = await open(browser, { time: '19:08' });
  await tabTo(page, 'Bewerken', 'Shift+Tab');
  await page.keyboard.press('Enter');
  await tabTo(page, 'Menu van Overzicht');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => focused(page)).toBe('Begroeting…');
  await page.keyboard.press('Enter');
  const window = greetingWindow(page);
  await expect.poll(() => focused(page)).toBe('Tekst');
  /** The device by itself: the first thing to choose in what its row unfolds. */
  const pick = async (typed: string, name: string) => {
    await expect.poll(() => focused(page)).toBe('Zoek een apparaat');
    await page.keyboard.type(typed);
    await tabTo(page, new RegExp(`^${name}`));
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
  };
  await page.keyboard.type('{');
  await take(page, window, 'greeting}');
  // a name that is typed can get its device afterwards
  await page.keyboard.type('. Buiten {buiten:number}°, accu {');
  await take(page, window, 'Apparaat kiezen…');
  await pick('accu', 'Thuisaccu');
  await expect.poll(() => focused(page)).toBe('Tekst');
  await expect(area(window)).toHaveValue('{greeting}. Buiten {buiten:number}°, accu {thuisaccu}');
  await tabTo(page, /^Kiezen · buiten$/);
  await page.keyboard.press('Enter');
  await pick('buitens', 'Buitensensor');
  await tabTo(page, 'thuisaccu wijzigen');
  await page.keyboard.press('Enter');
  await expect.poll(() => focused(page)).toBe('Naam in de tekst');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('accu');
  await page.keyboard.press('Enter');
  await expect(area(window)).toHaveValue(GREETING);
  await tabTo(page, 'Bewaren');
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Goedenavond. Buiten 11,4°, accu 76%');
  await expect.poll(() => focused(page)).toBe('Menu van Overzicht');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Goedenavond');
  await clean();
  await context.close();
});

// ----- the letters and the colours behind them -----

/** As a browser does that makes the text larger: every size of text twice, the rest as it is. */
const twice = (page: Page) => page.evaluate(() => {
  const { style } = document.documentElement;
  for (const name of Array.from(style)) {
    if (!/^--(?:type-.*-size|density-(?:greeting|hero|hero-title|section-title)-size|tile-value-small)$/.test(name)) continue;
    const size = /^([0-9.]+)px$/.exec(style.getPropertyValue(name).trim());
    if (size) style.setProperty(name, `${Number(size[1]) * 2}px`);
  }
});

/**
 * How the colours lie against the letters of a field: what is not the same for both, and the letters that the browser itself
 * finds in the field somewhere else than where the colours have them. A text area gives away no place of a single letter, so
 * all that places one is compared: with the same width, the same letters and the same breaks they end at the same height.
 */
const apart = (field: Locator) => field.evaluate((host) => {
  const root = host.shadowRoot!;
  const text = root.querySelector('textarea')!;
  const layer = root.querySelector<HTMLElement>('.layer')!;
  const found: string[] = [];
  const [mine, other] = [getComputedStyle(text), getComputedStyle(layer)];
  for (const name of ['font-family', 'font-size', 'font-weight', 'font-style', 'font-stretch', 'font-kerning', 'font-variant-ligatures', 'font-feature-settings', 'font-variation-settings', 'font-optical-sizing', 'line-height', 'letter-spacing', 'word-spacing',
    'text-indent', 'text-transform', 'text-align', 'direction', 'tab-size', 'white-space', 'overflow-wrap', 'word-break', 'line-break', 'hyphens', 'box-sizing',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width']) {
    if (mine.getPropertyValue(name) !== other.getPropertyValue(name)) found.push(`${name}: ${mine.getPropertyValue(name)}, ${other.getPropertyValue(name)}`);
  }
  const [box, behind] = [text.getBoundingClientRect(), layer.getBoundingClientRect()];
  for (const side of ['left', 'top', 'width', 'height'] as const) if (Math.abs(box[side] - behind[side]) > 0.05) found.push(`${side}: ${box[side]}, ${behind[side]}`);
  if (text.clientWidth !== layer.clientWidth) found.push(`room: ${text.clientWidth}, ${layer.clientWidth}`);
  if (text.scrollHeight !== layer.scrollHeight) found.push(`breaks: ${text.scrollHeight}, ${layer.scrollHeight}`);
  if (text.scrollHeight > text.clientHeight || text.scrollTop !== 0) found.push(`cut off: ${text.scrollHeight} in ${text.clientHeight}`);
  const lines = Math.round((text.clientHeight - parseFloat(mine.paddingTop) - parseFloat(mine.paddingBottom)) / parseFloat(mine.lineHeight));

  // not every browser can be asked
  const ask = document as unknown as { caretPositionFromPoint?: (x: number, y: number, options: { shadowRoots: ShadowRoot[] }) => { offsetNode: Node; offset: number } | null };
  const roots: ShadowRoot[] = [];
  for (let up: Node = text; up.getRootNode() instanceof ShadowRoot; up = roots.at(-1)!.host) roots.push(up.getRootNode() as ShadowRoot);
  let asked = 0;
  let at = 0;
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  while (ask.caretPositionFromPoint && walker.nextNode()) {
    const node = walker.currentNode as Text;
    for (let i = 0; i < node.data.length; i += 1, at += 1) {
      const range = document.createRange();
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const rects = range.getClientRects();
      const letter = rects[rects.length - 1];
      if (!letter || letter.width < 3 || letter.top < 0 || letter.bottom > window.innerHeight) continue;
      const caret = ask.caretPositionFromPoint(letter.left + 1, letter.top + letter.height / 2, { shadowRoots: roots });
      if (caret?.offsetNode !== text) continue;
      asked += 1;
      if (caret.offset !== at) found.push(`letter ${at} "${node.data[i]}": ${caret.offset}`);
    }
  }
  return { found, lines, asked };
});

const ACCENTS = 'Eén café à la crème: ’s avonds één coöperatie, ÅÉÎÕÜ, ñandú, çà, œuf, Łódź, Žižek, ﬁ fi ffl AVATAR To Ty “Wė” – ĳ IJ';
const FIVE = '{greeting}. Het is {day} en het is {time}. Buiten {buiten:number} graden, de accu {accu}, en straks {if hour < 12}wordt het nog warmer dan nu{else}koelt het weer af{end}. Over {net:number} meer, met {date} aan het eind, daarna nog wat woorden {buiten:upper}, en tot slot een stuk dat over de rand van de vierde regel heen gaat.';
const TEXTS: [what: string, text: string, lines: number][] = [
  ['one line', GREETING, 1],
  ['five lines', FIVE, 5],
  ['a word longer than the line', `Buiten {buiten} ${'aanhoudend'.repeat(30)}{accu}${'M'.repeat(120)}`, 3],
  ['a value longer than the line', `{greeting:upper} {${'buitensensor_'.repeat(16)}:number}. {time}`, 2],
  ['accents', `${ACCENTS}. {greeting} ${ACCENTS}`, 2],
  ['spaces', `Een    {time}${' '.repeat(120)}{date}   `, 1],
  ['braces typed twice, and one that is open', '{{niet}} {time} }} {greeting} {bui', 1],
  ['nothing', '', 1],
];
const NOTES: typeof TEXTS = [
  ['an empty last line', 'Melk\nbrood\n', 3],
  ['empty lines and values', '\n{time}\n\nBuiten {buiten}, en {if on}aan{else}uit{end}\n   {date}\n\n', 7],
];

/** Until the window a field is in has come to rest: while it still moves nothing can be asked about a place in it. */
const atRest = (field: Locator) => field.evaluate(async (host) => {
  for (let up: Node | null = host; up; up = (up instanceof Element ? up.assignedSlot : null) ?? up.parentNode ?? (up instanceof ShadowRoot ? up.host : null)) {
    if (up instanceof Element) await Promise.all(up.getAnimations().filter((one) => one instanceof CSSTransition).map((one) => one.finished.catch(() => undefined)));
  }
});

for (const width of [1280, 820]) {
  test(`the colours of the values lie on their letters, also when the text is twice as large: ${width} wide`, async ({ browser, browserName }) => {
    const { context, page, clean } = await open(browser, { viewport: { width, height: 1400 } });
    const same = async (field: Locator, texts: typeof TEXTS, size: string) => {
      const seen: number[] = [];
      await atRest(field);
      for (const [what, text, lines] of texts) {
        await field.getByRole('textbox').fill(text);
        const is = await apart(field);
        expect([size, what, is.found]).toEqual([size, what, []]);
        expect([what, is.lines >= lines, is.asked >= text.length / 2 || browserName !== 'chromium']).toEqual([what, true, true]);
        seen.push(is.lines);
      }
      return seen;
    };
    const greeting = (await openGreeting(page)).locator('mh-value-text-field');
    const usual = await same(greeting, TEXTS, 'as usual');
    // a note has more than one line of its own, and room for the next
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Begroeting' })).toBeHidden();
    await page.evaluate(() => (document.querySelector('mh-app') as unknown as { controller: { edit(change: unknown): void } }).controller.edit({ type: 'add-section', dashboardId: 'overview', index: 0, section: {
      id: 'own:note', kind: 'own', column: 'left', name: 'Briefje', icon: null, hero: null, tiles: [{ id: 'w-note', spec: { kind: 'widget', id: 'w-note', size: 'single', widget: 'note', settings: { title: 'Boodschappen', text: 'Melk' } }, size: 'single', label: null, icon: null, source: 'device' }],
    } }));
    await page.getByRole('button', { name: 'Boodschappen, menu openen' }).click();
    await page.getByRole('menuitem', { name: 'Tegel instellen…' }).click();
    const note = page.locator('mh-widget-panel mh-value-text-field');
    await same(note, [...TEXTS, ...NOTES], 'a note');
    await page.keyboard.press('Escape');
    await expect(page.locator('mh-widget-panel mh-sheet[open]')).toHaveCount(0);

    await twice(page);
    await openGreeting(page);
    const large = await same(greeting, TEXTS, 'twice as large');
    expect(large[1]).toBeGreaterThan(usual[1]!);
    // it is seen when they are not on each other
    await greeting.getByRole('textbox').fill(GREETING);
    await greeting.evaluate((host) => { const sheet = new CSSStyleSheet(); sheet.replaceSync('.layer { letter-spacing: .1px; }'); host.shadowRoot!.adoptedStyleSheets.push(sheet); });
    const moved = (await apart(greeting)).found;
    expect(moved).toContain('letter-spacing: normal, 0.1px');
    if (browserName === 'chromium') expect(moved.join()).toContain('letter 40');
    await clean();
    await context.close();
  });
}

/** The list that is open: whether all of it is in sight in the window it is in, which need not scroll to the side for it, and so is the choice in it. */
const listOf = (field: Locator) => field.evaluate((host) => {
  const root = host.shadowRoot!;
  const list = root.querySelector('.list')?.getBoundingClientRect();
  if (!list) return null;
  const within = (one: DOMRect, other: DOMRect): boolean => one.left >= other.left - 0.5 && one.right <= other.right + 0.5 && one.top >= other.top - 0.5 && one.bottom <= other.bottom + 0.5;
  // what cuts off: the box of the window, or the part of the panel that scrolls
  let around: Element | null = host;
  while (around && !/auto|scroll/.test(getComputedStyle(around).overflowY)) around = around.assignedSlot ?? around.parentElement ?? ((around.getRootNode() as ShadowRoot).host ?? null);
  const edge = around!.getBoundingClientRect();
  // without its scroll bar
  const room = new DOMRect(edge.left + around!.clientLeft, edge.top + around!.clientTop, around!.clientWidth, around!.clientHeight);
  const screen = new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  return {
    seen: within(list, room) && within(list, screen), still: around!.scrollWidth <= around!.clientWidth,
    chosen: within(root.querySelector('[aria-selected="true"]')!.getBoundingClientRect(), root.querySelector('.rows')!.getBoundingClientRect()),
  };
});

test('the list of what can be filled in is seen whole in its window, wherever the caret is and however low the window; Escape closes only the list', async ({ browser }) => {
  const { context, page, clean } = await open(browser);
  const window = await openGreeting(page);
  const field = window.locator('mh-value-text-field');
  const text = area(window);
  const good = { seen: true, still: true, chosen: true };
  for (const [width, height] of [[1280, 900], [820, 1180], [1024, 560]] as const) {
    await page.setViewportSize({ width, height });
    await text.fill(FIVE);
    for (const at of [0, 60, 95, 200, FIVE.length]) {
      await text.evaluate((element: HTMLTextAreaElement, caret) => { element.focus(); element.setSelectionRange(caret, caret); }, at);
      await page.keyboard.press('Alt+ArrowDown');
      await expect.poll(() => listOf(field), { message: `${width} by ${height}, at ${at}` }).toMatchObject(good);
      // the last of all of them, and back to the first
      await page.keyboard.press('ArrowUp');
      await expect(window.getByRole('option', { selected: true })).toHaveText(/\S/);
      expect(await listOf(field)).toMatchObject(good);
      await page.keyboard.press('Escape');
      await expect(window.getByRole('listbox')).toHaveCount(0);
      await expect(page.getByRole('dialog', { name: 'Begroeting' })).toBeVisible();
    }
  }
  // the second one is for the window
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Begroeting' })).toBeHidden();
  await clean();
  await context.close();
});

// ----- where the texts stand -----

type Hub = HTMLElement & { controller: { edit(change: unknown): void }; store: { apply(event: unknown): void; getDevices(): { id: string; name: string }[] }; wall: { restNow(): void } };
const says = (page: Page, deviceId: string, capabilityId: string, value: unknown) => page.evaluate((event) => {
  document.querySelector<Hub>('mh-app')!.store.apply({ type: 'capability', at: null, ...event });
}, { deviceId, capabilityId, value });

/** A section by its title as it stands there. */
const sectionOf = (page: Page, title: string | RegExp) => page.locator('mh-dashboard mh-section').filter({ has: page.locator('h2 .title', { hasText: title }) });
const hero = (page: Page) => page.locator('mh-dashboard mh-hero');
const note = (page: Page) => page.locator('mh-dashboard mh-widget-tile');
/** How many lamps of a section are on, and how many there are, by its tiles. */
const lampsIn = (section: Locator) => section.evaluate((host) => {
  const tiles = [...host.shadowRoot!.querySelectorAll('mh-light-tile, mh-switch-tile')];
  return [tiles.filter((tile) => tile.getAttribute('state') === 'on').length, tiles.length] as const;
});

/** The time on the page's own clock, as a text says it. */
const clock = (page: Page) => page.evaluate(() => new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }));

/** That a text says so many degrees, and the minute it is now: not one that has passed. */
async function saysNow(page: Page, title: Locator, degrees: string): Promise<void> {
  await expect(async () => { await expect(title).toHaveText(`${degrees} graden om ${await clock(page)}`, { timeout: 500 }); }).toPass({ timeout: 10_000 });
}

test('a section, a hero and a note say what is written in their windows, go along with it, and so does the hero of the rest screen', async ({ browser }) => {
  test.setTimeout(120_000);
  const { context, page, clean } = await open(browser);
  await page.getByRole('navigation', { name: 'Navigatie' }).getByRole('button', { name: 'Bewerken' }).click();
  await expect(sectionOf(page, 'Verlichting').locator('.count')).toBeVisible();

  // the title of a section, which counts itself, so that the counter can go
  await page.getByRole('button', { name: 'Menu van Verlichting' }).click();
  await page.getByRole('menuitem', { name: 'Naam en icoon…' }).click();
  const naming = page.locator('mh-name-icon-dialog:not(.board)');
  await area(naming, 'Naam').fill('Licht: {on} van {count} aan');
  await expect(naming.getByRole('switch', { name: 'Tellertje tonen' })).toHaveAttribute('aria-checked', 'false');
  await naming.getByRole('button', { name: 'Bewaren' }).click();
  const lamps = sectionOf(page, /^Licht:/);
  const [on, all] = await lampsIn(lamps);
  expect([on > 0, all > on]).toEqual([true, true]);
  await expect(lamps.locator('h2 .title')).toHaveText(`Licht: ${on} van ${all} aan`);
  await expect(lamps.locator('.count')).toHaveCount(0);

  // the name and the line of a hero of one's own
  await page.getByRole('button', { name: /, blikvanger instellen$/ }).click();
  const panel = page.locator('mh-hero-panel');
  await panel.getByRole('radio', { name: 'Zelf kiezen' }).click();
  await panel.getByRole('button', { name: 'Wijzigen' }).first().click();
  await panel.getByRole('button', { name: /^Buitensensor/ }).click();
  await panel.locator('[data-value="measure_temperature"]').getByRole('button', { name: 'Kiezen' }).click();
  await area(panel, 'Naam van de blikvanger').fill('{value:number} graden om {time}');
  if (await area(panel, 'Tekst van de regel').count() === 0) {
    await panel.getByRole('button', { name: 'Regel toevoegen' }).click();
    await panel.getByRole('button', { name: /^Thuisaccu/ }).click();
    await panel.locator('[data-value="measure_battery"]').getByRole('button', { name: 'Kiezen' }).click();
  }
  await area(panel, 'Tekst van de regel').fill('{if net > 0}Zon over: {net}{else}{line}{end}');
  await page.keyboard.press('Escape');
  await expect(page.locator('mh-hero-panel mh-sheet[open]')).toHaveCount(0);
  await saysNow(page, hero(page).locator('h2 .title'), '11,4');
  await expect(hero(page).locator('.line')).toHaveText(/^Zon over: \+\d,\d kW$/);

  // a note, with a device
  await page.getByRole('button', { name: 'Tegel toevoegen' }).first().click();
  await page.locator('mh-add-panel').getByRole('radio', { name: 'Widgets' }).click();
  await page.locator('mh-add-panel').getByRole('button', { name: 'Notitie toevoegen' }).click();
  const writing = page.locator('mh-widget-panel');
  await writing.getByLabel('Titel').fill('Briefje');
  await area(writing).fill('Was buiten?\nHet is ');
  await page.keyboard.type('{');
  await writing.getByRole('option', { name: 'Apparaat kiezen…' }).click();
  await writing.getByRole('button', { name: /^Buitensensor/ }).click();
  await writing.locator('[data-main]').getByRole('button', { name: 'Kiezen' }).click();
  await expect(area(writing)).toHaveValue('Was buiten?\nHet is {buitensensor}');
  await page.keyboard.type('.');
  await expect(note(page).locator('.text')).toHaveText('Was buiten?\nHet is 11,4 °C.', { useInnerText: true });
  for (const one of [writing, page.locator('mh-add-panel')]) {
    if (await one.locator('mh-sheet[open]').count() > 0) await page.keyboard.press('Escape');
    await expect(one.locator('mh-sheet[open]')).toHaveCount(0);
  }
  await bar(page).getByRole('button', { name: 'Klaar' }).click();

  // all of them go along with what they tell
  await says(page, 'garden-outside', 'measure_temperature', 3);
  await says(page, 'hall-lamp', 'onoff', true);
  const before = await clock(page);
  await page.clock.fastForward(60_000);
  expect(await clock(page)).not.toBe(before);
  await saysNow(page, hero(page).locator('h2 .title'), '3');
  await expect(note(page).locator('.text')).toContainText('Het is 3 °C.');
  await expect(lamps.locator('h2 .title')).toHaveText(`Licht: ${on + 1} van ${all} aan`);

  // on the rest screen of a wall tablet
  await page.getByRole('button', { name: 'Instellingen', exact: true }).click();
  const settings = page.locator('mh-settings-panel');
  await settings.getByRole('button', { name: 'Instellen', exact: true }).click();
  await page.locator('mh-wall-panel').getByRole('switch', { name: 'Rustbeeld tonen' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Wandtablet' })).toBeHidden();
  await page.evaluate(() => document.querySelector<Hub>('mh-app')!.wall.restNow());
  const rest = page.locator('mh-rest-screen');
  await saysNow(page, rest.locator('.hero .title'), '3');
  await expect(rest.locator('.hero .line')).toHaveText(/^Zon over: \+\d,\d kW$/);
  // no sun: the line of before; the panels tell what they make every two seconds, so until it is seen
  await expect(async () => {
    await says(page, 'garage-solar', 'measure_power', 0);
    await expect(rest.locator('.hero .line')).toHaveText('76%', { timeout: 500 });
  }).toPass();
  await page.mouse.click(640, 450);
  await expect(rest).toBeHidden();
  await clean();
  await context.close();
});

const PLAIN = { greeting: 'Goedenavond', titles: ['Briefje', 'Verlichting'], hero: 'De accu', note: 'Melk en brood' };
const FILLED = {
  greeting: /^Goedenavond\. Het is 19:\d\d op dinsdag 24 november, buiten 11,4°, de accu staat op 76%, en het licht mag aan in huis$/,
  titles: [/^Buiten 11,4 °C, en het licht mag aan om 19:\d\d$/, /^Licht: \d van 11 aan$/], hero: /^De accu van het hele huis om 19:\d\d: 76%$/, note: /^Buiten is het 11,4 °C, dinsdag 24 november om 19:\d\d\.\nDe accu is op 76% en over is [+−-][\d,]+ k?W$/,
};
async function standsThere(page: Page, what: typeof PLAIN | typeof FILLED): Promise<void> {
  await expect(heading(page)).toHaveText(what.greeting);
  for (const title of what.titles) await expect(sectionOf(page, title)).toHaveCount(1);
  await expect(hero(page).locator('h2 .title')).toHaveText(what.hero);
  await expect(note(page).locator('.text')).toHaveText(what.note, { useInnerText: true });
}

test('a layout file takes the texts along; opened with #veilig the usual ones stand there', async ({ browser }) => {
  const { context, page, clean } = await open(browser, { time: '19:08' });
  await addTexts(page, IN_HOUSE);
  await standsThere(page, FILLED);
  const settings = (on: Page) => on.locator('mh-settings-panel');
  const ask = (on: Page) => on.locator('mh-dialog.confirm');
  await page.getByRole('button', { name: 'Instellingen', exact: true }).click();
  const download = page.waitForEvent('download');
  await settings(page).getByRole('button', { name: 'Bewaren' }).click();
  const buffer = await readFile(await (await download).path());
  await settings(page).getByRole('button', { name: 'Terugzetten' }).click();
  await ask(page).getByRole('button', { name: 'Terugzetten' }).click();
  // the overview is as it was, but for its greeting, which has nothing to do with how it is arranged
  await expect(note(page)).toHaveCount(0);
  await expect(sectionOf(page, 'Verlichting').locator('.count')).toBeVisible();
  await expect(heading(page)).toHaveText(FILLED.greeting);
  await page.evaluate(() => document.querySelector<Hub>('mh-app')!.controller.edit({ type: 'set-greeting', dashboardId: 'overview', greeting: null }));
  await expect(heading(page)).toHaveText('Goedenavond');
  const load = async (on: Page) => {
    const chooser = on.waitForEvent('filechooser');
    await settings(on).getByRole('button', { name: 'Inladen' }).click();
    await (await chooser).setFiles({ name: 'mijn-indeling.json', mimeType: 'application/json', buffer });
    await ask(on).getByRole('button', { name: 'Inladen' }).click();
  };
  await load(page);
  await standsThere(page, FILLED);
  await clean();
  await context.close();

  const safe = await open(browser, { time: '19:08', hash: '#veilig' });
  await safe.page.getByRole('button', { name: 'Instellingen', exact: true }).click();
  await load(safe.page);
  await standsThere(safe.page, PLAIN);
  await safe.clean();
  await safe.context.close();
});

for (const width of [320, 360, 390]) {
  test(`on a phone a greeting has two lines at most and is there to be heard whole; no text is outside its place: ${width} wide`, async ({ browser }) => {
    for (const [which, names] of [[HOUSE, IN_HOUSE], [CAMPER, IN_CAMPER]] as const) {
      const { context, page, clean } = await open(browser, { which, time: '19:08', viewport: { width, height: 800 }, screen: { width, height: 800 }, hasTouch: true, isMobile: true });
      await addTexts(page, names);
      if (which === HOUSE) await standsThere(page, FILLED);
      await expect(heading(page)).toHaveText(/^Goedenavond\. Het is 19:\d\d op dinsdag 24 november, .* en het licht mag aan in huis$/);
      for (const size of ['as usual', 'twice as large']) {
        if (size !== 'as usual') await twice(page);
        // as many lines as are seen, and as many as there would be
        const lines = () => heading(page).evaluate((h1) => {
          const { lineHeight, paddingTop } = getComputedStyle(h1);
          return [h1.clientHeight, h1.scrollHeight].map((height) => Math.round(((height - parseFloat(paddingTop)) / parseFloat(lineHeight)) * 10) / 10);
        });
        const [seen, all] = await lines();
        expect([size, seen, all! > 2]).toEqual([size, 2, true]);
        const { found, texts } = await textsOutside(page);
        expect([size, found, texts > 6, await sticksOut(page)]).toEqual([size, [], true, []]);
      }
      await clean();
      await context.close();
    }
  });
}

/** What an app can give as the value of a device: far more than fits anywhere. */
const ENDLESS = 'Een bericht van een app dat maar doorgaat, zonder einde. '.repeat(14).trim();
/** Puts one value in the title of a section, that of a collapsed one, and the name and the line of the hero. */
const addValue = (page: Page) => page.evaluate(() => {
  const { controller } = document.querySelector<Hub>('mh-app')!;
  const [dashboardId, text] = ['overview', { text: '{radio}', slots: { radio: { deviceId: 'living-speaker', capabilityId: 'speaker_track' } } }];
  controller.edit({ type: 'add-section', dashboardId, index: 0, section: { id: 'own:row', kind: 'own', column: 'left', name: 'Ingeklapt', icon: null, hero: null, folded: true, title: text, tiles: [] } });
  controller.edit({ type: 'set-section', dashboardId, sectionId: 'type:lights', name: null, icon: null, title: text });
  controller.edit({ type: 'set-hero', dashboardId, hero: { main: { deviceId: 'garage-battery', capabilityId: 'measure_battery' }, line: null, stats: [], name: 'De accu', nameText: text, lineText: text } });
});
/** How many lines stand there of each of those texts, in the plain drawing and in that of own CSS; and whether all of it is there to be heard. */
const linesOf = (page: Page, value: string) => page.evaluate((whole) => {
  const dashboard = document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard')!.shadowRoot!;
  const lines = (selector: string): string[] => [...dashboard.querySelectorAll('mh-section, mh-hero')].flatMap((host) => [...host.shadowRoot!.querySelectorAll(selector)]).filter((element) => element.textContent === whole)
    .map((element) => (element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight)).toFixed(1));
  return { titles: lines('.title'), line: lines('.line') };
}, value);

for (const [width, height] of [[1280, 800], [1024, 600], [360, 740]] as const) {
  test(`a value without end leaves room for the rest in a title and a hero: ${width} wide`, async ({ browser }) => {
    const { context, page, clean } = await open(browser, { viewport: { width, height } });
    const lamps = page.locator('mh-dashboard mh-section', { has: page.locator('mh-light-tile') }).first();
    const heads = () => lamps.locator('section > .head').evaluate((head) => [head, head.querySelector('h2')!].map((element) => { const { left, width, height } = element.getBoundingClientRect(); return [left, width, height]; }));
    const plain = await heads();
    await addValue(page);
    // a short one takes the room the plain name did
    await says(page, 'living-speaker', 'speaker_track', 'Verlichting');
    await expect(hero(page).locator('.line')).toHaveText('Verlichting');
    expect(await linesOf(page, 'Verlichting')).toEqual({ titles: ['1.0', '1.0', '1.0'], line: ['1.0'] });
    expect(await heads()).toEqual(plain);
    await says(page, 'living-speaker', 'speaker_track', ENDLESS);
    await expect(hero(page).locator('.line')).toHaveText(ENDLESS);
    expect(await linesOf(page, ENDLESS)).toEqual({ titles: ['2.0', '2.0', '2.0'], line: ['3.0'] });
    // the labels stand under the greeting on a phone only, and beside it here
    expect((await textsOutside(page)).found.filter((what) => what !== 'the labels' || width < 600)).toEqual([]);
    await clean();
    await context.close();
  });
}

test('a value without end leaves as much room where own CSS draws the titles and the hero, and a plain name is never cut off', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 600 });
  const problems = await openWithCss(page, '::part(section-title), ::part(hero-title) { opacity: .9; } ::part(hero-backdrop) { background: #ffe08a; }');
  await expect(page.locator('mh-dashboard mh-section .outer > .title').first()).toBeAttached();
  await addValue(page);
  await says(page, 'living-speaker', 'speaker_track', ENDLESS);
  await expect(hero(page).locator('.outer > .line')).toHaveText(ENDLESS);
  // the row is plain, and of the two others there is the unseen copy too, which gives them their size
  expect(await linesOf(page, ENDLESS)).toEqual({ titles: ['2.0', '2.0', '2.0', '2.0', '2.0'], line: ['3.0', '3.0'] });
  // a name without values keeps all its lines, as it always had
  await page.evaluate(() => document.querySelector<Hub>('mh-app')!.controller.edit({ type: 'set-section', dashboardId: 'overview', sectionId: 'type:lights', name: 'Verlichting', icon: null, title: null }));
  const named = sectionOf(page, 'Verlichting').locator('.title');
  await expect(named).toHaveCount(2);
  expect(await named.evaluateAll((titles) => titles.map((title) => getComputedStyle(title).webkitLineClamp))).toEqual(['none', 'none']);
  expect(problems).toEqual([]);
});
