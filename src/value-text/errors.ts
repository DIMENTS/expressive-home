import type { MessageKey, Translate } from '../i18n/index';
import { VALUE_FORMATS, type ValueFormat } from './format';
import { likeThousands, parseValueText, tokensOf, type Condition, type Parsed, type ParseError, type ParseErrorCode, type Place, type UsedName, type ValueNode } from './parse';
import type { ScopeName, ValueScope } from './scope';
import { slotNameProblem, VALUE_TEXT_LIMITS, type ValuePlace } from './types';

/**
 * What is wrong with a text, in words, and where; lines and characters count from 1. It blocks when the text cannot be
 * read or is too long; a name that is not there does not, for it can come back.
 */
export interface TextProblem { at: Place; line: number; column: number; text: string; blocks: boolean }

const LONGEST_QUOTE = 40;
/** A piece of the text to put in a sentence: on one line and never long. */
function quoted(piece: string): string {
  const signs = [...piece.replace(/\s+/g, ' ')];
  return signs.length > LONGEST_QUOTE ? `${signs.slice(0, LONGEST_QUOTE - 1).join('')}…` : signs.join('');
}

function problem(text: string, at: Place, said: string, blocks: boolean): TextProblem {
  const lines = text.slice(0, at.from).split(/\r\n|[\r\n]/);
  return { at, line: lines.length, column: [...lines.at(-1)!].length + 1, text: said, blocks };
}

/** The problem with its place in front: "Line 1, character 14: …". */
export const placed = ({ line, column, text }: TextProblem, t: Translate): string => t('valueText.at', { line, column, text });

/** How many letters to add, drop, change or swap to get from one word to the other. */
function changes(from: string, to: string): number {
  let before: number[] = [];
  let row = Array.from({ length: to.length + 1 }, (_, i) => i);
  for (let i = 1; i <= from.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= to.length; j += 1) {
      const same = from[i - 1] === to[j - 1];
      const swapped = i > 1 && j > 1 && from[i - 1] === to[j - 2] && from[i - 2] === to[j - 1] ? before[j - 2]! + 1 : Infinity;
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (same ? 0 : 1), swapped);
    }
    before = row;
    row = next;
  }
  return row[to.length]!;
}

const SHORTEST_BEGINNING = 3;

/** The option that a misspelled word is most like, or null when it is like none: at least half of it has to be right. */
export function nearest(word: string, options: readonly string[]): string | null {
  const typed = word.toLowerCase();
  const most = Math.min(Math.max(2, Math.floor(typed.length / 3)), Math.floor(typed.length / 2));
  let best: { option: string; far: number } | null = null;
  for (const option of options) {
    const whole = option.toLowerCase();
    // a word that only misses its end is nearer than any mistake in it
    const far = whole === typed ? 0 : typed.length >= SHORTEST_BEGINNING && whole.startsWith(typed) ? 0.5 : changes(typed, whole);
    if (far <= most && (!best || far < best.far)) best = { option, far };
  }
  return best?.option ?? null;
}

interface Explained { name: string; about: string }
const WORDS_THAT_NAME = 3;

/** What was meant by a word that is not there: the only option that is explained with it in a few words, or the one it is most like. */
function meant(word: string, options: readonly Explained[]): string | null {
  const typed = word.toLowerCase();
  const explained = typed.length < SHORTEST_BEGINNING ? [] : options.filter(({ about }) => {
    const words = about.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    return words.length <= WORDS_THAT_NAME && words.includes(typed);
  });
  return explained.length === 1 ? explained[0]!.name : nearest(word, options.map(({ name }) => name));
}

const ABOUT_FORMAT: Partial<Record<ValueFormat, MessageKey>> = {
  number: 'valueText.about.number', unit: 'valueText.about.unit', full: 'valueText.about.full', age: 'valueText.about.age', upper: 'valueText.about.upper', lower: 'valueText.about.lower',
};

const SAID: Record<Exclude<ParseErrorCode, 'format'>, MessageKey> = {
  open: 'valueText.error.open', close: 'valueText.error.close', empty: 'valueText.error.empty', 'no-end': 'valueText.error.noEnd', stray: 'valueText.error.stray', 'after-else': 'valueText.error.afterElse',
  'no-condition': 'valueText.error.noCondition', condition: 'valueText.error.condition', 'not-number': 'valueText.error.notNumber', formats: 'valueText.error.formats',
  'too-many-values': 'valueText.error.values', 'too-many-choices': 'valueText.error.choices', 'too-deep': 'valueText.error.deep',
};

/** Why a text cannot be read. */
export function sayError(text: string, error: ParseError, t: Translate): TextProblem {
  const { code, at, max = 0 } = error;
  const word = quoted(error.word ?? '');
  if (code === 'format') {
    const best = meant(word.slice(1), VALUE_FORMATS.map((name) => { const key = ABOUT_FORMAT[name]; return { name, about: key ? t(key) : '' }; }));
    return problem(text, at, best ? t('valueText.error.formatBest', { word, best: `:${best}` }) : t('valueText.error.format', { word }), true);
  }
  // a sentence only takes what it has room for, and leaves its own {if} and {end} as they are
  return problem(text, at, t(SAID[code], { word, a: word, b: error.other ?? '', max }), true);
}

/** Only in the title of a section, which has things to count. */
const OF_A_SECTION: ReadonlySet<string> = new Set(['on', 'count', 'alarm']);
/** What every device has besides its values. */
const OF_A_DEVICE: ReadonlySet<string> = new Set(['name', 'room', 'state']);

const beforeDot = (name: string): string => name.split('.', 1)[0]!;

/** What is wrong with one name where it stands, or null. */
function remark({ name, use }: UsedName, scope: ValueScope, names: readonly ScopeName[], t: Translate): string | null {
  const word = quoted(name);
  const known = names.find((one) => one.name === name);
  if (known) return known.onlyIf && use === 'value' ? t('valueText.error.onlyIf', { word }) : null;

  const { kind } = scope.read(name);
  const base = beforeDot(name);
  const isValue = slotNameProblem(base) === 'capability';
  // a value of the device itself can have a dot in its name too
  const ofDevice = !isValue && names.some((one) => one.name === base);
  const toChoose = !ofDevice && !scope.noDevices && slotNameProblem(base) === null;
  // what has no device yet is not known, and can still be a mistake in spelling
  if (kind !== 'missing' && !(kind === 'unknown' && toChoose)) return null;
  if (OF_A_SECTION.has(name)) return t('valueText.error.onlyTitle', { word });

  const lacks = (device: string, value: string, values: readonly Explained[]): string => {
    const best = meant(value, values);
    return best ? t('valueText.error.deviceLacksBest', { word: quoted(value), device, best }) : t('valueText.error.deviceLacks', { word: quoted(value), device });
  };
  const nameOf = (from: string): string | null => { const read = scope.read(from); return read.kind === 'words' ? read.text : null; };
  if (ofDevice && name !== base) {
    const front = `${base}.`;
    return lacks(nameOf(`${front}name`) ?? base, name.slice(front.length), names.flatMap((one) => (one.name.startsWith(front) ? [{ name: one.name.slice(front.length), about: one.about }] : [])));
  }
  if (isValue || OF_A_DEVICE.has(name)) {
    const own = nameOf('name');
    if (own !== null) return lacks(own, name, names);
    const example = names.find((one) => one.name.endsWith(`.${name}`))?.name ?? `${t('valueSlots.fallback')}.${name}`;
    return t('valueText.error.needsDevice', { word, example: `{${example}}` });
  }

  // a name with a meaning somewhere else is not a mistake in spelling
  const near = slotNameProblem(base) === 'reserved' ? null : meant(base, names.filter((one) => !one.name.includes('.') && !(one.onlyIf && use === 'value')));
  if (near) return t('valueText.error.unknownBest', { word, best: `${near}${name.slice(base.length)}` });
  return toChoose ? t('valueText.error.noDevice', { word: base }) : t('valueText.error.unknown', { word });
}

/** The names in a text that are not there or do not work there, in the order of the text. */
export function checkNames(parsed: Parsed & { ok: true }, scope: ValueScope, text: string, t: Translate): TextProblem[] {
  const names = scope.names();
  return parsed.names.flatMap((used) => {
    const said = remark(used, scope, names, t);
    return said === null ? [] : [problem(text, used.at, said, false)];
  });
}

type Compared = Extract<Condition, { to: unknown }>;
function comparedIn(condition: Condition): Compared[] {
  if ('to' in condition) return [condition];
  switch (condition.op) {
    case 'and': case 'or': return condition.of.flatMap(comparedIn);
    case 'not': return comparedIn(condition.of);
    case 'is': return [];
  }
}
/** Everything that is compared in a text, in the order it stands there. */
const comparisons = (nodes: readonly ValueNode[]): Compared[] =>
  nodes.flatMap((node) => (node.type === 'choice' ? node.branches.flatMap(({ when, then }) => [...(when ? comparedIn(when) : []), ...comparisons(then)]) : []));

/** The names that say the same as the words of the app that a value has, in every language; null for a value without such words. */
function behindWords(name: string, scope: ValueScope): readonly string[] | null {
  try {
    const value = scope.read(name);
    return value.kind === 'words' && !value.anyLanguage ? value.by ?? [] : value.kind === 'number' ? value.by ?? null : null;
  } catch {
    return null;
  }
}

/** What a text compares with that is something else than it looks, here or on a screen in another language, in the order of the text. */
export function checkComparisons(parsed: Parsed & { ok: true }, scope: ValueScope, text: string, t: Translate): TextProblem[] {
  return comparisons(parsed.nodes).flatMap(({ name, to, at }) => {
    const { text: word, at: place } = tokensOf(text.slice(at.from, at.to), at.from).at(-1)!;
    const thousands = typeof to === 'number' ? likeThousands(word, t.locale) : null;
    if (thousands) return [problem(text, place, t('valueText.error.thousands', { word, a: thousands.counts, b: thousands.meant }), false)];
    const behind = typeof to === 'string' ? behindWords(name, scope) : null;
    if (!behind) return [];
    const [best] = behind;
    return [problem(text, place, best === undefined ? t('valueText.error.oneLanguage', { word: quoted(word) }) : t('valueText.error.oneLanguageBest', { word: quoted(word), best }), false)];
  });
}

/**
 * Whether a text is too long for its place. Without values it is stored as a plain name, which can have a limit of its
 * own: `plainMax`, or 0 when it has none. The spaces around a name are left out then; a note is stored as it is typed.
 */
export function checkLength(text: string, place: ValuePlace, plainMax: number, t: Translate): TextProblem | null {
  const parsed = parseValueText(text);
  const plain = plainMax > 0 && parsed.ok ? parsed.plain : null;
  const most = VALUE_TEXT_LIMITS.length[place];
  const max = plain === null ? most : plainMax;
  const count = [...(plain === null ? text : place === 'note' ? plain : plain.trim())].length;
  if (count <= max) return null;
  return problem(text, { from: [...text].slice(0, max).join('').length, to: text.length }, t(max === most ? 'valueText.error.long' : 'valueText.error.longPlain', { max, count }), true);
}
