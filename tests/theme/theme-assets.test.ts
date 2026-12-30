import { expect, test } from 'vitest';
import type { ThemeFile } from '../../src/theme/look';
import { picksOf } from '../../src/theme/picks';
import { picturesOf, renameAssets, themeAssets, withoutAssets } from '../../src/theme/theme-assets';
import { fakeFiles } from '../helpers/files';
import { deepFreeze } from '../helpers/layout';

const theme = (more: Partial<ThemeFile> = {}): ThemeFile => ({ format: 2, id: 't-0123456789abcdef', name: 'Avondlicht', maker: '', base: 'glas', seed: null, userSeed: true, knobs: {}, app: '1.9.0', ...more });

test('the files of a theme come from its values and its CSS, each once', () => {
  expect(themeAssets(theme({
    values: { both: { 'page-photo': 'asset:avondmeer', 'page-veil': '40%' }, dark: { 'page-photo': 'asset:nacht', 'later-value': '"asset:retro", serif' } },
    css: { version: 2, text: 'hero { background: url("asset:avondmeer") } rest { background: url(asset:zon) } /* asset:oud */' },
  }))).toEqual(['avondmeer', 'nacht', 'retro', 'zon', 'oud']);
  expect(themeAssets(theme({ values: { both: { 'page-photo': 'none' } }, css: { version: 2, text: 'hero { color: red }' } }))).toEqual([]);
  expect(themeAssets(theme())).toEqual([]);
});

test('without its files a theme loses the values that name one; everything else stays as it is written', () => {
  const css = { version: 2, text: '  hero { background: url("asset:avondmeer") }\n' };
  const file = deepFreeze(theme({
    knobs: { roundness: 'square' }, css,
    values: { both: { 'page-photo': 'asset:avondmeer', 'page-veil': '40%', 'c-primary': '#112233' }, light: { 'page-photo': 'asset:dag' }, dark: { 'later-value': '"asset:retro", serif', 'page-photo': 'none', 'unknown': 'x y' } },
  }));
  expect(withoutAssets(file)).toEqual(theme({
    knobs: { roundness: 'square' }, css,
    values: { both: { 'page-veil': '40%', 'c-primary': '#112233' }, dark: { 'page-photo': 'none', 'unknown': 'x y' } },
  }));
  expect(Object.keys(withoutAssets(file).values!)).toEqual(['both', 'dark']);
});

/** A theme with a file in every choice that can have one, beside the same choices out of what comes with the app. */
const CHOSEN: ThemeFile = theme({
  values: {
    both: {
      'font-family': 'asset:retro', 'font-display': 'asset:sierlijk', 'pick-tile-shape': 'asset:golf 10 0 10 20', 'pick-icon-off': 'asset:rondje', 'pick-icon-on': 'heart',
      'icon-file-bolt': 'asset:kachel colours', 'icon-file-mode-fan': 'asset:ventilator', 'pick-icons': 'lucide', 'pick-motion': 'calm',
    },
    light: { 'font-display': 'asset:sierlijk' }, dark: { 'font-family': 'asset:retro' },
  },
});

test('a choice of a file goes as a whole, with what stands behind its name; a choice that needs none stays', () => {
  expect(themeAssets(CHOSEN)).toEqual(['retro', 'sierlijk', 'golf', 'rondje', 'kachel', 'ventilator']);
  const file = withoutAssets(deepFreeze(CHOSEN));
  expect(file.values).toEqual({ both: { 'pick-icon-on': 'heart', 'pick-icons': 'lucide', 'pick-motion': 'calm' } });
  expect(picksOf(file)).toMatchObject({ icons: 'lucide', tileShape: null, iconShape: { off: null, on: { shape: 'heart' } }, motion: 'calm', iconFiles: {} });
});

test('a choice of a file by another name keeps the rest of what was chosen', () => {
  const file = renameAssets(deepFreeze(CHOSEN), ['golf', 'kachel', 'retro'], 'nieuw');
  expect(file.values).toEqual({
    both: { ...CHOSEN.values!.both, 'font-family': 'asset:nieuw', 'pick-tile-shape': 'asset:nieuw 10 0 10 20', 'icon-file-bolt': 'asset:nieuw colours' },
    light: { 'font-display': 'asset:sierlijk' }, dark: { 'font-family': 'asset:nieuw' },
  });
});

test('a theme that has nothing else keeps no empty values, and one that names no file stays the same object', () => {
  expect(Object.hasOwn(withoutAssets(theme({ values: { light: { 'page-photo': 'asset:dag' } } })), 'values')).toBe(false);
  for (const file of [theme(), theme({ values: { both: { 'page-photo': 'none' } } }), theme({ css: { version: 2, text: 'hero { background: url("asset:zon") }' } })]) expect(withoutAssets(file)).toBe(file);
});

test('the colours of a file by its name of now or of before; none of one that is lost, is not there or was never looked at', () => {
  const pictures = picturesOf(fakeFiles([
    { name: 'zon', aliases: ['dag'], colours: ['#ffdad6', '#2050a0'], average: '#8f9bbb' }, { name: 'maan', average: '#102040' },
    { name: 'weg', colours: ['#ffdad6'], lost: 'missing' }, { name: 'nieuw' },
  ]).view().files);
  expect(['zon', 'dag', 'maan', 'weg', 'nieuw', 'anders'].map(pictures)).toEqual([['#ffdad6', '#2050a0', '#8f9bbb'], ['#ffdad6', '#2050a0', '#8f9bbb'], ['#102040'], [], [], []]);
});

test('another name for a file goes everywhere the theme names it, and nowhere else', () => {
  const file = deepFreeze(theme({
    values: { both: { 'page-photo': 'asset:meer', 'page-veil': '40%' }, dark: { 'page-photo': 'asset:meer-oud', 'later-value': '"asset:meer", serif' }, light: { 'page-photo': 'asset:meerkat' } },
    css: { version: 2, text: 'hero { background: url("asset:meer") } rest { background: url(asset:meer-2) } /* asset:oud, xasset:meer, asset:meer.png */' },
  }));
  expect(renameAssets(file, ['meer', 'oud'], 'avondmeer')).toEqual({
    ...file,
    values: { both: { 'page-photo': 'asset:avondmeer', 'page-veil': '40%' }, dark: { 'page-photo': 'asset:meer-oud', 'later-value': '"asset:avondmeer", serif' }, light: { 'page-photo': 'asset:meerkat' } },
    css: { version: 2, text: 'hero { background: url("asset:avondmeer") } rest { background: url(asset:meer-2) } /* asset:avondmeer, xasset:meer, asset:meer.png */' },
  });
});

test('a theme without that name stays the same object, also one that writes it in a code of CSS', () => {
  for (const file of [theme(), theme({ values: { both: { 'page-photo': 'asset:zon' } } }), theme({ css: { version: 2, text: 'hero { background: url("asset:me\\65r") }' } })]) expect(renameAssets(file, ['meer'], 'avondmeer')).toBe(file);
});
