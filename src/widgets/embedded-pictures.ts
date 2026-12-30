import { sniff } from '../files/sniff';
import { holdsPhotoData, picturePieces, picturesWritten, turnIn, type WrittenPicture } from './flags';
import { crc32, toBase64, type WidgetFile } from './widget-file';

// The pictures that stand in the code of a widget itself, and the same widget without what a camera or a program noted in
// them. A photo that somebody pastes can say where it was made, and whoever shares the widget shares that too. Nothing is
// opened or drawn again: the notes are cut out, and every other byte stays as it was.

type PictureType = 'jpeg' | 'png' | 'webp' | 'gif' | 'avif' | 'svg';
/** `line` counts from 1; of the texts it is the number of the text. `place`: a note of a camera or a program is in it. */
export interface EmbeddedPicture { where: 'html' | 'css' | 'js' | 'text'; line: number; type: PictureType; place: boolean }

// ----- where they stand -----

/** What a picture is by its own bytes; when those say nothing, by its address. */
function typeOf({ bytes, said }: WrittenPicture): PictureType | null {
  const sniffed = sniff(bytes);
  if (sniffed === 'heic') return 'avif';
  if (sniffed !== 'other' && sniffed !== 'font' && sniffed !== 'woff2') return sniffed;
  const name = said.toLowerCase().replace(/^jpg$/, 'jpeg').replace(/\+xml$/, '');
  return (['jpeg', 'png', 'webp', 'gif', 'avif', 'svg'] as const).find((type) => type === name) ?? null;
}

/** Every text of a widget that can hold a picture. One in a language is no code, so it is read as code would have it: in quotes. */
function textsOf(widget: WidgetFile): { where: EmbeddedPicture['where']; code: string; line?: number }[] {
  const texts = Object.values(widget.texts).flatMap((all) => Object.values(all));
  return [...(['html', 'css', 'js'] as const).map((where) => ({ where, code: widget[where] })), ...texts.map((text, index) => ({ where: 'text' as const, code: JSON.stringify(text), line: index + 1 }))];
}

/** The pictures in a widget. Of one that cannot be read as a whole, `place` tells of what was read. */
export function picturesIn(widget: WidgetFile): EmbeddedPicture[] {
  return textsOf(widget).flatMap(({ where, code, line }) => {
    let [lines, at] = [1, 0];
    return [...picturesWritten(code)].flatMap((picture) => {
      for (; at < picture.from; at += 1) if (code[at] === '\n') lines += 1;
      const type = typeOf(picture);
      return type ? [{ where, line: line ?? lines, type, place: holdsPhotoData(picture.bytes) }] : [];
    });
  });
}

// ----- without their notes -----

function joined(parts: readonly (string | readonly number[] | Uint8Array)[]): Uint8Array {
  const all = parts.map((part) => (typeof part === 'string' ? Uint8Array.from(part, (letter) => letter.charCodeAt(0)) : part));
  const whole = new Uint8Array(all.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of all) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

/** What a camera, a program or a person wrote in a picture, by the name of its piece. */
const NOTES: ReadonlySet<string> = new Set(['e1', 'ed', 'fe', 'eXIf', 'iTXt', 'tEXt', 'zTXt', 'tIME', 'EXIF', 'XMP ', 'after']);

/** A note that only says how to turn the picture; without it a photo of a phone would lie on its side. */
const turnNote = (way: number): string => `MM\0\x2a\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0${String.fromCharCode(way)}\0\0\0\0\0\0`;
/** That note as a piece of each kind of picture. */
const TURNED: Readonly<Record<string, (note: string) => Uint8Array>> = {
  e1: (note) => joined([[0xff, 0xe1, 0, 8 + note.length], 'Exif\0\0', note]),
  eXIf(note) {
    const piece = joined([[0, 0, 0, note.length], 'eXIf', note, [0, 0, 0, 0]]);
    new DataView(piece.buffer).setUint32(8 + note.length, crc32(piece.subarray(4, 8 + note.length)));
    return piece;
  },
  EXIF: (note) => joined(['EXIF', [note.length, 0, 0, 0], note]),
};

/** That a WebP has a note of a camera, and one of a program. */
const HAS_NOTE = 0x08;
const HAS_NOTES = HAS_NOTE | 0x04;

/**
 * The same picture without its notes; null when there are none, or when it is no JPEG, PNG or WebP. Also of one that is not
 * whole: the rest of it can stand elsewhere, and then the parts would no longer fit together.
 */
function withoutNotes(bytes: Uint8Array): Uint8Array | null {
  const kept: Uint8Array[] = [];
  let [at, turned, whole] = [0, false, false];
  for (const { name, from, to, holds } of picturePieces(bytes)) {
    if (name === 'end') whole = true;
    const turn = Object.hasOwn(TURNED, name) ? turnIn(holds) : null;
    if (turn?.alone) turned = true;
    if (!NOTES.has(name) || turn?.alone) continue;
    kept.push(bytes.subarray(at, from));
    if (turn && turn.way > 1) {
      kept.push(TURNED[name]!(turnNote(turn.way)));
      turned = true;
    }
    at = to;
  }
  if (at === 0 || !whole) return null;
  const clean = joined([...kept, bytes.subarray(at)]);
  if (clean[0] === 0x52) {
    // a WebP says in front how long it is, and what is in it
    new DataView(clean.buffer).setUint32(4, clean.length - 8, true);
    if (String.fromCharCode(...clean.subarray(12, 16)) === 'VP8X') clean[20] = (clean[20]! & ~HAS_NOTES) | (turned ? HAS_NOTE : 0);
  }
  return clean;
}

/**
 * The widget with nothing left in its pictures of where, when or with what they were made, and how many had something of it;
 * the same widget when none had. A photo still says how it has to be turned. An AVIF is not taken apart, and neither is a
 * picture that is not whole: they stay letter for letter, and `picturesIn()` still tells what is in them.
 */
export function withoutPlaces(widget: WidgetFile): { widget: WidgetFile; cleaned: number } {
  let cleaned = 0;
  const cleanText = (code: string): string => {
    const kept: string[] = [];
    let at = 0;
    for (const { from, to, head, bytes, all } of picturesWritten(code)) {
      const clean = all ? withoutNotes(bytes) : null;
      if (!clean) continue;
      kept.push(code.slice(at, from), head, toBase64(clean));
      at = to;
      cleaned += 1;
    }
    return at === 0 ? code : [...kept, code.slice(at)].join('');
  };
  const texts = Object.fromEntries(Object.entries(widget.texts).map(([language, all]) => [language, Object.fromEntries(Object.entries(all).map(([key, text]) => [key, JSON.parse(cleanText(JSON.stringify(text))) as string]))]));
  const after = { ...widget, html: cleanText(widget.html), css: cleanText(widget.css), js: cleanText(widget.js), texts };
  return cleaned > 0 ? { widget: after, cleaned } : { widget, cleaned };
}
