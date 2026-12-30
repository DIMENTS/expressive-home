// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { aboveKeyboard } from '../../../src/ui/parts/above-keyboard';

const HIGH = 800;
/** The part of the page that can be seen, as a browser with a keyboard on the screen says it. */
class View extends EventTarget {
  height = HIGH;
  offsetTop = 0;
  scale = 1;
  show(height: number, more: Partial<Pick<View, 'offsetTop' | 'scale'>> = {}): void {
    Object.assign(this, { height, ...more });
    this.dispatchEvent(new Event('resize'));
  }
}
let view: View;
beforeEach(() => {
  view = new View();
  vi.stubGlobal('visualViewport', view);
  vi.stubGlobal('innerHeight', HIGH);
});
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); });

/** A field at this place in something that scrolls. */
function setup(top: number) {
  const scroller = document.createElement('div');
  scroller.style.overflowY = 'auto';
  const field = document.createElement('input');
  const inner = document.createElement('div');
  scroller.append(inner);
  inner.attachShadow({ mode: 'open' }).append(field);
  document.body.append(scroller);
  for (const [name, value] of [['scrollHeight', 3000], ['clientHeight', HIGH]] as const) Object.defineProperty(scroller, name, { value });
  let at = 100;
  Object.defineProperty(scroller, 'scrollTop', { get: () => at, set: (to: number) => { at = to; } });
  field.getBoundingClientRect = () => ({ top: top + 100 - at, bottom: top + 48 + 100 - at }) as DOMRect;
  return { scroller, field };
}

test('a field that the keyboard would cover comes into sight, and everything goes back when the keyboard goes', () => {
  const { scroller, field } = setup(700);
  const stop = aboveKeyboard({ field: () => field });
  expect(scroller.scrollTop).toBe(100);
  view.show(500);
  expect(field.getBoundingClientRect().bottom).toBeLessThan(500);
  expect(field.getBoundingClientRect().bottom).toBeGreaterThan(470);
  // the keyboard grows, with its row of words
  view.show(450);
  expect(field.getBoundingClientRect().bottom).toBeLessThan(450);
  view.show(HIGH);
  expect(scroller.scrollTop).toBe(100);
  stop();
});

test('a field that can be seen stays where it is', () => {
  const { scroller, field } = setup(200);
  aboveKeyboard({ field: () => field });
  view.show(500);
  expect(scroller.scrollTop).toBe(100);
});

test('the page itself scrolls when nothing around the field does', () => {
  const field = document.createElement('input');
  document.body.append(field);
  const page = document.documentElement;
  Object.defineProperty(document, 'scrollingElement', { configurable: true, value: page });
  page.scrollTop = 0;
  field.getBoundingClientRect = () => ({ top: 700 - page.scrollTop, bottom: 748 - page.scrollTop }) as DOMRect;
  const stop = aboveKeyboard({ field: () => field });
  view.show(500);
  expect(page.scrollTop).toBeGreaterThan(248);
  stop();
  expect(page.scrollTop).toBe(0);
  Reflect.deleteProperty(document, 'scrollingElement');
});

test('who scrolled meanwhile stays where they are', () => {
  const { scroller, field } = setup(700);
  aboveKeyboard({ field: () => field });
  view.show(500);
  scroller.scrollTop = 40;
  view.show(HIGH);
  expect(scroller.scrollTop).toBe(40);
});

test('while nobody types nothing scrolls', () => {
  const { scroller } = setup(700);
  aboveKeyboard({ field: () => null });
  view.show(500);
  expect(scroller.scrollTop).toBe(100);
});

test('a sheet ends above the keyboard, also when the browser pushed the page up, and as before once it is gone', () => {
  const { field } = setup(200);
  const sheet = document.createElement('aside');
  const keyboard = () => sheet.style.getPropertyValue('--_keyboard');
  const stop = aboveKeyboard({ field: () => field, sheet });
  expect(keyboard()).toBe('');
  view.show(500);
  expect(keyboard()).toBe('300px');
  view.offsetTop = 120;
  view.dispatchEvent(new Event('scroll'));
  expect(keyboard()).toBe('180px');
  view.show(HIGH, { offsetTop: 0 });
  expect(keyboard()).toBe('');
  view.show(500);
  stop();
  expect(keyboard()).toBe('');
  view.show(400);
  expect(keyboard()).toBe('');
});

test('a page that was zoomed in has no keyboard over it', () => {
  const { scroller, field } = setup(700);
  const sheet = document.createElement('aside');
  aboveKeyboard({ field: () => field, sheet });
  view.show(400, { scale: 2 });
  expect([scroller.scrollTop, sheet.style.getPropertyValue('--_keyboard')]).toEqual([100, '']);
});

test('a keyboard that is there already counts at once', () => {
  const { field } = setup(200);
  const sheet = document.createElement('aside');
  view.height = 500;
  aboveKeyboard({ field: () => field, sheet });
  expect(sheet.style.getPropertyValue('--_keyboard')).toBe('300px');
});

test('a browser that does not say what can be seen of the page changes nothing', () => {
  vi.stubGlobal('visualViewport', null);
  const { scroller, field } = setup(700);
  const stop = aboveKeyboard({ field: () => field });
  window.dispatchEvent(new Event('resize'));
  expect(scroller.scrollTop).toBe(100);
  expect(stop).not.toThrow();
});
