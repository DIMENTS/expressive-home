// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import { screenTouch } from '../../src/ui/screen-facts';

afterEach(() => { vi.unstubAllGlobals(); });

/** A window whose main pointer is a finger, or not, on a screen of this size. */
function on(coarse: boolean, width: number, height: number): string[] {
  const asked: string[] = [];
  vi.stubGlobal('matchMedia', (query: string) => {
    asked.push(query);
    return { matches: coarse };
  });
  vi.stubGlobal('screen', { width, height });
  return asked;
}

test('it tells whether the screen is touched, and its shorter side however it is turned', () => {
  const asked = on(true, 390, 844);
  expect(screenTouch()).toEqual({ touched: true, side: 390 });
  expect(asked).toEqual(['(pointer: coarse)']);
  on(true, 844, 390);
  expect(screenTouch()).toEqual({ touched: true, side: 390 });
  on(false, 1920, 1080);
  expect(screenTouch()).toEqual({ touched: false, side: 1080 });
});

test('a browser that cannot be asked has no finger', () => {
  on(true, 390, 844);
  vi.stubGlobal('matchMedia', undefined);
  expect(screenTouch()).toEqual({ touched: false, side: 390 });
});
