import { describe, expect, test } from 'vitest';
import { arcPath, fractionAt, knobAt, onRing } from '../../../src/ui/model/dial-math';
import { fractionOf, stepOf, valueAt } from '../../../src/ui/model/slider-math';

/** Every size a dial comes in, with its line: what is worked out here holds for each of them. */
const SIZES = [56, 72, 84, 132];
const TRACK = 8;

/** A point at an angle from straight up, clockwise, in degrees, at a distance from the middle. */
const at = (size: number, degrees: number, distance: number): [x: number, y: number] => {
  const angle = (degrees * Math.PI) / 180;
  return [size / 2 + distance * Math.sin(angle), size / 2 - distance * Math.cos(angle)];
};
/** The middle of the line. */
const line = (size: number): number => (size - TRACK) / 2;

describe.each(SIZES)('a dial of %i', (size) => {
  const from = (degrees: number, before = 0.5, distance = line(size)): number => fractionAt(...at(size, degrees, distance), size, before);

  test('is empty at the lower left, half at the top and full at the lower right, with a quarter of a turn open below', () => {
    expect(from(-135)).toBeCloseTo(0, 9);
    expect(from(0)).toBeCloseTo(0.5, 9);
    expect(from(135)).toBeCloseTo(1, 9);
    expect(from(-90)).toBeCloseTo(45 / 270, 9);
    expect(from(90)).toBeCloseTo(225 / 270, 9);
  });
  test('looks only at the direction of a finger, however near or far it is', () => {
    for (const distance of [2, size / 4, size, size * 5]) expect(from(45, 0.5, distance)).toBeCloseTo(180 / 270, 9);
  });
  test('stays full, or empty, while the finger is in the opening', () => {
    for (let degrees = 136; degrees < 225; degrees += 1) {
      expect(from(degrees, 0.98)).toBe(1);
      expect(from(degrees, 1)).toBe(1);
      expect(from(degrees, 0.03)).toBe(0);
      expect(from(degrees, 0)).toBe(0);
    }
  });
  test('stays full, or empty, when the finger jumps right over the opening', () => {
    for (const degrees of [-135, -120, -90, -60]) { expect(from(degrees, 0.98)).toBe(1); expect(from(degrees, 1)).toBe(1); }
    for (const degrees of [135, 120, 90, 60]) { expect(from(degrees, 0.03)).toBe(0); expect(from(degrees, 0)).toBe(0); }
  });
  test('follows a finger that goes all the way round, and back again, without a jump', () => {
    let before = 0;
    let largest = 0;
    const go = (degrees: number): void => { const next = from(degrees, before); largest = Math.max(largest, Math.abs(next - before)); before = next; };
    for (let degrees = -180; degrees <= 180; degrees += 3) go(degrees);
    expect(before).toBe(1);
    for (let degrees = 180; degrees >= -180; degrees -= 3) go(degrees);
    expect(before).toBe(0);
    expect(largest).toBeLessThan(0.02);
  });
  test('without a place it came from, as with a tap, the nearest end of the opening counts', () => {
    expect(from(170)).toBe(1);
    expect(from(-170)).toBe(0);
    expect(from(130)).toBeCloseTo(265 / 270, 9);
    expect(from(-130)).toBeCloseTo(5 / 270, 9);
  });
  test('stays where it was when the finger is exactly in the middle, and never gives something that is no number', () => {
    expect(fractionAt(size / 2, size / 2, size, 0.3)).toBe(0.3);
    expect(fractionAt(size / 2, size / 2, size, Number.NaN)).toBe(0.5);
    expect(from(0, Number.NaN)).toBeCloseTo(0.5, 9);
  });

  test('its ring is the line with 24 points to either side, but never further in than halfway to the middle', () => {
    const inward = Math.max(line(size) - 24, size / 4);
    for (const degrees of [-135, -90, -30, 0, 45, 100, 135]) {
      expect(onRing(...at(size, degrees, line(size)), size, TRACK)).toBe(true);
      expect(onRing(...at(size, degrees, line(size) + 23.9), size, TRACK)).toBe(true);
      expect(onRing(...at(size, degrees, line(size) + 24.1), size, TRACK)).toBe(false);
      expect(onRing(...at(size, degrees, inward + 0.1), size, TRACK)).toBe(true);
      expect(onRing(...at(size, degrees, inward - 0.1), size, TRACK)).toBe(false);
    }
    expect(onRing(size / 2, size / 2, size, TRACK)).toBe(false);
  });
  test('in the opening there is a ring only as near to one of its ends', () => {
    for (let degrees = 135; degrees <= 225; degrees += 1) {
      const point = at(size, degrees, line(size));
      const away = Math.min(...[135, 225].map((end) => { const [x, y] = at(size, end, line(size)); return Math.hypot(point[0] - x, point[1] - y); }));
      expect(onRing(...point, size, TRACK)).toBe(away <= 24);
    }
  });

  test('its knob is on the middle of the line, at the place that gives its fraction', () => {
    for (const fraction of [0, 0.03, 0.25, 0.5, 2 / 3, 0.98, 1]) {
      const { x, y } = knobAt(fraction, size, TRACK);
      expect(Math.hypot(x - size / 2, y - size / 2)).toBeCloseTo(line(size), 9);
      expect(fractionAt(x, y, size, fraction)).toBeCloseTo(fraction, 9);
      expect(onRing(x, y, size, TRACK)).toBe(true);
    }
    expect(knobAt(0.5, size, TRACK).x).toBeCloseTo(size / 2, 9);
    expect(knobAt(0.5, size, TRACK).y).toBeCloseTo(TRACK / 2, 9);
    expect(knobAt(-1, size, TRACK)).toEqual(knobAt(0, size, TRACK));
    expect(knobAt(7, size, TRACK)).toEqual(knobAt(1, size, TRACK));
  });

  test('its arc runs clockwise along the middle of the line from one knob to the other', () => {
    for (const [begin, end, long] of [[0, 1, 1], [0, 0.5, 0], [0, 0.6, 0], [0, 0.7, 1], [0.25, 0.75, 0], [0.98, 1, 0]] as const) {
      const [, x1, y1, rx, ry, large, x2, y2] = /^M(\S+) (\S+)A(\S+) (\S+) 0 ([01]) 1 (\S+) (\S+)$/.exec(arcPath(begin, end, size, TRACK))!.map(Number);
      expect([rx, ry, large]).toEqual([line(size), line(size), long]);
      const [one, two] = [knobAt(begin, size, TRACK), knobAt(end, size, TRACK)];
      for (const [own, meant] of [[x1!, one.x], [y1!, one.y], [x2!, two.x], [y2!, two.y]] as const) expect(own).toBeCloseTo(meant, 2);
    }
  });
  test('half a circle, nothing and all of it are arcs like any other, and what is no number is nothing', () => {
    expect(arcPath(0, 2 / 3, size, TRACK)).toMatch(/^M[\d.]+ [\d.]+A/);
    expect(arcPath(0, 1, size, TRACK)).toMatch(/^M[\d.]+ [\d.]+A/);
    for (const fraction of [0, 0.4, 1]) expect(arcPath(fraction, fraction, size, TRACK)).toBe('');
    expect(arcPath(0, Number.NaN, size, TRACK)).toBe('');
    expect(arcPath(-3, 9, size, TRACK)).toBe(arcPath(0, 1, size, TRACK));
    expect(knobAt(Number.NaN, size, TRACK)).toEqual(knobAt(0, size, TRACK));
  });

  test('its steps, its range and its rounding are those of a slider: every value of a device comes back as it was', () => {
    for (const range of [{ min: 0, max: 1, step: 0.01 }, { min: 0, max: 100, step: null }, { min: 5, max: 35, step: 0.5 }, { min: 2000, max: 6500, step: 100 }]) {
      const steps = Math.round((range.max - range.min) / stepOf(range));
      for (let i = 0; i <= steps; i += 1) {
        const value = valueAt(i / steps, range);
        const { x, y } = knobAt(fractionOf(value, range), size, TRACK);
        expect(valueAt(fractionAt(x, y, size, fractionOf(value, range)), range)).toBe(value);
      }
    }
  });
});
