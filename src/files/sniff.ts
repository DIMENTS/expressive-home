import { detectImageMime } from '../controls/camera-image';

// What somebody chose, by its first bytes. A name or a type that comes with it can say anything, so nobody asks for them.

/** `heic`: also AVIF, a photo in the same box; `font`: one that is not packed for the web; `other`: nothing for here. */
export type Sniffed = 'jpeg' | 'png' | 'webp' | 'gif' | 'heic' | 'svg' | 'woff2' | 'font' | 'other';

const PICTURES = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' } as const;
const FONTS: ReadonlySet<string> = new Set(['\0\x01\0\0', 'OTTO', 'true', 'ttcf', 'wOFF']);
const PHOTO_BRANDS: ReadonlySet<string> = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1', 'avif', 'avis']);
/** A drawing may begin with who made it and with what is allowed, but not with more than this. */
const HEAD = 64 * 1024;
const SPACE = /\s*/y;

/** Four bytes as letters. */
const letters = (bytes: Uint8Array, at: number): string => String.fromCharCode(...bytes.subarray(at, at + 4));

/** A box of the same kind as a film: only its brands say that it holds a photo. */
function photoInBox(bytes: Uint8Array): boolean {
  if (bytes.length < 16 || letters(bytes, 4) !== 'ftyp') return false;
  const end = Math.min(new DataView(bytes.buffer, bytes.byteOffset).getUint32(0), bytes.length, 256);
  // between the first brand and the others stands a version
  for (let at = 8; at + 4 <= end; at += 4) if (at !== 12 && PHOTO_BRANDS.has(letters(bytes, at))) return true;
  return false;
}

/** The first tag is that of a drawing, after what may stand before it. */
function drawing(bytes: Uint8Array): boolean {
  const text = new TextDecoder().decode(bytes.subarray(0, HEAD));
  for (let at = 0; ;) {
    SPACE.lastIndex = at;
    at += SPACE.exec(text)![0].length;
    const end = text.startsWith('<!--', at) ? '-->' : text.startsWith('<?', at) ? '?>' : null;
    if (end === null) return /^<(?:!doctype\s+svg|(?:[a-z][\w.-]*:)?svg)[\s/>]/i.test(text.slice(at, at + 100));
    const found = text.indexOf(end, at + 2);
    if (found < 0) return false;
    at = found + end.length;
  }
}

export function sniff(bytes: Uint8Array): Sniffed {
  const picture = detectImageMime(bytes);
  if (picture) return PICTURES[picture];
  const head = letters(bytes, 0);
  if (/^GIF8[79]a/.test(head + letters(bytes, 4))) return 'gif';
  if (head === 'wOF2') return 'woff2';
  if (FONTS.has(head)) return 'font';
  if (photoInBox(bytes)) return 'heic';
  return drawing(bytes) ? 'svg' : 'other';
}
