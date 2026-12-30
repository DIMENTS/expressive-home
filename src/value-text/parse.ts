import { formatClash, VALUE_FORMATS, type ValueFormat } from './format';
import { VALUE_TEXT_LIMITS } from './types';

/** A piece of the text: from its first character up to, not including, `to`. */
export interface Place { from: number; to: number }

export type Comparison = '=' | '!=' | '<' | '<=' | '>' | '>=';
export type Condition =
  | { op: 'and' | 'or'; of: Condition[]; at: Place }
  | { op: 'not'; of: Condition; at: Place }
  | { op: 'is'; name: string; at: Place }
  | { op: Comparison; name: string; to: number | string | boolean; at: Place };

export type ValueNode =
  | { type: 'text'; text: string; at: Place }
  | { type: 'value'; name: string; formats: ValueFormat[]; at: Place }
  /** Whichever condition holds first; a branch without one is what is left. */
  | { type: 'choice'; branches: { when: Condition | null; then: ValueNode[] }[]; at: Place };

export interface UsedName { name: string; use: 'value' | 'condition'; at: Place }

/** `plain` is the text as it is shown, without braces typed twice, when there is no value in it; otherwise null. */
export type Parsed =
  | { ok: true; nodes: ValueNode[]; plain: string | null; names: UsedName[] }
  | { ok: false; error: ParseError };

export type ParseErrorCode =
  | 'open' | 'close' | 'empty' | 'no-end' | 'stray' | 'after-else' | 'no-condition' | 'condition' | 'not-number'
  | 'format' | 'formats' | 'too-many-values' | 'too-many-choices' | 'too-deep';
/** The first thing that is wrong; `word` is what it is about, as it is typed, and `other` what that does not go with. */
export interface ParseError { code: ParseErrorCode; at: Place; word?: string; other?: string; max?: number }

const { values: MAX_VALUES, choices: MAX_CHOICES, depth: MAX_DEPTH } = VALUE_TEXT_LIMITS;

type Choice = ValueNode & { type: 'choice' };
export interface Token { kind: 'word' | 'quoted' | 'sign' | 'bracket'; text: string; at: Place }

// tablets turn a straight quotation mark into a curly one while typing
const TOKEN = /([()])|([<>=!]+)|["“”„]([^"“”„]*)["“”„]|(["“”„].*|[^\s()<>=!"“”„]+)/gsu;
/** A number as it can be typed, with a comma or a point. */
export const NUMBER = /^[-−+]?\d+(?:[.,]\d+)?$/;
const numberOf = (typed: string): number => Number(typed.replace('−', '-').replace(',', '.'));
/** A number that has as many digits behind its sign as a sign for thousands has. */
const LIKE_THOUSANDS = /^[-−+]?[1-9]\d{0,2}[.,]\d{3}$/;

/**
 * What a number counts as that looks like thousands, and the same number without the sign in it: "6.000" is 6 and not
 * 6000. Null for any other, and for one that has its three decimals just as the language of `locale` writes them.
 */
export function likeThousands(typed: string, locale: string): { counts: string; meant: string } | null {
  if (!LIKE_THOUSANDS.test(typed)) return null;
  const counts = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(numberOf(typed));
  return counts === typed.replace('−', '-').replace('+', '') ? null : { counts, meant: typed.replace(/[.,]/, '') };
}

export const COMPARISONS: readonly Comparison[] = ['=', '!=', '<', '<=', '>', '>='];
const NO_NAMES: ReadonlySet<string> = new Set(['and', 'or', 'not', 'true', 'false']);

/** The words, signs and brackets of a condition, which stands from `from` in the whole text. */
export function tokensOf(text: string, from: number): Token[] {
  return [...text.matchAll(TOKEN)].map((found) => {
    const [whole, bracket, sign, quoted] = found;
    const at = { from: from + found.index, to: from + found.index + whole.length };
    if (quoted !== undefined) return { kind: 'quoted', text: quoted, at };
    return { kind: bracket ? 'bracket' : sign ? 'sign' : 'word', text: whole, at };
  });
}

const isWord = (token: Token | undefined, word: string): boolean => token?.kind === 'word' && token.text === word;
const isBracket = (token: Token | undefined, bracket: '(' | ')'): boolean => token?.kind === 'bracket' && token.text === bracket;
/** Whether a word can be the name of a value: no number and no word of the condition itself. */
export const isName = (token: Token): boolean => token.kind === 'word' && !NO_NAMES.has(token.text) && !NUMBER.test(token.text) && !/^["“”„]/.test(token.text);

/** A number, a word between quotation marks, or true or false; null for anything else. */
function constantOf(token: Token): number | string | boolean | null {
  if (token.kind === 'quoted') return token.text;
  if (token.kind !== 'word') return null;
  if (token.text === 'true' || token.text === 'false') return token.text === 'true';
  return NUMBER.test(token.text) ? numberOf(token.text) : null;
}

/** Reads the condition in `text`, which stands from `from` in the whole text in the tag at `tag`. */
function readCondition(text: string, from: number, tag: Place, names: UsedName[]): Condition | ParseError {
  const tokens = tokensOf(text, from);
  let next = 0;
  let parts = 0;
  let error: ParseError | null = null;
  const stop = (code: ParseErrorCode, token: Token, more: Partial<ParseError> = { word: token.text }): null => { error = { code, at: token.at, ...more }; return null; };

  /** Parts joined by one word; `or` joins what `and` holds together. */
  function joined(op: 'or' | 'and', deep: number): Condition | null {
    const of: Condition[] = [];
    for (;;) {
      const part = op === 'or' ? joined('and', deep) : single(deep);
      if (!part) return null;
      of.push(part);
      if (!isWord(tokens[next], op)) break;
      next += 1;
    }
    return of.length === 1 ? of[0]! : { op, of, at: { from: of[0]!.at.from, to: of.at(-1)!.at.to } };
  }

  function single(deep: number): Condition | null {
    const token = tokens[next];
    if (!token) return stop('condition', tokens.at(-1)!);
    const bracket = isBracket(token, '(');
    if (!bracket && !isWord(token, 'not')) return comparison(token);
    if (deep >= MAX_DEPTH) return stop('too-deep', token, { max: MAX_DEPTH });
    next += 1;
    if (!bracket) {
      const of = single(deep + 1);
      return of && { op: 'not', of, at: { from: token.at.from, to: of.at.to } };
    }
    const inside = joined('or', deep + 1);
    if (inside && !isBracket(tokens[next], ')')) return stop('condition', tokens[next] ?? token);
    next += 1;
    return inside;
  }

  function comparison(token: Token): Condition | null {
    if (!isName(token)) return stop('condition', token);
    parts += 1;
    if (parts > MAX_CHOICES) return stop('too-many-choices', token, { max: MAX_CHOICES });
    const { text: name, at } = token;
    names.push({ name, use: 'condition', at });
    const sign = tokens[next + 1];
    if (sign?.kind !== 'sign') { next += 1; return { op: 'is', name, at }; }
    const op = COMPARISONS.find((one) => one === sign.text);
    const right = tokens[next + 2];
    if (!op || !right) return stop('condition', sign);
    const to = constantOf(right);
    if (/[<>]/.test(op) && typeof to !== 'number' && (right.kind === 'word' || right.kind === 'quoted')) return stop('not-number', right, {});
    if (to === null) return stop('condition', right);
    next += 3;
    return { op, name, to, at: { from: at.from, to: right.at.to } };
  }

  if (tokens.length === 0) return { code: 'no-condition', at: tag };
  const condition = joined('or', 0);
  if (condition && next < tokens.length) stop('condition', tokens[next]!);
  return error ?? condition!;
}

const isError = (read: Condition | ParseError): read is ParseError => 'code' in read;

/** Reads what stands between two braces when it is no choice: a name, and after each colon how it is written. */
function readValue(inside: string, from: number, tag: Place, names: UsedName[]): ValueNode | ParseError {
  let start = from;
  const pieces = inside.split(':').map((piece) => {
    const word = piece.trim();
    const wordAt = start + piece.length - piece.trimStart().length;
    const at = { from: wordAt, to: wordAt + word.length };
    // its colon stands right before the piece
    const colon = start - 1;
    start += piece.length + 1;
    return { word, at, whole: { from: colon, to: Math.max(at.to, colon + 1) } };
  });
  const [name, ...typed] = pieces;
  if (!name?.word) return { code: 'empty', at: tag };
  const formats: ValueFormat[] = [];
  for (const { word, whole } of typed) {
    const format = VALUE_FORMATS.find((known) => known === word);
    if (!format) return { code: 'format', at: whole, word: `:${word}` };
    formats.push(format);
  }
  const clash = formatClash(formats);
  if (clash) return { code: 'formats', at: { from: typed[0]!.whole.from, to: typed.at(-1)!.whole.to }, word: `:${clash[0]}`, other: `:${clash[1]}` };
  names.push({ name: name.word, use: 'value', at: name.at });
  return { type: 'value', name: name.word, formats, at: tag };
}

const BRACE = /[{}]/g;
/** Where the next brace stands from `from` on, or the end of the text. */
function nextBrace(text: string, from: number): number {
  BRACE.lastIndex = from;
  return BRACE.exec(text)?.index ?? text.length;
}

/** The word that begins a part of a choice, with the spaces before it. */
export const CHOICE_WORD = /^\s*(if|elif|else|end)(?![\w.])/;

/** From a brace up to past the one that closes it, or, when nothing does yet, up to the next brace or the end. */
export interface Tag extends Place { closed: boolean }

/** Every pair of braces in a text, also in one that cannot be read. */
export function tagsOf(text: string): Tag[] {
  const tags: Tag[] = [];
  for (let from = nextBrace(text, 0); from < text.length;) {
    const brace = text[from]!;
    let to = from + 1;
    if (text[to] === brace) to += 1;
    else if (brace === '{') {
      const close = nextBrace(text, to);
      const closed = text[close] === '}';
      to = closed ? close + 1 : close;
      tags.push({ from, to, closed });
    }
    from = nextBrace(text, to);
  }
  return tags;
}

function read(text: string): Parsed {
  const nodes: ValueNode[] = [];
  const names: UsedName[] = [];
  /** The choices that are not closed yet, with where each began and the list it stands in. */
  const open: { choice: Choice; tag: Place; around: ValueNode[] }[] = [];
  let into = nodes;
  let values = 0;
  let choices = 0;
  const fail = (code: ParseErrorCode, at: Place, more: Partial<ParseError> = {}): Parsed => ({ ok: false, error: { code, at, ...more } });

  const say = (piece: string, at: Place): void => {
    const last = into.at(-1);
    if (last?.type === 'text') { last.text += piece; last.at.to = at.to; } else into.push({ type: 'text', text: piece, at });
  };

  for (let from = 0; from < text.length;) {
    const brace = text[from]!;
    if (brace !== '{' && brace !== '}') {
      const to = nextBrace(text, from);
      say(text.slice(from, to), { from, to });
      from = to;
      continue;
    }
    if (text[from + 1] === brace) { say(brace, { from, to: from + 2 }); from += 2; continue; }
    if (brace === '}') return fail('close', { from, to: from + 1 });
    const close = nextBrace(text, from + 1);
    if (text[close] !== '}') return fail('open', { from, to: close });
    const tag = { from, to: close + 1 };
    const inside = text.slice(from + 1, close);
    from = tag.to;

    const [begin, word] = CHOICE_WORD.exec(inside) ?? [];
    if (begin === undefined || word === undefined) {
      values += 1;
      if (values > MAX_VALUES) return fail('too-many-values', tag, { max: MAX_VALUES });
      const value = readValue(inside, tag.from + 1, tag, names);
      if ('code' in value) return { ok: false, error: value };
      into.push(value);
      continue;
    }

    const rest = inside.slice(begin.length);
    const restFrom = tag.from + 1 + begin.length;
    const current = open.at(-1);
    if (word === 'if') {
      choices += 1;
      if (choices > MAX_CHOICES) return fail('too-many-choices', tag, { max: MAX_CHOICES });
      if (open.length >= MAX_DEPTH) return fail('too-deep', tag, { max: MAX_DEPTH });
      const when = readCondition(rest, restFrom, tag, names);
      if (isError(when)) return { ok: false, error: when };
      const branch = { when, then: [] };
      const choice: Choice = { type: 'choice', branches: [branch], at: { ...tag } };
      into.push(choice);
      open.push({ choice, tag, around: into });
      into = branch.then;
      continue;
    }

    if (!current) return fail('stray', tag, { word: `{${word}}` });
    const { choice, around } = current;
    if (word !== 'end' && choice.branches.at(-1)!.when === null) return fail('after-else', tag);
    if (word === 'elif') {
      const when = readCondition(rest, restFrom, tag, names);
      if (isError(when)) return { ok: false, error: when };
      choice.branches.push({ when, then: [] });
    } else {
      const [more] = tokensOf(rest, restFrom);
      if (more) return fail('condition', more.at, { word: more.text });
      if (word === 'else') choice.branches.push({ when: null, then: [] });
    }
    if (word === 'end') { choice.at.to = tag.to; open.pop(); into = around; } else into = choice.branches.at(-1)!.then;
  }

  if (open.length > 0) return fail('no-end', open[0]!.tag);
  const [only] = nodes;
  const plain = nodes.length === 0 ? '' : nodes.length === 1 && only?.type === 'text' ? only.text : null;
  return { ok: true, nodes, plain, names };
}

const REMEMBERED = 200;
const known = new Map<string, Parsed>();

/** Reads a text with values, once for as long as it is in use. Never throws; what comes back is shared, so it is not to be changed. */
export function parseValueText(text: string): Parsed {
  const before = known.get(text);
  if (before) return before;
  const parsed = read(text);
  const [oldest] = known.keys();
  if (known.size >= REMEMBERED && oldest !== undefined) known.delete(oldest);
  known.set(text, parsed);
  return parsed;
}
