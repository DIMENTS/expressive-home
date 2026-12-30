import { assetName } from '../../files/resolve';
import { ownFamily } from '../letters';
import { entryOf } from '../values/catalogue';
import { checkValue, hasPoints, type Kind } from '../values/kinds';
import { BEHIND, GLASS, GLASS_BEFORE, INSIDE, INSIDE_NAMED, MOVING, MOVING_INSIDE, NARROW, OUTER, OUTER_BACKDROP, PLACE, WIDE, type Spec } from './allowed';
import { containerCondition } from './container';
import { NOTHING_FREE, type FreePlace, type FreePlaces } from './free-places';
import { READERS, bendsColours } from './inside-values';
import { TIME_UNITS, onlyTurns, playState, speedAfter, speeds, steps, together, unsaid, type Keyframes, type Speed } from './motion';
import { BOX_PARTS, CONTAINER_PARTS, CONTROL_PARTS, FREE_STATE, HOLDING_PARTS, KIND_STATES, OUTER_PARTS, PICTURE_PARTS, isPart, isRestPart, isState, kindsFor, onlyFree, placeOf } from './parts';
import { GRADIENTS, LENGTH_UNITS, NAMED_COLOURS, SAFE_IDENT, apart, argsOf, colour, family, gradient, join, length, picture, shadow, splitCommas, trim, unitOf, type Context } from './pieces';
import { reckoned } from './reckon';
import { tokenize, type Token } from './tokens';

/** Why something of own CSS was left out, with the line it was on. */
export interface CssMessage {
  line: number;
  kind: 'selector' | 'never' | 'not-allowed' | 'value' | 'at-rule' | 'syntax' | 'too-many' | 'important'
    /** From version 2 on, about the inside of a place and what stays the dashboard's. */
    | 'inside-only' | 'outer' | 'control' | 'never-inside' | 'reserved' | 'colour-filter' | 'flash'
    /** From version 2 on, about a file of the house that is not there, or cannot be used: a picture or an icon, and a letter. */
    | 'asset' | 'asset-font';
  /** The property, selector or at-rule it was about; the whole declaration for what is never possible inside either, bends colours or flashes; the name of a file. */
  detail: string;
}

/** Something as it was typed, with the lines it is on. */
export interface CssTyped { text: string; lines: readonly number[] }

/** What works: a declaration, for one part or for a motion that is used. */
export interface CssUse {
  /** What stands around it, the outermost first: an at-rule, and the selector. Of a motion nothing: every version reads that. */
  around: readonly CssTyped[];
  typed: CssTyped;
}

/** One sheet for the dashboard, one for the rest screen. */
export interface Sheets { dashboard: string; rest: string }

/** Own CSS as the page may use it, what was left out, and the places it needs free. */
export interface SanitizedCss extends Sheets {
  /** After those: filters, glass and what keeps moving, which a device that draws sparingly leaves out. Empty in version 1. */
  effects: Sheets;
  /** What it uses in their place: a plain colour where there was glass. Empty in version 1. */
  plain: Sheets;
  messages: CssMessage[];
  free: FreePlaces;
  /** The files it names where a picture can lie, whether they are there or not. Empty in version 1. */
  assets: readonly string[];
  /** The files it names as letters, whether they are there or not. Empty in version 1, and for someone else's CSS that was not allowed. */
  letters: readonly string[];
}

/** The files of the house, for the CSS that names them. */
export interface CssAssets {
  /**
   * Where the picture with this name is: a whole address of this page's own or a `blob:`, or null when it cannot be shown.
   * `small` is asked for a part of a tile and for keyframes, which a tile may use too: what may not lie on a tile has none.
   * `cuts`: it is a mask, and until that picture is loaded nothing is seen of what it lies on.
   */
  picture(name: string, size: 'whole' | 'small', cuts: boolean): string | null;
  /** What the letter with this name is called on the page, or null when there is none. Absent where no letter of the house can be used. */
  letter?(name: string): string | null;
}

/** Every file by its name, for whoever only reads what the CSS says: whether a house has the file is not asked. */
export const NAMED_ASSETS: CssAssets = { picture: (name) => `asset:${name}`, letter: ownFamily };

/** What of a text comes to something: a line can do something for one part and nothing for another. */
export interface CssTrace {
  /** Every selector and at-rule that can be used, whether anything in it works or not. */
  heads: CssTyped[];
  uses: CssUse[];
}

/**
 * The names there are in one drawing that has CSS of its own, each with the parts of the page it stands for there: of a
 * name for a text in a template that is `block-text`.
 */
export type ScopeNames = ReadonlyMap<string, readonly string[]>;

export interface SanitizeOptions {
  /** `wide` for the house's own CSS (or someone else's once allowed), `narrow` for someone else's. */
  list: 'wide' | 'narrow';
  /** The prefix of keyframes names, so they never meet the dashboard's own. */
  keyframes: string;
  /** The version of own CSS the text is written in; the first when it is left out. A later version knows more parts, and what the inside of a free place may do. */
  version?: number;
  /** Version 1 without what moves by itself, for a device that draws sparingly; later versions have a sheet for that. */
  still?: boolean;
  /** From version 2 on: what ends by itself goes on where the dashboard holds the motion of own CSS, and only what goes round and round stands still. */
  ends?: boolean;
  /** From version 2 on: where a file is that the CSS names. Without it no file is there. */
  assets?: CssAssets;
  /**
   * From version 2 on: it is the CSS of one drawing, and written for a sheet that hangs only in there. It reaches these names
   * and no part of the page; all of them are inside a tile, and free wherever that drawing is.
   */
  scope?: ScopeNames;
}

const HOST = 'mh-app';
const MAX_RULES = 400;
const MAX_VALUE = 400;
const MAX_PICTURE = 32_768;
/** The most of a selector or a declaration that a message names. */
const MAX_DETAIL = 60;
const PSEUDO_CLASSES = new Set(['hover', 'active', 'focus-visible']);
const PSEUDO_ELEMENTS = new Set(['before', 'after']);
const MEDIA_WORDS = new Set(['and', 'not', 'only', 'screen', 'all', 'prefers-color-scheme', 'light', 'dark', 'min-width', 'max-width', 'width', 'min-height', 'max-height', 'height',
  'orientation', 'portrait', 'landscape', 'prefers-contrast', 'more', 'less', 'no-preference', 'hover', 'none', 'pointer', 'fine', 'coarse']);
const MAX_TIME_MS = 60_000;
/** A file as `picture` writes it. */
const FILE = /url\("asset:([a-z0-9-]+)"\)/g;
/** An address with nothing in it that could end the text it stands in. */
const ADDRESS = /^(?:blob:|https?:\/\/)[\w:/.?=&%~[\]-]+$/;

// ----- the tree: rules and their blocks -----

interface Rule { kind: 'at' | 'qualified'; name: string; prelude: Token[]; block: Token[] | null; line: number }

const closer: Record<string, string> = { '{': '}', '(': ')', '[': ']', function: ')' };

/** Tokens up to the end of a block that opened before `start`, balanced; returns the tokens and where it ends. */
function blockFrom(tokens: Token[], start: number): { inside: Token[]; end: number } {
  const stack: string[] = ['}'];
  let at = start;
  while (at < tokens.length) {
    const token = tokens[at]!;
    const close = closer[token.type];
    if (close) stack.push(close);
    else if (token.type === stack.at(-1)) {
      stack.pop();
      if (stack.length === 0) return { inside: tokens.slice(start, at), end: at + 1 };
    }
    at += 1;
  }
  return { inside: tokens.slice(start), end: at };
}

function rulesOf(tokens: Token[], messages: CssMessage[]): Rule[] {
  const rules: Rule[] = [];
  let at = 0;
  while (at < tokens.length) {
    const token = tokens[at]!;
    if (token.type === 'space' || token.type === 'semicolon') { at += 1; continue; }
    if (token.type === '}') { messages.push({ line: token.line, kind: 'syntax', detail: '}' }); at += 1; continue; }
    const kind = token.type === 'at' ? 'at' : 'qualified';
    const prelude: Token[] = [];
    let block: Token[] | null = null;
    if (kind === 'at') at += 1;
    const stack: string[] = [];
    while (at < tokens.length) {
      const t = tokens[at]!;
      if (stack.length === 0 && t.type === '{') {
        const { inside, end } = blockFrom(tokens, at + 1);
        block = inside;
        at = end;
        break;
      }
      if (stack.length === 0 && t.type === 'semicolon' && kind === 'at') { at += 1; break; }
      const close = closer[t.type];
      if (close) stack.push(close);
      else if (t.type === stack.at(-1)) stack.pop();
      prelude.push(t);
      at += 1;
    }
    rules.push({ kind, name: kind === 'at' ? token.value.toLowerCase() : '', prelude, block, line: token.line });
  }
  return rules;
}

// ----- values -----

/** What only a part with text of its own may set: on a part that holds others it would add up over them. */
const TEXT_ONLY = new Set(['font-size']);
/** What takes room inside a part: on a part that holds tiles it would make them smaller, so only a tile itself may, and a list in it. */
const ROOM = /^(padding|gap|row-gap|column-gap|border|border-(top|right|bottom|left)|border-width|border-style|border-(top|right|bottom|left)-(width|style))$/;

/** What a list says of a property; only for names of the list itself: `constructor` is no property. */
const specIn = (list: Readonly<Record<string, Spec>>, name: string): Spec | undefined => (Object.hasOwn(list, name) ? list[name] : undefined);

/** What the values of a theme can hold and its CSS cannot: a letter of the house, and a curve of points. */
const onlyAsValue = (kind: Kind, text: string): boolean => (kind.kind === 'letter' && assetName(text.trim()) !== null) || hasPoints(text);

/** A letter of the house by its name in the files. */
const isLetter = ({ type, value: text }: Token): boolean => type === 'string' && assetName(text) !== null;

/** Keyframes with what only the inside may set: no name anybody writes is ever this one. */
const insideName = (prefix: string, name: string): string => `${prefix}_${name}`;

/** A value as the property allows it, written anew; null when anything in it is not allowed. */
function value(tokens: Token[], ctx: Context): string | null {
  const { spec } = ctx;
  const parts = trim(tokens);
  if (parts.length === 0) return null;
  if (spec.reader) {
    const own = READERS[spec.reader](parts, ctx);
    return own !== null && own.length <= (spec.maxLength ?? MAX_VALUE) ? own : null;
  }
  if (spec.shadow) return shadow(splitCommas(parts), ctx);
  if (spec.pieces.includes('empty-string')) return parts.length === 1 && parts[0]!.type === 'string' && parts[0]!.value === '' ? '""' : null;
  const out: string[] = [];
  let at = 0;
  let times = 0;
  while (at < parts.length) {
    const token = parts[at]!;
    const has = (piece: Parameters<typeof spec.pieces.includes>[0]): boolean => spec.pieces.includes(piece);
    const reached = spec.box ? reckoned(parts, at, spec) : null;
    if (reached) { out.push(reached.text); at = reached.end + 1; continue; }
    switch (token.type) {
      case 'space': out.push(' '); at += 1; continue;
      case 'comma': if (!spec.list) return null; out.push(','); times = 0; at += 1; continue;
      case 'delim': if (!spec.slash || token.value !== '/') return null; out.push(' / '); at += 1; continue;
      case 'hash': {
        const own = has('colour') ? colour([token], ctx) : null;
        if (own === null) return null;
        out.push(own); at += 1; continue;
      }
      case 'ident': {
        const lower = token.value.toLowerCase();
        const letters = has('family') ? family(token, ctx) : null;
        if (spec.keywords?.includes(lower)) out.push(lower);
        else if (has('colour') && NAMED_COLOURS.has(lower)) out.push(colour([token], ctx)!);
        else if (letters !== null) out.push(letters);
        else if (spec.animation && spec.inside && ctx.insideKeyframes?.has(lower)) out.push(insideName(ctx.prefix, lower));
        else if (spec.animation && ctx.keyframes.has(lower)) out.push(`${ctx.prefix}-${lower}`);
        else if (spec.transition && (spec.inside ? MOVING_INSIDE : MOVING).includes(lower)) out.push(lower);
        else return null;
        at += 1; continue;
      }
      case 'string': {
        const letters = has('family') ? family(token, ctx) : null;
        if (letters === null) return null;
        // until it is loaded, or when it never is, the letters are those of the theme
        out.push(letters, ctx.letter && isLetter(token) && at === parts.length - 1 ? ',var(--font-family)' : ''); at += 1; continue;
      }
      case 'number': {
        const n = token.number!;
        if (spec.integer && !Number.isInteger(n)) return null;
        if (has('number') && spec.number && n >= spec.number[0] && n <= spec.number[1]) out.push(token.value);
        else if (n === 0 && has('length') && spec.length && spec.length[0] <= 0 && spec.length[1] >= 0) out.push('0');
        else return null;
        at += 1; continue;
      }
      case 'percentage': {
        const n = token.number!;
        if (!has('percentage') || !spec.percentage || n < spec.percentage[0] || n > spec.percentage[1]) return null;
        out.push(token.value); at += 1; continue;
      }
      case 'dimension': {
        const unit = token.unit ?? '';
        if (has('time') && unitOf(TIME_UNITS, unit) !== undefined) {
          const ms = token.number! * unitOf(TIME_UNITS, unit)!;
          if (ms < 0 || ms > (spec.maxTime ?? MAX_TIME_MS)) return null;
          times += 1;
          if (spec.oneTime && times > 1) return null;
          out.push(token.value.toLowerCase());
        } else if (spec.em) {
          if ((unit !== 'em' && unit !== 'rem') || token.number! < spec.em[0] || token.number! > spec.em[1]) return null;
          out.push(token.value.toLowerCase());
        } else {
          const own = has('length') ? length(token, spec.length) : null;
          if (own === null) return null;
          out.push(own);
        }
        at += 1; continue;
      }
      case 'url': case 'function': {
        if (has('picture') && ctx.picture) {
          const found = picture(token, parts, at, ctx.files);
          if (found) { out.push(found.text); at = found.end + 1; continue; }
        }
        if (token.type === 'url') return null;
        const name = token.value.toLowerCase();
        const found = argsOf(parts, at);
        if (!found) return null;
        let own: string | null = null;
        if (has('gradient') && GRADIENTS.has(name)) {
          const inside = gradient(found.args, ctx);
          own = inside === null ? null : `${name}(${inside})`;
        } else if (spec.steps && name === 'steps') own = steps(found.args)?.text ?? null;
        else if (has('colour')) own = colour(parts.slice(at, found.end + 1), ctx);
        if (own === null) return null;
        out.push(own);
        at = found.end + 1;
        continue;
      }
      default:
        return null;
    }
  }
  const text = join(out);
  return text.length <= (text.includes('url(') ? MAX_PICTURE : spec.maxLength ?? MAX_VALUE) ? text : null;
}

// ----- selectors -----

/** Tokens as they read. */
const allTyped = (tokens: readonly Token[]): string => tokens.map((token) => {
  switch (token.type) {
    case 'function': return `${token.value}(`;
    case 'hash': return `#${token.value}`;
    case 'at': return `@${token.value}`;
    case 'string': return `"${token.value}"`;
    case 'url': return `url(${token.value})`;
    default: return token.value;
  }
}).join('').trim();
/** The same, for a message. */
const asTyped = (tokens: Token[]): string => allTyped(tokens).slice(0, MAX_DETAIL);
const typedOf = (tokens: readonly Token[]): CssTyped => ({ text: allTyped(tokens), lines: [...new Set(tokens.filter((token) => token.type !== 'space').map((token) => token.line))] });

/** How the declarations of a rule are read: the lists of version 1 alone, or with what version 2 says of the part. */
interface Reading {
  rest: boolean;
  picture: boolean;
  container: boolean;
  holdsTiles: boolean;
  /** `plain`: a part without a place, and every part of version 1. */
  side: 'plain' | 'box' | 'outer' | 'control' | 'inside';
  /** What the part may do beside the lists of version 1, where it is free. */
  inner: Readonly<Record<string, Spec>> | null;
  /** Whether a picture may lie on it there. */
  innerPicture: boolean;
  /** It is a part of a tile: a file lies there in its small version. */
  onTile: boolean;
  /** Nothing but a place: where the slider and the buttons of a tile stand. */
  placeOnly: boolean;
  /** It is there only where its place is free: whatever it sets needs that. */
  needsFree: boolean;
}

interface Selector extends Reading {
  text: string;
  /** The part, and what is drawn before or behind it: rules with the same one can be about the same thing. A name of a drawing can stand for more. */
  on: readonly string[];
  /** The same selector, for a part that the dashboard says is free. */
  freeText: string;
  place: FreePlace | null;
  /** The kinds of tiles it names. */
  kinds: string[];
  /** The kinds that are free for this part; null for all of them. */
  only: readonly string[] | null;
  typed: readonly Token[];
}

const PLAIN = { side: 'plain', inner: null, innerPicture: false, onTile: false, placeOnly: false, needsFree: false } as const;
const NOTHING: Readonly<Record<string, Spec>> = Object.freeze({});
const NAMED = ['tile-name', 'tile-state'];

/** What version 2 says of a part, with or without ::before, ::after or a state of the pointer. */
function reading(part: string, states: string[], pseudo: string): Omit<Reading, 'rest' | 'picture' | 'container' | 'holdsTiles'> {
  const place = placeOf(part);
  if (place === null) return BOX_PARTS.includes(part) ? { ...PLAIN, side: 'box' } : PLAIN;
  const needsFree = onlyFree(part) || states.some((name) => KIND_STATES.includes(name));
  const onTile = place === 'tile';
  // measured as the page stands: what gets another place only under a finger would never be seen
  if (CONTROL_PARTS.includes(part)) return { side: 'control', inner: pseudo === '' ? PLACE : NOTHING, innerPicture: false, onTile, placeOnly: onlyFree(part), needsFree };
  if (pseudo.includes('::')) return { side: 'inside', inner: INSIDE, innerPicture: true, onTile, placeOnly: false, needsFree };
  const backdrop = part.endsWith('-backdrop');
  if (OUTER_PARTS.includes(part)) return { side: 'outer', inner: backdrop ? OUTER_BACKDROP : OUTER, innerPicture: backdrop, onTile, placeOnly: false, needsFree };
  return { side: 'inside', inner: NAMED.includes(part) ? INSIDE_NAMED : INSIDE, innerPicture: backdrop || part === 'tile-icon', onTile, placeOnly: false, needsFree };
}

const holdsOthers = (part: string): boolean => HOLDING_PARTS.includes(part);

/** A name of one drawing. Nothing waits there for its place to be free, so that the same selector does for all it may do. */
function scopedSelector(names: readonly string[], pseudo: string, scope: ScopeNames, typed: readonly Token[]): Selector | 'selector' {
  const parts = names.length === 1 && SAFE_IDENT.test(names[0]!) ? scope.get(names[0]!) : undefined;
  if (!parts) return 'selector';
  const text = `[part~="${names[0]}"]${pseudo}`;
  const behind = /::.*/.exec(pseudo)?.[0] ?? '';
  return {
    text, on: parts.map((part) => `${part}${behind}`), freeText: text, rest: false, picture: false, container: behind === '' && [names[0]!, ...parts].some(holdsOthers), holdsTiles: false,
    ...reading(parts[0]!, [], pseudo), place: 'tile', kinds: [], only: [], typed,
  };
}

/** A selector own CSS may have, or why it may not. */
function selector(tokens: Token[], version: number, scope?: ScopeNames): Selector | 'selector' | 'reserved' | 'never-inside' | 'inside-only' {
  // spaces only inside ::part(); anywhere else they would be a combinator
  const raw = trim(tokens);
  if (version >= 2 && raw.some((token) => token.type === '[')) return 'never-inside';
  let at = 0;
  const take = (type: Token['type'], value?: string): Token | null => {
    const token = raw[at];
    if (!token || token.type !== type || (value !== undefined && token.value.toLowerCase() !== value)) return null;
    at += 1;
    return token;
  };
  if (!take('colon') || !take('colon') || !take('function', 'part')) return 'selector';
  const names: string[] = [];
  while (at < raw.length && raw[at]!.type !== ')') {
    const token = raw[at]!;
    if (token.type === 'ident') names.push(token.value.toLowerCase());
    else if (token.type !== 'space') return 'selector';
    at += 1;
  }
  if (!take(')')) return 'selector';
  let pseudo = '';
  if (raw[at]?.type === 'colon' && raw[at + 1]?.type === 'ident') {
    const name = raw[at + 1]!.value.toLowerCase();
    if (!PSEUDO_CLASSES.has(name)) return 'selector';
    pseudo += `:${name}`;
    at += 2;
  }
  if (raw[at]?.type === 'colon' && raw[at + 1]?.type === 'colon' && raw[at + 2]?.type === 'ident') {
    const name = raw[at + 2]!.value.toLowerCase();
    if (!PSEUDO_ELEMENTS.has(name)) return 'selector';
    pseudo += `::${name}`;
    at += 3;
  }
  if (at !== raw.length) return 'selector';
  if (version >= 2 && names.includes(FREE_STATE)) return 'reserved';
  if (scope) return scopedSelector(names, pseudo, scope, raw);
  if (names.length === 0 || !names.every((name) => isPart(name, version) || isState(name, version))) return 'selector';
  const own = names.filter((name) => isPart(name, version));
  if (own.length !== 1) return 'selector';
  const part = own[0]!;
  const place = version >= 2 ? placeOf(part) : null;
  const decoration = pseudo.includes('::');
  const container = CONTAINER_PARTS.includes(part);
  // decoration only on a part with text or an icon, or inside a free place: on a box or a bar that holds others it would push them away
  if (container && decoration) return version >= 2 && BOX_PARTS.includes(part) ? 'inside-only' : 'selector';
  const states = names.filter((name) => name !== part);
  return {
    text: `${HOST}::part(${names.join(' ')})${pseudo}`, on: [`${part}${/::.*/.exec(pseudo)?.[0] ?? ''}`], freeText: `${HOST}::part(${[...names, FREE_STATE].join(' ')})${pseudo}`,
    rest: isRestPart(part), picture: PICTURE_PARTS.includes(part), container: container || (!decoration && holdsOthers(part)), holdsTiles: container && part !== 'tile' && part !== 'list',
    ...(version >= 2 ? reading(part, states, pseudo) : PLAIN),
    place, kinds: states.filter((name) => KIND_STATES.includes(name)), only: kindsFor(part), typed: raw,
  };
}

type Group = Reading & { selectors: Selector[] };

/** Version 1: one rule for every sheet, with what every one of its parts may do. */
function bySheet(selectors: Selector[]): Group[] {
  return [false, true].map((rest) => selectors.filter((own) => own.rest === rest)).filter((chosen) => chosen.length > 0).map((chosen) => ({
    ...PLAIN, selectors: chosen, rest: chosen[0]!.rest,
    picture: chosen.every((own) => own.picture), container: chosen.some((own) => own.container), holdsTiles: chosen.some((own) => own.holdsTiles),
  }));
}

const READ_ALIKE: readonly (keyof Reading)[] = ['rest', 'picture', 'container', 'holdsTiles', 'side', 'inner', 'innerPicture', 'placeOnly', 'needsFree'];
const namesFile = (block: readonly Token[]): boolean => block.some(({ type, value: text }) => (type === 'string' || type === 'url') && assetName(text) !== null);

/** From version 2 on: one rule for the parts that may do the same, in the order they were written; with a file in it those of a tile apart. */
function byReading(selectors: Selector[], block: readonly Token[]): Group[] {
  const alike = namesFile(block) ? [...READ_ALIKE, 'onTile' as const] : READ_ALIKE;
  const groups: Group[] = [];
  for (const own of selectors) {
    const group = groups.find((other) => alike.every((key) => other[key] === own[key]));
    if (group) group.selectors.push(own);
    else groups.push({ ...own, selectors: [own] });
  }
  return groups;
}

// ----- declarations -----

/** A declaration as it is written. */
interface Declared { name: string; text: string; typed: readonly Token[] }
/** A declaration that moves something: as every part may have it, and as only a free one may; null where that is not, or not another. */
interface Move { name: string; tokens: Token[]; text: string | null; inside: string | null; line: number; detail: string; typed: readonly Token[] }
/** `free`: what goes to the copy of the rule for free parts. */
interface Written { normal: Declared[]; free: Declared[]; moves: Move[] }
/** `address`: where a file is, or null; it hears of every name that is asked for. */
type Frames = Pick<Context, 'keyframes' | 'insideKeyframes' | 'prefix' | 'files' | 'letter'> & { still: boolean; address: CssAssets['picture'] };

const HOLD = 'animation-play-state';
/** What can make a motion too fast. */
const PACES = ['animation', 'animation-duration', 'animation-timing-function'];
const isAnimation = (name: string): boolean => name.startsWith('animation');
/** As it is written: glass under both its names. */
const declared = ({ name, text }: Declared): string => `${name === GLASS ? `${GLASS_BEFORE}:${text};` : ''}${name}:${text}`;
const isFilter = ({ name }: Declared): boolean => name === 'filter' || name === GLASS;
const isGlass = ({ name, text }: Declared): boolean => name === GLASS && text !== 'none';

/** What no part of an inside may have either, though the property has other values that it may. */
function neverInside(name: string, tokens: Token[], ctx: Omit<Context, 'spec'>): boolean {
  if (name === 'position') return tokens.some((token) => token.type === 'ident' && ['fixed', 'sticky'].includes(token.value.toLowerCase()));
  if (name === 'content') return value(tokens, { ...ctx, spec: WIDE['content']! }) === null;
  return !specIn(WIDE, name) && !specIn(INSIDE, name);
}

/** From version 2 on: why a declaration does not work on a box or on a part of its inside, whoever wrote it. */
function refusal(name: string, tokens: Token[], ctx: Omit<Context, 'spec'>, reading: Reading): CssMessage['kind'] {
  if (bendsColours(name, tokens)) return 'colour-filter';
  if (neverInside(name, tokens, ctx)) return 'never-inside';
  const inside = specIn(INSIDE, name);
  const works = inside !== undefined && (!specIn(WIDE, name) || value(tokens, { ...ctx, spec: inside, picture: true }) !== null);
  if (reading.side === 'control') return reading.placeOnly || works ? 'control' : 'value';
  if (reading.side === 'inside') return ctx.container && TEXT_ONLY.has(name) ? 'never' : 'value';
  if (specIn(reading.inner ?? NOTHING, name)) return 'value';
  if (ctx.holdsTiles && ROOM.test(name)) return 'never';
  if (works) return reading.side === 'outer' ? 'outer' : 'inside-only';
  return 'value';
}

/** The first letter of the house among the fonts of a declaration that cannot be used, as it is named: `asset:retro`. */
const letterOf = (name: string, tokens: readonly Token[], ctx: Pick<Context, 'files' | 'letter'>): string | undefined => (
  name === 'font-family' ? tokens.find((token) => isLetter(token) && family(token, ctx) === null)?.value : undefined);

/** Whether a declaration puts back what an earlier one set. */
const undoes = (later: string, earlier: string): boolean => later === earlier || (later === 'background' && earlier === 'background-image');

function declarations(block: Token[], list: Readonly<Record<string, Spec>>, base: Frames, reading: Reading, messages: CssMessage[], only?: readonly string[]): Written {
  const ctx: Omit<Context, 'spec'> = { ...base, picture: reading.picture, container: reading.container, holdsTiles: reading.holdsTiles };
  /** From version 2 on; the first says of everything the wide list has a property for that it is not allowed yet. */
  const later = base.insideKeyframes !== null;
  const written: Written = { normal: [], free: [], moves: [] };
  /** A value with where its files are in place of their names; null, and told, when one of them is not there. */
  const placed = (text: string, line: number, cuts = false): string | null => {
    const gone = new Set<string>();
    const out = text.replace(FILE, (all, file: string) => {
      const address = base.address(file, reading.onTile ? 'small' : 'whole', cuts);
      if (address === null) gone.add(file);
      return address === null ? all : `url("${address}")`;
    });
    for (const file of gone) messages.push({ line, kind: 'asset', detail: `asset:${file}` });
    return gone.size > 0 ? null : out;
  };
  const pieces: Token[][] = [[]];
  let depth = 0;
  for (const token of block) {
    if (token.type === '{' || token.type === '(' || token.type === 'function' || token.type === '[') depth += 1;
    else if (token.type === '}' || token.type === ')' || token.type === ']') depth -= 1;
    if (token.type === 'semicolon' && depth === 0) pieces.push([]);
    else pieces.at(-1)!.push(token);
  }
  for (const raw of pieces) {
    const tokens = trim(raw);
    if (tokens.length === 0) continue;
    const line = tokens[0]!.line;
    if (tokens[0]!.type !== 'ident' || trim(tokens.slice(1))[0]?.type !== 'colon') {
      messages.push({ line, kind: 'syntax', detail: tokens[0]!.value });
      continue;
    }
    const typed = tokens[0]!.value.toLowerCase();
    const name = typed === GLASS_BEFORE && reading.side !== 'plain' ? GLASS : typed;
    let rest = trim(trim(tokens.slice(1)).slice(1));
    if (later) rest = apart(rest);
    // !important: left out, it would never win from what a part pins itself
    const bang = rest.findIndex((token) => token.type === 'delim' && token.value === '!');
    if (bang >= 0) {
      const after = trim(rest.slice(bang + 1));
      if (after.length === 1 && after[0]!.type === 'ident' && after[0]!.value.toLowerCase() === 'important') {
        messages.push({ line, kind: 'important', detail: name });
        rest = trim(rest.slice(0, bang));
      }
    }
    if (rest.some((token) => token.type === '{' || token.type === '}')) {
      messages.push({ line, kind: 'syntax', detail: name });
      continue;
    }
    if (name.startsWith('--') && reading.placeOnly) {
      messages.push({ line, kind: 'control', detail: name });
      continue;
    }
    if (name.startsWith('--')) {
      const entry = SAFE_IDENT.test(name.slice(2)) ? entryOf(name.slice(2)) : undefined;
      const text = rest.map((token) => (token.type === 'hash' ? `#${token.value}` : token.type === 'space' ? ' ' : token.type === 'function' ? `${token.value}(` : token.type === 'comma' ? ',' : token.value)).join('');
      const own = entry && entry.kind.kind !== 'fixed' && !only && !onlyAsValue(entry.kind, text) ? checkValue(entry.kind, text) : null;
      if (list === NARROW && (own !== null || !later)) messages.push({ line, kind: 'not-allowed', detail: name });
      else if (own === null) messages.push({ line, kind: entry && entry.kind.kind !== 'fixed' ? 'value' : 'never', detail: name });
      else written.normal.push({ name, text: own, typed: tokens });
      continue;
    }
    if (only && !only.includes(name)) {
      messages.push({ line, kind: 'never', detail: name });
      continue;
    }
    if (base.still && isAnimation(name)) continue;
    const letters = ctx.container && TEXT_ONLY.has(name);
    const held = letters || reading.placeOnly || (ctx.holdsTiles && ROOM.test(name)) || (only !== undefined && !MOVING.includes(name));
    const moves = isAnimation(name) || name.startsWith('transition');
    const whole = `${typed}: ${asTyped(rest)}`.slice(0, MAX_DETAIL);
    const by = (spec: Spec | undefined, onPicture = ctx.picture): string | null => (spec ? value(rest, { ...ctx, spec, picture: onPicture }) : null);
    const spec = held ? undefined : specIn(list, name);
    const own = by(spec);
    const innerSpec = letters ? undefined : specIn(reading.inner ?? NOTHING, name);
    if (moves && !held && list === WIDE && later && specIn(INSIDE, name)) {
      const inner = by(innerSpec);
      const anywhere = inner ?? by(specIn(INSIDE, name));
      // what a browser would not read as one list says nothing of what then counts
      if (anywhere === null || (isAnimation(name) && speedAfter(unsaid(), name, rest) === null)) {
        messages.push({ line, kind: 'value', detail: name });
        continue;
      }
      if (own !== null || inner !== null) written.moves.push({ name, tokens: rest, text: own, inside: inner === own ? null : inner, line, detail: whole, typed: tokens });
      // all of it, or what its keyframes set beside a colour
      if (inner === null && anywhere !== own) messages.push({ line, kind: reading.side === 'outer' || reading.side === 'control' ? reading.side : 'inside-only', detail: name });
      continue;
    }
    // someone else's CSS on a part that needs its place free: nothing is free before it is allowed
    const waits = list === NARROW && reading.needsFree;
    if (own !== null && !waits) {
      const text = placed(own, line, spec?.cuts);
      if (text === null) continue;
      written.free = written.free.filter((earlier) => !undoes(name, earlier.name));
      if (moves) written.moves.push({ name, tokens: rest, text, inside: null, line, detail: whole, typed: tokens });
      else written.normal.push({ name, text, typed: tokens });
      continue;
    }
    const letter = spec && base.files ? letterOf(name, rest, base) : undefined;
    if (letter !== undefined) {
      messages.push({ line, kind: 'asset-font', detail: letter });
      continue;
    }
    if (reading.side === 'plain') {
      const allowed = later && held ? undefined : specIn(WIDE, name);
      const waiting = !later || by(allowed) !== null;
      messages.push({ line, kind: spec ? 'value' : !allowed ? 'never' : waiting ? 'not-allowed' : 'value', detail: name });
      continue;
    }
    const inner = by(innerSpec, reading.innerPicture || innerSpec?.cuts);
    if (inner !== null && list === WIDE) {
      const text = placed(inner, line, innerSpec?.cuts);
      if (text !== null) written.free = [...written.free.filter((earlier) => !undoes(name, earlier.name)), { name, text, typed: tokens }];
      continue;
    }
    // on neither list: with someone else's CSS because it is not allowed yet, or for good
    const kind = inner !== null || by(held ? undefined : specIn(WIDE, name)) !== null ? 'not-allowed' : refusal(name, rest, ctx, reading);
    messages.push({ line, kind, detail: kind === 'never-inside' || kind === 'colour-filter' ? whole : typed });
  }
  return written;
}

// ----- at-rules -----

function media(prelude: Token[]): string | null {
  const out: string[] = [];
  for (const token of trim(prelude)) {
    if (token.type === 'space') out.push(' ');
    else if (token.type === '(' || token.type === ')' || token.type === 'colon' || token.type === 'comma') out.push(token.type === 'colon' ? ':' : token.type === 'comma' ? ',' : token.type);
    else if (token.type === 'ident' && MEDIA_WORDS.has(token.value.toLowerCase())) out.push(token.value.toLowerCase());
    else if (token.type === 'dimension' && unitOf(LENGTH_UNITS, token.unit) !== undefined && token.number! >= 0 && token.number! <= 10_000) out.push(token.value.toLowerCase());
    else if (token.type === 'number' && token.number! >= 0 && token.number! <= 10_000) out.push(token.value);
    else return null;
  }
  const text = out.join('').replace(/ ?: ?/g, ':').replace(/\( /g, '(').replace(/ \)/g, ')').replace(/ {2,}/g, ' ').trim();
  return text.length > 0 ? text : null;
}

// ----- the whole -----

const KIND = 'kind-';

function freePlaces(selectors: readonly Selector[]): FreePlaces {
  const places = new Set<FreePlace>();
  const kinds = new Set<string>();
  for (const { place, kinds: named, only } of selectors) {
    // a tile is of one kind: two of them name none
    if (place === null || named.length > 1) continue;
    if (place !== 'tile' || (named.length === 0 && only === null)) places.add(place);
    else for (const kind of only ?? named) if (named.length === 0 || named[0] === kind) kinds.add(kind);
  }
  if (places.size === 0 && kinds.size === 0) return NOTHING_FREE;
  return {
    tile: places.has('tile') ? 'all' : KIND_STATES.filter((name) => kinds.has(name)).map((name) => name.slice(KIND.length)),
    section: places.has('section'), hero: places.has('hero'), page: places.has('page'), rest: places.has('rest'), popup: places.has('popup'),
  };
}

/** The at-rule that rules are in. */
interface Within { condition: string; typed: readonly Token[] }

/** One rule as it is written, or one set of keyframes, and where it goes. */
interface Piece {
  sheet: 'base' | 'effects' | 'plain';
  rest: boolean;
  within: Within | null;
  css: string;
  /** The declarations it comes of, and the parts it is for. */
  of: readonly Pick<Declared, 'typed'>[];
  selectors: readonly Selector[];
  /** The name these keyframes have here. */
  keyframes?: string;
  /** Of these the places have to be free for it. */
  frees: readonly Selector[];
  /** Of an animation: what is known of its speed, what it is about, and the rule it is of. */
  motion?: { speed: Speed; on: readonly string[]; rule: Rule; line: number; detail: string };
  /** What a device that draws sparingly has where the glass of its keyframes was. */
  instead?: readonly Piece[];
}

/** The pieces of one sheet, with what is in one at-rule together. */
function sheetOf(pieces: readonly Piece[], sheet: Piece['sheet'], rest: boolean): string {
  const own = pieces.filter((piece) => piece.sheet === sheet && piece.rest === rest);
  // keyframes only where something moves
  if (own.every((piece) => piece.keyframes)) return '';
  const groups: Piece[][] = [];
  for (const piece of own) {
    if (piece.within !== null && groups.at(-1)?.[0]?.within === piece.within) groups.at(-1)!.push(piece);
    else groups.push([piece]);
  }
  return groups.map((group) => { const css = group.map((piece) => piece.css).join(''); return group[0]!.within ? `${group[0]!.within.condition}{${css}}` : css; }).join('\n');
}

const FRAMES: Reading = { rest: false, picture: false, container: false, holdsTiles: false, ...PLAIN };
/** From version 2 on: what the inside may set as well, letters never smaller than the smallest a name may have, and files as a tile may have them. */
const FRAMES_INSIDE: Reading = { ...FRAMES, side: 'inside', inner: INSIDE_NAMED, onTile: true };

/** One `@keyframes`, written anew, with what is known of it; null when it has no name it can have. */
function keyframesOf(rule: Rule, base: Frames, messages: CssMessage[]): { name: string; written: Pick<Piece, 'keyframes' | 'css' | 'of'>[]; known: Keyframes } | null {
  const name = trim(rule.prelude);
  if (name.length !== 1 || name[0]!.type !== 'ident' || !SAFE_IDENT.test(name[0]!.value)) { messages.push({ line: rule.line, kind: 'at-rule', detail: '@keyframes' }); return null; }
  const colours: string[] = [];
  const all: string[] = [];
  const stops = new Map<number, string>();
  const normal: Declared[] = [];
  const free: Declared[] = [];
  for (const frame of rulesOf(rule.block!, messages)) {
    const places = splitCommas(frame.prelude).map((stop) => {
      const token = stop.length === 1 ? stop[0]! : null;
      if (token?.type === 'ident' && ['from', 'to'].includes(token.value.toLowerCase())) return { text: token.value.toLowerCase(), at: token.value.toLowerCase() === 'from' ? 0 : 1 };
      if (token?.type === 'percentage' && token.number! >= 0 && token.number! <= 100) return { text: token.value, at: token.number! / 100 };
      return null;
    });
    if (frame.kind !== 'qualified' || frame.block === null || places.includes(null)) { messages.push({ line: frame.line, kind: 'syntax', detail: '@keyframes' }); continue; }
    const written = base.insideKeyframes === null ? declarations(frame.block, WIDE, base, FRAMES, messages, MOVING) : declarations(frame.block, WIDE, base, FRAMES_INSIDE, messages, MOVING_INSIDE);
    const place = places.map((stop) => stop!.text).join(',');
    const css = [...written.normal, ...written.free].map(declared).join(';');
    if (css === '') continue;
    if (written.normal.length > 0) colours.push(`${place}{${written.normal.map(declared).join(';')}}`);
    all.push(`${place}{${css}}`);
    normal.push(...written.normal);
    free.push(...written.free);
    for (const stop of places) stops.set(stop!.at, `${stops.get(stop!.at) ?? ''}${css};`);
  }
  const lower = name[0]!.value.toLowerCase();
  const inside = free.length > 0;
  const plain = !inside || colours.length > 0;
  const as = (called: string, frames: readonly string[], own: readonly Declared[]) => ({ keyframes: called, css: `@keyframes ${called}{${frames.join('')}}`, of: own });
  return {
    name: lower, known: { stops, plain, inside, filters: free.some(isFilter), glass: free.some(isGlass), turns: onlyTurns(stops) },
    written: [...(plain ? [as(`${base.prefix}-${lower}`, colours, normal)] : []), ...(inside ? [as(insideName(base.prefix, lower), all, [...normal, ...free])] : [])],
  };
}

/** Own CSS read and written anew: only `::part()` rules with what the list allows; everything else is named and left out. */
export function sanitizeCss(text: string, options: SanitizeOptions): SanitizedCss {
  return read(text, options).css;
}

/** Which of the text that is, and not what it becomes: to hold two versions against each other. */
export function traceCss(text: string, options: SanitizeOptions): CssTrace {
  const { heads, pieces } = read(text, options);
  return { heads: heads.map(typedOf), uses: usesOf(pieces) };
}

function read(text: string, options: SanitizeOptions): { css: SanitizedCss; heads: (readonly Token[])[]; pieces: readonly Piece[] } {
  const messages: CssMessage[] = [];
  const wide = options.list === 'wide';
  const list = wide ? WIDE : NARROW;
  const version = options.version ?? 1;
  const later = version >= 2;
  const rules = rulesOf(tokenize(text), messages);
  const still = options.still === true && !later;
  const named = new Set<string>();
  const address: CssAssets['picture'] = (name, size, cuts) => {
    named.add(name);
    const own = options.assets?.picture(name, size, cuts) ?? null;
    return own !== null && (ADDRESS.test(own) || assetName(own) !== null) ? own : null;
  };
  const letters = new Set<string>();
  const letter = (name: string): string | null => {
    letters.add(name);
    return options.assets?.letter?.(name) ?? null;
  };
  let base: Frames = { keyframes: new Set(), insideKeyframes: later ? new Set() : null, prefix: options.keyframes, files: later, letter: later && wide ? letter : null, still, address };
  const known = new Map<string, Keyframes>();
  if (later) {
    // read before the rules that use them: where one may move something depends on what it moves, and the last of a name counts
    // of someone else's that was not allowed they are never written: no file is asked for then
    const first = wide ? base : { ...base, address: NAMED_ASSETS.picture };
    for (const rule of rules.slice(0, MAX_RULES)) {
      const own = rule.name === 'keyframes' && rule.block !== null ? keyframesOf(rule, first, []) : null;
      if (own) known.set(own.name, own.known);
    }
    const names = (which: 'plain' | 'inside'): Set<string> => new Set([...known].filter(([, own]) => own[which]).map(([name]) => name));
    base = { ...base, keyframes: names('plain'), insideKeyframes: names('inside') };
  } else if (wide) {
    base = { ...base, keyframes: new Set(rules.filter((rule) => rule.kind === 'at' && rule.name === 'keyframes').map((rule) => trim(rule.prelude)[0]).filter((token): token is Token => token?.type === 'ident' && SAFE_IDENT.test(token.value)).map((token) => token.value.toLowerCase())) };
  }
  const pieces: Piece[] = [];
  const heads: (readonly Token[])[] = [];
  let count = 0;

  /** `box`: whether the rule asks for the size of a box, which only what is inside a free place has. */
  const styleRule = (rule: Rule, within: Within | null = null, box = false): void => {
    const selectors: Selector[] = [];
    for (const group of splitCommas(rule.prelude)) {
      const read = selector(group, version, options.scope);
      const own = box && typeof read !== 'string' && read.place === null ? 'inside-only' : read;
      if (typeof own !== 'string') {
        selectors.push(box ? { ...own, needsFree: true, text: own.freeText } : own);
        heads.push(own.typed);
      } else messages.push({ line: group[0]?.line ?? rule.line, kind: own, detail: later ? asTyped(group) : group.map((token) => token.value).join('').slice(0, MAX_DETAIL) });
    }
    if (selectors.length === 0 || rule.block === null) return;
    const told = new Set<string>();
    (later ? byReading(selectors, rule.block) : bySheet(selectors)).forEach((group, index) => {
      const own: CssMessage[] = [];
      const { normal, free, moves } = declarations(rule.block!, list, base, group, own);
      // the same block for more than one sheet or part is told about once
      for (const message of index === 0 || later ? own : []) {
        const key = `${message.line} ${message.kind} ${message.detail}`;
        if (index > 0 && told.has(key)) continue;
        told.add(key);
        messages.push(message);
      }
      const names = group.selectors.map((one) => one.text).join(',');
      const freeNames = group.selectors.map((one) => one.freeText).join(',');
      const add = (sheet: Piece['sheet'], css: string, of: Piece['of'], needs: boolean, more: Pick<Piece, 'motion' | 'instead'> = {}): void => {
        pieces.push({ sheet, rest: group.rest, within, css, of, selectors: group.selectors, frees: needs || group.needsFree ? group.selectors : [], ...more });
      };
      if (normal.length > 0) add('base', `${names}{${normal.map(declared).join(';')}}`, normal, false);
      // straight behind what it is a copy of: with more names a part weighs no more, so what was written last still wins
      const filters = free.filter(isFilter);
      const others = free.filter((one) => !filters.includes(one));
      if (others.length > 0) add('base', `${freeNames}{${others.map(declared).join(';')}}`, others, true);
      if (filters.length > 0) add('effects', `${freeNames}{${filters.map(declared).join(';')}}`, filters, true);
      const behind = (): Piece[] => group.selectors.map((one) => ({ sheet: 'plain', rest: group.rest, within, css: `${one.freeText}{background:${BEHIND[one.place!]}}`, of: [], selectors: [], frees: group.selectors }));
      const glass = filters.some(isGlass);
      if (glass) pieces.push(...behind());
      const less = '@media (prefers-reduced-motion:no-preference)';
      const texts = (own: readonly Move[]): string[] => own.map(({ name, text: every, inside }) => `${name}:${inside ?? every!}`);
      if (!later) {
        if (moves.length > 0) add('base', `${less}{${names}{${texts(moves).join(';')}}}`, moves, false);
        return;
      }
      for (const animated of [false, true]) {
        const own = moves.filter(({ name }) => isAnimation(name) === animated);
        const inside = own.some((move) => move.inside !== null);
        // as it is for every part, and then for a free one: with all that belongs together, for one of them alone would undo the others
        const plain = own.filter((move) => move.text !== null).map((move) => ({ ...move, inside: null }));
        for (const [selected, needs, chosen] of [[names, false, inside && box ? [] : plain], [freeNames, true, inside ? own : []]] as const) {
          if (chosen.length === 0) continue;
          if (!animated) { add('base', `${less}{${selected}{${texts(chosen).join(';')}}}`, chosen, needs); continue; }
          const speed = chosen.reduce<Speed>((before, { name, tokens }) => speedAfter(before, name, tokens)!, unsaid());
          // the dashboard can hold it: said where a motion begins; or, where it only holds what goes round and round, with how often
          // it does, so that this counts for the very parts and states for which that counts
          const holds = chosen.some(({ name }) => ['animation', options.ends ? 'animation-iteration-count' : 'animation-name', HOLD].includes(name)) ? [playState(speed, options.ends)] : [];
          const { line, detail } = [...chosen].reverse().find(({ name }) => PACES.includes(name)) ?? chosen.at(-1)!;
          add('base', `${less}{${selected}{${[...texts(chosen.filter(({ name }) => name !== HOLD)), ...holds].join(';')}}}`, chosen, needs, {
            motion: { speed, on: group.selectors.flatMap((one) => one.on), rule, line, detail },
            instead: needs && !glass && speed.names?.some((name) => known.get(name)?.glass) ? behind() : [],
          });
        }
      }
    });
  };

  for (const rule of rules) {
    count += 1;
    if (count > MAX_RULES) {
      messages.push({ line: rule.line, kind: 'too-many', detail: String(MAX_RULES) });
      break;
    }
    if (rule.kind === 'qualified') { styleRule(rule); continue; }
    const box = later && rule.name === 'container';
    if ((rule.name === 'media' || box) && rule.block !== null) {
      const condition = box ? containerCondition(rule.prelude) : media(rule.prelude);
      if (condition === null) { messages.push({ line: rule.line, kind: 'at-rule', detail: `@${rule.name}` }); continue; }
      const within: Within = { condition: `@${rule.name} ${condition}`, typed: [{ type: 'at', value: rule.name, line: rule.line }, ...rule.prelude] };
      heads.push(within.typed);
      for (const child of rulesOf(rule.block, messages)) {
        if (child.kind === 'qualified') styleRule(child, within, box);
        else messages.push({ line: child.line, kind: 'at-rule', detail: `@${child.name}` });
      }
      continue;
    }
    if (rule.name === 'keyframes' && rule.block !== null && wide) {
      const own = keyframesOf(rule, base, messages);
      for (const one of own && !still ? own.written : []) for (const rest of [false, true]) pieces.push({ sheet: 'base', rest, within: null, selectors: [], frees: [], ...one });
      continue;
    }
    // another sheet and letters from elsewhere: not later either
    if (later && ['import', 'font-face'].includes(rule.name)) messages.push({ line: rule.line, kind: 'never-inside', detail: `@${rule.name} ${asTyped(rule.prelude)}`.trim().slice(0, MAX_DETAIL) });
    else messages.push({ line: rule.line, kind: 'at-rule', detail: `@${rule.name}` });
  }
  const written = later ? withoutFlashes(pieces, known, messages) : pieces;
  const sheets = (sheet: Piece['sheet']): Sheets => ({ dashboard: sheetOf(written, sheet, false), rest: sheetOf(written, sheet, true) });
  const css = { ...sheets('base'), effects: sheets('effects'), plain: sheets('plain'), messages, free: freePlaces(written.flatMap((piece) => piece.frees)), assets: [...named], letters: [...letters] };
  return { css, heads, pieces: written };
}

/** What works in the end: of keyframes only where they are used. */
function usesOf(pieces: readonly Piece[]): CssUse[] {
  const words = new Set(pieces.flatMap(({ keyframes, css }) => (keyframes === undefined && css.includes('animation') ? css.match(/[\w-]+/g) ?? [] : [])));
  return pieces.flatMap(({ keyframes, of, selectors, within }) => {
    const own = of.map(({ typed }) => typedOf(typed));
    if (keyframes !== undefined) return words.has(keyframes) ? own.map((typed) => ({ around: [], typed })) : [];
    return selectors.flatMap((selector) => {
      const around = [...(within ? [within.typed] : []), selector.typed].map(typedOf);
      return own.map((typed) => ({ around, typed }));
    });
  });
}

/** Leaves out what goes too fast, and puts what keeps moving in the sheet of the effects; both only show once every rule has been read. */
function withoutFlashes(pieces: readonly Piece[], keyframes: ReadonlyMap<string, Keyframes>, messages: CssMessage[]): Piece[] {
  const { flashes, keepsOn } = speeds(keyframes);
  const refused = new Map<Rule, CssMessage>();
  const check = (around?: (on: readonly string[]) => Speed): void => {
    for (const { motion } of pieces) {
      if (motion && !refused.has(motion.rule) && flashes(motion.speed, around?.(motion.on))) refused.set(motion.rule, { line: motion.line, kind: 'flash', detail: motion.detail });
    }
  };
  // first each on its own: one that is refused spoils nothing for the others
  check();
  const byPart = new Map<string, Speed>();
  for (const { motion } of pieces) {
    if (motion && !refused.has(motion.rule)) for (const on of motion.on) byPart.set(on, together(byPart.get(on) ?? unsaid(), motion.speed));
  }
  /** What all rules for some parts say. */
  const around = (on: readonly string[]): Speed => on.reduce((before, part) => together(before, byPart.get(part)!), unsaid());
  check(around);
  if (refused.size > 0) {
    messages.push(...refused.values());
    messages.sort((a, b) => a.line - b.line);
  }
  const left = pieces.filter(({ motion }) => !motion || !refused.has(motion.rule));
  const running = new Set(left.filter((piece) => piece.motion && keepsOn(piece.motion.speed, around(piece.motion.on))));
  const screens = new Set([...running].map((piece) => piece.rest));
  return left.flatMap((piece): Piece[] => {
    // that sheet comes last: where something keeps moving, it has every motion, so that what was written last still wins
    const beside = screens.has(piece.rest) && (piece.keyframes || piece.motion);
    return [...(running.has(piece) ? [] : [piece]), ...(beside ? [{ ...piece, sheet: 'effects' as const }] : []), ...(piece.instead ?? [])];
  });
}
