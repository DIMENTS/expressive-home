import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createFramePool, POOL_LIMITS, type PoolSeat } from '../../src/widgets/frame-pool';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** A page with tiles by their name: which of them have a frame, in the order they began, and which of those are on their way. */
function page(max: number = POOL_LIMITS.laptop) {
  const running: string[] = [];
  const starting = new Set<string>();
  const seats = new Map<string, PoolSeat>();
  const stopped: string[] = [];
  const changed = vi.fn();
  const pool = createFramePool({ max: () => max, now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => { clearTimeout(handle as number); }, changed });
  const take = (tile: string): void => { running.splice(running.indexOf(tile), 1); starting.delete(tile); };
  const bed = {
    pool, running, starting, stopped, changed, setMax: (next: number) => { max = next; },
    seat: (tile: string): PoolSeat => seats.get(tile)!,
    join(tile: string, widget = 'ring', seen = true): PoolSeat {
      const seat = pool.join(widget, {
        start() { expect(running, `${tile} begins once`).not.toContain(tile); running.push(tile); starting.add(tile); },
        stop() { expect(running, `${tile} has a frame to stop`).toContain(tile); take(tile); stopped.push(tile); },
      });
      seats.set(tile, seat);
      if (seen) seat.seen(true);
      return seat;
    },
    ready(...tiles: string[]) { for (const tile of tiles) { starting.delete(tile); seats.get(tile)!.ready(); } },
    failed(tile: string) { take(tile); seats.get(tile)!.failed(); },
    drop(tile: string) { if (running.includes(tile)) take(tile); seats.get(tile)!.drop(); },
    /** Lets everything begin that can. */
    settle() { while (starting.size > 0) bed.ready([...starting][0]!); },
    joinAll(...tiles: string[]) { for (const tile of tiles) bed.join(tile); bed.settle(); },
  };
  return bed;
}
const names = (count: number, letter = 't'): string[] => Array.from({ length: count }, (_, index) => `${letter}${index}`);

test('nothing begins before its tile is in view', () => {
  const bed = page();
  const seat = bed.join('a', 'ring', false);
  vi.advanceTimersByTime(60_000);
  expect(bed.running).toEqual([]);
  seat.seen(true);
  expect(bed.running).toEqual(['a']);
  seat.seen(true);
  expect(bed.running).toEqual(['a']);
});

test('nothing begins until the page is calm for 300 ms', () => {
  const bed = page();
  bed.pool.busy();
  bed.join('a');
  vi.advanceTimersByTime(200);
  bed.pool.busy();
  vi.advanceTimersByTime(POOL_LIMITS.calmMs - 1);
  expect(bed.running).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(bed.running).toEqual(['a']);
  // what runs goes on
  bed.pool.busy();
  expect(bed.running).toEqual(['a']);
  expect(bed.stopped).toEqual([]);
});

test('two begin at a time; the next one when one of them is ready, or failed, or gone', () => {
  const bed = page();
  for (const tile of names(5)) bed.join(tile, tile);
  expect(bed.running).toEqual(['t0', 't1']);
  bed.ready('t1');
  expect(bed.running).toEqual(['t0', 't1', 't2']);
  bed.drop('t0');
  expect(bed.running).toEqual(['t1', 't2', 't3']);
  bed.failed('t2');
  // the one that failed comes after those that did not have a turn yet
  expect(bed.running).toEqual(['t1', 't3', 't4']);
  bed.ready('t3');
  expect(bed.running).toEqual(['t1', 't3', 't4', 't2']);
  expect(bed.stopped).toEqual([]);
});

test('no more than the limit have a frame, who came into view first wins; when the limit goes down the last ones go', () => {
  const bed = page(4);
  bed.join('late', 'ring', false);
  bed.joinAll(...names(4));
  bed.seat('late').seen(true);
  bed.settle();
  expect(bed.running).toEqual(names(4));
  bed.setMax(2);
  bed.pool.busy();
  expect(bed.running).toEqual(['t0', 't1']);
  expect(bed.stopped).toEqual(['t3', 't2']);
  bed.setMax(4);
  bed.pool.busy();
  vi.advanceTimersByTime(POOL_LIMITS.calmMs);
  bed.settle();
  expect(bed.running).toEqual(names(4));
  bed.drop('t1');
  bed.settle();
  expect(bed.running).toEqual(['t0', 't2', 't3', 'late']);
});

test('ordinary widgets count and are never stopped: the tiles make room', () => {
  for (const [max, left] of [[POOL_LIMITS.laptop, 6], [POOL_LIMITS.small, 0]] as const) {
    const bed = page(max);
    for (let one = 0; one < 10; one += 1) bed.pool.ordinary();
    bed.joinAll(...names(8));
    expect(bed.running).toEqual(names(left));
  }
  const bed = page(3);
  bed.joinAll(...names(4));
  const first = bed.pool.ordinary();
  expect(bed.running).toEqual(['t0', 't1']);
  const second = bed.pool.ordinary();
  expect(bed.running).toEqual(['t0']);
  second();
  // leaving twice frees one place
  second();
  bed.settle();
  expect(bed.running).toEqual(['t0', 't1']);
  first();
  bed.settle();
  expect(bed.running).toEqual(['t0', 't1', 't2']);
});

test('out of view a tile keeps its frame for 30 seconds', () => {
  const bed = page();
  bed.joinAll('a', 'b');
  bed.seat('a').seen(false);
  vi.advanceTimersByTime(POOL_LIMITS.awayMs - 1);
  bed.seat('a').seen(true);
  vi.advanceTimersByTime(POOL_LIMITS.awayMs);
  expect(bed.stopped).toEqual([]);
  bed.seat('a').seen(false);
  vi.advanceTimersByTime(10_000);
  bed.seat('b').seen(false);
  vi.advanceTimersByTime(POOL_LIMITS.awayMs - 10_000);
  expect(bed.stopped).toEqual(['a']);
  vi.advanceTimersByTime(10_000);
  expect(bed.stopped).toEqual(['a', 'b']);
  bed.seat('a').seen(true);
  expect(bed.running).toEqual(['a']);
});

test('nobody in view waits for one that is not: the one that is away longest makes room at once', () => {
  const bed = page(3);
  bed.joinAll('a', 'b', 'c');
  bed.seat('b').seen(false);
  vi.advanceTimersByTime(1000);
  bed.seat('a').seen(false);
  bed.join('d');
  expect(bed.stopped).toEqual(['b']);
  expect(bed.running).toEqual(['a', 'c', 'd']);
  // and it goes first too when an ordinary widget needs a place
  bed.pool.ordinary();
  expect(bed.stopped).toEqual(['b', 'a']);
});

test('under the picture of rest everything goes after 30 seconds, and what is in view begins again when it lifts', () => {
  const bed = page();
  bed.joinAll(...names(4));
  bed.pool.rest(true);
  vi.advanceTimersByTime(20_000);
  bed.pool.rest(false);
  vi.advanceTimersByTime(POOL_LIMITS.awayMs);
  expect(bed.stopped).toEqual([]);
  bed.pool.rest(true);
  vi.advanceTimersByTime(20_000);
  // said again it is still the same rest, and nothing new begins under it
  bed.pool.rest(true);
  bed.join('new');
  vi.advanceTimersByTime(9_999);
  expect(bed.running).toEqual(names(4));
  vi.advanceTimersByTime(1);
  expect(bed.running).toEqual([]);
  bed.seat('t0').seen(false);
  bed.pool.rest(false);
  expect(bed.running).toEqual(['t1', 't2']);
  bed.settle();
  expect(bed.running).toEqual(['t1', 't2', 't3', 'new']);
});

test('a widget that fails twice begins nowhere any more, until somebody asks for it again', () => {
  const bed = page();
  for (const tile of ['a', 'b', 'c']) bed.join(tile);
  bed.join('other', 'other');
  bed.failed('a');
  expect(bed.pool.off('ring')).toBe(false);
  expect(bed.changed).not.toHaveBeenCalled();
  expect(bed.running).toEqual(['b', 'c']);
  bed.ready('b');
  bed.failed('c');
  expect(bed.pool.off('ring')).toBe(true);
  expect(bed.pool.off('other')).toBe(false);
  expect(bed.changed).toHaveBeenCalledTimes(1);
  // the one that was running draws nothing any more either
  expect(bed.running).toEqual(['other']);
  expect(bed.stopped).toEqual(['b']);
  bed.join('d');
  vi.advanceTimersByTime(60_000);
  bed.settle();
  expect(bed.running).toEqual(['other']);
  bed.pool.again('ring');
  expect(bed.changed).toHaveBeenCalledTimes(2);
  expect(bed.pool.off('ring')).toBe(false);
  bed.settle();
  expect([...bed.running].sort()).toEqual(['a', 'b', 'c', 'd', 'other']);
  // the count begins anew
  bed.failed('a');
  expect(bed.pool.off('ring')).toBe(false);
  // asking for one that was not off tells nobody
  bed.pool.again('other');
  expect(bed.changed).toHaveBeenCalledTimes(2);
});

test('a failure counts too when it is told before the frame began', () => {
  const bed = page();
  const seat = bed.join('a', 'ring', false);
  seat.failed();
  seat.failed();
  expect(bed.pool.off('ring')).toBe(true);
  seat.seen(true);
  expect(bed.running).toEqual([]);
});

test('a frame that fails right away does not keep the page busy', () => {
  const pool = createFramePool({ max: () => 4, now: () => Date.now(), setTimeout, clearTimeout: (handle) => { clearTimeout(handle as number); } });
  let begun = 0;
  const seats: PoolSeat[] = names(3).map(() => { const seat: PoolSeat = pool.join('ring', { start() { begun += 1; seat.failed(); }, stop() {} }); return seat; });
  for (const seat of seats) seat.seen(true);
  expect(begun).toBe(POOL_LIMITS.failures);
  expect(pool.off('ring')).toBe(true);
});

test('a tile that goes gives its place back, and nothing is heard of it afterwards', () => {
  const bed = page(1);
  const gone = bed.join('a');
  bed.join('b');
  bed.drop('a');
  expect(bed.running).toEqual(['b']);
  for (const tell of [() => gone.seen(true), () => gone.ready(), () => gone.failed(), () => gone.failed(), () => gone.drop()]) tell();
  bed.settle();
  expect(bed.running).toEqual(['b']);
  expect(bed.pool.off('ring')).toBe(false);
  expect(bed.stopped).toEqual([]);
});

test('after the end no clock runs and nothing begins', () => {
  const bed = page(2);
  bed.joinAll('a', 'b');
  bed.seat('a').seen(false);
  bed.pool.busy();
  bed.join('c');
  bed.pool.end();
  expect(vi.getTimerCount()).toBe(0);
  bed.pool.busy();
  bed.pool.rest(true);
  bed.join('d');
  bed.pool.again('ring');
  vi.advanceTimersByTime(60_000);
  expect(vi.getTimerCount()).toBe(0);
  expect(bed.running).toEqual(['a', 'b']);
  expect(bed.stopped).toEqual([]);
});

test('without anything to wait for no clock runs', () => {
  const bed = page();
  bed.pool.busy();
  bed.pool.rest(true);
  bed.pool.rest(false);
  vi.advanceTimersByTime(300);
  bed.joinAll('a', 'b');
  expect(vi.getTimerCount()).toBe(0);
});

test('it knows no page', () => {
  expect(readFileSync('src/widgets/frame-pool.ts', 'utf8')).not.toMatch(/\b(?:window|document|import)\b/);
});
