// Mixed colours for a browser that does not know `color-mix()` (Chrome 107 to 110). Where both colours are known they are
// mixed here, to the same colour; where one is the colour of the text or something of an element itself, what comes closest
// stands in its place. Only the ways in which the app writes them: `color-mix(in srgb, …)`.

/** Red, green and blue from 0 to 255, and how solid it is from 0 to 1. */
type Colour = readonly [r: number, g: number, b: number, a: number];
export type Lookup = (name: string) => string;

const START = 'color-mix(';
const DEPTH = 12;
/** What a thin layer of a colour that is not known here looks like: a grey that shows on light and on dark. */
const GREY = '128, 128, 128';

/** Where the bracket that opens just before `from` closes. */
function closes(text: string, from: number): number {
  let depth = 1;
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === '(') depth += 1;
    else if (text[at] === ')' && (depth -= 1) === 0) return at;
  }
  return -1;
}

/** Parts between commas, but not between those inside brackets. */
function parts(text: string): string[] {
  const found: string[] = [];
  let [depth, from] = [0, 0];
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === '(') depth += 1;
    else if (text[at] === ')') depth -= 1;
    else if (text[at] === ',' && depth === 0) { found.push(text.slice(from, at).trim()); from = at + 1; }
  }
  found.push(text.slice(from).trim());
  return found;
}

/** The text with every outermost `color-mix()` in it written anew. */
export function eachMix(text: string, write: (mix: string) => string): string {
  let out = '';
  let from = 0;
  for (let at = text.indexOf(START); at >= 0; at = text.indexOf(START, from)) {
    const end = closes(text, at + START.length);
    if (end < 0) break;
    out += text.slice(from, at) + write(text.slice(at, end + 1));
    from = end + 1;
  }
  return out + text.slice(from);
}

/** The text with the value of every `var()` in its place; null when one is not there and has nothing to stand in for it. */
function filled(text: string, lookup: Lookup, depth = 0): string | null {
  if (depth > DEPTH) return null;
  const at = text.indexOf('var(');
  if (at < 0) return text;
  const end = closes(text, at + 4);
  if (end < 0) return null;
  const inside = text.slice(at + 4, end);
  const comma = inside.indexOf(',');
  const name = (comma < 0 ? inside : inside.slice(0, comma)).trim();
  const value = lookup(name).trim() || (comma < 0 ? '' : inside.slice(comma + 1).trim());
  const here = value === '' ? null : filled(value, lookup, depth + 1);
  const rest = filled(text.slice(end + 1), lookup, depth);
  return here === null || rest === null ? null : text.slice(0, at) + here + rest;
}

interface Side { colour: string; percent: string | null }

/** A colour of a mix with how much of it: '40%', a `var()` that says so, or null. */
function side(part: string): Side {
  const match = /^([^]*\S)\s+(\d+(?:\.\d+)?%|var\([^()]*\))$/.exec(part);
  return match ? { colour: match[1]!, percent: match[2]! } : { colour: part, percent: null };
}

function sides(mix: string): [Side, Side] | null {
  const [space, first, second, more] = parts(mix.slice(START.length, -1));
  return space === 'in srgb' && first !== undefined && second !== undefined && more === undefined ? [side(first), side(second)] : null;
}

/** A plain colour, or a mix of those; null for any other. */
function colourOf(text: string): Colour | null {
  if (/^transparent$/i.test(text)) return [0, 0, 0, 0];
  const hex = /^#([0-9a-f]{3,8})$/i.exec(text)?.[1];
  if (hex !== undefined && hex.length !== 5 && hex.length !== 7) {
    const pairs = hex.length < 6 ? hex.split('').map((one) => one + one) : hex.match(/../g)!;
    const [r, g, b, a = 255] = pairs.map((pair) => Number.parseInt(pair, 16));
    return [r!, g!, b!, a / 255];
  }
  const rgb = /^rgba?\(([^()]+)\)$/i.exec(text)?.[1];
  if (rgb !== undefined) {
    const [r, g, b, a] = rgb.split(/[\s,/]+/).filter(Boolean).map((one) => (one.endsWith('%') ? Number.parseFloat(one) / 100 : Number(one)));
    return [r, g, b].some((one) => one === undefined || Number.isNaN(one)) ? null : [r!, g!, b!, a ?? 1];
  }
  if (!text.startsWith(START) || closes(text, START.length) !== text.length - 1) return null;
  const both = sides(text);
  const [first, second] = both ? [colourOf(both[0].colour), colourOf(both[1].colour)] : [null, null];
  if (!both || !first || !second) return null;
  const said = both.map(({ percent }) => (percent === null ? null : Number.parseFloat(percent) / 100));
  const one = said[0] ?? (said[1] === null ? 0.5 : 1 - said[1]!);
  const other = said[1] ?? 1 - one;
  const total = one + other;
  if (!(total > 0)) return null;
  const solid = (first[3] * one + second[3] * other) / total;
  const channel = (at: 0 | 1 | 2): number => (solid === 0 ? 0 : (first[at] * first[3] * one + second[at] * second[3] * other) / total / solid);
  return [channel(0), channel(1), channel(2), solid * Math.min(1, total)];
}

/** The colour of a mix as a browser would work it out, or null when it is not known here. */
export function mixed(mix: string, lookup: Lookup): string | null {
  const text = filled(mix, lookup);
  const colour = text === null ? null : colourOf(text.trim());
  return colour && `rgba(${colour.slice(0, 3).map((one) => Math.round(one)).join(', ')}, ${Number(colour[3].toFixed(3))})`;
}

/** What comes closest without knowing the colours: the one there is most of, or a thin layer of grey. */
export function nearest(mix: string): string {
  const both = sides(mix);
  if (!both) return 'transparent';
  const [first, second] = both;
  const clear = (one: Side): boolean => /^transparent$/i.test(one.colour);
  const plain = (one: Side): string => eachMix(one.colour, nearest);
  const known = (one: Side): number | null => (one.percent?.endsWith('%') ? Number.parseFloat(one.percent) : null);
  if (clear(first) || clear(second)) {
    const [seen, other] = clear(second) ? [first, second] : [second, first];
    const part = known(seen) ?? (seen.percent !== null ? null : known(other) !== null ? 100 - known(other)! : 50);
    if (part !== null && part >= 50) return plain(seen);
    return `rgba(${GREY}, ${part === null ? seen.percent : part / 100})`;
  }
  // a colour with a little of another over it, as where a mouse stands: without that it is still the same thing
  const part = known(first) ?? (first.percent !== null ? 0 : known(second) !== null ? 100 - known(second)! : 50);
  return part >= 50 ? plain(first) : plain(second);
}

/** Whether a mix in a style is one of tokens alone, which are known where the theme is put on. */
export const ofTokens = (mix: string): boolean => !/currentcolor|var\(\s*--_/i.test(mix);
