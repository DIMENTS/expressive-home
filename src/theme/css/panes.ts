import type { ThemeCss } from '../look';

/** The parts whose own ground keeps a text readable that is seen on a photo through it. */
const PANES = /::part\([^)]*(?<![\w-])(?:tile|section|section-title|section-count|hero|chip|header|rail)(?![\w-])/i;
/** What is said on the page holds for all that is on it. */
const PAGE = /::part\([^)]*(?<![\w-])page(?![\w-])/i;

const CLEAR = String.raw`\s*:[^;]*(?:\btransparent\b|\bnone\b|\b(?:rgb|hsl)a\(|\/\s*[\d.]|#(?:[\da-f]{4}|[\da-f]{8})\b)`;
/** A ground, or the value of the theme for one, that can be seen through. */
const SEEN_THROUGH = new RegExp(String.raw`(?:^|[;\s])(?:background(?:-color)?|--[a-z-]+-bg)${CLEAR}`, 'i');
/** The same of the value for one of those grounds alone: the page itself may be seen through. */
const PANE_SEEN_THROUGH = new RegExp(String.raw`(?:^|[;\s])--(?:tile|tile-on|tile-frameless|section|section-hero|chip)-bg${CLEAR}`, 'i');

/** What own CSS means for the panes that a look counts on over a photo. */
export interface OnPanes {
  /** It makes such a ground one that can be seen through, or takes it away: then nobody knows what the text lies on. */
  clears: boolean;
  /** It gives the tiles a ground or letters of its own: what a look lays on their buttons then need not go with those. */
  tiles: boolean;
  /** The values of the theme that it says itself on the page, as CSS custom properties. */
  onPage: readonly string[];
}

const TILE = /::part\([^)]*(?<![\w-])tile(?![\w-])/i;
const COLOURED = /(?:^|[;\s])(?:background(?:-color|-image)?|color)\s*:/i;

const read = new WeakMap<ThemeCss, OnPanes>();

export function onPanes(css: ThemeCss): OnPanes {
  const known = read.get(css);
  if (known) return known;
  const rules = [...css.text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector!, body: body! }));
  const page = rules.filter(({ selector }) => PAGE.test(selector));
  const found: OnPanes = {
    clears: rules.some(({ selector, body }) => PANES.test(selector) && SEEN_THROUGH.test(body)) || page.some(({ body }) => PANE_SEEN_THROUGH.test(body)),
    tiles: rules.some(({ selector, body }) => TILE.test(selector) && COLOURED.test(body)),
    onPage: page.flatMap(({ body }) => [...body.matchAll(/(?:^|[;\s])(--[a-z0-9-]+)\s*:/gi)].map(([, name]) => name!)),
  };
  read.set(css, found);
  return found;
}
