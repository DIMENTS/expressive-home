import { expect, test } from 'vitest';
import { lampSeed, lampValue, liveStep, mixGround, seedBetween, type LampStand, type LivePart, type StepInput } from '../../src/theme/live';
import { SKY_FILLED } from '../../src/theme/live-file';
import { TILE_GROUNDS, coloursOf, groundsOf } from '../../src/theme/legible';
import { BUILT_IN, type ThemeFile } from '../../src/theme/look';
import { labOf } from '../../src/theme/oklab';
import { computeLook, styleOf } from '../../src/theme/styles';

// What follows something is held to what the eye sees: beside an alarm, dark orange and dark red are nearly the same,
// though their numbers lie further apart than those of two pastels that anybody can tell from each other.

type Tokens = Record<string, string>;
const hex = ({ r, g, b }: { r: number; g: number; b: number }): string => `#${[r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
const seen = (tokens: Tokens, tile: string): string[] => groundsOf(tokens, [tile, '--section-bg', '--page-bg'])!.map(hex);
const fullness = (colour: string): number => Math.hypot(labOf(colour)[1], labOf(colour)[2]);
const between = (a: string, b: string): number => Math.hypot(...labOf(a).map((v, i) => v - labOf(b)[i]!));
/** How far a ground is from a signal, held against how far it has to be: the fuller a signal, the more looks like it. */
const gap = (tokens: Tokens, tile: string, signal: string): number =>
  Math.min(...seen(tokens, signal).flatMap((there) => seen(tokens, tile).map((own) => between(own, there) / Math.max(0.027, 0.38 * fullness(there)))));
const SIGNALS = ['--tile-alert-bg', '--tile-warn-bg'];
/** The grounds that come nearer to an alarm or a warning than they may, unless they are as near in the fixed look. */
const near = (tokens: Tokens, fixed: Tokens, tiles: readonly string[]): string[] => tiles.flatMap((tile) => SIGNALS.flatMap((signal) =>
  (gap(tokens, tile, signal) < Math.min(1, gap(fixed, tile, signal)) - 0.01 ? [`${tile} ${seen(tokens, tile).join(' ')} beside ${signal} ${seen(tokens, signal).join(' ')}`] : [])));

const LAMPS: readonly LampStand[] = Array.from({ length: 24 }, (_, i) => i * 15).flatMap((hue) => ([0, 1, 2] as const).map((strength) => ({ hue, strength })));
const GROUNDS = ['--tile-bg', ...TILE_GROUNDS];
const strong = (file: ThemeFile): ThemeFile => ({ ...file, format: 2, id: 't-strong0000000000', knobs: { ...file.knobs, contrast: 'highest' } });
const FILES: readonly (readonly [string, ThemeFile])[] = [
  ...BUILT_IN.map((file) => [file.base, file] as const), ['rustig in the highest contrast', strong(BUILT_IN[0]!)],
  ['leeg', { ...BUILT_IN[0]!, format: 2, id: 't-leeg000000000000', base: 'leeg' }],
];
const settingsOf = (mode: 'light' | 'dark', seed = '#386a3a'): StepInput['settings'] => ({ seed, mode, density: 'comfortable' });
const shown = (file: ThemeFile, mode: 'light' | 'dark', live: (fixed: Tokens) => LivePart, lamp: boolean): [Tokens, Tokens] => {
  const look = { style: styleOf(file), settings: settingsOf(mode), dark: false };
  const fixed = computeLook(look.style, look.settings, false);
  return [liveStep({ ...look, live: live(fixed), lamp })?.tokens ?? fixed, fixed];
};

for (const [name, file] of FILES) for (const mode of ['light', 'dark'] as const) {
  test(`no ground of a tile that follows a lamp looks like an alarm or a warning: ${name} in ${mode}`, () => {
    const found = LAMPS.flatMap((lamp) => [
      ...GROUNDS.flatMap((tile) => {
        const [tokens, fixed] = shown(file, mode, (still) => ({ values: { [tile.slice(2)]: lampValue(tile.slice(2), lamp, still) } }), true);
        return near(tokens, fixed, [tile]);
      }),
      ...(() => {
        const [tokens, fixed] = shown(file, mode, () => ({ seed: lampSeed(lamp) }), true);
        return near(tokens, fixed, GROUNDS);
      })(),
    ].map((what) => `${lamp.hue} ${lamp.strength}: ${what}`));
    expect(found).toEqual([]);
  }, 120_000);

  test(`nor does one that goes by the sky, the weather or the season, whatever colours somebody chose for those: ${name} in ${mode}`, () => {
    const colours = ['#93000a', '#862100', '#ffdad6', '#ffdcc4', '#594400', '#ffdf94', '#6f3800', '#f1d8a0', '#1b4f8f'];
    const found = [
      ...GROUNDS.flatMap((tile) => colours.flatMap((colour, at) => [0, 1 / 3, 0.75].flatMap((share) => {
        const [tokens, fixed] = shown(file, mode, (still) => ({ values: { [tile.slice(2)]: mixGround(colour, colours[(at + 1) % colours.length]!, share, still) } }), false);
        return near(tokens, fixed, [tile]);
      }))),
      ...['night', 'morning', 'day', 'evening'].flatMap((from, at, all) => [0, 1 / 3, 2 / 3].flatMap((share) => {
        const [tokens, fixed] = shown(file, mode, () => ({ seed: seedBetween(SKY_FILLED, { from, to: all[(at + 1) % 4]!, share }) }), false);
        return near(tokens, fixed, GROUNDS);
      })),
    ];
    expect(found).toEqual([]);
  }, 120_000);
}

test('in dark a ground in the colour of a lamp is as calm as the ones the theme makes itself, and can still be told by its colour', () => {
  const [, fixed] = shown(BUILT_IN[0]!, 'dark', () => ({}), true);
  const hueOf = (colour: string): number => (Math.atan2(labOf(colour)[2], labOf(colour)[1]) * 180) / Math.PI;
  for (const tile of GROUNDS) for (const lamp of LAMPS) {
    const [colour] = coloursOf(lampValue(tile.slice(2), lamp, fixed), fixed)!;
    expect(fullness(hex(colour!)), `${tile} ${lamp.hue} ${lamp.strength} ${hex(colour!)}`).toBeLessThan(0.11);
  }
  const on = (hue: number): string => lampValue('tile-on-bg', { hue, strength: 2 }, fixed);
  for (const [hue, least, most] of [[270, -75, -45], [240, -95, -65], [30, 45, 70], [0, -25, 50]] as const) {
    expect(fullness(on(hue)), `${hue} ${on(hue)}`).toBeGreaterThan(0.07);
    expect(hueOf(on(hue)), `${hue} ${on(hue)}`).toBeGreaterThan(least);
    expect(hueOf(on(hue)), `${hue} ${on(hue)}`).toBeLessThan(most);
  }
});

test('in light no lamp makes a glaring tile either: yellow and lime are as soft as the ones the theme makes itself', () => {
  const [, fixed] = shown(BUILT_IN[0]!, 'light', () => ({}), true);
  const own = fullness(seen(fixed, '--tile-on-bg')[0]!);
  for (const tile of GROUNDS) for (const lamp of LAMPS) {
    const [colour] = coloursOf(lampValue(tile.slice(2), lamp, fixed), fixed)!;
    expect(fullness(hex(colour!)), `${tile} ${lamp.hue} ${lamp.strength} ${hex(colour!)}`).toBeLessThan(own + 0.02);
  }
  expect(fullness(lampValue('tile-on-bg', { hue: 60, strength: 2 }, fixed))).toBeGreaterThan(0.06);
});

test('beside an alarm the colour of a lamp goes to the nearest hue that is clear of it, not to grey', () => {
  for (const mode of ['light', 'dark'] as const) for (const hue of [0, 15, 30, 345]) {
    const lamp = { hue, strength: 2 } as const;
    const [tokens, fixed] = shown(BUILT_IN[0]!, mode, (still) => ({ values: { 'tile-on-bg': lampValue('tile-on-bg', lamp, still) } }), true);
    expect(tokens['--tile-on-bg'], `${mode} ${hue}`).toBe(lampValue('tile-on-bg', lamp, fixed));
    expect(fullness(tokens['--tile-on-bg']!), `${mode} ${hue} ${tokens['--tile-on-bg']}`).toBeGreaterThan(0.035);
  }
});

test('what is no ground of a tile takes the colour of a lamp as it is, and so does every value in light that is clear of an alarm', () => {
  const [, dark] = shown(BUILT_IN[0]!, 'dark', () => ({}), true);
  const [, light] = shown(BUILT_IN[0]!, 'light', () => ({}), true);
  const lamp = { hue: 240, strength: 2 } as const;
  expect(fullness(lampValue('tile-on-fg', lamp, { ...dark, '--tile-on-fg': '#8080c0' }))).toBeGreaterThan(0.11);
  expect(lampValue('tile-on-bg', lamp, light)).toBe('#e0e0ff');
});

test('in light a red lamp gives a pink tile and an orange one a peach tile, as a base colour that follows it does', () => {
  const [, light] = shown(BUILT_IN[0]!, 'light', () => ({}), true);
  const hueOf = (hue: number): number => {
    const [, a, b] = labOf(lampValue('tile-on-bg', { hue, strength: 2 }, light));
    return (Math.atan2(b, a) * 180) / Math.PI;
  };
  for (const red of [345, 0]) expect(hueOf(red), `${red}`).toBeLessThan(0);
  for (const orange of [15, 30]) expect(hueOf(orange), `${orange}`).toBeGreaterThan(50);
  for (const orange of [15, 30]) expect(hueOf(orange), `${orange}`).toBeLessThan(75);
});
