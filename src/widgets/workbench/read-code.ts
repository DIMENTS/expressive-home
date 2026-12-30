import { tokenize, type TokenType } from '../../theme/css/tokens';

// The code of a widget in pieces that each have a colour, and the places where a bracket, a text or a comment goes wrong.
// It only reads: nothing of the code is ever run, and whether it works is for a browser to say.

export type CodeKind = 'html' | 'css' | 'js' | 'json';
export type Ink = 'plain' | 'word' | 'text' | 'number' | 'comment' | 'name' | 'mark';
export interface InkRun { text: string; ink: Ink }
/** `open`: a bracket that is never closed; `close`: one too many; `text` and `comment`: they never end. Lines and columns count from 1. */
export interface CodeFault { line: number; column: number; what: 'open' | 'close' | 'text' | 'comment'; mark: string }

interface Found { at: number; what: CodeFault['what']; mark: string }

/** What a backslash takes along in a text, and what ends a line there. */
interface TextRules { escape: RegExp; breaks: string }

/** Gives the code its colours from the start to the end, so that the pieces together are always the code itself. */
class Pen {
  at = 0;
  readonly pieces: { end: number; ink: Ink }[] = [];
  constructor(readonly code: string) {}

  to(end: number, ink: Ink): void {
    const stop = Math.min(end, this.code.length);
    if (stop <= this.at) return;
    const last = this.pieces.at(-1);
    if (last?.ink === ink) last.end = stop;
    else this.pieces.push({ end: stop, ink });
    this.at = stop;
  }

  /** What a pattern finds right here; it has to be a sticky one. */
  here(pattern: RegExp): string {
    pattern.lastIndex = this.at;
    return pattern.exec(this.code)?.[0] ?? '';
  }

  /** The place past a text that begins here, at most up to the end of its line, and whether it ends at all. */
  pastText({ escape, breaks }: TextRules): { end: number; whole: boolean } {
    const { code } = this;
    const quote = code[this.at];
    for (let i = this.at + 1; i < code.length;) {
      const c = code[i]!;
      if (c === quote) return { end: i + 1, whole: true };
      if (breaks.includes(c)) return { end: i, whole: false };
      if (c === '\\') {
        escape.lastIndex = i;
        i += escape.exec(code)?.[0].length ?? 1;
      } else i += 1;
    }
    return { end: code.length, whole: false };
  }

  /** The place past the next of some words, or the end of the code when it is not there any more. */
  past(word: string, from: number): { end: number; whole: boolean } {
    const found = this.code.indexOf(word, from);
    return found < 0 ? { end: this.code.length, whole: false } : { end: found + word.length, whole: true };
  }
}

/** A bracket that is open, with what the one that closes it has to know. */
interface Open {
  mark: string;
  at: number;
  /** Of a piece of code in a template: where that template begins. */
  template?: number;
  /** It is the condition of an if or a loop: what comes after it is no part of a sum. */
  condition?: boolean;
  /** It holds an object, so what comes after it goes on with a value. */
  object?: boolean;
  /** A brace straight after a value, which a condition or a call never has. */
  afterValue?: boolean;
}

const holdsCode = (one: Open): boolean => one.mark === '{' || one.mark === '${';

/**
 * Counts the brackets. One mistake makes everything after it look wrong, so only the first is told, and none once a text or a
 * comment without an end has swallowed a part of the code.
 */
function countBrackets(faults: Found[]) {
  const open: Open[] = [];
  const tell = (what: 'open' | 'close', one: { at: number; mark: string }): void => {
    if (faults.length === 0) faults.push({ what, at: one.at, mark: one.mark });
  };
  return {
    open: (one: Open): void => { open.push(one); },
    /** The innermost that is open now. */
    last: (): Open | undefined => open.at(-1),
    tell,
    /** The bracket this one closes. */
    close(mark: string, at: number): Open | undefined {
      if (mark === '}') {
        // a brace also ends what was left open within it
        let inner: Open | undefined;
        for (let one = open.pop(); one; one = open.pop()) {
          if (holdsCode(one)) {
            if (inner) tell('open', inner);
            return one;
          }
          inner ??= one;
        }
        tell('close', { mark, at });
        return undefined;
      }
      const partner = mark === ')' ? '(' : '[';
      const last = open.at(-1);
      if (last?.mark === partner) return open.pop();
      if (faults.length === 0) {
        let other = open.length - 1;
        while (other >= 0 && !holdsCode(open[other]!) && open[other]!.mark !== partner) other -= 1;
        if (last && open[other]?.mark === partner) tell('open', last);
        else tell('close', { mark, at });
      }
      return undefined;
    },
    /** What is still open at the end: the innermost, unless a condition or a call further out never got its bracket. */
    end(): void {
      const missed = open.findIndex((one, at) => one.afterValue === true && open[at - 1] !== undefined && !holdsCode(open[at - 1]!));
      const one = missed > 0 ? open[missed - 1] : open.at(-1);
      if (one) tell('open', one);
    },
  };
}

// ----- JavaScript, and JSON with the same colours -----

const WORDS = new Set(('async await break case catch class const continue debugger default delete do else export extends false finally for function if import in '
  + 'instanceof let new null of return static super switch this throw true try typeof var void while with yield').split(' '));
/** The words that are a value themselves. */
const VALUES = new Set(['false', 'null', 'super', 'this', 'true']);
const CONDITIONS = new Set(['for', 'if', 'while', 'with']);
/** After these a brace begins a piece of code; elsewhere, an object. */
const BEFORE_CODE = new Set(['', ';', '{', '}', ')', '=>', 'do', 'else', 'finally', 'try']);

const SCRIPT_TEXT: TextRules = { escape: /\\(?:\r\n|[^])/y, breaks: '\n\r' };
const SPACE = /\s+/y;
const NAME = /(?:[\w$]|[^\x00-\x7f\s])+/y;
const NUMBER = /(?:0[xob][\da-f_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:e[+-]?\d[\d_]*)?)n?/iy;
const SIGN = /\.{3}|\?\.(?!\d)|\+\+|--|=>|[^]/y;
const FLAGS = /[a-z]*/iy;

function readScript(pen: Pen, faults: Found[]): void {
  const { code } = pen;
  const brackets = countBrackets(faults);
  /** The last piece that counts, and whether it ended a value: only then a / divides. */
  let before = '';
  let value = false;
  const is = (what: string, ended: boolean): void => { before = what; value = ended; };
  /** How much may still be read in vain while looking for the end of a pattern, so that no code can make this slow. */
  let patience = code.length * 4 + 1000;

  /** A template from here on, up to its end or a piece of code in it. */
  const template = (from: number, start: number): void => {
    for (let i = from; i < code.length; i += 1) {
      const c = code[i];
      if (c === '\\') i += 1;
      else if (c === '`') { pen.to(i + 1, 'text'); is('`', true); return; }
      else if (c === '$' && code[i + 1] === '{') {
        pen.to(i, 'text');
        pen.to(i + 2, 'mark');
        brackets.open({ mark: '${', at: i, template: start });
        is('(', false);
        return;
      }
    }
    const outer = brackets.last();
    // the end of a template right after a value, within a piece of code in it: that piece is what was never closed
    if (from === start + 1 && value && outer?.mark === '${') brackets.tell('open', outer);
    else faults.push({ at: start, what: 'text', mark: '`' });
    pen.to(code.length, 'text');
  };
  /** The place past a pattern that begins here; it never goes over a line. */
  const pastPattern = (): number | null => {
    let among = false;
    let i = pen.at + 1;
    for (; i < code.length && patience > 0; i += 1, patience -= 1) {
      const c = code[i];
      if (c === '\n' || c === '\r') return null;
      if (c === '\\') i += 1;
      else if (c === '[') among = true;
      else if (c === ']') among = false;
      else if (c === '/' && !among) {
        FLAGS.lastIndex = i + 1;
        return i + 1 + FLAGS.exec(code)![0].length;
      }
    }
    return null;
  };

  while (pen.at < code.length) {
    const at = pen.at;
    const c = code[at]!;
    const space = pen.here(SPACE);
    if (space) { pen.to(at + space.length, 'plain'); continue; }
    if (c === '/' && code[at + 1] === '/') {
      const end = /[\r\n\u2028\u2029]/g;
      end.lastIndex = at;
      pen.to(end.exec(code)?.index ?? code.length, 'comment');
      continue;
    }
    if (c === '/' && code[at + 1] === '*') {
      const { end, whole } = pen.past('*/', at + 2);
      if (!whole) faults.push({ at, what: 'comment', mark: '/*' });
      pen.to(end, 'comment');
      continue;
    }
    if (c === '"' || c === "'") {
      const { end, whole } = pen.pastText(SCRIPT_TEXT);
      // right after a value it can only be the end of the one before, that went over a line
      if (!whole && !(value && faults.at(-1)?.mark === c)) faults.push({ at, what: 'text', mark: c });
      pen.to(end, 'text');
      is(c, true);
      continue;
    }
    if (c === '`') { template(at + 1, at); continue; }
    if (c === '/' && !value) {
      const end = pastPattern();
      if (end !== null) { pen.to(end, 'text'); is('/', true); continue; }
    }
    const number = pen.here(NUMBER);
    if (number) { pen.to(at + number.length, 'number'); is('0', true); continue; }
    const name = pen.here(NAME);
    if (name) {
      const word = WORDS.has(name) && before !== '.' && before !== '?.';
      pen.to(at + name.length, word ? 'word' : name === 'Homey' ? 'name' : 'plain');
      if (word) is(name, VALUES.has(name));
      else is('a', true);
      continue;
    }
    const sign = pen.here(SIGN);
    pen.to(at + sign.length, 'mark');
    if (sign === '(' || sign === '[' || sign === '{') {
      brackets.open({ mark: sign, at, condition: CONDITIONS.has(before), object: !value && !BEFORE_CODE.has(before), afterValue: sign === '{' && value && before !== ')' });
      is(sign, false);
    } else if (sign === ')' || sign === ']' || sign === '}') {
      const one = brackets.close(sign, at);
      if (one?.template !== undefined) template(at + 1, one.template);
      else is(sign, sign === '}' ? one?.object === true : one?.condition !== true);
    } else if (sign !== '++' && sign !== '--') is(sign, false);
  }
  brackets.end();
}

// ----- CSS, as the rest of the dashboard reads it -----

const CSS_NAME = '(?:[-\\w\\0]|[^\\x00-\\x7f]|\\\\(?:[\\da-fA-F]{1,6}(?:\\r\\n|[ \\t\\n\\r\\f])?|[^\\n\\r\\f\\da-fA-F]))';
const CSS_NUMBER = '[+-]?\\d*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?';
const CSS_TEXT: TextRules = { escape: /\\(?:[\da-f]{1,6}(?:\r\n|[ \t\n\r\f])?|\r\n|[^])/iy, breaks: '\n\r\f' };
const CSS_SPACE = /[ \t\n\r\f]+/y;
/** How the pieces look in the code itself that do not end by a sign of their own. */
const SHAPES: Partial<Record<TokenType, RegExp>> = {
  space: CSS_SPACE, ident: new RegExp(`${CSS_NAME}+`, 'y'), at: new RegExp(`@${CSS_NAME}+`, 'y'), hash: new RegExp(`#${CSS_NAME}+`, 'y'),
  number: new RegExp(CSS_NUMBER, 'y'), percentage: new RegExp(`${CSS_NUMBER}%`, 'y'), dimension: new RegExp(`${CSS_NUMBER}${CSS_NAME}+`, 'y'),
};

function readStyle(pen: Pen, faults: Found[]): void {
  const { code } = pen;
  const brackets = countBrackets(faults);
  const tokens = tokenize(code);
  /** Whether a piece stands before a brace: a selector or the condition of a rule, and no property with its value. */
  const heads: boolean[] = new Array<boolean>(tokens.length);
  for (let i = tokens.length - 1, head = false; i >= 0; i -= 1) {
    const { type } = tokens[i]!;
    if (type === '{' || type === '}' || type === 'semicolon') head = type === '{';
    heads[i] = head;
  }
  const comments = (): void => {
    while (code.startsWith('/*', pen.at)) {
      const { end, whole } = pen.past('*/', pen.at + 2);
      if (!whole) faults.push({ at: pen.at, what: 'comment', mark: '/*' });
      pen.to(end, 'comment');
    }
  };
  /** Still before the colon of a property. */
  let property = true;
  /** There is a text without an end in the property that is read now: what looks like the next one is where it ends. */
  let broken = false;
  for (const [index, { type }] of tokens.entries()) {
    comments();
    const { at } = pen;
    const head = heads[index]!;
    if (type === 'string' || type === 'bad-string') {
      const { end, whole } = pen.pastText(CSS_TEXT);
      if (!whole && !broken) faults.push({ at, what: 'text', mark: code[at]! });
      broken ||= !whole;
      pen.to(end, 'text');
      // the break that ended it counts as a part of it
      if (type === 'bad-string') pen.to(end + (code.startsWith('\r\n', end) ? 2 : 1), 'plain');
      continue;
    }
    if (type === 'url' || type === 'bad-url') {
      let end = code.indexOf('(', at) + 1;
      while (end < code.length && code[end] !== ')') end += code[end] === '\\' ? 2 : 1;
      const whole = end < code.length && (type === 'url' || !/[{}\n\r\f]/.test(code.slice(at, end)));
      if (!whole) brackets.tell('open', { mark: '(', at: code.indexOf('(', at) });
      pen.to(end + 1, 'text');
      continue;
    }
    if (type === 'function') {
      pen.to(at + pen.here(SHAPES.ident!).length, head ? 'name' : 'plain');
      brackets.open({ mark: '(', at: pen.at });
      pen.to(pen.at + 1, 'mark');
      continue;
    }
    const shape = SHAPES[type];
    if (shape) {
      const ink: Ink = type === 'space' ? 'plain' : type === 'at' ? 'word' : type === 'ident' ? (head ? 'name' : property ? 'word' : 'plain') : type === 'hash' && head ? 'name' : 'number';
      pen.to(at + pen.here(shape).length, ink);
      continue;
    }
    pen.to(at + 1, 'mark');
    if (type === '(' || type === '[' || type === '{') brackets.open({ mark: type, at });
    if (type === ')' || type === ']' || type === '}') brackets.close(type, at);
    if (type === 'colon') property = false;
    if (type === '{' || type === '}' || type === 'semicolon') { property = true; broken = false; }
  }
  comments();
  brackets.end();
}

// ----- HTML, which a browser always makes something of: it has colours and no faults -----

const TAG = /<\/?[a-z][^\s/>]*/iy;
const NOTE = /<[!?]/y;
const ATTRIBUTE = /[^\s/>=]+/y;
const UNQUOTED = /[^\s>]+/y;
/** What stands in these is no HTML. */
const RAW = new Set(['script', 'style', 'textarea', 'title']);

function readPage(pen: Pen): void {
  const { code } = pen;
  while (pen.at < code.length) {
    if (code.startsWith('<!--', pen.at)) { pen.to(pen.past('-->', pen.at + 4).end, 'comment'); continue; }
    if (pen.here(NOTE)) { pen.to(pen.past('>', pen.at).end, 'comment'); continue; }
    const tag = pen.here(TAG);
    if (!tag) {
      const next = code.indexOf('<', pen.at + 1);
      pen.to(next < 0 ? code.length : next, 'plain');
      continue;
    }
    const slash = tag[1] === '/' ? 2 : 1;
    pen.to(pen.at + slash, 'mark');
    pen.to(pen.at + tag.length - slash, 'name');
    let given = false;
    while (pen.at < code.length && code[pen.at] !== '>') {
      const c = code[pen.at]!;
      const space = pen.here(SPACE);
      if (space) pen.to(pen.at + space.length, 'plain');
      else if (given && (c === '"' || c === "'")) { pen.to(pen.past(c, pen.at + 1).end, 'text'); given = false; }
      else if (given) { pen.to(pen.at + pen.here(UNQUOTED).length, 'text'); given = false; }
      else {
        const name = pen.here(ATTRIBUTE);
        given = c === '=';
        pen.to(pen.at + (name.length || 1), name ? 'word' : 'mark');
      }
    }
    pen.to(pen.at + 1, 'mark');
    const raw = tag.slice(1).toLowerCase();
    if (RAW.has(raw)) {
      const end = new RegExp(`</${raw}`, 'gi');
      end.lastIndex = pen.at;
      pen.to(end.exec(code)?.index ?? code.length, 'plain');
    }
  }
}

// ----- lines -----

/** The code of one of the parts of a widget: every line with its pieces, the break at its end included, and what goes wrong in it. */
export function readCode(code: string, kind: CodeKind): { lines: InkRun[][]; faults: CodeFault[] } {
  const pen = new Pen(code);
  const found: Found[] = [];
  if (kind === 'html') readPage(pen);
  else if (kind === 'css') readStyle(pen, found);
  else readScript(pen, found);
  pen.to(code.length, 'plain');

  const starts = [0];
  for (const { index, 0: { length } } of code.matchAll(/\r\n|\r|\n/g)) starts.push(index + length);
  const lines: InkRun[][] = [];
  const faults: CodeFault[] = [];
  found.sort((a, b) => a.at - b.at);
  let piece = 0;
  for (const [line, start] of starts.entries()) {
    const end = starts[line + 1] ?? code.length;
    const runs: InkRun[] = [];
    for (let at = start; at < end;) {
      const { end: until, ink } = pen.pieces[piece]!;
      runs.push({ text: code.slice(at, Math.min(until, end)), ink });
      at = Math.min(until, end);
      if (until <= end) piece += 1;
    }
    lines.push(runs);
    const last = line === starts.length - 1;
    for (; faults.length < found.length && (last || found[faults.length]!.at < end);) {
      const { at, what, mark } = found[faults.length]!;
      faults.push({ line: line + 1, column: at - start + 1, what, mark });
    }
  }
  return { lines, faults };
}
