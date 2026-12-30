// @vitest-environment happy-dom
import { expect, test, vi } from 'vitest';
import { applySectionTheme, applyThemeTo, applyTileShape } from '../../src/ui/apply-theme';
import { colorTokens, sectionTokens } from '../../src/theme/engine';
import { rustigExpressive } from '../../src/theme/rustig-expressive';
import { shapeText } from '../../src/theme/shapes';

test('the theme lands on the element as variables, with the resolved mode and the density as attributes', () => {
  const root = document.createElement('div');
  applyThemeTo(root, { seed: '#3b6939', mode: 'auto', density: 'compact' }, true);
  expect(root.dataset['mode']).toBe('dark');
  expect(root.dataset['density']).toBe('compact');
  expect(root.style.getPropertyValue('--density-tile-height')).toBe('56px');
  expect(root.style.getPropertyValue('--c-surface')).toMatch(/^#[0-9a-f]{6}$/);
  applyThemeTo(root, { seed: '#3b6939', mode: 'auto', density: 'comfortable' }, false);
  expect(root.dataset['mode']).toBe('light');
  expect(root.style.getPropertyValue('--density-tile-height')).toBe('112px');
});

test('on a phone the sizes of the phone land on the element', () => {
  const root = document.createElement('div');
  applyThemeTo(root, { seed: '#3b6939', mode: 'light', density: 'phone' }, false);
  expect([root.dataset['density'], root.style.getPropertyValue('--density-tile-height')]).toEqual(['phone', '60px']);
});

test('a section gets its own palette on its element, and loses it again', () => {
  const section = document.createElement('section');
  applySectionTheme(section, '#3a5ba9', 'light');
  expect(section.style.getPropertyValue('--c-primary')).toBe(colorTokens('#3a5ba9', 'light', 0)['--c-primary']);
  expect(section.style.getPropertyValue('--tile-on-bg')).toBe('var(--c-primary-container)');
  expect(section.style.getPropertyValue('--c-error')).toBe('');
  expect(section.hasAttribute('data-own-seed')).toBe(true);
  applySectionTheme(section, null, 'light');
  const left = Object.keys(sectionTokens(rustigExpressive, '#3a5ba9', 'light')).filter((name) => section.style.getPropertyValue(name) !== '');
  expect(left).toEqual([]);
  expect(section.hasAttribute('data-own-seed')).toBe(false);
});

test('a section palette follows dark mode', () => {
  const section = document.createElement('section');
  applySectionTheme(section, '#3a5ba9', 'light');
  applySectionTheme(section, '#3a5ba9', 'dark');
  expect(section.style.getPropertyValue('--c-surface')).toBe(colorTokens('#3a5ba9', 'dark', 0)['--c-surface']);
});

test('an invalid seed is ignored: no own palette', () => {
  const section = document.createElement('section');
  applySectionTheme(section, '#3a5ba9', 'light');
  applySectionTheme(section, 'blauw', 'light');
  expect(section.style.getPropertyValue('--c-primary')).toBe('');
  expect(section.hasAttribute('data-own-seed')).toBe(false);
});

test('the bar of a phone gets the colour of the page, only for the document', () => {
  const meta = document.createElement('meta');
  meta.name = 'theme-color';
  document.head.append(meta);
  applyThemeTo(document.documentElement, { seed: '#3b6939', mode: 'dark', density: 'phone' }, false);
  expect(meta.content).toBe(colorTokens('#3b6939', 'dark', 0)['--c-surface-container']);
  applyThemeTo(document.createElement('div'), { seed: '#3b6939', mode: 'light', density: 'phone' }, false);
  expect(meta.content).toBe(colorTokens('#3b6939', 'dark', 0)['--c-surface-container']);
  meta.remove();
});

test('another style lands on the page, and a section keeps that style in its own colour', async () => {
  const { BUILT_IN } = await import('../../src/theme/look');
  const { styleOf } = await import('../../src/theme/styles');
  const uitbundig = styleOf(BUILT_IN.find((file) => file.id === 'uitbundig')!);
  const root = document.createElement('div');
  applyThemeTo(root, { seed: '#3b6939', mode: 'light', density: 'comfortable' }, false, uitbundig);
  expect(root.style.getPropertyValue('--tile-on-bg')).toBe('var(--c-primary)');
  expect(root.dataset['look']).toBe('uitbundig');
  const section = document.createElement('section');
  applySectionTheme(section, '#3a5ba9', 'light', uitbundig);
  expect(section.style.getPropertyValue('--tile-on-bg')).toBe('var(--c-primary)');
  applyThemeTo(root, { seed: '#3b6939', mode: 'light', density: 'comfortable' }, false);
  expect(root.style.getPropertyValue('--tile-on-bg')).toBe('var(--c-primary-container)');
  expect(root.dataset['look']).toBe('rustig');
});

test('a look that was worked out beforehand lands on the page as it is, with the bar of a phone, the mode and the style', async () => {
  const { computeLook } = await import('../../src/theme/styles');
  const { RUSTIG_STYLE } = await import('../../src/ui/apply-theme');
  const meta = document.createElement('meta');
  meta.name = 'theme-color';
  document.head.append(meta);
  const settings = { seed: '#3b6939', mode: 'auto', density: 'phone' } as const;
  const ready = computeLook(RUSTIG_STYLE, settings, true, { seed: '#6750a4' });
  applyThemeTo(document.documentElement, settings, true, RUSTIG_STYLE, ready);
  const { style, dataset } = document.documentElement;
  expect(style.getPropertyValue('--c-primary')).toBe(ready['--c-primary']);
  expect(ready['--c-primary']).toBe(colorTokens('#6750a4', 'dark', 0)['--c-primary']);
  expect([meta.content, dataset['mode'], dataset['density'], dataset['look']]).toEqual([ready['--c-surface-container'], 'dark', 'phone', 'rustig']);
  // nothing else is worked out: what is not in it is not set
  const root = document.createElement('div');
  applyThemeTo(root, settings, true, RUSTIG_STYLE, { '--c-primary': '#123456' });
  expect(root.style.length).toBe(1);
  // and without it the fixed colours come back
  applyThemeTo(document.documentElement, settings, true);
  expect(style.getPropertyValue('--c-primary')).toBe(colorTokens('#3b6939', 'dark', 0)['--c-primary']);
  meta.remove();
});

test('what tiles are cut to lands on the page as a shape or as a mask, never as both, and leaves nothing behind', () => {
  const root = document.createElement('div');
  const now = (): string[] => ['--shape-tile', '--shape-tile-mask'].map((name) => root.style.getPropertyValue(name));
  applyTileShape(root, { name: 'pill', room: [1, 1, 1, 1], mask: null });
  expect(now()).toEqual(['inset(0 round 999px)', '']);
  applyTileShape(root, { name: 'cookie-12', room: [1, 1, 1, 1], mask: null });
  expect(now()).toEqual([shapeText('cookie-12'), '']);
  applyTileShape(root, { room: [1, 1, 1, 1], mask: 'data:image/svg+xml,%3Csvg%3E"\\' });
  // nothing in the address ends the text it stands in
  expect(now()).toEqual(['', 'url("data:image/svg+xml,%3Csvg%3E%22%5C")']);
  const set = vi.spyOn(root.style, 'setProperty');
  applyTileShape(root, { room: [2, 2, 2, 2], mask: 'data:image/svg+xml,%3Csvg%3E"\\' });
  expect(set).not.toHaveBeenCalled();
  applyTileShape(root, null);
  expect([now(), root.style.length]).toEqual([['', ''], 0]);
});
