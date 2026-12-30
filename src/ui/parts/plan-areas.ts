import { css, html, svg, type TemplateResult } from 'lit';
import { guard } from 'lit/directives/guard.js';
import { repeat } from 'lit/directives/repeat.js';
import { areaFills, doorArea, outlineKey, type AreaFill } from '../../plan/area';
import { boxAround } from '../../plan/geometry';
import { surfaceOf } from '../../plan/pen';
import type { PlanFloor, PlanOutline, PlanPoint, PlanRoom } from '../../plan/types';
import { cornersOf } from '../../plan/walls';
import type { PointView } from '../model/plan-view';
import { besides, lampColour, outlineOf, put, roomsOver } from './plan-glow';

// How an area that takes the colour of a device is drawn on a floor plan: nothing else knows what is a fill, a line or
// something that comes and goes over the picture.

/** So many lines make a rounded corner where only corners can be said. */
const ROUND_STEPS = 6;

/** The corners of an outline, with those that are rounded off as a row of small ones. */
function edgeOf(shape: PlanOutline): readonly PlanPoint[] {
  const r = 'points' in shape ? 0 : Math.min(shape.round ?? 0, shape.w / 2, shape.h / 2);
  if ('points' in shape || !(r > 0)) return cornersOf(shape);
  const { x, y, w, h } = shape;
  const [left, top, right, bottom] = [x + r, y + r, x + w - r, y + h - r];
  // clockwise from the top left, each as the way its circle goes there
  return ([[left, top, 2], [right, top, 3], [right, bottom, 0], [left, bottom, 1]] as const).flatMap(([midX, midY, quarter]) =>
    Array.from({ length: ROUND_STEPS + 1 }, (_, i): PlanPoint => {
      const angle = ((quarter + i / ROUND_STEPS) * Math.PI) / 2;
      return [midX + r * Math.cos(angle), midY + r * Math.sin(angle)];
    }));
}

const share = (part: number, of: number): string => `${Math.round((part / of) * 10000) / 100}%`;

/** Where an area lies in the picture of its floor and how it is cut out of that, all in parts of it: so it grows along with it. */
function cutOf(area: PlanOutline, { w, h }: PlanFloor, turned: boolean): Record<string, string> {
  const upright = ([x, y]: PlanPoint): PlanPoint => (turned ? [h - y, x] : [x, y]);
  const [wide, high] = turned ? [h, w] : [w, h];
  const points = edgeOf(area).map(upright);
  const box = boxAround({ points });
  const corners = points.map(([x, y]) => `${share(x - box.x, box.w)} ${share(y - box.y, box.h)}`);
  return { left: share(box.x, wide), top: share(box.y, high), width: share(box.w, wide), height: share(box.h, high), 'clip-path': `polygon(evenodd, ${corners.join(', ')})` };
}

const colourOf = ({ light }: AreaFill): Record<string, string> => (light ? { '--_colour': lampColour(light.colour), '--_share': String(light.strength) } : {});

/** By floor, the outlines of its doors and windows, which only change with the floor. */
const openings = new WeakMap<PlanFloor, ReadonlySet<string>>();
function isOpening(floor: PlanFloor, key: string): boolean {
  const known = openings.get(floor) ?? new Set(floor.doors.map((door) => outlineKey(doorArea(door, floor))));
  openings.set(floor, known);
  return known.has(key);
}

/** By floor and by outline, its rooms that others lie over, and those others: light ends at their walls. */
const covered = new WeakMap<PlanFloor, ReadonlyMap<string, { room: PlanRoom; over: PlanRoom[] }>>();
function coveredIn(floor: PlanFloor): ReadonlyMap<string, { room: PlanRoom; over: PlanRoom[] }> {
  const known = covered.get(floor) ?? new Map(floor.rooms.flatMap((room) => {
    const over = roomsOver(room, floor.rooms);
    return over.length > 0 ? [[outlineKey(room.shape), { room, over }] as const] : [];
  }));
  covered.set(floor, known);
  return known;
}

/** All of the picture of a floor but that room. */
function allBut({ shape }: PlanRoom, { w, h }: PlanFloor, turned: boolean): string {
  const corners = edgeOf(shape).map(([x, y]) => (turned ? `${share(h - y, h)} ${share(x, w)}` : `${share(x, w)} ${share(y, h)}`));
  const start = '0% 0%';
  return `polygon(evenodd, ${[start, '100% 0%', '100% 100%', '0% 100%', start, ...corners, corners[0]!, start].join(', ')})`;
}

/** `under`: what lies under the lines of the floor; `over`: what those would hide, in the same svg; `beats`: what comes and goes over the svg. */
export interface DrawnAreas { under: unknown; over: unknown; beats: unknown }

/**
 * The areas of a floor in the colour of what these points stand for. `turned`: the picture lies on its side. `moves`: where
 * there is movement the area beats; without it that is only filled. `ids`: a name that no other drawing of the page has. Each
 * is drawn again only when something of it changes.
 */
export function renderAreas(points: readonly PointView[], floor: PlanFloor, turned: boolean, moves: boolean, ids: string): DrawnAreas {
  const sources = points.flatMap(({ id, area, light, fills, pulse, tone }) => (area ? [{ pointId: id, area, light, on: fills, pulse, away: tone === 'away', alarm: tone === 'alarm' }] : []));
  // one that lies within another is smaller, and stays in sight over that
  const areas = areaFills(sources).map((one) => ({ ...one, size: surfaceOf(cornersOf(one.area)) })).sort((a, b) => b.size - a.size);
  const each = (some: readonly AreaFill[], draw: (fill: AreaFill) => TemplateResult) =>
    repeat(some, ({ key }) => key, (fill) => guard([fill.look, fill.light && JSON.stringify(fill.light), floor, turned], () => draw(fill)));
  const isDoor = ({ key }: AreaFill): boolean => isOpening(floor, key);
  const fill = (one: AreaFill) => svg`<path class=${`area ${one.look}${isDoor(one) ? ' opening' : ''}`} d=${outlineOf(one.area)} ${put(colourOf(one))}></path>`;
  const beside = (one: AreaFill) => {
    const under = coveredIn(floor).get(one.key);
    return under ? besides(fill(one), under.room, under.over, `${ids}-area-${floor.rooms.indexOf(under.room) + 1}`) : fill(one);
  };
  const beat = (one: AreaFill) => (coveredIn(floor).get(one.key)?.over ?? []).reduce<TemplateResult>((inside, room) => html`<div class="beside" ${put({ 'clip-path': allBut(room, floor, turned) })}>${inside}</div>`,
    html`<div class=${`beat ${one.look}`} ${put({ ...colourOf(one), ...cutOf(one.area, floor, turned) })}></div>`);
  const [filled, away] = [areas.filter(({ look }) => look !== 'away'), areas.filter(({ look }) => look === 'away')];
  return {
    under: each(filled.filter((one) => !isDoor(one)), beside),
    // a door would hide its own area, and the edge of a room the dashes of what cannot be reached
    over: svg`${each(filled.filter(isDoor), fill)}${each(away, ({ area }) => svg`<path class="rim" d=${outlineOf(area)}></path>`)}`,
    beats: each(moves ? filled.filter(({ pulse }) => pulse) : [], beat),
  };
}

/** For whoever draws the areas in its shadow root: what the zoom divides lines by is said there. */
export const areaStyles = css`
  .area.on { fill: var(--plan-area-on); }
  /* it lies on a wall and is hardly wider than that, so it is told by its edge */
  .area.on.opening { stroke: var(--plan-open); stroke-width: calc(var(--plan-line-width) / var(--_zoom, 1)); }
  .area.light { fill: var(--_colour); opacity: calc(var(--plan-area-least) + (var(--plan-area-most) - var(--plan-area-least)) * var(--_share)); }
  .rim { stroke: var(--plan-ring); stroke-width: calc(var(--plan-area-away-width) / var(--_zoom, 1)); stroke-dasharray: var(--_dash, var(--plan-dash)); opacity: var(--tile-unavailable-opacity); }
  /* over its fill, which stays: what is left of it where nothing moves still says that there is movement */
  .beside { position: absolute; inset: 0; }
  .beat { --_most: 1; position: absolute; background: var(--plan-area-on); opacity: 0; animation: beat var(--plan-pulse) infinite; }
  .beat.light { --_most: calc(var(--plan-area-least) + (var(--plan-area-most) - var(--plan-area-least)) * var(--_share)); background: var(--_colour); }
  @keyframes beat {
    40% { opacity: var(--_most); }
    to { opacity: 0; }
  }
`;
