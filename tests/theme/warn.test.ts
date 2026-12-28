import { Hct, argbFromHex } from '@material/material-color-utilities';
import { expect, test } from 'vitest';
import { BUILT_IN } from '../../src/theme/look';
import { DASHBOARD_ROLES, PROTECTED_NAMES } from '../../src/theme/bases';
import { WARN_ROLES, computeTokens, warnRoles } from '../../src/theme/engine';
import { TEXT_PAIRS, coloursOf, legibility, warnStandsOut, type Pair } from '../../src/theme/legible';
import { rustigExpressive } from '../../src/theme/rustig-expressive';
import { computeLook, sectionLook, styleOf } from '../../src/theme/styles';
import { STATE_NAMES } from '../../src/theme/css/parts';
import { TILE_PARTS } from '../../src/ui/part-names';

/** The built-in colours, and a red, a purple and an orange: harmonising would pull attention towards danger there. */
const SEEDS = [...rustigExpressive.color.presets.map((preset) => preset.seed), '#b3261e', '#7d4cff', '#ff6d00', '#e91e63'];
const MODES = ['light', 'dark'] as const;
const NAMES = ['--c-warn', '--c-on-warn', '--c-warn-container', '--c-on-warn-container'];
const TILE_NAMES = ['--tile-warn-bg', '--tile-warn-fg', '--tile-icon-warn-bg', '--tile-icon-warn-fg', '--tile-cell-warn-bg', '--tile-cell-warn-fg', '--tank-warn-fill', '--tank-warn-track', '--tank-alert-fill', '--tank-alert-track'];
/** The dot before a value of three with attention, in a row where its cell has no ground: a mark on the tile. */
const DOT: Pair = { id: 'tile-cell-warn-dot', fg: '--tile-icon-warn-bg', stack: ['--tile-bg', '--section-bg', '--page-bg'], min: 3 };
/** The bar of a tank on an amber and on a red tile. */
const BARS: Pair[] = [
  { id: 'tank-warn', fg: '--tank-warn-fill', stack: ['--tank-warn-track', '--tile-warn-bg', '--section-bg', '--page-bg'], min: 3 },
  { id: 'tank-alert', fg: '--tank-alert-fill', stack: ['--tank-alert-track', '--tile-alert-bg', '--section-bg', '--page-bg'], min: 3 },
];
const hue = (hex: string): number => Hct.fromInt(argbFromHex(hex)).hue;

test('attention is an amber near the base colour, but never turns towards the red of danger', () => {
  for (const seed of SEEDS) {
    for (const mode of MODES) {
      for (const contrast of [0, 0.5, 1]) {
        const roles = warnRoles(seed, mode, contrast);
        expect(Object.keys(roles)).toEqual(NAMES);
        for (const name of ['--c-warn', '--c-warn-container']) {
          expect([seed, mode, contrast, name, hue(roles[name]!) >= 69.5 && hue(roles[name]!) <= 95.5]).toEqual([seed, mode, contrast, name, true]);
        }
      }
    }
  }
  // harmonised: a green base pulls the amber towards yellow, a red one would pull it to orange and is held back
  expect(hue(warnRoles('#3b6939', 'light', 0)['--c-warn-container']!)).toBeGreaterThan(hue(warnRoles('#b3261e', 'light', 0)['--c-warn-container']!));
});

test('the contrast knob makes attention stronger, as it does danger', () => {
  const normal = warnRoles('#3b6939', 'light', 0);
  const highest = warnRoles('#3b6939', 'light', 1);
  expect(highest['--c-on-warn-container']).not.toBe(normal['--c-on-warn-container']);
});

test('every style has the roles of attention, worked out with its own contrast, and the parts that use them', () => {
  for (const file of BUILT_IN) {
    for (const mode of MODES) {
      const style = styleOf(file);
      const tokens = computeLook(style, { seed: '#3b6939', mode, density: 'comfortable' }, false);
      expect(Object.fromEntries(NAMES.map((name) => [name, tokens[name]]))).toEqual(warnRoles('#3b6939', mode, style.contrast));
      for (const name of TILE_NAMES) expect([file.id, name, typeof tokens[name]]).toEqual([file.id, name, 'string']);
    }
  }
  expect(computeTokens(rustigExpressive, { seed: '#3b6939', mode: 'light', density: 'comfortable' }, false)['--c-warn']).toBe(warnRoles('#3b6939', 'light', 0)['--c-warn']);
});

test('attention stays the dashboard’s: no theme sets it, and a section with its own colour keeps it', () => {
  for (const name of NAMES) expect(DASHBOARD_ROLES.has(name)).toBe(true);
  for (const name of TILE_NAMES) expect(PROTECTED_NAMES).toContain(name);
  expect(WARN_ROLES.map((role) => `--c-${role}`)).toEqual(NAMES);
  for (const file of BUILT_IN) for (const name of NAMES) expect(Object.keys(sectionLook(styleOf(file), '#b3261e', 'light'))).not.toContain(name);
});

test('a tile with attention looks different from a plain tile and from an alarm, and its texts, dot and bar read, with every style and colour', () => {
  for (const file of BUILT_IN) {
    for (const seed of SEEDS) {
      for (const mode of MODES) {
        const tokens = computeLook(styleOf(file), { seed, mode, density: 'comfortable' }, false);
        expect([file.id, seed, mode, warnStandsOut(tokens)]).toEqual([file.id, seed, mode, true]);
        const ids = ['tile-warn', 'tile-icon-warn', 'tile-cell-warn', 'tile-cell-warn-dot', 'tank-warn', 'tank-alert'];
        const pairs = legibility(tokens, [...TEXT_PAIRS, DOT, ...BARS]).filter((result) => ids.includes(result.id));
        expect(pairs.map((result) => [file.id, seed, mode, result.id, result.ok])).toEqual(ids.map((id) => [file.id, seed, mode, id, true]));
      }
    }
  }
  const tokens = computeLook(styleOf(BUILT_IN[0]!), { seed: '#3b6939', mode: 'light', density: 'comfortable' }, false);
  expect(warnStandsOut({ ...tokens, '--tile-warn-bg': tokens['--tile-bg']! })).toBe(false);
  expect(warnStandsOut({ ...tokens, '--tile-warn-bg': tokens['--tile-alert-bg']! })).toBe(false);
});

test('attention and alarm are never see-through, not even in a glass style', () => {
  const glass = BUILT_IN.find((file) => file.base === 'glas')!;
  for (const mode of MODES) {
    const tokens = computeLook(styleOf(glass), { seed: '#3b6939', mode, density: 'comfortable' }, false);
    for (const name of ['--tile-warn-bg', '--tile-cell-warn-bg', '--tile-alert-bg']) {
      expect([name, coloursOf(tokens[name]!, tokens)?.every((colour) => colour.a === 1)]).toEqual([name, true]);
    }
  }
});

test('own CSS can reach a tile with attention as the part warn', () => {
  expect(STATE_NAMES).toContain('warn');
  expect(TILE_PARTS.split(', ')).toContain('warn');
});
