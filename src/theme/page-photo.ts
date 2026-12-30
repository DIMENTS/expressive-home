import { assetName } from '../files/resolve';
import type { Rgba } from './legible';
import { shownVeil, veiledGrounds, weakestVeil, type LightMap } from './photo-light';
import { ownLayers } from './own-values';
import { pairsOn } from './photo-pairs';
import { overPhoto, type Style } from './styles';
import type { Pictures } from './theme-assets';
import type { Mode } from './types';

const PAGE = '--page-bg';
/** The strongest veil there is, which is what a photo that was not measured gets. */
const STRONGEST = shownVeil(undefined, null);
/** Between two veils that are so close, in percent, no colour lies that is far from both. */
const STEP = 4;

/** The colours as a map of a photo that has nothing else. */
const mapOf = (colours: readonly string[]): LightMap => ({
  cols: colours.length, rows: 1,
  cells: Uint8Array.from(colours.flatMap((hex) => { const own = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)); return [...own, ...own]; })),
});

/** How strong the veil of this theme can be, in percent: what it says, or all that a photo of these colours can be given when it is measured. */
function veilsOf(tokens: Record<string, string>, map: LightMap): number[] {
  const chosen = /^(\d+(?:\.\d+)?)%$/.exec(tokens['--page-veil'] ?? '');
  if (chosen) return [Number(chosen[1])];
  // one light or dark spot asks for more than the colours it has most of, so how much is only known of the photo itself
  const least = shownVeil(undefined, weakestVeil(map, tokens, pairsOn('page', tokens), PAGE));
  return [...Array.from({ length: Math.ceil((STRONGEST - least) / STEP) }, (_, at) => least + at * STEP), STRONGEST];
}

/** The looks a page has with this theme: over the photo of the theme that can be another one than while that is on its way, or gone. */
export function looksOnPage(style: Style, mode: Mode): readonly Style[] {
  const over = overPhoto(style);
  const photo = assetName(ownLayers(style.values, mode).components['--page-photo'] ?? '');
  return photo === null || over === style ? [style] : [style, over];
}

/**
 * Every colour that the photo of a theme can give its page, seen through its veil; none without a photo, or where nobody
 * knows its colours. The page without it can be seen as well: a photo can be on its way, or gone.
 */
export function photoGrounds(tokens: Record<string, string>, pictures: Pictures): readonly Rgba[] {
  const name = assetName(tokens['--page-photo'] ?? '');
  const colours = name === null ? [] : pictures(name);
  if (colours.length === 0) return [];
  const map = mapOf(colours);
  return veilsOf(tokens, map).flatMap((veil) => veiledGrounds(map, tokens, PAGE, veil));
}
