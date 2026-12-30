import { expect, test } from 'vitest';
import { contrastOf, coloursOf, type Rgba } from '../../src/theme/legible';
import { BUILT_IN } from '../../src/theme/look';
import { computeLook, styleOf } from '../../src/theme/styles';

/** What lies over a widget that fills the screen, whatever that widget draws under it. */
const NAMES = ['corner-button-bg', 'corner-button-fg', 'corner-button-ring', 'corner-menu-title', 'corner-menu-current-bg', 'corner-menu-current-fg', 'full-alarm-bar-bg', 'full-alarm-bar-fg', 'full-alarm-ring', 'full-alarm-dot'].map((name) => `--${name}`);
const MODES = ['light', 'dark'] as const;
const looks = BUILT_IN.flatMap((file) => MODES.map((mode) => computeLook(styleOf(file), { seed: '#3b6939', mode, density: 'comfortable' }, false)));

const colour = (name: string): Rgba => {
  const found = coloursOf(`var(--${name})`, looks[0]!);
  expect([name, found?.length]).toEqual([name, 1]);
  return found![0]!;
};
const between = (one: string, other: string): number => contrastOf(colour(one), colour(other));
/** From 0 to 255, as a colour is written. */
const grey = (level: number): Rgba => ({ r: level / 255, g: level / 255, b: level / 255, a: 1 });
const [black, white] = [grey(0), grey(255)];
/** Every grey, and the six colours at the corners between them. */
const GROUNDS: Rgba[] = [
  ...Array.from({ length: 256 }, (_, level) => grey(level)),
  ...[[1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1], [1, 0, 1]].map(([r, g, b]) => ({ r: r!, g: g!, b: b!, a: 1 })),
];

test('the grounds go from black to white', () => {
  expect(contrastOf(black!, white!)).toBeCloseTo(21, 5);
  expect(new Set(GROUNDS.map((ground) => JSON.stringify(ground))).size).toBe(262);
});

test('the corner button reads, and its ground and its ring are so far apart that one of them stands out on any colour', () => {
  expect(between('corner-button-bg', 'corner-button-fg')).toBeGreaterThanOrEqual(4.5);
  expect(between('corner-button-bg', 'corner-button-ring')).toBeGreaterThanOrEqual(9);
  const hidden = GROUNDS.filter((ground) => Math.max(contrastOf(colour('corner-button-bg'), ground), contrastOf(colour('corner-button-ring'), ground)) < 3);
  expect(hidden).toEqual([]);
});

test('the menu of the corner button reads: its heading, and the open dashboard on the ground of its own, also under a pointer', () => {
  expect(between('corner-menu-title', 'corner-button-bg')).toBeGreaterThanOrEqual(4.5);
  const [ground, letters] = [colour('corner-menu-current-bg'), colour('corner-menu-current-fg')];
  expect(contrastOf(letters, ground)).toBeGreaterThanOrEqual(4.5);
  const share = Number.parseFloat(looks[0]!['--state-hover']!) / 100;
  expect(share).toBeGreaterThan(0);
  const mixed = (channel: 'r' | 'g' | 'b'): number => letters[channel] * share + ground[channel] * (1 - share);
  expect(contrastOf(letters, { r: mixed('r'), g: mixed('g'), b: mixed('b'), a: 1 })).toBeGreaterThanOrEqual(4.5);
});

test('the alarm over a widget that fills the screen reads, and its line stands out on white and on black', () => {
  expect(between('full-alarm-bar-fg', 'full-alarm-bar-bg')).toBeGreaterThanOrEqual(4.5);
  for (const ground of [white!, black!]) expect(contrastOf(colour('full-alarm-ring'), ground)).toBeGreaterThanOrEqual(3);
  // the dot of an alarm lies on the corner button
  expect(between('full-alarm-dot', 'corner-button-bg')).toBeGreaterThanOrEqual(3);
});

test('light or dark and whatever the theme, these colours are the same', () => {
  for (const look of looks) expect(NAMES.map((name) => look[name])).toEqual(NAMES.map((name) => looks[0]![name]));
  for (const name of NAMES) expect([name, looks[0]![name]]).toEqual([name, expect.stringMatching(/^#[0-9a-f]{6}$/)]);
});
