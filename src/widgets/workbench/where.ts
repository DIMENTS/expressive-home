import { tokenize, type Token } from '../../theme/css/tokens';
import { readCode } from './read-code';

// Where a piece of a widget, pointed at on the screen, stands in its code. What the piece says of itself comes out of a frame
// that is not trusted: its names are only compared and cut short.

/**
 * A piece as the frame of the widget tells of it. `parents`: the nearest first. `at`: the place of the piece among the elements
 * of the page, from the body down: the how-many-th child of each, counted from 0. `rules`: the selectors of every rule for it.
 */
export interface PointedPiece {
  tag: string;
  id: string;
  classes: string[];
  parents: { tag: string; classes: string[] }[];
  rect: { x: number; y: number; width: number; height: number };
  at: number[];
  rules: string[];
}

/** `html`: null when the piece does not stand there, or when nobody can say for sure. Lines count from 1. */
export interface PieceAt { label: string; within: string | null; html: number | null; js: number[]; css: number[] }

const NAME = 30;
const LABEL = 80;

const short = (name: string, length: number): string => {
  const letters = [...name.slice(0, length * 4).replace(/[\s\p{Cc}]+/gu, ' ').trim()];
  return letters.length > length ? `${letters.slice(0, length - 1).join('')}…` : letters.join('');
};

// ----- HTML: the elements a browser makes of it, as far as that is sure -----

interface Tag { name: string; end: boolean; closed: boolean; line: number; id: string; classes: string[] }
interface Element { tag: string; id: string; classes: string[]; line: number; drawing: boolean; kids: Element[] }

/** Every tag of the HTML in its order, and 'text' where a text stands between them. */
function* tagsIn(html: string): Generator<Tag | 'text'> {
  let tag: Tag | null = null;
  let given = new Map<string, string>();
  let attribute = '';
  let sign = '';
  for (const [index, runs] of readCode(html, 'html').lines.entries()) {
    for (const { text, ink } of runs) {
      if (ink === 'name') {
        tag = { name: text.toLowerCase(), end: sign.endsWith('/'), closed: false, line: index + 1, id: '', classes: [] };
        given = new Map();
      } else if (ink === 'word') {
        // the first of two that are the same counts
        attribute = given.has(text.toLowerCase()) ? '' : text.toLowerCase();
        given.set(attribute, '');
      } else if (ink === 'text') given.set(attribute, (given.get(attribute) ?? '') + text);
      else if (ink === 'mark') {
        sign = text;
        const end = text.indexOf('>');
        if (tag && end >= 0) {
          const value = (name: string): string => (given.get(name) ?? '').replace(/^(["'])([^]*)\1$/, '$2').trim();
          yield { ...tag, closed: text[end - 1] === '/', id: value('id'), classes: value('class').split(/\s+/).filter(Boolean) };
          tag = null;
        }
      } else if (ink === 'plain' && !tag && /[^ \t\n\r\f]/.test(text)) yield 'text';
    }
  }
}

const words = (text: string): ReadonlySet<string> => new Set(text.split(' '));
const HEADINGS = words('h1 h2 h3 h4 h5 h6');
const EMPTY = words('area base basefont bgsound br col embed hr img input link meta param source track wbr');
/** What stands in these is text. */
const DEAF = words('iframe noembed noframes script style textarea title xmp');
/** Before anything else these go to the head of the page. */
const HEAD = words('base basefont bgsound link meta noframes script style template title');
/** These end a paragraph that is still open. */
const BLOCKS = words('address article aside blockquote center details dialog dir div dl dd dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr li listing main menu nav ol p pre search section summary ul');
const MARKUP = words('a b big code em font i nobr s small strike strong tt u');
const CELLS = words('td th');
const GROUPS = words('tbody tfoot thead');
const TABLE_PARTS = words('caption col colgroup tbody td tfoot th thead tr');
/** Straight in these only parts of a table can stand. */
const TABLE_ROOM = words('colgroup table tbody tfoot thead tr');
/** An end tag looks no further than these for what it ends. */
const WALLS = words('applet caption marquee object table td template th');
const NOT_IN_DRAWING = words('b big blockquote body br center code dd div dl dt em embed h1 h2 h3 h4 h5 h6 head hr i img li listing menu meta nobr ol p pre ruby s small span strong strike sub sup table tt u ul var');
const IN_CHOICE = words('hr optgroup option script template');
/** In a drawing these hold ordinary HTML again. */
const HTML_AGAIN = words('desc foreignobject title');
/** A browser puts what is deeper beside it. */
const DEEPEST = 500;

/**
 * The body as a browser would make it, or null when tags cross each other or stand where they cannot be: a browser moves those
 * about, and a guess would point at the wrong line.
 */
function bodyOf(html: string): Element | null {
  const body: Element = { tag: 'body', id: '', classes: [], line: 1, drawing: false, kids: [] };
  const stack = [body];
  let inHead = true;
  let sure = true;
  const top = (): Element => stack.at(-1)!;
  const add = ({ name, id, classes, line, closed }: Pick<Tag, 'name' | 'line'> & Partial<Tag>): void => {
    const parent = top();
    const drawing = name === 'svg' || name === 'math' || (parent.drawing && !HTML_AGAIN.has(parent.tag));
    const element: Element = { tag: name, id: id ?? '', classes: classes ?? [], line, drawing, kids: [] };
    if (!inHead) parent.kids.push(element);
    if (drawing ? !closed : !EMPTY.has(name)) stack.push(element);
    if (stack.length > DEEPEST) sure = false;
  };
  /** Ends everything from a place in the stack on. A browser goes on with bold and the like after it, so then nothing is sure. */
  const endFrom = (from: number): void => {
    if (from < 1) return;
    if (stack.slice(from + 1).some(({ tag }) => MARKUP.has(tag))) sure = false;
    stack.length = from;
  };
  /** The place of the innermost of some tags, unless something stands in between that it cannot be ended through. */
  const open = (which: (tag: string) => boolean, wall: (tag: string) => boolean): number => {
    for (let at = stack.length - 1; at > 0; at -= 1) {
      if (which(stack[at]!.tag)) return at;
      if (wall(stack[at]!.tag)) return -1;
    }
    return -1;
  };
  const is = (name: string) => (tag: string): boolean => tag === name;
  const isWall = (tag: string): boolean => WALLS.has(tag);
  const paragraph = (): number => open(is('p'), (tag) => isWall(tag) || tag === 'button');

  /** Makes room in a table for one of its parts, with the parts around it that were left out. */
  const partOf = (tag: Tag): void => {
    const { name, line } = tag;
    const room = CELLS.has(name) ? words('tr tbody tfoot thead table') : name === 'tr' ? words('tbody tfoot thead table') : name === 'col' ? words('colgroup table') : words('table');
    const at = open((one) => room.has(one), is('template'));
    if (at < 0) { sure = false; return; }
    endFrom(at + 1);
    if (name === 'col' && top().tag === 'table') add({ name: 'colgroup', line });
    if ((name === 'tr' || CELLS.has(name)) && top().tag === 'table') add({ name: 'tbody', line });
    if (CELLS.has(name) && GROUPS.has(top().tag)) add({ name: 'tr', line });
    add(tag);
  };

  const begin = (tag: Tag): void => {
    const { name } = tag;
    if (name === 'html' || name === 'head') return;
    // what it holds goes partly to the head and partly to the body
    if (inHead && name === 'noscript') { sure = false; return; }
    // what stands in a template of the head ends no head, whatever it is
    inHead &&= HEAD.has(name) || top().tag === 'template';
    if (name === 'body') return;
    const { tag: around, drawing } = top();
    if (drawing && !HTML_AGAIN.has(around)) {
      if (NOT_IN_DRAWING.has(name)) sure = false;
      add(tag);
      return;
    }
    const template = open(is('template'), () => false) > 0;
    if (TABLE_PARTS.has(name)) {
      if (template) add(tag);
      else partOf(tag);
      return;
    }
    const choice = open(is('select'), is('template')) > 0;
    // what cannot stand in a table goes before it, and what cannot be in one twice, or in a list to choose from, is left out
    if ((TABLE_ROOM.has(around) && !['script', 'style', 'template'].includes(name)) || (choice && !IN_CHOICE.has(name))
      || (['a', 'form', 'nobr'].includes(name) && open(is(name), () => false) > 0) || ['frame', 'frameset', 'image', 'plaintext'].includes(name)) sure = false;
    if (BLOCKS.has(name)) endFrom(paragraph());
    if (HEADINGS.has(name) && HEADINGS.has(top().tag)) stack.pop();
    // an item ends the one before it, through an address, a div or a paragraph in it but not through a list
    const passes = (one: string): boolean => (BLOCKS.has(one) && !['address', 'div', 'p'].includes(one)) || isWall(one) || one === 'button' || one === 'select';
    if (name === 'li') endFrom(open(is('li'), passes));
    if (name === 'dd' || name === 'dt') endFrom(open((one) => one === 'dd' || one === 'dt', passes));
    if (name === 'button') endFrom(open(is('button'), isWall));
    if (name === 'option' || name === 'optgroup') {
      if (top().tag === 'option') stack.pop();
      if (name === 'optgroup' && top().tag === 'optgroup') stack.pop();
    }
    add(tag);
  };

  const finish = ({ name, line }: Tag): void => {
    if (name === 'html' || name === 'body') inHead = false;
    if (name === 'html' || name === 'head' || name === 'body') return;
    if (name === top().tag) { stack.pop(); return; }
    if (name === 'br') { sure = false; return; }
    if (inHead) return;
    if (name === 'p') {
      // the end of a paragraph that is not open makes an empty one
      if (paragraph() < 0) add({ name, line });
      endFrom(paragraph());
      return;
    }
    if (MARKUP.has(name)) {
      if (open(is(name), () => false) > 0) sure = false;
      return;
    }
    if (HEADINGS.has(name)) endFrom(open((tag) => HEADINGS.has(tag), isWall));
    else if (name === 'li') endFrom(open(is('li'), (tag) => isWall(tag) || tag === 'ol' || tag === 'ul'));
    else if (TABLE_PARTS.has(name) || name === 'table') endFrom(open(is(name), (tag) => tag === 'table' || tag === 'template'));
    else if (name === 'template') endFrom(open(is(name), () => false));
    else if (BLOCKS.has(name) || name === 'button' || name === 'select') endFrom(open(is(name), isWall));
    else endFrom(open(is(name), (tag) => BLOCKS.has(tag) || isWall(tag) || TABLE_ROOM.has(tag) || tag === 'button' || tag === 'select'));
  };

  for (const tag of tagsIn(html)) {
    const { tag: around } = top();
    if (DEAF.has(around) && (tag === 'text' || !tag.end || tag.name !== around)) continue;
    // of a template of the head only its end counts, so what can hold that word is gone through as well
    if (inHead && around === 'template' && (tag === 'text' || (tag.name !== 'template' && (tag.end || !DEAF.has(tag.name))))) continue;
    if (tag === 'text') inHead = false;
    else if (tag.end) finish(tag);
    else begin(tag);
    if (!sure) return null;
  }
  return body;
}

/** The line where the piece begins. The code may have changed it since, so something of its names has to be the same still. */
function lineInHtml(piece: PointedPiece, html: string): number | null {
  const path: Element[] = [];
  let next: Element | null | undefined = bodyOf(html);
  for (const index of piece.at) {
    next = next?.kids[index];
    if (!next) return null;
    path.push(next);
  }
  const element = path.at(-1);
  if (!element) return null;
  const same = (one: Element | undefined, tag: string): boolean => one?.tag === tag.toLowerCase();
  if (!same(element, piece.tag) || (element.id !== '' && piece.id !== '' && element.id !== piece.id)) return null;
  if (piece.parents.some(({ tag }, at) => tag.toLowerCase() !== 'body' && !same(path.at(-2 - at), tag))) return null;
  const names = [...element.classes, ...(element.id ? [element.id] : [])];
  const now = [...piece.classes, ...(piece.id ? [piece.id] : [])];
  return names.length + now.length === 0 || names.some((name) => now.includes(name)) ? element.line : null;
}

// ----- JavaScript -----

const goesOn = (letter: string | undefined): boolean => letter !== undefined && /[\w-]|[^\x00-\x7f]/.test(letter);

/** Whether a name stands in a text as a word of its own, with something right before it. */
function hasName(text: string, name: string, before = ''): boolean {
  for (let at = text.indexOf(before + name); at >= 0; at = text.indexOf(before + name, at + 1)) {
    const end = at + before.length + name.length;
    if (!goesOn(text[end]) && (before !== '' || !goesOn(text[at - 1]))) return true;
  }
  return false;
}

/** The lines where a text names the piece: by its class or its id, or when it has neither by its tag. */
function linesInScript(piece: PointedPiece, js: string): number[] {
  const classes = piece.classes.filter((name) => name.trim() !== '');
  const id = piece.id.trim() === '' ? [] : [piece.id];
  const whole = [...classes, ...id].length > 0 ? [...classes, ...id] : [piece.tag.toLowerCase()];
  const lines: number[] = [];
  for (const [index, runs] of readCode(js, 'js').lines.entries()) {
    const names = runs.some(({ text, ink }, at) => {
      if (ink !== 'text') return false;
      const inside = text.trim().replace(/^["'`]|["'`]$/g, '');
      if (whole.includes(inside) || classes.some((name) => hasName(text, name, '.')) || id.some((name) => hasName(text, name, '#'))) return true;
      // a list of classes: in a piece of HTML, or given to an element
      const given = /className\s*\+?=\s*$/.test(runs.slice(Math.max(0, at - 4), at).map((run) => run.text).join('')) ? inside : [...text.matchAll(/class\s*=\s*\\?["']?([^"'>\\]*)/g)].map((match) => match[1]).join(' ');
      return classes.some((name) => hasName(given, name));
    });
    if (names) lines.push(index + 1);
  }
  return lines;
}

// ----- CSS -----

/** A space right after these says nothing, and nor does one right before those. Between other pieces it does. */
const OPENS = words('> + ~ , (');
const CLOSES = words('> + ~ , )');

/** Which of the children, as a browser writes it: 2n for even, n+2 for +1n + 2. */
function countText(typed: string): string {
  const text = typed.replaceAll(' ', '').replace(/^even$/, '2n').replace(/^odd$/, '2n+1');
  const [, step, from = 0] = /^([+-]?\d*)n([+-]\d+)?$/.exec(text) ?? (/^[+-]?\d+$/.test(text) ? ['', '0', text] : []);
  if (step === undefined) return text;
  const [each, first] = [Number(/\d/.test(step) ? step : `${step}1`), Number(from)];
  if (each === 0) return String(first);
  return `${each === 1 ? '' : each === -1 ? '-' : each}n${first > 0 ? '+' : ''}${first === 0 ? '' : first}`;
}

const isSign = (token: Token | undefined, sign: string): boolean => token?.type === 'delim' && token.value === sign;

/** The selectors of a list, each by itself. */
function selectorsIn(tokens: readonly Token[]): Token[][] {
  const list: Token[][] = [[]];
  let depth = 0;
  for (const token of tokens) {
    if (token.type === 'function' || token.type === '(' || token.type === '[') depth += 1;
    if (token.type === ')' || token.type === ']') depth -= 1;
    if (token.type === 'comma' && depth === 0) list.push([]);
    else if (token.type !== 'space' || list.at(-1)!.length > 0) list.at(-1)!.push(token);
  }
  return list;
}

/** One selector as one text. Tags and what stands after a colon have no capitals; a class, an id and a value can have them. */
function oneText(tokens: readonly Token[]): string {
  let text = '';
  let space = false;
  let before: Token | undefined;
  let inBrackets = false;
  for (const token of tokens) {
    const { type, value } = token;
    if (type === 'space') { space = !inBrackets; continue; }
    const isValue = inBrackets && isSign(before, '=');
    const isClass = !inBrackets && !space && isSign(before, '.');
    const piece = type === 'function' ? `${value.toLowerCase()}(` : type === 'hash' ? `#${value}` : type === 'at' ? `@${value}`
      : type === 'string' || isValue ? JSON.stringify(value) : type === 'ident' && !isClass ? value.toLowerCase() : value;
    // a number can begin with the sign of a sum
    if (space && text !== '' && !OPENS.has(text.at(-1)!) && !CLOSES.has(piece[0] ?? '')) text += ' ';
    text += piece;
    space = false;
    before = token;
    if (type === '[' || type === ']') inBrackets = type === '[';
  }
  return text;
}

/**
 * A list of selectors the way a browser writes it, however it was typed. Within another rule each of them says where that one
 * stands, also when that was left out.
 */
function selectorText(tokens: readonly Token[], nested = false): string {
  const list = selectorsIn(tokens).map((one) => {
    const whole = !nested || (one.some((token) => isSign(token, '&')) && !['>', '+', '~'].some((sign) => isSign(one[0], sign)));
    const text = oneText(one);
    return whole ? text : CLOSES.has(text[0] ?? '') ? `&${text}` : `& ${text}`;
  });
  return list.join()
    .replace(/(?<!:):(before|after|first-line|first-letter)(?![\w-])/g, '::$1')
    .replace(/\*(?=[.#[:&])/g, '')
    .replace(/(:nth-[a-z-]+\()([^()]*?)(?=\)| of )/g, (_, name: string, count: string) => name + countText(count));
}

/** The lines where the rules for the piece begin, also those within a condition or another rule. */
function linesInStyle(rules: readonly string[], css: string): number[] {
  const asked = new Set(rules.map((rule) => selectorText(tokenize(rule))));
  const lines = new Set<number>();
  /** Of everything that is open, whether a rule in it belongs to another one. */
  const open: boolean[] = [];
  let head: Token[] = [];
  // a new page is a space here and a line there
  for (const token of tokenize(css.replaceAll('\f', ' '))) {
    if (token.type === '{' || token.type === '}' || token.type === 'semicolon') {
      const nested = open.at(-1) ?? false;
      const [first] = head;
      if (token.type === '{' && first && first.type !== 'at' && asked.has(selectorText(head, nested))) lines.add(first.line);
      if (token.type === '{') open.push(first?.type === 'at' ? nested && first.value.toLowerCase() !== 'scope' : true);
      if (token.type === '}') open.pop();
      head = [];
    } else if (head.length > 0 || token.type !== 'space') head.push(token);
  }
  return [...lines];
}

// ----- all of it -----

/** What a piece is called, and the lines where it stands in each part of the widget. */
export function whereIs(piece: PointedPiece, code: { html: string; css: string; js: string }): PieceAt {
  const name = (tag: string): string => short(tag.toLowerCase(), NAME);
  const label = [name(piece.tag), ...(piece.id === '' ? [] : [`#${short(piece.id, NAME)}`]), ...piece.classes.map((one) => `.${short(one, NAME)}`)].join('');
  const around = piece.parents.filter(({ tag }) => !['body', 'html'].includes(tag.toLowerCase()))
    .map(({ tag, classes: [first] }) => (first === undefined ? name(tag) : `.${short(first, NAME)}`)).reverse();
  return {
    label: short(label, LABEL),
    within: around.length > 0 ? short(around.join(' › '), LABEL) : null,
    html: lineInHtml(piece, code.html),
    js: linesInScript(piece, code.js),
    css: linesInStyle(piece.rules, code.css),
  };
}
