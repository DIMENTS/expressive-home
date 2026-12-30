import { assetName, type FoundFile } from '../../files/resolve';
import type { Focus } from '../../layout/types';
import { FREES_FROM } from '../../theme/css/free-places';
import { NAMED_ASSETS, sanitizeCss } from '../../theme/css/sanitize';
import type { ThemeFile } from '../../theme/look';
import { shownVeil, type LightMap } from '../../theme/photo-light';
import { pairsOn } from '../../theme/photo-pairs';
import { overPhoto, styleOf, type Style } from '../../theme/styles';
import { assetsIn } from '../../theme/theme-assets';
import type { Mode } from '../../theme/types';
import { entryOf } from '../../theme/values/catalogue';
import { checkValue } from '../../theme/values/kinds';
import { coloursOn, veilUnder } from './backdrop-view';
import type { LightOf, PhotoLights } from './photo-lights';

/** A theme says nothing of which part of its photo matters: the middle stays in view. */
export const MIDDLE: Focus = [50, 50];

/** One value of a theme for light or for dark, as the page gets it: what it says for that goes before what it says for both. */
function valueOf(style: Style, mode: Mode, name: string): string | null {
  const raw = style.values?.[mode]?.[name] ?? style.values?.both?.[name];
  const entry = entryOf(name);
  return raw === undefined || !entry ? null : checkValue(entry.kind, raw);
}

/**
 * The photo that a theme puts behind the whole page, by the name of its file, with how strong its veil is in percent where
 * somebody chose that; null: that is measured. Whether the house has that photo is not known here.
 */
export function themePhoto(style: Style, mode: Mode): { file: string; veil: number | null } | null {
  const file = valueOf(style, mode, 'page-photo');
  if (file === null || assetName(file) === null) return null;
  const chosen = /^(\d+(?:\.\d+)?)%$/.exec(valueOf(style, mode, 'page-veil') ?? '');
  return { file, veil: chosen ? Number(chosen[1]) : null };
}

const ofCss = new WeakMap<NonNullable<ThemeFile['css']>, readonly string[]>();
/** The files that own CSS draws behind the page, by their names ('asset:…'). A mask cuts something out of it: that is not seen. */
function cssPhotos(css: NonNullable<ThemeFile['css']>): readonly string[] {
  if (css.version < FREES_FROM || !css.text.includes('page-backdrop')) return [];
  const known = ofCss.get(css);
  if (known) return known;
  const { dashboard, effects, plain } = sanitizeCss(css.text, { list: 'wide', keyframes: 'k', version: css.version, assets: NAMED_ASSETS });
  const rules = [...`${dashboard}${effects.dashboard}${plain.dashboard}`.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(([, selector]) => /::part\([^)]*page-backdrop/.test(selector!));
  const found = [...new Set(rules.flatMap(([, , body]) => assetsIn(body!.replace(/(?:^|;)\s*(?:-webkit-)?mask[^;]*/g, ''))))].map((name) => `asset:${name}`);
  ofCss.set(css, found);
  return found;
}

/** Every photo that can lie behind the page with this theme: its own by day and by night, and those its CSS draws there. */
export const photosBehind = (file: ThemeFile): string[] => [...new Set([
  ...(['light', 'dark'] as const).flatMap((mode) => themePhoto(styleOf(file), mode)?.file ?? []), ...(file.css ? cssPhotos(file.css) : []),
])];

/**
 * Whether the texts of a theme cannot all be read on the photo behind the page: the veil that somebody chose is too weak, or
 * even the strongest is not enough. Without a photo of the theme itself the one its CSS draws there counts, of more than one
 * the worst: that has no veil of the page. A photo of which nothing is known says nothing.
 */
export function veilTooWeak(file: ThemeFile, seed: string, mode: Mode, light: LightOf): boolean {
  const style = styleOf(file);
  const own = themePhoto(style, mode);
  const maps = (own ? [own.file] : file.css ? cssPhotos(file.css) : []).map(light).filter((map): map is LightMap => map !== null);
  if (maps.length === 0) return false;
  // over its own photo the dashboard can draw it in another way; over one that its CSS draws it does not
  const tokens = coloursOn(own ? overPhoto(style) : style, seed, mode);
  // what cannot be read without a photo either is said by itself
  if (pairsOn('page', tokens).length === 0) return false;
  const chosen = own ? own.veil : 0;
  return maps.some((map) => {
    const least = veilUnder(map, tokens, 'page');
    return least === null || (chosen !== null && chosen < least);
  });
}

/** The colours that lie on a photo: those of a style as it is drawn there (`overPhoto`), in a base colour, light or dark. */
export interface OnPhoto { style: Style; seed: string; mode: Mode }

/**
 * How a photo is drawn behind a page: where it is, and how strong the veil over it is in percent. `chosen`: what somebody
 * chose; else it is measured, and the photo waits until that is done, so that the veil never jumps under the eyes. `light`:
 * how light the photo is, where that is known.
 */
export function behindPage(file: FoundFile, chosen: number | null, lights: PhotoLights, on: OnPhoto, size: 'whole' | 'small' = 'whole'): { src: string | null; veil: number; light: LightMap | null } {
  const found = lights.of(file);
  const light = found ?? null;
  if (chosen !== null) return { src: file.address(size), veil: chosen, light };
  return { src: found === undefined ? null : file.address(size), veil: shownVeil(undefined, light && veilUnder(light, coloursOn(on.style, on.seed, on.mode), 'page')), light };
}
