import { expect, test } from 'vitest';
import type { ThemeFile } from '../../src/theme/look';
import { withPicks, type PickChange } from '../../src/theme/picks';
import { GALLERY_CODE_LIMIT, LIMITS_LOOKS, minimumApp } from '../../src/theme/theme-file';

const theme = (more: Partial<ThemeFile> = {}): ThemeFile => ({
  format: 1, id: 't-0123456789abcdef', name: 'Avondlicht', maker: '', base: 'glas', seed: '#3a5ba9', userSeed: false, knobs: { roundness: 'square' }, app: '1.3.0', ...more,
});

test('a style with knobs and a colour needs 1.1.0', () => {
  expect(minimumApp(theme())).toBe('1.1.0');
  expect(minimumApp(theme({ knobs: {}, seed: null }))).toBe('1.1.0');
});

test('values of its own or the empty base need 1.2.0', () => {
  expect(minimumApp(theme({ format: 2, values: { both: { 'c-primary': '#112233' } } }))).toBe('1.2.0');
  expect(minimumApp(theme({ format: 2, base: 'leeg' }))).toBe('1.2.0');
  expect(minimumApp(theme({ format: 2, values: {} }))).toBe('1.1.0');
});

test('CSS of its own needs 1.3.0, whatever else it has; blank CSS does not count', () => {
  expect(minimumApp(theme({ format: 2, css: { version: 1, text: 'mh-app::part(tile) { color: red; }' } }))).toBe('1.3.0');
  expect(minimumApp(theme({ format: 2, base: 'leeg', css: { version: 1, text: 'mh-app::part(tile) { color: red; }' } }))).toBe('1.3.0');
  expect(minimumApp(theme({ format: 2, css: { version: 1, text: '  \n ' } }))).toBe('1.1.0');
});

test('CSS of version 2 needs 1.9.0; blank CSS of that version does not count', () => {
  const css = { version: 2, text: '::part(tile-state) { opacity: 0.5 }' };
  expect(minimumApp(theme({ format: 2, css }))).toBe('1.9.0');
  expect(minimumApp(theme({ format: 2, base: 'leeg', values: { both: { 'c-primary': '#112233' } }, css }))).toBe('1.9.0');
  expect(minimumApp(theme({ format: 2, css: { version: 2, text: '  \n ' } }))).toBe('1.1.0');
});

test('a value that only does something with CSS of version 2 needs no newer app by itself', () => {
  const values = { both: { 'box-state-inset': '4px' } };
  expect(minimumApp(theme({ format: 2, values }))).toBe('1.2.0');
  expect(minimumApp(theme({ format: 2, values, css: { version: 1, text: '::part(tile) { color: red }' } }))).toBe('1.3.0');
});

test('a value that names a file of the house needs 1.9.0; no photo, and CSS of version 1 that names one, do not', () => {
  for (const layer of ['both', 'light', 'dark'] as const) expect(minimumApp(theme({ format: 2, values: { [layer]: { 'page-photo': 'asset:avondmeer' } } }))).toBe('1.9.0');
  expect(minimumApp(theme({ format: 2, values: { both: { 'page-photo': 'asset:avondmeer' } }, css: { version: 1, text: '::part(tile) { color: red }' } }))).toBe('1.9.0');
  expect(minimumApp(theme({ format: 2, values: { both: { 'page-photo': 'none' } } }))).toBe('1.2.0');
  expect(minimumApp(theme({ format: 2, css: { version: 1, text: '::part(page) { background: url("asset:avondmeer") }' } }))).toBe('1.3.0');
});

test('every choice of letters, icons, shapes and movement needs 1.9.0', () => {
  const changes: PickChange[] = [
    { letter: 'mono' }, { display: 'sans' }, { icons: 'lucide' }, { tileShape: { shape: 'heart' } }, { tileShape: { file: 'asset:wolk', room: [1, 2, 3, 4] } }, { iconOff: { shape: 'square' } }, { iconOn: { file: 'asset:ster' } },
    { living: true }, { motion: 'calm' }, { motion: { bounce: 1, damping: 2 } }, { iconFile: { icon: 'lock_open', ref: { file: 'asset:slotje', colours: false } } },
  ];
  for (const change of changes) expect([change, minimumApp(withPicks(theme(), change))]).toEqual([change, '1.9.0']);
  expect(minimumApp(withPicks(theme({ format: 2, css: { version: 1, text: '::part(tile) { color: red }' } }), { letter: 'mono' }))).toBe('1.9.0');
  expect(minimumApp(withPicks(withPicks(theme(), { letter: 'mono' }), { letter: null }))).toBe('1.1.0');
});

test('a letter of its own, one for headings, and a movement of points need 1.9.0; what was there before does not', () => {
  const values: [string, string, string][] = [
    ['font-family', 'asset:retro-letter', '1.9.0'], ['font-display', 'asset:retro-letter', '1.9.0'], ['font-display', 'initial', '1.9.0'], ['easing-spatial', 'linear(0,1.2 40%,1)', '1.9.0'], ['motion-spatial', '350ms LINEAR(0,1)', '1.9.0'],
    ['font-family', 'system-ui, "Segoe UI", Roboto, "Helvetica Neue", sans-serif', '1.2.0'], ['easing-spatial', 'linear', '1.2.0'], ['motion-spatial', '350ms linear', '1.2.0'],
    ['page-bg', 'linear-gradient(160deg, var(--c-primary-container), var(--c-tertiary-container))', '1.2.0'], ['pick-icon-box', '40px', '1.2.0'],
  ];
  for (const layer of ['both', 'light', 'dark'] as const) {
    for (const [name, text, needed] of values) expect([layer, name, text, minimumApp(theme({ format: 2, values: { [layer]: { [name]: text } } }))]).toEqual([layer, name, text, needed]);
  }
});

test('the gallery takes codes up to 60 000 characters, below what the app itself takes', () => {
  expect(GALLERY_CODE_LIMIT).toBe(60_000);
  expect(GALLERY_CODE_LIMIT).toBeLessThan(LIMITS_LOOKS.fileBytes * 2);
});
