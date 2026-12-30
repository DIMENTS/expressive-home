import { applyTokens } from '../../theme/engine';

/** What a section without a frame makes of the theme for the tiles in it, as the rule of that section says it. */
export const FRAMELESS: Readonly<Record<string, string>> = {
  '--tile-bg': 'var(--tile-frameless-bg)', '--tile-icon-bg': 'var(--tile-frameless-inner-bg)', '--tile-cell-bg': 'var(--tile-frameless-inner-bg)',
};
/** The same over a photo, where a cell in a tile is no other than in a section with a frame. */
const FRAMELESS_OVER_PHOTO = Object.fromEntries(Object.entries(FRAMELESS).filter(([name]) => name !== '--tile-cell-bg'));

/** The values the dashboard put on an element itself; those of a rule are not among them. */
const valuesOn = ({ style }: HTMLElement): [name: string, value: string][] => Array.from(style).filter((name) => name.startsWith('--')).map((name) => [name, style.getPropertyValue(name)]);

/** What an element is drawn in that the dashboard can put values of the theme on, from the outside in: the page, and all that has the next one inside it, such as the dashboard over a photo and a section on it. */
function around(element: HTMLElement): [page: HTMLElement, ...hosts: HTMLElement[]] {
  const hosts: HTMLElement[] = [];
  for (let root = element.getRootNode(); root instanceof ShadowRoot; root = root.host.getRootNode()) hosts.unshift(root.host as HTMLElement);
  return [element.ownerDocument.documentElement, ...hosts];
}

/** Tells when any of those may have other values of the theme, or a section among them another frame, until it is stopped; returns how. */
export function watchTheme(element: HTMLElement, told: () => void): () => void {
  const [page, ...hosts] = around(element);
  const observer = new MutationObserver(told);
  observer.observe(page, { attributes: true, attributeFilter: ['style', 'data-mode', 'data-density'] });
  for (const host of hosts) observer.observe(host, { attributes: true, attributeFilter: ['style', 'frameless', 'over-photo'] });
  return () => observer.disconnect();
}

/**
 * Holds the values of the theme on a tile as the dashboard means them there: those of the page, and what the dashboard over
 * a photo and its section have of their own. Own CSS can set them on the page and on a section, from where they come down to
 * every tile in it. Goes along with all of those until it is stopped; returns how. `on`: only on these of what is in the
 * tile, which own CSS can set them on as well.
 */
export function keepTheme(tile: HTMLElement, on: readonly HTMLElement[] = [tile]): () => void {
  const [page, ...hosts] = around(tile);
  // the copy of a tile that is dragged has the colour of its section itself
  const copy = tile.closest<HTMLElement>('[data-own-seed]');
  if (copy) hosts.push(copy);
  const section = hosts.at(-1);
  let names: string[] = [];
  const keep = (): void => {
    const values = Object.fromEntries(valuesOn(page));
    names = Object.keys(values);
    for (const host of hosts) for (const [name, value] of valuesOn(host)) if (Object.hasOwn(values, name)) values[name] = value;
    const frameless = section?.hasAttribute('over-photo') ? FRAMELESS_OVER_PHOTO : FRAMELESS;
    for (const own of on) applyTokens(own, section?.hasAttribute('frameless') ? { ...values, ...frameless } : values);
  };
  keep();
  const stop = watchTheme(tile, keep);
  return () => {
    stop();
    for (const own of on) for (const name of names) own.style.removeProperty(name);
  };
}
