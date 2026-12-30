import type { Place } from '../value-text/parse';
import { insideOf } from './block-rules';
import { problemAt, type ProblemCode, type TemplateProblem } from './problems';
import { TEMPLATE_LIMITS } from './types';

/** `bare`: it stands there without a value. `at` is all of it, `valueAt` what is between its quotation marks. */
export interface MarkupProp { name: string; value: string; bare?: true; at: Place; valueAt: Place }
/** `head`: its begin, with its properties. */
export interface TagNode { type: 'tag'; tag: string; props: readonly MarkupProp[]; children: readonly MarkupNode[]; at: Place; head: Place }
export interface TextNode { type: 'text'; text: string; at: Place }
export interface CommentNode { type: 'comment'; text: string; at: Place }
export type MarkupNode = TagNode | TextNode | CommentNode;
/**
 * A text of tags as it was read, with the comments before and after its template; with a problem it is what could be read
 * of it. `root` is null when there is no template in it.
 */
export interface Markup { text: string; before: readonly CommentNode[]; root: TagNode | null; after: readonly CommentNode[]; problems: readonly TemplateProblem[] }

/** So many mistakes are told at a time, and no tag is read that stands deeper: nobody means that. */
const MOST_PROBLEMS = 20;
const MOST_OPEN = 40;
const LONGEST_WORD = 40;
const LONGEST_LINE = 120;

const SIGNS: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const SIGN = /&(lt|gt|amp|quot|apos);/g;
/** Two braces that show one, and a value or a choice with all that is in it, which the text with values reads itself. */
const VALUE = String.raw`\{\{|\{[^{}<]*(?:<(?!/)[^{}<]*)*\}`;
/** The same, or the name of a sign outside of them. */
const SIGN_IN_TEXT = new RegExp(`${VALUE}|${SIGN.source}`, 'g');
const TO_ESCAPE = new RegExp(`${VALUE}|[<&]`, 'g');
const TAG_IN_TEXT = new RegExp(`${VALUE}|<`, 'g');

const asSaid = (whole: string, sign: string | undefined): string => (sign === undefined ? whole : SIGNS[sign]!);
const readText = (raw: string): string => raw.replace(SIGN_IN_TEXT, asSaid);
const readValue = (raw: string): string => raw.replace(SIGN, asSaid);
const writeText = (text: string): string => text.replace(TO_ESCAPE, (found) => (found === '<' ? '&lt;' : found === '&' ? '&amp;' : found));

/** Where every character of a text or of a value stands in the text it was read from. */
export function offsetsOf(source: string, piece: TextNode | MarkupProp): number[] {
  const [{ from, to }, signs] = 'valueAt' in piece ? [piece.valueAt, SIGN] : [piece.at, SIGN_IN_TEXT];
  const raw = source.slice(from, to);
  const offsets: number[] = [];
  let next = 0;
  const upTo = (end: number): void => { for (; next < end; next += 1) offsets.push(from + next); };
  for (const found of raw.matchAll(signs)) {
    if (found[1] === undefined) continue;
    // a sign that is written by its name stands where that begins
    upTo(found.index + 1);
    next = found.index + found[0].length;
  }
  upTo(raw.length);
  return offsets;
}

/** A piece of the text to put in a sentence: on one line and never long. */
function wordOf(text: string): string {
  const signs = [...text.trim().slice(0, 4 * LONGEST_WORD).replace(/\s+/g, ' ')];
  return signs.length > LONGEST_WORD ? `${signs.slice(0, LONGEST_WORD - 1).join('')}…` : signs.join('');
}

/** What closes a value; a tablet makes both curly while somebody types. */
const CLOSES: Readonly<Record<string, RegExp>> = { '"': /"/g, "'": /'/g, '“': /["“”„]/g, '”': /["“”„]/g, '„': /["“”„]/g };
/** Behind a value; a letter or another quotation mark there is of the next one, so this one misses its end. */
const NOT_BEHIND = /[\p{L}\p{N}_"“”„']/u;

type Draft = { -readonly [K in keyof TagNode]: K extends 'children' ? MarkupNode[] : K extends 'props' ? MarkupProp[] : TagNode[K] };

/** Reads one text of tags, from its begin to its end and with a list of what is open, however deep that is. */
class Reader {
  private readonly text: string;
  private readonly problems: TemplateProblem[] = [];
  private readonly before: CommentNode[] = [];
  private readonly after: CommentNode[] = [];
  private readonly open: Draft[] = [];
  /** Where what was looked for stands, so that it is looked for once. */
  private readonly found = new Map<string, number>();
  private root: Draft | null = null;
  private at = 0;
  private stopped = false;

  constructor(text: string) {
    this.text = text;
  }

  read(): Markup {
    const { text } = this;
    /** Where the text that is not put away yet begins. */
    let since = 0;
    const put = (to: number): void => { if (to > since) this.putText(since, to); };
    while (!this.stopped) {
      const next = this.nextTag();
      if (next === null) { put(text.length); break; }
      this.at = next;
      const [begin] = this.match(/<(?:!--|\/?[A-Za-z])/y) ?? [];
      if (begin === undefined) {
        this.straySign();
        continue;
      }
      put(next);
      if (this.stopped) break;
      if (begin === '<!--') this.comment();
      else if (begin.startsWith('</')) this.close();
      else this.begin();
      since = this.at;
    }
    if (!this.stopped) {
      while (this.open.length > 0) this.unclosed(this.open.pop()!);
      if (!this.root && this.problems.length === 0) this.wrong('noTemplate', { from: 0, to: 0 });
    }
    this.problems.sort((a, b) => a.at.from - b.at.from);
    return { text, before: this.before, root: this.root, after: this.after, problems: this.problems };
  }

  private wrong(code: ProblemCode, at: Place, more: Partial<Pick<TemplateProblem, 'with' | 'fix'>> = {}): void {
    if (this.problems.length < MOST_PROBLEMS) this.problems.push(problemAt(this.text, code, at, more));
  }

  /** What stands right here, when it is what is asked for; `at` then stays. */
  private match(what: RegExp): RegExpExecArray | null {
    what.lastIndex = this.at;
    return what.exec(this.text);
  }

  private take(what: RegExp): RegExpExecArray | null {
    const found = this.match(what);
    if (found) this.at += found[0].length;
    return found;
  }

  /** Where a tag begins or ends first from a place on: `<text` or `</text`; the end of the text when it does not. */
  private firstOf(begin: string, from: number): number {
    const before = this.found.get(begin);
    if (before !== undefined && before >= from) return before;
    const what = new RegExp(`${begin}(?![\\w-])`, 'g');
    what.lastIndex = from;
    const at = what.exec(this.text)?.index ?? this.text.length;
    this.found.set(begin, at);
    return at;
  }

  /** The next sign that could begin a tag; in a text the ones in its values are none. */
  private nextTag(): number | null {
    const top = this.open.at(-1);
    if (!top || insideOf(top.tag) !== 'text') {
      const next = this.text.indexOf('<', this.at);
      return next === -1 ? null : next;
    }
    return this.nextInText(this.at);
  }

  private nextInText(from: number): number | null {
    TAG_IN_TEXT.lastIndex = from;
    for (let found = TAG_IN_TEXT.exec(this.text); found; found = TAG_IN_TEXT.exec(this.text)) if (found[0] === '<') return found.index;
    return null;
  }

  /** A sign that begins no tag is a sign of the text. */
  private straySign(): void {
    const from = this.at;
    const inText = this.open.length > 0 && insideOf(this.open.at(-1)!.tag) === 'text';
    const [word] = this.match(/<[^\s<]*/y)!;
    this.wrong('badSign', { from, to: from + word.length }, { with: { word: wordOf(word) }, ...(inText ? { fix: { at: { from, to: from + 1 }, text: '&lt;', how: 'fix' } } : {}) });
    this.at += 1;
  }

  private putText(from: number, to: number): void {
    const raw = this.text.slice(from, to);
    const top = this.open.at(-1);
    if (top && insideOf(top.tag) === 'text') { top.children.push({ type: 'text', text: readText(raw), at: { from, to } }); return; }
    const said = raw.trim();
    if (said === '') return;
    const start = from + raw.length - raw.trimStart().length;
    const at = { from: start, to: start + said.length };
    if (top) top.children.push({ type: 'text', text: readText(said), at });
    else this.outside(at);
  }

  /** Something that stands around the template: before it there is none yet, and after it nothing can come. */
  private outside(at: Place): void {
    if (this.root) this.wrong('badSign', at, { with: { word: wordOf(this.text.slice(at.from, at.to)) } });
    else this.wrong('noTemplate', at);
    this.stopped = true;
  }

  private comment(): void {
    const from = this.at;
    const end = this.text.indexOf('-->', from + 4);
    if (end === -1) {
      this.wrong('notClosed', { from, to: from + 4 }, { with: { tag: '<!--', short: '<!-- … -->', end: '-->' } });
      this.stopped = true;
      return;
    }
    this.at = end + 3;
    const comment: CommentNode = { type: 'comment', text: this.text.slice(from + 4, end), at: { from, to: this.at } };
    (this.open.at(-1)?.children ?? (this.root ? this.after : this.before)).push(comment);
  }

  private close(): void {
    const from = this.at;
    const [, tag] = this.take(/<\/([\w-]+)/y)!;
    const named = this.at;
    const whole = this.take(/\s*>/y) !== null;
    const place = { from, to: this.at };
    const depth = this.open.map((node) => node.tag).lastIndexOf(tag!);
    if (depth === -1) {
      if (this.open.length > 0 || this.root) this.wrong('closedOnly', place, { with: { end: `</${tag!}>` } });
      else this.outside(place);
      return;
    }
    if (!whole) this.wrong('badSign', place, { with: { word: `</${tag!}` }, fix: { at: { from: named, to: named }, text: '>', how: 'fix' } });
    while (this.open.length > depth + 1) this.unclosed(this.open.pop()!);
    this.open.pop()!.at.to = this.at;
  }

  private begin(): void {
    const { node, closed } = this.head();
    const { tag } = node;
    const top = this.open.at(-1);
    if (!top && (this.root || tag !== 'template')) { this.outside(node.head); return; }
    if (this.open.length >= MOST_OPEN) {
      this.wrong('tooDeep', node.head, { with: { max: TEMPLATE_LIMITS.depth } });
      this.stopped = true;
      return;
    }
    if (top) top.children.push(node);
    else this.root = node;
    if (closed) return;
    const inside = insideOf(tag);
    if (inside === 'css') this.css(node);
    else if ((inside === 'nothing' || inside === 'text') && !this.ends(tag, inside === 'text')) {
      if (inside === 'text') this.looseText(node);
      this.unclosed(node);
    } else this.open.push(node);
  }

  /** Whether a tag without blocks in it has an end: one that comes before the next of its kind begins. */
  private ends(tag: string, inText: boolean): boolean {
    const end = this.firstOf(`</${tag}`, this.at);
    return end < this.text.length && (end < this.firstOf(`<${tag}`, this.at) || (inText && this.nextInText(this.at) === end));
  }

  private css(node: Draft): void {
    const from = this.at;
    const end = this.firstOf('</css', from);
    if (this.text.slice(from, end).trim() !== '') node.children.push({ type: 'text', text: this.text.slice(from, end), at: { from, to: end } });
    this.at = end;
    if (end < this.text.length) { this.open.push(node); return; }
    this.wrong('notClosed', node.head, { with: { tag: '<css>', short: '<css/>', end: '</css>' } });
    this.stopped = true;
  }

  /** What is said by a text that does not end: up to the next block. */
  private looseText(node: Draft): void {
    const raw = this.text.slice(this.at, this.nextInText(this.at) ?? this.text.length).trimEnd();
    const at = { from: this.at, to: this.at + raw.length };
    if (raw !== '') node.children.push({ type: 'text', text: readText(raw), at });
    this.at = at.to;
  }

  /** A tag that has no end; there is one way to write it right when nothing is in it, or when that can only end in one place. */
  private unclosed(node: Draft): void {
    const { tag, head } = node;
    const last = node.children.at(-1);
    node.at.to = Math.max(node.at.to, last?.at.to ?? 0);
    // that its begin breaks off was said already
    if (this.text[head.to - 1] !== '>') return;
    const inside = insideOf(tag);
    const end = `</${tag}>`;
    const insert = (at: number, text: string): TemplateProblem['fix'] => ({ at: { from: at, to: at }, text, how: 'fix' });
    const fix = !last || inside === 'nothing' ? insert(head.to - 1, '/') : inside === 'text' ? insert(last.at.to, end) : node === this.root ? insert(this.text.length, end) : undefined;
    this.wrong('notClosed', head, { with: { tag: `<${tag}>`, short: node.props.length > 0 ? `<${tag} … />` : `<${tag}/>`, end }, ...(fix ? { fix } : {}) });
  }

  /** The begin of a tag with its properties, and whether it ends there too. */
  private head(): { node: Draft; closed: boolean } {
    const from = this.at;
    const [, tag] = this.take(/<([\w-]+)/y)!;
    const props: MarkupProp[] = [];
    const names = new Set<string>();
    const done = (closed: boolean, to = this.at) => ({ node: { type: 'tag', tag: tag!, props, children: [], at: { from, to }, head: { from, to } } satisfies Draft, closed });
    for (;;) {
      this.take(/\s+/y);
      const [end] = this.take(/\/?\s*>/y) ?? [];
      if (end !== undefined) return done(end.startsWith('/'));
      if (this.at >= this.text.length || this.text[this.at] === '<') {
        const to = from + this.text.slice(from, this.at).trimEnd().length;
        const inside = insideOf(tag!);
        // in a text the words behind the name can be the text itself
        const text = inside === 'text' || inside === null ? null : inside === 'nothing' ? '/>' : '>';
        this.wrong('badSign', { from, to }, { with: { word: wordOf(this.text.slice(from, to)) }, ...(text ? { fix: { at: { from: to, to }, text, how: 'fix' } } : {}) });
        return done(inside === 'nothing', to);
      }
      const prop = this.prop();
      if (!prop) {
        const [word] = this.take(/\/|[^\s<>/]+/y)!;
        this.wrong('badSign', { from: this.at - word.length, to: this.at }, { with: { word: wordOf(word) } });
        continue;
      }
      if (names.has(prop.name)) this.wrong('twice', prop.at, { with: { prop: prop.name } });
      names.add(prop.name);
      props.push(prop);
    }
  }

  private prop(): MarkupProp | null {
    const from = this.at;
    const [, name] = this.take(/([A-Za-z][\w-]*)/y) ?? [];
    if (name === undefined) return null;
    if (!this.take(/\s*=\s*/y)) return { name, value: '', bare: true, at: { from, to: this.at }, valueAt: { from: this.at, to: this.at } };
    const quote = CLOSES[this.text[this.at] ?? ''];
    if (quote) {
      quote.lastIndex = this.at + 1;
      const end = quote.exec(this.text)?.index;
      if (end !== undefined && !NOT_BEHIND.test(this.text[end + 1] ?? '')) {
        const valueAt = { from: this.at + 1, to: end };
        this.at = end + 1;
        return { name, value: readValue(this.text.slice(valueAt.from, end)), at: { from, to: this.at }, valueAt };
      }
      this.at += 1;
    }
    const start = this.at;
    this.take(/(?:[^\s<>/"'“”„]|\/(?!\s*>))+/y);
    const valueAt = { from: start, to: this.at };
    this.wrong('quote', { from, to: this.at }, { with: { prop: name } });
    return { name, value: readValue(this.text.slice(start, this.at)), at: { from, to: this.at }, valueAt };
  }
}

/** Reads a text of tags. Never throws: with a mistake there is what could be read, and what is wrong with the rest. */
export const readMarkup = (text: string): Markup => new Reader(text).read();

/** The properties everybody looks for first, in this order; the rest comes behind them, by name. */
const ORDER: readonly string[] = ['name', 'for', 'of', 'size', 'gap', 'justify', 'align', 'colour', 'when', 'part'];
const rank = (name: string): number => { const at = ORDER.indexOf(name); return at === -1 ? ORDER.length : at; };
const inOrder = (a: MarkupProp, b: MarkupProp): number => rank(a.name) - rank(b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

function writeProp({ name, value, bare }: MarkupProp): string {
  if (bare) return name;
  const said = value.replace(/&/g, '&amp;');
  return said.includes('"') && !said.includes("'") ? `${name}='${said}'` : `${name}="${said.replace(/"/g, '&quot;')}"`;
}

const headOf = ({ tag, props }: TagNode): string => ['<' + tag, ...[...props].sort(inOrder).map(writeProp)].join(' ');

/** A piece on one line, or null as soon as it gets longer than `most`. */
function onLine(node: MarkupNode, most: number, raw = false): string | null {
  if (node.type === 'comment') return `<!--${node.text}-->`;
  if (node.type === 'text') return raw ? node.text : writeText(node.text);
  let line = headOf(node);
  if (node.children.length === 0) return `${line}/>`;
  line += '>';
  for (const child of node.children) {
    const piece = line.length > most ? null : onLine(child, most - line.length, insideOf(node.tag) === 'css');
    if (piece === null) return null;
    line += piece;
  }
  line += `</${node.tag}>`;
  return line.length > most ? null : line;
}

/** What reads best on one line, as long as it fits: what stands side by side, and what has one block in its middle. */
const ON_ONE_LINE: readonly string[] = ['row', 'dial', 'ring'];

function linesOf(node: MarkupNode, indent: string): string[] {
  if (node.type !== 'tag') return [indent + onLine(node, Infinity)!];
  const inside = insideOf(node.tag);
  if (node.children.length === 0 || inside === 'text' || inside === 'css') return [indent + onLine(node, Infinity)!];
  const line = ON_ONE_LINE.includes(node.tag) ? onLine(node, LONGEST_LINE) : null;
  if (line !== null && !line.includes('\n') && !line.includes('<!--')) return [indent + line];
  return [`${indent}${headOf(node)}>`, ...node.children.flatMap((child) => linesOf(child, `${indent}  `)), `${indent}</${node.tag}>`];
}

function withoutComments(node: MarkupNode): MarkupNode {
  return node.type === 'tag' ? { ...node, children: node.children.filter(({ type }) => type !== 'comment').map(withoutComments) } : node;
}

/**
 * Tags as a text in the one way they are kept. A text that cannot be read stays as it was typed; `comments: false` takes the
 * comments out of that too.
 */
export function writeMarkup(from: Markup | MarkupNode, { comments = true }: { comments?: boolean } = {}): string {
  const written = (node: MarkupNode): string => linesOf(comments ? node : withoutComments(node), '').join('\n');
  if ('type' in from) return written(from);
  if (from.problems.length > 0) return comments ? from.text : from.text.replace(/<!--[^]*?(?:-->|$)/g, '');
  return [...(comments ? from.before : []), ...(from.root ? [from.root] : []), ...(comments ? from.after : [])].map(written).join('\n');
}
