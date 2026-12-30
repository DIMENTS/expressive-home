import { describe, expect, it } from 'vitest';
import { boxAround, fitOf, holds, inSight, liesOnSide, overlap, roomAt, sightOn, slideBy, toScreen, toUnits, within, zoomTo, type Fit, type Sight, type Size } from '../../src/plan/geometry';
import type { PlanOutline, PlanPoint, PlanRoom } from '../../src/plan/types';

const VAN: Size = { w: 1000, h: 400 };
const WHOLE: Sight = { zoom: 1, dx: 0, dy: 0 };
const APART = 48;
const upright = (): Fit => fitOf(VAN, { w: 800, h: 600 }, false);
const turned = (): Fit => fitOf(VAN, { w: 300, h: 640 }, true);

const cornersOf = ({ w, h }: Size): PlanPoint[] => [[0, 0], [w, 0], [0, h], [w, h]];
/** Zoomed in as far as it goes on a place on the screen. */
const closeOn = (fit: Fit, at: { x: number; y: number }): Sight => zoomTo(WHOLE, 4, at, fit);
const expectAt = (found: { x: number; y: number }, x: number, y: number): void => {
  expect(found.x).toBeCloseTo(x, 6);
  expect(found.y).toBeCloseTo(y, 6);
};

describe('how a floor fits', () => {
  it('is as large as its box lets it be, and the box around it is the drawing itself', () => {
    expect(upright()).toEqual({ unit: 0.8, turned: false, box: { w: 800, h: 320 }, floor: VAN });
    expect(fitOf(VAN, { w: 800, h: 200 }, false)).toEqual({ unit: 0.5, turned: false, box: { w: 500, h: 200 }, floor: VAN });
  });

  it('stands on its side with its left at the top', () => {
    const fit = turned();
    expect(fit).toEqual({ unit: 0.64, turned: true, box: { w: 256, h: 640 }, floor: VAN });
    expectAt(toScreen([0, 0], fit, WHOLE), 256, 0);
    expectAt(toScreen([1000, 0], fit, WHOLE), 256, 640);
    expectAt(toScreen([0, 400], fit, WHOLE), 0, 0);
    expectAt(toScreen([1000, 400], fit, WHOLE), 0, 640);
  });

  it('is laid on its side only when it is twice as wide as high, on an upright phone, unless the plan says never', () => {
    expect(liesOnSide({ w: 1000, h: 500 }, true, true, 'auto')).toBe(true);
    expect(liesOnSide({ w: 199, h: 100 }, true, true, 'auto')).toBe(false);
    expect(liesOnSide({ w: 400, h: 1000 }, true, true, 'auto')).toBe(false);
    expect(liesOnSide(VAN, true, false, 'auto')).toBe(false);
    expect(liesOnSide(VAN, false, true, 'auto')).toBe(false);
    expect(liesOnSide(VAN, true, true, 'never')).toBe(false);
  });
});

describe('from units to the screen and back', () => {
  it.each([['upright', upright], ['turned a quarter', turned]] as const)('gives the same corner again, %s, whole and zoomed in', (_how, make) => {
    const fit = make();
    for (const corner of cornersOf(VAN)) {
      const at = toScreen(corner, fit, WHOLE);
      expect(toUnits(at, fit, WHOLE)).toEqual(corner);
      const close = closeOn(fit, at);
      expect(close.zoom).toBe(4);
      expect(inSight(corner, fit, close)).toBe(true);
      expect(toUnits(toScreen(corner, fit, close), fit, close)).toEqual(corner);
    }
  });

  it('gives whole units, and never one outside the floor', () => {
    const fit = upright();
    expect(toUnits({ x: 100.3, y: 50.9 }, fit, WHOLE)).toEqual([125, 64]);
    expect(toUnits({ x: -30, y: 9000 }, fit, WHOLE)).toEqual([0, 400]);
  });
});

describe('zooming', () => {
  it.each([['upright', upright], ['turned a quarter', turned]] as const)('leaves what is under the finger in its place, %s', (_how, make) => {
    const fit = make();
    const finger = { x: 140, y: 200 };
    const under = toUnits(finger, fit, WHOLE);
    const was = toScreen(under, fit, WHOLE);
    let sight = WHOLE;
    for (const zoom of [1.5, 2, 3, 4, 2.2]) {
      sight = zoomTo(sight, zoom, was, fit);
      expect(sight.zoom).toBe(zoom);
      expectAt(toScreen(under, fit, sight), was.x, was.y);
    }
  });

  it('never goes below whole or above four times, and is back in its place when whole', () => {
    const fit = upright();
    const close = zoomTo(WHOLE, 9, { x: 700, y: 300 }, fit);
    expect(close.zoom).toBe(4);
    expect(zoomTo(close, 0.2, { x: 10, y: 10 }, fit)).toEqual(WHOLE);
    expect(zoomTo(close, 1, { x: 400, y: 10 }, fit)).toEqual(WHOLE);
    expect(zoomTo(close, NaN, { x: 400, y: 10 }, fit)).toEqual(close);
  });

  it('never shows anything beside the drawing', () => {
    const fit = upright();
    const right = zoomTo(WHOLE, 4, { x: 800, y: 320 }, fit);
    expect(right).toEqual({ zoom: 4, dx: -2400, dy: -960 });
    // zooming out at the left would leave the right side empty
    const less = zoomTo(right, 2, { x: 0, y: 0 }, fit);
    expect(less).toEqual({ zoom: 2, dx: -800, dy: -320 });
  });
});

describe('sliding', () => {
  it('goes along with the finger and stops at the edge', () => {
    const fit = upright();
    const close = zoomTo(WHOLE, 2, { x: 400, y: 160 }, fit);
    expect(close).toEqual({ zoom: 2, dx: -400, dy: -160 });
    expect(slideBy(close, 30, -20, fit)).toEqual({ zoom: 2, dx: -370, dy: -180 });
    expect(slideBy(close, 5000, 5000, fit)).toEqual({ zoom: 2, dx: 0, dy: 0 });
    expect(slideBy(close, -5000, -5000, fit)).toEqual({ zoom: 2, dx: -800, dy: -320 });
  });

  it('does nothing while the floor is whole', () => {
    expect(slideBy(WHOLE, 40, -40, upright())).toEqual(WHOLE);
  });
});

describe('a sight on a few points', () => {
  const between = (a: PlanPoint, b: PlanPoint, fit: Fit, sight: Sight): number => {
    const [from, to] = [toScreen(a, fit, sight), toScreen(b, fit, sight)];
    return Math.max(Math.abs(from.x - to.x), Math.abs(from.y - to.y));
  };

  it.each([['upright', upright], ['turned a quarter', turned]] as const)('sets them far enough apart to touch each, and shows them, %s', (_how, make) => {
    const fit = make();
    const points: PlanPoint[] = [[500, 200], [540, 200], [500, 236]];
    const sight = sightOn(points, APART, fit);
    expect(sight.zoom).toBeGreaterThan(1);
    expect(sight.zoom).toBeLessThan(4);
    for (const [i, a] of points.entries()) {
      expect(inSight(a, fit, sight)).toBe(true);
      for (const b of points.slice(i + 1)) expect(between(a, b, fit, sight)).toBeGreaterThanOrEqual(APART);
    }
    expect(toScreen([520, 218], fit, sight).x).toBeCloseTo(fit.box.w / 2, 0);
    expect(toScreen([520, 218], fit, sight).y).toBeCloseTo(fit.box.h / 2, 0);
  });

  it('zooms in four times when that is still not enough', () => {
    const fit = upright();
    expect(sightOn([[500, 200], [504, 200]], APART, fit).zoom).toBe(4);
    expect(sightOn([[500, 200], [500, 200]], APART, fit).zoom).toBe(4);
  });

  it('stays on the floor for points in a corner', () => {
    expect(sightOn([[0, 0], [30, 0]], APART, upright())).toMatchObject({ dx: 0, dy: 0 });
  });

  it('is the whole floor without points that stand close', () => {
    expect(sightOn([], APART, upright())).toEqual(WHOLE);
    expect(sightOn([[900, 10]], APART, upright())).toEqual(WHOLE);
    expect(sightOn([[100, 10], [900, 10]], APART, upright())).toEqual(WHOLE);
  });
});

describe('what is in sight', () => {
  it('is everything while the floor is whole, and only what is in the box when it is zoomed in', () => {
    const fit = turned();
    for (const corner of cornersOf(VAN)) expect(inSight(corner, fit, WHOLE)).toBe(true);
    const close = closeOn(fit, toScreen([0, 0], fit, WHOLE));
    expect(cornersOf(VAN).map((corner) => inSight(corner, fit, close))).toEqual([true, false, false, false]);
  });
});

describe('without anything to measure', () => {
  const numbersIn = (value: unknown): number[] => (typeof value === 'number' ? [value] : Object.values(value as object).flatMap((one: unknown) => (typeof one === 'boolean' ? [] : numbersIn(one))));

  it.each([
    ['a box of no width', VAN, { w: 0, h: 600 }], ['a box of nothing', VAN, { w: 0, h: 0 }],
    ['a floor of nothing', { w: 0, h: 0 }, { w: 800, h: 600 }], ['a floor of no height', { w: 1000, h: 0 }, { w: 800, h: 600 }],
  ] as const)('gives numbers for %s', (_what, floor, box) => {
    for (const quarter of [false, true]) {
      const fit = fitOf(floor, box, quarter);
      const sight = zoomTo(WHOLE, 2, { x: 0, y: 0 }, fit);
      const found = [fit, sight, slideBy(sight, 3, 3, fit), toScreen([10, 10], fit, sight), toUnits({ x: 3, y: 3 }, fit, sight), sightOn([[1, 1], [5, 5]], APART, fit)];
      for (const number of numbersIn(found)) expect(Number.isFinite(number)).toBe(true);
    }
    expect(liesOnSide({ w: 0, h: 0 }, true, true, 'auto')).toBe(false);
  });
});

describe('two rectangles', () => {
  const box = (x: number, y: number, w = 10, h = 10) => ({ x, y, w, h });

  it('touch when a part of them is the same, or less than the gap is between them', () => {
    expect(overlap(box(0, 0), box(9, 9))).toBe(true);
    expect(overlap(box(0, 0), box(10, 0))).toBe(false);
    expect(overlap(box(0, 0), box(0, -10))).toBe(false);
    expect(overlap(box(0, 0, 100, 100), box(40, 40))).toBe(true);
    expect(overlap(box(0, 0), box(13, 0), 4)).toBe(true);
    expect(overlap(box(0, 0), box(14, 0), 4)).toBe(false);
    // 0.1 + 0.2 is a little more than 0.3
    expect(overlap(box(0, 0, 0.1 + 0.2), box(0.3, 0))).toBe(false);
  });

  it('are one within the other up to the edge', () => {
    expect(holds(box(0, 0, 100, 50), box(90, 40))).toBe(true);
    expect(holds(box(0, 0, 100, 50), box(91, 40))).toBe(false);
    expect(holds(box(0, 0, 100, 50), box(-1, 0))).toBe(false);
  });
});

describe('a shape on a floor', () => {
  const box: PlanOutline = { x: 100, y: 50, w: 200, h: 100, round: 20 };
  /** An L: the part at the top right is not in it. */
  const corner: PlanOutline = { points: [[0, 0], [100, 0], [100, 200], [300, 200], [300, 300], [0, 300]] };

  it('has a rectangle around it', () => {
    expect([boxAround(box), boxAround(corner), boxAround({ points: [[40, 90], [10, 20], [70, 30]] })]).toEqual([{ x: 100, y: 50, w: 200, h: 100 }, { x: 0, y: 0, w: 300, h: 300 }, { x: 10, y: 20, w: 60, h: 70 }]);
  });

  it('holds what lies in it, and not what lies in its rectangle only', () => {
    const inBox = (x: number, y: number): boolean => within(box, [x, y]);
    expect([inBox(100, 50), inBox(300, 150), inBox(200, 100), inBox(99, 100), inBox(200, 151)]).toEqual([true, true, true, false, false]);
    const inCorner = (x: number, y: number): boolean => within(corner, [x, y]);
    // also at the height of a corner
    expect([inCorner(50, 100), inCorner(200, 250), inCorner(50, 200), inCorner(200, 100), inCorner(200, 199), inCorner(400, 250), inCorner(-1, 200)]).toEqual([true, true, true, false, false, false, false]);
  });

  it('is a room, and the one that is drawn last is on top', () => {
    const room = (id: string, shape: PlanOutline): PlanRoom => ({ id, name: id, shape });
    const rooms = [room('house', { x: 0, y: 0, w: 500, h: 400 }), room('hall', box)];
    expect([roomAt(rooms, [150, 100])?.id, roomAt(rooms, [10, 10])?.id, roomAt(rooms, [600, 10])]).toEqual(['hall', 'house', null]);
  });
});
