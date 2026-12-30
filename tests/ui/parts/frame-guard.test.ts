// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { setInert } from '../../../src/ui/inert';
import { trapFocus } from '../../../src/ui/parts/focus-trap';
import { guardFrame, isShut, LATELY_MS } from '../../../src/ui/parts/frame-guard';

// When the frame of a widget is shut, what happens with the focus it takes then, and when that stops the widget.

const stops: Array<() => void> = [];
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  document.body.replaceChildren();
  vi.useRealTimers();
});

const put = <K extends keyof HTMLElementTagNameMap>(name: K, into: HTMLElement | ShadowRoot = document.body, type?: string): HTMLElementTagNameMap[K] => {
  const element = document.createElement(name);
  if (type) element.setAttribute('type', type);
  into.append(element);
  return element;
};
/** A widget with a frame in its shadow, which is shut and opened as its tile does. */
function widget(into: HTMLElement | ShadowRoot = document.body) {
  const host = put('div', into);
  const frame = put('iframe', host.attachShadow({ mode: 'open' }));
  const orders = { follow: vi.fn(() => { frame.inert = isShut(host); }), stop: vi.fn() };
  const stop = guardFrame(host, frame, orders);
  orders.follow();
  stops.push(stop);
  /** The frame has the focus, by a tap or by itself: the page around it hears only that it has it no more. */
  const focus = (): void => {
    const was = frame.inert;
    frame.inert = false;
    frame.focus();
    frame.inert = was;
    window.dispatchEvent(new Event('blur'));
  };
  return { host, frame, ...orders, focus, end: stop };
}
/** Longer than the browser needs to say where the focus went. */
const soon = (): void => { vi.advanceTimersByTime(200); };
const press = (on: HTMLElement, key: string): void => { on.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true })); };
const active = (): Element | null => document.activeElement?.shadowRoot?.activeElement ?? document.activeElement;

test('it stays open while somebody types who was not busy in it: a tap in it then is as ever', () => {
  const { frame, stop, focus } = widget();
  put('input').focus();
  soon();
  expect(frame.inert).toBe(false);
  focus();
  soon();
  expect(active()).toBe(frame);
  expect(stop).not.toHaveBeenCalled();
});

test('it is shut while somebody types just after a tap in it, also in a field in a shadow, until it cannot take the focus any more', () => {
  const { frame, focus } = widget();
  const field = put('input', put('div').attachShadow({ mode: 'open' }));
  focus();
  soon();
  field.focus();
  expect(frame.inert).toBe(true);
  vi.advanceTimersByTime(LATELY_MS - 1);
  press(field, 'a');
  expect(frame.inert).toBe(true);
  vi.advanceTimersByTime(1);
  expect(frame.inert).toBe(false);
});

test('it is open again as soon as the typing ends', () => {
  const { frame, focus } = widget();
  const field = put('textarea');
  focus();
  field.focus();
  expect(frame.inert).toBe(true);
  field.blur();
  soon();
  expect(frame.inert).toBe(false);
});

test.each(['checkbox', 'range', 'color', 'file'])('an input of the kind %s takes no letters and shuts nothing', (type) => {
  const { frame, focus } = widget();
  focus();
  put('input', document.body, type).focus();
  soon();
  expect(frame.inert).toBe(false);
});

test('Tab out of a field finds it open; a field that keeps the focus shuts it again', () => {
  const { frame, focus } = widget();
  const field = put('textarea');
  focus();
  field.focus();
  press(field, 'Tab');
  expect(frame.inert).toBe(false);
  soon();
  expect(frame.inert).toBe(true);
});

test('what it takes while it is shut goes back to the field, and a widget that goes on with it is stopped', () => {
  const { frame, stop, focus } = widget();
  const field = put('input');
  focus();
  field.focus();
  for (const times of [1, 2]) {
    // the field says that it lost the focus before anybody can see where that went
    field.blur();
    expect(frame.inert).toBe(true);
    focus();
    soon();
    expect(active(), `${times}`).toBe(field);
    expect(stop).not.toHaveBeenCalled();
  }
  focus();
  soon();
  expect(active()).toBe(field);
  expect(stop).toHaveBeenCalledOnce();
});

test('how often it took the focus counts from when it was shut', () => {
  const { stop, focus } = widget();
  const field = put('input');
  for (let round = 0; round < 4; round += 1) {
    focus();
    soon();
    field.focus();
    focus();
    soon();
    focus();
    soon();
    expect(active()).toBe(field);
    field.blur();
    soon();
  }
  expect(stop).not.toHaveBeenCalled();
});

test('it is shut behind a window, and a widget in that window is not; the last window that closes opens it', () => {
  const behind = widget();
  const [first, second] = [put('div'), put('div')];
  const within = widget(first.attachShadow({ mode: 'open' }));
  const closeFirst = trapFocus(first.shadowRoot!, first);
  expect([behind.frame.inert, within.frame.inert]).toEqual([true, false]);
  const closeSecond = trapFocus(second, second);
  expect([behind.frame.inert, within.frame.inert]).toEqual([true, true]);
  closeSecond();
  expect([behind.frame.inert, within.frame.inert]).toEqual([true, false]);
  closeFirst();
  expect(behind.frame.inert).toBe(false);
});

test('it is open again when the page became so narrow that the window is hidden, and shut once that is shown again', () => {
  const { frame } = widget();
  const over = put('div');
  stops.push(trapFocus(over, over));
  for (const hidden of [true, false, true]) {
    // the page hears of its new size first, and draws after that
    window.dispatchEvent(new Event('resize'));
    over.hidden = hidden;
    soon();
    expect(frame.inert).toBe(!hidden);
  }
});

test('all widgets together listen once for the size of the page, for as long as there is one', () => {
  const [on, off] = [vi.spyOn(window, 'addEventListener'), vi.spyOn(window, 'removeEventListener')];
  const times = (spy: typeof on | typeof off): number => spy.mock.calls.filter(([type]) => type === 'resize').length;
  const [first, second] = [widget(), widget()];
  expect(times(on)).toBe(1);
  first.end();
  expect(times(off)).toBe(0);
  // one that went while it was still to look again hears nothing more
  window.dispatchEvent(new Event('resize'));
  second.end();
  second.follow.mockClear();
  soon();
  expect([times(on), times(off), second.follow.mock.calls]).toEqual([1, 1, []]);
  for (const spy of [on, off]) spy.mockRestore();
});

test('behind a window the focus goes back to what had it in the window, and to the frame when the window closes', () => {
  const { frame, focus } = widget();
  focus();
  soon();
  const over = put('div');
  const button = put('button', over);
  const close = trapFocus(over, over);
  button.focus();
  soon();
  focus();
  soon();
  expect(active()).toBe(button);
  close();
  expect(active()).toBe(frame);
});

test('a widget that comes while a window is open starts shut, and one that went hears nothing more', () => {
  const over = put('div');
  const close = trapFocus(over, over);
  const first = widget();
  expect(first.frame.inert).toBe(true);
  first.end();
  first.follow.mockClear();
  close();
  put('input').focus();
  soon();
  expect(first.follow).not.toHaveBeenCalled();
  expect(isShut(first.host)).toBe(false);
});

describe('a browser that does not know inert, where the frame is shut by hand', () => {
  const known = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'inert')!;
  beforeEach(() => { Reflect.deleteProperty(HTMLElement.prototype, 'inert'); });
  afterEach(() => { Object.defineProperty(HTMLElement.prototype, 'inert', known); });

  /** As a widget puts itself on the page and goes; the frame that takes the focus itself hears nothing of it. */
  function byHand() {
    const host = put('div');
    const frame = put('iframe', host.attachShadow({ mode: 'open' }));
    const stop = vi.fn();
    const follow = (): void => { setInert(frame, isShut(host)); };
    const end = guardFrame(host, frame, { follow, stop });
    follow();
    stops.push(end);
    const take = (): void => {
      document.activeElement?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
      frame.dispatchEvent = () => true;
      frame.focus();
      Reflect.deleteProperty(frame, 'dispatchEvent');
      window.dispatchEvent(new Event('blur'));
      soon();
    };
    return { host, frame, stop, end, take };
  }

  test('one that goes on taking the focus is stopped as well, also on a page where there was a widget before', () => {
    // twice: which of the two hears first that the focus went differs from the first time on
    for (let round = 0; round < 2; round += 1) {
      const { host, frame, stop, end, take } = byHand();
      const field = put('input');
      take();
      expect(active()).toBe(frame);
      field.focus();
      for (let times = 1; times <= 3; times += 1) {
        expect(stop).not.toHaveBeenCalled();
        take();
        expect(active()).toBe(field);
      }
      expect(stop).toHaveBeenCalledOnce();
      end();
      host.remove();
      field.remove();
      vi.advanceTimersByTime(LATELY_MS);
    }
  });
});
