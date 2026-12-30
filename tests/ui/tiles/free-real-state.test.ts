// @vitest-environment happy-dom
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import type { Device } from '../../../src/homey/types';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import { WIDE } from '../../../src/theme/css/allowed';
import type { ShownDensity } from '../../../src/theme/types';
import type { BoxContext } from '../../../src/ui/app/context';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import { watchConditions } from '../../../src/ui/parts/own-conditions';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import { deviceTileStyles, freeTileStyles, type TileElement } from '../../../src/ui/tiles/tile-base';
import { cap, device } from '../../helpers/build';
import { guards } from '../../helpers/devices';
import { everyTile, tileOf, type TileCase } from '../../helpers/every-tile';
import { inside } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

const ALL: BoxContext = { ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, free: { ...NOTHING_FREE, tile: 'all' } };
const DENSITIES: readonly ShownDensity[] = ['comfortable', 'compact', 'phone'];

/** The kinds that are drawn as always, whatever own CSS says. */
const NEVER: readonly TileSpec['kind'][] = ['flow', 'camera', 'widget'];

/** A tile on the page, drawn: free, or with `box` as own CSS says it. */
async function drawn({ device: own, spec }: TileCase, props: Partial<TileElement> = {}, box: BoxContext = ALL, density: ShownDensity = 'comfortable'): Promise<{ tile: TileElement } & ReturnType<typeof fakeContext>> {
  const fake = fakeContext(own ? [own] : []);
  fake.ctx.box = box;
  fake.smart.watch({ tiles: [{ spec, sectionId: 'own:a' }], sections: [] });
  const tile = Object.assign(createTile(spec, fake.ctx, density) as TileElement, props);
  document.body.append(tile);
  await tile.updateComplete;
  return { tile, ...fake };
}

const of = (kind: TileSpec['kind'], own: Device, extra: Record<string, unknown> = {}): TileCase => ({ kind, device: structuredClone(own), spec: { kind, id: `t-${own.id}`, deviceId: own.id, size: 'single', ...extra } as TileSpec });
const flag = (id: string, value: boolean, deviceClass = 'sensor'): Device => device({ id: 'one', name: 'Achter', deviceClass, caps: [cap(id, { type: 'boolean', value })] });
const wide = ({ spec, ...own }: TileCase): TileCase => ({ ...own, spec: { ...spec, size: 'wide', phoneSize: 'wide' } as TileSpec });
const away = ({ device: own, ...rest }: TileCase): TileCase => ({ ...rest, device: { ...own!, available: false } });
/** The same with an almost empty battery. */
const empty = ({ device: own, ...rest }: TileCase): TileCase => {
  const low = cap('alarm_battery', { type: 'boolean', value: true });
  return { ...rest, device: { ...own!, capabilities: { ...own!.capabilities, [low.id]: low }, capabilityOrder: [...own!.capabilityOrder, low.id] } };
};

/** What says a state of its own, with its icon, its words, and what the tile says besides. */
const SAYS: readonly [name: string, own: TileCase, icon: string, text: string, besides: string][] = [
  ['alarm', tileOf('guard'), 'shield', 'Uit', ''],
  ['lock', of('guard', guards.lock), 'lock', 'Op slot', ''],
  ['garage door', of('guard', guards.garage), 'garage_home', 'Dicht', ''],
  ['loose lock', of('generic', flag('locked', false), { capabilityId: 'locked' }), 'lock_open', 'Van slot', ''],
  ['contact', of('sensor', flag('alarm_contact', true), { capabilityId: 'alarm_contact' }), 'door_open', 'Open', ''],
  ['motion', of('generic', flag('alarm_motion', true), { capabilityId: 'alarm_motion' }), 'sensors', 'Beweging', ''],
  ['car', tileOf('car'), 'lock', 'Op slot', '64% · 240 km'],
  ['fridge', tileOf('fridge'), 'door_front', 'Deur dicht', '4,2°'],
  ['charger', tileOf('charger'), 'ev_station', 'Laadt', '11 kW'],
  ['oven', tileOf('cooking'), 'oven_gen', 'Aan', 'Opwarmen · 142° → 180° · nog 25 min'],
  ['washing machine', tileOf('appliance'), 'local_laundry_service', 'Bezig', 'nog 42 min'],
];

const strip = (tile: Element): HTMLElement | null => tile.shadowRoot!.querySelector<HTMLElement>('.tile.free > .layer .strip');
const mark = (tile: Element): HTMLElement | null => tile.shadowRoot!.querySelector<HTMLElement>('.tile.free > .layer .mark');
const words = (element: Element | null): string => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const icons = (element: Element | null): string[] => [...element?.querySelectorAll('mh-icon') ?? []].map((icon) => icon.getAttribute('name')!);
const part = (tile: Element, name: string): HTMLElement[] => [...inside(tile, '.inside').querySelectorAll<HTMLElement>(`[part~="${name}"]`)];
const label = (tile: Element): string => inside(tile, '[role="button"]').getAttribute('aria-label')!;

test('the real state stands in the layer of the dashboard, and the inside does not say it again', async () => {
  for (const [name, own, icon, text, besides] of SAYS) {
    for (const each of [own, wide(own)]) {
      for (const density of DENSITIES) {
        const { tile } = await drawn(each, {}, ALL, density);
        const at = `${name} ${density}`;
        expect([at, words(strip(tile)), icons(strip(tile))]).toEqual([at, text, [icon]]);
        // out of reach of own CSS, and what is touched says it already
        for (let element = strip(tile)!; !element.matches('.layer'); element = element.parentElement!) expect([at, element.hasAttribute('part'), element.hasAttribute('exportparts')]).toEqual([at, false, false]);
        expect([at, [...strip(tile)!.attributes].map((attribute) => attribute.name)]).toEqual([at, ['class']]);
        expect(strip(tile)!.closest('[aria-hidden="true"]'), at).not.toBeNull();
        expect([at, part(tile, 'tile-state').length, part(tile, 'tile-value').map(words)]).toEqual([at, 0, besides ? [besides] : []]);
        tile.remove();
      }
    }
  }
});

test('what the tile says besides is there in whole pieces, each on the line or not at all', async () => {
  /** The pieces between which a line may break. */
  const pieces = (tile: Element, where: string): string[] => inside(tile, `${where} .besides`).textContent!.trim().split(/[ \n]+/).map((piece) => piece.replaceAll('\u00a0', ' '));
  for (const [name, own, , , besides] of SAYS.filter(([, , , , text]) => text !== '')) {
    for (const density of DENSITIES) {
      const { tile } = await drawn(own, {}, ALL, density);
      for (const where of ['.inside', '.stands']) {
        expect([name, density, pieces(tile, where)]).toEqual([name, density, besides.split(' · ').map((piece, at) => (at > 0 ? `· ${piece}` : piece))]);
      }
      tile.remove();
    }
  }
  // a state in words may end after any of them, but for a number in it
  const pump = device({ id: 'pump', name: 'Pomp', deviceClass: 'socket', caps: [cap('onoff', { type: 'boolean', setable: true, value: true }), cap('measure_power', { value: 1800, units: 'W' })] });
  const { tile } = await drawn(empty(of('switch', pump, { onoffCapabilityId: 'onoff', detailCapabilityId: 'measure_power' })));
  expect([pieces(tile, '.inside'), inside(tile, '.inside .besides').className]).toEqual([['Aan', '· 1,8 kW'], 'besides in-words']);
  const css = freeTileStyles.cssText;
  // beside why a limit of it is passed there is not much room for it: whole or not there
  const { tile: tank } = await drawn(tileOf('tank', { limits: { level: { warn: { below: 75 } } } } as Partial<TileSpec>), {}, ALL, 'phone');
  expect(inside(tank, '.inside .besides').className).toBe('besides');
  // the dots of a browser would take the end of a number for themselves
  expect(css).toMatch(/@supports \(max-height: 1lh\) \{ \.besides:not\(\.in-words\) \{ display: block; max-height: 1lh; \} \}/);
});

test('a value that is not whole beside the line of the dashboard stands over the name where there is room, and else not at all', async () => {
  const watching = watchers();
  const highOf = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight')!;
  onTestFinished(() => { Object.defineProperty(Element.prototype, 'scrollHeight', highOf); });
  let needs = 40;
  Object.defineProperty(Element.prototype, 'scrollHeight', { configurable: true, get(this: Element) { return this.matches('.inside .besides') ? needs : 0; } });
  const at: Record<string, DOMRect> = {};
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.matches('.tile')) return new DOMRect(0, 0, 155, 234);
    if (this.matches('.inside .besides')) return at['value']!;
    if (this.matches('.inside .icon')) return at['icon']!;
    if (this.matches('.inside .name')) return at['name']!;
    if (this.matches('.inside .second')) return new DOMRect(14, 202, 127, 18);
    return new DOMRect(0, 0, 0, 0);
  });
  const placed = async (own: TileCase, density: ShownDensity, value: DOMRect, icon = new DOMRect(14, 14, 40, 40), name = new DOMRect(14, 182, 90, 20)): Promise<boolean> => {
    Object.assign(at, { value, icon, name });
    const { tile } = await drawn(own, {}, ALL, density);
    for (const { told } of watching(inside(tile, '.layer'))) told([], null as unknown as ResizeObserver);
    const above = tile.hasAttribute('above');
    if (above) expect(inside(tile, '.inside').style.getPropertyValue('--_up')).toBe('20px');
    tile.remove();
    return above;
  };
  const free = new DOMRect(14, 160, 70, 18);
  for (const density of ['comfortable', 'compact'] as const) expect([density, await placed(tileOf('appliance'), density, free)]).toEqual([density, true]);
  // over the icon, or out of the tile
  expect(await placed(tileOf('appliance'), 'comfortable', new DOMRect(14, 42, 70, 18))).toBe(false);
  expect(await placed(tileOf('appliance'), 'compact', new DOMRect(58, -6, 70, 18))).toBe(false);
  // where own CSS has the name somewhere else
  expect(await placed(tileOf('appliance'), 'comfortable', free, undefined, new DOMRect(14, 210, 90, 20))).toBe(false);
  // on a phone it has a line under it already, and a state in words is no value
  expect(await placed(tileOf('appliance'), 'phone', free)).toBe(false);
  expect(await placed(empty(tileOf('light')), 'comfortable', free)).toBe(false);
  // it is whole where it stands
  needs = 0;
  expect(await placed(tileOf('appliance'), 'comfortable', free)).toBe(false);
  expect(freeTileStyles.cssText).toMatch(/:host\(\[above\]\) \.inside \.besides\s*\{ position: absolute; align-self: flex-start; margin-top: calc\(-1 \* var\(--_up\)\);/);
  // what own CSS puts somewhere in the tile counts from where it did
  expect(freeTileStyles.cssText).not.toMatch(/:host\(\[above\]\)[^{]*\.text\s*\{/);
});

test('the icon is that of the state, whatever the tile was given', async () => {
  const { tile } = await drawn(of('guard', guards.lock, { icon: 'home' }));
  expect([icons(strip(tile)), icons(part(tile, 'tile-icon')[0]!)]).toEqual([['lock'], ['home']]);
});

test('a tile without such a state has no strip, and says its own state inside', async () => {
  for (const own of everyTile()) {
    const { tile } = await drawn(own);
    const says = ['guard', 'car', 'fridge', 'charger', 'mower', 'cooking', 'appliance'].includes(own.kind);
    expect([own.kind, strip(tile) !== null, mark(tile)]).toEqual([own.kind, says, null]);
    if (own.kind === 'light') expect(part(tile, 'tile-state').map(words)).toEqual(['Aan · 60%']);
  }
  // and no plain tile has one
  const { tile } = await drawn(of('guard', guards.lock), {}, PLAIN_BOX);
  expect(tile.shadowRoot!.querySelector('.strip, .mark, .layer')).toBeNull();
});

test('what is guarded and only switched keeps its number inside', async () => {
  const pump = device({ id: 'oven', name: 'Oven', deviceClass: 'oven', caps: [cap('onoff', { type: 'boolean', setable: true, value: true }), cap('measure_power', { value: 1800, units: 'W' })] });
  const { tile } = await drawn(of('switch', pump, { onoffCapabilityId: 'onoff', detailCapabilityId: 'measure_power' }));
  expect([words(strip(tile)), part(tile, 'tile-value').map(words)]).toEqual(['Aan', ['1,8 kW']]);
});

test('what a lock was told is said until it answers', async () => {
  const own = of('guard', guards.lock);
  const fake = fakeContext([own.device!]);
  Object.assign(fake.ctx, { box: ALL, busy: () => ({ capabilityId: 'locked', value: false }) });
  const tile = createTile(own.spec, fake.ctx, 'comfortable') as TileElement;
  document.body.append(tile);
  await tile.updateComplete;
  expect(words(strip(tile))).toBe('Ontgrendelt…');
});

// ----- attention -----

test('an almost empty battery stands in the strip, and elsewhere as a mark in the layer, with the state beside it', async () => {
  const { tile: lock } = await drawn(empty(of('guard', guards.lock)));
  expect([words(strip(lock)), icons(strip(lock)), mark(lock)]).toEqual(['Op slot', ['lock', 'battery_alert'], null]);
  // and around the tile is the line of attention, as around one that a template draws
  const lined = (tile: Element) => tile.shadowRoot!.querySelector('.layer')!.classList.contains('warned');
  expect(lined(lock)).toBe(true);
  for (const density of DENSITIES) {
    for (const own of [empty(tileOf('switch')), wide(empty(tileOf('switch')))]) {
      const { tile } = await drawn(own, {}, ALL, density);
      expect([strip(tile), icons(mark(tile)), words(mark(tile))]).toEqual([null, ['battery_alert'], '']);
      expect(lined(tile)).toBe(true);
      expect([words(part(tile, 'tile-state')[0]!), icons(part(tile, 'tile-state')[0]!)]).toEqual(['Uit', []]);
      // in words for who cannot see it
      expect(label(tile)).toContain('Batterij bijna leeg');
    }
  }
});

test('past a limit for attention the dashboard draws the line and says why, and the inside stays as it was', async () => {
  const limit = { limits: { measure_temperature: { warn: { above: 5 } } } } as Partial<TileSpec>;
  const { tile: plain } = await drawn(tileOf('sensor', limit), {}, PLAIN_BOX);
  const { tile } = await drawn(tileOf('sensor', { ...limit, showCapabilityTitle: true } as Partial<TileSpec>));
  expect(plain.getAttribute('state')).toBe('warn');
  expect(inside(tile, '.layer').matches('.warned')).toBe(true);
  expect([words(mark(tile)), icons(mark(tile)), strip(tile)]).toEqual(['measure_temperature · boven 5 °C', ['warning'], null]);
  expect([part(tile, 'tile-value').map(words), part(tile, 'tile-state').map(words)]).toEqual([['11,4°C'], ['measure_temperature']]);
  // own CSS still knows it by its name, but nothing of the inside is held to the colours of attention
  expect(part(tile, 'tile-name')[0]!.getAttribute('part')).toContain(' warn ');
  expect(tile.getAttribute('state')).toBe('neutral');
  expect(label(tile)).toBe(label(plain).replace('Buiten, 11,4', 'Buiten, measure_temperature 11,4'));
});

test('in a row, and on a tank, why stands where the plain tile says it, with the state beside it', async () => {
  const sensor = tileOf('sensor', { limits: { measure_temperature: { warn: { above: 5 } } }, showCapabilityTitle: true } as Partial<TileSpec>);
  const tank = tileOf('tank', { limits: { level: { warn: { below: 75 } } } } as Partial<TileSpec>);
  for (const [own, density, why, state] of [[sensor, 'compact', 'measure_temperature · boven 5 °C', 'measure_temperature'], [sensor, 'phone', 'measure_temperature · boven 5 °C', 'measure_temperature'],
    [tank, 'comfortable', 'Niveau · onder 75%', '58 van 90 liter'], [tank, 'compact', 'Niveau · onder 75%', '58 van 90 liter'], [tank, 'phone', 'Niveau · onder 75%', '58 van 90 liter']] as const) {
    for (const each of [own, wide(own)]) {
      const { tile } = await drawn(each, {}, ALL, density);
      const at = `${own.kind} ${density}`;
      expect([at, inside(tile, '.layer').matches('.warned'), tile.shadowRoot!.querySelectorAll('.layer .mark').length, words(mark(tile)), icons(mark(tile))]).toEqual([at, true, 1, why, ['warning']]);
      expect(mark(tile)!.closest('.stands'), at).not.toBeNull();
      expect([at, part(tile, 'tile-state').map(words), part(tile, 'tile-value').length]).toEqual([at, [state], 1]);
      tile.remove();
    }
  }
});

/** A garage door that is open further than its limit. */
const past = of('sensor', device({ id: 'one', name: 'Garage', deviceClass: 'garagedoor', caps: [cap('windowcoverings_set', { min: 0, max: 1, value: 0.6 })] }), { capabilityId: 'windowcoverings_set', limits: { windowcoverings_set: { warn: { above: 0.5 } } } });

test('a tile with a strip that is past a limit has both', async () => {
  const { tile } = await drawn(past);
  expect([words(strip(tile)), icons(mark(tile)), inside(tile, '.layer').matches('.warned'), part(tile, 'tile-value')]).toEqual(['Open', ['warning'], true, []]);
  expect(words(mark(tile))).toContain('boven');
});

test('why a tile asks for attention gets shorter when it does not fit its mark', async () => {
  const wideOf = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollWidth')!;
  Object.defineProperty(Element.prototype, 'scrollWidth', { configurable: true, get(this: Element) { return this.closest('.mark') ? 2 : 0; } });
  try {
    const { tile } = await drawn(tileOf('sensor', { limits: { measure_temperature: { warn: { above: 5 } } } } as Partial<TileSpec>));
    for (let i = 0; i < 3; i += 1) await tile.updateComplete;
    expect(words(mark(tile))).toBe('boven 5 °C');
  } finally {
    Object.defineProperty(Element.prototype, 'scrollWidth', wideOf);
  }
});

// ----- a device that does not answer -----

test('a device that does not answer: the strip says it itself, elsewhere a mark does, and the inside no longer', async () => {
  const { tile: lock } = await drawn(away(of('guard', guards.lock)));
  expect([words(strip(lock)), icons(strip(lock)), mark(lock)]).toEqual(['Niet bereikbaar', ['link_off'], null]);
  for (const own of everyTile().filter(({ kind }) => !NEVER.includes(kind))) {
    const { tile } = await drawn(away(own));
    const [said, other] = strip(tile) ? [strip(tile), mark(tile)] : [mark(tile), strip(tile)];
    expect([own.kind, words(said), icons(said), other]).toEqual([own.kind, 'Niet bereikbaar', ['link_off'], null]);
    expect([own.kind, part(tile, 'tile-state').length]).toEqual([own.kind, 0]);
    // what lies over the inside is under what is said of it
    expect(freeTileStyles.cssText).toMatch(/:host\(\[state="unavailable"\]\) \.tile\.free > \.face\.touch \{[^}]*background: var\(--box-veil-bg\)/);
    tile.remove();
  }
});

test('without a route the whole tile is see-through, as it always was', () => {
  expect(deviceTileStyles.cssText).toMatch(/:host\(\[stale\]\) \.tile \{[^}]* opacity: var\(--photo-stale-opacity, var\(--state-stale\)\)/);
  expect(freeTileStyles.cssText).not.toContain('stale');
});

// ----- what a screen reader hears -----

test('what is touched says what the strip says, and nothing else than on the plain tile', async () => {
  const both = async (own: TileCase, props: Partial<TileElement> = {}): Promise<[string, string]> => {
    const [free, plain] = [await drawn(own, props), await drawn(own, props, PLAIN_BOX)];
    const said = [label(plain.tile), label(free.tile)] as [string, string];
    free.tile.remove();
    plain.tile.remove();
    return said;
  };
  // where the plain tile says it in other words, or not at all
  expect(await both(of('generic', flag('locked', true), { capabilityId: 'locked' }))).toEqual(['Achter, Ja', 'Achter, Ja, Op slot']);
  expect(await both(tileOf('car'))).toEqual(['Auto, 64% · 240 km', 'Auto, 64% · 240 km, Op slot']);
  expect(await both(tileOf('fridge'))).toEqual(['Koelkast, 4,2°', 'Koelkast, 4,2°, Deur dicht']);
  // a device that is called after a state does not say it by that
  const called = { ...flag('alarm_contact', true), name: 'Open keuken' };
  const [plain, free] = await both(of('sensor', called, { capabilityId: 'alarm_contact' }));
  expect(free).toBe(plain.includes(', Open') ? plain : `${plain}, Open`);
  // everywhere else the same, and while it is edited everywhere
  for (const [name, own] of SAYS) {
    if (['loose lock', 'contact', 'motion', 'car', 'fridge', 'oven'].includes(name)) continue;
    const [before, after] = await both(own);
    expect(after, name).toBe(before);
  }
  for (const own of [...everyTile().filter(({ kind }) => !NEVER.includes(kind)), ...SAYS.map(([, each]) => each)]) {
    const [before, after] = await both(own, { editing: true });
    expect(after, own.kind).toBe(before);
    const [gone, still] = await both(away(own));
    expect(still, own.kind).toBe(gone);
  }
});

// ----- out of reach -----

/** What a part passes on to all that is in it. */
const INHERITED = ['color', 'font-family', 'font-weight', 'font-style', 'font-variant', 'font-size', 'letter-spacing', 'word-spacing', 'line-height', 'text-transform', 'text-align', 'text-shadow'];
/** The same for what the layer does not have: a caret and controls of the browser; the digits are part of the variant of the letters. */
const NEEDLESS = ['caret-color', 'accent-color', 'font-variant-numeric'];

test('the layer of the dashboard takes over nothing of what own CSS can set around it', () => {
  // one that stands here on neither list has to be judged first
  const passes = /^(color|caret-color|accent-color|font-|letter-|word-|line-|text-(?!decoration))/;
  expect(Object.keys(WIDE).filter((name) => passes.test(name)).sort()).toEqual([...INHERITED, ...NEEDLESS].sort());
  const rule = /\n\s*\.tile\.free > \.layer \{([^}]*font-family[^}]*)\}/.exec(freeTileStyles.cssText)![1]!;
  const set = rule.split(';').map((line) => line.split(':')[0]!.trim()).filter(Boolean);
  expect(INHERITED.filter((name) => !set.includes(name))).toEqual([]);
  expect(rule).toMatch(/font-family: var\(--font-family-safe\)/);
  // the size it is worked out from cannot be set lower down
  expect(rule).toMatch(/font-size: var\(--box-state-size\)/);
  expect(freeTileStyles.cssText).toMatch(/:host\(\[density="phone"\]\) \.tile\.free > \.layer \{[^}]*font-size: var\(--box-state-small-size\)/);
});

/** Takes the place of what tells that something has another size; gives those that watch an element. */
function watchers(): (target: Element) => { told: ResizeObserverCallback; seen: Set<Element> }[] {
  const observers: { told: ResizeObserverCallback; seen: Set<Element> }[] = [];
  vi.stubGlobal('ResizeObserver', class {
    private own: { told: ResizeObserverCallback; seen: Set<Element> };
    constructor(told: ResizeObserverCallback) { this.own = { told, seen: new Set() }; observers.push(this.own); }
    observe(target: Element) { this.own.seen.add(target); }
    unobserve(target: Element) { this.own.seen.delete(target); }
    disconnect() { this.own.seen.clear(); }
  });
  return (target) => observers.filter(({ seen }) => seen.has(target));
}

test('a line that own CSS draws around the tile takes no room from what the dashboard says itself', async () => {
  const watching = watchers();
  const { tile } = await drawn(of('guard', guards.lock));
  const [box, layer] = [inside(tile, '.tile.free'), inside(tile, '.layer')];
  for (const [name, value] of Object.entries({ clientLeft: 3, clientWidth: 141, offsetWidth: 160 })) Object.defineProperty(box, name, { value });
  expect(watching(layer)).toHaveLength(1);
  watching(layer)[0]!.told([], null as unknown as ResizeObserver);
  expect(['--_left', '--_right'].map((name) => layer.style.getPropertyValue(name))).toEqual(['3px', '16px']);
  tile.remove();
  expect(watching(layer)).toEqual([]);
  document.body.append(tile);
  await tile.updateComplete;
  expect(watching(layer)).toHaveLength(1);
  // what says nothing is not measured
  const { tile: plain } = await drawn(tileOf('switch'));
  expect(watching(inside(plain, '.layer'))).toEqual([]);
});

test('on a phone the name that own CSS draws is as high as the plain one, for what the dashboard says stands under that', async () => {
  const watching = watchers();
  const { tile } = await drawn(of('guard', guards.lock), { density: 'phone' });
  const [own, plain] = [inside(tile, '.inside'), inside(tile, '.stands .text > .name')];
  plain.style.setProperty('line-height', '20px');
  expect(watching(plain)).toHaveLength(1);
  const told = (height: number): [string, boolean] => {
    Object.defineProperty(plain, 'offsetHeight', { value: height, configurable: true });
    watching(plain)[0]!.told([], null as unknown as ResizeObserver);
    return [own.style.getPropertyValue('--_name'), own.classList.contains('one-line')];
  };
  expect([told(20), told(40), told(20)]).toEqual([['20px', true], ['40px', false], ['20px', true]]);
  tile.remove();
  expect(watching(plain)).toEqual([]);
  // on a larger screen every name has one line, whatever its letters
  const { tile: large } = await drawn(of('guard', guards.lock));
  expect(watching(inside(large, '.stands .text > .name'))).toEqual([]);
});

test('words of a real state that are broken or cut off beside its icon get its place, and are tried beside it again in another width', async () => {
  const watching = watchers();
  const wideOf = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollWidth')!;
  onTestFinished(() => { Object.defineProperty(Element.prototype, 'scrollWidth', wideOf); });
  let needs = 60;
  let asked = 0;
  Object.defineProperty(Element.prototype, 'scrollWidth', { configurable: true, get(this: Element) {
    if (!this.matches('.front > .pill > .words')) return 0;
    asked += 1;
    return (this.getRootNode() as ShadowRoot).host.hasAttribute('tight') ? 0 : needs;
  } });
  for (const density of DENSITIES) {
    const { tile } = await drawn(of('guard', guards.lock), {}, ALL, density);
    const line = inside(tile, '.front > .pill');
    const told = (width: number): boolean => {
      Object.defineProperty(line, 'offsetWidth', { value: width, configurable: true });
      for (const { told: tell } of watching(line)) tell([], null as unknown as ResizeObserver);
      return tile.hasAttribute('tight');
    };
    needs = 60;
    expect([density, told(50)]).toEqual([density, true]);
    // what does not change is not asked for over and over
    asked = 0;
    expect([density, told(50), asked]).toEqual([density, true, 0]);
    needs = 0;
    expect([density, told(70)]).toEqual([density, false]);
    tile.remove();
  }
  // why a limit is passed is said in fewer words first, and only when those are cut off too without its icon
  const limited = tileOf('sensor', { limits: { measure_temperature: { warn: { above: 5 } } } } as Partial<TileSpec>);
  for (const [short, tight] of [[0, false], [60, true]] as const) {
    needs = 0;
    const { tile } = await drawn(limited, {}, ALL, 'compact');
    const line = inside(tile, '.front > .pill');
    const words = inside(tile, '.front > .pill > .words');
    const whole = words.textContent!;
    Object.defineProperty(words, 'scrollWidth', { configurable: true, get: () => (tile.hasAttribute('tight') ? 0 : words.textContent === whole ? 90 : short) });
    tile.requestUpdate();
    await tile.updateComplete;
    await tile.updateComplete;
    expect(whole.endsWith(words.textContent!) && words.textContent !== whole).toBe(true);
    for (const { told: tell } of watching(line)) tell([], null as unknown as ResizeObserver);
    expect([short, tile.hasAttribute('tight')]).toEqual([short, tight]);
    tile.remove();
  }
  const css = freeTileStyles.cssText.replace(/\s+/g, ' ');
  expect(css).toContain(':host([tight]) .second .pill > mh-icon:not(.warn) { display: none; }');
  // and not a line of them is left out
  expect(css).toContain(':host([tight][density="phone"]) .text > .second { flex-wrap: nowrap; max-height: none; }');
  expect(css).toContain(':host([tight]:not([editing])) .text > .second .words { display: block; white-space: normal; }');
});

test('the whole of why a limit is passed is measured beside its icon, also where the short of it has taken the place of that', async () => {
  const watching = watchers();
  const wideOf = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollWidth')!;
  onTestFinished(() => { Object.defineProperty(Element.prototype, 'scrollWidth', wideOf); });
  const limited = tileOf('tank', { limits: { level: { warn: { below: 75 } } } } as Partial<TileSpec>);
  let needs = 0;
  // without its icon all of it would seem to fit, for then it may take more lines
  Object.defineProperty(Element.prototype, 'scrollWidth', { configurable: true, get(this: HTMLElement) {
    return this.matches('.front > .pill > .words') && !(this.getRootNode() as ShadowRoot).host.hasAttribute('tight') ? needs : 0;
  } });
  for (const density of DENSITIES) {
    needs = 0;
    const { tile } = await drawn(limited, {}, ALL, density);
    const words = (): HTMLElement => inside(tile, '.front > .pill > .words');
    const whole = words().textContent!;
    needs = 60;
    const settled = async (): Promise<void> => {
      for (let turn = 0; turn < 3; turn += 1) {
        await new Promise((done) => { requestAnimationFrame(done); });
        await tile.updateComplete;
        for (const { told } of watching(inside(tile, '.front > .pill'))) told([], null as unknown as ResizeObserver);
      }
    };
    tile.requestUpdate();
    await settled();
    const short = words().textContent!;
    expect([density, whole.endsWith(short) && short !== whole, tile.hasAttribute('tight')]).toEqual([density, true, true]);
    // another width of the tile, or other letters
    for (const { told } of watching(tile)) told([{ contentRect: { width: 150 } }] as unknown as ResizeObserverEntry[], null as unknown as ResizeObserver);
    await settled();
    expect([density, words().textContent, tile.hasAttribute('tight')]).toEqual([density, short, true]);
    // another limit
    tile.spec = { ...tile.spec, limits: { level: { warn: { below: 80 } } } } as TileSpec;
    await settled();
    expect([density, words().textContent, tile.hasAttribute('tight')]).toEqual([density, short.replace('75', '80'), true]);
    tile.remove();
  }
});

test('the line of the dashboard is no wider than its words are, also where they stand under each other', async () => {
  const watching = watchers();
  let widths = [28.2, 54.3];
  vi.spyOn(Range.prototype, 'getClientRects').mockImplementation(() => widths.map((width, at) => new DOMRect(0, 16 * at, width, 16)) as unknown as DOMRectList);
  // nothing of them is cut off
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 200, 200));
  const wideOf = async (density: ShownDensity): Promise<string[]> => {
    const { tile } = await drawn(of('guard', guards.lock), {}, ALL, density);
    const line = inside(tile, '.front > .pill');
    return [[28.2, 54.3], [80]].map((now, at) => {
      widths = now;
      Object.defineProperty(line, 'offsetWidth', { value: 100 + at, configurable: true });
      for (const { told } of watching(line)) told([], null as unknown as ResizeObserver);
      return inside(tile, '.layer').style.getPropertyValue('--_words');
    });
  };
  for (const density of DENSITIES) expect([density, await wideOf(density)]).toEqual([density, ['55px', '']]);
  expect(freeTileStyles.cssText).toContain('\n  .front > .pill > .words { width: var(--_words, auto); }');
});

test('on a phone a small tile is as high as its name and the whole line of the dashboard under it need', async () => {
  const watching = watchers();
  const high = async (options: Partial<TileElement>, spec = of('guard', guards.lock), places: Record<string, [top: number, height: number]> = {}): Promise<string> => {
    const { tile } = await drawn(spec, options);
    for (const [which, [offsetTop, offsetHeight]] of Object.entries(places)) for (const [name, value] of Object.entries({ offsetTop, offsetHeight })) Object.defineProperty(inside(tile, which), name, { value });
    const [box, name, line] = [inside(tile, '.tile.free'), inside(tile, '.stands .text > .name'), inside(tile, '.front > .pill')];
    // with a line that own CSS draws around it
    for (const [element, height] of [[name, 36], [line, 37], [box, 70]] as const) Object.defineProperty(element, 'offsetHeight', { value: height });
    Object.defineProperty(box, 'clientHeight', { value: 64 });
    watching(line)[0]!.told([], null as unknown as ResizeObserver);
    return box.style.getPropertyValue('--_lines');
  };
  expect(await high({ density: 'phone' })).toBe('79px');
  // with the line of a value under it, but not with a value beside it, nor with one that is not drawn under a second line
  const [room, second]: [number, number][] = [[-2, 20], [16, 36]];
  expect(await high({ density: 'phone' }, tileOf('car'), { '.stands .second': second!, '.stands .room': room!, '.stands .besides': [19, 16] })).toBe('96px');
  expect(await high({ density: 'phone' }, tileOf('car'), { '.stands .second': second!, '.stands .room': room!, '.stands .besides': [0, 16] })).toBe('79px');
  expect(await high({ density: 'phone' }, tileOf('car'), { '.stands .second': second!, '.stands .room': [-2, 36], '.stands .besides': [36, 16] })).toBe('79px');
  // a wide one has a place for that line, and on a larger screen it is one line
  expect(await high({ density: 'phone' }, wide(of('guard', guards.lock)))).toBe('');
  expect(await high({})).toBe('');
  const [, rule = ''] = /:host\(\[density="phone"\]:not\(\[wide\]\)\) \.tile\.free\.says \{([^}]*)\}/.exec(freeTileStyles.cssText) ?? [];
  expect(rule).toContain('--_least: calc(var(--_lines, 0px) + 2 * var(--box-state-bleed));');
  expect(rule).toContain('min-height: max(var(--tile-height), var(--_least)');
});

test('on a larger screen a tile is as high as its lines are where the words of the dashboard go on under each other', async () => {
  const watching = watchers();
  let lines = 2;
  vi.spyOn(Range.prototype, 'getClientRects').mockImplementation(() => Array.from({ length: lines }, (_, at) => new DOMRect(0, 16 * at, 50, 16)) as unknown as DOMRectList);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 200, 200));
  for (const density of ['comfortable', 'compact'] as const) {
    const { tile } = await drawn(of('guard', guards.lock), {}, ALL, density);
    const [box, stands, line] = [inside(tile, '.tile.free'), inside(tile, '.stands'), inside(tile, '.front > .pill')];
    // it fills the tile, however high that is, but for when it is asked how high it has to be
    Object.defineProperty(stands, 'offsetHeight', { get: () => (stands.style.minHeight === '0px' ? 64 : 400) });
    for (const [name, value] of [['offsetHeight', 406], ['clientHeight', 400]] as const) Object.defineProperty(box, name, { value });
    const told = (width: number): string => {
      Object.defineProperty(line, 'offsetWidth', { value: width, configurable: true });
      for (const { told: tell } of watching(line)) tell([], null as unknown as ResizeObserver);
      return box.style.getPropertyValue('--_lines');
    };
    lines = 2;
    expect([density, told(50), stands.style.minHeight]).toEqual([density, '70px', '']);
    lines = 1;
    expect([density, told(90)]).toEqual([density, '']);
    tile.remove();
  }
  const css = freeTileStyles.cssText.replace(/\s+/g, ' ');
  expect(css).toContain(':host([tight]:not([density="phone"])) .tile.free.says { min-height: max(var(--tile-height), var(--_lines, 0px) + var(--_around, 0px)); }');
});

/** Where the lines of words of a tile lie, and what the dashboard says itself, on a page that lays out nothing. */
interface Lying { words: Record<string, DOMRect[]>; said: () => DOMRect; mark?: DOMRect; slider?: DOMRect; bar?: DOMRect }
function lie(own: Lying): void {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.matches('.tile')) return new DOMRect(0, 0, 160, 120);
    if (this.matches('.front > .pill')) return own.said();
    if (this.matches('.layer > .mark')) return own.mark ?? new DOMRect(0, 0, 0, 0);
    if (this.matches('.over mh-slider')) return own.slider ?? new DOMRect(0, 0, 0, 0);
    if (this.matches('.inside > .bar')) return own.bar ?? new DOMRect(0, 0, 0, 0);
    // nothing of the words themselves is cut off
    if (this.matches('.inside *')) return new DOMRect(-100, -100, 400, 400);
    return new DOMRect(0, 0, 160, 120);
  });
  vi.spyOn(Range.prototype, 'getClientRects').mockImplementation(function (this: Range) {
    const holder = this.startContainer instanceof Element ? this.startContainer : this.startContainer.parentElement!;
    const which = Object.keys(own.words).find((name) => holder.closest(`.inside [part~="${name}"]`));
    return (which ? own.words[which]! : []) as unknown as DOMRectList;
  });
}

/** Other words on the page, where the drawing of the tile goes on from. */
function write(element: Element, text: string): void {
  const node = [...element.childNodes].find((own): own is Text => own.nodeType === Node.TEXT_NODE && (own as Text).data.trim() !== '');
  if (!node) throw new Error('no words there');
  node.data = text;
}

/** A lamp in a socket with an almost empty battery on a wall, and how to say that it was laid out, or that something in it moved. */
async function marked(own: Lying): Promise<{ tile: TileElement; told(): void; moved(): void; says(state: string): void }> {
  const watching = watchers();
  const lamp = device({ id: 'one', name: 'Lamp', deviceClass: 'socket', caps: [cap('onoff', { type: 'boolean', setable: true, value: true })] });
  const { tile } = await drawn(empty(of('switch', lamp, { onoffCapabilityId: 'onoff' })), {}, ALL, 'compact');
  lie(own);
  const told = (): void => { for (const { told: tell } of watching(inside(tile, '.layer'))) tell([], null as unknown as ResizeObserver); };
  return {
    tile, told,
    moved: () => { inside(tile, '.inside').dispatchEvent(new Event('transitionend', { bubbles: true })); told(); },
    says: (state) => { write(part(tile, 'tile-state')[0]!, state); told(); },
  };
}
const BESIDE = { 'tile-name': [new DOMRect(12, 30, 60, 20)], 'tile-state': [new DOMRect(100, 50, 40, 20)] };
const UNDER = { ...BESIDE, 'tile-state': [new DOMRect(40, 50, 100, 20)] };

test('where own CSS draws words under what the dashboard says itself, that goes down to the bottom of the tile, and the words end above it', async () => {
  const own: Lying = { words: UNDER, said: () => new DOMRect(58, 50, 32, 20) };
  const { tile, told, says } = await marked(own);
  own.said = () => (tile.hasAttribute('apart') ? new DOMRect(58, 88, 32, 20) : new DOMRect(58, 50, 32, 20));
  told();
  expect(tile.hasAttribute('apart')).toBe(true);
  // as high as from there to the bottom
  expect(inside(tile, '.inside').style.getPropertyValue('--_foot')).toBe('32px');
  told();
  expect(tile.hasAttribute('apart')).toBe(true);
  // other words, beside it: back where the plain tile has it
  own.words = BESIDE;
  says('Uit');
  expect(tile.hasAttribute('apart')).toBe(false);
  // where they would lie under it down there as well it stays
  own.words = { 'tile-state': [new DOMRect(40, 50, 100, 20), new DOMRect(40, 90, 100, 20)] };
  own.said = () => (tile.hasAttribute('apart') ? new DOMRect(40, 40, 100, 80) : new DOMRect(58, 50, 32, 20));
  says('Aan');
  expect(tile.hasAttribute('apart')).toBe(false);
  // nor does it go where it would not be whole in the tile itself: over the one above it somebody would read it as the state of that one
  own.words = UNDER;
  for (const [state, out] of [['Uit', new DOMRect(58, -29, 32, 20)], ['Aan', new DOMRect(58, 110, 32, 20)]] as const) {
    own.said = () => (tile.hasAttribute('apart') ? out : new DOMRect(58, 50, 32, 20));
    says(state);
    expect(tile.hasAttribute('apart')).toBe(false);
  }
  // and no plain tile ever has it another way
  own.words = UNDER;
  expect((await drawn(of('guard', guards.lock), {}, PLAIN_BOX, 'compact')).tile.hasAttribute('apart')).toBe(false);
});

test('it does not go down where a slider stands, nor where that puts words out of the tile', async () => {
  const watching = watchers();
  const { tile } = await drawn(wide(empty(tileOf('light'))), {}, ALL, 'phone');
  const own: Lying = { words: UNDER, said: () => (tile.hasAttribute('apart') ? new DOMRect(58, 88, 32, 20) : new DOMRect(58, 50, 32, 20)) };
  lie(own);
  const told = (name: string): boolean => {
    write(part(tile, 'tile-name')[0]!, name);
    for (const { told: tell } of watching(inside(tile, '.layer'))) tell([], null as unknown as ResizeObserver);
    return tile.hasAttribute('apart');
  };
  expect(told('Eettafel')).toBe(true);
  own.slider = new DOMRect(12, 80, 136, 28);
  expect(told('Keuken')).toBe(false);
  delete own.slider;
  expect(told('Gang')).toBe(true);
  const [name, state] = [new DOMRect(12, 30, 60, 20), new DOMRect(40, 50, 100, 20)];
  Object.defineProperty(own, 'words', { get: () => (tile.hasAttribute('apart') ? { 'tile-name': [new DOMRect(12, -16, 60, 20)], 'tile-state': [new DOMRect(40, 4, 100, 20)] } : { 'tile-name': [name], 'tile-state': [state] }) });
  expect(told('Zolder')).toBe(false);
  // as much of it lies under the line as before, and that words are back in the tile does not make up for it
  Object.defineProperty(own, 'words', { get: () => (tile.hasAttribute('apart') ? { 'tile-name': [new DOMRect(12, 30, 60, 20)], 'tile-state': [new DOMRect(40, 84, 100, 20)] } : { 'tile-name': [new DOMRect(12, -16, 60, 20)], 'tile-state': [new DOMRect(40, 50, 100, 20)] }) });
  expect(told('Schuur')).toBe(false);
});

test('it does not go down over the bar of a tank, nor where that puts words under the bar', async () => {
  const watching = watchers();
  const { tile } = await drawn(empty(tileOf('tank')), {}, ALL, 'phone');
  const own: Lying = { words: { 'tile-name': [new DOMRect(12, 40, 100, 20)] }, said: () => (tile.hasAttribute('apart') ? new DOMRect(12, 96, 32, 20) : new DOMRect(12, 48, 32, 20)), bar: new DOMRect(12, 80, 136, 8) };
  lie(own);
  const told = (name: string): boolean => {
    write(part(tile, 'tile-name')[0]!, name);
    for (const { told: tell } of watching(inside(tile, '.layer'))) tell([], null as unknown as ResizeObserver);
    return tile.hasAttribute('apart');
  };
  expect(told('Water')).toBe(true);
  own.bar = new DOMRect(12, 100, 136, 8);
  expect(told('Gas')).toBe(false);
  own.bar = new DOMRect(12, 48, 136, 8);
  expect(told('Olie')).toBe(false);
  // there is none when compact
  delete own.bar;
  expect(told('Regen')).toBe(true);
});

test('what own CSS asks of the window or the device can put its words elsewhere without giving anything another size: then they are looked at again', async () => {
  const turned = new Set<() => void>();
  const list = { matches: false, addEventListener: (_: string, again: () => void) => turned.add(again), removeEventListener: (_: string, again: () => void) => turned.delete(again) };
  vi.stubGlobal('matchMedia', () => list);
  watchConditions(['@media (orientation: landscape) { .inside { gap: 4px; } }']);
  onTestFinished(() => watchConditions([]));
  const own: Lying = { words: BESIDE, said: () => new DOMRect(58, 50, 32, 20) };
  const { tile, told } = await marked(own);
  own.said = () => (tile.hasAttribute('apart') ? new DOMRect(58, 88, 32, 20) : new DOMRect(58, 50, 32, 20));
  told();
  expect(tile.hasAttribute('apart')).toBe(false);
  // the page tells of a size only once that is asked for anew
  const asks = vi.spyOn(ResizeObserver.prototype, 'observe');
  const turn = (words: Lying['words']): boolean => {
    own.words = words;
    list.matches = !list.matches;
    asks.mockClear();
    for (const again of [...turned]) again();
    if (asks.mock.calls.length > 0) told();
    return tile.hasAttribute('apart');
  };
  expect([turn(UNDER), turn(BESIDE)]).toEqual([true, false]);
  tile.remove();
  asks.mockClear();
  for (const again of [...turned]) again();
  expect(asks).not.toHaveBeenCalled();
});

test('words that own CSS brings in are looked at where they end, and a movement that this starts itself does not go on for ever', async () => {
  const own: Lying = { words: BESIDE, said: () => new DOMRect(58, 50, 32, 20) };
  const { tile, told, moved } = await marked(own);
  own.said = () => (tile.hasAttribute('apart') ? new DOMRect(58, 88, 32, 20) : new DOMRect(58, 50, 32, 20));
  told();
  expect(tile.hasAttribute('apart')).toBe(false);
  own.words = UNDER;
  moved();
  expect(tile.hasAttribute('apart')).toBe(true);
  const looked = vi.mocked(Range.prototype.getClientRects);
  for (let at = 0; at < 5; at += 1) moved();
  looked.mockClear();
  moved();
  expect(looked).not.toHaveBeenCalled();
  expect(tile.hasAttribute('apart')).toBe(true);
});

test('in a row the words of several values get their place from the plain tile, and are looked at again once they have it', async () => {
  const watching = watchers();
  const { tile } = await drawn(wide(empty(tileOf('multi'))), {}, ALL, 'compact');
  const own: Lying = { words: UNDER, said: () => (tile.hasAttribute('apart') ? new DOMRect(58, 88, 32, 20) : new DOMRect(58, 50, 32, 20)) };
  lie(own);
  const told = (which: string, width = 0): void => {
    for (const { told: tell } of watching(inside(tile, which))) tell([{ contentRect: { width } } as ResizeObserverEntry], null as unknown as ResizeObserver);
  };
  told('.layer');
  expect(tile.hasAttribute('apart')).toBe(true);
  own.words = BESIDE;
  told('.keep > .face', 118);
  expect(inside(tile, '.inside').style.getPropertyValue('--_face')).toBe('118px');
  expect(tile.hasAttribute('apart')).toBe(false);
});

test('why a limit is passed is shorter at the top of a tile where it lies over words', async () => {
  const own: Lying = { words: BESIDE, said: () => new DOMRect(58, 70, 32, 20), mark: new DOMRect(80, 4, 70, 20) };
  const watching = watchers();
  const { tile } = await drawn(past, {}, ALL, 'compact');
  const long = words(inside(tile, '.layer > .mark'));
  lie(own);
  const told = async (): Promise<string> => {
    for (const { told: tell } of watching(inside(tile, '.layer'))) tell([], null as unknown as ResizeObserver);
    await tile.updateComplete;
    return words(inside(tile, '.layer > .mark'));
  };
  expect(await told()).toBe(long);
  own.words = { 'tile-name': [new DOMRect(12, 8, 100, 20)] };
  write(part(tile, 'tile-name')[0]!, 'Garage achter het huis');
  expect(long.endsWith(await told())).toBe(true);
  expect(words(inside(tile, '.layer > .mark')).length).toBeLessThan(long.length);
});

test('why a limit is passed is told whole again once other own CSS, or another line around the tile, leaves room for it, and shorter once that is gone', async () => {
  const watching = watchers();
  const wideOf = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollWidth')!;
  let needs = 2;
  Object.defineProperty(Element.prototype, 'scrollWidth', { configurable: true, get(this: Element) { return this.closest('.layer') ? needs : 0; } });
  try {
    const { tile, ctx } = await drawn(tileOf('tank', { limits: { level: { warn: { below: 75 } } } } as Partial<TileSpec>), {}, ALL, 'phone');
    const said = async (): Promise<string> => {
      await new Promise((done) => { requestAnimationFrame(done); });
      for (let at = 0; at < 3; at += 1) await tile.updateComplete;
      return words(inside(tile, '.front > .pill'));
    };
    const wears = (cssKey: string): Promise<string> => { tile.ctx = { ...ctx, box: { ...ALL, cssKey } }; return said(); };
    expect(await said()).toBe('onder 75%');
    needs = 0;
    // nothing changed: it does not try over and over
    tile.requestUpdate();
    expect(await said()).toBe('onder 75%');
    expect(await wears('other')).toBe('Niveau · onder 75%');
    needs = 2;
    expect(await wears('narrow')).toBe('onder 75%');
    needs = 0;
    const [box, layer] = [inside(tile, '.tile.free'), inside(tile, '.layer')];
    const line = (width: number): Promise<string> => {
      for (const [name, value] of Object.entries({ clientLeft: width, clientWidth: 160 - 2 * width, offsetWidth: 160 })) Object.defineProperty(box, name, { value, configurable: true });
      for (const { told } of watching(layer)) told([], null as unknown as ResizeObserver);
      return said();
    };
    expect(await line(16)).toBe('Niveau · onder 75%');
    // the room of a line that is no longer there is not there either
    needs = 2;
    expect(await line(0)).toBe('onder 75%');
  } finally {
    Object.defineProperty(Element.prototype, 'scrollWidth', wideOf);
  }
});

// ----- what is held -----

test('where own CSS can draw an inside, what is held or tapped on something guarded says so in the letters of the dashboard', async () => {
  const held = async (own: TileCase, version: number): Promise<boolean[]> => {
    const { tile } = await drawn(wide(own), {}, { ...PLAIN_BOX, version });
    const buttons = [...tile.shadowRoot!.querySelectorAll('mh-hold-button')];
    expect(buttons.length, own.kind).toBeGreaterThan(0);
    return buttons.map((button) => button.hasAttribute('safe'));
  };
  for (const own of [tileOf('guard'), tileOf('charger'), tileOf('mower')]) {
    // of CSS from before that nothing changes
    for (const version of [0, 1]) expect(new Set(await held(own, version)), `${own.kind} ${version}`).toEqual(new Set([false]));
    expect(new Set(await held(own, 2)), own.kind).toEqual(new Set([true]));
  }
  const rules = String((customElements.get('mh-hold-button') as unknown as { styles: { cssText: string }[] }).styles.at(-1)!.cssText);
  expect(rules).toMatch(/:host\(\[safe\]\) button \{ font-family: var\(--font-family-safe\)/);
});
