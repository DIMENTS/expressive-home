import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { woff2Info } from '../../src/files/woff2-check';
import { bytesOf, high, woff2Of } from '../helpers/file-bytes';

const [CMAP, HEAD, GLYF, LOCA, FVAR] = [0, 1, 10, 11, 47];
const change = (bytes: Uint8Array, at: number, value: readonly number[]): Uint8Array => { const copy = Uint8Array.from(bytes); copy.set(value, at); return copy; };

test('a font of the web is one, and says whether it can vary', () => {
  expect(woff2Info(woff2Of([CMAP, HEAD, GLYF, LOCA]))).toEqual({ variable: false });
  expect(woff2Info(woff2Of([CMAP, HEAD, GLYF, LOCA, FVAR]))).toEqual({ variable: true });
  // a table may also be written with its own name
  expect(woff2Info(woff2Of([CMAP, 'fvar', HEAD]))).toEqual({ variable: true });
  expect(woff2Info(woff2Of([CMAP, 'FVAR', 'any ']))).toEqual({ variable: false });
  for (const flavour of ['OTTO', 'true']) expect(woff2Info(woff2Of([CMAP], { flavour }))).toEqual({ variable: false });
  // bytes that stand somewhere in a larger piece of memory
  const large = bytesOf([1, 2, 3], woff2Of([CMAP, FVAR]), [4, 5]);
  expect(woff2Info(large.subarray(3, large.length - 2))).toEqual({ variable: true });
});

test('the font of the app itself passes', () => {
  const folder = '../../node_modules/@fontsource-variable/google-sans-flex/files/google-sans-flex-';
  for (const name of ['latin-wght-normal', 'latin-full-normal', 'math-rond-normal']) expect(woff2Info(readFileSync(new URL(`${folder}${name}.woff2`, import.meta.url)))).toEqual({ variable: true });
});

test('a wrong head, or a collection of fonts, is none', () => {
  const good = woff2Of([CMAP, HEAD]);
  for (const head of ['wOFF', 'OTTO', '\x89PNG', '\xff\xd8\xff\xe0']) expect(woff2Info(change(good, 0, [...bytesOf(head)]))).toBeNull();
  for (const flavour of ['ttcf', '\0\0\0\0', 'wOF2']) expect(woff2Info(woff2Of([CMAP, HEAD], { flavour }))).toBeNull();
  expect(woff2Info(new Uint8Array())).toBeNull();
});

test('a length that is not right is none: of the file, of what is packed, or of what comes after it', () => {
  const good = woff2Of([CMAP, HEAD, GLYF]);
  for (const length of [0, good.length - 1, good.length + 1, 2 ** 32 - 1]) expect(woff2Info(woff2Of([CMAP, HEAD, GLYF], { length }))).toBeNull();
  for (const packed of [0, 10, 40, 2 ** 32 - 1]) expect(woff2Info(change(good, 20, high(packed, 4)))).toBeNull();
  // something after the font that it does not speak of, or something it speaks of in another place
  const more = woff2Of([CMAP, HEAD], { tail: '<script>alert(1)</script>' });
  expect(woff2Info(more)).toBeNull();
  const from = more.length - 25;
  expect(woff2Info(change(change(more, 28, high(from, 4)), 32, high(25, 4)))).toEqual({ variable: false });
  expect(woff2Info(change(change(more, 40, high(from, 4)), 44, high(25, 4)))).toEqual({ variable: false });
  expect(woff2Info(change(change(more, 28, high(from - 4, 4)), 32, high(25, 4)))).toBeNull();
  expect(woff2Info(change(change(more, 28, high(from, 4)), 32, high(2 ** 32 - 1, 4)))).toBeNull();
});

test('cut off anywhere it is none', () => {
  const good = woff2Of([CMAP, HEAD, GLYF, LOCA, FVAR, 'any ']);
  for (let length = 0; length < good.length; length += 1) {
    expect(woff2Info(good.slice(0, length))).toBeNull();
    // also when its length was made to fit
    if (length > 12) expect(woff2Info(change(good.slice(0, length), 8, high(length, 4)))).toBeNull();
  }
});

test('from 1 up to 64 tables, and each of them has to be there', () => {
  expect(woff2Info(woff2Of([]))).toBeNull();
  expect(woff2Info(woff2Of(Array.from({ length: 64 }, () => CMAP)))).toEqual({ variable: false });
  expect(woff2Info(woff2Of(Array.from({ length: 65 }, () => CMAP)))).toBeNull();
  expect(woff2Info(woff2Of([CMAP], { more: 63 }))).toBeNull();
});

test('a number of a table that never ends, starts with nothing or is too large is none', () => {
  const good = woff2Of(['any ']);
  for (const number of [[0x80, 0x01], [0xff, 0xff, 0xff, 0xff, 0xff], [0x90, 0x80, 0x80, 0x80, 0x01]]) expect(woff2Info(change(good, 53, number))).toBeNull();
});
