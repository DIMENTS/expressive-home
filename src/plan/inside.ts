import { boxAround, toScreen, within, type Fit, type Rect, type Sight } from './geometry';
import type { NamedRoom } from './place';
import type { PlanFloor, PlanOutline, PlanPoint } from './types';
import { cornersOf } from './walls';

// Where a name can be in a part of the drawing. Apart from what the editor does with those parts: a plan that is only looked at
// needs this and nothing of that.

/** Into so many parts a room is cut each way to look for a straight part of it. */
const PARTS = 12;
/** What of a round corner is not in a box that touches it. */
const ROUNDED = 1 - Math.SQRT1_2;

/** A straight part of a room, wholly within its walls and as large as can be. */
export function insideOf(shape: PlanOutline): Rect {
  const box = boxAround(shape);
  if (!('points' in shape)) {
    const cut = Math.min(shape.round ?? 0, box.w / 2, box.h / 2) * ROUNDED;
    return { x: box.x + cut, y: box.y + cut, w: box.w - 2 * cut, h: box.h - 2 * cut };
  }
  const across = Array.from({ length: PARTS }, (_, i) => box.x + ((i + 0.5) * box.w) / PARTS);
  const down = Array.from({ length: PARTS }, (_, i) => box.y + ((i + 0.5) * box.h) / PARTS);
  const free = down.map((y) => across.map((x) => within(shape, [x, y])));
  let best: Rect = { x: box.x + box.w / 2, y: box.y + box.h / 2, w: 0, h: 0 };
  for (let top = 0; top < PARTS; top += 1) {
    let columns = across.map(() => true);
    for (let bottom = top; bottom < PARTS; bottom += 1) {
      columns = columns.map((open, i) => open && free[bottom]![i]!);
      for (let from = 0, to = 0; to < PARTS; to += 1) {
        if (!columns[to]) { from = to + 1; continue; }
        const [w, h] = [across[to]! - across[from]!, down[bottom]! - down[top]!];
        if (w * h > best.w * best.h) best = { x: across[from]!, y: down[top]!, w, h };
      }
    }
  }
  return best;
}

/** All of a room that is not straight, on the screen, with this much free along its walls; undefined for one that is. */
export function wholeOf(shape: PlanOutline, fit: Fit, sight: Sight, gap: number): NamedRoom['whole'] {
  if (!('points' in shape)) return undefined;
  const points = shape.points.map((point): PlanPoint => { const { x, y } = toScreen(point, fit, sight); return [x, y]; });
  const walls: PlanOutline = { points };
  return {
    box: boxAround(walls),
    within: ({ x, y, w, h }) => {
      const [left, right, top, bottom] = [x - gap, x + w + gap, y - gap, y + h + gap];
      const [across, down] = [x + w / 2, y + h / 2];
      return ([[left, top], [right, top], [left, bottom], [right, bottom], [across, top], [across, bottom], [left, down], [right, down]] as PlanPoint[]).every((at) => within(walls, at))
        // a corner of the room that comes in from the side
        && !points.some(([px, py]) => px > left && px < right && py > top && py < bottom);
    },
  };
}

/** Into so many pieces a line that is not straight is cut: the rectangle around the whole of it is far larger than the line. */
const PIECES = 6;

/** What the name of a room keeps clear of: furniture, and the lines that were drawn, each as thin rectangles. */
export function linesOn({ items, shapes }: PlanFloor): Rect[] {
  return [
    ...items.map(({ x, y, w, h }) => ({ x, y, w, h })),
    ...shapes.flatMap(({ shape }) => {
      const corners = cornersOf(shape);
      return corners.flatMap(([x, y], i): Rect[] => {
        const [toX, toY] = corners[(i + 1) % corners.length]!;
        const pieces = x === toX || y === toY ? 1 : PIECES;
        const [w, h] = [Math.abs(toX - x) / pieces, Math.abs(toY - y) / pieces];
        return Array.from({ length: pieces }, (_, n) => ({ x: Math.min(x + ((toX - x) * n) / pieces, x + ((toX - x) * (n + 1)) / pieces), y: Math.min(y + ((toY - y) * n) / pieces, y + ((toY - y) * (n + 1)) / pieces), w, h }));
      });
    }),
  ];
}
