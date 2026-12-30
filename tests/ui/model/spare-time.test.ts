// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { inSpareTime } from '../../../src/ui/model/spare-time';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** Steps that each take so many milliseconds. */
function* steps(count: number, ms: number, did: number[]): Generator<undefined, string, undefined> {
  for (let at = 0; at < count; at += 1) {
    now += ms;
    did.push(at);
    yield;
  }
  return 'found';
}
let now = 0;

test('it works for a moment, leaves the page alone, and goes on until it knows', () => {
  now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const [did, found]: [number[], string[]] = [[], []];
  inSpareTime(steps(5, 4, did), (one) => found.push(one));
  expect(did).toEqual([]);
  vi.advanceTimersToNextTimer();
  expect([did, found]).toEqual([[0, 1], []]);
  vi.runAllTimers();
  expect([did, found]).toEqual([[0, 1, 2, 3, 4], ['found']]);
});

test('it takes the time that the browser has to spare, and at least one step each time', () => {
  const asked: ((spare: { timeRemaining(): number }) => void)[] = [];
  vi.stubGlobal('requestIdleCallback', (run: typeof asked[number]) => asked.push(run));
  const [did, found]: [number[], string[]] = [[], []];
  inSpareTime(steps(4, 1, did), (one) => found.push(one));
  asked.shift()!({ timeRemaining: () => 0 });
  expect(did).toEqual([0]);
  let left = 3;
  asked.shift()!({ timeRemaining: () => (left -= 1) });
  expect([did, found]).toEqual([[0, 1, 2, 3], []]);
  asked.shift()!({ timeRemaining: () => 0 });
  expect([found, asked]).toEqual([['found'], []]);
});

test('what was stopped does nothing more', () => {
  const [did, found]: [number[], string[]] = [[], []];
  const stop = inSpareTime(steps(50, 0, did), (one) => found.push(one));
  stop();
  vi.runAllTimers();
  expect([did, found]).toEqual([[], []]);
});
