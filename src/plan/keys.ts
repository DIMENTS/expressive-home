// Going from point to point with the keys. The points are as they are seen, so after a quarter turn an arrow still goes the
// way it says.

/** As it is seen, in pixels. */
export interface KeyPoint { id: string; x: number; y: number }
type Arrow = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

const WAYS: Record<Arrow, readonly [x: number, y: number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const ARROWS = Object.keys(WAYS) as Arrow[];
/** How much more a pixel aside counts than one straight on. */
const ASIDE = 2;

/** Top to bottom, then left to right; what is less than half a touch apart in height is one line. */
function inOrder(points: readonly KeyPoint[], line: number): KeyPoint[] {
  const byId = (a: KeyPoint, b: KeyPoint): number => (a.id < b.id ? -1 : 1);
  const lines: KeyPoint[][] = [];
  for (const point of [...points].sort((a, b) => a.y - b.y || a.x - b.x || byId(a, b))) {
    const last = lines.at(-1);
    if (last && point.y - last[0]!.y < line) last.push(point);
    else lines.push([point]);
  }
  return lines.flatMap((one) => one.sort((a, b) => a.x - b.x || a.y - b.y || byId(a, b)));
}

export const readingOrder = (points: readonly KeyPoint[], line: number): string[] => inOrder(points, line).map(({ id }) => id);

/** How far a point is with this arrow; null when it lies another way: it belongs to the way in which it is furthest off. */
function farOf(from: KeyPoint, to: KeyPoint, arrow: Arrow): number | null {
  const [x, y] = WAYS[arrow];
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const [along, aside] = [dx * x + dy * y, Math.abs(dx * y) + Math.abs(dy * x)];
  return along <= 0 || aside > along ? null : along + ASIDE * aside;
}

type Steps = Map<KeyPoint, Partial<Record<Arrow, KeyPoint>>>;

/** The nearest point with every arrow. Of points in one place, one after the other is passed. */
function nearest(ordered: readonly KeyPoint[]): Steps {
  const backwards = [...ordered].reverse();
  const stepsOf = (from: KeyPoint, arrow: Arrow): KeyPoint | undefined => {
    const row = arrow === 'ArrowRight' || arrow === 'ArrowDown' ? ordered : backwards;
    const same = row.slice(row.indexOf(from) + 1).find(({ x, y }) => x === from.x && y === from.y);
    if (same) return same;
    let found: { to: KeyPoint; far: number } | undefined;
    for (const to of row) {
      const far = farOf(from, to, arrow);
      if (far !== null && (!found || far < found.far)) found = { to, far };
    }
    return found?.to;
  };
  return new Map(ordered.map((from) => [from, Object.fromEntries(ARROWS.flatMap((arrow) => {
    const to = stepsOf(from, arrow);
    return to ? [[arrow, to]] : [];
  }))]));
}

/** What can be come to from the first and the last point, where Home and End go. */
function reached(steps: Steps, ordered: readonly KeyPoint[]): Set<KeyPoint> {
  const seen = new Set<KeyPoint>();
  for (const queue = [ordered[0]!, ordered.at(-1)!]; queue.length > 0;) {
    const from = queue.pop()!;
    if (seen.has(from)) continue;
    seen.add(from);
    queue.push(...Object.values(steps.get(from)!));
  }
  return seen;
}

/**
 * Where every arrow goes. A point that is the nearest of no other could not be reached at all; the closest point from which
 * nothing else is lost then goes there.
 */
function stepsFor(ordered: readonly KeyPoint[]): Steps {
  const steps = nearest(ordered);
  let seen = reached(steps, ordered);
  for (const lost of ordered) {
    if (seen.has(lost)) continue;
    const ways = [...seen].flatMap((from) => ARROWS.map((arrow) => ({ from, arrow, far: farOf(from, lost, arrow) ?? Infinity }))).filter(({ far }) => far < Infinity);
    for (const { from, arrow } of ways.sort((a, b) => a.far - b.far)) {
      const own = steps.get(from)!;
      steps.set(from, { ...own, [arrow]: lost });
      const now = reached(steps, ordered);
      if ([...seen].every((one) => now.has(one))) {
        seen = now;
        break;
      }
      steps.set(from, own);
    }
  }
  return steps;
}

/** The point that a key goes to; null when there is none that way. Home and End: the first and the last in the order of reading. */
export function nextPoint(points: readonly KeyPoint[], from: string, key: Arrow | 'Home' | 'End', line: number): string | null {
  const ordered = inOrder(points, line);
  if (key === 'Home') return ordered[0]?.id ?? null;
  if (key === 'End') return ordered.at(-1)?.id ?? null;
  const point = ordered.find(({ id }) => id === from);
  return point ? stepsFor(ordered).get(point)?.[key]?.id ?? null : null;
}
