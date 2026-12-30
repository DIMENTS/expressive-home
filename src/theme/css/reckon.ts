import { entryOf } from '../values/catalogue';
import { ACROSS_UNITS, BOX_UNITS, type Spec } from './allowed';
import { LENGTH_UNITS, argsOf, splitCommas, trim, unitOf, variable } from './pieces';
import type { Token } from './tokens';

// A size inside a free place may be a share of its box, a size of the theme, or a sum of those. It is written anew when
// what comes of it stays within the bounds of the property, as far as that can be known before the page is there.

/** What a size has to stay within. */
export type Bounds = Pick<Spec, 'length' | 'percentage' | 'em' | 'box' | 'across' | 'floor'>;
type Range = readonly [number, number];
type Unit = 'length' | 'percentage' | 'box';

/** Functions, and brackets, within one another. */
const DEEPEST = 2;
/** Sums of fractions come out a hair beside the bound they are on. */
const HAIR = 1e-9;

/** A number or a size, or what a sum of them comes to. */
interface Amount {
  text: string;
  /** A plain number, which only multiplies and divides. */
  factor: boolean;
  /** One value on its own: that is no sum. */
  alone: boolean;
  /** Between which it lies: in px, in em where a property is measured in em, or without a unit. What it is a share of can be of any size. */
  low: number;
  high: number;
  /** The most there is of every unit. */
  most: Readonly<Record<Unit, number>>;
}

const NONE: Amount['most'] = { length: 0, percentage: 0, box: 0 };
const reach = (range: Range | undefined): number => (range ? Math.max(Math.abs(range[0]), Math.abs(range[1])) + HAIR : -1);
/** Zero times a size that can be of any size is zero. */
const times = (size: number, by: number): number => (by === 0 ? 0 : size * by);

const factor = (text: string, n: number): Amount => ({ text, factor: true, alone: true, low: n, high: n, most: NONE });
/** A size that is known: so many px, or em. */
const known = (text: string, low: number, high: number, bounds: Bounds): Amount | null => {
  const most = Math.max(Math.abs(low), Math.abs(high));
  return most <= reach(bounds.em ?? bounds.length) ? { text, factor: false, alone: true, low, high, most: { ...NONE, length: most } } : null;
};
/** A share of something: it can be of any size, on the side of its sign. */
const share = (text: string, n: number, unit: 'percentage' | 'box', range: Range | undefined): Amount | null => (
  Math.abs(n) <= reach(range) ? { text, factor: false, alone: true, low: n < 0 ? -Infinity : 0, high: n > 0 ? Infinity : 0, most: { ...NONE, [unit]: Math.abs(n) } } : null);

/** How many of what a property is measured in go in a unit. */
const unitIn = (bounds: Bounds, unit: string | undefined): number | undefined => (bounds.em ? unitOf({ em: 1, rem: 1 }, unit) : unitOf(LENGTH_UNITS, unit));

function value(token: Token, bounds: Bounds): Amount | null {
  const n = token.number;
  if (n === undefined || !Number.isFinite(n)) return null;
  const text = token.value.toLowerCase();
  if (token.type === 'number') return factor(text, n);
  // of a letter, a share is a share of the letters around it, as an em is
  if (token.type === 'percentage') return bounds.em ? known(text, n / 100, n / 100, bounds) : share(text, n, 'percentage', bounds.percentage);
  if (BOX_UNITS.includes(token.unit ?? '')) return bounds.across && !ACROSS_UNITS.includes(token.unit!) ? null : share(text, n, 'box', bounds.box);
  const unit = unitIn(bounds, token.unit);
  return unit === undefined ? null : known(text, n * unit, n * unit, bounds);
}

/** A size of the theme: whatever a theme makes of it has to fit. */
function ofTheme(args: Token[], bounds: Bounds): Amount | null {
  const text = variable(args);
  const kind = text === null ? undefined : entryOf(text.slice('var(--'.length, -1))?.kind;
  if (text === null || (kind?.kind !== 'size' && kind?.kind !== 'corner')) return null;
  const unit = kind.kind === 'corner' ? 'px' : kind.unit;
  if (unit === '%') return bounds.em || Math.abs(kind.min) > reach(bounds.percentage) ? null : share(text, kind.max, 'percentage', bounds.percentage);
  const each = unitIn(bounds, unit);
  return each === undefined ? null : known(text, kind.min * each, kind.max * each, bounds);
}

const more = (a: Amount, b: Amount): Amount['most'] => ({ length: a.most.length + b.most.length, percentage: a.most.percentage + b.most.percentage, box: a.most.box + b.most.box });

function added(a: Amount, b: Amount | null, less: boolean): Amount | null {
  if (b === null || a.factor !== b.factor) return null;
  return {
    text: `${a.text} ${less ? '-' : '+'} ${b.text}`, factor: a.factor, alone: false,
    low: a.low + (less ? -b.high : b.low), high: a.high + (less ? -b.low : b.high), most: more(a, b),
  };
}

function multiplied(a: Amount, b: Amount | null, by: string): Amount | null {
  if (b === null || (by === '/' ? !b.factor || b.low === 0 : !a.factor && !b.factor)) return null;
  const [size, number] = b.factor ? [a, by === '/' ? 1 / b.low : b.low] : [b, a.low];
  const ends = [times(size.low, number), times(size.high, number)];
  const all = Math.abs(number);
  return {
    text: `${a.text} ${by} ${b.text}`, factor: a.factor && b.factor, alone: false, low: Math.min(...ends), high: Math.max(...ends),
    most: { length: size.most.length * all, percentage: size.most.percentage * all, box: size.most.box * all },
  };
}

/** What is between brackets, or one side of min(), max() and clamp(). */
function sum(tokens: Token[], bounds: Bounds, depth: number): Amount | null {
  const parts = trim(tokens);
  let at = 0;
  const spaces = (): boolean => {
    const from = at;
    while (parts[at]?.type === 'space') at += 1;
    return at > from;
  };
  const sign = (which: string): string | null => (parts[at]?.type === 'delim' && which.includes(parts[at]!.value) ? parts[at]!.value : null);
  const one = (): Amount | null => {
    const token = parts[at];
    if (token === undefined) return null;
    if (token.type !== 'function' && token.type !== '(') { at += 1; return value(token, bounds); }
    const found = argsOf(parts, at);
    if (!found) return null;
    at = found.end + 1;
    if (token.type === 'function') return called(token.value.toLowerCase(), found.args, bounds, depth);
    const own = depth < DEEPEST ? sum(found.args, bounds, depth + 1) : null;
    return own && { ...own, text: `(${own.text})` };
  };
  const product = (): Amount | null => {
    let own = one();
    while (own !== null) {
      const from = at;
      spaces();
      const by = sign('*/');
      if (by === null) { at = from; break; }
      at += 1;
      spaces();
      own = multiplied(own, one(), by);
    }
    return own;
  };
  let own = product();
  // around + and - there is always a space; without one it is the sign of a number
  while (own !== null && at < parts.length) {
    const before = spaces();
    const which = sign('+-');
    at += 1;
    own = before && which !== null && spaces() ? added(own, product(), which === '-') : null;
  }
  return own;
}

function called(name: string, args: Token[], bounds: Bounds, depth: number): Amount | null {
  if (name === 'var') return ofTheme(args, bounds);
  if (depth >= DEEPEST) return null;
  const sides = splitCommas(args);
  if (name === 'calc') {
    const own = sides.length === 1 ? sum(args, bounds, depth + 1) : null;
    return own === null || own.alone ? null : { ...own, text: `calc(${own.text})` };
  }
  if (name !== 'min' && name !== 'max' && name !== 'clamp') return null;
  if (name === 'clamp' ? sides.length !== 3 : sides.length < 2) return null;
  const own: Amount[] = [];
  for (const side of sides) {
    const next = sum(side, bounds, depth + 1);
    if (next === null || next.factor !== (own[0] ?? next).factor) return null;
    own.push(next);
  }
  const ends = (which: 'low' | 'high'): number => {
    const all = own.map((side) => side[which]);
    return name === 'min' ? Math.min(...all) : name === 'max' ? Math.max(...all) : Math.max(all[0]!, Math.min(all[1]!, all[2]!));
  };
  const most = (unit: Unit): number => Math.max(...own.map((side) => side.most[unit]));
  return {
    text: `${name}(${own.map((side) => side.text).join(',')})`, factor: own[0]!.factor, alone: false, low: ends('low'), high: ends('high'),
    most: { length: most('length'), percentage: most('percentage'), box: most('box') },
  };
}

/** Whether what came of it stays within the bounds; where the size of the box decides, as far as that can be told. */
function fits(own: Amount, bounds: Bounds): boolean {
  const range = bounds.em ?? bounds.length ?? [0, 0];
  const over = (most: number, within: Range | undefined): boolean => most > 0 && most > reach(within);
  if (own.factor || over(own.most.length, range) || over(own.most.percentage, bounds.percentage) || over(own.most.box, bounds.box)) return false;
  const least = own.low >= range[0] - HAIR;
  if (own.most.percentage === 0 && own.most.box === 0) return least && own.high <= range[1] + HAIR;
  return own.high >= range[0] - HAIR && own.low <= range[1] + HAIR && (least || !bounds.floor);
}

/** The size at `at`, when it is a share of the box, a size of the theme or a sum; null for anything else, and for what goes past its bounds. */
export function reckoned(tokens: Token[], at: number, bounds: Bounds): { text: string; end: number } | null {
  const token = tokens[at]!;
  if (token.type === 'dimension' && BOX_UNITS.includes(token.unit ?? '')) {
    const own = value(token, bounds);
    const [least, most] = bounds.box ?? [0, 0];
    return own && token.number! >= least && token.number! <= most && fits(own, bounds) ? { text: own.text, end: at } : null;
  }
  const found = token.type === 'function' ? argsOf(tokens, at) : null;
  const own = found ? called(token.value.toLowerCase(), found.args, bounds, 0) : null;
  return own && fits(own, bounds) ? { text: own.text, end: found!.end } : null;
}
