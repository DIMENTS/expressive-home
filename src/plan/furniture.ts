import type { Rect } from './geometry';
import type { PlanFloor, PlanItem, PlanItemKind, PlanPoint, PlanTurn } from './types';

// Sizes of furniture: a new piece, a quarter turn, and a corner that is pulled. All in whole units, and nothing is changed in
// place. A box is what a piece takes of the floor as it lies there, so nothing here has to know how it is turned.

/** The least a piece is wide and high, in units: still something to take hold of. */
export const LEAST_ITEM = 20;
/** Of a floor of a house, before it is turned: across and down. */
const SIZES: Readonly<Record<PlanItemKind, readonly [w: number, h: number]>> = {
  bed: [160, 200], sofa: [200, 90], table: [160, 90], chair: [40, 40], counter: [240, 60], hob: [60, 60], fridge: [60, 60],
  toilet: [40, 60], shower: [90, 90], bath: [170, 80], desk: [140, 70], cupboard: [120, 60], stairs: [100, 240],
};
/** The long side of every floor is as many units, so what is narrow is something small, seen from closer by: a van, a caravan. */
const NARROW = { below: 450, larger: 1.5 } as const;
/** A new piece comes in sizes of so many units. */
const STEP = 10;

type Lying = Pick<PlanItem, 'x' | 'y' | 'w' | 'h' | 'turn'>;

const middleOf = (sorted: readonly number[]): number => (sorted[Math.floor((sorted.length - 1) / 2)]! + sorted[Math.floor(sorted.length / 2)]!) / 2;

/** How large things are on this floor against those of a house: as large as what stands there already, or else by the floor. */
function scaleOf({ w, h, items }: Pick<PlanFloor, 'w' | 'h' | 'items'>): number {
  if (items.length === 0) return Math.min(w, h) < NARROW.below ? NARROW.larger : 1;
  // the one in the middle, for a counter or a cupboard is made as long as its wall
  return middleOf(items.map((item) => Math.sqrt((item.w * item.h) / (SIZES[item.kind][0] * SIZES[item.kind][1]))).sort((a, b) => a - b));
}

/** Of a new piece that is not turned. It always fits on the floor. */
export function startSize(kind: PlanItemKind, floor: Pick<PlanFloor, 'w' | 'h' | 'items'>): { w: number; h: number } {
  const [w, h] = SIZES[kind];
  const scale = Math.min(scaleOf(floor), floor.w / w, floor.h / h);
  const sized = (side: number, room: number): number => Math.max(LEAST_ITEM, Math.min(room, Math.round((side * scale) / STEP) * STEP));
  return { w: sized(w, floor.w), h: sized(h, floor.h) };
}

/** What it takes of the floor, turned or not. */
export const boxOf = ({ x, y, w, h }: Lying): Rect => ({ x, y, w, h });

/** A quarter to the right around its middle. Beside a wall it can then lie over the edge of the floor. */
export function quarterTurn<T extends Lying>(item: T): T {
  // what is left of half a unit goes off again with the next turn
  const over = Math.trunc((item.w - item.h) / 2);
  return { ...item, x: item.x + over, y: item.y - over, w: item.h, h: item.w, turn: ((item.turn + 90) % 360) as PlanTurn };
}

/** `corner`: clockwise from the top left as it lies there. The one across from it stays, and it cannot be pulled past that. */
export function pullCorner<T extends Lying>(item: T, corner: 0 | 1 | 2 | 3, [toX, toY]: PlanPoint): T {
  const pulled = (start: number, size: number, to: number, first: boolean): [start: number, size: number] => {
    const long = Math.max(LEAST_ITEM, first ? start + size - Math.round(to) : Math.round(to) - start);
    return [first ? start + size - long : start, long];
  };
  const [x, w] = pulled(item.x, item.w, toX, corner === 0 || corner === 3);
  const [y, h] = pulled(item.y, item.h, toY, corner < 2);
  return { ...item, x, y, w, h };
}
