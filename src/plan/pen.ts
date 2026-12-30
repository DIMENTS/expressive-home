import type { PlanPoint } from './types';

// A shape while its corners are being put down one by one, with a finger, a mouse or the arrow keys. Nothing is changed in
// place: every step gives the pen as it is after it.

/** `w`, `h`: the floor. `corners`: the most a shape can have. `near`: how close to the first corner a tap closes it, in units. */
export interface PenBounds { w: number; h: number; corners: number; near: number }
/** `cross`: where the next corner comes. `moved`: it no longer stands on the last corner. */
export interface Pen { readonly points: readonly PlanPoint[]; readonly cross: PlanPoint; readonly moved: boolean }
/**
 * `done`: the corners of a shape that is closed, the first one only once. `no`: why nothing came of it, and then the pen is as
 * it was: it has all the corners it can have, or it cannot be closed for there is nothing within it yet.
 */
export interface PenStep { pen: Pen; done?: PlanPoint[]; no?: 'corners' | 'small' }

const same = ([x1, y1]: PlanPoint, [x2, y2]: PlanPoint): boolean => x1 === x2 && y1 === y2;
/** Whole units, and never -0. */
const whole = (value: number): number => Math.round(value) || 0;
const onFloor = ([x, y]: PlanPoint, { w, h }: PenBounds): PlanPoint => [whole(Math.min(w, Math.max(0, x))), whole(Math.min(h, Math.max(0, y)))];

const penOf = (points: readonly PlanPoint[], cross: PlanPoint): Pen => ({ points, cross, moved: points.length > 0 && !same(points.at(-1)!, cross) });

/** Whether all corners are on one line. What a shape that crosses itself has within it can add up to nothing, so that does not tell. */
export function flat(points: readonly PlanPoint[]): boolean {
  const [first, ...rest] = points;
  const second = rest.find((point) => !same(point, first!));
  if (!second) return true;
  const [[x, y], [across, down]] = [first!, second];
  return rest.every(([px, py]) => (across - x) * (py - y) === (down - y) * (px - x));
}

const closed = (pen: Pen): PenStep => (flat(pen.points) ? { pen, no: 'small' } : { pen, done: pen.points.map(([x, y]): PlanPoint => [x, y]) });

function putCorner(pen: Pen, at: PlanPoint, { corners }: PenBounds): PenStep {
  return pen.points.length >= corners ? { pen, no: 'corners' } : { pen: penOf([...pen.points, at], at) };
}

/** A pen with no corners yet, with its cross there. */
export const newPen = ([x, y]: PlanPoint): Pen => penOf([], [whole(x), whole(y)]);

/** A tap: a corner, or the end of the shape when it is at the first one. A tap that comes twice puts down one. */
export function penAt(pen: Pen, tapped: PlanPoint, bounds: PenBounds): PenStep {
  const at = onFloor(tapped, bounds);
  const [first] = pen.points;
  if (!first) return putCorner(pen, at, bounds);
  if (same(pen.points.at(-1)!, at)) return { pen: penOf(pen.points, at) };
  if (Math.hypot(at[0] - first[0], at[1] - first[1]) > bounds.near) return putCorner(pen, at, bounds);
  // a second tap that lands just beside the only corner is not the end of anything
  return pen.points.length === 1 ? { pen } : closed(pen);
}

/** Moves the cross, no further than the edge of the floor. */
export const penMove = ({ points, cross: [x, y] }: Pen, dx: number, dy: number, bounds: PenBounds): Pen => penOf(points, onFloor([x + dx, y + dy], bounds));

/** Enter: a corner where the cross was moved to. Where it still stands on the last corner, or is back on the first, it closes the shape. */
export function penEnter(pen: Pen, bounds: PenBounds): PenStep {
  const [first] = pen.points;
  const closes = first !== undefined && (!pen.moved || same(first, pen.cross));
  return closes ? closed(pen) : putCorner(pen, onFloor(pen.cross, bounds), bounds);
}

/** Takes the last corner away, and puts the cross there. */
export const penBack = (pen: Pen): Pen => (pen.points.length > 0 ? penOf(pen.points.slice(0, -1), pen.points.at(-1)!) : pen);

/** How much floor a shape takes, in units by units. Of one that crosses itself, what is on either side counts against the other. */
export function surfaceOf(points: readonly PlanPoint[]): number {
  const twice = points.reduce((sum, [x1, y1], i) => {
    const [x2, y2] = points[(i + 1) % points.length]!;
    return sum + x1 * y2 - x2 * y1;
  }, 0);
  return Math.abs(twice) / 2;
}
