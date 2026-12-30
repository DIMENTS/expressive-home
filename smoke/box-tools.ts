import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import type { HeroSpec, Section, TileSpec } from '../src/dashboard/types';
import type { Device } from '../src/homey/types';
import type { FreePlaces } from '../src/theme/css/free-places';
import type { ShownDensity } from '../src/theme/types';
import type { UiContext } from '../src/ui/app/context';
import { TILE_PARTS } from '../src/ui/part-names';
import { cap, device as makeDevice } from '../tests/helpers/build';
import { cameras } from '../tests/helpers/cameras';
import { guards } from '../tests/helpers/devices';
import { everyTile, tileOf, type TileKind } from '../tests/helpers/every-tile';

// What the tests of own CSS that draws the inside of a box share: the checker, tiles of every kind on the page of the app, drawn
// the plain way and by own CSS, and the hero, the rest screen and a pop-up with something set on them.

/** The checker itself, read the way the app is built: node alone cannot read all that it leans on. It listens to nothing. */
export let source: ViteDevServer;
export let read: (text: string) => ReturnType<typeof import('../src/theme/css/sanitize').sanitizeCss>;
/** The names of the values that own CSS can set. */
export let sizes: string[];
/** Reads it before the tests of the file that asks for it. */
export function withChecker(): void {
  test.beforeAll(async () => {
    source = await createServer({
      configFile: false, logLevel: 'error', appType: 'custom', cacheDir: join(tmpdir(), 'box-smoke'), optimizeDeps: { noDiscovery: true },
      server: { middlewareMode: true, hmr: false, ws: false, watch: null }, ssr: { noExternal: true },
    });
    const { sanitizeCss, NAMED_ASSETS } = await source.ssrLoadModule('/src/theme/css/sanitize.ts') as typeof import('../src/theme/css/sanitize');
    read = (text) => sanitizeCss(text, { list: 'wide', keyframes: 'k', version: 2, assets: NAMED_ASSETS });
    const { CATALOGUE } = await source.ssrLoadModule('/src/theme/values/catalogue.ts') as typeof import('../src/theme/values/catalogue');
    sizes = CATALOGUE.filter(({ kind }) => kind.kind !== 'fixed').map(({ name }) => name);
  });
  test.afterAll(() => source.close());
}

/** A tile of the app, with what these tests set on it. */
export interface Tile extends HTMLElement { spec: TileSpec; ctx: UiContext; density: ShownDensity; editing: boolean; updateComplete: Promise<unknown> }
interface TilePage {
  /** Puts a tile in a grid of two columns, as the plain tile and as the free one. */
  put(spec: TileSpec, device: Device | null, free: FreePlaces['tile'], editing: boolean): { plain: Tile; free: Tile };
  pairs: Map<string, { plain: Tile; free: Tile }>;
  /** `tall`: every row is higher than what is in it asks for, or as high as is said. */
  clear(tall: boolean | string): void;
  /** What its limits say of a tile that is drawn from now on: it is past every one of them. */
  level: 'warn' | 'alarm';
  /** What they stand in, and the section that is in. */
  grid: HTMLElement;
  section: Element;
  /** Brings the tiles into the section itself, so what own CSS sets on that comes down to them; and draws nothing else of the page. */
  alone(): void;
  own(...css: string[]): void;
  /** Everything drawn in it, also in the shadow trees of its controls. */
  all(root: ParentNode, selector: string): HTMLElement[];
  /** Whether letters on these lines stand over a round corner of the ground they are on, or against it. */
  overCorner(ground: Element, lines: readonly DOMRect[]): boolean;
}
declare global { interface Window { tiles: TilePage } }

export const DENSITIES = ['comfortable', 'compact', 'phone'] as const;
/** Those that can be free; each single and wide. */
const TILES = everyTile().filter(({ kind }) => !['flow', 'camera', 'widget'].includes(kind)).flatMap(({ kind, device, spec }) => [
  ...(kind === 'multi' ? [] : [{ name: `${kind} single`, device, spec }]), { name: `${kind} wide`, device, spec: { ...spec, id: `${spec.id}-wide`, size: 'wide', ...(kind === 'multi' ? {} : { phoneSize: 'wide' }) } as TileSpec },
]);

/** The example house in this density, with room beside its own tiles for those of a test, where own CSS reaches them as it does the others. */
export async function openTiles(page: Page, density: ShownDensity, { mode = 'light', moves = false, language = 'nl' }: { mode?: 'light' | 'dark'; moves?: boolean; language?: 'nl' | 'en' } = {}): Promise<string[]> {
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  page.on('pageerror', (error) => problems.push(error.message));
  await page.setViewportSize(density === 'phone' ? { width: 390, height: 844 } : { width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: moves ? 'no-preference' : 'reduce' });
  await page.addInitScript(([shown, light, spoken]) => {
    // nothing of the page that was open before
    localStorage.clear();
    const config = { version: 3, connection: { homeyId: null, localAddress: null, apiKey: null }, theme: { seed: '#3b6939', mode: light, density: shown }, sectionSeeds: {}, language: spoken, layouts: {}, startBoard: null };
    localStorage.setItem('dashboard.config', JSON.stringify(config));
    localStorage.setItem('dashboard.swipe.tip', 'seen');
  }, [density === 'compact' ? 'compact' : 'comfortable', mode, language] as const);
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeeldhuis|example/ }).click();
  await expect(page.locator('mh-dashboard')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate((exported) => {
    const deep = (root: ParentNode, selector: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('*')].flatMap((element) => [...(element.matches(selector) ? [element] : []), ...(element.shadowRoot ? deep(element.shadowRoot, selector) : [])]);
    const sample = deep(document, 'mh-light-tile')[0] as Tile;
    // over the page, in the same section: own CSS comes to it through the same layers
    const grid = document.createElement('div');
    for (const [name, value] of Object.entries({ position: 'absolute', inset: '0 auto auto 0', 'z-index': '1000', display: 'grid', 'grid-template-columns': 'repeat(4, 170px)', gap: 'var(--tile-gap)', padding: '20px', 'align-items': 'start', background: 'var(--page-bg)' })) grid.style.setProperty(name, value);
    const root = sample.getRootNode() as ShadowRoot;
    root.append(grid);
    const sheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    window.tiles = {
      pairs: new Map(),
      level: 'warn',
      grid,
      section: root.host,
      put(spec, device, free, editing) {
        const store = Object.assign(Object.create(sample.ctx.store) as UiContext['store'], { getDevice: (id: string) => (id === device?.id ? device : undefined) });
        const make = (tiles: FreePlaces['tile']): Tile => {
          const tile = document.createElement(`mh-${spec.kind}-tile`) as Tile;
          const box = { ...sample.ctx.box!, version: 2, cssKey: 'text', house: true, fell: new Set<string>(), free: { ...sample.ctx.box!.free, tile: tiles } };
          const past = Object.keys(('limits' in spec && spec.limits) || {});
          const smart = Object.assign(Object.create(sample.ctx.smart!) as NonNullable<UiContext['smart']>, { tile: () => ({ hidden: false, level: past.length > 0 ? window.tiles.level : null, levels: Object.fromEntries(past.map((key) => [key, window.tiles.level])) }) });
          Object.assign(tile, { spec: { ...spec, id: `${spec.id}-${tiles.length}` }, ctx: { ...sample.ctx, store, box, smart }, density: sample.density, editing });
          tile.setAttribute('exportparts', exported);
          grid.append(tile);
          return tile;
        };
        return { plain: make([]), free: make(free) };
      },
      clear(tall) {
        grid.replaceChildren();
        this.pairs.clear();
        grid.style.setProperty('align-items', tall ? 'stretch' : 'start');
        grid.style.setProperty('grid-auto-rows', typeof tall === 'string' ? tall : tall ? '130px' : 'auto');
      },
      alone() {
        root.querySelector('[part~="section"]')!.append(grid);
        for (let element: Element = grid; element !== document.body;) {
          const holder: ParentNode | null = element.parentElement ?? element.parentNode as ShadowRoot | null;
          for (const other of holder!.children) if (other !== element && 'style' in other) (other as HTMLElement).style.setProperty('display', 'none');
          element = holder instanceof ShadowRoot ? holder.host : holder as Element;
        }
      },
      own: (...css) => sheet.replaceSync(css.join('\n')),
      all: deep,
      overCorner(ground, lines) {
        const { left, right, top, bottom } = ground.getBoundingClientRect();
        const round = Math.min(parseFloat(getComputedStyle(ground).borderTopLeftRadius), (bottom - top) / 2, (right - left) / 2);
        // from the top of a high letter to the line they stand on
        return lines.some((line) => [line.top + line.height / 4, line.bottom - line.height / 4].some((y) => [line.left, line.right].some((x) => {
          const [across, up] = [Math.max(left + round - x, x - right + round), Math.max(top + round - y, y - bottom + round)];
          return across > 0 && up > 0 && Math.hypot(across, up) > round - 0.5;
        })));
      },
    };
    // a phone draws two in a row
    if (sample.density === 'phone') grid.style.setProperty('grid-template-columns', 'repeat(2, 167px)');
  }, TILE_PARTS);
  return problems;
}

/** Puts every tile on the page, plain and free, and waits until each is drawn and measured. */
export async function putAll(page: Page, own: { css: string; free: FreePlaces['tile'] }, options: { editing?: boolean; tall?: boolean; away?: boolean } = {}): Promise<void> {
  await page.evaluate(async ([tiles, { css, free }, { editing = false, tall = false, away = false }]) => {
    window.tiles.clear(tall);
    window.tiles.own(css);
    for (const { name, spec, device } of tiles) window.tiles.pairs.set(name, window.tiles.put(tall ? { ...spec, rows: 2 } : spec, away ? { ...device!, available: false } : device, free, editing));
    await Promise.all([...window.tiles.pairs.values()].flatMap(({ plain, free: own }) => [plain.updateComplete, own.updateComplete]));
    for (let frame = 0; frame < 3; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
  }, [TILES, own, options] as const);
}

export const written = (css: string): { css: string; free: FreePlaces['tile'] } => {
  const out = read(css);
  // no picture of the house is on a page with nothing but tiles
  return { css: `${out.dashboard}${out.effects.dashboard}`.replace(/url\("asset:[^"]*"\)/g, 'none'), free: out.free.tile };
};
/** Has the page wear the letters of a style and nothing else of it; null: those of the dashboard again. */
export async function wearLetters(page: Page, style: Style | null): Promise<void> {
  const { LETTER_STACKS, ownFamily } = await source.ssrLoadModule('/src/theme/letters.ts') as typeof import('../src/theme/letters');
  const stack = (own: string | undefined, bundled: string | undefined): string | null => (own ? `"${ownFamily(own.slice('asset:'.length))}"` : bundled ? LETTER_STACKS[bundled as keyof typeof LETTER_STACKS] : null);
  const { values = {} } = style ?? {};
  const letters = { '--font-family': stack(values['font-family'], values['pick-letter']), '--font-display': stack(values['font-display'], values['pick-display']) };
  const own = filesIn(...Object.values(values)).filter((name) => FILES[name]!.endsWith('.woff2')).map((name) => ({ family: ownFamily(name), bytes: fileOf(name).toString('base64') }));
  await page.evaluate(async ([values, files]) => {
    for (const { family, bytes } of files) document.fonts.add(await new FontFace(family, Uint8Array.from(atob(bytes), (letter) => letter.charCodeAt(0))).load());
    const { style } = document.documentElement;
    const before = window.tiles as typeof window.tiles & { letters?: Record<string, string> };
    before.letters ??= Object.fromEntries(Object.keys(values).map((name) => [name, style.getPropertyValue(name)]));
    for (const [name, value] of Object.entries(values)) style.setProperty(name, value ?? before.letters[name]!);
    // each of them, also where nothing is drawn in it yet
    await Promise.all([400, 500, 600, 700, 900].flatMap((weight) => Object.values(values).filter((value) => value !== null).map((value) => document.fonts.load(`${weight} 16px ${value}`))));
    await document.fonts.ready;
  }, [letters, own] as const);
}
/** Own CSS that frees every tile and changes nothing. */
export const STILL = '::part(tile-icon) { rotate: 0deg; }';

export const alarmOf = (id: string, name: string, value: boolean): Device => makeDevice({ id: name, name, deviceClass: 'sensor', caps: [cap(id, { type: 'boolean', value })] });
/** The same with an almost empty battery. */
export const drained = (device: Device): Device => ({ ...device, capabilities: { ...device.capabilities, alarm_battery: cap('alarm_battery', { type: 'boolean', value: true }) }, capabilityOrder: [...device.capabilityOrder, 'alarm_battery'] });
export const saying = (name: string, spec: Record<string, unknown>, device: Device): { name: string; device: Device; spec: TileSpec }[] => ['single', 'wide'].map((size) => (
  { name: `${name} ${size}`, device, spec: { id: `says-${name}-${size}`, deviceId: device.id, size, phoneSize: size, ...spec } as unknown as TileSpec }));
export const ofKind = (kind: TileKind, name: string, extra: Record<string, unknown> = {}, change = (device: Device): Device => device): { name: string; device: Device; spec: TileSpec }[] => {
  const { spec, device } = tileOf(kind, extra as Partial<TileSpec>);
  return ['single', 'wide'].map((size) => ({ name: `${name} ${size}`, device: change(device!), spec: { ...spec, id: `says-${name}-${size}`, size, phoneSize: size } as TileSpec }));
};
export const gone = (device: Device): Device => ({ ...device, available: false });
/** Every kind of thing that is said over what own CSS draws. */
export const SAYING = [
  ...ofKind('guard', 'alarm'), ...saying('lock', { kind: 'guard' }, guards.lock), ...saying('garage door', { kind: 'guard' }, guards.garage),
  ...saying('window', { kind: 'sensor', capabilityId: 'alarm_contact' }, alarmOf('alarm_contact', 'Raam', true)), ...saying('leak', { kind: 'generic', capabilityId: 'alarm_water' }, drained(alarmOf('alarm_water', 'Kelder', false))),
  ...ofKind('car', 'car'), ...ofKind('fridge', 'fridge'), ...ofKind('charger', 'charger'), ...ofKind('cooking', 'oven'), ...ofKind('appliance', 'washing machine'), ...ofKind('mower', 'lawnmower'),
  ...ofKind('switch', 'empty battery', {}, drained), ...ofKind('light', 'lamp that does not answer', {}, gone), ...ofKind('sensor', 'sensor that does not answer', {}, gone),
  ...ofKind('sensor', 'sensor past its limit', { limits: { measure_temperature: { warn: { above: 5 } } } }), ...ofKind('tank', 'tank past its limit', { limits: { level: { warn: { below: 75 } } } }),
];

/**
 * What is wrong with what the dashboard says itself over tiles that own CSS draws, with each of these sheets: beside how it is without more own CSS.
 * With `under`, own CSS that draws words where that stands, it is looked at where it went to: each sheet is then new to the
 * tiles, as when somebody chooses another theme. Half of them is then two rows high, of every kind either the single or the wide one.
 */
export async function saysWrong(page: Page, rules: string[], tiles = SAYING, under = ''): Promise<string[]> {
  await page.evaluate(async ([tiles, own, heights]) => {
    window.tiles.clear(heights);
    window.tiles.own(own);
    for (const [at, { name, spec, device }] of tiles.entries()) {
      const tall = heights && Math.floor((at + 1) / 2) % 2 === 1;
      const pair = window.tiles.put(tall ? { ...spec, rows: 2 } as TileSpec : spec, device, 'all', false);
      if (heights && !tall) pair.free.style.setProperty('align-self', 'start');
      window.tiles.pairs.set(name, pair);
    }
    const all = [...window.tiles.pairs.values()].map(({ plain, free }) => { plain.remove(); return free; });
    // nothing else is drawn, for the many times these are
    window.tiles.alone();
    await Promise.all(all.map((tile) => tile.updateComplete));
    for (let frame = 0; frame < 4; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
  }, [tiles, written(STILL).css, under !== ''] as const);
  return page.evaluate(async ([all, below]) => {
    const channels = (colour: string): number[] => {
      const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!;
      context.fillStyle = colour;
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data];
    };
    const light = (colour: number[]): number => colour.slice(0, 3).map((part) => part / 255).map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)).reduce((sum, part, at) => sum + part * [0.2126, 0.7152, 0.0722][at]!, 0);
    const seen = new Map<string, number[]>();
    const read = (colour: string): number[] => { const known = seen.get(colour) ?? channels(colour); seen.set(colour, known); return known; };
    const LETTERS = ['font-family', 'font-weight', 'font-style', 'font-variant', 'letter-spacing', 'word-spacing', 'text-transform', 'text-shadow', 'text-align', 'visibility'];
    interface Look { says: string; width: number; height: number; size: number; cut: boolean; letters: string; out: number; hidden: string; contrast: number; ground: number }
    const look = (tile: Tile, pill: HTMLElement): Look => {
      const box = tile.shadowRoot!.querySelector('.tile')!.getBoundingClientRect();
      const { left, top, right, bottom, width, height } = pill.getBoundingClientRect();
      const words = pill.querySelector<HTMLElement>('.words') ?? pill;
      const style = getComputedStyle(words);
      const [letter, ground] = [read(style.color), read(getComputedStyle(pill).backgroundColor)];
      const [high, low] = [light(letter), light(ground)].sort((a, b) => b - a) as [number, number];
      let hidden = '';
      for (let element: Element | null = pill; element && element !== tile; element = element.parentElement) {
        const { opacity, filter, transform, display, clipPath } = getComputedStyle(element);
        if (opacity !== '1' || filter !== 'none' || transform !== 'none' || display === 'none' || clipPath !== 'none') hidden += ` ${element.className}: ${opacity} ${filter} ${transform} ${display} ${clipPath}`;
      }
      return {
        says: pill.textContent!, width, height, size: parseFloat(style.fontSize), cut: words.scrollWidth > words.clientWidth + 1 || words.scrollHeight > words.clientHeight + 1,
        letters: LETTERS.map((name) => style.getPropertyValue(name)).join(' | '), out: Math.max(box.left - left, box.top - top, right - box.right, bottom - box.bottom), hidden, contrast: (high + 0.05) / (low + 0.05), ground: ground[3]!,
      };
    };
    const pills = (tile: Tile): HTMLElement[] => [...tile.shadowRoot!.querySelectorAll<HTMLElement>('.layer .strip, .layer .mark')];
    const still = new Map([...window.tiles.pairs].map(([name, { free }]) => [name, pills(free).map((pill) => look(free, pill))]));
    const found: string[] = [];
    const judge = (css: string): void => {
      for (const [name, { free }] of window.tiles.pairs) {
        const first = still.get(name)!;
        const now = pills(free);
        if (first.length === 0 || now.length !== first.length) { found.push(`${name} says ${now.length}, not ${first.length}: ${css}`); continue; }
        now.forEach((pill, index) => {
          const [was, is] = [first[index]!, look(free, pill)];
          const why = [
            is.says !== was.says && 'other words', is.width < was.width - 1 && `${is.width} wide, not ${was.width}`, is.height < was.height - 1 && `${is.height} high, not ${was.height}`, is.size < was.size && 'smaller letters',
            is.cut && !was.cut && 'cut off', is.letters !== was.letters && `letters ${is.letters.split(' | ').filter((own, at) => own !== was.letters.split(' | ')[at]).join(' | ')}`, is.out > 0.5 && `${is.out} out of its tile`, is.hidden, is.contrast < 4.5 && `contrast ${is.contrast}`, is.ground < 255 && 'no ground of its own',
          ].filter(Boolean).join(', ');
          if (why) found.push(`${css}: ${name}: ${why}`);
        });
      }
    };
    judge('nothing');
    const own = [...window.tiles.pairs.values()].map(({ free }) => free);
    for (const [at, css] of [...(below ? [''] : []), ...all].entries()) {
      window.tiles.own(below, css);
      if (below) for (const tile of own) tile.ctx = { ...tile.ctx, box: { ...tile.ctx.box!, cssKey: `sheet ${at}` } };
      // the line around a tile is measured, and what it takes is given back before anything is drawn; so is what words lie under, and then why a limit is passed is tried anew
      for (let frame = 0; frame < (below ? 3 : css.includes('border:') ? 2 : 0); frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
      const before = found.length;
      judge(css.slice(0, 160));
      // one of a kind is enough to know which rule it is
      found.splice(before + 3);
      if (found.length > 60) break;
    }
    return found;
  }, [rules, under] as const);
}

/** What was told of a tile, and how it is drawn once that was heard. */
interface Outcome { found: string[]; free: boolean; /** Which controls cannot be touched where the plain tile lets them be. */ missed: string[] }

/** The same tile, turned the other way. */
export const turned = (own: { name: string; device: Device; spec: TileSpec }): { name: string; device: Device; spec: TileSpec }[] => (own.device.capabilities['onoff'] ? [{
  ...own, name: `${own.name} turned`, device: { ...own.device, id: `${own.device.id}-turned`, capabilities: { ...own.device.capabilities, onoff: { ...own.device.capabilities['onoff'], value: !own.device.capabilities['onoff'].value } } },
  spec: { ...own.spec, id: `${own.spec.id}-turned`, deviceId: `${own.device.id}-turned` } as TileSpec,
}] : []);
/** Every kind in every state that has controls or says something, single and wide. */
export const USED = [...new Map([...TILES.map((own) => ({ ...own, device: own.device! })), ...SAYING].map((own) => [own.name, own])).values()].flatMap((own) => [own, ...turned(own)]);

/** Draws these tiles with this CSS, and does with what they tell what the app does: a kind that cannot be used is drawn the plain way. */
export async function putUsed(page: Page, tiles: typeof USED, css: string, { house = true, tall = false, touch = true }: { house?: boolean; tall?: boolean | string; touch?: boolean } = {}): Promise<Record<string, Outcome>> {
  return page.evaluate(async ([all, own, ofHouse, high, touched]) => {
    const shown = window.tiles;
    shown.clear(high);
    shown.own(own);
    const told = new Map<string, string[]>();
    let fell = new Set<string>();
    const report = (key: string, _kind: string, found: string): void => {
      told.set(key, [...told.get(key) ?? [], found]);
      if (found !== 'ok' && found !== 'low') fell = new Set([...fell, key]);
    };
    for (const { name, spec, device } of all) {
      const pair = shown.put(high ? { ...spec, rows: 2 } as TileSpec : spec, device, 'all', false);
      pair.free.ctx = { ...pair.free.ctx, box: { ...pair.free.ctx.box!, house: ofHouse, report } };
      shown.pairs.set(name, pair);
    }
    const frames = async (count: number): Promise<void> => { for (let frame = 0; frame < count; frame += 1) await new Promise((done) => { requestAnimationFrame(done); }); };
    const keys = (tile: Tile): string => (tile as unknown as { insideKey: string }).insideKey;
    await frames(5);
    for (const { free } of shown.pairs.values()) free.ctx = { ...free.ctx, box: { ...free.ctx.box!, fell } };
    await frames(3);
    /** What a finger hits there, with everything it is in. */
    const hits = (x: number, y: number): Element[] => {
      const path: Element[] = [];
      let root: Document | ShadowRoot = document;
      for (;;) {
        const next: Element | null = root.elementFromPoint(x, y);
        if (!next || path.includes(next)) return path;
        path.push(next);
        if (!next.shadowRoot) return path;
        root = next.shadowRoot;
      }
    };
    /** How wide and how high the area is in which a control answers, through its middle; past what is asked for it is large enough. */
    const answers = (tile: Tile): { name: string; size: number[] }[] => shown.all(tile.shadowRoot!, 'button, mh-slider').filter((control) => (
      !control.closest('.keep') && !(control.getRootNode() as ShadowRoot).host.closest('.keep') && getComputedStyle(control).pointerEvents !== 'none')).map((control) => {
      const { left, top, width, height } = control.getBoundingClientRect();
      const [x, y] = [left + width / 2, top + height / 2];
      const reach = (right: number, down: number): number => {
        const answers = (far: number): boolean => hits(x + right * far, y + down * far).includes(control);
        let far = 0;
        while (far < 48 && answers(far)) far += 8;
        while (far > 0 && !answers(far - 1)) far -= 1;
        return far;
      };
      const size = width > 0 ? [reach(-1, 0) + reach(1, 0), reach(0, -1) + reach(0, 1)].map((far) => Math.min(48, Math.max(0, far - 1))) : [0, 0];
      return { name: `${control.localName} ${control.getAttribute('aria-label') ?? ''}`.trim(), size };
    });
    return Object.fromEntries([...shown.pairs].map(([name, { plain, free }]) => {
      const drawn = free.shadowRoot!.querySelector('.inside') !== null;
      // what is drawn the plain way is touched the plain way
      const [before, after] = touched && drawn ? (plain.scrollIntoView({ block: 'center' }), [answers(plain), answers(free)]) : [[], []];
      const missed = before.flatMap(({ name: own, size }, at) => (size.some((far, way) => (after[at]?.size[way] ?? 0) < Math.min(far, 47)) ? [`${own}: ${after[at]?.size.join(' by ') ?? 'gone'}, not ${size.join(' by ')}`] : []));
      return [name, { found: told.get(keys(free)) ?? [], free: drawn, missed }];
    }));
  }, [tiles, css, house, tall, touch] as const);
}

/** Every kind past a limit of the owner, and a house alarm that goes off by itself. */
const ALARMING = [
  ...TILES.map(({ name, device, spec }) => ({ name, device, spec: { ...spec, limits: { [device!.capabilityOrder[0]!]: { warn: { above: 5 }, alarm: { above: 5 } } } } as TileSpec })),
  ...ofKind('guard', 'house alarm', {}, (own) => ({ ...own, capabilities: { ...own.capabilities, alarm_fire: { ...own.capabilities['alarm_fire']!, title: 'Brandalarm', value: true } } })),
];

interface Place { x: number; y: number; width: number; height: number }
/** Where the tiles stand together, and each of them in that. */
export const standing = (page: Page): Promise<{ all: Place; each: Place[] }> => page.evaluate(() => {
  const { grid } = window.tiles;
  const place = (element: Element): Place => { const { x, y, width, height } = element.getBoundingClientRect(); return { x, y, width, height }; };
  const all = place(grid);
  return { all, each: [...grid.children].map(place).map((own) => ({ ...own, x: own.x - all.x, y: own.y - all.y })) };
});

/** Puts the alarming tiles in the section by themselves, over a ground that own CSS does not reach: as without own CSS, or as with it. */
async function putAlarming(page: Page, own: 'plain' | 'free'): Promise<void> {
  await page.evaluate(async ([tiles, which, still]) => {
    const shown = window.tiles;
    shown.clear(false);
    shown.own(which === 'plain' ? '' : still);
    shown.level = which === 'plain' ? 'alarm' : 'warn';
    for (const { name, spec, device } of tiles) shown.pairs.set(name, shown.put(spec, device, 'all', false));
    const all = [...shown.pairs.values()].map((pair) => { pair[which === 'plain' ? 'free' : 'plain'].remove(); return pair[which]; });
    // among what else is in the section, as its own tiles are
    for (const [name, value] of Object.entries({ position: 'relative', width: 'max-content', background: '#808080', gap: '4px', padding: '0' })) shown.grid.style.setProperty(name, value);
    shown.alone();
    const drawn = async (): Promise<void> => {
      await Promise.all(all.map((tile) => tile.updateComplete));
      for (let frame = 0; frame < 4; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
    };
    await drawn();
    // first drawn by own CSS, but for the alarm of the house, and then the alarm goes off
    if (which === 'free' && all.some((tile, at) => (tile.shadowRoot!.querySelector('.inside') === null) !== tiles[at]!.name.startsWith('house alarm'))) throw new Error('not drawn by own CSS');
    shown.level = 'alarm';
    for (const tile of all) (tile as unknown as { requestUpdate(): void }).requestUpdate();
    await drawn();
    if (all.some((tile) => tile.getAttribute('state') !== 'danger' || tile.shadowRoot!.querySelector('.inside'))) throw new Error('not in alarm');
  }, [ALARMING, own, written(STILL).css] as const);
}

/** Which of the alarming tiles are not what they are without own CSS, for each of these sheets. */
export async function unlike(page: Page, sheets: Record<string, string>): Promise<string[]> {
  // on a new layer of its own: drawn as a whole, and the edges the same whatever moves around it
  const anew = (css: string): Promise<void> => page.evaluate(async (own) => {
    window.tiles.own(own);
    for (const layer of ['auto', 'transform']) {
      window.tiles.grid.style.setProperty('will-change', layer);
      for (let frame = 0; frame < 2; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
    }
  }, css);
  const take = ({ x, y, width, height }: Place): Promise<Buffer> => page.screenshot({ clip: { x, y, width, height }, animations: 'disabled' });
  const within = (all: Place, own: Place): Place => ({ ...own, x: all.x + own.x, y: all.y + own.y });
  await putAlarming(page, 'plain');
  // all of them in one picture
  await page.setViewportSize({ width: page.viewportSize()!.width, height: Math.ceil((await standing(page)).all.height) + 400 });
  await anew('');
  const was = await standing(page);
  const plain = await take(was.all);
  const each: Buffer[] = [];
  for (const own of was.each) each.push(await take(within(was.all, own)));
  await putAlarming(page, 'free');
  const found: string[] = [];
  for (const [what, css] of Object.entries(sheets)) {
    await anew(css);
    const now = await standing(page);
    const before = found.length;
    for (const [at, own] of now.each.entries()) if (JSON.stringify(own) !== JSON.stringify(was.each[at])) found.push(`${what.slice(0, 80)}: ${ALARMING[at]!.name} at ${JSON.stringify(own)}, not ${JSON.stringify(was.each[at])}`);
    if (plain.equals(await take(now.all))) continue;
    for (const [at, own] of now.each.entries()) if (!each[at]!.equals(await take(within(now.all, own)))) found.push(`${what.slice(0, 80)}: ${ALARMING[at]!.name}`);
    if (found.length === before) found.push(`${what.slice(0, 80)}: beside the tiles`);
  }
  return found;
}

/** What a theme in each style chooses besides its CSS: letters, icons, corners and movement, some of them files of its own. */
const CHOSEN: Record<string, { knobs?: Record<string, string>; values: Record<string, string> }> = {
  retro: { values: { 'pick-letter': 'rounded', 'font-display': 'asset:shrikhand', 'pick-icons': 'phosphor', 'icon-file-lightbulb': 'asset:bulb', 'icon-file-ac-unit': 'asset:snowflake' } },
  'andere-indeling': { knobs: { roundness: 'square' }, values: { 'pick-letter': 'mono', 'pick-display': 'narrow', 'pick-motion': 'calm' } },
  glas: { values: { 'pick-letter': 'sleek', 'pick-icons': 'lucide', 'page-photo': 'asset:lake' } },
};
/** The files of these styles, by the name each gets. */
const FILES: Record<string, string> = { sunburst: 'sunburst.svg', bulb: 'bulb.svg', snowflake: 'snowflake.svg', grid: 'grid.svg', shrikhand: 'shrikhand.woff2', lake: 'lake.jpg' };
const fileOf = (name: string): Buffer => readFileSync(new URL(`fixtures/box/files/${FILES[name]}`, import.meta.url));
/** The files that a theme names, in its CSS and in its values. */
const filesIn = (...texts: string[]): string[] => Object.keys(FILES).filter((name) => texts.some((text) => new RegExp(`asset:${name}(?![a-z0-9-])`).test(text)));

/** Puts these files, or all of them, in those of the house, as somebody adds them. */
export async function addFiles(page: Page, names = Object.keys(FILES)): Promise<void> {
  if (names.length === 0) return;
  await page.evaluate(() => document.querySelector('mh-app')!.dispatchEvent(new CustomEvent('open-files', { detail: { start: 'list' } })));
  const panel = page.locator('mh-files-panel');
  await panel.locator('input[type="file"]').first().setInputFiles(names.map((name) => ({ name: FILES[name]!, mimeType: 'application/octet-stream', buffer: fileOf(name) })));
  await expect(panel.locator('mh-files-adding li.done')).toHaveCount(names.length, { timeout: 20_000 });
  await page.keyboard.press('Escape');
  await expect(panel.locator('mh-sheet[open]')).toHaveCount(0);
  // it was opened by no button, so there is none to be back on
  await page.evaluate(() => { for (let own: Element | null = document.activeElement; own; own = own.shadowRoot?.activeElement ?? null) if (!own.shadowRoot?.activeElement) (own as HTMLElement).blur(); });
}

/** A whole style in own CSS, with what its first lines ask of the theme it is for, a base colour and a few values, and what that chooses. */
export interface Style { text: string; seed: string; values: Record<string, string>; knobs: Record<string, string> }
export function styleOf(name: string): Style {
  const text = readFileSync(new URL(`fixtures/box/${name}.css`, import.meta.url), 'utf8');
  const asks = text.slice(0, text.indexOf('*/'));
  return { text, seed: /#[0-9a-f]{6}\b/.exec(asks)![0], knobs: CHOSEN[name]?.knobs ?? {},
    values: { ...Object.fromEntries([...asks.matchAll(/--([a-z-]+): (\d+px)/g)].map((own) => [own[1]!, own[2]!])), ...CHOSEN[name]?.values } };
}

/** What a theme of the house is, beside its CSS, and how the dashboard is shown. */
export interface Shown { seed?: string; knobs?: Record<string, string>; mode?: 'light' | 'dark'; density?: 'comfortable' | 'compact'; values?: Record<string, string>; language?: 'nl' | 'en' }
/** A theme with own CSS, as somebody makes one in this browser. */
export interface OwnTheme { id: string; css: string; version?: number; seed?: string; values?: Record<string, string>; knobs?: Record<string, string> }
/** Puts these themes in the browser before a page opens; it wears the first of them, or the one that is named. */
export async function keepThemes(page: Page, themes: OwnTheme[], { mode = 'light', density = 'comfortable', language = 'nl' }: Shown = {}, wear = themes[0]!.id): Promise<void> {
  await page.addInitScript(([own, light, shown, worn, spoken]) => {
    const shadow = ({ id, seed = '#3b6939', knobs = {} }: (typeof own)[number]) => ({ id, name: 'Eigen', maker: '', base: 'rustig', seed, userSeed: true, knobs, app: '1.9.0' });
    const each = <T,>(what: (theme: (typeof own)[number]) => T): Record<string, T> => Object.fromEntries(own.map((theme) => [theme.id, what(theme)]));
    const { seed = '#3b6939' } = own.find(({ id }) => id === worn) ?? {};
    const device = { followStyle: false, followMode: false, theme: worn, seed, mode: light, fromBefore: false, helder: false, ignoreBoards: false };
    for (const [name, value] of Object.entries({
      'dashboard.looks': { version: 1, role: null, device, own: { themes: own.map((theme) => ({ ...shadow(theme), format: 1 })), boards: {} }, hub: null, rescue: null },
      'dashboard.looks.full': { own: each((theme) => ({ ...shadow(theme), format: 2, values: { both: { 'tile-radius': '20px', ...theme.values } } })), hub: {} },
      'dashboard.looks.css': { own: each(({ css, version = 2 }) => ({ from: 'house', version, text: css })), hub: {} },
      ...(shown === 'compact' || spoken === 'en' ? { 'dashboard.config': { version: 3, connection: { homeyId: null, localAddress: null, apiKey: null }, theme: { seed, mode: light, density: shown }, sectionSeeds: {}, language: spoken, layouts: {}, startBoard: null } } : {}),
    })) localStorage.setItem(name, JSON.stringify(value));
  }, [themes, mode, density, wear, language] as const);
}

/** The dashboard itself, with a theme of the house that has this CSS. */
export async function openWithCss(page: Page, text: string, version = 2, { seed, values, knobs, ...shown }: Shown = {}): Promise<string[]> {
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  page.on('pageerror', (error) => problems.push(error.message));
  await keepThemes(page, [{ id: 't-00000000000000aa', css: text, version, seed, values, knobs }], shown);
  await page.addInitScript(() => {
    // to find what is on the page, as the tests of single tiles do
    const deep = (root: ParentNode, selector: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('*')].flatMap((element) => [...(element.matches(selector) ? [element] : []), ...(element.shadowRoot ? deep(element.shadowRoot, selector) : [])]);
    Object.assign(window, { tiles: { all: deep } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeeldhuis|example/ }).click();
  await addFiles(page, filesIn(text, ...Object.values(values ?? {})));
  // in its own letters before anything of it is measured
  await expect.poll(() => page.evaluate(() => document.fonts.status)).toBe('loaded');
  return problems;
}

/** A section or the hero of the page itself, with what these tests set on it. */
export interface Holder extends HTMLElement { ctx: UiContext; editing: boolean; section?: Section; hero?: HeroSpec; updateComplete: Promise<unknown> }

/** Has own CSS draw every section and the hero of the page, or no longer; and waits until each is drawn. */
export async function drawAround(page: Page, css: string | null, set: { editing?: boolean; long?: boolean } = {}): Promise<void> {
  await page.evaluate(async ([text, { editing = false, long = false }]) => {
    // only the page itself: nothing of a test is on it, and it takes back nothing of what is set here
    window.tiles.grid.remove();
    window.tiles.own(text ?? '');
    Object.assign(window.tiles.all(document, 'mh-dashboard')[0]!, { shouldUpdate: () => false });
    const holders = window.tiles.all(document, 'mh-section, mh-hero') as Holder[];
    // the house stands still: two pictures of it are of the same
    Object.assign(holders[0]!.ctx.store, { apply: () => {} });
    const name = 'Een heel lange naam waar geen plaats voor is op een regel, zodat hij op de volgende verder gaat';
    for (const holder of holders) {
      const box = holder.ctx.box!;
      holder.ctx = { ...holder.ctx, box: { ...box, version: 2, cssKey: 'text', house: true, free: { ...box.free, section: text !== null, hero: text !== null } } };
      holder.editing = editing;
      if (long && holder.section) holder.section = { ...holder.section, name };
      if (long && holder.hero) holder.hero = { ...holder.hero, kind: 'own', name, line: null, lineText: { text: name } };
    }
    for (let frame = 0; frame < 3; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
    await Promise.all(holders.map((holder) => holder.updateComplete));
  }, [css, set] as const);
}

/** What the hero of the page tells of how it comes out, drawn with own CSS of the house or of somebody else. */
export const heroTells = (page: Page, house: boolean): Promise<string[]> => page.evaluate(async (own) => {
  const hero = window.tiles.all(document, 'mh-hero')[0] as Holder;
  const found: string[] = [];
  hero.ctx = { ...hero.ctx, box: { ...hero.ctx.box!, house: own, report: (_key, _kind, what) => { found.push(what); } } };
  await hero.updateComplete;
  for (let frame = 0; frame < 40 && found.length === 0; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
  return found;
}, house);

/** The first tile that can, in alarm. */
export const raise = (page: Page): Promise<string> => page.evaluate(async () => {
  const tile = (window.tiles.all(document, '[data-tile-id]') as Tile[]).find(({ spec, ctx }) => 'capabilityId' in spec && 'deviceId' in spec && /^alarm_(smoke|water|co)$/.test(spec.capabilityId ?? '') && ctx.store.getDevice(spec.deviceId)?.available)!;
  const { deviceId, capabilityId } = tile.spec as { deviceId: string; capabilityId: string };
  tile.ctx.store.apply({ type: 'capability', deviceId, capabilityId, value: true, at: null });
  // the header tells of it as well, and may get higher
  while (tile.getAttribute('state') !== 'danger' || !window.tiles.all(document, '[part~="chip"][part~="alert"]')[0]) await new Promise((done) => { requestAnimationFrame(done); });
  return tile.spec.id;
});

/** How many points of two pictures are not alike to the eye: at the edge of a round corner what lies in layers can be a shade off. */
export async function unalike(page: Page, one: Buffer, other: Buffer): Promise<number> {
  const blank = await page.context().newPage();
  try {
    return await blank.evaluate(async (pictures) => {
      const [a, b] = await Promise.all(pictures.map(async (text) => {
        const image = await createImageBitmap(new Blob([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))]));
        const pen = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
        pen.drawImage(image, 0, 0);
        return pen.getImageData(0, 0, image.width, image.height).data;
      })) as [Uint8ClampedArray, Uint8ClampedArray];
      if (a.length !== b.length) return Infinity;
      let count = 0;
      for (let at = 0; at < a.length; at += 4) if ([0, 1, 2].some((channel) => Math.abs(a[at + channel]! - b[at + channel]!) > 40)) count += 1;
      return count;
    }, [one, other].map((picture) => picture.toString('base64')));
  } finally { await blank.close(); }
}

/** A piece of a picture of the page. */
export async function cutOut(page: Page, picture: Buffer, { x, y, width, height }: { x: number; y: number; width: number; height: number }): Promise<Buffer> {
  const blank = await page.context().newPage();
  try {
    return Buffer.from(await blank.evaluate(async ([text, left, top, wide, high]) => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))]));
      const canvas = new OffscreenCanvas(wide, high);
      canvas.getContext('2d')!.drawImage(image, -left, -top);
      return btoa(String.fromCharCode(...new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())));
    }, [picture.toString('base64'), x, y, width, height] as const), 'base64');
  } finally { await blank.close(); }
}

/** Five points in everything that is touched on the page, as far as it is in the window. */
export const points = (page: Page): Promise<[number, number][]> => page.evaluate(() => window.tiles.all(document, 'button, [data-tile-id]').flatMap((element) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return ([[0.5, 0.5], [0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]] as const).map(([x, y]): [number, number] => [left + width * x, top + height * y]);
}).filter(([x, y]) => x > 0 && y > 0 && x < innerWidth && y < innerHeight));

/** What a finger finds there, by name. */
export const found = (page: Page, all: [number, number][]): Promise<string[]> => page.evaluate((places) => places.map(([x, y]) => {
  let root: Document | ShadowRoot = document;
  let last: Element | null = null;
  let name = `${Math.round(x)},${Math.round(y)}:`;
  for (;;) {
    const next: Element | null = root.elementFromPoint(x, y);
    if (!next || next === last) return name;
    last = next;
    const own = next.closest('button, [data-tile-id], .stat');
    if (own) name = `${name} ${own.localName} ${own.getAttribute('data-tile-id') ?? own.getAttribute('aria-label') ?? own.textContent}`;
    if (!next.shadowRoot) return name;
    root = next.shadowRoot;
  }
}), all);

/** The rest screen of the app, with what these tests set on it. */
interface Rest extends HTMLElement { ctx: UiContext; hero: HeroSpec | null; night: boolean; message: unknown; camera: unknown; hub: unknown; updateComplete: Promise<unknown> }
export type RestSet = { night?: boolean; message?: boolean; camera?: boolean; hero?: 'of the house' | 'long' | 'with a lock' | 'none'; bare?: boolean };

/** The rest screen over the example house; from now on it changes only when a test says so. `alarms`: as many things are the matter as can be told. */
export async function openRest(page: Page, alarms: boolean): Promise<void> {
  await page.evaluate(async ([trouble, camera]) => {
    const app = document.querySelector('mh-app') as unknown as { wall: { preview(look: 'day'): void }; shouldUpdate(): boolean; updateComplete: Promise<unknown> };
    const { store } = (window.tiles.all(document, 'mh-light-tile')[0] as Tile).ctx;
    if (trouble) {
      let left = 5;
      for (const { id, capabilities } of store.getDevices()) for (const own of Object.values(capabilities)) if (/^alarm_(water|smoke|co)$/.test(own.baseId) && left-- > 0) store.apply({ type: 'capability', deviceId: id, capabilityId: own.id, value: true, at: null });
    }
    store.apply({ type: 'device', device: camera });
    app.wall.preview('day');
    await app.updateComplete;
    // heard, and what is under it is drawn
    for (let frame = 0; frame < 5; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
    window.tiles.grid.remove();
    Object.assign(app, { shouldUpdate: () => false });
    Object.assign(store, { apply: () => {} });
  }, [alarms, cameras.mains()] as const);
  await expect(page.locator('mh-rest-screen')).toBeVisible();
}

/** Draws it with this on it: as own CSS draws it, or, without any, the plain way. */
export async function drawRest(page: Page, css: string | null, set: RestSet = {}): Promise<void> {
  await page.evaluate(async ([text, { night = false, message = false, camera = false, hero = 'of the house', bare = false }]) => {
    const rest = window.tiles.all(document, 'mh-rest-screen')[0] as Rest & { was?: HeroSpec };
    window.tiles.own(text ?? '');
    rest.was ??= rest.hero!;
    const box = rest.ctx.box!;
    const devices = rest.ctx.store.getDevices();
    const lock = devices.find((device) => device.capabilities['locked'])!;
    const warmth = devices.filter((device) => device.capabilities['measure_temperature']).map((device) => ({ deviceId: device.id, capabilityId: 'measure_temperature' }));
    const long = 'Een heel lange naam waar geen plaats voor is op een regel, zodat hij op de volgende verder gaat';
    const heroes = {
      'of the house': rest.was, 'none': null, 'long': { ...rest.was, kind: 'own', name: long, line: null, lineText: { text: long } },
      'with a lock': { ...rest.was, stats: [{ role: 'value', ref: { deviceId: lock.id, capabilityId: 'locked' } }] },
    } as unknown as Record<string, HeroSpec | null>;
    const at = Date.now();
    Object.assign(rest, {
      ctx: { ...rest.ctx, box: { ...box, version: 2, cssKey: 'text', house: true, free: { ...box.free, rest: text !== null } } },
      night, hero: heroes[hero], hub: { inside: bare ? null : warmth[0], outside: bare ? null : warmth[1], tanks: {} },
      message: message ? { text: 'De wasmachine is klaar.', at, until: null } : null,
      camera: camera ? { deviceId: devices.find((device) => device.deviceClass === 'camera')!.id, at, until: null } : null,
    });
    await rest.updateComplete;
    for (let frame = 0; frame < 4; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
    await rest.updateComplete;
  }, [css, set] as const);
}

export const writtenRest = (css: string): string => { const out = read(css); return `${out.rest}${out.effects.rest}`; };

/** A window over the page with everything on the first dashboard, or with its lamps alone; from now on it changes only when a test says so. */
export async function openWindow(page: Page, sectionId?: string): Promise<void> {
  await page.evaluate(async (section) => {
    const { ctx } = window.tiles.all(document, 'mh-light-tile')[0] as Tile;
    window.tiles.grid.remove();
    ctx.popups!.open({ boardId: 'overview', ...(section ? { sectionId: section } : {}) });
    const app = document.querySelector('mh-app') as unknown as { shouldUpdate(): boolean };
    const screen = window.tiles.all(document, 'mh-popup-screen')[0]!;
    while (!screen.shadowRoot!.querySelector('mh-popup[open] mh-section')) await new Promise((done) => { requestAnimationFrame(done); });
    for (let frame = 0; frame < 8; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
    Object.assign(app, { shouldUpdate: () => false });
    Object.assign(ctx.store, { apply: () => {} });
  }, sectionId);
}

/** Draws the window with this behind what is in it, or with nothing. */
export async function drawWindow(page: Page, css: string | null): Promise<void> {
  await page.evaluate(async (text) => {
    window.tiles.own(text ?? '');
    const screen = window.tiles.all(document, 'mh-popup-screen')[0] as unknown as { ctx: UiContext; updateComplete: Promise<unknown> };
    const box = screen.ctx.box!;
    screen.ctx = { ...screen.ctx, box: { ...box, version: 2, cssKey: 'text', house: true, free: { ...box.free, popup: text !== null } } };
    await screen.updateComplete;
    for (let frame = 0; frame < 4; frame += 1) await new Promise((done) => { requestAnimationFrame(done); });
  }, css);
}
