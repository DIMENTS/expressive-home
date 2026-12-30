import type { Rect, Size } from './geometry';
import { PLAN_GRID } from './types';

// Where something jumps to while it is moved over a floor, in units: a line of another, or else the grid.

/** A line of another that it jumped to. `at`: on that axis, so `x` is an upright line. */
export interface Guide { axis: 'x' | 'y'; at: number; id: string }
/** `how` is where it now stands beside the other one. */
export interface Snapped { x: number; y: number; guides: Guide[]; beside: { id: string; how: 'under' | 'above' | 'left' | 'right' | 'middle' } | null }
type How = NonNullable<Snapped['beside']>['how'];
type Other = Rect & { id: string };

const SIZE = { x: 'w', y: 'h' } as const;
const [START, MIDDLE, END] = [0, 0.5, 1];
/** Which line of what moves goes to which line of the other: the middle to the middle, and either edge to either edge. */
const PAIRS = [[MIDDLE, MIDDLE], [START, START], [START, END], [END, START], [END, END]] as const;

/** A line of `other`, `share` of the way along it, that puts what moves on `to`. */
interface Jump { axis: 'x' | 'y'; to: number; at: number; share: number; other: Other }

/** What is free between two on one axis; 0 when they are beside each other there. */
const freeOn = (axis: 'x' | 'y', a: Rect, b: Rect): number => Math.max(0, b[axis] - a[axis] - a[SIZE[axis]], a[axis] - b[axis] - b[SIZE[axis]]);

/** The nearest line within `near`; of two as near, that of the one that stands closest. */
function jumpOf(axis: 'x' | 'y', moving: Rect, others: readonly Other[], floor: Size, near: number): Jump | null {
  const size = moving[SIZE[axis]];
  let best: { jump: Jump; off: number; free: number } | null = null;
  for (const other of others) {
    const free = freeOn(axis === 'x' ? 'y' : 'x', moving, other);
    for (const [mine, share] of PAIRS) {
      const at = other[axis] + share * other[SIZE[axis]];
      const to = at - mine * size;
      const off = Math.abs(to - moving[axis]);
      if (off > near || to < 0 || to + size > floor[SIZE[axis]]) continue;
      if (!best || off < best.off || (off === best.off && free < best.free)) best = { jump: { axis, to, at, share, other }, off, free };
    }
  }
  return best?.jump ?? null;
}

/** On the grid with whichever of its edges is nearer to it. */
function onGrid(at: number, size: number): number {
  const [start, end] = [at, at + size].map((edge) => Math.round(edge / PLAN_GRID) * PLAN_GRID - edge) as [number, number];
  return at + (Math.abs(end) < Math.abs(start) ? end : start);
}

/** Where `now` stands beside the one whose line it jumped to. */
function sideOf({ axis, share, other }: Jump, now: Rect): How {
  const cross = axis === 'x' ? 'y' : 'x';
  const [before, after, first, last]: How[] = axis === 'x' ? ['above', 'under', 'left', 'right'] : ['left', 'right', 'above', 'under'];
  const middle = now[cross] + now[SIZE[cross]] / 2;
  if (middle < other[cross]) return before!;
  if (middle > other[cross] + other[SIZE[cross]]) return after!;
  return share === MIDDLE ? 'middle' : share === START ? first! : last!;
}

/**
 * Where it stands after a move: in whole units, never over the edge of the floor, and as large as it was. A point has no width
 * and no height. `near`: how close, in units, a line of another has to be; the grid is never too far. `on`: false leaves it
 * where it is.
 */
export function snapTo(moving: Rect, others: readonly Other[], floor: Size, how: { on: boolean; near: number }): Snapped {
  const jumps = how.on ? (['x', 'y'] as const).flatMap((axis) => jumpOf(axis, moving, others, floor, how.near) ?? []) : [];
  const place = (axis: 'x' | 'y'): number => {
    const size = moving[SIZE[axis]];
    const at = jumps.find((jump) => jump.axis === axis)?.to ?? (how.on ? onGrid(moving[axis], size) : moving[axis]);
    return Math.round(Math.max(0, Math.min(floor[SIZE[axis]] - size, at)));
  };
  const now = { ...moving, x: place('x'), y: place('y') };
  const away = ({ other }: Jump): number => Math.hypot(freeOn('x', now, other), freeOn('y', now, other));
  const [closest] = [...jumps].sort((a, b) => away(a) - away(b));
  return { x: now.x, y: now.y, guides: jumps.map(({ axis, at, other }) => ({ axis, at, id: other.id })), beside: closest ? { id: closest.other.id, how: sideOf(closest, now) } : null };
}
