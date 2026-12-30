import { expect, test } from 'vitest';
import { coloursOf, contrastOf, over, type Rgba } from '../../src/theme/legible';
import { BUILT_IN } from '../../src/theme/look';
import { rustigExpressive } from '../../src/theme/rustig-expressive';
import { computeLook, styleOf } from '../../src/theme/styles';

test('the hatching of a veil that is too weak can be seen on the full and on the empty part of its slider, light and dark', () => {
  const unseen = BUILT_IN.flatMap((file) => (['light', 'dark'] as const).flatMap((mode) => rustigExpressive.color.presets.flatMap(({ seed }) => {
    const tokens = computeLook(styleOf(file), { seed, mode, density: 'comfortable' }, false);
    const colour = (value: string): Rgba => coloursOf(value, tokens)![0]!;
    const lines = ['--veil-hatch', '--veil-hatch-edge'].flatMap((name) => tokens[name]?.match(/color-mix\([^()]*var\([^()]+\)[^()]*\)|var\(--c-[a-z-]+\)/g) ?? []).map(colour);
    const [full, sheet] = [colour('var(--slider-fill)'), colour('var(--sheet-bg)')];
    return Object.entries({ full, empty: over(colour('var(--slider-track)'), sheet) })
      .filter(([, ground]) => Math.max(...lines.map((line) => contrastOf(over(line, ground), ground))) < 3).map(([part]) => `${file.id} ${mode} ${seed} ${part}`);
  })));
  expect(unseen).toEqual([]);
});
