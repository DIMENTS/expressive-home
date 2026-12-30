// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ChosenLook } from '../../../src/theme/choose';
import { coloursOf, dangerStandsOut, legibility, pairsFor, warnStandsOut } from '../../../src/theme/legible';
import * as liveModule from '../../../src/theme/live';
import type { LiveTheme, LiveValue } from '../../../src/theme/live-file';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import { computeLook, sectionLook, styleOf } from '../../../src/theme/styles';
import { applySectionTheme, applyThemeTo } from '../../../src/ui/apply-theme';
import type { LivePlan } from '../../../src/ui/app/live-look';
import { livePlan, type LiveFacts } from '../../../src/ui/app/live-plan';
import { HOUR, MINUTE, SECOND, lamp, page, type House } from '../../helpers/live-page';
import { BY_LAMP, BY_SKY } from '../../helpers/live-themes';

// Values of a theme that follow the weather, the season, a light or a number of the house, on a page with a clock of its own.

vi.mock('../../../src/theme/live', async (real) => {
  const all = await real<typeof liveModule>();
  return { ...all, liveStep: vi.fn(all.liveStep) };
});
const { inLampColour, lampOnPage, liveStep, mixOklab } = liveModule;
const worked = (): number => vi.mocked(liveStep).mock.calls.length;

const RUSTIG = BUILT_IN.find(({ id }) => id === 'rustig')!;
const own = (more: Partial<ThemeFile> = {}): ThemeFile => ({ ...RUSTIG, format: 2, id: 't-eigeneigeneigen1', name: 'Eigen', ...more });
const SETTINGS = { seed: '#3b6939', mode: 'light', density: 'comfortable' } as const;
const LAMPS = { sfeerlamp: { deviceId: 'lamp-1' }, buiten: { deviceId: 'sensor-1' } };

/** A page in a theme of which this follows something. */
const factsOf = (live: LiveTheme | undefined, { file = own(), ...more }: Partial<LiveFacts> & { file?: ThemeFile } = {}): LiveFacts => {
  const chosen: ChosenLook = { file, seed: SETTINGS.seed, mode: 'light', why: 'house', seedFrom: 'house', seedChosen: true };
  return {
    safe: false, contrast: false, off: false, night: false, pairing: false, changing: false, trying: false,
    chosen, live: live && { themes: { [file.id]: live } }, device: null, slots: { themeSlots: { [file.id]: LAMPS } },
    style: styleOf(file), settings: SETTINGS, dark: false, calm: false, photos: [], ...more,
  };
};
const planOf = (live: LiveTheme | undefined, more: Parameters<typeof factsOf>[1] = {}): LivePlan => livePlan(factsOf(live, more))!;
const fixedOf = (file = own(), mode: 'light' | 'dark' = 'light'): Record<string, string> => computeLook(styleOf(file), { ...SETTINGS, mode }, false);
const FIXED = fixedOf();

/** A page with a plan and a house, with the time and what of the house is known. */
function open(live: LiveTheme, { clock = '12:00', house = {}, day, ...more }: { clock?: string; house?: House; day?: number } & Parameters<typeof factsOf>[1] = {}) {
  const on = page(clock, { house, ...(day === undefined ? {} : { day }) });
  on.live.plan(planOf(live, more));
  return { ...on, token: (name: string): string => (on.live.shown()?.tokens ?? FIXED)[`--${name}`]! };
}
const by = (source: LiveValue['source'], colours: Record<string, string>, more: Partial<LiveValue> = {}): LiveValue => ({ source, colours, ...more });
const byLamp = (slot = 'sfeerlamp'): LiveValue => by('lamp', {}, { slot });
const byHeat = (colours: Record<string, string> = { low: '#dde8f5', high: '#f7e3d0' }): LiveValue => by('value', colours, { slot: 'buiten', prop: 'measure_temperature', from: 5, to: 25 });
const heat = (value: number | null): House => ({ numbers: { 'buiten.measure_temperature': value } });
const lit = (hue: number, more: Parameters<typeof lamp>[1] = {}): House => ({ lamps: { sfeerlamp: lamp(hue, more) } });

const midnight = (month: number, date: number, year = 2026): number => new Date(year, month - 1, date).getTime();

beforeEach(() => { vi.mocked(liveStep).mockClear(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('every source', () => {
  test('gives a value its colour of now, and leaves the rest of the look as it is', () => {
    const live: LiveTheme = { both: {
      'page-bg': by('weather', { sun: '#dfe4ea' }), 'section-bg': by('season', { winter: '#e4e9f2' }), 'tile-bg': byLamp(), 'chip-bg': byHeat(), 'field-bg': by('sky', { day: '#eef4fb' }),
    } };
    const on = open(live, { house: { ...lit(240), ...heat(25) }, day: midnight(1, 14) });
    on.hear();
    expect(['page-bg', 'section-bg', 'tile-bg', 'chip-bg', 'field-bg'].map(on.token))
      .toEqual(['#dfe4ea', '#e4e9f2', inLampColour(FIXED['--tile-bg']!, { hue: 240, strength: 2 }, FIXED), '#f7e3d0', '#eef4fb']);
    const other = Object.entries(on.live.shown()!.tokens).filter(([name, value]) => FIXED[name] !== value).map(([name]) => name);
    expect(other.sort()).toEqual(['--chip-bg', '--field-bg', '--live-lamp-sfeerlamp', '--page-bg', '--section-bg', '--tile-bg']);
  });

  test('says in light or in dark what the theme follows there, before what it follows in both', () => {
    const live: LiveTheme = { both: { 'page-bg': by('weather', { rain: '#dfe4ea' }), 'tile-bg': by('weather', { rain: '#f1f4f8' }) }, light: { 'page-bg': by('weather', { rain: '#e8dfd2' }) }, dark: { 'page-bg': by('weather', { rain: '#101820' }), 'tile-bg': by('weather', { rain: '#262d35' }) } };
    const on = open(live);
    on.sky('rainy');
    expect([on.token('page-bg'), on.token('tile-bg')]).toEqual(['#e8dfd2', '#f1f4f8']);
    const night = open(live, { settings: { ...SETTINGS, mode: 'dark' } });
    night.sky('rainy');
    expect(night.token('page-bg')).toBe('#101820');
  });

  test('lets a fixed value of light or dark stand before what follows something in both', () => {
    const file = own({ values: { both: {}, light: { 'page-bg': '#f2efe6' }, dark: {} } });
    const live: LiveTheme = { both: { 'page-bg': by('weather', { rain: '#dfe4ea' }), 'tile-bg': by('weather', { rain: '#f1f4f8' }) } };
    const on = open(live, { file });
    on.sky('rainy');
    expect([on.token('page-bg'), on.token('tile-bg')]).toEqual(['#f2efe6', '#f1f4f8']);
  });

  test('shows one step for everything that changes at once, however much follows the same light', () => {
    const live: LiveTheme = { seed: { ...BY_LAMP, slot: 'sfeerlamp' }, both: { 'page-bg': byLamp(), 'tile-bg': byLamp() } };
    const on = open(live, { house: lit(240), slots: { themeSlots: { 't-eigeneigeneigen1': LAMPS } }, chosen: { ...factsOf(undefined).chosen, seedFrom: 'theme' } });
    on.live.lamp(lamp(240));
    expect(on.steps.map(({ fade }) => fade)).toEqual(on.steps.map(() => false));
    const before = on.steps.length;
    on.wait(MINUTE);
    on.live.lamp(lamp(120));
    on.tell(lit(120));
    on.wait(MINUTE);
    expect(on.steps.slice(before)).toHaveLength(1);
    const { tokens } = on.live.shown()!;
    const bare = liveStep({ ...planOf(undefined, { live: { themes: {}, house: { seed: BY_SKY } } }), live: { seed: liveModule.lampSeed({ hue: 120, strength: 2 }) }, lamp: true })!.tokens;
    expect(tokens['--c-primary']).toBe(bare['--c-primary']);
    expect(tokens['--page-bg']).toBe(inLampColour(bare['--page-bg']!, { hue: 120, strength: 2 }, bare));
  });
});

describe('a number', () => {
  test('gives the low colour at the one limit, the high one at the other, and in between what lies between them', () => {
    for (const [degrees, colour] of [[5, '#dde8f5'], [-10, '#dde8f5'], [25, '#f7e3d0'], [31, '#f7e3d0'], [15, mixOklab('#dde8f5', '#f7e3d0', 0.5)], [10, mixOklab('#dde8f5', '#f7e3d0', 0.25)]] as const)
      expect([degrees, open({ both: { 'page-bg': byHeat() } }, { house: heat(degrees) }).token('page-bg')]).toEqual([degrees, colour]);
  });

  test('mixes a gradient colour by colour, and changes halfway where the two have another number of them', () => {
    const [low, high] = ['linear-gradient(160deg, #dde8f5 0%, #eef3fa 100%)', 'linear-gradient(160deg, #f7e3d0 0%, #fbf1e8 100%)'];
    const shown = (colours: Record<string, string>, degrees: number): string => open({ both: { 'page-bg': byHeat(colours) } }, { house: heat(degrees) }).token('page-bg');
    expect(shown({ low, high }, 15)).toBe(`linear-gradient(160deg, ${mixOklab('#dde8f5', '#f7e3d0', 0.5)} 0%, ${mixOklab('#eef3fa', '#fbf1e8', 0.5)} 100%)`);
    const three = 'linear-gradient(160deg, #f7e3d0 0%, #f9eadc 50%, #fbf1e8 100%)';
    expect([shown({ low, high: three }, 14), shown({ low, high: three }, 15)]).toEqual([low, three]);
  });

  test('that is not there, or is no number, gives the fixed value', () => {
    const on = open({ both: { 'page-bg': byHeat() } }, { house: heat(null) });
    expect([on.steps, on.live.shown()]).toEqual([[], null]);
    // it comes later: at once, for that is no change
    on.tell(heat(25));
    expect(on.steps).toMatchObject([{ at: '12:00:00', fade: false }]);
    on.wait(MINUTE);
    on.tell(heat(null));
    on.wait(MINUTE);
    expect(on.steps.slice(1)).toMatchObject([{ at: '12:01:02', id: null, fade: true }]);
  });

  test('of the whole house has no place', () => {
    const live: LiveTheme = { both: { 'page-bg': by('value', { low: '#f7e3d0', high: '#dff0dd' }, { prop: 'net', from: -1000, to: 1000 }) } };
    const on = open(live, { house: { net: 1500 } });
    expect(on.token('page-bg')).toBe('#dff0dd');
    on.wait(MINUTE);
    on.tell({ net: 0 });
    on.wait(MINUTE);
    expect(on.token('page-bg')).toBe(mixOklab('#f7e3d0', '#dff0dd', 0.5));
  });

  test('that hardly changes makes no step', () => {
    const on = open({ both: { 'page-bg': byHeat() } }, { house: heat(15) });
    on.wait(MINUTE);
    on.tell(heat(15.3));
    on.wait(HOUR);
    expect(on.steps).toHaveLength(1);
  });
});

describe('a light', () => {
  test('gives its hue in steps of fifteen degrees to the fixed value, which stays as light as it was', () => {
    const glass = own({ base: 'glas' });
    const fixed = fixedOf(glass);
    expect(fixed['--page-bg']).toMatch(/^linear-gradient/);
    const on = open({ both: { 'page-bg': byLamp() } }, { house: lit(247), file: glass });
    expect(on.token('page-bg')).toBe(inLampColour(fixed['--page-bg']!, { hue: 240, strength: 2 }, fixed));
    on.wait(MINUTE);
    on.tell(lit(236));
    on.wait(MINUTE);
    expect(on.steps).toHaveLength(1);
  });

  test.each([
    ['is off', { sfeerlamp: lamp(240, { on: false }) }],
    ['is white', { sfeerlamp: lamp(null) }],
    ['shows a warm or cold white', { sfeerlamp: { ...lamp(240), capabilities: { ...lamp(240).capabilities, light_mode: { ...lamp(240).capabilities['onoff']!, id: 'light_mode', value: 'temperature' } } } }],
    ['has hardly any colour', { sfeerlamp: lamp(240, { saturation: 0.14 }) }],
    ['cannot be reached', { sfeerlamp: lamp(240, { available: false }) }],
    ['is gone, or was never chosen', {}],
  ])('that %s leaves the fixed value', (_what, lamps) => {
    const on = open({ both: { 'page-bg': byLamp() } }, { house: { lamps } });
    expect([on.token('page-bg'), on.token('live-lamp-sfeerlamp')]).toEqual([FIXED['--page-bg'], FIXED['--c-primary']]);
    // and it does so when it was in colour before
    const after = open({ both: { 'page-bg': byLamp() } }, { house: lit(240) });
    expect(after.token('page-bg')).not.toBe(FIXED['--page-bg']);
    after.wait(MINUTE);
    after.tell({ lamps });
    after.wait(MINUTE);
    expect([after.token('page-bg'), after.token('live-lamp-sfeerlamp')]).toEqual([FIXED['--page-bg'], FIXED['--c-primary']]);
  });

  test('makes no tile that is on and no flow look like an alarm', () => {
    for (const hue of [0, 345, 15]) {
      const { tokens } = open({ both: { 'tile-on-bg': byLamp(), 'flow-bg': byLamp() } }, { house: lit(hue) }).live.shown()!;
      for (const tile of ['--tile-on-bg', '--flow-bg']) expect(dangerStandsOut({ ...tokens, '--tile-bg': tokens[tile]! }), `${hue} ${tile}`).toBe(true);
    }
    expect(vi.mocked(liveStep).mock.calls.every(([input]) => input.lamp === true)).toBe(true);
  });
});

describe('how often', () => {
  const kinds = { sun: '#fdf6e3', cloud: '#e6e9ee', rain: '#dfe4ea' };

  test('the weather counts at most once an hour', () => {
    const on = open({ both: { 'page-bg': by('weather', kinds) } }, { clock: '08:00' });
    expect(on.steps).toEqual([]);
    on.sky('clear_day');
    expect(on.steps).toMatchObject([{ at: '08:00:00', id: 'weather sun', fade: false }]);
    on.to('09:00');
    for (const [time, icon] of [['09:10', 'rainy'], ['09:20', 'cloudy'], ['09:40', 'rainy'], ['10:05', 'cloudy'], ['10:30', 'cloudy']] as const) { on.to(time); on.sky(icon); }
    on.to('11:00');
    expect(on.steps.slice(1).map(({ at, id, fade }) => [at, id, fade])).toEqual([['09:10:00', 'weather rain', true], ['10:10:00', 'weather cloud', true]]);
  });

  test('a kind of weather without a colour is the fixed look, and going from one such kind to another is no step', () => {
    const on = open({ both: { 'page-bg': by('weather', { rain: '#dfe4ea' }) } }, { clock: '08:00' });
    on.sky('foggy');
    for (const [time, icon] of [['09:30', 'cloudy'], ['11:00', 'clear_day'], ['12:30', 'rainy'], ['14:00', 'foggy'], ['15:30', 'cloudy']] as const) { on.to(time); on.sky(icon); }
    expect(on.steps.map(({ at, id }) => [at, id])).toEqual([['12:30:00', 'weather rain'], ['14:00:00', null]]);
  });

  test('weather that nobody hears of any more is none, after six hours', () => {
    const on = open({ both: { 'page-bg': by('weather', kinds) } }, { clock: '08:00' });
    on.sky('rainy');
    on.to('13:59');
    expect(on.steps).toHaveLength(1);
    on.to('14:01');
    expect(on.steps.slice(1)).toMatchObject([{ at: '14:00:00', id: null, fade: true }]);
  });

  test('the season changes at midnight only, over two weeks', () => {
    const on = open({ both: { 'page-bg': by('season', { autumn: '#f7e3d0', winter: '#e4e9f2' }) } }, { clock: '09:00', day: midnight(11, 23) });
    expect(on.token('page-bg')).toBe('#f7e3d0');
    on.wait(17 * 24 * HOUR);
    const steps = on.steps.slice(1);
    expect(steps).toHaveLength(14);
    expect(new Set(steps.map(({ at }) => at))).toEqual(new Set(['00:00:00']));
    expect(steps[6]!.shown!.tokens['--page-bg']).toBe(mixOklab('#f7e3d0', '#e4e9f2', 0.5));
    expect([steps.at(-1)!.id, on.token('page-bg')]).toEqual(['season winter', '#e4e9f2']);
  });

  test('the season is the other way around in the southern half of the world', () => {
    const live: LiveTheme = { both: { 'page-bg': by('season', { summer: '#fdf6e3', winter: '#e4e9f2' }) } };
    const colour = (south: boolean): string => {
      const on = page('12:00', { house: {}, day: midnight(1, 14) });
      on.live.plan(planOf(undefined, { live: { house: south ? { south: true } : {}, themes: { 't-eigeneigeneigen1': live } } }));
      return on.live.shown()!.tokens['--page-bg']!;
    };
    expect([colour(false), colour(true)]).toEqual(['#e4e9f2', '#fdf6e3']);
  });

  test('a light and a number count when they stood still for two seconds, and together at most every ten seconds', () => {
    const on = open({ both: { 'page-bg': byLamp(), 'tile-bg': byHeat() } }, { house: { ...lit(240), ...heat(5) } });
    expect(on.steps).toHaveLength(1);
    on.to('12:01');
    for (const hue of [210, 180, 150]) { on.tell(lit(hue)); on.wait(1500); }
    expect(on.steps).toHaveLength(1);
    on.to('12:01:05');
    expect(on.steps.slice(1)).toMatchObject([{ at: '12:01:05', fade: true }]);
    on.tell(heat(25));
    on.to('12:01:14');
    expect(on.steps).toHaveLength(2);
    on.to('12:01:15');
    expect(on.steps.slice(2)).toMatchObject([{ at: '12:01:15' }]);
  });

  test('after a step of over a tenth of a second at most once a minute, and once a quarter of an hour on a page that draws sparingly', () => {
    const slow = open({ both: { 'page-bg': byHeat() } }, { house: heat(5) });
    slow.wait(MINUTE);
    slow.frame(101);
    slow.tell(heat(10));
    slow.wait(12 * SECOND);
    slow.tell(heat(20));
    slow.wait(2 * MINUTE);
    expect(slow.times()).toEqual(['12:00:00', '12:01:02', '12:02:02']);
    const calm = open({ both: { 'page-bg': byHeat() } }, { house: heat(5), calm: true });
    calm.wait(MINUTE);
    calm.tell(heat(10));
    calm.wait(MINUTE);
    calm.tell(heat(20));
    calm.wait(HOUR);
    expect(calm.steps.map(({ at, fade }) => [at, fade])).toEqual([['12:00:00', false], ['12:01:02', false], ['12:16:02', false]]);
  });

  test('a number that changes more than six times in two minutes is left alone for five', () => {
    const on = open({ both: { 'page-bg': byHeat() } }, { house: heat(5) });
    on.to('12:10');
    for (let i = 1; i <= 24; i += 1) { on.tell(heat(5 + i % 2 * 10)); on.wait(15 * SECOND); }
    // the seventh counted at 12:11:32
    expect(on.steps).toHaveLength(7);
    on.to('12:16:31');
    expect(on.steps).toHaveLength(7);
    on.to('12:20');
    expect(on.steps.length).toBeLessThanOrEqual(8);
  });

  test('nothing changes under a finger, and what counts then is shown when it is up', () => {
    const on = open({ both: { 'page-bg': byHeat() } }, { house: heat(5) });
    on.wait(MINUTE);
    on.down();
    on.tell(heat(25));
    on.wait(10 * MINUTE);
    expect(on.steps).toHaveLength(1);
    on.up();
    expect(on.steps.slice(1)).toMatchObject([{ at: '12:11:00' }]);
    expect(on.token('page-bg')).toBe('#f7e3d0');
  });

  test('a clock that jumps by more than an hour makes everything count anew, without a fade', () => {
    const live: LiveTheme = { both: { 'page-bg': by('weather', kinds), 'tile-bg': byHeat(), 'section-bg': by('season', { autumn: '#f7e3d0' }) } };
    const on = open(live, { house: heat(5) });
    on.sky('clear_day');
    on.wait(MINUTE);
    const before = on.steps.length;
    on.put('15:00');
    on.tell(heat(25));
    on.sky('rainy');
    const after = on.steps.slice(before);
    expect(after.length).toBeGreaterThan(0);
    expect(after.every(({ at, fade }) => at === '15:00:00' && !fade)).toBe(true);
    const fresh = open(live, { clock: '15:00', house: heat(25) });
    fresh.sky('rainy');
    expect(on.live.shown()).toEqual(fresh.live.shown());
  });

  test('a page that is out of sight does nothing, and shows what counts when it is back', () => {
    const on = open({ both: { 'page-bg': byHeat() } }, { house: heat(5) });
    on.wait(MINUTE);
    on.see(false);
    on.tell(heat(25));
    on.wait(10 * MINUTE);
    expect(on.steps).toHaveLength(1);
    on.see(true);
    on.wait(2 * SECOND);
    expect(on.token('page-bg')).toBe('#f7e3d0');
  });
});

describe('worked out beforehand', () => {
  test('are the kinds of weather with a colour, the season of tomorrow and what the house is about to be, and nothing else', () => {
    const live: LiveTheme = { both: { 'page-bg': by('weather', { sun: '#fdf6e3', rain: '#dfe4ea', snow: '#eef2f8' }), 'section-bg': by('season', { winter: '#e4e9f2' }), 'tile-bg': byHeat() } };
    const on = open(live, { house: heat(5), day: midnight(11, 28) });
    on.sky('clear_day');
    on.rest();
    const before = worked();
    on.wait(2 * HOUR);
    on.sky('rainy');
    on.rest();
    expect(on.steps.at(-1)!.id).toContain('weather rain');
    // from here on the other two and the season again, for they go with the rain now
    const most = 4;
    expect(worked() - before).toBeLessThanOrEqual(most);
    on.wait(HOUR);
    on.tell(heat(15));
    on.rest();
    const ready = worked();
    on.wait(3 * SECOND);
    expect(on.token('tile-bg')).toBe(mixOklab('#dde8f5', '#f7e3d0', 0.5));
    expect(worked()).toBe(ready);
  });

  test('a light that comes back to a colour it had is not worked out again', () => {
    const on = open({ both: { 'page-bg': byLamp() } }, { house: lit(0) });
    for (const hue of [120, 240, 60]) { on.wait(MINUTE); on.tell(lit(hue)); on.wait(3 * SECOND); on.rest(); }
    const before = worked();
    for (const hue of [0, 120, 240]) { on.wait(MINUTE); on.tell(lit(hue)); on.wait(3 * SECOND); on.rest(); }
    expect(on.steps).toHaveLength(7);
    expect(worked()).toBe(before);
  });
});

describe('what can be read', () => {
  const ALARMS = ['--tile-alert-bg', '--tile-alert-fg', '--tile-icon-alert-bg', '--tile-icon-alert-fg', '--tile-warn-bg', '--tile-warn-fg', '--banner-bg', '--rest-alarm-bg'];
  const alarms = (tokens: Record<string, string>): unknown[] => ALARMS.map((name) => coloursOf(`var(${name})`, tokens));
  const readable = (tokens: Record<string, string>): boolean => legibility(tokens, pairsFor(tokens, [])).every(({ ok }) => ok);

  test('a colour on which nothing can be read is drawn back, no further than it has to be', () => {
    const on = open({ both: { 'tile-bg': by('weather', { rain: '#606060' }) } });
    on.sky('rainy');
    const { tokens } = on.live.shown()!;
    expect([tokens['--tile-bg'] === '#606060', tokens['--tile-bg'] === FIXED['--tile-bg']]).toEqual([false, false]);
    expect(readable(tokens)).toBe(readable(FIXED));
    expect([dangerStandsOut(tokens), warnStandsOut(tokens)]).toEqual([true, true]);
  });

  test('a colour that cannot be drawn back is the fixed value', () => {
    const on = open({ both: { 'tile-bg': by('weather', { rain: '#606060' }) } });
    const plan = planOf({ both: { 'tile-bg': by('weather', { rain: '#606060' }) } });
    on.live.plan({ ...plan, key: 'other', reads: () => false });
    on.sky('rainy');
    expect(on.live.shown()).toBeNull();
  });

  test('an alarm and a warning look the same before and after every step, and stand out in it', () => {
    const live: LiveTheme = { both: { 'page-bg': by('weather', { rain: '#ffdad6', sun: '#ffdf94' }), 'tile-bg': byLamp(), 'tile-on-bg': byLamp(), 'section-bg': byHeat({ low: '#ffdad6', high: '#ffdf94' }) } };
    const on = open(live, { house: { ...lit(0), ...heat(5) } });
    for (const [i, hue] of [0, 15, 45, 345].entries()) {
      on.tell({ ...lit(hue), ...heat(5 + i * 6) });
      on.sky(i % 2 === 0 ? 'rainy' : 'clear_day');
      on.wait(2 * HOUR);
    }
    expect(on.steps.length).toBeGreaterThan(4);
    for (const { shown } of on.steps) {
      const tokens = shown?.tokens ?? FIXED;
      expect([dangerStandsOut(tokens), warnStandsOut(tokens), alarms(tokens)]).toEqual([true, true, alarms(FIXED)]);
    }
  });

  test('a section with a colour of its own keeps its tiles in that colour', () => {
    const on = open({ both: { 'tile-bg': by('weather', { rain: '#dfe4ea' }) } });
    on.sky('rainy');
    const [root, section] = [document.createElement('div'), document.createElement('div')];
    applyThemeTo(root, SETTINGS, false, styleOf(own()), on.live.shown()!.tokens);
    applySectionTheme(section, '#a6422a', 'light', styleOf(own()));
    expect(root.style.getPropertyValue('--tile-bg')).toBe('#dfe4ea');
    expect(section.style.getPropertyValue('--tile-bg')).toBe(sectionLook(styleOf(own()), '#a6422a', 'light')['--tile-bg']);
    expect(section.style.getPropertyValue('--tile-bg')).not.toBe('');
  });
});

describe('never', () => {
  const live: LiveTheme = { both: { 'page-bg': by('weather', { rain: '#dfe4ea' }), 'tile-bg': byLamp(), 'section-bg': by('season', { winter: '#e4e9f2' }), 'chip-bg': byHeat() } };

  test.each([
    ['on the safe page', { safe: true }], ['with high contrast', { contrast: true }], ['with this turned off on the device', { off: true }],
    ['on the rest screen at night', { night: true }], ['on the pairing screen', { pairing: true }], ['while the look is being changed', { changing: true }], ['while a theme is tried out', { trying: true }],
  ] satisfies [string, Partial<LiveFacts>][])('%s', (_when, reason) => {
    expect(livePlan(factsOf(live))).not.toBeNull();
    expect(livePlan(factsOf(live, reason))).toBeNull();
  });

  test('is anything kept in the browser or sent to the hub', () => {
    const [store, fetched] = [vi.spyOn(Storage.prototype, 'setItem'), vi.spyOn(globalThis, 'fetch')];
    const on = open(live, { house: { ...lit(240), ...heat(5) } });
    on.sky('rainy');
    on.wait(HOUR);
    on.tell({ ...lit(120), ...heat(25) });
    on.wait(HOUR);
    on.rest();
    expect(on.steps.length).toBeGreaterThan(2);
    expect([store.mock.calls, fetched.mock.calls]).toEqual([[], []]);
  });

  test('does a clock run, or is anything of the house asked for, with a theme that follows nothing', () => {
    expect(livePlan(factsOf(undefined))).toBeNull();
    expect(livePlan(factsOf({}, { lamps: { slots: ['sfeerlamp'], css: ['::part(tile) { color: var(--c-primary) }'] } }))).toBeNull();
    const on = page('12:00', { house: { ...lit(240), ...heat(5), net: 12 } });
    on.live.plan(livePlan(factsOf(undefined)));
    on.tell(lit(120));
    on.sky('rainy');
    on.wait(3 * HOUR);
    expect([on.steps.length, on.timers.size, on.listeners(), on.spare.size, on.asked()]).toEqual([0, 0, 0, 0, 0]);
  });

  test('is a place asked for that nothing follows', () => {
    const on = open({ both: { 'page-bg': by('season', { winter: '#e4e9f2' }) } }, { house: { ...lit(240), ...heat(5), net: 12 }, day: midnight(1, 14) });
    on.tell(lit(120));
    on.wait(HOUR);
    expect([on.steps.length, on.asked()]).toEqual([1, 0]);
  });
});

describe('the colour of a light for own CSS', () => {
  const CSS = '::part(tile) { color: var(--live-lamp-sfeerlamp) }';
  const byName = (slots = ['sfeerlamp', 'lamp_bij_bank']): Partial<LiveFacts> => ({ lamps: { slots, css: [CSS] } });

  test('is on the page as long as something of the theme has the place, also while nothing else follows it', () => {
    const plan = livePlan(factsOf(undefined, byName()))!;
    expect([plan.lamps, plan.values]).toEqual([['sfeerlamp'], {}]);
    const on = page('12:00', { house: lit(240) });
    on.live.plan(plan);
    const { tokens, seed } = on.live.shown()!;
    expect(tokens['--live-lamp-sfeerlamp']).toBe(lampOnPage({ hue: 240, strength: 2 }, FIXED));
    expect({ ...tokens, '--live-lamp-sfeerlamp': undefined }).toEqual({ ...FIXED, '--live-lamp-sfeerlamp': undefined });
    expect(seed).toBe(SETTINGS.seed);
    on.live.plan(null);
    expect(on.steps.at(-1)).toMatchObject({ shown: null, fade: false });
  });

  test('is the main colour when the light has none, from the first moment on, and that of the look that is shown', () => {
    const plan = livePlan(factsOf(undefined, byName()))!;
    const on = page('12:00', { house: {} });
    on.live.plan(plan);
    expect(on.steps).toMatchObject([{ fade: false, shown: { tokens: { ...FIXED, '--live-lamp-sfeerlamp': FIXED['--c-primary'] } } }]);
    on.tell(lit(240));
    expect(on.live.shown()!.tokens['--live-lamp-sfeerlamp']).toBe(lampOnPage({ hue: 240, strength: 2 }, FIXED));
    // together with a main colour that follows the sky
    const both = page('12:00', { house: {} });
    both.live.plan(livePlan(factsOf(undefined, { ...byName(), live: { house: { seed: { source: 'sky', colours: { day: '#5aa9e6' } } } } }))!);
    both.hear();
    const { tokens } = both.live.shown()!;
    expect(tokens['--c-primary']).not.toBe(FIXED['--c-primary']);
    expect(tokens['--live-lamp-sfeerlamp']).toBe(tokens['--c-primary']);
  });

  test('has the place of a value that follows a light as well, and its name has dashes', () => {
    const plan = planOf({ both: { 'page-bg': byLamp('lamp_bij_bank') } });
    expect(plan.lamps).toEqual(['lamp_bij_bank']);
    const on = page('12:00', { house: { lamps: { lamp_bij_bank: lamp(240) } } });
    on.live.plan(plan);
    expect(on.live.shown()!.tokens['--live-lamp-lamp-bij-bank']).toBe(lampOnPage({ hue: 240, strength: 2 }, FIXED));
  });

  test('is gone from the page with the look it came with', () => {
    const root = document.createElement('div');
    root.style.setProperty('--live-swatch-size', '12px');
    applyThemeTo(root, SETTINGS, false, styleOf(own()), { ...FIXED, '--live-lamp-sfeerlamp': '#112233' });
    expect(root.style.getPropertyValue('--live-lamp-sfeerlamp')).toBe('#112233');
    const { '--live-swatch-size': _size, ...rest } = FIXED;
    applyThemeTo(root, SETTINGS, false, styleOf(own()), rest);
    expect([root.style.getPropertyValue('--live-lamp-sfeerlamp'), root.style.getPropertyValue('--live-swatch-size') !== '']).toEqual(['', true]);
  });
});

describe('the name of a plan', () => {
  const live: LiveTheme = { both: { 'page-bg': byLamp(), 'tile-bg': by('season', { winter: '#e4e9f2' }) } };
  const keyOf = (more: Partial<LiveFacts> = {}): string => planOf(live, more).key;

  test('changes with the light in a place, the half of the world and the names own CSS reads', () => {
    const slots = (deviceId: string) => ({ themeSlots: { 't-eigeneigeneigen1': { ...LAMPS, sfeerlamp: { deviceId } } } });
    const house = { themes: { 't-eigeneigeneigen1': live } };
    const keys = [keyOf(), keyOf({ slots: slots('lamp-2') }), keyOf({ live: { ...house, house: { south: true } } }), keyOf({ lamps: { slots: ['nachtlamp'], css: ['a { color: var(--live-lamp-nachtlamp) }'] } })];
    expect(new Set(keys).size).toBe(4);
    // a place that nothing follows makes no difference
    expect(keyOf({ slots: { themeSlots: { 't-eigeneigeneigen1': { ...LAMPS, anders: { deviceId: 'x' } } } } })).toBe(keyOf());
  });
});

describe('trying out one moment', () => {
  const draft: LiveTheme = { both: { 'page-bg': by('weather', { rain: '#dfe4ea', sun: '#fdf6e3' }), 'tile-bg': byHeat() }, light: { 'tile-bg': by('weather', { rain: '#eef2f8' }) }, dark: { 'page-bg': by('weather', { rain: '#101820' }) } };
  const trying: Partial<LiveFacts> = { changing: true, trying: true, draft };

  test('shows a moment that only that value has, at once, until it is over; everything else is fixed', () => {
    const on = page('12:00', { house: { ...lit(240), ...heat(25) } });
    on.live.plan(planOf(draft, trying));
    on.sky('rainy');
    on.tell(heat(5));
    expect([on.steps.length, on.timers.size]).toEqual([0, 0]);
    on.down();
    on.live.trial({ layer: 'both', name: 'page-bg', moment: 'sun' });
    expect(on.steps).toMatchObject([{ fade: false }]);
    const changed = Object.entries(on.live.shown()!.tokens).filter(([name, value]) => FIXED[name] !== value);
    expect(changed).toEqual([['--page-bg', '#fdf6e3']]);
    on.live.trial({ layer: 'both', name: 'page-bg', moment: 'rain' });
    expect(on.live.shown()!.tokens['--page-bg']).toBe('#dfe4ea');
    on.live.trial(null);
    expect([on.steps.length, on.live.shown(), on.timers.size]).toEqual([3, null, 0]);
  });

  test('shows nothing of a layer that is not on the page now, or of a moment that has no colour', () => {
    const on = page('12:00', { house: {} });
    on.live.plan(planOf(draft, trying));
    for (const what of [
      { layer: 'dark', name: 'page-bg', moment: 'rain' }, { layer: 'both', name: 'tile-bg', moment: 'low' }, { layer: 'both', name: 'page-bg', moment: 'snow' },
      { layer: 'both', name: 'section-bg', moment: 'rain' }, { layer: 'both', name: 'page-bg', moment: 'constructor' },
    ] as const) {
      on.live.trial(what);
      expect([what, on.live.shown()]).toEqual([what, null]);
    }
    on.live.trial({ layer: 'light', name: 'tile-bg', moment: 'rain' });
    expect(on.live.shown()!.tokens['--tile-bg']).toBe('#eef2f8');
    expect(on.steps).toHaveLength(1);
  });

  test('shows with it what else goes by the same source and has a colour for that moment, as it will be when that comes', () => {
    const night = (colour: string): LiveValue => by('sky', { night: colour });
    const tile = { 'tile-bg': night('#1b2430'), 'tile-fg': night('#f4f6fa'), 'tile-state-fg': night('#f4f6fa'), 'tile-icon-bg': night('#2a3646'), 'tile-icon-fg': night('#f4f6fa') };
    const dark: LiveTheme = { light: { ...tile, 'page-bg': by('season', { winter: '#e4ecf4' }), 'section-bg': by('sky', { day: '#eef4ee' }) } };
    const on = page('12:00', { house: {} });
    on.live.plan(planOf(dark, { ...trying, draft: dark }));
    const changed = (): Record<string, string> => Object.fromEntries(Object.entries(on.live.shown()!.tokens).filter(([name, value]) => FIXED[name] !== value));
    on.live.trial({ layer: 'light', name: 'tile-bg', moment: 'night' });
    expect(changed()).toMatchObject(Object.fromEntries(Object.entries(tile).map(([name, { colours }]) => [`--${name}`, colours['night']])));
    expect([changed()['--page-bg'], changed()['--section-bg']]).toEqual([undefined, undefined]);
    const first = on.live.shown()!.id;
    // two numbers are the same source only with the same device, value and limits
    const numbers: LiveTheme = { light: { 'page-bg': byHeat({ low: '#e4ecf4' }), 'section-bg': byHeat({ low: '#eef4fa' }), 'chip-bg': { ...byHeat({ low: '#e0e8f0' }), to: 30 } } };
    on.live.plan(planOf(numbers, { ...trying, draft: numbers }));
    on.live.trial({ layer: 'light', name: 'page-bg', moment: 'low' });
    expect(changed()).toEqual({ '--page-bg': '#e4ecf4', '--section-bg': '#eef4fa' });
    expect(on.live.shown()!.id).not.toBe(first);
  });

  test('can be read as well as anything else, and stays on while the theme is changed further', () => {
    const on = page('12:00', { house: {} });
    on.live.plan(planOf(draft, trying));
    on.live.trial({ layer: 'both', name: 'page-bg', moment: 'rain' });
    const other: LiveTheme = { both: { 'page-bg': by('weather', { rain: '#d2dae4' }) } };
    on.live.plan(planOf(other, { ...trying, draft: other }));
    expect(on.live.shown()!.tokens['--page-bg']).toBe('#d2dae4');
    on.live.plan({ ...planOf(other, { ...trying, draft: other }), key: 'other', reads: () => false });
    expect([on.live.shown(), on.steps.at(-1)!.shown]).toEqual([null, null]);
  });

  test('is over when the window closes, and what follows the house goes on', () => {
    const on = page('12:00', { house: {} });
    on.sky('rainy');
    on.live.plan(planOf(draft, trying));
    on.live.trial({ layer: 'both', name: 'page-bg', moment: 'sun' });
    on.live.plan(planOf(draft));
    expect(on.live.shown()!.tokens['--page-bg']).toBe('#dfe4ea');
    on.live.plan(planOf(draft, trying));
    expect(on.live.shown()).toBeNull();
  });

  test('is not there on a page that never follows anything', () => {
    for (const reason of [{ safe: true }, { contrast: true }, { off: true }, { night: true }, { pairing: true }]) expect(livePlan(factsOf(draft, { ...trying, ...reason }))).toBeNull();
    expect(livePlan(factsOf(draft, { changing: true }))).toBeNull();
  });
});
