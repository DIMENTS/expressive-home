import { SHAPE_TOKENS } from '../shapes';
import { FILTER_BOUNDS, GLASS, SHAPE_POINTS, TURN_BOUNDS, type Spec } from './allowed';
import { ANGLE_UNITS, SAFE_IDENT, argsOf, length, shadow, splitCommas, trim, unitOf, type Context } from './pieces';
import { reckoned, type Bounds } from './reckon';
import type { Token } from './tokens';

// The values that only the inside of a free place has: each reads its tokens and writes them anew, or gives null.

/** Rows or columns of a grid own CSS may name, together: every one of them costs the page work, on every tile. */
const MOST_TRACKS = 24;
const MOST_REPEAT = 12;
const MOST_FR = 100;
/** The line of a grid farthest from its start or end, and the most of them something may cover. */
const MOST_LINE = 24;
const MOST_SPAN = 12;
/** Cells of a grid with named areas, each way. */
const MOST_CELLS = 6;
/** An axis or a feature of a letter: four letters or digits. */
const TAG = /^[A-Za-z0-9]{4}$/;
const MOST_AXIS = 1000;
const MOST_FEATURE = 99;

const isWord = (token: Token | undefined, word: string): boolean => token?.type === 'ident' && token.value.toLowerCase() === word;
const wordsOf = (tokens: Token[]): Token[] => tokens.filter((token) => token.type !== 'space');

const isNone = (tokens: Token[]): boolean => tokens.length === 1 && isWord(tokens[0], 'none');
const within = (n: number, [least, most]: readonly [number, number]): boolean => n >= least && n <= most;

// ----- sizes -----

/** One size at `at`: a length, a percentage, zero, a share of the box, a size of the theme or a sum. */
function sizeAt(tokens: Token[], at: number, bounds: Bounds): { text: string; end: number } | null {
  const token = tokens[at]!;
  if (token.type === 'number') return token.number === 0 && bounds.length && within(0, bounds.length) ? { text: '0', end: at } : null;
  if (token.type === 'percentage') return bounds.percentage && within(token.number!, bounds.percentage) ? { text: token.value, end: at } : null;
  const own = length(token, bounds.length);
  return own !== null ? { text: own, end: at } : reckoned(tokens, at, bounds);
}

/** Sizes, and words beside them, one after the other; null when there is anything else. */
function sizes(tokens: Token[], bounds: Bounds, words: readonly string[] = []): string[] | null {
  const out: string[] = [];
  for (let at = 0; at < tokens.length; at += 1) {
    const token = tokens[at]!;
    if (token.type === 'space') continue;
    if (token.type === 'ident' && words.includes(token.value.toLowerCase())) { out.push(token.value.toLowerCase()); continue; }
    const own = sizeAt(tokens, at, bounds);
    if (own === null) return null;
    out.push(own.text);
    at = own.end;
  }
  return out;
}

/** So many of them, and no other number. */
const between = <T>(list: T[] | null, least: number, most: number): T[] | null => (list !== null && list.length >= least && list.length <= most ? list : null);

// ----- rows and columns -----

/** The size of one row or column: a length, a share, a word, or what minmax() and fit-content() make of those. */
function track(token: Token, args: Token[] | null, ctx: Context): string | null {
  const { keywords, length: bounds, percentage } = ctx.spec;
  if (args !== null) {
    const name = token.value.toLowerCase();
    const sides = splitCommas(args);
    if (sides.length !== (name === 'minmax' ? 2 : name === 'fit-content' ? 1 : -1)) return null;
    const own = sides.map((side) => {
      const reached = side.length > 0 ? reckoned(side, 0, ctx.spec) : null;
      if (reached) return reached.end === side.length - 1 ? reached.text : null;
      return side.length === 1 && side[0]!.type !== 'function' ? track(side[0]!, null, ctx) : null;
    });
    return own.includes(null) ? null : `${name}(${own.join(',')})`;
  }
  const n = token.number;
  if (token.type === 'ident') {
    const lower = token.value.toLowerCase();
    return lower !== 'none' && keywords?.includes(lower) ? lower : null;
  }
  if (token.type === 'number') return n === 0 ? '0' : null;
  if (token.type === 'percentage') return percentage && n! >= percentage[0] && n! <= percentage[1] ? token.value : null;
  if (token.type !== 'dimension') return null;
  if (token.unit === 'fr') return n! >= 0 && n! <= MOST_FR ? token.value.toLowerCase() : null;
  return length(token, bounds);
}

/** Rows or columns: sizes, names of lines between square brackets, and repeat() with a number. */
function tracks(tokens: Token[], ctx: Context, within = false): { text: string; count: number } | null {
  const parts = trim(tokens);
  if (!within && parts.length === 1 && isWord(parts[0], 'none')) return ctx.spec.keywords?.includes('none') ? { text: 'none', count: 0 } : null;
  const out: string[] = [];
  let count = 0;
  for (let at = 0; at < parts.length; at += 1) {
    const token = parts[at]!;
    if (token.type === 'space') continue;
    if (token.type === '[') {
      const end = parts.findIndex((other, index) => index > at && other.type === ']');
      const names = end < 0 ? [] : wordsOf(parts.slice(at + 1, end));
      if (names.length === 0 || !names.every((name) => name.type === 'ident' && SAFE_IDENT.test(name.value))) return null;
      out.push(`[${names.map((name) => name.value).join(' ')}]`);
      at = end;
      continue;
    }
    const reached = reckoned(parts, at, ctx.spec);
    if (reached) {
      out.push(reached.text);
      count += 1;
      at = reached.end;
      continue;
    }
    if (token.type !== 'function') {
      const own = track(token, null, ctx);
      if (own === null) return null;
      out.push(own);
      count += 1;
      continue;
    }
    const found = argsOf(parts, at);
    if (!found) return null;
    if (token.value.toLowerCase() === 'repeat') {
      const comma = found.args.findIndex((other) => other.type === 'comma');
      const times = wordsOf(found.args.slice(0, Math.max(comma, 0)));
      const own = within || comma < 0 ? null : tracks(found.args.slice(comma + 1), ctx, true);
      const often = times.length === 1 && times[0]!.type === 'number' ? times[0]!.number! : 0;
      if (own === null || own.count === 0 || !Number.isInteger(often) || often < 1 || often > MOST_REPEAT) return null;
      out.push(`repeat(${often},${own.text})`);
      count += often * own.count;
    } else {
      const own = track(token, found.args, ctx);
      if (own === null) return null;
      out.push(own);
      count += 1;
    }
    at = found.end;
  }
  return out.length > 0 && count <= MOST_TRACKS ? { text: out.join(' '), count } : null;
}

/** Named areas: rows of names or dots, all as wide as one another. */
function areas(tokens: Token[]): string | null {
  const rows = wordsOf(tokens);
  if (rows.length === 1 && isWord(rows[0], 'none')) return 'none';
  if (rows.length === 0 || rows.length > MOST_CELLS) return null;
  const cells = rows.map((row) => (row.type === 'string' ? row.value.trim().split(/\s+/) : []));
  const wide = cells[0]!.length;
  if (wide === 0 || wide > MOST_CELLS || !cells.every((row) => row.length === wide && row.every((cell) => /^\.+$/.test(cell) || SAFE_IDENT.test(cell)))) return null;
  return cells.map((row) => `"${row.join(' ')}"`).join(' ');
}

/** Where something stands on a grid: a name, the number of a line, or how many it covers, between slashes. */
function lines(tokens: Token[], ctx: Context): string | null {
  const groups: Token[][] = [[]];
  for (const token of wordsOf(tokens)) {
    if (token.type === 'delim' && token.value === '/') groups.push([]);
    else groups.at(-1)!.push(token);
  }
  if (groups.length > (ctx.spec.most ?? 1)) return null;
  const own = groups.map((group) => {
    const [first, second] = group;
    if (isWord(first, 'span')) return group.length === 2 && second!.type === 'number' && Number.isInteger(second!.number) && second!.number! >= 1 && second!.number! <= MOST_SPAN ? `span ${second!.number}` : null;
    if (group.length !== 1) return null;
    if (first!.type === 'ident') return SAFE_IDENT.test(first!.value) ? first!.value : null;
    const line = first!.type === 'number' ? first!.number! : 0;
    return Number.isInteger(line) && line !== 0 && Math.abs(line) <= MOST_LINE ? String(line) : null;
  });
  return own.includes(null) ? null : own.join(' / ');
}

/** The axes of a letter, each with a number; or its features, each on, off or with a whole number. */
function settings(tokens: Token[], ctx: Context): string | null {
  if (trim(tokens).length === 1 && isWord(trim(tokens)[0], 'normal')) return 'normal';
  const groups = splitCommas(tokens).map(wordsOf);
  if (groups.length > (ctx.spec.most ?? 1)) return null;
  const axes = ctx.spec.reader === 'axes';
  const own = groups.map(([tag, given, ...more]) => {
    if (tag?.type !== 'string' || !TAG.test(tag.value) || more.length > 0) return null;
    if (given === undefined) return axes ? null : `"${tag.value}"`;
    if (!axes && (isWord(given, 'on') || isWord(given, 'off'))) return `"${tag.value}" ${given.value.toLowerCase()}`;
    if (given.type !== 'number') return null;
    const n = given.number!;
    return (axes ? Math.abs(n) <= MOST_AXIS : Number.isInteger(n) && n >= 0 && n <= MOST_FEATURE) ? `"${tag.value}" ${n}` : null;
  });
  return own.includes(null) ? null : own.join(',');
}

// ----- turning and scaling -----

type Turning = 'move' | 'turn' | 'scale' | 'skew';
/** What a function of transform takes, and how many. */
const TURNING = new Map<string, readonly [takes: Turning, least: number, most: number]>([
  ['translate', ['move', 1, 2]], ['translatex', ['move', 1, 1]], ['translatey', ['move', 1, 1]], ['translatez', ['move', 1, 1]], ['translate3d', ['move', 3, 3]],
  ['rotate', ['turn', 1, 1]], ['rotatex', ['turn', 1, 1]], ['rotatey', ['turn', 1, 1]], ['rotatez', ['turn', 1, 1]],
  ['scale', ['scale', 1, 2]], ['scalex', ['scale', 1, 1]], ['scaley', ['scale', 1, 1]], ['scalez', ['scale', 1, 1]], ['scale3d', ['scale', 3, 3]],
  ['skew', ['skew', 1, 2]], ['skewx', ['skew', 1, 1]], ['skewy', ['skew', 1, 1]],
]);
const AXES = ['x', 'y', 'z'];

/** An angle, in degrees and as it is written; zero may do without a unit. */
function angle(token: Token | undefined, most: number): { text: string; degrees: number } | null {
  if (token?.type === 'number') return token.number === 0 ? { text: '0deg', degrees: 0 } : null;
  const unit = token?.type === 'dimension' ? unitOf(ANGLE_UNITS, token.unit) : undefined;
  const degrees = (token?.number ?? 0) * (unit ?? 0);
  return unit !== undefined && Math.abs(degrees) <= most ? { text: token!.value.toLowerCase(), degrees } : null;
}

const scaled = (token: Token | undefined): number | null => (token?.type === 'number' && Math.abs(token.number!) <= TURN_BOUNDS.scale ? token.number! : null);
/** How far something moves; towards the eye only by a length. */
const move = (tokens: Token[], bounds: Bounds, deep: boolean): string | null => between(sizes(tokens, deep ? { ...bounds, percentage: undefined, box: undefined } : bounds), 1, 1)?.[0] ?? null;

function transform(tokens: Token[], ctx: Context): string | null {
  const parts = trim(tokens);
  if (isNone(parts)) return 'none';
  const out: string[] = [];
  // together: twice as large, twice, is four times as large
  const size = [1, 1, 1];
  const skew = [0, 0];
  for (let at = 0; at < parts.length; at += 1) {
    const token = parts[at]!;
    if (token.type === 'space') continue;
    const name = token.type === 'function' ? token.value.toLowerCase() : '';
    const [takes, least, most] = TURNING.get(name) ?? ['move', 1, 0];
    const found = argsOf(parts, at);
    const args = found ? between(splitCommas(found.args), least, most) : null;
    if (!found || !args) return null;
    at = found.end;
    // the axis a function names, or that of each of what it takes
    const axis = Math.max(AXES.indexOf(name.at(-1)!), 0);
    const own = args.map((arg, index): string | null => {
      if (takes === 'move') return move(arg, ctx.spec, axis + index === 2);
      if (arg.length !== 1) return null;
      if (takes === 'scale') {
        const by = scaled(arg[0]);
        if (by === null) return null;
        for (const each of name === 'scale' && args.length === 1 ? [0, 1] : [axis + index]) size[each]! *= Math.abs(by);
        return arg[0]!.value;
      }
      const turned = angle(arg[0], TURN_BOUNDS[takes]);
      if (turned && takes === 'skew') skew[axis + index]! += Math.abs(turned.degrees);
      return turned?.text ?? null;
    });
    if (own.includes(null)) return null;
    out.push(`${name}(${own.join(',')})`);
  }
  return size.every((by) => by <= TURN_BOUNDS.scale) && skew.every((by) => by <= TURN_BOUNDS.skew) ? out.join(' ') : null;
}

function translate(tokens: Token[], ctx: Context): string | null {
  if (isNone(tokens)) return 'none';
  const own = between(sizes(tokens, ctx.spec), 1, 3);
  return own && (own.length < 3 || move(trim(tokens).slice(-1), ctx.spec, true) !== null) ? own.join(' ') : null;
}

function rotate(tokens: Token[]): string | null {
  if (isNone(tokens)) return 'none';
  const words = wordsOf(tokens);
  const axis = words.find((word) => word.type === 'ident')?.value.toLowerCase();
  const own = words.length === (axis === undefined ? 1 : 2) ? angle(words.find((word) => word.type !== 'ident'), TURN_BOUNDS.turn) : null;
  return own && (axis === undefined || AXES.includes(axis)) ? `${axis === undefined ? '' : `${axis} `}${own.text}` : null;
}

function scale(tokens: Token[]): string | null {
  if (isNone(tokens)) return 'none';
  const words = wordsOf(tokens);
  return words.length <= 3 && words.every((word) => scaled(word) !== null) ? words.map((word) => word.value).join(' ') : null;
}

// ----- filters -----

/** What makes another colour of a colour, whatever it is given. */
const BENDS = new Set(['hue-rotate', 'invert', 'sepia']);
const BLENDS = new Set(['multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'plus-darker', 'plus-lighter']);

/** A number as a share of what was: `.5` and `50%` are the same. */
const part = (token: Token | undefined): number | null => (token?.type === 'number' ? token.number! : token?.type === 'percentage' ? token.number! / 100 : null);

/** Whether a value makes other colours than are written: a tile could then look like an alarm, and nobody could read that in the text. */
export function bendsColours(name: string, tokens: Token[]): boolean {
  if (name === 'mix-blend-mode') return tokens.some((token) => token.type === 'ident' && BLENDS.has(token.value.toLowerCase()));
  if (name !== 'filter' && name !== GLASS) return false;
  return tokens.some((token, at) => token.type === 'function' && (BENDS.has(token.value.toLowerCase())
    || (token.value.toLowerCase() === 'saturate' && (part(trim(argsOf(tokens, at)?.args ?? [])[0]) ?? 0) > FILTER_BOUNDS.saturate[1])));
}

function filter(tokens: Token[], ctx: Context): string | null {
  const parts = trim(tokens);
  if (isNone(parts)) return 'none';
  const out: string[] = [];
  const often = new Map<string, number>();
  for (let at = 0; at < parts.length; at += 1) {
    const token = parts[at]!;
    if (token.type === 'space') continue;
    const found = token.type === 'function' ? argsOf(parts, at) : null;
    if (!found) return null;
    at = found.end;
    const name = token.value.toLowerCase();
    const args = trim(found.args);
    // once each: twice as bright, twice, is past every bound
    often.set(name, (often.get(name) ?? 0) + 1);
    if (often.get(name)! > (name === 'drop-shadow' ? FILTER_BOUNDS.shadows : 1)) return null;
    let own: string | null = null;
    if (name === 'drop-shadow') own = isNone(args) ? null : shadow([args], { ...ctx, spec: { ...ctx.spec, shadow: 'text' } });
    else if (name === 'blur') own = between(sizes(args, { length: FILTER_BOUNDS.blur }), 1, 1)?.[0] ?? null;
    else if (name === 'brightness' || name === 'contrast' || name === 'saturate' || name === 'grayscale') {
      const by = args.length === 1 ? part(args[0]) : null;
      own = by !== null && within(by, FILTER_BOUNDS[name]) ? args[0]!.value : null;
    }
    if (own === null) return null;
    out.push(`${name}(${own})`);
  }
  return out.join(' ');
}

// ----- shapes -----

const SIDES = ['left', 'right', 'top', 'bottom', 'center'];
const AS_FAR_AS = ['closest-side', 'farthest-side'];

/** What stands before and after the one word or sign that parts it. */
function parted(tokens: Token[], by: (token: Token) => boolean): [Token[], Token[] | null] {
  const at = tokens.findIndex(by);
  return at < 0 ? [tokens, null] : [tokens.slice(0, at), tokens.slice(at + 1)];
}

/** A shape something is cut to: a circle, an ellipse, an inset, a polygon, or a shape of the dashboard. */
function clip(tokens: Token[], ctx: Context): string | null {
  const parts = trim(tokens);
  if (isNone(parts)) return 'none';
  const found = parts[0]!.type === 'function' ? argsOf(parts, 0) : null;
  if (!found || found.end !== parts.length - 1) return null;
  const name = parts[0]!.value.toLowerCase();
  const args = trim(found.args);
  if (name === 'var') return args.length === 1 && args[0]!.type === 'ident' && Object.hasOwn(SHAPE_TOKENS, args[0]!.value) ? `var(${args[0]!.value})` : null;
  const bounds: Bounds = ctx.spec;
  if (name === 'polygon') {
    const groups = splitCommas(args);
    const rule = groups[0]!.length === 1 && ['evenodd', 'nonzero'].find((word) => isWord(groups[0]![0], word));
    const points = rule ? groups.slice(1) : groups;
    if (!within(points.length, SHAPE_POINTS)) return null;
    const own = points.map((point) => between(sizes(point, bounds), 2, 2)?.join(' ') ?? null);
    return own.includes(null) ? null : `polygon(${[...(rule ? [rule] : []), ...own].join(',')})`;
  }
  if (name === 'circle' || name === 'ellipse') {
    const [size, place] = parted(args, (token) => isWord(token, 'at'));
    const own = sizes(size, bounds, AS_FAR_AS);
    const from = place === null ? [] : between(sizes(place, bounds, SIDES), 1, 4);
    if (!own || !from || own.length > (name === 'circle' ? 1 : 2) || (name === 'ellipse' && own.length === 1)) return null;
    return `${name}(${[...own, ...(place === null ? [] : ['at', ...from])].join(' ')})`;
  }
  if (name !== 'inset') return null;
  const [size, corners] = parted(args, (token) => isWord(token, 'round'));
  const own = between(sizes(size, bounds), 1, 4);
  const round = corners === null ? [] : parted(corners, (token) => token.type === 'delim' && token.value === '/').map((half) => (half === null ? null : between(sizes(half, bounds), 1, 4) ?? undefined));
  if (!own || round.includes(undefined)) return null;
  return `inset(${[...own, ...(corners === null ? [] : ['round', round.filter((half) => half !== null).map((half) => half!.join(' ')).join(' / ')])].join(' ')})`;
}

export const READERS: Readonly<Record<NonNullable<Spec['reader']>, (tokens: Token[], ctx: Context) => string | null>> = {
  tracks: (tokens, ctx) => tracks(tokens, ctx)?.text ?? null, areas, lines, axes: settings, features: settings, transform, translate, rotate, scale, filter, clip,
};
