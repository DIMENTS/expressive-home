import { detectImageMime } from '../controls/camera-image';

// What a picture says of itself before anything opens it: how large it is, whether it moves, and whether it still lies on its
// side. Only the heads of its pieces are read. A small file can ask for more memory than a computer has.

export interface ImageHead { type: 'image/webp' | 'image/jpeg' | 'image/png' | 'image/gif'; width: number; height: number; moves: boolean; turned: boolean }
type Head = Omit<ImageHead, 'type'>;

/** A real picture never has so many pieces: one of 25 MB in blocks of 255 bytes, the smallest that are used, stays under it. */
const MOST_PIECES = 120_000;

/** Four bytes as letters. */
const letters = (view: DataView, at: number): string => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
/** A number of three bytes, the lowest first. */
const three = (view: DataView, at: number): number => view.getUint16(at, true) + view.getUint8(at + 2) * 65_536;

/** Whether the note of a camera says that the picture has to be turned or mirrored. A note that is broken says nothing. */
function turnedBy(view: DataView, from: number, to: number): boolean {
  const start = from + 6 <= to && letters(view, from) === 'Exif' ? from + 6 : from;
  if (start + 8 > to) return false;
  // II: the lowest byte first, MM: the highest
  const order = letters(view, start).slice(0, 2);
  if (order !== 'II' && order !== 'MM') return false;
  const short = (at: number): number => (at + 2 <= to ? view.getUint16(at, order === 'II') : 0);
  const list = start + view.getUint32(start + 4, order === 'II');
  if (short(start + 2) !== 42) return false;
  const count = short(list);
  for (let entry = list + 2, at = 0; at < count && entry + 12 <= to; at += 1, entry += 12) {
    if (short(entry) !== 0x0112) continue;
    const way = short(entry + 8);
    return short(entry + 2) === 3 && way >= 2 && way <= 8;
  }
  return false;
}

function jpeg(view: DataView): Head | null {
  let size: { width: number; height: number } | null = null;
  let turned = false;
  for (let at = 2, count = 0; count < MOST_PIECES; count += 1) {
    if (view.getUint8(at) !== 0xff) return null;
    const marker = view.getUint8(at + 1);
    // the same byte again fills up, and a few pieces are only their name
    if (marker === 0xff) { at += 1; continue; }
    at += 2;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker < 0xc0 || marker === 0xd8 || marker === 0xd9) return null;
    const length = view.getUint16(at);
    const end = at + length;
    if (length < 2 || end > view.byteLength) return null;
    // from here on it is the picture itself
    if (marker === 0xda) return size && { ...size, moves: false, turned };
    if (marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (size || length < 8) return null;
      size = { width: view.getUint16(at + 5), height: view.getUint16(at + 3) };
    }
    if (marker === 0xe1 && length >= 8 && letters(view, at + 2) === 'Exif') turned = turnedBy(view, at + 2, end) || turned;
    at = end;
  }
  return null;
}

function png(view: DataView): Head | null {
  if (view.getUint32(8) !== 13 || letters(view, 12) !== 'IHDR') return null;
  const head: Head = { width: view.getUint32(16), height: view.getUint32(20), moves: false, turned: false };
  for (let at = 33, count = 0; count < MOST_PIECES; count += 1) {
    const end = at + 12 + view.getUint32(at);
    const name = letters(view, at + 4);
    if (end > view.byteLength || name === 'IHDR') return null;
    if (name === 'IEND') return head;
    if (name === 'acTL') head.moves = true;
    if (name === 'eXIf') head.turned = turnedBy(view, at + 8, end - 4) || head.turned;
    at = end;
  }
  return null;
}

function webp(view: DataView): Head | null {
  const whole = 8 + view.getUint32(4, true);
  if (whole > view.byteLength) return null;
  let head: Head | null = null;
  for (let at = 12, count = 0; count < MOST_PIECES; count += 1) {
    if (at >= whole) return head;
    const name = letters(view, at);
    const length = view.getUint32(at + 4, true);
    const inside = at + 8;
    if (inside + length > whole) return null;
    if (!head) {
      // the first piece says how large all of it is
      if (name === 'VP8X' && length >= 10) head = { width: three(view, inside + 4) + 1, height: three(view, inside + 7) + 1, moves: (view.getUint8(inside) & 2) !== 0, turned: false };
      else if (name === 'VP8 ' && length >= 10 && three(view, inside + 3) === 0x2a019d) head = { width: view.getUint16(inside + 6, true) & 0x3fff, height: view.getUint16(inside + 8, true) & 0x3fff, moves: false, turned: false };
      else if (name === 'VP8L' && length >= 5 && view.getUint8(inside) === 0x2f) {
        const both = view.getUint32(inside + 1, true);
        head = { width: (both & 0x3fff) + 1, height: ((both >>> 14) & 0x3fff) + 1, moves: false, turned: false };
      } else return null;
    }
    if (name === 'ANIM' || name === 'ANMF') head.moves = true;
    if (name === 'EXIF') head.turned = turnedBy(view, inside, inside + length) || head.turned;
    at = inside + length + (length % 2);
  }
  return null;
}

function gif(view: DataView): Head | null {
  let count = 0;
  /** The place after a table of colours, when there is one. */
  const pastColours = (flags: number, at: number): number => at + (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  /** The place after a row of blocks, each with its length; an empty one is the last. */
  const pastBlocks = (from: number): number => {
    let at = from;
    for (; count < MOST_PIECES; count += 1) {
      const length = view.getUint8(at);
      at += length + 1;
      if (length === 0) return at;
    }
    return Infinity;
  };
  const head: Head = { width: view.getUint16(6, true), height: view.getUint16(8, true), moves: false, turned: false };
  let pictures = 0;
  for (let at = pastColours(view.getUint8(10), 13); count < MOST_PIECES; count += 1) {
    // some programs forget the byte that says it is done
    const kind = at === view.byteLength ? 0x3b : view.getUint8(at);
    if (kind === 0x3b) return pictures > 0 ? head : null;
    if (kind === 0x21) at = pastBlocks(at + 2);
    else if (kind === 0x2c) {
      pictures += 1;
      if (pictures > 1) return { ...head, moves: true };
      head.width = Math.max(head.width, view.getUint16(at + 1, true) + view.getUint16(at + 5, true));
      head.height = Math.max(head.height, view.getUint16(at + 3, true) + view.getUint16(at + 7, true));
      at = pastBlocks(pastColours(view.getUint8(at + 9), at + 10) + 1);
    } else return null;
  }
  return null;
}

/** Null for what is no picture of these four kinds, is cut off in its head, or goes on without an end. `turned`: it has to be turned to stand upright. */
export function imageHead(bytes: Uint8Array): ImageHead | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = detectImageMime(bytes) ?? (bytes.length > 12 && letters(view, 0) === 'GIF8' && ['7a', '9a'].includes(letters(view, 4).slice(0, 2)) ? 'image/gif' : null);
  if (!type) return null;
  try {
    const head = { 'image/jpeg': jpeg, 'image/png': png, 'image/webp': webp, 'image/gif': gif }[type](view);
    return head && head.width > 0 && head.height > 0 ? { type, ...head } : null;
  } catch (error) {
    // read past the end: the file is cut off
    if (error instanceof RangeError) return null;
    throw error;
  }
}
