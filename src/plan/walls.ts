import { HAIR } from './geometry';
import type { PlanFloor, PlanOutline, PlanPoint } from './types';

// Where a door or a window can stand: in a side of a room, or of a shape that is drawn as a wall. Nothing keeps which wall it
// is in, that is read from where it stands. All in units, and nothing is changed in place.

export type WallOf = { kind: 'room' | 'shape'; id: string };
/** One side of a room or a shape. `side`: which one, from 0, that of its first corner to its second. */
export interface Wall { of: WallOf; side: number; a: PlanPoint; b: PlanPoint }
/** What a door or a window takes of its wall, from its first end to its second. */
export interface Opening { x1: number; y1: number; x2: number; y2: number }

/** How wide a new door or window is. */
export const DOOR_WIDTH = 90;
/** The least a door or a window is wide, and so the shortest wall that can have one. */
const LEAST_OPENING = 30;
/** How far both ends can be from a wall to be in it: a door between two rooms stands in the middle of what is left between them. */
const IN_WALL = 5;
/** What is this close to a line is on it: ends are whole units, so in a slanting wall they are never exactly there. */
const ON_LINE = 1;

const between = (least: number, most: number, value: number): number => Math.min(most, Math.max(least, value));

/** The corners in order. Those of a rectangle go clockwise from the top left, as if none of them is rounded off. */
export function cornersOf(outline: PlanOutline): PlanPoint[] {
  if ('points' in outline) return outline.points.map(([x, y]): PlanPoint => [x, y]);
  const { x, y, w, h } = outline;
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
}

/** In the order in which they are drawn. A dashed or a thin line is not a wall, so what is outside has none. */
export function wallsOf({ rooms, shapes }: Pick<PlanFloor, 'rooms' | 'shapes'>): Wall[] {
  const sidesOf = (of: WallOf, outline: PlanOutline): Wall[] => cornersOf(outline)
    .map((a, side, corners): Wall => ({ of, side, a, b: corners[(side + 1) % corners.length]! }))
    .filter(({ a, b }) => a[0] !== b[0] || a[1] !== b[1]);
  return [
    ...rooms.flatMap(({ id, shape, dash }) => (dash ? [] : sidesOf({ kind: 'room', id }, shape))),
    ...shapes.flatMap(({ id, shape, line }) => (line === 'wall' ? sidesOf({ kind: 'shape', id }, shape) : [])),
  ];
}

/** A wall to measure along: how long it is, and how far one unit along it goes across and down. */
interface Line { a: PlanPoint; long: number; across: number; down: number }
function lineOf({ a, b }: Wall): Line {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return { a, long, across: (b[0] - a[0]) / long, down: (b[1] - a[1]) / long };
}
/** How far along a wall a place is, before its start or past its end too, and how far beside it, less than 0 on its left. */
const measure = ({ a, across, down }: Line, x: number, y: number): { along: number; beside: number } =>
  ({ along: (x - a[0]) * across + (y - a[1]) * down, beside: (y - a[1]) * across - (x - a[0]) * down });
const distance = (line: Line, x: number, y: number): number => {
  const { along, beside } = measure(line, x, y);
  return Math.hypot(beside, along - between(0, line.long, along));
};

/** Goes straight across or straight down. */
const straight = ({ a, b }: Wall): boolean => a[0] === b[0] || a[1] === b[1];

/** The wall that is closest, no further than `reach`; of two that are as close the first. `along`: how far from its first corner. */
export function nearestWall([x, y]: PlanPoint, walls: readonly Wall[], reach: number): { wall: Wall; along: number } | null {
  let best: { wall: Wall; line: Line; off: number } | null = null;
  for (const wall of walls) {
    const line = lineOf(wall);
    const off = distance(line, x, y);
    if (off <= reach && (!best || off < best.off - HAIR)) best = { wall, line, off };
  }
  return best && { wall: best.wall, along: between(0, best.line.long, measure(best.line, x, y).along) };
}

/** What an opening takes of a wall. `turned`: it goes against the wall, from its second corner to its first. `beside`: how far off it stands. */
interface Stand { line: Line; middle: number; width: number; turned: boolean; beside: number }

function standIn(wall: Wall, { x1, y1, x2, y2 }: Opening): Stand {
  const line = lineOf(wall);
  const [from, to] = [measure(line, x1, y1), measure(line, x2, y2)];
  const beside = (from.beside + to.beside) / 2;
  // a wall on a slant can go up to the edge of the floor, and beside its line there may be nothing left
  return { line, middle: (from.along + to.along) / 2, width: Math.abs(to.along - from.along), turned: to.along < from.along, beside: straight(wall) && Math.abs(beside) > ON_LINE ? beside : 0 };
}

/** The same with its middle there and so wide, as far as the wall has room for that; null in a wall that is too short. */
function fit(stand: Stand, middle: number, width: number): Stand | null {
  const { long } = stand.line;
  if (long < LEAST_OPENING) return null;
  const fits = Math.min(width, long);
  return { ...stand, width: fits, middle: between(fits / 2, long - fits / 2, middle) };
}

function openingOf({ line: { a, across, down }, middle, width, turned, beside }: Stand): Opening {
  const at = (along: number): PlanPoint => [Math.round(a[0] + along * across - beside * down), Math.round(a[1] + along * down + beside * across)];
  const [from, to] = [at(middle - width / 2), at(middle + width / 2)];
  const [[x1, y1], [x2, y2]] = turned ? [to, from] : [from, to];
  return { x1, y1, x2, y2 };
}

/** With its middle there, or as close to it as the corners let it; as wide as the wall in one that is shorter, and null in one too short for any. */
export function openingIn(wall: Wall, along: number, width: number): Opening | null {
  const stand = fit({ line: lineOf(wall), middle: along, width, turned: false, beside: 0 }, along, Math.max(LEAST_OPENING, width));
  return stand && openingOf(stand);
}

function isIn(wall: Wall, { x1, y1, x2, y2 }: Opening): boolean {
  const { a, b } = wall;
  // most walls are nowhere near, and that is quick to see
  if (Math.min(x1, x2) < Math.min(a[0], b[0]) - IN_WALL || Math.max(x1, x2) > Math.max(a[0], b[0]) + IN_WALL) return false;
  if (Math.min(y1, y2) < Math.min(a[1], b[1]) - IN_WALL || Math.max(y1, y2) > Math.max(a[1], b[1]) + IN_WALL) return false;
  const line = lineOf(wall);
  return distance(line, x1, y1) <= IN_WALL && distance(line, x2, y2) <= IN_WALL;
}
/** Whether it is exactly in the line of a wall, as near as whole units come to a slanting one, and not only beside it. */
function onLine(wall: Wall, { x1, y1, x2, y2 }: Opening): boolean {
  const line = lineOf(wall);
  const off = Math.max(Math.abs(measure(line, x1, y1).beside), Math.abs(measure(line, x2, y2).beside));
  return off <= (straight(wall) ? HAIR : ON_LINE);
}
/** Whether it is in a wall at all: only then it can go along one, or be made wider. */
export const inWall = (opening: Opening, walls: readonly Wall[]): boolean => walls.some((wall) => isIn(wall, opening));
/** How it stands in every wall that it is in: walls can lie over each other. */
const standsOf = (opening: Opening, walls: readonly Wall[]): Stand[] => walls.filter((wall) => isIn(wall, opening)).map((wall) => standIn(wall, opening));

/**
 * So many units on in the direction from its first end to its second, or back when less than 0, no further than the corner:
 * of walls that lie over each other the one that lets it go furthest. The same one when it cannot go there, or is in no wall.
 */
export function slideOpening(opening: Opening, walls: readonly Wall[], by: number): Opening {
  let best: { stand: Stand; gone: number } | null = null;
  for (const stand of standsOf(opening, walls)) {
    const on = stand.turned ? -by : by;
    const moved = fit(stand, stand.middle + on, stand.width);
    const gone = moved ? (moved.middle - stand.middle) * Math.sign(on) : 0;
    if (moved && gone > (best?.gone ?? 0) + HAIR) best = { stand: moved, gone };
  }
  return best ? openingOf(best.stand) : opening;
}

/** So wide around its middle, or as close to that as the corners let it; the same one when it is in no wall. */
export function widenOpening(opening: Opening, walls: readonly Wall[], width: number): Opening {
  let best: { stand: Stand; off: number } | null = null;
  for (const stand of standsOf(opening, walls)) {
    const wide = fit(stand, stand.middle, Math.max(LEAST_OPENING, width));
    if (!wide) continue;
    const off = Math.abs(wide.middle - stand.middle);
    const more = best ? wide.width - best.stand.width : Infinity;
    if (more > HAIR || (more > -HAIR && off < best!.off - HAIR)) best = { stand: wide, off };
  }
  return best ? openingOf(best.stand) : opening;
}

const samePlace = (one: Wall, other: Wall): boolean => one.a[0] === other.a[0] && one.a[1] === other.a[1] && one.b[0] === other.b[0] && one.b[1] === other.b[1];

/**
 * The doors after a room or a shape was changed. One in a wall that moved goes along, as far along that wall as it was. One
 * that is in a wall that stayed as well, such as that of the room next to it, stays; a wall it only stands beside counts for
 * that when it is in the line of none, as in the middle between two rooms. So does every door of a room that has another
 * number of corners now, or is gone.
 */
export function openingsWith<T extends Opening>(doors: readonly T[], before: readonly Wall[], after: readonly Wall[]): T[] {
  const sidesOf = (walls: readonly Wall[], { kind, id }: WallOf): Wall[] => walls.filter(({ of }) => of.kind === kind && of.id === id);
  const now = (wall: Wall): Wall | undefined => {
    const sides = sidesOf(after, wall.of);
    return sides.length === sidesOf(before, wall.of).length ? sides.find(({ side }) => side === wall.side) : undefined;
  };
  return doors.map((door) => {
    const near = before.filter((wall) => isIn(wall, door));
    const lined = near.filter((wall) => onLine(wall, door));
    const own = (lined.length > 0 ? lined : near).map((wall) => ({ wall, to: now(wall) }));
    if (own.some(({ wall, to }) => to && samePlace(wall, to))) return door;
    const moved = own.find(({ to }) => to);
    if (!moved) return door;
    const { middle, width, turned, line: { long } } = standIn(moved.wall, door);
    const line = lineOf(moved.to!);
    const stand = fit({ line, middle, width, turned, beside: 0 }, (middle / long) * line.long, width);
    return stand ? { ...door, ...openingOf(stand) } : door;
  });
}
