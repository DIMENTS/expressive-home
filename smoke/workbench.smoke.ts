import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { createTranslate } from '../src/i18n/index';
import type { StarterId } from '../src/widgets/workbench/starters';
import { fromCamera, NOTES, picture } from './pictures';
import { watched } from './policy';
import { tipSeen } from './touch';

// The workbench in a real browser: every widget to begin with runs in its trial, a mistake is told with its line, the letters
// lie on each other, a piece that is pointed at is the right one, and what was made is there after loading and in the house.

const t = createTranslate('nl');

interface App extends HTMLElement {
  boardBlocks(): { type: string; section: { tiles: { id: string; kind: string }[] } }[];
  store: { getSnapshot(): { devices: Record<string, { capabilities: Record<string, { value: unknown }> }> } | null };
}
/** What a frame says of a mistake: `line` counts the lines before the code of the widget too, and `wrap` is how many those are. */
interface Told { kind: string; line?: number; wrap: number }
declare global { interface Window { told: Told[]; readAgain(): void } }

/** The example house on a laptop; `clean` tells what must never happen. */
async function house(browser: Browser, mode: 'light' | 'dark' = 'light') {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  await tipSeen(context);
  const fine = await watched(context);
  // a frame that reads code once more, as a text to start later, does that to hear its line
  let again = 0;
  await context.exposeFunction('readAgain', () => { again += 1; });
  await context.addInitScript((config) => {
    if (window === top) {
      if (location.protocol === 'about:') return;
      window.told = [];
      addEventListener('message', ({ data }: MessageEvent<Told & { type?: string }>) => { if (data?.type === 'fault') window.told.push(data); });
      if (localStorage.getItem('dashboard.config') === null) localStorage.setItem('dashboard.config', config);
      return;
    }
    const later = window.setTimeout.bind(window);
    window.setTimeout = ((what: TimerHandler, ms?: number) => { if (typeof what === 'string') window.readAgain(); return later(what, ms); }) as typeof window.setTimeout;
  }, JSON.stringify({ version: 3, theme: { seed: '#3b6939', mode, density: 'comfortable' } }));
  const page = await context.newPage();
  await enter(page);
  return { page, readAgain: () => again, clean: async () => { await fine(); await context.close(); } };
}

async function enter(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeeldhuis/ }).click();
  await expect(page.locator('mh-dashboard mh-light-tile').first()).toBeVisible();
}

/** The own widgets, in the window with what can be added. */
async function ownWidgets(page: Page): Promise<Locator> {
  await page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
  await page.getByRole('button', { name: 'Tegel toevoegen' }).first().click();
  const add = page.locator('mh-add-panel');
  await add.getByRole('radio', { name: 'Widgets' }).click();
  return add;
}

const benchOf = (page: Page): Locator => page.locator('mh-workbench');
async function openWorkbench(page: Page): Promise<Locator> {
  await (await ownWidgets(page)).getByRole('button', { name: t('ownWidgets.new') }).click();
  await expect(benchOf(page).locator('#start')).toBeVisible();
  return benchOf(page);
}

const button = (bench: Locator, name: string): Locator => bench.getByRole('button', { name, exact: true });
const frameOf = (page: Page) => page.frameLocator('mh-widget-proof iframe');
const ran = (bench: Locator): Locator => bench.locator('.log li').filter({ hasText: /klaar na \d+ ms/ });
const problems = (bench: Locator): Locator => bench.locator('.problems li');

async function begin(bench: Locator, starter: StarterId): Promise<void> {
  await bench.locator('.starters button').filter({ hasText: t(`workbench.starter.${starter}About`) }).click();
  await expect(ran(bench)).toHaveCount(1);
}

/** Opens a part of the code, and gives the field with it. */
async function part(bench: Locator, name: 'html' | 'css' | 'js' | 'file'): Promise<Locator> {
  await bench.locator(`#tab-${name}`).click();
  return bench.locator(`#panel-${name} textarea`);
}
/** What is written in a field, and on which line the caret is. */
const caret = (field: Locator) => field.evaluate((area: HTMLTextAreaElement) => {
  const before = area.value.slice(0, area.selectionStart);
  const row = before.split('\n').length;
  return { row, text: area.value.split('\n')[row - 1]!, hasFocus: (area.getRootNode() as ShadowRoot).activeElement === area };
});

type Box = { x: number; y: number; width: number; height: number };
/** Where a piece of the widget is on the page: what its frame says, through how the frame itself is drawn there. */
async function onPage(page: Page, selector: string): Promise<Box> {
  const inside = await frameOf(page).locator(selector).first().evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  });
  const frame = await page.locator('mh-widget-proof iframe').evaluate((element: HTMLElement) => {
    const { x, y, width } = element.getBoundingClientRect();
    return { x, y, scale: width / element.offsetWidth };
  });
  return { x: frame.x + inside.x * frame.scale, y: frame.y + inside.y * frame.scale, width: inside.width * frame.scale, height: inside.height * frame.scale };
}
const boxOf = (element: Locator): Promise<Box> => element.evaluate((one) => { const { x, y, width, height } = one.getBoundingClientRect(); return { x, y, width, height }; });

test('every widget to begin with runs in its trial without a single problem, and over a whole screen it keeps clear of the alarm and the button', async ({ browser }) => {
  const { page, clean } = await house(browser);
  const bench = await openWorkbench(page);
  const order: StarterId[] = ['one-device', 'empty', 'room', 'list', 'full'];
  await expect(bench.locator('.starters button')).toHaveCount(order.length);
  for (const [at, starter] of order.entries()) {
    if (at > 0) await button(bench, t('workbench.another')).click();
    await begin(bench, starter);
    await expect(bench.locator('#problems'), starter).toHaveText(t('workbench.problemsNone'));
    await expect(frameOf(page).locator('body')).toContainText(/\p{L}{2}/u);
  }

  // the last one is made for a whole screen
  await bench.getByRole('radio', { name: t('workbench.proof.full') }).click();
  await expect(frameOf(page).locator('.room')).not.toHaveCount(0);
  const [bar, corner] = [bench.page().locator('mh-widget-proof mh-full-alarm .bar').first(), page.locator('mh-widget-proof mh-corner-button button').first()];
  await bench.getByRole('switch', { name: t('workbench.proof.alarm') }).click();
  await expect(bar).toBeVisible();
  await expect.poll(async () => {
    const [head, over] = [await onPage(page, '.head'), await boxOf(bar)];
    return head.y >= over.y + over.height - 1;
  }).toBe(true);
  const round = await boxOf(corner);
  for (const piece of await frameOf(page).locator('.room, .foot, .head').all()) {
    const inside = await piece.evaluate((one) => one.textContent!.trim() !== '');
    if (!inside) continue;
    const { x, y, width, height } = await piece.evaluate((one) => { const area = document.createRange(); area.selectNodeContents(one); const box = area.getBoundingClientRect(); return { x: box.x, y: box.y, width: box.width, height: box.height }; });
    const frame = await page.locator('mh-widget-proof iframe').evaluate((one: HTMLElement) => { const box = one.getBoundingClientRect(); return { x: box.x, y: box.y, scale: box.width / one.offsetWidth }; });
    const [right, bottom] = [frame.x + (x + width) * frame.scale, frame.y + (y + height) * frame.scale];
    expect(right > round.x && bottom > round.y && frame.y + y * frame.scale < round.y + round.height).toBe(false);
  }

  // what was chosen for the trial stands there, and another room is another trial at once
  await bench.locator('mh-widget-proof summary').filter({ hasText: t('workbench.proof.choices') }).click();
  await expect(bench.locator('mh-proof-fields')).toBeVisible();
  const rows = await bench.locator('mh-proof-fields').evaluate((fields) => {
    const { left, right } = fields.getBoundingClientRect();
    return [...fields.shadowRoot!.querySelectorAll('*')].filter((one) => { const box = one.getBoundingClientRect(); return box.width > 0 && (box.left < left - 1 || box.right > right + 1); }).map(({ localName, className }) => `${localName}.${className}`);
  });
  expect(rows).toEqual([]);

  // on a tablet that is held upright the buttons have a line of their own, and what closes the window is still in its corner
  await page.setViewportSize({ width: 820, height: 1180 });
  const [close, side] = [await boxOf(bench.getByRole('button', { name: t('workbench.close') })), await boxOf(bench.locator('.main'))];
  expect(Math.abs(close.x + close.width - side.x - side.width)).toBeLessThanOrEqual(8);
  await clean();
});

/** Ten lines in which one is what is given. */
const script = (at: number, line: string): string => ['function onHomeyReady(Homey) {', '  const title = document.querySelector("h1");', '  let n = 0;', '  n += 1;', '  n += 2;', '  title.textContent = `som ${n}`;', '  n += 3;', '  Homey.ready();', '  n += 4;', '}']
  .map((own, index) => (index === at - 1 ? line : own)).join('\n');

test('a mistake is told with its line: one the browser cannot read, and one while it runs', async ({ browser, browserName }, info) => {
  const { page, clean, readAgain } = await house(browser);
  const bench = await openWorkbench(page);
  await begin(bench, 'empty');
  const js = await part(bench, 'js');
  await js.fill(script(7, '  n += 3 4;'));
  await expect(problems(bench)).toHaveCount(1);
  await expect(problems(bench).locator('b')).toHaveText(t('tile.join', { a: t('workbench.tone.error'), b: 'JS 7' }));
  await expect(bench.locator('mh-code-area .nr.error').filter({ visible: true })).toHaveText('7');
  const syntax = (await page.evaluate(() => window.told)).at(-1)!;
  expect([syntax.kind, syntax.line! - syntax.wrap]).toEqual(['syntax', 7]);
  const isAgain = readAgain() > 0;
  // what ran before runs again meanwhile
  await expect(frameOf(page).locator('h1')).toHaveText('Mijn widget');

  // and once it is right that is what runs
  await js.fill(script(9, '  title.nothing.more();'));
  await expect(problems(bench).locator('b')).toHaveText(t('tile.join', { a: t('workbench.tone.error'), b: 'JS 9' }));
  await expect(problems(bench)).toHaveCount(1);
  await expect(frameOf(page).locator('h1')).toHaveText('som 3');
  const run = (await page.evaluate(() => window.told)).at(-1)!;
  expect([run.kind, run.line! - run.wrap]).toEqual(['run', 9]);
  const way = `${browserName}: the line of code that cannot be read came from ${isAgain ? 'reading it once more' : 'the error itself'}, ${syntax.wrap} lines stand before the code`;
  info.annotations.push({ type: 'way', description: way });
  console.log(way);

  // to its line, from another part
  await part(bench, 'css');
  await bench.getByRole('button', { name: t('workbench.toLineSay', { part: 'JS', line: 9 }) }).click();
  await expect(js).toBeFocused();
  expect(await caret(js)).toMatchObject({ row: 9, text: '  title.nothing.more();' });

  // what it uses without asking for it
  await js.fill(script(9, '  Homey.weather.get();'));
  await expect(problems(bench).locator('b')).toHaveText(t('tile.join', { a: t('workbench.tone.error'), b: 'JS 9' }));
  await button(bench, t('workbench.problem.permissionAdd')).click();
  await expect(bench.locator('#problems')).toHaveText(t('workbench.problemsNone'));
  await expect(bench.locator('.log li').filter({ hasText: 'weather.get' }).last()).not.toContainText(t('workbench.log.notAllowed'));
  expect((JSON.parse(await (await part(bench, 'file')).inputValue()) as { permissions: string[] }).permissions).toEqual(['weather']);
  await clean();
});

/** How the field stands: its text, where it is scrolled to and how high a line is. */
const standing = (field: Locator) => field.evaluate((area: HTMLTextAreaElement) => {
  const line = area.getRootNode() as ShadowRoot;
  const { left, top } = area.getBoundingClientRect();
  return { left, top, scrollTop: area.scrollTop, scrollLeft: area.scrollLeft, height: area.clientHeight, width: area.clientWidth, line: line.querySelector<HTMLElement>('.line')!.offsetHeight, above: parseFloat(getComputedStyle(area).paddingTop), before: parseFloat(getComputedStyle(area).paddingLeft) };
});

/** Chooses a piece of a text and scrolls to it, as somebody would find it again. */
const choose = (field: Locator, piece: string, from = 0): Promise<void> => field.evaluate((area: HTMLTextAreaElement, [piece, from]) => {
  const at = area.value.indexOf(piece, from);
  area.focus();
  area.setSelectionRange(at, at + piece.length);
}, [piece, from] as const);

/** Where the picture is another one when a piece is chosen: that is where the browser has the letters of the field. */
async function chosenAt(page: Page, field: Locator, piece: string): Promise<Box> {
  const clip = await boxOf(field);
  // the band behind the line of the caret goes away while something is chosen, and is no letter
  const bands = (visibility: string): Promise<void> => field.evaluate((area: HTMLTextAreaElement, visibility) => {
    for (const band of (area.getRootNode() as ShadowRoot).querySelectorAll<HTMLElement>('.current')) band.style.visibility = visibility;
  }, visibility);
  await bands('hidden');
  await field.evaluate((area: HTMLTextAreaElement) => { const at = area.selectionStart; area.focus(); area.setSelectionRange(at, at); });
  const without = await page.screenshot({ clip, caret: 'hide' });
  await choose(field, piece);
  const chosen = await page.screenshot({ clip, caret: 'hide' });
  await bands('');
  const found = await page.evaluate(async (pictures) => {
    const [one, other] = await Promise.all(pictures.map(async (text) => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))], { type: 'image/png' }));
      const sheet = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
      sheet.drawImage(image, 0, 0);
      return sheet.getImageData(0, 0, image.width, image.height);
    }));
    let [left, top, right, bottom] = [Infinity, Infinity, -1, -1];
    one!.data.forEach((value, at) => {
      if (Math.abs(value - other!.data[at]!) < 6) return;
      const [x, y] = [Math.floor(at / 4) % one!.width, Math.floor(at / 4 / one!.width)];
      [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)];
    });
    return { x: left, y: top, width: right - left, height: bottom - top };
  }, [without.toString('base64'), chosen.toString('base64')]);
  return { ...found, x: found.x + clip.x, y: found.y + clip.y };
}

/** Where the same piece is among the letters behind the field. */
const drawnAt = (field: Locator, piece: string): Promise<Box> => field.evaluate((area: HTMLTextAreaElement, piece) => {
  const line = [...(area.getRootNode() as ShadowRoot).querySelectorAll('.line')].find((one) => one.textContent!.includes(piece))!;
  const at = line.textContent!.indexOf(piece);
  const range = document.createRange();
  const place = (offset: number): [Node, number] => {
    const letters = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    let left = offset;
    for (let node = letters.nextNode(); node; node = letters.nextNode()) {
      if (left <= node.nodeValue!.length) return [node, left];
      left -= node.nodeValue!.length;
    }
    throw new Error('it ends before that');
  };
  range.setStart(...place(at));
  range.setEnd(...place(at + piece.length));
  const { x, width } = range.getBoundingClientRect();
  const { y, height } = line.getBoundingClientRect();
  return { x, y, width, height };
}, piece);

test('a word that is wrong has a line under it and the line of the caret a band, and no letter moves for either', async ({ browser }) => {
  const { page, clean } = await house(browser);
  const bench = await openWorkbench(page);
  await begin(bench, 'empty');
  const js = await part(bench, 'js');
  await js.fill(['function onHomeyReady(Homey) {', ...Array.from({ length: 60 }, (_, n) => `  const a${n} = ${n};`), "  Homey.store.gett('fi é 日本'); // end", '  Homey.ready();', '}'].join('\n'));
  // what the check says of it comes later, and makes the field less high; the trial stops there too, and that is not told again
  await expect(bench.locator('.problems li').filter({ hasText: 'gett' })).toHaveText([/Homey\.store\.gett bestaat niet/], { timeout: 15000 });
  await js.evaluate((area: HTMLTextAreaElement) => { area.scrollTop = area.scrollHeight; });
  const wrong = bench.locator('#panel-js mh-code-area .wrong');
  await expect(wrong).toHaveText('gett');
  expect(await wrong.evaluate((word) => getComputedStyle(word).textDecorationStyle)).toBe('wavy');
  for (const piece of ['gett', "é 日本'); // end"]) {
    const [chosen, drawn] = [await chosenAt(page, js, piece), await drawnAt(js, piece)];
    for (const side of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(chosen[side] - drawn[side]), `${piece} ${side}`).toBeLessThanOrEqual(1.5);
  }

  const band = bench.locator('#panel-js mh-code-area .lines .current');
  await js.evaluate((area: HTMLTextAreaElement) => { const at = area.value.indexOf('  Homey.ready'); area.focus(); area.setSelectionRange(at, at); });
  await expect(band).toBeVisible();
  const [ready, laid] = [await drawnAt(js, 'Homey.ready'), await boxOf(band)];
  expect([Math.abs(laid.y - ready.y), Math.abs(laid.height - ready.height)].every((off) => off <= 1), JSON.stringify([ready, laid])).toBe(true);
  // the line above has the colour of its problem already
  await page.keyboard.press('ArrowUp');
  await expect(band).toBeHidden();
  await page.keyboard.press('ArrowUp');
  await expect(band).toBeVisible();
  await clean();
});

test('the field for code: the letters lie on each other after scrolling, the list fills in, and the browser can undo it', async ({ browser, browserName }) => {
  const { page, clean } = await house(browser);
  const bench = await openWorkbench(page);
  await begin(bench, 'empty');
  const js = await part(bench, 'js');
  const lines = Array.from({ length: 500 }, (_, n) => `  const piece${n} = 'text ${n}'; // ${n % 7 === 0 ? 'fi ffl → é 日本 ' : ''}note${'.'.repeat(n % 5 === 0 ? 120 : 3)}end${n}`);
  await js.fill(['function onHomeyReady(Homey) {', ...lines, '  Homey.ready();', '}'].join('\n'));
  await page.waitForTimeout(250);
  for (const [row, across, piece] of [[0, 0, 'piece4 '], [250, 0, "'text 253'"], [492, 0, 'note...end498'], [350, 950, '..end355'], [350, 0, '日本 note...end357']] as const) {
    await js.evaluate((area: HTMLTextAreaElement, [row, across]: readonly [number, number]) => {
      area.scrollTop = row * (area.getRootNode() as ShadowRoot).querySelector<HTMLElement>('.line')!.offsetHeight;
      area.scrollLeft = across;
    }, [row, across] as const);
    const [chosen, drawn] = [await chosenAt(page, js, piece), await drawnAt(js, piece)];
    for (const side of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(chosen[side] - drawn[side]), `${piece} ${side}: ${chosen[side]} and ${drawn[side]}`).toBeLessThanOrEqual(1.5);
  }

  // a new line on the last one in sight: the caret goes along
  await js.evaluate((area: HTMLTextAreaElement) => {
    const line = (area.getRootNode() as ShadowRoot).querySelector<HTMLElement>('.line')!.offsetHeight;
    [area.scrollTop, area.scrollLeft] = [100 * line, 0];
    const last = Math.floor((area.scrollTop + area.clientHeight - parseFloat(getComputedStyle(area).paddingTop)) / line) - 1;
    const at = area.value.split('\n').slice(0, last + 1).join('\n').length;
    area.focus();
    area.setSelectionRange(at, at);
    area.scrollLeft = 0;
  });
  const inSight = async (): Promise<boolean> => {
    const [{ row }, { above, line, scrollTop, height }] = [await caret(js), await standing(js)];
    const top = above + (row - 1) * line - scrollTop;
    return top >= -1 && top + line <= height + 1;
  };
  expect(await inSight()).toBe(true);
  const { row } = await caret(js);
  await page.keyboard.press('Enter');
  expect(await caret(js)).toMatchObject({ row: row + 1, text: '  ' });
  await expect.poll(inSight).toBe(true);

  // the list
  const options = bench.locator('mh-code-area [role="option"]');
  await page.keyboard.type('Homey.s');
  await expect(options.first()).toContainText('store.set');
  await expect(options.filter({ hasText: 'size()' })).toHaveCount(1);
  const before = await js.inputValue();
  await page.keyboard.press('Enter');
  await expect(options).toHaveCount(0);
  await expect.poll(() => caret(js)).toMatchObject({ row: row + 1, text: '  Homey.store.set(', hasFocus: true });
  await page.keyboard.press('ControlOrMeta+z');
  await expect(js).toHaveValue(before);

  // at the right edge what was filled in is in sight as well
  await js.evaluate((area: HTMLTextAreaElement) => area.setSelectionRange(area.value.length, area.value.length));
  await page.keyboard.press('Enter');
  const { letter, columns } = await js.evaluate((area: HTMLTextAreaElement) => {
    const line = (area.getRootNode() as ShadowRoot).querySelector('.line')!;
    const range = document.createRange();
    range.selectNodeContents(line);
    const letter = range.getBoundingClientRect().width / line.textContent!.trimEnd().length;
    return { letter, columns: Math.floor((area.clientWidth - parseFloat(getComputedStyle(area).paddingLeft)) / letter) };
  });
  await page.keyboard.insertText(`/*${'-'.repeat(columns - 14)}*/ `);
  await page.keyboard.type('Homey.se');
  await expect(options.first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(options).toHaveCount(0);
  const { text } = await caret(js);
  expect(text.length).toBeGreaterThan(columns);
  await expect.poll(async () => { const { before: first, scrollLeft, width } = await standing(js); const x = first + text.length * letter - scrollLeft; return x > 0 && x <= width; }).toBe(true);

  // a keyboard that puts a word together: an open list goes along
  if (browserName === 'chromium') {
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('Homey.');
    const list = bench.locator('mh-code-area .list');
    await expect(list).toBeVisible();
    const [first, count] = [await boxOf(list), await options.count()];
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: 'st', selectionStart: 2, selectionEnd: 2 });
    await expect.poll(() => options.count()).toBeLessThan(count);
    await expect(options.first()).toContainText('store.');
    await expect.poll(async () => Math.round((await boxOf(list)).x - first.x)).toBe(Math.round(2 * letter));
    await cdp.send('Input.insertText', { text: 'store' });
    await expect.poll(async () => (await caret(js)).text.trim()).toBe('Homey.store');
    await expect(options.first()).toContainText('store.');
  }
  await clean();
});

/** The edge that is drawn around the piece that was pointed at lies around this one. */
async function isAround(page: Page, selector: string): Promise<void> {
  const edge = page.locator('mh-widget-proof mh-point-at .edge');
  await expect(edge).toBeVisible();
  await expect.poll(async () => {
    const [piece, around, plane] = [await onPage(page, selector), await boxOf(edge), await boxOf(page.locator('mh-widget-proof mh-point-at'))];
    // a little room on every side, and never outside what is pointed at
    const [left, top] = [Math.max(piece.x - 4, plane.x), Math.max(piece.y - 4, plane.y)];
    const [right, bottom] = [Math.min(piece.x + piece.width + 4, plane.x + plane.width), Math.min(piece.y + piece.height + 4, plane.y + plane.height)];
    return Math.max(...[around.x - left, around.y - top, around.x + around.width - right, around.y + around.height - bottom].map(Math.abs));
  }).toBeLessThanOrEqual(1.5);
}

test('pointing at a piece: the edge lies around it and Enter goes to its line, also on a whole screen that is drawn smaller', async ({ browser }) => {
  const { page, clean } = await house(browser);
  const bench = await openWorkbench(page);
  for (const [starter, whole, tapped, next] of [['one-device', false, '.name', '.state'], ['full', true, '.time', '.date']] as const) {
    if (whole) await button(bench, t('workbench.another')).click();
    await begin(bench, starter);
    if (whole) {
      await bench.getByRole('radio', { name: t('workbench.proof.full') }).click();
      await expect.poll(async () => { const { width } = await boxOf(page.locator('mh-widget-proof iframe')); return width / await page.locator('mh-widget-proof iframe').evaluate((frame: HTMLElement) => frame.offsetWidth); }).toBeLessThan(0.7);
    }
    await button(bench, t('pointAt.start')).click();
    const at = await onPage(page, tapped);
    await page.mouse.click(at.x + Math.min(12, at.width / 2), at.y + at.height / 2);
    const label = bench.locator('mh-point-at .label');
    await expect(label).toContainText(tapped);
    await isAround(page, tapped);
    // the arrows go on to another piece and back
    await page.keyboard.press(whole ? 'ArrowLeft' : 'ArrowRight');
    await expect(label).not.toContainText(new RegExp(`^\\w+\\${tapped}`));
    const other = await label.locator('b').textContent();
    if (other!.includes(next)) await isAround(page, next);
    await page.keyboard.press(whole ? 'ArrowRight' : 'ArrowLeft');
    await expect(label).toContainText(tapped);
    await isAround(page, tapped);
    const said = (await label.locator('span').textContent())!;
    const [, name, line] = /^(HTML|JS|CSS) (\d+)/.exec(said)!;
    await page.keyboard.press('Enter');
    const field = bench.locator(`#panel-${name!.toLowerCase()} textarea`);
    await expect(field).toBeFocused();
    const there = await caret(field);
    expect(there.row).toBe(Number(line));
    expect(there.text).toContain(tapped.slice(1));
    await button(bench, t('pointAt.stop')).click();
    await expect(bench.locator('mh-point-at')).toHaveCount(0);
    await expect(bench.locator('mh-widget-proof .point')).toBeFocused();
  }
  await clean();
});

test('light and dark in the trial is of the trial alone, and a pasted photo loses what its camera wrote', async ({ browser }) => {
  const { page, clean } = await house(browser);
  const bench = await openWorkbench(page);
  await begin(bench, 'empty');
  const dashboard = () => page.evaluate(() => {
    const { dataset, style } = document.documentElement;
    const tile = document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard')!;
    return JSON.stringify([{ ...dataset }, style.cssText, getComputedStyle(tile).color, getComputedStyle(document.body).backgroundColor]);
  });
  const trial = () => frameOf(page).locator('html').evaluate((own) => [own.dataset['mode'], getComputedStyle(own).getPropertyValue('--tile-fg').trim()] as const);
  const [before, [mode, letters]] = [await dashboard(), await trial()];
  expect(mode).toBe('light');
  await bench.getByRole('radio', { name: t('theme.mode.dark') }).click();
  await expect.poll(async () => (await trial())[0]).toBe('dark');
  expect((await trial())[1]).not.toBe(letters);
  expect(await dashboard()).toBe(before);

  const html = await part(bench, 'html');
  const photo = fromCamera((await picture(page, { width: 1600, height: 900, type: 'image/jpeg' }))!);
  expect(NOTES.filter((note) => photo.includes(note))).not.toEqual([]);
  await html.fill('<main><h1></h1><p></p>\n<img alt="" src="">\n</main>');
  await html.evaluate((area: HTMLTextAreaElement, text) => {
    const at = area.value.indexOf('src="') + 5;
    area.focus();
    area.setSelectionRange(at, at);
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))], 'IMG_0001.jpg', { type: 'image/jpeg' }));
    area.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, composed: true, cancelable: true }));
  }, photo.toString('base64'));
  await expect(bench.locator('.picture')).toHaveText(/^Plaatje geplakt.*\d+ kB/);
  const file = JSON.parse(await (await part(bench, 'file')).inputValue()) as { html: string };
  const address = /src="data:image\/[\w+]+;base64,([\w+/=]+)"/.exec(file.html)![1]!;
  const kept = Buffer.from(address, 'base64');
  expect(kept.length).toBeGreaterThan(500);
  expect([...NOTES, 'IMG_0001'].filter((note) => kept.includes(note) || file.html.includes(note))).toEqual([]);
  // it runs, and stands upright as the camera meant it
  await expect.poll(() => frameOf(page).locator('img').evaluate((image: HTMLImageElement) => image.naturalHeight > image.naturalWidth && image.naturalWidth > 0)).toBe(true);
  await expect(bench.locator('#problems')).toHaveText(t('workbench.problemsNone'));
  await clean();
});

test('what was made is there after loading, goes into the house, and one that keeps calculating takes nothing along', async ({ browser }) => {
  const { page, clean } = await house(browser);
  let bench = await openWorkbench(page);
  await begin(bench, 'empty');
  const js = await part(bench, 'js');
  await js.fill(script(7, '  title.id = "mine";'));
  await expect(frameOf(page).locator('h1')).toHaveText('som 3');
  // as soon as it runs it is kept
  await enter(page);
  bench = await openWorkbench(page);
  await expect(bench.locator('.drafts li')).toHaveCount(1);
  await bench.locator('.drafts .card').click();
  await expect(await part(bench, 'js')).toHaveValue(script(7, '  title.id = "mine";'));
  await expect(frameOf(page).locator('h1')).toHaveText('som 3');

  // in the example house there is no app on the hub: it goes to this device
  await button(bench, t('workbench.installHere')).click();
  await expect(page.locator('mh-snackbar')).toContainText('staat bij de eigen widgets');
  await bench.getByRole('button', { name: t('workbench.close') }).click();
  const add = page.locator('mh-add-panel');
  const own = add.locator('mh-own-widgets [data-own]');
  await expect(own).toHaveCount(1);
  await expect(own).toContainText(t('ownWidgets.made'));
  await own.locator('.add').click();
  await expect(page.frameLocator('mh-dashboard mh-own-widget iframe').locator('h1')).toHaveText('som 3');

  // two seconds in which the whole page can stand still
  await page.keyboard.press('Escape');
  await expect(add.locator('mh-sheet[open]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Klaar', exact: true }).first().click();
  bench = await openWorkbench(page);
  await begin(bench, 'empty');
  const busy = script(7, '  const end = Date.now() + 2000; while (Date.now() < end) n += 0;');
  await (await part(bench, 'js')).fill(busy);
  await expect(frameOf(page).locator('h1')).toHaveText('som 3', { timeout: 10_000 });
  await bench.getByRole('button', { name: t('workbench.close') }).click();
  await expect(benchOf(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Klaar', exact: true }).first().click();
  const lamp = page.locator('mh-dashboard mh-light-tile [role="button"]').first();
  const was = await lamp.getAttribute('aria-pressed');
  await lamp.click();
  await expect(lamp).toHaveAttribute('aria-pressed', was === 'true' ? 'false' : 'true');
  await enter(page);
  bench = await openWorkbench(page);
  await expect(bench.locator('.drafts li')).toHaveCount(2);
  await bench.locator('.drafts .card').first().click();
  await expect(await part(bench, 'js')).toHaveValue(busy);
  await clean();
});

test('own CSS of the dashboard: a tap on a tile writes its rule, and nothing goes on', async ({ browser }) => {
  const { page, clean } = await house(browser);
  await page.locator('mh-rail').getByRole('button', { name: 'Thema' }).click();
  for (const name of ['Alle waarden', t('css.button')]) await page.getByRole('button', { name, exact: true }).click();
  const values = () => page.evaluate(() => JSON.stringify(Object.values(document.querySelector<App>('mh-app')!.store.getSnapshot()!.devices).map(({ capabilities }) => capabilities['onoff']?.value ?? null)));
  const before = await values();
  await page.getByRole('button', { name: t('pointAt.start'), exact: true }).click();
  const tile = await boxOf(page.locator('mh-dashboard mh-light-tile').first());
  // in its edge, where nothing of the tile itself lies
  const [x, y] = [tile.x + tile.width / 2, tile.y + 3];
  await page.mouse.click(x, y);
  await expect(page.locator('mh-theme-panel mh-point-at .label')).toContainText(t('pointAt.part', { name: 'tile' }));
  await page.mouse.click(x, y);
  await expect(page.getByRole('textbox', { name: t('css.label') })).toHaveValue(/::part\(tile\) \{\s*\}/);
  await expect(page.getByRole('textbox', { name: t('css.label') })).toBeFocused();
  expect(await values()).toBe(before);
  await clean();
});

test('a widget that draws tiles is made, tried out on a real tile with an alarm on and off, and installed', async ({ browser }) => {
  const { page, clean } = await house(browser);
  const bench = await openWorkbench(page);
  await begin(bench, 'empty');
  await bench.locator('#tab-settings').click();
  const form = page.locator('mh-widget-form');
  await form.locator('mh-fold-row.draws summary').click();
  await form.getByRole('checkbox', { name: t('css.kind.climate') }).click();
  await (await part(bench, 'html')).fill('<b class="says"></b>');
  await (await part(bench, 'js')).fill("const show = () => { document.querySelector('.says').textContent = Homey.tile.get().name; };\nHomey.on('tile', show);\nshow();\nHomey.ready();");
  const tile = page.locator('mh-widget-proof mh-climate-tile');
  await expect(frameOf(page).locator('.says')).toHaveText(/\p{L}{2}/u);
  await expect(bench.locator('#problems')).toHaveText(t('workbench.problemsNone'));

  const alarm = bench.getByRole('switch', { name: t('workbench.alarm') });
  await alarm.click();
  await expect(tile).toHaveAttribute('state', 'danger');
  await expect(tile.locator('.widget-face:not(.away)')).toHaveCount(0);
  await expect(bench.locator('.log')).toContainText(t('workbench.log.unseen'));
  await alarm.click();
  await expect(tile.locator('.widget-face:not(.away)')).toBeVisible();

  await button(bench, t('workbench.installHere')).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('dashboard.widgets') ?? '')).toContain('Homey.tile.get()');
  expect(await page.evaluate(() => localStorage.getItem('dashboard.widgets'))).toMatch(/"draws":\{"kinds":\["climate"\]\}/);
  await clean();
});
