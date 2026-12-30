import { browserDrawing, shrinkPhoto, type Drawing } from './image-shrink';
import { COLOUR_SIDE, seedsOf } from './palette';
import type { FileSource } from './source';

/** What of a kept photo suits a theme, the best first; null when it does not come, or cannot be read. The small version has all it takes. */
export async function photoSeeds(source: Pick<FileSource, 'bytes'>, id: string, drawing: Drawing = browserDrawing()): Promise<string[] | null> {
  const bytes = await source.bytes(id, 'small').catch(() => null);
  const photo = bytes && await shrinkPhoto(bytes, drawing, () => {});
  return photo?.ok ? seedsOf(photo.pixels(COLOUR_SIDE)) : null;
}
