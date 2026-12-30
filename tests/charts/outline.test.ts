import { expect, test } from 'vitest';
import { outline } from '../../src/charts/reduce';
import { linePath } from '../../src/charts/path';
import type { HistorySeries } from '../../src/homey/client';

const MINUTE = 60_000;
/** A day of a thermometer: a value every five minutes that goes up and down a tenth all the time. */
const day = (change: (at: number, value: number) => number | null = (_, value) => value): HistorySeries => ({
  start: 0, end: 1440 * MINUTE, step: 5 * MINUTE, updatesIn: 0,
  points: Array.from({ length: 289 }, (_, i) => ({ at: i * 5 * MINUTE, value: change(i * 5, 20 + Math.round(30 * Math.sin(i / 46)) / 10 + (i % 2) / 10) })),
});
const strokes = (series: HistorySeries): number => linePath(series, { min: 10, max: 40, fromZero: false }, { width: 100, height: 100 }).split('M').length - 1;

test('a day in a few points: the first and the last stay, and what trembles is one calm line', () => {
  const own = day();
  const few = outline(own, 24);
  expect(few.points.length).toBeLessThanOrEqual(26);
  expect([few.points[0], few.points.at(-1)]).toEqual([own.points[0], own.points.at(-1)]);
  const turns = few.points.slice(2).filter(({ value }, i) => Math.sign(value! - few.points[i + 1]!.value!) * Math.sign(few.points[i + 1]!.value! - few.points[i]!.value!) < 0).length;
  expect(turns).toBeLessThan(6);
  expect(strokes(few)).toBe(1);
});

test('a peak of one moment stays', () => {
  expect(outline(day((at, value) => (at === 600 ? 35 : value)), 24).points.map(({ value }) => value)).toContain(35);
});

test('what was not measured for less than one step of the line does not break it, and for longer it does', () => {
  expect(strokes(outline(day((at, value) => (at >= 180 && at < 210 ? null : value)), 24))).toBe(1);
  expect(strokes(outline(day((at, value) => (at >= 180 && at < 420 ? null : value)), 24))).toBe(2);
  const skipped = day();
  expect(strokes(outline({ ...skipped, points: skipped.points.filter(({ at }) => at < 180 * MINUTE || at > 420 * MINUTE) }, 24))).toBe(2);
});

test('few points and none are left as they are', () => {
  const some = { ...day(), step: 480 * MINUTE, points: day().points.filter((_, i) => i % 96 === 0) };
  expect(outline(some, 24).points).toEqual(some.points);
  expect(outline({ ...some, points: [] }, 24).points).toEqual([]);
});
