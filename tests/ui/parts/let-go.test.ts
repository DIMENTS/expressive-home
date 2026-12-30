// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { PressIn } from '../../../src/ui/parts/let-go';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

/** Presses something that goes away then, and lifts the finger over what comes in its place. */
function pressedAndLifted(): void {
  const host = document.createElement('div');
  const press = new PressIn(host);
  host.dispatchEvent(new Event('pointerdown'));
  press.letGo();
  window.dispatchEvent(new Event('pointerup'));
}
/** Whether a click with a finger counts in this page. */
const counts = (page: Window): boolean => {
  const click = new MouseEvent('click', { detail: 1, cancelable: true });
  page.dispatchEvent(click);
  return !click.defaultPrevented;
};

test('the click that ends a press on what went away counts for nothing, and the next one does', () => {
  pressedAndLifted();
  expect(counts(window)).toBe(false);
  expect(counts(window)).toBe(true);
});

test('a press without a click is forgotten a moment after it was lifted, also when the page is gone by then', () => {
  const page = window;
  pressedAndLifted();
  vi.stubGlobal('window', undefined);
  expect(() => { vi.advanceTimersByTime(1000); }).not.toThrow();
  vi.unstubAllGlobals();
  expect(counts(page)).toBe(true);
});
