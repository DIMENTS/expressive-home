import { expect, test } from 'vitest';
import type { HistorySeries } from '../../src/homey/client';
import { createTranslate } from '../../src/i18n';
import { areaPath, linePath } from '../../src/charts/path';
import { reduce, reduceSeries } from '../../src/charts/reduce';
import { guides, scaleFor } from '../../src/charts/scale';
import { fewerTimes, readAt, timesFor } from '../../src/charts/times';

const H = 3_600_000;
const series = (values: (number | null)[], step = 300_000, start = 0): HistorySeries => ({
  start, end: start + (values.length - 1) * step, step, updatesIn: null, points: values.map((value, i) => ({ at: start + i * step, value })),
});

test('power, energy and the charge of a battery start at zero; the charge goes to 100; a negative value counts as zero', () => {
  expect(scaleFor({ baseId: 'measure_power', units: 'W' }, [120, 480])).toMatchObject({ min: 0 });
  expect(scaleFor({ baseId: 'measure_power', units: 'W' }, [-50, 480]).min).toBe(0);
  expect(scaleFor({ baseId: 'measure_battery', units: '%' }, [52, 81])).toEqual({ min: 0, max: 100, fromZero: true });
  expect(scaleFor({ baseId: 'meter_power', units: 'kWh' }, [3, 4]).min).toBe(0);
});

test('the rest follows its range, with room, and noise never becomes a mountain', () => {
  const warm = scaleFor({ baseId: 'measure_temperature', units: '°C' }, [17.6, 23.1]);
  expect(warm.fromZero).toBe(false);
  expect(warm.min).toBeLessThan(17.6);
  expect(warm.max).toBeGreaterThan(23.1);
  const still = scaleFor({ baseId: 'measure_temperature', units: '°C' }, [21.2, 21.3]);
  expect(still.max - still.min).toBeGreaterThanOrEqual(2);
  expect(scaleFor({ baseId: 'measure_humidity', units: '%' }, [55, 56]).max - scaleFor({ baseId: 'measure_humidity', units: '%' }, [55, 56]).min).toBeGreaterThanOrEqual(10);
  expect(scaleFor({ baseId: 'measure_co2', units: 'ppm' }, [600, 610]).max - scaleFor({ baseId: 'measure_co2', units: 'ppm' }, [600, 610]).min).toBeGreaterThanOrEqual(200);
  const flat = scaleFor({ baseId: 'measure_luminance', units: 'lx' }, [0, 0]);
  expect(flat.max).toBeGreaterThan(flat.min);
  expect(scaleFor({ baseId: 'x', units: null }, [])).toMatchObject({ min: 0, max: 1 });
});

test('at most two points per pixel, keeping the lowest and the highest, and the gaps', () => {
  const many = series(Array.from({ length: 1000 }, (_, i) => (i === 500 ? 99 : i === 200 ? null : i % 7)), 1000);
  const fewer = reduce(many.points, 50);
  expect(fewer.length).toBeLessThanOrEqual(100);
  expect(fewer.some((p) => p.value === 99)).toBe(true);
  expect(fewer.some((p) => p.value === 0)).toBe(true);
  expect(fewer.every((p, i) => i === 0 || p.at >= fewer[i - 1]!.at)).toBe(true);
  expect(reduce(series([1, 2, 3]).points, 50)).toEqual(series([1, 2, 3]).points);
  // a stretch that is empty everywhere stays a gap
  const holed = series([...Array.from({ length: 300 }, () => 1), ...Array.from({ length: 300 }, () => null), ...Array.from({ length: 300 }, () => 2)], 1000);
  expect(reduce(holed.points, 30).some((p) => p.value === null)).toBe(true);
});

test('a line breaks at an empty point and at a jump of more than one and a half steps; one point is a dot', () => {
  const box = { width: 100, height: 50 };
  const scale = { min: 0, max: 10, fromZero: true };
  expect(linePath(series([0, 10, 5]), scale, box)).toBe('M0 50L50 0L100 25');
  expect(linePath(series([0, null, 5, 5]), scale, box)).toBe('M0 50L0 50M66.67 25L100 25');
  const jumped = { ...series([1, 1]), points: [{ at: 0, value: 1 }, { at: 300_000, value: 1 }, { at: 1_200_000, value: 1 }], end: 1_200_000 };
  expect(linePath(jumped, scale, box)).toBe('M0 45L25 45M100 45L100 45');
  expect(linePath(series([4]), scale, box)).toBe('M0 30L0 30');
  // a value below the scale is drawn on its floor, above it on its top
  expect(linePath(series([-5, 20]), scale, box)).toBe('M0 50L100 0');
  expect(areaPath(series([0, 10, null, 5, 5]), scale, box)).toBe('M0 50L25 0L25 50L0 50ZM75 25L100 25L100 50L75 50Z');
  expect(linePath({ ...series([]), points: [] }, scale, box)).toBe('');
});

test('the times under a day: whole six hours and "nu", in the time zone given, also when the clock is set', () => {
  const t = createTranslate('nl');
  const now = Date.parse('2026-11-25T14:20:00Z');
  const day = timesFor('last24Hours', now - 24 * H, now, 'Europe/Amsterdam', t);
  expect(day.map((tick) => tick.label)).toEqual(['18:00', '00:00', '06:00', '12:00', 'nu']);
  expect(day.at(-1)!.at).toBe(now);
  // 29 March: the night has 23 hours, still every whole six hours
  const spring = Date.parse('2026-03-29T12:00:00Z');
  expect(timesFor('last24Hours', spring - 24 * H, spring, 'Europe/Amsterdam', t).map((tick) => tick.label)).toEqual(['18:00', '00:00', '06:00', '12:00', 'nu']);
  // a label too close to "nu" goes
  const close = Date.parse('2026-11-25T11:20:00Z');
  expect(timesFor('last24Hours', close - 24 * H, close, 'Europe/Amsterdam', t).map((tick) => tick.label)).toEqual(['18:00', '00:00', '06:00', 'nu']);
});

test('the times under an hour: every whole quarter and "nu"', () => {
  const t = createTranslate('nl');
  const now = Date.parse('2026-11-25T14:20:00Z');
  const hour = timesFor('lastHour', now - H, now, 'Europe/Amsterdam', t);
  expect(hour.map((tick) => tick.label)).toEqual(['14:30', '14:45', '15:00', '15:15', 'nu']);
  expect(hour.at(-1)!.at).toBe(now);
  // a quarter too close to "nu" goes
  const close = Date.parse('2026-11-25T14:17:00Z');
  expect(timesFor('lastHour', close - H, close, 'Europe/Amsterdam', t).map((tick) => tick.label)).toEqual(['14:30', '14:45', '15:00', 'nu']);
});

test('the times under a week, a month and a year', () => {
  const now = Date.parse('2026-11-25T14:20:00Z');
  const nl = createTranslate('nl');
  const en = createTranslate('en');
  expect(timesFor('last7Days', now - 7 * 24 * H, now, 'Europe/Amsterdam', nl).map((tick) => tick.label)).toEqual(['do', 'vr', 'za', 'zo', 'ma', 'di', 'wo', 'nu']);
  expect(timesFor('last7Days', now - 7 * 24 * H, now, 'Europe/Amsterdam', en).map((tick) => tick.label).at(0)).toBe('Thu');
  expect(timesFor('last31Days', now - 31 * 24 * H, now, 'Europe/Amsterdam', nl).map((tick) => tick.label)).toEqual(['26 okt', '2 nov', '9 nov', '16 nov', '23 nov', 'nu']);
  expect(timesFor('year', now - 365 * 24 * H, now, 'Europe/Amsterdam', nl).map((tick) => tick.label)).toEqual(['jan', 'apr', 'jul', 'okt', 'nu']);
});

test('reading: the nearest point, and nothing where there was no measurement', () => {
  const s = series([1, null, 3]);
  expect(readAt(s, 0)).toEqual({ at: 0, value: 1 });
  expect(readAt(s, 290_000)).toEqual({ at: 300_000, value: null });
  expect(readAt(s, 10_000_000)).toEqual({ at: 600_000, value: 3 });
  expect(readAt({ ...s, points: [] }, 0)).toBeNull();
});

test('the guides of a scale: round numbers inside it, at most four, by steps of 1, 2 or 5 times a power of ten', () => {
  expect(guides({ min: 18.7, max: 22.3, fromZero: false })).toEqual([19, 20, 21, 22]);
  expect(guides({ min: 0, max: 110, fromZero: true })).toEqual([0, 50, 100]);
  expect(guides({ min: 0, max: 100, fromZero: true })).toEqual([0, 50, 100]);
  expect(guides({ min: 990, max: 1030, fromZero: false })).toEqual([1000, 1020]);
  expect(guides({ min: 0.42, max: 0.58, fromZero: false })).toEqual([0.45, 0.5, 0.55]);
  expect(guides({ min: -3.2, max: 1.1, fromZero: false })).toEqual([-2, 0]);
  // nothing to show on a scale without height
  expect(guides({ min: 5, max: 5, fromZero: false })).toEqual([]);
});

test('a long series made thinner stays one line: kept points two pixels apart are no gap, an empty point still is', () => {
  const long = (n: number, step: number, gapAt: number | null = null) => series(Array.from({ length: n }, (_, i) => (gapAt !== null && i >= gapAt && i < gapAt + 12 ? null : Math.sin(i / 7) * 10 + (i % 3))), step);
  const scale = { min: -20, max: 20, fromZero: false };
  const box = { width: 1000, height: 100 };
  const pieces = (s: HistorySeries) => (linePath(s, scale, box).match(/M/g) ?? []).length;
  // an hour every five seconds on a tile, a year on a window
  expect(pieces(reduceSeries(long(721, 5_000), 300))).toBe(1);
  expect(pieces(reduceSeries(long(1460, 6 * H), 500))).toBe(1);
  // a minute without measurements is several pixels: still a gap
  expect(pieces(reduceSeries(long(721, 5_000, 360), 300))).toBe(2);
  // short enough: as it is
  const short = long(289, 300_000);
  expect(reduceSeries(short, 300)).toEqual(short);
});

test('fewer times where there is little room: now, and going back each a part of the width from the next, never more than asked', () => {
  const at = (labels: string[], xs: number[]) => labels.map((label, i) => ({ at: xs[i]!, label }));
  const names = (ticks: { label: string }[]) => ticks.map((tick) => tick.label);
  const fromNoon = at(['12:00', '18:00', '00:00', '06:00', 'nu'], [0, 25, 50, 75, 100]);
  expect(names(fewerTimes(fromNoon, 3, 0, 100))).toEqual(['12:00', '00:00', 'nu']);
  expect(fewerTimes(fromNoon, 5, 0, 100)).toEqual(fromNoon);
  expect(fewerTimes(fromNoon, 9, 0, 100)).toEqual(fromNoon);
  expect(names(fewerTimes(fromNoon, 2, 0, 100))).toEqual(['00:00', 'nu']);
  // later in the day 12:00 fell off the start: 18:00 would run into 00:00
  expect(names(fewerTimes(at(['18:00', '00:00', '06:00', 'nu'], [22, 47, 72, 100]), 3, 0, 100))).toEqual(['00:00', 'nu']);
  // a week, a day apart
  expect(names(fewerTimes(at(['di', 'wo', 'do', 'vr', 'za', 'zo', 'nu'], [14, 28, 43, 57, 71, 86, 100]), 3, 0, 100))).toEqual(['di', 'vr', 'nu']);
  expect(fewerTimes([], 3, 0, 100)).toEqual([]);
  expect(names(fewerTimes(fromNoon, 3, 100, 100))).toEqual(['nu']);
});
