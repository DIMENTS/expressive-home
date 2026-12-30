// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import { HOLD_MS } from '../../../src/smart/clock';
import type { FreePlaces } from '../../../src/theme/css/free-places';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import type { ShownDensity } from '../../../src/theme/types';
import type { BoxContext } from '../../../src/ui/app/context';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import { HOLD_DIM_MS } from '../../../src/ui/parts/hold-dim';
import { controlsIn } from '../../../src/ui/parts/inside-measure';
import { LONG_PRESS_MS } from '../../../src/ui/parts/long-press';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import { freeTileStyles, type TileElement } from '../../../src/ui/tiles/tile-base';
import { cap, device } from '../../helpers/build';
import { everyTile, TILE_KINDS, tileOf, type TileCase, type TileKind } from '../../helpers/every-tile';
import { inside, key, record } from '../../helpers/mount';
import { structure } from '../../helpers/structure';
import { turn } from '../../helpers/turn';
import { fakeContext } from '../../helpers/ui-context';

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 5, 15, 12, 34), toFake: ['Date'] }); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const DENSITIES: readonly ShownDensity[] = ['comfortable', 'compact', 'phone'];
const flow = { id: 'flow', name: 'Alles uit', kind: 'flow' as const, startable: true };

/** Own CSS that draws the inside of these kinds of tiles. */
const freeing = (tile: FreePlaces['tile'], extra: Partial<BoxContext> = {}): BoxContext => ({ ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, free: { ...NOTHING_FREE, tile }, ...extra });
const ALL = freeing('all');

type Fake = ReturnType<typeof fakeContext>;
/** A tile on the page, drawn; with `box` as own CSS says it. */
async function drawn({ device: own, spec }: TileCase, density: ShownDensity, props: Partial<TileElement> = {}, box?: BoxContext): Promise<{ tile: TileElement } & Fake> {
  const fake = fakeContext(own ? [own] : [], {}, [flow]);
  if (box) fake.ctx.box = box;
  const tile = Object.assign(createTile(spec, fake.ctx, density) as TileElement, props);
  document.body.append(tile);
  await tile.updateComplete;
  return { tile, ...fake };
}

/** Wide everywhere, also on a phone. */
const widened = ({ spec, ...own }: TileCase): TileCase => ({
  ...own, spec: { ...spec, size: 'wide', ...(spec.kind === 'flow' ? { cols: 2 } : spec.kind === 'multi' ? {} : { phoneSize: 'wide' }) } as TileSpec,
});

test('without own CSS every kind of tile is built as it always was', async () => {
  const lines: string[] = [];
  const note = async (what: string, own: TileCase, density: ShownDensity, props: Partial<TileElement> = {}): Promise<void> => {
    const { tile } = await drawn(own, density, props);
    lines.push(`${own.kind} ${density} ${what}: ${structure(tile)}`);
    tile.remove();
  };
  for (const own of everyTile()) {
    for (const density of DENSITIES) {
      await note('single', own, density);
      await note('wide', widened(own), density);
    }
    await note('wide, editing', widened(own), 'comfortable', { editing: true });
    await note('two rows', { ...own, spec: { ...widened(own).spec, rows: 2 } as TileSpec }, 'compact');
    if (own.device) await note('wide, away', { ...own, device: { ...own.device, available: false }, spec: widened(own).spec }, 'comfortable');
  }
  // the file beside this test holds what stands on every dashboard now: when it differs, the code changed that; do not write it anew
  await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('fixtures/plain-tiles.snap.txt');
});

// ----- an inside that own CSS draws -----

/** The kinds that are drawn as always, whatever own CSS says. */
const NEVER: readonly TileKind[] = ['widget'];
/** The others with a device; a flow button is one real button over what is drawn, a camera has its picture there, and both have tests of their own. */
const FREE = TILE_KINDS.filter((kind) => !NEVER.includes(kind) && kind !== 'flow' && kind !== 'camera');
const isFree = (tile: Element): boolean => tile.shadowRoot!.querySelector('.inside') !== null;
const parts = (element: Element): string[] => (element.getAttribute('part') ?? '').split(' ').filter(Boolean);
const box = (tile: Element): HTMLElement => inside(tile, '.tile');
const face = (tile: Element): HTMLElement => inside(tile, '[role="button"]');

/** What someone can touch or reach with Tab, in that order: its tag and what it is called. */
const reached = (tile: Element): string[] => [...tile.shadowRoot!.querySelectorAll('button, [tabindex], mh-slider, mh-hold-button, mh-stepper')]
  .filter((element) => !element.closest('[inert]')).map((element) => `${element.localName} ${element.getAttribute('aria-label') ?? element.getAttribute('label') ?? element.getAttribute('less')}`);

/** Every kind that can be free, single and wide, in every density. */
async function everyFree(look: (own: TileCase, density: ShownDensity, free: TileElement, plain: TileElement) => void, props: Partial<TileElement> = {}): Promise<void> {
  for (const kind of FREE) {
    for (const own of [tileOf(kind), widened(tileOf(kind))]) {
      for (const density of DENSITIES) {
        const { tile: plain } = await drawn(own, density, props);
        const { tile: free } = await drawn(own, density, props, ALL);
        look(own, density, free, plain);
        plain.remove();
        free.remove();
        // they are let go of here, and not all together at the end
        await turn();
      }
    }
  }
}

test('a free tile: its inside, then what is touched, then its controls, then the layer of the dashboard', async () => {
  await everyFree((own, density, free) => {
    const at = `${own.kind} ${density}`;
    const [first, second, ...rest] = [...box(free).children];
    expect(box(free).classList.contains('free'), at).toBe(true);
    expect([first!.className, first!.getAttribute('aria-hidden')], at).toEqual(['outer inside', 'true']);
    expect(parts(first!), at).toEqual(expect.arrayContaining(['tile-inside', 'free', `kind-${own.kind}`]));
    expect(second!.getAttribute('role'), at).toBe('button');
    expect(second!.childElementCount, at).toBe(0);
    const more = rest.findIndex((element) => element.matches('.more'));
    const controls = rest.findIndex((element) => element.querySelector('[part~="tile-controls"]'));
    expect(controls, at).toBeLessThan(more);
    expect([more, rest.length - 1], at).toEqual([rest.length - 2, rest.findIndex((element) => element.matches('.layer'))]);
  });
});

test('every part of a free inside says that it is free, of what kind and in what state it is', async () => {
  await everyFree((own, density, free) => {
    const at = `${own.kind} ${density}`;
    const within = [...inside(free, '.inside').querySelectorAll('[part]')];
    const names = within.map((element) => parts(element)[0]);
    for (const name of ['tile-backdrop', 'tile-head', 'tile-text', 'tile-name']) expect(names, `${at} ${name}`).toContain(name);
    expect(names.includes('tile-icon'), at).toBe(own.kind !== 'tank');
    // of what has a real state to say, that what it says besides
    const besides = ['appliance', 'charger', 'car', 'mower', 'fridge', 'cooking'].includes(own.kind);
    expect(names.filter((name) => name === 'tile-value'), at).toHaveLength(own.kind === 'multi' ? 3 : besides || ['sensor', 'tank'].includes(own.kind) ? 1 : 0);
    expect(names.includes('tile-state'), at).toBe(!besides && !['guard', 'sensor', 'multi'].includes(own.kind));
    const state = parts(box(free))[1]!;
    for (const element of [inside(free, '.inside'), ...within]) expect(parts(element).slice(1), `${at} ${parts(element)[0]}`).toEqual([state, ...(free.wide ? ['wide'] : []), 'free', `kind-${own.kind}`]);
    // the box itself is as it always is: own CSS reaches it with the lists it always had
    expect(parts(box(free)), at).not.toContain('free');
  });
});

test('no rule for a tile that own CSS draws reaches anything of a plain one', async () => {
  const rules = freeTileStyles.cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...rules.matchAll(/([^{}]+)\{[^{}]*\}/g)].map(([, selector]) => selector!.trim().replace(/:host\((?:[^()]|\([^()]*\))*\)\s*/g, '').replace(/::before/g, ''));
  expect(selectors.length).toBeGreaterThan(30);
  for (const own of everyTile()) {
    for (const size of own.kind === 'multi' ? ['wide'] : ['single', 'wide']) {
      const { tile } = await drawn({ ...own, spec: { ...own.spec, size } as TileSpec }, 'comfortable');
      expect(tile.shadowRoot!.childElementCount, own.kind).toBeGreaterThan(0);
      expect(selectors.filter((selector) => tile.shadowRoot!.querySelector(selector)), `${own.kind} ${size}`).toEqual([]);
      tile.remove();
    }
  }
});

/** The real state that the dashboard says on a free tile, where the plain one leaves it out. */
const MORE: Partial<Record<TileKind, string>> = { car: ', Op slot', fridge: ', Deur dicht', cooking: ', Aan' };

test('what is touched says of itself what the plain tile says, and the real state where that has none', async () => {
  const said = (tile: Element): Record<string, string> => Object.fromEntries([...face(tile).attributes].filter(({ name }) => name !== 'class').map(({ name, value }) => [name, value]));
  await everyFree((own, density, free, plain) => {
    const before = said(plain);
    expect(said(free), `${own.kind} ${density}`).toEqual({ ...before, 'aria-label': `${before['aria-label']}${MORE[own.kind] ?? ''}` });
  });
  await everyFree((own, density, free, plain) => expect(said(free), `${own.kind} ${density}`).toEqual(said(plain)), { editing: true });
});

test('Tab comes past the same in the same order, and nothing that is touched is inside', async () => {
  const look = (more: typeof MORE) => (own: TileCase, density: ShownDensity, free: TileElement, plain: TileElement): void => {
    const at = `${own.kind} ${density}`;
    const [touched, ...others] = reached(plain);
    expect(reached(free), at).toEqual([`${touched}${more[own.kind] ?? ''}`, ...others]);
    expect(inside(free, '.inside').querySelector('button, [tabindex], [role="button"], mh-slider, mh-hold-button, mh-stepper, .controls'), at).toBeNull();
    const controls = [...free.shadowRoot!.querySelectorAll('[part~="tile-controls"]')];
    const beside = plain.shadowRoot!.querySelector('mh-slider, .controls');
    expect(controls, at).toHaveLength(beside ? 1 : 0);
    if (beside) expect(parts(controls[0]!), at).toEqual(['tile-controls', parts(box(free))[1], 'wide', 'free', `kind-${own.kind}`]);
  };
  await everyFree(look(MORE));
  await everyFree(look({}), { editing: true });
});

test('what keeps the size of the plain tile cannot be seen, heard, touched or named', async () => {
  await everyFree((own, density, free, plain) => {
    const at = `${own.kind} ${density}`;
    const kept = [...free.shadowRoot!.querySelectorAll('.keep')];
    expect(kept.length, at).toBeGreaterThan(0);
    for (const keep of kept) {
      expect([keep.hasAttribute('inert'), keep.getAttribute('aria-hidden')], at).toEqual([true, 'true']);
      expect(keep.querySelector('[part], [exportparts], .trend'), at).toBeNull();
    }
    // together they hold what gives the plain tile its size
    const names = (root: ParentNode): string[] => [...root.querySelectorAll('.head, .name, .state, .value, .bar, .cells, .controls, mh-slider')].map((element) => element.className || element.localName);
    expect(kept.flatMap(names), at).toEqual(names(plain.shadowRoot!));
  });
});

test('own CSS that frees one kind leaves the others as they are', async () => {
  for (const own of everyTile()) {
    const { tile } = await drawn(own, 'comfortable', {}, freeing(['light']));
    expect(isFree(tile), own.kind).toBe(own.kind === 'light');
  }
});

test('what holds a real state among more, and a device that is gone, stay plain', async () => {
  const same = async (own: TileCase, props: Partial<TileElement> = {}): Promise<void> => {
    const { tile: plain } = await drawn(own, 'comfortable', props, freeing([]));
    const { tile } = await drawn(own, 'comfortable', props, ALL);
    expect(structure(tile), own.kind).toBe(structure(plain));
    expect(isFree(tile), own.kind).toBe(false);
  };
  const porch = device({ id: 'porch', name: 'Portaal', caps: [cap('measure_temperature', { value: 11, units: '°C' }), cap('alarm_contact', { type: 'boolean', value: true })] });
  await same({ kind: 'multi', device: porch, spec: { kind: 'multi', id: 't-porch', deviceId: 'porch', size: 'wide', capabilityIds: ['measure_temperature', 'alarm_contact'] } });
  await same({ ...tileOf('light'), device: null });
});

test('a tile that is hidden now is plain while the dashboard is arranged, and free again when it shows', async () => {
  const own = tileOf('light', { show: [{ value: { deviceId: 'lamp', capabilityId: 'onoff' }, is: false }] } as Partial<TileSpec>);
  const fake = fakeContext([own.device!]);
  fake.ctx.box = ALL;
  fake.smart.watch({ tiles: [{ spec: own.spec, sectionId: 'own:a' }], sections: [] });
  const tile = Object.assign(createTile(own.spec, fake.ctx, 'comfortable') as TileElement, { editing: true });
  document.body.append(tile);
  await tile.updateComplete;
  expect([tile.concealed, isFree(tile)]).toEqual([true, false]);
  expect(inside(tile, '.concealed').textContent).toContain('Nu verborgen');
  fake.store.apply({ type: 'capability', deviceId: 'lamp', capabilityId: 'onoff', value: false, at: null });
  fake.flush();
  await tile.updateComplete;
  expect([tile.concealed, isFree(tile)]).toEqual([false, true]);
});

test('a kind that fell back under this CSS, in this density and size, is plain from the first drawing', async () => {
  const { tile } = await drawn(tileOf('light'), 'comfortable', {}, ALL);
  const { insideKey } = tile as unknown as { insideKey: string };
  expect(insideKey).toMatch(/^text comfortable light /);
  const fell = freeing('all', { fell: new Set([insideKey]) });
  expect(isFree((await drawn(tileOf('light'), 'comfortable', {}, fell)).tile)).toBe(false);
  expect(isFree((await drawn(widened(tileOf('light')), 'comfortable', {}, fell)).tile)).toBe(true);
  expect(isFree((await drawn(tileOf('light'), 'compact', {}, fell)).tile)).toBe(true);
  expect(isFree((await drawn(tileOf('switch'), 'comfortable', {}, fell)).tile)).toBe(true);
});

test('in alarm the whole tile is the plain one, and after it the inside is back', async () => {
  vi.useFakeTimers();
  const own = tileOf('sensor', { limits: { measure_temperature: { alarm: { above: 30 } } } } as Partial<TileSpec>);
  const fake = fakeContext([own.device!]);
  fake.ctx.box = ALL;
  fake.smart.watch({ tiles: [{ spec: own.spec, sectionId: 'own:a' }], sections: [] });
  const tile = createTile(own.spec, fake.ctx, 'comfortable') as TileElement;
  document.body.append(tile);
  await tile.updateComplete;
  expect(isFree(tile)).toBe(true);
  const to = async (value: number): Promise<void> => {
    fake.store.apply({ type: 'capability', deviceId: 'weather', capabilityId: 'measure_temperature', value, at: null });
    fake.flush();
    vi.advanceTimersByTime(HOLD_MS);
    await tile.updateComplete;
  };
  await to(31);
  expect([tile.state, isFree(tile), inside(tile, '.face .name').textContent]).toEqual(['danger', false, 'Buiten']);
  await to(12);
  expect([tile.state, isFree(tile)]).toEqual(['neutral', true]);
});

test('a state line too narrow for why gets shorter where the plain tile has it as well, so the size stays that of the plain tile', async () => {
  const own = tileOf('sensor', { limits: { measure_temperature: { warn: { above: 5 } } } } as Partial<TileSpec>);
  const wide = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollWidth')!;
  // own CSS gives the line all the room it wants; in the unseen copy it does not fit
  Object.defineProperty(Element.prototype, 'scrollWidth', { configurable: true, get(this: Element) { return this.closest('.keep') ? 2 : 0; } });
  try {
    const fake = fakeContext([own.device!]);
    fake.ctx.box = ALL;
    fake.smart.watch({ tiles: [{ spec: own.spec, sectionId: 'own:a' }], sections: [] });
    const tile = createTile(own.spec, fake.ctx, 'comfortable') as TileElement;
    document.body.append(tile);
    for (let i = 0; i < 3; i += 1) await tile.updateComplete;
    const lines = [...tile.shadowRoot!.querySelectorAll('.said')].map((line) => [line.closest('.keep') ? 'unseen' : 'layer', line.textContent]);
    // and what the layer says has room of its own
    expect(lines).toEqual([['unseen', 'boven 5 °C'], ['layer', 'measure_temperature · boven 5 °C']]);
  } finally {
    Object.defineProperty(Element.prototype, 'scrollWidth', wide);
  }
});

test('in a row the head beside the values is as wide as the plain tile has it, and only then is that measured', async () => {
  const observers: { told: ResizeObserverCallback; seen: Set<Element> }[] = [];
  vi.stubGlobal('ResizeObserver', class {
    private own: { told: ResizeObserverCallback; seen: Set<Element> };
    constructor(told: ResizeObserverCallback) { this.own = { told, seen: new Set() }; observers.push(this.own); }
    observe(target: Element) { this.own.seen.add(target); }
    unobserve(target: Element) { this.own.seen.delete(target); }
    disconnect() { this.own.seen.clear(); }
  });
  const kept = (tile: Element): Element | null => tile.shadowRoot!.querySelector('.keep > .face');
  const watching = (target: Element | null) => observers.filter(({ seen }) => target !== null && seen.has(target));
  const { tile, ctx } = await drawn(tileOf('multi'), 'compact', {}, ALL);
  const before = kept(tile);
  const [observer] = watching(before);
  observer!.told([{ contentRect: { width: 101.237 } } as ResizeObserverEntry], {} as ResizeObserver);
  expect(inside(tile, '.inside').style.getPropertyValue('--_face')).toBe('101.24px');
  tile.ctx = { ...ctx, box: freeing([]) };
  await tile.updateComplete;
  expect(watching(before)).toEqual([]);
  tile.ctx = { ...ctx, box: ALL };
  await tile.updateComplete;
  expect(watching(kept(tile))).toHaveLength(1);
  tile.remove();
  expect(watching(kept(tile))).toEqual([]);
  document.body.append(tile);
  await tile.updateComplete;
  expect(watching(kept(tile))).toHaveLength(1);
  tile.density = 'comfortable';
  await tile.updateComplete;
  expect(watching(kept(tile))).toEqual([]);
});

// ----- how it comes out -----

type Place = [left: number, top: number, width: number, height: number];
/**
 * A screen on which a tile is 240 by 112, with its slider under and the button of its window in the corner, where the
 * plain drawing has them; what own CSS moves stands where the test says. Pictures come when they are asked for.
 */
function screen() {
  const own: { box: Place; controls: Place } = { box: [0, 0, 240, 112], controls: [12, 72, 216, 28] };
  const placeOf = (element: Element): Place => {
    if (element.matches('.tile')) return own.box;
    if (element.matches('.more')) return [198, 6, 36, 36];
    if (element.matches('.inside, .inside *')) return element.matches('.inside, .backdrop') ? own.box : [60, 20, 80, 20];
    if (!element.matches('.over, .place, mh-slider')) return [0, 0, 0, 0];
    return element.closest('.keep') ? [12, 72, 216, 28] : own.controls;
  };
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [left, top, width, height] = placeOf(this);
    return { left, top, width, height, right: left + width, bottom: top + height } as DOMRect;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return placeOf(this)[2]; });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return placeOf(this)[3]; });
  const frames = new Map<number, FrameRequestCallback>();
  let last = 0;
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => { last += 1; frames.set(last, run); return last; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
  const observers: { told: ResizeObserverCallback; seen: Set<Element> }[] = [];
  vi.stubGlobal('ResizeObserver', class {
    private one: { told: ResizeObserverCallback; seen: Set<Element> };
    constructor(told: ResizeObserverCallback) { this.one = { told, seen: new Set() }; observers.push(this.one); }
    observe(target: Element) { this.one.seen.add(target); }
    unobserve(target: Element) { this.one.seen.delete(target); }
    disconnect() { this.one.seen.clear(); }
  });
  return {
    own, frames,
    frame: (): void => { const now = [...frames.values()]; frames.clear(); for (const run of now) run(0); },
    watched: (): Element[] => observers.flatMap(({ seen }) => [...seen]),
    resized: (target: Element): void => { for (const { told, seen } of observers) if (seen.has(target)) told([], {} as ResizeObserver); },
  };
}
const turns = async (): Promise<void> => { for (let turn = 0; turn < 5; turn += 1) await Promise.resolve(); };
/** What was told, without the key it was told under. */
const told = (report: ReturnType<typeof vi.fn>): unknown[] => report.mock.calls.map(([, kind, found]) => `${kind as string} ${found as string}`);

test('a free tile measures itself in the picture after it was drawn, and tells it once for all that are like it', async () => {
  const { frame } = screen();
  const report = vi.fn();
  const { tile } = await drawn(widened(tileOf('light')), 'comfortable', {}, freeing('all', { report }));
  expect(report).not.toHaveBeenCalled();
  frame();
  expect(report.mock.calls).toEqual([[(tile as unknown as { insideKey: string }).insideKey, 'light', 'ok']]);
  await drawn(widened(tileOf('light')), 'comfortable', {}, freeing('all', { report }));
  tile.requestUpdate();
  await tile.updateComplete;
  frame();
  expect(report).toHaveBeenCalledTimes(1);
  // one of another kind is another one
  await drawn(widened(tileOf('switch')), 'comfortable', {}, freeing('all', { report }));
  frame();
  expect(told(report)).toEqual(['light ok', 'switch ok']);
});

test('controls that own CSS pushes out of the tile, over each other or over the real state are told', async () => {
  const { own, frame } = screen();
  const found = async (kind: TileKind, place: Place): Promise<unknown> => {
    own.controls = place;
    const report = vi.fn();
    const { tile } = await drawn(widened(tileOf(kind)), 'comfortable', {}, freeing('all', { report }));
    frame();
    tile.remove();
    return told(report);
  };
  expect(await found('light', [12, 72, 216, 28])).toEqual(['light ok']);
  expect(await found('light', [12, 100, 216, 28])).toEqual(['light outside']);
  expect(await found('light', [150, 72, 216, 28])).toEqual(['light outside']);
  expect(await found('light', [12, 20, 216, 28])).toEqual(['light over-control']);
  expect(await found('light', [12, 72, 40, 28])).toEqual(['light small']);
});

test('it is measured again where it turns on or off, in other colours, and when the tile or its controls get another size', async () => {
  const { own, frame, resized } = screen();
  const report = vi.fn();
  const { tile, store, flush } = await drawn(widened(tileOf('light')), 'comfortable', {}, freeing('all', { report, house: false }));
  frame();
  const place = inside(tile, '.over');
  // off, the slider goes elsewhere
  own.controls = [12, 100, 216, 28];
  store.apply({ type: 'capability', deviceId: 'lamp', capabilityId: 'onoff', value: false, at: null });
  flush();
  await tile.updateComplete;
  frame();
  expect(told(report)).toEqual(['light ok', 'light outside']);

  const again = vi.fn();
  own.controls = [12, 72, 216, 28];
  tile.ctx = { ...tile.ctx, box: freeing('all', { report: again, house: false }) };
  await tile.updateComplete;
  frame();
  for (const [name, value] of [['color', 'rgb(0, 0, 0)'], ['background-color', 'rgb(10, 10, 10)']] as const) inside(tile, name === 'color' ? '.inside .name' : '.inside .backdrop').style.setProperty(name, value);
  document.documentElement.style.setProperty('--tile-bg', '#0a0a0a');
  await turns();
  frame();
  expect(told(again)).toEqual(['light ok', 'light unreadable']);
  document.documentElement.removeAttribute('style');
  for (const which of ['.inside .name', '.inside .backdrop']) inside(tile, which).removeAttribute('style');
  await turns();

  for (const [size, target] of [['box', box(tile)], ['controls', place]] as const) {
    const next = vi.fn();
    own.controls = [12, 72, 216, 28];
    own.box = [0, 0, 240, 112];
    tile.ctx = { ...tile.ctx, box: freeing('all', { report: next }) };
    await tile.updateComplete;
    frame();
    // the slider then goes elsewhere, as large as it was where only the tile is another size
    own.controls = [12, 100, 216, size === 'box' ? 28 : 40];
    if (size === 'box') own.box = [0, 0, 236, 112];
    resized(target);
    frame();
    expect(told(next), size).toEqual(['light ok', 'light outside']);
  }
});

test('a plain tile never measures: not one that own CSS leaves alone, one that fell back, one in alarm, nor while it is arranged', async () => {
  const { frame, frames, watched } = screen();
  const report = vi.fn();
  const { tile: free } = await drawn(widened(tileOf('light')), 'comfortable', {}, freeing('all', { report }));
  const { insideKey } = free as unknown as { insideKey: string };
  free.remove();
  const quiet = async (box: BoxContext, props: Partial<TileElement> = {}, own: TileCase = widened(tileOf('light'))): Promise<void> => {
    const { tile } = await drawn(own, 'comfortable', props, box);
    expect([watched(), frames.size]).toEqual([[], 0]);
    frame();
    tile.remove();
  };
  await quiet(freeing(['switch'], { report }));
  await quiet(freeing('all', { report, fell: new Set([insideKey]) }));
  await quiet(freeing('all', { report }), { editing: true });
  await quiet(freeing('all', { report }), {}, { ...widened(tileOf('guard')), device: device({ id: 'smoke', name: 'Rook', caps: [cap('alarm_smoke', { type: 'boolean', value: true })] }), spec: { ...widened(tileOf('guard')).spec, deviceId: 'smoke' } as TileSpec });
  expect(report).not.toHaveBeenCalled();
});

test('while a free tile is arranged only the width of its section is watched, for the letters of its name', async () => {
  const { frames, watched } = screen();
  const report = vi.fn();
  const section = document.body.appendChild(document.createElement('div'));
  const { tile } = await drawn(widened(tileOf('light')), 'comfortable', { editing: true }, freeing('all', { report }));
  section.attachShadow({ mode: 'open' }).append(tile);
  tile.requestUpdate();
  await tile.updateComplete;
  expect([watched(), frames.size]).toEqual([[section], 0]);
  tile.editing = false;
  await tile.updateComplete;
  expect(watched()).toContain(box(tile));
  expect(watched()).not.toContain(section);
  tile.remove();
  expect(watched()).toEqual([]);
  section.remove();
});

test('off the page nothing of a tile is watched or waited for, and back on it that begins anew', async () => {
  const { frame, frames, watched } = screen();
  const report = vi.fn();
  const { tile } = await drawn(widened(tileOf('light')), 'comfortable', {}, freeing('all', { report }));
  expect(watched()).toEqual(expect.arrayContaining([box(tile), inside(tile, '.over')]));
  expect(frames.size).toBe(1);
  tile.remove();
  expect([watched(), frames.size]).toEqual([[], 0]);
  // drawn once more while it is away
  tile.requestUpdate();
  await tile.updateComplete;
  expect([watched(), frames.size]).toEqual([[], 0]);
  document.body.append(tile);
  frame();
  expect(told(report)).toEqual(['light ok']);
  // own CSS went while it was away
  tile.remove();
  const { box: _gone, ...ctx } = tile.ctx;
  tile.ctx = ctx;
  document.body.append(tile);
  expect(frames.size).toBe(0);
  await tile.updateComplete;
  expect([watched(), frames.size]).toEqual([[], 0]);
});

test('under what it is kept says which controls there are, and not whether it is on', async () => {
  const keyOf = async (own: TileCase, density: ShownDensity = 'comfortable'): Promise<string> => {
    const { tile } = await drawn(own, density, {}, ALL);
    const { insideKey } = tile as unknown as { insideKey: string };
    tile.remove();
    return insideKey;
  };
  const turned = (kind: TileKind, value: boolean): TileCase => {
    const own = widened(tileOf(kind));
    own.device!.capabilities['onoff'] = { ...own.device!.capabilities['onoff']!, value };
    return own;
  };
  expect(await keyOf(turned('light', true))).toBe(await keyOf(turned('light', false)));
  // an oven that is off has only a button to turn it on, one that is on has its temperature
  expect(await keyOf(turned('cooking', true))).not.toBe(await keyOf(turned('cooking', false)));
  expect(await keyOf(tileOf('light'))).not.toBe(await keyOf(widened(tileOf('light'))));
  for (const kind of FREE) expect((await keyOf(widened(tileOf(kind)))).split(' '), kind).toHaveLength(4);
});

test('what is touched stands in the same order as its unseen copy, on every kind', async () => {
  const names = (within: Element | null): string[] => (within ? controlsIn(within) : []).map((element) => element.localName + (element.getAttribute('aria-label') ?? ''));
  for (const kind of FREE) {
    for (const density of DENSITIES) {
      const { tile } = await drawn(widened(tileOf(kind)), density, {}, ALL);
      await turns();
      const [controls, copies] = ['.held > .over', '.place > .keep'].map((which) => names(tile.shadowRoot!.querySelector(which)));
      expect(controls, `${kind} ${density}`).toEqual(copies);
      if (kind === 'light') expect(controls).toEqual(['mh-slider']);
      tile.remove();
    }
  }
});

// ----- what is done on it -----

const point = (target: Element, type: string, y: number): void => {
  target.dispatchEvent(new PointerEvent(type, { clientX: 10, clientY: y, pointerId: 1, isPrimary: true, button: 0, bubbles: true, composed: true, cancelable: true }));
};
/** Pressed where a finger would: on what is touched, in the box it belongs to. */
const GESTURES: Record<string, (tile: TileElement) => void> = {
  tap: (tile) => face(tile).click(),
  Enter: (tile) => { key(face(tile), 'Enter'); },
  space: (tile) => { key(face(tile), ' '); },
  held: (tile) => {
    point(face(tile), 'pointerdown', 400);
    vi.advanceTimersByTime(Math.max(LONG_PRESS_MS, HOLD_DIM_MS));
    point(face(tile), 'pointerup', 400);
    face(tile).click();
  },
  'held and swiped': (tile) => {
    point(face(tile), 'pointerdown', 400);
    vi.advanceTimersByTime(HOLD_DIM_MS);
    point(box(tile), 'pointermove', 459);
    vi.advanceTimersByTime(300);
    point(box(tile), 'pointerup', 459);
    face(tile).click();
  },
  menu: (tile) => { face(tile).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true })); },
  more: (tile) => tile.shadowRoot!.querySelector<HTMLElement>('.more')?.click(),
  slid: (tile) => {
    const slider = [...tile.shadowRoot!.querySelectorAll('mh-slider')].find((element) => !element.closest('.keep'));
    for (const type of ['slide', 'commit']) slider?.dispatchEvent(new CustomEvent(type, { detail: { fraction: 0.4 }, bubbles: true, composed: true }));
  },
};

test.each(Object.keys(GESTURES))('%s does what it does on the plain tile', async (name) => {
  vi.useRealTimers();
  let now = 5_000_000;
  const done = async (own: TileCase, props: Partial<TileElement>, box?: BoxContext): Promise<unknown[]> => {
    vi.useFakeTimers({ now: (now += 60_000), toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const { tile, actions } = await drawn(own, 'comfortable', props, box);
    const heard = ['tile-menu', 'tile-size', 'tile-flow', 'dim', 'confirm'].map((type) => record(tile, type));
    GESTURES[name]!(tile);
    vi.advanceTimersByTime(2000);
    const calls = Object.entries(actions).flatMap(([action, spy]) => (spy as ReturnType<typeof vi.fn>).mock.calls.map((args) => [action, ...args] as unknown));
    tile.remove();
    vi.useRealTimers();
    return [calls, heard];
  };
  let some = 0;
  for (const kind of FREE) {
    for (const own of [tileOf(kind), widened(tileOf(kind))]) {
      for (const props of [{}, { editing: true }]) {
        const plain = await done(own, props);
        expect(await done(own, props, ALL), `${kind} ${own.spec.size}`).toEqual(plain);
        if (JSON.stringify(plain) !== '[[],[[],[],[],[],[]]]') some += 1;
        await turn();
      }
    }
  }
  expect(some).toBeGreaterThan(0);
});

test('a tile that becomes free, or plain again, keeps the focus and goes on hearing how it is held', async () => {
  const { tile, ctx, actions } = await drawn(widened(tileOf('light')), 'comfortable');
  tile.focus();
  const touched = face(tile);
  expect(tile.shadowRoot!.activeElement).toBe(touched);
  for (const [own, free] of [[ALL, true], [PLAIN_BOX, false]] as const) {
    tile.ctx = { ...ctx, box: own };
    await tile.updateComplete;
    expect(isFree(tile)).toBe(free);
    expect(tile.shadowRoot!.activeElement).toBe(face(tile));
    face(tile).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true }));
  }
  expect(actions.openDevice).toHaveBeenCalledTimes(2);
});

test('the focus goes to what is touched, also after the handle for its size went', async () => {
  const own = tileOf('light', { size: 'wide', rows: 2 } as Partial<TileSpec>);
  const { tile } = await drawn(own, 'compact', { editing: true }, ALL);
  expect(isFree(tile)).toBe(true);
  tile.focus();
  expect(tile.shadowRoot!.activeElement).toBe(face(tile));
  const handle = inside(tile, '.layer [data-resize]');
  handle.focus();
  handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
  tile.spec = { ...own.spec, rows: undefined } as unknown as TileSpec;
  await tile.updateComplete;
  await tile.updateComplete;
  expect(tile.shadowRoot!.querySelector('[data-resize]')).toBeNull();
  expect(tile.shadowRoot!.activeElement).toBe(face(tile));
});

// ----- the line around a box -----

test('every tile says when the line around its box is shown, whoever draws its inside; without that nothing is on it', async () => {
  for (const own of everyTile()) {
    const { tile, ctx } = await drawn(own, 'comfortable');
    const shown = async (box: BoxContext) => { tile.ctx = { ...ctx, box }; await tile.updateComplete; return tile.hasAttribute('boxes'); };
    expect([own.kind, tile.hasAttribute('boxes'), await shown({ ...PLAIN_BOX, boxes: true }), await shown({ ...ALL, boxes: true }), await shown(ALL)]).toEqual([own.kind, false, true, true, false]);
    tile.remove();
  }
});

test('the line around the box of a tile: only where own CSS reaches a box, over whatever own CSS sets, and never over the ring of the focus or a camera that sees something', () => {
  const css = (createTile(tileOf('light').spec, fakeContext([]).ctx, 'comfortable').constructor as unknown as { styles: unknown }).styles;
  const text = ([css].flat(9) as { cssText?: string }[]).map((part) => part.cssText ?? '').join('\n');
  const rule = /:host\(\[boxes\]\) ([^{]+)\{([^}]+)\}/.exec(text)!;
  expect(rule[1]!.trim()).toBe('.tile[part~="tile"]:not(.motion, .tamper, :has(.face:focus-visible))');
  expect(rule[2]!.trim()).toBe('outline: var(--box-outline-width) dashed var(--box-outline-color) !important;');
});
