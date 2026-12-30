import { drawIcon, svgAddress } from '../files/svg-clean';
import { largestRoom, type Room } from '../theme/shapes';

/** A drawing is measured at this many points wide and high. */
const SIDE = 64;
/** From here on a point counts as filled: a drawing may leave a trace of itself at an edge, or be drawn by a hair less than whole. */
const SOLID = 250;
/** In less than this, in percent of the width and of the height, nothing that stands on a tile fits. */
const LEAST = 40;
const PERCENT = 100;

/**
 * The room for text in a drawing: the largest rectangle that is filled all over, as how much to stay away from each side
 * in whole percents. `alpha` says how solid every point is, 0 to 255, row by row. Null when there is too little room.
 */
export function roomOf(alpha: ArrayLike<number>, width: number, height: number): Room | null {
  // A square of one percent is filled when every point it touches is.
  const filled = (x: number, y: number): boolean => {
    for (let row = Math.floor((y * height) / PERCENT); row < ((y + 1) * height) / PERCENT; row += 1) {
      for (let col = Math.floor((x * width) / PERCENT); col < ((x + 1) * width) / PERCENT; col += 1) if (alpha[row * width + col]! < SOLID) return false;
    }
    return true;
  };
  if (width === 0 || height === 0) return null;
  return largestRoom(Array.from({ length: PERCENT }, (_, x) => Array.from({ length: PERCENT }, (__, y) => filled(x, y))), LEAST);
}

/** The room in the picture at an address, seen as stretched as a tile stretches it; null when there is too little. `unseen`: what counts when this browser cannot draw it. */
export async function readRoom(address: string, unseen: Room | null = null): Promise<Room | null> {
  try {
    const { data, width, height } = await drawIcon(address, SIDE);
    return roomOf(Uint8ClampedArray.from({ length: width * height }, (_, at) => data[at * 4 + 3]!), width, height);
  } catch {
    return unseen;
  }
}

/**
 * A cleaned drawing as the address of a mask that stretches with its tile. As it is, a browser would keep its proportions
 * and leave part of a wide tile empty, and what was measured of it would not be where it is drawn.
 */
export const ownShapeAddress = (svg: string): string => svgAddress(svg.replace(/^<svg[^>]*>/, (start) => start
  .replace(/ (?:width|height|preserveAspectRatio)="[^"]*"/g, '').replace('<svg', `<svg width="${SIDE}" height="${SIDE}" preserveAspectRatio="none"`)));
