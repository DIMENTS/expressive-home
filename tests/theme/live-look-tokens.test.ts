import { expect, test } from 'vitest';
import { DASHBOARD_ROLES, isProtectedName } from '../../src/theme/bases';
import { colorTokens } from '../../src/theme/engine';
import { BUILT_IN, type ThemeFile } from '../../src/theme/look';
import { mixOklab } from '../../src/theme/oklab';
import { rustigExpressive } from '../../src/theme/rustig-expressive';
import { computeLook, styleOf, type LivePart } from '../../src/theme/styles';
import type { ShownSettings } from '../../src/theme/types';
import { entryOf } from '../../src/theme/values/catalogue';

const leeg: ThemeFile = { ...BUILT_IN[0]!, format: 2, id: 't-leeg000000000000', base: 'leeg' };
const FILES = [...BUILT_IN, leeg];
const MODES = ['light', 'dark'] as const;
const settings = (mode: 'light' | 'dark', seed = '#3b6939'): ShownSettings => ({ seed, mode, density: 'comfortable' });
const look = (file: ThemeFile, mode: 'light' | 'dark', live?: LivePart, seed?: string): Record<string, string> => computeLook(styleOf(file), settings(mode, seed), false, live);

test('a look that follows nothing is to the letter the look it was', () => {
  for (const file of FILES) for (const mode of MODES) {
    const fixed = JSON.stringify(look(file, mode));
    for (const nothing of [undefined, {}, { values: {} }, { seed: [] }, { seed: 'blue' }, { seed: [['blue', 1] as const] }, { seed: [['#3a5ba9', 0] as const] }, { seed: '#3b6939' }]) {
      // the empty base keeps its own accent as long as nobody chose a colour
      if (file.base === 'leeg' && nothing?.seed === '#3b6939') continue;
      expect(JSON.stringify(look(file, mode, nothing)), `${file.base} ${mode} ${JSON.stringify(nothing)}`).toBe(fixed);
    }
  }
});

test('a base colour that follows something changes the roles, and nothing of danger, attention, what is protected, or what is no colour', () => {
  for (const file of FILES) for (const mode of MODES) {
    const [fixed, live] = [look(file, mode), look(file, mode, { seed: '#6750a4' })];
    const changed = Object.keys(fixed).filter((name) => fixed[name] !== live[name]);
    expect(Object.keys(live)).toEqual(Object.keys(fixed));
    if (file.base === 'leeg') expect(changed).toEqual(expect.arrayContaining(['--c-primary', '--c-primary-container', '--c-tertiary']));
    // every role that is a colour: black and white have none to give
    else expect(changed).toEqual(expect.arrayContaining(Object.keys(colorTokens('#6750a4', mode, 0)).filter((name) => !DASHBOARD_ROLES.has(name) && !['#000000', '#ffffff'].includes(fixed[name]!))));
    expect(changed.filter((name) => DASHBOARD_ROLES.has(name) || isProtectedName(name)), `${file.base} ${mode}`).toEqual([]);
    expect(changed.filter((name) => entryOf(name.slice(2))?.kind.kind !== 'colour'), `${file.base} ${mode}`).toEqual([]);
  }
});

test('a base colour alone is the look with that colour, but for danger and attention', () => {
  for (const file of FILES) for (const mode of MODES) {
    const [live, chosen] = [look(file, mode, { seed: '#6750a4' }), look(file, mode, undefined, '#6750a4')];
    expect(Object.keys(live).filter((name) => live[name] !== chosen[name] && !DASHBOARD_ROLES.has(name)), `${file.base} ${mode}`).toEqual([]);
    expect(live['--c-error']).toBe(look(file, mode)['--c-error']);
  }
});

test('between two colours every role lies between, by their share; what is left of it is the fixed colour', () => {
  const [night, morning, fixed] = ['#2b4c8c', '#e08a4f', '#3b6939'].map((seed) => look(BUILT_IN[1]!, 'light', undefined, seed));
  const half = look(BUILT_IN[1]!, 'light', { seed: [['#2b4c8c', 0.5], ['#e08a4f', 0.5]] });
  expect(half['--c-primary']).toBe(mixOklab(night!['--c-primary']!, morning!['--c-primary']!, 0.5));
  const mostly = look(BUILT_IN[1]!, 'light', { seed: [['#e08a4f', 0.25]] });
  expect(mostly['--c-surface-container']).toBe(mixOklab(fixed!['--c-surface-container']!, morning!['--c-surface-container']!, 0.25));
  // the empty base mixes its accent, from its own when nobody chose a colour, and its letters on it are black or white
  const accent = look(leeg, 'dark')['--c-primary']!;
  const part = look(leeg, 'dark', { seed: [['#e08a4f', 0.25]] });
  expect(part['--c-primary']).toBe(mixOklab(accent, '#e08a4f', 0.25));
  expect(['#111111', '#ffffff']).toContain(part['--c-on-primary']);
});

test('a value that follows something wins from the fixed one, also from one for light or dark alone', () => {
  const file: ThemeFile = { ...BUILT_IN[0]!, format: 2, id: 't-own0000000000000', values: { both: { 'page-bg': '#111111', 'c-primary': '#222222' }, dark: { 'page-bg': '#333333' } } };
  for (const mode of MODES) {
    const live = look(file, mode, { values: { 'page-bg': 'linear-gradient(180deg, #0B1D45 0%, var(--c-surface-container) 100%)', 'c-primary': '#9fcbee' } });
    expect([live['--page-bg'], live['--c-primary']]).toEqual(['linear-gradient(180deg, #0b1d45 0%, var(--c-surface-container) 100%)', '#9fcbee']);
    expect({ ...live, '--page-bg': '', '--c-primary': '' }).toEqual({ ...look(file, mode), '--page-bg': '', '--c-primary': '' });
  }
  // over a base colour that follows something as well
  expect(look(file, 'light', { seed: '#6750a4', values: { 'c-primary': '#9fcbee' } })['--c-primary']).toBe('#9fcbee');
  expect(look(file, 'light', { seed: '#6750a4' })['--c-primary']).toBe('#222222');
});

test('a value that may not follow anything changes nothing, whatever it says', () => {
  const fixed = look(BUILT_IN[0]!, 'light');
  for (const [name, value] of Object.entries({ 'c-error': '#00ff00', 'tile-alert-bg': '#ffffff', 'tile-radius': '4px', 'motion-spatial': '1s', 'live-lamp-x': '#ffffff', 'page-bg': 'url(x)', 'tile-bg': 'linear-gradient(0deg, #111111, #222222)', nothing: '#ffffff', __proto__x: '#ffffff' })) {
    expect(look(BUILT_IN[0]!, 'light', { values: { [name]: value } }), name).toEqual(fixed);
  }
  expect(fixed['--c-surface']).toBe(colorTokens(rustigExpressive.color.defaultSeed, 'light', 0)['--c-surface']);
});

test('what a style has of itself is written out once, however many colours come over it', () => {
  const style = styleOf(BUILT_IN[0]!);
  let read = 0;
  const counted = (record: Record<string, string>): Record<string, string> => new Proxy(record, { ownKeys: (of) => { read += 1; return Reflect.ownKeys(of); } });
  const watched = { ...style, system: counted(style.system), components: counted(style.components) };
  for (const seed of ['#6750a4', '#a6422a', '#3a5ba9']) for (const mode of MODES) {
    expect(JSON.stringify(computeLook(watched, settings(mode), false, { seed }))).toBe(JSON.stringify(computeLook(style, settings(mode), false, { seed })));
  }
  // two records, each for light and for dark
  expect(read).toBe(4);

  // and what a theme sets itself is looked at once for light and once for dark
  read = 0;
  const own = { ...style, values: { both: counted({ 'tile-radius': '4px', 'c-primary': '#123456' }), light: {}, dark: {} } };
  for (const seed of ['#6750a4', '#a6422a', '#3a5ba9']) for (const mode of MODES) {
    expect(computeLook(own, settings(mode), false, { seed })).toMatchObject({ '--tile-radius': '4px', '--c-primary': '#123456' });
  }
  expect(read).toBe(2);
});
