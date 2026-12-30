import { textHash } from '../../theme/css/text-hash';
import type { Rgba } from '../../theme/legible';
import { veiledGrounds, type LightMap } from '../../theme/photo-light';

// Every photo that lies behind texts of this page now. Whether a text can be read depends on it, so what was measured holds for these alone.

const behind = new Map<object, string>();
const listeners = new Set<() => void>();
let name = '';

/** Who draws a photo behind texts says which. `what`: the number of the file, the veil that is drawn, and whether it is known how light it is; null: none any more. */
export function setPhotoGround(who: object, what: string | null): void {
  if (what === null) behind.delete(who);
  else behind.set(who, what);
  // each by itself, so that two of them never read as one; in an order of their own, so that it does not matter which came first
  const now = [...new Set(behind.values())].map(textHash).sort().join('-');
  if (now === name) return;
  name = now;
  for (const listener of [...listeners]) listener();
}

/** A name for all of them together: another one when anything of it changes, and the same one after a reload. Empty without photos. */
export const photoGround = (): string => name;

/** Tells when that name becomes another one. Returns how to stop. */
export function onPhotoGround(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

let pictures: ReadonlyMap<string, LightMap> = new Map();
const BY_ADDRESS = {};

/** The files of the house that own CSS draws, by their whole address, with how light each is; `what` they are together, as `setPhotoGround` hears it. */
export function setPictures(known: ReadonlyMap<string, LightMap>, what: string | null): void {
  pictures = known;
  setPhotoGround(BY_ADDRESS, what);
}

/** How light the picture at this address is; null for one that is no file of the house, or of which that is not known. */
export const pictureLight = (address: string): LightMap | null => pictures.get(address) ?? null;

/** The most colours of one photo that a text on it is held against: two of them over each other are still few enough to try all. */
const MOST_SPOTS = 16;
const PAGE = '--page-bg';
const spots = new WeakMap<LightMap, readonly Rgba[]>();
/** The colours of a photo itself, without any veil, that can be the worst behind a text on it: a few of the lightest and of the darkest. */
export function spotsOf(map: LightMap): readonly Rgba[] {
  if (!spots.has(map)) spots.set(map, veiledGrounds(map, { [PAGE]: '#000000' }, PAGE, 0, MOST_SPOTS));
  return spots.get(map)!;
}
