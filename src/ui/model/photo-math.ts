import { FILE_LIMITS } from '../../files/limits';
import type { Focus } from '../../layout/types';
import type { Area } from '../../theme/photo-light';

// Which part of a photo is seen, and where. The browser cuts it (`object-fit`, with the focus as `object-position`); this
// works out the same, for whoever has to know what lies under a text.

export interface Size { width: number; height: number }

const WHOLE: Area = { x: 0, y: 0, width: 1, height: 1 };
const hasSize = ({ width, height }: Size): boolean => width > 0 && height > 0;

/** How many times as large as it is a photo is drawn in its frame. */
export const scaleIn = (photo: Size, frame: Size, fit: 'cover' | 'contain'): number =>
  Math[fit === 'cover' ? 'max' : 'min'](frame.width / photo.width, frame.height / photo.height);

/** Along one side: the part of the photo from `from`, so many parts of the frame long, with the photo `drawn` frames long. Null: beside it. */
function along(from: number, length: number, drawn: number, focus: number): [from: number, length: number] | null {
  // where the photo begins: before the frame when it is longer, in the room that is left when it is shorter
  const start = (1 - drawn) * (focus / 100);
  const first = Math.max(0, (from - start) / drawn);
  const last = Math.min(1, (from + length - start) / drawn);
  return last > first ? [first, last - first] : null;
}

/**
 * The part of the photo that lies under a part of its frame; null when only the room beside the photo does. While the size
 * of the photo or of the frame is not known, that can be all of it.
 */
export function onPhoto(rect: Area, photo: Size, frame: Size, focus: Focus, fit: 'cover' | 'contain'): Area | null {
  if (!hasSize(photo) || !hasSize(frame)) return WHOLE;
  const [wide, high] = [frame.width / photo.width, frame.height / photo.height];
  const scale = scaleIn(photo, frame, fit);
  const across = along(rect.x, rect.width, scale / wide, focus[0]);
  const down = along(rect.y, rect.height, scale / high, focus[1]);
  return across && down && { x: across[0], y: down[0], width: across[1], height: down[1] };
}

/**
 * How much of a part of its frame the photo lies under, 0–1: the rest of it shows what is beside the photo. While its size
 * is not known, only one that fills its frame is sure to be everywhere.
 */
export function shareOnPhoto(rect: Area, photo: Size, frame: Size, focus: Focus, fit: 'cover' | 'contain'): number {
  if (!hasSize(photo) || !hasSize(frame)) return fit === 'cover' ? 1 : 0;
  const area = onPhoto(rect, photo, frame, focus, fit);
  const scale = scaleIn(photo, frame, fit);
  return area ? ((area.width * photo.width * scale) / (rect.width * frame.width)) * ((area.height * photo.height * scale) / (rect.height * frame.height)) : 0;
}

/** The part of the photo that is seen when it fills its frame. */
export const cropOf = (photo: Size, frame: Size, focus: Focus): Area => onPhoto(WHOLE, photo, frame, focus, 'cover') ?? WHOLE;

/** Which version is sharp enough for so many points of the page, on a screen with `ratio` of its own points in each. `small`: never more than that one. */
export const photoSize = (css: number, ratio: number, small: boolean): 'whole' | 'small' =>
  (small || Math.round(css * ratio) <= FILE_LIMITS.smallSide ? 'small' : 'whole');
