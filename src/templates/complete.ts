import type { DeviceTileSpec } from '../dashboard/types';
import type { Device } from '../homey/types';
import type { MessageKey, Translate } from '../i18n/index';
import { searchIcons } from '../ui/icons/library';
import { complete, completeCondition, type Completion, type CompletionItem } from '../value-text/complete';
import { fillText } from '../value-text/evaluate';
import type { Place } from '../value-text/parse';
import type { ValueScope } from '../value-text/scope';
import { FACE_SIZES, insideOf, isBlock, isControl, propsOf, YES_NO, type PropRule } from './block-rules';
import { blocksFor } from './edit';
import { piecesOf, type PlacedPiece } from './tint';
import { TEMPLATE_KINDS, TEMPLATE_LIMITS, type BlockKind, type ForKind } from './types';
import { capOf, isNumber, isTileName, numberOf, settableFor, split, type ControlKind } from './values';

// What can be filled in while somebody writes the text of a template: the blocks, their properties and what those can say.
// Values and conditions come from the language of values itself, so that they are offered here as they are everywhere.

/** `on`: the tile the template is shown on. `files`: the names of the photos and the icons of the house. */
export interface TemplateFacts { scope: ValueScope; on?: { spec: DeviceTileSpec; device: Device }; files?: Readonly<Record<'photo' | 'icon', readonly string[]>> }

const MOST = 50;
/** A list as long as there is something in it. */
const listed = ({ from, to }: Place, heading: string, items: CompletionItem[]): Completion | null => (items.length > 0 ? { from, to, heading, items: items.slice(0, MOST) } : null);
const begins = (word: string, typed: string): boolean => word.toLowerCase().startsWith(typed.toLowerCase());
/** What begins as it is typed; when that is one of them already, the others come behind it. */
function like<T>(all: readonly T[], typed: string, wordOf: (one: T) => string): T[] {
  const first = all.filter((one) => begins(wordOf(one), typed));
  return first.some((one) => wordOf(one) === typed) ? [...first, ...all.filter((one) => !first.includes(one))] : first;
}
const lastOf = <T>(all: readonly T[], fits: (one: T) => boolean): T | undefined => { let at = all.length - 1; while (at >= 0 && !fits(all[at]!)) at -= 1; return all[at]; };
const wordAt = (text: string, at: number): number => at + /^[\w-]*/.exec(text.slice(at, at + 100))![0].length;

// --- where the caret stands ---------------------------------------------------------------------------------------------

/** What a property says around the caret: `open` is where its first quotation mark stands, `end` behind the last one there is. */
interface Said { tag: string; prop: string; open: number; at: Place; end: number; quote: string; closed: boolean }
type InHead =
  | { is: 'name' }
  /** `apart`: there is a space before it. */
  | { is: 'prop'; from: number; apart: boolean }
  | ({ is: 'said' } & Said);

const QUOTES: Readonly<Record<string, RegExp>> = { '"': /"/, "'": /'/, '“': /["“”„]/, '”': /["“”„]/, '„': /["“”„]/ };
const NOT_BEHIND = /[\p{L}\p{N}_"“”„']/u;

/** Where in the begin of a tag the caret stands; null when that has ended before it. Its last property may miss its end. */
function inHead(text: string, begin: PlacedPiece, caret: number): InHead | null {
  const tag = text.slice(begin.from + 1, begin.to);
  if (caret <= begin.to) return { is: 'name' };
  let at = begin.to;
  const past = (what: RegExp): number => { what.lastIndex = at; return at + (what.exec(text)?.[0].length ?? 0); };
  for (;;) {
    const from = past(/\s+/y);
    if (from >= caret) return { is: 'prop', from: caret, apart: at < caret };
    at = from;
    const name = past(/[A-Za-z][\w-]*/y);
    if (name === from) return null;
    if (name >= caret) return { is: 'prop', from, apart: true };
    const prop = text.slice(from, name);
    at = name;
    const is = past(/\s*=\s*/y);
    if (is === at) continue;
    if (is >= caret) return null;
    at = is;
    const quote = QUOTES[text[at]!];
    if (!quote) { at = Math.max(past(/[^\s<>/]+/y), at + 1); if (at >= caret) return null; continue; }
    const next = text.slice(at + 1).search(quote);
    const close = next === -1 ? -1 : at + 1 + next;
    if (close !== -1 && close < caret) { at = close + 1; continue; }
    if (text.slice(at, caret).includes('\n')) return null;
    const closed = close !== -1 && !NOT_BEHIND.test(text[close + 1] ?? '');
    const to = closed ? close : caret + /^[\w:.-]*/.exec(text.slice(caret, caret + 100))![0].length;
    return { is: 'said', tag, prop, open: at, at: { from: at + 1, to }, end: closed ? close + 1 : to, quote: text[at]!, closed };
  }
}

const beginsTag = (text: string, piece: PlacedPiece): boolean => piece.kind === 'tag' && /^<[A-Za-z]/.test(text.slice(piece.from, piece.from + 2));
/** The begin of the last tag before a place. */
const beginBefore = (text: string, pieces: readonly PlacedPiece[], place: number): PlacedPiece | undefined => lastOf(pieces, (piece) => piece.from < place && beginsTag(text, piece));

/** Whether a place is in what a property says, where a value has no braces; also while its end is still to be typed. */
export function isInProp(text: string, place: number): boolean {
  const begin = beginBefore(text, piecesOf(text), place);
  return begin !== undefined && inHead(text, begin, place)?.is === 'said';
}

/** The tags that are open at a place, from the outside in, with how many there are in each. */
function openAt(text: string, pieces: readonly PlacedPiece[], place: number): { tag: string; count: number }[] {
  const open: { tag: string; count: number }[] = [];
  for (const piece of pieces) {
    if (piece.from >= place) break;
    if (piece.kind !== 'tag') continue;
    const said = text.slice(piece.from, piece.to);
    const [, end, name] = /^<(\/?)([\w-]+)/.exec(said) ?? [];
    const top = open.at(-1);
    if (name === undefined) {
      // what never has anything in it is closed too when it only looks open
      if (said.startsWith('/') || (top && insideOf(top.tag) === 'nothing')) open.pop();
    } else if (end === '') {
      if (top) top.count += 1;
      open.push({ tag: name, count: 0 });
    } else {
      const at = open.map(({ tag }) => tag).lastIndexOf(name);
      if (at !== -1) open.length = at;
    }
  }
  return open;
}

/** The begin of every tag, with what its properties say as it is written there. */
interface Head { tag: string; from: number; props: ReadonlyMap<string, string> }
function headsIn(text: string, pieces: readonly PlacedPiece[]): Head[] {
  const heads: { tag: string; from: number; props: Map<string, string> }[] = [];
  let prop: string | null = null;
  for (const piece of pieces) {
    const said = text.slice(piece.from, piece.to);
    const head = heads.at(-1);
    if (beginsTag(text, piece)) heads.push({ tag: said.slice(1), from: piece.from, props: new Map() });
    else if (piece.kind === 'prop') { prop = said; head?.props.set(prop, ''); }
    else if (piece.kind === 'string' && prop !== null) head?.props.set(prop, said.replace(/^["'“”„]|["'“”„]$/g, ''));
  }
  return heads;
}
const wordsOf = (said: string | undefined): string[] => (said ?? '').split(/\s+/).filter(Boolean);

// --- the words for what there is ----------------------------------------------------------------------------------------

/** What only some words of an option are called; a size and a number say it themselves. */
const NAMED: ReadonlySet<string> = new Set([
  'auto', 'primary', 'secondary', 'tertiary', 'surface', 'muted', 'start', 'center', 'end', 'stretch', 'between', 'none', 'normal', 'small', 'cover', 'contain', '24h',
]);
const OF_TAG: Readonly<Record<string, Readonly<Record<string, MessageKey>>>> = {
  template: { name: 'templates.nameField', for: 'template.kinds' },
  slot: { name: 'template.slot.name', label: 'template.slot.label', for: 'template.slot.kinds', optional: 'template.slot.optional' },
  icon: { src: 'template.prop.icon' },
};
/** The key of what a property is called. */
export const aboutProp = (tag: string, prop: string): MessageKey => OF_TAG[tag]?.[prop] ?? (`template.prop.${prop}` as MessageKey);
/** What a word that can be chosen says; empty for one that says it itself. */
export const aboutOption = (prop: string, word: string, t: Translate): string =>
  (prop === 'ratio' && word === 'auto' ? t('template.option.ratio.auto') : NAMED.has(word) ? t(`template.option.${word}` as MessageKey) : '');

/** A device the template asks for, as it says it. */
export interface AskedFor { name: string; label: string }

/**
 * The values a kind of block can be about: of its own device and of those it was given, and those it asks for and does not
 * have yet. `now` is what one says at this moment.
 */
export function valueWords(kind: BlockKind, { scope, on }: TemplateFacts, asks: readonly AskedFor[] = []): { word: string; about: string; now: string }[] {
  const names = scope.names().filter(({ group }) => group === 'tile' || group === 'slot');
  const now = (name: string): string => fillText({ ok: true, plain: null, names: [], nodes: [{ type: 'value', name, formats: [], at: { from: 0, to: 0 } }] }, scope);
  const offered = (fits: (name: string, group: string) => boolean) => names.filter(({ name, group }) => fits(name, group)).map(({ name, about }) => ({ word: name, about, now: now(name) }));
  if (isControl(kind)) {
    const settable = on ? settableFor(kind as ControlKind, on.spec, on.device) : [];
    return settable.map((id) => ({ word: id, about: names.find(({ name }) => name === id)?.about ?? capOf(on!.device, id)!.title, now: now(id) }));
  }
  const asked = asks.filter((one) => !names.some(({ name }) => name === one.name)).map(({ name, label }) => ({ word: name, about: label, now: '' }));
  if (kind === 'name' || kind === 'state' || kind === 'icon') return [...offered((name, group) => group === 'slot' && !name.includes('.')), ...asked];

  const isDrawn = kind === 'chart' || kind === 'bar' || kind === 'ring';
  const isAmount = (name: string): boolean => {
    const value = scope.read(name);
    return value.kind === 'number' || value.kind === 'unknown' || (value.kind === 'cap' && isNumber(value.cap));
  };
  return [...offered((name, group) => {
    // what a device is called and how it is have a block of their own
    if (group === 'slot') return !['name', 'room', 'state'].includes(split(name).of ?? '') && (!isDrawn || isAmount(name));
    if (name === 'value') return !isDrawn || !on || numberOf(on.spec, on.device) !== null;
    return name === 'level' || (!isTileName(name) && (!isDrawn || isAmount(name)));
  }), ...asked];
}

/** Looks for what can be filled in at one place of one text. */
class Finder {
  private readonly text: string;
  private readonly caret: number;
  private readonly facts: TemplateFacts;
  private readonly t: Translate;
  private readonly pieces: readonly PlacedPiece[];
  private readonly heads: readonly Head[];

  constructor(text: string, caret: number, facts: TemplateFacts) {
    this.text = text;
    this.caret = caret;
    this.facts = facts;
    this.t = facts.scope.t;
    this.pieces = piecesOf(text);
    this.heads = headsIn(text, this.pieces);
  }

  find(force: boolean): Completion | null {
    const { text, caret, pieces } = this;
    // up to the caret itself when nothing ends it yet
    const here = pieces.find(({ from, to }) => from < caret && caret <= to);
    if (here?.kind === 'comment' && (caret < here.to || !text.slice(here.from, here.to).endsWith('-->'))) return null;
    const begin = beginBefore(text, pieces, caret);
    const head = begin && inHead(text, begin, caret);
    if (head) {
      if (head.is === 'name') return this.tags(begin.from, text.slice(begin.from + 1, caret));
      if (head.is === 'said') return this.said(head, begin.from);
      return head.apart || force ? this.props(text.slice(begin.from + 1, begin.to), begin.from, head) : null;
    }
    const top = openAt(text, pieces, caret).at(-1);
    const inside = top && insideOf(top.tag);
    if (!inside || inside === 'css' || (here && here.kind !== null && here.kind !== 'value' && caret < here.to)) return null;
    if (inside === 'text') return this.inText(force);
    if (here?.kind === null && text[caret - 1] === '<') return this.tags(caret - 1, '');
    return force ? this.tags(caret, null) : null;
  }

  /** In what is said between the begin and the end of a text, as far as nothing else stands in it. */
  private inText(force: boolean): Completion | null {
    const { text, caret, pieces, facts: { scope }, t } = this;
    const other = ({ kind }: PlacedPiece): boolean => kind !== null && kind !== 'value';
    const from = lastOf(pieces, (piece) => piece.from < caret && other(piece))?.to ?? 0;
    const to = pieces.find((piece) => piece.from >= caret && other(piece))?.from ?? text.length;
    const found = complete(text.slice(from, to), caret - from, scope, t, force);
    return found && { ...found, from: found.from + from, to: found.to + from };
  }

  /** The tags that can stand here. They come at `from`, where the sign for one stands unless nothing is typed yet: null. */
  private tags(from: number, typed: string | null): Completion | null {
    const { text, caret, t } = this;
    const open = openAt(text, this.pieces, from);
    const parent = open.at(-1);
    if (!parent) return null;
    // a tag that is there already only gets another name
    const isThere = typed !== null && /^[\w-]*[\s\w-]*(?:\/?>|=)/.test(text.slice(caret, caret + 200));
    const place = { from, to: typed ? wordAt(text, caret) : isThere ? wordAt(text, caret) : caret };
    const all = parent.tag === 'template' ? this.inTemplate() : this.blocks(open.map(({ tag }) => tag), parent.count);
    const fitting = all.filter(({ tag }) => begins(tag, typed ?? ''));
    const items = fitting.map(({ tag, whole, caret: goesOn, label, about }): CompletionItem =>
      (isThere ? { insert: `<${tag}`, label, about, now: '' } : { insert: whole, label, about, now: '', ...(goesOn === undefined ? {} : { caret: goesOn }) }));
    return listed(place, t('template.list.blocks'), items);
  }

  private inTemplate(): Tag[] {
    const { heads, t } = this;
    const faces = heads.filter(({ tag }) => tag === 'face');
    const taken = faces.flatMap(({ props }) => wordsOf(props.get('size')));
    const free = faces.length < TEMPLATE_LIMITS.faces ? FACE_SIZES.filter((size) => !taken.includes(size)) : [];
    return [
      ...free.map((size): Tag => ({ ...around('face', ` size="${size}"`), about: t('template.addFace', { sizes: t(`template.size.${size}`) }) })),
      { tag: 'slot', label: '<slot>', whole: '<slot name="" label=""/>', caret: '<slot name="'.length, about: t('template.slot.add') },
      ...(heads.some(({ tag }) => tag === 'css') ? [] : [{ ...around('css'), about: t('template.tab.css') }]),
    ];
  }

  private blocks(open: readonly string[], count: number): Tag[] {
    const { t, heads } = this;
    const parent = open.at(-1)!;
    if (!(isBlock(parent) || parent === 'face') || (insideOf(parent) === 'one' && count > 0)) return [];
    const kinds = wordsOf(heads.find(({ tag }) => tag === 'template')?.props.get('for')).filter((word): word is ForKind => word === 'any' || (TEMPLATE_KINDS as readonly string[]).includes(word));
    const round = open.some((tag) => insideOf(tag) === 'one');
    return blocksFor(kinds, parent).filter((kind) => !(round && isControl(kind))).map((kind): Tag => ({ ...asBlock(kind), about: t(`template.block.${kind}`) }));
  }

  /** The properties that this tag does not have yet. */
  private props(tag: string, begin: number, { from, apart }: Extract<InHead, { is: 'prop' }>): Completion | null {
    const { text, caret, pieces, t } = this;
    const rules = propsOf(tag);
    if (!rules) return null;
    const typed = text.slice(from, caret);
    const to = typed === '' ? caret : wordAt(text, caret);
    const end = pieces.find((piece) => piece.from > begin && piece.kind === 'tag')?.from ?? text.length;
    const there = pieces.filter((piece) => piece.kind === 'prop' && piece.from > begin && piece.from < end && !(piece.from === from && typed !== '')).map((piece) => text.slice(piece.from, piece.to));
    const isThere = typed !== '' && /^\s*=/.test(text.slice(to, to + 100));
    const [before, behind] = [apart ? '' : ' ', !isThere && /\w/.test(text[to] ?? '') ? ' ' : ''];
    const items = Object.entries(rules).filter(([name]) => begins(name, typed) && !there.includes(name)).map(([name, rule]): CompletionItem => {
      const said = isThere || rule.is === 'yes' ? '' : '=""';
      const insert = before + name + said + behind;
      return { insert, label: name, about: t(aboutProp(tag, name)), now: '', ...(said || behind ? { caret: before.length + name.length + (said ? said.length - 1 : 0) } : {}) };
    });
    return listed({ from, to }, t('template.list.props'), items);
  }

  /** What a property can say. */
  private said(said: Said, begin: number): Completion | null {
    const { t, facts, facts: { files } } = this;
    const { tag, prop, at } = said;
    const rules = propsOf(tag);
    const rule = rules && Object.hasOwn(rules, prop) ? rules[prop]! : null;
    const typed = this.text.slice(at.from, this.caret);
    const whole = (words: readonly { word: string; about: string; now?: string }[], heading: MessageKey = 'template.list.options'): Completion | null =>
      listed({ from: at.from, to: said.end }, t(heading), words.map(({ word, about, now = '' }) => ({ insert: word + endOf(said), label: word, about, now })));
    switch (rule?.is) {
      case 'option': return whole(like(rule.options, typed, String).map((word) => ({ word, about: aboutOption(prop, word, t) })));
      case 'yes': return whole(like(YES_NO, typed, String).map((word) => ({ word, about: t(word === 'true' ? 'template.option.yes' : 'template.option.no') })));
      case 'sizes': case 'kinds': return this.oneMore(said, begin, rule);
      case 'icon': {
        const found = searchIcons(typed, t.language).flatMap(({ icons }) => icons);
        return whole([...found.filter(({ name }) => begins(name, typed)), ...found.filter(({ name }) => !begins(name, typed))].map((icon) => ({ word: icon.name, about: icon[t.language] })));
      }
      case 'file': {
        const names = files?.[tag === 'icon' ? 'icon' : 'photo'] ?? [];
        return whole(names.filter((name) => begins(`asset:${name}`, typed) || begins(name, typed)).map((name) => ({ word: `asset:${name}`, about: '' })));
      }
      case 'condition': return this.condition(said);
      case 'value': return isBlock(tag) ? whole(like(valueWords(tag, facts, this.asked()), typed, ({ word }) => word), 'valueText.choices') : null;
      default: return null;
    }
  }

  /** Another word where there can be more of them. */
  private oneMore(said: Said, begin: number, rule: PropRule): Completion | null {
    const { text, caret, heads, t } = this;
    const { from, to } = said.at;
    const typed = /\S*$/.exec(text.slice(from, caret))![0];
    const rest = /^\S*/.exec(text.slice(caret, to))![0];
    const own = wordsOf(`${text.slice(from, caret - typed.length)} ${text.slice(caret + rest.length, to)}`);
    const others = rule.is === 'sizes' ? heads.flatMap((head) => (head.tag === 'face' && head.from !== begin ? wordsOf(head.props.get('size')) : [])) : [];
    const all = rule.is === 'sizes' ? FACE_SIZES.map((word) => ({ word: word as string, about: t(`template.size.${word}`) }))
      : [...TEMPLATE_KINDS.map((word) => ({ word: word as string, about: t(`css.kind.${word}`) })), { word: 'any', about: t('templateKinds.any') }];
    const end = said.closed ? '' : endOf(said);
    return listed({ from: caret - typed.length, to: caret + rest.length }, t('template.list.options'),
      like(all.filter(({ word }) => !own.includes(word) && !others.includes(word)), typed, ({ word }) => word)
        .map(({ word, about }) => ({ insert: word + end, label: word, about, now: '', ...(end ? { caret: word.length } : {}) })));
  }

  private asked(): AskedFor[] {
    return this.heads.flatMap(({ tag, props }) => (tag === 'slot' && props.get('name') ? { name: props.get('name')!, label: props.get('label') ?? '' } : []));
  }

  /** What the language of values has for a condition, which stands here without the braces it has in a text. */
  private condition(said: Said): Completion | null {
    const { text, caret, facts: { scope }, t } = this;
    const { at, quote } = said;
    const value = text.slice(at.from, at.to);
    const found = completeCondition(value, caret - at.from, scope, t);
    if (!found) return null;
    const { from, to, items } = found;
    const [begin, end] = [value.slice(0, from), value.slice(to)];
    // a word in quotation marks would end the property, so all of it gets other ones
    if (quote === "'" || !items.some(({ insert }) => insert.includes('"'))) {
      const close = said.closed || end !== '' ? '' : endOf(said);
      return listed({ from: at.from + from, to: at.from + to }, found.heading, items.map((item) => (item.action || close === '' ? item : { ...item, insert: item.insert + close, caret: item.caret ?? item.insert.length })));
    }
    return listed({ from: said.open, to: said.end }, found.heading, items.map((item) => {
      const all = begin + item.insert + end;
      const other = !all.includes('"') ? '"' : all.includes("'") ? null : "'";
      const written = (piece: string): string => (other === null ? piece.replace(/"/g, '&quot;') : piece);
      const mark = other ?? '"';
      return { ...item, insert: mark + written(all) + mark, caret: 1 + written(begin + item.insert.slice(0, item.caret ?? item.insert.length)).length };
    }));
  }
}

/** What ends a property behind the last thing it says. */
const endOf = ({ quote }: Said): string => (quote === "'" || quote === '"' ? quote : '”');

/** A tag to fill in, whole, with the caret where one goes on in it. */
interface Tag { tag: string; label: string; whole: string; caret?: number; about: string }
const around = (tag: string, props = ''): Omit<Tag, 'about'> => ({ tag, label: `<${tag}${props}>`, whole: `<${tag}${props}></${tag}>`, caret: tag.length + props.length + 2 });
function asBlock(kind: BlockKind): Omit<Tag, 'about'> {
  const inside = insideOf(kind);
  if (inside === 'blocks' || inside === 'text') return around(kind);
  // a photo says nothing without its file
  return { tag: kind, label: `<${kind}>`, ...(kind === 'image' ? { whole: '<image src=""/>', caret: '<image src="'.length } : { whole: `<${kind}/>` }) };
}

/**
 * What can be filled in where the caret stands in the text of a template, or null when that is nothing. Without the begin
 * of something there is nothing by itself; with `force`, for who asks, there is. With a `caret` inside what is filled in,
 * or a space before it, there is more to come. It never fails, whatever the text is.
 */
export const completeTemplate = (text: string, caret: number, facts: TemplateFacts, force = false): Completion | null => new Finder(text, caret, facts).find(force);
