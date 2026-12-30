import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import type { FileSource } from '../src/files/source';
import type { LayoutEdit } from '../src/layout/edit';
import type { Store } from '../src/state/store';
import type { ThemeFile } from '../src/theme/look';
import { watched } from './policy';
import { tipSeen } from './touch';

// The letters, icons and shapes that somebody can choose, in a browser, on the dashboard of the example house: each changes
// what it says and nothing else, and what tells of danger stays as everybody knows it. Which values each choice stands for,
// and what fits in which shape, is worked out in tests of its own.

interface App extends HTMLElement {
  controller: { edit(edit: LayoutEdit): boolean; saveTheme(file: ThemeFile, from: string, takenIn: boolean): boolean; setDeviceLook(look: object): boolean };
  store: Store;
  ctx: { files: { source: FileSource } };
  navigate(to: string): void;
}
interface Tools { all(root: ParentNode, selector: string): HTMLElement[]; change: Store['apply'] }
declare global { interface Window { page: Tools } }

/** `swapped`: in it an A looks like a Z and a Z like an A; `only-wider`: it says that it changes by degrees, and that is only how wide. */
const FILES = ['swapped.woff2', 'only-wider.woff2', 'lantern.svg', 'ticket.svg'] as const;
const WIDE = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };
const THEME = 't-00000000000000aa';
type Values = Record<string, string>;

/** The example house, which from then on changes only when it is told to, and every file that was asked of the server. */
async function example(browser: Browser, { size = WIDE, files = true, touch = false }: { size?: typeof WIDE; files?: boolean; touch?: boolean } = {}) {
  const context = await browser.newContext({ viewport: size, colorScheme: 'light', reducedMotion: 'reduce', hasTouch: touch });
  const fine = await watched(context);
  await tipSeen(context);
  const page = await context.newPage();
  const asked: string[] = [];
  page.on('request', (request) => { asked.push(request.url().split('/').at(-1)!); });
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12, 34));
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeeldhuis/ }).click();
  await expect(page.locator('mh-dashboard mh-light-tile').first()).toBeVisible();
  await page.evaluate(() => {
    const all = (root: ParentNode, selector: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('*')].flatMap((element) => [...(element.matches(selector) ? [element] : []), ...(element.shadowRoot ? all(element.shadowRoot, selector) : [])]);
    const { store } = document.querySelector<App>('mh-app')!;
    window.page = { all, change: store.apply.bind(store) };
    Object.assign(store, { apply: () => {} });
  });
  if (files) await add(page);
  return { page, asked, clean: async () => { await fine(); await context.close(); } };
}

/** The files of these tests, as somebody adds them. */
async function add(page: Page): Promise<void> {
  await page.evaluate(() => document.querySelector('mh-app')!.dispatchEvent(new CustomEvent('open-files', { detail: { start: 'list' } })));
  const panel = page.locator('mh-files-panel');
  await panel.locator('input[type="file"]').first().setInputFiles(FILES.map((name) => ({ name, mimeType: 'application/octet-stream', buffer: readFileSync(new URL(`fixtures/letters/${name}`, import.meta.url)) })));
  await expect(panel.locator('mh-files-adding li.done')).toHaveCount(FILES.length);
  await page.keyboard.press('Escape');
  await expect(panel.locator('mh-sheet[open]')).toHaveCount(0);
}

const frames = (page: Page, count = 4): Promise<void> => page.evaluate(async (all) => { for (let at = 0; at < all; at += 1) await new Promise((done) => { requestAnimationFrame(done); }); }, count);
/** Whatever is on its way to another colour or shape is there. */
const arrived = (page: Page): Promise<void> => page.evaluate(() => {
  for (const root of [document, ...window.page.all(document, '*').flatMap((element) => element.shadowRoot ?? [])]) for (const own of root.getAnimations()) if (own instanceof CSSTransition) own.finish();
});
/** Wears a theme that is the ordinary one but for these values, and this CSS; null: the ordinary one itself. */
async function wear(page: Page, both: Values | null, css?: string): Promise<void> {
  await page.evaluate(([id, values, text]) => {
    const { controller } = document.querySelector<App>('mh-app')!;
    if (values) controller.saveTheme({ format: 2, id, name: 'Proef', maker: '', base: 'rustig', seed: '#3b6939', userSeed: true, knobs: {}, app: '1.9.0', values: { both: values }, ...(text ? { css: { version: 2, text } } : {}) } as unknown as ThemeFile, 'house', false);
    controller.setDeviceLook({ theme: values ? id : 'rustig', seed: '#3b6939', followStyle: false, followMode: false });
  }, [THEME, both, css] as const);
  await frames(page);
  await arrived(page);
}
const light = (page: Page, mode: 'light' | 'dark'): Promise<unknown> => page.evaluate((mode) => document.querySelector<App>('mh-app')!.controller.setDeviceLook({ mode, followMode: false }), mode);
const says = (page: Page, deviceId: string, capabilityId: string, value: boolean): Promise<void> => page.evaluate(([deviceId, capabilityId, value]) => window.page.change({ type: 'capability', deviceId, capabilityId, value, at: null }), [deviceId, capabilityId, value] as const);
const tile = (page: Page, id: string): Locator => page.locator(`mh-dashboard mh-section [data-tile-id^="${id}:"]`).first();

/** Every tile in words and numbers: where it stands among the others of its section, and its icon in it, its letters, the shape of both, its colours, the drawing of its icon, how that moves, and whether it is drawn from the inside. */
type Print = Record<string, Record<'place' | 'text' | 'numbers' | 'tileShape' | 'iconShape' | 'colours' | 'icon' | 'moves' | 'free', string>>;
const print = (page: Page): Promise<Print> => page.evaluate(() => Object.fromEntries(window.page.all(document, 'mh-section').flatMap((section) => {
  // from the first of them: a title in other letters can be a little higher
  const tiles = window.page.all(section.shadowRoot!, '[data-tile-id]');
  const corner = tiles[0]?.getBoundingClientRect() ?? new DOMRect();
  const place = (element: Element | null): string => {
    if (!element) return '';
    const { x, y, width, height } = element.getBoundingClientRect();
    return [x - corner.x, y - corner.y, width, height].map((value) => Math.round(value)).join();
  };
  const look = (element: Element | null, ...names: string[]): string => (element ? names.map((name) => getComputedStyle(element).getPropertyValue(name)).join(' ') : '');
  return tiles.map((own) => {
    const root = own.shadowRoot!;
    const [box, icon] = [root.querySelector('.tile') ?? root.querySelector('button'), root.querySelector('.icon')];
    const drawing = (icon ?? root).querySelector('mh-icon')?.shadowRoot;
    const letters = (selector: string): string => [...root.querySelectorAll(selector)].map((text) => look(text, 'font-family', 'font-size', 'font-weight')).join();
    return [own.dataset['tileId']!, {
      place: `${place(own)} ${place(icon)}`, text: letters('.name, .state'), numbers: letters('.value'), tileShape: look(box, 'clip-path', 'border-radius'), iconShape: look(icon, 'clip-path', 'mask-image'),
      colours: `${look(box, 'background-color', 'color')} ${look(icon, 'background-color', 'color')}`, icon: [...drawing?.querySelectorAll('path, .mask, img') ?? []].map((part) => part.getAttribute('d') ?? part.className).join(),
      moves: look(icon, 'transition'), free: String(root.querySelector('.inside') !== null),
    }];
  });
})));
/** What of the tiles is not as it was, and of how many. */
async function unlike(page: Page, was: Print): Promise<Record<string, number>> {
  await arrived(page);
  const now = await print(page);
  const found: Record<string, number> = {};
  for (const id of new Set([...Object.keys(was), ...Object.keys(now)])) {
    const [before, after] = [was[id], now[id]];
    if (!before || !after) found['gone'] = (found['gone'] ?? 0) + 1;
    else for (const what of Object.keys(before) as (keyof typeof before)[]) if (before[what] !== after[what]) found[what] = (found[what] ?? 0) + 1;
  }
  return found;
}

test('who chose nothing asks for none of the letters and icons there are to choose from, and every choice changes only what it says', async ({ browser }) => {
  const { page, asked, clean } = await example(browser, { files: false });
  const CHOSEN = /^(?:fraunces|jetbrains|outfit|atkinson|nunito|oswald|phosphor|lucide|tabler)-/;
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await frames(page);
  expect(asked.length).toBeGreaterThan(5);
  expect(asked.filter((name) => CHOSEN.test(name))).toEqual([]);
  await page.evaluate(() => window.scrollTo(0, 0));
  await add(page);
  // which movement there is can only be told where it is not asked to be still
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await wear(page, {});
  const was = await print(page);
  const all = Object.keys(was).length;
  expect(all).toBeGreaterThan(40);

  /** With this choice: what is another than it was, and the first word of the files that were asked for it. */
  const chosen = async (both: Values, what: readonly string[], files: readonly string[] = []): Promise<Record<string, number>> => {
    const before = asked.length;
    await wear(page, both);
    const name = JSON.stringify(both);
    await expect.poll(async () => Object.keys(await unlike(page, was)).sort(), name).toEqual([...what].sort());
    // and so it stays
    await page.evaluate(() => document.fonts.ready);
    await frames(page);
    const found = await unlike(page, was);
    expect(Object.keys(found).sort(), name).toEqual([...what].sort());
    expect([...new Set(asked.slice(before).filter((file) => CHOSEN.test(file)).map((file) => file.split('-')[0]))], name).toEqual(files);
    return found;
  };
  expect((await chosen({ 'pick-letter': 'classic' }, ['text', 'numbers'], ['fraunces']))['text']).toBe(all);
  await chosen({ 'pick-display': 'narrow' }, ['numbers'], ['oswald']);
  await chosen({ 'font-family': 'asset:swapped' }, ['text', 'numbers']);
  await chosen({ 'font-display': 'asset:swapped' }, ['numbers']);
  await chosen({ 'pick-icons': 'lucide' }, ['icon'], ['lucide']);
  // only the lamps, and all of them
  const lamps = await page.locator('mh-dashboard mh-section [data-tile-id] .icon mh-icon[name="lightbulb"]').count();
  expect(await chosen({ 'icon-file-lightbulb': 'asset:lantern' }, ['icon'])).toEqual({ icon: lamps });
  const [off, on] = [await chosen({ 'pick-icon-off': 'square' }, ['iconShape']), await chosen({ 'pick-icon-on': 'heart' }, ['iconShape'])];
  expect(Math.min(off['iconShape']!, on['iconShape']!)).toBeGreaterThan(10);
  expect(off['iconShape']! + on['iconShape']!).toBeLessThanOrEqual(all);
  // a drawing is not something a shape can turn into step by step
  await chosen({ 'pick-icon-on': 'asset:ticket' }, ['iconShape', 'moves']);
  for (const motion of ['calm', 'none', 'spring 80 20']) await chosen({ 'pick-motion': motion }, ['moves']);
  await chosen({}, []);
  await clean();
});

/** What moves now for more than a moment, by where it is. */
const moving = (page: Page): Promise<string[]> => page.evaluate(() => [document, ...window.page.all(document, '*').flatMap((element) => element.shadowRoot ?? [])]
  .flatMap((root) => root.getAnimations()).filter((own) => own.playState === 'running' && Number(own.effect?.getComputedTiming().activeDuration) > 20)
  .map((own) => { const { target } = own.effect as KeyframeEffect; return `${(target?.getRootNode() as ShadowRoot).host?.localName ?? ''} ${target?.className ?? ''}`; }));
/** The element that has the focus, wherever that is: its part of the window, and what it is called. */
const focused = (page: Page): Promise<string> => page.evaluate(() => {
  let [at, path]: [Element | null, string] = [document.activeElement, ''];
  for (; at; at = at.shadowRoot?.activeElement ?? null) path += ` ${at.localName}.${at.className}`;
  return path;
});
/** Goes on with one key until the focus is there. */
async function goTo(page: Page, where: string, key = 'Tab'): Promise<void> {
  for (let at = 0; at < 60; at += 1) {
    if ((await focused(page)).includes(where)) return;
    await page.keyboard.press(key);
  }
  throw new Error(`never came to ${where}, but to ${await focused(page)}`);
}

test('what was tried out and thrown away leaves the dashboard as it was to the last point; with the keys alone it is chosen and kept', async ({ browser }) => {
  const { page, asked, clean } = await example(browser);
  // drawn anew once: only from then on a round corner has the same shade each time
  await wear(page, { 'pick-letter': 'classic' });
  await wear(page, null);
  /** A picture of the dashboard, with no finger and no focus on it. */
  const picture = async (): Promise<Buffer> => {
    await page.evaluate(() => (document.querySelector('mh-app')!.shadowRoot!.activeElement as HTMLElement | null)?.blur());
    await page.mouse.move(640, 5);
    await frames(page, 8);
    return page.screenshot();
  };
  const [before, was] = [await picture(), await print(page)];
  const [theme, files] = [page.locator('mh-theme-panel'), page.locator('mh-files-panel')];
  const step = theme.locator('mh-style-step');
  const open = (): Promise<void> => page.evaluate(() => document.querySelector<App>('mh-app')!.navigate('theme'));
  const card = (of: string, id: string): Locator => step.locator(`${of} .option[data-id="${id}"]`);

  await open();
  await theme.locator('.style-open').click();
  await card('mh-letter-cards.text', 'rounded').click();
  await card('mh-icon-set-cards', 'tabler').click();
  await step.locator('.add-kind').click();
  await step.locator('[data-old="lightbulb"]').click();
  await files.getByRole('button', { name: /lantern/ }).first().click();
  await expect(files.locator('mh-sheet[open]')).toHaveCount(0);
  await expect(step.locator('.kind')).toHaveCount(1);
  await card('mh-shape-picker.tile', 'cookie-12').click();
  await card('mh-shape-picker.icon-on', 'flower').click();
  await card('mh-motion-cards', 'calm').click();
  await expect.poll(async () => Object.keys(await unlike(page, was))).toEqual(expect.arrayContaining(['text', 'numbers', 'icon', 'free', 'iconShape']));
  await step.locator('.discard').click();
  // over no tile, for that has another colour
  await page.mouse.move(640, 5);
  await page.keyboard.press('Escape');
  await expect(theme.locator('mh-sheet[open]')).toHaveCount(0);
  await expect.poll(() => unlike(page, was)).toEqual({});
  expect(before.equals(await picture())).toBe(true);

  // from the window on with nothing but keys
  await open();
  await expect(theme.locator('mh-sheet[open]')).toHaveCount(1);
  await goTo(page, 'mh-button.style-open');
  await page.keyboard.press('Enter');
  await expect(step).toHaveCount(1);
  const runs: string[] = [];
  /** Goes to these cards and there to this one; every one on the way is tried out as well. */
  const choose = async (of: string, id: string): Promise<void> => {
    await goTo(page, of);
    for (let at = 0; at < 40 && await card(of, id).getAttribute('aria-checked') !== 'true'; at += 1) {
      await page.keyboard.press('ArrowRight');
      runs.push(...await moving(page));
    }
    await expect(card(of, id)).toHaveAttribute('aria-checked', 'true');
    expect(await card(of, id).evaluate((own) => (own.getRootNode() as ShadowRoot).activeElement === own), id).toBe(true);
  };
  await choose('mh-letter-cards.text', 'classic');
  await choose('mh-letter-cards.display', 'narrow');
  await choose('mh-icon-set-cards.icons', 'phosphor');
  await choose('mh-shape-picker.tile', 'pill');
  await choose('mh-shape-picker.icon-off', 'clover-4');
  await choose('mh-motion-cards.motion', 'spring');
  await goTo(page, 'mh-slider');
  await page.keyboard.press('ArrowRight');
  runs.push(...await moving(page));
  await goTo(page, 'mh-button.save');
  await page.keyboard.press('Enter');
  await expect(step).toHaveCount(0);
  // the window is still there, and so is the focus in it
  expect(await focused(page)).toContain('mh-theme-panel');
  await page.keyboard.press('Escape');
  await expect(theme.locator('mh-sheet[open]')).toHaveCount(0);
  expect(runs).toEqual([]);
  await expect.poll(async () => Object.keys(await unlike(page, was)).sort()).toEqual(expect.arrayContaining(['free', 'icon', 'iconShape', 'numbers', 'text']));
  // and something that moves is seen as moving where that is not asked
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await says(page, 'study-desk', 'onoff', true);
  await expect.poll(() => moving(page)).not.toEqual([]);
  expect(asked.filter((name) => /^(?:fraunces|oswald|phosphor)-/.test(name)).length).toBeGreaterThanOrEqual(3);
  await clean();
});

/** How wide every text is drawn in what is asked for, letter by letter as it is; each text as often as it is there. */
const widths = (all: Locator): Promise<string[]> => all.evaluateAll((elements) => elements.flatMap((element) => {
  const found: string[] = [];
  const walk = (node: Node): void => {
    if (node instanceof Text && node.data.trim() !== '') {
      const range = document.createRange();
      range.selectNodeContents(node);
      const { width } = range.getBoundingClientRect();
      if (width > 0) found.push(`${node.data.trim()}: ${Math.round(width * 10) / 10}`);
    }
    if (node instanceof Element && (node.localName === 'style' || node.localName === 'mh-icon')) return;
    for (const child of [...node.childNodes, ...(node instanceof Element && node.shadowRoot ? node.shadowRoot.childNodes : [])]) walk(child);
  };
  walk(element);
  return found;
}));

test('letters of the house are in the names and the titles, and never in what tells of danger, on what is touched or in a window', async ({ browser }) => {
  const { page, clean } = await example(browser);
  await says(page, 'kitchen-smoke', 'alarm_smoke', true);
  const danger = tile(page, 'kitchen-smoke');
  await expect(danger).toHaveAttribute('state', 'danger');
  await wear(page, {});
  const title = page.locator('mh-dashboard mh-section .title');
  // only wide a door has a button on its tile
  await page.evaluate(() => {
    const id = window.page.all(document, '[data-tile-id^="garage-door:"]')[0]!.dataset['tileId']!;
    document.querySelector<App>('mh-app')!.controller.edit({ type: 'set-tile', dashboardId: 'overview', tileId: id, patch: { size: 'wide' } });
  });
  const kept = {
    lock: tile(page, 'hall-lock').locator('.state'), garage: tile(page, 'garage-door').locator('.state'), 'house alarm': tile(page, 'hall-alarm').locator('.state'),
    'smoke alarm': danger, buttons: page.locator('mh-dashboard mh-hold-button'), chips: page.locator('mh-dashboard mh-chip'),
  };
  const [dialog, theme] = [page.locator('mh-dialog dialog[open], mh-dialog[open]').first(), page.locator('mh-theme-panel mh-sheet')];
  /** All of them as they are drawn now, with the question before a door opens and the window of the themes. */
  const read = async (): Promise<Record<string, string[]>> => {
    const found: Record<string, string[]> = {};
    for (const [name, all] of Object.entries(kept)) found[name] = await widths(all);
    await tile(page, 'garage-door').locator('mh-hold-button button').first().focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    found['question'] = await widths(dialog);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.evaluate(() => document.querySelector<App>('mh-app')!.navigate('theme'));
    await expect(page.locator('mh-theme-panel mh-sheet[open]')).toHaveCount(1);
    found['window'] = await widths(theme);
    await page.keyboard.press('Escape');
    await expect(page.locator('mh-theme-panel mh-sheet[open]')).toHaveCount(0);
    return found;
  };
  const [plain, titles, names] = [await read(), await widths(title), await widths(tile(page, 'hall-lock').locator('.name'))];
  for (const [name, all] of Object.entries(plain)) expect(all.length, name).toBeGreaterThan(name === 'window' ? 20 : 0);

  await wear(page, { 'font-family': 'asset:swapped' });
  await expect.poll(() => page.evaluate(() => [...document.fonts].filter(({ family, status }) => /swapped/.test(family) && status === 'loaded').length)).toBe(1);
  await frames(page);
  expect(await read()).toEqual(plain);
  const now = [await widths(title), await widths(tile(page, 'hall-lock').locator('.name'))];
  expect(now[0]!.filter((text) => titles.includes(text))).toEqual([]);
  expect(now[1]).not.toEqual(names);

  // letters that only become wider by degrees: bold ones are made by the browser, and are bolder
  await wear(page, { 'font-family': 'asset:only-wider' });
  const faces = (): Promise<[string, string, string][]> => page.evaluate(() => [...document.fonts].filter(({ family }) => /own-/.test(family)).map(({ family, status, weight }) => [family.replace(/"/g, ''), status, weight]));
  await expect.poll(faces).toEqual([['own-only-wider', 'loaded', 'normal']]);
  const ink = await page.evaluate(() => [400, 700].map((weight) => {
    const pen = Object.assign(document.createElement('canvas'), { width: 200, height: 80 }).getContext('2d')!;
    pen.font = `${weight} 48px own-only-wider`;
    pen.fillText('an0', 10, 60);
    return pen.getImageData(0, 0, 200, 80).data.reduce((sum, value, at) => (at % 4 === 3 ? sum + value : sum), 0);
  }));
  expect(ink[0]).toBeGreaterThan(0);
  expect(ink[1]! / ink[0]!).toBeGreaterThan(1.05);
  // and nothing of them stays when nobody wants them
  await wear(page, null);
  await expect.poll(faces).toEqual([]);
  await clean();
});

/** What of these tiles stands out of the shape they are cut to: every line of text, by its corners, and every control. Also how many have that shape. */
const outside = (page: Page): Promise<{ shaped: number; out: string[] }> => page.evaluate(() => {
  const pen = document.createElement('canvas').getContext('2d')!;
  let shaped = 0;
  const out = window.page.all(document, 'mh-section [data-tile-id]').concat(window.page.all(document, '[data-tile-id]')).filter((own, at, all) => all.indexOf(own) === at).flatMap((own) => {
    const root = own.shadowRoot!;
    const ground = root.querySelector('.shaped > .inside > .backdrop');
    if (!ground) return [];
    shaped += 1;
    const { left, top, width, height } = ground.getBoundingClientRect();
    const cut = getComputedStyle(ground).clipPath;
    const path = new Path2D();
    if (cut.startsWith('polygon')) {
      for (const [at, pair] of cut.slice('polygon('.length, -1).split(',').entries()) {
        const [x, y] = pair.trim().split(' ').map((value) => parseFloat(value) / 100) as [number, number];
        if (at === 0) path.moveTo(x * width, y * height);
        else path.lineTo(x * width, y * height);
      }
      path.closePath();
    } else if (cut.startsWith('inset(0px round')) path.roundRect(0, 0, width, height, Math.min(width, height) / 2);
    else return [`${own.dataset['tileId']}: cut to ${cut}`];
    const holds = (x: number, y: number): boolean => pen.isPointInPath(path, x - left, y - top);
    const boxes: [string, DOMRect][] = [];
    for (const control of root.querySelectorAll('.place .over')) boxes.push(['controls', control.getBoundingClientRect()]);
    for (const cell of root.querySelectorAll('.inside .cell')) {
      // a round corner by its middle
      const [box, round] = [cell.getBoundingClientRect(), parseFloat(getComputedStyle(cell).borderTopLeftRadius) * (1 - Math.SQRT1_2)];
      if (own.shadowRoot!.host.getAttribute('density') === 'compact') continue;
      if ([box.left + round, box.right - round].some((x) => [box.top + round, box.bottom - round].some((y) => !holds(x, y)))) return [`${own.dataset['tileId']}: a cell`];
    }
    for (const part of root.querySelectorAll('.inside :is(.name, .value, .state), .layer .pill')) {
      const words = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
      while (words.nextNode()) {
        const text = words.currentNode as Text;
        if (text.data.trim() === '' || getComputedStyle(text.parentElement!).visibility === 'hidden') continue;
        // of a line that ends in dots only what is seen
        const seen: DOMRect[] = [];
        for (let up: Element | null = text.parentElement; up && !up.matches('.shaped'); up = up.parentElement) if (getComputedStyle(up).overflowX !== 'visible') seen.push(up.getBoundingClientRect());
        const range = document.createRange();
        range.selectNodeContents(text);
        for (const line of range.getClientRects()) {
          const [from, to] = [Math.max(line.left, ...seen.map((box) => box.left)), Math.min(line.right, ...seen.map((box) => box.right))];
          if (to - from > 1) boxes.push([part.className, new DOMRect(from, line.top, to - from, line.height)]);
        }
      }
    }
    // from the top of a high letter to the line they stand on
    return boxes.flatMap(([name, line]) => ([line.top + line.height / 4, line.bottom - line.height / 4].some((y) => [line.left + 1, line.right - 1].some((x) => !holds(x, y))) ? [`${own.dataset['tileId']}: ${name} at ${[line.left - left, line.top - top, line.width, line.height].map(Math.round)}`] : []));
  });
  return { shaped, out };
});
/** The colours of a picture of the page at these places of something in view, each a part of its width and height. */
async function colours(page: Page, of: Locator, places: readonly (readonly [number, number])[]): Promise<string[]> {
  await of.scrollIntoViewIfNeeded();
  await frames(page);
  const { x, y, width, height } = (await of.boundingBox())!;
  const seen = (await page.screenshot({ animations: 'disabled' })).toString('base64');
  return page.evaluate(async ([text, points]) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))]));
    const pen = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')!;
    pen.drawImage(image, 0, 0);
    return points.map(([left, top]) => `rgb(${[...pen.getImageData(Math.floor(left), Math.floor(top), 1, 1).data].slice(0, 3).join(', ')})`);
  }, [seen, places.map(([across, down]) => [x + across * width, y + down * height] as const)] as const);
}

test('a tile in a shape has all it says within it, is touched in its very corner, and in alarm is what it always was; it is measured in the letters it gets', async ({ browser }) => {
  for (const [size, touch] of [[WIDE, false], [PHONE, true]] as const) {
    const { page, clean } = await example(browser, { size, touch, files: false });
    const danger = tile(page, 'kitchen-smoke');
    await says(page, 'kitchen-smoke', 'alarm_smoke', true);
    await expect(danger).toHaveAttribute('state', 'danger');
    /** The tile in alarm as it is seen, in the middle of the page, once it has got its colours. */
    const alarm = async (): Promise<Buffer> => {
      await danger.evaluate((own) => own.scrollIntoView({ block: 'center' }));
      await frames(page);
      return danger.screenshot({ animations: 'disabled' });
    };
    for (const mode of ['light', 'dark'] as const) {
      await light(page, mode);
      await wear(page, { 'pick-letter': 'classic' });
      await wear(page, {});
      const plain = await alarm();
      for (const shape of ['cookie-12', 'pill']) {
        const where = `${shape}, ${mode}, ${size.width}`;
        await wear(page, { 'pick-tile-shape': shape });
        await expect.poll(async () => (await outside(page)).shaped, where).toBeGreaterThan(30);
        await frames(page);
        expect.soft((await outside(page)).out, where).toEqual([]);
        expect.soft(plain.equals(await alarm()), `${where}: the tile in alarm`).toBe(true);
      }
    }
    // where nothing is drawn any more, a finger or a mouse still finds the tile
    const lamp = tile(page, 'garden-lights');
    await lamp.evaluate((own) => own.scrollIntoView({ block: 'center' }));
    await frames(page);
    const { x, y } = (await lamp.boundingBox())!;
    expect(await colours(page, lamp, [[0.02, 0.02]])).not.toEqual(await colours(page, lamp, [[0.5, 0.12]]));
    await lamp.evaluate((own) => own.addEventListener('click', () => { own.dataset['heard'] = 'yes'; }, { once: true, capture: true }));
    if (touch) await page.touchscreen.tap(x + 3, y + 3);
    else await page.mouse.click(x + 3, y + 3);
    await expect(lamp).toHaveAttribute('data-heard', 'yes');
    await clean();
  }

  // Oswald is narrow: a mower whose words do not fit in the cookie of a phone in Google Sans do so in that, however long it takes to come
  const { page, clean } = await example(browser, { size: PHONE, touch: true, files: false });
  const mower = tile(page, 'garden-mower');
  await wear(page, { 'pick-tile-shape': 'cookie-12' });
  await expect(mower.locator('.shaped')).toHaveCount(0);
  await expect(tile(page, 'garden-lights').locator('.shaped')).toHaveCount(1);
  let come = (): void => {};
  const waits = new Promise<void>((done) => { come = done; });
  await page.route(/oswald-.*\.woff2$/, async (route) => { await waits; await route.continue(); });
  await wear(page, { 'pick-tile-shape': 'cookie-12', 'pick-letter': 'narrow' });
  const measured = (): Promise<string | null> => page.evaluate(() => localStorage.getItem('dashboard.inside'));
  const before = await measured();
  await frames(page, 30);
  // in the letter that stands in for it nothing is found
  expect(await measured()).toBe(before);
  come();
  await expect.poll(() => page.evaluate(() => document.fonts.status)).toBe('loaded');
  await expect(mower.locator('.shaped')).toHaveCount(1);
  await frames(page, 10);
  await expect(mower.locator('.shaped')).toHaveCount(1);
  expect((await outside(page)).out).toEqual([]);
  await clean();
});

/** Gives a tile a file as its icon. */
const iconOf = (page: Page, id: string, file: string, own: boolean): Promise<void> => page.evaluate(([id, file, own]) => {
  const tileId = window.page.all(document, `[data-tile-id^="${id}:"]`)[0]!.dataset['tileId']!;
  if (!document.querySelector<App>('mh-app')!.controller.edit({ type: 'set-tile', dashboardId: 'overview', tileId, patch: { iconFile: { file, ...(own ? { colours: true } : {}) } } } as LayoutEdit)) throw new Error('not taken');
}, [id, file, own] as const);

test('a drawing of the house as an icon follows on and off, as a shape it cuts tiles and what lies behind icons, and a lock never tells by it what is not so', async ({ browser }) => {
  const { page, clean } = await example(browser);
  const [lamp, lock] = [tile(page, 'garden-lights'), tile(page, 'hall-lock')];
  const icon = (of: Locator): Locator => of.locator('.icon mh-icon').first();
  /** In the glass of the lantern, beside its light, and its light. */
  const [GLASS, LIGHT] = [[0.35, 0.42], [0.5, 0.5]] as const;
  const colourOf = (of: Locator): Promise<string> => icon(of).evaluate((own) => getComputedStyle(own).color);
  const [YELLOW, RED] = ['rgb(233, 185, 73)', 'rgb(193, 68, 14)'];

  // in one colour: that of the icon, which is another one when the lamp is on
  await wear(page, { 'icon-file-lightbulb': 'asset:lantern' });
  await expect(icon(lamp).locator('.mask')).toHaveCount(1);
  const seen: string[] = [];
  for (const on of [false, true]) {
    await says(page, 'garden-lights', 'onoff', on);
    await expect(lamp).toHaveAttribute('state', on ? 'on' : 'off');
    const colour = await colourOf(lamp);
    await expect.poll(() => colours(page, icon(lamp), [GLASS, LIGHT])).toEqual([colour, colour]);
    seen.push(colour);
  }
  expect(seen[0]).not.toBe(seen[1]);
  // in its own colours it stays what it is
  await wear(page, { 'icon-file-lightbulb': 'asset:lantern colours' });
  for (const on of [true, false]) {
    await says(page, 'garden-lights', 'onoff', on);
    await expect(lamp).toHaveAttribute('state', on ? 'on' : 'off');
    await expect.poll(() => colours(page, icon(lamp), [GLASS, LIGHT])).toEqual([YELLOW, RED]);
  }
  // on a lock it has one colour, whatever was asked
  await iconOf(page, 'hall-lock', 'asset:lantern', true);
  await expect(icon(lock).locator('.mask')).toHaveCount(1);
  const one = await colourOf(lock);
  await expect.poll(() => colours(page, icon(lock), [GLASS, LIGHT])).toEqual([one, one]);

  // behind an icon, on a tile and on the card of a room: at the left in the middle a piece was cut out of the drawing, and above that there is some
  const [GONE, THERE] = [[0.04, 0.5], [0.06, 0.25]] as const;
  await wear(page, { 'pick-icon-off': 'asset:ticket', 'pick-icon-on': 'asset:ticket' });
  const cut = async (box: Locator, around: Locator): Promise<void> => {
    const [ground, below] = [await box.evaluate((own) => getComputedStyle(own).backgroundColor), await around.evaluate((own) => getComputedStyle(own).backgroundColor)];
    expect(ground).not.toBe(below);
    await expect.poll(() => colours(page, box, [GONE, THERE])).toEqual([below, ground]);
  };
  await cut(lamp.locator('.icon'), lamp.locator('.tile'));
  await page.locator('mh-rail').getByRole('button', { name: 'Kamers' }).click();
  const card = page.locator('mh-room-card').first();
  await expect(card).toBeVisible();
  await cut(card.locator('.icon'), card.locator('.card'));
  await page.evaluate(() => document.querySelector<App>('mh-app')!.navigate('board:overview'));

  // as the shape of tiles; own CSS that cuts them in another way goes before it
  await wear(page, { 'pick-tile-shape': 'asset:ticket' });
  await expect(lamp.locator('.masked')).toHaveCount(1);
  const [ground, below] = [await lamp.locator('.backdrop').evaluate((own) => getComputedStyle(own).backgroundColor), await colours(page, lamp, [[0.02, 0.02]])];
  expect(ground).not.toBe(below[0]);
  await expect.poll(() => colours(page, lamp, [[0.02, 0.5], [0.02, 0.25], [0.5, 0.04]])).toEqual([below[0], ground, ground]);
  await wear(page, { 'pick-tile-shape': 'asset:ticket' }, '::part(tile-backdrop) { clip-path: inset(0 0 50% 0); }');
  await expect.poll(() => colours(page, lamp, [[0.02, 0.25], [0.5, 0.04], [0.5, 0.94]])).toEqual([ground, ground, below[0]]);
  expect(await lamp.locator('.shaped').count()).toBe(1);

  // a page that may not arrange anything does not hear whose a file is, only that one is somebody else's: the icon of the house stays on the lock, one of somebody else is never on it
  await wear(page, null);
  await expect(icon(lock).locator('.mask')).toHaveCount(1);
  for (const [other, masks] of [[false, 1], [true, 0], [false, 1]] as const) {
    await page.evaluate((other) => {
      const { source } = document.querySelector<App>('mh-app')!.ctx.files;
      const all = (window as unknown as { all?: FileSource['view'] }).all ??= source.view.bind(source);
      Object.assign(source, { view: () => { const now = all(); return { ...now, trash: [], files: now.files.map(({ by: _by, from: _from, claim: _claim, ...file }) => (other ? { ...file, other: true } : file)) }; } });
    }, other);
    // drawn again
    await iconOf(page, 'hall-lock', 'asset:lantern', other);
    await expect(icon(lock).locator('.mask')).toHaveCount(masks);
  }
  await clean();
});

test('in the step with letters, icons and shapes every sample is on one line, and no card is alone on a row', async ({ browser }) => {
  for (const size of [WIDE, PHONE]) {
    const { page, clean } = await example(browser, { size, files: false });
    await page.evaluate(() => document.querySelector<App>('mh-app')!.navigate('theme'));
    await page.locator('mh-theme-panel .style-open').click();
    const step = page.locator('mh-theme-panel mh-style-step');
    await step.locator('mh-letter-cards.text .option').last().scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready);
    await frames(page);
    const samples = await step.locator('mh-letter-cards.text .sample').evaluateAll((all) => all.map((sample) => {
      const words = document.createRange();
      words.selectNodeContents(sample.querySelector('.words') ?? sample);
      return { lines: new Set([...words.getClientRects()].map(({ top }) => Math.round(top))).size, inside: words.getBoundingClientRect().right <= sample.getBoundingClientRect().right + 0.5 };
    }));
    expect(samples).toHaveLength(9);
    expect(samples.filter(({ lines, inside }) => lines !== 1 || !inside)).toEqual([]);
    // of each kind of card: the last one has company, or the whole row
    const rows = await step.evaluate((element) => window.page.all(element.shadowRoot!, '.group').filter((group) => getComputedStyle(group).display === 'grid').map((group) => {
      const cards = [...group.children].map((card) => card.getBoundingClientRect());
      const row = cards.filter(({ top }) => Math.abs(top - cards.at(-1)!.top) < 1);
      return row.length > 1 || row[0]!.width > group.clientWidth - 1;
    }));
    expect(rows.length).toBeGreaterThanOrEqual(6);
    expect(rows).not.toContain(false);
    await clean();
  }
});
