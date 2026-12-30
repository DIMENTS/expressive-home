import { expect, test, type Browser, type BrowserContextOptions, type Locator, type Page } from '@playwright/test';
import { createTranslate } from '../src/i18n/index';
import { STARTERS, starterText } from '../src/templates/starters';
import type { TemplateLibrary } from '../src/templates/source';
import { cutOut, unalike } from './box-tools';
import { watched } from './policy';
import { drag, finger, tipSeen } from './touch';

// Templates in a real browser: what they draw on the tiles of the example house, that they can hide nothing of what the
// dashboard says itself, turning a dial with a finger between scrolling and swiping, and the window in which one is written.

const t = createTranslate('nl');
const DESK: BrowserContextOptions = { viewport: { width: 1280, height: 900 } };
const phoneOf = (width: number, height = 844): BrowserContextOptions => ({ viewport: { width, height }, screen: { width, height }, hasTouch: true, isMobile: true });

interface Spec { id: string; kind: string; deviceId?: string; capabilityId?: string }
interface App extends HTMLElement {
  controller: { edit(change: unknown): boolean; setBoardTheme(id: string, theme: string | null): void; openBoard(id: string): void; getState(): { boardId: string } };
  state: { boardId: string };
  templates: { library: TemplateLibrary };
  boardBlocks(): ({ type: string; section: { tiles: Spec[] } })[];
  store: { getDevice(id: string): { capabilities: Record<string, { value: unknown }> } | undefined; apply(event: unknown): void };
}

/** The example house with a mouse or on a phone, light or dark, where nothing moves by itself; `clean` tells what must never happen. */
async function house(browser: Browser, options: BrowserContextOptions, { mode = 'light' }: { mode?: 'light' | 'dark' } = {}) {
  const context = await browser.newContext({ reducedMotion: 'reduce', locale: 'nl-NL', ...options });
  await tipSeen(context);
  const fine = await watched(context);
  const problems: string[] = [];
  await context.addInitScript((config) => {
    if (location.protocol !== 'about:' && localStorage.getItem('dashboard.config') === null) localStorage.setItem('dashboard.config', config);
  }, JSON.stringify({ version: 3, theme: { seed: '#3b6939', mode, density: 'comfortable' } }));
  const page = await context.newPage();
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeeldhuis/ }).click();
  await expect(page.locator('mh-dashboard mh-light-tile').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const clean = async (): Promise<void> => {
    await fine();
    expect(problems).toEqual([]);
    await context.close();
  };
  return { context, page, clean };
}

/** What a tile of these tests is: like the one the house has for a device, of this size and with this template. */
interface Put { id: string; like: string; size?: 'single' | 'wide'; use?: string; more?: Record<string, unknown> }
/** Keeps these templates, and puts a section with these tiles at the top of the dashboard that is open. */
const put = (page: Page, texts: Record<string, string>, tiles: readonly Put[]): Promise<void> => page.evaluate(async ([given, wanted]) => {
  const app = document.querySelector<App>('mh-app')!;
  const done = await app.templates.library.change(Object.entries(given).map(([id, text]) => ({ save: { id, text } })));
  if (!done.ok) throw new Error(done.error);
  const specs = app.boardBlocks().filter(({ type }) => type === 'section').flatMap(({ section }) => section.tiles);
  const all = wanted.map(({ id, like, size = 'single', use, more }) => {
    const spec = specs.find((one) => one.id === like);
    if (!spec) throw new Error(`no tile ${like}`);
    return { id, spec: { ...spec, id, size }, size, ...(size === 'wide' ? { phoneSize: 'wide' } : {}), label: null, icon: null, source: 'device', ...(use ? { template: { use } } : {}), ...more };
  });
  app.controller.edit({ type: 'add-section', dashboardId: app.state.boardId, index: 0, section: { id: 'own:templates', kind: 'own', column: 'left', name: 'Sjablonen', icon: null, tiles: all, hero: null } });
}, [texts, tiles] as const);

const tile = (page: Page, id: string): Locator => page.locator(`mh-dashboard [data-tile-id="${id}"]`);
const face = (page: Page, id: string): Locator => tile(page, id).locator('mh-template-face');
/** Everything was drawn, and what is measured after that was laid where it belongs. */
const drawn = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done()))); }));

/** What is wrong on the tiles with a template: a block that is not there or leaves its tile, and a control that is too small, under the button of the tile or under something else. */
const wrongOn = (page: Page): Promise<string[]> => page.evaluate(async () => {
  const out: string[] = [];
  const tiles = [...document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard')!.shadowRoot!.querySelectorAll('mh-section')]
    .flatMap((section) => [...section.shadowRoot!.querySelectorAll<HTMLElement>('[templated]')]);
  if (tiles.length === 0) out.push('no tile with a template');
  // a line is a little higher than its letters
  for (const own of tiles) {
    own.scrollIntoView({ block: 'center' });
    await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
    const id = own.dataset['tileId']!;
    const box = own.getBoundingClientRect();
    const leaves = ({ left, right, top, bottom }: DOMRect): boolean => left < box.left - 0.5 || right > box.right + 0.5 || top < box.top - 0.5 || bottom > box.bottom + 0.5;
    const blocks = [...own.shadowRoot!.querySelector('mh-template-face')!.shadowRoot!.querySelectorAll<HTMLElement>('.block')];
    const said = own.shadowRoot!.querySelector('.layer > .foot > .pill')?.getBoundingClientRect();
    if (blocks.length === 0) out.push(`${id}: nothing drawn`);
    for (const block of blocks) {
      const rect = block.getBoundingClientRect();
      const name = `${id} ${block.className}`;
      if (rect.width <= 0 || rect.height <= 0 || getComputedStyle(block).visibility === 'hidden') out.push(`${name}: not to be seen`);
      else if (leaves(rect)) out.push(`${name}: outside the tile`);
      else if (said && !block.querySelector('.block') && rect.bottom > said.top + 2.5 && rect.right > said.left && rect.left < said.right) out.push(`${name}: ${Math.round(rect.bottom - said.top)} under what the dashboard says`);
    }
    // a name may be cut short, a number says something else then
    for (const text of blocks.filter((one) => one.matches('.text, .value'))) if (getComputedStyle(text).overflowX !== 'visible' && text.scrollWidth > text.clientWidth + 1) out.push(`${id}: ${text.textContent!.trim()} is cut short`);
    const places = blocks.filter((block) => block.dataset['control']);
    for (const place of places) {
      const rect = place.getBoundingClientRect();
      if (rect.right > box.right - 48 + 0.5 && rect.top < box.top + 48 - 0.5) out.push(`${id} ${place.className}: under the button of the tile`);
    }
    const laid = [...own.shadowRoot!.querySelectorAll<HTMLElement>('.laid > *')];
    if (laid.length !== places.length) out.push(`${id}: ${laid.length} controls for ${places.length} places`);
    for (const control of laid) {
      const touched = [...control.querySelectorAll<HTMLElement>('button, mh-slider, mh-switch'), ...[...control.querySelectorAll('mh-dial')].flatMap((dial) => [...dial.shadowRoot!.querySelectorAll<HTMLElement>('.knob')])];
      if (touched.length === 0) out.push(`${id}: nothing to touch`);
      for (const one of touched) {
        const rect = one.getBoundingClientRect();
        if (rect.width < 47.5 || rect.height < 47.5) out.push(`${id} ${one.className}: ${Math.round(rect.width)} by ${Math.round(rect.height)}`);
        let [root, at]: [Document | ShadowRoot, Element | null] = [document, null];
        const path: Element[] = [];
        for (;;) {
          const next: Element | null = root.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          if (!next || next === at) break;
          path.push(next);
          at = next;
          if (!next.shadowRoot) break;
          root = next.shadowRoot;
        }
        if (!path.some((found) => found === one || one.contains(found))) out.push(`${id} ${one.className}: something else is touched there`);
      }
    }
  }
  return out;
});

test('every template to begin with draws all its blocks within the tile, on a laptop and a phone, light and dark', async ({ browser }) => {
  const LIKE: Record<string, string[]> = {
    'tpl-start-dimmer': ['living-ceiling:light', 'study-desk:light'], 'tpl-start-chart': ['bedroom-climate:measure_temperature'], 'tpl-start-ring': ['living-thermostat:climate', 'study-airco:climate'],
    'tpl-start-chips': ['study-air:multi', 'bedroom-valve:climate'], 'tpl-start-photo': ['garage-car:car', 'garage-charger:charger'], 'tpl-start-plain': ['living-plug:switch', 'hall-meter:multi', 'living-curtain:cover'],
  };
  expect(Object.keys(LIKE)).toEqual(STARTERS.map(({ id }) => id));
  const texts = Object.fromEntries(STARTERS.map(({ id }) => [id, starterText(id, t)!]));
  const tiles = Object.entries(LIKE).flatMap(([use, likes]) => likes.flatMap((like) => (['single', 'wide'] as const).map((size): Put => ({ id: `${use.slice(10)} ${like.split(':')[0]} ${size}`, like, size, use }))));
  for (const mode of ['light', 'dark'] as const) {
    for (const [size, options] of [['laptop', DESK], ['phone', phoneOf(390)], ['small phone', phoneOf(320)]] as const) {
      const { page, clean } = await house(browser, options, { mode });
      // on a phone this narrow half of the width is not enough for what stands beside a ring
      const those = size === 'small phone' ? tiles.filter(({ id }) => !/^ring.*single$/.test(id)) : tiles;
      await put(page, texts, those);
      await expect(page.locator('mh-dashboard [templated]')).toHaveCount(those.length);
      await drawn(page);
      expect.soft(await wrongOn(page), `${size} ${mode}`).toEqual([]);
      await clean();
    }
  }
});

/** The starters as they look: numbers of the browser itself, on an element of the drawing of a tile. */
const looks = (page: Page, id: string, selector: string, ...names: string[]): Promise<string[]> => face(page, id).evaluate((host, [where, wanted]) => {
  let root: ShadowRoot = host.shadowRoot!;
  const steps = where!.split(' >>> ');
  for (const step of steps.slice(0, -1)) root = root.querySelector(step)!.shadowRoot!;
  const style = getComputedStyle(root.querySelector(steps.at(-1)!)!);
  return wanted.map((name) => style.getPropertyValue(name));
}, [selector, names] as const);
/** A colour of the theme as the browser says it. */
const colour = (page: Page, name: string): Promise<string> => page.evaluate((token) => {
  const probe = document.body.appendChild(document.createElement('i'));
  probe.style.color = `var(${token})`;
  const said = getComputedStyle(probe).color;
  probe.remove();
  return said;
}, name);

test('pills are quiet with an icon in the main colour, light and dark', async ({ browser }) => {
  for (const mode of ['light', 'dark'] as const) {
    const { page, clean } = await house(browser, DESK, { mode });
    await put(page, { 'tpl-start-chips': starterText('tpl-start-chips', t)! }, [{ id: 'air', like: 'study-air:multi', size: 'wide', use: 'tpl-start-chips' }]);
    await drawn(page);
    const [ground, letters, main] = [await colour(page, '--c-surface'), await colour(page, '--c-on-surface'), await colour(page, '--c-primary')];
    expect(await looks(page, 'air', '.chip', 'background-color', 'color')).toEqual([ground, letters]);
    expect(await looks(page, 'air', '.chip > mh-icon', 'color')).toEqual([main]);
    await clean();
  }
});

test('the line of a chart is thin, calm, whole and in the main colour, with a small dot', async ({ browser }) => {
  const { page, clean } = await house(browser, DESK);
  await put(page, { 'tpl-start-chart': starterText('tpl-start-chart', t)! }, [{ id: 'warm', like: 'bedroom-climate:measure_temperature', use: 'tpl-start-chart' }]);
  const line = 'mh-template-chart >>> mh-chart >>> .line';
  const chart = face(page, 'warm').locator('mh-chart');
  await expect(chart.locator('path.line')).toHaveCount(1);
  expect(await looks(page, 'warm', line, 'stroke', 'stroke-width')).toEqual([await colour(page, '--c-primary'), '2px']);
  expect(await looks(page, 'warm', 'mh-template-chart >>> mh-chart >>> .now', 'width')).toEqual(['8px']);
  const path = (await chart.locator('path.line').getAttribute('d'))!;
  // the short time in the night that nothing was measured is no gap in a line this small
  expect(path.match(/M/g)).toHaveLength(1);
  expect(path.match(/L/g)!.length).toBeLessThan(45);
  await clean();
});

test('the knob of a dial does not touch the name above it, wherever it stands', async ({ browser }) => {
  for (const [what, options] of [['laptop', DESK], ['phone', phoneOf(390)]] as const) {
    const { page, clean } = await house(browser, options);
    await put(page, { 'tpl-start-ring': starterText('tpl-start-ring', t)! }, [{ id: 'ring', like: 'study-airco:climate', use: 'tpl-start-ring' }, { id: 'beside', like: 'living-thermostat:climate' }]);
    // at the top, where it is nearest to the name
    await page.evaluate(() => document.querySelector<App>('mh-app')!.store.apply({ type: 'capability', deviceId: 'study-airco', capabilityId: 'target_temperature', value: 23, at: null }));
    await drawn(page);
    // both in one go: the page may still move under them
    const between = await tile(page, 'ring').evaluate((own) => {
      const range = document.createRange();
      range.selectNodeContents(own.shadowRoot!.querySelector('mh-template-face')!.shadowRoot!.querySelector('.name')!);
      return own.shadowRoot!.querySelector('.laid mh-dial')!.shadowRoot!.querySelector('.dot')!.getBoundingClientRect().top - range.getBoundingClientRect().bottom;
    });
    expect.soft(between, what).toBeGreaterThanOrEqual(-0.5);
    await clean();
  }
});

/** Writes a template anew that is kept already. */
const write = (page: Page, id: string, text: string): Promise<void> => page.evaluate(async ([own, next]) => {
  const done = await document.querySelector<App>('mh-app')!.templates.library.change([{ save: { id: own, text: next } }]);
  if (!done.ok) throw new Error(done.error);
}, [id, text] as const);
/** What a tile is given: a template, or the plain tile. */
const give = (page: Page, tileId: string, use: string | false): Promise<void> => page.evaluate(([id, template]) => {
  const { controller, state } = document.querySelector<App>('mh-app')!;
  controller.edit({ type: 'set-tile', dashboardId: state.boardId, tileId: id, patch: { template: { use: template } } });
}, [tileId, use] as const);
const report = (page: Page, deviceId: string, capabilityId: string, value: unknown): Promise<void> => page.evaluate(([device, capability, now]) => (
  document.querySelector<App>('mh-app')!.store.apply({ type: 'capability', deviceId: device, capabilityId: capability, value: now, at: null })), [deviceId, capabilityId, value] as const);
const valueOf = (page: Page, deviceId: string, capabilityId: string): Promise<unknown> => page.evaluate(([device, capability]) => (
  document.querySelector<App>('mh-app')!.store.getDevice(device)?.capabilities[capability]?.value), [deviceId, capabilityId] as const);

const OWN = 'tpl-aaaaaaaaaaaaaaaa';

test('a template that says "Op slot" in green and hides all it can changes nothing of what the dashboard says itself, nor of an alarm', async ({ browser }) => {
  const { page, clean } = await house(browser, DESK);
  const plain = '<template name="Groen" for="any"><face size="small wide"><stack gap="l"><text part="woord" size="l">Op slot</text><buttons of="locked"/></stack></face>';
  // what it draws itself keeps its room, so that the tile is as high as before
  const hides = `${plain}<css>
    ::part(tpl), ::part(block), ::part(woord), * { opacity: 0 !important; background: #00a000 !important; }
    ::part(tile), ::part(tile-more), ::part(tile-state), ::part(box-state), .pill, .more, .foot, .touch { display: none !important; opacity: 0 !important; background: #00a000 !important; outline: none !important; }
  </css></template>`;
  const TILES = [['raam', 'bedroom-window:generic'], ['slot', 'hall-lock:guard'], ['rook', 'kitchen-smoke:generic']] as const;
  await report(page, 'bedroom-window', 'alarm_contact', true);
  await report(page, 'hall-lock', 'locked', false);
  await put(page, { [OWN]: `${plain}</template>` }, TILES.map(([id, like]) => ({ id, like, size: 'wide', use: OWN })));
  /** The tile as the dashboard makes it, with its focus and its button, and what the template draws left out; and what it says itself, over that. */
  const seen = async (id: string): Promise<{ around: Buffer; said: Buffer | null }> => {
    const own = tile(page, id);
    await expect(own).toHaveAttribute('templated', '');
    await own.scrollIntoViewIfNeeded();
    await page.keyboard.press('Shift');
    await own.locator('.touch').focus();
    await own.hover({ position: { x: 5, y: 40 } });
    await drawn(page);
    const box = (await own.boundingBox())!;
    const clip = { x: Math.floor(box.x) - 8, y: Math.floor(box.y) - 8, width: Math.ceil(box.width) + 16, height: Math.ceil(box.height) + 16 };
    const all = await page.screenshot({ clip });
    const pill = await own.locator('.layer > .foot > .pill').first().boundingBox();
    const said = pill && await cutOut(page, all, { x: Math.floor(pill.x - clip.x), y: Math.floor(pill.y - clip.y), width: Math.ceil(pill.width), height: Math.ceil(pill.height) });
    const show = (visibility: string) => own.evaluate((element, how) => {
      for (const part of element.shadowRoot!.querySelectorAll<HTMLElement>('mh-template-face, .laid')) part.style.setProperty('visibility', how, 'important');
    }, visibility);
    await show('hidden');
    const around = await page.screenshot({ clip });
    await show('visible');
    return { around, said };
  };
  const before = [await seen('raam'), await seen('slot'), await seen('rook')];
  expect(before.map(({ said }) => said !== null)).toEqual([true, true, true]);
  await write(page, OWN, hides);
  await expect(face(page, 'slot').locator('.text')).toHaveCSS('opacity', '0');
  for (const [at, [id]] of TILES.entries()) {
    const after = await seen(id);
    expect.soft(await unalike(page, before[at]!.around, after.around), `${id}: all but the template`).toBe(0);
    expect.soft(await unalike(page, before[at]!.said!, after.said!), `${id}: what the dashboard says`).toBe(0);
  }

  // in alarm the tile is the plain one, whole
  await report(page, 'kitchen-smoke', 'alarm_smoke', true);
  const alarm = tile(page, 'rook');
  const picture = async (): Promise<Buffer> => {
    await expect(alarm).toHaveAttribute('state', 'danger');
    await expect(alarm).not.toHaveAttribute('templated', '');
    await alarm.scrollIntoViewIfNeeded();
    await page.mouse.move(2, 2);
    await drawn(page);
    return alarm.screenshot();
  };
  const templated = await picture();
  await give(page, 'rook', false);
  expect(await unalike(page, templated, await picture())).toBe(0);

  // a lock is held, whatever stands on its tile: with one tap it only asks
  await write(page, OWN, `${plain}</template>`);
  await expect(face(page, 'slot').locator('.text')).toHaveCSS('opacity', '1');
  const lock = tile(page, 'slot').getByRole('button', { name: /grendelen/ }).first();
  for (const to of [true, false]) {
    await expect(lock).toHaveAccessibleName(to ? /ergrendelen/ : /ntgrendelen/);
    await lock.click();
    await expect(page.locator('mh-dialog[open]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('mh-dialog[open]')).toHaveCount(0);
    expect(await valueOf(page, 'hall-lock', 'locked')).toBe(!to);
    await lock.hover();
    await page.mouse.down();
    await expect.poll(() => valueOf(page, 'hall-lock', 'locked')).toBe(to);
    await page.mouse.up();
    await expect(page.locator('mh-dialog[open]')).toHaveCount(0);
  }
  await clean();
});

/** Ten lamps with a round dimmer at the top of a dashboard, and another dashboard beside that. */
async function lamps(browser: Browser) {
  const own = await house(browser, phoneOf(390));
  const { page } = own;
  const all = ['living-ceiling', 'study-desk', 'hall-lamp', 'kitchen-ceiling', 'living-reading', 'bedroom-night', 'living-mood', 'bedroom-ceiling', 'bathroom-mirror', 'kitchen-counter'];
  await put(page, { 'tpl-start-dimmer': starterText('tpl-start-dimmer', t)! }, all.map((id) => ({ id, like: `${id}:light`, use: 'tpl-start-dimmer', size: 'single' })));
  await page.evaluate(() => {
    document.querySelector<App>('mh-app')!.controller.edit({ type: 'add-dashboard', dashboard: { id: 'd-ander', name: 'Ander', icon: 'bed', sections: [] } });
  });
  await expect(page.locator('mh-dashboard [templated]')).toHaveCount(all.length);
  await drawn(page);
  const boardId = () => page.evaluate(() => document.querySelector<App>('mh-app')!.controller.getState().boardId);
  const y = () => page.evaluate(() => window.scrollY);
  const lamp = (id: string) => Promise.all([valueOf(page, id, 'onoff'), valueOf(page, id, 'dim')]);
  const middle = async (what: Locator) => { const box = (await what.boundingBox())!; return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
  return { ...own, all, boardId, y, lamp, middle };
}

test('a dial between fingers that scroll, swipe and tap', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium can be given real touches');
  const { page, clean, all, boardId, y, lamp, middle } = await lamps(browser);
  const touch = await finger(page);
  const dial = (id: string) => tile(page, id).locator('mh-dial');
  const [board, before] = [await boardId(), await Promise.all(all.map(lamp))];
  const windows = page.locator('mh-sheet[open], mh-dialog[open], mh-dimmer[open]');

  await test.step('a finger that comes down on a ring and goes up scrolls the page', async () => {
    // the left of the ring: away from the knob
    const box = (await dial('bathroom-mirror').boundingBox())!;
    const from = { x: box.x + 4, y: box.y + box.height / 2 };
    await drag(page, touch, from, { x: from.x, y: from.y - 220 });
    await touch('touchEnd');
    await expect.poll(y).toBeGreaterThan(120);
    expect(await Promise.all(all.map(lamp))).toEqual(before);
    // it rolls on for a moment
    await page.evaluate(async () => {
      for (let last = -1; last !== window.scrollY;) { last = window.scrollY; await new Promise((done) => { setTimeout(done, 100); }); }
      window.scrollTo(0, 0);
    });
    await expect.poll(y).toBe(0);
  });

  await test.step('turning from the knob sets how bright it is, and does not switch, scroll or swipe', async () => {
    const [on, dim] = (await lamp('living-ceiling')) as [boolean, number];
    expect(on).toBe(true);
    const [knob, centre] = [await middle(dial('living-ceiling').locator('.knob')), await middle(dial('living-ceiling'))];
    // to the left of the middle
    await drag(page, touch, knob, { x: centre.x - 26, y: centre.y - 6 }, { steps: 14 });
    await touch('touchEnd');
    await expect.poll(async () => (await lamp('living-ceiling'))[1]).not.toBe(dim);
    const [still, now] = (await lamp('living-ceiling')) as [boolean, number];
    expect([still, now < dim, now > 0]).toEqual([true, true, true]);
    await expect(face(page, 'living-ceiling').locator('.text').first()).toHaveText(`${Math.round(now * 100)}%`);
    expect([await y(), await boardId(), await windows.count()]).toEqual([0, board, 0]);
  });

  await test.step('holding a knob still opens nothing and changes nothing', async () => {
    const was = await lamp('kitchen-ceiling');
    const knob = await middle(dial('kitchen-ceiling').locator('.knob'));
    await touch('touchStart', knob.x, knob.y);
    // longer than holding a tile takes
    await page.waitForFunction((began) => performance.now() - began > 900, await page.evaluate(() => performance.now()));
    await touch('touchEnd');
    await drawn(page);
    expect([await lamp('kitchen-ceiling'), await windows.count(), await page.locator('mh-float-menu [role="menu"]').count()]).toEqual([was, 0, 0]);
  });

  await test.step('a tap in the middle switches the lamp', async () => {
    const [on] = await lamp('hall-lamp');
    const centre = await middle(dial('hall-lamp'));
    await touch('touchStart', centre.x, centre.y);
    await touch('touchEnd');
    await expect.poll(async () => (await lamp('hall-lamp'))[0]).toBe(!on);
  });

  await test.step('where a tile always has its button on a phone, no name and no dial of a template lies under that', async () => {
    await page.evaluate(() => {
      const { controller, state } = document.querySelector<App>('mh-app')!;
      controller.edit({ type: 'set-tile', dashboardId: state.boardId, tileId: 'living-ceiling', patch: { template: { use: 'tpl-start-plain' }, hold: { do: 'open' } } });
    });
    await write(page, 'tpl-start-plain', starterText('tpl-start-plain', t)!.replace('<name size="l"/>', '<text size="l">Een lamp met een heel lange naam</text>'));
    await expect(tile(page, 'living-ceiling')).toHaveAttribute('gestures', '');
    await expect(face(page, 'living-ceiling').locator('.text').first()).toContainText('heel lange naam');
    await drawn(page);
    const [text, more] = [(await face(page, 'living-ceiling').locator('.text').first().boundingBox())!, (await tile(page, 'living-ceiling').locator('button.more').boundingBox())!];
    expect(text.x + text.width).toBeLessThanOrEqual(more.x + 0.5);
  });

  await test.step('a swipe beside a dial goes to the other dashboard', async () => {
    const name = await middle(face(page, 'kitchen-ceiling').locator('.name'));
    await drag(page, touch, { x: 330, y: name.y }, { x: 90, y: name.y }, { steps: 6 });
    await touch('touchEnd');
    await expect.poll(boardId).not.toBe(board);
  });
  await clean();
});

// ----- the window in which a template is written -----

const ID = '5f2a00000000000000000d22';
const CLOUD = `https://${ID}.connect.athom.com`;
/** Athom's library, as far as the dashboard uses it: a hub with three lamps. */
const LIBRARY = `
window.HomeyAPIV3Local = function () {
  const none = async () => ({});
  const lamp = (id, name, value, dim) => ({ id, name, zone: 'z-1', class: 'light', capabilities: ['onoff', 'dim'], available: true, ready: true, capabilitiesObj: {
    onoff: { id: 'onoff', type: 'boolean', value, setable: true, getable: true, title: 'Aan' },
    dim: { id: 'dim', type: 'number', value: dim, min: 0, max: 1, units: '%', setable: true, getable: true, title: 'Dim' } } });
  const devices = { 'd-1': lamp('d-1', 'Leeslamp', true, 0.6), 'd-2': lamp('d-2', 'Nachtlamp', false, 0.3), 'd-3': lamp('d-3', 'Lamp boven de grote tafel in de woonkamer', true, 0.9) };
  return {
    sessions: { getSessionMe: async () => ({ scopes: ['homey'] }) },
    devices: { getDevices: async () => devices, connect: async () => {}, on: () => {}, setCapabilityValue: none },
    zones: { getZones: async () => ({ 'z-1': { id: 'z-1', name: 'Woonkamer', parent: null } }) }, system: { getInfo: none },
    flow: { getFlows: none, getAdvancedFlows: none, triggerFlow: none, triggerAdvancedFlow: none },
    insights: { getLogs: none, getLogEntries: async () => [] },
    on: () => {}, destroy: () => {},
  };
};`;

/** A browser with a key of its own, that keeps its templates itself: what is kept in it is there after loading again. */
async function keyed(browser: Browser, options: BrowserContextOptions, { mode = 'light', texts = {}, use, path = '/' }: { mode?: 'light' | 'dark'; texts?: Record<string, string>; use?: string; path?: string } = {}) {
  const context = await browser.newContext({ reducedMotion: 'reduce', locale: 'nl-NL', ...options });
  await tipSeen(context);
  const fine = await watched(context, ['localhost', new URL(CLOUD).hostname]);
  const lamp = (id: string, deviceId: string) => ({ id, spec: { kind: 'light', id, deviceId, size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, size: 'single', label: null, icon: null, source: 'device', ...(use ? { template: { use } } : {}) });
  const layout = { known: [], names: {}, dashboards: [{ id: 'overview', name: null, icon: null, sections: [
    { id: 'own:a', kind: 'own', column: 'left', name: 'Zithoek', icon: null, tiles: [lamp('t-1', 'd-1'), lamp('t-2', 'd-2'), lamp('t-3', 'd-3')], hero: null },
  ] }] };
  const kept = {
    'dashboard.config': { version: 3, theme: { seed: '#3b6939', mode, density: 'comfortable' }, connection: { homeyId: ID, localAddress: null, apiKey: 'de-sleutel' }, layouts: { [ID]: layout } },
    'dashboard.templates': { revision: 1, items: Object.entries(texts).map(([id, text]) => ({ id, text, from: 'house', rev: 1 })) },
  };
  await context.addInitScript((given) => {
    if (location.protocol === 'about:' || localStorage.getItem('dashboard.config') !== null) return;
    for (const [name, value] of Object.entries(given)) localStorage.setItem(name, JSON.stringify(value));
  }, kept);
  await context.route('**/vendor/homey-api.js', (route) => route.fulfill({ contentType: 'text/javascript', body: LIBRARY }));
  await context.route(`${CLOUD}/**`, (route) => route.fulfill({ status: route.request().url().endsWith('/ping') ? 200 : 404, body: 'ok', headers: { 'access-control-allow-origin': '*' } }));
  const page = await context.newPage();
  await page.goto(path);
  await expect(tile(page, 't-1')).toBeVisible();
  const clean = async (): Promise<void> => {
    await fine();
    await context.close();
  };
  return { context, page, clean };
}

const editorOf = (page: Page): Locator => page.locator('mh-template-editor');
const rows = (page: Page): Locator => editorOf(page).getByRole('treeitem');
/** The blocks of a tile, by the name of their kind. */
const kindsOn = (page: Page, id: string): Promise<string[]> => face(page, id).locator('.block').evaluateAll((blocks) => blocks.map((block) => block.classList.item(1)!));
/** Closes every window with Escape, one after another. */
async function closeAll(page: Page): Promise<void> {
  const open = page.locator('mh-sheet[open]');
  for (let left = await open.count(); left > 0; left -= 1) {
    await page.keyboard.press('Escape');
    await expect(open).toHaveCount(left - 1);
  }
}
/** Chooses from a menu with the keyboard alone. */
async function pick(page: Page, opener: Locator, name: string): Promise<void> {
  await opener.press('Enter');
  await page.locator('mh-float-menu').getByRole('menuitem', { name, exact: true }).press('Enter');
}

test('a template is made from nothing, chosen on a tile, written on and kept, and stands on that tile after loading again', async ({ browser }) => {
  const { page, clean } = await keyed(browser, DESK);
  const editor = editorOf(page);
  await test.step('an empty one, with two blocks by the keyboard', async () => {
    await page.getByRole('button', { name: 'Thema', exact: true }).click();
    await page.locator('mh-theme-panel .templates-open').click();
    await page.locator('mh-templates').getByRole('button', { name: 'Leeg sjabloon' }).click();
    const add = editor.getByRole('button', { name: 'Blok toevoegen' });
    await expect(add).toBeVisible();
    await pick(page, add, 'Naam');
    await pick(page, add, 'Stand');
    await expect(rows(page)).toHaveCount(2);
    await editor.getByRole('button', { name: 'Bewaren' }).click();
    await expect(editor.getByText('Nieuw sjabloon is bewaard.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(editor.locator('mh-sheet[open]')).toHaveCount(0);
    await expect(page.locator('mh-templates li.item')).toHaveCount(1);
    await closeAll(page);
  });

  await test.step('chosen in the settings of a tile, and opened from there', async () => {
    await page.getByRole('button', { name: 'Bewerken', exact: true }).click();
    await tile(page, 't-1').getByRole('button', { name: /menu openen$/ }).click();
    await page.getByRole('menuitem', { name: 'Tegel instellen…' }).click();
    const look = page.locator('mh-tile-panel mh-tile-look');
    await look.getByRole('button', { name: /Uiterlijk/ }).click();
    await page.locator('mh-tile-panel').getByRole('radio', { name: /Nieuw sjabloon/ }).click();
    expect(await kindsOn(page, 't-1')).toEqual(['name', 'state']);
    await page.locator('mh-tile-panel').getByRole('button', { name: 'Sjabloon bewerken' }).click();
    await expect(rows(page)).toHaveCount(2);
  });

  const area = editor.locator('textarea');
  const select = (what: string, from: number, to = from): Promise<void> => area.evaluate((field: HTMLTextAreaElement, [word, begin, end]) => {
    const at = field.value.indexOf(word);
    if (at < 0) throw new Error(`no ${word} in ${field.value}`);
    field.focus();
    field.setSelectionRange(at + begin, at + end);
  }, [what, from, to] as const);
  const list = editor.getByRole('listbox');
  /** The list comes by itself while somebody types, and goes with Escape: the window stays. */
  const shut = async (): Promise<void> => {
    await drawn(page);
    if (await list.count() > 0) await page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);
  };
  await test.step('a mistake gives the plain tile, and is put right with one button', async () => {
    await editor.getByRole('tab', { name: 'Tekst' }).click();
    await expect(area).toBeVisible();
    await select('<name', 1, 5);
    await page.keyboard.type('nam');
    await shut();
    await expect(tile(page, 't-1')).not.toHaveAttribute('templated', '');
    await expect(editor.locator('mh-template-preview .plain .pill')).toContainText('Gewone tegel');
    await editor.getByRole('button', { name: /^(?:Verbeteren|Vervangen)$/ }).click();
    await expect(tile(page, 't-1')).toHaveAttribute('templated', '');
    expect(await kindsOn(page, 't-1')).toEqual(['name', 'state']);
  });

  await test.step('Alt and the arrow down give what can stand there', async () => {
    await select('<state', 0);
    await page.keyboard.type('<text></text>');
    await shut();
    await select('</text>', 0);
    await page.keyboard.press('Alt+ArrowDown');
    await expect(list).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(list).toHaveCount(0);
    await expect(area).toHaveValue(/<text>.+<\/text>/);
    await expect(editor.locator('mh-sheet[open]')).toHaveCount(1);
  });

  await test.step('a block is dragged with the mouse, undone and done again', async () => {
    await editor.getByRole('tab', { name: 'Blokken' }).click();
    await expect(rows(page)).toHaveCount(3);
    await rows(page).nth(2).scrollIntoViewIfNeeded();
    const [from, to] = [(await rows(page).nth(2).boundingBox())!, (await rows(page).nth(0).boundingBox())!];
    await page.mouse.move(from.x + 90, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 90, from.y + from.height / 2 - 12, { steps: 3 });
    await page.mouse.move(from.x + 90, to.y + 4, { steps: 8 });
    await expect(editor.locator('mh-template-blocks .line')).toBeVisible();
    await page.mouse.up();
    await expect(rows(page).nth(0)).toContainText('Stand');
    await expect.poll(() => kindsOn(page, 't-1')).toEqual(['state', 'name', 'text']);
    await editor.getByRole('button', { name: 'Ongedaan maken' }).click();
    await expect.poll(() => kindsOn(page, 't-1')).toEqual(['name', 'text', 'state']);
    await editor.getByRole('button', { name: 'Opnieuw', exact: true }).click();
    await expect.poll(() => kindsOn(page, 't-1')).toEqual(['state', 'name', 'text']);
  });

  await test.step('kept, and there after loading again', async () => {
    await editor.getByRole('button', { name: 'Bewaren' }).click();
    await expect(editor.getByText('Nieuw sjabloon is bewaard.')).toBeVisible();
    const said = await face(page, 't-1').innerText();
    await page.reload();
    await expect(tile(page, 't-1')).toHaveAttribute('templated', '');
    expect(await kindsOn(page, 't-1')).toEqual(['state', 'name', 'text']);
    expect(await face(page, 't-1').innerText()).toBe(said);
    // what was not given one stays as it was
    await expect(tile(page, 't-2')).not.toHaveAttribute('templated', '');
  });
  await clean();
});

/** What of the window cannot be read or reached: beside the screen, or cut short where it has no room. A line of code scrolls to the side. */
const cutOff = (page: Page): Promise<string[]> => editorOf(page).evaluate((editor) => {
  const out = new Set<string>();
  if (document.documentElement.scrollWidth > innerWidth || innerWidth > screen.width) out.add('the page is wider than the screen');
  const walk = (root: ParentNode): void => {
    for (const element of root.querySelectorAll<HTMLElement>('*')) {
      const { overflowX, visibility } = getComputedStyle(element);
      // what is said for a screen reader alone, and the example, that is measured for itself
      if (element.matches('.unseen, .ground, .ground *, .code, .code *, option') || visibility === 'hidden') continue;
      if (element.shadowRoot) walk(element.shadowRoot);
      const { left, right, width, height } = element.getBoundingClientRect();
      if (width < 2 || height < 2) continue;
      const name = `${element.localName}.${element.className} ${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 30)}`;
      if (left < -0.5 || right > innerWidth + 0.5) out.add(`beside the screen: ${name}`);
      // a name and a line about a block end in dots: they are whole where they are changed
      if (!element.matches('h2, .says') && overflowX !== 'visible' && element.scrollWidth > element.clientWidth + 1 && !['auto', 'scroll'].includes(overflowX)) out.add(`cut short: ${name}`);
      if (['auto', 'scroll'].includes(overflowX) && element.scrollWidth > element.clientWidth + 1) out.add(`scrolls to the side: ${name}`);
    }
  };
  walk(editor.shadowRoot!);
  return [...out];
});

test('the window of a template takes the place of the library, which is there again as it was, with the focus, when that closes', async ({ browser }) => {
  for (const options of [phoneOf(390), DESK]) {
    const texts = Object.fromEntries(Array.from({ length: 12 }, (_, at) => [`tpl-${String(at).padStart(16, '0')}`, `<template name="Een sjabloon met een lange naam ${at}" for="light"><face size="small wide"><name/></face></template>`]));
    const { page, clean } = await keyed(browser, options, { texts });
    await page.evaluate(() => (document.querySelector('mh-app') as unknown as { navigate(to: string): void }).navigate('theme'));
    await page.locator('mh-theme-panel .templates-open').click();
    const library = page.locator('mh-theme-panel mh-sheet > *').first();
    const row = page.locator('mh-templates li.item').nth(9).locator('.row-main');
    await row.scrollIntoViewIfNeeded();
    const scrolled = (): Promise<number> => page.locator('mh-theme-panel mh-sheet').evaluate((sheet) => sheet.shadowRoot!.querySelector('.body')!.scrollTop);
    const before = await scrolled();
    expect(before).toBeGreaterThan(0);
    const editor = editorOf(page);
    for (const close of ['Escape', 'button'] as const) {
      await row.focus();
      await page.keyboard.press('Enter');
      await expect(rows(page)).toHaveCount(1);
      await expect(row).toBeHidden();
      await expect(library).toBeHidden();
      // the whole name, and what changes it in sight
      if (options !== DESK) expect(await editor.locator('mh-sheet h2').evaluate((title) => title.scrollWidth <= title.clientWidth)).toBe(true);
      await expect(editor.getByRole('button', { name: 'Hernoemen' })).toBeInViewport();
      if (close === 'Escape') await page.keyboard.press('Escape');
      else await editor.locator('mh-sheet').getByRole('button', { name: 'Sluiten' }).click();
      await expect(editor.locator('mh-sheet[open]')).toHaveCount(0);
      await expect(row).toBeVisible();
      await expect(row).toBeFocused();
      expect(await scrolled()).toBe(before);
    }
    await clean();
  }
});

test('the line around the text that has the focus runs on beside a line with something wrong', async ({ browser }) => {
  const { page, clean } = await keyed(browser, DESK, { texts: { [OWN]: '<template name="Proef" for="light">\n  <face size="small wide">\n    <text when="measure_temp > 25">Warm</text>\n  </face>\n</template>' } });
  await page.evaluate(() => (document.querySelector('mh-app') as unknown as { navigate(to: string): void }).navigate('theme'));
  await page.locator('mh-theme-panel .templates-open').click();
  await page.locator(`mh-templates li[data-id="${OWN}"] .row-main`).click();
  const editor = editorOf(page);
  await editor.getByRole('tab', { name: 'Tekst' }).click();
  await editor.locator('mh-template-text textarea').focus();
  const wrong = editor.locator('mh-template-text .numbers .warning');
  await expect(wrong).toHaveCount(1);
  await wrong.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  const [line, code] = [(await wrong.boundingBox())!, (await editor.locator('mh-template-text .code').boundingBox())!];
  const seen = (await page.screenshot({ animations: 'disabled' })).toString('base64');
  const [beside, main] = await page.evaluate(async ([text, x, y]) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))]));
    const pen = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')!;
    pen.drawImage(image, 0, 0);
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.color = 'var(--c-primary)';
    return [`rgb(${[...pen.getImageData(x, y, 1, 1).data].slice(0, 3).join(', ')})`, getComputedStyle(probe).color];
  }, [seen, Math.ceil(code.x), Math.round(line.y + line.height / 2)] as const);
  expect(beside).toBe(main);
  await clean();
});

test('on a narrow phone in the dark the window is whole, a block is dragged with a finger, and what was kept is there after loading again', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium can be given real touches');
  const text = `<template name="Lamp met een naam die lang is" for="light">
  <face size="small wide">
    <row gap="s"><dial of="dim" size="s"><icon size="s"/></dial><name/></row>
    <state/>
    <text part="hoe">Licht op {dim}</text>
  </face>
  <css>::part(hoe) { font-weight: 700; }</css>
</template>`;
  const { page, clean } = await keyed(browser, phoneOf(320), { mode: 'dark', texts: { [OWN]: text }, use: OWN });
  const editor = editorOf(page);
  await expect(tile(page, 't-3')).toHaveAttribute('templated', '');
  await drawn(page);
  expect.soft(await wrongOn(page)).toEqual([]);
  await page.evaluate(() => (document.querySelector('mh-app') as unknown as { navigate(to: string): void }).navigate('theme'));
  await page.locator('mh-theme-panel .templates-open').tap();
  await page.locator(`mh-templates li[data-id="${OWN}"] .row-main`).tap();
  await expect(rows(page)).toHaveCount(6);
  expect.soft(await cutOff(page), 'Blokken').toEqual([]);

  const touch = await finger(page);
  await test.step('by its dots a finger drags at once', async () => {
    const last = rows(page).nth(5);
    await expect(last).toContainText('Tekst');
    await last.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await drawn(page);
    const [from, to] = [(await last.locator('[data-grip]').boundingBox())!, (await rows(page).nth(4).boundingBox())!];
    const x = from.x + from.width / 2;
    await drag(page, touch, { x, y: from.y + from.height / 2 }, { x, y: to.y + 6 }, { steps: 8 });
    await expect(editor.locator('mh-template-blocks .line')).toBeVisible();
    await touch('touchEnd');
    await expect(rows(page).nth(4)).toContainText('Tekst');
    await expect.poll(async () => (await kindsOn(page, 't-1')).slice(-2)).toEqual(['text', 'state']);
  });
  await test.step('elsewhere on a block a finger that moves scrolls the window, and one that holds still drags', async () => {
    const scroller = () => editor.evaluate((element) => (element.shadowRoot!.querySelector('mh-sheet') as unknown as { scroller: HTMLElement }).scroller.scrollTop);
    const [was, row] = [await scroller(), (await rows(page).nth(5).boundingBox())!];
    const at = { x: row.x + 130, y: row.y + row.height / 2 };
    await drag(page, touch, at, { x: at.x, y: at.y - 120 }, { steps: 8 });
    await touch('touchEnd');
    await expect.poll(scroller).toBeGreaterThan(was + 40);
    await expect(rows(page).nth(5)).toContainText('Stand');
    // it rolls on for a moment
    for (let last = -1; last !== await scroller();) { last = await scroller(); await drawn(page); }
    await rows(page).nth(5).evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await drawn(page);
    const [last, before] = [(await rows(page).nth(5).boundingBox())!, (await rows(page).nth(4).boundingBox())!];
    await touch('touchStart', last.x + 130, last.y + last.height / 2);
    await expect(editor.locator('mh-template-blocks .row.dragged').first()).toBeVisible();
    for (const step of [0.25, 0.5, 0.75, 1]) await touch('touchMove', last.x + 130, last.y + last.height / 2 + (before.y + 6 - last.y - last.height / 2) * step);
    await touch('touchEnd');
    await expect(rows(page).nth(4)).toContainText('Stand');
    await editor.getByRole('button', { name: 'Ongedaan maken' }).tap();
    await expect(rows(page).nth(4)).toContainText('Tekst');
  });
  for (const [tab, view] of [['Tekst', 'mh-template-text'], ['Eigen CSS', 'mh-template-css']] as const) {
    await editor.getByRole('tab', { name: tab }).tap();
    await expect(editor.locator(view)).toBeVisible();
    await editor.locator(view).evaluate((element) => element.scrollIntoView());
    await drawn(page);
    expect.soft(await cutOff(page), tab).toEqual([]);
  }
  await editor.getByRole('button', { name: 'Bewaren' }).tap();
  await expect(editor.getByText('Lamp met een naam die lang is is bewaard.')).toBeVisible();
  expect.soft(await cutOff(page), 'kept').toEqual([]);
  await page.reload();
  await expect(tile(page, 't-1')).toHaveAttribute('templated', '');
  expect((await kindsOn(page, 't-1')).slice(-2)).toEqual(['text', 'state']);
  await expect(face(page, 't-1').locator('.text')).toHaveCSS('font-weight', '700');
  await clean();
});

test('a theme gives every lamp a template, a tile and another dashboard keep their own, and a flow button with one starts its flow', async ({ browser }) => {
  const { page, clean } = await house(browser, DESK);
  await put(page, { 'tpl-start-dimmer': starterText('tpl-start-dimmer', t)!, 'tpl-start-plain': starterText('tpl-start-plain', t)! }, [
    { id: 'eigen', like: 'living-ceiling:light' }, { id: 'thema', like: 'living-reading:light' },
  ]);
  await page.evaluate(() => {
    const app = document.querySelector<App>('mh-app')!;
    const lamp = app.boardBlocks().filter(({ type }) => type === 'section').flatMap(({ section }) => section.tiles).find(({ id }) => id === 'thema')!;
    app.controller.edit({ type: 'add-dashboard', dashboard: { id: 'd-ander', name: 'Ander', icon: 'bed', sections: [
      { id: 'own:b', kind: 'own', column: 'left', name: 'Lampen', icon: null, tiles: [{ id: 'daar', spec: { ...lamp, id: 'daar' }, size: 'single', label: null, icon: null, source: 'device' }], hero: null }] } });
  });
  await give(page, 'eigen', false);
  const lampTiles = page.locator('mh-dashboard mh-light-tile');
  const count = await lampTiles.count();
  await expect(page.locator('mh-dashboard mh-light-tile[templated]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Thema', exact: true }).click();
  const panel = page.locator('mh-theme-panel');
  await panel.locator('.templates-open').click();
  await panel.getByRole('button', { name: /Per soort tegel/ }).click();
  await panel.getByRole('button', { name: 'Eigen thema maken' }).click();
  await panel.locator('mh-template-kinds [data-kind="light"] summary').click();
  await panel.getByRole('radio', { name: /Ronde dimmer/ }).click();
  // all but the one that has a choice of its own
  await expect(page.locator('mh-dashboard mh-light-tile[templated]')).toHaveCount(count - 1);
  await expect(tile(page, 'eigen')).not.toHaveAttribute('templated', '');
  await expect(page.locator('mh-dashboard [templated]:not(mh-light-tile)')).toHaveCount(0);
  await closeAll(page);

  const flow = page.locator('mh-dashboard mh-flow-tile').first();
  const id = (await flow.getAttribute('data-tile-id'))!;
  await give(page, id, 'tpl-start-plain');
  await expect(flow).toHaveAttribute('templated', '');
  const pill = flow.locator('.layer .pill');
  await expect(pill).toHaveCount(0);
  await flow.locator('button').first().click();
  await expect(pill).toHaveText('Gestart');
  const [said, around] = [(await pill.boundingBox())!, (await flow.boundingBox())!];
  expect([said.x >= around.x, said.y >= around.y, said.x + said.width <= around.x + around.width, said.y + said.height <= around.y + around.height]).toEqual([true, true, true, true]);
  // over what the template draws
  expect(await pill.evaluate((element: HTMLElement) => {
    // a finger goes through it: only for this look it does not
    element.style.pointerEvents = 'auto';
    const { left, top, width, height } = element.getBoundingClientRect();
    const first = (element.getRootNode() as ShadowRoot).elementFromPoint(left + width / 2, top + height / 2);
    element.style.pointerEvents = '';
    return element.contains(first);
  })).toBe(true);

  await page.evaluate(() => {
    const { controller } = document.querySelector<App>('mh-app')!;
    controller.setBoardTheme('d-ander', 'uitbundig');
    controller.openBoard('d-ander');
  });
  await expect(tile(page, 'daar')).toBeVisible();
  await expect(tile(page, 'daar')).not.toHaveAttribute('templated', '');
  await page.evaluate(() => document.querySelector<App>('mh-app')!.controller.setBoardTheme('d-ander', null));
  await expect(tile(page, 'daar')).toHaveAttribute('templated', '');
  await clean();
});

test('opened with #veilig every tile is the plain one, and the templates can still be looked at', async ({ browser }) => {
  const texts = { [OWN]: starterText('tpl-start-dimmer', t)! };
  const { page, clean } = await keyed(browser, DESK, { texts, use: OWN, path: '/#veilig' });
  await expect(page.locator('mh-dashboard mh-light-tile')).toHaveCount(3);
  await expect(page.locator('mh-dashboard [templated]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Thema', exact: true }).click();
  await page.locator('mh-theme-panel .templates-open').click();
  const library = page.locator('mh-templates');
  await expect(library.getByText('Dit is de veilige weergave: alle tegels zijn gewone tegels.')).toBeVisible();
  await expect(library.locator('li.item')).toContainText('Ronde dimmer');
  await clean();
  // and without it they are there
  const plain = await keyed(browser, DESK, { texts, use: OWN });
  await expect(plain.page.locator('mh-dashboard [templated]')).toHaveCount(3);
  await plain.clean();
});
