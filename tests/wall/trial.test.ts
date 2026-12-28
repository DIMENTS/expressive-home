import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { OffTried } from '../../src/wall/screen';
import { createTrial, TRY_CHECK_MS, TRY_LATE_MS, TRY_S } from '../../src/wall/trial';

// A trial of switching the screen off: off for a minute and a half, woken by the app on the hub. It worked only when that
// wake came on time by the clock, nothing switched the screen on from outside, the stream lived all the while, and the
// screen was on again a moment later.

const START = 1_796_000_000_000;
beforeEach(() => { vi.useFakeTimers({ now: START }); });
afterEach(() => { vi.useRealTimers(); });

function setup(options: { taken?: boolean } = {}) {
  const kept: (OffTried | null)[] = [];
  const log: string[] = [];
  let alive = true;
  const screen = { on: true as boolean | null };
  const target = new EventTarget();
  const trial = createTrial({
    now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    target,
    keep: (tried) => { kept.push(tried); log.push(`keep ${tried === null ? 'none' : tried.ok}`); },
    ask: async (seconds) => { log.push(`ask ${seconds}`); return options.taken === false ? null : { lived: () => alive }; },
    changed: () => { log.push(`${trial.trying ? 'trying' : trial.busy ? 'checking' : 'over'}`); },
    isOn: () => screen.on,
  });
  const settle = async () => { await vi.advanceTimersByTimeAsync(0); };
  /** The wake of the app on the hub at this moment; then the moment the screen is looked at. */
  const wake = async () => { s.trial.woken(); await vi.advanceTimersByTimeAsync(TRY_CHECK_MS); };
  const s = { trial, kept, log, target, settle, screen, wake, die: () => { alive = false; } };
  return s;
}

const at = (seconds: number) => START + seconds * 1000;

test('the mark is kept before anything else; then off, then the app is asked for its wake', async () => {
  const s = setup();
  s.trial.start(null);
  expect(s.log).toEqual(['keep false', 'trying', 'ask 90']);
  expect(s.kept).toEqual([{ at: START, ok: false }]);
  expect(TRY_S).toBe(90);
  // once at a time
  s.trial.start(null);
  expect(s.log).toHaveLength(3);
});

test('the wake of the app on time: the screen comes on, and once it is seen to be on, it works', async () => {
  const s = setup();
  s.trial.start(null);
  await s.settle();
  vi.setSystemTime(at(91));
  s.trial.woken();
  // on again at once; what is kept stays the mark until the screen is seen to be on
  expect([s.trial.trying, s.trial.busy, s.kept.at(-1), s.log.at(-1)]).toEqual([false, true, { at: START, ok: false }, 'checking']);
  await vi.advanceTimersByTimeAsync(TRY_CHECK_MS);
  expect([s.trial.busy, s.kept.at(-1), s.log.at(-1)]).toEqual([false, { at: START, ok: true }, 'over']);
  // a wake of a trial that is over does nothing
  const kept = s.kept.length;
  s.trial.woken();
  await vi.advanceTimersByTimeAsync(TRY_CHECK_MS);
  expect([s.kept.length, vi.getTimerCount()]).toEqual([kept, 0]);
});

test('the screen that does not come on again after the wake, or the power button soon after it: it did not work', async () => {
  const s = setup();
  s.trial.start(null);
  await s.settle();
  vi.setSystemTime(at(TRY_S));
  s.screen.on = false;
  await s.wake();
  expect(s.kept.at(-1)).toEqual({ at: START, ok: false });
  s.screen.on = true;
  vi.setSystemTime(at(200));
  s.trial.start(null);
  await s.settle();
  vi.setSystemTime(at(200 + TRY_S));
  s.trial.woken();
  await vi.advanceTimersByTimeAsync(1000);
  s.trial.outside();
  expect([s.trial.busy, s.kept.at(-1), vi.getTimerCount()]).toEqual([false, { at: at(200), ok: false }, 0]);
  // a screen that cannot say whether it is on: as far as can be seen, it worked
  s.screen.on = null;
  vi.setSystemTime(at(400));
  s.trial.start(null);
  await s.settle();
  vi.setSystemTime(at(400 + TRY_S));
  await s.wake();
  expect(s.kept.at(-1)).toEqual({ at: at(400), ok: true });
});

test('up to twelve seconds late on the clock it still works; later it did not', async () => {
  const s = setup();
  s.trial.start(null);
  await s.settle();
  vi.setSystemTime(at(TRY_S) + TRY_LATE_MS);
  await s.wake();
  expect(s.kept.at(-1)).toEqual({ at: START, ok: true });
  // a page that froze: the wake comes when it thaws, long after
  vi.setSystemTime(at(200));
  s.trial.start(null);
  await s.settle();
  vi.setSystemTime(at(200 + TRY_S) + TRY_LATE_MS + 1);
  await s.wake();
  expect(s.kept.at(-1)).toEqual({ at: at(200), ok: false });
  // a wake long before its time: a clock that went wrong
  vi.setSystemTime(at(400));
  s.trial.start(null);
  await s.settle();
  vi.setSystemTime(at(430));
  await s.wake();
  expect([s.trial.busy, s.kept.at(-1)]).toEqual([false, { at: at(400), ok: false }]);
});

test('no wake at all: the page switches the screen on itself, and it did not work', async () => {
  const s = setup();
  s.trial.start(null);
  await s.settle();
  await vi.advanceTimersByTimeAsync(TRY_S * 1000 + TRY_LATE_MS - 1);
  expect(s.trial.trying).toBe(true);
  await vi.advanceTimersByTimeAsync(1);
  expect([s.trial.trying, s.kept.at(-1), vi.getTimerCount()]).toEqual([false, { at: START, ok: false }, 0]);
});

test('the power button, or a stream that went in between: it did not work', async () => {
  const s = setup();
  s.trial.start(null);
  await s.settle();
  vi.setSystemTime(at(40));
  s.trial.outside();
  expect([s.trial.trying, s.kept.at(-1)]).toEqual([false, { at: START, ok: false }]);
  s.trial.start(null);
  await s.settle();
  s.die();
  vi.setSystemTime(at(40 + TRY_S + 1));
  await s.wake();
  expect(s.kept.at(-1)).toEqual({ at: at(40), ok: false });
});

test('the app that does not take it: over at once, and it did not work', async () => {
  const s = setup({ taken: false });
  s.trial.start(null);
  await s.settle();
  expect([s.trial.trying, s.kept.at(-1), vi.getTimerCount()]).toEqual([false, { at: START, ok: false }, 0]);
});

test('a flow or a touch breaks it off: it counts for nothing, and what was kept before comes back', async () => {
  const before = { at: 5, ok: true };
  const s = setup();
  s.trial.start(before);
  await s.settle();
  // something of a flow
  vi.setSystemTime(at(30));
  s.trial.abort();
  expect([s.trial.trying, s.kept.at(-1)]).toEqual([false, before]);
  s.trial.start(null);
  s.target.dispatchEvent(new Event('pointerdown'));
  expect([s.trial.trying, s.kept.at(-1)]).toEqual([false, null]);
  s.trial.start(null);
  s.target.dispatchEvent(new Event('keydown'));
  s.trial.abort();
  expect(s.kept.filter((tried) => tried === null)).toHaveLength(2);
  // and a touch after it is just a touch
  s.target.dispatchEvent(new Event('pointerdown'));
  expect([s.kept.length, vi.getTimerCount()]).toEqual([6, 0]);
});
