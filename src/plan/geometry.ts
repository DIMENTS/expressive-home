import { PLAN_LIMITS, type PlanOutline, type PlanPoint, type PlanRoom } from './types';

// From units to pixels and back. A place on the screen counts from the top left corner of the drawing as it stands when it
// is whole; what is zoomed in is seen through that same box.

export interface Size { w: number; h: number }
export interface Rect { x: number; y: number; w: number; h: number }
/** A place on the screen, in pixels. */
export interface Spot2 { x: number; y: number }
/** What is seen of a floor: zoom 1 to 4 over fitting, and how far it was slid, in pixels. */
export interface Sight { zoom: number; dx: number; dy: number }
/**
 * How a floor stands in a box of so many pixels: `unit` pixels per unit, and turned a quarter or not. `box`: how large the
 * whole drawing is in there. That is the box it is seen through, also when it is zoomed in; what was left over is not in it.
 */
export interface Fit { unit: number; turned: boolean; box: Size; floor: Size }

/** From how many times as wide as high a floor lies better on its side. */
const LONG = 2;
/** What is less than this, in pixels, is only rounding: sums with a unit are never quite round. */
export const HAIR = 0.01;

const between = (least: number, most: number, value: number): number => Math.min(most, Math.max(least, value)) || 0;

export function fitOf(floor: Size, box: Size, turned: boolean): Fit {
  const [w, h] = turned ? [floor.h, floor.w] : [floor.w, floor.h];
  const unit = Math.min(...[[box.w, w], [box.h, h]].map(([room, units]) => (units! > 0 ? Math.max(0, room!) / units! : 0)));
  return { unit, turned, box: { w: w * unit, h: h * unit }, floor };
}

/** At least twice as wide as high, on an upright phone, unless the plan says never. */
export const liesOnSide = (floor: Size, phone: boolean, upright: boolean, turn: 'auto' | 'never'): boolean =>
  turn === 'auto' && phone && upright && floor.w > 0 && floor.w >= LONG * floor.h;

export function toScreen([x, y]: PlanPoint, { unit, turned, floor }: Fit, { zoom, dx, dy }: Sight): Spot2 {
  // a quarter to the right: what was at the left is at the top
  const [across, down] = turned ? [floor.h - y, x] : [x, y];
  return { x: across * unit * zoom + dx, y: down * unit * zoom + dy };
}

/** The unit nearest to a place on the screen, on the floor itself. */
export function toUnits(at: Spot2, { unit, turned, floor }: Fit, { zoom, dx, dy }: Sight): PlanPoint {
  const pixels = unit * zoom;
  if (!(pixels > 0)) return [0, 0];
  const [across, down] = [(at.x - dx) / pixels, (at.y - dy) / pixels];
  const [x, y] = turned ? [down, floor.h - across] : [across, down];
  return [between(0, floor.w, Math.round(x)), between(0, floor.h, Math.round(y))];
}

/** Slid no further than the edge of the drawing. */
const held = (zoom: number, dx: number, dy: number, { box }: Fit): Sight =>
  ({ zoom, dx: between(box.w * (1 - zoom), 0, dx), dy: between(box.h * (1 - zoom), 0, dy) });

/** Holds what is under `at` in its place, and never shows beside the drawing. */
export function zoomTo(sight: Sight, zoom: number, at: Spot2, fit: Fit): Sight {
  const to = Number.isNaN(zoom) ? sight.zoom : between(1, PLAN_LIMITS.zoom, zoom);
  const grows = to / sight.zoom;
  return held(to, at.x - (at.x - sight.dx) * grows, at.y - (at.y - sight.dy) * grows, fit);
}

export const slideBy = (sight: Sight, dx: number, dy: number, fit: Fit): Sight => held(sight.zoom, sight.dx + dx, sight.dy + dy, fit);

/** Large enough to touch each of these apart (`apart` pixels), in the middle, at most 4 times; whole when they already are. */
export function sightOn(points: readonly PlanPoint[], apart: number, fit: Fit): Sight {
  const whole: Sight = { zoom: 1, dx: 0, dy: 0 };
  const places = points.map((point) => toScreen(point, fit, whole));
  let least = Infinity;
  places.forEach((a, i) => places.slice(i + 1).forEach((b) => { least = Math.min(least, Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))); }));
  if (least >= apart) return whole;
  // a hundredth more than needed, so that no rounding leaves them touching
  const zoom = Math.min(PLAN_LIMITS.zoom, Math.floor((apart / least) * 100 + 1) / 100);
  const middle = (all: number[]): number => (Math.min(...all) + Math.max(...all)) / 2;
  return held(zoom, fit.box.w / 2 - middle(places.map(({ x }) => x)) * zoom, fit.box.h / 2 - middle(places.map(({ y }) => y)) * zoom, fit);
}

export const inSight = (at: PlanPoint, fit: Fit, sight: Sight): boolean => holds({ x: 0, y: 0, ...fit.box }, { ...toScreen(at, fit, sight), w: 0, h: 0 });

/** Whether two rectangles touch, or are less than `gap` apart. */
export const overlap = (a: Rect, b: Rect, gap = 0): boolean =>
  a.x < b.x + b.w + gap - HAIR && b.x < a.x + a.w + gap - HAIR && a.y < b.y + b.h + gap - HAIR && b.y < a.y + a.h + gap - HAIR;

/** Whether the second lies wholly within the first. */
export const holds = (area: Rect, { x, y, w, h }: Rect): boolean =>
  x >= area.x - HAIR && y >= area.y - HAIR && x + w <= area.x + area.w + HAIR && y + h <= area.y + area.h + HAIR;

/** The rectangle around a shape, in units. */
export function boxAround(shape: PlanOutline): Rect {
  if (!('points' in shape)) return { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
  const [across, down] = [shape.points.map(([x]) => x), shape.points.map(([, y]) => y)];
  const [x, y] = [Math.min(...across), Math.min(...down)];
  return { x, y, w: Math.max(...across) - x, h: Math.max(...down) - y };
}

/** Whether a place lies in a shape. Corners that are rounded off count as if they were not. */
export function within(shape: PlanOutline, [x, y]: PlanPoint): boolean {
  if (!('points' in shape)) return x >= shape.x && x <= shape.x + shape.w && y >= shape.y && y <= shape.y + shape.h;
  // from a place inside, a line to the side goes over its edge an odd number of times
  return shape.points.filter(([x1, y1], i) => {
    const [x2, y2] = shape.points[(i + 1) % shape.points.length]!;
    return y1 > y !== y2 > y && x < x1 + ((y - y1) / (y2 - y1)) * (x2 - x1);
  }).length % 2 === 1;
}

/** The room a place is in: of rooms that lie over each other the one that is drawn last. */
export const roomAt = (rooms: readonly PlanRoom[], at: PlanPoint): PlanRoom | null => [...rooms].reverse().find(({ shape }) => within(shape, at)) ?? null;
