import { themePixels } from '../theme-pixels';

// Where things are on a round dial, in points from the upper left corner of its square. It fills from the lower left over
// the top to the lower right and is open below. Everything here is in fractions of its travel, 0 to 1; the value of a
// device at a fraction, with its range and its steps, comes from `slider-math.ts`, as for a slider.

/** How far a dial goes round, and the opening below it, as angles. */
const TRAVEL = 1.5 * Math.PI;
const START = -0.75 * Math.PI;
/** Once all the way round, opening and all, in fractions of the travel. */
const ROUND = (2 * Math.PI) / TRAVEL;

const within = (fraction: number): number => (Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0);
/** The middle of the line, which lies wholly within the square. */
const radiusOf = (size: number, track: number): number => (size - track) / 2;

/**
 * The fraction a finger points at, wherever it is, for a dial that was at `before`. It goes there the shortest way round
 * and never over the opening: a full dial stays full and an empty one empty, however far the finger jumps. For a tap,
 * which comes from nowhere, `before` is a half: then the finger is where it is, and in the opening the nearest end counts.
 */
export function fractionAt(x: number, y: number, size: number, before: number): number {
  const from = Number.isFinite(before) ? within(before) : 0.5;
  const [across, up] = [x - size / 2, size / 2 - y];
  if (across === 0 && up === 0) return from;
  const way = (Math.atan2(across, up) - START) / TRAVEL - from;
  return within(from + way - ROUND * Math.round(way / ROUND));
}

/** The place of the knob: its middle, on the middle of the line. */
export function knobAt(fraction: number, size: number, track: number): { x: number; y: number } {
  const angle = START + TRAVEL * within(fraction);
  const radius = radiusOf(size, track);
  return { x: size / 2 + radius * Math.sin(angle), y: size / 2 - radius * Math.cos(angle) };
}

/**
 * Whether a tap is meant for the line: as near to it as a finger needs, and at least as far from the middle as from the
 * edge, so that on the smallest dial there is a middle left as well.
 */
export function onRing(x: number, y: number, size: number, track: number): boolean {
  const reach = themePixels('target-min') / 2;
  const far = Math.hypot(x - size / 2, y - size / 2);
  if (far < size / 4) return false;
  const near = knobAt(fractionAt(x, y, size, 0.5), size, track);
  return Math.hypot(x - near.x, y - near.y) <= reach;
}

const short = (value: number): string => String(Math.round(value * 1000) / 1000);

/** The line from one fraction to another as the path of an SVG in the square of the dial; empty when there is nothing between them. */
export function arcPath(from: number, to: number, size: number, track: number): string {
  const [begin, end] = [within(from), within(to)];
  if (end <= begin) return '';
  const [one, two] = [knobAt(begin, size, track), knobAt(end, size, track)];
  const radius = short(radiusOf(size, track));
  return `M${short(one.x)} ${short(one.y)}A${radius} ${radius} 0 ${(end - begin) * TRAVEL > Math.PI ? 1 : 0} 1 ${short(two.x)} ${short(two.y)}`;
}
