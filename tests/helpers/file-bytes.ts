// Small files made byte by byte, as a camera, a drawing program or a font maker would start them. There is nothing to see in
// them: only what a reader of heads looks at is right.

export type Part = string | number | readonly number[] | Uint8Array;

/** Everything after each other: a text as a byte for each letter, a number as one byte. */
export const bytesOf = (...parts: Part[]): Uint8Array => Uint8Array.from(parts.flatMap((part) => (typeof part === 'string' ? [...part].map((letter) => letter.charCodeAt(0)) : typeof part === 'number' ? [part] : [...part])));

const split = (value: number, count: number): number[] => Array.from({ length: count }, (_, at) => Math.floor(value / 256 ** at) % 256);
/** A number in so many bytes: the lowest first, or the highest first. */
export const low = (value: number, count: number): number[] => split(value, count);
export const high = (value: number, count: number): number[] => split(value, count).reverse();

/** What a camera notes in a photo: how it was held, and a place. `order`: II writes the lowest byte first, MM the highest. */
export function cameraNote(held: number, order: 'II' | 'MM' = 'MM', more: { type?: number; entries?: number; list?: number } = {}): Uint8Array {
  const number = order === 'II' ? low : high;
  return bytesOf(
    order, number(42, 2), number(more.list ?? 8, 4), number(more.entries ?? 2, 2),
    number(0x0110, 2), number(2, 2), number(4, 4), 'cam\0',
    number(0x0112, 2), number(more.type ?? 3, 2), number(1, 4), number(held, 2), [0, 0],
    number(0, 4), 'GPS 52.1',
  );
}

/** A note of a camera that says only how it was held. */
export const turnNote = (held: number, order: 'II' | 'MM' = 'MM'): Uint8Array => {
  const number = order === 'II' ? low : high;
  return bytesOf(order, number(42, 2), number(8, 4), number(1, 2), number(0x0112, 2), number(3, 2), number(1, 4), number(held, 2), [0, 0], number(0, 4));
};

/** One piece of a JPEG, with its length. */
export const segment = (marker: number, ...parts: Part[]): Uint8Array => { const inside = bytesOf(...parts); return bytesOf(0xff, marker, high(inside.length + 2, 2), inside); };
const frame = (width: number, height: number, marker = 0xc0): Uint8Array => segment(marker, 8, high(height, 2), high(width, 2), 3, [1, 0x22, 0], [2, 0x11, 1], [3, 0x11, 1]);

/** A table for reading the picture: three signs of one bit, as far as anybody counts them. */
export const table = segment(0xc4, [0, 3], new Uint8Array(15 + 3));

/** `before`: pieces before the one with the size. `marker`: c0 for a plain JPEG, c2 for one that gets sharper while it loads. */
export function jpegOf(width: number, height: number, { before = [], marker }: { before?: Uint8Array[]; marker?: number } = {}): Uint8Array {
  return bytesOf(0xff, 0xd8, segment(0xe0, 'JFIF\0', [1, 1, 0, 0, 1, 0, 1, 0, 0]), ...before, segment(0xdb, new Uint8Array(65)), frame(width, height, marker), table, segment(0xda, [3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0]), [1, 2, 3, 0xff, 0, 4], [0xff, 0xd9]);
}
export const exifSegment = (note: Uint8Array, ...more: Part[]): Uint8Array => segment(0xe1, 'Exif\0\0', note, ...more);

/** One piece of a PNG. Nobody here looks at the sum behind it. */
export const chunk = (name: string, ...parts: Part[]): Uint8Array => { const inside = bytesOf(...parts); return bytesOf(high(inside.length, 4), name, inside, [0, 0, 0, 0]); };
export function pngOf(width: number, height: number, more: Uint8Array[] = []): Uint8Array {
  return bytesOf([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], chunk('IHDR', high(width, 4), high(height, 4), [8, 6, 0, 0, 0]), ...more, chunk('IDAT', [1, 2, 3]), chunk('IEND'));
}

/** One piece of a WebP, filled up to an even length. */
export const piece = (name: string, ...parts: Part[]): Uint8Array => { const inside = bytesOf(...parts); return bytesOf(name, low(inside.length, 4), inside, inside.length % 2 ? [0] : []); };
const riff = (...pieces: Uint8Array[]): Uint8Array => { const inside = bytesOf('WEBP', ...pieces); return bytesOf('RIFF', low(inside.length, 4), inside); };
const lossy = (width: number, height: number): Uint8Array => piece('VP8 ', [0x50, 0, 0, 0x9d, 0x01, 0x2a], low(width, 2), low(height, 2), [1, 2, 3]);
export const webpLossy = (width: number, height: number): Uint8Array => riff(lossy(width, height));
export const webpLossless = (width: number, height: number): Uint8Array => riff(piece('VP8L', 0x2f, low((width - 1) + (height - 1) * 2 ** 14, 4), [1, 2]));
/** `flags`: 2 for one that moves, 8 when there is a note of a camera. */
export const webpWide = (width: number, height: number, flags = 0, more: Uint8Array[] = []): Uint8Array => riff(piece('VP8X', [flags, 0, 0, 0], low(width - 1, 3), low(height - 1, 3)), lossy(width % 0x4000, height % 0x4000), ...more);

/** One picture of a GIF, in so many blocks. */
export const gifPicture = (width: number, height: number, { left = 0, blocks = 1 } = {}): Uint8Array => bytesOf(0x2c, low(left, 2), [0, 0], low(width, 2), low(height, 2), 0x80, new Uint8Array(6), 2, ...Array.from({ length: blocks }, () => [2, 0x4c, 1]), 0);
export function gifOf(width: number, height: number, pictures: Uint8Array[] = [gifPicture(width, height)], end: Part = 0x3b): Uint8Array {
  return bytesOf('GIF89a', low(width, 2), low(height, 2), 0x91, [0, 0], new Uint8Array(12), [0x21, 0xff, 11], 'NETSCAPE2.0', [3, 1, 0, 0, 0], ...pictures, end);
}

/** A number as a font of the web writes it: seven bits a byte. */
const packed = (value: number): number[] => { const all = [value % 128]; for (let left = Math.floor(value / 128); left > 0; left = Math.floor(left / 128)) all.unshift(128 + (left % 128)); return all; };
/** `tables`: the number of a table everybody knows, or the four letters of any. */
export function woff2Of(tables: readonly (number | string)[], { flavour = '\0\x01\0\0', length, tail = [], more = 0 }: { flavour?: string; length?: number; tail?: Part; more?: number } = {}): Uint8Array {
  const list = bytesOf(...tables.map((table) => (typeof table === 'string' ? bytesOf(63, table, packed(300)) : bytesOf(table, packed(300), table === 10 || table === 11 ? packed(200) : []))));
  const inside = new Uint8Array(20).fill(7);
  const plain = 48 + list.length + inside.length;
  const after = bytesOf(tail);
  // what comes after it starts at a multiple of four
  const end = bytesOf(new Uint8Array(after.length ? (4 - (plain % 4)) % 4 : 0), after);
  return bytesOf('wOF2', flavour, high(length ?? plain + end.length, 4), high(tables.length + more, 2), [0, 0], high(5000, 4), high(inside.length, 4), new Uint8Array(24), list, inside, end);
}

/** One box of an AVIF, with its length. */
export const box = (name: string, ...parts: Part[]): Uint8Array => { const inside = bytesOf(...parts); return bytesOf(high(inside.length + 8, 4), name, inside); };
/** `items`: what lies in it beside each other, the picture itself as `av01`. */
export const avifOf = (...items: Uint8Array[]): Uint8Array => bytesOf(
  box('ftyp', 'avif', [0, 0, 0, 0], 'avifmif1'),
  box('meta', [0, 0, 0, 0], box('hdlr', [0, 0, 0, 0], 'pict'), box('iinf', [0, 0, 0, 0], high(items.length, 2), ...items)),
  box('mdat', [1, 2, 3, 4]),
);
export const avifItem = (kind: string, more: Part = '\0', version = 2): Uint8Array => box('infe', [version, 0, 0, 0], high(1, version === 2 ? 2 : 4), [0, 0], kind, more);
