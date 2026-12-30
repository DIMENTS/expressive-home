import { beforeEach, expect, test, vi } from 'vitest';
import type { LiveTheme, LiveValue } from '../../../src/theme/live-file';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import * as styles from '../../../src/theme/styles';
import { poorMoments } from '../../../src/ui/model/all-values';

// How much is worked out to say which moments do not read: it happens while somebody chooses a colour, also on a slow tablet.

vi.mock('../../../src/theme/styles', async (real) => {
  const all = await real<typeof styles>();
  return { ...all, computeLook: vi.fn(all.computeLook) };
});
const looks = (): number => vi.mocked(styles.computeLook).mock.calls.length;
beforeEach(() => { vi.mocked(styles.computeLook).mockClear(); });

const themeOf = (more: Partial<ThemeFile> = {}): ThemeFile => ({ ...BUILT_IN.find(({ id }) => id === 'rustig')!, format: 2, id: 't-eigeneigeneigen1', name: 'Eigen', values: {}, ...more });
const SKIES = { sun: '#f1f4ee', partly: '#eceff0', cloud: '#e6e9ea', rain: '#101820', snow: '#f2f5f8', storm: '#dde1e6', fog: '#e9ebec' };
const byWeather = (colours: Record<string, string>): LiveValue => ({ source: 'weather', colours });
const poor = (file: ThemeFile, live: LiveTheme, name = 'page-bg') => poorMoments({ file, live, layer: 'both', name, seed: '#3b6939', bySun: false });

test('the fixed look is worked out once in light and once in dark, and each moment once over it', () => {
  const found = poor(themeOf(), { both: { 'page-bg': byWeather(SKIES) } });
  expect(looks()).toBe(2 + 2 * 7);
  expect(found).toContainEqual({ moment: 'rain', mode: 'light', how: 'tooDark' });
  expect(found).toContainEqual({ moment: 'sun', mode: 'dark', how: 'tooLight' });
});

test('with another colour for one moment only that moment is worked out again, and with none of them changed nothing is', () => {
  const file = themeOf();
  poor(file, { both: { 'page-bg': byWeather(SKIES) } });
  const before = looks();
  const next: LiveTheme = { both: { 'page-bg': byWeather({ ...SKIES, rain: '#dfe4ea' }) } };
  const found = poor(file, next);
  expect(looks() - before).toBe(2);
  expect(found.filter(({ mode }) => mode === 'light')).toEqual([]);
  poor(file, next);
  expect(looks() - before).toBe(2);
  // it says what it says without anything remembered
  expect(found).toEqual(poor(themeOf(), next));
});

test('what else goes by the same source counts, and with other fixed values everything is worked out anew', () => {
  const file = themeOf();
  const page: LiveTheme = { both: { 'page-bg': byWeather({ sun: SKIES.sun }) } };
  expect(poor(file, page).map(({ mode }) => mode)).toEqual(['dark']);
  // dark letters on it in dark
  const text = Object.fromEntries(['c-on-surface', 'c-on-surface-variant'].map((name) => [name, byWeather({ sun: '#101410' })]));
  const both: LiveTheme = { both: { ...page.both, ...text } };
  expect(poor(file, both)).toEqual(poor(themeOf(), both));
  const night = themeOf({ values: { light: { 'page-bg': '#101410', 'c-on-surface': '#f2f5ee' } } });
  expect(poor(night, page)).toEqual([{ moment: 'sun', mode: 'dark', how: 'tooLight' }]);
  const before = looks();
  poor({ ...file }, page);
  expect(looks() - before).toBe(4);
});
