import { expect, test } from 'vitest';
import { coloursOf, contrastOf } from '../../src/theme/legible';
import { BUILT_IN } from '../../src/theme/look';
import { rustigExpressive } from '../../src/theme/rustig-expressive';
import { computeLook, styleOf } from '../../src/theme/styles';

/** Every built-in style, in light and dark, with every base colour. */
const looks = BUILT_IN.flatMap((file) => (['light', 'dark'] as const).flatMap((mode) =>
  rustigExpressive.color.presets.map(({ seed }) => ({ name: `${file.base} ${mode} ${seed}`, tokens: computeLook(styleOf(file), { seed, mode, density: 'phone' }, false) }))));
const colour = (tokens: Record<string, string>, name: string) => coloursOf(tokens[name]!, tokens)?.[0];

test('the label that goes along while swiping is not the colour of what it lies on: the hero, a lamp that is on, a section', () => {
  const same = looks.flatMap(({ name, tokens }) => ['--section-hero-bg', '--tile-on-bg', '--section-bg']
    .filter((under) => JSON.stringify(colour(tokens, under)) === JSON.stringify(colour(tokens, '--swipe-label-bg'))).map((under) => `${name} ${under}`));
  expect(same).toEqual([]);
});

test('the label can be read before a finger has gone far enough, and after, when its two colours change places', () => {
  const weak = looks.filter(({ tokens }) => {
    const [bg, fg] = [colour(tokens, '--swipe-label-bg'), colour(tokens, '--swipe-label-fg')];
    return !bg || !fg || contrastOf(fg, bg) < 4.5;
  }).map(({ name }) => name);
  expect(weak).toEqual([]);
});
