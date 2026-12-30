// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SCROLL_QUIET_MS } from '../../../src/ui/parts/hold-dim';
import { LONG_PRESS_MOVE_PX, LONG_PRESS_MS, MENU_KEY_MS, observeLongPress } from '../../../src/ui/parts/long-press';

beforeEach(() => { vi.useFakeTimers(); });
// a finger that a test left lying is gone
afterEach(() => { window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 })); vi.useRealTimers(); document.body.replaceChildren(); });

const pointer = (target: Element, type: string, x = 0, y = 0) =>
  target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, button: 0, bubbles: true, composed: true, cancelable: true }));

function setup() {
  const target = document.createElement('div');
  document.body.append(target);
  const onLongPress = vi.fn();
  const clicks = vi.fn();
  const stop = observeLongPress(target, onLongPress);
  target.addEventListener('click', clicks);
  return { target, onLongPress, clicks, stop };
}

test('a long press fires after 500 ms and swallows the click that follows', () => {
  expect([LONG_PRESS_MS, LONG_PRESS_MOVE_PX]).toEqual([500, 10]);
  const { target, onLongPress, clicks } = setup();
  pointer(target, 'pointerdown');
  vi.advanceTimersByTime(499);
  expect(onLongPress).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(onLongPress).toHaveBeenCalledTimes(1);
  pointer(target, 'pointerup');
  target.click();
  expect(clicks).not.toHaveBeenCalled();
  target.click();
  expect(clicks).toHaveBeenCalledTimes(1);
});

test('moving more than 10 px or releasing early cancels the long press', () => {
  const { target, onLongPress, clicks } = setup();
  pointer(target, 'pointerdown', 0, 0);
  pointer(target, 'pointermove', 8, 6);
  pointer(target, 'pointermove', 11, 0);
  vi.advanceTimersByTime(600);
  pointer(target, 'pointerdown');
  vi.advanceTimersByTime(300);
  pointer(target, 'pointerup');
  vi.advanceTimersByTime(600);
  expect(onLongPress).not.toHaveBeenCalled();
  target.click();
  expect(clicks).toHaveBeenCalledTimes(1);
});

test('a small wobble keeps the long press', () => {
  const { target, onLongPress } = setup();
  pointer(target, 'pointerdown', 0, 0);
  pointer(target, 'pointermove', 6, 6);
  vi.advanceTimersByTime(500);
  expect(onLongPress).toHaveBeenCalledTimes(1);
});

test('a right click counts as a long press and shows no browser menu', () => {
  const { target, onLongPress } = setup();
  const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
  target.dispatchEvent(menu);
  expect(onLongPress).toHaveBeenCalledTimes(1);
  expect(menu.defaultPrevented).toBe(true);
});

test('stopping the observer removes every listener', () => {
  const { target, onLongPress, stop } = setup();
  stop();
  pointer(target, 'pointerdown');
  vi.advanceTimersByTime(600);
  target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  expect(onLongPress).not.toHaveBeenCalled();
});

test('a finger that stops the scrolling opens nothing, however long it lies there, also when the browser tells that it did', () => {
  const { target, onLongPress } = setup();
  const menu = () => target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  window.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(SCROLL_QUIET_MS - 1);
  pointer(target, 'pointerdown');
  vi.advanceTimersByTime(LONG_PRESS_MS + 100);
  menu();
  vi.advanceTimersByTime(1000);
  pointer(target, 'pointerup');
  expect(onLongPress).not.toHaveBeenCalled();
  // the next one is a press as any other, and so is a menu by itself
  pointer(target, 'pointerdown');
  vi.advanceTimersByTime(LONG_PRESS_MS);
  pointer(target, 'pointerup');
  menu();
  expect(onLongPress.mock.calls).toEqual([['press'], ['menu']]);
});

test('a mouse does not scroll with a press: after its wheel it holds as always', () => {
  const { target, onLongPress } = setup();
  window.dispatchEvent(new Event('scroll'));
  target.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, button: 0, pointerType: 'mouse', bubbles: true }));
  vi.advanceTimersByTime(LONG_PRESS_MS);
  expect(onLongPress).toHaveBeenCalledTimes(1);
});

const menuOn = (target: EventTarget) => target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
const by = (target: EventTarget, type: string, pointerType: string, button = 0) =>
  target.dispatchEvent(new PointerEvent(type, { pointerId: 1, button, pointerType, bubbles: true, composed: true, cancelable: true }));

test('the menu that belongs to what was held does nothing, wherever it comes: while it lies there, and for a finger or a pen also soon after', () => {
  for (const [pointerType, waits] of [['touch', true], ['pen', true], ['mouse', false]] as const) {
    vi.advanceTimersByTime(SCROLL_QUIET_MS);
    const [{ target, onLongPress }, other] = [setup(), setup()];
    const heard = () => [onLongPress, other.onLongPress].map((spy) => spy.mock.calls.map(([how]) => how as string));
    by(target, 'pointerdown', pointerType);
    vi.advanceTimersByTime(LONG_PRESS_MS + 3_000);
    expect([menuOn(target), menuOn(other.target), heard()], pointerType).toEqual([false, false, [['press'], []]]);
    // another pointer that is lifted is another
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2, pointerType }));
    vi.advanceTimersByTime(MENU_KEY_MS);
    menuOn(other.target);
    expect(heard(), pointerType).toEqual([['press'], []]);
    by(target, 'pointerup', pointerType);
    vi.advanceTimersByTime(MENU_KEY_MS - 1);
    menuOn(other.target);
    expect(heard(), pointerType).toEqual([['press'], waits ? [] : ['menu']]);
    vi.advanceTimersByTime(1);
    menuOn(target);
    expect(heard(), pointerType).toEqual([['press', 'menu'], waits ? [] : ['menu']]);
    document.body.replaceChildren();
  }
});

test('after what was held the next press, or a key, is somebody\'s own again at once', () => {
  for (const begins of [(on: Element) => by(on, 'pointerdown', 'mouse', 2), (on: Element) => on.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true }))]) {
    vi.advanceTimersByTime(SCROLL_QUIET_MS);
    const { target, onLongPress } = setup();
    by(target, 'pointerdown', 'touch');
    vi.advanceTimersByTime(LONG_PRESS_MS);
    by(target, 'pointerup', 'touch');
    begins(target);
    menuOn(target);
    expect(onLongPress.mock.calls.map(([how]) => how)).toEqual(['press', 'menu']);
  }
});

test('the click of a touch that held something is for nothing where it is lifted; that of a screen reader is', () => {
  vi.advanceTimersByTime(SCROLL_QUIET_MS);
  const [{ target }, other] = [setup(), setup()];
  by(target, 'pointerdown', 'touch');
  vi.advanceTimersByTime(LONG_PRESS_MS);
  by(target, 'pointerup', 'touch');
  other.target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  expect(other.clicks).not.toHaveBeenCalled();
  other.target.click();
  expect(other.clicks).toHaveBeenCalledTimes(1);
});

test('a touch that does nothing gives no menu of its own when it is lifted either', () => {
  const { target, onLongPress } = setup();
  window.dispatchEvent(new Event('scroll'));
  by(target, 'pointerdown', 'touch');
  vi.advanceTimersByTime(LONG_PRESS_MS + 100);
  by(target, 'pointerup', 'touch');
  menuOn(target);
  expect(onLongPress).not.toHaveBeenCalled();
  const slow = document.createElement('div');
  document.body.append(slow);
  const started = vi.fn();
  observeLongPress(slow, started, () => true, { ms: () => 800, tooShortIsNothing: () => true });
  by(slow, 'pointerdown', 'touch');
  vi.advanceTimersByTime(LONG_PRESS_MS + 100);
  by(slow, 'pointerup', 'touch');
  menuOn(slow);
  expect(started).not.toHaveBeenCalled();
});

test('a press that takes longer than any other can be nothing at all when it is let go too soon, and is a tap otherwise', () => {
  vi.advanceTimersByTime(SCROLL_QUIET_MS);
  const clicksOf = (held: number, tooShortIsNothing?: () => boolean): number => {
    const target = document.createElement('div');
    document.body.append(target);
    const [onLongPress, clicks] = [vi.fn(), vi.fn()];
    observeLongPress(target, onLongPress, () => true, { ms: () => 800, ...(tooShortIsNothing ? { tooShortIsNothing } : {}) });
    target.addEventListener('click', clicks);
    pointer(target, 'pointerdown');
    vi.advanceTimersByTime(held);
    pointer(target, 'pointerup');
    target.click();
    expect(onLongPress).not.toHaveBeenCalled();
    return clicks.mock.calls.length;
  };
  expect([clicksOf(600), clicksOf(600, () => false), clicksOf(600, () => true)]).toEqual([1, 1, 0]);
  expect([clicksOf(499, () => true), clicksOf(500, () => true)]).toEqual([1, 0]);
});

test('a menu while a press is down is for whoever asks for it to say, by whether that press is of a mouse', () => {
  vi.advanceTimersByTime(SCROLL_QUIET_MS);
  const target = document.createElement('div');
  document.body.append(target);
  const [onLongPress, pressOverMenu] = [vi.fn(), vi.fn((mouse: boolean) => !mouse)];
  observeLongPress(target, onLongPress, () => true, { pressOverMenu });
  for (const pointerType of ['touch', 'mouse']) {
    target.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, button: 0, pointerType, bubbles: true, cancelable: true }));
    target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    pointer(target, 'pointerup');
  }
  expect([pressOverMenu.mock.calls, onLongPress.mock.calls.map(([how]) => how)]).toEqual([[[false], [true]], ['menu']]);
});

test('a menu on something that answers it itself is no long press', () => {
  const target = document.createElement('div');
  const button = document.createElement('button');
  target.append(button);
  document.body.append(target);
  const [onLongPress, answersMenu] = [vi.fn(), vi.fn((menu: Event) => menu.target === button)];
  observeLongPress(target, onLongPress, () => true, { answersMenu });
  const menu = (on: Element) => on.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  expect([menu(button), onLongPress.mock.calls.length, menu(target), onLongPress.mock.calls.length]).toEqual([false, 0, false, 1]);
});
