import { expect, test } from 'vitest';
import { PROTECTED_NAMES } from '../../src/theme/bases';
import { contrastOf, coloursOf, over, type Rgba } from '../../src/theme/legible';
import { BUILT_IN, type ThemeFile, type ThemeValues } from '../../src/theme/look';
import { rustigExpressive } from '../../src/theme/rustig-expressive';
import { computeLook, readableBox, sectionLook, styleOf } from '../../src/theme/styles';

// The real state on a tile that own CSS draws: a door that is open never looks shut, so what is said there can always be read.

const MODES = ['light', 'dark'] as const;
const SEEDS = [...rustigExpressive.color.presets.map((preset) => preset.seed), '#b3261e', '#ffee00', '#000000', '#ffffff'];
const WHITE: Rgba = { r: 1, g: 1, b: 1, a: 1 };
const rustig = BUILT_IN[0]!;
const theme = (values: ThemeValues, base: ThemeFile['base'] = 'rustig'): ThemeFile => ({ ...rustig, format: 2, id: 't-0000000000000001', base, values });

/** How well the strip is read at its worst. */
function strip(tokens: Record<string, string>): number {
  const grounds = coloursOf(tokens['--box-state-bg']!, tokens)!.map((colour) => over(colour, WHITE));
  return Math.min(...grounds.flatMap((ground) => coloursOf(tokens['--box-state-fg']!, tokens)!.map((text) => contrastOf(over(text, ground), ground))));
}

/** The strip on the page and in a section with a colour of its own. */
function everywhere(file: ThemeFile, seed = '#3b6939'): [at: string, tokens: Record<string, string>][] {
  const style = styleOf(file);
  return MODES.flatMap((mode) => [
    [`${file.name} ${file.base} ${mode} ${seed}`, computeLook(style, { seed, mode, density: 'comfortable' }, false)],
    [`${file.name} ${file.base} ${mode} section ${seed}`, sectionLook(style, seed, mode)],
  ] as [string, Record<string, string>][]);
}

test('the real state can be read in every built-in style, in light and dark, also in a section with its own colour', () => {
  for (const file of [...BUILT_IN, { ...rustig, format: 2 as const, base: 'leeg' as const }]) {
    for (const seed of SEEDS) {
      for (const [at, tokens] of everywhere(file, seed)) {
        expect(strip(tokens), at).toBeGreaterThanOrEqual(4.5);
        // it is the text of the style itself, as long as that can be read
        expect([at, tokens['--box-state-bg'], tokens['--box-state-fg']]).toEqual([at, 'var(--c-surface)', 'var(--c-on-surface)']);
      }
    }
  }
});

test('a theme that makes a surface and what stands on it alike still says the real state', () => {
  const alike = (colour: string): ThemeFile => theme({ both: { 'c-surface': colour, 'c-on-surface': colour } });
  const said = (colour: string): string => {
    const [[at, tokens]] = everywhere(alike(colour)) as [[string, Record<string, string>]];
    expect(strip(tokens), `${at} ${colour}`).toBeGreaterThanOrEqual(4.5);
    return tokens['--box-state-fg']!;
  };
  expect([said('#ffffff'), said('#f3e9c8'), said('#000000'), said('#22314f')]).toEqual(['#111111', '#111111', '#ffffff', '#ffffff']);
  // and in between, where neither of the two is enough: no grey escapes it
  for (let level = 0; level <= 255; level += 1) said(`#${level.toString(16).padStart(2, '0').repeat(3)}`);
});

test('so does a floor plan: the real state of a lock on it is read on its own ground, whatever a theme makes of that ground and of what stands on it', () => {
  const read = (tokens: Record<string, string>): number => {
    const ground = coloursOf('var(--plan-real-bg)', tokens)![0]!;
    return contrastOf(coloursOf('var(--plan-real-fg)', tokens)![0]!, ground);
  };
  for (const [ground, text] of [['#ffffff', '#ffffff'], ['#22314f', '#22314f'], ['#000000', '#202020'], ['#8a8a8a', '#909090']]) {
    for (const [at, tokens] of everywhere(theme({ both: { 'c-surface-container-lowest': ground!, 'c-on-surface': text! } }))) {
      expect(read(tokens), `${at} ${ground} ${text}`).toBeGreaterThanOrEqual(4.5);
      // the strip on a tile has a ground of its own, and is judged by that
      expect(strip(tokens), at).toBeGreaterThanOrEqual(4.5);
    }
  }
  // it is the text of the style itself, as long as that can be read
  for (const file of BUILT_IN) for (const [at, tokens] of everywhere(file)) expect([at, tokens['--plan-real-bg'], tokens['--plan-real-fg']]).toEqual([at, 'var(--c-surface-container-lowest)', 'var(--c-on-surface)']);
});

test('only the text of the strip is changed, and only where it cannot be read', () => {
  const read = { '--c-surface': '#ffffff', '--c-on-surface': '#111111', '--box-state-bg': 'var(--c-surface)', '--box-state-fg': 'var(--c-on-surface)', '--c-primary': '#123456' };
  expect(readableBox(read)).toEqual(read);
  expect(readableBox({ ...read, '--c-on-surface': '#eeeeee' })).toEqual({ ...read, '--c-on-surface': '#eeeeee', '--box-state-fg': '#111111' });
});

test('what a slider, a plus and minus or a button to hold stands on over a widget that draws the tile is the ground of the tile itself, and no theme sets it apart', () => {
  const names = ['--box-control-bg', '--box-control-radius', '--box-control-spread'];
  expect(names.filter((name) => !PROTECTED_NAMES.includes(name))).toEqual([]);
  // a theme that asks for one is not heard, but the ground does follow the tile
  const [[, tokens]] = everywhere(theme({ both: { 'tile-bg': '#204060', 'box-control-bg': '#ff0000', 'box-control-radius': '0px', 'box-control-spread': '0px' } })) as [[string, Record<string, string>]];
  expect(names.map((name) => tokens[name])).toEqual(['var(--tile-bg)', 'var(--shape-md)', 'var(--space-4)']);
  expect(coloursOf('var(--box-control-bg)', tokens)).toEqual(coloursOf('#204060', tokens));
});

test('no theme takes the bar with the real state its line or the drawing over it its room', () => {
  expect(['--box-bar-room', '--box-bar-gap', '--box-bar-line-width', '--box-bar-line'].filter((name) => !PROTECTED_NAMES.includes(name))).toEqual([]);
});
