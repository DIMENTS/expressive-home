import { expect, test } from 'vitest';
import { ALARMS, keptOffTiles } from '../../src/files/no-tile';
import type { StoredFile } from '../../src/files/types';
import { BUILT_IN } from '../../src/theme/look';
import { computeLook, dangerRoles, styleOf } from '../../src/theme/styles';

// What came from someone else and is mostly the red of an alarm may not lie on a tile: a hub knows no theme, so it
// goes by the reds that danger has whatever the theme is.

const file = (more: Partial<StoredFile>): StoredFile => ({
  id: 'a'.repeat(32), name: 'avondmeer', aliases: [], kind: 'photo', type: 'image/webp', bytes: 1000, small: 100, light: true,
  added: '2026-01-01T00:00:00.000Z', hash: 'b'.repeat(64), seal: '', by: 'laptop', from: 'package', ...more,
});

test('the reds are those an alarm has with every theme in the normal contrast, whatever its main colour: by day, and at night', () => {
  const plain = BUILT_IN.filter((theme) => styleOf(theme).contrast === 0);
  expect(plain.length).toBeGreaterThan(1);
  for (const theme of plain) for (const seed of ['#3b6939', '#c81e28', '#2050a0']) for (const [at, mode] of (['light', 'dark'] as const).entries()) {
    const tokens = computeLook(styleOf(theme), { seed, mode, density: 'comfortable' }, false);
    expect([tokens['--tile-alert-bg'], tokens['--tile-icon-alert-bg']]).toEqual(['var(--c-error-container)', 'var(--c-error)']);
    expect(ALARMS[at]).toEqual({ '--tile-alert-bg': tokens['--c-error-container'], '--tile-icon-alert-bg': tokens['--c-error'] });
  }
});

test.each(['#ffdad6', '#ba1a1a', '#93000a', '#ffb4ab'])('mostly %s, and from a package: not on a tile', (red) => {
  expect(keptOffTiles(file({ colours: [red, '#2050a0'], average: '#8090c0' }))).toBe(true);
  expect(keptOffTiles(file({ colours: ['#2050a0'], average: red }))).toBe(true);
  // some of it says nothing
  expect(keptOffTiles(file({ colours: ['#2050a0', red], average: '#8090c0' }))).toBe(false);
  // what somebody of the house brought in is theirs
  expect(keptOffTiles(file({ colours: [red], average: red, from: 'house' }))).toBe(false);
});

test('nor one that is mostly the stronger red that a tile with an alarm has with more contrast, by day and at night', () => {
  for (const contrast of [0.5, 1]) for (const mode of ['light', 'dark'] as const) for (const seed of ['#3b6939', '#c81e28', '#2050a0']) {
    const red = dangerRoles(seed, mode, contrast)['--c-error-container']!;
    expect([red, keptOffTiles(file({ colours: [red], average: '#8090c0' })), keptOffTiles(file({ colours: ['#2050a0'], average: red }))]).toEqual([red, true, true]);
  }
  // the lightest and the darkest red of its icon are what many a pale or dark photo has most of: those are no tile with an alarm
  for (const other of ['#ffece9', '#600004', '#e07020', '#b03060']) expect([other, keptOffTiles(file({ colours: [other], average: other }))]).toEqual([other, false]);
});

test('a font, or a photo in other colours, may lie anywhere', () => {
  expect([keptOffTiles(file({ kind: 'font' })), keptOffTiles(file({ colours: ['#2050a0'], average: '#305080' }))]).toEqual([false, false]);
});

test('of one line it is worked out once', () => {
  const line = file({ colours: ['#93000a'] });
  let asked = 0;
  const colours = line.colours!;
  Object.defineProperty(line, 'colours', { get: () => { asked += 1; return colours; } });
  expect([keptOffTiles(line), keptOffTiles(line), keptOffTiles(line)]).toEqual([true, true, true]);
  expect(asked).toBe(1);
});
