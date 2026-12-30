import { describe, expect, test } from 'vitest';
import { imageHead } from '../../src/files/image-head';
import { withoutHidden } from '../../src/files/without-hidden';
import { busyFor } from '../helpers/busy-for';
import { bytesOf, cameraNote, chunk, exifSegment, gifOf, high, jpegOf, low, piece, pngOf, segment, table, webpLossless, webpLossy, webpWide, woff2Of } from '../helpers/file-bytes';

/** What nobody may find in a photo of the house. */
const PLACE = 'GPS 52.1';
const XMP = 'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>GPS 52.1</x:xmpmeta>';
const text = (bytes: Uint8Array | null): string => String.fromCharCode(...(bytes ?? []));
const same = (one: Uint8Array | null, other: Uint8Array): boolean => one !== null && Buffer.from(one).equals(Buffer.from(other));

describe('a JPEG', () => {
  const profile = segment(0xe2, 'ICC_PROFILE\0', [1, 1], 'colours');
  const adobe = segment(0xee, 'Adobe', [0, 100, 0, 0, 0, 0, 1]);

  test.each([
    ['the note of the camera', exifSegment(cameraNote(1))],
    ['what a program wrote about it', segment(0xe1, XMP)],
    ['more of that', segment(0xe1, 'http://ns.adobe.com/xmp/extension/\0', PLACE)],
    ['what a newspaper wrote about it', segment(0xed, 'Photoshop 3.0\0', '8BIM', PLACE)],
    ['a remark', segment(0xfe, PLACE)],
    ['a second picture', segment(0xe2, 'MPF\0', PLACE)],
    ['a small picture of its own', segment(0xe0, 'JFXX\0', 0x10, PLACE)],
    ['something nobody knows', segment(0xeb, PLACE)],
    ['something that only looks like the colours', segment(0xe2, 'ICC_PROFILE', PLACE)],
    ['something that only looks like how the colours are kept', segment(0xee, 'Adobe', PLACE, PLACE)],
  ])('comes back without %s, and otherwise the same', (_name, hidden) => {
    const plain = jpegOf(640, 480, { before: [profile, adobe] });
    const made = withoutHidden(jpegOf(640, 480, { before: [hidden, profile, adobe, hidden] }));
    expect(text(made)).not.toContain('52.1');
    expect(same(made, plain)).toBe(true);
    expect(imageHead(made!)).toEqual(imageHead(plain));
  });

  test('without the small picture that can stand in its first piece', () => {
    const [start, rest] = [jpegOf(640, 480).subarray(0, 2), jpegOf(640, 480).subarray(20)];
    const small = segment(0xe0, 'JFIF\0', [1, 1, 0, 0, 1, 0, 1, 2, 1], [1, 2, 3, 4, 5, 6]);
    expect(same(withoutHidden(bytesOf(start, small, rest)), jpegOf(640, 480))).toBe(true);
  });

  test('without what comes after it, such as a second photo or a film', () => {
    expect(same(withoutHidden(bytesOf(jpegOf(640, 480), exifSegment(cameraNote(1)), 'ftypmp42', PLACE)), jpegOf(640, 480))).toBe(true);
  });

  test('one that gets sharper while it loads keeps all of its rounds, and nothing between them', () => {
    const round = bytesOf(table, segment(0xda, [1, 1, 0, 1, 5, 0]), [9, 0xff, 0, 8, 0xff, 0xd3, 7]);
    const first = jpegOf(640, 480, { marker: 0xc2 }).subarray(0, -2);
    const made = withoutHidden(bytesOf(first, round, segment(0xfe, PLACE), exifSegment(cameraNote(1)), round, [0xff, 0xd9]));
    expect(same(made, bytesOf(first, round, round, [0xff, 0xd9]))).toBe(true);
  });

  test('one that is drawn over itself more than any program does is none: a browser would be busy with it for ever', () => {
    const rounds = (count: number): Uint8Array => bytesOf(jpegOf(640, 480, { marker: 0xc2 }).subarray(0, -2), ...Array.from({ length: count - 1 }, () => segment(0xda, [1, 1, 0, 1, 5, 0])), [0xff, 0xd9]);
    expect(same(withoutHidden(rounds(100)), rounds(100))).toBe(true);
    expect(withoutHidden(rounds(101))).toBeNull();
  });

  test('that is clean already stays as it is, also with bytes before a piece that say nothing', () => {
    const plain = jpegOf(640, 480, { before: [segment(0xdd, [0, 8])] });
    expect(same(withoutHidden(plain), plain)).toBe(true);
    expect(same(withoutHidden(bytesOf(plain.subarray(0, 2), 0xff, 0xff, plain.subarray(2))), plain)).toBe(true);
  });

  test.each([
    ['has no end', jpegOf(640, 480).subarray(0, -2)],
    ['stops in a piece', jpegOf(640, 480).subarray(0, 60)],
    ['stops after its picture began', bytesOf(jpegOf(640, 480).subarray(0, -2), 0xff)],
    ['has a piece longer than the file', bytesOf([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff], jpegOf(640, 480).subarray(2))],
    ['has a piece without a length', bytesOf([0xff, 0xd8, 0xff, 0xe1, 0, 0], jpegOf(640, 480).subarray(2))],
    ['has no picture', bytesOf([0xff, 0xd8], segment(0xe0, 'JFIF\0', new Uint8Array(9)), segment(0xc0, new Uint8Array(15)), [0xff, 0xd9])],
    ['begins again', bytesOf(jpegOf(640, 480).subarray(0, -2), jpegOf(640, 480))],
    ['says another size later', bytesOf(jpegOf(640, 480).subarray(0, -2), segment(0xc0, 8, high(40_000, 2), high(40_000, 2), 3, new Uint8Array(9)), [0xff, 0xd9])],
    ['says how high it is only at the end', bytesOf(jpegOf(640, 480).subarray(0, -2), segment(0xdc, high(40_000, 2)), [0xff, 0xd9])],
  ])('is none when it %s', (_name, bytes) => { expect(withoutHidden(bytes)).toBeNull(); });

  test('keeps the pieces it is drawn with, however many tables there are in one', () => {
    const plain = jpegOf(640, 480, { before: [segment(0xdb, 0, new Uint8Array(64), 0x11, new Uint8Array(128)), segment(0xc4, table.subarray(4), table.subarray(4)), segment(0xdd, [0, 8])] });
    expect(same(withoutHidden(plain), plain)).toBe(true);
  });

  test.each([
    ['a table of the colours', segment(0xdb, new Uint8Array(65), PLACE)],
    ['a table that says it is of another kind', segment(0xdb, 0x20, new Uint8Array(192), PLACE)],
    ['a table for reading it', segment(0xc4, table.subarray(4), PLACE)],
    ['how often it begins anew', segment(0xdd, [0, 8], PLACE)],
    ['a table that no browser reads', segment(0xcc, [0, 1], PLACE)],
  ])('is none when something is written behind %s', (_name, hidden) => { expect(withoutHidden(jpegOf(640, 480, { before: [hidden] }))).toBeNull(); });

  test('is none when something is written behind its size, or behind what a round is of', () => {
    const start = [[0xff, 0xd8], segment(0xdb, new Uint8Array(65))] as const;
    const size = [8, high(480, 2), high(640, 2), 1, [1, 0x11, 0]] as const;
    const round = [1, [1, 0], [0, 0x3f, 0]] as const;
    const made = (one: Uint8Array, other: Uint8Array): Uint8Array => bytesOf(...start, one, table, other, [1, 2, 3], [0xff, 0xd9]);
    const plain = made(segment(0xc0, ...size), segment(0xda, ...round));
    expect(same(withoutHidden(plain), plain)).toBe(true);
    expect(withoutHidden(made(segment(0xc0, ...size, PLACE), segment(0xda, ...round)))).toBeNull();
    expect(withoutHidden(made(segment(0xc0, ...size), segment(0xda, ...round, PLACE)))).toBeNull();
    // nor in more colours than a picture has
    expect(withoutHidden(made(segment(0xc0, ...size.slice(0, 3), 5, PLACE, new Uint8Array(7)), segment(0xda, ...round)))).toBeNull();
    expect(withoutHidden(made(segment(0xc0, ...size), segment(0xda, 5, PLACE, [0, 0], [0, 0x3f, 0])))).toBeNull();
  });
});

describe('a PNG', () => {
  const colours = [chunk('gAMA', high(45_455, 4)), chunk('iCCP', 'sRGB\0\0', 'colours'), chunk('PLTE', [1, 2, 3]), chunk('tRNS', [0])];

  test.each([
    ['the note of the camera', chunk('eXIf', cameraNote(1))],
    ['a text', chunk('tEXt', 'Comment\0', PLACE)],
    ['a packed text', chunk('zTXt', 'Comment\0\0', PLACE)],
    ['a text in another language', chunk('iTXt', 'XML:com.adobe.xmp\0\0\0\0\0', PLACE)],
    ['when it was made', chunk('tIME', [7, 234, 12, 21, 1, 1, 1])],
    ['something of one program', chunk('prVt', PLACE)],
  ])('comes back without %s, and otherwise the same', (_name, hidden) => {
    const made = withoutHidden(pngOf(640, 480, [hidden, ...colours, hidden]));
    expect(same(made, pngOf(640, 480, colours))).toBe(true);
  });

  test('without what comes after it', () => {
    expect(same(withoutHidden(bytesOf(pngOf(640, 480), PLACE)), pngOf(640, 480))).toBe(true);
  });

  test.each([
    ['has no end', pngOf(640, 480).subarray(0, -12)],
    ['stops in a piece', pngOf(640, 480).subarray(0, -14)],
    ['has a piece longer than the file', pngOf(640, 480, [bytesOf([0xff, 0xff, 0xff, 0xff], 'tEXt')])],
    ['has a piece that has to be understood and is not known', pngOf(640, 480, [chunk('ABCD', [1])])],
    ['has no picture', bytesOf(pngOf(640, 480).subarray(0, 33), chunk('IEND'))],
    ['says its size twice', pngOf(640, 480, [chunk('IHDR', high(9000, 4), high(9000, 4), [8, 6, 0, 0, 0])])],
    ['moves', pngOf(640, 480, [chunk('acTL', [0, 0, 0, 2, 0, 0, 0, 0])])],
  ])('is none when it %s', (_name, bytes) => { expect(withoutHidden(bytes)).toBeNull(); });
});

describe('the small pieces of a PNG', () => {
  const list = chunk('PLTE', new Uint8Array(3 * 200));

  test.each([
    ['where its colours lie', [chunk('cHRM', new Uint8Array(32))]],
    ['how bright it is, and which colours it is in', [chunk('gAMA', high(45_455, 4)), chunk('sRGB', 0), chunk('cICP', [1, 13, 0, 1])]],
    ['how precise it was', [chunk('sBIT', [8, 8, 8, 8])]],
    ['how much shines through one colour', [chunk('tRNS', new Uint8Array(6))]],
    ['how much shines through each colour of its list', [list, chunk('tRNS', new Uint8Array(200))]],
  ])('stay as they are: %s', (_name, more) => {
    expect(same(withoutHidden(pngOf(640, 480, more)), pngOf(640, 480, more))).toBe(true);
  });

  test.each([
    ['its end', bytesOf(pngOf(640, 480).subarray(0, -12), chunk('IEND', PLACE))],
    ['where its colours lie', pngOf(640, 480, [chunk('cHRM', new Uint8Array(32), PLACE)])],
    ['how bright it is', pngOf(640, 480, [chunk('gAMA', high(45_455, 4), PLACE)])],
    ['which colours it is in', pngOf(640, 480, [chunk('sRGB', 0, PLACE)])],
    ['which colours of a film it is in', pngOf(640, 480, [chunk('cICP', [1, 13, 0, 1], PLACE)])],
    ['how precise it was', pngOf(640, 480, [chunk('sBIT', [8, 8, 8, 8], PLACE)])],
    ['how much shines through one colour', pngOf(640, 480, [chunk('tRNS', PLACE)])],
    ['how much shines through each colour of its list', pngOf(640, 480, [list, chunk('tRNS', new Uint8Array(200), PLACE)])],
    ['the longest list of colours', pngOf(640, 480, [chunk('PLTE', new Uint8Array(3 * 256), PLACE)])],
  ])('make it none when something is written behind them: %s', (_name, bytes) => { expect(withoutHidden(bytes)).toBeNull(); });
});

describe('a WebP', () => {
  const profile = piece('ICCP', 'colours');
  /** The same picture with the pieces for the colours before it, as they should stand. */
  const wide = (flags: number, before: Uint8Array[], after: Uint8Array[] = []): Uint8Array => {
    const whole = webpWide(640, 480, flags);
    const inside = bytesOf(whole.subarray(8, 30), ...before, whole.subarray(30), ...after);
    return bytesOf('RIFF', low(inside.length, 4), inside);
  };

  test.each([
    ['the note of the camera', 0x08, piece('EXIF', cameraNote(1))],
    ['what a program wrote about it', 0x04, piece('XMP ', XMP)],
    ['something nobody knows', 0, piece('abcd', PLACE)],
  ])('comes back without %s, does not say that it has it, and is otherwise the same', (_name, flag, hidden) => {
    const made = withoutHidden(wide(0x30 | flag, [profile, piece('ALPH', [1, 2, 3])], [hidden, hidden]));
    expect(same(made, wide(0x30, [profile, piece('ALPH', [1, 2, 3])]))).toBe(true);
    expect(imageHead(made!)).toMatchObject({ width: 640, height: 480 });
  });

  test('without what comes after it, and without anything in the byte that fills a piece up', () => {
    expect(same(withoutHidden(bytesOf(webpLossy(640, 480), PLACE)), webpLossy(640, 480))).toBe(true);
    // its picture is 13 bytes long, so one more fills it up
    const plain = webpLossy(640, 480);
    expect(same(withoutHidden(Uint8Array.from(plain, (byte, at) => (at === plain.length - 1 ? 77 : byte))), plain)).toBe(true);
  });

  test('of the two short kinds stays as it is', () => {
    for (const plain of [webpLossy(640, 480), webpLossless(640, 480), wide(0x20, [profile])]) expect(same(withoutHidden(plain), plain)).toBe(true);
  });

  test.each([
    ['is cut off', webpLossy(640, 480).subarray(0, -4)],
    ['has a piece longer than the file', wide(0, [], [bytesOf('EXIF', [0xff, 0xff, 0xff, 0xff])])],
    ['has no picture', bytesOf('RIFF', low(22, 4), 'WEBP', piece('VP8X', [0, 0, 0, 0], low(639, 3), low(479, 3)))],
    ['says twice how large it is', wide(0, [webpWide(640, 480).subarray(12, 30)])],
    ['hides something in what says how large it is', bytesOf('RIFF', low(4 + 8 + 18 + 22, 4), 'WEBP', piece('VP8X', [0, 0, 0, 0], low(639, 3), low(479, 3), PLACE), webpLossy(640, 480).subarray(12))],
    ['has two pictures', wide(0, [], [webpLossy(640, 480).subarray(12)])],
    ['says another size than its picture has', bytesOf('RIFF', low(22 + webpLossy(1, 1).length - 12, 4), 'WEBP', piece('VP8X', [0, 0, 0, 0], low(639, 3), low(479, 3)), webpLossy(9000, 9000).subarray(12))],
    ['moves', wide(0x02, [piece('ANIM', new Uint8Array(6))])],
    ['only says that it moves', wide(0x02, [])],
    ['moves without saying so', wide(0, [], [piece('ANMF', new Uint8Array(24))])],
  ])('is none when it %s', (_name, bytes) => { expect(withoutHidden(bytes)).toBeNull(); });
});

test('what is no photo is none', () => {
  for (const bytes of [new Uint8Array(), bytesOf('<svg/>'), gifOf(10, 10), woff2Of([1]), new Uint8Array(1000)]) expect(withoutHidden(bytes)).toBeNull();
});

test('a view on a part of other bytes is read from its own beginning', () => {
  const all = bytesOf(PLACE, jpegOf(640, 480, { before: [exifSegment(cameraNote(1))] }), PLACE);
  expect(same(withoutHidden(all.subarray(PLACE.length, all.length - PLACE.length)), jpegOf(640, 480))).toBe(true);
});

test('what was made to keep it busy is done within 50 ms', () => {
  const much = 1024 * 1024;
  const start = jpegOf(640, 480).subarray(0, -2);
  const many = (bytes: Uint8Array, count: number): Uint8Array => Uint8Array.from({ length: bytes.length * count }, (_, at) => bytes[at % bytes.length]!);
  const cases: [string, Uint8Array][] = [
    ['a picture of nothing but signs that are none', bytesOf(start, many(bytesOf(0xff, 0), much / 2), [0xff, 0xd9])],
    ['a picture of nothing but signs that begin one', bytesOf(start, new Uint8Array(much).fill(0xff))],
    ['very many empty pieces', bytesOf([0xff, 0xd8], many(segment(0xfe), much / 4), start.subarray(2), [0xff, 0xd9])],
    ['very many tables', jpegOf(640, 480, { before: [many(segment(0xc4, many(bytesOf(0, new Uint8Array(16)), 3800)), 16)] })],
    ['very many rounds', bytesOf(start, many(segment(0xda, [1, 1, 0, 1, 5, 0]), much / 10), [0xff, 0xd9])],
    ['very many empty texts', pngOf(640, 480, [many(chunk('tEXt'), much / 12)])],
    ['very many empty pieces in a WebP', bytesOf('RIFF', low(4 + much, 4), 'WEBP', many(piece('abcd'), much / 8))],
    ['one very long piece', bytesOf('RIFF', low(0xffffffff, 4), 'WEBP', piece('EXIF'), new Uint8Array(much))],
  ];
  for (const [name, bytes] of cases) expect(busyFor(() => withoutHidden(bytes), 50), name).toBeLessThan(50);
});
