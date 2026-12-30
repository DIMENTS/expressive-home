import type { Points } from './image-shrink';
import { FILE_LIMITS } from './limits';
import { growthOf, inPixels, shapeLine, type Line } from './svg-length';

// Makes a drawing of anybody safe to keep and to show. It is read by a reader of its own and then written again, with only
// the elements, the attributes and the values that stand in the lists here: whatever is not in them is not there
// afterwards. Plain TypeScript without a browser, because the hub cleans too. Cleaning what is clean changes nothing.

export type SvgWhy = 'not-svg' | 'dtd' | 'broken' | 'no-viewbox' | 'empty' | 'too-much' | 'too-big';
export type SvgRead = { ok: true; svg: string; viewBox: [number, number, number, number] } | { ok: false; why: SvgWhy };

/**
 * How much one drawing may hold. `path`: the letters of one path, `value`: of any other value. `copies`: the elements that
 * a browser makes or draws once more because something points at them. `drawn`: the letters of all paths together, each as
 * often as it is there; a file without copies never has so many. `reach`: how deep it goes when all that is pointed at is
 * followed. `stops`: the colours of gradients, for every shape that has one. `looks`: how often a rule may say something of
 * a class, and a class of an element, all together. `line`: how long the line around one shape is, in times the longest side
 * of the drawing, because a browser takes ever longer over one that crosses itself; `far`: the same of all shapes together;
 * `edges`: where two lines meet, each as long as the line is wide; `pieces`: how many pieces all lines are drawn in.
 */
const MOST = { elements: 2000, depth: 16, path: 100_000, value: 1000, copies: 5000, drawn: 500_000, reach: 64, stops: 200_000, looks: 100_000, line: 2000, far: 15_000, edges: 15_000, pieces: 20_000 } as const;
/** How many points wide a drawing may be on a screen: a line that stays as wide on any of them has as many pieces as fit there. */
const SCREEN = 2000;
/** And how few it may be: there a line that stays as wide on any of them fills the most of it. */
const SMALL = 24;
/** How much of one line or curve is seen at the most, in times the drawing: it may go on far beyond that. */
const SEEN = 3;

class Refused extends Error {
  constructor(readonly why: SvgWhy) { super(why); }
}
const refuse = (why: SvgWhy): never => { throw new Refused(why); };

// ---- what a value may look like

/** What points at another element. `kinds`: what that has to be; `or`: the colour when it is not there, '' when none was said, null when it is no colour. */
interface Pointer { id: string; kinds: ReadonlySet<string>; url: boolean; or: string | null }
type Value = string | Pointer;
type Form = (value: string) => Value | null;
type Forms = ReadonlyMap<string, Form>;

const SHAPES: ReadonlySet<string> = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const GRADIENTS: ReadonlySet<string> = new Set(['linearGradient', 'radialGradient']);
const COPIED: ReadonlySet<string> = new Set([...SHAPES, 'svg', 'g', 'symbol', 'use']);
/** What is only drawn where something points at it. */
const STORED: ReadonlySet<string> = new Set([...GRADIENTS, 'defs', 'symbol', 'clipPath', 'mask']);

const COLOURS: ReadonlySet<string> = new Set((
  'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan '
  + 'darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey '
  + 'darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink '
  + 'indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen '
  + 'lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue '
  + 'mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise '
  + 'palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray '
  + 'slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent currentcolor inherit').split(' '));

// no more than what a browser takes: what it leaves out is as if it was not said, and here that has to be so too
const POSITIVE = '(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
const NUMBER = `[+-]?${POSITIVE}`;
const UNIT = '(?:px|pt|pc|mm|cm|in|em|ex|%)?';
const LENGTH = NUMBER + UNIT;
const PIECE = `\\+?${POSITIVE}${UNIT}`;
const like = (pattern: string, flags = ''): Form => {
  const whole = new RegExp(`^(?:${pattern})$`, flags);
  return (value) => (whole.test(value) ? value : null);
};
const words = (...list: string[]): Form => (value) => (list.includes(value) ? value : null);

const length = like(LENGTH);
const part = like(`${NUMBER}%?`);
const units = words('userSpaceOnUse', 'objectBoundingBox');
const rule = words('nonzero', 'evenodd', 'inherit');
const moves: Form = (value) => (growthOf(value) === null ? null : value);
const points = like('[\\d.+-][\\d .,eE+-]*');
const written = like('#(?:[\\da-f]{3,4}|[\\da-f]{6}|[\\da-f]{8})|(?:rgb|hsl)a?\\((?:[\\d .,%/+-]|deg)*\\)', 'i');
// only plain letters: others may become one of them in small letters
const colour: Form = (value) => (/^[a-z]+$/i.test(value) && COLOURS.has(value.toLowerCase()) ? value : written(value));
const plainPaint: Form = (value) => (value.toLowerCase() === 'none' ? 'none' : colour(value));

const URL_OF_ONE = /^url\( ?(["']?)#([^\s"')]+)\1 ?\) ?(.*)$/i;
function paint(value: string): Value | null {
  const [, , id, or = ''] = URL_OF_ONE.exec(value) ?? [];
  if (id === undefined) return plainPaint(value);
  return or === '' || plainPaint(or) !== null ? { id, kinds: GRADIENTS, url: true, or } : null;
}
const pointsAt = (kind: string): Form => {
  const kinds = new Set([kind]);
  return (value) => {
    const [, , id, or] = URL_OF_ONE.exec(value) ?? [];
    return id === undefined ? words('none')(value) : or === '' ? { id, kinds, url: true, or: null } : null;
  };
};
const link = (kinds: ReadonlySet<string>): Form => (value) => (/^#[^\s]+$/.test(value) ? { id: value.slice(1), kinds, url: false, or: null } : null);

/** Four numbers of which the last two are a size; as short as they can be written. */
function view(value: string): string | null {
  const four = value.split(/ ?, ?| /).map((number) => (/^[\d.eE+-]+$/.test(number) ? Number(number) : NaN));
  return four.length === 4 && four.every(Number.isFinite) && four[2]! > 0 && four[3]! > 0 ? four.join(' ') : null;
}

const formsOf = (forms: Record<string, Form>): Forms => new Map(Object.entries(forms));

/** What an element looks like: as an attribute of any of them, and in a style. */
const LOOKS = formsOf({
  color: colour, opacity: part, display: words('none', 'inline'), visibility: words('visible', 'hidden', 'collapse', 'inherit'),
  fill: paint, 'fill-opacity': part, 'fill-rule': rule, 'clip-rule': rule,
  stroke: paint, 'stroke-opacity': part, 'stroke-width': like(PIECE), 'stroke-dashoffset': length, 'stroke-miterlimit': part,
  'stroke-dasharray': like(`none|${PIECE}(?:(?: ?, ?| )${PIECE})*`), 'stroke-linecap': words('butt', 'round', 'square', 'inherit'), 'stroke-linejoin': words('miter', 'round', 'bevel', 'inherit'),
  'stop-color': colour, 'stop-opacity': part, 'clip-path': pointsAt('clipPath'), mask: pointsAt('mask'), 'mask-type': words('alpha', 'luminance'),
  'paint-order': like('normal|(?:fill|stroke|markers)(?: (?:fill|stroke|markers)){0,2}'), 'vector-effect': words('none', 'non-scaling-stroke'),
});

const place = { x: length, y: length, width: length, height: length };
const opening = { ...place, viewBox: view, preserveAspectRatio: like('none|xM(?:in|id|ax)YM(?:in|id|ax)(?: (?:meet|slice))?') };
const gradient = { gradientUnits: units, gradientTransform: moves, spreadMethod: words('pad', 'reflect', 'repeat'), href: link(GRADIENTS) };
const corners = { points };

const OWN: Record<string, Record<string, Form>> = {
  svg: opening, symbol: opening, g: {}, defs: {}, use: { ...place, href: link(COPIED) },
  path: { d: like('[Mm][MmZzLlHhVvCcSsQqTtAa\\d .,eE+-]*') }, rect: { ...place, rx: length, ry: length },
  circle: { cx: length, cy: length, r: length }, ellipse: { cx: length, cy: length, rx: length, ry: length },
  line: { x1: length, y1: length, x2: length, y2: length }, polyline: corners, polygon: corners,
  linearGradient: { x1: length, y1: length, x2: length, y2: length, ...gradient },
  radialGradient: { cx: length, cy: length, r: length, fx: length, fy: length, fr: length, ...gradient },
  stop: { offset: part }, clipPath: { clipPathUnits: units }, mask: { ...place, maskUnits: units, maskContentUnits: units },
};
/** Every element there may be, with the attributes only it has. */
const ELEMENTS: ReadonlyMap<string, Forms> = new Map(Object.entries(OWN).map(([name, forms]) => [name, formsOf({ transform: moves, ...forms })]));

/** Without these a shape draws nothing. */
const NEEDS: ReadonlyMap<string, readonly string[]> = new Map([['path', ['d']], ['rect', ['width', 'height']], ['circle', ['r']], ['ellipse', ['rx', 'ry']], ['polyline', ['points']], ['polygon', ['points']], ['use', ['href']]]);

/** Whether something can stand in another element and mean something there. */
const fits = (name: string, parent: string): boolean => (GRADIENTS.has(parent) ? name === 'stop' : name !== 'stop' && parent !== 'stop' && parent !== 'use' && !SHAPES.has(parent));

// ---- reading

interface Element {
  name: string;
  /** The attributes as they were given. */
  given: ReadonlyMap<string, string>;
  /** Those that may stay, with the styles among them. */
  values: Map<string, Value>;
  children: Element[];
  parent: Element | null;
  /** By attribute: the element that is pointed at. */
  targets: Map<string, Element>;
  reach?: Reach;
  busy?: true;
  /** How many times larger it makes what is in it, and how long the line around it is: worked out once, however often it is drawn. */
  growth?: number;
  line?: Line;
  /** The same of the dashes it says itself, and of all that is said of lines where it stands. */
  piece?: number;
  lined?: Lined;
  /** Its new name, when something points at it. */
  id?: string;
}

const SVG = 'http://www.w3.org/2000/svg';
const XLINK = 'http://www.w3.org/1999/xlink';
/** What an SVG out of a page often does not say; `xml` never has to be said. */
const KNOWN: ReadonlyMap<string, string> = new Map([['', SVG], ['xlink', XLINK], ['xml', 'http://www.w3.org/XML/1998/namespace']]);
const NO_LETTER = /[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/;
const WORD = '[\\p{L}_][\\p{L}\\p{N}_.-]*';
const NAME = `(?:${WORD}:)?${WORD}`;
const START = new RegExp(`<(${NAME})`, 'uy');
const END = new RegExp(`</(${NAME})\\s*>`, 'uy');
const ATTRIBUTE = new RegExp(`\\s+(${NAME})\\s*=\\s*(?:"([^"<]*)"|'([^'<]*)')`, 'uy');
const CLOSE = /\s*(\/?)>/y;
const REFERENCE = new RegExp(`&(?:#(\\d+)|#x([\\da-fA-F]+)|(${WORD}))?(;?)`, 'gu');
const REFERENCES: ReadonlyMap<string, string> = new Map([['lt', '<'], ['gt', '>'], ['amp', '&'], ['quot', '"'], ['apos', "'"]]);

/** What a pattern finds exactly here, and where the text goes on after it. */
function here(pattern: RegExp, text: string, at: number): { found: RegExpExecArray; end: number } | null {
  pattern.lastIndex = at;
  const found = pattern.exec(text);
  return found && { found, end: pattern.lastIndex };
}

function letter(code: number): string {
  const sign = code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '\0';
  return NO_LETTER.test(sign) ? refuse('broken') : sign;
}

/** A text with its references written out, once. A word that is none of the five means something only with a list of the drawing's own. */
const plain = (text: string): string => (!text.includes('&') ? text : text.replace(REFERENCE, (_, number?: string, hex?: string, word?: string, end?: string) => {
  if (!end) return refuse('broken');
  if (number) return letter(parseInt(number, 10));
  if (hex) return letter(parseInt(hex, 16));
  return word ? REFERENCES.get(word) ?? refuse('dtd') : refuse('broken');
}));

/** The name of a tag or an attribute without its prefix, and that prefix. */
function split(name: string): [prefix: string, local: string] {
  const colon = name.indexOf(':');
  return colon < 0 ? ['', name] : [name.slice(0, colon), name.slice(colon + 1)];
}

/** The tree of a drawing, with only the elements of the list, and the text of its style sheets. Refuses what is not one whole drawing. */
function parse(text: string): { root: Element; styles: string } {
  // `element`: null for what is left out, with all that is in it; `spaces`: what each prefix means from there on
  const open: { tag: string; element: Element | null; sheet: boolean; spaces: Map<string, string> }[] = [];
  let root: Element | null = null;
  let styles = '';
  let count = 0;

  /** Not here: before the drawing it is something else, after it there is too much. */
  const outside = (): never => refuse(root ? 'broken' : 'not-svg');
  const spaceOf = (prefix: string): string => {
    for (let level = open.length - 1; level >= 0; level -= 1) {
      const space = open[level]!.spaces.get(prefix);
      if (space !== undefined) return space;
    }
    return KNOWN.get(prefix) ?? refuse('broken');
  };
  const say = (words: string): void => {
    const top = open.at(-1);
    if (top?.sheet) styles += words;
    if (!top && words.trim() !== '') outside();
  };
  const past = (end: string, from: number): number => {
    const found = text.indexOf(end, from);
    return found < 0 ? refuse('broken') : found + end.length;
  };

  /** One tag that opens, from its `<`; says where the text goes on. */
  const start = (at: number): number => {
    const { found: [, tag = ''], end } = here(START, text, at) ?? outside();
    const all = new Map<string, string>();
    let next = end;
    for (let one = here(ATTRIBUTE, text, next); one; one = here(ATTRIBUTE, text, next)) {
      const [, key = '', double, single = ''] = one.found;
      if (all.has(key)) refuse('broken');
      all.set(key, plain((double ?? single).replace(/[\t\n\r]/g, ' ')));
      next = one.end;
    }
    const close = here(CLOSE, text, next) ?? refuse('broken');
    count += 1;
    if (root && !open.length) refuse('broken');
    if (count > MOST.elements || open.length >= MOST.depth) refuse('too-much');

    const above = open.at(-1)?.element ?? null;
    const top: (typeof open)[number] = { tag, element: null, sheet: false, spaces: new Map([...all].filter(([key]) => /^xmlns(?::|$)/.test(key)).map(([key, space]) => [key.slice(6), space])) };
    open.push(top);
    const [prefix, name] = split(tag);
    const own = spaceOf(prefix) === SVG;
    const given = new Map<string, string>();
    for (const [key, value] of all) {
      const [before, local] = split(key);
      if (before === '') given.set(local, value);
      else if (before !== 'xmlns' && spaceOf(before) === XLINK && local === 'href' && !all.has('href')) given.set(local, value);
    }
    if (!root && !(own && name === 'svg')) refuse('not-svg');
    top.sheet = own && name === 'style';
    if (!root || (own && above && ELEMENTS.has(name) && fits(name, above.name))) {
      top.element = { name, given, values: new Map(), children: [], parent: above, targets: new Map() };
      above?.children.push(top.element);
      root ??= top.element;
    }
    if (close.found[1] === '/') open.pop();
    return close.end;
  };

  let at = 0;
  while (at < text.length) {
    const next = text.indexOf('<', at);
    const until = next < 0 ? text.length : next;
    if (until > at) say(plain(text.slice(at, until)));
    if (next < 0) break;
    if (text.startsWith('<!--', next)) at = past('-->', next + 4);
    else if (text.startsWith('<?', next)) at = past('?>', next + 2);
    else if (text.startsWith('<![CDATA[', next)) {
      if (!open.length) outside();
      at = past(']]>', next + 9);
      say(text.slice(next + 9, at - 3));
    } else if (text.startsWith('<!', next)) refuse('dtd');
    else if (text.startsWith('</', next)) {
      const { found, end } = here(END, text, next) ?? refuse('broken');
      if (open.pop()?.tag !== found[1]) refuse('broken');
      at = end;
    } else at = start(next);
  }
  if (!root) return refuse('not-svg');
  return open.length ? refuse('broken') : { root, styles };
}

/** An element and all that is in it, in the order in which they stand. */
const within = (element: Element): Element[] => [element, ...element.children.flatMap(within)];

// ---- styles

/** `at`: how far down the sheet it was said. */
interface Said { at: number; value: Value }

/** A value as it is written again, or null when it does not have the form it should have. */
const accepted = (form: Form | undefined, raw: string, most: number = MOST.value): Value | null => (form && raw.length <= most ? form(raw.replace(/\s+/g, ' ').trim()) : null);

/** What a style says of how something looks. What cannot be is as if it was not said. */
function looksIn(style: string, at: number): Map<string, Said> {
  const looks = new Map<string, Said>();
  for (const line of style.split(';')) {
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const look = line.slice(0, colon).trim().toLowerCase();
    const value = accepted(LOOKS.get(look), line.slice(colon + 1));
    if (value !== null) looks.set(look, { at, value });
  }
  return looks;
}

const classesOf = ({ given }: Element): string[] => (given.get('class') ?? '').slice(0, MOST.value).split(/\s+/).filter(Boolean);

/**
 * What the sheets say of each class that is used. Many drawing programs put every colour there. Any other rule, such as one
 * for all paths or one with a condition, is left out. `count`: told how much there is to go through.
 */
function classesIn(styles: string, used: ReadonlySet<string>, count: (looks: number) => void): Map<string, Map<string, Said>> {
  const classes = new Map<string, Map<string, Said>>();
  const sheet = styles.split('*/').map((piece) => piece.split('/*', 1)[0]).join(' ');
  let level = 0;
  for (const [at, piece] of sheet.split('}').entries()) {
    const parts = piece.split('{');
    const names = level === 0 && parts.length === 2 ? parts[0]!.slice(parts[0]!.lastIndexOf(';') + 1).split(',').map((name) => name.trim()) : [];
    const meant = new Set(names.filter((name) => name.startsWith('.') && used.has(name.slice(1))));
    if (meant.size) {
      const looks = looksIn(parts[1]!, at);
      count(meant.size * looks.size);
      for (const name of meant) {
        const known = classes.get(name.slice(1)) ?? new Map<string, Said>();
        for (const [look, said] of looks) known.set(look, said);
        classes.set(name.slice(1), known);
      }
    }
    level = Math.max(0, level + parts.length - 2);
  }
  return classes;
}

/** Gives every element the values that may stay: its attributes, over them what its classes say, and over that its own style. */
function settle(all: readonly Element[], styles: string): void {
  let sum = 0;
  const count = (looks: number): void => { sum += looks; if (sum > MOST.looks) refuse('too-much'); };
  const named = all.map(classesOf);
  const classes = classesIn(styles, new Set(named.flat()), count);
  for (const [at, element] of all.entries()) {
    const { name, given, values } = element;
    const own = ELEMENTS.get(name)!;
    for (const [key, raw] of given) {
      const long = own.has(key) && (key === 'd' || key === 'points');
      if (long && raw.length > MOST.path) refuse('too-much');
      const value = accepted(own.get(key) ?? LOOKS.get(key), raw, long ? MOST.path : MOST.value);
      if (value !== null) values.set(key, value);
    }
    const looks = new Map<string, Said>();
    for (const one of named[at]!) {
      const said = classes.get(one);
      if (!said) continue;
      count(said.size);
      for (const [look, value] of said) if (value.at >= (looks.get(look)?.at ?? 0)) looks.set(look, value);
    }
    for (const [look, { value }] of [...looks, ...looksIn(given.get('style') ?? '', 0)]) values.set(look, value);
  }
  for (const element of all) element.children = element.children.filter(({ name, values }) => (NEEDS.get(name) ?? []).every((key) => values.has(key)));
}

// ---- what points at what

/**
 * `size`: how many elements a browser makes for it, `copies`: how many of them stand elsewhere, `letters`: how much path
 * that is, `stops`: how many stops of colours, `deep`: how many levels. What is only stored counts too: it is copied all the same, even when it is never drawn.
 * `stays`: it is of any use.
 */
interface Reach { size: number; copies: number; letters: number; stops: number; deep: number; stays: boolean }

/** Finds what every pointer means. Of two elements with one name it is the first, as in a browser. */
function connect(all: readonly Element[]): void {
  const named = new Map<string, Element>();
  for (const element of all) {
    const id = element.given.get('id');
    if (id !== undefined && !named.has(id)) named.set(id, element);
  }
  for (const { values, targets } of all) {
    for (const [key, value] of values) {
      const target = typeof value === 'string' ? undefined : named.get(value.id);
      if (target && (value as Pointer).kinds.has(target.name)) targets.set(key, target);
    }
  }
}

/** Follows everything from an element on. Refuses what ends up at itself again, and what goes on for too long. */
function reachOf(element: Element, level = 0): Reach {
  const { name, values, targets, children } = element;
  if (element.busy || level + (element.reach?.deep ?? 1) > MOST.reach) refuse('too-much');
  if (element.reach) return element.reach;
  element.busy = true;
  const long = values.get('d') ?? values.get('points');
  const reach: Reach = { size: 1, copies: 0, letters: typeof long === 'string' ? long.length : 0, stops: 0, deep: 1, stays: name !== 'g' && name !== 'defs' && (name !== 'use' || targets.has('href')) };
  for (const child of children) {
    const { size, copies, letters, stops, deep, stays } = reachOf(child, level + 1);
    if (!stays) continue;
    reach.stays = true;
    reach.deep = Math.max(reach.deep, deep + 1);
    reach.size += size;
    reach.copies += copies;
    reach.letters += letters;
    reach.stops += stops;
  }
  for (const [key, target] of targets) {
    // a colour is worked out for every shape that has it, but nothing of it is copied
    if (GRADIENTS.has(target.name) && !GRADIENTS.has(name)) {
      reach.stops += reachOf(target).size;
      continue;
    }
    const { size, copies, letters, stops, deep, stays } = reachOf(target, level + 1);
    if (name === 'use' && key === 'href') reach.stays = stays;
    reach.deep = Math.max(reach.deep, deep + 1);
    reach.size += size;
    reach.copies += size + copies;
    reach.letters += letters;
    reach.stops += stops;
  }
  delete element.busy;
  return (element.reach = reach);
}
const stays = (element: Element): boolean => reachOf(element).stays;

// ---- how much line there is

/**
 * What something takes over of where it is drawn. `view`: the longest side of what it is seen in, of which a percent is a
 * part; `scale`: how large one step is, in times the drawing; `lined`: whether shapes have a line; `wide`: how wide that is, as
 * it was said; `piece`: how long the pieces of it are, the smallest of all that was said, and nothing when that is not known
 * beforehand.
 */
interface Place extends Lined { view: number; scale: number }
interface Lined { lined: boolean; wide: string; piece: number }

const textOf = ({ values }: Element, key: string): string | undefined => { const value = values.get(key); return typeof value === 'string' ? value : undefined; };

/** How long the pieces of a line are, one with another. A line of which all are nothing is whole. */
function pieceOf(dash: string | undefined): number {
  if (dash === undefined || dash === 'none') return Infinity;
  if (dash.includes('%')) return 0;
  const pieces = dash.split(/[ ,]+/).map((piece) => inPixels(piece, 0));
  return pieces.reduce((sum, piece) => sum + piece) / pieces.length || Infinity;
}

/** What an element says of the lines in it, over what was said before. */
function linedIn(element: Element, before: Lined): Lined {
  const line = element.values.get('stroke');
  return {
    lined: line === undefined || line === 'inherit' ? before.lined : said(element, 'stroke', line) !== 'none',
    wide: textOf(element, 'stroke-width') ?? before.wide,
    piece: Math.min(before.piece, (element.piece ??= pieceOf(textOf(element, 'stroke-dasharray')))),
  };
}
const NO_LINE: Lined = { lined: false, wide: '1', piece: Infinity };
/** The same where an element stands. A mask takes that over, wherever it is used. */
const linedAt = (element: Element | null): Lined => (element ? (element.lined ??= linedIn(element, linedAt(element.parent))) : NO_LINE);

const VIEWS: ReadonlySet<string> = new Set(['svg', 'symbol']);
/** What there is for an element itself, once it is moved. */
function moved(element: Element, above: Place): Place {
  const growth = (element.growth ??= growthOf(textOf(element, 'transform') ?? '') ?? 1);
  // not every browser moves these, so that they become smaller is not certain
  const sure = !VIEWS.has(element.name) && element.name !== 'mask';
  return { ...above, ...linedIn(element, above), scale: above.scale * (sure ? growth : Math.max(1, growth)) };
}
/** What there is for all that is in it: something with a view of its own begins again. `by`: what copies it, which may say how large it is. */
function insideOf(element: Element, place: Place, by?: Element): Place {
  if (!VIEWS.has(element.name) || !element.parent) return place;
  const { view, scale } = place;
  const [width, height] = ['width', 'height'].map((key) => { const size = inPixels((by && textOf(by, key)) ?? textOf(element, key) ?? '100%', view); return size < 0 ? view : size; }) as [number, number];
  const box = textOf(element, 'viewBox')?.split(' ').map(Number);
  if (!box) return { ...place, view: Math.max(width, height) };
  const [across, down] = [width / box[2]!, height / box[3]!];
  const whole = !/none|slice/.test(textOf(element, 'preserveAspectRatio') ?? '');
  return { ...place, view: Math.max(box[2]!, box[3]!), scale: scale * (whole ? Math.min(across, down) : Math.max(across, down)) };
}

/** How long all lines around shapes are together and all edges of those that are drawn, in times the drawing, and of how many pieces those are; at the most. */
function linesOf(root: Element, side: number): { far: number; edges: number; pieces: number } {
  const lines = { far: 0, edges: 0, pieces: 0 };
  const add = (element: Element, above: Place, by?: Element): void => {
    const { name, values, targets, children } = element;
    const place = moved(element, above);
    const { view, scale, lined, wide, piece } = place;
    if (SHAPES.has(name)) {
      const line = element.line ?? shapeLine(name, (key) => textOf(element, key), view);
      // only of a path and of points is it the same in every view
      if (values.has('d') || values.has('points')) element.line = line;
      const far = Math.min(line.length * scale, line.parts * SEEN);
      // turned around, because what is no number at all is too much as well
      if (!(far <= MOST.line)) refuse('too-much');
      lines.far += far;
      if (lined) {
        const still = textOf(element, 'vector-effect') === 'non-scaling-stroke';
        // where two lines meet, and at the ends of a piece, there is an edge as long as the line is wide, of which no more is seen than there is of the drawing
        const edge = Math.min(1, inPixels(wide, view) * (still ? 1 / SMALL : scale));
        lines.edges += line.parts * edge;
        if (piece < Infinity) lines.pieces += (line.length / piece) * (still ? scale * SCREEN : 1) * Math.max(1, 4 * edge);
      }
    }
    const inside = insideOf(element, place, by);
    const copied = name === 'use' ? targets.get('href') : undefined;
    if (copied) add(copied, inside, element);
    else for (const child of children) if (!STORED.has(child.name) && stays(child)) add(child, inside);
    for (const [key, units] of [['mask', 'maskContentUnits'], ['clip-path', 'clipPathUnits']] as const) {
      const target = targets.get(key);
      // it is as large as what it hides
      if (target) add(target, { ...linedAt(target.parent), view, scale: textOf(target, units) === 'objectBoundingBox' ? scale * view : scale });
    }
  };
  add(root, { ...NO_LINE, view: side, scale: 1 / side });
  return lines;
}

// ---- writing

/** What is written for a value, or null for nothing. */
function said({ targets }: Element, key: string, value: Value): string | null {
  if (typeof value === 'string') return value;
  const target = targets.get(key);
  if (!target) return value.or === '' ? 'none' : value.or;
  return value.url ? `url(#${target.id})${value.or ? ` ${value.or}` : ''}` : `#${target.id}`;
}

/**
 * Whether there is anything to see: a shape with a colour in it or around it, and nothing that hides it. `filled` and
 * `lined`: what it takes over. Only what stays is looked at, because only of that there is a most.
 */
function seen(element: Element, filled: boolean, lined: boolean): boolean {
  const { name, values, targets, children } = element;
  if (values.get('display') === 'none') return false;
  const painted = (key: string, before: boolean): boolean => {
    const value = values.get(key);
    return value === undefined || value === 'inherit' ? before : !['none', 'transparent', null].includes(said(element, key, value));
  };
  const [fill, line] = [painted('fill', filled), painted('stroke', lined)];
  if (SHAPES.has(name)) return fill || line;
  const copied = name === 'use' ? targets.get('href') : undefined;
  return copied ? seen(copied, fill, line) : children.some((child) => !STORED.has(child.name) && stays(child) && seen(child, fill, line));
}

function write(element: Element, first = ''): string {
  const { name, values, children, id } = element;
  const attributes = [...values].flatMap(([key, value]) => { const text = said(element, key, value); return text === null ? [] : [` ${key}="${text}"`]; }).join('');
  const inside = children.filter(stays).map((child) => write(child)).join('');
  return `<${name}${first}${id ? ` id="${id}"` : ''}${attributes}${inside ? `>${inside}</${name}>` : '/>'}`;
}

// ---- all of it

const size = like(`${NUMBER}(?:px)?`);
/** The place the drawing takes: its viewBox, or else its width and height when those are numbers. */
function openingOf({ values }: Element): string {
  const own = values.get('viewBox');
  if (typeof own === 'string') return own;
  const [width, height] = ['width', 'height'].map((key) => { const value = values.get(key); return typeof value === 'string' && size(value) !== null ? parseFloat(value) : NaN; });
  return (view(`0 0 ${width} ${height}`) as string | null) ?? refuse('no-viewbox');
}

/** Reads a drawing and writes it again with only what is safe, or says why that cannot be done. */
export function readSvg(text: string): SvgRead {
  try {
    if (text.length > FILE_LIMITS.icon || new TextEncoder().encode(text).length > FILE_LIMITS.icon) refuse('too-big');
    if (NO_LETTER.test(text)) refuse('broken');
    const { root, styles } = parse(text.replace(/^\ufeff/, ''));
    settle(within(root), styles);
    const viewBox = openingOf(root);
    root.values.set('viewBox', viewBox);
    const all = within(root);
    connect(all);
    // also what nothing points at may not point at itself
    for (const element of all) reachOf(element);
    const { copies, letters, stops } = reachOf(root);
    if (copies > MOST.copies || letters > MOST.drawn || stops > MOST.stops) refuse('too-much');
    const [, , width, height] = viewBox.split(' ').map(Number);
    const { far, edges, pieces } = linesOf(root, Math.max(width!, height!));
    if (far > MOST.far || !(edges <= MOST.edges)) refuse('too-much');
    if (!(pieces <= MOST.pieces)) for (const { values } of all) values.delete('stroke-dasharray');
    if (!seen(root, true, false)) refuse('empty');
    const pointed = new Set(all.filter(stays).flatMap(({ targets }) => [...targets.values()]));
    all.filter((element) => pointed.has(element)).forEach((element, at) => { element.id = `i${at + 1}`; });
    const svg = write(root, ` xmlns="${SVG}"`);
    if (svg.length > FILE_LIMITS.icon) refuse('too-big');
    return { ok: true, svg, viewBox: viewBox.split(' ').map(Number) as [number, number, number, number] };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, why: error.why };
    throw error;
  }
}

/** The drawing with only what is safe, or null. */
export function cleanSvg(text: string): string | null {
  const read = readSvg(text);
  return read.ok ? read.svg : null;
}

// ----- how a browser shows one that was cleaned -----

/** A drawing as an address, to show it without a request. */
export const svgAddress = (svg: string): string => `data:image/svg+xml,${encodeURIComponent(svg)}`;

/** Draws the picture at an address so many points wide and high; rejects when this browser cannot. */
export type DrawIcon = (address: string, side: number) => Promise<Points>;

/** Draws it on a canvas of its own, stretched to all of it, and lets go of the canvas. */
export const drawIcon: DrawIcon = async (address, side) => {
  const picture = new Image();
  picture.src = address;
  await picture.decode();
  const sheet = Object.assign(document.createElement('canvas'), { width: side, height: side });
  try {
    const pen = sheet.getContext('2d', { willReadFrequently: true })!;
    pen.drawImage(picture, 0, 0, side, side);
    return pen.getImageData(0, 0, side, side);
  } finally {
    sheet.width = 0;
    sheet.height = 0;
  }
};
