import type { CapRef } from '../dashboard/types';
import { withFields } from '../layout/slots';
import { doorArea, outlineKey } from './area';
import { boxOf, LEAST_ITEM, pullCorner, quarterTurn, startSize } from './furniture';
import { within, type Rect, type Size } from './geometry';
import { flat } from './pen';
import { textOf } from './read';
import { planBytes } from './size';
import { PLAN_GRID, PLAN_LIMITS, type PlanDoor, type PlanFloor, type PlanItem, type PlanItemKind, type PlanOutline, type PlanPoint, type PlanRoom, type PlanRoomTap, type PlanShape, type PlanSpot, type PlanText, type PlanView } from './types';
import { cornersOf, DOOR_WIDTH, inWall, nearestWall, openingIn, openingsWith, slideOpening, wallsOf, widenOpening, type Opening } from './walls';

// Everything that can be done to the drawing of a floor plan, apart from moving a part and taking it away. Each gives a new
// plan, that can be stored as it is, or says why not; nothing is changed in place, and what stays the same is the same object.

export interface PlanPart { kind: 'room' | 'shape' | 'item' | 'door' | 'text'; id: string }
type Kind = PlanPart['kind'];
/** The places of every tile of the section, by the id of the tile. They count for how much there can be. */
export type SpotsOf = Readonly<Record<string, readonly PlanSpot[]>>;
/**
 * `full`: more than a plan can weigh; `count`, `rooms`: more parts, or rooms, than a floor can have; `corners`: more than a
 * shape can have; `small`: nothing is left within it; `wall`: there is none near; `wall-short`: that one is too short for a
 * door; `gone`: what it is about is no longer there.
 */
export type DrawNo = 'full' | 'count' | 'rooms' | 'corners' | 'small' | 'wall' | 'wall-short' | 'gone';
/** `view`: what goes along with it is for `settle`. `part`: what it was about; absent when nothing is left of that. */
export type Drawn = { ok: true; view: PlanView; part?: PlanPart } | { ok: false; no: DrawNo };

/** What can be set of a part. Null takes a field away, and what is not there stays. */
interface PartChanges {
  room: { name?: string; zone?: string | null; tap?: PlanRoomTap | null; floorTap?: true | null };
  shape: { line?: PlanShape['line']; fill?: true | null };
  /** `quarter`: a turn to the right. `to`: only of stairs. */
  item: { x?: number; y?: number; w?: number; h?: number; quarter?: true; to?: string | null };
  /** In its wall: `at` brings its middle as near to that place as it can come, `slide` moves it on from its first end to its second. */
  door: { kind?: PlanDoor['kind']; hinge?: PlanDoor['hinge']; side?: PlanDoor['side']; contact?: CapRef | null; to?: string | null; width?: number; at?: PlanPoint; slide?: number };
  /** One that is left without a text goes. */
  text: { x?: number; y?: number; text?: string; size?: NonNullable<PlanText['size']> | null };
}
export type PartChange<K extends Kind = Kind> = PartChanges[K];

/** How near a wall has to be for a door, in units, for whoever does not say. */
const NEAR_WALL = 2 * PLAN_GRID;

const LISTS = { room: 'rooms', shape: 'shapes', item: 'items', door: 'doors', text: 'texts' } as const;
interface Parts { room: PlanRoom; shape: PlanShape; item: PlanItem; door: PlanDoor; text: PlanText }
type Lists = Partial<Pick<PlanFloor, (typeof LISTS)[Kind]>>;

const no = (why: DrawNo): Drawn => ({ ok: false, no: why });
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const between = (least: number, most: number, value: number): number => Math.min(most, Math.max(least, value));
/** A whole number of units, or `was` for what is no number, such as a field that is still empty. */
const units = (value: number | undefined, was: number): number => (value !== undefined && Number.isFinite(value) ? Math.round(value) || 0 : was);
const onFloor = ([x, y]: PlanPoint, { w, h }: Size): PlanPoint => [units(between(0, w, x), 0), units(between(0, h, y), 0)];
/** Moved in from the edges, and no larger than the floor. */
function boxOn({ x, y, w, h }: Rect, floor: Size): Rect {
  const [wide, high] = [Math.min(w, floor.w), Math.min(h, floor.h)];
  return { x: between(0, floor.w - wide, x), y: between(0, floor.h - high, y), w: wide, h: high };
}

const floorIn = (view: PlanView, floorId: string): PlanFloor | undefined => view.floors.find(({ id }) => id === floorId);
const listOf = <K extends Kind>(floor: PlanFloor, kind: K): readonly Parts[K][] => floor[LISTS[kind]] as readonly { id: string }[] as readonly Parts[K][];
function partIn<K extends Kind>(view: PlanView, floorId: string, { kind, id }: { kind: K; id: string }): { floor: PlanFloor; part: Parts[K] } | null {
  const floor = floorIn(view, floorId);
  const part = floor && listOf(floor, kind).find((one) => one.id === id);
  return floor && part ? { floor, part } : null;
}
/** The first number that no other part of that kind has, on any floor. */
function newId({ floors }: PlanView, kind: Kind): string {
  const taken = new Set(floors.flatMap((floor) => [floor, ...floor.rooms, ...floor.shapes, ...floor.items, ...floor.doors, ...floor.texts]).map(({ id }) => id));
  for (let i = 1; ; i += 1) if (!taken.has(`${kind}-${i}`)) return `${kind}-${i}`;
}
const partsOn = ({ shapes, items, doors, texts }: PlanFloor): number => shapes.length + items.length + doors.length + texts.length;

/** The plan with these lists on that floor, if it is not too much: what makes it less is always fine. */
function drawn(view: PlanView, floor: PlanFloor, lists: Lists, part: PlanPart | null, spots: SpotsOf): Drawn {
  const next: PlanView = { ...view, floors: view.floors.map((one) => (one === floor ? { ...floor, ...lists } : one)) };
  const settled = settle(view, next, spots);
  const now = planBytes(settled.view, Object.values({ ...spots, ...settled.at }));
  if (now > PLAN_LIMITS.bytes && now > planBytes(view, Object.values(spots))) return no('full');
  return { ok: true, view: next, ...(part ? { part } : {}) };
}
/** With a part more, at the end of its list. */
function added<K extends Exclude<Kind, 'room'>>(view: PlanView, floor: PlanFloor, kind: K, part: Omit<Parts[K], 'id'>, spots: SpotsOf): Drawn {
  if (partsOn(floor) >= PLAN_LIMITS.parts) return no('count');
  const id = newId(view, kind);
  return drawn(view, floor, { [LISTS[kind]]: [...floor[LISTS[kind]], { id, ...part }] }, { kind, id }, spots);
}
/** With a part as it is now; null: without it. */
function replaced<K extends Kind>(view: PlanView, floor: PlanFloor, kind: K, was: Parts[K], now: Parts[K] | null, spots: SpotsOf): Drawn {
  const part: PlanPart = { kind, id: was.id };
  if (same(was, now)) return { ok: true, view, part };
  return drawn(view, floor, { [LISTS[kind]]: listOf(floor, kind).flatMap((one) => (one !== was ? [one] : now ? [now] : [])) }, now && part, spots);
}

// ----- something new -----

/** Why these cannot be the corners of a shape. */
const wrong = (points: readonly PlanPoint[]): DrawNo | null =>
  (points.length > PLAN_LIMITS.corners ? 'corners' : points.length < 3 || flat(points) ? 'small' : null);

export function addShape(view: PlanView, floorId: string, points: readonly PlanPoint[], line: PlanShape['line'], spots: SpotsOf): Drawn {
  const floor = floorIn(view, floorId);
  if (!floor) return no('gone');
  const corners = points.map((point) => onFloor(point, floor));
  const why = wrong(corners);
  return why ? no(why) : added(view, floor, 'shape', { shape: { points: corners }, line }, spots);
}

/** In the wall that is closest, no further than `reach` units, and opening to the inside. */
export function addDoor(view: PlanView, floorId: string, at: PlanPoint, kind: PlanDoor['kind'], spots: SpotsOf, reach = NEAR_WALL): Drawn {
  const floor = floorIn(view, floorId);
  if (!floor) return no('gone');
  const found = nearestWall(at, wallsOf(floor), reach);
  if (!found) return no('wall');
  const { wall: { of }, wall, along } = found;
  const opening = openingIn(wall, along, DOOR_WIDTH);
  if (!opening) return no('wall-short');
  const { x1, y1, x2, y2 } = opening;
  const { shape } = partIn(view, floorId, { kind: of.kind, id: of.id })!.part;
  const long = Math.hypot(x2 - x1, y2 - y1);
  // just to the right of whoever goes from the first end to the second
  const right: PlanPoint = [(x1 + x2) / 2 - (2 * (y2 - y1)) / long, (y1 + y2) / 2 + (2 * (x2 - x1)) / long];
  return added(view, floor, 'door', { kind, ...opening, hinge: 'start', side: within(shape, right) ? 1 : -1 }, spots);
}

/** With its middle there, or as near to that as the edges let it. */
export function addItem(view: PlanView, floorId: string, kind: PlanItemKind, middle: PlanPoint, spots: SpotsOf): Drawn {
  const floor = floorIn(view, floorId);
  if (!floor) return no('gone');
  const { w, h } = startSize(kind, floor);
  const [x, y] = [middle[0] - w / 2, middle[1] - h / 2].map((start) => units(start, 0)) as [number, number];
  return added(view, floor, 'item', { kind, ...boxOn({ x, y, w, h }, floor), turn: 0 }, spots);
}

/** Without anything to read in it nothing is put down. */
export function addText(view: PlanView, floorId: string, at: PlanPoint, text: string, spots: SpotsOf): Drawn {
  const floor = floorIn(view, floorId);
  if (!floor) return no('gone');
  const words = textOf(text);
  if (words === '') return { ok: true, view };
  const [x, y] = onFloor(at, floor);
  return added(view, floor, 'text', { x, y, text: words }, spots);
}

// ----- something changed -----

/** What was given of `fields`, and null as undefined, for `withFields`. */
const given = <T extends object>(fields: { [K in keyof T]?: T[K] | null | undefined }): Partial<T> =>
  Object.fromEntries(Object.entries(fields).flatMap(([key, value]) => (value === undefined ? [] : [[key, value ?? undefined]]))) as Partial<T>;

/** To another floor that is there; to any other it leads nowhere. */
const leadsTo = (to: string | null | undefined, floor: PlanFloor, view: PlanView): string | null | undefined =>
  (typeof to === 'string' && (to === floor.id || !floorIn(view, to)) ? null : to);

function itemWith(item: PlanItem, { quarter, to, ...change }: PartChange<'item'>, floor: PlanFloor, view: PlanView): PlanItem {
  const size = (asked: number | undefined, was: number): number => { const long = units(asked, was); return long === was ? was : Math.max(LEAST_ITEM, long); };
  const sized: PlanItem = { ...item, x: units(change.x, item.x), y: units(change.y, item.y), w: size(change.w, item.w), h: size(change.h, item.h) };
  const turned = quarter ? quarterTurn(sized) : sized;
  return withFields({ ...turned, ...boxOn(boxOf(turned), floor) }, given<PlanItem>({ to: item.kind === 'stairs' ? leadsTo(to, floor, view) : null }));
}

/** Along its wall. One that is in none goes into the wall with room for it that is nearest to where it is brought. */
function doorIn(door: PlanDoor, { width, at, slide }: PartChange<'door'>, floor: PlanFloor): Opening | DrawNo {
  const walls = wallsOf(floor);
  const long = Math.round(Math.hypot(door.x2 - door.x1, door.y2 - door.y1));
  const asked = units(width, long);
  if (!inWall(door, walls)) {
    // one that is too short can lie over one with room
    const found = at && (nearestWall(at, walls.filter((wall) => openingIn(wall, 0, asked) !== null), NEAR_WALL) ?? nearestWall(at, walls, NEAR_WALL));
    return found ? openingIn(found.wall, found.along, asked) ?? 'wall-short' : 'wall';
  }
  const wide = asked === long ? door : widenOpening(door, walls, asked);
  const { x1, y1, x2, y2 } = wide;
  // how much further that place is than its middle, in its own direction
  const toward = at ? ((at[0] - (x1 + x2) / 2) * (x2 - x1) + (at[1] - (y1 + y2) / 2) * (y2 - y1)) / Math.hypot(x2 - x1, y2 - y1) : 0;
  const by = toward + units(slide, 0);
  return by === 0 ? wide : slideOpening(wide, walls, by);
}

function doorWith(door: PlanDoor, change: PartChange<'door'>, floor: PlanFloor, view: PlanView): PlanDoor | DrawNo {
  const { kind, hinge, side, contact, to } = change;
  const moves = change.width !== undefined || change.at !== undefined || change.slide !== undefined;
  const opening = moves ? doorIn(door, change, floor) : door;
  if (typeof opening === 'string') return opening;
  const { x1, y1, x2, y2 } = opening;
  const now = withFields({ ...door, x1, y1, x2, y2 }, given<PlanDoor>({ kind, hinge, side, contact, to: leadsTo(to, floor, view) }));
  // nobody goes through a window
  return now.kind === 'window' && (kind !== undefined || to !== undefined) ? withFields(now, { to: undefined } as Partial<PlanDoor>) : now;
}

function textWith(words: PlanText, { x, y, text, size }: PartChange<'text'>, floor: PlanFloor): PlanText | null {
  const [across, down] = onFloor([units(x, words.x), units(y, words.y)], floor);
  const read = text === undefined ? words.text : textOf(text);
  return read === '' ? null : withFields({ ...words, x: across, y: down, text: read }, given<PlanText>({ size }));
}

/** How each kind of part is changed; a word is why it cannot be. */
const CHANGE: { [K in Kind]: (part: Parts[K], change: PartChange<K>, floor: PlanFloor, view: PlanView) => Parts[K] | DrawNo | null } = {
  room: (room, { name, ...rest }) => withFields(room, given<PlanRoom>({ ...rest, name: name === undefined ? undefined : textOf(name) })),
  shape: (shape, { line, fill }) => withFields(shape, given<PlanShape>({ line, fill })),
  item: itemWith, door: doorWith, text: textWith,
};

/** Changes what a panel can set of a part. */
export function setPart<K extends Kind>(view: PlanView, floorId: string, part: { kind: K; id: string }, change: PartChange<K>, spots: SpotsOf): Drawn {
  const found = partIn(view, floorId, part);
  if (!found) return no('gone');
  const now = CHANGE[part.kind](found.part, change, found.floor, view);
  return typeof now === 'string' ? no(now) : replaced(view, found.floor, part.kind, found.part, now, spots);
}

const isCorner = (corner: number): corner is 0 | 1 | 2 | 3 => corner === 0 || corner === 1 || corner === 2 || corner === 3;

function outlineWith(outline: PlanOutline, corner: number, to: PlanPoint | 'add' | 'remove', floor: PlanFloor): PlanOutline | DrawNo {
  if (!('points' in outline) && typeof to !== 'string') {
    if (!isCorner(corner)) return 'gone';
    const { x, y, w, h, round } = outline;
    const box = boxOn(boxOf(pullCorner({ x, y, w, h, turn: 0 }, corner, onFloor(to, floor))), floor);
    const least = Math.min(round ?? 0, Math.floor(Math.min(box.w, box.h) / 2));
    return { ...box, ...(least > 0 ? { round: least } : {}) };
  }
  const points = cornersOf(outline);
  const [here, next] = [points[corner], points[(corner + 1) % points.length]];
  if (!here || !next) return 'gone';
  if (to === 'add') points.splice(corner + 1, 0, [Math.round((here[0] + next[0]) / 2), Math.round((here[1] + next[1]) / 2)]);
  else if (to === 'remove') points.splice(corner, 1);
  else points[corner] = onFloor(to, floor);
  return wrong(points) ?? { points };
}

/**
 * Puts a corner of a room, a shape or furniture somewhere else, or, of a room or a shape, puts one in the middle of the side
 * after it, or takes it away. A rectangle stays one while its corners are pulled. What has no corners stays as it is.
 */
export function setCorner(view: PlanView, floorId: string, part: PlanPart, corner: number, to: PlanPoint | 'add' | 'remove', spots: SpotsOf): Drawn {
  const { kind, id } = part;
  if (kind === 'room' || kind === 'shape') {
    const found = partIn(view, floorId, { kind, id });
    if (!found) return no('gone');
    const shape = outlineWith(found.part.shape, corner, to, found.floor);
    return typeof shape === 'string' ? no(shape) : replaced(view, found.floor, kind, found.part, { ...found.part, shape }, spots);
  }
  if (kind === 'item' && typeof to !== 'string') {
    const found = partIn(view, floorId, { kind, id });
    if (!found || !isCorner(corner)) return no('gone');
    const pulled = pullCorner(found.part, corner, onFloor(to, found.floor));
    return replaced(view, found.floor, kind, found.part, { ...pulled, ...boxOn(boxOf(pulled), found.floor) }, spots);
  }
  return partIn(view, floorId, part) ? { ok: true, view, part } : no('gone');
}

/**
 * Makes a room of a shape, or a shape of a room, with the same outline and the same id. `name`: that of the room. What a
 * shape cannot have, such as what a tap does, goes.
 */
export function swapKind(view: PlanView, floorId: string, { kind, id }: PlanPart, name: string, spots: SpotsOf): Drawn {
  const floor = floorIn(view, floorId);
  const without = <T extends { id: string }>(list: readonly T[]): T[] => list.filter((one) => one.id !== id);
  const shape = kind === 'shape' && floor?.shapes.find((one) => one.id === id);
  if (floor && shape) {
    if (floor.rooms.length >= PLAN_LIMITS.rooms) return no('rooms');
    const room: PlanRoom = { id, name: textOf(name), shape: shape.shape, ...(shape.line === 'dash' ? { dash: true } : {}) };
    return drawn(view, floor, { shapes: without(floor.shapes), rooms: [...floor.rooms, room] }, { kind: 'room', id }, spots);
  }
  const room = kind === 'room' && floor?.rooms.find((one) => one.id === id);
  if (!floor || !room) return no('gone');
  if (partsOn(floor) >= PLAN_LIMITS.parts) return no('count');
  // as the room looked: with a floor within its walls, or only a dashed line for what is outside
  const now: PlanShape = { id, shape: room.shape, ...(room.dash ? { line: 'dash' } : { line: 'wall', fill: true }) };
  return drawn(view, floor, { rooms: without(floor.rooms), shapes: [...floor.shapes, now] }, { kind: 'shape', id }, spots);
}

// ----- what goes along -----

const samePlace = (a: Opening, b: Opening): boolean => a.x1 === b.x1 && a.y1 === b.y1 && a.x2 === b.x2 && a.y2 === b.y2;

/** The doors of a floor after its walls changed. One that was moved itself in the same step stays where it was put. */
function doorsWith(before: PlanFloor, after: PlanFloor): PlanDoor[] {
  if (before.rooms === after.rooms && before.shapes === after.shapes) return after.doors;
  const stood = new Map(before.doors.map((door) => [door.id, door]));
  const waits = after.doors.filter((door) => { const was = stood.get(door.id); return was !== undefined && samePlace(was, door); });
  const moved = new Map(openingsWith(waits, wallsOf(before), wallsOf(after)).map((door) => [door.id, door]));
  const doors = after.doors.map((door) => moved.get(door.id) ?? door);
  return doors.every((door, i) => door === after.doors[i]) ? after.doors : doors;
}

/** Of every room, shape, door and window that has another outline now: what it was, and what it is. */
function outlinesWith(before: PlanFloor, after: PlanFloor): ReadonlyMap<string, PlanOutline> {
  const outlinesOf = (floor: PlanFloor): [part: string, outline: PlanOutline][] => [
    ...floor.rooms.map(({ id, shape }): [string, PlanOutline] => [`room ${id}`, shape]), ...floor.shapes.map(({ id, shape }): [string, PlanOutline] => [`shape ${id}`, shape]),
    ...floor.doors.map((door): [string, PlanOutline] => [`door ${door.id}`, doorArea(door, floor)]),
  ];
  const now = new Map(outlinesOf(after));
  const changed = new Map<string, PlanOutline>();
  for (const [part, outline] of outlinesOf(before)) {
    const to = now.get(part);
    const key = outlineKey(outline);
    if (to && outlineKey(to) !== key) changed.set(key, to);
  }
  return changed;
}

/**
 * What goes along with a change: the doors in a wall that moved, and every area that was the very outline of something that
 * has another now. `at`: only the places of the tiles that have others. Asked again after it was done, it changes nothing.
 */
export function settle(before: PlanView, after: PlanView, spots: SpotsOf): { view: PlanView; at?: SpotsOf } {
  const outlines = new Map<string, ReadonlyMap<string, PlanOutline>>();
  const floors = after.floors.map((floor) => {
    const was = floorIn(before, floor.id);
    if (!was || was === floor) return floor;
    const doors = doorsWith(was, floor);
    const settled = doors === floor.doors ? floor : { ...floor, doors };
    outlines.set(floor.id, outlinesWith(was, settled));
    return settled;
  });
  const at = Object.fromEntries(Object.entries(spots).flatMap(([tile, places]) => {
    const now = places.map((spot) => {
      const area = spot.area && outlines.get(spot.floor)?.get(outlineKey(spot.area));
      return area ? { ...spot, area } : spot;
    });
    return now.some((spot, i) => spot !== places[i]) ? [[tile, now]] : [];
  }));
  return {
    view: floors.every((floor, i) => floor === after.floors[i]) ? after : { ...after, floors },
    ...(Object.keys(at).length > 0 ? { at } : {}),
  };
}
