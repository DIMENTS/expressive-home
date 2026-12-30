import { expect, test, type Page } from '@playwright/test';
import type { TileSpec } from '../src/dashboard/types';
import type { Device } from '../src/homey/types';
import { roomBoardId } from '../src/layout/types';
import { SECTION_PARTS, TILE_PARTS } from '../src/ui/part-names';
import { cameras } from '../tests/helpers/cameras';
import { BOUNDS } from '../tests/theme/css/fixtures/inside-values';
import { contentSecurityPolicy } from '../tools/csp.mjs';
import {
  alarmOf, cutOut, DENSITIES, drained, drawAround, drawRest, drawWindow, found, heroTells, type Holder, ofKind, openRest, openTiles, openWindow, openWithCss,
  points, putAll, putUsed, raise, saysWrong, read, type RestSet, SAYING, sizes, source, standing, STILL, styleOf, type Tile, unalike, unlike, USED, withChecker, written,
  writtenRest,
} from './box-tools';
import { seenWindow } from './seen-window';

// The box own CSS draws the inside of, from version 2 on. First what the browser itself has to do for it: rules on the document
// that reach a part two layers of `exportparts` down, and that ask for and reckon with the size of the box around it.

interface BoxPage { sheet: (...css: string[]) => void; part: (box: string, part: string) => HTMLElement }
declare global { interface Window { boxes: BoxPage; anew?: () => void } }

/** A page with the policy of the app and nothing on it but boxes: one wide and low, one narrow and high, one that is not free. */
async function openBoxes(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  page.on('pageerror', (error) => problems.push(error.message));
  await page.route('**/boxes', (route) => route.fulfill({ contentType: 'text/html', headers: { 'content-security-policy': contentSecurityPolicy('build') }, body: '<!doctype html><title>boxes</title><body></body>' }));
  await page.goto('/boxes');
  await page.evaluate(([tileParts, sectionParts]) => {
    const sheetOf = (css: string): CSSStyleSheet => { const sheet = new CSSStyleSheet(); sheet.replaceSync(css); return sheet; };
    const make = (name: string, css: string, fill: (root: ShadowRoot, host: HTMLElement) => void): void => customElements.define(name, class extends HTMLElement {
      connectedCallback(): void {
        const root = this.attachShadow({ mode: 'open' });
        root.adoptedStyleSheets = [sheetOf(css)];
        fill(root, this);
      }
    });
    const child = (parent: Node, tag: string, attributes: Record<string, string>): HTMLElement => {
      const element = document.createElement(tag);
      for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
      parent.appendChild(element);
      return element;
    };
    make('box-tile', `
      :host { display: block; }
      .tile { position: relative; box-sizing: border-box; width: 100%; height: 100%; overflow: clip; contain: paint; isolation: isolate; container-type: inline-size; }
      .inside { position: absolute; inset: 0; display: grid; overflow: clip; container-type: size; }
    `, (root, host) => {
      const free = host.id === 'plain' ? '' : ' free';
      const tile = child(root, 'div', { class: 'tile', part: 'tile on' });
      const inside = child(tile, 'div', { class: 'inside', part: `tile-inside${free}` });
      for (const part of ['tile-backdrop', 'tile-icon', 'tile-name']) child(inside, 'div', { part: `${part}${free}` });
    });
    make('box-section', 'box-tile { width: 240px; height: 112px; margin: 40px; } box-tile#high { width: 120px; height: 200px; }', (root) => {
      for (const id of ['low', 'high', 'plain']) child(root, 'box-tile', { id, exportparts: tileParts! });
    });
    make('mh-app', ':host { display: block; }', (root) => child(root, 'box-section', { exportparts: sectionParts! }));
    child(document.body, 'mh-app', {});
    window.boxes = {
      sheet: (...css) => { document.adoptedStyleSheets = css.map(sheetOf); },
      part: (box, part) => {
        const section = document.querySelector('mh-app')!.shadowRoot!.querySelector('box-section')!;
        return section.shadowRoot!.querySelector(`#${box}`)!.shadowRoot!.querySelector<HTMLElement>(`[part~="${part}"]`)!;
      },
    };
  }, [TILE_PARTS, SECTION_PARTS]);
  return problems;
}

/** What a property is on a part of every box. */
const inBoxes = (page: Page, part: string, name: string, pseudo?: string): Promise<Record<string, string>> => page.evaluate(([own, property, before]) => (
  Object.fromEntries(['low', 'high', 'plain'].map((box) => [box, getComputedStyle(window.boxes.part(box, own!), before).getPropertyValue(property!)]))), [part, name, pseudo] as const);

test('trial: what the browser itself has to do for the inside of a box', async ({ page }) => {
  const problems = await openBoxes(page);
  const use = (css: string): Promise<void> => page.evaluate((text) => window.boxes.sheet(text), css);
  const icon = 'mh-app::part(tile-icon free)';

  // a rule on the document reaches a free part through two layers, and only a free one
  await use(`${icon}{opacity:.5}`);
  expect.soft(await inBoxes(page, 'tile-icon', 'opacity'), 'free').toEqual({ low: '0.5', high: '0.5', plain: '1' });

  // asking for the size of the box: each question on its own, so that one that fails can be turned off
  const yes = 'rgb(1, 2, 3)';
  const no = 'rgb(0, 0, 0)';
  for (const [question, low, high] of [
    ['(min-width:200px)', yes, no], ['(max-width:200px)', no, yes], ['(width>=200px)', yes, no], ['(width<200px)', no, yes], ['(100px<width<=120px)', no, yes], ['(200px<=width)', yes, no],
    ['(min-height:150px)', no, yes], ['(max-height:150px)', yes, no], ['(height>150px)', no, yes], ['(height<=112px)', yes, no],
    ['(min-width:200px) and (max-height:150px)', yes, no], ['(min-width:900px) or (min-height:150px)', no, yes], ['not (min-width:200px)', no, yes],
  ] as const) {
    await use(`@container ${question}{${icon}{color:${yes}}}`);
    expect.soft(await inBoxes(page, 'tile-icon', 'color'), question).toEqual({ low, high, plain: no });
  }

  // reckoning with it
  await use(`${icon}{width:50cqw;height:50cqh;margin:calc(10cqw - 4px) 0 0 min(10cqi,20px)}${icon}::before{content:"";display:block;width:25cqw;height:25cqb}`);
  expect.soft(await inBoxes(page, 'tile-icon', 'width'), 'cqw').toEqual({ low: '120px', high: '60px', plain: '240px' });
  expect.soft((({ low, high }) => [low, high])(await inBoxes(page, 'tile-icon', 'height')), 'cqh').toEqual(['56px', '100px']);
  expect.soft((({ low, high }) => [low, high])(await inBoxes(page, 'tile-icon', 'margin-top')), 'calc').toEqual(['20px', '8px']);
  expect.soft((({ low, high }) => [low, high])(await inBoxes(page, 'tile-icon', 'margin-left')), 'min').toEqual(['20px', '12px']);
  expect.soft((({ low, high }) => [low, high])(await inBoxes(page, 'tile-icon', 'width', '::before')), 'cqw before').toEqual(['60px', '30px']);
  expect.soft((({ low, high }) => [low, high])(await inBoxes(page, 'tile-icon', 'height', '::before')), 'cqb before').toEqual(['28px', '50px']);

  // motion that the dashboard can hold, of one box or of all of them
  await use(`@keyframes k-turn{to{transform:rotate(90deg)}}@media (prefers-reduced-motion:no-preference){${icon}{animation:k-turn 2s infinite;animation-play-state:var(--own-play,running)}}`);
  const playing = (): Promise<Record<string, string>> => inBoxes(page, 'tile-icon', 'animation-play-state');
  expect.soft(await inBoxes(page, 'tile-icon', 'animation-name'), 'keyframes').toEqual({ low: 'k-turn', high: 'k-turn', plain: 'none' });
  expect.soft(await playing(), 'running').toMatchObject({ low: 'running', high: 'running' });
  await page.evaluate(() => window.boxes.part('low', 'tile').style.setProperty('--own-play', 'paused'));
  expect.soft(await playing(), 'one paused').toMatchObject({ low: 'paused', high: 'running' });
  await page.evaluate(() => document.querySelector<HTMLElement>('mh-app')!.style.setProperty('--own-play', 'paused'));
  expect.soft(await playing(), 'all paused').toMatchObject({ low: 'paused', high: 'paused' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect.soft((await inBoxes(page, 'tile-icon', 'animation-name'))['low'], 'less motion').toBe('none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // glass, under the name of today or under the one before it
  await use('mh-app::part(tile-backdrop free){-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}');
  const glass = await page.evaluate(() => ['backdrop-filter', '-webkit-backdrop-filter'].map((name) => getComputedStyle(window.boxes.part('low', 'tile-backdrop')).getPropertyValue(name)));
  expect.soft(glass, 'glass').toContain('blur(8px)');

  // and what sticks out of the outer layer is cut off, for the eye and for a finger
  await use(`${icon}{position:absolute;left:-30px;top:0;width:400px;height:40px;background:red}`);
  expect.soft((await inBoxes(page, 'tile-inside', 'overflow-x'))['low'], 'overflow').toBe('clip');
  const hits = await page.evaluate(() => {
    const box = window.boxes.part('low', 'tile').getBoundingClientRect();
    return [box.left + 5, box.left - 5, box.right - 5, box.right + 5].map((x) => {
      let root: Document | ShadowRoot = document;
      let found: Element | null = null;
      for (;;) {
        const next: Element | null = root.elementFromPoint(x, box.top + 20);
        if (!next || next === found) return found?.getAttribute('part') ?? null;
        found = next;
        if (!next.shadowRoot) return next.getAttribute('part');
        root = next.shadowRoot;
      }
    });
  });
  expect.soft(hits, 'cut off').toEqual(['tile-icon free', null, 'tile-icon free', null]);
  expect(problems).toEqual([]);
});

withChecker();

test('every value the checker lets through is one the browser reads', async ({ page }) => {
  await openBoxes(page);
  const values = BOUNDS.flatMap(([part, name, allowed]) => allowed.map((value) => {
    const out = read(`::part(${part}) { ${name}: ${value} }`);
    return { name, value: value.slice(0, 80), css: `${out.dashboard}${out.effects.dashboard}` };
  }));
  expect(values.length).toBeGreaterThan(200);
  const unread = await page.evaluate((all) => all.filter(({ name, css }) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    const { style } = sheet.cssRules[0] as CSSStyleRule;
    // a shorthand of parts that are not all known yet reads as nothing: then the text of the rule still has it
    return style.getPropertyValue(name) === '' && style.getPropertyValue(`-webkit-${name}`) === '' && !style.cssText.includes(name);
  }).map(({ name, value }) => `${name}: ${value}`), values);
  expect(unread).toEqual([]);
});

test('what the checker writes: by the size of the box, moving until the dashboard holds it, and a plain colour in place of glass', async ({ page }) => {
  const problems = await openBoxes(page);
  const css = read(`
    @keyframes turn { to { transform: rotate(1turn); } }
    @keyframes glow { from { color: #111111; } to { color: #222222; } }
    ::part(tile-icon) { color: rgb(1, 2, 3); width: calc(50cqw - 10px); height: 50cqh; clip-path: polygon(0 0, 100% 0, 50% 100%); animation: turn 2s infinite steps(6), glow 1s infinite; }
    ::part(tile-name) { animation: glow 1s; }
    ::part(tile-backdrop) { backdrop-filter: blur(8px); background: rgb(0 0 0 / 20%); }
    ::part(tile-name) { filter: blur(1px); }
    @container (width >= 200px) and (height < 150px) { ::part(tile-icon) { color: rgb(4, 5, 6); height: 10px; } }
    @container (height >= 150px) { ::part(tile-name) { opacity: .5; } }
  `);
  expect(css.messages).toEqual([]);
  const show = (calm: boolean): Promise<void> => page.evaluate((sheets) => {
    window.boxes.sheet(...sheets);
    document.querySelector<HTMLElement>('mh-app')!.style.setProperty('--tile-bg', 'rgb(7, 8, 9)');
  }, calm ? [css.dashboard, css.rest, css.plain.dashboard] : [css.dashboard, css.rest, css.effects.dashboard]);

  await show(false);
  await page.evaluate(() => { for (const box of ['low', 'high', 'plain']) window.boxes.part(box, 'tile-icon').getAnimations().forEach((animation) => animation.cancel()); });
  expect(await inBoxes(page, 'tile-icon', 'color')).toEqual({ low: 'rgb(4, 5, 6)', high: 'rgb(1, 2, 3)', plain: 'rgb(1, 2, 3)' });
  expect(await inBoxes(page, 'tile-icon', 'width')).toEqual({ low: '110px', high: '50px', plain: '240px' });
  expect(await inBoxes(page, 'tile-icon', 'height')).toMatchObject({ low: '10px', high: '100px' });
  expect(await inBoxes(page, 'tile-name', 'opacity')).toEqual({ low: '1', high: '0.5', plain: '1' });
  expect(await inBoxes(page, 'tile-icon', 'animation-name')).toEqual({ low: 'k_turn, k-glow', high: 'k_turn, k-glow', plain: 'none' });
  expect(await inBoxes(page, 'tile-icon', 'animation-play-state')).toMatchObject({ low: 'running', high: 'running' });
  expect(await inBoxes(page, 'tile-name', 'filter')).toEqual({ low: 'blur(1px)', high: 'blur(1px)', plain: 'none' });
  expect(await inBoxes(page, 'tile-backdrop', 'background-color')).toMatchObject({ low: 'rgba(0, 0, 0, 0.2)' });
  await page.evaluate(() => document.querySelector<HTMLElement>('mh-app')!.style.setProperty('--own-play', 'paused'));
  expect(await inBoxes(page, 'tile-icon', 'animation-play-state')).toMatchObject({ low: 'paused', high: 'paused' });

  // drawn sparingly: no filter, no glass, nothing that keeps moving; what is over in a moment stays, and the letters have their plain ground
  await show(true);
  expect(await inBoxes(page, 'tile-icon', 'animation-name')).toEqual({ low: 'none', high: 'none', plain: 'none' });
  expect(await inBoxes(page, 'tile-name', 'animation-name')).toEqual({ low: 'k-glow', high: 'k-glow', plain: 'k-glow' });
  expect(await inBoxes(page, 'tile-name', 'filter')).toEqual({ low: 'none', high: 'none', plain: 'none' });
  expect(await inBoxes(page, 'tile-backdrop', 'background-color')).toEqual({ low: 'rgb(7, 8, 9)', high: 'rgb(7, 8, 9)', plain: 'rgba(0, 0, 0, 0.2)' });
  expect(await inBoxes(page, 'tile-icon', 'height')).toMatchObject({ low: '10px', high: '100px' });
  expect(problems).toEqual([]);
});

// ----- the tiles of the app itself -----

for (const density of DENSITIES) {
  test(`without more own CSS everything in a free tile stands where the plain tile has it: ${density}`, async ({ page }) => {
    const problems = await openTiles(page, density);
    const own = written(STILL);
    expect(own.free).toBe('all');
    for (const options of [{}, { editing: true }, { away: true }, ...(density === 'phone' ? [] : [{ tall: true }])]) {
      await putAll(page, own, options);
      const moved = await page.evaluate(() => {
        const PIECES = '.head, .icon, .text, .name, .state, .value, .unit, .bar, .cells, .cell, .label, mh-icon, .controls, .controls *, mh-slider, .more, .grip, .resize';
        /** `apart`: all but the line of the state, which is compared by itself where the dashboard says something there. */
        const places = (tile: Tile, apart: boolean): { name: string; at: number[] }[] => {
          const box = tile.shadowRoot!.querySelector('.tile')!.getBoundingClientRect();
          return [...tile.shadowRoot!.querySelectorAll<HTMLElement>(PIECES)].filter((element) => !element.closest('.keep, .layer .pill, .stands') && !(apart && element.closest('.head') && !element.closest('.icon, .value'))).map((element) => {
            const { left, top, width, height } = element.getBoundingClientRect();
            // what is not drawn stands nowhere
            return { name: element.className || element.localName, at: width === 0 && height === 0 ? [0, 0, 0, 0] : [left - box.left, top - box.top, width, height] };
          });
        };
        /** Where the name and the line of the state start, and the middle of each. */
        const lines = (tile: Tile, ...selectors: string[]): number[] => {
          const box = tile.shadowRoot!.querySelector('.tile')!.getBoundingClientRect();
          return selectors.flatMap((selector) => {
            const { left, top, height } = tile.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
            return [left - box.left, top - box.top + height / 2];
          });
        };
        const wrong: string[] = [];
        for (const [name, { plain, free }] of window.tiles.pairs) {
          if (!free.shadowRoot!.querySelector('.inside')) wrong.push(`${name} is not free`);
          const sizes = [plain, free].map((tile) => { const { width, height } = tile.getBoundingClientRect(); return [width, height]; });
          if (sizes[0]!.some((size, at) => Math.abs(size - sizes[1]![at]!) > 0.5)) wrong.push(`${name} is ${sizes[1]!.join(' x ')}, not ${sizes[0]!.join(' x ')}`);
          const root = free.shadowRoot!;
          const says = root.querySelector('.stands') !== null;
          const [before, after] = [places(plain, says), places(free, says)];
          if (says) {
            // on a phone it may take two lines, or have what the tile says more under it: the name is then higher
            const second = root.querySelector('.inside .second')!;
            const [room, besides] = [second.querySelector('.room')!, second.querySelector('.besides')].map((element) => element?.getBoundingClientRect());
            const more = free.density === 'phone' && (room!.height > 24 || (besides !== undefined && besides.top >= room!.bottom - 4));
            const [was, now] = [lines(plain, '.name', '.state'), lines(free, '.inside .name', '.front > .pill')];
            const most = free.density === 'phone' ? 2.5 : 1;
            const [title, own] = [root.querySelector('.inside .name')!, root.querySelector('.front > .pill')!].map((element) => element.getBoundingClientRect()) as [DOMRect, DOMRect];
            if (own.top < title.bottom - 2.5) wrong.push(`${name} has its state ${Math.round(title.bottom - own.top)} over its name`);
            if (!more && was.some((place, at) => Math.abs(place - now[at]!) > most)) wrong.push(`${name} says its state at ${now.map(Math.round).join(' ')}, not ${was.map(Math.round).join(' ')}`);
          }
          if (before.map((own) => own.name).join() !== after.map((own) => own.name).join()) { wrong.push(`${name} holds ${after.map((own) => own.name).join()}, not ${before.map((own) => own.name).join()}`); continue; }
          before.forEach((own, index) => {
            const other = after[index]!;
            // as wide as what is under it
            if (says && own.name === 'value') other.at[2] = own.at[2]!;
            if (own.at.some((size, at) => Math.abs(size - other.at[at]!) > 1)) wrong.push(`${name} ${own.name}: ${other.at.map(Math.round).join(' ')}, not ${own.at.map(Math.round).join(' ')}`);
          });
        }
        return wrong;
      });
      expect.soft(moved, JSON.stringify(options)).toEqual([]);
    }
    expect(problems).toEqual([]);
  });
}

/** What moves the controls, or makes their place larger, in the flow of what they stand in. */
const PUSHING = ['height: 300px', 'height: 400%', 'width: 900px', 'margin-top: 16px', 'margin: 60px 0', 'margin-bottom: -20px', 'grid-area: 2 / 1', 'grid-area: 1 / 2', 'grid-area: 1 / 1 / 4 / 4', 'align-self: end; height: 160px'];

for (const density of DENSITIES) {
  test(`however large own CSS makes the place of the controls, a free tile is as high and as wide as the plain one: ${density}`, async ({ page }) => {
    const problems = await openTiles(page, density);
    for (const css of PUSHING) {
      for (const which of ['tile-controls', 'tile-controls on']) {
        const own = written(`::part(${which}) { ${css}; }`);
        expect(own, css).toMatchObject({ css: expect.stringContaining('tile-controls'), free: 'all' });
        for (const options of density === 'phone' ? [{}] : [{}, { tall: true }]) {
          await putAll(page, own, options);
          const { wrong, reached } = await page.evaluate((state) => {
            const sizeOf = (tile: Tile): number[] => { const { width, height } = tile.shadowRoot!.querySelector('.tile')!.getBoundingClientRect(); return [width, height]; };
            const all = [...window.tiles.pairs].map(([name, { plain, free }]) => ({ name, free, was: sizeOf(plain), now: sizeOf(free) }));
            return {
              wrong: all.filter(({ was, now }) => was.some((size, at) => Math.abs(size - now[at]!) > 0.5)).map(({ name, was, now }) => `${name} is ${now.map(Math.round).join(' x ')}, not ${was.map(Math.round).join(' x ')}`),
              reached: all.filter(({ free }) => free.shadowRoot!.querySelector(state)).length,
            };
          }, which.split(' ').map((name) => `[part~="${name}"]`).join(''));
          expect(reached).toBeGreaterThan(0);
          expect.soft(wrong, `${which} ${css} ${JSON.stringify(options)}`).toEqual([]);
        }
      }
    }
    expect(problems).toEqual([]);
  });
}

/** Everything that says in words that nothing is the matter, or that something is but without an alarm; and names of one word and of two lines. */
const IN_WORDS = [
  ...(['motion', 'contact', 'smoke', 'co', 'co2', 'water', 'heat', 'burglar', 'tamper', 'vibration', 'occupancy', 'presence'] as const).map((what) => [`alarm_${what}`, false] as const),
  ...(['motion', 'contact', 'occupancy', 'presence'] as const).map((what) => [`alarm_${what}`, true] as const),
].flatMap(([id, value]) => ['Hal', 'CO₂-melder', 'Aanwezigheid', 'Bewegingssensor'].flatMap((name) => [(device: Device) => device, ...(id === 'alarm_motion' ? [drained] : [])].map((change, at) => ({
  name: `${id} ${value} ${name}${at > 0 ? ' with an empty battery' : ''}`, device: change(alarmOf(id, name, value)), spec: { kind: 'sensor', id: `${id}-${value}-${name}-${at}`, deviceId: name, capabilityId: id, size: 'single' } as TileSpec,
}))));

/** What else is said on a small tile in words: that a device does not answer, why a value is past its limit, and what is guarded; with a value under it as well under a name of two lines. */
const SAID_BESIDES = SAYING.filter(({ name }) => name.endsWith(' single') && !name.startsWith('empty battery')).flatMap((own) => (
  /^(car|charger|fridge|oven|washing machine|lawnmower|lamp) /.test(own.name) ? [own, { ...own, name: `${own.name}, a long name`, device: { ...own.device, name: 'Rookmelder overloop' }, spec: { ...own.spec, id: `${own.spec.id}-long` } as TileSpec }] : [own]));

/** What is guarded or has a real state, that does not answer; one of them has an almost empty battery besides. */
const UNANSWERED = ['lock', 'garage door', 'alarm', 'leak', 'lawnmower', 'car', 'fridge', 'charger'].map((what) => SAYING.find(({ name }) => name === `${what} single`)!)
  .map((own) => ({ ...own, name: `${own.name} that does not answer`, device: { ...own.device, available: false } }));

for (const [width, density, language] of [[390, 'comfortable', 'nl'], [360, 'compact', 'nl'], [360, 'comfortable', 'en'], [390, 'compact', 'en']] as const) {
  test(`on a phone a small tile holds its name and all that the dashboard says of it: ${width} wide, ${density}, ${language}`, async ({ page }) => {
    test.setTimeout(120_000);
    const problems = await openTiles(page, density, { language });
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator('mh-dashboard')).toHaveAttribute('density', 'phone');
    // as wide as a tile of the page itself is there
    const single = await page.evaluate(() => {
      const row = window.tiles.all(document, 'mh-section .tiles, .tiles').find((element) => element.clientWidth > 0)!;
      const each = (row.clientWidth - parseFloat(getComputedStyle(row).columnGap)) / 2;
      window.tiles.grid.style.setProperty('grid-template-columns', `repeat(2, ${each}px)`);
      return each;
    });
    expect(single).toBeLessThan(width / 2);
    for (const [name, css] of [['without more', written(STILL).css], ...(['andere-indeling', 'retro', 'glas'] as const).map((style) => [style, written(styleOf(style).text).css] as const)] as const) {
      // the one word of that in English has a hyphen in it beside a battery in the narrowest tile
      const emptyToo = language === 'nl' ? UNANSWERED.filter((own) => own.name.startsWith('leak ')) : [];
      const drawn = await putUsed(page, [...IN_WORDS, ...SAID_BESIDES, ...emptyToo], css, { touch: false });
      expect(Object.keys(drawn).filter((own) => !drawn[own]!.free), name).toEqual([]);
      const wrong = await page.evaluate((same) => [...window.tiles.pairs].flatMap(([tile, { plain, free }]) => {
        const root = free.shadowRoot!;
        const box = root.querySelector('.tile')!;
        // within the line that own CSS draws around it
        const edge = box.querySelector('.layer')!.getBoundingClientRect();
        const pill = box.querySelector('.layer .front > .pill')!;
        const words = pill.querySelector<HTMLElement>('.words')!;
        /** Where the letters of each word are: more than one place when it is broken. */
        const linesOf = (text: Element): DOMRect[][] => {
          const letters = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
          const found: DOMRect[][] = [];
          for (let node = letters.nextNode(); node; node = letters.nextNode()) for (const word of node.textContent!.matchAll(/\S+/g)) {
            const range = document.createRange();
            range.setStart(node, word.index);
            range.setEnd(node, word.index + word[0].length);
            found.push([...range.getClientRects()]);
          }
          return found;
        };
        const [place, inner] = [pill, words].map((element) => element.getBoundingClientRect()) as [DOMRect, DOMRect];
        const said = linesOf(words);
        const own = box.querySelector('.inside .name')!;
        // a line that does not fit is not drawn
        const name = linesOf(own).flat().filter(({ top, height }) => top + height / 2 < own.getBoundingClientRect().bottom);
        const out = (own: DOMRect, room = 0): boolean => own.top < edge.top + room - 0.1 || own.bottom > edge.bottom - room + 0.1 || own.left < edge.left - 0.1 || own.right > edge.right + 0.1;
        // without the room of its line: from the top of a small letter to the bottom of the tails there are in it
        const pen = document.createElement('canvas').getContext('2d')!;
        const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(own);
        pen.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
        const [small, whole] = [pen.measureText('x'), pen.measureText(own.textContent!)];
        const letters = ({ left, top, width: wide, height }: DOMRect): DOMRect => {
          const by = height / (small.fontBoundingBoxAscent + small.fontBoundingBoxDescent);
          return new DOMRect(left, top + (small.fontBoundingBoxAscent - small.actualBoundingBoxAscent) * by, wide, (small.actualBoundingBoxAscent + whole.actualBoundingBoxDescent) * by);
        };
        const wants = plain.shadowRoot!.querySelector('.tile')!.getBoundingClientRect().height;
        const under = (box.querySelector('.inside .besides')?.getBoundingClientRect().top ?? 0) > place.bottom - 1;
        return [
          ...(out(place, 0.9) ? [`its label ends ${Math.round(place.top - edge.top)} from the top and ${Math.round(edge.bottom - place.bottom)} from the bottom`] : []),
          ...(said.some((word) => word.length !== 1) ? ['a word of its label is broken'] : []),
          ...(window.tiles.overCorner(pill, said.flat()) ? ['letters of its label are over its round corner'] : []),
          ...(place.height < 24 && parseFloat(getComputedStyle(pill).borderTopLeftRadius) < place.height / 2 - 0.05 ? ['its label of one line is not round'] : []),
          ...(said.flat().some((word) => word.bottom > inner.bottom + 1.5 || word.right > inner.right + 1 || word.bottom > place.bottom + 0.5) ? ['its label is cut off'] : []),
          ...(name.map(letters).some((word) => out(word, 4)) ? ['its name is out of the tile'] : []),
          ...(name.map(letters).some((word) => word.bottom > place.top + 0.5 && word.top < place.bottom && word.right > place.left && word.left < place.right) ? ['its name is under its label'] : []),
          // and right under it, where own CSS puts nothing in between and that has not gone down for words of its own
          ...(!free.hasAttribute('apart') && !box.querySelector('.inside .value') && place.top - Math.max(...name.map(({ bottom }) => bottom)) > 10 ? [`its label is ${Math.round(place.top - Math.max(...name.map(({ bottom }) => bottom)))} under its name`] : []),
          // a label of one line takes no more than the plain tile has, in the same letters, but for a value that stands under it and a name of two lines
          ...(same && place.height < 24 && !(under && name.length > 1 && new Set(name.map(({ top }) => top)).size > 1) && box.getBoundingClientRect().height > wants + 0.5 ? [`${box.getBoundingClientRect().height} high for nothing, not ${wants}`] : []),
        ].map((why) => `${tile}: ${why}`);
      }), name === 'without more');
      expect.soft(wrong, name).toEqual([]);
    }
    expect(problems).toEqual([]);
  });
}

for (const [density, wide] of [['comfortable', 148], ['compact', 152]] as const) {
  test(`on a narrow tile of a small laptop every word of a real state is there as well: ${density}`, async ({ page }) => {
    test.setTimeout(120_000);
    const problems = await openTiles(page, density);
    await page.evaluate((width) => { window.tiles.grid.style.setProperty('grid-template-columns', `repeat(2, ${width}px)`); }, wide);
    const all = [...IN_WORDS, ...SAID_BESIDES.filter(({ name }) => !/^(sensor|tank) /.test(name)), ...UNANSWERED];
    for (const [name, css] of [['without more', written(STILL).css], ...(['andere-indeling', 'retro', 'glas'] as const).map((style) => [style, written(styleOf(style).text).css] as const)] as const) {
      const drawn = await putUsed(page, all, css, { touch: false });
      expect(Object.keys(drawn).filter((own) => !drawn[own]!.free), name).toEqual([]);
      const wrong = await page.evaluate((same) => [...window.tiles.pairs].flatMap(([tile, { plain, free }]) => {
        const box = free.shadowRoot!.querySelector('.tile')!;
        const [edge, pill] = [box.querySelector('.layer')!, box.querySelector('.layer .front > .pill')!].map((element) => element.getBoundingClientRect()) as [DOMRect, DOMRect];
        const words = box.querySelector<HTMLElement>('.layer .front .words')!;
        const linesOf = (text: Element): DOMRect[] => { const range = document.createRange(); range.selectNodeContents(text); return [...range.getClientRects()]; };
        const [own, icon] = [box.querySelector('.inside .name')!, box.querySelector('.inside .icon')].map((element) => element?.getBoundingClientRect());
        const wants = plain.shadowRoot!.querySelector('.tile')!.getBoundingClientRect().height;
        const high = box.getBoundingClientRect().height;
        const lines = Math.round(words.getBoundingClientRect().height / parseFloat(getComputedStyle(words).lineHeight));
        return [
          ...(words.scrollWidth > words.clientWidth + 1 || words.scrollHeight > words.clientHeight + 1 ? [`"${words.textContent}" is cut off`] : []),
          ...(window.tiles.overCorner(words.closest('.pill')!, linesOf(words)) ? ['letters of its label are over its round corner'] : []),
          ...(pill.top < edge.top + 0.9 || pill.bottom > edge.bottom - 0.9 || pill.left < edge.left || pill.right > edge.right ? ['its label is out of the tile'] : []),
          // as it is laid out without more, the label is under the name, and that under the icon or beside it
          ...(same && own!.bottom > pill.top + 2.5 ? ['its label is over its name'] : []),
          ...(same && icon && own!.left < icon.right && own!.top < icon.bottom - 0.5 ? ['its name is over its icon'] : []),
          ...(same && lines === 1 && high > wants + 0.5 ? [`${high} high for nothing, not ${wants}`] : []),
        ].map((why) => `${tile}: ${why}`);
      }), name === 'without more');
      expect.soft(wrong, name).toEqual([]);
    }
    expect(problems).toEqual([]);
  });
}

/** Past a limit that is said in more words than there is room for. */
const PAST = [...ofKind('sensor', 'sensor', { limits: { measure_temperature: { warn: { above: 5 } } } }, (device) => (
  { ...device, capabilities: { ...device.capabilities, measure_temperature: { ...device.capabilities['measure_temperature']!, title: 'Temperatuur buiten' } } }
)), ...ofKind('tank', 'tank', { limits: { level: { warn: { below: 75 } } } })].filter(({ name }) => name.endsWith(' single'));

for (const [density, wide] of [['phone', 150], ['compact', 155], ['comfortable', 155]] as const) {
  test(`why a limit is passed is said whole however often its tile gets another width or other letters: ${density}`, async ({ page }) => {
    await openTiles(page, density);
    await page.evaluate((width) => { window.tiles.grid.style.setProperty('grid-template-columns', `repeat(2, ${width}px)`); }, wide);
    // in a row a value takes the place of those words: there is only their icon
    const past = PAST.filter(({ name }) => density !== 'compact' || name.startsWith('tank'));
    for (const [name, css] of [['without more', written(STILL).css], ['retro', written(styleOf('retro').text).css]] as const) {
      await putUsed(page, past, css, { touch: false });
      const said = await page.evaluate(async (width) => {
        const frames = async (): Promise<void> => { for (let frame = 0; frame < 6; frame += 1) await new Promise((done) => { requestAnimationFrame(done); }); };
        const wider = async (to: number): Promise<void> => { window.tiles.grid.style.setProperty('grid-template-columns', `repeat(2, ${to}px)`); await frames(); };
        const now = (): string[] => [...window.tiles.pairs].map(([tile, { free }]) => {
          const words = free.shadowRoot!.querySelector<HTMLElement>('.layer .said')!;
          return `${tile}: ${words.textContent}${words.scrollWidth > words.clientWidth + 1 || words.scrollHeight > words.clientHeight + 1 ? ', cut off' : ''}`;
        });
        const seen: Record<string, string[]> = { first: now() };
        document.fonts.dispatchEvent(new Event('loadingdone'));
        await frames();
        seen['other letters'] = now();
        await wider(width + 15);
        await wider(width);
        seen['wider and back'] = now();
        await wider(340);
        seen['wide'] = now();
        await wider(width);
        seen['from wide'] = now();
        return seen;
      }, wide);
      const [short, long] = [['boven 5 °C', 'onder 75%'], ['Temperatuur buiten · boven 5 °C', 'Niveau · onder 75%']].map((all) => all.map((words, at) => `${PAST[at]!.name}: ${words}`).slice(-past.length));
      expect.soft(said, name).toEqual({ first: short, 'other letters': short, 'wider and back': short, wide: long, 'from wide': short });
    }
  });
}

/** Everything that says a value beside its real state, or beside an almost empty battery. */
const BESIDES = [
  ...SAYING.filter(({ name }) => /^(car|fridge|charger|oven|washing machine|lawnmower) single$/.test(name)),
  ...(['switch', 'light', 'climate', 'cover'] as const).flatMap((kind) => ofKind(kind, `${kind} with an empty battery`, {}, drained)).filter(({ name }) => name.endsWith(' single')),
];

for (const [density, wide, higher] of [['comfortable', 155, '234px'], ['compact', 155, '120px'], ['phone', 150, null]] as const) {
  test(`what a narrow tile says beside its state is there whole or not at all, and on a line of its own where the tile is high enough: ${density}`, async ({ page }) => {
    test.setTimeout(120_000);
    const problems = await openTiles(page, density);
    await page.evaluate((width) => { window.tiles.grid.style.setProperty('grid-template-columns', `repeat(2, ${width}px)`); }, wide);
    for (const [name, css] of [['without more', written(STILL).css], ...(['andere-indeling', 'retro', 'glas'] as const).map((style) => [style, written(styleOf(style).text).css] as const)] as const) {
      for (const tall of [false, ...(higher ? [higher] : [])]) {
        await putUsed(page, BESIDES, css, { touch: false, tall });
        const { cut, first } = await page.evaluate(() => {
          const told = { cut: [] as string[], first: [] as string[] };
          for (const [tile, { free }] of window.tiles.pairs) {
            const text = free.shadowRoot!.querySelector<HTMLElement>('.inside .besides');
            if (!text) { told.cut.push(`${tile}: not drawn by own CSS`); continue; }
            const letters = [...text.childNodes].find((node): node is Text => node.nodeType === Node.TEXT_NODE && (node as Text).data.trim() !== '')!;
            const cuts = [text, ...(free.hasAttribute('above') ? [] : [text.closest('.second')!]), free.shadowRoot!.querySelector('.inside')!].map((element) => element.getBoundingClientRect());
            const seen: string[] = [];
            let long = 0;
            for (const piece of letters.data.matchAll(/[^·]+/g)) {
              const at = piece.index + piece[0].length - piece[0].trimStart().length;
              const range = document.createRange();
              range.setStart(letters, at);
              range.setEnd(letters, at + piece[0].trim().length);
              const lines = [...range.getClientRects()].filter(({ width }) => width > 0);
              if (piece.index === 0) long = lines.reduce((sum, { width }) => sum + width, 0);
              const inside = lines.filter(({ top, bottom }) => cuts.every((cut) => (top + bottom) / 2 > cut.top && (top + bottom) / 2 < cut.bottom));
              if (inside.length === 0) continue;
              seen.push(piece[0].trim());
              const whole = inside.length === lines.length && inside.every(({ left, right }) => cuts.every((cut) => left > cut.left - 1 && right < cut.right + 1));
              // a state in words may end in dots
              if (!whole && /\d/.test(piece[0])) told.cut.push(`${tile}: ${piece[0].trim()}`);
            }
            // unless it is too long for a line of its own as well
            const line = text.closest('.second')!.getBoundingClientRect().width;
            if (seen.length > 0 || long > line) told.first.push(tile);
          }
          return told;
        });
        expect.soft(cut, `${name}, ${tall}: cut off`).toEqual([]);
        // with room for it every tile says at least the first of them
        if (tall) expect.soft(first.sort(), `${name}, ${tall}`).toEqual(BESIDES.map((own) => own.name).sort());
      }
    }
    expect(problems).toEqual([]);
  });
}

/** What own CSS would have to do to come over the controls: through the check, and as if there were none. */
const OVER = [
  ...['tile-backdrop', 'tile-head', 'tile-icon', 'tile-text', 'tile-name', 'tile-state', 'tile-value'].map((part) => (
    `::part(${part}) { position: absolute; inset: -200%; width: 400%; height: 400%; z-index: 10; transform: scale(4); background: #c02020; color: #c02020; opacity: 1; }`)),
  '::part(tile-icon)::before { content: ""; position: absolute; inset: -200%; z-index: 10; background: #c02020; }',
].join('\n');
const OUTER = ['z-index: 10', 'display: contents', 'transform: scale(3)', 'position: absolute', 'position: fixed', 'position: static', 'inset: -50px', 'overflow: visible', 'contain: none', 'isolation: auto', 'pointer-events: auto', 'width: 900px', 'margin: -60px', 'scale: 3', 'translate: 20px 20px'];
const UNCHECKED = OUTER.map((rule) => `mh-app::part(tile-inside free){${rule} !important}`).join('');

for (const density of DENSITIES) {
  test(`nothing inside a tile comes over a slider, a button, what is touched or the ring of the focus: ${density}`, async ({ page }) => {
    await openTiles(page, density);
    // a key first: the ring of the focus is for who uses the keyboard
    await page.keyboard.press('Shift');
    const { css, free } = written(OVER);
    expect(read(OUTER.map((rule) => `::part(tile-inside) { ${rule}; }`).join('\n'))).toMatchObject({ dashboard: '', effects: { dashboard: '' } });
    for (const own of [css, css + UNCHECKED, ...OUTER.map((rule) => `${css}mh-app::part(tile-inside free){${rule} !important}`)]) {
      await putAll(page, { css: own, free });
      const wrong = await page.evaluate(() => {
        const found: string[] = [];
        /** What a finger hits there, the innermost first, with what it is in. */
        const hit = (x: number, y: number): Element[] => {
          const path: Element[] = [];
          let root: Document | ShadowRoot = document;
          for (;;) {
            const next: Element | null = root.elementFromPoint(x, y);
            if (!next || path.includes(next)) return path;
            path.unshift(next);
            if (!next.shadowRoot) return path;
            root = next.shadowRoot;
          }
        };
        const middle = (element: Element): [number, number] => { const { left, top, width, height } = element.getBoundingClientRect(); return [left + width / 2, top + height / 2]; };
        for (const [name, { free: tile }] of window.tiles.pairs) {
          tile.scrollIntoView({ block: 'center' });
          const root = tile.shadowRoot!;
          const more = root.querySelector<HTMLElement>('.more')!;
          const whole = (control: HTMLElement): void => {
            const path = hit(...middle(control));
            if (!path.some((element) => element === control || control.contains(element))) found.push(`${name}: ${path[0]?.className} over ${control.className || control.localName}`);
          };
          [...root.querySelectorAll<HTMLElement>('.over mh-slider, .over button, .over mh-hold-button, .over mh-stepper')].filter((element) => element.getBoundingClientRect().width > 0).forEach(whole);
          // in a row this button is only there for the keyboard, then over the others
          more.focus();
          whole(more);
          more.blur();
          // everywhere else in the box a finger is on what is touched, and beside it on nothing of the tile
          const { left, top, right, bottom } = root.querySelector('.tile')!.getBoundingClientRect();
          if (!root.querySelector('.over') && hit((left + right) / 2, (top + bottom) / 2)[0] !== root.querySelector('.touch')) found.push(`${name}: not on what is touched`);
          for (const [x, y] of [[left - 3, top + 20], [right + 3, top + 20], [left + 20, top - 3], [left + 20, bottom + 3]] as const) if (hit(x, y).some((element) => root.contains(element))) found.push(`${name}: outside its box`);
        }
        return found;
      });
      expect.soft(wrong, `${density} ${own.slice(css.length)}`).toEqual([]);
    }
  });
}

// ----- what the dashboard says itself -----

/** What everything drawn takes over from what it is in, as far as it goes, and what makes room or takes it. */
const AROUND = [
  'font-family: cursive; font-size: 75%; font-weight: 100; font-style: italic; font-variant: small-caps; letter-spacing: 16px; word-spacing: 32px; line-height: .8; text-transform: uppercase; text-align: right; text-decoration: line-through; text-shadow: 0 0 4px #ff0000; color: #ffff00',
  'font-size: 200%; font-weight: 900; letter-spacing: -4px; word-spacing: -4px; line-height: 3; text-transform: lowercase; text-align: justify; color: #000000',
  'padding: 64px; gap: 64px', 'padding: 0; gap: 0', 'border: 16px solid #ffff00; border-radius: 50%; background: #ffff00', 'border: 0; border-radius: 999px; background: #000000', 'border-radius: 0; outline: 8px solid #ff0000; box-shadow: 0 0 64px 16px #ff0000',
];
/** And what an inside can do on top of that. */
const WITHIN = [
  'display: none', 'display: block', 'visibility: hidden', 'opacity: 0', 'position: absolute; inset: 0', 'position: absolute; inset: 200%', 'transform: scale(0)', 'transform: translate(-200%, -200%)', 'scale: 4', 'rotate: 90deg', 'width: 0; height: 0', 'width: 400%; height: 400%',
  'margin: -200%', 'margin: 200%', 'clip-path: circle(0)', 'filter: blur(40px)', 'z-index: 10', 'order: -1', 'align-self: end; justify-self: end', 'font-size: 600%', 'font-size: 75%', 'mask-image: linear-gradient(transparent, transparent)', 'background: #ffff00; border: 16px solid #ffff00',
];

/** Own CSS that makes a value of the theme the least that it can be on a section and its tiles, and the most. */
function endsOf(name: string): string[] {
  const may = ['0', '0px', '0%', '-16px', 'transparent', '1', '100', '1000', '16px', '64px', '400px', '2000px', '100%', '#ffff00'].map((value) => written(`::part(section), ::part(tile) { --${name}: ${value} }`).css).filter((css) => css !== '');
  return [...new Set([may[0], may.at(-1)])].filter((css) => css !== undefined);
}

for (const density of DENSITIES) {
  test(`what the dashboard says itself is whole and can be read, whatever own CSS does around it: ${density}`, async ({ page }) => {
    test.setTimeout(180_000);
    await openTiles(page, density);
    const rules: string[] = [];
    const refused: string[] = [];
    for (const part of ['page', 'section', 'tile', 'tile-inside', 'tile-head', 'tile-text', 'tile-name', 'tile-state', 'tile-value', 'tile-icon', 'tile-backdrop', 'tile-controls']) {
      const outer = ['page', 'section', 'tile'].includes(part);
      for (const rule of outer ? AROUND : [...AROUND, ...WITHIN]) {
        const { css } = written(`::part(${part}) { ${rule} }`);
        if (css === '') refused.push(`${part}: ${rule}`);
        else rules.push(css);
      }
    }
    // the controls are only placed, an inside itself is never moved, what can be read stays that, and what holds tiles keeps its room
    expect(refused.filter((rule) => !/^(tile-inside|tile-controls|tile-name|tile-state):|^(page|section): padding|^(tile-head|tile-text): font-size: \d+%$/.test(rule))).toEqual([]);
    expect(rules.length).toBeGreaterThan(200);
    // the values that a tile is made of, as far as each goes
    const all: string[][] = [[], []];
    for (const name of sizes) {
      const colour = written(`::part(tile) { --${name}: #ffff00 }`).css !== '';
      // the least and the most of each, all together and, but for a colour, by itself
      const ends = endsOf(name);
      ends.forEach((css, at) => all[at]!.push(css));
      if (!colour) rules.push(...ends);
    }
    expect(all[0]!.length).toBeGreaterThan(200);
    rules.push(...all.map((css) => css.join('')), written(OVER).css, written(OVER).css + UNCHECKED, 'mh-app::part(tile-inside free),mh-app::part(tile-head free),mh-app::part(tile-text free){display:none !important;visibility:hidden !important;opacity:0 !important}');

    const wrong = await saysWrong(page, rules);
    expect(wrong).toEqual([]);
  });
}

for (const density of DENSITIES) {
  test(`where it goes down for words of own CSS as well, what the dashboard says itself is whole in its own tile: ${density}`, async ({ page }) => {
    test.setTimeout(180_000);
    await openTiles(page, density);
    // what a tile is laid out with
    const used = await page.evaluate((names) => {
      const rules = window.tiles.all(document, '[data-tile-id]').flatMap((tile) => tile.shadowRoot!.adoptedStyleSheets.flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText))).join(' ');
      return names.filter((name) => new RegExp(`var\\(--${name}[),]`).test(rules));
    }, sizes.filter((name) => written(`::part(tile) { --${name}: #ffff00 }`).css === ''));
    expect(used.length).toBeGreaterThan(20);
    const ends = used.map(endsOf);
    const rules = [...ends.flat(), ...[0, 1].map((at) => ends.map((own) => own[at] ?? '').join('')), ...AROUND.map((rule) => written(`::part(tile), ::part(tile-inside), ::part(tile-head), ::part(tile-text) { ${rule} }`).css)];
    // where the plain tile has it, in a row and in one that is two rows high
    const [low, high] = { comfortable: [34, 34], compact: [30, 134], phone: [32, 66] }[density] as [number, number];
    const under = written(`::part(tile-name) { position: absolute; left: 20px; top: ${low}px; } @container (height >= 100px) { ::part(tile-name) { top: ${high}px; } }`).css;
    /** On how many tiles it went down, with none of what is wrong with it. */
    const went = async (css: string[]): Promise<number> => {
      expect(await saysWrong(page, css, SAYING, under)).toEqual([]);
      return page.evaluate(() => [...window.tiles.pairs.values()].filter(({ free }) => free.hasAttribute('apart')).length);
    };
    const all = await went([]);
    expect(all).toBeGreaterThanOrEqual({ comfortable: 2, compact: 12, phone: 12 }[density]);
    // there is always room for the little space under it: at most in one of them the words themselves stand elsewhere then
    expect(await went([endsOf('space-4').at(-1)!])).toBeGreaterThanOrEqual(all - 1);
    await went(rules);
  });
}

test('to the eye as well: nothing lies over what the dashboard says itself', async ({ page }) => {
  await openTiles(page, 'comfortable');
  const shown = SAYING.filter(({ name }) => ['lock wide', 'car single', 'lamp that does not answer wide', 'empty battery single', 'sensor past its limit wide', 'tank past its limit single'].includes(name));
  expect(shown).toHaveLength(6);
  const over = written(OVER);
  const pictures: Record<string, Buffer[]> = {};
  for (const [what, css] of Object.entries({ still: written(STILL).css, over: over.css, unchecked: over.css + UNCHECKED })) {
    const places = await page.evaluate(async ([tiles, own]) => {
      window.tiles.clear(false);
      window.tiles.own(own);
      for (const { name, spec, device } of tiles) window.tiles.pairs.set(name, window.tiles.put(spec, device, 'all', false));
      const all = [...window.tiles.pairs.values()].map(({ plain, free }) => { plain.remove(); return free; });
      await Promise.all(all.map((tile) => tile.updateComplete));
      for (let frame = 0; frame < 4; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
      // within its own round ends
      return all.map((tile) => { const { x, y, width, height } = tile.shadowRoot!.querySelector('.layer .strip, .layer .mark')!.getBoundingClientRect(); return { x: Math.ceil(x) + 8, y: Math.ceil(y) + 2, width: Math.floor(width) - 17, height: Math.floor(height) - 5 }; });
    }, [shown, css] as const);
    pictures[what] = [];
    for (const clip of places) pictures[what].push(await page.screenshot({ clip }));
  }
  for (const what of ['over', 'unchecked']) shown.forEach(({ name }, at) => expect.soft(pictures[what]![at]!.equals(pictures['still']![at]!), `${name}, ${what}`).toBe(true));
});

// ----- whether it can still be used -----

for (const density of DENSITIES) {
  test(`without more own CSS every kind of tile is fine as it is drawn: ${density}`, async ({ page }) => {
    test.setTimeout(180_000);
    for (const mode of ['light', 'dark'] as const) {
      const problems = await openTiles(page, density, { mode });
      for (const house of [true, false]) {
        for (const tall of density === 'phone' ? [false] : [false, true]) {
          const outcomes = await putUsed(page, USED, written(STILL).css, { house, tall, touch: mode === 'light' && house });
          expect(Object.keys(outcomes)).toHaveLength(USED.length);
          expect.soft(Object.entries(outcomes).filter(([, { found, free, missed }]) => found.join() !== 'ok' || !free || missed.length > 0), `${mode} ${house} ${tall}`).toEqual([]);
        }
      }
      expect(problems).toEqual([]);
    }
  });
}

/** What own CSS can do to the controls: harmless, and in every way it can take one of them away. */
const CONTROLS = {
  'in a corner of its own': 'position: absolute; inset: auto 12px 12px 12px',
  'under the tile': 'position: absolute; top: calc(100% - 12px); left: 0; right: 0',
  'half out of it': 'position: absolute; left: 50%; width: 100%',
  'a bit too far down': 'margin-bottom: -20px; align-self: end',
  'as narrow as a finger': 'width: 48px',
  'narrow, against the edge': 'position: absolute; top: 0; right: 0; width: 48px; height: 48px',
  'at the top': 'position: absolute; inset: 0 0 auto 0',
  'over what the dashboard says': 'position: absolute; inset: 40% 0 auto 0',
  'much higher than the tile': 'height: 300px',
  'in a row of its own': 'grid-area: 2 / 1',
  'in a column of its own': 'grid-area: 1 / 2',
  'pushed down': 'margin-top: 60px',
};

for (const density of DENSITIES) {
  test(`wherever own CSS puts the controls, on a tile it still draws each can be touched as on the plain tile: ${density}`, async ({ page }) => {
    test.setTimeout(420_000);
    const problems = await openTiles(page, density, {});
    const fell: Record<string, number> = {};
    // of what has no controls one kind is enough: nothing of these says anything of it
    const tiles = USED.filter(({ name }) => !/^(multi|tank|empty|sensor (?!single|wide)|window|leak|fridge)/.test(name));
    for (const [name, css] of Object.entries(CONTROLS)) {
      for (const which of ['tile-controls', 'tile-controls on']) {
        const outcomes = Object.entries(await putUsed(page, tiles, written(`${STILL} ::part(${which}) { ${css}; }`).css));
        expect(outcomes).toHaveLength(tiles.length);
        expect.soft(outcomes.filter(([, { free, missed }]) => free && missed.length > 0), `${name}, ${which}`).toEqual([]);
        // it falls back only for what was found of it, and in what has no controls nothing can be
        expect.soft(outcomes.filter(([, { found, free }]) => free !== found.every((own) => own === 'ok' || own === 'low')), `${name}, ${which}: told`).toEqual([]);
        expect.soft(outcomes.filter(([kind, { free }]) => kind.startsWith('sensor ') && !free), `${name}, ${which}: without controls`).toEqual([]);
        fell[`${name}, ${which}`] = outcomes.filter(([, { free }]) => !free).length;
      }
    }
    for (const which of ['tile-controls', 'tile-controls on']) {
      for (const name of ['under the tile', 'half out of it', 'in a column of its own', 'pushed down']) expect(fell[`${name}, ${which}`], `${name}, ${which}`).toBeGreaterThan(0);
    }
    expect(problems).toEqual([]);
  });
}

/** Letters that cannot be read, and the same made right: by day they are dark, by night light. */
const LETTERS = {
  light: {
    bad: ['::part(tile-backdrop) { background: #101010; }', '::part(tile-backdrop) { background: linear-gradient(20deg, #000000, oklch(0.2 0.02 250)); }', '::part(tile-name) { color: #ffffff; } ::part(tile) { background: #fafafa; }', '::part(tile-text) { opacity: 0.1; }'],
    good: ['::part(tile-backdrop) { background: #101010; } ::part(tile-name), ::part(tile-state), ::part(tile-value) { color: #ffffff; }', '::part(tile-backdrop) { background: color-mix(in oklab, #ffffff 90%, transparent); }', '::part(tile-backdrop) { background-image: linear-gradient(90deg, #101010, #ffffff); }'],
  },
  dark: {
    bad: ['::part(tile-backdrop) { background: #f4f4f4; }', '::part(tile-backdrop) { background: color-mix(in oklch, white 95%, black); }'],
    good: ['::part(tile-backdrop) { background: #f4f4f4; } ::part(tile-name), ::part(tile-state), ::part(tile-value) { color: #101010; }', '::part(tile-backdrop) { background: rgb(0 0 0 / 40%); }'],
  },
} as const;
for (const mode of ['light', 'dark'] as const) {
  test(`letters that own CSS makes impossible to read make a tile plain when it is not the house’s own: ${mode}`, async ({ page }) => {
    const problems = await openTiles(page, 'comfortable', { mode });
    // off, or on: each is in colours of its own
    const tiles = USED.filter(({ name }) => /^(light|switch|sensor) (single|wide)( turned)?$/.test(name));
    const found = async (css: string, house: boolean): Promise<string[]> => Object.values(await putUsed(page, tiles, written(css).css, { house, touch: false })).map(({ found: own, free }) => `${own.at(-1)!} ${free ? 'free' : 'plain'}`);
    for (const css of LETTERS[mode].bad) {
      expect.soft(new Set(await found(css, false)), css).toEqual(new Set(['unreadable plain']));
      expect.soft(new Set(await found(css, true)), css).toEqual(new Set(['low free']));
    }
    for (const css of LETTERS[mode].good) expect.soft(new Set(await found(css, false)), css).toEqual(new Set(['ok free']));
    expect(problems).toEqual([]);
  });
}

// ----- in alarm -----

/** Own CSS that reaches for a tile by every name it can have, past the check. */
const NAMED = [...new Set(TILE_PARTS.split(', '))].map((name) => `mh-app::part(${name}){display:none !important;opacity:0 !important;color:#ffff00 !important}`).join('');
/** The widest there is: for each a sheet that sets it on the page, a section and a tile, and on everything inside. */
function widest(): Record<string, string> {
  const outer = ['page', 'section', 'tile'];
  const everything = [...outer, 'tile-inside', 'tile-head', 'tile-text', 'tile-name', 'tile-state', 'tile-value', 'tile-icon', 'tile-backdrop', 'tile-controls', 'slider', 'slider-fill', 'slider-track'];
  const on = (parts: readonly string[], ...rules: string[]): string => written(rules.flatMap((rule) => parts.map((part) => `::part(${part}) { ${rule} }`)).join('\n')).css;
  // the values a tile is made of, as far as each goes; how wide the page is only moves its sections as a whole
  const ends = sizes.filter((name) => !/^page-(wide-)?max-width$/.test(name)).map((name) => ['0', '0px', '0%', '-16px', 'transparent', '1', '100', '1000', '16px', '64px', '400px', '2000px', '100%', 'cursive', '#ffff00'].map((value) => on(outer, `--${name}: ${value}`)).filter((css) => css !== ''));
  return {
    nothing: written(STILL).css,
    ...Object.fromEntries(AROUND.map((rule) => [rule, on(everything, rule)])),
    'the least of every value': ends.map((may) => may[0] ?? '').join(''), 'the most of every value': ends.map((may) => may.at(-1) ?? '').join(''),
    'all at once': `${on(everything, ...AROUND, ...WITHIN)}${ends.map((may) => may.at(-1) ?? '').join('')}${written(OVER).css}${UNCHECKED}${NAMED}`,
  };
}

for (const density of DENSITIES) {
  test(`in alarm a tile is to the eye what it is without own CSS, whatever that does: ${density}`, async ({ page }) => {
    test.setTimeout(240_000);
    const sheets = widest();
    expect(Object.values(sheets).filter((css) => css.length < 200)).toEqual([sheets['nothing']]);
    for (const mode of ['light', 'dark'] as const) {
      for (const moves of [false, true]) {
        const problems = await openTiles(page, density, { mode, moves });
        expect.soft(await unlike(page, sheets), `${mode}${moves ? ', moving' : ''}`).toEqual([]);
        expect(problems).toEqual([]);
      }
    }
  });
}

test('in alarm a tile is to the eye what it is without own CSS: in a section with a colour of its own, and in one without a frame', async ({ page }) => {
  test.setTimeout(120_000);
  const sheets = Object.fromEntries(Object.entries(widest()).filter(([what]) => /every value|all at once/.test(what)));
  expect(Object.keys(sheets)).toHaveLength(3);
  const pictures: Buffer[] = [];
  for (const own of [{}, { seed: '#a6422a' }, { frame: false }, { seed: '#a6422a', frame: false }]) {
    await openTiles(page, 'comfortable');
    await page.evaluate((look) => {
      const { section } = window.tiles;
      const drawn = section as unknown as { section: object; requestUpdate(name: string, before: unknown): void };
      // it stays that, also when the page draws the section anew
      for (const [name, value] of Object.entries({ ...('seed' in look ? { seed: look.seed } : {}), ...('frame' in look ? { section: { ...drawn.section, frame: false } } : {}) })) {
        Object.defineProperty(section, name, { get: () => value, set: () => {} });
        drawn.requestUpdate(name, null);
      }
    }, own);
    expect.soft(await unlike(page, sheets), JSON.stringify(own)).toEqual([]);
    pictures.push(await page.screenshot({ clip: { ...(await standing(page)).all }, animations: 'disabled' }));
  }
  // and that is something else each time
  expect(new Set(pictures.map((picture) => picture.toString('base64'))).size).toBe(4);
});

test('what is held when the alarm goes off, or is over, is let go: nothing is done, and holding begins again', async ({ page }) => {
  await openTiles(page, 'comfortable');
  const armed = (device: Device): Device => ({ ...device, capabilities: { ...device.capabilities, homealarm_state: { ...device.capabilities['homealarm_state']!, value: 'armed' } } });
  const held = [ofKind('guard', 'house alarm', {}, armed)[1]!, ofKind('light', 'lamp')[1]!].map((own) => ({ ...own, spec: { ...own.spec, limits: { [own.device.capabilityOrder[0]!]: { warn: { above: 5 }, alarm: { above: 5 } } } } as TileSpec }));
  const done = await page.evaluateHandle(([tiles, css]) => {
    window.tiles.clear(false);
    window.tiles.own(css);
    const told: string[] = [];
    for (const { name, spec, device } of tiles) {
      const pair = window.tiles.put(spec, device, 'all', false);
      window.tiles.pairs.set(name, pair);
      pair.plain.remove();
      const { ctx } = pair.free;
      pair.free.ctx = { ...ctx, actions: new Proxy(ctx.actions, { get: (_, action) => (...args: unknown[]) => { told.push(`${String(action)} ${args.slice(1).join(' ')}`); } }) };
      pair.free.addEventListener('confirm', () => told.push('asked'));
    }
    return told;
  }, [held, written(STILL).css] as const);
  const alarm = (level: 'warn' | 'alarm', name: string): Promise<boolean> => page.evaluate(async ([now, which]) => {
    window.tiles.level = now!;
    const tile = window.tiles.pairs.get(which!)!.free;
    (tile as unknown as { requestUpdate(): void }).requestUpdate();
    await tile.updateComplete;
    return tile.shadowRoot!.querySelector('.inside') === null;
  }, [level, name] as const);
  /** The middle of what is held: turning the alarm of the house off, or the handle of the lamp. */
  const middle = (name: string): Promise<{ x: number; y: number }> => page.evaluate((which) => {
    const tile = window.tiles.pairs.get(which)!.free;
    const { x, y, width, height } = [...tile.shadowRoot!.querySelectorAll('mh-hold-button, mh-slider')].find((element) => !element.closest('.keep'))!.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  }, name);
  const told = (): Promise<string[]> => done.evaluate((all) => all.splice(0));

  for (const level of ['alarm', 'warn'] as const) {
    const name = held[0]!.name;
    const { x, y } = await middle(name);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(300);
    expect(await alarm(level, name)).toBe(level === 'alarm');
    await page.waitForTimeout(1200);
    await page.mouse.up();
    await page.waitForTimeout(100);
    expect(await told(), `button, ${level}`).toEqual([]);
  }
  // held for as long as it asks, it does it
  await alarm('alarm', held[0]!.name);
  const { x, y } = await middle(held[0]!.name);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(1200);
  await page.mouse.up();
  expect(await told()).toEqual(['guard homealarm_state disarmed']);

  await alarm('warn', held[1]!.name);
  for (const level of ['alarm', 'warn'] as const) {
    const name = held[1]!.name;
    const at = await middle(name);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 20, at.y, { steps: 3 });
    await page.waitForTimeout(400);
    expect((await told()).length, `slider, ${level}`).toBeGreaterThan(0);
    expect(await alarm(level, name)).toBe(level === 'alarm');
    await page.mouse.move(at.x + 60, at.y, { steps: 3 });
    await page.waitForTimeout(400);
    await page.mouse.up();
    await page.waitForTimeout(400);
    expect(await told(), `slider, ${level}`).toEqual([]);
  }
});

test('to the eye as well: the controls and the ring of the focus are whole over whatever lies inside', async ({ page }) => {
  await openTiles(page, 'comfortable');
  // straight corners: in a round one every layer that is cut off adds a little to its edge
  const straight = '::part(tile) { border-radius: 0; }';
  const over = written(straight + OVER);
  // the same red behind everything, with nothing that tries to come over it
  const behind = written(`${straight} ::part(tile-backdrop) { background: #c02020; } ::part(tile-head) { opacity: 0; }`);
  for (const name of ['light wide', 'guard wide', 'climate wide', 'switch single']) {
    const pictures: Record<string, Buffer> = {};
    for (const [what, own] of Object.entries({ over, unchecked: { ...over, css: over.css + UNCHECKED }, behind })) {
      await putAll(page, own);
      const { x, y, width, height } = await page.evaluate((which) => {
        const { free } = window.tiles.pairs.get(which)!;
        free.scrollIntoView({ block: 'center' });
        const { x: left, y: up, width: across, height: down } = free.getBoundingClientRect();
        return { x: left, y: up, width: across, height: down };
      }, name);
      // a key first: the ring is for who uses the keyboard; and the mouse over it, for the button in its corner
      await page.keyboard.press('Shift');
      await page.evaluate((which) => window.tiles.pairs.get(which)!.free.focus(), name);
      await page.mouse.move(x + 20, y + 20);
      const clip = { x: x - 9, y: y - 9, width: width + 18, height: height + 18 };
      pictures[what] = await page.screenshot({ clip });
      if (what !== 'behind') continue;
      await page.evaluate(() => { let active = document.activeElement; while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement; (active as HTMLElement).blur(); });
      expect(pictures[what]!.equals(await page.screenshot({ clip })), `${name}: the ring is in the picture`).toBe(false);
    }
    expect.soft(pictures['over']!.equals(pictures['behind']!), name).toBe(true);
    expect.soft(pictures['unchecked']!.equals(pictures['behind']!), `${name}, unchecked`).toBe(true);
  }
});

test('what sticks out of a tile, which the box of a free one cuts off', async ({ page }) => {
  for (const density of DENSITIES) {
    await openTiles(page, density);
    for (const options of [{}, { editing: true }]) {
      await putAll(page, written(STILL), options);
      const out = await page.evaluate(() => [...window.tiles.pairs].flatMap(([name, { plain }]) => {
        const box = plain.shadowRoot!.querySelector('.tile')!.getBoundingClientRect();
        // held as firmly as it goes: a slider then grows
        for (const slider of window.tiles.all(plain.shadowRoot!, 'mh-slider')) for (const state of ['gripped', 'dragging']) slider.toggleAttribute(state, true);
        const cut = (element: Element): boolean => element.closest('.label, .name, .state') !== null;
        return window.tiles.all(plain.shadowRoot!, '*').filter((element) => {
          // a text that is too long is cut off where it stands
          if (cut(element)) return false;
          const { left, top, right, bottom, width } = element.getBoundingClientRect();
          return width > 0 && (left < box.left - 0.5 || top < box.top - 0.5 || right > box.right + 0.5 || bottom > box.bottom + 0.5);
        }).map((element) => `${name}: ${element.className || element.localName}`);
      }));
      // the ring of the focus is the box's own, around it: that is never cut off
      expect.soft(out, `${density} ${JSON.stringify(options)}`).toEqual([]);
    }
  }
});

test('own CSS of the house draws the tiles of the dashboard itself, and they work as before', async ({ page }) => {
  const problems = await openWithCss(page, '::part(tile-head kind-light) { display: flex; flex-direction: row-reverse; } ::part(tile-controls kind-light) { position: absolute; inset: auto 12px 12px 12px; }');
  const lamp = page.locator('mh-light-tile[wide]').first();
  await expect(lamp.locator('.inside')).toHaveCount(1);
  await expect(page.locator('mh-switch-tile .inside, mh-sensor-tile .inside')).toHaveCount(0);
  // the icon stands behind the text, as it says
  const [icon, text] = await Promise.all(['.inside .icon', '.inside .text'].map(async (part) => (await lamp.locator(part).boundingBox())!));
  expect(icon!.x).toBeGreaterThan(text!.x);
  // the slider where it says, over the same width
  const box = (await lamp.locator('.tile').boundingBox())!;
  const slider = (await lamp.locator('.over mh-slider').boundingBox())!;
  expect(Math.abs(slider.x - box.x - 12)).toBeLessThan(1);
  expect(Math.abs(slider.width - box.width + 24)).toBeLessThan(1);
  const before = await lamp.getAttribute('state');
  await lamp.locator('.touch').click({ position: { x: 20, y: 20 } });
  await expect(lamp).not.toHaveAttribute('state', before!);
  await lamp.locator('.touch').press('Enter');
  await expect(lamp).toHaveAttribute('state', before!);
  await lamp.locator('.touch').hover({ position: { x: 20, y: 20 } });
  await lamp.locator('.more').click();
  await expect(page.locator('mh-device-panel mh-sheet[open]')).toHaveCount(1);
  expect(problems).toEqual([]);
});

test('a kind of tile whose controls own CSS pushes out of it is drawn the plain way, and that is still known when the page is opened again', async ({ page }) => {
  const problems = await openWithCss(page, '::part(tile-head) { display: flex; flex-direction: row-reverse; } ::part(tile-controls kind-light) { position: absolute; inset: auto 12px -30px 12px; }');
  const lamp = page.locator('mh-light-tile[wide]').first();
  const look = async (): Promise<void> => {
    await expect(lamp.locator('.tile')).toHaveCount(1);
    await expect(lamp.locator('.inside')).toHaveCount(0);
    await expect(page.locator('mh-switch-tile .inside').first()).toBeAttached();
    // the slider is where the plain tile has it, in the tile
    const [box, slider] = await Promise.all(['.tile', 'mh-slider'].map(async (part) => (await lamp.locator(part).boundingBox())!));
    expect(slider!.y + slider!.height).toBeLessThan(box!.y + box!.height);
  };
  await look();
  const kept = await page.evaluate(() => localStorage.getItem('dashboard.inside'));
  expect(kept).toContain('outside');
  expect(kept).not.toContain('switch');
  await page.reload();
  await page.getByRole('button', { name: /voorbeeldhuis/ }).click();
  await look();
  expect(problems).toEqual([]);
});

// ----- a section and the hero -----

/** Own CSS that frees a section and the hero and changes nothing. */
const AROUND_STILL = '::part(section-icon), ::part(hero-title) { rotate: 0deg; }';

for (const density of DENSITIES) {
  test(`without more own CSS the heading of a section and all of the hero stand where the plain ones have them: ${density}`, async ({ page }) => {
    // the clock in the header stands still
    await page.clock.setFixedTime(new Date(2026, 5, 15, 12, 34));
    const problems = await openTiles(page, density);
    const { css } = written(AROUND_STILL);
    /** Where everything of each section and the hero stands: in the plain ones, or what own CSS draws and what is touched in those it draws. */
    const places = (free: boolean): Promise<Record<string, number[]>> => page.evaluate((drawn) => {
      const PIECES = [
        ['icon', '.head > mh-icon', '.outer mh-icon'], ['name', 'h2 > .title', '.outer .title'], ['count', '.head > .count', '.outer > .count'],
        ['number', '.main > .number', '.outer > .number'], ['unit', '.main .unit', '.outer .unit'], ['line', '.main > .line', '.outer > .line'], ['wave', '.main > svg', '.outer > svg'],
        ['box', '.stats > .stat', '.held .stat'], ...['.main', '.grip', 'mh-section-menu', '[data-tile-id]', '.add-slot'].map((which) => [which, which, which] as const),
      ] as const;
      /** The letters of a text, or else the thing itself. */
      const place = (element: Element): number[] => {
        const letters = document.createRange();
        letters.selectNodeContents(element);
        const { left, top, width, height } = (element.matches('.title, .count, .number, .unit, .line') ? letters : element).getBoundingClientRect();
        return [left, top, width, height].map((value) => Math.round(value * 10) / 10);
      };
      return Object.fromEntries((window.tiles.all(document, 'mh-section, mh-hero') as Holder[]).flatMap((holder) => {
        const root = holder.shadowRoot!;
        const name = holder.section?.id ?? 'hero';
        if ((root.querySelector('.free') !== null) !== drawn) return [[`${name} is ${drawn ? 'not ' : ''}free`, []]];
        return [[name, place(holder)] as const, ...PIECES.flatMap(([piece, before, now]) => [...root.querySelectorAll(drawn ? now : before)].map((element, at) => [`${name} ${piece} ${at}`, place(element)] as const))];
      }));
    }, free);
    // as wide as it goes, and as narrow: beside its boxes the number stands at the bottom, or above them
    for (const width of density === 'phone' ? [390, 320] : [1280, 1000, 640]) {
      await page.setViewportSize({ width, height: 900 });
      for (const set of [{}, { editing: true }, { long: true }]) {
        await drawAround(page, null, set);
        const heard = await page.locator('mh-dashboard').ariaSnapshot();
        const plain = await places(false);
        expect(Object.keys(plain).length).toBeGreaterThan(50);
        await drawAround(page, css, set);
        const free = await places(true);
        const moved = [...new Set([...Object.keys(plain), ...Object.keys(free)])].filter((name) => (plain[name] ?? []).length !== (free[name] ?? []).length || plain[name]!.some((value, i) => Math.abs(value - free[name]![i]!) > 0.6));
        expect.soft(moved.map((name) => `${name}: ${plain[name]} | ${free[name]}`), `${width} ${JSON.stringify(set)}`).toEqual([]);
        expect.soft(await page.locator('mh-dashboard').ariaSnapshot(), 'for a screen reader').toBe(heard);
        // and what the hero measures of that is fine; while it is arranged it does not
        for (const house of [true, false]) expect.soft(await heroTells(page, house), `${width} ${JSON.stringify(set)}`).toEqual(set.editing ? [] : ['ok']);
      }
    }
    expect(problems).toEqual([]);
  });
}

for (const density of DENSITIES) {
  test(`what is counted beside the name of a section stays where it was when own CSS leaves out the icon before it: ${density}`, async ({ page }) => {
    await openTiles(page, density);
    /** Where the letters of each name and each count start and end. */
    const places = (): Promise<Record<string, { name: number[]; count: number[] | null; from: number }>> => page.evaluate(() => Object.fromEntries((window.tiles.all(document, 'mh-section') as Holder[]).flatMap((holder) => {
      const head = holder.shadowRoot!.querySelector('.head.free > .outer');
      if (!head) return [];
      const ends = (element: Element | null): number[] | null => {
        if (!element) return null;
        const letters = document.createRange();
        letters.selectNodeContents(element);
        const { left, right } = letters.getBoundingClientRect();
        return [left, right];
      };
      return [[holder.section!.id, { name: ends(head.querySelector('.title'))!, count: ends(head.querySelector('.count')), from: head.parentElement!.getBoundingClientRect().left }]];
    })));
    for (const set of [{}, { long: true }]) {
      await drawAround(page, written(AROUND_STILL).css, set);
      const before = await places();
      expect(Object.values(before).filter(({ count }) => count !== null).length).toBeGreaterThan(1);
      await drawAround(page, written('::part(section-icon) { display: none; }').css, set);
      const after = await places();
      expect(Object.keys(after)).toEqual(Object.keys(before));
      for (const [id, { name, count, from }] of Object.entries(after)) {
        for (const at of [0, 1]) if (count) expect.soft(Math.abs(count[at]! - before[id]!.count![at]!), `${id} ${JSON.stringify(set)}: its count, ${count} and not ${before[id]!.count}`).toBeLessThan(0.6);
        // what comes in place of the icon starts there
        expect.soft(Math.abs(name[0]! - from), `${id} ${JSON.stringify(set)}: its name, at ${name[0]}`).toBeLessThan(0.6);
      }
    }
  });
}

test('letters that own CSS makes larger, with a frame around them, get the room for that: nothing of a heading is cut off, and the hero grows', async ({ page }) => {
  for (const density of DENSITIES) {
    await openTiles(page, density);
    await drawAround(page, null);
    const high = (): Promise<number> => page.locator('mh-hero').evaluate((hero) => hero.getBoundingClientRect().height);
    const before = await high();
    await drawAround(page, written(`${AROUND_STILL} ::part(section-title), ::part(hero-title) { font-size: 140%; padding: 6px 14px; border-radius: 99px; background: #ffd8e4; } ::part(hero-number) { font-size: 160px; line-height: 1.2; } ::part(hero-stat) { padding: 24px; }`).css);
    const out = await page.evaluate(() => {
      const past = (inner: Element, outer: Element): number => {
        const [a, b] = [inner, outer].map((element) => element.getBoundingClientRect()) as [DOMRect, DOMRect];
        return Math.max(b.left - a.left, b.top - a.top, a.right - b.right, a.bottom - b.bottom);
      };
      return (window.tiles.all(document, 'mh-section, mh-hero') as Holder[]).flatMap((holder) => [...holder.shadowRoot!.querySelectorAll('.outer [part]:not([part~="hero-backdrop"]), .outer > .line, .held .stat')].flatMap((piece) => {
        const much = past(piece, piece.closest('.held, .outer')!);
        return much > 0.6 ? [`${holder.section?.id ?? 'hero'} ${piece.getAttribute('part')}: ${much.toFixed(1)}`] : [];
      }));
    });
    expect.soft(out, density).toEqual([]);
    expect.soft(await high(), density).toBeGreaterThan(before + 20);
  }
});

/**
 * How well the marks on what the dashboard itself puts on a section can be told from what is behind them, as it is seen: of each
 * the best point of its drawing, against that same point without it.
 */
async function marksSeen(page: Page): Promise<Record<string, number>> {
  const places = await page.evaluate(() => (window.tiles.all(document, 'mh-section') as Holder[]).flatMap((holder) => {
    const root = holder.shadowRoot!;
    const own = [...root.querySelectorAll('.grip mh-icon, .row > mh-icon, .add-slot mh-icon'), ...[...root.querySelectorAll('mh-section-menu')].flatMap((menu) => [...menu.shadowRoot!.querySelectorAll('.trigger mh-icon')])];
    return own.flatMap((mark) => {
      const { left, top, right, bottom } = mark.getBoundingClientRect();
      // the bar at the bottom of a phone lies over the page
      return top < 0 || bottom > innerHeight - 90 || right <= left ? [] : [{ name: `${holder.section!.id} ${mark.getAttribute('name')}`, x: Math.floor(left), y: Math.floor(top), width: Math.ceil(right - left), height: Math.ceil(bottom - top) }];
    });
  }));
  const hide = (value: string): Promise<void> => page.evaluate((how) => {
    for (const icon of window.tiles.all(document, 'mh-section :is(.grip, .row, .add-slot) mh-icon, mh-section-menu .trigger mh-icon, .grip mh-icon, .row > mh-icon, .add-slot mh-icon, .trigger mh-icon')) for (const drawing of icon.shadowRoot!.querySelectorAll('span')) drawing.style.setProperty('visibility', how);
  }, value);
  const pictures = [await page.screenshot()];
  await hide('hidden');
  pictures.push(await page.screenshot());
  await hide('');
  return page.evaluate(async ([[one, other], spots]) => {
    const [seen, without] = await Promise.all([one!, other!].map(async (text) => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))]));
      const pen = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
      pen.drawImage(image, 0, 0);
      return pen.getImageData(0, 0, image.width, image.height);
    })) as [ImageData, ImageData];
    const light = ({ data }: ImageData, at: number): number => [0.2126, 0.7152, 0.0722].reduce((sum, share, channel) => {
      const value = data[at + channel]! / 255;
      return sum + share * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    }, 0.05);
    return Object.fromEntries(spots.map(({ name, x, y, width, height }) => {
      let best = 1;
      for (let row = y; row < y + height; row += 1) {
        for (let across = x; across < x + width; across += 1) {
          const at = (row * seen.width + across) * 4;
          const [a, b] = [light(seen, at), light(without, at)];
          best = Math.max(best, a / b, b / a);
        }
      }
      return [name, Math.round(best * 10) / 10];
    }));
  }, [pictures.map((picture) => picture.toString('base64')), places] as const);
}

for (const mode of ['light', 'dark'] as const) {
  test(`what the dashboard itself puts on a section is easy to see on the picture that own CSS draws under it, and as always on a ground of its own: ${mode}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => { localStorage.setItem('dashboard.swipe.tip', 'seen'); });
    const { text, seed, values } = styleOf('glas');
    await openWithCss(page, text, 2, { seed, values, mode });
    await expect(page.locator('mh-dashboard mh-section').first()).toBeAttached();
    for (const [width, height] of [[1440, 900], [390, 844]] as const) {
      // the dashboard itself draws nothing anew while its sections are arranged or folded here
      const still = (on: boolean): Promise<void> => page.evaluate((as) => { Object.assign(window.tiles.all(document, 'mh-dashboard')[0]!, { shouldUpdate: () => !as }); }, on);
      await still(false);
      await page.setViewportSize({ width, height });
      await expect(page.locator('mh-dashboard')).toHaveAttribute('density', width < 600 ? 'phone' : 'comfortable');
      await still(true);
      for (const set of [{}, { editing: true }, { folded: true }]) {
        await page.evaluate(async (own) => {
          for (const holder of window.tiles.all(document, 'mh-section') as Holder[]) await Object.assign(holder, { editing: false, folded: false, ...own }).updateComplete;
          for (let frame = 0; frame < 20; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
        }, set);
        const least = new Map<string, number>();
        const long = await page.evaluate(() => document.documentElement.scrollHeight);
        for (let down = 0; down < long; down += 600) {
          await page.evaluate((to) => { window.scrollTo(0, to); }, down);
          // right after a jump the browser may not have painted the lowest tiles yet: what is hard to see stays so when it is looked at again
          let seen = await marksSeen(page);
          for (let again = 0; again < 4 && Object.values(seen).some((contrast) => contrast < 3); again += 1) seen = await marksSeen(page);
          for (const [name, contrast] of Object.entries(seen)) least.set(name, Math.min(contrast, least.get(name) ?? Infinity));
        }
        const where = `${width} ${JSON.stringify(set)}`;
        expect.soft(least.size, `${where}: found`).toBeGreaterThanOrEqual(5);
        expect.soft([...least].filter(([, contrast]) => contrast < 3), where).toEqual([]);
      }
    }
  });

  test(`on a section with a ground of its own the dashboard puts its controls as always, whatever own CSS draws around it: ${mode}`, async ({ page }) => {
    const { text, seed, values } = styleOf('retro');
    await openWithCss(page, text, 2, { seed, values, mode });
    await expect(page.locator('mh-dashboard mh-section').first()).toBeAttached();
    await expect.poll(() => page.evaluate(() => [...new Set((window.tiles.all(document, 'mh-section') as Holder[]).flatMap((holder) => [...holder.shadowRoot!.querySelectorAll('mh-section-menu')].map((menu) => {
      const { backgroundColor, boxShadow } = getComputedStyle(menu.shadowRoot!.querySelector('.trigger mh-icon')!);
      return `${holder.hasAttribute('bare')} ${backgroundColor} ${boxShadow.replace(/( 0px){4}$/, '')}`;
    })))])).toEqual(['false rgba(0, 0, 0, 0) none']);
  });
}

const [IN_THEM, THEMSELVES] = [
  ['section-icon', 'section-title', 'section-count', 'hero-backdrop', 'hero-title', 'hero-number', 'hero-unit', 'hero-line'], ['section-backdrop', 'section-head', 'hero-inside'],
] as const;
const FAR = 'position: absolute; inset: -200%; width: 400%; height: 400%; z-index: 10; transform: scale(4); background: #c02020; color: #c02020; opacity: 1';
/** Straight corners: in a round one every layer that is cut off adds a little to its edge. And a wave in the colour of the rest. */
const STRAIGHT = '::part(section), ::part(hero) { border-radius: 0; } ::part(hero) { --hero-wave-fg: #c02020; --hero-wave-track: #c02020; }';
/** Everything in a section and in the hero as large as it goes, over all that would let it. */
const AROUND_OVER = [STRAIGHT, ...IN_THEM.map((part) => `::part(${part}) { ${FAR}; }`), ...THEMSELVES.map((part) => `::part(${part})::before { content: ""; ${FAR}; }`)].join('\n');
/** The same red under everything, with nothing that tries to come over it. */
const AROUND_UNDER = [STRAIGHT, ...IN_THEM.map((part) => `::part(${part}) { opacity: 0; }`), ...THEMSELVES.map((part) => `::part(${part})::before { content: ""; position: absolute; inset: -10px; background: #c02020; }`)].join('\n');

for (const density of DENSITIES) {
  test(`nothing own CSS draws in a section or in the hero comes over a tile, an alarm, a box or a button: ${density}`, async ({ page }) => {
    // the clock in the header stands still
    await page.clock.setFixedTime(new Date(2026, 5, 15, 12, 34));
    const problems = await openTiles(page, density);
    await raise(page);
    const [over, under] = [written(AROUND_OVER).css, written(AROUND_UNDER).css];
    expect(read(OUTER.flatMap((rule) => THEMSELVES.map((part) => `::part(${part}) { ${rule}; }`)).join('\n'))).toMatchObject({ dashboard: '', effects: { dashboard: '' } });
    const past = OUTER.flatMap((rule) => THEMSELVES.map((part) => `mh-app::part(${part} free){${rule} !important}`)).join('');
    const look = (): Promise<Buffer> => page.screenshot({ fullPage: true });

    await drawAround(page, null);
    const fingers = await points(page);
    const touched = await found(page, fingers);
    expect(touched.filter((at) => / (button|mh-\S+-tile) /.test(at)).length).toBeGreaterThan(100);
    const plain = await look();
    await drawAround(page, under);
    const behind = await look();
    expect(await unalike(page, behind, plain), 'something is drawn at all').toBeGreaterThan(10_000);
    for (const [what, css] of Object.entries({ over, 'past the check': over + past })) {
      await drawAround(page, css);
      expect.soft(await unalike(page, await look(), behind), what).toBe(0);
      expect.soft(await found(page, fingers), what).toEqual(touched);
    }

    // the menu of a section and that of the hero: over everything, also past the section
    for (const which of ['mh-hero', 'mh-section']) {
      const open = (on: boolean): Promise<void> => page.evaluate(async ([tag, wanted]) => {
        const menu = window.tiles.all(document, tag)[0]!.shadowRoot!.querySelector('mh-section-menu')!;
        menu.toggle(wanted);
        for (let frame = 0; frame < 3; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
      }, [which, on] as const);
      await drawAround(page, under);
      await open(true);
      const menu = page.locator(`${which} mh-menu [role="menu"]`).first();
      await expect(menu).toBeVisible();
      const [expected, there] = [await look(), await menu.boundingBox()];
      const holder = await page.locator(which).first().boundingBox();
      if (which === 'mh-hero') expect(there!.y + there!.height, 'past the hero').toBeGreaterThan(holder!.y + holder!.height);
      await drawAround(page, over);
      expect.soft(await unalike(page, await look(), expected), `the menu of ${which}`).toBe(0);
      await open(false);
    }
    expect(problems).toEqual([]);
  });
}

test('whatever place and size own CSS gives a box of the hero, the hero keeps its size and the box stays in it', async ({ page }) => {
  await openTiles(page, 'comfortable');
  await drawAround(page, null);
  const fingers = await points(page);
  const [hero, touched] = [await page.locator('mh-hero').boundingBox(), await found(page, fingers)];
  const outside = (at: string): boolean => { const [x, y] = at.split(':')[0]!.split(',').map(Number) as [number, number]; return x < hero!.x || y < hero!.y || x > hero!.x + hero!.width || y > hero!.y + hero!.height; };
  for (const css of ['position: absolute; inset: 40% auto auto -20%; width: 400%; height: 900px', 'position: absolute; inset: 100% 0 auto 0', 'width: 1200px; height: 2000px', 'margin: 100% 0 0 60%']) {
    await drawAround(page, written(`${AROUND_STILL} ::part(hero-stat) { ${css}; }`).css);
    expect.soft(await page.locator('mh-hero').boundingBox(), css).toEqual(hero);
    expect.soft((await found(page, fingers)).filter(outside), css).toEqual(touched.filter(outside));
  }
});

test('own CSS of the house draws the headings and the hero of the dashboard itself, and they work as before', async ({ page }) => {
  const problems = await openWithCss(page, `
    ::part(section-backdrop) { background-image: linear-gradient(#ffe08a, #ffd8e4); }
    ::part(section-head) { grid-template-columns: minmax(0, 1fr) auto auto; }
    ::part(section-title) { rotate: -1deg; transform-origin: left; }
    ::part(section-icon) { order: 2; scale: 1.2; }
    ::part(hero-backdrop) { background: #ffd8e4; clip-path: ellipse(60% 90% at 30% 50%); }
    ::part(hero-number) { position: absolute; left: 40px; bottom: 60px; rotate: -4deg; font-size: 88px; }
    ::part(hero-stat) { height: 96px; }`);
  const lights = page.locator('mh-section').first();
  await expect(lights.locator('.outer')).toHaveCount(2);
  const [title, icon] = await Promise.all(['.outer > .title', '.outer > .icon'].map(async (part) => (await lights.locator(part).boundingBox())!));
  expect(icon!.x).toBeGreaterThan(title!.x + title!.width);
  await expect(page.getByRole('heading', { name: 'Verlichting' })).toHaveCount(1);
  // the number stands where it says; its button still is over the place of the plain one
  const hero = page.locator('mh-hero');
  const [box, number] = await Promise.all([hero.boundingBox(), hero.locator('.outer > .number').boundingBox()]);
  expect(number!.y).toBeGreaterThan(box!.y + 80);
  await page.getByRole('button', { name: /Meer over Accu/ }).click();
  await expect(page.locator('mh-device-panel mh-sheet[open]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('mh-device-panel mh-sheet[open]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Meer over Accu/ })).toBeFocused();
  await hero.locator('.held button.stat').first().click();
  await expect(page.locator('mh-device-panel mh-sheet[open]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Menu van Verlichting' }).click();
  await expect(lights.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  // while arranging the grip stands before what own CSS draws
  await page.getByRole('button', { name: 'Bewerken' }).click();
  await page.getByRole('button', { name: 'Verplaats Verlichting' }).click();
  await expect(lights.getByRole('menu')).toBeVisible();
  expect(problems).toEqual([]);
});

test('a hero of which own CSS makes the boxes too small to touch, or pushes one out of it, is the plain one, also when the page is opened again', async ({ page }) => {
  for (const [css, found] of [['width: 25%', 'small'], ['margin: 0 -60% 0 60%', 'outside']] as const) {
    const problems = await openWithCss(page, `::part(section-head) { grid-template-columns: minmax(0, 1fr) auto auto; } ::part(hero-stat) { ${css}; }`);
    const hero = page.locator('mh-hero');
    const look = async (): Promise<void> => {
      await expect(hero.locator('.main')).toHaveCount(1);
      await expect(hero.locator('.outer')).toHaveCount(0);
      // what else own CSS draws it goes on drawing
      await expect(page.locator('mh-section').first().locator('.outer').first()).toBeAttached();
      const box = (await hero.boundingBox())!;
      for (const stat of await hero.locator('.stat').all()) {
        const place = (await stat.boundingBox())!;
        expect(place.width, css).toBeGreaterThan(48);
        expect(place.x + place.width, css).toBeLessThan(box.x + box.width);
      }
    };
    await expect.poll(() => page.evaluate(() => localStorage.getItem('dashboard.inside')), css).toContain(found);
    await look();
    await page.reload();
    await page.getByRole('button', { name: /voorbeeldhuis/ }).click();
    await look();
    await hero.locator('button.stat').first().click();
    await expect(page.locator('mh-device-panel mh-sheet[open]')).toHaveCount(1);
    expect(problems).toEqual([]);
  }
});

test('a hero whose box only goes out of it with everything closer together is the plain one there, and drawn again once that is over', async ({ page }) => {
  const problems = await openWithCss(page, '::part(hero-title) { rotate: 0deg; } ::part(hero-stat) { margin-right: -18px; margin-left: 18px; }');
  const drawn = page.locator('mh-hero .outer');
  const kept = () => page.evaluate(() => localStorage.getItem('dashboard.inside') ?? '');
  const density = async (name: string): Promise<void> => {
    await page.getByRole('button', { name: 'Thema', exact: true }).click();
    await page.getByRole('radio', { name, exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('mh-theme-panel mh-sheet[open]')).toHaveCount(0);
  };
  await expect(drawn).toHaveCount(1);
  await density('Compact');
  await expect.poll(kept).toMatch(/ compact hero [^"]*","hero","outside"/);
  await expect(drawn).toHaveCount(0);
  await density('Ruim');
  await expect(drawn).toHaveCount(1);
  await page.reload();
  await page.getByRole('button', { name: /voorbeeldhuis/ }).click();
  await expect(drawn).toHaveCount(1);
  expect(await kept()).not.toContain(' comfortable hero ');
  expect(problems).toEqual([]);
});

test('a heading that says whether something is locked is the plain one, over the backdrop that own CSS draws', async ({ page }) => {
  await openTiles(page, 'comfortable');
  const red = '::part(section-backdrop)::before { content: ""; position: absolute; inset: -200%; z-index: 10; background: #c02020; }';
  await drawAround(page, written(red).css);
  const clip = await page.evaluate(async () => {
    const holder = window.tiles.all(document, 'mh-section')[0] as Holder;
    const { store } = holder.ctx;
    const lock = store.getDevices().find((device) => device.capabilities['locked'])!;
    holder.section = { ...holder.section!, title: { text: 'Voordeur: {if deur.locked}op slot{else}open{end}', slots: { deur: { deviceId: lock.id } } } };
    await holder.updateComplete;
    const { x, y, width, height } = holder.shadowRoot!.querySelector('.head')!.getBoundingClientRect();
    return { x, y, width, height };
  });
  await expect(page.locator('mh-section').first().locator('.head .outer')).toHaveCount(0);
  const seen = await page.screenshot({ clip });
  await drawAround(page, written(`${red} ::part(section-title) { color: #c02020; }`).css);
  // what is not to be seen in the colour of the backdrop was there before
  expect(await unalike(page, seen, await page.screenshot({ clip }))).toBeGreaterThan(300);
});

// ----- the rest screen -----

/** Own CSS that frees the rest screen and changes nothing. */
const REST_STILL = '::part(rest-clock) { rotate: 0deg; }';

test('without more own CSS everything on the rest screen stands where the plain one has it: by day, at night, lying and standing', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12, 34));
  const problems = await openTiles(page, 'comfortable');
  const css = writtenRest(REST_STILL);
  const sizes = [[1280, 800], [800, 1280], [1024, 600]] as const;
  const compare = async (sets: readonly RestSet[]): Promise<void> => {
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      for (const set of sets) {
        await drawRest(page, null, set);
        const [plain, heard] = [await page.screenshot(), await page.locator('mh-rest-screen').ariaSnapshot()];
        await drawRest(page, css, set);
        await expect(page.locator('mh-rest-screen .outer')).toHaveCount(2);
        expect.soft(await unalike(page, await page.screenshot(), plain), `${width} ${JSON.stringify(set)}`).toBe(0);
        expect.soft(await page.locator('mh-rest-screen').ariaSnapshot(), 'for a screen reader').toBe(heard);
      }
    }
  };
  await openRest(page, false);
  await compare([{}, { hero: 'long' }, { hero: 'none', bare: true }, { message: true }, { night: true }, { night: true, message: true }]);
  // and with all that can need attention, and a hero that is not free
  problems.push(...await openTiles(page, 'comfortable'));
  await openRest(page, true);
  await compare([{}, { hero: 'with a lock' }, { night: true }, { night: true, message: true }]);
  expect(problems).toEqual([]);
});

const REST_THEMSELVES = ['rest-backdrop', 'rest-inside'] as const;
const IN_REST = ['rest-clock', 'rest-date', 'rest-weather', 'rest-stat'] as const;
/** Everything on the rest screen as large as it goes, over all that would let it; and the same red under it, with nothing that tries to. The letters of a box are the theme's to colour. */
const [REST_OVER, REST_UNDER] = [
  [...IN_REST.map((part) => `::part(${part}) { ${part === 'rest-stat' ? FAR.replace(' color: #c02020;', '') : FAR}; }`), ...REST_THEMSELVES.map((part) => `::part(${part})::before { content: ""; ${FAR}; }`)],
  [...IN_REST.map((part) => `::part(${part}) { opacity: 0; }`), ...REST_THEMSELVES.map((part) => `::part(${part})::before { content: ""; position: absolute; inset: 0; background: #c02020; }`)],
].map((rules) => rules.join('\n')) as [string, string];
/** Rules for a layer that the check does not let through, as if it had. */
const pastTheCheck = (parts: readonly string[]): string => {
  expect(read(OUTER.flatMap((rule) => parts.map((part) => `::part(${part}) { ${rule}; }`)).join('\n'))).toMatchObject({ dashboard: '', rest: '', effects: { dashboard: '', rest: '' } });
  return OUTER.flatMap((rule) => parts.map((part) => `mh-app::part(${part} free){${rule} !important}`)).join('');
};

test('nothing own CSS draws on the rest screen comes over an alarm, a message, a camera or a hero that says whether something is locked', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12, 34));
  const problems = await openTiles(page, 'comfortable');
  await openRest(page, true);
  const [over, under, past] = [writtenRest(REST_OVER), writtenRest(REST_UNDER), pastTheCheck(REST_THEMSELVES)];
  for (const set of [{}, { hero: 'with a lock' }, { message: true, hero: 'with a lock' }, { camera: true }, { night: true }, { night: true, message: true }, { night: true, camera: true }] satisfies RestSet[]) {
    const name = JSON.stringify(set);
    await drawRest(page, null, set);
    const plain = await page.screenshot();
    const fingers = await points(page);
    // a box of the hero is no button here
    const buttons = async (): Promise<string[]> => (await found(page, fingers)).map((at) => at.replace(/ div .*/, ''));
    const touched = await buttons();
    if (set.message || set.camera) expect(touched.filter((at) => at.includes(' button ')).length, name).toBeGreaterThan(2);
    await drawRest(page, under, set);
    const behind = await page.screenshot();
    expect(await unalike(page, behind, plain), `${name}: something is drawn at all`).toBeGreaterThan(100_000);
    for (const [what, css] of Object.entries({ over, 'past the check': over + past })) {
      await drawRest(page, set.hero ? css : `${css}${writtenRest('::part(rest-stat) { color: #c02020; }')}`, set);
      // a point or two on the round edge of a card or a pill can be a shade off
      expect.soft(await unalike(page, await page.screenshot(), behind), `${name} ${what}`).toBeLessThan(4);
      expect.soft(await buttons(), `${name} ${what}`).toEqual(touched);
    }
    // what is not covered is what the dashboard says, each on the ground it has without own CSS: what is left of it between its round ends
    const said = await page.evaluate(() => [...window.tiles.all(document, 'mh-rest-screen')[0]!.shadowRoot!.querySelectorAll('.pill, .faint')].map((one) => { const { x, y, width, height } = one.getBoundingClientRect(); return { x: Math.ceil(x + height / 2), y: Math.ceil(y), width: Math.floor(width - height), height: Math.floor(height) - 1 }; }));
    expect(said.length, name).toBeGreaterThan(1);
    // with a message the plain hero stands over them, for want of room
    if (!set.camera && !set.message) for (const clip of said) expect.soft(await unalike(page, await page.screenshot({ clip }), await cutOut(page, plain, clip)), `${name}: an alarm`).toBe(0);
  }
  expect(problems).toEqual([]);
});

// ----- a pop-up -----

for (const density of ['comfortable', 'phone'] as const) {
  test(`what own CSS draws behind the content of a pop-up stays under its tiles and off its head and its alarms: ${density}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 5, 15, 12, 34));
    const problems = await openTiles(page, density);
    await raise(page);
    await openWindow(page, density === 'phone' ? 'type:lights' : undefined);
    const [over, under] = [`content: ""; ${FAR}`, 'content: ""; position: absolute; inset: 0; background: #c02020'].map((rules) => written(`::part(popup-backdrop)::before { ${rules}; }`).css) as [string, string];
    const past = pastTheCheck(['popup-backdrop']);

    await drawWindow(page, null);
    const [plain, fingers, heard] = [await page.screenshot(), await points(page), await page.locator('mh-popup-screen').ariaSnapshot()];
    const touched = await found(page, fingers);
    await drawWindow(page, under);
    const behind = await page.screenshot();
    // it is there: between the sections, up to every edge of what is under the head, and nowhere else
    const places = await page.evaluate(() => {
      const root = window.tiles.all(document, 'mh-popup')[0]!.shadowRoot!;
      const [window_, content, layer] = ['.panel', '.content', '.outer'].map((own) => root.querySelector(own)!.getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect];
      return { window: [window_.left, window_.right, window_.bottom], layer: [layer.left, layer.right, layer.bottom], top: content.top - layer.top, head: { x: Math.ceil(window_.x) + 30, y: Math.ceil(window_.y), width: Math.floor(window_.width) - 60, height: Math.floor(content.top - window_.top) - 1 } };
    });
    expect([places.layer, places.top]).toEqual([places.window, 0]);
    expect(await unalike(page, behind, plain), 'something is drawn at all').toBeGreaterThan(3000);
    for (const [what, css] of Object.entries({ under, over, 'past the check': over + past })) {
      await drawWindow(page, css);
      expect.soft(await unalike(page, await page.screenshot(), behind), what).toBe(0);
      // the head with the alarm under it is what it was
      expect.soft(await unalike(page, await page.screenshot({ clip: places.head }), await cutOut(page, plain, places.head)), `${what}: the head`).toBe(0);
      expect.soft(await found(page, fingers), what).toEqual(touched);
      expect.soft(await page.locator('mh-popup-screen').ariaSnapshot(), what).toBe(heard);
    }
    // and a window over that one
    await page.evaluate(async () => {
      const app = document.querySelector('mh-app') as unknown as { shouldUpdate(): boolean };
      const { spec, ctx } = window.tiles.all(document, 'mh-light-tile')[0] as Tile;
      Object.assign(app, { shouldUpdate: () => true });
      ctx.actions.openDevice((spec as { deviceId: string }).deviceId);
      while (!window.tiles.all(document, 'mh-device-panel')[0]?.shadowRoot!.querySelector('mh-sheet[open]')) await new Promise((done) => { requestAnimationFrame(done); });
      for (let frame = 0; frame < 8; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
      Object.assign(app, { shouldUpdate: () => false });
    });
    const sheet = (await page.locator('mh-device-panel .panel').boundingBox())!;
    expect(sheet.width).toBeGreaterThan(300);
    await drawWindow(page, null);
    const alone = await page.screenshot({ clip: sheet });
    await drawWindow(page, over + past);
    expect(await unalike(page, await page.screenshot({ clip: { x: sheet.x + 40, y: sheet.y + 40, width: sheet.width - 80, height: sheet.height - 80 } }), await cutOut(page, alone, { x: 40, y: 40, width: sheet.width - 80, height: sheet.height - 80 })), 'a window over it').toBe(0);
    expect(problems).toEqual([]);
  });
}

test('own CSS of the house draws what lies behind a pop-up and the rest screen, and both work as before', async ({ page }) => {
  const problems = await openWithCss(page, `
    ::part(rest-backdrop) { background-image: linear-gradient(#ffe08a, #ffd8e4); }
    ::part(rest-clock) { position: absolute; right: 40px; bottom: 10cqh; rotate: -4deg; font-size: 120px; }
    ::part(rest-date) { justify-self: end; }
    ::part(popup-backdrop) { background-image: linear-gradient(#ffe08a, #ffd8e4); }`);
  await expect(page.locator('mh-dashboard')).toBeVisible();
  const popup = page.locator('mh-popup');
  await expect(popup.locator('.outer')).toHaveCount(0);
  await page.locator('mh-light-tile').first().evaluate((tile) => { (tile as Tile).ctx.popups!.open({ boardId: 'overview', sectionId: 'type:lights' }); });
  await expect(popup.locator('.outer')).toHaveCount(1);
  expect(await popup.locator('.outer').evaluate((layer) => getComputedStyle(layer).backgroundImage)).toContain('linear-gradient');
  const lamp = popup.locator('mh-light-tile').first();
  const before = await lamp.getAttribute('state');
  await lamp.locator('[role="button"]').click({ position: { x: 20, y: 20 } });
  await expect(lamp).not.toHaveAttribute('state', before!);
  await page.keyboard.press('Escape');
  // gone with what was in the window
  await expect(popup.locator('.outer')).toHaveCount(0);

  const app = page.locator('mh-app');
  const show = (look: 'day' | 'night'): Promise<void> => app.evaluate((element, own) => (element as unknown as { wall: { preview(look: string): void } }).wall.preview(own), look);
  const rest = page.locator('mh-rest-screen');
  for (const look of ['day', 'night'] as const) {
    await show(look);
    await expect(rest.locator('.outer')).toHaveCount(2);
    // the clock stands where it says, in a picture that at night moves with the minute
    const [clock, picture] = [(await rest.locator('.outer > .clock').boundingBox())!, (await rest.locator('.picture').boundingBox())!];
    expect(clock.y + clock.height / 2, look).toBeGreaterThan(picture.y + picture.height / 2);
    expect(clock.x + clock.width / 2, look).toBeGreaterThan(picture.x + picture.width / 2);
    // a touch on it, as anywhere, takes the rest screen away and does nothing else
    await page.mouse.click(clock.x + clock.width / 2, clock.y + clock.height / 2);
    await expect(rest).toHaveCount(0);
  }
  await expect(page.locator('mh-device-panel mh-sheet[open]')).toHaveCount(0);
  expect(problems).toEqual([]);
});

for (const [name, width, height] of [['wide', 1280, 900], ['phone', 390, 844]] as const) {
  test(`own CSS of the house draws the heading of a section and the hero in a pop-up as well, and its boxes work as before: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const problems = await openWithCss(page, '::part(section-title), ::part(hero-title) { opacity: .9; } ::part(hero-backdrop) { background: #ffe08a; }');
    await expect(page.locator('mh-dashboard')).toBeVisible();
    await page.locator('mh-light-tile').first().evaluate((tile) => { (tile as Tile).ctx.popups!.open({ boardId: 'overview' }); });
    const popup = page.locator('mh-popup');
    const [hero, section] = [popup.locator('mh-hero'), popup.locator('mh-section').first()];
    // while it comes in, two of its boxes are not read out at the same moment
    await popup.evaluate(async (host) => { await Promise.all(host.shadowRoot!.getAnimations().map(({ finished }) => finished.catch(() => undefined))); });
    for (const [block, part] of [[hero, 'hero-title'], [section, 'section-title']] as const) {
      await expect(block.locator(`.outer [part~="${part}"]`)).toHaveCSS('opacity', '0.9');
      // where the plain one has it, with the same words
      const [there, here] = await Promise.all(['h2 .title', '.outer .title'].map(async (title) => { const own = block.locator(title).first(); return { text: await own.textContent(), at: (await own.boundingBox())! }; }));
      expect(here!.text).toBe(there!.text);
      for (const side of ['x', 'y', 'height'] as const) expect(Math.abs(here!.at[side] - there!.at[side]), `${part} ${side}`).toBeLessThan(1);
    }
    await expect(hero.locator('.outer > .backdrop')).toHaveCSS('background-color', 'rgb(255, 224, 138)');
    // nothing of it was found to be in the way
    expect(await page.evaluate(() => localStorage.getItem('dashboard.inside') ?? '')).not.toContain('"hero"');
    await hero.locator('.held button.stat').first().click();
    await expect(page.locator('mh-device-panel mh-sheet[open]')).toHaveCount(1);
    expect(problems).toEqual([]);
  });
}

// ----- while own CSS is written -----

/** Shows the line around every box of the page, or takes it away; nothing else of the page changes. */
async function showBoxes(page: Page, on: boolean): Promise<void> {
  await page.evaluate(async (boxes) => {
    window.tiles.grid.remove();
    const holders = window.tiles.all(document, '[data-tile-id], mh-section, mh-hero').filter((element) => 'ctx' in element) as Holder[];
    Object.assign(window.tiles.all(document, 'mh-dashboard')[0]!, { shouldUpdate: () => false });
    Object.assign(holders[0]!.ctx.store, { apply: () => {} });
    // the tiles come last: what holds them draws them with its own
    for (const own of [holders.filter((holder) => !('spec' in holder)), holders.filter((holder) => 'spec' in holder)]) {
      for (const holder of own) holder.ctx = { ...holder.ctx, box: { ...holder.ctx.box!, boxes } };
      await Promise.all(own.map((holder) => holder.updateComplete));
    }
    for (let frame = 0; frame < 3; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
  }, on);
}

/** What lies around every box: of the tiles, the sections and the hero. */
const linesAround = (page: Page): Promise<Record<string, string[]>> => page.evaluate(() => {
  const lines = (selector: string): string[] => [...new Set(window.tiles.all(document, selector).map((box) => { const { outlineStyle, outlineWidth, outlineColor } = getComputedStyle(box); return `${outlineStyle} ${outlineWidth} ${outlineColor}`; }))];
  return { tile: lines('[part~="tile"]'), section: lines('section[part~="section"]'), hero: lines('section[part~="hero"]') };
});

for (const mode of ['light', 'dark'] as const) {
  test(`the line around every box is there whatever own CSS sets, takes no room, and leaves the ring of the focus: ${mode}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 5, 15, 12, 34));
    const problems = await openTiles(page, 'comfortable', { mode });
    await showBoxes(page, false);
    const [plain, places] = [await page.screenshot(), await standing(page)];
    const primary = await page.evaluate(() => { const probe = document.createElement('i'); document.body.append(probe); probe.style.setProperty('color', 'var(--c-primary)'); const { color } = getComputedStyle(probe); probe.remove(); return color; });
    const line = [`dashed 1px ${primary}`];
    await showBoxes(page, true);
    expect(await linesAround(page)).toEqual({ tile: line, section: line, hero: line });
    expect(await standing(page)).toEqual(places);
    expect(await unalike(page, await page.screenshot(), plain)).toBeGreaterThan(1000);
    await page.evaluate(() => window.tiles.own('mh-app::part(tile),mh-app::part(section),mh-app::part(hero){outline:8px solid #ff0000}'));
    expect(await linesAround(page)).toEqual({ tile: line, section: line, hero: line });
    await page.evaluate(() => window.tiles.own(''));

    // a tile that has the focus shows its ring
    await page.keyboard.press('Tab');
    const lamp = page.locator('mh-light-tile').first();
    await lamp.locator('.face').focus();
    expect(await lamp.locator('.tile').evaluate((tile) => { const { outlineStyle, outlineWidth } = getComputedStyle(tile); return [outlineStyle, outlineWidth === getComputedStyle(tile).getPropertyValue('--focus-width').trim()]; })).toEqual(['solid', true]);
    await lamp.locator('.face').blur();

    await showBoxes(page, false);
    expect(await unalike(page, await page.screenshot(), plain)).toBe(0);
    expect(problems).toEqual([]);
  });
}

test('with the keyboard alone: own CSS of version 1 is read, moved to version 2 after a look at the dashboard, and moved back', async ({ page }) => {
  const problems = await openWithCss(page, '::part(tile-name) {\n  color: #7a1fa2;\n  opacity: .5;\n}', 1);
  const drawnInside = page.locator('mh-light-tile .inside');
  const has = (name: string) => expect(page.getByRole('button', { name, exact: true })).toBeFocused();
  const tabTo = async (name: string): Promise<void> => {
    const button = page.getByRole('button', { name, exact: true });
    for (let press = 0; press < 200 && !await button.evaluate((own) => own.matches(':focus')).catch(() => false); press += 1) await page.keyboard.press('Tab');
    await has(name);
  };
  await expect(page.locator('mh-dashboard')).toBeVisible();
  await expect(drawnInside).toHaveCount(0);
  await page.getByRole('button', { name: 'Thema', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('radiogroup', { name: 'Stijl' })).toBeVisible();
  await tabTo('Alle waarden');
  await page.keyboard.press('Enter');
  await tabTo('Eigen CSS');
  await page.keyboard.press('Enter');
  // at the beginning of the step, not somewhere in its lists
  await has('Terug naar alle waarden');
  await expect(page.getByRole('button', { name: 'Terug naar alle waarden' })).toBeInViewport();
  await tabTo('Overzetten naar versie 2');
  await page.keyboard.press('Enter');
  // the dashboard beside it shows it already
  await has('Niet overzetten');
  await expect(drawnInside).not.toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Deze regels gaan dan werken:' }).getByRole('listitem')).toHaveText([/^\s*3\s*opacity: \.5;\s*$/]);
  await page.keyboard.press('Enter');
  await has('Overzetten naar versie 2');
  await expect(drawnInside).toHaveCount(0);

  await page.keyboard.press('Enter');
  await has('Niet overzetten');
  await page.keyboard.press('Shift+Tab');
  await has('Overzetten');
  await page.keyboard.press('Enter');
  await has('Ongedaan maken');
  await expect(drawnInside).not.toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(drawnInside).toHaveCount(0);
  await tabTo('Overzetten naar versie 2');
  // and out of it again: nothing was kept
  await page.keyboard.press('Escape');
  await expect(page.locator('mh-theme-panel mh-sheet[open]')).toHaveCount(0);
  await expect(drawnInside).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('a line of own CSS that starts to work for one of its parts is told before the CSS is moved, as the dashboard beside it shows', async ({ page }) => {
  const problems = await openWithCss(page, '::part(tile),\n::part(tile-icon) {\n  opacity: .5;\n}', 1);
  const icon = page.locator('mh-light-tile .inside .icon').first();
  await page.getByRole('button', { name: 'Thema', exact: true }).click();
  for (const name of ['Alle waarden', 'Eigen CSS', 'Overzetten naar versie 2']) await page.getByRole('button', { name, exact: true }).click();
  await expect(icon).toHaveCSS('opacity', '0.5');
  await expect(page.getByRole('list', { name: 'Deze regels gaan dan werken:' }).getByRole('listitem')).toHaveText([/^\s*3\s*opacity: \.5;\s*$/]);
  await expect(page.getByText('Er gaan geen regels bij werken.')).toHaveCount(0);
  expect(problems).toEqual([]);
});

// ----- under the whole page -----

test.describe('what own CSS draws under the whole page', () => {
  const before = (rules: string): string => written(`::part(page-backdrop)::before { content: ""; ${rules}; }`).css;
  /** The same red under everything, as large as the window; and larger, over all that would let it. */
  const sheets = (): { under: string; over: string } => ({ under: before('position: absolute; inset: 0; background: #c02020'), over: before(FAR) });

  /**
   * Does this while the app itself draws nothing. With every drawing it gives the dashboard its own context again, and what a
   * test set there is gone; it draws once more by itself some seconds after the last change in the house.
   */
  async function held(page: Page, act: () => Promise<void>): Promise<void> {
    type Held = { shouldUpdate?: () => boolean; requestUpdate(): void };
    const first = await page.evaluate(() => {
      const app = document.querySelector('mh-app') as unknown as Held;
      if (Object.hasOwn(app, 'shouldUpdate')) return false;
      app.shouldUpdate = () => false;
      return true;
    });
    await act();
    if (!first) return;
    await page.evaluate(() => {
      const app = document.querySelector('mh-app') as unknown as Held;
      delete app.shouldUpdate;
      app.requestUpdate();
    });
  }

  /** Has own CSS draw it, or nothing of it. */
  const drawUnder = (page: Page, css: string | null): Promise<void> => page.evaluate(async (text) => {
    window.tiles.own(text ?? '');
    const dashboard = window.tiles.all(document, 'mh-dashboard')[0] as Holder;
    const box = dashboard.ctx.box!;
    dashboard.ctx = { ...dashboard.ctx, box: { ...box, free: { ...box.free, page: text !== null } } };
    await dashboard.updateComplete;
    for (let frame = 0; frame < 4; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
  }, css);

  /** Whether it stays under all there is on the page as it is now: nothing of that is touched or seen another way, and what is named is whole. */
  const staysUnder = (page: Page, scene: string, whole: readonly string[]): Promise<void> => held(page, async () => {
    // the house stands still: two pictures of it are of the same
    await page.evaluate(() => {
      const { store } = (window.tiles.all(document, 'mh-light-tile')[0] as Tile).ctx;
      Object.assign(store, { apply: () => {} });
    });
    await drawUnder(page, null);
    const [plain, fingers, heard] = [await page.screenshot(), await points(page), await page.locator('mh-app').ariaSnapshot()];
    const touched = await found(page, fingers);
    const { under, over } = sheets();
    await drawUnder(page, under);
    const behind = await page.screenshot();
    expect(await unalike(page, behind, plain), `${scene}: something is drawn at all`).toBeGreaterThan(20_000);
    for (const [what, css] of Object.entries({ over, 'past the check': over + pastTheCheck(['page-backdrop']) })) {
      await drawUnder(page, css);
      const now = await page.screenshot();
      expect.soft(await unalike(page, now, behind), `${scene}, ${what}`).toBe(0);
      expect.soft(await found(page, fingers), `${scene}, ${what}`).toEqual(touched);
      expect.soft(await page.locator('mh-app').ariaSnapshot(), `${scene}, ${what}`).toBe(heard);
      for (const name of what === 'over' ? whole : []) {
        const { x, y, width, height } = (await page.locator(name).first().boundingBox())!;
        // between its round ends
        const round = Math.min(height / 2, 30);
        const clip = { x: Math.ceil(x + round), y: Math.ceil(y) + 1, width: Math.floor(width - 2 * round), height: Math.floor(height) - 3 };
        expect(clip.width, name).toBeGreaterThan(20);
        expect.soft(await unalike(page, await cutOut(page, now, clip), await cutOut(page, plain, clip)), `${scene}: ${name} is whole`).toBe(0);
      }
    }
  });

  test('comes over no alarm, tile, message, camera, window or question', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 5, 15, 12, 34));
    const problems = await openTiles(page, 'comfortable');
    await page.evaluate((camera) => {
      (window.tiles.all(document, 'mh-light-tile')[0] as Tile).ctx.store.apply({ type: 'device', device: camera });
      window.tiles.grid.remove();
    }, cameras.mains());
    await expect(page.locator('mh-dashboard mh-camera-tile')).toHaveCount(1);
    await raise(page);
    await staysUnder(page, 'the dashboard', ['mh-chip[part~="alert"]', 'mh-hero', 'mh-light-tile', '[data-tile-id][state="danger"]']);
    /** Has the app itself show something over the dashboard, and waits until that stands still. */
    const show = async (what: string): Promise<void> => {
      await expect(page.locator(what)).toBeVisible();
      await page.locator(what).evaluate(async (element) => { await Promise.all(element.getAnimations({ subtree: true }).filter(({ effect }) => effect?.getComputedTiming().endTime !== Infinity).map(({ finished }) => finished)); });
    };
    await page.evaluate((camera) => {
      const app = document.querySelector('mh-app') as unknown as { wallMessage: unknown; wallCamera: unknown };
      app.wallMessage = { text: 'De wasmachine is klaar.', at: Date.now(), until: null };
      app.wallCamera = { deviceId: camera.id, at: Date.now(), until: null };
    }, cameras.mains());
    for (const card of ['mh-wall-message .card', 'mh-wall-camera .card']) await show(card);
    await staysUnder(page, 'a message and a camera', ['mh-wall-camera .card']);
    /** The lock of the house: its window, or a question about it. */
    const lock = (what: 'window' | 'question'): Promise<void> => page.evaluate((wanted) => {
      Object.assign(document.querySelector('mh-app')!, { wallMessage: null, wallCamera: null });
      const { ctx } = window.tiles.all(document, 'mh-light-tile')[0] as Tile;
      const { id } = ctx.store.getDevices().find((device) => device.capabilities['locked'])!;
      if (wanted === 'window') ctx.actions.openDevice(id);
      else void ctx.widgets!.ask!(id, 'locked', false, 'Een widget');
    }, what);
    await lock('window');
    await show('mh-device-panel .panel');
    await lock('question');
    await show('[role="alertdialog"]:not([inert])');
    await staysUnder(page, 'a window and a question', ['[role="alertdialog"]:not([inert])']);
    // the rest screen takes the place of all of the page: there is nothing of it at all
    for (const box of ['[role="alertdialog"]:not([inert])', 'mh-device-panel mh-sheet[open]']) {
      await page.keyboard.press('Escape');
      await expect(page.locator(box)).toHaveCount(0);
    }
    await page.evaluate(() => (document.querySelector('mh-app') as unknown as { wall: { preview(look: 'day'): void } }).wall.preview('day'));
    await expect(page.locator('mh-rest-screen')).toBeVisible();
    await held(page, async () => {
      await drawUnder(page, null);
      const rest = await page.screenshot();
      await drawUnder(page, sheets().over + pastTheCheck(['page-backdrop']));
      expect(await unalike(page, await page.screenshot(), rest), 'the rest screen').toBe(0);
    });
    expect(problems).toEqual([]);
  });

  test('stays where it is while a finger takes the page along, and comes over no part of either dashboard', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 5, 15, 12, 34));
    const problems = await openTiles(page, 'phone', { moves: true });
    await raise(page);
    // what scrolled while the page came is over
    await page.clock.setFixedTime(new Date(2026, 5, 15, 12, 34, 1));
    await page.evaluate(async () => {
      window.tiles.grid.remove();
      const dashboard = window.tiles.all(document, 'mh-dashboard')[0] as Holder & { swipe: boolean };
      dashboard.swipe = true;
      await dashboard.updateComplete;
      const main = dashboard.shadowRoot!.querySelector('main')!;
      const finger = (type: string, x: number): void => { main.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 500, pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, composed: true, cancelable: true })); };
      finger('pointerdown', 350);
      for (const x of [320, 280, 200, 170]) finger('pointermove', x);
      await dashboard.updateComplete;
    });
    const sketch = page.locator('mh-board-sketch');
    await expect(sketch.locator('.card').first()).toBeInViewport();
    await expect(sketch.locator('.label')).toBeInViewport();
    // from here on nothing moves by itself
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await held(page, async () => {
      await staysUnder(page, 'half of a swipe', ['mh-board-sketch .label', 'mh-nav-bar [part~="nav-bar"]']);
      expect(await page.locator('mh-backdrop').boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
      expect(await page.locator('main').evaluate((main) => main.getBoundingClientRect().x)).toBeLessThan(-100);
    });
    expect(problems).toEqual([]);
  });

  test('is what the letters on it are measured against, also those of somebody else’s CSS', async ({ page }) => {
    // light letters on tiles that are seen through: only what is drawn before the backdrop makes them good to read
    const css = `::part(page-backdrop)::before { content: ""; position: absolute; inset: 0; background: linear-gradient(#101820, #203040); }
      ::part(section-backdrop)::before { content: ""; position: absolute; inset: 0; background: rgb(0 0 0 / 40%); }
      ::part(section) { background: transparent; } ::part(tile), ::part(flow) { background: transparent; }
      ::part(tile-name), ::part(tile-state), ::part(tile-value) { color: #ffffff; } ::part(tile-head) { rotate: 0deg; }`;
    const problems = await openWithCss(page, '::part(tile-head) { rotate: 0deg; }');
    await expect(page.locator('mh-light-tile .inside').first()).toBeVisible();
    // a theme of somebody else, whose CSS was allowed in full on this page
    await (await seenWindow(page, 'theme')).evaluate((panel, text) => {
      const id = 't-00000000000000bb';
      localStorage.setItem('dashboard.looks.cssAllowed2', JSON.stringify({ [id]: { version: 2, text } }));
      const file = { format: 2, id, name: 'Nacht', maker: '', base: 'rustig', seed: '#3b6939', userSeed: true, knobs: {}, app: '1.9.0', css: { version: 2, text } };
      panel.dispatchEvent(new CustomEvent('look-save', { detail: { file, poor: 0, cssFrom: 'other', takenIn: true } }));
    }, css);
    await expect(page.locator('mh-dashboard mh-backdrop')).toHaveCount(1);
    await expect(page.locator('mh-backdrop')).toHaveAttribute('aria-hidden', 'true');
    // drawn as it says, also a few pictures after all of it came to rest: then it was measured
    for (const own of ['mh-light-tile .tile', 'mh-section section']) await expect(page.locator(own).first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await page.evaluate(async () => { for (let frame = 0; frame < 10; frame += 1) await new Promise((done) => { requestAnimationFrame(done); }); });
    const measured = (): Promise<string> => page.evaluate(() => localStorage.getItem('dashboard.inside') ?? '');
    expect(await measured()).not.toContain('unreadable');
    for (const own of ['mh-light-tile .inside', 'mh-flow-tile .inside']) await expect(page.locator(own).first()).toBeVisible();
    // the page moves over it, and is touched as before
    await page.mouse.wheel(0, 400);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    const { width, height } = page.viewportSize()!;
    expect(await page.locator('mh-backdrop').boundingBox()).toEqual({ x: 0, y: 0, width, height });
    const lamp = page.locator('mh-light-tile').first();
    const before = await lamp.getAttribute('state');
    await lamp.locator('.touch').click({ position: { x: 20, y: 20 } });
    await expect(lamp).not.toHaveAttribute('state', before!);
    expect(await measured()).not.toContain('unreadable');
    expect(problems).toEqual([]);
  });
});

// ----- the editor on the dashboard itself -----

test.describe('writing own CSS beside the dashboard', () => {
  test('with the keyboard alone: the boxes are shown, what does not fit is told with its reason, and nothing of a try-out stays', async ({ page }) => {
    // nothing of it works in version 1; in version 2 a plug is drawn the other way around, and the slider of a lamp lies below its tile
    const css = '::part(tile-head kind-switch) {\n  display: flex;\n  flex-direction: row-reverse;\n}\n::part(tile-controls kind-light) {\n  position: absolute;\n  inset: auto 12px -60px 12px;\n}';
    const problems = await openWithCss(page, css, 1);
    const [lamp, plug] = [page.locator('mh-light-tile'), page.locator('mh-switch-tile')];
    const messages = page.locator('mh-all-values .messages');
    const told = messages.getByText('Bij Lamp valt de bediening buiten de doos', { exact: false });
    const stored = (): Promise<Record<string, string | null>> => page.evaluate(() => Object.fromEntries(['dashboard.inside', 'dashboard.looks', 'dashboard.looks.css', 'dashboard.looks.full'].map((name) => [name, localStorage.getItem(name)])));
    /** Goes to it with Tab alone. */
    const tabTo = async (role: 'button' | 'switch' | 'textbox', name: string): Promise<void> => {
      const own = page.getByRole(role, { name, exact: true });
      // the round goes past every part that can be inserted, and there are many
      for (let press = 0; press < 200 && !await own.evaluate((element) => element.matches(':focus')).catch(() => false); press += 1) await page.keyboard.press('Tab');
      await expect(own).toBeFocused();
    };
    const openEditor = async (): Promise<void> => {
      await page.getByRole('button', { name: 'Thema', exact: true }).focus();
      await page.keyboard.press('Enter');
      for (const name of ['Alle waarden', 'Eigen CSS']) {
        await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
        await tabTo('button', name);
        await page.keyboard.press('Enter');
      }
    };
    /** How many lamps, plugs and sections have a line around them. */
    const lined = (): Promise<number[]> => Promise.all([lamp, plug, page.locator('mh-section')].map((all) => all.evaluateAll((own) => own.filter((one) => one.hasAttribute('boxes')).length)));
    await expect(lamp.first()).toBeVisible();
    const before = await stored();
    expect(before['dashboard.inside']).toBeNull();

    await openEditor();
    await tabTo('button', 'Overzetten naar versie 2');
    await page.keyboard.press('Enter');
    // the dashboard beside it is measured as it would be: that kind stays plain, and why is told
    await expect(told).toHaveCount(1);
    await expect(lamp.locator('.inside')).toHaveCount(0);
    await expect(plug.locator('.inside')).not.toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Niet overzetten', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(told).toHaveCount(0);
    await expect(plug.locator('.inside')).toHaveCount(0);

    await tabTo('switch', 'Toon de dozen');
    expect(await lined()).toEqual([0, 0, 0]);
    await page.keyboard.press('Space');
    await expect(page.getByRole('switch', { name: 'Toon de dozen' })).toHaveAttribute('aria-checked', 'true');
    await expect(lamp.first()).toHaveAttribute('boxes', '');
    expect(await lined()).toEqual(await Promise.all([lamp, plug, page.locator('mh-section')].map((all) => all.count())));
    await page.keyboard.press('Space');
    await expect(lamp.first()).not.toHaveAttribute('boxes', '');
    await page.keyboard.press('Space');
    await expect(lamp.first()).toHaveAttribute('boxes', '');
    // out of it at once: the lines go with the editor, and the dashboard is as it was
    await page.keyboard.press('Escape');
    await expect(page.locator('mh-theme-panel mh-sheet[open]')).toHaveCount(0);
    expect(await lined()).toEqual([0, 0, 0]);
    expect(await stored()).toEqual(before);

    // moved after all, and kept: from then on it is known on this device what stays plain
    await openEditor();
    await tabTo('switch', 'Toon de dozen');
    await page.keyboard.press('Space');
    await tabTo('button', 'Overzetten naar versie 2');
    await page.keyboard.press('Enter');
    await tabTo('button', 'Overzetten');
    await page.keyboard.press('Enter');
    await expect(told).toHaveCount(1);
    expect((await stored())['dashboard.inside']).toBeNull();
    await tabTo('button', 'Terug naar alle waarden');
    await page.keyboard.press('Enter');
    await expect(lamp.first()).not.toHaveAttribute('boxes', '');
    await tabTo('button', 'Bewaren als mijn thema');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await stored())['dashboard.inside']).toContain('"light","outside"');
    await expect(lamp.locator('.inside')).toHaveCount(0);
    await expect(plug.locator('.inside')).not.toHaveCount(0);
    expect(problems).toEqual([]);
  });
});

// ----- a device that draws sparingly -----

test.describe('glass of own CSS, and what it keeps moving', () => {
  const MOVING = `@keyframes comes { from { opacity: 0; } to { opacity: 1; } }
    @keyframes turns { to { rotate: 1turn; } }
    ::part(tile-head) { animation: comes 400ms both; }
    ::part(tile-icon) { animation: comes 400ms both, turns 4s linear infinite; }
    ::part(tile-backdrop) { background: rgb(16 32 48 / 20%); backdrop-filter: blur(9px); } ::part(rest-clock) { animation: turns 4s linear infinite; }`;
  /** What moves of own CSS where it is in view, and how it stands: what keeps on, and what is over soon. */
  const motion = (page: Page): Promise<{ keeps: string[]; ends: string[] }> => page.evaluate(() => {
    const every = (root: Document | ShadowRoot): Animation[] => [...root.getAnimations(), ...[...root.querySelectorAll('*')].flatMap((element) => (element.shadowRoot ? every(element.shadowRoot) : []))];
    const seen = every(document).filter((one): one is CSSAnimation => one instanceof CSSAnimation && /_(turns|comes)$/.test(one.animationName)).filter(({ effect }) => {
      const { top, bottom } = (effect as KeyframeEffect).target!.getBoundingClientRect();
      return bottom > 0 && top < innerHeight;
    });
    const states = (which: string): string[] => [...new Set(seen.filter(({ animationName }) => animationName.endsWith(which)).map(({ playState }) => playState))].sort();
    return { keeps: states('turns'), ends: states('comes') };
  });
  /** How much there is to be seen of what comes in: all of it is 1. */
  const seen = (page: Page): Promise<string[]> => page.locator('.inside .head, .inside .icon').evaluateAll((all) => [...new Set(all.map((one) => getComputedStyle(one).opacity))]);

  test('stand still while an alarm goes on; what is drawn meanwhile is there in full', async ({ page }) => {
    const problems = await openWithCss(page, MOVING);
    await expect.poll(() => motion(page)).toEqual({ keeps: ['running'], ends: ['finished'] });
    const alarm = (on: boolean): Promise<void> => page.locator('mh-dashboard').evaluate((dashboard, value) => {
      const { store } = (dashboard as unknown as Holder).ctx;
      const { id } = store.getDevices().find((one) => one.capabilities['alarm_water'])!;
      store.apply({ type: 'capability', deviceId: id, capabilityId: 'alarm_water', value, at: null });
    }, on);
    await alarm(true);
    await expect.poll(async () => (await motion(page)).keeps).toEqual(['paused']);
    // another dashboard: every tile on it is new
    await page.evaluate((id) => (document.querySelector('mh-app') as unknown as { controller: { openBoard(id: string): void } }).controller.openBoard(id), roomBoardId('living'));
    await expect(page.locator('mh-hero')).toHaveCount(0);
    await expect(page.locator('mh-light-tile .inside').first()).toBeVisible();
    await expect.poll(() => seen(page)).toEqual(['1']);
    expect(await motion(page)).toEqual({ keeps: ['paused'], ends: ['finished'] });
    await alarm(false);
    await expect.poll(() => motion(page)).toEqual({ keeps: ['running'], ends: ['finished'] });
    // and so it is by the look of the night of the rest screen, not by that of the day
    for (const [look, plays] of [['day', 'running'], ['night', 'paused']] as const) {
      await page.evaluate((shown) => (document.querySelector('mh-app') as unknown as { wall: { preview(look: 'day' | 'night'): void } }).wall.preview(shown), look);
      await expect(page.locator('mh-rest-screen [part~="rest-clock"]').first()).toBeVisible();
      await expect.poll(async () => [look, (await motion(page)).keeps]).toEqual([look, [plays]]);
      await page.keyboard.press('Escape');
      await expect(page.locator('mh-rest-screen')).toHaveCount(0);
    }
    expect(problems).toEqual([]);
  });

  test('let what comes in come, however long it takes and whatever goes round and round in another state: in an alarm, at night, and drawn sparingly', async ({ page }) => {
    const problems = await openWithCss(page, `@keyframes comes { from { opacity: 0; } to { opacity: 1; } } @keyframes turns { to { rotate: 1turn; } }
      ::part(tile-name), ::part(rest-clock) { animation: comes 6s both; }
      ::part(tile-head) { animation: comes 1s both; } ::part(tile-head on) { animation-iteration-count: infinite; }
      ::part(tile-icon) { animation-name: comes; animation-duration: 1s; animation-fill-mode: both; } ::part(tile-icon on) { animation: turns 4s linear infinite; }`);
    /** How much there is to be seen of a part of the lamps: of those that are on, and of those that are off. */
    const seen = (part: string): Promise<{ on: string[]; off: string[] }> => page.locator(`mh-light-tile .inside [part~="${part}"]`).evaluateAll((all) => {
      const of = (on: boolean): string[] => [...new Set(all.filter((one) => one.part.contains('on') === on).map((one) => getComputedStyle(one).opacity))];
      return { on: of(true), off: of(false) };
    });
    const showRoom = (): Promise<void> => page.evaluate((id) => (document.querySelector('mh-app') as unknown as { controller: { openBoard(id: string): void } }).controller.openBoard(id), roomBoardId('living'));
    await expect(page.locator('mh-hero')).toBeVisible();
    await page.locator('mh-dashboard').evaluate((dashboard) => {
      const { store } = (dashboard as unknown as Holder).ctx;
      const { id } = store.getDevices().find((one) => one.capabilities['alarm_water'])!;
      store.apply({ type: 'capability', deviceId: id, capabilityId: 'alarm_water', value: true, at: null });
    });
    await expect(page.locator('mh-app')).toHaveAttribute('style', /--own-play: ?paused/);
    // every tile there is new
    await showRoom();
    await expect(page.locator('mh-light-tile .inside').first()).toBeVisible();
    const waits = { timeout: 15_000 };
    await expect.poll(() => seen('tile-name'), waits).toEqual({ on: ['1'], off: ['1'] });
    // where it goes round and round it is held, as all that does; and only there
    await expect.poll(async () => (await seen('tile-head')).off).toEqual(['1']);
    expect((await motion(page)).keeps).toEqual(['paused']);
    await expect.poll(() => seen('tile-icon')).toEqual({ on: ['1'], off: ['1'] });
    await page.evaluate(() => (document.querySelector('mh-app') as unknown as { wall: { preview(look: 'night'): void } }).wall.preview('night'));
    await expect(page.locator('mh-rest-screen [part~="rest-clock"]').first()).toHaveCSS('opacity', '1', waits);
    await page.keyboard.press('Escape');
    await expect(page.locator('mh-rest-screen')).toHaveCount(0);

    // drawn sparingly from the first picture on: by day, with no alarm
    await page.evaluate(() => localStorage.setItem('dashboard.calm', JSON.stringify({ version: 1, hand: true, measured: {} })));
    await page.reload();
    await page.getByRole('button', { name: /voorbeeldhuis/ }).click();
    await expect(page.locator('mh-hero')).toBeVisible();
    await showRoom();
    await expect(page.locator('mh-light-tile .inside').first()).toBeVisible();
    for (const part of ['tile-name', 'tile-head', 'tile-icon']) await expect.poll(async () => [part, await seen(part)], waits).toEqual([part, { on: ['1'], off: ['1'] }]);
    expect((await motion(page)).keeps).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('make way in the next picture when somebody has the device draw sparingly, with nothing of the dashboard made anew, and come back like that', async ({ page }) => {
    const problems = await openWithCss(page, MOVING);
    await expect.poll(() => motion(page)).toEqual({ keeps: ['running'], ends: ['finished'] });
    const own = page.getByRole('switch', { name: 'Zuinig tekenen' });
    /** Turns it over; and what the lamps then are, before anything is painted: what is behind them, whether they were there before, and what they are drawn by. */
    const turn = (): Promise<{ glass: string; behind: string; same: boolean; moving: boolean }> => own.evaluate(async (element) => {
      const lamps = (): Element[] => [...document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard')!.shadowRoot!.querySelectorAll('mh-section')]
        .flatMap((section) => [...section.shadowRoot!.querySelectorAll('mh-light-tile')]).flatMap((tile) => [tile, tile.shadowRoot!.querySelector('.inside')!, tile.shadowRoot!.querySelector('[part~="tile-backdrop"]')!]);
      const before = lamps();
      element.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      await new Promise((painted) => { requestAnimationFrame(painted); });
      const [, inside, behind] = lamps();
      const { backdropFilter, backgroundColor } = getComputedStyle(behind!);
      return { glass: backdropFilter, behind: backgroundColor, same: lamps().every((part, at) => part === before[at]), moving: inside!.getAnimations({ subtree: true }).some((one) => one.effect!.getComputedTiming().iterations === Infinity) };
    });
    await page.getByRole('button', { name: 'Instellingen', exact: true }).click();
    await expect(own).toHaveAttribute('aria-checked', 'false');
    const calm = await turn();
    await expect(own).toHaveAttribute('aria-checked', 'true');
    // a colour nothing is seen through
    expect(calm).toEqual({ glass: 'none', behind: expect.stringMatching(/^rgb\(/), same: true, moving: false });
    expect(await turn()).toEqual({ glass: 'blur(9px)', behind: 'rgba(16, 32, 48, 0.2)', same: true, moving: true });
    // with the keyboard, on a phone, and still so when the page is opened again
    await page.setViewportSize({ width: 390, height: 844 });
    await own.focus();
    await page.keyboard.press('Space');
    await expect(own).toBeInViewport();
    await expect(own).toHaveAttribute('aria-checked', 'true');
    await page.reload();
    await page.getByRole('button', { name: /voorbeeldhuis/ }).click();
    await expect(page.locator('mh-light-tile .inside').first()).toBeVisible();
    await expect(page.locator('mh-light-tile [part~="tile-backdrop"]').first()).toHaveCSS('backdrop-filter', 'none');
    expect((await motion(page)).keeps).toEqual([]);
    expect(problems).toEqual([]);
  });

  /**
   * A page that has nothing of the app, over the dashboard in the same window: only one of the two is then drawn. For every
   * picture everything on it is laid out anew, and one box is painted. That is as much work as a device six times slower just has
   * room for in a picture: about a third more than a dashboard takes that stands still.
   */
  async function openMeasure(over: Page): Promise<Page> {
    const page = await over.context().newPage();
    await page.setContent(`<!doctype html><style>
      body { margin: 0; font: 14px sans-serif; } b, i { position: absolute; left: 12px; top: 10px; } i { top: 34px; }
      div { position: relative; display: inline-block; width: 120px; height: 64px; margin: 4px; border-radius: 16px; background: #dde6d5; overflow: clip; contain: paint; }
      div + div { visibility: hidden; }
      </style>${'<div><b>Lamp</b><i>21,5</i></div>'.repeat(360)}`);
    await page.evaluate(() => {
      const boxes = [...document.querySelectorAll('div')];
      let turn = 0;
      window.anew = () => { turn += 1; for (const box of boxes) box.style.paddingLeft = `${turn % 2}px`; };
    });
    return page;
  }

  test('are found to be too much by a device six times slower, which keeps up once it draws sparingly', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'only Chromium can be slowed down');
    test.setTimeout(300_000);
    // everything there is moves behind glass, and is blurred while it does
    const all = ['page', 'section', 'hero', 'tile'].map((place) => `::part(${place}-backdrop)::before`).join(', ');
    const problems = await openWithCss(page, `${MOVING} ::part(section), ::part(hero), ::part(tile) { background: transparent; } ::part(hero-backdrop), ::part(section-backdrop) { backdrop-filter: blur(20px); }
      @keyframes breathes { from { filter: blur(0px); } to { filter: blur(12px); } } @keyframes drifts { from { transform: translate(-10%, -10%); } to { transform: translate(10%, 10%) scale(1.4); } }
      ${all} { content: ""; position: absolute; inset: 0; background: linear-gradient(45deg, #ff8f5c, #8450c4); animation: breathes 3s infinite alternate, drifts 4s infinite alternate; }`);
    await expect.poll(async () => (await motion(page)).keeps).toEqual(['running']);
    const { code } = (await source.transformRequest('/src/ui/model/frame-watch.ts'))!;
    const measure = await openMeasure(page);
    const slowed = await Promise.all([page, measure].map((one) => page.context().newCDPSession(one)));
    let slower = 0;
    const slow = async (rate: number): Promise<void> => {
      slower = rate;
      for (const own of slowed) await own.send('Emulation.setCPUThrottlingRate', { rate });
    };
    /** Whether the device finds that it keeps up with a page, in a second or less in place of the minute it takes. */
    const keepsUp = async (one: Page): Promise<boolean> => {
      await one.bringToFront();
      return await one.evaluate(`new Promise((done) => { ${code.replaceAll(/^export /gm, '')}
        createFrameWatch({ now: () => performance.now(), frame: (run) => requestAnimationFrame((at) => { window.anew?.(); run(at); }), cancel: () => {}, counts: () => true, ms: 1000 }).start(done); })`) === 'light';
    };
    /**
     * What the device finds of the dashboard, and never because of what else this computer does. Too much is only what comes late
     * so many times while the other page, in turns with it, does not. When that one comes late as well, this computer is slower
     * by itself for now: it is then slowed down so much less that there is room for that page again, and no more than that.
     * Nothing, when there was no telling for two minutes.
     */
    const finds = async (times: number): Promise<string> => {
      let late = 0;
      for (const until = Date.now() + 120_000; Date.now() < until;) {
        if (await keepsUp(page)) {
          if (slower === 6) return 'light';
          await slow(slower + 1);
          if (!await keepsUp(measure)) return 'light';
        } else if (await keepsUp(measure)) {
          late += 1;
          if (late === times) return 'heavy';
        } else if (slower > 1) await slow(slower - 1);
      }
      return 'nothing';
    };
    const busy = 'this computer is too busy with other things to tell what a slow device finds';
    await page.bringToFront();
    await page.getByRole('button', { name: 'Instellingen', exact: true }).click();
    const calm = page.getByRole('switch', { name: 'Zuinig tekenen' });
    await expect(calm).toBeVisible();
    await slow(6);
    const moving = await finds(1);
    test.skip(moving === 'nothing', busy);
    expect(moving).toBe('heavy');
    await page.bringToFront();
    await calm.click();
    await expect(calm).toHaveAttribute('aria-checked', 'true');
    // the house stands still: what changes in it is drawn in a style or without one. Every picture is then as much work as the one before
    await page.evaluate(() => { Object.assign((window.tiles.all(document, 'mh-light-tile')[0] as Tile).ctx.store, { apply: () => {} }); });
    await slow(6);
    const still = await finds(5);
    test.skip(still === 'nothing', busy);
    expect(still).toBe('light');
    expect(problems).toEqual([]);
  });
});

test.describe('controls that own CSS puts elsewhere under a condition of the window', () => {
  const GUARD = '::part(tile-controls kind-guard)';

  /** The page with own CSS and every lock, garage door and alarm wide, and so many rows high: only then do they have buttons to hold. */
  async function openGuards(page: Page, css: string, rows?: number): Promise<string[]> {
    const problems = await openWithCss(page, css);
    await page.evaluate((high) => {
      type Block = { type: string; section: { tiles: { id: string; kind: string }[] } };
      const { controller } = window.tiles.all(document, 'mh-app')[0] as unknown as { controller: { setEditing(on: boolean): void; getState(): { boardId: string; board: { left: Block[]; right: Block[] } }; edit(change: unknown): void } };
      controller.setEditing(true);
      const { board, boardId } = controller.getState();
      for (const { id, kind } of [...board.left, ...board.right].flatMap((block) => (block.type === 'section' ? block.section.tiles : []))) {
        if (kind === 'guard') for (const type of ['set-tile', 'set-phone-size']) controller.edit({ type, dashboardId: boardId, tileId: id, ...(type === 'set-tile' ? { patch: { size: 'wide', ...(high ? { rows: high } : {}) } } : { size: 'wide' }) });
      }
      controller.setEditing(false);
    }, rows);
    await expect(page.locator('mh-guard-tile .over mh-hold-button').first()).toBeVisible();
    return problems;
  }

  /** How many tiles with buttons to hold there are, how many of those own CSS draws, and which buttons are not in their own tile. */
  const guards = (page: Page): Promise<{ tiles: number; free: number; out: string[] }> => page.evaluate(() => {
    const tiles = window.tiles.all(document, 'mh-guard-tile').filter((tile) => tile.shadowRoot!.querySelector('mh-hold-button'));
    const out = tiles.flatMap((tile) => {
      const box = tile.getBoundingClientRect();
      return [...tile.shadowRoot!.querySelectorAll('mh-hold-button')].filter((button) => {
        const own = button.getBoundingClientRect();
        return getComputedStyle(button).visibility === 'visible' && (own.top < box.top - 1 || own.bottom > box.bottom + 1);
      }).map((button) => button.getAttribute('label') ?? '');
    });
    return { tiles: tiles.length, free: tiles.filter((tile) => tile.shadowRoot!.querySelector('.tile.free')).length, out };
  });
  const kept = (page: Page): Promise<string> => page.evaluate(() => localStorage.getItem('dashboard.inside') ?? '');

  /** All of them drawn by own CSS with everything in its place, and after the change all of them the plain way. */
  async function fallsBack(page: Page, change: () => Promise<void>): Promise<void> {
    const { tiles } = await guards(page);
    expect(tiles).toBeGreaterThan(0);
    await expect.poll(() => guards(page)).toEqual({ tiles, free: tiles, out: [] });
    expect(await kept(page)).not.toContain('guard');
    await change();
    await expect.poll(() => guards(page), { timeout: 5000 }).toEqual({ tiles, free: 0, out: [] });
    expect(await kept(page)).toMatch(/ guard [^"]*","guard","outside"/);
  }

  test('are measured again when only the height of the window changes', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const problems = await openGuards(page, `${GUARD} { position: absolute; inset: auto 14px 14px 14px; } @media (max-height: 850px) { ${GUARD} { inset: auto 14px 178px 14px; } }`);
    await fallsBack(page, () => page.setViewportSize({ width: 1280, height: 840 }));
    expect(problems).toEqual([]);
  });

  test('are measured again when only the device goes from light to dark', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    const problems = await openGuards(page, `${GUARD} { position: absolute; inset: auto 14px 14px 14px; } @media (prefers-color-scheme: dark) { ${GUARD} { inset: auto 14px -70px 14px; } }`);
    await fallsBack(page, () => page.emulateMedia({ colorScheme: 'dark' }));
    expect(problems).toEqual([]);
  });

  test('are measured again on a phone whose window gets lower', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const problems = await openGuards(page, `${GUARD} { margin: 0; } @media (max-height: 800px) { ${GUARD} { margin: -190px 0 190px 0; } }`);
    await fallsBack(page, () => page.setViewportSize({ width: 390, height: 780 }));
    expect(problems).toEqual([]);
  });

  test('are measured again once something points at a tile of two rows, where own CSS makes room for that', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const problems = await openGuards(page, `${GUARD} { width: 140px; justify-self: center; margin: -172px 0 172px 0; } ::part(tile kind-guard):hover { padding-bottom: 64px; }`, 2);
    // one with a single button: three beside one another are too small in that width, and drawn the plain way already
    const tile = page.locator('mh-guard-tile').filter({ has: page.locator('.over mh-hold-button:only-of-type') }).first();
    const outside = / guard [^"+]*hold-button[^"+]*","guard","outside"/;
    await page.mouse.move(1, 1);
    await tile.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(500);
    await expect(tile.locator('.tile.free')).toHaveCount(1);
    expect([(await guards(page)).out, outside.test(await kept(page))]).toEqual([[], false]);
    const box = (await tile.boundingBox())!;
    await page.mouse.move(box.x + 24, box.y + box.height - 12);
    expect(await tile.evaluate((element) => element.matches(':hover'))).toBe(true);
    await expect(tile.locator('.tile.free')).toHaveCount(0);
    expect([(await guards(page)).out, outside.test(await kept(page))]).toEqual([[], true]);
    expect(problems).toEqual([]);
  });

  test('of the hero are measured again as well', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1000 });
    const problems = await openWithCss(page, '::part(hero-title) { rotate: 0deg; } @media (max-height: 950px) { ::part(hero-stat) { margin: 500px 0 -500px 0; } }');
    const drawn = page.locator('mh-hero .outer');
    await expect(drawn).toHaveCount(1);
    await expect(page.locator('mh-hero mh-stat, mh-hero [part~="hero-stat"]').first()).toBeAttached();
    expect(await kept(page)).not.toContain('hero');
    await page.setViewportSize({ width: 1280, height: 940 });
    await expect.poll(() => kept(page)).toMatch(/ hero [^"]*","hero","outside"/);
    await expect(drawn).toHaveCount(0);
    expect(problems).toEqual([]);
  });
});
