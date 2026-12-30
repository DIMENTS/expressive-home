import { settle, setPart, type DrawNo, type PlanPart, type SpotsOf } from './draw';
import { boxOf } from './furniture';
import { boxAround, within, type Rect, type Size } from './geometry';
import { surfaceOf } from './pen';
import { PLAN_GRID, type PlanFloor, type PlanOutline, type PlanPoint, type PlanRoom, type PlanShape, type PlanSpot, type PlanView } from './types';
import { cornersOf, nearestWall, wallsOf } from './walls';

// Everything that stands on a floor as one kind of thing: a tile on one of its places, or a part of the drawing. Which one lies
// under a finger, moving it, and taking it away. All in units, and nothing is changed in place.

/** A tile on one of its places, by tile and place ('t12@0'), or a part of the drawing. */
export type PlanThing = { kind: 'point'; id: string } | PlanPart;
/** A plan, with the places of all tiles of its section. */
export interface PlanNow { view: PlanView; spots: SpotsOf }

/** The least a new room is wide and high. */
const LEAST_ROOM = 2 * PLAN_GRID;

const between = (least: number, most: number, value: number): number => Math.min(most, Math.max(least, value));
const whole = (value: number): number => Math.round(value) || 0;
const floorIn = ({ view }: PlanNow, floorId: string): PlanFloor | undefined => view.floors.find(({ id }) => id === floorId);
const withFloor = (now: PlanNow, floor: PlanFloor, next: Partial<PlanFloor>): PlanNow =>
  ({ ...now, view: { ...now.view, floors: now.view.floors.map((one) => (one === floor ? { ...floor, ...next } : one)) } });

/** The tile and the place that the id of a point is of, when it is there. */
export function spotAt({ spots }: PlanNow, id: string): { tileId: string; place: number; spot: PlanSpot } | null {
  const cut = id.lastIndexOf('@');
  const tileId = id.slice(0, Math.max(0, cut));
  const place = Number(id.slice(cut + 1));
  const spot = Object.hasOwn(spots, tileId) ? spots[tileId]![place] : undefined;
  return spot ? { tileId, place, spot } : null;
}

const LISTS = { room: 'rooms', shape: 'shapes', item: 'items', door: 'doors', text: 'texts' } as const;

const boxOfDoor = ({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }): Rect => boxAround({ points: [[x1, y1], [x2, y2]] });

/** What a thing takes of this floor; a point and a text are only a place. Null when it is not on it. */
export function boxOfThing(now: PlanNow, floorId: string, { kind, id }: PlanThing): Rect | null {
  const floor = floorIn(now, floorId);
  if (kind === 'point') {
    const spot = spotAt(now, id)?.spot;
    return floor && spot?.floor === floorId ? { x: spot.x, y: spot.y, w: 0, h: 0 } : null;
  }
  const part = floor?.[LISTS[kind]].find((one) => one.id === id);
  if (!part) return null;
  if ('shape' in part) return boxAround(part.shape);
  if ('x1' in part) return boxOfDoor(part);
  return 'w' in part ? boxOf(part) : { x: part.x, y: part.y, w: 0, h: 0 };
}

const shifted = (shape: PlanOutline, dx: number, dy: number): PlanOutline =>
  ('points' in shape ? { points: shape.points.map(([x, y]): PlanPoint => [x + dx, y + dy]) } : { ...shape, x: shape.x + dx, y: shape.y + dy });

/**
 * With its top left corner there, no further than the edges of the floor. A door goes along the wall that it is in. A word says
 * why it cannot be; the same plan comes back when it stands there already.
 */
export function moveThing(now: PlanNow, floorId: string, thing: PlanThing, to: PlanPoint): PlanNow | DrawNo {
  const floor = floorIn(now, floorId);
  const box = boxOfThing(now, floorId, thing);
  if (!floor || !box) return 'gone';
  const { kind, id } = thing;
  const drawn = (result: ReturnType<typeof setPart>): PlanNow | DrawNo => (!result.ok ? result.no : result.view === now.view ? now : { ...now, view: result.view });
  if (kind === 'door') return drawn(setPart(now.view, floorId, { kind, id }, { at: [to[0] + box.w / 2, to[1] + box.h / 2] }, now.spots));
  const [x, y] = [whole(between(0, floor.w - box.w, to[0])), whole(between(0, floor.h - box.h, to[1]))];
  if (x === box.x && y === box.y) return now;
  if (kind === 'point') {
    const { tileId, place } = spotAt(now, id)!;
    return { ...now, spots: { ...now.spots, [tileId]: now.spots[tileId]!.map((spot, i) => (i === place ? { ...spot, x, y } : spot)) } };
  }
  if (kind === 'item' || kind === 'text') return drawn(setPart(now.view, floorId, { kind, id }, { x, y }, now.spots));
  const at = <T extends { id: string; shape: PlanOutline }>(parts: T[]): T[] => parts.map((part) => (part.id === id ? { ...part, shape: shifted(part.shape, x - box.x, y - box.y) } : part));
  return withFloor(now, floor, kind === 'room' ? { rooms: at(floor.rooms) } : { shapes: at(floor.shapes) });
}

/** Without it; a tile only loses this one of its places. */
export function removeThing(now: PlanNow, floorId: string, thing: PlanThing): PlanNow {
  const floor = floorIn(now, floorId);
  if (!floor || !boxOfThing(now, floorId, thing)) return now;
  const { kind, id } = thing;
  if (kind === 'point') {
    const { tileId, place } = spotAt(now, id)!;
    return { ...now, spots: { ...now.spots, [tileId]: now.spots[tileId]!.filter((_, i) => i !== place) } };
  }
  const list: readonly { id: string }[] = floor[LISTS[kind]];
  return withFloor(now, floor, { [LISTS[kind]]: list.filter((one) => one.id !== id) });
}

/** With a room more, drawn after the others. */
export function withRoom(now: PlanNow, floorId: string, room: PlanRoom): PlanNow {
  const floor = floorIn(now, floorId);
  return floor ? withFloor(now, floor, { rooms: [...floor.rooms, room] }) : now;
}

// ----- a change as it is stored -----

/** The plan after a change, with what goes along with that: the doors in a wall that moved, and a shape that a device colours. */
export function settledNow(from: PlanNow, to: PlanNow): PlanNow {
  if (from.view === to.view) return to;
  const { view, at } = settle(from.view, to.view, to.spots);
  return view === to.view && !at ? to : { view, spots: { ...to.spots, ...at } };
}

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** What is another one after a change: the plan, and the places of the tiles that have others; null when nothing is. */
export function changeOf(from: PlanNow, to: PlanNow): { plan?: PlanView; at?: SpotsOf } | null {
  const at = Object.fromEntries(Object.entries(to.spots).filter(([tile, places]) => !same(places, from.spots[tile] ?? [])));
  const change = { ...(same(from.view, to.view) ? {} : { plan: to.view }), ...(Object.keys(at).length > 0 ? { at } : {}) };
  return Object.keys(change).length > 0 ? change : null;
}

// ----- under a finger -----

const beside = (from: number, long: number, at: number): number => Math.max(from - at, 0, at - from - long);
/** How far a place is from a box, in the way in which it is furthest. */
const offOf = ({ x, y, w, h }: Rect, [across, down]: PlanPoint): number => Math.max(beside(x, w, across), beside(y, h, down));
/** Around the middle of something small there is as much to touch as around a point. */
const roomToTouch = ({ x, y, w, h }: Rect, reach: number): Rect => {
  const [wide, high] = [Math.max(0, reach - w / 2), Math.max(0, reach - h / 2)];
  return { x: x - wide, y: y - high, w: w + 2 * wide, h: h + 2 * high };
};

/** Whether a place is this close to the line of a shape, whatever kind of line it has. */
const onLine = (shape: PlanShape, at: PlanPoint, reach: number): boolean => nearestWall(at, wallsOf({ rooms: [], shapes: [{ ...shape, line: 'wall' }] }), reach) !== null;

interface Touched { thing: PlanThing; surface: number; off: number }

/**
 * What a finger is on: the smallest of what lies there, and of what is as small the nearest. `points` and `letters`: what each
 * point and text takes of the floor as it is seen; `reach`: how far beside a point it is still touched, as far beside the
 * middle of everything else that is small, and beside the line of a shape. `prefer`: the one of several in the same place.
 */
export function thingAt(floor: PlanFloor, points: readonly { id: string; box: Rect }[], at: PlanPoint, reach: number, { letters = new Map(), prefer = null }: { letters?: ReadonlyMap<string, Rect>; prefer?: PlanThing | null } = {}): PlanThing | null {
  const [x, y] = at;
  const touched: Touched[] = [];
  const small = (thing: PlanThing, box: Rect, surface: number): void => {
    if (offOf(roomToTouch(box, reach), at) === 0) touched.push({ thing, surface, off: Math.hypot(box.x + box.w / 2 - x, box.y + box.h / 2 - y) });
  };
  for (const { id, box } of points) small({ kind: 'point', id }, box, 0);
  for (const door of floor.doors) small({ kind: 'door', id: door.id }, boxOfDoor(door), Math.hypot(door.x2 - door.x1, door.y2 - door.y1));
  for (const { id, x: across, y: down } of floor.texts) { const box = letters.get(id) ?? { x: across, y: down, w: 0, h: 0 }; small({ kind: 'text', id }, box, box.w * box.h); }
  for (const item of floor.items) small({ kind: 'item', id: item.id }, boxOf(item), item.w * item.h);
  const around = (thing: PlanThing, shape: PlanOutline): void => { touched.push({ thing, surface: surfaceOf(cornersOf(shape)), off: 0 }); };
  for (const { id, shape } of floor.rooms) if (within(shape, at)) around({ kind: 'room', id }, shape);
  for (const shape of floor.shapes) if (within(shape.shape, at) || onLine(shape, at, reach)) around({ kind: 'shape', id: shape.id }, shape.shape);
  const wanted = ({ thing }: Touched): number => (thing.kind === prefer?.kind && thing.id === prefer.id ? 0 : 1);
  return touched.sort((a, b) => a.surface - b.surface || a.off - b.off || wanted(a) - wanted(b))[0]?.thing ?? null;
}

// ----- something new -----

/** The first place around the middle that is `apart` from all of these, on the floor; the middle itself when there is none. */
export function freePlace(taken: readonly PlanPoint[], middle: PlanPoint, apart: number, { w, h }: Size): PlanPoint {
  const rings = Math.ceil(Math.max(w, h) / apart);
  const steps = Array.from({ length: 2 * rings + 1 }, (_, i) => i - rings);
  // to the right before to the left, and beside it before below it
  const places = steps.flatMap((down) => steps.map((across) => ({ across, down })))
    .sort((a, b) => Math.hypot(a.across, a.down) - Math.hypot(b.across, b.down) || Math.abs(a.down) - Math.abs(b.down) || b.down - a.down || b.across - a.across);
  for (const { across, down } of places) {
    const [x, y] = [middle[0] + across * apart, middle[1] + down * apart];
    if (x >= 0 && y >= 0 && x <= w && y <= h && taken.every((one) => Math.max(Math.abs(one[0] - x), Math.abs(one[1] - y)) >= apart)) return [x, y];
  }
  return middle;
}

/** A new room between two places, large enough to be one: where it is not, it goes on in the way that the finger went. */
export function roomBetween([x, y]: PlanPoint, [toX, toY]: PlanPoint, { w, h }: Size): Rect {
  const side = (from: number, to: number, most: number): [start: number, long: number] => {
    const long = Math.min(most, Math.max(LEAST_ROOM, Math.abs(to - from)));
    return [between(0, most - long, to < from ? from - long : from), long];
  };
  const [[left, wide], [top, high]] = [side(x, toX, w), side(y, toY, h)];
  return { x: left, y: top, w: wide, h: high };
}
