import { expect, test } from 'vitest';
import { DASHBOARD_ROLES, PROTECTED_NAMES } from '../../src/theme/bases';
import { LIVE_LIMITS, LIVE_MOMENTS, SKY_FILLED, checkLiveValue, liveCount, liveSlots, mayFollow, readLive, type LiveTheme } from '../../src/theme/live-file';
import { isValidSeed } from '../../src/theme/engine';
import { CATALOGUE } from '../../src/theme/values/catalogue';

const sky = (colours: Record<string, unknown>) => ({ source: 'sky', colours });
/** What is read, and what fell away. */
function read(raw: unknown): { live: unknown; dropped: string[] } {
  const dropped: string[] = [];
  return { live: readLive(raw, dropped), dropped };
}

test('the base colour follows the sky with a colour per moment, each of which may be missing', () => {
  const all = sky({ night: '#2b4c8c', morning: '#E08A4F', day: '#5aa9e6', evening: '#a4588c' });
  expect(read({ seed: all })).toEqual({ live: { seed: { source: 'sky', colours: { night: '#2b4c8c', morning: '#e08a4f', day: '#5aa9e6', evening: '#a4588c' } } }, dropped: [] });
  for (const moment of LIVE_MOMENTS.sky) {
    const { [moment]: _gone, ...rest } = all.colours;
    expect(read({ seed: sky(rest) }).dropped).toEqual([]);
    expect(Object.keys(readLive({ seed: sky(rest) })!.seed!.colours)).toEqual(LIVE_MOMENTS.sky.filter((other) => other !== moment));
  }
});

test('the base colour follows a lamp by the name of its place, without a colour of its own', () => {
  expect(read({ seed: { source: 'lamp', slot: 'sfeerlamp' } })).toEqual({ live: { seed: { source: 'lamp', colours: {}, slot: 'sfeerlamp' } }, dropped: [] });
  for (const slot of [undefined, '', 'Sfeerlamp', '1lamp', 'constructor', 'prototype', 'toString', '__proto__', 'light_hue', 'x'.repeat(25), 7]) {
    expect(read({ seed: { source: 'lamp', colours: {}, slot } }), String(slot)).toEqual({ live: undefined, dropped: ['live.seed'] });
  }
  expect(read({ seed: { source: 'lamp', slot: 'lamp', colours: { night: '#2b4c8c' } } })).toEqual({ live: { seed: { source: 'lamp', colours: {}, slot: 'lamp' } }, dropped: ['live.seed.night'] });
});

test('what is no colour, no moment or no source here falls away, and is named', () => {
  expect(read({ seed: sky({ night: 'blue', morning: '#e08a4f', noon: '#5aa9e6', evening: 7, day: 'var(--c-primary)' }) }))
    .toEqual({ live: { seed: { source: 'sky', colours: { morning: '#e08a4f' } } }, dropped: ['live.seed.night', 'live.seed.noon', 'live.seed.evening', 'live.seed.day'] });
  expect(read({ seed: { source: 'moon', colours: { full: '#ffffff' } }, both: { 'page-bg': sky({ day: '#9fcbee' }) } }))
    .toEqual({ live: { both: { 'page-bg': { source: 'sky', colours: { day: '#9fcbee' } } } }, dropped: ['live.seed'] });
  expect(read({ both: { 'page-bg': sky({ night: 'url(https://example.com/x.png)' }) } }).dropped).toEqual(['live.both.page-bg.night']);
  expect(read({ both: 'all of them', summer: {}, light: { 'page-bg': 'blue' } })).toEqual({ live: undefined, dropped: ['live.both', 'live.light.page-bg', 'live.summer'] });
  for (const nothing of [undefined, null, 7, 'sky', [], {}]) expect(readLive(nothing)).toBeUndefined();
});

test('nothing is read from what every object has', () => {
  const raw = JSON.parse('{"seed":{"source":"constructor","colours":{}},"both":{"__proto__":{"source":"sky","colours":{"day":"#9fcbee"}},"constructor":{"source":"sky","colours":{"day":"#9fcbee"}},"page-bg":{"source":"sky","colours":{"__proto__":"#9fcbee","toString":"#9fcbee"}}},"__proto__":{"seed":{"source":"sky","colours":{}}}}') as unknown;
  const { live, dropped } = read(raw);
  expect(live).toEqual({ both: { 'page-bg': { source: 'sky', colours: {} } } });
  expect(dropped.sort()).toEqual(['live.__proto__', 'live.both.__proto__', 'live.both.constructor', 'live.both.page-bg.__proto__', 'live.both.page-bg.toString', 'live.seed']);
  expect(readLive(Object.create({ seed: sky({ day: '#9fcbee' }) }))).toBeUndefined();
  expect(readLive({ seed: Object.create(sky({ day: '#9fcbee' })) as object })).toBeUndefined();
});

test('only a colour can follow something: never danger or a warning, a size, a shape, a letter or a movement', () => {
  for (const name of ['page-bg', 'tile-bg', 'c-primary', 'c-surface-container', 'section-bg', 'rest-bg']) expect(mayFollow(name), name).toBe(true);
  for (const name of [...DASHBOARD_ROLES, ...PROTECTED_NAMES]) expect(mayFollow(name.slice(2)), name).toBe(false);
  for (const name of ['page-photo', 'page-veil', 'shape-md', 'tile-radius', 'font-family', 'weight-strong', 'type-value-size', 'motion-spatial', 'press-scale', 'density-page-pad', 'easing-spatial', 'live-lamp-sfeerlamp', '--page-bg', 'constructor', '__proto__', '']) {
    expect(mayFollow(name), name).toBe(false);
  }
  // whatever the dashboard has: a name that may follow is a colour and nothing else
  for (const entry of CATALOGUE.filter((other) => mayFollow(other.name))) expect(entry.kind.kind, entry.name).toBe('colour');
  expect(read({ both: { 'tile-alert-bg': sky({ day: '#9fcbee' }), 'c-error': sky({ day: '#9fcbee' }), 'tile-radius': sky({ day: '4px' }) } })).toEqual({ live: undefined, dropped: ['live.both.tile-alert-bg', 'live.both.c-error', 'live.both.tile-radius'] });
});

test('a value per moment is a colour, or behind the page a plain gradient, and is written anew', () => {
  expect(checkLiveValue('tile-bg', ' #9FCBEE ')).toBe('#9fcbee');
  expect(checkLiveValue('tile-bg', 'var(--c-primary)')).toBe('var(--c-primary)');
  expect(checkLiveValue('page-bg', 'color-mix(in  srgb, #9fcbee 45%, var(--c-surface-container))')).toBe('color-mix(in srgb, #9fcbee 45%, var(--c-surface-container))');
  // the colours others refer to are plain ones
  expect([checkLiveValue('c-primary', '#9fcbee'), checkLiveValue('c-primary', 'var(--c-secondary)')]).toEqual(['#9fcbee', null]);

  const good: [string, string][] = [
    ['linear-gradient(180deg, #0b1d45 0%, var(--c-surface-container) 100%)', 'linear-gradient(180deg, #0b1d45 0%, var(--c-surface-container) 100%)'],
    ['linear-gradient( 0deg,#0B1D45,#9fcbee )', 'linear-gradient(0deg, #0b1d45, #9fcbee)'],
    ['linear-gradient(360deg, #0b1d45, #9fcbee 30%, transparent 60%, color-mix(in srgb, #ffffff 40%, var(--c-primary)) 100%)', 'linear-gradient(360deg, #0b1d45, #9fcbee 30%, transparent 60%, color-mix(in srgb, #ffffff 40%, var(--c-primary)) 100%)'],
  ];
  for (const [text, written] of good) expect(checkLiveValue('page-bg', text), text).toBe(written);
  // what the styles themselves put behind the page
  const { kind } = CATALOGUE.find((entry) => entry.name === 'page-bg')!;
  for (const text of kind.kind === 'fixed' ? [] : kind.also) expect(checkLiveValue('page-bg', text), text).toBe(text);

  const bad = [
    'linear-gradient(180deg, #0b1d45)', 'linear-gradient(180deg, #111111, #222222, #333333, #444444, #555555)', 'linear-gradient(#0b1d45, #9fcbee)', 'linear-gradient(to top, #0b1d45, #9fcbee)',
    'linear-gradient(22.5deg, #0b1d45, #9fcbee)', 'linear-gradient(361deg, #0b1d45, #9fcbee)', 'linear-gradient(-10deg, #0b1d45, #9fcbee)', 'linear-gradient(180deg, #0b1d45 12.5%, #9fcbee)', 'linear-gradient(180deg, #0b1d45 101%, #9fcbee)',
    'linear-gradient(180deg, #0b1d45 10px, #9fcbee)', 'linear-gradient(180deg, #0b1d45 10% 20%, #9fcbee)', 'linear-gradient(180deg, url(x), #9fcbee)', 'linear-gradient(180deg, var(--page-bg), #9fcbee)', 'linear-gradient(180deg, var(--c-error), #9fcbee)',
    'linear-gradient(180deg, #0b1d45, linear-gradient(180deg, #0b1d45, #9fcbee))', 'linear-gradient(180deg, #0b1d45, #9fcbee), url(x)', 'linear-gradient(180deg, #0b1d45, #9fcbee', 'linear-gradient(180deg, #0b1d45, #9fcbee))',
    'radial-gradient(#0b1d45, #9fcbee)', 'repeating-linear-gradient(180deg, #0b1d45, #9fcbee)', 'url(x)', 'var(--tile-bg)', 'red', '', `#9fcbee${' '.repeat(3)}/*${'x'.repeat(200)}*/`,
    `linear-gradient(180deg, ${Array(4).fill('color-mix(in srgb, var(--c-on-secondary-container) 45%, #0b1d45)').join(', ')})`,
  ];
  for (const text of bad) expect(checkLiveValue('page-bg', text), text).toBeNull();
  // a colour elsewhere is also used for letters and lines, which a gradient cannot be
  for (const name of ['tile-bg', 'page-fg', 'c-primary', 'section-bg']) expect(checkLiveValue(name, good[0]![0]), name).toBeNull();
  expect(checkLiveValue('tile-radius', '#9fcbee')).toBeNull();
});

test('there are at most 24 values, the base colour among them, and eight moments; what is beyond that is named', () => {
  const names = CATALOGUE.filter((entry) => mayFollow(entry.name)).map((entry) => entry.name).slice(0, 25);
  const following = Object.fromEntries(names.map((name) => [name, sky({ day: '#9fcbee' })]));
  const { live, dropped } = read({ both: following });
  expect(Object.keys((live as { both: object }).both)).toHaveLength(LIVE_LIMITS.values);
  expect(dropped).toEqual([`live.both.${names[24]}`]);
  expect(read({ seed: sky({}), both: following }).dropped).toEqual([`live.both.${names[23]}`, `live.both.${names[24]}`]);
  expect(read({ dark: { 'page-bg': sky({ day: '#9fcbee' }) }, both: following }).dropped).toEqual([`live.both.${names[24]}`, 'live.dark.page-bg']);
  // what fell away for another reason takes no place
  expect(read({ both: { 'tile-radius': sky({}), ...Object.fromEntries(Object.entries(following).slice(0, 24)) } }).dropped).toEqual(['live.both.tile-radius']);

  const many = Object.fromEntries([...Array.from({ length: 8 }, (_, i) => [`x${i}`, '#9fcbee']), ['day', '#9fcbee']]);
  expect(read({ seed: sky(many) })).toEqual({ live: { seed: { source: 'sky', colours: {} } }, dropped: [...Array.from({ length: 8 }, (_, i) => `live.seed.x${i}`), 'live.seed.day'] });
  expect(Math.max(...Object.values(LIVE_MOMENTS).map((moments) => moments.length))).toBeLessThanOrEqual(LIVE_LIMITS.moments);
});

test('the sky as it is filled in beforehand has a colour for the night, the morning and the evening; the day keeps the base colour', () => {
  expect(readLive({ seed: SKY_FILLED })).toEqual({ seed: SKY_FILLED });
  expect(Object.keys(SKY_FILLED.colours).sort()).toEqual(['evening', 'morning', 'night']);
  expect(Object.values(SKY_FILLED.colours).every(isValidSeed)).toBe(true);
});

/** A colour for each moment of a source, no two the same. */
const perMoment = (source: keyof typeof LIVE_MOMENTS): Record<string, string> => Object.fromEntries(LIVE_MOMENTS[source].map((moment, i) => [moment, `#0${i}1020`]));
const value = (more: Record<string, unknown> = {}) => ({ source: 'value', colours: { low: '#2b4c8c', high: '#e08a4f' }, slot: 'buiten', prop: 'measure_temperature', from: 0, to: 25, ...more });

test('every source comes back as it was: the sky, the weather, the season, a lamp and a value', () => {
  expect([LIVE_MOMENTS.sky.length, LIVE_MOMENTS.weather.length, LIVE_MOMENTS.season.length, LIVE_MOMENTS.lamp.length, LIVE_MOMENTS.value.length]).toEqual([4, 7, 4, 0, 2]);
  const { slot: _slot, ...net } = value({ prop: 'net', from: -2000, to: 3000.5 });
  const all: LiveTheme = {
    seed: { source: 'weather', colours: perMoment('weather') },
    both: {
      'page-bg': { source: 'sky', colours: perMoment('sky') },
      'tile-bg': { source: 'season', colours: perMoment('season') },
      'section-bg': { source: 'lamp', colours: {}, slot: 'sfeerlamp' },
    },
    light: { 'page-bg': value() as LiveTheme['seed'] & {} },
    dark: { 'page-bg': net as LiveTheme['seed'] & {} },
  };
  expect(read(JSON.parse(JSON.stringify(all)))).toEqual({ live: all, dropped: [] });
  expect(JSON.stringify(readLive(all))).toBe(JSON.stringify(readLive(readLive(all))));
  // the net power is of the whole house: no device goes with it
  expect(read({ both: { 'page-bg': { ...net, slot: 'zonnepanelen' } } })).toEqual({ live: { both: { 'page-bg': net } }, dropped: [] });
  // the higher limit first: the other way around
  expect(read({ both: { 'page-bg': value({ from: 25, to: 0 }) } })).toEqual({ live: { both: { 'page-bg': value({ from: 25, to: 0 }) } }, dropped: [] });
  // what another source has is not kept with one that has no use for it
  expect(read({ seed: { ...sky({ day: '#9fcbee' }), slot: 'lamp', prop: 'dim', from: 0, to: 1 } }).live).toEqual({ seed: sky({ day: '#9fcbee' }) });
});

test('a moment may be missing; one that is not of its source, or no colour for that name, falls away', () => {
  for (const source of ['sky', 'weather', 'season'] as const) {
    for (const moment of LIVE_MOMENTS[source]) {
      const { [moment]: _gone, ...rest } = perMoment(source);
      expect(read({ both: { 'page-bg': { source, colours: rest } } })).toEqual({ live: { both: { 'page-bg': { source, colours: rest } } }, dropped: [] });
    }
  }
  expect(read({ both: { 'page-bg': value({ colours: { high: '#e08a4f' } }) } }).dropped).toEqual([]);
  expect(read({ both: { 'page-bg': { source: 'weather', colours: { rain: '#0b1d45', night: '#0b1d45', hail: '#0b1d45' } } } }))
    .toEqual({ live: { both: { 'page-bg': { source: 'weather', colours: { rain: '#0b1d45' } } } }, dropped: ['live.both.page-bg.night', 'live.both.page-bg.hail'] });
  expect(read({ light: { 'tile-bg': { source: 'season', colours: { winter: 'linear-gradient(0deg, #0b1d45, #9fcbee)', summer: '#FFEEAA' } } } }))
    .toEqual({ live: { light: { 'tile-bg': { source: 'season', colours: { summer: '#ffeeaa' } } } }, dropped: ['live.light.tile-bg.winter'] });
  expect(read({ seed: { source: 'season', colours: { winter: 'var(--c-primary)', summer: '#ffeeaa' } } }).dropped).toEqual(['live.seed.winter']);
});

test('a value needs a device by the name of its place, which one of it, and two limits that are apart', () => {
  const bad: Record<string, unknown>[] = [
    { from: '0' }, { from: NaN }, { from: undefined }, { to: Infinity }, { to: null }, { to: undefined }, { from: 25 }, { from: 0, to: -0 },
    { slot: undefined }, { slot: 'Buiten' }, { slot: 'b'.repeat(25) }, { slot: 'constructor' }, { slot: '__proto__' }, { slot: 'toString' }, { slot: 'prototype' }, { slot: 'net' }, { slot: 'measure_power' }, { slot: 7 },
    { prop: undefined }, { prop: '' }, { prop: 7 }, { prop: 'constructor' }, { prop: '__proto__' }, { prop: 'toString' }, { prop: 'measure temperature' }, { prop: '{net}' }, { prop: 'm'.repeat(65) }, { prop: '.outside' }, { prop: 'outside.' },
  ];
  for (const more of bad) expect(read({ both: { 'page-bg': value(more) } }), JSON.stringify(more)).toEqual({ live: undefined, dropped: ['live.both.page-bg'] });
  for (const prop of ['dim', 'measure_power', 'measure_power.phase1', 'measure_temperature.outside_2', 'measure_x.L1', 'measure_x.my-sensor', 'm'.repeat(64)]) {
    expect(read({ both: { 'page-bg': value({ prop }) } }), prop).toEqual({ live: { both: { 'page-bg': value({ prop }) } }, dropped: [] });
  }
});

test('which places have to be filled in: each once, and with a lamp wherever it is a lamp for one of them', () => {
  const of = (slot: string, more: Record<string, unknown> = {}) => value({ slot, ...more });
  const live = readLive({
    seed: { source: 'lamp', slot: 'sfeerlamp' },
    both: { 'page-bg': of('buiten'), 'tile-bg': of('leeslamp', { prop: 'dim' }), 'section-bg': { source: 'lamp', slot: 'sfeerlamp' } },
    light: { 'page-bg': { source: 'lamp', slot: 'leeslamp' }, 'tile-bg': sky({ day: '#9fcbee' }) },
    dark: { 'page-bg': of('buiten', { prop: 'measure_humidity' }), 'tile-bg': of('x', { prop: 'net' }) },
  });
  expect(liveSlots(live)).toEqual([{ name: 'sfeerlamp', for: 'lamp' }, { name: 'buiten', for: 'number' }, { name: 'leeslamp', for: 'lamp' }]);
  expect(liveCount(live)).toBe(8);
  expect([liveSlots(undefined), liveCount(undefined), liveSlots({ seed: SKY_FILLED }), liveCount({ seed: SKY_FILLED })]).toEqual([[], 0, [], 1]);
});
