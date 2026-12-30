import { expect, test } from 'vitest';
import { coloursOf, contrastOf } from '../../src/theme/legible';
import { BUILT_IN } from '../../src/theme/look';
import { rustigExpressive } from '../../src/theme/rustig-expressive';
import { computeLook, styleOf } from '../../src/theme/styles';

/** How far a thin line has to stand out to be seen: far less than letters, as it says nothing by itself. */
const SEEN = 1.4;

test('in the dark the line around a pop-up stands out against the window in every built-in style with every base colour', () => {
  const lost = BUILT_IN.flatMap((file) => rustigExpressive.color.presets.flatMap(({ seed }) => {
    const tokens = computeLook(styleOf(file), { seed, mode: 'dark', density: 'comfortable' }, false);
    const [line, ground] = ['--popup-edge', '--c-surface-container-low'].map((name) => (tokens[name] ? coloursOf(tokens[name], tokens)?.[0] : undefined));
    return !line || !ground || contrastOf(line, ground) < SEEN ? [`${file.base} ${seed}`] : [];
  }));
  expect(lost).toEqual([]);
});
