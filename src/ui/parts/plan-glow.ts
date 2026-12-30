import { css, nothing, svg, type SVGTemplateResult } from 'lit';
import { ref } from 'lit/directives/ref.js';
import type { LampColour, LampLight } from '../../controls/light-colour';
import { boxAround, overlap, roomAt, within } from '../../plan/geometry';
import type { PlanOutline, PlanPoint, PlanRoom, PlanSpot } from '../../plan/types';
import { pixels } from '../pixels';

// How the light of a lamp is drawn on a floor plan: nothing else knows that it is a gradient, and that a clip ends it at the walls.

/** A lamp that shines, on its place in units. */
export interface GlowLamp { x: number; y: number; light: LampLight; strip: PlanSpot['strip'] | null }

const round = (value: number): number => Math.round(value * 100) / 100;

/** The colour of a light: a hue as full as it is, or white between the warm and the cool one of the theme. */
export function lampColour(colour: LampColour): string {
  if (colour.kind === 'white') return `color-mix(in srgb, var(--plan-glow-warm) ${round(colour.warmth * 100)}%, var(--plan-glow-cool))`;
  return `hsl(${round(colour.hue * 360)} 100% ${round(100 - 50 * colour.saturation)}%)`;
}

/** A shape as the path of an svg, in units. Lines that cross each other leave a hole, as when a place is looked up in it. */
export function outlineOf(shape: PlanOutline): string {
  if ('points' in shape) return `M${shape.points.map(([x, y]) => `${x} ${y}`).join('L')}Z`;
  const { x, y, w, h } = shape;
  const [right, bottom, r] = [round(x + w), round(y + h), round(Math.min(shape.round ?? 0, w / 2, h / 2))];
  if (!(r > 0)) return outlineOf({ points: [[x, y], [right, y], [right, bottom], [x, bottom]] });
  const corner = (cornerX: number, cornerY: number): string => `A${r} ${r} 0 0 1 ${round(cornerX)} ${round(cornerY)}`;
  return `M${round(x + r)} ${y}H${round(right - r)}${corner(right, y + r)}V${round(bottom - r)}${corner(right - r, bottom)}H${round(x + r)}${corner(x, bottom - r)}V${round(y + r)}${corner(x + r, y)}Z`;
}

/** How far and how strong a lamp shines, as a share of one that is fully on: a weak one can still be seen. */
const shareOf = ({ strength }: LampLight): number => round(0.4 + 0.6 * strength);

/** Values for one element, through the CSSOM: a template may hold no style of its own. */
export const put = (values: Readonly<Record<string, string>>) => ref((element) => {
  for (const [name, value] of Object.entries(values)) (element as SVGElement | undefined)?.style.setProperty(name, value);
});

const cornersOf = (shape: PlanOutline): readonly PlanPoint[] => {
  if ('points' in shape) return shape.points;
  const { x, y, w, h } = shape;
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
};
const slants = (corners: readonly PlanPoint[]): boolean => corners.some(([x, y], i) => { const [nextX, nextY] = corners[(i + 1) % corners.length]!; return x !== nextX && y !== nextY; });
/** Halfway between each two lines that something begins or ends on. */
const between = (lines: readonly number[]): number[] => [...new Set(lines)].sort((a, b) => a - b).flatMap((line, i, all) => (i === 0 ? [] : [(all[i - 1]! + line) / 2]));

/** Whether two rooms lie over each other, and not only beside or around: one with a slanting wall also when it comes close to that. */
function liesOver(room: PlanOutline, other: PlanOutline): boolean {
  if (!overlap(boxAround(room), boxAround(other))) return false;
  const corners = [...cornersOf(room), ...cornersOf(other)];
  if (slants(cornersOf(room)) || slants(cornersOf(other))) return true;
  const across = between(corners.map(([x]) => x));
  return between(corners.map(([, y]) => y)).some((y) => across.some((x) => within(room, [x, y]) && within(other, [x, y])));
}

/** The rooms that lie over this one of them. One in dashes has no walls, and shows what is under it. */
export const roomsOver = (room: PlanRoom, rooms: readonly PlanRoom[]): PlanRoom[] => rooms.slice(rooms.indexOf(room) + 1).filter(({ shape, dash }) => !dash && liesOver(room.shape, shape));

/** What ends the light in a room that another lies over: in the first of two shapes this is only where the other is not. */
const without = (shape: PlanOutline, other: PlanOutline): string => `${outlineOf(shape)}${outlineOf(other)}`;

/** What is drawn within a room, only where none of these others is. Each is a clip of its own, by that name with a number: two of them can lie over each other as well. */
export const besides = (drawn: SVGTemplateResult, room: PlanRoom, over: readonly PlanRoom[], name: string): SVGTemplateResult =>
  svg`<defs>${over.map(({ shape }, i) => svg`<clipPath id=${`${name}-${i + 1}`}><path d=${without(room.shape, shape)}></path></clipPath>`)}</defs>${over.reduce((inside, _, i) => svg`<g clip-path="url(#${name}-${i + 1})">${inside}</g>`, drawn)}`;

/**
 * The glow of these lamps, in units and for in the svg of a floor: each ends at the walls of its room and at those of the
 * rooms that lie over it, and one outside every room at the edge of the floor. `ids`: a name that no other drawing of the
 * page has.
 */
export function renderGlow(lamps: readonly GlowLamp[], rooms: readonly PlanRoom[], ids: string): SVGTemplateResult | typeof nothing {
  if (lamps.length === 0) return nothing;
  const lit = lamps.map((lamp, i) => ({ ...lamp, id: `${ids}-glow-${i + 1}`, room: roomAt(rooms, [lamp.x, lamp.y]) }));
  const cut = rooms.flatMap((room, i) => {
    if (!lit.some((lamp) => lamp.room === room)) return [];
    const id = `${ids}-room-${i + 1}`;
    const over = roomsOver(room, rooms);
    // each in a clip of its own, for two of them can lie over each other as well
    return [{ room, clips: [{ id, d: outlineOf(room.shape) }, ...over.map(({ shape }, j) => ({ id: `${id}-${j + 1}`, d: without(room.shape, shape) }))] }];
  });
  const glows = (of: PlanRoom | null) => lit.filter(({ room }) => room === of).map(({ id, x, y, light, strip }) => {
    const half = strip ? strip.length / 2 : 0;
    const [across, down] = strip?.turn === 90 ? [0, half] : [half, 0];
    return svg`<ellipse class=${strip ? 'glow strip' : 'glow'} cx=${x} cy=${y} fill="url(#${id})"
      ${put({ '--_share': String(shareOf(light)), '--_across': pixels(across), '--_down': pixels(down) })}></ellipse>`;
  });
  return svg`<defs>${lit.map(({ id, light }) => {
    const colour = put({ 'stop-color': lampColour(light.colour) });
    return svg`<radialGradient id=${id}><stop offset="0" ${colour}></stop><stop offset="1" stop-opacity="0" ${colour}></stop></radialGradient>`;
  })}${cut.flatMap(({ clips }) => clips.map(({ id, d }) => svg`<clipPath id=${id}><path d=${d}></path></clipPath>`))}</defs>
  ${cut.map(({ room, clips }) => clips.reduce<unknown>((inside, { id }) => svg`<g clip-path="url(#${id})">${inside}</g>`, glows(room)))}<g>${glows(null)}</g>`;
}

/** For whoever draws the glow in its shadow root: its host has a `mode`. */
export const glowStyles = css`
  :host { --_glow: var(--plan-glow-strength); }
  :host([mode="dark"]) { --_glow: var(--plan-glow-strength-dark); }
  clipPath path { clip-rule: evenodd; }
  .glow { --_reach: calc(var(--plan-glow-radius) * var(--_share)); rx: var(--_reach); ry: var(--_reach); opacity: calc(var(--_glow) * var(--_share)); }
  /* a line of light shines half as far to its sides, and as much past its ends */
  .glow.strip { rx: calc(var(--_reach) / 2 + var(--_across)); ry: calc(var(--_reach) / 2 + var(--_down)); }
`;
