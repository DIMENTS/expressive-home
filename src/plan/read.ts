import type { CapRef, TileSpec } from '../dashboard/types';
import { assetName } from '../files/resolve';
import { valueTextOf } from '../value-text/types';
import { bytesOf, planBytes } from './size';
import {
  ITEM_KINDS, PLAN_LIMITS, PLAN_SIDE,
  type PlanDoor, type PlanFloor, type PlanGround, type PlanItem, type PlanOutline, type PlanPoint, type PlanRoom, type PlanRoomTap, type PlanShape, type PlanSpot, type PlanText, type PlanView,
} from './types';

// What is stored or comes from a file, checked part by part: what is wrong falls away, and what is left can be drawn.
// Reading the outcome again gives the same, letter by letter.

/** The readers of the layout itself, handed in so that neither file needs the other. */
export interface PlanReaders { id(raw: unknown): string | null; tap(raw: unknown): PlanRoomTap | undefined; contact(raw: unknown): CapRef | undefined }

/** The least the short side of a floor can be, so that there is something to draw on. */
const NARROW = 100;
/** The most and the least that can be seen of what lies under the rooms. */
const OPACITY = { most: 1, least: 0.1 } as const;

type Obj = Record<string, unknown>;
const isRecord = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const oneOf = <T>(all: readonly T[], value: unknown): T | undefined => all.find((one) => one === value);
/** `{ [key]: value }`, or nothing without a value. */
const field = <K extends string, T>(key: K, value: T | null | undefined): { [key in K]?: T } => (value === null || value === undefined ? {} : { [key]: value } as { [key in K]?: T });

/** The first `most` of a list that can be read. */
function take<T>(raw: unknown, most: number, read: (entry: Obj) => T | null): T[] {
  const taken: T[] = [];
  for (const entry of list(raw)) {
    if (taken.length >= most) break;
    const one = isRecord(entry) ? read(entry) : null;
    if (one !== null) taken.push(one);
  }
  return taken;
}

/** A name or a text as it is stored. */
export const textOf = (raw: unknown): string => (typeof raw === 'string' ? [...raw.trim()].slice(0, PLAN_LIMITS.text).join('').trim() : '');

/** A floor as something to put things on. `scale`: how many units one of its own is, for a floor of another size. */
interface Ground { w: number; h: number; scale: number }

function groundOf(raw: Obj): Ground | null {
  const [w, h] = [raw['w'], raw['h']];
  if (typeof w !== 'number' || typeof h !== 'number' || !(w > 0) || !(h > 0)) return null;
  const scale = PLAN_SIDE / Math.max(w, h);
  const side = (own: number): number => Math.min(PLAN_SIDE, Math.max(NARROW, Math.round(own * scale)));
  return Number.isFinite(scale) && scale > 0 ? { w: side(w), h: side(h), scale } : null;
}

const measured = (raw: unknown, { scale }: Ground): number | null => {
  const units = typeof raw === 'number' ? Math.round(raw * scale) : NaN;
  return Number.isFinite(units) ? units : null;
};
/** A number of units from 0 to the edge; -0 is 0. */
const within = (units: number | null, edge: number): number | null => (units === null ? null : Math.min(edge, Math.max(0, units)) || 0);

function pointOf(x: unknown, y: unknown, ground: Ground): PlanPoint | null {
  const [across, down] = [within(measured(x, ground), ground.w), within(measured(y, ground), ground.h)];
  return across === null || down === null ? null : [across, down];
}

/** A rectangle, cut off at the edges; null when nothing of it is left. */
function boxOf(raw: Obj, ground: Ground): { x: number; y: number; w: number; h: number } | null {
  const [x, y, w, h] = ['x', 'y', 'w', 'h'].map((key) => measured(raw[key], ground));
  if (x == null || y == null || w == null || h == null) return null;
  const [left, top, right, bottom] = [within(x, ground.w)!, within(y, ground.h)!, within(x + w, ground.w)!, within(y + h, ground.h)!];
  return right > left && bottom > top ? { x: left, y: top, w: right - left, h: bottom - top } : null;
}

function outlineOf(raw: unknown, ground: Ground): PlanOutline | null {
  if (!isRecord(raw)) return null;
  if (raw['points'] === undefined) {
    const box = boxOf(raw, ground);
    const round = box && Math.min(measured(raw['round'], ground) ?? 0, Math.floor(Math.min(box.w, box.h) / 2));
    return box && { ...box, ...(round && round > 0 ? { round } : {}) };
  }
  const corners = list(raw['points']);
  if (corners.length < 3 || corners.length > PLAN_LIMITS.corners) return null;
  const points = corners.map((corner) => (Array.isArray(corner) ? pointOf(corner[0], corner[1], ground) : null)).filter((point): point is PlanPoint => point !== null);
  // a corner that cannot be read makes it another shape
  return points.length === corners.length && points.some(([x, y]) => x !== points[0]![0] || y !== points[0]![1]) ? { points } : null;
}

const libraryFile = (raw: unknown): string | null => (typeof raw === 'string' && assetName(raw) !== null ? raw : null);

function underlayOf(raw: unknown): PlanGround | null {
  const file = isRecord(raw) ? libraryFile(raw['file']) : null;
  if (!isRecord(raw) || file === null) return null;
  const darkFile = libraryFile(raw['darkFile']);
  const dark = oneOf(['other', 'invert', 'dim', 'keep'] as const, raw['dark']) ?? 'keep';
  const opacity = typeof raw['opacity'] === 'number' && !Number.isNaN(raw['opacity']) ? raw['opacity'] : OPACITY.most;
  return {
    file, fit: raw['fit'] === 'cover' ? 'cover' : 'contain', opacity: Math.round(Math.min(OPACITY.most, Math.max(OPACITY.least, opacity)) * 100) / 100,
    // those two show a file of their own
    dark: darkFile === null && (dark === 'other' || dark === 'invert') ? 'keep' : dark,
    ...field('darkFile', darkFile),
  };
}

/** Every id once: a second one gets a number after it, always the same one. None of `known` is given to another. */
function onlyOnce(known: readonly string[]): (id: string) => string {
  const kept = new Set(known);
  const given = new Set<string>();
  let number = 1;
  return (id) => {
    let own = id;
    while (given.has(own) || (own !== id && kept.has(own))) own = `${id.slice(0, 100)}-${(number += 1)}`;
    given.add(own);
    return own;
  };
}

interface Around { ground: Ground; readers: PlanReaders; ownId(id: string): string; /** The id of another floor that is there, or null. */ floor(raw: unknown): string | null }

function roomOf(raw: Obj, id: string, { ground, readers }: Around): PlanRoom | null {
  const shape = outlineOf(raw['shape'], ground);
  return shape && {
    id, name: textOf(raw['name']), ...field('zone', readers.id(raw['zone'])), shape,
    ...(raw['dash'] === true ? { dash: true } : {}), ...field('tap', readers.tap(raw['tap'])), ...(raw['floorTap'] === true ? { floorTap: true } : {}),
  };
}

function shapeOf(raw: Obj, id: string, { ground }: Around): PlanShape | null {
  const shape = outlineOf(raw['shape'], ground);
  const line = oneOf(['wall', 'thin', 'dash'] as const, raw['line']);
  return shape && line ? { id, shape, line, ...(raw['fill'] === true ? { fill: true } : {}) } : null;
}

function itemOf(raw: Obj, id: string, { ground, floor }: Around): PlanItem | null {
  const box = boxOf(raw, ground);
  const kind = oneOf(ITEM_KINDS, raw['kind']);
  return box && kind ? { id, kind, ...box, turn: oneOf([90, 180, 270] as const, raw['turn']) ?? 0, ...(kind === 'stairs' ? field('to', floor(raw['to'])) : {}) } : null;
}

function doorOf(raw: Obj, id: string, { ground, readers, floor }: Around): PlanDoor | null {
  const [from, to] = [pointOf(raw['x1'], raw['y1'], ground), pointOf(raw['x2'], raw['y2'], ground)];
  const kind = oneOf(['door', 'window'] as const, raw['kind']);
  if (!kind || !from || !to || (from[0] === to[0] && from[1] === to[1])) return null;
  return {
    id, kind, x1: from[0], y1: from[1], x2: to[0], y2: to[1], hinge: raw['hinge'] === 'end' ? 'end' : 'start', side: raw['side'] === -1 ? -1 : 1,
    ...field('contact', readers.contact(raw['contact'])), ...field('to', floor(raw['to'])),
  };
}

const sizeOf = (raw: unknown): 'small' | 'large' | undefined => oneOf(['small', 'large'] as const, raw);

function wordsOf(raw: Obj, id: string, { ground }: Around): PlanText | null {
  const at = pointOf(raw['x'], raw['y'], ground);
  const text = textOf(raw['text']);
  return at && text !== '' ? { id, x: at[0], y: at[1], text, ...field('size', sizeOf(raw['size'])) } : null;
}

function floorOf(raw: Obj, id: string, around: Around): PlanFloor {
  const { ground, readers, ownId } = around;
  let left: number = PLAN_LIMITS.parts;
  const partsOf = <T extends { id: string }>(key: string, read: (entry: Obj, id: string, around: Around) => T | null, most: number): T[] => take(raw[key], most, (entry) => {
    const known = readers.id(entry['id']);
    const part = known === null ? null : read(entry, known, around);
    // only a part that stays takes an id
    return part && { ...part, id: ownId(part.id) };
  });
  const counted = <T extends { id: string }>(key: string, read: (entry: Obj, id: string, around: Around) => T | null): T[] => {
    const parts = partsOf(key, read, left);
    left -= parts.length;
    return parts;
  };
  return {
    id, name: textOf(raw['name']), w: ground.w, h: ground.h, ...field('ground', underlayOf(raw['ground'])),
    rooms: partsOf('rooms', roomOf, PLAN_LIMITS.rooms), shapes: counted('shapes', shapeOf), items: counted('items', itemOf), doors: counted('doors', doorOf), texts: counted('texts', wordsOf),
  };
}

/** The floors of a plan as it came, with their size, as far as they are kept. */
const groundsOf = (raw: Obj, readers: PlanReaders): { raw: Obj; id: string; ground: Ground }[] => take(raw['floors'], PLAN_LIMITS.floors, (floor) => {
  const id = readers.id(floor['id']);
  const ground = groundOf(floor);
  return id === null || ground === null ? null : { raw: floor, id, ground };
});

/** A floor plan, or null without a floor. It can still weigh more than a plan may: that is for `fitPlan`. */
export function readPlan(raw: unknown, readers: PlanReaders): PlanView | null {
  if (!isRecord(raw)) return null;
  const found = groundsOf(raw, readers);
  if (found.length === 0) return null;
  const ownId = onlyOnce(found.map(({ id }) => id));
  const floors = found.map((floor) => ({ ...floor, id: ownId(floor.id) }));
  return {
    floors: floors.map(({ raw: floor, id, ground }) => floorOf(floor, id, { ground, readers, ownId, floor: (to) => floors.find((other) => other.id === to && other.id !== id)?.id ?? null })),
    ...(raw['turn'] === 'never' ? { turn: 'never' } : {}),
  };
}

/**
 * The places of one tile on this plan, at most four; none on a floor that is not there, and none at all for a widget.
 * `was`: the plan as it came, whose floors can have had another size; absent, the places are in units of the plan itself.
 */
export function readSpots(raw: unknown, plan: PlanView, spec: TileSpec, readers: PlanReaders, was?: unknown): PlanSpot[] | undefined {
  if (spec.kind === 'widget') return undefined;
  const before = isRecord(was) ? groundsOf(was, readers) : [];
  const spots = take(raw, PLAN_LIMITS.spots, (entry): PlanSpot | null => {
    const floor = plan.floors.find(({ id }) => id === entry['floor']);
    const look = oneOf(['dot', 'icon', 'area', 'value'] as const, entry['look']);
    if (!floor || !look) return null;
    const ground = { w: floor.w, h: floor.h, scale: before.find(({ id }) => id === floor.id)?.ground.scale ?? 1 };
    const at = pointOf(entry['x'], entry['y'], ground);
    const area = look === 'area' ? outlineOf(entry['area'], ground) : null;
    return at && {
      floor: floor.id, x: at[0], y: at[1], look: look === 'area' && !area ? 'icon' : look,
      ...field('size', sizeOf(entry['size'])), ...field('text', oneOf(['value', 'both', 'none'] as const, entry['text'])), ...(entry['glow'] === false ? { glow: false } : {}),
      ...field('strip', stripOf(entry['strip'], ground)), ...field('area', area), ...field('label', valueTextOf(entry['label'], 'plan')),
    };
  });
  return spots.length > 0 ? spots : undefined;
}

function stripOf(raw: unknown, ground: Ground): PlanSpot['strip'] | null {
  if (!isRecord(raw)) return null;
  const turn = raw['turn'] === 90 ? 90 : 0;
  const length = within(measured(raw['length'], ground), turn === 90 ? ground.h : ground.w);
  return length ? { length, turn } : null;
}

/** What goes when a plan is too large, in this order; the drawing underneath and the places of the tiles stay. */
const GOES = ['texts', 'shapes', 'items', 'doors', 'rooms'] as const;

/** A place with no more than what is needed to stand there. */
const bareSpot = ({ area: _area, label: _label, ...spot }: PlanSpot): PlanSpot => (spot.look === 'area' ? { ...spot, look: 'icon' } : spot);

/**
 * A plan with the places of its tiles that weighs no more than a plan may; the same when it already does. What goes, goes
 * from the end: the texts of the last floor first. The dashboard itself refuses what does not fit, so this is for a file
 * from elsewhere. Null when even the places alone are too much. `bytes`: what it weighs, when that is known already.
 */
export function fitPlan(view: PlanView, spots: readonly (readonly PlanSpot[])[], bytes = planBytes(view, spots)): { view: PlanView; spots: readonly (readonly PlanSpot[])[] } | null {
  let over = bytes - PLAN_LIMITS.bytes;
  if (over <= 0) return { view, spots };
  const floors = view.floors.map((floor) => ({ ...floor }));
  for (const kind of GOES) {
    for (const floor of [...floors].reverse()) {
      const parts: { id: string }[] = [...floor[kind]];
      // the comma before it goes along, except that of the first
      while (over > 0 && parts.length > 0) over -= bytesOf(parts.pop()) + (parts.length > 0 ? 1 : 0);
      Object.assign(floor, { [kind]: parts });
    }
  }
  const less = { ...view, floors };
  if (over <= 0) return { view: less, spots };
  const bare = spots.map((places) => places.map(bareSpot));
  return planBytes(less, bare) <= PLAN_LIMITS.bytes ? { view: less, spots: bare } : null;
}
