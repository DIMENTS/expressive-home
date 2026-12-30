import { expect, test } from 'vitest';
import { BUILT_IN, type ThemeFile, type ThemeValues } from '../../../src/theme/look';
import { computeLook, styleOf } from '../../../src/theme/styles';
import type { Mode } from '../../../src/theme/types';
import { RUSTIG_STYLE } from '../../../src/ui/apply-theme';
import { themePhoto } from '../../../src/ui/model/theme-photo';

const theme = (values?: ThemeValues): ThemeFile => ({ ...BUILT_IN[2]!, id: 'mine', ...(values ? { values } : {}) });
const both = (values: Record<string, string>): ThemeFile => theme({ both: values });
const [LIGHT, DARK]: Mode[] = ['light', 'dark'];

test('a theme says which photo lies behind the page, and how strong its veil is where somebody chose that', () => {
  expect(themePhoto(styleOf(both({ 'page-photo': 'asset:avondmeer' })), LIGHT!)).toEqual({ file: 'asset:avondmeer', veil: null });
  expect(themePhoto(styleOf(both({ 'page-photo': 'asset:avondmeer', 'page-veil': 'auto' })), LIGHT!)).toEqual({ file: 'asset:avondmeer', veil: null });
  expect(themePhoto(styleOf(both({ 'page-photo': 'asset:avondmeer', 'page-veil': '40%' })), DARK!)).toEqual({ file: 'asset:avondmeer', veil: 40 });
  expect(themePhoto(styleOf(both({ 'page-photo': 'asset:avondmeer', 'page-veil': '0%' })), DARK!)).toEqual({ file: 'asset:avondmeer', veil: 0 });
});

test('what it says for light or for dark goes before what it says for both', () => {
  const style = styleOf(theme({ both: { 'page-photo': 'asset:avondmeer', 'page-veil': '70%' }, light: { 'page-photo': 'asset:strand' }, dark: { 'page-veil': '30%' } }));
  expect([themePhoto(style, LIGHT!), themePhoto(style, DARK!)]).toEqual([{ file: 'asset:strand', veil: 70 }, { file: 'asset:avondmeer', veil: 30 }]);
  const only = styleOf(theme({ both: { 'page-photo': 'asset:avondmeer' }, dark: { 'page-photo': 'none' } }));
  expect([themePhoto(only, LIGHT!)?.file, themePhoto(only, DARK!)]).toEqual(['asset:avondmeer', null]);
});

test('there is none without a photo, in a built-in style, or where it is no name of a file', () => {
  for (const style of [RUSTIG_STYLE, ...BUILT_IN.map(styleOf), styleOf(both({ 'page-veil': '40%' })), styleOf(both({ 'page-photo': 'none' })), styleOf(both({ 'page-photo': 'url(/api/file/1)' })), styleOf(both({ 'page-photo': 'asset:../x' }))]) {
    for (const mode of [LIGHT!, DARK!]) expect(themePhoto(style, mode)).toBeNull();
  }
});

test('it is what the values of the page say as well', () => {
  const style = styleOf(theme({ both: { 'page-photo': 'ASSET:avondmeer', 'page-veil': '12.5%' }, dark: { 'page-veil': '400%' } }));
  for (const mode of [LIGHT!, DARK!]) {
    const tokens = computeLook(style, { seed: '#3b6939', mode, density: 'comfortable' }, false);
    const photo = themePhoto(style, mode);
    expect([photo?.file ?? 'none', photo?.veil == null ? 'auto' : `${photo.veil}%`]).toEqual([tokens['--page-photo'], tokens['--page-photo'] === 'none' ? 'auto' : tokens['--page-veil']]);
  }
});
