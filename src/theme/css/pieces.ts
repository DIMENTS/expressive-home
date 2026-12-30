import { assetName } from '../../files/resolve';
import { isLiveLamp } from '../bases';
import { entryOf } from '../values/catalogue';
import { SHADOW_BOUNDS, type Spec } from './allowed';
import type { Token } from './tokens';

// The pieces the values of own CSS are made of: each reads its tokens and writes them anew, or gives null.

export const SAFE_IDENT = /^-?[a-z_][a-z0-9_-]*$/i;
const PICTURE = /^data:image\/(png|jpeg|gif|webp|avif|svg\+xml)(;base64)?,[A-Za-z0-9+/=%._~-]*$/;
const COLOUR_FUNCTIONS = new Set(['rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch']);
export const GRADIENTS = new Set(['linear-gradient', 'radial-gradient', 'conic-gradient', 'repeating-linear-gradient', 'repeating-radial-gradient', 'repeating-conic-gradient']);
const GRADIENT_WORDS = new Set(['to', 'left', 'right', 'top', 'bottom', 'center', 'circle', 'ellipse', 'at', 'from', 'in', 'closest-side', 'closest-corner', 'farthest-side', 'farthest-corner',
  'srgb', 'srgb-linear', 'oklab', 'oklch', 'lab', 'lch', 'hsl', 'hwb', 'display-p3', 'shorter', 'longer', 'increasing', 'decreasing', 'hue']);
const COLOUR_SPACES = new Set(['srgb', 'srgb-linear', 'oklab', 'oklch', 'lab', 'lch', 'hsl', 'hwb', 'display-p3', 'xyz', 'shorter', 'longer', 'increasing', 'decreasing', 'hue']);
export const LENGTH_UNITS: Record<string, number> = { px: 1, em: 16, rem: 16, ch: 8, ex: 8 };
/** A factor of a unit, only for units of the list: `constructor` is no unit. */
export const unitOf = (table: Record<string, number>, unit: string | undefined): number | undefined => (unit !== undefined && Object.hasOwn(table, unit) ? table[unit] : undefined);
/** Degrees in a unit of an angle. */
export const ANGLE_UNITS: Record<string, number> = { deg: 1, turn: 360, rad: 180 / Math.PI, grad: 0.9 };
const isAngle = (token: Token): boolean => token.type === 'dimension' && unitOf(ANGLE_UNITS, token.unit) !== undefined;
export const NAMED_COLOURS = new Set([
  'transparent', 'currentcolor', 'black', 'white', 'red', 'green', 'blue', 'yellow', 'orange', 'purple', 'pink', 'brown', 'gray', 'grey', 'silver', 'gold',
  'navy', 'teal', 'olive', 'maroon', 'lime', 'aqua', 'cyan', 'magenta', 'fuchsia', 'indigo', 'violet', 'coral', 'salmon', 'tomato', 'crimson', 'khaki',
  'beige', 'ivory', 'linen', 'lavender', 'plum', 'orchid', 'tan', 'chocolate', 'sienna', 'peru', 'wheat', 'snow', 'honeydew', 'mintcream', 'azure',
  'aliceblue', 'ghostwhite', 'whitesmoke', 'seashell', 'oldlace', 'floralwhite', 'cornsilk', 'lemonchiffon', 'darkgreen', 'darkblue', 'darkred',
  'darkgray', 'darkgrey', 'lightgray', 'lightgrey', 'dimgray', 'dimgrey', 'slategray', 'slategrey', 'steelblue', 'skyblue', 'royalblue', 'midnightblue',
  'forestgreen', 'seagreen', 'limegreen', 'springgreen', 'turquoise', 'firebrick', 'darkorange', 'goldenrod', 'rebeccapurple', 'hotpink', 'deeppink',
]);

export const trim = (tokens: Token[]): Token[] => {
  let start = 0;
  let end = tokens.length;
  while (start < end && tokens[start]!.type === 'space') start += 1;
  while (end > start && tokens[end - 1]!.type === 'space') end -= 1;
  return tokens.slice(start, end);
};

/** What ends a piece of a value, and what begins one. */
const ENDS: readonly Token['type'][] = ['number', 'percentage', 'dimension', 'ident', 'hash', 'string', 'url', ')'];
const BEGINS: readonly Token['type'][] = ['number', 'percentage', 'dimension', 'ident', 'hash', 'string', 'url', 'function'];
/** A value with a space between every two pieces that touch, as around a comment: written without one, two numbers would become another one. */
export const apart = (tokens: Token[]): Token[] => tokens.flatMap((token, at) => (
  at > 0 && ENDS.includes(tokens[at - 1]!.type) && BEGINS.includes(token.type) ? [{ type: 'space', value: ' ', line: token.line }, token] : [token]));

/** Splits at the commas outside brackets. */
export function splitCommas(tokens: Token[]): Token[][] {
  const out: Token[][] = [[]];
  let depth = 0;
  for (const token of tokens) {
    if (token.type === '(' || token.type === 'function' || token.type === '[') depth += 1;
    else if (token.type === ')' || token.type === ']') depth -= 1;
    if (token.type === 'comma' && depth === 0) out.push([]);
    else out.at(-1)!.push(token);
  }
  return out.map(trim);
}

/** The arguments of a function at `at`: the tokens up to its closing bracket, and where that is. */
export function argsOf(tokens: Token[], at: number): { args: Token[]; end: number } | null {
  let depth = 1;
  for (let i = at + 1; i < tokens.length; i += 1) {
    const type = tokens[i]!.type;
    if (type === 'function' || type === '(') depth += 1;
    else if (type === ')') {
      depth -= 1;
      if (depth === 0) return { args: tokens.slice(at + 1, i), end: i };
    }
  }
  return null;
}

const FAMILY = /^[A-Za-z0-9 _-]{1,64}$/;
/** What the letters of the house are called on the page. Only their name in the files leads there, so that it is known which are used. */
const OF_HOUSE = /^\s*own-/i;

/** A family of letters by its name, which can be a file of the house. */
export function family({ type, value }: Token, ctx: Pick<Context, 'files' | 'letter'>): string | null {
  const file = ctx.files && type === 'string' ? assetName(value) : null;
  const name = file === null ? value : ctx.letter?.(file) ?? '';
  if (file === null && ctx.files && OF_HOUSE.test(value)) return null;
  if (type === 'string') return FAMILY.test(name) ? `"${name}"` : null;
  return SAFE_IDENT.test(name) ? name : null;
}

/** A setting of the theme a value may refer to: one that the editor can set, or a colour role it can set. */
function referable(name: string): boolean {
  const entry = entryOf(name);
  return entry !== undefined && entry.kind.kind !== 'fixed';
}

/** What a value is read for: the property’s own list, and what its part may do. */
export interface Context {
  spec: Spec;
  picture: boolean;
  /** A picture may be a file of the house, by its name. */
  files: boolean;
  /** What a letter of the house is called on the page, or null where it is not there; null where none can be used. */
  letter: ((name: string) => string | null) | null;
  /** Those that move a colour, on every part. */
  keyframes: ReadonlySet<string>;
  /** Those that move anything else, or that as well, inside a free place; null in version 1. */
  insideKeyframes: ReadonlySet<string> | null;
  prefix: string;
  container: boolean;
  holdsTiles: boolean;
}

export const join = (pieces: string[]): string => pieces.join('').replace(/ {2,}/g, ' ').replace(/ ?, ?/g, ',').replace(/\( /g, '(').replace(/ \)/g, ')').trim();

export function length(token: Token, bounds: readonly [number, number] | undefined): string | null {
  const unit = token.unit ?? '';
  const factor = unitOf(LENGTH_UNITS, unit);
  if (factor === undefined || bounds === undefined || token.number === undefined) return null;
  const px = token.number * factor;
  return px >= bounds[0] && px <= bounds[1] ? token.value.toLowerCase() : null;
}

/** How deep colours may mix within one another. */
const MAX_MIX_DEPTH = 3;

/** A colour on its own: a hex, a name, a role or setting of the theme, or a colour function of plain numbers. */
export function colour(tokens: Token[], ctx: Context, depth = 0): string | null {
  if (depth > MAX_MIX_DEPTH) return null;
  const parts = trim(tokens);
  if (parts.length === 0) return null;
  const first = parts[0]!;
  if (parts.length === 1) {
    if (first.type === 'hash') return [3, 4, 6, 8].includes(first.value.length) && /^[0-9a-f]+$/i.test(first.value) ? `#${first.value.toLowerCase()}` : null;
    if (first.type === 'ident') {
      const lower = first.value.toLowerCase();
      return NAMED_COLOURS.has(lower) ? (lower === 'currentcolor' ? 'currentColor' : lower) : null;
    }
  }
  if (first.type !== 'function') return null;
  const found = argsOf(parts, 0);
  if (!found || found.end !== parts.length - 1) return null;
  const name = first.value.toLowerCase();
  if (name === 'var') return variable(found.args) ?? (ctx.files ? ofLamp(found.args) : null);
  if (COLOUR_FUNCTIONS.has(name)) {
    const out: string[] = [];
    for (const token of found.args) {
      if (token.type === 'space') out.push(' ');
      else if (token.type === 'comma') out.push(',');
      else if (token.type === 'delim' && token.value === '/') out.push('/');
      else if (token.type === 'number' || token.type === 'percentage') out.push(token.value);
      else if (isAngle(token)) out.push(token.value.toLowerCase());
      else if (token.type === 'ident' && token.value.toLowerCase() === 'none') out.push('none');
      else return null;
    }
    return `${name}(${join(out)})`;
  }
  if (name === 'color-mix') {
    const groups = splitCommas(found.args);
    if (groups.length !== 3) return null;
    const space = groups[0]!.filter((token) => token.type !== 'space');
    if (space[0]?.type !== 'ident' || space[0].value.toLowerCase() !== 'in' || !space.slice(1).every((token) => token.type === 'ident' && COLOUR_SPACES.has(token.value.toLowerCase()))) return null;
    const sides = groups.slice(1).map((group) => {
      const last = group.at(-1);
      if (last?.type === 'percentage' && last.number !== undefined && last.number >= 0 && last.number <= 100) {
        const own = colour(group.slice(0, -1), ctx, depth + 1);
        return own === null ? null : `${own} ${last.value}`;
      }
      return colour(group, ctx, depth + 1);
    });
    if (sides.some((side) => side === null)) return null;
    return `color-mix(in ${space.slice(1).map((token) => token.value.toLowerCase()).join(' ')},${sides.join(',')})`;
  }
  return null;
}

/** The one name that is all there is between the brackets of `var()`. */
function nameIn(args: Token[]): string | null {
  const inside = trim(args);
  return inside.length === 1 && inside[0]!.type === 'ident' ? inside[0]!.value : null;
}

/** What `var()` refers to, written anew: only a setting of the theme, and nothing to fall back on. */
export function variable(args: Token[]): string | null {
  const name = nameIn(args);
  return name?.startsWith('--') && SAFE_IDENT.test(name.slice(2)) && referable(name.slice(2)) ? `var(${name})` : null;
}

/** The colour of a light the theme has a place for, with the main colour where the page has no such light. */
function ofLamp(args: Token[]): string | null {
  const name = nameIn(args);
  return name !== null && isLiveLamp(name) ? `var(${name},var(--c-primary))` : null;
}

/** A picture that is written out in the CSS itself, or a file of the house by its name: `url("asset:zonnestraal")`. */
export function picture(token: Token, tokens: Token[], at: number, files: boolean): { text: string; end: number } | null {
  const isPicture = (address: string): boolean => PICTURE.test(address) || (files && assetName(address) !== null);
  if (token.type === 'url') return isPicture(token.value) ? { text: `url("${token.value}")`, end: at } : null;
  if (token.type === 'function' && token.value.toLowerCase() === 'url') {
    const found = argsOf(tokens, at);
    const inside = found ? trim(found.args) : [];
    if (!found || inside.length !== 1 || inside[0]!.type !== 'string' || !isPicture(inside[0]!.value)) return null;
    return { text: `url("${inside[0]!.value}")`, end: found.end };
  }
  return null;
}

export function gradient(args: Token[], ctx: Context): string | null {
  const out: string[] = [];
  for (const group of splitCommas(args)) {
    const pieces: string[] = [];
    let at = 0;
    while (at < group.length) {
      const token = group[at]!;
      if (token.type === 'space') { pieces.push(' '); at += 1; continue; }
      if (token.type === 'ident' && GRADIENT_WORDS.has(token.value.toLowerCase())) { pieces.push(token.value.toLowerCase()); at += 1; continue; }
      if (isAngle(token)) { pieces.push(token.value.toLowerCase()); at += 1; continue; }
      if (token.type === 'percentage' || (token.type === 'number' && token.number === 0)) { pieces.push(token.value); at += 1; continue; }
      if (token.type === 'dimension') {
        const own = length(token, [-2000, 2000]);
        if (own === null) return null;
        pieces.push(own); at += 1; continue;
      }
      // a colour: a single token, or a function with its arguments
      const end = token.type === 'function' ? argsOf(group, at)?.end ?? -1 : at;
      if (end < 0) return null;
      const own = colour(group.slice(at, end + 1), ctx);
      if (own === null) return null;
      pieces.push(own);
      at = end + 1;
    }
    out.push(join(pieces));
  }
  return out.join(',');
}

export function shadow(groups: Token[][], ctx: Context): string | null {
  const out: string[] = [];
  const box = ctx.spec.shadow === 'box';
  for (const group of groups) {
    if (group.length === 1 && group[0]!.type === 'ident' && group[0]!.value.toLowerCase() === 'none') { out.push('none'); continue; }
    const lengths: string[] = [];
    const values: number[] = [];
    let tint: string | null = null;
    let inset = false;
    let at = 0;
    while (at < group.length) {
      const token = group[at]!;
      if (token.type === 'space') { at += 1; continue; }
      if (box && token.type === 'ident' && token.value.toLowerCase() === 'inset' && !inset) { inset = true; at += 1; continue; }
      if ((token.type === 'dimension' && unitOf(LENGTH_UNITS, token.unit) !== undefined) || (token.type === 'number' && token.number === 0)) {
        values.push((token.number ?? 0) * (unitOf(LENGTH_UNITS, token.unit) ?? 1));
        lengths.push(token.type === 'number' ? '0' : token.value.toLowerCase());
        at += 1;
        continue;
      }
      if (tint !== null) return null;
      const end = token.type === 'function' ? argsOf(group, at)?.end ?? -1 : at;
      if (end < 0) return null;
      tint = colour(group.slice(at, end + 1), ctx);
      if (tint === null) return null;
      at = end + 1;
    }
    const most = box ? 4 : 3;
    if (lengths.length < 2 || lengths.length > most) return null;
    const [x, y, blur = 0, spread = 0] = values as [number, number, number?, number?];
    if (Math.abs(x) > SHADOW_BOUNDS.offset || Math.abs(y) > SHADOW_BOUNDS.offset || blur < 0 || blur > SHADOW_BOUNDS.blur || Math.abs(spread) > SHADOW_BOUNDS.spread) return null;
    out.push([inset ? 'inset' : '', ...lengths, tint ?? ''].filter(Boolean).join(' '));
  }
  return out.join(',');
}
