import { describe, expect, it } from 'vitest';
import { newPen, penAt, penBack, penEnter, penMove, surfaceOf, type Pen, type PenBounds, type PenStep } from '../../src/plan/pen';
import type { PlanPoint } from '../../src/plan/types';

const FLOOR: PenBounds = { w: 1000, h: 400, corners: 64, near: 24 };
/** Nothing in it can be changed. */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }
  return value;
}
const taps = (points: readonly PlanPoint[], pen: Pen = newPen([500, 200])): PenStep => points.reduce<PenStep>((step, at) => penAt(frozen(step.pen), frozen(at), FLOOR), { pen });
const drawn = (...points: PlanPoint[]): Pen => taps(points).pen;
const TRIANGLE: PlanPoint[] = [[100, 100], [300, 100], [200, 250]];

describe('drawing with taps', () => {
  it('closes at the first corner', () => {
    const { pen, done, no } = taps([...TRIANGLE, [110, 92]]);
    expect({ done, no }).toEqual({ done: TRIANGLE, no: undefined });
    // the pen is as it was, for when the shape cannot be kept
    expect(pen).toEqual({ points: TRIANGLE, cross: [200, 250], moved: false });
    // `near` is a distance, so a corner can be put down right beside that
    expect(taps([...TRIANGLE, [100, 124]]).done).toEqual(TRIANGLE);
    expect(taps([...TRIANGLE, [100, 125]]).pen.points).toEqual([...TRIANGLE, [100, 125]]);
    expect(taps([...TRIANGLE, [120, 120]]).pen.points).toEqual([...TRIANGLE, [120, 120]]);
  });

  it('has nothing to close with two corners, or with all of them on one line', () => {
    for (const points of [[[100, 100], [300, 100]], [[100, 100], [300, 200], [500, 300]], [[100, 100], [100, 300], [100, 200]]] as PlanPoint[][]) {
      const pen = drawn(...points);
      expect(penAt(pen, [100, 100], FLOOR)).toEqual({ pen, no: 'small' });
      expect(penEnter(pen, FLOOR)).toEqual({ pen, no: 'small' });
    }
  });

  it('may cross itself', () => {
    const bow: PlanPoint[] = [[100, 100], [300, 300], [300, 100], [100, 300]];
    expect(taps([...bow, [100, 100]]).done).toEqual(bow);
  });

  it('takes no more corners than there can be, and can still be closed then', () => {
    const many = Array.from({ length: 64 }, (_, i): PlanPoint => [100 + 14 * i, i % 2 === 0 ? 100 : 300]);
    const pen = drawn(...many);
    expect(pen.points).toHaveLength(64);
    const next = penAt(pen, [900, 50], FLOOR);
    expect(next).toEqual({ pen, no: 'corners' });
    expect(next.pen).toBe(pen);
    const moved = penMove(pen, 0, 40, FLOOR);
    expect(penEnter(moved, FLOOR)).toEqual({ pen: moved, no: 'corners' });
    expect(penAt(pen, many[0]!, FLOOR).done).toEqual(many);
  });

  it('puts one corner down for a tap that comes twice', () => {
    expect(drawn([100, 100], [100, 100]).points).toEqual([[100, 100]]);
    expect(drawn([100, 100], [103, 98]).points).toEqual([[100, 100]]);
    expect(drawn([100, 100], [300, 100], [300, 100]).points).toEqual([[100, 100], [300, 100]]);
    // and the cross is back on it
    expect(penAt(penMove(drawn([100, 100], [300, 100]), 50, 0, FLOOR), [300, 100], FLOOR).pen).toEqual({ points: [[100, 100], [300, 100]], cross: [300, 100], moved: false });
  });

  it('stays on the floor, in whole units', () => {
    expect(drawn([-20, 12.4], [1200, 90.5], [500, 460]).points).toEqual([[0, 12], [1000, 91], [500, 400]]);
    expect(newPen([499.6, -0.2])).toEqual({ points: [], cross: [500, 0], moved: false });
  });
});

describe('drawing with the keys', () => {
  it('moves a cross, no further than the edge', () => {
    const pen = frozen(newPen([500, 200]));
    expect(penMove(pen, 10, -1, FLOOR)).toEqual({ points: [], cross: [510, 199], moved: false });
    expect(penMove(pen, 900, 900, FLOOR).cross).toEqual([1000, 400]);
    expect(penMove(pen, -900, -900, FLOOR).cross).toEqual([0, 0]);
    expect(pen.cross).toEqual([500, 200]);
  });

  it('puts a corner where the cross was moved to, and closes where it was not', () => {
    let pen = penEnter(newPen([500, 200]), FLOOR).pen;
    expect(pen).toEqual({ points: [[500, 200]], cross: [500, 200], moved: false });
    pen = penMove(pen, 100, 0, FLOOR);
    expect(pen.moved).toBe(true);
    pen = penEnter(pen, FLOOR).pen;
    pen = penEnter(penMove(pen, 0, 80, FLOOR), FLOOR).pen;
    expect(penEnter(frozen(pen), FLOOR)).toEqual({ pen, done: [[500, 200], [600, 200], [600, 280]] });
    // there and back is not moved
    expect(penEnter(penMove(penMove(pen, 10, 0, FLOOR), -10, 0, FLOOR), FLOOR).done).toHaveLength(3);
  });

  it('closes on the first corner, and close to it still puts one down', () => {
    const pen = drawn(...TRIANGLE);
    expect(penEnter(penMove(pen, -100, -150, FLOOR), FLOOR).done).toEqual(TRIANGLE);
    expect(penEnter(penMove(pen, -99, -150, FLOOR), FLOOR).pen.points).toEqual([...TRIANGLE, [101, 100]]);
  });

  it('takes the last corner away and stands where that was', () => {
    const pen = frozen(drawn(...TRIANGLE));
    const back = penBack(pen);
    expect(back).toEqual({ points: TRIANGLE.slice(0, 2), cross: [200, 250], moved: true });
    // so that the next key puts it back
    expect(penEnter(back, FLOOR).pen).toEqual(pen);
    const none = penBack(penBack(back));
    expect(none).toEqual({ points: [], cross: [100, 100], moved: false });
    expect(penBack(none)).toBe(none);
    expect(penEnter(none, FLOOR).pen.points).toEqual([[100, 100]]);
  });
});

it('gives a shape of its own, that can be changed without changing the pen', () => {
  const pen = drawn(...TRIANGLE);
  const { done } = penAt(pen, [100, 100], FLOOR);
  done![0]![0] = 7;
  expect(pen.points[0]).toEqual([100, 100]);
});

it('knows how much floor a shape takes, whichever way round it goes', () => {
  expect([surfaceOf(TRIANGLE), surfaceOf([...TRIANGLE].reverse()), surfaceOf([[0, 0], [100, 0], [100, 50], [0, 50]])]).toEqual([15_000, 15_000, 5000]);
  expect([surfaceOf([]), surfaceOf([[1, 1], [5, 5]]), surfaceOf([[0, 0], [10, 10], [20, 20]])]).toEqual([0, 0, 0]);
});
