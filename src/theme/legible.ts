import { rustigExpressive } from './rustig-expressive';

/** A colour with alpha, each channel 0–1. */
export interface Rgba { r: number; g: number; b: number; a: number }

const CLEAR: Rgba = { r: 0, g: 0, b: 0, a: 0 };
const DEPTH = 12;

const hex = (value: string): Rgba => ({
  r: parseInt(value.slice(1, 3), 16) / 255, g: parseInt(value.slice(3, 5), 16) / 255, b: parseInt(value.slice(5, 7), 16) / 255,
  a: value.length === 9 ? parseInt(value.slice(7, 9), 16) / 255 : 1,
});

/** Splits on the commas at the top level of a value. */
function parts(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') depth -= 1;
    else if (text[i] === ',' && depth === 0) { out.push(text.slice(start, i).trim()); start = i + 1; }
  }
  out.push(text.slice(start).trim());
  return out;
}

/** CSS colour-mix in srgb: premultiplied by alpha, as browsers do it. */
export function mix(a: Rgba, pa: number, b: Rgba, pb: number): Rgba {
  const total = pa + pb;
  const [wa, wb] = [pa / total, pb / total];
  const alpha = a.a * wa + b.a * wb;
  const scale = Math.min(1, total);
  if (alpha === 0) return { ...CLEAR };
  const channel = (k: 'r' | 'g' | 'b'): number => (a[k] * a.a * wa + b[k] * b.a * wb) / alpha;
  return { r: channel('r'), g: channel('g'), b: channel('b'), a: alpha * scale };
}

/**
 * Every colour a token can show: one for a plain colour, the stops of a gradient. Follows `var()`, `color-mix(in srgb …)`
 * and `transparent`, as the themes write them; `currentColor` is the text colour given. Null for what is no colour.
 */
export function coloursOf(value: string, tokens: Record<string, string>, current: Rgba | null = null, depth = 0): Rgba[] | null {
  const text = value.trim();
  if (depth > DEPTH) return null;
  if (/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(text)) return [hex(text)];
  if (text === 'transparent') return [{ ...CLEAR }];
  if (/^currentcolor$/i.test(text)) return current ? [current] : null;
  const reference = /^var\((--[a-z0-9-]+)\)$/i.exec(text);
  if (reference) {
    const next = tokens[reference[1]!];
    return next === undefined ? null : coloursOf(next, tokens, current, depth + 1);
  }
  const mixed = /^color-mix\(in srgb,(.*)\)$/i.exec(text);
  if (mixed) {
    const [first, second] = parts(mixed[1]!);
    if (first === undefined || second === undefined) return null;
    const side = (part: string): { colour: Rgba[] | null; percent: number | null } => {
      const match = /^(.*?)(?:\s+(\d+(?:\.\d+)?)%)?$/.exec(part)!;
      return { colour: coloursOf(match[1]!, tokens, current, depth + 1), percent: match[2] === undefined ? null : Number(match[2]) };
    };
    const a = side(first);
    const b = side(second);
    if (!a.colour || !b.colour) return null;
    const pa = a.percent ?? (b.percent === null ? 50 : 100 - b.percent);
    const pb = b.percent ?? 100 - pa;
    return a.colour.flatMap((ca) => b.colour!.map((cb) => mix(ca, pa / 100, cb, pb / 100)));
  }
  const gradient = /^linear-gradient\((.*)\)$/i.exec(text);
  if (gradient) {
    const stops = parts(gradient[1]!).filter((part) => !/^\d+deg$/.test(part)).map((part) => coloursOf(part.replace(/\s+\d+%$/, ''), tokens, current, depth + 1));
    return stops.some((stop) => stop === null) ? null : stops.flat() as Rgba[];
  }
  return null;
}

/** A colour over another: what the eye sees. */
export const over = (top: Rgba, under: Rgba): Rgba => {
  const a = top.a + under.a * (1 - top.a);
  if (a === 0) return { ...CLEAR };
  const channel = (k: 'r' | 'g' | 'b'): number => (top[k] * top.a + under[k] * under.a * (1 - top.a)) / a;
  return { r: channel('r'), g: channel('g'), b: channel('b'), a };
};

/** How light a solid colour is to the eye, 0 to 1, as WCAG counts it. */
export const luminance = ({ r, g, b }: Rgba): number => {
  const linear = (v: number): number => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
};

/** The WCAG contrast of two opaque colours. */
export function contrastOf(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * A text or a mark over a stack of backgrounds, from the top down; the page is the last. `min` is what it must reach:
 * 4.5 for text, 3 for large text and for marks such as icons and slider fills.
 */
export interface Pair {
  id: string; fg: string; stack: string[]; min: number;
  /** The token whose colour is `currentColor`, for a background in the colour of the text, or a text that has none of its own. */
  current?: string;
}

const page = ['--page-bg'];
const section = ['--section-bg', ...page];
const tile = ['--tile-bg', ...section];
const tileOn = ['--tile-on-bg', ...section];

/** The texts and marks of the dashboard that a theme can make hard to see. */
export const TEXT_PAIRS: readonly Pair[] = Object.freeze([
  { id: 'page', fg: '--page-fg', stack: page, min: 4.5 },
  { id: 'header', fg: '--header-eyebrow-fg', stack: page, min: 4.5 },
  { id: 'rail', fg: '--rail-item-fg', stack: page, min: 4.5 },
  { id: 'rail-active', fg: '--rail-indicator-fg', stack: ['--rail-indicator-bg', ...page], min: 4.5 },
  { id: 'chip', fg: '--chip-fg', stack: ['--chip-bg', ...page], min: 4.5 },
  { id: 'section', fg: '--section-fg', stack: section, min: 4.5 },
  { id: 'section-count', fg: '--section-count-fg', stack: section, min: 4.5 },
  { id: 'hero', fg: '--section-hero-fg', stack: ['--section-hero-bg', ...page], min: 4.5 },
  { id: 'hero-wave', fg: '--hero-wave-fg', stack: ['--section-hero-bg', ...page], min: 3 },
  { id: 'tile', fg: '--tile-fg', stack: tile, min: 4.5 },
  { id: 'tile-state', fg: '--tile-state-fg', stack: tile, min: 4.5 },
  { id: 'tile-icon', fg: '--tile-icon-fg', stack: ['--tile-icon-bg', ...tile], min: 3 },
  { id: 'tile-on', fg: '--tile-on-fg', stack: tileOn, min: 4.5 },
  { id: 'tile-icon-on', fg: '--tile-icon-on-fg', stack: ['--tile-icon-on-bg', ...tileOn], min: 3 },
  { id: 'tile-on-slider', fg: '--tile-on-slider-fill', stack: tileOn, min: 3 },
  { id: 'tile-alert', fg: '--tile-alert-fg', stack: ['--tile-alert-bg', ...section], min: 4.5 },
  { id: 'tile-warn', fg: '--tile-warn-fg', stack: ['--tile-warn-bg', ...section], min: 4.5 },
  { id: 'tile-icon-warn', fg: '--tile-icon-warn-fg', stack: ['--tile-icon-warn-bg', '--tile-warn-bg', ...section], min: 3 },
  { id: 'tile-cell-warn', fg: '--tile-cell-warn-fg', stack: ['--tile-cell-warn-bg', ...tile], min: 4.5 },
  { id: 'flow', fg: '--flow-fg', stack: ['--flow-bg', ...section], min: 4.5 },
  { id: 'sheet', fg: '--sheet-fg', stack: ['--sheet-bg'], min: 4.5 },
  { id: 'button', fg: '--button-filled-fg', stack: ['--button-filled-bg', '--sheet-bg'], min: 4.5 },
  { id: 'snackbar', fg: '--snackbar-fg', stack: ['--snackbar-bg'], min: 4.5 },
  { id: 'banner', fg: '--banner-fg', stack: ['--banner-bg', ...page], min: 4.5 },
  { id: 'rest', fg: '--rest-fg', stack: ['--rest-bg'], min: 4.5 },
  { id: 'hero-chart', fg: '--hero-chart-line', stack: ['--section-hero-bg', ...page], min: 3 },
  { id: 'window-chart', fg: '--chart-line', stack: ['--sheet-row-bg', '--sheet-bg'], min: 3 },
  { id: 'chart-tip', fg: '--chart-tip-fg', stack: ['--chart-tip-bg', '--sheet-bg'], min: 4.5 },
  { id: 'chart-band', fg: '--chart-band-on', stack: ['--chart-band-track', '--sheet-row-bg', '--sheet-bg'], current: '--sheet-fg', min: 3 },
  { id: 'tile-trend', fg: '--tile-fg', stack: ['--chart-tile-area', ...tile], current: '--tile-fg', min: 4.5 },
  { id: 'tile-trend-state', fg: '--tile-state-fg', stack: ['--chart-tile-area', ...tile], current: '--tile-fg', min: 4.5 },
  { id: 'mood', fg: '--widget-mood-pill-fg', stack: ['--widget-mood-pill-bg', ...tile], min: 4.5 },
  { id: 'mood-done', fg: '--widget-mood-done-fg', stack: ['--widget-mood-done-bg', ...tile], min: 4.5 },
  { id: 'person', fg: '--widget-person-fg', stack: ['--widget-person-bg', ...tile], min: 4.5 },
  { id: 'timeline-time', fg: '--widget-timeline-time-fg', stack: tile, min: 4.5 },
  { id: 'chart-line-3', fg: '--chart-line-3', stack: ['--sheet-row-bg', '--sheet-bg'], min: 3 },
  { id: 'chart-line-4', fg: '--chart-line-4', stack: ['--sheet-row-bg', '--sheet-bg'], min: 3 },
]);

/** The colours a block of a template can choose, each for letters and lines and as a pill with letters of its own. */
const BLOCK_ROLES = ['auto', 'primary', 'secondary', 'tertiary', 'surface', 'muted'] as const;
const blocks = (start: 'block-' | 'block-on-', on: string[], current: string): Pair[] => BLOCK_ROLES.flatMap((role) => [
  { id: `${start}${role}`, fg: `--${start}${role}-fg`, stack: on, current, min: 4.5 },
  { id: `${start}${role}-pill`, fg: `--${start}${role}-on-fill`, stack: [`--${start}${role}-fill`, ...on], current, min: 4.5 },
]);

/** What a template can draw with on a tile that is off, and on one that is on: the colours of its blocks, and the track of a dial. */
export const BLOCK_PAIRS: readonly Pair[] = Object.freeze([
  ...blocks('block-', tile, '--tile-fg'), ...blocks('block-on-', tileOn, '--tile-on-fg'),
  { id: 'dial-off', fg: '--dial-track-off', stack: tile, current: '--tile-fg', min: 3 },
  { id: 'dial-on', fg: '--dial-track-on', stack: tileOn, current: '--tile-on-fg', min: 3 },
]);

const BY_ID = new Map([...TEXT_PAIRS, ...BLOCK_PAIRS].map((pair) => [pair.id, pair]));
export const pairOf = (id: string): Pair | undefined => BY_ID.get(id);

const OF_BLOCKS = /^--(?:block|dial)-/;
/** Whether a colour of a block is one of `own`, or takes over one that is. */
function saidOf(tokens: Record<string, string>, own: ReadonlySet<string>, name: string): boolean {
  if (own.has(name)) return true;
  const other = /^var\((--block-[a-z-]+)\)$/.exec(tokens[name] ?? '')?.[1];
  return other !== undefined && saidOf(tokens, own, other);
}

/**
 * What is looked at for a theme: all texts, and the blocks it says something of itself, whatever it says. `own`: the custom
 * properties the theme sets, and those that follow something. The other colours of a block go with the colours of the theme,
 * and only matter to somebody who has a template with one: whoever shows that measures it there.
 */
export function pairsFor(tokens: Record<string, string>, own: Iterable<string>): readonly Pair[] {
  const said = new Set([...own].filter((name) => OF_BLOCKS.test(name)));
  return said.size === 0 ? TEXT_PAIRS : [...TEXT_PAIRS, ...BLOCK_PAIRS.filter(({ fg, stack }) => [fg, ...stack].some((name) => saidOf(tokens, said, name)))];
}

export interface Legibility { id: string; ratio: number; ok: boolean }

/**
 * How well each text stands out, at its worst: over a gradient or through a see-through surface, against every colour
 * that can lie beneath. A pair that cannot be worked out counts as unreadable. `under`: colours that take the place of a
 * layer in every stack, such as those of a photo behind the page.
 */
export function legibility(tokens: Record<string, string>, pairs: readonly Pair[] = TEXT_PAIRS, under?: { token: string; grounds: readonly Rgba[] }): Legibility[] {
  return pairs.map(({ id, fg, stack, min, current }) => {
    let grounds: Rgba[] = [{ r: 1, g: 1, b: 1, a: 1 }];
    for (const name of [...stack].reverse()) {
      const value = tokens[name];
      // the colour of the text over what lies beneath this layer, when the layer is made of it
      const text = current === undefined || tokens[current] === undefined ? null : coloursOf(tokens[current]!, tokens, grounds[0]!)?.[0] ?? null;
      const instead = name === under?.token ? under.grounds : null;
      const colours = instead ?? (value === undefined ? null : coloursOf(value, tokens, text));
      if (!colours || instead?.length === 0) return { id, ratio: 0, ok: false };
      grounds = grounds.flatMap((ground) => colours.map((colour) => over(colour, ground)));
    }
    let ratio = Infinity;
    // only a text in the colour of what it lies on is another one on every ground; one in the colour of the text around it has that
    const around = current === undefined ? null : coloursOf(tokens[current] ?? '', tokens)?.[0] ?? null;
    const same = coloursOf(tokens[fg] ?? '', tokens, around);
    for (const ground of grounds) {
      const text = same ?? coloursOf(tokens[fg] ?? '', tokens, ground);
      if (!text) return { id, ratio: 0, ok: false };
      for (const colour of text) ratio = Math.min(ratio, contrastOf(over(colour, ground), ground));
    }
    return { id, ratio: Math.round(ratio * 100) / 100, ok: ratio >= min };
  });
}

/** Every colour a stack of layers can show, from the top down to a white page, or to each of those that are given. Null when one is no colour. */
export function groundsOf(tokens: Record<string, string>, stack: readonly string[], ...beneath: readonly Rgba[]): Rgba[] | null {
  let grounds: Rgba[] = beneath.length > 0 ? [...beneath] : [WHITE];
  for (const name of [...stack].reverse()) {
    const value = tokens[name];
    const colours = value === undefined ? null : coloursOf(value, tokens);
    if (!colours) return null;
    grounds = grounds.flatMap((ground) => colours.map((colour) => over(colour, ground)));
  }
  return grounds;
}

/** How far apart two colours lie, 0 to 1. */
export const distance = (a: Rgba, b: Rgba): number => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b) / Math.sqrt(3);
const DANGER_DISTANCE = 0.04;

/** Every way a plain tile gets its background, from the top down: in a section with a frame, and in one without, which has no ground of its own. */
const PLAIN_IN_FRAME: readonly (readonly string[])[] = [['--tile-bg'], ['--tile-on-bg'], ['--flow-bg'], ['--camera-bg', '--camera-bg']];
const PLAIN_ON_PAGE: readonly (readonly string[])[] = [['--tile-frameless-bg'], ...PLAIN_IN_FRAME.slice(1)];

/** What a floor plan is drawn with, from the top down: the floor, a room on it, and on either the plate of a name, a value, or an area that is on. */
const ON_PLAN: readonly (readonly string[])[] = [['--plan-floor'], ['--plan-room', '--plan-floor']].flatMap((under) => [under, ...['--plan-plate', '--plan-pill-bg', '--plan-area-on'].map((own) => [own, ...under])]);
/** What a theme can say of those itself; an area has the colour of what is open. */
const SAID_OF_PLAN: readonly string[] = [...new Set(ON_PLAN.flat()), '--plan-open'];

/** From this contrast on a line is plainly seen. */
const MARK = 3;
/** From this much ground of its own on a tile is seen as a pane, that a line around another one tells apart; with less there is only the photo. */
const PANE = 0.4;
/** The line that only an alarm has, where a look draws one over a photo. */
function alarmLine(tokens: Record<string, string>): Rgba | null {
  const drawn = Number.parseFloat(tokens['--photo-alert-edge-width'] ?? '0') > 0;
  const [colour] = (drawn && coloursOf(tokens['--photo-alert-edge'] ?? '', tokens)) || [];
  return colour?.a === 1 ? colour : null;
}

/**
 * Whether a tile with an alarm still looks different from a plain tile: danger must always read as danger. `photo`: the
 * colours that a photo behind the page can give it beside its own (`photoGrounds`). With a photo every kind of plain tile
 * is looked at, wherever it stands, for what only the photo makes of it; a line around an alarm that stands out from both
 * tells it from a tile with a ground of its own as well. On a floor plan an alarm is a label in the same colour: that is
 * looked at for a theme that says itself how one is drawn.
 */
export function dangerStandsOut(tokens: Record<string, string>, photo: readonly Rgba[] = []): boolean {
  const page = groundsOf(tokens, ['--page-bg']);
  if (!page) return false;
  const line = photo.length > 0 ? alarmLine(tokens) : null;
  const isPane = (tile: readonly string[]): boolean => (coloursOf(tokens[tile[0]!] ?? '', tokens) ?? []).every(({ a }) => a >= PANE);
  const apart = (tile: readonly string[], under: readonly string[], beneath: readonly Rgba[]): boolean => {
    const [plain, alert] = [tile, ['--tile-alert-bg']].map((own) => groundsOf(tokens, [...own, ...under], ...beneath));
    const around = line && isPane(tile) ? line : null;
    return !!plain && !!alert && plain.every((a) => alert.every((b) => distance(a, b) >= DANGER_DISTANCE || (around !== null && [a, b].every((ground) => contrastOf(around, ground) >= MARK))));
  };
  const seen = [...page, ...photo];
  if (!apart(['--tile-bg'], ['--section-bg'], seen)) return false;
  const ownPlan = SAID_OF_PLAN.some((name) => tokens[name] !== undefined && tokens[name] !== rustigExpressive.components[name.slice(2)]);
  if (ownPlan && ON_PLAN.some((drawn) => [['--section-bg'], []].some((under) => !apart(drawn, under, page)))) return false;
  return photo.length === 0 || ([[PLAIN_IN_FRAME, ['--section-bg']], [PLAIN_ON_PAGE, []]] as const)
    .every(([tiles, under]) => tiles.every((tile) => apart(tile, under, seen) || !apart(tile, under, page)));
}

/** What an ordinary tile lies on beside `--tile-bg`: one that is on, one that starts a flow, a camera, and one in a section without a frame. */
export const TILE_GROUNDS: readonly string[] = ['--tile-on-bg', '--flow-bg', '--camera-bg', '--tile-frameless-bg'];

/**
 * Whether a tile with attention looks different from a plain tile and from an alarm: attention must read as more than
 * nothing, and as less than danger.
 */
export function warnStandsOut(tokens: Record<string, string>): boolean {
  const plain = groundsOf(tokens, ['--tile-bg', '--section-bg', '--page-bg']);
  const warn = groundsOf(tokens, ['--tile-warn-bg', '--section-bg', '--page-bg']);
  const alert = groundsOf(tokens, ['--tile-alert-bg', '--section-bg', '--page-bg']);
  if (!plain || !warn || !alert) return false;
  return warn.every((a) => [...plain, ...alert].every((b) => distance(a, b) >= DANGER_DISTANCE));
}

const WHITE: Rgba = { r: 1, g: 1, b: 1, a: 1 };

/** For a place that is hard to read: black or white, whichever stands out most at its worst. Null for an unknown place, or one nobody knows the colours of. */
export function betterText(tokens: Record<string, string>, id: string): '#111111' | '#ffffff' | null {
  const pair = pairOf(id);
  if (!pair) return null;
  // measured as every place is: a background in the colour of the text goes along with it
  const [black, white] = (['#111111', '#ffffff'] as const).map((text) => legibility({ ...tokens, [pair.fg]: text }, [pair])[0]!.ratio) as [number, number];
  if (black === 0) return null;
  return black >= white ? '#111111' : '#ffffff';
}

/** Black or white, whichever reads best on a plain colour: one of the two always does. */
export function inkOn(colour: string): '#000000' | '#ffffff' {
  const [ground] = coloursOf(colour, {}) ?? [WHITE];
  // so light is a colour that black and white stand out from alike
  const middle = Math.sqrt(1.05 * 0.05) - 0.05;
  return luminance(ground!) > middle ? '#000000' : '#ffffff';
}
