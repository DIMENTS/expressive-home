import { describe, expect, test } from 'vitest';
import { checkFile } from '../../src/files/check';
import { FILE_LIMITS } from '../../src/files/limits';
import { cleanSvg } from '../../src/files/svg-clean';
import { bytesOf, cameraNote, chunk, exifSegment, gifOf, jpegOf, piece, pngOf, segment, webpLossless, webpLossy, webpWide, woff2Of } from '../helpers/file-bytes';

const PLACE = 'GPS 52.1';
const bytesFrom = (text: string): Uint8Array => new TextEncoder().encode(text);
const equal = (one: Uint8Array | undefined, other: Uint8Array): boolean => one !== undefined && Buffer.from(one).equals(Buffer.from(other));
/** The same file with bytes behind it, so that it is that long. */
const longer = (bytes: Uint8Array, length: number): Uint8Array => { const all = new Uint8Array(length); all.set(bytes); return all; };
const light = Buffer.alloc(2 + 6 * 24 * 16, 7).toString('base64');
const icon = cleanSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h20v20z"/></svg>')!;

describe('a photo', () => {
  test.each([
    ['image/jpeg', jpegOf(1920, 1080), jpegOf(480, 270)],
    ['image/png', pngOf(1080, 1920), pngOf(270, 480)],
    ['image/webp', webpLossy(1920, 1920), webpLossy(480, 480)],
    ['image/webp', webpLossless(3, 2), webpLossless(3, 2)],
    ['image/webp', webpWide(1600, 900, 0x20), webpLossy(480, 270)],
  ])('that was made well comes through as it is: %s', (type, whole, small) => {
    const checked = checkFile({ kind: 'photo', whole, small, light });
    if ('no' in checked) throw new Error(checked.no);
    expect(checked.type).toBe(type);
    expect([equal(checked.whole, whole), equal(checked.small, small)]).toEqual([true, true]);
  });

  test('says itself how large it is, and what comes with it does not have to be there', () => {
    const whole = jpegOf(1920, 1080);
    expect(checkFile({ kind: 'photo', whole })).toEqual({ type: 'image/jpeg', whole, width: 1920, height: 1080 });
  });

  test('comes in without where it was made, the small one too, also when the browser wrote a note into it itself', () => {
    const checked = checkFile({
      kind: 'photo', whole: jpegOf(1600, 900, { before: [exifSegment(cameraNote(1)), segment(0xe1, 'http://ns.adobe.com/xap/1.0/\0', PLACE)] }), small: pngOf(480, 270, [chunk('eXIf', cameraNote(1))]),
    });
    if ('no' in checked) throw new Error(checked.no);
    expect(equal(checked.whole, jpegOf(1600, 900))).toBe(true);
    expect(equal(checked.small, pngOf(480, 270))).toBe(true);
  });

  test.each([
    ['is wider than a photo may be', { whole: jpegOf(1921, 100) }],
    ['is higher than that', { whole: webpWide(100, 1921) }],
    ['would fill all the memory there is', { whole: pngOf(40_000, 40_000) }],
    ['moves', { whole: webpWide(640, 480, 0x02, [piece('ANMF', new Uint8Array(24))]) }],
    ['moves as a PNG', { whole: pngOf(640, 480, [chunk('acTL', [0, 0, 0, 2, 0, 0, 0, 0])]) }],
    ['is a GIF', { whole: gifOf(640, 480) }],
    ['still lies on its side', { whole: jpegOf(640, 480, { before: [exifSegment(cameraNote(6))] }) }],
    ['still lies on its side as a WebP', { whole: webpWide(640, 480, 0x08, [piece('EXIF', cameraNote(3, 'II'))]) }],
    ['is cut off', { whole: jpegOf(640, 480).subarray(0, -2) }],
    ['is empty', { whole: new Uint8Array() }],
    ['is a font', { whole: woff2Of([1]) }],
    ['is a drawing', { whole: bytesFrom(icon) }],
    ['is a page', { whole: bytesFrom('<!doctype html><script>alert(1)</script>') }],
    ['has a small one that is too large', { whole: jpegOf(1600, 900), small: jpegOf(481, 270) }],
    ['has a small one that is too high', { whole: jpegOf(1600, 900), small: jpegOf(270, 481) }],
    ['has a small one that lies on its side', { whole: jpegOf(1600, 900), small: jpegOf(480, 270, { before: [exifSegment(cameraNote(8))] }) }],
    ['has a small one that is no photo', { whole: jpegOf(1600, 900), small: bytesFrom(icon) }],
    ['has an empty small one', { whole: jpegOf(1600, 900), small: new Uint8Array() }],
    ['has a light map that is no base64', { whole: jpegOf(1600, 900), light: 'AAA*' }],
    ['has a light map that is cut off', { whole: jpegOf(1600, 900), light: 'AAAAA' }],
    ['has a light map of nothing', { whole: jpegOf(1600, 900), light: '' }],
    ['has a light map with more behind it', { whole: jpegOf(1600, 900), light: 'AAAA\n' }],
    ['has a light map that is too long', { whole: jpegOf(1600, 900), light: 'A'.repeat(FILE_LIMITS.light + 4) }],
  ])('that %s is none', (_name, file) => { expect(checkFile({ kind: 'photo', ...file })).toEqual({ no: 'kind' }); });

  test('that is too large is told so, as is one with a small one that is', () => {
    expect(checkFile({ kind: 'photo', whole: longer(jpegOf(640, 480), FILE_LIMITS.photo) })).toMatchObject({ type: 'image/jpeg' });
    expect(checkFile({ kind: 'photo', whole: longer(jpegOf(640, 480), FILE_LIMITS.photo + 1) })).toEqual({ no: 'too-big' });
    expect(checkFile({ kind: 'photo', whole: jpegOf(640, 480), small: longer(jpegOf(480, 270), FILE_LIMITS.small + 1) })).toEqual({ no: 'too-big' });
    expect(checkFile({ kind: 'photo', whole: jpegOf(640, 480), light: 'A'.repeat(FILE_LIMITS.light) })).toMatchObject({ type: 'image/jpeg' });
  });
});

describe('a font', () => {
  test('comes through as it is, and says whether it can become bolder by degrees', () => {
    const [plain, variable] = [woff2Of([1, 2]), woff2Of([1, 47])];
    expect(checkFile({ kind: 'font', whole: plain })).toEqual({ type: 'font/woff2', whole: plain });
    expect(checkFile({ kind: 'font', whole: variable })).toEqual({ type: 'font/woff2', whole: variable, variable: true });
  });

  test.each([
    ['begins as a picture', jpegOf(640, 480)],
    ['begins as a picture and goes on as a font', bytesOf([0xff, 0xd8, 0xff], woff2Of([1]).subarray(3))],
    ['is not packed for the web', bytesOf('\0\x01\0\0', new Uint8Array(100))],
    ['is cut off', woff2Of([1]).subarray(0, -3)],
    ['is empty', new Uint8Array()],
  ])('that %s is none', (_name, whole) => { expect(checkFile({ kind: 'font', whole })).toEqual({ no: 'kind' }); });

  test('may be larger than a photo, and not larger than a font', () => {
    expect(checkFile({ kind: 'font', whole: new Uint8Array(FILE_LIMITS.font) })).toEqual({ no: 'kind' });
    expect(checkFile({ kind: 'font', whole: new Uint8Array(FILE_LIMITS.font + 1) })).toEqual({ no: 'too-big' });
  });
});

describe('an icon', () => {
  test('that was cleaned comes through as it is', () => {
    expect(checkFile({ kind: 'icon', whole: bytesFrom(icon) })).toEqual({ type: 'image/svg+xml', whole: bytesFrom(icon) });
  });

  test.each([
    ['was not cleaned', bytesFrom(icon.replace('/></svg>', ' onload="alert(1)"/></svg>'))],
    ['has a script', bytesFrom(icon.replace('</svg>', '<script>alert(1)</script></svg>'))],
    ['only has a space too many', bytesFrom(icon.replace('/></svg>', ' /></svg>'))],
    ['has more behind it', bytesFrom(`${icon}\n`)],
    ['has a mark of its letters in front', bytesOf([0xef, 0xbb, 0xbf], bytesFrom(icon))],
    ['has letters that are none', bytesOf(bytesFrom(icon.slice(0, -6)), 0xff, '</svg>')],
    ['is written in two bytes a letter', Uint8Array.from([...`\ufeff${icon}`].flatMap((letter) => [letter.charCodeAt(0) & 255, letter.charCodeAt(0) >> 8]))],
    ['is a photo', jpegOf(24, 24)],
    ['is empty', new Uint8Array()],
  ])('that %s is none', (_name, whole) => { expect(checkFile({ kind: 'icon', whole })).toEqual({ no: 'kind' }); });

  test('that is too large is told so', () => {
    expect(checkFile({ kind: 'icon', whole: new Uint8Array(FILE_LIMITS.icon + 1).fill(32) })).toEqual({ no: 'too-big' });
  });
});

test('only a photo has a small one and a light map', () => {
  for (const file of [{ kind: 'font' as const, whole: woff2Of([1]) }, { kind: 'icon' as const, whole: bytesFrom(icon) }]) {
    expect(checkFile({ ...file, small: jpegOf(480, 270) })).toEqual({ no: 'kind' });
    expect(checkFile({ ...file, light })).toEqual({ no: 'kind' });
  }
});

test('a kind that does not exist is none', () => {
  for (const kind of ['film', 'constructor', '', undefined]) expect(checkFile({ kind: kind as 'photo', whole: jpegOf(640, 480) })).toEqual({ no: 'kind' });
});
