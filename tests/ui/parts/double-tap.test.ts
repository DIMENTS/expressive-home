import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createDoubleTap, DOUBLE_TAP_MS, DOUBLE_TAP_PX } from '../../../src/ui/parts/double-tap';

const HERE = { x: 100, y: 200 };
/** What came of the taps, in the order it came, with whether the tile waits. */
let heard: string[];
let taps: ReturnType<typeof createDoubleTap>;

beforeEach(() => {
  vi.useFakeTimers();
  heard = [];
  taps = createDoubleTap({ single: () => heard.push('single'), double: () => heard.push('double'), waiting: (on) => heard.push(on ? 'waits' : 'waits no more') });
});
afterEach(() => { vi.useRealTimers(); });

const outcomes = (): string[] => heard.filter((word) => word === 'single' || word === 'double');

describe('one tap', () => {
  test('shows at once that it was felt, and does what it does once, when no second one came', () => {
    taps.tap(HERE);
    expect(heard).toEqual(['waits']);
    vi.advanceTimersByTime(DOUBLE_TAP_MS - 1);
    expect(heard).toEqual(['waits']);
    vi.advanceTimersByTime(1);
    expect(heard).toEqual(['waits', 'waits no more', 'single']);
    vi.advanceTimersByTime(10_000);
    expect(heard).toHaveLength(3);
  });

  test('waits three tenths of a second, and a finger may land 24 points further on', () => {
    expect([DOUBLE_TAP_MS, DOUBLE_TAP_PX]).toEqual([300, 24]);
  });
});

describe('two taps', () => {
  test('soon after each other and in the same place are only a double tap', () => {
    taps.tap(HERE);
    vi.advanceTimersByTime(DOUBLE_TAP_MS - 1);
    taps.tap({ x: HERE.x + DOUBLE_TAP_PX, y: HERE.y });
    expect(heard).toEqual(['waits', 'waits no more', 'double']);
    vi.advanceTimersByTime(10_000);
    expect(heard).toHaveLength(3);
  });

  test.each([['beside each other', { x: HERE.x + DOUBLE_TAP_PX + 1, y: HERE.y }], ['above each other', { x: HERE.x, y: HERE.y - DOUBLE_TAP_PX - 1 }],
    ['aslant', { x: HERE.x + 18, y: HERE.y + 18 }]])('too far %s are two single ones: the first at once, the second after its own wait', (_how, there) => {
    taps.tap(HERE);
    vi.advanceTimersByTime(100);
    taps.tap(there);
    expect(heard).toEqual(['waits', 'waits no more', 'single', 'waits']);
    vi.advanceTimersByTime(DOUBLE_TAP_MS - 1);
    expect(outcomes()).toEqual(['single']);
    vi.advanceTimersByTime(1);
    expect(heard).toEqual(['waits', 'waits no more', 'single', 'waits', 'waits no more', 'single']);
  });

  test('too long after each other are two single ones', () => {
    taps.tap(HERE);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    taps.tap(HERE);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(heard).toEqual(['waits', 'waits no more', 'single', 'waits', 'waits no more', 'single']);
  });
});

describe('more taps in a row', () => {
  test('three quick ones are a double tap and then a single one', () => {
    for (let count = 0; count < 3; count += 1) { taps.tap(HERE); vi.advanceTimersByTime(80); }
    expect(outcomes()).toEqual(['double']);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(heard).toEqual(['waits', 'waits no more', 'double', 'waits', 'waits no more', 'single']);
  });

  test('four quick ones are two double taps', () => {
    for (let count = 0; count < 4; count += 1) taps.tap(HERE);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(outcomes()).toEqual(['double', 'double']);
  });

  test('a second one that was too far away can be the first of a double tap', () => {
    const there = { x: HERE.x + 60, y: HERE.y };
    taps.tap(HERE);
    taps.tap(there);
    taps.tap(there);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(outcomes()).toEqual(['single', 'double']);
  });
});

describe('a tap that is dropped', () => {
  test('does nothing any more, and shows no longer that it was felt', () => {
    taps.tap(HERE);
    taps.drop();
    expect(heard).toEqual(['waits', 'waits no more']);
    vi.advanceTimersByTime(10_000);
    expect(heard).toHaveLength(2);
  });

  test('is no first one for the tap after it', () => {
    taps.tap(HERE);
    taps.drop();
    taps.tap(HERE);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(outcomes()).toEqual(['single']);
  });

  test('nothing is said when there is none', () => {
    taps.drop();
    taps.tap(HERE);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    heard.length = 0;
    taps.drop();
    expect(heard).toEqual([]);
  });
});

describe('the keyboard', () => {
  test('does not wait, however fast', () => {
    taps.tap(null);
    taps.tap(null);
    expect(heard).toEqual(['single', 'single']);
    vi.advanceTimersByTime(10_000);
    expect(heard).toHaveLength(2);
  });

  test('takes the place of a tap that still waited, and is no first one for the next', () => {
    taps.tap(HERE);
    taps.tap(null);
    expect(heard).toEqual(['waits', 'waits no more', 'single']);
    taps.tap(HERE);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(outcomes()).toEqual(['single', 'single']);
  });
});

test('what a tap does may stop the waiting itself, such as a tile that goes away', () => {
  const own = createDoubleTap({ single: () => { heard.push('single'); own.drop(); }, double: () => { heard.push('double'); own.drop(); }, waiting: () => {} });
  own.tap(HERE);
  vi.advanceTimersByTime(DOUBLE_TAP_MS);
  own.tap(HERE);
  own.tap(HERE);
  vi.advanceTimersByTime(10_000);
  expect(heard).toEqual(['single', 'double']);
});

describe('another press while a tap waits', () => {
  test('gets the time it takes to become the second tap', () => {
    taps.tap(HERE);
    vi.advanceTimersByTime(DOUBLE_TAP_MS - 1);
    taps.press(800);
    vi.advanceTimersByTime(799);
    expect(heard).toEqual(['waits']);
    taps.tap(HERE);
    expect(outcomes()).toEqual(['double']);
    vi.advanceTimersByTime(10_000);
    expect(outcomes()).toEqual(['double']);
  });

  test('leaves the first one single when nothing comes of it, and nothing of it when it is held', () => {
    taps.tap(HERE);
    taps.press(800);
    vi.advanceTimersByTime(800);
    expect(outcomes()).toEqual(['single']);
    taps.tap(HERE);
    taps.press(800);
    taps.drop();
    vi.advanceTimersByTime(10_000);
    expect(outcomes()).toEqual(['single']);
  });

  test('is no tap of itself', () => {
    taps.press(800);
    vi.advanceTimersByTime(10_000);
    expect(heard).toEqual([]);
  });
});
