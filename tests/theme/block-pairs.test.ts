import { expect, test } from 'vitest';
import { coloursOf, contrastOf, groundsOf, legibility, over, type Rgba } from '../../src/theme/legible';
import { BUILT_IN, KNOB_VALUES, type ThemeFile } from '../../src/theme/look';
import { rustigExpressive } from '../../src/theme/rustig-expressive';
import { computeLook, sectionLook, styleOf } from '../../src/theme/styles';

// The colours a block of a template can choose are pairs that always read: on a tile that is off and one that is on, in
// every built-in style, with every base colour and every colour of a section, light and dark.

const ROLES = ['auto', 'primary', 'secondary', 'tertiary', 'surface', 'muted'];
/** What a tile lies on, from the top down: in a section with a frame, and in one without. */
const OFF = [['--tile-bg', '--section-bg', '--page-bg'], ['--tile-frameless-bg', '--page-bg']];
const ON = [['--tile-on-bg', '--section-bg', '--page-bg'], ['--tile-on-bg', '--page-bg']];
/** The empty base is chosen as a style as well. */
const LEEG = { format: 2, id: 'leeg', name: 'Leeg', maker: '', base: 'leeg', seed: null, userSeed: true, knobs: {}, app: '1.9.0' } as ThemeFile;

interface Mark { name: string; fg: string; stacks: readonly (readonly string[])[]; min: number; text: string }
/** Letters, lines, bars and rings are drawn in `-fg`; a pill has a surface of its own with letters that go with it. */
const marksOf = (start: string, stacks: readonly (readonly string[])[], text: string): Mark[] => ROLES.flatMap((role) => [
  { name: `${start}${role}`, fg: `--block-${start}${role}-fg`, stacks, min: 4.5, text },
  { name: `${start}${role} pill`, fg: `--block-${start}${role}-on-fill`, stacks: stacks.map((stack) => [`--block-${start}${role}-fill`, ...stack]), min: 4.5, text },
]);
const MARKS: readonly Mark[] = [
  ...marksOf('', OFF, '--tile-fg'), ...marksOf('on-', ON, '--tile-on-fg'),
  // the icon on a pill without a colour of its own is in the main colour, where the tile is off
  { name: 'auto pill icon', fg: '--block-primary-fg', stacks: OFF.map((stack) => ['--block-auto-fill', ...stack]), min: 3, text: '--tile-fg' },
  { name: 'dial', fg: '--dial-track-off', stacks: OFF, min: 3, text: '--tile-fg' }, { name: 'dial on', fg: '--dial-track-on', stacks: ON, min: 3, text: '--tile-on-fg' },
];

/** How far a colour stands out at its worst; 0 for what is no colour. */
function reached(tokens: Record<string, string>, { fg, stacks, text }: Mark): number {
  let worst = Infinity;
  for (const stack of stacks) {
    const grounds = groundsOf(tokens, stack);
    if (!grounds) return 0;
    for (const ground of grounds) {
      const letters: Rgba | null = coloursOf(tokens[text] ?? '', tokens)?.[0] ?? null;
      const colours = coloursOf(tokens[fg] ?? '', tokens, letters);
      if (!colours) return 0;
      for (const colour of colours) worst = Math.min(worst, contrastOf(over(colour, ground), ground));
    }
  }
  return worst;
}

/** Every look the dashboard has of itself, by what was chosen for it. */
function* looks(): Generator<[string, Record<string, string>]> {
  const presets = rustigExpressive.color.presets.map(({ seed }) => seed);
  for (const file of [...BUILT_IN, LEEG]) {
    for (const mode of ['light', 'dark'] as const) {
      for (const seed of presets) {
        const base = computeLook(styleOf(file), { seed, mode, density: 'comfortable' }, false);
        yield [`${file.base} ${mode} ${seed}`, base];
        for (const own of presets) yield [`${file.base} ${mode} ${seed} ${own}`, { ...base, ...sectionLook(styleOf(file), own, mode) }];
      }
    }
  }
}

test('every colour of a block reads on its tile, off and on, in every style of the dashboard itself', () => {
  // of each style, by light and dark, the worst there is
  const failures = new Map<string, { look: string; ratio: number }>();
  let read = 0;
  for (const [look, tokens] of looks()) {
    read += 1;
    for (const mark of MARKS) {
      const ratio = reached(tokens, mark);
      const place = `${look.split(' ').slice(0, 2).join(' ')} ${mark.name}`;
      if (ratio < mark.min && ratio < (failures.get(place)?.ratio ?? Infinity)) failures.set(place, { look, ratio });
    }
  }
  expect(read).toBe(5 * 2 * 5 * 6);
  expect([...failures].map(([place, { look, ratio }]) => `${place}: ${ratio.toFixed(2)} with ${look}`)).toEqual([]);
});

/** Every theme that the knobs for colour and surfaces make of a style, each with the next of the base colours. */
function* themes(): Generator<[string, Record<string, string>]> {
  const presets = rustigExpressive.color.presets.map(({ seed }) => seed);
  let at = 0;
  for (const file of BUILT_IN) for (const surfaces of KNOB_VALUES.surfaces) for (const background of KNOB_VALUES.background) for (const contrast of KNOB_VALUES.contrast) for (const strength of KNOB_VALUES.strength) {
    const style = styleOf({ ...file, id: 'own', knobs: { surfaces, background, contrast, strength } });
    for (const mode of ['light', 'dark'] as const) {
      const seed = presets[at++ % presets.length]!;
      yield [[file.base, surfaces, background, contrast, strength, mode, seed].join(' '), computeLook(style, { seed, mode, density: 'comfortable' }, false)];
    }
  }
}

test('a theme whose texts all read has blocks that all read, wherever its knobs stand', () => {
  const failures: string[] = [];
  let read = 0;
  for (const [look, tokens] of themes()) {
    if (!legibility(tokens).every(({ ok }) => ok)) continue;
    read += 1;
    for (const mark of MARKS) {
      const ratio = reached(tokens, mark);
      if (ratio < mark.min) failures.push(`${mark.name}: ${ratio.toFixed(2)} with ${look}`);
    }
  }
  expect(read).toBeGreaterThan(150);
  expect(failures).toEqual([]);
});

test('the empty base takes any accent: letters in it are in that accent where it reads, and in the colour of the text where it does not', () => {
  const letters = (accent: string, mode: 'light' | 'dark') => {
    const tokens = computeLook(styleOf(LEEG), { seed: accent, mode, density: 'comfortable' }, false);
    return ['primary', 'secondary', 'tertiary'].map((role) => {
      expect([accent, mode, role, reached(tokens, MARKS.find(({ name }) => name === role)!) >= 4.5]).toEqual([accent, mode, role, true]);
      return tokens[`--block-${role}-fg`];
    });
  };
  const [accent, text] = ['var(--c-primary)', 'var(--c-on-surface)'];
  expect(letters('#1d4ed8', 'light')).toEqual([accent, 'var(--c-secondary)', 'var(--c-tertiary)']);
  expect(letters('#ffe066', 'light')).toEqual([text, 'var(--c-secondary)', text]);
  expect(letters('#ffe066', 'dark')).toEqual([accent, 'var(--c-secondary)', 'var(--c-tertiary)']);
  expect(letters('#102040', 'dark')).toEqual([text, 'var(--c-secondary)', text]);
});

test('a pill without a colour of its own is quiet: lighter than its tile by day and darker at night, never the other way about', () => {
  const light = (tokens: Record<string, string>, name: string): number => { const { r, g, b } = coloursOf(tokens[name]!, tokens)![0]!; return r + g + b; };
  for (const mode of ['light', 'dark'] as const) {
    const tokens = computeLook(styleOf(BUILT_IN[0]!), { seed: '#3b6939', mode, density: 'comfortable' }, false);
    expect([mode, Math.sign(light(tokens, '--block-auto-fill') - light(tokens, '--tile-bg'))]).toEqual([mode, mode === 'light' ? 1 : -1]);
    // on a tile that is on it is a shade of that, with the letters of the tile
    expect(tokens['--block-on-auto-on-fill']).toBe('var(--tile-on-fg)');
    expect(coloursOf(tokens['--block-on-auto-fill']!, tokens)![0]!.a).toBeLessThan(0.2);
  }
});
