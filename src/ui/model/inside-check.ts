import { contrastOf, over, type Rgba } from '../../theme/legible';
import type { ShownDensity } from '../../theme/types';

/**
 * What measuring the inside of a tile or of the hero that own CSS draws found: everything in its place (`ok`), a control
 * too small to touch, outside the box, over another control or over the real state, or text that cannot be read. `low` is
 * a warning for the text of the house's own CSS; every other one but `ok` draws that kind of tile, or the hero, the plain
 * way.
 */
export type InsideFound = 'ok' | 'small' | 'outside' | 'over-control' | 'over-state' | 'unreadable' | 'low';
export const INSIDE_FOUND: readonly InsideFound[] = ['ok', 'low', 'small', 'outside', 'over-control', 'over-state', 'unreadable'];

/** A place on the screen, as `getBoundingClientRect` gives it. */
export interface Box { left: number; top: number; width: number; height: number }

/**
 * The area a control is touched in: at least `min`, around the middle of what is drawn. A slider only grows in height, for
 * its width is what it is dragged over, and so does what holds words. What is not drawn has none.
 */
export function touchBox(shown: Box, min: number, grows: 'both' | 'height' = 'both'): Box {
  if (shown.width <= 0 || shown.height <= 0) return shown;
  const width = grows === 'both' ? Math.max(shown.width, min) : shown.width;
  const height = Math.max(shown.height, min);
  return { left: shown.left - (width - shown.width) / 2, top: shown.top - (height - shown.height) / 2, width, height };
}

/** A box, the areas its controls are touched in, and the strip with the real state the dashboard draws over its inside. */
export interface Drawn { box: Box; controls: readonly Box[]; strip: Box | null }

/** Half a pixel: what a browser rounds is no fault. */
const ROUNDING = 0.5;

const right = (own: Box): number => own.left + own.width;
const bottom = (own: Box): number => own.top + own.height;
const isDrawn = (own: Box): boolean => own.width > 0 && own.height > 0;

/** How far two boxes lie over each other, in the direction where that is least; 0 when they do not. */
const overlap = (a: Box, b: Box): number => Math.max(0, Math.min(
  Math.min(right(a), right(b)) - Math.max(a.left, b.left),
  Math.min(bottom(a), bottom(b)) - Math.max(a.top, b.top),
));

/** How wrong a control is, in pixels, in one way: 0 is not at all. Over other controls it says so of each. */
type Fault = (own: Box, drawn: Drawn, min: number) => number[];

const FAULTS: readonly (readonly [InsideFound, Fault])[] = [
  ['small', (own, _drawn, min) => [Math.max(0, min - own.width, min - own.height)]],
  ['outside', (own, { box }) => [isDrawn(own) ? Math.max(0, box.left - own.left, box.top - own.top, right(own) - right(box), bottom(own) - bottom(box)) : 0]],
  ['over-control', (own, { controls }) => controls.map((other) => (other === own ? 0 : overlap(own, other)))],
  ['over-state', (own, { strip }) => [strip ? overlap(own, strip) : 0]],
];

/**
 * Whether every control can be touched: large enough, inside the box, over no other control and not over the real state.
 * Controls are the areas they are touched in (`touchBox`). The plain drawing of the same tile, with its controls in the
 * same order, says what is no fault of own CSS: only what is worse than there counts.
 */
export function checkControls(box: Box, controls: readonly Box[], strip: Box | null, min: number, plain?: Drawn): InsideFound {
  const drawn: Drawn = { box, controls, strip };
  for (const [found, fault] of FAULTS) {
    for (const [at, own] of controls.entries()) {
      const before = plain?.controls[at];
      const known = plain && before ? fault(before, plain, min) : [];
      if (fault(own, drawn, min).some((much, i) => much > (known[i] ?? 0) + ROUNDING)) return found;
    }
  }
  return 'ok';
}

// ----- a tile that is cut to a shape -----

type Point = readonly [x: number, y: number];
/** So many sides stand for a round corner. */
const ROUND = 16;

/** A box of this size with corners as round as this, or as its short side lets them be. */
function roundBox(width: number, height: number, asked: number): Point[] {
  const radius = Math.min(asked, width / 2, height / 2);
  const corners: readonly (readonly [x: number, y: number])[] = [[width - radius, radius], [width - radius, height - radius], [radius, height - radius], [radius, radius]];
  return corners.flatMap(([x, y], corner) => Array.from({ length: ROUND + 1 }, (_, at): Point => {
    const angle = (corner - 1 + at / ROUND) * (Math.PI / 2);
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)];
  }));
}

/**
 * What a `clip-path` leaves of a box of this size, as the points of a polygon. Only for how a tile is cut to a shape, a polygon
 * or the box itself with round corners; null for anything else.
 */
export function outlineOf(clip: string, width: number, height: number): Point[] | null {
  const round = /^inset\(0(?:px)? round (\d+(?:\.\d+)?)px\)$/.exec(clip);
  if (round) return roundBox(width, height, Number(round[1]));
  const points = /^polygon\(([^()]+)\)$/.exec(clip)?.[1]?.split(',').map((point) => point.trim().split(/\s+/).map((length, at) => {
    const [, far, unit] = /^(-?[\d.]+(?:e-?\d+)?)(px|%)$/.exec(length) ?? [];
    return unit === undefined ? Number.NaN : Number(far) * (unit === '%' ? (at === 0 ? width : height) / 100 : 1);
  }));
  return points?.every((point) => point.length === 2 && point.every(Number.isFinite)) ? (points as unknown as Point[]) : null;
}

/** Whether a line runs through the inside of a box. */
function runsThrough([ax, ay]: Point, [bx, by]: Point, own: Box): boolean {
  let [from, to] = [0, 1];
  for (const [ahead, room] of [[ax - bx, ax - own.left], [bx - ax, right(own) - ax], [ay - by, ay - own.top], [by - ay, bottom(own) - ay]] as const) {
    if (ahead === 0) {
      if (room <= 0) return false;
    } else if (ahead < 0) from = Math.max(from, room / ahead);
    else to = Math.min(to, room / ahead);
  }
  return from < to;
}

/** Whether all of a box lies within an outline. */
export function fitsIn(outline: readonly Point[], box: Box): boolean {
  const own: Box = { left: box.left + ROUNDING, top: box.top + ROUNDING, width: Math.max(0, box.width - 2 * ROUNDING), height: Math.max(0, box.height - 2 * ROUNDING) };
  const sides = outline.map((point, at): [Point, Point] => [point, outline[(at + 1) % outline.length]!]);
  if (sides.some(([a, b]) => runsThrough(a, b, own))) return false;
  // no line of it runs through the box: then it is within altogether, or not at all
  const passed = sides.filter(([a, b]) => (a[1] > own.top) !== (b[1] > own.top) && own.left < a[0] + ((own.top - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
  return passed.length % 2 === 1;
}

/** Text this many times as large as the text around it is large: it may stand out less. */
const LARGE_EM = 1.5;
const [ENOUGH, ENOUGH_LARGE, UNREADABLE] = [4.5, 3, 3];
/** What may lie beneath the last layer when that can be seen through. */
const UNKNOWN: readonly Rgba[] = [{ r: 0, g: 0, b: 0, a: 1 }, { r: 1, g: 1, b: 1, a: 1 }];

/**
 * Whether a text can be read on the layers beneath it, given from the top down. Too little is a warning; a name or a
 * state that can hardly be read at all is more than that when the CSS is not the house's own. A value never is.
 */
export function checkText(text: { colour: Rgba; em: number; value?: boolean }, behind: readonly Rgba[], house: boolean): InsideFound {
  const ratio = Math.min(...UNKNOWN.map((page) => {
    const ground = behind.reduceRight((under, layer) => over(layer, under), page);
    return contrastOf(over(text.colour, ground), ground);
  }));
  if (!house && !text.value && ratio < UNREADABLE) return 'unreadable';
  return ratio < (text.em >= LARGE_EM ? ENOUGH_LARGE : ENOUGH) ? 'low' : 'ok';
}

/** Under what an outcome is remembered: the key of the CSS (without a space in it), and everything that makes a tile lie another way. */
export function checkKey(parts: { css: string; density: ShownDensity; kind: string; size: string }): string {
  return `${parts.css} ${parts.density} ${parts.kind} ${parts.size}`;
}

/** What only holds for the colours it was measured in: in the light, or once the theme was mended, the same text can be read. */
const OF_COLOURS: readonly InsideFound[] = ['low', 'unreadable'];
const inColours = (colours: string): string => (colours === '' ? '' : ` ${colours}`);

/**
 * Under what an outcome is kept: the key it was measured under, and for text with the colours it was measured in (a short
 * name for them, without a space). A tile only knows the first: what is shown decides which of the rest holds.
 */
export const keptUnder = (key: string, found: InsideFound, colours: string): string => (OF_COLOURS.includes(found) ? key + inColours(colours) : key);

/** Fine, a warning, or drawn the plain way. */
const weight = (found: InsideFound): number => (found === 'ok' ? 0 : found === 'low' ? 1 : 2);

/** What one tile tells of all it measured: the worst, and of two as bad the first. */
export const worstOf = (found: readonly InsideFound[]): InsideFound => found.reduce((worst, own) => (weight(own) > weight(worst) ? own : worst), 'ok');

/** What was found of a kind of tile (or of `hero`). */
export interface InsideOutcome { kind: string; found: InsideFound }
/** By the key it was measured under, the oldest first. What is fine is not in it. */
export type InsideOutcomes = ReadonlyMap<string, InsideOutcome>;
export const MAX_OUTCOMES = 200;

/**
 * What is known with what was reported since. Of one key the worst stands: a tile that is on, or one with a longer name,
 * shares it with others. The same object when it says nothing new.
 */
export function withFound(known: InsideOutcomes, reports: readonly (InsideOutcome & { key: string })[]): InsideOutcomes {
  const next = new Map(known);
  let changed = false;
  for (const { key, kind, found } of reports) {
    if (weight(found) <= weight(next.get(key)?.found ?? 'ok')) continue;
    next.set(key, { kind, found });
    changed = true;
  }
  if (!changed) return known;
  for (const key of next.keys()) {
    if (next.size <= MAX_OUTCOMES) break;
    next.delete(key);
  }
  return next;
}

/** What stands of this CSS in these colours, by the key a tile knows; none without CSS. */
function ofNow(known: InsideOutcomes, css: string, colours: string): [key: string, own: InsideOutcome][] {
  if (css === '') return [];
  const start = `${css} `;
  const end = inColours(colours);
  return [...known].flatMap(([key, own]): [string, InsideOutcome][] => {
    if (!key.startsWith(start)) return [];
    if (!OF_COLOURS.includes(own.found)) return [[key, own]];
    return key.endsWith(end) ? [[key.slice(0, key.length - end.length), own]] : [];
  });
}

/** The keys under which this CSS draws nothing itself in these colours, on this device. */
export function fellOf(known: InsideOutcomes, css: string, colours = ''): Set<string> {
  return new Set(ofNow(known, css, colours).filter(([, { found }]) => weight(found) === 2).map(([key]) => key));
}

/** What was found of this CSS in these colours, a warning too: what whoever writes it wants to know. */
export function foundOf(known: InsideOutcomes, css: string, colours = ''): InsideOutcome[] {
  return ofNow(known, css, colours).map(([, own]) => own);
}
