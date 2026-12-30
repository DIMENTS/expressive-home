import type { MessageKey, Translate } from '../i18n/index';
import { joinValue } from '../i18n/format';
import { isMinor } from '../recognition/recognize';
import { yesNoWords } from '../ui/model/real-state-view';
import { fillText, isChoice, valueOf } from './evaluate';
import { comparedIn, formatClash, VALUE_FORMATS, type ValueFormat } from './format';
import { CHOICE_WORD, COMPARISONS, isName, likeThousands, NUMBER, tagsOf, tokensOf, type Comparison, type Place, type Tag, type Token } from './parse';
import type { ScopeName, ScopeValue, ValueScope } from './scope';
import { VALUE_TEXT_LIMITS } from './types';

/**
 * Something to fill in: what comes in the text, how it is written in the list, what it is in a few words, and what it is
 * now. The caret comes behind it, or `caret` characters into it; a space before the caret says there is more to come.
 */
export interface CompletionItem { insert: string; label: string; about: string; now: string; caret?: number; action?: 'pick-device' }
/** What can take the place of a piece of the text. */
export interface Completion extends Place { heading: string; items: CompletionItem[] }

/** A choice to put in a text, with the caret where its condition comes. */
export const CHOICE = { insert: '{if }{else}{end}', caret: '{if '.length } as const;

/** The ways to write a value and to compare one, in the order they are offered. */
const FORMATS: readonly ValueFormat[] = ['number', 'unit', 'full', '0', '1', '2', '3', 'age', 'upper', 'lower'];
const SIGNS: readonly (readonly [Comparison, MessageKey])[] = [
  ['>', 'valueText.about.more'], ['>=', 'valueText.about.moreOrSame'], ['<', 'valueText.about.less'], ['<=', 'valueText.about.lessOrSame'], ['=', 'valueText.about.same'], ['!=', 'valueText.about.notSame'],
];

/** A Monday and the days after it, to name the days of the week by. */
const WEEK: readonly Date[] = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i));

const begins = (word: string, typed: string): boolean => word.toLowerCase().startsWith(typed.toLowerCase());
const beforeDot = (name: string): string => name.split('.', 1)[0]!;
const hasDot = (name: string): boolean => name.includes('.');
const listed = ({ from, to }: Place, heading: string, items: CompletionItem[]): Completion | null => (items.length > 0 ? { from, to, heading, items } : null);

/** A value in the text, and right behind it no other brace. */
const VALUE_AHEAD = /^\{[^{}]*\}(?!\})/;

/** The braces the caret is between, also while nothing closes them. */
export function tagAt(text: string, caret: number): Tag | null {
  const tag = tagsOf(text).find(({ from, to, closed }) => from < caret && caret <= (closed ? to - 1 : to));
  if (tag) return tag;
  // a brace typed right before a value begins another one, and is no brace typed twice
  const typed = tagsOf(text.slice(0, caret)).at(-1);
  return typed && !typed.closed && typed.from === caret - 1 && VALUE_AHEAD.test(text.slice(caret)) ? { from: typed.from, to: caret, closed: false } : null;
}

/** A text with the device that was chosen for the piece `at` in it, and where the caret comes. */
export function putSlot(text: string, at: Place, name: string): { text: string; caret: number } {
  // in a condition it is a word among others
  const insert = tagAt(text, at.from) ? `${name} ` : `{${name}}`;
  return { text: text.slice(0, at.from) + insert + text.slice(at.to), caret: at.from + insert.length };
}

/** A number, or something that could turn out to be one. */
const canBeNumber = (value: ScopeValue): boolean =>
  value.kind === 'unknown' || value.kind === 'missing' || value.kind === 'number' || (value.kind === 'cap' && value.cap.type === 'number' && !isChoice(value));

/** Whether a way of writing changes anything about a value: a number has a unit, and words have capitals. */
function suits(format: ValueFormat, value: ScopeValue): boolean {
  if (value.kind === 'unknown' || value.kind === 'missing') return true;
  if (format === 'age') return value.kind === 'cap' || 'since' in value;
  if (format === 'upper' || format === 'lower') return !canBeNumber(value) || (value.kind === 'number' && value.said !== undefined);
  return canBeNumber(value);
}

/** What joins two parts of a condition. */
const JOINS: readonly string[] = ['and', 'or'];
const isWord = (token: Token | undefined, ...words: string[]): boolean => token?.kind === 'word' && words.includes(token.text);
const isBracket = (token: Token | undefined, bracket: '(' | ')'): boolean => token?.kind === 'bracket' && token.text === bracket;

/** The words of the choices around the caret: those before it, and those that are still to come. */
interface Around { before: readonly string[]; after: readonly string[] }

/** What the choice the caret is in can still have, and whether one that begins there has its end already. */
function openChoice({ before, after }: Around): { elif: boolean; else: boolean; end: boolean; ownEnd: boolean } {
  const open: { rest: boolean }[] = [];
  for (const word of before) {
    const last = open.at(-1);
    if (word === 'if') open.push({ rest: false });
    else if (word === 'end') open.pop();
    else if (word === 'else' && last) last.rest = true;
  }
  /** How deep in a choice that begins behind the caret, and how many of those around it end there. */
  let deep = 0;
  let ends = 0;
  let goesOn = false;
  for (const word of after) {
    if (word === 'if') deep += 1;
    else if (word === 'end') { if (deep > 0) deep -= 1; else ends += 1; } else if (deep === 0 && ends === 0) goesOn = true;
  }
  const elif = open.at(-1)?.rest === false;
  return { elif, else: elif && !goesOn, end: ends < open.length, ownEnd: ends > open.length };
}

/** How a value is written, as it stands behind its name. */
const ending = (formats: readonly ValueFormat[]): string => `${formats.map((format) => `:${format}`).join('')}}`;

/** What there is to fill in where a text stands. */
class Offer {
  private readonly scope: ValueScope;
  private readonly t: Translate;
  private readonly names: ScopeName[];

  constructor(scope: ValueScope, t: Translate) {
    this.scope = scope;
    this.t = t;
    this.names = scope.names();
  }

  private read(name: string): ScopeValue {
    try {
      return this.scope.read(name);
    } catch {
      return { kind: 'unknown' };
    }
  }

  /** What a value looks like now, as the text would show it. */
  private now(name: string, formats: ValueFormat[] = []): string {
    return fillText({ ok: true, plain: null, names: [], nodes: [{ type: 'value', name, formats, at: { from: 0, to: 0 } }] }, this.scope);
  }

  private headingFor(name: string): string {
    return this.t('valueText.choicesFor', { word: `{${beforeDot(name)} …}` });
  }

  private aboutFormat(format: ValueFormat): string {
    if (format === '1') return this.t('valueText.about.placesOne');
    return format === '0' || format === '2' || format === '3' ? this.t('valueText.about.places', { count: format }) : this.t(`valueText.about.${format}`);
  }

  /** A device that the text does not have yet: the last of every list of names, for as long as it can have one more. */
  private device(): CompletionItem[] {
    if (this.scope.noDevices) return [];
    const count = this.names.filter(({ name, group }) => group === 'slot' && !hasDot(name)).length;
    return count < VALUE_TEXT_LIMITS.slots ? [{ insert: '', label: this.t('valueText.pickDevice'), about: '', now: '', action: 'pick-device' }] : [];
  }

  /** The names that begin so: first those that are something by themselves, then all that the devices have. */
  private namesLike(typed: string, inCondition: boolean): ScopeName[] {
    const like = this.names.filter(({ name, onlyIf }) => begins(name, typed) && (inCondition || !onlyIf));
    return [...like.filter(({ name }) => !hasDot(name)), ...like.filter(({ name }) => hasDot(name))];
  }

  /** The words of a choice that can stand here. */
  private choiceWords(typed: string, around: Around, brace: string): CompletionItem[] {
    const { t } = this;
    const can = openChoice(around);
    const close = brace && '}';
    const words: CompletionItem[] = [{ ...(can.ownEnd ? { insert: '{if }', caret: CHOICE.caret } : CHOICE), label: `${brace}if …${close}`, about: t('valueText.insertChoice'), now: '' }];
    if (can.elif) words.push({ insert: '{elif }', caret: '{elif '.length, label: `${brace}elif …${close}`, about: t('valueText.about.elif'), now: '' });
    if (can.else) words.push({ insert: '{else}', label: `${brace}else}`, about: t('valueText.about.else'), now: '' });
    if (can.end) words.push({ insert: '{end}', label: `${brace}end}`, about: t('valueText.about.end'), now: '' });
    return words.filter(({ insert }) => begins(insert.slice(1), typed));
  }

  /** One value, as it goes on behind what the list is about. */
  private named({ name, about }: ScopeName, label: string): CompletionItem {
    return { insert: `{${name}}`, label: `${label}}`, about, now: this.now(name) };
  }

  /** All there is, or what begins as it is typed; `brace` when the braces are still to come. */
  anything(at: Place, typed: string, around: Around, brace: '{' | ''): Completion | null {
    if (hasDot(typed)) {
      const device = beforeDot(typed);
      return listed(at, this.headingFor(device), this.namesLike(typed, false).map((one) => this.named(one, one.name.slice(device.length))));
    }
    const names = this.namesLike(typed, false).map((one) => this.named(one, brace + one.name));
    return listed(at, this.t('valueText.choices'), [...names, ...this.choiceWords(typed, around, brace), ...this.device()]);
  }

  /** What goes with a name that is there: its number, it by itself and what else its device measures; `written` comes first. */
  private known(at: Place, { name, about, group }: ScopeName, written: ValueFormat[]): Completion | null {
    const isDevice = group === 'slot' && !hasDot(name);
    const front = `${name}.`;
    const value = this.read(name);
    const hasNumber = value.kind === 'unknown' || this.now(name, ['unit']) !== '';
    const ways: ValueFormat[][] = [...(written.length > 0 ? [written] : []), ...(hasNumber && written.join() !== 'number' ? [['number' as const]] : []), []];
    const measured = this.names.filter((one) => {
      if (!isDevice || !one.name.startsWith(front)) return false;
      const part = one.name.slice(front.length);
      if (part === 'name' || part === 'room' || part === 'state') return part === 'name';
      const other = this.read(one.name);
      return other.kind !== 'cap' || !(isMinor(other.cap.baseId) || (value.kind === 'cap' && value.cap.id === other.cap.id));
    });
    const others = this.namesLike(name, false).filter((one) => one.name !== name && !(isDevice && one.name.startsWith(front)));
    return listed(at, this.headingFor(name), [
      ...ways.map((formats): CompletionItem => ({
        insert: `{${name}${ending(formats)}`, label: ending(formats), now: this.now(name, formats),
        about: formats.length > 0 ? this.aboutFormat(formats.at(-1)!) : isDevice ? this.t('valueText.about.main') : about,
      })),
      ...measured.map((one) => this.named(one, one.name.slice(name.length))),
      ...others.map((one) => this.named(one, hasDot(name) ? one.name.slice(beforeDot(name).length) : one.name)),
      ...(hasDot(name) ? [] : this.device()),
    ]);
  }

  /** Between the braces of a value: `typed` is what stands there up to the caret. */
  value(at: Place, typed: string, around: Around): Completion | null {
    const [name = '', ...words] = typed.split(':').map((piece) => piece.trim());
    const formats = words.flatMap((word) => VALUE_FORMATS.find((format) => format === word) ?? []);
    const known = this.names.find((one) => one.name === name && !one.onlyIf);
    if (known && formats.length === words.length && !formatClash(formats)) return this.known(at, known, formats);
    if (words.length === 0) return this.anything(at, name, around, '');

    const done = formats.slice(0, words.length - 1);
    if (name === '' || done.length < words.length - 1) return null;
    const value = this.read(name);
    const fitting = FORMATS.filter((format) => begins(format, words.at(-1)!) && suits(format, value) && !formatClash([...done, format]));
    return listed(at, this.headingFor(name), fitting.map((format) => {
      const all = [...done, format];
      return { insert: `{${name}${ending(all)}`, label: ending(all), about: this.aboutFormat(format), now: this.now(name, all) };
    }));
  }

  /** In a condition, which begins at `from`: a name, then how to compare it, then with what, and then another one or the end. */
  condition(text: string, tag: Tag, from: number, caret: number): Completion | null {
    const { t } = this;
    const tokens = tokensOf(text.slice(from, caret), from);
    // a word or a sign that the caret stands against is still being typed
    const last = tokens.at(-1);
    const typing = last?.at.to === caret && last.kind !== 'bracket' ? last : null;
    const typed = typing?.text ?? '';
    const done = typing ? tokens.slice(0, -1) : tokens;
    const before = done.at(-1);
    const subject = done.at(-2);

    const expects = !before || isBracket(before, '(') || isWord(before, ...JOINS, 'not') ? 'name' : before.kind === 'sign' ? 'value' : 'more';
    const start = typing?.at.from ?? caret;
    // what stands behind the caret: the first of it gives way when the caret is in it, or right before one of what comes there
    const behind = tag.closed ? tokensOf(text.slice(start, tag.to - 1), start) : [];
    const [first] = behind;
    const isValue = first?.kind === 'quoted' || (first?.kind === 'word' && !isWord(first, ...JOINS, 'not'));
    const givesWay = typing || (first?.at.from === caret && (expects === 'name' ? isName(first) : expects === 'value' && isValue));
    const next = givesWay ? behind[1] : first;
    const end = !tag.closed ? caret + /^[^\s(){}<>=!:"“”„]*/.exec(text.slice(caret))![0].length : givesWay ? first?.at.to ?? caret : caret;
    // the space behind the word goes along, for every word brings its own
    const spaced = /\s/.test(text[end] ?? '');
    const word: Place = { from: start, to: spaced ? end + 1 : end };
    /** Nothing follows but the brace that closes it, so that goes along too. */
    const closing = tag.closed && next === undefined;
    const place = closing ? { from: start, to: tag.to } : word;

    // with nothing typed there has to be room for something between what is before and what is behind
    if (!typing && next) {
      const joined = isWord(next, ...JOINS);
      const signed = next.kind === 'sign';
      const fits = expects === 'more' ? !joined && !signed : joined || isBracket(next, ')') || (expects === 'name' && signed);
      if (!fits) return null;
    }

    const goOn = (label: string, about: string): CompletionItem => {
      const insert = `${typing || /[\s({]/.test(text[start - 1] ?? '') ? '' : ' '}${label} `;
      return { insert: closing ? `${insert}}` : insert, caret: insert.length, label, about, now: '' };
    };
    const finish = (item: CompletionItem): CompletionItem => {
      const brace = closing || !tag.closed ? '}' : '';
      const insert = item.insert + brace;
      // what follows stands apart from it
      const apart = !closing && (spaced || next?.at.from === end) && !isBracket(next, ')');
      return { ...item, insert: apart ? `${insert} ` : insert, caret: insert.length, label: item.label + brace };
    };

    if (!before || expects === 'name') {
      if (typing && typing.kind !== 'word') return null;
      const names = this.namesLike(typed, true).map(({ name, about }): CompletionItem => ({ insert: `${name} `, label: name, about, now: this.now(name) }));
      return listed(word, t('valueText.choices'), [...names, ...this.device()]);
    }
    if (expects === 'value') {
      if (!subject || !isName(subject) || !COMPARISONS.some((sign) => sign === before.text)) return null;
      const heading = t('valueText.choicesFor', { word: subject.text });
      const ordered = /[<>]/.test(before.text);
      const value = this.read(subject.text);
      if (value.kind !== 'words' || value.anyLanguage || ordered) return listed(place, heading, this.comparedWith(subject.text, ordered, typed).map(finish));
      // another screen can have another word for it, so all of the comparison becomes one of what is behind the word
      const behindIt = (value.by ?? []).flatMap((name) => this.comparedWith(name, false, typed).map((item): CompletionItem => {
        const whole = `${name} ${before.text} ${item.insert}`;
        return { ...item, insert: whole, label: whole, now: item.now && this.now(subject.text) };
      }));
      return listed({ ...place, from: subject.at.from }, heading, behindIt.map(finish));
    }
    const joins = [goOn('and', t('valueText.about.and')), goOn('or', t('valueText.about.or'))].filter(({ label }) => begins(label, typed));
    if (typed === '' && (closing || !tag.closed)) joins.push(finish({ insert: '', label: '', about: t('valueText.about.close'), now: '' }));
    if (before.kind === 'bracket' || subject?.kind === 'sign') return listed(place, t('valueText.choices'), joins);
    if (!isName(before)) return null;
    const ordered = canBeNumber(this.read(before.text));
    const signs = SIGNS.filter(([sign]) => begins(sign, typed) && (ordered || sign === '=' || sign === '!=')).map(([sign, about]) => goOn(sign, t(about)));
    return listed(place, t('valueText.choicesFor', { word: before.text }), [...signs, ...joins]);
  }

  /** What a value can be compared with: its states, unless it is about more or less, or a number, which says in which unit it counts. */
  private comparedWith(name: string, ordered: boolean, typed: string): CompletionItem[] {
    const { t } = this;
    const value = this.read(name);
    const found = valueOf(value);
    const bare = typed.replace(/["“”„]/g, '');
    const states = (all: { word: string; quoted: boolean; about: string; current: boolean }[]): CompletionItem[] => all.filter(({ word, about }) => !ordered && (begins(word, bare) || begins(about, bare))).map(({ word, quoted, about, current }) => {
      const insert = quoted ? `"${word}"` : word;
      return { insert, label: insert, about, now: current ? this.now(name) : '' };
    });
    if (value.kind === 'cap' && isChoice(value)) return states(value.cap.options.map(({ id, title }) => ({ word: id, quoted: true, about: title, current: id === String(value.cap.value) })));
    if (value.kind === 'truth' || (value.kind === 'cap' && value.cap.type === 'boolean')) {
      const about = (is: boolean): string => (value.kind === 'cap' ? yesNoWords(value.cap, is, t) : t(is ? 'value.yes' : 'value.no'));
      return states([true, false].map((is) => ({ word: String(is), quoted: false, about: about(is), current: found === is })));
    }
    if (name === 'weekday' && !ordered) {
      const day = new Intl.DateTimeFormat(t.locale, { weekday: 'long' });
      return states(WEEK.map((date, i) => ({ word: String(i + 1), quoted: false, about: day.format(date), current: found === i + 1 })));
    }
    if (typeof found === 'string') return found.trim() === '' || /["“”„{}\n]/.test(found) ? [] : states([{ word: found, quoted: true, about: '', current: true }]);
    if (!canBeNumber(value) || (typed === '' ? typeof found !== 'number' : !NUMBER.test(typed) || value.kind === 'unknown' || value.kind === 'missing')) return [];
    const number = typed || new Intl.NumberFormat(t.locale, { useGrouping: false, maximumFractionDigits: 2 }).format(found as number);
    const unit = comparedIn(value, t);
    const thousands = likeThousands(number, t.locale);
    const counted = (insert: string, about = unit): CompletionItem => ({ insert, label: insert, about, now: this.now(name) });
    return thousands ? [counted(number, joinValue({ text: thousands.counts, unit })), counted(thousands.meant)] : [counted(number)];
  }
}

/**
 * What can be filled in where the caret stands, or null when that is nothing. Outside the braces there is nothing by
 * itself; with `force`, for who asks, everything there is, with its braces.
 */
export function complete(text: string, caret: number, scope: ValueScope, t: Translate, force = false): Completion | null {
  const tag = tagAt(text, caret);
  const wordsIn = (tags: readonly Tag[]): string[] => tags.flatMap(({ from, to }) => CHOICE_WORD.exec(text.slice(from + 1, to))?.[1] ?? []);
  const tags = tagsOf(text);
  const around: Around = { before: wordsIn(tags.filter(({ to }) => to <= (tag?.from ?? caret))), after: wordsIn(tags.filter(({ from }) => from >= (tag?.to ?? caret))) };
  const offer = new Offer(scope, t);
  if (!tag) return force ? offer.anything({ from: caret, to: caret }, '', around, '{') : null;

  const typed = text.slice(tag.from + 1, caret);
  const [begin, word] = CHOICE_WORD.exec(typed) ?? [];
  if (begin !== undefined && begin.length < typed.length) return word === 'if' || word === 'elif' ? offer.condition(text, tag, tag.from + 1 + begin.length, caret) : null;
  // a word of a choice that is there already: another one in its place would leave the rest of the choice behind
  const [there, kept] = tag.closed ? CHOICE_WORD.exec(text.slice(tag.from + 1, tag.to - 1)) ?? [] : [];
  if (there !== undefined && (kept === 'else' || kept === 'end' || text.slice(tag.from + 1 + there.length, tag.to - 1).trim() !== '')) return null;
  // while nothing closes it, only the word at the caret belongs to it
  const to = tag.closed ? tag.to : caret + /^[\w:.]*/.exec(text.slice(caret, tag.to))![0].length;
  return offer.value({ from: tag.from, to }, typed, around);
}

const IF = '{if ';
/** The same for a condition that stands by itself, without the braces it has in a text. */
export function completeCondition(text: string, caret: number, scope: ValueScope, t: Translate, force = false): Completion | null {
  const found = complete(`${IF}${text}}`, IF.length + caret, scope, t, force);
  // around it there is no text to put something in
  if (!found || found.from < IF.length || found.to > IF.length + text.length + 1) return null;
  const items = found.items.flatMap((item): CompletionItem[] => {
    if (item.action || !item.insert.endsWith('}')) return [item];
    // what would close the braces has nothing to close
    const insert = item.insert.slice(0, -1);
    return insert === '' ? [] : [{ ...item, insert, label: item.label.replace(/\}$/, ''), ...(item.caret === undefined ? {} : { caret: Math.min(item.caret, insert.length) }) }];
  });
  return listed({ from: found.from - IF.length, to: Math.min(text.length, found.to - IF.length) }, found.heading, items);
}
