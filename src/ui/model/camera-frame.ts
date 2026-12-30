// Where the picture of a camera stands in a tile that own CSS draws. That CSS keeps some room free around it and says where
// its name and its time stand; the picture itself is none of its business: as much of it is seen as on any camera.

/** How far something is from each side of the tile. */
export interface Sides { top: number; right: number; bottom: number; left: number }
export interface Size { width: number; height: number }
/** What a line of words takes of the height of the tile. */
export interface Line { top: number; bottom: number }

/** The most there is around the picture, on every side; what its name and its time take comes on top of that. */
export const MOST_AROUND = 24;
/** The most of its lower side that a corner takes, where the theme does not have it rounder. */
const MOST_ROUND = 0.2;
/** What a browser rounds in where something stands. */
const ROUNDED = 1;

/** How high these lines are together, whatever is between them; two beside each other count once. */
function heightOf(lines: readonly Line[]): number {
  let [high, end] = [0, -Infinity];
  for (const { top, bottom } of [...lines].sort((one, other) => one.top - other.top)) {
    high += Math.max(0, bottom - Math.max(top, end));
    end = Math.max(end, bottom);
  }
  return high;
}

const within = (far: number, most: number): number => (far < ROUNDED ? 0 : Math.min(far, most));

/**
 * What own CSS leaves around the picture (`around`), held within its bounds, and whether its name and its time stand beside
 * it: only if all of them do, under it or above it, and it stays `least` high. If not, they stand on the picture as they do on
 * any camera, and there is no more room around it than there is without them. `lines`: null where not all of them are seen.
 */
export function placePicture({ height, around, lines, least }: { height: number; around: Sides; lines: readonly Line[] | null; least: number }): { sides: Sides; beside: boolean } {
  const held = (above = 0, under = 0): Sides => ({
    top: within(around.top, MOST_AROUND + above), right: within(around.right, MOST_AROUND), bottom: within(around.bottom, MOST_AROUND + under), left: within(around.left, MOST_AROUND),
  });
  const on = { sides: held(), beside: false };
  if (lines === null || lines.length === 0) return on;
  const over = ({ top }: Sides): Line[] => lines.filter((line) => line.bottom <= top + ROUNDED);
  const beneath = ({ bottom }: Sides): Line[] => lines.filter((line) => line.top >= height - bottom - ROUNDED);
  const sides = held(heightOf(over(around)), heightOf(beneath(around)));
  return over(sides).length + beneath(sides).length === lines.length && height - sides.top - sides.bottom >= least ? { sides, beside: true } : on;
}

/** How low the picture may become for them: half of the tile, and room for the button in either corner, and for the one that tries again under what is said in the middle. `touch`: how high something that is touched is. */
export const leastHigh = ({ height, touch, again }: { height: number; touch: number; again: boolean }): number => Math.max(height / 2, touch * (again ? 2.75 : 2.15));

/**
 * How far the picture stays from the sides of its frame, and from what is above and under it, so that nothing more of it is cut
 * off than on a tile that it fills: as large as it can be, and with more of it where the frame has room for that. `picture`: how
 * large it is itself; null while that is not known, and then what the tile shows of it is what there is.
 */
export function roomBeside({ tile, frame, picture }: { tile: Size; frame: Size; picture: Size | null }): { beside: number; over: number } {
  const own = picture ?? tile;
  const filling = Math.max(tile.width / own.width, tile.height / own.height);
  const scale = Math.min(frame.width / Math.min(own.width, tile.width / filling), frame.height / Math.min(own.height, tile.height / filling));
  return { beside: within((frame.width - own.width * scale) / 2, Infinity), over: within((frame.height - own.height * scale) / 2, Infinity) };
}

/** How round the corners of the picture are: as what it stands in, less the `room` between them, and no rounder than leaves it whole to the eye. */
export function cornersOf({ size, own, theme, room }: { size: Size; own: number; theme: number; room: number }): number {
  return Math.max(0, Math.min(own - room, Math.max(theme, MOST_ROUND * Math.min(size.width, size.height))));
}
