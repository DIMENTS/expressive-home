import { describe, expect, test } from 'vitest';
import { imageHead } from '../../src/files/image-head';
import { FILE_LIMITS } from '../../src/files/limits';
import { busyFor } from '../helpers/busy-for';
import { bytesOf, cameraNote, chunk, exifSegment, gifOf, gifPicture, high, jpegOf, low, piece, pngOf, segment, webpLossless, webpLossy, webpWide } from '../helpers/file-bytes';

const still = { moves: false, turned: false };

describe('how large a picture is, from its head', () => {
  test('a JPEG, plain or one that gets sharper while it loads', () => {
    expect(imageHead(jpegOf(4032, 3024))).toEqual({ type: 'image/jpeg', width: 4032, height: 3024, ...still });
    expect(imageHead(jpegOf(300, 65_535, { marker: 0xc2 }))).toEqual({ type: 'image/jpeg', width: 300, height: 65_535, ...still });
    // there may be any number of the same byte before a piece
    const filled = jpegOf(40, 30, { before: [bytesOf([0xff, 0xff, 0xff], segment(0xfe, 'a remark'))] });
    expect(imageHead(filled)).toMatchObject({ width: 40, height: 30 });
  });

  test('a small picture inside the photo is not the photo', () => {
    const before = [exifSegment(cameraNote(1), jpegOf(160, 120)), segment(0xe2, 'MPF\0', jpegOf(320, 240)), segment(0xc4, new Uint8Array(8))];
    expect(imageHead(jpegOf(4032, 3024, { before }))).toEqual({ type: 'image/jpeg', width: 4032, height: 3024, ...still });
  });

  test('a PNG, the three kinds of WebP, and a GIF', () => {
    expect(imageHead(pngOf(1200, 70_000))).toEqual({ type: 'image/png', width: 1200, height: 70_000, ...still });
    expect(imageHead(webpLossy(1920, 1281))).toEqual({ type: 'image/webp', width: 1920, height: 1281, ...still });
    expect(imageHead(webpLossless(16_384, 9))).toEqual({ type: 'image/webp', width: 16_384, height: 9, ...still });
    expect(imageHead(webpWide(20_000, 300))).toEqual({ type: 'image/webp', width: 20_000, height: 300, ...still });
    expect(imageHead(gifOf(320, 200))).toEqual({ type: 'image/gif', width: 320, height: 200, ...still });
  });

  test('a GIF is as large as its first picture when that sticks out', () => {
    expect(imageHead(gifOf(1, 1, [gifPicture(60_000, 50_000, { left: 5 })]))).toMatchObject({ width: 60_005, height: 50_000 });
  });

  test('a photo of 40,000 by 40,000 is known to be too large before anything opens it', () => {
    for (const file of [jpegOf(40_000, 40_000), pngOf(40_000, 40_000), webpWide(40_000, 40_000), gifOf(40_000, 40_000)]) {
      expect(file.length).toBeLessThan(250);
      const { width, height } = imageHead(file)!;
      expect([width, height]).toEqual([40_000, 40_000]);
      expect(width * height).toBeGreaterThan(FILE_LIMITS.pixels);
    }
  });

  test('bytes that stand somewhere in a larger piece of memory', () => {
    for (const file of [jpegOf(40, 30, { before: [exifSegment(cameraNote(6))] }), pngOf(40, 30), webpWide(40, 30), gifOf(40, 30)]) {
      const large = bytesOf([1, 2, 3], file, [4, 5]);
      expect(imageHead(large.subarray(3, large.length - 2))).toEqual(imageHead(file));
    }
  });
});

describe('how the camera was held', () => {
  const held = (note: Uint8Array): boolean => imageHead(jpegOf(40, 30, { before: [exifSegment(note)] }))!.turned;

  test.each(['II', 'MM'] as const)('in both orders of bytes: %s', (order) => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((way) => held(cameraNote(way, order)))).toEqual([false, true, true, true, true, true, true, true]);
  });

  test('a note that is broken says nothing', () => {
    for (const way of [0, 9, 65_535]) expect(held(cameraNote(way))).toBe(false);
    expect(held(cameraNote(6, 'MM', { type: 4 }))).toBe(false);
    expect(held(cameraNote(6, 'MM', { list: 2 ** 32 - 1 }))).toBe(false);
    expect(held(cameraNote(6, 'MM', { list: 40 }))).toBe(false);
    // a list that says it is longer than it is
    expect(held(cameraNote(6, 'MM', { entries: 65_535 }))).toBe(true);
    expect(held(cameraNote(1, 'II', { entries: 65_535 }))).toBe(false);
    const good = cameraNote(6);
    for (const length of [0, 1, 4, 8, 9, 20, 30]) expect(held(good.slice(0, length))).toBe(false);
    expect(held(bytesOf('XX', good.slice(2)))).toBe(false);
    expect(held(bytesOf(good.slice(0, 2), [0, 43], good.slice(4)))).toBe(false);
  });

  test('of what follows the note itself nothing is read as if it was in it', () => {
    const note = cameraNote(6);
    expect(imageHead(jpegOf(40, 30, { before: [exifSegment(note.slice(0, 22)), segment(0xfe, note.slice(22))] }))!.turned).toBe(false);
  });

  test('after the size too, as long as the picture has not started; and in any of more notes', () => {
    const plain = jpegOf(40, 30);
    const start = plain.length - 22;
    expect([...plain.slice(start, start + 2)]).toEqual([0xff, 0xda]);
    expect(imageHead(bytesOf(plain.slice(0, start), exifSegment(cameraNote(3)), plain.slice(start)))!.turned).toBe(true);
    expect(imageHead(jpegOf(40, 30, { before: [exifSegment(cameraNote(1)), exifSegment(cameraNote(8))] }))!.turned).toBe(true);
  });

  test('in a PNG and in a WebP', () => {
    expect([1, 6].map((way) => imageHead(pngOf(40, 30, [chunk('eXIf', cameraNote(way))]))!.turned)).toEqual([false, true]);
    expect([1, 6].map((way) => imageHead(webpWide(40, 30, 8, [piece('EXIF', cameraNote(way, 'II'))]))!.turned)).toEqual([false, true]);
    expect(imageHead(webpWide(40, 30, 8, [piece('EXIF', 'Exif\0\0', cameraNote(6))]))!.turned).toBe(true);
  });
});

describe('whether it moves', () => {
  test('a GIF with a second picture, and not one in many blocks', () => {
    expect(imageHead(gifOf(40, 30, [gifPicture(40, 30, { blocks: 5000 })]))!.moves).toBe(false);
    expect(imageHead(gifOf(40, 30, [gifPicture(40, 30), bytesOf([0x21, 0xf9, 4, 0, 5, 0, 0, 0]), gifPicture(40, 30)]))!.moves).toBe(true);
  });

  test('a WebP that says so or that has the pieces, and a PNG with more pictures', () => {
    expect(imageHead(webpWide(40, 30, 2))!.moves).toBe(true);
    expect(imageHead(webpWide(40, 30, 0, [piece('ANIM', new Uint8Array(6))]))!.moves).toBe(true);
    expect(imageHead(webpWide(40, 30, 0, [piece('ANMF', new Uint8Array(16))]))!.moves).toBe(true);
    expect(imageHead(pngOf(40, 30, [chunk('acTL', high(8, 4), high(0, 4))]))!.moves).toBe(true);
  });
});

describe('what is no whole picture is none', () => {
  const pictures: [string, Uint8Array, number][] = [
    // of a JPEG only the head can tell: after it comes the picture itself, without a length
    ['jpeg', jpegOf(40, 30, { before: [exifSegment(cameraNote(6))] }), 8], ['png', pngOf(40, 30, [chunk('eXIf', cameraNote(6))]), 0], ['webp', webpWide(40, 30, 8, [piece('EXIF', cameraNote(6))]), 0],
    ['webp without more', webpLossy(40, 30), 0], ['webp without loss', webpLossless(40, 30), 0],
  ];
  test.each(pictures)('cut off anywhere: %s', (_, file, after) => {
    for (let length = 0; length < file.length - after; length += 1) expect(imageHead(file.slice(0, length))).toBeNull();
  });

  test('a GIF cut off anywhere too, only its last byte may be missing: some programs forget it', () => {
    const file = gifOf(40, 30);
    for (let length = 0; length < file.length - 1; length += 1) expect(imageHead(file.slice(0, length))).toBeNull();
    expect(imageHead(file.slice(0, -1))).toEqual(imageHead(file));
    expect(imageHead(gifOf(40, 30, []))).toBeNull();
    expect(imageHead(gifOf(40, 30, undefined, 0x44))).toBeNull();
  });

  test('a size of nothing, two sizes, or a head that is not the first', () => {
    for (const file of [jpegOf(0, 30), jpegOf(40, 0), pngOf(0, 30), pngOf(40, 0), webpLossy(0, 30), gifOf(0, 0, [gifPicture(0, 0)])]) expect(imageHead(file)).toBeNull();
    expect(imageHead(jpegOf(40, 30, { before: [segment(0xc2, 8, high(9, 2), high(9, 2), 1, [1, 0x11, 0])] }))).toBeNull();
    const png = pngOf(40, 30);
    expect(imageHead(pngOf(40, 30, [chunk('IHDR', high(9, 4), high(9, 4), [8, 6, 0, 0, 0])]))).toBeNull();
    expect(imageHead(bytesOf(png.slice(0, 8), chunk('tEXt', 'a'), png.slice(8)))).toBeNull();
    expect(imageHead(bytesOf(png.slice(0, 8), chunk('IHDR', high(9, 4)), png.slice(33)))).toBeNull();
    expect(imageHead(bytesOf('RIFF', low(20, 4), 'WEBP', piece('JUNK', new Uint8Array(8))))).toBeNull();
    expect(imageHead(bytesOf('RIFF', low(18, 4), 'WEBP', piece('VP8 ', new Uint8Array(6))))).toBeNull();
  });

  test('anything that is no picture', () => {
    for (const words of ['', 'GIF89', 'GIF88a and more of it', '<svg xmlns="http://www.w3.org/2000/svg"/>', 'BM and more of it, long enough']) expect(imageHead(bytesOf(words))).toBeNull();
    // both years of a GIF are one
    const gif = gifOf(40, 30);
    expect(imageHead(bytesOf('GIF87a', gif.slice(6)))).toEqual(imageHead(gif));
  });

  const LARGE = 25 * 1024 * 1024;
  const filled = (start: Uint8Array, one: Uint8Array): Uint8Array => {
    const large = new Uint8Array(LARGE);
    large.set(start);
    for (let at = start.length; at + one.length <= LARGE; at += one.length) large.set(one, at);
    return large;
  };
  const gif = gifOf(40, 30, [], []);
  test.each<[string, () => Uint8Array]>([
    ['a JPEG of only the byte before a piece', () => filled(bytesOf(0xff, 0xd8), Uint8Array.of(0xff))],
    ['a JPEG of only empty pieces', () => filled(bytesOf(0xff, 0xd8), segment(0xfe))],
    ['a JPEG of only pieces without a length', () => filled(bytesOf(0xff, 0xd8), Uint8Array.of(0xff, 0xd0))],
    ['a PNG of only empty pieces', () => filled(pngOf(40, 30).slice(0, 33), chunk('tEXt'))],
    ['a PNG with a piece that is longer than the file', () => filled(bytesOf(pngOf(40, 30).slice(0, 33), high(2 ** 32 - 1, 4), 'tEXt'), Uint8Array.of(0))],
    ['a WebP of only empty pieces', () => filled(bytesOf('RIFF', low(LARGE - 8, 4), 'WEBP', piece('VP8X', new Uint8Array(4), low(39, 3), low(29, 3))), piece('JUNK'))],
    ['a WebP with a piece that is longer than the file', () => filled(bytesOf('RIFF', low(LARGE - 8, 4), 'WEBP', 'VP8 ', low(2 ** 32 - 1, 4)), Uint8Array.of(0))],
    ['a GIF of blocks of one byte', () => filled(bytesOf(gif, gifPicture(40, 30).slice(0, 17)), Uint8Array.of(1, 1))],
    ['a GIF of only empty remarks', () => filled(gif, Uint8Array.of(0x21, 0xfe, 0))],
  ])('25 MB that goes on and on is given up within 50 ms: %s', (_, make) => {
    const file = make();
    expect(imageHead(file)).toBeNull();
    expect(busyFor(() => imageHead(file), 50)).toBeLessThan(50);
  });

  test('a real picture of 25 MB does pass', () => {
    const long = new Uint8Array(256).fill(1);
    long[0] = 255;
    const start = bytesOf(gif, gifPicture(40, 30).slice(0, 17));
    const last = filled(start, long);
    last.set([0, 0x3b], start.length + Math.floor((LARGE - start.length) / 256) * 256);
    expect(imageHead(last)).toMatchObject({ width: 40, height: 30, moves: false });
    const parts = new Array<Uint8Array>(3000).fill(chunk('IDAT', new Uint8Array(8192)));
    const head = pngOf(40, 30).slice(0, 33);
    const png = new Uint8Array(head.length + parts.length * parts[0]!.length + 12);
    png.set(head);
    parts.forEach((part, at) => png.set(part, head.length + at * part.length));
    png.set(chunk('IEND'), png.length - 12);
    expect(imageHead(png)).toMatchObject({ width: 40, height: 30 });
  });
});
