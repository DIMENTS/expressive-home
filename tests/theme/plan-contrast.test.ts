import { expect, test } from 'vitest';
import { contrastOf, coloursOf, over, type Rgba } from '../../src/theme/legible';
import { BUILT_IN } from '../../src/theme/look';
import { rustigExpressive } from '../../src/theme/rustig-expressive';
import { computeLook, styleOf } from '../../src/theme/styles';

/** The colours a light can have all the way round, as full as they come. */
const HUES: Rgba[] = [[1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1], [1, 0, 1]].map(([r, g, b]) => ({ r: r!, g: g!, b: b!, a: 1 }));
const SEEDS = rustigExpressive.color.presets.map(({ seed }) => seed);
const looks = BUILT_IN.flatMap((file) => (['light', 'dark'] as const).flatMap((mode) => SEEDS.map((seed) => {
  const tokens = computeLook(styleOf(file), { seed, mode, density: 'comfortable' }, false);
  const colour = (name: string): Rgba => coloursOf(`var(--${name})`, tokens)![0]!;
  const strength = Number(tokens[mode === 'dark' ? '--plan-glow-strength-dark' : '--plan-glow-strength']);
  // a room under a light that is fully on, right beside its dot
  const glows = [colour('plan-glow-warm'), colour('plan-glow-cool'), ...HUES].map((light) => over({ ...light, a: strength }, colour('plan-room')));
  return { look: [file.id, mode, seed] as const, colour, strength, glows };
})));

/** The looks in which something is not so, each once. */
const but = (wrong: (one: (typeof looks)[number]) => boolean) => looks.filter(wrong).map(({ look }) => look);

test('a light that is on stands out on its own glow, whatever its colour: the ring around it, or the edge of the room inside that ring', () => {
  expect(but(({ strength }) => !(strength > 0 && strength <= 1))).toEqual([]);
  expect(but(({ glows, colour }) => glows.some((glow) => Math.max(contrastOf(colour('plan-ring'), glow), contrastOf(colour('plan-room'), glow)) < 3))).toEqual([]);
  // the two lines are told apart, and each of them can be seen
  expect(but(({ colour }) => contrastOf(colour('plan-ring'), colour('plan-room')) < 4.5)).toEqual([]);
  for (const name of ['plan-dot-ring', 'plan-dot-edge']) expect(Number.parseFloat(rustigExpressive.components[name]!)).toBeGreaterThanOrEqual(2);
});

test('the glow of a warm and of a cool light can be seen on the room, and a dark room does not lose it', () => {
  expect(but(({ glows, colour }) => glows.slice(0, 2).every((glow) => Math.hypot(glow.r - colour('plan-room').r, glow.g - colour('plan-room').g, glow.b - colour('plan-room').b) < 24 / 255))).toEqual([]);
  expect(but(({ look, strength }) => (look[1] === 'dark') !== (strength === 0.85))).toEqual([]);
});

test('a name, a value and the real state read on their plates, also where a light shines behind them', () => {
  expect(but(({ colour, glows }) => glows.some((glow) => contrastOf(colour('c-on-surface'), over(colour('plan-plate'), glow)) < 4.5))).toEqual([]);
  expect(but(({ colour }) => contrastOf(colour('c-on-surface'), colour('plan-pill-bg')) < 4.5)).toEqual([]);
  expect(but(({ colour }) => contrastOf(colour('plan-real-fg'), colour('plan-real-bg')) < 4.5)).toEqual([]);
  // neither lets anything through
  expect(but(({ colour }) => colour('plan-real-bg').a !== 1 || colour('plan-pill-bg').a !== 1)).toEqual([]);
});

test('a room, its walls and what stands in it are told from the floor', () => {
  expect(but(({ colour }) => contrastOf(colour('plan-wall'), colour('plan-floor')) < 3)).toEqual([]);
  expect(but(({ colour }) => contrastOf(colour('plan-open'), colour('plan-room')) < 3)).toEqual([]);
});

test('the area of something that is on or open can be seen on the floor and in a room, and the strongest light in an area is no stronger than its glow', () => {
  const far = (one: Rgba, other: Rgba) => Math.hypot(one.r - other.r, one.g - other.g, one.b - other.b) >= 24 / 255;
  expect(but(({ colour }) => ['plan-room', 'plan-floor'].some((ground) => !far(over(colour('plan-area-on'), colour(ground)), colour(ground))))).toEqual([]);
  const [least, most, glow] = ['plan-area-least', 'plan-area-most', 'plan-glow-strength'].map((name) => Number(rustigExpressive.components[name]));
  expect([least! > 0, least! < most!, most! <= glow!]).toEqual([true, true, true]);
});

test('while drawing, the line that is not finished stands out on the floor and in a room, and so does the edge of a corner on its own ground', () => {
  for (const ground of ['plan-room', 'plan-floor', 'plan-corner-bg']) expect([ground, but(({ colour }) => contrastOf(colour('plan-pen-line'), colour(ground)) < 3)]).toEqual([ground, []]);
});
