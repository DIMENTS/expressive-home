import { QuantizerWu, Score, argbFromRgb, hexFromArgb, labFromArgb } from '@material/material-color-utilities';
import type { Points } from './image-shrink';

// The colours of a picture, worked out from its points. There are two answers, because there are two questions: what is seen
// of it the most, and what suits a theme.

/** The longest side, in points, that the colours of a photo are read at. */
export const COLOUR_SIDE = 128;
/** So many shades a picture is brought back to. */
const SHADES = 128;
const MOST = 4;
/** How solid a point is, 0–255, before its colour counts: of what is hardly there a canvas does not know the colour. */
export const SEEN = 26;
/** Shades that are no further apart look like one colour. A photo of one red thing has a hundred reds, each on a few points. */
const ALIKE = 20;
/** Never the colour of a point, because it can be seen through: what comes back when nothing suits. */
const NONE = 0;

type Lab = readonly [number, number, number];
const labOf = (argb: number): Lab => labFromArgb(argb) as unknown as Lab;
const apart = (one: Lab, other: Lab): number => (one[0] - other[0]) ** 2 + (one[1] - other[1]) ** 2 + (one[2] - other[2]) ** 2;
/** The one in a list that is nearest. */
function nearest<T extends { lab: Lab }>(list: readonly T[], lab: Lab): T | undefined {
  let [best, least]: [T | undefined, number] = [undefined, Infinity];
  for (const one of list) {
    const far = apart(one.lab, lab);
    if (far < least) [best, least] = [one, far];
  }
  return best;
}

/** The points that count, each as one number, and how much there is of every colour: a point counts for as much as it is solid. */
interface Seen { points: number[]; each: Map<number, number> }

function seenIn({ data }: Points): Seen {
  const [points, each]: [number[], Map<number, number>] = [[], new Map()];
  for (let at = 0; at < data.length; at += 4) {
    const solid = data[at + 3]!;
    if (solid < SEEN) continue;
    const point = argbFromRgb(data[at]!, data[at + 1]!, data[at + 2]!);
    points.push(point);
    each.set(point, (each.get(point) ?? 0) + solid);
  }
  return { points, each };
}

interface Shade { argb: number; lab: Lab; count: number }

/**
 * The shades of a picture, not counted yet. The library also has a quantizer that moves the shades about a little more, but
 * that one draws lots: the same photo would have other colours the next time.
 */
const shadesIn = ({ points }: Seen): Shade[] => new QuantizerWu().quantize(points, SHADES).map((argb) => ({ argb, lab: labOf(argb), count: 0 }));

/** The same shades with how much there is of each, without those nothing is nearest to. */
function counted(shades: Shade[], { each }: Seen): Shade[] {
  for (const [point, count] of each) nearest(shades, labOf(point))!.count += count;
  return shades.filter(({ count }) => count > 0);
}

const hex = (argb: number): string => hexFromArgb(argb).toLowerCase();

interface MainColours { colours: string[]; average: string }

/** What `mainColours` gives, in pieces: on a slow device all of it at once is felt, so between two of them a page gets its turn. */
export function* mainColoursInPieces(pixels: Points): Generator<undefined, MainColours> {
  const seen = seenIn(pixels);
  yield;
  const shades = shadesIn(seen);
  yield;
  const colours: Shade[] = [];
  for (const { argb, lab, count } of counted(shades, seen).sort((one, other) => other.count - one.count)) {
    const near = nearest(colours, lab);
    if (near && apart(near.lab, lab) <= ALIKE ** 2) near.count += count;
    else colours.push({ argb, lab, count });
  }
  yield;
  const sum = (of: (point: number) => number): number => [...seen.each].reduce((so, [point, count]) => so + of(point) * count, 0);
  const all = Math.max(1, sum(() => 1));
  const mean = (shift: number): number => Math.round(sum((point) => (point >> shift) & 255) / all);
  return {
    colours: colours.sort((one, other) => other.count - one.count).slice(0, MOST).map(({ argb }) => hex(argb)),
    average: hex(argbFromRgb(mean(16), mean(8), mean(0))),
  };
}

/** What is seen of a picture the most: at most four colours, the largest first, and the average of all of it. */
export function mainColours(pixels: Points): MainColours {
  const work = mainColoursInPieces(pixels);
  for (;;) {
    const next = work.next();
    if (next.done) return next.value;
  }
}

/** What of a picture suits a theme: at most four colours, the best first, and none at all of a grey one. */
export function seedsOf(pixels: Points): string[] {
  const seen = seenIn(pixels);
  const shades = new Map(counted(shadesIn(seen), seen).map(({ argb, count }) => [argb, count]));
  return Score.score(shades, { desired: MOST, fallbackColorARGB: NONE, filter: true }).filter((argb) => argb !== NONE).map(hex);
}
