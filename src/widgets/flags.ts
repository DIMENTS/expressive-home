import type { WidgetFile } from './widget-file';

// What stands out in the code of a widget. A flag refuses nothing: it says where to look, and whoever reads the list decides.

export const RED_FLAGS = ['fetch', 'xhr', 'socket', 'events', 'peer', 'import', 'eval', 'function', 'frame', 'content-window', 'fully', 'location', 'address', 'hidden', 'encoded', 'long-line', 'password', 'photo-data'] as const;
export type RedFlag = (typeof RED_FLAGS)[number];
/** `file`: a text in a language, which only stands in the file as a whole. */
type FlagPart = 'html' | 'css' | 'js' | 'settings' | 'file';
/** `line` counts from 1; of the settings and the texts it is the number of the one it is in. `text`: a short piece of what was found. */
export interface FoundFlag { flag: RedFlag; part: FlagPart; line: number; text: string }

/** The most of one flag in one part: more say nothing new. */
const MOST = 20;
const TEXT = 60;
/** The shortest piece in letters and digits that counts as encoded, and the longest line that is still read. */
const ENCODED = 500;
const LINE = 1000;

/** A name of its own: not a part of a longer one. Words in a note count too, as somebody else has to be able to read them. */
const word = (name: string): RegExp => new RegExp(`(?<![\\w$])${name}(?![\\w$])`, 'g');
/** In HTML the same word can be part of a sentence. There it counts when something is done with it. */
const used = (name: string): RegExp => new RegExp(`(?<![\\w$-])${name}(?=\\s*(?:\\(|\\.\\w|\\[|=(?!=))|["'\`]\\s*\\])`, 'g');

/** `inHtml`: of a word that is an ordinary one as well. In CSS that is never more than the name of something. */
interface Rule { flag: RedFlag; pattern: RegExp; inHtml?: RegExp }
const RULES: readonly Rule[] = [
  { flag: 'fetch', pattern: word('fetch'), inHtml: used('fetch') },
  { flag: 'fetch', pattern: word('sendBeacon') },
  { flag: 'xhr', pattern: word('XMLHttpRequest') },
  { flag: 'socket', pattern: word('WebSocket') },
  { flag: 'events', pattern: word('EventSource') },
  { flag: 'peer', pattern: word('(?:webkit|moz)?RTCPeerConnection') },
  { flag: 'import', pattern: /(?<![\w$])(?:import\s*\(|importScripts(?![\w$])|new\s+(?:Shared)?Worker(?![\w$]))/g },
  { flag: 'eval', pattern: word('eval'), inHtml: used('eval') },
  { flag: 'function', pattern: /(?<![\w$])(?:new\s+Function(?![\w$])|Function\s*\()|(["'`])Function\1/g },
  // the same by way of what a function is made with
  { flag: 'function', pattern: /(?:\.\s*constructor|\[\s*(["'`])constructor\1\s*\])\s*(?:\?\.\s*|\.\s*(?:call|apply|bind)\s*)?[(`]/g },
  { flag: 'frame', pattern: /<(?:iframe|object|embed)(?![\w-])|(["'`])iframe\1/gi },
  // the word itself is an ordinary one
  { flag: 'frame', pattern: /(?<![\w$])createElement(?:NS)?\s*\([^()"'`]*(["'`])(?:object|embed)\1/gi },
  { flag: 'content-window', pattern: word('contentWindow') },
  { flag: 'fully', pattern: word('fully'), inHtml: used('fully') },
  { flag: 'location', pattern: word('location'), inHtml: used('location') },
  { flag: 'location', pattern: /(?<![\w$])window\s*(?:\.\s*open|\[\s*(["'`])open\1\s*\])\s*\(/g },
  { flag: 'location', pattern: /<(?:a\s(?:[^<>]*?\s)?(?:xlink:)?href\s*=|meta\s[^<>]*?http-equiv\s*=[\s\\"']*refresh(?![\w-]))/gi },
  { flag: 'password', pattern: /(?<![\w$])type\s*=\s*(?:\\?["'`]\s*)?password(?![\w$-])|(["'`])type\1\s*,\s*(["'`])password\2/gi },
];
/** The start of an address with its kind. The name of what SVG is looks like one, and is none. */
const WITH_KIND = /(?<![\w$])(?:https?|wss?|ftp):(?:\\?\/){2}(?!www\.w3\.org(?![\w.:@-]))/;
/**
 * An address with its kind, or one that takes the kind of the page: two strokes and a name, or right after a quote a name that
 * is still to be filled in. After anything but `before` two strokes begin a note. What stands before is looked at last: a long
 * row of spaces would otherwise be walked back from every place in it.
 */
const address = (before: RegExp): RegExp => new RegExp(
  String.raw`(?:${WITH_KIND.source}|\/\/(?:(?<=(?:${before.source})\/\/)(?=[\w-]+\.[\w-])|(?<=["'\x60]\/\/)(?=\$\{)))[^\s"'\x60<>)]*`, 'gi');
const ADDRESS = address(/["'`]\s*|[(=]|url\(\s*|\d[wx]\s*,\s*/);
/** HTML has no such notes, so there a space can stand in more places. */
const ADDRESS_IN_HTML = address(/["'`]\s*|\(|[=,]\s*|url\(\s*/);
/** A picture or a font within the code, up to the end of its text. */
const FILE = String.raw`data:(?:image\\?\/|font\\?\/|application\/(?:x-)?font-|application\/vnd\.ms-fontobject)`;
const IN_CODE = new RegExp(String.raw`${FILE}(?<=(["'\x60])\s*${FILE})(?:(?!\1)[^\r\n])*|${FILE}[^\s"'\x60)]*`, 'gi');

/**
 * What takes no place on a screen, or turns a line around: with it code can hold or do more than whoever reads it sees. Two of
 * these end a line of a script, and so a note in it. What an emoji is made of is left alone, and a word that may be broken.
 */
const HIDDEN = /(?:(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}])[\ufe0e\ufe0f]|(?<=[\d#*])\ufe0f(?=\u20e3)|(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}]\ufe0f?)\u200d(?=\p{Extended_Pictographic})|(?<=\p{L})\xad(?=\p{L}))|([\p{Default_Ignorable_Code_Point}\u2028\u2029\u2800\ufff9-\ufffb\0-\x08\v\x0e-\x1f\x7f-\x9f]+)/gu;
const numberOf = (mark: string): string => { const hex = mark.codePointAt(0)!.toString(16); return hex.length > 4 ? `\\u{${hex}}` : `\\u${hex.padStart(4, '0')}`; };
/** Code for somebody to read: what cannot be seen in it stands there by its number. */
export const showHidden = (code: string): string => code.replace(HIDDEN, (all, hidden?: string) => (hidden === undefined ? all : [...hidden].map(numberOf).join('')));
/** The rows in a text of what cannot be seen; of each no more than is told of it. */
function hiddenIn(code: string, tell: (at: number, text: string) => void): void {
  for (const { index, 1: hidden } of code.matchAll(HIDDEN)) if (hidden !== undefined) tell(index, [...hidden.slice(0, TEXT)].map(numberOf).join(''));
}

/** So many bytes as letters, and as a number with the highest first; as far as they are there. */
const lettersIn = (bytes: Uint8Array, from: number, length: number): string => String.fromCharCode(...bytes.subarray(from, from + length));
const highIn = (bytes: Uint8Array, from: number, length: number): number => bytes.subarray(from, from + length).reduce((all, byte) => all * 256 + byte, 0);

/** One piece of a picture: from `from` up to `to`, which is behind the end when it is cut off, and what it holds. */
export interface PicturePiece { name: string; from: number; to: number; holds: Uint8Array }

/**
 * The pieces of a JPEG, a PNG or a WebP one after the other, as far as they can be followed: of a JPEG by the number of their
 * sign, of the others by their name. `end`, which holds nothing: here the picture is whole; without it something is missing.
 * `after`: what lies behind that. Nothing of any other file.
 */
export function* picturePieces(bytes: Uint8Array): Generator<PicturePiece> {
  const letters = (from: number, length: number): string => lettersIn(bytes, from, length);
  const piece = (name: string, from: number, inside: number, end: number, to = end): PicturePiece => ({ name, from, to, holds: bytes.subarray(inside, end) });
  const ended = (at: number): PicturePiece[] => [piece('end', at, at, at), ...(at < bytes.length ? [piece('after', at, at, bytes.length)] : [])];
  if (letters(0, 2) === '\xff\xd8') {
    /** Whether the picture itself goes on: what stands behind this byte is no sign of a piece. */
    const goesOn = (at: number): boolean => { const next = bytes[at + 1]!; return bytes[at] !== 0xff || next === 0 || next === 0xff || (next >= 0xd0 && next <= 0xd7); };
    for (let at = 2; at + 2 <= bytes.length && bytes[at] === 0xff;) {
      const marker = bytes[at + 1]!;
      // the same byte again fills up, and a few pieces are only their name
      if (marker === 0xff) { at += 1; continue; }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; }
      if (marker === 0xd9) { yield* ended(at + 2); return; }
      let to = at + 2 + Math.max(highIn(bytes, at + 2, 2), 2);
      if (marker === 0xda) while (to < bytes.length && goesOn(to)) to += 1;
      yield piece(marker.toString(16), at, at + 4, to);
      at = to;
    }
  } else if (letters(0, 8) === '\x89PNG\r\n\x1a\n') {
    for (let at = 8; at + 8 <= bytes.length;) {
      const name = letters(at + 4, 4);
      const end = at + 8 + highIn(bytes, at, 4);
      // behind each stands a sum
      yield piece(name, at, at + 8, end, end + 4);
      at = end + 4;
      if (name !== 'IEND') continue;
      if (at <= bytes.length) yield* ended(at);
      return;
    }
  } else if (letters(0, 4) === 'RIFF' && letters(8, 4) === 'WEBP') {
    const low = (from: number): number => highIn(bytes.slice(from, from + 4).reverse(), 0, 4);
    const whole = 8 + low(4);
    if (whole < 12) return;
    let at = 12;
    while (at + 8 <= Math.min(whole, bytes.length)) {
      const end = at + 8 + low(at + 4);
      const to = end + (end - at) % 2;
      yield piece(letters(at, 4), at, at + 8, end, to);
      if (end > whole) return;
      at = to;
    }
    if (at >= whole && whole <= bytes.length) yield* ended(Math.max(at, whole));
  }
}

/**
 * How a picture has to be turned to stand upright, 1 to 8, as the note of its camera says it; null when it does not. `alone`:
 * the note says nothing else, so it tells nobody anything.
 */
export function turnIn(note: Uint8Array): { way: number; alone: boolean } | null {
  const bytes = note.subarray(lettersIn(note, 0, 4) === 'Exif' ? 6 : 0);
  const order = lettersIn(bytes, 0, 2);
  // II: the lowest byte first, MM: the highest
  if (order !== 'II' && order !== 'MM') return null;
  const number = (at: number, length: number): number => highIn(order === 'II' ? bytes.slice(at, at + length).reverse() : bytes.subarray(at, at + length), 0, length);
  if (number(2, 2) !== 42) return null;
  const list = number(4, 4);
  const count = number(list, 2);
  for (let entry = list + 2, at = 0; at < count && entry + 12 <= bytes.length; at += 1, entry += 12) {
    if (number(entry, 2) !== 0x0112) continue;
    const way = number(entry + 8, 2);
    if (number(entry + 2, 2) !== 3 || way < 1 || way > 8) return null;
    return { way, alone: list === 8 && count === 1 && bytes.length === 26 && number(22, 4) === 0 };
  }
  return null;
}

/** Whether a piece of a picture is a note of a camera or a program. */
function isNote(name: string, holds: Uint8Array): boolean {
  if (name === 'e1') return /^(?:Exif\0|http:\/\/ns\.adobe\.com\/x[am]p\/)/.test(lettersIn(holds, 0, 28));
  return name === 'iTXt' ? lettersIn(holds, 0, 17) === 'XML:com.adobe.xmp' : ['eXIf', 'EXIF', 'XMP '].includes(name);
}

/** The most that is read of the list of what lies in a box, and a note in that list: of a camera, or of a program. */
const LISTED = 64 * 1024;
const NOTE_IN_BOX = /infe(?:\x02[^]{7}|\x03[^]{9})(?:Exif|mime[^\0]{0,100}\0application\/rdf\+xml)/;

/** The same of an AVIF, which is a box with boxes in it: one of those lists what there is. */
function boxHoldsNote(bytes: Uint8Array): boolean {
  if (lettersIn(bytes, 4, 4) !== 'ftyp') return false;
  for (let at = 0; at + 8 <= bytes.length;) {
    const said = highIn(bytes, at, 4);
    // 1: the length is written behind the name; 0: up to the end
    const length = said === 1 ? highIn(bytes, at + 8, 8) : said || Infinity;
    if (lettersIn(bytes, at + 4, 4) === 'meta') return NOTE_IN_BOX.test(lettersIn(bytes, at, Math.min(length, LISTED)));
    at += Math.max(length, 8);
  }
  return false;
}

/**
 * Whether a picture still holds what a camera or a program noted in it, such as the place where it was made: Exif or XMP, in a
 * JPEG, a PNG, a WebP or an AVIF. How it has to be turned is no such thing. Only the heads of its pieces are read, as far as
 * they are there.
 */
export function holdsPhotoData(bytes: Uint8Array): boolean {
  for (const { name, holds } of picturePieces(bytes)) if (isNote(name, holds) && !turnIn(holds)?.alone) return true;
  return boxHoldsNote(bytes);
}

/**
 * The address of a picture that stands in the code itself, up to its letters. A program can write a stroke with one before it,
 * and spaces around what it says do not count.
 */
const PICTURE = /data:image\\?\/([\w.+-]*)((?:\s*;\s*[\w.=+-]+)*)\s*,/gi;
/** A quote as HTML can write it. */
const QUOTE = String.raw`&(?:quot|apos|#0*3[49]|#x0*2[27]);`;
const QUOTE_BEFORE = new RegExp(String.raw`(?:["'\x60]|${QUOTE})$`, 'i');
/** What may stand between the letters of a picture in quotes and says nothing: a space, or a new line in the way of a script or of HTML. */
const BREAK = String.raw`\s+|\\[nrt\r\n]|&#(?:0*(?:9|10|13)|x0*[9ad]);`;
/** From one text of a script to the next, in a sum or a list. */
const NEXT = String.raw`\\?["'\x60]\s*[+,]\s*\\?["'\x60]`;
/** The letters in one run; as they go on after a break; and as they go on in the next text. */
const RUN = /(?:[a-z\d+/=%]+|\\\/)*/iy;
const LINES = new RegExp(String.raw`(?:[a-z\d+/=%]+|\\\/|${BREAK})*`, 'iy');
const TEXTS = new RegExp(String.raw`(?:[a-z\d+/=%]+|\\\/|${BREAK}|${NEXT})*`, 'iy');
const NO_LETTERS = new RegExp(String.raw`${NEXT}|${BREAK}|\\`, 'gi');
/** All of them right, with or without the signs that fill up. */
const LETTERS = /^(?:[a-z\d+/]{4})*(?:[a-z\d+/]{2,3})?=*$/i;
/** What can stand behind the last letter or byte. Anything else says that they go on in a way that is not read here. */
const END = new RegExp(String.raw`$|[\s)<>]|\\?["'\x60](?!\s*\+)|,(?=\s)|${QUOTE}`, 'iy');
/** In a list of pictures to choose from: how large this one is. */
const SIZE = new RegExp(String.raw`\s+\d[\d.]*[wx]\s*(?:,|["'\x60]|\\["'\x60]|${QUOTE}|$)`, 'iy');
/** A picture that is written out byte by byte, by the quote it stands in, or in anything else; and what is no byte by itself. */
const BYTES: Readonly<Record<string, RegExp>> = { '"': /[^\s"]*/y, "'": /[^\s']*/y, '`': /[^\s`]*/y };
const BYTES_ELSE = new RegExp(String.raw`(?:[^\s"'\x60)&]+|(?!${QUOTE})&)*`, 'iy');
const NO_BYTE = /[\\\u0080-\uffff]|&#?\w+;/;

const takenAt = (pattern: RegExp, code: string, at: number): string | null => { pattern.lastIndex = at; return pattern.exec(code)?.[0] ?? null; };
const fromLetters = (letters: string): Uint8Array => Uint8Array.from(letters, (letter) => letter.charCodeAt(0));
const fromPercent = (text: string): string => text.replace(/%([\da-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));

/** The letters of a picture without anything between them, and what they say; one letter too many is less than a byte. */
const lettersOf = (written: string): string => fromPercent(written.replace(NO_LETTERS, '')).replace(/\s/g, '');
function fromBase64(letters: string): Uint8Array {
  const plain = /^[a-z\d+/]*/i.exec(letters)![0];
  return fromLetters(atob(plain.length % 4 === 1 ? plain.slice(0, -1) : plain));
}
const isWhole = (bytes: Uint8Array): boolean => [...picturePieces(bytes)].some(({ name }) => name === 'end');

/** The quote in front of a place, after any spaces; empty when there is none. */
function quoteBefore(code: string, at: number): string {
  let before = at - 1;
  while (/\s/.test(code[before] ?? '')) before -= 1;
  return QUOTE_BEFORE.exec(code.slice(Math.max(0, before - 9), before + 1))?.[0] ?? '';
}

/**
 * A picture as it stands in code, from `from` up to `to`: `head` in front of `bytes` as letters, and what its address says it is.
 * `all`: whether that is every byte of it. When not, they are the first ones, as far as they could be read.
 */
export interface WrittenPicture { from: number; to: number; head: string; said: string; bytes: Uint8Array; all: boolean }

/** Every picture in code. One whose letters are only put behind it elsewhere is none yet. */
export function* picturesWritten(code: string): Generator<WrittenPicture> {
  const heads = new RegExp(PICTURE);
  for (let match = heads.exec(code); match; match = heads.exec(code)) {
    const [head, said, more] = match as unknown as [string, string, string];
    const from = match.index;
    const start = from + head.length;
    const quote = quoteBefore(code, from);
    if (/;\s*base64$/i.test(more)) {
      const run = takenAt(RUN, code, start)!;
      const first = quote === '' || takenAt(SIZE, code, start + run.length) !== null ? run : takenAt(LINES, code, start)!;
      const to = start + first.length;
      // the rest of it can stand in the texts behind it: that is read as well, to tell what is in it, but it is no address by itself
      const written = isWhole(fromBase64(lettersOf(first))) ? first : takenAt(TEXTS, code, start)!;
      const letters = lettersOf(written);
      if (letters === '') continue;
      const all = written === first && takenAt(END, code, to) !== null && LETTERS.test(letters);
      yield { from, to, head, said, bytes: fromBase64(letters), all };
    } else if (/^svg/i.test(said)) {
      // a drawing that is written out: a picture in it stands in the code as any other
      yield { from, to: start, head, said, bytes: new Uint8Array(), all: false };
    } else {
      // the last one can belong to what is around it: a quote within a quote, or a list
      const written = takenAt(BYTES[quote] ?? BYTES_ELSE, code, start)!.replace(/[\\,]$/, '');
      const to = start + written.length;
      heads.lastIndex = to;
      if (written !== '') yield { from, to, head: `${head.slice(0, -1)};base64,`, said, bytes: fromLetters(fromPercent(written)), all: takenAt(END, code, to) !== null && !NO_BYTE.test(written) };
    }
  }
}

/** The pictures in code that still hold a note. */
function photosIn(code: string, tell: (at: number, text: string) => void): void {
  for (const { from, to, bytes } of picturesWritten(code)) if (holdsPhotoData(bytes)) tell(from, code.slice(from, to));
}

const short = (text: string): string => {
  const letters = [...text.slice(0, TEXT * 4).replace(/[\s\0]+/g, ' ').trim()];
  return letters.length > TEXT ? `${letters.slice(0, TEXT - 1).join('')}…` : letters.join('');
};

/** The flags of one part, each at most so many times, and the same thing on a line once. */
function listOf(part: FlagPart) {
  const found: FoundFlag[] = [];
  const count = new Map<RedFlag, number>();
  const seen = new Set<string>();
  return {
    found,
    tell(flag: RedFlag, line: number, whole: string): void {
      const text = short(whole);
      const same = `${flag} ${line} ${text}`;
      const before = count.get(flag) ?? 0;
      if (before >= MOST || seen.has(same)) return;
      seen.add(same);
      count.set(flag, before + 1);
      found.push({ flag, part, line, text });
    },
  };
}

/** What a text holds rather than does: addresses, photos and what cannot be read or seen. */
function contentsOf(code: string, tell: (flag: RedFlag, at: number, text: string) => void, addresses = ADDRESS): void {
  for (const { index, 0: text } of code.matchAll(addresses)) tell('address', index, text);
  hiddenIn(code, (at, text) => { tell('hidden', at, text); });
  const bare = code.replace(IN_CODE, (file) => '\0'.repeat(file.length));
  for (const { index, 0: text } of bare.matchAll(/[\w+/-]+/g)) if (text.length >= ENCODED) tell('encoded', index, text);
  for (const { index, 0: line } of bare.matchAll(/[^\r\n]+/g)) {
    if (line.length > LINE && line.replaceAll('\0', '').length > LINE) tell('long-line', index, line);
  }
  photosIn(code, (at, text) => { tell('photo-data', at, text); });
}

function codeFlags(part: 'html' | 'css' | 'js', code: string): FoundFlag[] {
  const { found, tell } = listOf(part);
  const starts = [0];
  for (const { index, 0: { length } } of code.matchAll(/\r\n|\r|\n/g)) starts.push(index + length);
  const lineOf = (at: number): number => {
    let [low, high] = [0, starts.length];
    while (high - low > 1) {
      const half = (low + high) >> 1;
      if (starts[half]! <= at) low = half;
      else high = half;
    }
    return low + 1;
  };
  const tellAt = (flag: RedFlag, at: number, text: string): void => tell(flag, lineOf(at), text);
  for (const { flag, pattern, inHtml } of RULES) {
    if (part === 'css' && inHtml) continue;
    for (const { index, 0: text } of code.matchAll(part === 'html' && inHtml ? inHtml : pattern)) tellAt(flag, index, text);
  }
  contentsOf(code, tellAt, part === 'html' ? ADDRESS_IN_HTML : ADDRESS);
  return found.sort((a, b) => a.line - b.line || RED_FLAGS.indexOf(a.flag) - RED_FLAGS.indexOf(b.flag));
}

/** Every text in the settings, whatever they look like. A title is no code, so only what it holds counts. */
function settingFlags(settings: unknown): FoundFlag[] {
  const { found, tell } = listOf('settings');
  if (!Array.isArray(settings)) return found;
  for (const [index, setting] of settings.entries()) {
    const left: unknown[] = [setting];
    while (left.length > 0) {
      const one = left.pop();
      if (typeof one === 'string') contentsOf(JSON.stringify(one), (flag, _, text) => { tell(flag, index + 1, text); });
      else if (typeof one === 'object' && one !== null) left.push(...Object.values(one).reverse());
    }
  }
  return found;
}

/** The photos in the texts, and what cannot be seen there, whatever those look like. A text is words to show, so nothing else of it counts. */
function textFlags(texts: unknown): FoundFlag[] {
  const { found, tell } = listOf('file');
  const all = Object.values(Object(texts) as object).flatMap((ofLanguage: unknown): unknown[] => Object.values(Object(ofLanguage) as object));
  for (const [index, text] of all.entries()) {
    if (typeof text !== 'string') continue;
    hiddenIn(text, (_, hidden) => { tell('hidden', index + 1, hidden); });
    photosIn(JSON.stringify(text), (_, photo) => { tell('photo-data', index + 1, photo); });
  }
  return found;
}

/**
 * Everything that stands out in a widget, part by part and line by line. It reads words, so whoever wants to can write around
 * it (`window['loc' + 'ation']`): what holds a widget back is the frame it runs in, and what it does shows when it is tried.
 */
export function redFlags(widget: Pick<WidgetFile, 'html' | 'css' | 'js' | 'settings'> & Partial<Pick<WidgetFile, 'texts'>>): FoundFlag[] {
  return [...codeFlags('html', widget.html), ...codeFlags('css', widget.css), ...codeFlags('js', widget.js), ...settingFlags(widget.settings), ...textFlags(widget.texts)];
}
