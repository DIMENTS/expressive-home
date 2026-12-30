import { isLiveLamp } from '../theme/bases';
import { applyTokens, isValidSeed, resolveMode } from '../theme/engine';
import { BUILT_IN } from '../theme/look';
import { SECTION_NAMES, computeLook, overPhotoTokens, sectionLook, styleOf, type Style } from '../theme/styles';
import { tileShapeText } from '../theme/shapes';
import type { Mode, ShownSettings } from '../theme/types';
import type { StyleContext } from './app/context';

/** Rustig as a style: what the dashboard shows when nothing else is chosen. */
export const RUSTIG_STYLE: Style = styleOf(BUILT_IN[0]!);

/**
 * Puts the theme on an element (normally the document root): every token as a CSS variable through the
 * CSSOM, which the content security policy allows, plus the resolved mode, the density and the style as attributes.
 * `ready`: the tokens, when they have been worked out already.
 */
export function applyThemeTo(root: HTMLElement, settings: ShownSettings, systemPrefersDark: boolean, style: Style = RUSTIG_STYLE, ready?: Record<string, string>): void {
  const tokens = ready ?? computeLook(style, settings, systemPrefersDark);
  applyTokens(root, tokens);
  // a light that is followed no more leaves its colour behind
  for (const name of Array.from(root.style)) if (isLiveLamp(name) && tokens[name] === undefined) root.style.removeProperty(name);
  // the bar around the page on a phone
  if (root === root.ownerDocument.documentElement) root.ownerDocument.querySelector('meta[name="theme-color"]')?.setAttribute('content', tokens['--c-surface-container'] ?? '');
  root.dataset['mode'] = resolveMode(settings.mode, systemPrefersDark);
  root.dataset['density'] = settings.density;
  root.dataset['look'] = style.base;
}

/**
 * Puts a section's own palette on its element, or removes it again when the seed is null or no colour. The element is marked
 * with `data-own-seed`, so styles can tell a section with its own colour. `around`: the style of what the element lies on, when
 * that is another one. Without a palette only what differs from it is then said, for an element where a photo begins
 * (`overPhoto`): once, so that what own CSS says on the page holds for all that is on it.
 */
export function applySectionTheme(target: HTMLElement, seed: string | null, mode: Mode, style: Style = RUSTIG_STYLE, around: Style = style): void {
  if (seed === null || !isValidSeed(seed)) {
    for (const name of SECTION_NAMES) target.style.removeProperty(name);
    if (style !== around) applyTokens(target, overPhotoTokens(style, mode));
    target.removeAttribute('data-own-seed');
    return;
  }
  applyTokens(target, sectionLook(style, seed, mode));
  target.setAttribute('data-own-seed', seed);
}

/**
 * What every tile on the page is cut to: an ordinary shape as a text, a drawing of the house as the address of its mask, and
 * neither of them for none. The values of a theme do not say it, for a drawing first has to come in.
 */
export function applyTileShape(root: HTMLElement, shape: StyleContext['shape']): void {
  const values = {
    '--shape-tile': shape?.name ? tileShapeText(shape.name) : '',
    '--shape-tile-mask': shape?.mask ? `url("${shape.mask.replace(/["\\\n]/g, encodeURIComponent)}")` : '',
  };
  for (const [name, value] of Object.entries(values)) {
    // whoever looks at the page is only told when it is another one
    if (root.style.getPropertyValue(name) === value) continue;
    if (value === '') root.style.removeProperty(name);
    else root.style.setProperty(name, value);
  }
}
