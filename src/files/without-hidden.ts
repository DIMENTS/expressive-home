import { imageHead } from './image-head';

// A photo without everything that is not to be seen in it: where it was made and when, with which camera, a small picture of
// before it was cut, and what programs wrote about it. The picture itself is not opened, so every point of it stays as it
// was. Only the pieces that a browser needs to draw it are written again; what is in none of the lists here is not there
// afterwards. A needed piece that is longer than what it says makes it no photo: no program writes one, so something was
// put there. The colours a photo was made for may stay.

const letters = (bytes: Uint8Array, at: number, length = 4): string => String.fromCharCode(...bytes.subarray(at, at + length));

function joined(parts: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

/** How long the table is that begins at a place in a piece: how precise the picture is, or how to read it. */
const JPEG_TABLES: Readonly<Partial<Record<number, (piece: Uint8Array, at: number) => number>>> = {
  0xdb: (piece, at) => (piece[at]! < 0x10 ? 65 : 129),
  0xc4: (piece, at) => piece.subarray(at + 1, at + 17).reduce((sum, count) => sum + count, 17),
};
/** Whether the tables in a piece fill it to its last byte. */
function filled(piece: Uint8Array, length: (piece: Uint8Array, at: number) => number): boolean {
  let at = 4;
  while (at < piece.length) at += length(piece, at);
  return at === piece.length;
}
/** The most colours a point is made of. */
const MOST_COLOURS = 4;
const isSize = (marker: number): boolean => marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
/** What programs add: their own pieces, and remarks. */
const isAdded = (marker: number): boolean => (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
/** How often a photo may be drawn over itself to get sharper: each time costs a browser as much as all of it. */
const MOST_ROUNDS = 100;

/** Whether a piece is needed to draw the picture, and exactly as long as what it says. `size`: this may be the one with the size. */
function isNeeded(marker: number, piece: Uint8Array, size: boolean): boolean {
  const tables = JPEG_TABLES[marker];
  if (tables) return filled(piece, tables);
  // how often to begin anew
  if (marker === 0xdd) return piece.length === 6;
  return size && isSize(marker) && piece[9]! <= MOST_COLOURS && piece.length === 10 + 3 * piece[9]!;
}

/** Of what programs add only what says how to read the colours, and the first piece without its small picture. */
function jpegAdded(marker: number, piece: Uint8Array): Uint8Array[] {
  if (marker === 0xe0 && piece.length >= 18 && letters(piece, 4, 5) === 'JFIF\0') return [Uint8Array.of(0xff, 0xe0, 0, 16), piece.subarray(4, 16), Uint8Array.of(0, 0)];
  if (marker === 0xe2 && letters(piece, 4, 12) === 'ICC_PROFILE\0') return [piece];
  return marker === 0xee && piece.length === 16 && letters(piece, 4, 5) === 'Adobe' ? [piece] : [];
}

function jpeg(bytes: Uint8Array): Uint8Array[] | null {
  const kept = [bytes.subarray(0, 2)];
  for (let at = 2, rounds = 0; ;) {
    const marker = bytes[at + 1];
    if (bytes[at] !== 0xff || marker === undefined) return null;
    // the same byte again only fills up
    if (marker === 0xff) { at += 1; continue; }
    if (marker === 0xd9) return [...kept, bytes.subarray(at, at + 2)];
    const length = bytes[at + 2]! * 256 + bytes[at + 3]!;
    let end = at + 2 + length;
    if (!(length >= 2) || end > bytes.length) return null;
    const round = marker === 0xda;
    if (round) {
      rounds += 1;
      const colours = bytes[at + 4]!;
      if (colours > MOST_COLOURS || length !== 6 + 2 * colours) return null;
      // then the picture itself, up to the first sign that is not a part of it
      while (end < bytes.length && (bytes[end] !== 0xff || bytes[end + 1] === 0 || bytes[end + 1] === 0xff || (bytes[end + 1]! >= 0xd0 && bytes[end + 1]! <= 0xd7))) end += 1;
    }
    const piece = bytes.subarray(at, end);
    if (round || isNeeded(marker, piece, rounds === 0)) kept.push(piece);
    else if (isAdded(marker)) kept.push(...jpegAdded(marker, piece));
    else return null;
    if (rounds > MOST_ROUNDS) return null;
    at = end;
  }
}

/** What is needed to draw a PNG, and how long each may be. What shines through (tRNS) is as long as its list of colours. */
const PNG_NEEDED: ReadonlyMap<string, number> = new Map([
  ['IDAT', Infinity], ['iCCP', Infinity], ['PLTE', 3 * 256], ['cHRM', 32], ['gAMA', 4], ['sBIT', 4], ['cICP', 4], ['sRGB', 1], ['IEND', 0],
]);

function png(bytes: Uint8Array): Uint8Array[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kept = [bytes.subarray(0, 33)];
  // each colour of the list has a byte for how much shines through it; without a list it is one colour, of three numbers
  for (let at = 33, drawn = false, clear = 6; ;) {
    const length = view.getUint32(at);
    const end = at + 12 + length;
    const name = letters(bytes, at + 4);
    const most = name === 'tRNS' ? clear : PNG_NEEDED.get(name);
    if (most !== undefined && length > most) return null;
    if (name === 'IEND') return drawn ? [...kept, bytes.subarray(at, end)] : null;
    if (name === 'IDAT') drawn = true;
    if (name === 'PLTE') clear = length / 3;
    if (most !== undefined) kept.push(bytes.subarray(at, end));
    // a capital in front: whoever does not know it cannot draw the picture
    else if (name < 'a') return null;
    at = end;
  }
}

const WEBP_PICTURE: ReadonlySet<string> = new Set(['VP8 ', 'VP8L']);
const WEBP_NEEDED: ReadonlySet<string> = new Set(['ALPH', 'ICCP']);
/** That it has a note of a camera, and one of a program. */
const WEBP_NOTES = 0x08 | 0x04;

function riff(pieces: readonly Uint8Array[]): Uint8Array[] {
  const start = Uint8Array.from('RIFF\0\0\0\0WEBP', (letter) => letter.charCodeAt(0));
  new DataView(start.buffer).setUint32(4, 4 + pieces.reduce((sum, { length }) => sum + length, 0), true);
  return [start, ...pieces];
}

function webp(bytes: Uint8Array): Uint8Array[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const whole = 8 + view.getUint32(4, true);
  const kept: Uint8Array[] = [];
  const pictures: Uint8Array[] = [];
  for (let at = 12; at < whole;) {
    const name = letters(bytes, at);
    const end = at + 8 + view.getUint32(at + 4, true);
    const even = end + (end - at) % 2;
    // the byte that fills a piece up says nothing, so what stands there goes too
    const piece = (): Uint8Array => { const own = new Uint8Array(even - at); own.set(bytes.subarray(at, end)); return own; };
    if (name === 'VP8X') {
      if (at !== 12 || end - at !== 18) return null;
      const wide = piece();
      wide[8]! &= ~WEBP_NOTES;
      kept.push(wide);
    } else if (WEBP_PICTURE.has(name)) {
      pictures.push(piece());
      kept.push(...pictures.slice(-1));
    } else if (WEBP_NEEDED.has(name)) kept.push(piece());
    at = even;
  }
  if (pictures.length !== 1) return null;
  // what stands in front may not say another size than the picture has
  const [said, own] = [imageHead(bytes), imageHead(joined(riff(pictures)))];
  return own && said?.width === own.width && said.height === own.height ? riff(kept) : null;
}

/**
 * The same photo without anything hidden in it or behind it. Null for what is no whole JPEG, PNG or WebP, or moves. How a
 * photo has to be turned is hidden too: whoever takes that out has to look at it first (`imageHead`).
 */
export function withoutHidden(bytes: Uint8Array): Uint8Array | null {
  const head = imageHead(bytes);
  if (!head || head.moves || head.type === 'image/gif') return null;
  const parts = { 'image/jpeg': jpeg, 'image/png': png, 'image/webp': webp }[head.type](bytes);
  return parts && joined(parts);
}
