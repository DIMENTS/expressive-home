import type { TileSize } from '../dashboard/types';
import type { Face, FaceSize, Template } from './types';

/** The size of a tile as it is drawn: its columns and rows where it was given those, else how wide it is. */
export function faceSizeOf(shape: { size: TileSize; cols: number | undefined; rows: number | undefined }): FaceSize {
  const wide = shape.cols === undefined ? shape.size === 'wide' : shape.cols > 1;
  const high = (shape.rows ?? 1) > 1;
  return high ? (wide ? 'large' : 'tall') : wide ? 'wide' : 'small';
}

/** Which faces a tile of a size takes, the first one there is. */
const ORDER: Readonly<Record<FaceSize, readonly FaceSize[]>> = { small: ['small'], wide: ['wide', 'small'], tall: ['tall', 'small'], large: ['large', 'wide', 'small'] };

/** The face a template has for a tile of a size, or that of a smaller one; null when it has none that fits. */
export function faceFor(template: Template, size: FaceSize): Face | null {
  for (const wanted of ORDER[size]) {
    const face = template.faces.find((one) => one.sizes.includes(wanted));
    if (face) return face;
  }
  return null;
}
