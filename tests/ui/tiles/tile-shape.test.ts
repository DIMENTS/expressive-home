// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import { HOLD_MS } from '../../../src/smart/clock';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import { shapeRoom, wideRoom, type ShapeName } from '../../../src/theme/shapes';
import type { ShownDensity } from '../../../src/theme/types';
import type { BoxContext, StyleContext } from '../../../src/ui/app/context';
import { NO_CSS, PLAIN_BOX, boxOf } from '../../../src/ui/own-css';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import { freeTileStyles, type TileElement } from '../../../src/ui/tiles/tile-base';
import { TILE_KINDS, tileOf, type TileCase, type TileKind } from '../../helpers/every-tile';
import { inside } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 5, 15, 12, 34), toFake: ['Date'] }); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const DENSITIES: readonly ShownDensity[] = ['comfortable', 'compact', 'phone'];
const flow = { id: 'flow', name: 'Alles uit', kind: 'flow' as const, startable: true };
const NO_STYLE: StyleContext = { iconFiles: {}, shape: null, ownLetters: false };
const cutTo = (name: ShapeName): StyleContext => ({ ...NO_STYLE, shape: { name, room: shapeRoom(name), mask: null } });
/** A drawing of the house, with the room in it that was measured when it was chosen. */
const DRAWN: StyleContext = { ...NO_STYLE, shape: { room: [10, 20, 30, 40], mask: 'data:image/svg+xml,%3Csvg/%3E' } };

/** What the tiles hear where the theme cuts them to a shape. */
const boxFor = (style: StyleContext, extra: Partial<BoxContext> = {}): BoxContext => {
  const { shape } = style;
  return { ...boxOf(NO_CSS, new Map(), 'c', PLAIN_BOX, false, shape === null ? null : shape.mask === null ? { shape: shape.name! } : { file: 'asset:zon', room: shape.room }), ...extra };
};

type Fake = ReturnType<typeof fakeContext>;
async function drawn({ device: own, spec }: TileCase, density: ShownDensity, style: StyleContext, props: Partial<TileElement> = {}, extra: Partial<BoxContext> = {}): Promise<{ tile: TileElement } & Fake> {
  const fake = fakeContext(own ? [own] : [], {}, [flow]);
  Object.assign(fake.ctx, { box: boxFor(style, extra), style });
  const tile = Object.assign(createTile(spec, fake.ctx, density) as TileElement, props);
  document.body.append(tile);
  await tile.updateComplete;
  return { tile, ...fake };
}
const widened = ({ spec, ...own }: TileCase): TileCase => ({ ...own, spec: { ...spec, size: 'wide', ...(spec.kind === 'multi' ? {} : { phoneSize: 'wide' }) } as TileSpec });
const keyOf = (tile: TileElement): string => (tile as unknown as { insideKey: string }).insideKey;

/** Never cut to a shape: a picture would lose a part of itself, and what a widget shows is its own. */
const NEVER: readonly TileKind[] = ['camera', 'widget'];
const box = (tile: Element): HTMLElement => inside(tile, '.tile');
const isShaped = (tile: Element): boolean => box(tile).matches('.free.shaped');
/** What the styles are handed of the room in the shape. */
const roomOf = (tile: HTMLElement): Record<string, string> => Object.fromEntries(Array.from({ length: tile.style.length }, (_, at) => tile.style.item(at)).filter((name) => name.startsWith('--_')).map((name) => [name, tile.style.getPropertyValue(name)]));

const rules = [...freeTileStyles.cssText.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, said]) => ({ selector: selector!.trim().replace(/\s+/g, ' '), said: said!.trim().replace(/\s+/g, ' ') }));
/** All that is said for a selector that is written exactly like this. */
const saidFor = (selector: string): string => rules.filter((rule) => rule.selector === selector).map(({ said }) => said).join(' ');

test('a shape is for every kind of tile, in every size and density, but never for a camera or a widget', async () => {
  for (const kind of TILE_KINDS) {
    for (const own of [tileOf(kind), widened(tileOf(kind))]) {
      for (const density of DENSITIES) {
        const { tile } = await drawn(own, density, cutTo('cookie-12'));
        const at = `${kind} ${density}`;
        const never = NEVER.includes(kind);
        expect(tile.shadowRoot!.querySelector('.shaped') !== null, at).toBe(!never);
        if (never) expect(roomOf(tile), at).toEqual({});
        else expect([isShaped(tile), box(tile).classList.contains('masked')], at).toEqual([true, false]);
        tile.remove();
      }
    }
  }
});

test('without a shape a tile that own CSS draws knows nothing of one', async () => {
  for (const density of DENSITIES) {
    const { tile } = await drawn(tileOf('light'), density, NO_STYLE, {}, { version: 2, cssKey: 'text', free: { ...NOTHING_FREE, tile: 'all' } });
    expect([box(tile).className, roomOf(tile), tile.hasAttribute('own-cut')]).toEqual([box(tile).className.replace('shaped', ''), {}, false]);
  }
});

test('the box itself has no colour and no line: what lies under all of it has those of the tile, whatever state it is in, and the shape', () => {
  expect(saidFor(':host .tile.free.shaped')).toContain('background: transparent; box-shadow: none;');
  // a tile that asks attention is filled by a rule that nothing goes over otherwise
  expect(saidFor(':host([state="warn"]) .tile.free.shaped')).toBe('background: transparent !important; box-shadow: none !important;');
  // the colours of the tile stand in one value, for off, on and attention
  expect(saidFor('.shaped > .inside > .backdrop')).toContain('background: var(--_bg);');
  expect(saidFor('.shaped > .inside > :is(.backdrop, .trend), :host([state="unavailable"]) .shaped > .face.touch::before')).toBe('clip-path: var(--shape-tile, inset(0 round var(--tile-radius)));');
  // one that does not answer is only veiled within its shape
  expect(saidFor(':host([state="unavailable"]) .tile.free.shaped > .face.touch')).toBe('background: none;');
});

test('a tank in a row shows how full it is in its shape, as it does over the whole of the usual tile', () => {
  const [usual] = [...(customElements.get('mh-tank-tile') as unknown as { styles: unknown }).styles as unknown[]].flat(Infinity as 1).map((sheet) => (sheet as { cssText: string }).cssText).join('\n')
    .matchAll(/:host\(\[density="compact"\]\) \.tile \{ (background: linear-gradient[^}]*?) \}/g);
  expect(usual?.[1]).toContain('--_level');
  expect(saidFor(':host([density="compact"]) .tank.shaped > .inside > .backdrop')).toBe(usual![1]);
});

test('what is touched, and the ring of the focus with it, stays the whole tile', async () => {
  // nothing but the ground, a chart on it and a veil is ever cut
  const cut = rules.filter(({ said }) => /(?:clip-path|mask)\s*:/.test(said)).flatMap(({ selector }) => selector.split(/,(?![^(]*\))/)).map((selector) => selector.trim());
  expect(cut.length).toBeGreaterThan(0);
  expect(cut.filter((selector) => !/> \.inside > :is\(\.backdrop, \.trend\)$|> \.inside > \.backdrop$|> \.inside > \.trend$|> \.face\.touch::before$/.test(selector))).toEqual([]);
  expect(rules.filter(({ selector }) => /\.shaped(?:\.\w+)? > \.face\.touch$/.test(selector)).map(({ said }) => said)).toEqual(['background: none;']);
  const { tile } = await drawn(tileOf('light'), 'comfortable', cutTo('flower'));
  expect(inside(tile, '.face.touch').parentElement).toBe(box(tile));
});

test('what stands on a tile keeps to the widest room there is for it in the shape', async () => {
  const [left, top, right, bottom] = wideRoom('cookie-12', 56);
  const { tile } = await drawn(tileOf('switch'), 'compact', cutTo('cookie-12'));
  expect(roomOf(tile)).toMatchObject({ '--_from-left': `${left}%`, '--_from-top': `${top}%`, '--_from-right': `${right}%`, '--_from-bottom': `${bottom}%` });
  // with something to touch under its name, more of its height counts, so it is less wide
  const lamp = await drawn(widened(tileOf('light')), 'comfortable', cutTo('cookie-12'));
  expect(Number.parseFloat(roomOf(lamp.tile)['--_from-left']!)).toBeGreaterThan(left);
  const shade = await drawn(widened(tileOf('cover')), 'comfortable', cutTo('cookie-12'));
  expect([lamp.tile, shade.tile].map((own) => roomOf(own)['--_from-top'])).toEqual([wideRoom('cookie-12', 66), wideRoom('cookie-12', 70)].map(([, from]) => `${from}%`));
  // the round ends of a pill are as wide as it is high, however wide it is itself
  const pill = await drawn(tileOf('switch'), 'compact', cutTo('pill'));
  expect(roomOf(pill.tile)['--_from-left']).toMatch(/^min\(\d+%, calc\(var\(--tile-height\) \* 0\.\d+\)\)$/);
  // a tank on a phone has a bar under its words, and is higher for it
  const tank = await drawn(tileOf('tank'), 'phone', cutTo('pill'));
  expect(Number(/\* (0\.\d+)\)/.exec(roomOf(tank.tile)['--_from-left']!)![1])).toBeGreaterThan(Number(/\* (0\.\d+)\)/.exec(roomOf(pill.tile)['--_from-left']!)![1]) * 1.5);
  // of a drawing no more is known than the room that was measured in it
  const own = await drawn(tileOf('switch'), 'comfortable', DRAWN);
  expect(roomOf(own.tile)).toMatchObject({ '--_from-left': '10%', '--_from-top': '20%', '--_from-right': '30%', '--_from-bottom': '40%' });
  expect(box(own.tile).classList.contains('masked')).toBe(true);
});

test('the round ends of a pill of more rows are as wide as all of those, and follow while it is made higher', async () => {
  const tall = (own: TileCase, rows: 2 | 3): TileCase => ({ ...own, spec: { ...own.spec, rows } as TileSpec });
  const sideOf = (tile: HTMLElement): string => roomOf(tile)['--_from-left']!;
  const lamp = widened(tileOf('light'));
  const [one, two, three] = [await drawn(lamp, 'comfortable', cutTo('pill')), await drawn(tall(lamp, 2), 'comfortable', cutTo('pill')), await drawn(tall(lamp, 3), 'comfortable', cutTo('pill'))];
  const [, far, part] = /^min\((\d+)%, calc\(var\(--tile-height\) \* (0\.\d+)\)\)$/.exec(sideOf(one!.tile))!;
  expect(sideOf(two!.tile)).toBe(`min(${far}%, calc((var(--tile-height) * 2 + var(--tile-gap) * 1) * ${part}))`);
  expect(sideOf(three!.tile)).toBe(`min(${far}%, calc((var(--tile-height) * 3 + var(--tile-gap) * 2) * ${part}))`);
  Object.assign(one!.tile, { resizePreview: { cols: 2, rows: 2 } });
  await one!.tile.updateComplete;
  expect(sideOf(one!.tile)).toBe(sideOf(two!.tile));
  // on a phone and in a window every tile is as high as its words need
  for (const [density, props] of [['phone', {}], ['comfortable', { panel: true }]] as const) {
    const [plain, high] = [await drawn(lamp, density, cutTo('pill'), props), await drawn(tall(lamp, 2), density, cutTo('pill'), props)];
    expect(sideOf(high.tile), density).toBe(sideOf(plain.tile));
  }
});

test('that room is a grid whose rows count from the height of the tile, which a padding never does, and the line of the dashboard keeps to it too', () => {
  const grid = saidFor(':host .tile.free.shaped > .inside, :host .tile.free.shaped > .layer > .stands');
  expect(grid).toContain('padding: 0 !important;');
  expect(grid).toContain('grid-template: var(--_from-top) auto auto var(--_from-bottom) / var(--_left-side) minmax(0, 1fr) var(--_right-side);');
  expect(saidFor('.tile.free.shaped > .place > .held')).toContain('inset: var(--_from-top) var(--_right-side) var(--_from-bottom) var(--_left-side);');
});

test('the room follows another shape, and nothing of it is left without one', async () => {
  const { tile, ctx } = await drawn(tileOf('switch'), 'comfortable', cutTo('cookie-12'));
  const first = roomOf(tile);
  const to = async (style: StyleContext): Promise<Record<string, string>> => {
    tile.ctx = { ...ctx, style, box: boxFor(style) };
    await tile.updateComplete;
    return roomOf(tile);
  };
  const other = await to(cutTo('clover-4'));
  expect(Object.keys(other)).toEqual(Object.keys(first));
  expect(other).not.toEqual(first);
  expect(await to(NO_STYLE)).toEqual({});
  expect([box(tile).classList.contains('free'), tile.getAttribute('style') ?? '']).toEqual([false, '']);
});

test('a real state stands on the plain ground of the dashboard in the shape, for a lock as for a sensor', async () => {
  const { tile } = await drawn(tileOf('guard'), 'comfortable', cutTo('flower'));
  expect(isShaped(tile)).toBe(true);
  const line = inside(tile, '.layer > .stands .front > .pill');
  expect(line.textContent!.trim()).not.toBe('');
  expect(rules.filter(({ selector, said }) => selector.includes('.shaped') && selector.endsWith('.pill') && /background|color/.test(said))).toEqual([]);
});

test('in alarm it is the usual tile with the usual corners, and after that it has its shape again', async () => {
  vi.useFakeTimers();
  const own = tileOf('sensor', { limits: { measure_temperature: { warn: { above: 20 }, alarm: { above: 30 } } } } as Partial<TileSpec>);
  const fake = fakeContext([own.device!]);
  const style = cutTo('clover-4');
  Object.assign(fake.ctx, { box: boxFor(style), style });
  fake.smart.watch({ tiles: [{ spec: own.spec, sectionId: 'own:a' }], sections: [] });
  const tile = createTile(own.spec, fake.ctx, 'comfortable') as TileElement;
  document.body.append(tile);
  await tile.updateComplete;
  const room = roomOf(tile);
  expect([isShaped(tile), Object.keys(room).length > 0]).toEqual([true, true]);
  const to = async (value: number): Promise<void> => {
    fake.store.apply({ type: 'capability', deviceId: 'weather', capabilityId: 'measure_temperature', value, at: null });
    fake.flush();
    vi.advanceTimersByTime(HOLD_MS);
    await tile.updateComplete;
  };
  await to(31);
  expect([tile.state, tile.shadowRoot!.querySelector('.shaped, .free, .inside'), roomOf(tile)]).toEqual(['danger', null, {}]);
  // attention: the line and the mark of the dashboard, around the whole tile
  await to(22);
  expect([isShaped(tile), tile.shadowRoot!.querySelector('.tile > .layer.warned') !== null, roomOf(tile)]).toEqual([true, true, room]);
  expect(inside(tile, '.layer .attention').textContent!.trim()).not.toBe('');
  await to(12);
  expect([isShaped(tile), tile.shadowRoot!.querySelector('.layer.warned'), roomOf(tile)]).toEqual([true, null, room]);
});

test('a kind whose words do not fit is the usual tile under this shape only, and has nothing of it', async () => {
  const [cookie, flower] = [cutTo('cookie-12'), cutTo('flower')];
  const { tile } = await drawn(tileOf('light'), 'comfortable', cookie);
  const fell = new Set([keyOf(tile)]);
  const plain = await drawn(tileOf('light'), 'comfortable', cookie, {}, { fell });
  expect([plain.tile.shadowRoot!.querySelector('.shaped, .free'), roomOf(plain.tile)]).toEqual([null, {}]);
  expect(isShaped((await drawn(tileOf('switch'), 'comfortable', cookie, {}, { fell })).tile)).toBe(true);
  expect(isShaped((await drawn(tileOf('light'), 'comfortable', flower, {}, { fell })).tile)).toBe(true);
});

test('while it is arranged its handles are where they always are, and the ring lies around the whole tile', async () => {
  const { tile } = await drawn(tileOf('light'), 'comfortable', cutTo('flower'), { editing: true });
  expect(isShaped(tile)).toBe(true);
  expect(inside(tile, '.grip').parentElement).toBe(box(tile));
  expect(inside(tile, '.layer > .resize').parentElement!.parentElement).toBe(box(tile));
  const moved = /(?:^|\s|;)(?:top|right|bottom|left|inset|width|height|transform)\s*:/;
  expect(rules.filter(({ selector, said }) => selector.includes('.shaped') && /\.(?:grip|resize)\)?$/.test(selector) && moved.test(said))).toEqual([]);
  expect(saidFor(':host([editing]) .tile.free > .layer')).toBe('box-shadow: inset 0 0 0 var(--edit-ring-width) var(--edit-tile-ring);');
});

// ----- how it comes out -----

const PLAIN_GROUND: Partial<CSSStyleDeclaration> = { maskImage: 'none', webkitMaskImage: 'none', backgroundColor: 'rgb(255, 255, 255)', backgroundImage: 'none', opacity: '1' };
type Place = [left: number, top: number, width: number, height: number];
/** A screen on which a tile is 240 by 112 with its words where the test says. */
function screen(words: Place | ((element: Element) => Place), clip = 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)', which = '.inside .name') {
  const wordsOf = typeof words === 'function' ? words : () => words;
  const placeOf = (element: Element): Place => (element.matches('.tile, .inside, .backdrop, .stands') ? [0, 0, 240, 112] : element.matches(which) ? wordsOf(element) : [0, 0, 0, 0]);
  const rect = ([left, top, width, height]: Place): DOMRect => ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) { return rect(placeOf(this)); });
  vi.spyOn(Range.prototype, 'getClientRects').mockImplementation(function (this: Range) {
    const { startContainer: from } = this;
    return [rect(placeOf(from instanceof Element ? from : from.parentElement!))] as unknown as DOMRectList;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return placeOf(this)[2]; });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return placeOf(this)[3]; });
  // the page of a test goes round in circles the first time it is asked for a value that was made of the same one further out
  const real = (element: Element): CSSStyleDeclaration => {
    const own = getComputedStyle(element);
    try { void own.overflow; } catch { /* the second time it knows */ }
    return own;
  };
  const { getComputedStyle } = window;
  // it knows no shapes either: how the ground of a tile is cut is said here
  vi.stubGlobal('getComputedStyle', (element: Element) => (element.matches('.backdrop') ? { ...PLAIN_GROUND, clipPath: clip } as CSSStyleDeclaration : real(element)));
  const frames = new Map<number, FrameRequestCallback>();
  let last = 0;
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => { last += 1; frames.set(last, run); return last; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
  return (): void => { const now = [...frames.values()]; frames.clear(); for (const run of now) run(0); };
}

test('words beside the shape are told, so that this kind is drawn the usual way', async () => {
  for (const [words, found] of [[[80, 45, 80, 18], 'ok'], [[10, 10, 80, 18], 'outside']] as const) {
    const frame = screen([...words]);
    const report = vi.fn();
    const { tile } = await drawn(tileOf('switch'), 'comfortable', cutTo('diamond'), {}, { report });
    frame();
    expect(report.mock.calls, words.join()).toEqual([[keyOf(tile), 'switch', found]]);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    tile.remove();
  }
});

test('of two that are as large, the one with the longer value counts as well, whichever is there first; and so does a value that grows', async () => {
  const meter = (id: string, value: number): TileCase => {
    const own = tileOf('sensor');
    return { ...own, device: { ...own.device!, id, capabilities: { ...own.device!.capabilities, measure_temperature: { ...own.device!.capabilities['measure_temperature']!, value } } }, spec: { ...own.spec, id, deviceId: id } as TileSpec };
  };
  const [short, long] = [21, 1234568];
  // twenty pixels for a letter, in the middle
  const wideOf = (element: Element): number => 20 * element.textContent!.trim().length;
  const placed = (element: Element): Place => [120 - wideOf(element) / 2, 40, wideOf(element), 24];
  const letters = (): (() => void) => {
    const frame = screen(placed, undefined, '.inside .value');
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.matches('.value') ? wideOf(this) : 0; });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.matches('.tile, .inside, .stands') ? 240 : this.matches('.head') ? 160 : 0; });
    return frame;
  };
  for (const [first, second, found] of [[short, long, ['ok', 'outside']], [long, short, ['outside']]] as const) {
    const frame = letters();
    const report = vi.fn();
    for (const [id, value] of [['a', first], ['b', second]] as const) {
      await drawn(meter(id, value), 'comfortable', cutTo('diamond'), {}, { report });
      frame();
    }
    expect(report.mock.calls.map(([, , own]) => own as string), String(first)).toEqual(found);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  }
  const frame = letters();
  const report = vi.fn();
  const { tile, store, flush } = await drawn(meter('a', short), 'comfortable', cutTo('diamond'), {}, { report });
  frame();
  store.apply({ type: 'capability', deviceId: 'a', capabilityId: 'measure_temperature', value: long, at: null });
  flush();
  await tile.updateComplete;
  frame();
  expect(report.mock.calls.map(([, , own]) => own as string)).toEqual(['ok', 'outside']);
});

test('own CSS that cuts the ground of a tile in another way goes before the shape of the theme, also where that is a drawing', async () => {
  // a shape is a value of a rule within the tile: own CSS, from outside of it, goes over that by itself. A drawing is no such value
  expect(rules.filter(({ selector, said }) => selector.includes('.shaped') && /clip-path[^;]*!important/.test(said))).toEqual([]);
  const masks = rules.filter(({ said }) => said.includes('--shape-tile-mask')).flatMap(({ selector }) => selector.split(/,(?![^(]*\))/)).filter((selector) => /\.backdrop/.test(selector));
  expect(masks.map((selector) => selector.trim())).toEqual([':host(:not([own-cut])) .masked > .inside > .backdrop']);
  const cutBy = async (clip: string, style: StyleContext, extra: Partial<BoxContext>): Promise<boolean> => {
    screen([80, 45, 80, 18], clip);
    const { tile } = await drawn(tileOf('switch'), 'comfortable', style, {}, extra);
    const cut = tile.hasAttribute('own-cut');
    // and gone with that CSS
    tile.ctx = { ...tile.ctx, style: cutTo('pill'), box: boxFor(cutTo('pill')) };
    await tile.updateComplete;
    expect(tile.hasAttribute('own-cut')).toBe(false);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    tile.remove();
    return cut;
  };
  expect(await cutBy('inset(0px round 20px)', DRAWN, { version: 2 })).toBe(true);
  expect(await cutBy('none', DRAWN, { version: 2 })).toBe(false);
  expect(await cutBy('inset(0px round 20px)', cutTo('flower'), { version: 2 })).toBe(false);
});
