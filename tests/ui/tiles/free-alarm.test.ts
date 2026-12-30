// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import type { Device } from '../../../src/homey/types';
import type { SmartClock, TileSmart } from '../../../src/smart/clock';
import { WIDE } from '../../../src/theme/css/allowed';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import { BUILT_IN } from '../../../src/theme/look';
import { overPhoto, styleOf } from '../../../src/theme/styles';
import type { ShownDensity, ShownSettings } from '../../../src/theme/types';
import { applySectionTheme, applyThemeTo } from '../../../src/ui/apply-theme';
import type { BoxContext } from '../../../src/ui/app/context';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import { HOLD_GO_MS } from '../../../src/ui/parts/hold-button';
import { MhSection } from '../../../src/ui/screens/section';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import { FRAMELESS } from '../../../src/ui/tiles/keep-theme';
import { deviceTileStyles, freeTileStyles, type TileElement } from '../../../src/ui/tiles/tile-base';
import { guards } from '../../helpers/devices';
import { everyTile, tileOf, type TileCase } from '../../helpers/every-tile';
import { inside, record } from '../../helpers/mount';
import { structure } from '../../helpers/structure';
import { fakeContext } from '../../helpers/ui-context';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); document.body.replaceChildren(); document.documentElement.removeAttribute('style'); });

const DENSITIES: readonly ShownDensity[] = ['comfortable', 'compact', 'phone'];
/** Own CSS that draws the inside of every kind of tile, and one that draws none. */
const ALL: BoxContext = { ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, free: { ...NOTHING_FREE, tile: 'all' } };
const NONE: BoxContext = { ...ALL, free: NOTHING_FREE };
/** The kinds that are drawn as always, whatever own CSS says. */
const NEVER: readonly TileSpec['kind'][] = ['flow', 'camera', 'widget'];

const wide = ({ spec, ...own }: TileCase): TileCase => ({ ...own, spec: { ...spec, size: 'wide', ...(spec.kind === 'multi' ? {} : { phoneSize: 'wide' }) } as TileSpec });
const of = (kind: TileSpec['kind'], own: Device, extra: Record<string, unknown> = {}): TileCase => ({ kind, device: structuredClone(own), spec: { kind, id: `t-${own.id}`, deviceId: own.id, size: 'single', ...extra } as TileSpec });
const alarm = wide(of('guard', guards.alarm));
/** The first value of a device; one of its values has a limit in these tests. */
const first = (own: Device): string => own.capabilityOrder[0]!;
const limited = ({ spec, ...own }: TileCase): TileCase => ({ ...own, spec: { ...spec, limits: { [first(own.device!)]: { alarm: { above: 5 }, warn: { above: 5 } } } } as TileSpec });

/** A tile on the page, and what puts it in alarm: something its device says, or a value past the limit of the owner. */
async function drawn({ device: own, spec }: TileCase, props: Partial<TileElement> = {}, box: BoxContext = ALL, density: ShownDensity = 'comfortable', { hidden = false, on = document.body as ParentNode } = {}) {
  const fake = fakeContext(own ? [own] : []);
  let past: 'alarm' | 'warn' | null = null;
  const smart = Object.assign(Object.create(fake.smart) as SmartClock, {
    tile: (): TileSmart => ({ hidden, level: past, levels: own ? { [first(own)]: past } : {} }) as TileSmart,
  });
  fake.ctx.box = box;
  fake.ctx.smart = smart;
  const tile = Object.assign(createTile(spec, fake.ctx, density) as TileElement, props);
  on.append(tile);
  await tile.updateComplete;
  const settled = async (): Promise<void> => { for (let i = 0; i < 3; i += 1) await tile.updateComplete; };
  return {
    tile, ...fake,
    says: async (capabilityId: string, value: boolean): Promise<void> => {
      fake.store.apply({ type: 'capability', deviceId: own!.id, capabilityId, value, at: null });
      fake.flush();
      await settled();
    },
    past: async (level: 'alarm' | 'warn' | null): Promise<void> => {
      past = level;
      tile.requestUpdate();
      await settled();
    },
  };
}

const isFree = (tile: Element): boolean => tile.shadowRoot!.querySelector('.inside') !== null;
const all = (tile: Element, selector: string): HTMLElement[] => [...tile.shadowRoot!.querySelectorAll<HTMLElement>(selector)];
const named = (tile: Element): HTMLElement[] => all(tile, '[part], [exportparts]');
/** How a tile is built, but for the names of its parts and what says that it has none. */
const built = (tile: Element): string => structure(tile).replace(/ (part|exportparts)="[^"]*"/g, '').replace(/class="([^"]*) nameless"/g, 'class="$1"');

test('in alarm a tile that own CSS draws is the plain one, and nothing of it has a name for own CSS', async () => {
  let some = 0;
  for (const each of everyTile().filter(({ kind }) => !NEVER.includes(kind))) {
    for (const own of [limited(each), limited(wide(each))]) {
      for (const density of DENSITIES) {
        const at = `${own.kind} ${own.spec.size} ${density}`;
        const [free, plain] = [await drawn(own, {}, ALL, density), await drawn(own, {}, NONE, density)];
        // the slider of a lamp, or the buttons of an alarm, are named while own CSS may draw around them
        expect([isFree(free.tile), named(free.tile).length > 0], at).toEqual([true, true]);
        for (const { past } of [free, plain]) await past('alarm');
        expect([free.tile.state, plain.tile.state], at).toEqual(['danger', 'danger']);
        expect(named(free.tile), at).toEqual([]);
        expect(inside(free.tile, '.tile').classList.contains('nameless'), at).toBe(true);
        expect(built(free.tile), at).toBe(built(plain.tile));
        // one that was never free keeps its names
        expect(inside(plain.tile, '.tile').getAttribute('part'), at).toMatch(/^tile alert/);
        if (plain.tile.shadowRoot!.querySelector('[exportparts]')) some += 1;
        free.tile.remove();
        plain.tile.remove();
      }
    }
  }
  expect(some).toBeGreaterThan(0);
});

test('the alarm of a house shows its icon, its name, what is wrong and its three buttons where they always are', async () => {
  for (const density of DENSITIES) {
    const { tile, says } = await drawn(alarm, {}, ALL, density);
    expect(all(tile, '.over mh-hold-button')).toHaveLength(3);
    await says('alarm_fire', true);
    expect(tile.state).toBe('danger');
    expect(all(tile, '.inside, .outer, .free, .keep, .place, .over, .layer')).toEqual([]);
    expect(named(tile)).toEqual([]);
    expect([inside(tile, '.face .icon mh-icon').getAttribute('name'), inside(tile, '.face .name').textContent]).toEqual(['shield_lock', 'Alarm']);
    expect(inside(tile, '.face .state').textContent!.trim()).not.toBe('');
    expect(all(tile, '.tile > .controls mh-hold-button').map((button) => button.getAttribute('text'))).toEqual(['Uit', 'Deels', 'Aan']);
    tile.remove();
  }
});

test('one that is only drawn as always keeps its names in alarm, as every tile without own CSS does', async () => {
  const holds = tileOf('multi', { capabilityIds: ['locked', 'measure_battery'] } as Partial<TileSpec>);
  const cases: [string, TileCase, BoxContext][] = [
    ['no own CSS', alarm, PLAIN_BOX],
    ['own CSS that draws another kind', alarm, { ...ALL, free: { ...NOTHING_FREE, tile: ['light'] } }],
    ['one with a real state among more', { ...holds, device: structuredClone(guards.car), spec: { ...holds.spec, deviceId: 'car' } as TileSpec }, ALL],
  ];
  for (const [name, own, box] of cases) {
    const { tile, past, says } = await drawn(name.startsWith('one') ? limited(own) : own, {}, box);
    expect(isFree(tile), name).toBe(false);
    if (own.kind === 'guard') await says('alarm_fire', true);
    else await past('alarm');
    expect(tile.state, name).toBe('danger');
    expect(inside(tile, '.tile').getAttribute('part'), name).toMatch(/^tile alert/);
    expect(inside(tile, '.tile').classList.contains('nameless'), name).toBe(false);
    expect(inside(tile, '.name').getAttribute('part'), name).toBe('tile-name alert');
    tile.remove();
  }
});

test('one that fell back to the plain drawing, and one that is hidden while the dashboard is arranged, have no names in alarm either', async () => {
  const { tile, says, ctx } = await drawn(alarm);
  tile.ctx = { ...ctx, box: { ...ALL, fell: { has: () => true } as unknown as ReadonlySet<string> } };
  await tile.updateComplete;
  expect([isFree(tile), named(tile).length > 0]).toEqual([false, true]);
  await says('alarm_fire', true);
  expect(named(tile)).toEqual([]);

  const away = await drawn(alarm, { editing: true }, ALL, 'comfortable', { hidden: true });
  expect(inside(away.tile, '.concealed').getAttribute('part')).toBe('tile-state');
  await away.says('alarm_fire', true);
  expect(inside(away.tile, '.concealed').textContent!.trim()).not.toBe('');
  expect(named(away.tile)).toEqual([]);
});

test('when the alarm is over own CSS draws it again as before', async () => {
  const { tile, says } = await drawn(alarm);
  const before = structure(tile);
  await says('alarm_fire', true);
  expect(isFree(tile)).toBe(false);
  await says('alarm_fire', false);
  expect(isFree(tile)).toBe(true);
  expect(structure(tile)).toBe(before);
});

const pointer = (target: EventTarget, type: string, init: PointerEventInit = {}): void => {
  target.dispatchEvent(new PointerEvent(type, { clientX: 50, clientY: 20, pointerId: 1, isPrimary: true, button: 0, pointerType: 'touch', bubbles: true, composed: true, cancelable: true, ...init }));
};
const calls = (actions: Record<string, unknown>): unknown[] => Object.entries(actions).flatMap(([action, spy]) => (spy as ReturnType<typeof vi.fn>).mock.calls.map((args) => [action, ...args] as unknown));

test('a button that is held when the alarm goes off, or is over, does nothing: holding begins again', async () => {
  vi.useFakeTimers({ now: 9_000_000, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  // armed, so turning it off is what asks to be held
  const own = structuredClone(guards.alarm);
  own.capabilities['homealarm_state']!.value = 'armed';
  const { tile, says, actions } = await drawn({ ...alarm, device: own });
  const asked = record(tile, 'confirm');
  const off = (): HTMLElement => inside(all(tile, 'mh-hold-button').filter((button) => !button.closest('.keep'))[0]!, 'button');
  for (const now of [true, false]) {
    const held = off();
    pointer(held, 'pointerdown');
    vi.advanceTimersByTime(HOLD_GO_MS - 100);
    await says('alarm_fire', now);
    expect(held.isConnected).toBe(false);
    vi.advanceTimersByTime(5000);
    // the finger is over the button that came in its place, and goes up there
    pointer(off(), 'pointerup');
    expect([calls(actions), asked]).toEqual([[], []]);
  }
  await says('alarm_fire', true);
  pointer(off(), 'pointerdown');
  vi.advanceTimersByTime(HOLD_GO_MS - 1);
  expect(calls(actions)).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(calls(actions)).toEqual([['guard', 'alarm', 'homealarm_state', 'disarmed']]);
});

test.each(['mouse', 'touch'])('a slider that is dragged when the alarm goes off, or is over, gets no other value any more: %s', async (pointerType) => {
  vi.useFakeTimers({ now: pointerType === 'mouse' ? 9_100_000 : 9_200_000, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  const { tile, past, actions } = await drawn(limited(wide(tileOf('light'))));
  const track = (): HTMLElement => {
    const element = inside(inside(tile, 'mh-slider'), '[role="slider"]');
    element.getBoundingClientRect = () => ({ left: 0, width: 200, right: 200, top: 0, bottom: 28, height: 28, x: 0, y: 0, toJSON: () => ({}) });
    return element;
  };
  const values = (): unknown[] => (actions.slide as ReturnType<typeof vi.fn>).mock.calls.map(([, , value]) => value as unknown);
  for (const level of ['alarm', null] as const) {
    const held = track();
    pointer(held, 'pointerdown', { pointerType, clientX: 40 });
    vi.advanceTimersByTime(1000);
    pointer(held, 'pointermove', { pointerType, clientX: 60 });
    pointer(held, 'pointermove', { pointerType, clientX: 80 });
    vi.advanceTimersByTime(1000);
    const sent = values();
    expect(sent.length).toBeGreaterThan(0);
    await past(level);
    expect(held.isConnected).toBe(false);
    pointer(track(), 'pointermove', { pointerType, clientX: 180 });
    pointer(track(), 'pointerup', { pointerType, clientX: 180 });
    vi.advanceTimersByTime(5000);
    // a finger that let go of it leaves it where it was
    expect(values().slice(sent.length).filter((value) => value !== sent.at(-1))).toEqual([]);
    expect(calls(actions)).toHaveLength(values().length);
  }
});

test('the focus stays on what is touched, when the alarm goes off and when it is over', async () => {
  const { tile, says } = await drawn(alarm);
  tile.focus();
  const touched = inside(tile, '.face');
  expect(tile.shadowRoot!.activeElement).toBe(touched);
  for (const now of [true, false]) {
    await says('alarm_fire', now);
    expect(isFree(tile)).toBe(!now);
    expect(tile.shadowRoot!.activeElement).toBe(touched);
    expect(inside(tile, '.face')).toBe(touched);
  }
});

test('why a value is past its limit is tried whole again in the letters of the alarm', async () => {
  const wider = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollWidth')!;
  // with the letters of own CSS the line does not fit, with those of the dashboard it does
  Object.defineProperty(Element.prototype, 'scrollWidth', { configurable: true, get(this: Element) { return this.closest('.free') ? 2 : 0; } });
  try {
    const { tile, past } = await drawn(limited(tileOf('sensor')));
    await past('warn');
    expect(all(tile, '.said').map((line) => line.textContent)).toEqual(['boven 5 °C', 'boven 5 °C']);
    await past('alarm');
    expect(all(tile, '.said').map((line) => line.textContent)).toEqual(['measure_temperature · boven 5 °C']);
  } finally {
    Object.defineProperty(Element.prototype, 'scrollWidth', wider);
  }
});

// ----- what comes down to it from what it lies in -----

test('an alarm tile without names takes over nothing of what own CSS can set around it', () => {
  // a caret and controls of the browser are not in a tile, and the digits are part of the variant of the letters
  const NEEDLESS = ['caret-color', 'accent-color', 'font-variant-numeric'];
  const passes = /^(color|caret-color|accent-color|font-|letter-|word-|line-|text-(?!decoration))/;
  const set = [
    ...[...freeTileStyles.cssText.matchAll(/\n\s*\.tile\.nameless \{([^}]*)\}/g)], ...[...deviceTileStyles.cssText.matchAll(/\n\s*:host\(\[state="danger"\]\) \.tile \{([^}]*)\}/g)],
  ].flatMap(([, body]) => body!.replace(/\/\*[^*]*\*\//g, '').split(';').map((line) => line.split(':')[0]!.trim()));
  expect(Object.keys(WIDE).filter((name) => passes.test(name) && !NEEDLESS.includes(name) && !set.includes(name))).toEqual([]);
  expect(freeTileStyles.cssText).toMatch(/\.tile\.nameless \{[^}]*font-family: var\(--font-family-safe\)/);
  // a line through or under letters goes on into all that stands in it, but not into what floats
  expect(freeTileStyles.cssText).toMatch(/\.tile\.nameless \{[^}]*float: left; width: 100%/);
});

const theme: ShownSettings = { seed: '#3b6939', mode: 'light', density: 'comfortable' };
const page = document.documentElement;
/** The section a tile stands in, with what own CSS set on it: that comes down to everything in it. */
const section = (): HTMLElement => {
  const host = document.createElement('div');
  host.attachShadow({ mode: 'open' });
  document.body.append(host);
  return host;
};
/** The values of the theme on an element itself. */
const held = (element: HTMLElement): Record<string, string> => Object.fromEntries(Array.from(element.style).filter((name) => name.startsWith('--')).map((name) => [name, element.style.getPropertyValue(name)]));
const turned = (): Promise<void> => new Promise((done) => { setTimeout(done); });

test('in alarm it has the values of the theme from the dashboard itself, not those that own CSS sets on what it lies in', async () => {
  applyThemeTo(page, theme, false);
  page.style.setProperty('scroll-padding-top', '10px');
  const { tile, says } = await drawn(alarm);
  expect(held(tile)).toEqual({});
  await says('alarm_fire', true);
  expect(Object.keys(held(tile)).length).toBeGreaterThan(700);
  expect(held(tile)).toEqual(held(page));
  expect(tile.style.getPropertyValue('scroll-padding-top')).toBe('');

  // it goes along with the page
  applyThemeTo(page, { ...theme, mode: 'dark' }, false);
  await turned();
  expect(held(tile)).toEqual(held(page));

  // and leaves nothing behind
  await says('alarm_fire', false);
  expect(held(tile)).toEqual({});
  applyThemeTo(page, theme, false);
  await turned();
  expect(held(tile)).toEqual({});
});

test('in a section with a colour of its own it has the values of that section, also after it moved to another', async () => {
  applyThemeTo(page, theme, false);
  const [own, other] = [section(), section()];
  applySectionTheme(own, '#a6422a', 'light');
  own.style.setProperty('--own-play', 'paused');
  const { tile, says } = await drawn(alarm, {}, ALL, 'comfortable', { on: own.shadowRoot! });
  await says('alarm_fire', true);
  const there = { ...held(page), ...held(own) };
  delete there['--own-play'];
  expect(there['--c-primary']).not.toBe(held(page)['--c-primary']);
  expect(held(tile)).toEqual(there);
  applySectionTheme(own, null, 'light');
  await turned();
  expect(held(tile)).toEqual(held(page));
  applySectionTheme(other, '#3a5ba9', 'light');
  other.shadowRoot!.append(tile);
  await tile.updateComplete;
  expect(held(tile)).toEqual({ ...held(page), ...held(other) });
  // the copy that goes along with a finger has the colour of the section itself, in a page that has another
  const copy = document.createElement('div');
  applySectionTheme(copy, '#6750a4', 'light');
  own.shadowRoot!.append(copy);
  copy.append(tile);
  expect(held(tile)).toEqual({ ...held(page), ...held(copy) });
  tile.remove();
  expect(held(tile)).toEqual({});
});

test('in a section without a frame it has what that makes of the theme', async () => {
  const css = [MhSection.styles].flat(Infinity as 1).map((sheet) => (sheet as { cssText?: string }).cssText ?? '').join('\n');
  const valuesOf = (host: string): Record<string, string> => Object.fromEntries([...css.split(`${host} section {`)[1]!.split('}')[0]!.matchAll(/(--[\w-]+): (var\([^;]*\));/g)].map(([, name, value]) => [name!, value!]));
  const [always, onlyWithoutPhoto] = [valuesOf(':host([frameless])'), valuesOf(':host([frameless]:not([over-photo]))')];
  expect({ ...always, ...onlyWithoutPhoto }).toEqual(FRAMELESS);
  // over a photo a cell lies on the same pane in every section, so it is no other there
  expect(Object.keys(onlyWithoutPhoto)).toEqual(['--tile-cell-bg']);
  applyThemeTo(page, theme, false);
  const own = section();
  const { tile, says } = await drawn(alarm, {}, ALL, 'comfortable', { on: own.shadowRoot! });
  await says('alarm_fire', true);
  own.toggleAttribute('frameless', true);
  await turned();
  expect(held(tile)).toEqual({ ...held(page), ...FRAMELESS });
  own.toggleAttribute('over-photo', true);
  await turned();
  expect(held(tile)).toEqual({ ...held(page), ...always });
});

test('over a photo it has what the dashboard makes of the theme there, with the line around it, and goes along when the photo comes and goes', async () => {
  const glass = styleOf(BUILT_IN.find(({ id }) => id === 'glas')!);
  const over = overPhoto(glass);
  applyThemeTo(page, theme, false, glass);
  const [dashboard, own] = [section(), section()];
  dashboard.shadowRoot!.append(own);
  applySectionTheme(own, '#a6422a', 'light', glass);
  const { tile, says } = await drawn(alarm, {}, ALL, 'comfortable', { on: own.shadowRoot! });
  await says('alarm_fire', true);
  const line = (): string => tile.style.getPropertyValue('--photo-alert-edge-width');
  expect([held(tile), line()]).toEqual([{ ...held(page), ...held(own) }, '0px']);

  // the photo of the page: its values stand on the dashboard, and what a section has of its own goes before them
  applySectionTheme(dashboard, null, 'light', over, glass);
  applySectionTheme(own, '#a6422a', 'light', over);
  await turned();
  expect([held(tile), line()]).toEqual([{ ...held(page), ...held(dashboard), ...held(own) }, '3px']);
  expect(tile.style.getPropertyValue('--c-primary')).toBe(own.style.getPropertyValue('--c-primary'));
  applySectionTheme(own, null, 'light', over);
  await turned();
  expect([held(tile), line()]).toEqual([{ ...held(page), ...held(dashboard) }, '3px']);
  // one that begins on it later has them at once
  await says('alarm_fire', false);
  expect(held(tile)).toEqual({});
  await says('alarm_fire', true);
  expect(line()).toBe('3px');
  applySectionTheme(dashboard, null, 'light', glass, glass);
  await turned();
  expect([held(tile), line()]).toEqual([held(page), '0px']);

  // the photo of one section
  applySectionTheme(own, null, 'light', over, glass);
  await turned();
  expect(line()).toBe('3px');
});
