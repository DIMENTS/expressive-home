import { expect, test, vi } from 'vitest';
import { themePixels } from '../../src/ui/theme-pixels';

test('geometry drawn in code reads its sizes from the theme', () => {
  expect(themePixels('hero-wave-length')).toBe(28);
  expect(themePixels('hero-wave-amplitude')).toBe(3.2);
  expect(themePixels('banner-wave-width')).toBe(96);
  expect(themePixels('space-8')).toBe(8);
  expect(themePixels('target-min')).toBe(48);
});

test('a name that is no length in pixels is a mistake in the code', () => {
  expect(() => themePixels('hero-wave-fg')).toThrow();
  expect(() => themePixels('no-such-value')).toThrow();
});

test('the theme is gone through once, however often a size is asked for: a tile asks for them each time it is measured', async () => {
  const { rustigExpressive } = await vi.importActual<typeof import('../../src/theme/rustig-expressive')>('../../src/theme/rustig-expressive');
  let read = 0;
  vi.resetModules();
  vi.doMock('../../src/theme/rustig-expressive', () => ({ rustigExpressive: { ...rustigExpressive, get system() { read += 1; return rustigExpressive.system; } } }));
  try {
    const { themePixels: fresh } = await import('../../src/ui/theme-pixels');
    expect([fresh('target-min'), fresh('space-8'), fresh('target-min')]).toEqual([48, 8, 48]);
    expect(read).toBe(1);
  } finally {
    vi.doUnmock('../../src/theme/rustig-expressive');
    vi.resetModules();
  }
});
