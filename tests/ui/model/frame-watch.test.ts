import { describe, expect, test, vi } from 'vitest';
import { createFrameWatch } from '../../../src/ui/model/frame-watch';

// Whether a device keeps up with what it draws: by the time between two pictures, for a minute that the dashboard is in view.

const [MINUTE, SETTLE] = [60_000, 2000];

/** A browser that draws at the pace the test says, and only as long as somebody asks for a picture. */
function setup(ms?: number) {
  let [at, id, seen] = [1000, 0, true];
  let asked: { id: number; run: (now: number) => void } | null = null;
  const frame = vi.fn((run: (now: number) => void) => {
    expect(asked, 'one at a time').toBeNull();
    asked = { id: id += 1, run };
    return id;
  });
  const cancel = vi.fn((own: number) => { if (asked?.id === own) asked = null; });
  const watch = createFrameWatch({ now: () => at, frame, cancel, counts: () => seen, ...(ms === undefined ? {} : { ms }) });
  const done = vi.fn<(found: 'heavy' | 'light') => void>();
  /** The next pictures, each so long after the one before. */
  const draw = (...gaps: number[]): void => {
    for (const gap of gaps) {
      at += gap;
      const own = asked;
      asked = null;
      own?.run(at);
    }
  };
  /** As many pictures as fit in this time. */
  const go = (time: number, gap = 1000 / 60): void => draw(...Array.from({ length: Math.round(time / gap) }, () => gap));
  return {
    watch, done, frame, draw, go,
    start: () => { watch.start(done); go(SETTLE + 100); },
    /** Whether a picture is asked for now. */
    asks: () => asked !== null,
    see: (on: boolean) => { seen = on; },
    found: () => done.mock.calls.map(([found]) => found),
  };
}
/** The same few again and again, for as long as it takes. */
const over = (time: number, ...gaps: number[]): number[] => {
  const all: number[] = [];
  for (let sum = 0; sum < time; sum += gaps.reduce((a, b) => a + b, 0)) all.push(...gaps);
  return all;
};

describe('what it finds', () => {
  const verdict = (...gaps: number[]): string | undefined => {
    const s = setup();
    s.start();
    s.draw(...over(4 * MINUTE, ...gaps));
    expect(s.found()).toHaveLength(1);
    return s.found()[0];
  };
  const nine = Array.from({ length: 9 }, () => 10);

  test('more than one in ten that takes longer than 20 ms is heavy; exactly one in ten is not', () => {
    expect(verdict(...nine, 30)).toBe('light');
    expect(verdict(...nine.slice(1), 30)).toBe('heavy');
    expect(verdict(...nine.slice(1), 20)).toBe('light');
    expect(verdict(...nine.slice(1), 20.5)).toBe('heavy');
  });

  test('a screen that only shows so many in a second is not heavy for that: there it is one and a half times what it takes', () => {
    for (const rate of [30, 40, 50, 60, 90, 120]) expect([rate, verdict(1000 / rate)]).toEqual([rate, 'light']);
    expect(verdict(33, 34, 33, 34, 49)).toBe('light');
    expect(verdict(33, 34, 33, 34, 67)).toBe('heavy');
    // as a browser gives them: every now and then one is left out
    expect(verdict(...Array.from({ length: 9 }, () => 1000 / 60), 1000 / 30)).toBe('light');
    expect(verdict(...Array.from({ length: 4 }, () => 1000 / 60), 1000 / 30)).toBe('heavy');
    // the slower half says nothing of the screen
    expect(verdict(17, 50, 17, 70)).toBe('heavy');
  });

  test('no screen is as slow as this: what always takes as long is the device that cannot keep up', () => {
    expect(verdict(50)).toBe('heavy');
    expect(verdict(120, 130)).toBe('heavy');
    expect(verdict(3000)).toBe('heavy');
  });
});

describe('what counts', () => {
  test('a minute, from two seconds after the start on', () => {
    const s = setup();
    s.watch.start(s.done);
    // while all of it is put there it takes longer
    s.go(SETTLE, 100);
    s.go(MINUTE - 100);
    expect(s.found()).toEqual([]);
    s.go(200);
    expect(s.found()).toEqual(['light']);
    // once: nothing is asked for any more
    expect(s.asks()).toBe(false);
    s.go(MINUTE);
    expect(s.found()).toEqual(['light']);
  });

  test('how long can be said', () => {
    const s = setup(500);
    s.start();
    s.go(600, 50);
    expect(s.found()).toEqual(['heavy']);
  });

  test('while something lies over the dashboard, or nobody sees the page, nothing counts and no picture is asked for; after that it goes on', () => {
    const s = setup();
    s.start();
    s.go(MINUTE / 2);
    s.see(false);
    s.draw(100);
    expect(s.asks()).toBe(false);
    s.go(MINUTE, 100);
    // told of it again and again, as an app does at every change
    s.watch.start(s.done);
    expect(s.asks()).toBe(false);
    s.see(true);
    s.watch.start(s.done);
    s.watch.start(s.done);
    // what is there again first comes to rest, too, and the time in between is no picture that took long
    s.go(SETTLE, 100);
    s.go(MINUTE / 2 - 500);
    expect(s.found()).toEqual([]);
    s.go(1000);
    expect(s.found()).toEqual(['light']);
  });

  test('told at once that nobody sees it, no picture is waited for', () => {
    const s = setup();
    s.start();
    s.see(false);
    s.watch.start(s.done);
    expect(s.asks()).toBe(false);
  });

  test('a device that slept did not draw for all that time', () => {
    const s = setup();
    s.start();
    s.go(1000);
    s.draw(10 * MINUTE);
    expect(s.found()).toEqual([]);
    s.go(MINUTE);
    expect(s.found()).toEqual(['light']);
  });

  test('stopped, it forgets: it begins anew, and tells nobody anything', () => {
    const s = setup();
    s.start();
    s.go(MINUTE - 5000, 50);
    s.watch.stop();
    expect(s.asks()).toBe(false);
    s.start();
    s.go(MINUTE - 5000);
    expect(s.found()).toEqual([]);
    s.go(6000);
    expect(s.found()).toEqual(['light']);
    s.watch.stop();
    s.watch.stop();
  });

  test('from what it told it can be started again', () => {
    const s = setup(500);
    const again = vi.fn();
    s.done.mockImplementation(() => s.watch.start(again));
    s.start();
    s.go(600);
    expect([s.found(), again.mock.calls]).toEqual([['light'], []]);
    s.go(SETTLE + 1000, 50);
    expect(again.mock.calls).toEqual([['heavy']]);
  });
});
