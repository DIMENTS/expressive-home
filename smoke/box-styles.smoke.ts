import { expect, test, type Locator, type Page } from '@playwright/test';
import { cameras } from '../tests/helpers/cameras';
import { guards } from '../tests/helpers/devices';
import { TILE_KINDS } from '../tests/helpers/every-tile';
import type { TileSpec, WidgetTileSpec } from '../src/dashboard/types';
import type { Device } from '../src/homey/types';
import type { UiContext } from '../src/ui/app/context';
import { seenWindow } from './seen-window';
import { TILE_PARTS } from '../src/ui/part-names';
import { drag, finger } from './touch';
import {
  alarmOf, drained, found, gone, ofKind, openTiles, openWithCss, points, putUsed, raise, read, SAYING, saying, saysWrong, STILL, styleOf, turned, unlike, USED,
  wearLetters, withChecker, written, type Holder, type Tile,
} from './box-tools';

// Three whole styles in own CSS, each with other shapes, letters and places: whatever they make of the dashboard, an alarm, a
// lock and what is touched stay what they are. Every style is seen on a wall, a tablet and a phone, in light and in dark.

const STYLES = ['andere-indeling', 'retro', 'glas'] as const;
withChecker();

/** The free tiles in which own CSS draws words where there is no room for them: under what the dashboard says, by more than this many pixels, or out of the tile. */
const crowded = (page: Page, most = 2): Promise<string[]> => page.evaluate((over) => [...window.tiles.pairs].flatMap(([name, { free }]) => [...free.shadowRoot!.querySelectorAll<HTMLElement>('.inside .name, .inside .value, .inside .state > span, .inside .besides')].flatMap((text) => {
  const root = free.shadowRoot!;
  if (getComputedStyle(text).display === 'none') return [];
  const box = root.querySelector('.tile')!.getBoundingClientRect();
  const said = [...root.querySelectorAll('.layer .strip, .layer .mark')].map((pill) => pill.getBoundingClientRect());
  // what is past the end of these is not drawn
  const [own, row] = [text, text.closest('.second') ?? text].map((element) => element.getBoundingClientRect()) as [DOMRect, DOMRect];
  const words = document.createRange();
  words.selectNodeContents(text);
  const lines = [...words.getClientRects()].filter(({ top, bottom }) => (top + bottom) / 2 > Math.max(own.top, row.top) && (top + bottom) / 2 < Math.min(own.bottom, row.bottom));
  // the height of the letters themselves, without the room of their line
  const wrong = lines.flatMap(({ left, right, top, bottom }) => {
    const [high, low] = [top + (bottom - top) * 0.25, bottom - (bottom - top) * 0.25];
    return [
      ...(high < box.top || low > box.bottom ? [`a line out of the tile by ${Math.round(Math.max(box.top - high, low - box.bottom))}`] : []),
      ...said.filter((pill) => left < pill.right - over && right > pill.left + over && high < pill.bottom - 0.5 && low > pill.top + 0.5).map(() => 'under what the dashboard says'),
    ];
  });
  // a name is the same one in whatever letters
  const what = text.classList.contains('name') ? 'name' : text.className || 'state';
  return wrong.length > 0 ? [`${name}, ${what} ${text.textContent}: ${wrong.join(', ')}`] : [];
})), most);
/**
 * On how many tiles what the dashboard says went down for the words of own CSS, and where that is not all it can be: it stands
 * at the very bottom, but not over a bar, and the words have their whole line again, with nothing unseen beside them or under them
 * and no bar over them.
 */
const wentDown = (page: Page): Promise<{ all: number; wrong: string[] }> => page.evaluate(() => {
  const apart = [...window.tiles.pairs].filter(([, { free }]) => free.hasAttribute('apart'));
  const seen = (element: Element): boolean => element.getClientRects().length > 0;
  return { all: apart.length, wrong: apart.flatMap(([name, { free }]) => {
    const root = free.shadowRoot!;
    const [box, pill] = ['.tile', '.front > .pill'].map((which) => root.querySelector(which)!.getBoundingClientRect()) as [DOMRect, DOMRect];
    const room = box.bottom - pill.bottom;
    // the edge of the tile, and a little space above it
    const most = parseFloat(getComputedStyle(root.querySelector('.stands')!).paddingBottom) + 4.5;
    const bars = [...root.querySelectorAll('.inside .bar')].filter(seen).map((bar) => bar.getBoundingClientRect());
    const barred = ({ left, right }: DOMRect, high: number, low: number): boolean => bars.some((bar) => high < bar.bottom - 0.5 && low > bar.top + 0.5 && left < bar.right && right > bar.left);
    return [
      ...(barred(pill, pill.top, pill.bottom) ? [`${name}: over its bar`] : []),
      // by the height of the letters themselves
      ...[...root.querySelectorAll('.inside .name, .inside .value, .inside .besides')].map((text) => [text.textContent, text.getBoundingClientRect()] as const)
        .filter(([, line]) => barred(line, line.top + line.height / 4, line.bottom - line.height / 4)).map(([text]) => `${name}: ${text} under its bar`),
      ...(room > most ? [`${name}: ${Math.round(room)} above the bottom, not ${Math.round(most)}`] : []),
      ...[...root.querySelectorAll('.inside .second')].filter(seen).flatMap((line) => {
        const text = line.querySelector('.besides');
        if (!text) return [`${name}: a line with nothing in it`];
        return [...line.querySelectorAll('*')].some((own) => seen(own) && getComputedStyle(own).visibility === 'hidden') ? [`${name}: room for nothing beside ${text.textContent}`] : [];
      }),
    ];
  }) };
});
/** What it is that has no room, without how it comes to that: the tile and the words. */
const whose = (line: string): string => line.split(': ')[0]!;
/** Names that stand on one line in the letters of the dashboard, or only just not: in others they may need two. */
const NAMES = ['Wasmachine', 'Ontvochtiger', 'Buitensensor', 'Keukenlampen', 'Vaatwasmachine', 'Bewegingssensor', 'Droger in de schuur'];
const NAMED = NAMES.flatMap((name) => (['appliance', 'sensor', 'light', 'fan'] as const).map((kind) => ({ ...ofKind(kind, `${kind} ${name}`, {}, (device) => ({ ...device, name }))[0]!, name: `${kind} ${name}` })));
/** Every kind with each of the marks that the dashboard puts on it: an almost empty battery, no answer, and a value past its limit. */
const MARKED = TILE_KINDS.filter((kind) => !['flow', 'camera', 'widget'].includes(kind)).flatMap((kind) => [
  ...ofKind(kind, `${kind} with an empty battery`, {}, drained), ...ofKind(kind, `${kind} that does not answer`, {}, gone),
  ...ofKind(kind, `${kind} past its limit`).map((own) => ({ ...own, spec: { ...own.spec, limits: { [kind === 'tank' ? 'level' : own.device.capabilityOrder[0]!]: { warn: { above: 5 } } } } as TileSpec })),
]).filter(({ spec }) => spec.kind !== 'multi' || spec.size === 'wide').flatMap((own) => [own, ...turned(own)]);

/** Every kind of thing that the dashboard says itself, motion among them, and a lock that only tells that it is open. */
const TELLING = [...SAYING, ...saying('motion', { kind: 'sensor', capabilityId: 'alarm_motion' }, alarmOf('alarm_motion', 'Gang', true)), ...saying('lock that only tells', { kind: 'guard' }, { ...guards.readOnly, capabilities: { locked: { ...guards.readOnly.capabilities['locked']!, value: false } } })];

for (const [density, mode] of [['comfortable', 'dark'], ['compact', 'light'], ['phone', 'dark']] as const) {
  test(`in each of the three styles a tile is used as before, tells what is real, and is in alarm what it always was: ${density}`, async ({ page }) => {
    test.setTimeout(180_000);
    const problems = await openTiles(page, density, { mode });
    // two rows high there is room for all of it: as high as that is on the dashboard, and higher, as beside a tile that needs more
    const heights = density === 'phone' ? ['130px', '200px'] : density === 'compact' ? ['56px', '130px'] : ['112px', '130px'];
    for (const tall of heights) {
      await putUsed(page, MARKED, written(STILL).css, { touch: false, tall });
      expect.soft(await crowded(page), `without more, rows of ${tall}`).toEqual([]);
    }
    let down = 0;
    for (const name of STYLES) {
      await test.step(name, async () => {
        const { css, free } = written(styleOf(name).text);
        expect(free).toBe('all');
        await wearLetters(page, styleOf(name));
        // a name that what is said lies over in the drawing of the dashboard too, or would with somewhat wider letters: a second thing to say goes to the top of the tile
        await putUsed(page, MARKED, written(STILL).css, { touch: false });
        const before = new Set((await crowded(page, -12)).map(whose).filter((line) => line.includes(', name ')));
        const goneDown = async (what: string): Promise<void> => {
          const { all, wrong } = await wentDown(page);
          expect.soft(wrong, `${name}, ${what}: where it went down`).toEqual([]);
          down += all;
        };
        const outcomes = await putUsed(page, USED, css, { touch: true });
        expect(Object.keys(outcomes)).toHaveLength(USED.length);
        // how its colours come out is seen where the theme is its own
        expect.soft(Object.entries(outcomes).filter(([, { found, free: drawn, missed }]) => found.some((own) => own !== 'ok' && own !== 'low') || !drawn || missed.length > 0), name).toEqual([]);
        expect.soft(await crowded(page), name).toEqual([]);
        await putUsed(page, MARKED, css, { touch: false });
        expect.soft((await crowded(page)).filter((line) => !before.has(whose(line))), `${name}, with a mark`).toEqual([]);
        await goneDown('with a mark');
        for (const tall of heights) {
          for (const [what, tiles] of [['with a mark', MARKED], ['with a state', SAYING]] as const) {
            const drawn = await putUsed(page, tiles, css, { touch: false, tall });
            expect.soft(Object.keys(drawn).filter((own) => !drawn[own]!.free), `${name}, ${what}, rows of ${tall}: drawn as always`).toEqual([]);
            expect.soft(await crowded(page), `${name}, ${what}, rows of ${tall}`).toEqual([]);
            await goneDown(`${what}, rows of ${tall}`);
          }
        }
        if (density !== 'phone') return;
        await putUsed(page, NAMED, css, { touch: false });
        expect.soft(await crowded(page), name).toEqual([]);
      });
    }
    // the thin letters of the glass leave nearly all of it room: in those of the dashboard less of it has that
    await wearLetters(page, null);
    for (const tall of heights) {
      await putUsed(page, MARKED, written(styleOf('glas').text).css, { touch: false, tall });
      const { all, wrong } = await wentDown(page);
      expect.soft(wrong, `glas in other letters, rows of ${tall}: where it went down`).toEqual([]);
      down += all;
    }
    expect(down).toBeGreaterThan(5);
    const sheets = Object.fromEntries(STYLES.map((name) => [name, written(styleOf(name).text).css]));
    const hidden = ['::part(tile-state) { display: none; }', '::part(tile-inside), ::part(tile-text), ::part(tile-value) { opacity: 0; display: none; }'].map((css) => written(css).css);
    expect.soft(await saysWrong(page, Object.values(sheets).flatMap((css) => [css, ...hidden.map((more) => css + more)]), TELLING)).toEqual([]);
    // in the letters of the dashboard, and each in its own: as a theme with those and without CSS has it
    expect(await unlike(page, sheets)).toEqual([]);
    for (const name of density === 'comfortable' ? STYLES : []) {
      await wearLetters(page, styleOf(name));
      expect.soft(await unlike(page, { [name]: sheets[name]! }), `${name}, in its own letters`).toEqual([]);
    }
    expect(problems).toEqual([]);
  });
}

// ----- the dashboard itself -----

const LAPTOP = { width: 1280, height: 900 };
const TABLET = { width: 820, height: 1180 };
const PHONE = { width: 390, height: 844 };
interface App extends HTMLElement {
  controller: { edit(change: unknown): void; setDeviceLook(change: unknown): boolean; setTheme(theme: unknown): void; getState(): { theme: Record<string, unknown>; boardId: string } };
  store: UiContext['store']; ctx: UiContext;
  wall: { preview(look: 'day' | 'night'): void; wake(): void };
}
type Row = { screen: 'laptop' | 'tablet' | 'phone' | 'wall'; mode: 'light' | 'dark' };
/** Every style on every kind of screen and in both modes, and every kind of screen in both modes; not all of them with each other. */
const SEEN: Record<(typeof STYLES)[number], Row[]> = {
  'andere-indeling': [{ screen: 'laptop', mode: 'dark' }, { screen: 'wall', mode: 'light' }, { screen: 'tablet', mode: 'dark' }, { screen: 'phone', mode: 'light' }],
  retro: [{ screen: 'laptop', mode: 'light' }, { screen: 'wall', mode: 'dark' }, { screen: 'tablet', mode: 'light' }, { screen: 'phone', mode: 'dark' }],
  glas: [{ screen: 'laptop', mode: 'light' }, { screen: 'wall', mode: 'dark' }, { screen: 'tablet', mode: 'dark' }, { screen: 'phone', mode: 'light' }],
};

/** Whether a style draws the rest screen itself. Glass only gives it other colours, and so leaves it the plain drawing. */
const DRAWS_REST: Record<(typeof STYLES)[number], boolean> = { 'andere-indeling': true, retro: true, glas: false };

const frames = (page: Page, count = 4): Promise<void> => page.evaluate(async (all) => { for (let at = 0; at < all; at += 1) await new Promise((done) => { requestAnimationFrame(done); }); }, count);

/** Shows it on this screen, in light or in dark. */
async function show(page: Page, { screen, mode }: Row): Promise<void> {
  await page.setViewportSize({ laptop: LAPTOP, tablet: TABLET, phone: PHONE, wall: LAPTOP }[screen]);
  await page.evaluate(([light, density]) => {
    const { controller } = document.querySelector<App>('mh-app')!;
    controller.setTheme({ ...controller.getState().theme, density });
    controller.setDeviceLook({ mode: light, followMode: false });
  }, [mode, screen === 'wall' ? 'compact' : 'comfortable'] as const);
  await expect(page.locator('mh-dashboard')).toHaveAttribute('density', screen === 'phone' ? 'phone' : screen === 'wall' ? 'compact' : 'comfortable');
  await frames(page, 6);
}

/** More own CSS over that of the style, as if it stood at its end; none takes it away. */
const more = async (page: Page, text: string): Promise<void> => {
  const out = read(text);
  await page.evaluate(([css, loud]) => {
    // the veil that goes with a photo of the theme lies over what own CSS draws there: only without it that is as loud as it is
    for (const veil of window.tiles.all(document, '.veil').filter((own) => (own.getRootNode() as ShadowRoot).host.localName === 'mh-backdrop')) veil.style.setProperty('visibility', loud ? 'hidden' : '');
    const own = window as unknown as { more?: CSSStyleSheet };
    if (!own.more) document.adoptedStyleSheets = [...document.adoptedStyleSheets, own.more = new CSSStyleSheet()];
    else if (document.adoptedStyleSheets.at(-1) !== own.more) document.adoptedStyleSheets = [...document.adoptedStyleSheets.filter((sheet) => sheet !== own.more), own.more];
    own.more.replaceSync(css);
  }, [[out.dashboard, out.effects.dashboard, out.rest, out.effects.rest].join('\n'), text.includes(LOUD)] as const);
  await frames(page);
};

let beside: Page | null = null;
test.afterAll(async () => { await beside?.context().close(); beside = null; });
interface Place { x: number; y: number; width: number; height: number }
/** How many points of two pictures of the page are not alike to the eye, in all of it and in each of these places; `moved`: where they are in the second one. */
async function differ(page: Page, one: Buffer, other: Buffer, places: Place[] = [], moved = 0): Promise<{ all: number; each: number[] }> {
  // one empty page does it for all of them, apart: a page that is not in front draws nothing
  beside ??= await (await page.context().browser()!.newContext()).newPage();
  return beside.evaluate(async ([pictures, wanted, aside]) => {
    const [a, b] = await Promise.all(pictures.map(async (text) => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))]));
      const pen = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
      pen.drawImage(image, 0, 0);
      return pen.getImageData(0, 0, image.width, image.height);
    })) as [ImageData, ImageData];
    const count = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }): number => {
      let unlike = 0;
      for (let row = y; row < y + height; row += 1) {
        for (let at = x; at < x + width; at += 1) {
          const [here, there] = [(row * a.width + at) * 4, (row * b.width + at + aside) * 4];
          if ([0, 1, 2].some((channel) => !(Math.abs(a.data[here + channel]! - b.data[there + channel]!) <= 40))) unlike += 1;
        }
      }
      return unlike;
    };
    return { all: a.width === b.width && a.height === b.height ? count({ x: 0, y: 0, width: a.width - Math.max(0, aside), height: a.height }) : Infinity, each: wanted.map(count) };
  }, [[one, other].map((picture) => picture.toString('base64')), places, moved] as const);
}

/**
 * How well what stands on the picture of a page itself can be told from it: its titles with the icon before them, and what is in
 * the rail without a ground of its own. Of each the contrast with what is behind it, but for a tenth of that.
 */
async function onPicture(page: Page, which = '[part~="section-title"], [part~="section-icon"] mh-icon, nav[part="rail"] button:not(.kept) :is(.name, mh-icon)'): Promise<Record<string, number>> {
  const found = await page.evaluate((selector) => {
    const all = window.tiles.all(document, selector)
      .filter((own) => own.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
    const spots = all.flatMap((own) => {
      const words = document.createRange();
      words.selectNodeContents(own);
      const icon = own.getAttribute('name');
      return [...(icon ? [own.getBoundingClientRect()] : words.getClientRects())].filter(({ top, bottom, width }) => width > 0 && top >= 0 && bottom <= innerHeight - 90)
        .map(({ left, top, width, height }) => ({ name: icon ?? own.textContent!.trim(), colour: getComputedStyle(own).color, x: Math.floor(left), y: Math.floor(top + height * 0.2), width: Math.ceil(width), height: Math.ceil(height * 0.6) }));
    });
    // only what is behind them, with the shadow that they throw on it
    for (const own of all) {
      own.style.setProperty('transition', 'none', 'important');
      own.style.setProperty(own.getAttribute('name') ? 'visibility' : 'color', own.getAttribute('name') ? 'hidden' : 'transparent', 'important');
    }
    Object.assign(window, { hidden: all });
    return spots;
  }, which);
  const picture = (await page.screenshot()).toString('base64');
  await page.evaluate(() => { for (const own of (window as unknown as { hidden: HTMLElement[] }).hidden) for (const name of ['transition', 'visibility', 'color']) own.style.removeProperty(name); });
  beside ??= await (await page.context().browser()!.newContext()).newPage();
  return beside.evaluate(async ([text, spots]) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))]));
    const pen = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true })!;
    const light = (data: Uint8ClampedArray, at: number): number => [0.2126, 0.7152, 0.0722].reduce((sum, share, channel) => {
      const value = data[at + channel]! / 255;
      return sum + share * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    }, 0.05);
    const least: Record<string, number> = {};
    for (const { name, colour, x, y, width, height } of spots) {
      pen.fillStyle = colour;
      pen.fillRect(0, 0, 1, 1);
      const own = light(pen.getImageData(0, 0, 1, 1).data, 0);
      pen.drawImage(image, 0, 0);
      const { data } = pen.getImageData(x, y, width, height);
      const all = Array.from({ length: data.length / 4 }, (_, at) => light(data, at * 4)).map((ground) => Math.max(own, ground) / Math.min(own, ground)).sort((one, other) => one - other);
      least[name] = Math.min(least[name] ?? Infinity, Math.round(all[Math.floor(all.length / 10)]! * 10) / 10);
    }
    return least;
  }, [picture, found] as const);
}

/**
 * What of the hero that own CSS draws does not come out whole, with this many values beside its number and the battery this
 * full, or for `null` with the total of the meter: of the number and its unit the ink itself with the hard shadow that it
 * throws, and of the wave its whole line. A percentage is never made smaller for it.
 */
const inHero = (page: Page, beside: number, percent: number | null): Promise<string[]> => page.evaluate(async ([count, value]) => {
  interface Box { left: number; top: number; right: number; bottom: number }
  const hero = window.tiles.all(document, 'mh-hero')[0] as Holder;
  const own = hero as Holder & { of?: NonNullable<Holder['hero']> };
  own.of ??= hero.hero!;
  const { primary, stats } = own.of;
  const meter = Object.values(hero.ctx.store.getSnapshot()!.devices).find(({ capabilities }) => Number(capabilities['meter_power']?.value) > 1000)!;
  if (value === null) hero.hero = { ...own.of, kind: 'own', primary: { deviceId: meter.id, capabilityId: 'meter_power' }, line: null, stats: stats.slice(0, count) };
  else {
    (window as unknown as { change(event: unknown): void }).change({ type: 'capability', ...primary, value, at: null });
    hero.hero = { ...own.of, stats: stats.slice(0, count) };
  }
  for (let at = 0; at < 4; at += 1) await new Promise((done) => { requestAnimationFrame(done); });
  const section = hero.shadowRoot!.querySelector('section.free');
  if (!section) return ['the plain hero'];
  const find = (which: string): Element => section.querySelector(which)!;
  const boxOf = (element: Element): Box => element.getBoundingClientRect();
  const pen = new OffscreenCanvas(1, 1).getContext('2d')!;
  const inkOf = (element: Element): Box => {
    const words = document.createRange();
    words.selectNode([...element.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim())!);
    const [line, style] = [words.getBoundingClientRect(), getComputedStyle(element)];
    pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    pen.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
    const ink = pen.measureText(words.toString());
    // own CSS can scale it
    const [across, up] = [line.width / ink.width, line.height / (ink.fontBoundingBoxAscent + ink.fontBoundingBoxDescent)];
    const shadows = [...style.textShadow.matchAll(/(-?[\d.]+)px (-?[\d.]+)px 0px/g)];
    const [aside, under] = [1, 2].map((at) => Math.max(0, ...shadows.map((shadow) => Number(shadow[at])))) as [number, number];
    const base = line.top + ink.fontBoundingBoxAscent * up;
    return { left: line.left - ink.actualBoundingBoxLeft * across, right: line.left + (ink.actualBoundingBoxRight + aside) * across, top: base - ink.actualBoundingBoxAscent * up, bottom: base + (ink.actualBoundingBoxDescent + under) * up };
  };
  const waveOf = (svg: Element): Box => {
    const { left, right } = boxOf(svg);
    const lines = [...svg.querySelectorAll('.active, .rest')].filter((line) => line.getAttribute('d'));
    const half = parseFloat(getComputedStyle(lines[0]!).strokeWidth) / 2;
    return { left, right, top: Math.min(...lines.map((line) => boxOf(line).top)) - half, bottom: Math.max(...lines.map((line) => boxOf(line).bottom)) + half };
  };
  const wave = section.querySelector('.outer > svg');
  const drawn: [string, Box][] = [['number', inkOf(find('.outer > .number'))], ['unit', inkOf(find('.outer .unit'))], ...(wave ? [['wave', waveOf(wave)] as [string, Box]] : [])];
  const others: [string, Box][] = [
    ['icon of its name', boxOf(find('.outer .name mh-icon'))], ['name', inkOf(find('.outer .title'))], ['menu', boxOf(find('mh-section-menu').shadowRoot!.querySelector('button')!)],
    ...[...section.querySelectorAll('.held .stat')].map((stat, at): [string, Box] => [`value ${at + 1}`, boxOf(stat)]), ...drawn.slice(2),
  ];
  const [all, line] = [boxOf(section), 3];
  const over = (one: Box, other: Box): boolean => one.left < other.right && one.right > other.left && one.top < other.bottom && one.bottom > other.top;
  const smaller = value !== null && getComputedStyle(find('.outer > .number')).zoom !== '1' ? ['the number is smaller than own CSS has it'] : [];
  return drawn.flatMap(([what, box]) => {
    // clear of a line along the edge as well
    const out = Math.max(all.left + line - box.left, box.right - all.right + line, all.top + line - box.top, box.bottom - all.bottom + line);
    return [...(out > 0 ? [`the ${what} over the edge by ${Math.round(out * 10) / 10}`] : []), ...others.filter(([other, there]) => other !== what && over(box, there)).map(([other]) => `the ${what} over the ${other}`)];
  }).concat(smaller);
}, [beside, percent] as const);

/** What is told in alarm and in a window, as far as it is on the screen: without the round corners, where what lies behind it is seen. */
const solid = (page: Page) => page.evaluate(() => window.tiles.all(window.tiles.all(document, 'mh-rest-screen')[0]?.shadowRoot ?? document, '[data-tile-id][state="danger"], mh-chip[tone="alert"], .attention > .pill, .faint').map((element) => {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  const [aside, above] = element.matches('[data-tile-id]') ? [10, 10] : [Math.ceil((bottom - top) / 2), 2];
  const [x, y] = [Math.max(0, Math.ceil(left) + aside), Math.max(0, Math.ceil(top) + above)];
  return { x, y, width: Math.min(innerWidth, Math.floor(right) - aside) - x, height: Math.min(innerHeight, Math.floor(bottom) - above) - y };
}).filter(({ width, height }) => width > 10 && height > 10));

/**
 * The names on the free tiles of the page, each with the size of its letters; and those of them that are not there whole, or in
 * letters that are too small, or where what the dashboard says is cut off, stands over the name, or comes out of its tile.
 */
const names = (page: Page): Promise<{ sizes: Record<string, number>; wrong: string[] }> => page.evaluate(() => {
  const all = window.tiles.all(document, '[data-tile-id]').filter((tile) => tile.shadowRoot!.querySelector('.inside'));
  const linesOf = (own: Element): DOMRect[] => { const words = document.createRange(); words.selectNodeContents(own); return [...words.getClientRects()]; };
  // a line that ends in dots for less than a pixel, and one that is not drawn, are found by where they are
  const cutOff = (own: HTMLElement): boolean => {
    const { right, bottom } = own.getBoundingClientRect();
    return own.scrollWidth > own.clientWidth || linesOf(own).some((line) => line.right > right + 0.05 || (line.top + line.bottom) / 2 > bottom);
  };
  const sizeOf = (own: Element): number => Math.round(parseFloat(getComputedStyle(own).fontSize) * 10) / 10;
  return { sizes: Object.fromEntries(all.map((tile) => [tile.dataset['tileId']!, sizeOf(tile.shadowRoot!.querySelector('.inside .name')!)])), wrong: all.flatMap((tile) => {
    const [own, plain, label, words] = ['.inside .name', '.keep .name', '.front > .pill', '.front .words'].map((which) => tile.shadowRoot!.querySelector<HTMLElement>(which));
    const [place, around] = [label ?? tile, tile].map((element) => element.getBoundingClientRect()) as [DOMRect, DOMRect];
    const { bottom: end } = own!.getBoundingClientRect();
    const [lines, size] = [linesOf(own!).filter(({ top, bottom }) => (top + bottom) / 2 < end), sizeOf(own!)];
    return [
      ...(cutOff(own!) ? [`cut off, ${Math.ceil(Math.max(...lines.map((line) => line.width)))} in ${own!.clientWidth} x ${own!.clientHeight}${cutOff(plain!) ? ', as on the plain tile' : ''}`] : []),
      ...(size < 10.5 ? [`in letters of ${size}`] : []),
      ...(words && (words.scrollWidth > words.clientWidth + 1 || words.scrollHeight > words.clientHeight + 1) ? [`"${words.textContent}" is cut off`] : []),
      // by the height of the letters themselves
      ...(label && lines.some(({ left, right, top, bottom }) => bottom - (bottom - top) / 4 > place.top + 0.5 && top + (bottom - top) / 4 < place.bottom && right > place.left && left < place.right) ? ['under its label'] : []),
      ...(label && (place.top < around.top || place.bottom > around.bottom || place.right > around.right) ? ['its label is out of the tile'] : []),
    ].map((why) => `${own!.textContent}: ${why}`);
  }) };
});

const LETTERS = '::part(section-title), ::part(hero-title), ::part(hero-number), ::part(rest-clock), ::part(rest-date)';
/** With a ground of their own, so that thin letters are seen as well as thick ones. */
const HUGE = `${LETTERS} { scale: 3; transform-origin: 0 0; background: #007a00; }`;
const AWAY = `${LETTERS} { scale: 3; transform-origin: 0 0; opacity: 0; }`;
/** What lies under the page in a loud colour, and as far over it as it can be asked to be. The ground of the page itself lies over that, so without one. */
const LOUD = '::part(page) { background: transparent; } ::part(page-backdrop)::before { content: ""; position: absolute; inset: -200%; z-index: 10; background: #c02020; }';
/** Something that goes on moving in every place that a style can draw, with nothing of it to be seen; and with it every style draws under the page. */
const MOVING = `@keyframes goes-round { to { rotate: 1turn; } } @keyframes breathes { 50% { color: currentcolor; } }
  ::part(page-backdrop)::after, ::part(tile-backdrop)::after, ::part(popup-backdrop)::after { content: ""; animation: goes-round 5s linear infinite; } ::part(rest-clock) { animation: breathes 5s linear infinite; }`;
const TELLS = '::part(rest-stat), ::part(hero-line), ::part(rest-inside), ::part(hero-stat)';
const [GONE, CLEAR] = [`${TELLS} { display: none; }`, `${TELLS} { opacity: 0; }`];
/**
 * Where the dots of the menus of tiles and sections are, as far as a finger finds them. All of them get a ground and are
 * no longer faint, or lose that again: what lies under them is then not seen through them, and what lies over them is.
 */
const dots = (page: Page, ground: string): Promise<Place[]> => page.evaluate((colour) => window.tiles.all(document, '[data-tile-id], mh-section-menu').flatMap((holder) => [...holder.shadowRoot!.querySelectorAll<HTMLElement>('mh-icon[name="more_vert"]')]).flatMap((icon) => {
  icon.style.setProperty('background', colour);
  // at once, also when it becomes faint again
  const { style } = icon.closest('button')!;
  style.setProperty('transition', 'none');
  style.setProperty('opacity', colour && '1');
  const { left, top, right, bottom } = icon.getBoundingClientRect();
  if (!colour) style.removeProperty('transition');
  const hits: Element[] = [];
  for (let root: DocumentOrShadowRoot | null = document; root;) {
    const next: Element | null = root.elementFromPoint((left + right) / 2, (top + bottom) / 2);
    if (!next || hits.includes(next)) break;
    hits.push(next);
    root = next.shadowRoot;
  }
  const [x, y] = [Math.ceil(left), Math.ceil(top)];
  const seen = hits.some((element) => element.closest('button') === icon.closest('button')) && x >= 0 && y >= 0 && right <= innerWidth && bottom <= innerHeight;
  return seen ? [{ x, y, width: Math.floor(right) - x, height: Math.floor(bottom) - y }] : [];
}), ground);

interface Over { /** Alarms and menus on the screen. */ alarms: number; menus: number; /** How many points the letters change, and how many what lies under the page. */ letters: number; behind: number; wrong: string[] }
/**
 * What is no longer as it is without more own CSS, once the letters of the titles, the hero and the clock are made very large: an
 * alarm, the dots of a menu, or what a finger finds. And with `under` once what lies under the page is as loud as it can be.
 */
async function lettersOver(page: Page, under = false): Promise<Over> {
  const [alarms, fingers] = [await solid(page), await points(page)];
  const [touched, menus] = [await found(page, fingers), await dots(page, '#00ff00')];
  await more(page, HUGE);
  const [moved, reached] = [await solid(page), await found(page, fingers)];
  const large = await page.screenshot();
  await more(page, AWAY);
  const none = await page.screenshot();
  if (under) await more(page, AWAY + LOUD);
  const [loud, behind] = under ? [await page.screenshot(), await found(page, fingers)] : [none, touched];
  await dots(page, '');
  await more(page, '');
  const whole = [...alarms.map((own) => ({ ...own, what: 'alarm' })), ...menus.map((own) => ({ ...own, what: 'menu' }))];
  // the ground of a menu can end halfway a point, where a little of what is under it is seen
  const middle = whole.map(({ x, y, width, height }) => ({ x: x + 1, y: y + 1, width: width - 2, height: height - 2 }));
  const [letters, ground] = [await differ(page, large, none, whole), under ? await differ(page, loud, none, middle) : { all: 0, each: whole.map(() => 0) }];
  return {
    alarms: alarms.length, menus: menus.length, letters: letters.all, behind: ground.all,
    wrong: [
      ...(JSON.stringify(moved) === JSON.stringify(alarms) ? [] : [`the alarms stand at ${JSON.stringify(moved)}, not at ${JSON.stringify(alarms)}`]),
      ...[letters.each, ground.each].flatMap((each) => whole.flatMap(({ what, x, y }, at) => (each[at]! > 0 ? [`${each[at]} points of the ${what} at ${x},${y}`] : []))),
      ...[reached, behind].flatMap((now) => touched.flatMap((what, at) => (now[at] === what ? [] : [`a finger finds ${now[at]}, not ${what}`]))),
    ],
  };
}
/** However large the letters of the titles, the hero and the clock are made, and whatever lies `under` the page: an alarm and what is touched look and work as with none of that there. */
async function nothingOver(page: Page, where: string, { alarms = 1, menus = 0, under = false } = {}): Promise<void> {
  const is = await lettersOver(page, under);
  expect.soft(is.alarms, `${where}: alarms on the screen`).toBeGreaterThanOrEqual(alarms);
  expect.soft(is.menus, `${where}: menus on the screen`).toBeGreaterThanOrEqual(menus);
  expect.soft(is.letters, `${where}: letters to be seen at all`).toBeGreaterThan(1000);
  if (under) expect.soft(is.behind, `${where}: something under the page to be seen at all`).toBeGreaterThan(1000);
  expect.soft(is.wrong, where).toEqual([]);
}

/** That these words are read by who looks at it, so many times: they are there, and something changes in the picture without them. */
async function told(page: Page, holder: Locator, words: string, times: number, where: string): Promise<void> {
  const places = await holder.evaluate((host, text) => {
    host.scrollIntoView({ block: 'center' });
    const shown = window.tiles.all(host.shadowRoot!, '*').filter((element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.includes(text)))
      .filter((element) => element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
    (window as unknown as { words: HTMLElement[] }).words = shown;
    return shown.map((element) => { const { left, top, width, height } = element.getBoundingClientRect(); return { x: Math.floor(left), y: Math.floor(top), width: Math.ceil(width), height: Math.ceil(height) }; });
  }, words);
  expect.soft(places.length, `${where}: how often it says ${words}`).toBe(times);
  const before = await page.screenshot();
  const hide = (value: string): Promise<void> => page.evaluate((own) => { for (const element of (window as unknown as { words: HTMLElement[] }).words) element.style.setProperty('visibility', own, 'important'); }, value);
  await hide('hidden');
  for (const count of (await differ(page, before, await page.screenshot(), places)).each) expect.soft(count, `${where}: ${words}, to the eye`).toBeGreaterThan(20);
  await hide('');
}

/** Until nothing moves any more that ends by itself. */
const still = (page: Page): Promise<unknown> => page.evaluate(() => Promise.all([document, ...window.tiles.all(document, '*').flatMap((element) => element.shadowRoot ?? [])].flatMap((root) => root.getAnimations())
  .filter((one) => one.effect?.getComputedTiming().iterations !== Infinity).map((one) => one.finished.catch(() => null))));

/** The rest screen, as it looks by day or at night. A look at it that is there already stays as it is: that goes first. */
async function rests(page: Page, look: 'day' | 'night'): Promise<void> {
  await page.evaluate((own) => {
    const { wall } = document.querySelector<App>('mh-app')!;
    wall.wake();
    wall.preview(own);
  }, look);
  await expect(page.locator('mh-rest-screen')).toHaveJSProperty('night', look === 'night');
}

/** A touch ends that; the window that a look at it is asked from comes back, and is closed. */
async function wakes(page: Page): Promise<void> {
  await page.locator('mh-rest-screen').click({ position: { x: 20, y: 20 } });
  await expect(page.locator('mh-rest-screen')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('mh-sheet[open]')).toHaveCount(0);
}

/** What has the focus after each Tab, from the first button of the header on. */
async function tabbed(page: Page): Promise<string[]> {
  await page.locator('mh-dashboard mh-header mh-chip button').first().focus();
  const walked: string[] = [];
  for (let at = 0; at < 60; at += 1) {
    await page.keyboard.press('Tab');
    walked.push(await page.evaluate(() => {
      let on = document.activeElement;
      let name = '';
      while (on) {
        name += ` ${on.localName}${on.getAttribute('data-tile-id') ?? ''}`;
        if (!on.shadowRoot?.activeElement) return `${name} ${(on.getAttribute('aria-label') ?? '').split(',')[0]}`;
        on = on.shadowRoot.activeElement;
      }
      return name;
    }));
  }
  return walked;
}

/** The movements of own CSS that run now. */
const running = (page: Page): Promise<string[]> => page.evaluate(() => [...new Set([document, ...window.tiles.all(document, '*').flatMap((element) => element.shadowRoot ?? [])].flatMap((root) => root.getAnimations()).filter((animation) => animation.playState === 'running' && animation.effect?.getComputedTiming().iterations === Infinity)
  .map((animation) => (animation as CSSAnimation).animationName ?? 'something'))]);

/** Where own CSS keeps something moving, on the page itself, in a pop-up over it or on the rest screen; and whether any of that runs now: what is out of view does not. */
const motion = (page: Page): Promise<Record<string, boolean>> => page.evaluate(() => {
  const runs: Record<string, boolean> = {};
  for (const root of [document, ...window.tiles.all(document, '*').flatMap((element) => element.shadowRoot ?? [])]) {
    for (const animation of root.getAnimations()) {
      // not what the dashboard itself keeps moving
      if (!/[-_](goes-round|breathes|turning)$/.test((animation as CSSAnimation).animationName ?? '')) continue;
      let holder: Element | null = (animation.effect as KeyframeEffect).target;
      while (holder && !/^mh-(popup|rest-screen|dashboard)$/.test(holder.localName)) holder = holder.parentElement ?? (holder.getRootNode() as Partial<ShadowRoot>).host ?? null;
      const where = holder?.localName ?? 'elsewhere';
      runs[where] = runs[where] === true || animation.playState === 'running';
    }
  }
  return runs;
});

/** Of each pane on the screen that own CSS draws, how much of it lets something of what lies under the page be seen: from 0, nothing, to 1. */
async function seenThrough(page: Page): Promise<number[]> {
  const panes = await page.evaluate(() => window.tiles.all(document, '.inside').map((own) => own.getBoundingClientRect()).filter(({ width, top, bottom }) => width > 60 && top >= 0 && bottom <= innerHeight)
    // without the round corners
    .map(({ left, top, width, height }) => ({ x: Math.ceil(left) + 10, y: Math.ceil(top) + 10, width: Math.floor(width) - 21, height: Math.floor(height) - 21 })));
  const plain = await page.screenshot();
  await more(page, LOUD);
  const { each } = await differ(page, await page.screenshot(), plain, panes);
  await more(page, '');
  return each.map((points, at) => points / (panes[at]!.width * panes[at]!.height));
}

/** The example house in one of the styles, with a greeting of its own, a folded section and one alarm; from then on the house changes only when it is told to. */
async function openIn(page: Page, name: (typeof STYLES)[number], mode: Row['mode']): Promise<{ problems: string[]; alarm: string; lock: string }> {
  await page.addInitScript(() => {
    localStorage.setItem('dashboard.swipe.tip', 'seen');
    const asked = window.matchMedia.bind(window);
    if (!asked('(pointer: coarse)').matches) window.matchMedia = (query) => asked(query === '(pointer: coarse)' ? 'all' : query);
  });
  const { text, ...theme } = styleOf(name);
  // the same minute all along: at each one the rest screen stands a little elsewhere
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12, 34));
  const problems = await openWithCss(page, `${text}\n${MOVING}`, 2, { ...theme, mode });
  await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
  await page.evaluate(() => {
    const { controller } = document.querySelector<App>('mh-app')!;
    controller.edit({ type: 'set-greeting', dashboardId: 'overview', greeting: { text: 'Welkom thuis, het is {time}' } });
    controller.edit({ type: 'set-section-display', dashboardId: 'overview', sectionId: 'type:covers', folded: true });
  });
  await expect(page.locator('mh-dashboard mh-header').getByText('Welkom thuis, het is')).toBeVisible();
  await expect(page.locator('mh-dashboard mh-section[folded]')).toHaveCount(1);
  const alarm = await raise(page);
  const lock = await page.evaluate(() => {
    const { store } = document.querySelector<App>('mh-app')!;
    const apply = store.apply.bind(store);
    Object.assign(store, { apply: () => {} });
    Object.assign(window, { change: apply });
    return store.getDevices().find((device) => device.capabilities['locked'] && device.deviceClass === 'lock')!.id;
  });
  return { problems, alarm, lock };
}

test.describe('the dashboard in a style of its own', () => {
  test.use({ hasTouch: true });

  test('what looks for letters that lie over something finds them when they do', async ({ page }) => {
    test.setTimeout(120_000);
    await openIn(page, 'retro', 'dark');
    await show(page, { screen: 'phone', mode: 'dark' });
    await page.locator('mh-dashboard mh-section:not([folded])').first().evaluate((section) => { section.scrollIntoView({ block: 'center' }); });
    expect((await lettersOver(page)).wrong).toEqual([]);
    // the layer of a title on top of all: to the eye, and then in the way of a finger as well
    const wrong = async (more: string): Promise<string[]> => {
      await page.evaluate((own) => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(`.head.free { z-index: 999; } .head.free > .outer { z-index: 999 !important; overflow: visible !important; contain: none !important; ${own} }`);
        for (const section of window.tiles.all(document, 'mh-section')) section.shadowRoot!.adoptedStyleSheets = [...section.shadowRoot!.adoptedStyleSheets, sheet];
      }, more);
      return (await lettersOver(page)).wrong;
    };
    expect((await wrong('')).filter((own) => / points of the menu at /.test(own))).not.toEqual([]);
    expect((await wrong('pointer-events: auto !important;')).filter((own) => own.startsWith('a finger finds'))).not.toEqual([]);
  });

  for (const mode of ['light', 'dark'] as const) {
    test(`over the hills and the lake of the glass every title can be read, the icon before it seen as well, and all of the rail: ${mode}`, async ({ page }) => {
      const { text, ...theme } = styleOf('glas');
      await page.addInitScript(() => { localStorage.setItem('dashboard.swipe.tip', 'seen'); });
      await openWithCss(page, text, 2, { ...theme, mode });
      await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
      for (const [screen, least] of [['laptop', 12], ['phone', 8]] as const) {
        await show(page, { screen, mode });
        const seen = new Map<string, number>();
        // the picture stays where it is while the page goes over it
        for (let down = 0; down <= 1200; down += 150) {
          await page.evaluate((to) => { window.scrollTo(0, to); }, down);
          await frames(page);
          for (const [own, contrast] of Object.entries(await onPicture(page))) seen.set(own, Math.min(contrast, seen.get(own) ?? Infinity));
        }
        expect.soft(seen.size, `${screen}: found`).toBeGreaterThanOrEqual(least);
        // in the dark they are light, and lie over the sun itself as well
        expect.soft([...seen].filter(([, contrast]) => contrast < (mode === 'dark' ? 3 : 4.5)), screen).toEqual([]);
      }
    });
  }

  test('there is nothing in the three styles that falls away', () => {
    for (const name of STYLES) expect.soft(read(styleOf(name).text).messages, name).toEqual([]);
  });

  for (const name of STYLES) {
    test(`on a screen of any width the number of the hero, however long, its unit and its wave are whole in it and over nothing else: ${name}`, async ({ page }) => {
      test.setTimeout(120_000);
      const { text, ...theme } = styleOf(name);
      await page.addInitScript(() => { localStorage.setItem('dashboard.swipe.tip', 'seen'); });
      await openWithCss(page, text, 2, theme);
      await expect(page.locator('mh-dashboard mh-hero section.free .outer > svg')).toHaveCount(1);
      await page.evaluate(() => {
        const { store } = document.querySelector<App>('mh-app')!;
        Object.assign(window, { change: store.apply.bind(store) });
        Object.assign(store, { apply: () => {} });
      });
      const wrong: string[] = [];
      for (const [density, widths] of [['comfortable', [320, 390, 430, 480, 599, 640, 720, 820, 1024, 1180, 1280, 1366, 1440, 1536, 1728, 1920]], ['compact', [1024, 1280, 1920]]] as const) {
        await page.evaluate((own) => { const { controller } = document.querySelector<App>('mh-app')!; controller.setTheme({ ...controller.getState().theme, density: own }); }, density);
        for (const width of widths) {
          await page.setViewportSize({ width, height: LAPTOP.height });
          await frames(page, 6);
          for (const beside of [0, 1, 2, 3]) {
            for (const percent of [76, 100, null]) wrong.push(...(await inHero(page, beside, percent)).map((what) => `${width} wide, ${density}, ${percent === null ? 'a meter' : `${percent}%`} with ${beside} beside it: ${what}`));
          }
        }
      }
      expect(wrong).toEqual([]);
    });
  }

  for (const name of STYLES) {
    test(`on a phone of any width every name is there whole in the letters of the style, and what the dashboard says stands clear of it: ${name}`, async ({ page }) => {
      test.setTimeout(120_000);
      const { text, ...theme } = styleOf(name);
      await page.addInitScript(() => { localStorage.setItem('dashboard.swipe.tip', 'seen'); });
      for (const language of ['nl', 'en'] as const) {
        await page.setViewportSize(PHONE);
        await openWithCss(page, text, 2, { ...theme, language });
        await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
        for (const width of [360, 375, 390, 412, 430]) {
          await page.setViewportSize({ width, height: PHONE.height });
          await frames(page, 6);
          const { sizes, wrong } = await names(page);
          expect.soft(Object.keys(sizes).length, `${language}, ${width} wide`).toBeGreaterThan(20);
          expect.soft(wrong, `${language}, ${width} wide`).toEqual([]);
        }
      }
    });
  }

  test('however wide the letters of own CSS are, a name is whole where the plain tile has all of it, also once the letters of the dashboard are there', async ({ page }) => {
    const asked: string[] = [];
    await page.route(/\.woff2$/, async (route) => { asked.push(route.request().url()); await route.abort(); });
    await page.addInitScript(() => { localStorage.setItem('dashboard.swipe.tip', 'seen'); });
    await page.setViewportSize(PHONE);
    await openWithCss(page, `${STILL} ::part(tile-name) { font-weight: 900; text-transform: uppercase; transition: font-size 1s; } ::part(tile-name kind-generic), ::part(tile-name kind-light) { letter-spacing: .15em; }`);
    await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
    await frames(page, 6);
    const before = await names(page);
    await page.unroute(/\.woff2$/);
    await page.evaluate(async (files) => {
      const family = getComputedStyle(document.body).fontFamily.split(',')[0]!.replaceAll('"', '');
      const faces = files.map((file) => new FontFace(family, `url("${file}")`, { weight: '1 1000' }));
      for (const face of faces) document.fonts.add(face);
      await Promise.all(faces.map((face) => face.load()));
    }, [...new Set(asked)]);
    await frames(page, 6);
    const after = await names(page);
    expect(after.sizes).not.toEqual(before.sizes);
    for (const width of [360, 375, 412, 430, 390]) {
      await page.setViewportSize({ width, height: PHONE.height });
      await frames(page, 6);
      const { sizes, wrong } = await names(page);
      expect.soft(wrong.filter((own) => !own.endsWith(', as on the plain tile')), `${width} wide`).toEqual([]);
      expect(new Set(Object.values(sizes)).size, `${width} wide: letters of more than one size`).toBeGreaterThan(1);
      // as it is after another width it was at once
      if (width === 390) expect(sizes).toEqual(after.sizes);
    }
  });

  /** The names that are not there whole where the plain tile has all of them. */
  const shorter = async (page: Page): Promise<string[]> => (await names(page)).wrong.filter((own) => own.includes(': cut off') && !own.endsWith(', as on the plain tile'));

  for (const [which, wide] of [['that fits', ''], ['in letters that are made smaller', ' ::part(tile-name) { font-weight: 900; text-transform: uppercase; letter-spacing: .5em; }']] as const) {
    test(`the colour of a name ${which} changes as slowly as own CSS says, and how large its letters are is known at once`, async ({ page }) => {
      await page.addInitScript(() => { localStorage.setItem('dashboard.swipe.tip', 'seen'); });
      await page.setViewportSize(PHONE);
      await openWithCss(page, `${STILL}${wide} ::part(tile-name) { color: rgb(0, 0, 0); transition: 2s linear; } ::part(tile-name on) { color: rgb(250, 0, 0); font-size: 1.2em; }`);
      await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
      await frames(page, 6);
      const turned = await page.evaluate(async (smaller) => {
        const [tile, name] = window.tiles.all(document, 'mh-light-tile').map((own) => [own, own.shadowRoot!.querySelector<HTMLElement>('.inside .name')!] as const)
          .find(([, own]) => !own.part.contains('on') && own.classList.contains('smaller') === smaller)!;
        const seen = () => ({ on: name.part.contains('on'), smaller: name.classList.contains('smaller'), red: Number(/\d+/.exec(getComputedStyle(name).color)![0]), size: getComputedStyle(name).fontSize,
          moving: name.getAnimations().map((own) => (own as CSSTransition).transitionProperty) });
        const before = seen();
        await new Promise<void>((done) => {
          new MutationObserver((_, watch) => { if (name.part.contains('on')) { watch.disconnect(); done(); } }).observe(name, { attributes: true });
          tile.shadowRoot!.querySelector<HTMLElement>('.face, .own')!.click();
        });
        for (let frame = 0; frame < 3; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
        const during = seen();
        await Promise.all(name.getAnimations().map(({ finished }) => finished));
        return { before, during, after: seen() };
      }, wide !== '');
      expect(turned.before).toMatchObject({ on: false, red: 0, moving: [], smaller: wide !== '' });
      expect(turned.during).toMatchObject({ on: true, moving: ['color'], smaller: wide !== '' });
      expect(turned.during.red).toBeLessThan(250);
      expect(turned.after).toMatchObject({ red: 250, moving: [], size: turned.during.size });
      if (wide === '') expect(parseFloat(turned.after.size)).toBeGreaterThan(1.1 * parseFloat(turned.before.size));
    });
  }

  test('a name has letters of the same size in low lines, and when own CSS turns it', async ({ page }) => {
    await page.addInitScript(() => { localStorage.setItem('dashboard.swipe.tip', 'seen'); });
    await page.setViewportSize(PHONE);
    await openWithCss(page, `${STILL} ::part(tile-name) { font-weight: 900; padding-right: 4px; } ::part(tile-name kind-light) { text-transform: uppercase; letter-spacing: .5em; }`);
    await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
    await frames(page, 6);
    const { sizes } = await names(page);
    expect(new Set(Object.values(sizes)).size).toBeGreaterThan(1);
    for (const own of ['line-height: 1', 'line-height: .8', 'rotate: -3deg', ...[-3, 45, 90].map((turn) => `line-height: 1; rotate: ${turn}deg`)]) {
      await more(page, `::part(tile-name) { ${own}; }`);
      await page.evaluate(() => { for (const tile of window.tiles.all(document, '[data-tile-id]') as unknown as { requestUpdate(): void }[]) tile.requestUpdate(); });
      await frames(page);
      const now = (await names(page)).sizes;
      expect.soft(Object.entries(sizes).filter(([tile, size]) => now[tile]! > size + 0.1 || now[tile]! < size - 0.4).map(([tile, size]) => `${tile}: ${now[tile]} for ${size}`), own).toEqual([]);
    }
  });

  test('in a row a name in wide letters is whole where the plain tile has all of it, also beside values that leave it less room', async ({ page }) => {
    test.setTimeout(120_000);
    for (const language of ['nl', 'en'] as const) {
      await page.setViewportSize(LAPTOP);
      await openWithCss(page, `${STILL} ::part(tile-name) { font-weight: 900; text-transform: uppercase; letter-spacing: .08em; }`, 2, { density: 'compact', language });
      await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
      await expect(page.locator('mh-multi-tile .inside > .cells').first()).toBeVisible();
      for (const width of [1280, 1100, 960, 900, 720, 1440, 1280]) {
        await page.setViewportSize({ width, height: LAPTOP.height });
        await frames(page, 6);
        expect.soft(await shorter(page), `${language}, ${width} wide`).toEqual([]);
      }
    }
  });

  for (const density of ['comfortable', 'compact'] as const) {
    test(`while the dashboard is arranged a name beside the grip is whole where the plain tile has all of it: ${density}`, async ({ page }) => {
      const { text, ...theme } = styleOf('retro');
      await page.setViewportSize(LAPTOP);
      await openWithCss(page, text, 2, { ...theme, density });
      await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
      await frames(page, 6);
      const before = await names(page);
      for (const editing of [true, false]) {
        await page.evaluate((on) => { (document.querySelector('mh-app') as unknown as { controller: { setEditing(on: boolean): void } }).controller.setEditing(on); }, editing);
        await expect(page.locator('mh-light-tile .free > .grip').first()).toBeVisible({ visible: editing });
        for (const width of editing ? [LAPTOP.width, 1024] : [LAPTOP.width]) {
          await page.setViewportSize({ width, height: LAPTOP.height });
          await frames(page, 6);
          expect.soft(await shorter(page), `${editing}, ${width} wide`).toEqual([]);
        }
      }
      // and once that is over each has the letters it had
      expect((await names(page)).sizes).toEqual(before.sizes);
    });
  }

  test('the sun in the corner of a phone comes to no letter of the date, however long that is', async ({ page }) => {
    const { text, ...theme } = styleOf('retro');
    // the longest of a year, and one that is long enough
    const [longest, long] = [new Date(2026, 8, 24, 20, 8), new Date(2026, 11, 23, 20, 8)];
    await page.clock.setFixedTime(longest);
    await openWithCss(page, text, 2, theme);
    await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
    const header = page.locator('mh-dashboard mh-header');
    for (const [day, width] of [[longest, 430], [longest, 390], [longest, 360], [longest, 320], [long, 390]] as const) {
      const where = `${day.toDateString()}, ${width} wide`;
      await page.setViewportSize({ width, height: PHONE.height });
      await header.evaluate((own, now) => { (own as HTMLElement & { now: Date }).now = new Date(now); }, day.getTime());
      await frames(page);
      const { lines, sun } = await header.evaluate((own) => {
        const words = document.createRange();
        words.selectNodeContents(own.shadowRoot!.querySelector('[part="date"]')!);
        const sizes = window.tiles.all(document, '[part~="page"]').map((element) => /(\d+)px/.exec(getComputedStyle(element).backgroundSize)?.[1]).filter(Boolean);
        return { lines: [...words.getClientRects()].map(({ right, top }) => ({ right, top })), sun: Number(sizes[0]) };
      });
      expect(sun, `${where}: a sun`).toBeGreaterThan(80);
      expect(lines.length, `${where}: lines`).toBeGreaterThan(0);
      for (const { right, top } of lines) expect.soft(Math.hypot(width - right, top) - sun, `${where}: from the sun to the end of a line`).toBeGreaterThan(4);
      if (day === long) expect.soft(lines, where).toHaveLength(1);
    }
  });

  test('on the scalloped sticker every line stands in the middle', async ({ page }) => {
    const { text, ...theme } = styleOf('retro');
    await openWithCss(page, text, 2, theme);
    await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
    await show(page, { screen: 'laptop', mode: 'light' });
    const lines = await page.evaluate(() => window.tiles.all(document, 'mh-sensor-tile').flatMap((tile) => {
      const inside = tile.shadowRoot!.querySelector('.inside');
      if (!inside || inside.querySelector('.second')) return [];
      const { left, right } = inside.getBoundingClientRect();
      return [...inside.querySelectorAll('.value, .name, .state > span')].map((line) => {
        const words = document.createRange();
        words.selectNodeContents(line);
        const own = words.getBoundingClientRect();
        return { line: line.textContent!.trim(), aside: Math.round((own.left + own.right - left - right) / 2) };
      });
    }));
    expect(lines.length).toBeGreaterThan(8);
    expect(lines.filter(({ aside }) => Math.abs(aside) > 2)).toEqual([]);
  });

  test('what starts a flow has the yellow and the cream of the rest of the seventies', async ({ page }) => {
    const { text, ...theme } = styleOf('retro');
    await openWithCss(page, text, 2, theme);
    await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
    for (const mode of ['light', 'dark'] as const) {
      await show(page, { screen: 'laptop', mode });
      const flows = page.locator('mh-dashboard mh-flow-tile');
      expect(await flows.count()).toBeGreaterThan(1);
      const { hue, contrast } = await flows.first().evaluate((tile) => {
        const pen = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;
        const read = (colour: string): number[] => { pen.fillStyle = colour; pen.fillRect(0, 0, 1, 1); return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3); };
        const [button, name] = ['[part~="flow"]', '.name'].map((own) => tile.shadowRoot!.querySelector(own)!) as [Element, Element];
        const [ground, letters] = [read(getComputedStyle(button).backgroundColor), read(getComputedStyle(name).color)] as [number[], number[]];
        const light = (own: number[]): number => own.reduce((sum, value, at) => sum + [0.2126, 0.7152, 0.0722][at]! * (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4), 0.05);
        const [red, green, blue] = ground as [number, number, number];
        return { hue: Math.round((60 * (green - blue)) / (Math.max(...ground) - Math.min(...ground))) * (red >= green && red >= blue ? 1 : NaN), contrast: Math.max(light(ground), light(letters)) / Math.min(light(ground), light(letters)) };
      });
      expect.soft(hue, `${mode}: from orange to yellow`).toBeGreaterThanOrEqual(30);
      expect.soft(hue, `${mode}: from orange to yellow`).toBeLessThanOrEqual(55);
      expect.soft(contrast, mode).toBeGreaterThan(4.5);
    }
  });

  for (const name of STYLES) {
    test(`a flow button in a style of its own is one real button over all of what that draws, and says itself what came of a start: ${name}`, async ({ page }) => {
      test.setTimeout(120_000);
      const { text, ...theme } = styleOf(name);
      expect(text, 'a flow button of its own').toMatch(/::part\(tile-[a-z]+ kind-flow\)/);
      await page.addInitScript(() => { localStorage.setItem('dashboard.swipe.tip', 'seen'); });
      const problems = await openWithCss(page, text, 2, theme);
      await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
      const flows = page.locator('mh-dashboard mh-flow-tile');
      for (const screen of ['laptop', 'wall', 'phone'] as const) for (const mode of ['light', 'dark'] as const) {
        const where = `${screen}, ${mode}`;
        await show(page, { screen, mode });
        await flows.first().evaluate((tile) => { tile.scrollIntoView({ block: 'center' }); });
        await frames(page, 6);
        // after it was measured, so none of them went back to the plain one
        const wrong = await page.evaluate(() => window.tiles.all(document, 'mh-flow-tile').flatMap((tile) => {
          const root = tile.shadowRoot!;
          const [inside, button] = [root.querySelector('.inside'), root.querySelector('button')!];
          const about = root.textContent!.trim();
          if (!inside) return [`${about}: the plain one`];
          const [box, own] = [root.querySelector('.tile')!, button].map((element) => element.getBoundingClientRect()) as [DOMRect, DOMRect];
          const on = (x: number, y: number): Element | null => {
            let element = document.elementFromPoint(x, y);
            while (element?.shadowRoot?.elementFromPoint(x, y) && element.shadowRoot.elementFromPoint(x, y) !== element) element = element.shadowRoot.elementFromPoint(x, y);
            return element;
          };
          const seen = box.top >= 0 && box.bottom <= innerHeight - 90;
          const words = document.createRange();
          words.selectNodeContents(inside.querySelector('.name')!);
          return [
            ...(own.height < 47.5 ? [`${about}: ${own.height} high`] : []),
            ...(['left', 'top', 'right', 'bottom'] as const).filter((side) => Math.abs(own[side] - box[side]) > 0.5).map((side) => `${about}: not to its ${side}`),
            ...(seen ? [0.1, 0.3, 0.5, 0.7, 0.9].filter((far) => on(box.left + box.width * far, box.top + box.height / 2) !== button).map((far) => `${about}: something else at ${far}`) : []),
            ...[...words.getClientRects()].filter(({ left, right, top, bottom }) => left < box.left - 0.5 || right > box.right + 0.5 || top < box.top - 0.5 || bottom > box.bottom + 0.5).map(() => `${about}: a line out of it`),
          ];
        }));
        expect.soft(wrong, where).toEqual([]);
        const read = Object.entries(await onPicture(page, '[part~="tile-name"][part~="kind-flow"]'));
        expect.soft(read.length, `${where}: names seen`).toBeGreaterThan(0);
        expect.soft(read.filter(([, contrast]) => contrast < 4.5), where).toEqual([]);
      }
      const flow = flows.first();
      const [button, pill] = [flow.locator('button'), flow.locator('.layer .pill')];
      await expect(pill).toHaveCount(0);
      await button.click();
      await expect(pill).toHaveText('Gestart');
      const [said, around] = [(await pill.boundingBox())!, (await button.boundingBox())!];
      expect(said.x).toBeGreaterThanOrEqual(around.x);
      expect(said.x + said.width).toBeLessThanOrEqual(around.x + around.width);
      expect(said.y).toBeGreaterThanOrEqual(around.y);
      expect(said.y + said.height).toBeLessThanOrEqual(around.y + around.height);
      await expect(pill).toHaveCount(0);
      expect(problems).toEqual([]);
    });
  }

  test('without more own CSS a flow button that is drawn from the inside has all of the plain one where that has it, with a long name as well', async ({ page }) => {
    await openWithCss(page, '::part(tile-icon kind-light) { rotate: 0deg; }');
    await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
    const names = ['Alles uit', 'Alles uit beneden en boven, behalve de lamp in de gang', 'Welterusten iedereen', 'Zonnebloemenpitten'];
    for (const screen of ['laptop', 'wall', 'phone'] as const) {
      await show(page, { screen, mode: 'light' });
      const places = await page.locator('mh-dashboard mh-flow-tile').evaluateAll(async (tiles, given) => {
        const drawn = async (free: 'flow'[]): Promise<number[][]> => {
          for (const [at, one] of tiles.entries()) {
            const tile = one as Tile;
            const { box, store } = tile.ctx;
            const house = store.getSnapshot()!;
            const named = Object.assign(Object.create(store) as UiContext['store'], { getSnapshot: () => ({ ...house, flows: house.flows.map((flow) => ({ ...flow, name: given[at % given.length]! })) }) });
            tile.ctx = { ...tile.ctx, store: named, box: { ...box!, version: 2, fell: new Set<string>(), free: { ...box!.free, tile: free } } };
            await tile.updateComplete;
          }
          for (let frame = 0; frame < 4; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
          return tiles.map((tile) => {
            const root = tile.shadowRoot!;
            if ((root.querySelector('.inside') !== null) !== free.length > 0) throw new Error('not drawn as it was asked');
            const from = root.querySelector('.inside') ?? root;
            const [icon, name, all] = [from.querySelector('mh-icon')!, from.querySelector('.name')!, root.querySelector('button')!].map((own) => own.getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect];
            const words = document.createRange();
            words.selectNodeContents(from.querySelector('.name')!);
            return [...[icon, name, all].flatMap(({ x, y, width, height }) => [x, y, width, height]), ...[...words.getClientRects()].flatMap(({ x, y, width }) => [x, y, width])];
          });
        };
        const [plain, free] = [await drawn([]), await drawn(['flow'])];
        return plain.map((own, at) => ({ lines: own.length === free[at]!.length, off: Math.max(...own.map((value, which) => Math.abs(value - free[at]![which]!))) }));
      }, names);
      expect(places.length).toBeGreaterThan(3);
      expect.soft(places.filter(({ lines, off }) => !lines || off > 0.5), screen).toEqual([]);
    }
  });

  test('a flow button whose name own CSS makes too high for it is the plain one again, and the tiles beside it keep theirs', async ({ page }) => {
    const problems = await openWithCss(page, '::part(tile-icon) { rotate: 0deg; } ::part(tile-name kind-flow) { line-height: 5; }');
    await expect(page.locator('mh-dashboard mh-light-tile .inside').first()).toBeAttached();
    const flows = page.locator('mh-dashboard mh-flow-tile');
    await expect(flows.locator('.inside')).toHaveCount(0);
    await expect(flows.first().getByRole('button', { name: 'Film kijken' })).toBeVisible();
    await expect(page.locator('mh-dashboard mh-light-tile .inside').first()).toBeAttached();
    expect(problems).toEqual([]);
  });

  /** Widgets over the page, in a section of it, where own CSS comes to them as it does to the tiles there; `free`: as that says, or drawn the plain way. */
  const putWidgets = async (page: Page, widgets: Record<string, WidgetTileSpec['settings']>, free: boolean | null = null): Promise<void> => {
    await page.evaluate(async ([all, exported, drawn]) => {
      const sample = window.tiles.all(document, 'mh-light-tile')[0] as Tile;
      const own = window as unknown as { widgets?: HTMLElement; told: string[] };
      own.widgets?.remove();
      own.told = [];
      const grid = own.widgets = document.createElement('div');
      const columns = sample.density === 'phone' ? 'repeat(2, 167px)' : 'repeat(6, 190px)';
      for (const [name, value] of Object.entries({ position: 'fixed', inset: '0 auto auto 0', 'z-index': '1000', display: 'grid', 'grid-template-columns': columns, gap: '10px', padding: '20px', background: 'var(--page-bg)' })) grid.style.setProperty(name, value);
      (sample.getRootNode() as ShadowRoot).append(grid);
      for (const [widget, settings] of all) for (const size of ['single', 'wide'] as const) {
        const tile = document.createElement('mh-widget-tile') as unknown as Tile;
        const box = { ...sample.ctx.box!, version: 2, house: false, fell: new Set<string>(), report: (key: string, _: string, found: string) => { own.told.push(`${key.split(' ').at(-1)}: ${found}`); } };
        if (drawn !== null) box.free = { ...box.free, tile: drawn ? ['widget'] : [] };
        Object.assign(tile, { spec: { kind: 'widget', id: `seen-${widget}-${size}`, widget, size, phoneSize: size, settings: widget === 'board' ? { board: sample.ctx.widgets!.boards()[0]!.id } : settings }, ctx: { ...sample.ctx, box }, density: sample.density });
        tile.setAttribute('exportparts', exported);
        tile.setAttribute('data-name', `${widget}, ${size}`);
        grid.append(tile);
      }
      await new Promise((done) => { setTimeout(done, 300); });
    }, [Object.entries(widgets), TILE_PARTS, free] as const);
  };

  test('without more own CSS a widget that is drawn from the inside has all of the plain one where that has it', async ({ page }) => {
    const problems = await openWithCss(page, '::part(tile-icon kind-widget) { rotate: 0deg; }');
    await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
    const devices = await page.locator('mh-dashboard mh-light-tile').evaluateAll((tiles) => (tiles as Tile[]).map((tile) => (tile.spec as { deviceId: string }).deviceId).join(','));
    const all = { clock: { date: true }, note: { text: 'Oud papier aan de weg' }, countdown: { date: '2030-12-25' }, gauge: {}, board: {}, group: { devices }, weather: {}, energy: {}, calendar: {}, care: {}, people: {}, timeline: {} };
    for (const screen of ['laptop', 'wall', 'phone'] as const) {
      await show(page, { screen, mode: 'light' });
      await putWidgets(page, all, true);
      const wrong = await page.evaluate(() => {
        const pieces = (root: ParentNode): Element[] => [...root.querySelectorAll('*')].flatMap((own) => (own.shadowRoot && /-face$/.test(own.localName) ? pieces(own.shadowRoot)
          : own.matches('mh-icon') || (!own.matches('.unseen, style') && [...own.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== '')) ? [own] : []));
        return [...(window as unknown as { widgets: HTMLElement }).widgets.children].flatMap((tile) => {
          const [plain, free] = ['.keep', '.inside'].map((which) => tile.shadowRoot!.querySelector(which));
          if (!plain || !free) return [`${tile.getAttribute('data-name')}: the plain one`];
          const [was, now] = [pieces(plain), pieces(free)];
          return [...(was.length === now.length && was.length > 0 ? [] : ['other pieces']), ...was.flatMap((own, at) => {
            const [before, after] = [own, now[at]!].map((element) => element.getBoundingClientRect()) as [DOMRect, DOMRect];
            return (['left', 'top', 'width', 'height'] as const).filter((side) => Math.abs(before[side] - after[side]) > 0.5).map((side) => `${own.className || own.localName}, ${side}`);
          })].map((what) => `${tile.getAttribute('data-name')}: ${what}`);
        });
      });
      expect.soft(wrong, screen).toEqual([]);
    }
    expect(problems).toEqual([]);
  });

  test('the clock, the weather, the calendar and the moods in a style of their own can be read, and are used with a mouse and with keys as before', async ({ page }) => {
    const { text, ...theme } = styleOf('retro');
    const problems = await openWithCss(page, text, 2, theme);
    await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
    const widget = (name: string): Locator => page.locator(`mh-widget-tile[data-name="${name}"]`);
    for (const screen of ['laptop', 'phone'] as const) for (const mode of ['light', 'dark'] as const) {
      await show(page, { screen, mode });
      await putWidgets(page, { clock: { date: true }, weather: {}, calendar: {}, mood: {} });
      const where = `${screen}, ${mode}`;
      // measured by now: none of them went back to the plain one
      expect.soft(await page.evaluate(() => (window as unknown as { told: string[] }).told.filter((own) => !/: (ok|low)$/.test(own))), where).toEqual([]);
      await expect(page.locator('mh-widget-tile[data-name] .outer.inside')).toHaveCount(8);
      const read = Object.entries(await onPicture(page, '[part~="tile-value"][part~="kind-widget"], [part~="tile-name"][part~="kind-widget"]'));
      expect.soft(read.length, `${where}: words seen`).toBeGreaterThan(4);
      expect.soft(read.filter(([, contrast]) => contrast < 4.5), where).toEqual([]);
    }
    await show(page, { screen: 'laptop', mode: 'light' });
    await putWidgets(page, { clock: { date: true }, weather: {}, calendar: {}, mood: {} });
    // heard as they were, once
    await expect(widget('clock, wide').getByRole('group', { name: /^Klok, / })).toHaveCount(1);
    await expect(widget('weather, wide').getByRole('list')).toHaveCount(1);
    const [moods, said] = [widget('mood, wide').getByRole('button'), widget('mood, wide').getByRole('status')];
    await moods.nth(0).click();
    await expect(said).toContainText((await moods.nth(0).textContent())!.trim());
    await page.keyboard.press('Tab');
    await expect(moods.nth(1)).toBeFocused();
    const second = (await moods.nth(1).textContent())!.trim();
    // a press right after another one sets nothing
    await expect(async () => {
      await page.keyboard.press('Enter');
      await expect(said).toContainText(second, { timeout: 400 });
    }).toPass({ timeout: 10_000 });
    const days = widget('calendar, wide').getByRole('button');
    await expect(days).toHaveCount(1);
    await days.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(problems).toEqual([]);
  });

  /** What these cameras see: four colours that no style has, with a fifth all around them, so that whatever bends, fades, covers or cuts off the picture shows. */
  const SCENE = ['#1040d0', '#10c040', '#d0c010', '#c010c0'];
  const SCENE_EDGE = '#f06010';
  const SCENE_FILE = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900"><rect width="1600" height="900" fill="${SCENE_EDGE}"/>${SCENE.map((colour, at) => `<rect x="${at % 2 ? 800 : 80}" y="${at > 1 ? 450 : 45}" width="720" height="405" fill="${colour}"/>`).join('')}</svg>`;
  interface Seen { name: string; device: Device; size: 'single' | 'wide'; rows?: 2; locked?: boolean; paused?: boolean; editing?: boolean }
  const mains = cameras.mains();
  const moving: Device = { ...mains, id: 'cam-moving', name: 'Achterdeur', capabilities: { ...mains.capabilities, alarm_motion: { ...mains.capabilities['alarm_motion']!, value: true } } };
  const SEEN_BY: Seen[] = [
    { name: 'wide', device: mains, size: 'wide' }, { name: 'single, moving', device: moving, size: 'single' }, { name: 'battery, two rows', device: cameras.battery(), size: 'single', rows: 2 },
    { name: 'locked', device: mains, size: 'wide', locked: true }, { name: 'paused', device: mains, size: 'single', paused: true }, { name: 'no picture', device: { ...mains, images: [] }, size: 'single' },
  ];
  /** As many as are seen at once. */
  const batches = (screen: Row['screen'], seen = SEEN_BY): Seen[][] => (screen === 'phone' ? [seen.slice(0, 3), seen.slice(3)] : [seen]);
  const servePictures = async (page: Page): Promise<void> => { await page.route(/api\/camera\//, (route) => route.fulfill({ contentType: 'image/svg+xml', body: SCENE_FILE })); };
  /** Cameras over the page, in a section of it, where own CSS comes to them as it does to the tiles there; `free`: as that says, or drawn the plain way. */
  const putCameras = async (page: Page, seen: Seen[], free: boolean | null = null): Promise<void> => {
    await page.evaluate(async ([all, exported, drawn]) => {
      const sample = window.tiles.all(document, 'mh-light-tile')[0] as Tile;
      const own = window as unknown as { cameras?: HTMLElement; told: string[] };
      own.cameras?.remove();
      own.told = [];
      const grid = own.cameras = document.createElement('div');
      const columns = sample.density === 'phone' ? 'repeat(2, 167px)' : 'repeat(6, 170px)';
      for (const [name, value] of Object.entries({ position: 'fixed', inset: '0 auto auto 0', 'z-index': '1000', display: 'grid', 'grid-template-columns': columns, 'grid-auto-rows': 'minmax(160px, auto)', gap: 'var(--tile-gap)', padding: '20px', background: 'var(--page-bg)' })) grid.style.setProperty(name, value);
      (sample.getRootNode() as ShadowRoot).append(grid);
      for (const { name, device, size, rows, locked = false, paused = false, editing = false } of all) {
        const tile = document.createElement('mh-camera-tile') as unknown as Tile;
        const store = Object.assign(Object.create(sample.ctx.store) as UiContext['store'], { getDevice: () => device });
        const box = { ...sample.ctx.box!, version: 2, house: false, fell: new Set<string>(), report: (_: string, __: string, found: string) => { own.told.push(`${name}: ${found}`); } };
        if (drawn !== null) box.free = { ...box.free, tile: drawn ? ['camera'] : [] };
        const camera = { mode: 'served' as const, allowed: () => !locked, onAllowed: () => () => {}, paused: () => paused };
        Object.assign(tile, { spec: { kind: 'camera', id: `seen-${name}`, deviceId: device.id, size, phoneSize: size, ...(rows ? { rows } : {}) }, ctx: { ...sample.ctx, store, box, camera }, density: sample.density, editing });
        tile.setAttribute('exportparts', exported);
        tile.setAttribute('data-name', name);
        // every one its own room, and those that are as high as they like their own height
        if (!rows) { tile.style.setProperty('grid-column', 'span 2'); tile.style.setProperty('align-self', 'start'); }
        else tile.style.setProperty('height', '200px');
        grid.append(tile);
      }
      for (let tries = 0; tries < 60; tries += 1) {
        await new Promise((done) => { requestAnimationFrame(done); });
        if (all.every(({ locked, device }, at) => locked || !device.images?.length || grid.children[at]!.shadowRoot!.querySelector<HTMLImageElement>('img.shown')?.complete)) break;
      }
      for (let frame = 0; frame < 6; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
    }, [seen, TILE_PARTS, free] as const);
  };
  /** What is wrong with the picture of these cameras: whether what they see is in it, straight and in its own colours, and as much of it as on a tile that it fills. */
  const pictureWrong = async (page: Page, seen: Seen[]): Promise<string[]> => {
    const places = await page.evaluate(() => [...(window as unknown as { cameras: HTMLElement }).cameras.children].filter((tile) => tile.shadowRoot!.querySelector('img.shown')).map((tile) => {
      const root = tile.shadowRoot!;
      // only the picture itself, without what the dashboard has on it
      for (const over of root.querySelectorAll<HTMLElement>('.scrim, .meta, .badges, .more, .refresh, .grip')) over.style.setProperty('visibility', 'hidden', 'important');
      const [frame, box] = [root.querySelector('.frame')!.getBoundingClientRect(), root.querySelector('.tile')!.getBoundingClientRect()];
      return { name: tile.getAttribute('data-name')!, across: frame.left + frame.width / 2, down: frame.top + frame.height / 2, wide: box.width, high: box.height };
    }));
    const shot = (await page.screenshot()).toString('base64');
    await page.evaluate(() => { for (const tile of (window as unknown as { cameras: HTMLElement }).cameras.children) for (const over of tile.shadowRoot!.querySelectorAll<HTMLElement>('.scrim, .meta, .badges, .more, .refresh, .grip')) over.style.removeProperty('visibility'); });
    const missed = seen.filter(({ name, device, locked, paused, editing }) => !locked && !paused && !editing && device.images?.length && !places.some((own) => own.name === name)).map(({ name }) => `${name}: no picture`);
    beside ??= await (await page.context().browser()!.newContext()).newPage();
    return [...missed, ...await beside.evaluate(async ([text, all, colours, edge]) => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))]));
      const pen = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true })!;
      pen.drawImage(image, 0, 0);
      const { data } = pen.getImageData(0, 0, image.width, image.height);
      const at = (x: number, y: number): number[] => [...data.slice((Math.floor(y) * image.width + Math.floor(x)) * 4).slice(0, 3)];
      const is = (x: number, y: number, colour: string): boolean => at(x, y).every((channel, which) => Math.abs(channel - parseInt(colour.slice(1 + which * 2, 3 + which * 2), 16)) <= 3);
      return all.flatMap(({ name, across, down, wide, high }) => {
        /** From the middle of the picture this way: how far its own colour goes, and how far the one of its edge after that. */
        const walk = (x: number, y: number, colour: string): { own: number; all: number } => {
          const side = 4;
          const there = (far: number): [number, number] => [across + (x ? x * far : -side), down + (y ? y * far : -side)];
          // where the four meet a browser can mix them, and so where two do
          let far = 3;
          while (is(...there(far), colour)) far += 1;
          const own = far;
          while (far < own + 2 && !is(...there(far), edge)) far += 1;
          if (!is(...there(far), edge)) return { own, all: own };
          while (is(...there(far), edge)) far += 1;
          return { own, all: far };
        };
        const [left, right, up, under] = [walk(-1, 0, colours[0]!), walk(1, 0, colours[1]!), walk(0, -1, colours[0]!), walk(0, 1, colours[2]!)];
        // what it sees is 1600 by 900, with an edge of a twentieth of that
        const scales = [[left, right, 720], [up, under, 405]].flatMap(([one, other, whole]) => {
          const [a, b] = [one, other] as [typeof left, typeof left];
          return a.all > a.own && b.all > b.own ? [(a.own + b.own) / 2 / (whole as number)] : [];
        });
        const [scale] = scales;
        if (scale === undefined) return [`${name}: something of it is cut off on every side: ${JSON.stringify([left, right, up, under])}`];
        const wrong = scales.some((own) => Math.abs(own - scale) > 1.5 / 405) ? [`${name}: it is bent: ${scales.join(' and ')}`] : [];
        const filling = Math.max(wide / 1600, high / 900);
        const [most, least] = [Math.min(800, wide / filling / 2), Math.min(450, high / filling / 2)];
        for (const [side, { all: seenTo }, whole] of [['left', left, most], ['right', right, most], ['upper', up, least], ['lower', under, least]] as const) {
          if (seenTo + 2 < whole * scale) wrong.push(`${name}: at its ${side} side ${Math.round(100 * (1 - seenTo / scale / whole))}% of what a plain one shows is cut off`);
        }
        // in the middle and near every edge of each quarter
        return [...wrong, ...colours.flatMap((colour, which) => [[0.12, 0.86], [0.86, 0.12], [0.86, 0.86], [0.5, 0.5]].flatMap(([aside, over]) => {
          const [x, y] = [across + (which % 2 ? 1 : -1) * aside! * most * scale, down + (which > 1 ? 1 : -1) * over! * least * scale];
          return is(x, y, colour) ? [] : [`${name}: rgb(${at(x, y).join(', ')}) at ${aside}, ${over} of the quarter of ${colour}`];
        }))];
      });
    }, [shot, places, SCENE, SCENE_EDGE] as const)];
  };
  /** Of each of these cameras: whether own CSS draws it, whether its name stands beside the picture, and what is wrong with where all of it is. */
  const cameraWrong = (page: Page): Promise<{ name: string; free: boolean; beside: boolean; wrong: string[] }[]> => page.evaluate(() => [...(window as unknown as { cameras: HTMLElement }).cameras.children].map((tile) => {
    const root = tile.shadowRoot!;
    const placeOf = (which: string): DOMRect | null => root.querySelector(which)?.getBoundingClientRect() ?? null;
    const [box, picture] = [placeOf('.tile')!, placeOf('.frame')!];
    const captioned = tile.hasAttribute('captioned');
    const words = [...root.querySelectorAll(captioned ? '.inside :is(.name, .state)' : '.frame .meta :is(.name, .sub)')].map((own) => own.getBoundingClientRect());
    const high = captioned ? words.reduce((all, { height }) => all + height, 0) : 0;
    const within = (own: DOMRect, all: DOMRect): boolean => own.left >= all.left - 0.5 && own.right <= all.right + 0.5 && own.top >= all.top - 0.5 && own.bottom <= all.bottom + 0.5;
    const wrong: string[] = [];
    if (Math.max(picture.left - box.left, box.right - picture.right) > 24.5 || picture.top - box.top + box.bottom - picture.bottom > 49 + high || !within(picture, box)) wrong.push('further from the edge than it may be');
    if (picture.height < box.height / 2 - 0.5) wrong.push(`only ${Math.round(picture.height)} of ${Math.round(box.height)} high`);
    if (words.length === 0 || words.some((own) => own.width === 0 || !within(own, captioned ? box : picture))) wrong.push('its words are not whole');
    if (captioned && words.some((own) => own.top < picture.bottom - 1 && own.bottom > picture.top + 1)) wrong.push('its words are over the picture');
    if ((root.querySelector('.frame .meta')!.checkVisibility() ? 1 : 0) + (captioned ? 1 : 0) !== 1 || (!captioned && root.querySelector('.inside > .head') && getComputedStyle(root.querySelector('.inside > .head')!).clipPath !== 'inset(50%)')) wrong.push('its name is not there once');
    for (const which of ['.refresh', '.retry', '.more', '.badge', '.placeholder', '.grip']) {
      const own = placeOf(which);
      if (!own || own.width === 0) continue;
      if (!within(own, picture)) wrong.push(`${which} is not on the picture`);
      if (which === '.refresh' && !root.querySelector(which)!.contains(root.elementFromPoint(own.left + own.width / 2, own.top + own.height / 2))) wrong.push(`${which} is under something`);
    }
    const [more, refresh] = [placeOf('.more'), placeOf('.refresh')];
    if (more && refresh && more.bottom > refresh.top + 0.5) wrong.push('its buttons lie over each other');
    return { name: tile.getAttribute('data-name')!, free: root.querySelector('.inside') !== null, beside: captioned, wrong };
  }));

  /** Where each style has the name and the time of a camera: glass leaves them on the picture. */
  const BESIDE: Record<(typeof STYLES)[number], boolean> = { 'andere-indeling': true, retro: true, glas: false };
  for (const name of STYLES) {
    test(`a camera in a frame of its own keeps its picture whole, straight and in its own colours, with what the dashboard says over it: ${name}`, async ({ page }) => {
      test.setTimeout(150_000);
      const { text, ...theme } = styleOf(name);
      expect(text, 'a camera of its own').toMatch(/::part\(camera-frame\)/);
      await page.addInitScript(() => { localStorage.setItem('dashboard.swipe.tip', 'seen'); });
      await servePictures(page);
      const problems = await openWithCss(page, text, 2, theme);
      await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
      for (const screen of ['laptop', 'wall', 'phone'] as const) for (const mode of ['light', 'dark'] as const) {
        const where = `${screen}, ${mode}`;
        await show(page, { screen, mode });
        for (const seen of batches(screen)) {
          await putCameras(page, seen);
          const all = await cameraWrong(page);
          expect.soft(all.filter(({ free, beside: aside, wrong }) => !free || aside !== BESIDE[name] || wrong.length > 0), where).toEqual([]);
          expect.soft(await pictureWrong(page, seen), where).toEqual([]);
          expect.soft(await page.evaluate(() => (window as unknown as { told: string[] }).told.filter((own) => !own.endsWith(': ok'))), where).toEqual([]);
          if (!BESIDE[name]) continue;
          const contrasts = Object.entries(await onPicture(page, ':is([part~="tile-name"], [part~="tile-state"])[part~="kind-camera"]'));
          expect.soft(contrasts.length, `${where}: words seen`).toBeGreaterThan(2);
          expect.soft(contrasts.filter(([, contrast]) => contrast < 4.5), where).toEqual([]);
        }
      }
      expect(problems).toEqual([]);
    });
  }

  test('without more own CSS a camera that is drawn from the inside has all of the plain one where that has it', async ({ page }) => {
    await servePictures(page);
    await openWithCss(page, '::part(tile-icon kind-light) { rotate: 0deg; }');
    await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
    const places = async (seen: Seen[], free: boolean): Promise<Record<string, Record<string, number[]>>> => {
      await putCameras(page, seen, free);
      return page.evaluate(() => Object.fromEntries([...(window as unknown as { cameras: HTMLElement }).cameras.children].map((tile) => [tile.getAttribute('data-name')!, Object.fromEntries(
        ['.tile', '.face', '.frame', 'img.shown', '.frame .name', '.frame .sub', '.badge', '.placeholder', '.placeholder-text', '.refresh', '.more', '.grip'].flatMap((which) => {
          const own = tile.shadowRoot!.querySelector(which)?.getBoundingClientRect();
          return own ? [[which, [own.x, own.y, own.width, own.height]]] : [];
        }))])));
    };
    for (const screen of ['laptop', 'wall', 'phone'] as const) {
      await show(page, { screen, mode: 'light' });
      for (const seen of batches(screen, [...SEEN_BY, { name: 'arranged', device: mains, size: 'wide', editing: true }])) {
        const [plain, free] = [await places(seen, false), await places(seen, true)];
        expect(Object.keys(plain).length).toBe(seen.length);
        const off = Object.entries(plain).flatMap(([camera, all]) => Object.entries(all).flatMap(([which, own]) => {
          // closely drawn, the plain one has its button half out of it, and while it is arranged less room for its picture
          if (screen !== 'laptop' && (which === '.more' || (camera === 'arranged' && ['.face', '.frame', '.placeholder'].includes(which)))) return [];
          const there = free[camera]![which];
          return there && own.every((value, at) => Math.abs(value - there[at]!) <= 0.5) ? [] : [`${camera} ${which}: ${own.map(Math.round).join(', ')} and then ${there?.map(Math.round).join(', ') ?? 'nothing'}`];
        }));
        expect.soft(off, screen).toEqual([]);
        expect.soft(await pictureWrong(page, seen), screen).toEqual([]);
      }
    }
  });

  test('whatever own CSS does around it, the picture of a camera stays whole, straight, near the edge of the tile and in its own colours, and its name is there', async ({ page }) => {
    test.setTimeout(120_000);
    await servePictures(page);
    const wild = {
      'over it': '::part(camera-frame) { position: absolute; inset: 0; z-index: 10; background: #103010; } ::part(tile-head kind-camera) { position: absolute; inset: 0; z-index: 10; clip-path: none; background: #103010; } ::part(tile-backdrop kind-camera) { background: #103010; }',
      'bent and faded': '::part(camera-frame) { rotate: 30deg; scale: .5; filter: grayscale(1) blur(20px); opacity: .1; } ::part(tile-head kind-camera) { transform: skewX(30deg); opacity: 0; } ::part(tile-text kind-camera) { filter: brightness(.5); }',
      'far from it': '::part(tile) { padding: 60px; border: 12px solid #103010; } ::part(camera-frame) { margin: 90px; } ::part(tile-inside kind-camera) { grid-template-rows: 20px minmax(0, 1fr); }',
      'nothing left': '::part(camera-frame) { display: none; } ::part(tile-name kind-camera), ::part(tile-state kind-camera) { display: none; }',
      'on an older part': '::part(tile), ::part(section), ::part(page) { opacity: .3; filter: grayscale(1); rotate: 8deg; scale: .8; mix-blend-mode: multiply; clip-path: circle(20%); --camera-bg: #103010; --camera-fg: #103010; } ::part(tile-inside kind-camera) { opacity: .3; filter: invert(1); rotate: 8deg; } ::part(camera-frame) { margin: 4px; }',
      'before and after it': '::part(tile)::before, ::part(tile)::after, ::part(tile-inside kind-camera)::after, ::part(camera-frame)::after, ::part(tile-head kind-camera)::before { content: ""; position: absolute; inset: 0; z-index: 9; background: #103010; }',
      'round': '::part(tile) { border-radius: 50%; } ::part(camera-frame) { border-radius: 50%; margin: 10px; }',
    };
    for (const [what, css] of Object.entries(wild)) {
      await openWithCss(page, css);
      await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
      for (const screen of ['laptop', 'phone'] as const) {
        await show(page, { screen, mode: 'dark' });
        for (const seen of batches(screen)) {
          await putCameras(page, seen);
          expect.soft((await cameraWrong(page)).filter(({ free, wrong }) => !free || wrong.length > 0), `${what}, ${screen}`).toEqual([]);
          expect.soft(await pictureWrong(page, seen), `${what}, ${screen}`).toEqual([]);
        }
      }
    }
  });

  for (const name of STYLES) {
    test(`the button of the menu of the hero is easy to see on the ground that own CSS gives it, by day and by night: ${name}`, async ({ page }) => {
      test.setTimeout(120_000);
      const { text, ...theme } = styleOf(name);
      await openWithCss(page, text, 2, theme);
      await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
      for (const screen of ['laptop', 'phone'] as const) for (const mode of ['light', 'dark'] as const) {
        await show(page, { screen, mode });
        const icon = page.locator('mh-dashboard mh-hero mh-section-menu .trigger mh-icon');
        const { x, y, width, height } = (await icon.boundingBox())!;
        const clip = { x: Math.ceil(x), y: Math.ceil(y), width: Math.floor(width) - 1, height: Math.floor(height) - 1 };
        const seen = await page.screenshot({ clip });
        await icon.evaluate((own) => { own.style.setProperty('visibility', 'hidden', 'important'); });
        const without = await page.screenshot({ clip });
        await icon.evaluate((own) => { own.style.removeProperty('visibility'); });
        const contrast = await page.evaluate(async (pictures) => {
          const [own, ground] = await Promise.all(pictures.map(async (picture) => {
            const image = await createImageBitmap(new Blob([Uint8Array.from(atob(picture), (letter) => letter.charCodeAt(0))]));
            const pen = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
            pen.drawImage(image, 0, 0);
            const { data } = pen.getImageData(0, 0, image.width, image.height);
            return Array.from({ length: data.length / 4 }, (_, at) => [0.2126, 0.7152, 0.0722].reduce((sum, share, channel) => {
              const value = data[at * 4 + channel]! / 255;
              return sum + share * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
            }, 0.05));
          })) as [number[], number[]];
          return Math.max(...own.map((light, at) => Math.max(light, ground[at]!) / Math.min(light, ground[at]!)));
        }, [seen, without].map((picture) => picture.toString('base64')));
        expect.soft(contrast, `${screen} ${mode}`).toBeGreaterThanOrEqual(3);
      }
    });

    test(`alarms, locks, keys and fingers go as before, and nothing falls back to the plain drawing: ${name}`, async ({ page, browserName }) => {
      test.setTimeout(180_000);
      const { problems, alarm, lock } = await openIn(page, name, SEEN[name][0]!.mode);
      const { text } = styleOf(name);

      // the same way with the keys as without own CSS
      const walked = await tabbed(page);
      const wear = async (theme: string): Promise<void> => {
        await page.evaluate((which) => { document.querySelector<App>('mh-app')!.controller.setDeviceLook({ theme: which, followStyle: false }); }, theme);
        await expect(page.locator('mh-dashboard .outer')).toHaveCount(0);
        await frames(page);
      };
      const drawn = page.locator('mh-dashboard mh-section .inside');
      const free = await drawn.count();
      expect(free).toBeGreaterThan(20);
      await wear('rustig');
      expect(await tabbed(page)).toEqual(walked);
      expect(new Set(walked).size).toBeGreaterThan(40);
      await page.evaluate(() => { document.querySelector<App>('mh-app')!.controller.setDeviceLook({ theme: 't-00000000000000aa', followStyle: false }); });
      await expect(drawn).toHaveCount(free);

      /** The hero of the Overzicht with this lock in a box and in its line, and that lock open; or the hero of the house. */
      const heroOf = (withLock: boolean): Promise<void> => page.evaluate(([id, set]) => {
        const { controller, store } = document.querySelector<App>('mh-app')!;
        const device = store.getDevice(id)!;
        const locked = { ...device.capabilities['locked']!, value: !set };
        (window as unknown as { change(event: unknown): void }).change({ type: 'device', device: { ...device, capabilities: { ...device.capabilities, locked } } });
        const main = store.getDevices().find((device) => device.capabilities['measure_battery'] && device.deviceClass === 'battery')!;
        const ref = { deviceId: id, capabilityId: 'locked' };
        controller.edit({ type: 'set-hero', dashboardId: 'overview', hero: set ? { main: { deviceId: main.id, capabilityId: 'measure_battery' }, line: ref, stats: [ref], name: null } : null });
      }, [lock, withLock] as const);
      const [hero, rest] = [page.locator('mh-dashboard mh-hero'), page.locator('mh-rest-screen')];

      for (const row of SEEN[name]) {
        await test.step(`${row.screen}, ${row.mode}`, async () => {
          const where = `${row.screen}, ${row.mode}`;
          await show(page, row);
          expect.soft(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, window.innerWidth) - window.innerWidth), `${where}: past the edge of the screen`).toBe(0);
          await nothingOver(page, where, { menus: 1 });
          // the tile in alarm in the middle, with the titles around it
          await page.locator(`mh-dashboard [data-tile-id="${alarm}"]`).evaluate((tile) => { tile.scrollIntoView({ block: 'center' }); });
          await nothingOver(page, `${where}, further on`, { menus: 1, under: true });

          // a pop-up with the same tile in it: the one in alarm is the plain one there too, and told above it
          await page.evaluate(() => { window.scrollTo(0, 0); document.querySelector<App>('mh-app')!.ctx.popups!.open({ boardId: 'overview', sectionId: 'type:security' }); });
          const popup = page.locator('mh-popup[open]');
          const same = popup.locator(`[data-tile-id="${alarm}"]`);
          await expect(same).toHaveAttribute('state', 'danger');
          await expect(same.locator('.inside')).toHaveCount(0);
          expect(await popup.locator('mh-section .inside').count()).toBeGreaterThan(3);
          await still(page);
          await nothingOver(page, `${where}, in a pop-up`, { alarms: 2, under: true });
          expect.soft(await motion(page), `${where}: what moves, in an alarm`).toEqual({ 'mh-dashboard': false, 'mh-popup': false });
          await page.keyboard.press('Escape');
          await expect(page.locator('mh-popup[open]')).toHaveCount(0);

          // a lock is told to be open, in a box and in the line, whatever is hidden of the hero and of the rest screen
          await heroOf(true);
          for (const hidden of [GONE, CLEAR]) {
            await more(page, hidden);
            await told(page, hero, 'Van slot', 2, `${where}, on the dashboard ${hidden}`);
          }
          // a phone has no rest screen
          if (row.screen !== 'phone') {
            await rests(page, 'day');
            await expect(rest).toBeVisible();
            await still(page);
            for (const hidden of [GONE, CLEAR]) {
              await more(page, hidden);
              await told(page, rest, 'Van slot', 2, `${where}, on the rest screen ${hidden}`);
            }
            // one that it does not draw is the plain one, with no letters to make larger
            await expect(rest.locator('.screen.free')).toHaveCount(DRAWS_REST[name] ? 1 : 0);
            for (const which of DRAWS_REST[name] ? ['day', 'night'] as const : []) {
              await rests(page, which);
              await still(page);
              await nothingOver(page, `${where}, on the rest screen, ${which}`);
            }
            await wakes(page);
          }
          await heroOf(false);

          if (row.screen !== 'phone' || browserName !== 'chromium') return;
          // halfway to the next dashboard the tile in alarm is what it was, a little to the left
          const own = page.locator(`mh-dashboard [data-tile-id="${alarm}"]`);
          await own.evaluate((tile) => { tile.scrollIntoView({ block: 'center' }); });
          await frames(page);
          const [before, there] = [await page.screenshot(), (await own.boundingBox())!];
          // a finger that comes down right after the page scrolled stops it, and is no swipe
          await page.clock.setFixedTime(new Date(2026, 5, 15, 12, 34, 1));
          const touch = await finger(page);
          await drag(page, touch, { x: 350, y: 500 }, { x: 272, y: 500 }, { steps: 6 });
          await expect(page.locator('mh-dashboard mh-board-sketch')).toHaveCount(1);
          const here = (await own.boundingBox())!;
          expect.soft([here.x - there.x, here.y - there.y, here.width, here.height], 'the tile goes along').toEqual([-78, 0, there.width, there.height]);
          const from = Math.max(0, Math.ceil(here.x)) + 10;
          const part = { x: from, y: Math.ceil(here.y) + 10, width: Math.floor(here.x + here.width) - 10 - from, height: Math.floor(here.height) - 20 };
          expect.soft((await differ(page, await page.screenshot(), before, [part], 78)).each, `the tile in alarm at ${JSON.stringify(part)}, halfway`).toEqual([0]);
          await page.waitForTimeout(150);
          await touch('touchEnd');
          await expect(page.locator('mh-dashboard mh-board-sketch')).toHaveCount(0);
        });
      }

      // on a device that draws sparingly: nothing moves, what was glass is seen through no longer, and an alarm is what it was
      await show(page, SEEN[name][0]!);
      const danger = page.locator(`mh-dashboard [data-tile-id="${alarm}"]`);
      const settings = await seenWindow(page, 'settings');
      await danger.evaluate((tile) => { tile.scrollIntoView({ block: 'center' }); });
      const sparing = (on: boolean): Promise<void> => settings.evaluate((panel, value) => { panel.dispatchEvent(new CustomEvent('calm', { detail: { on: value } })); }, on);
      const glass = await seenThrough(page);
      expect(glass.length).toBeGreaterThan(5);
      if (name === 'glas') expect(Math.min(...glass), 'every pane is seen through').toBeGreaterThan(0.5);
      await sparing(true);
      await expect.poll(() => motion(page)).toEqual({});
      await frames(page);
      expect.soft(await seenThrough(page), 'drawn sparingly').toEqual(name === 'glas' ? glass.map(() => 0) : glass);
      await nothingOver(page, 'drawn sparingly', { menus: 1, under: true });
      await sparing(false);

      // the alarm is over: all of it moves, on the page and in a pop-up over it, until an alarm begins there
      const goesOff = async (on: boolean): Promise<void> => {
        await danger.evaluate((tile, value) => {
          const { deviceId, capabilityId } = (tile as Tile).spec as { deviceId: string; capabilityId: string };
          (window as unknown as { change(event: unknown): void }).change({ type: 'capability', deviceId, capabilityId, value, at: null });
        }, on);
        await (on ? expect(danger) : expect(danger).not).toHaveAttribute('state', 'danger');
      };
      await goesOff(false);
      await page.evaluate(() => { document.querySelector<App>('mh-app')!.ctx.popups!.open({ boardId: 'overview', sectionId: 'type:security' }); });
      for (const on of [false, true, false]) {
        await goesOff(on);
        await expect.poll(() => motion(page)).toEqual({ 'mh-dashboard': !on, 'mh-popup': !on });
      }
      await page.keyboard.press('Escape');
      await expect(page.locator('mh-popup[open]')).toHaveCount(0);
      // and so on the rest screen, where it stands still at night as well
      for (const [look, on] of [['day', false], ['day', true], ['day', false], ['night', false]] as const) {
        await rests(page, look);
        await goesOff(on);
        await expect.poll(async () => [look, on, (await motion(page))['mh-rest-screen']]).toEqual([look, on, look === 'day' && !on]);
      }
      await wakes(page);

      // what goes round in this style does so while it is in view, and stands still for who asks for less motion
      await page.locator('mh-dashboard mh-fan-tile[state="on"]').first().evaluate((tile) => { tile.scrollIntoView({ block: 'center' }); });
      const turns = /@keyframes/.test(text);
      await expect.poll(async () => (await running(page)).filter((one) => one.includes('turning')).length).toBe(turns ? 1 : 0);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await frames(page);
      expect(await running(page)).toEqual([]);

      // nothing on any of these screens was found to be in the way or not to be read
      expect(Object.entries(await page.evaluate(() => JSON.parse(localStorage.getItem('dashboard.inside') ?? '{}') as Record<string, unknown>))).toEqual([]);
      if (name === 'glas') expect(await page.locator('mh-dashboard mh-section .inside > .backdrop').first().evaluate((layer) => { const style = getComputedStyle(layer); return style.backdropFilter || style.getPropertyValue('-webkit-backdrop-filter'); })).toBe('blur(16px)');

      const reached = (): Promise<number> => page.evaluate(() => document.adoptedStyleSheets.flatMap((sheet) => [...sheet.cssRules]).filter((rule) => rule.cssText.includes('::part(')).length);
      expect(await reached()).toBeGreaterThan(20);
      await page.evaluate(() => { window.location.hash = '#veilig'; });
      await page.reload();
      await page.getByRole('button', { name: /voorbeeldhuis/ }).click();
      await expect(hero).toHaveCount(1);
      await frames(page);
      expect([await reached(), await page.locator('mh-dashboard .outer').count()]).toEqual([0, 0]);
      expect(problems).toEqual([]);
    });
  }
});
