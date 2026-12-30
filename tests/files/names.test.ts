import { expect, test } from 'vitest';
import { FILE_LIMITS } from '../../src/files/limits';
import { freeName, isFileName, nameFrom, takenNames } from '../../src/files/names';
import type { StoredFile } from '../../src/files/types';

const stored = (name: string, aliases: string[] = []): StoredFile => ({
  id: '0123456789abcdef0123456789abcdef', name, aliases, kind: 'photo', type: 'image/webp', bytes: 1, small: 0, light: false,
  added: '2026-01-01T00:00:00.000Z', hash: '', seal: '', by: '', from: 'house',
});

test.each(['a', 'avondmeer', 'img-2041', 'a-', 'a'.repeat(FILE_LIMITS.name)])('a name of a file: %s', (name) => {
  expect(isFileName(name)).toBe(true);
});

test.each(['', 'Avond', '2041', '-a', 'a_b', 'a b', 'a.b', '../x', 'é', 'a\n', 'a'.repeat(FILE_LIMITS.name + 1), null, 7, ['a']])('not a name of a file: %j', (name) => {
  expect(isFileName(name)).toBe(false);
});

test.each([
  ['IMG_2041.HEIC', 'img-2041'],
  ['Avondmeer.jpeg', 'avondmeer'],
  ['Retro Letter (v2).woff2', 'retro-letter-v2'],
  ['zomer.2026.final.png', 'zomer-2026-final'],
  ['Mr. Bean', 'mr-bean'],
  ['Café à la Crème.jpg', 'cafe-a-la-creme'],
  // accents as separate marks, as a Mac writes them
  ['Cre\u0300me.jpg', 'creme'],
  ['Straße.png', 'strasse'],
  ['Blåbær på Ærø.webp', 'blabaer-pa-aero'],
  ['ǾRSTED.JPG', 'orsted'],
  ['--maan--.svg', 'maan'],
])('the name comes from the name of the file: %s', (filename, name) => {
  expect(nameFrom(filename, 'foto')).toBe(name);
});

test.each([
  ['2041.jpg', 'foto-2041'],
  ['20261221_183012.jpg', 'foto-20261221-183012'],
  ['夕焼け.jpg', 'foto'],
  ['Закат 2.jpg', 'foto-2'],
  ['.jpg', 'foto'],
  ['___.png', 'foto'],
  ['', 'foto'],
])('where no letter comes first the word given does: %s', (filename, name) => {
  expect(nameFrom(filename, 'foto')).toBe(name);
});

test('a name is cut where it is too long, and never ends in a dash for it', () => {
  expect(nameFrom(`${'a'.repeat(200)}.jpg`, 'foto')).toBe('a'.repeat(FILE_LIMITS.name));
  expect(nameFrom(`${'a'.repeat(FILE_LIMITS.name - 1)} b.jpg`, 'foto')).toBe('a'.repeat(FILE_LIMITS.name - 1));
  expect(nameFrom(`${'1'.repeat(200)}.jpg`, 'foto')).toBe(`foto-${'1'.repeat(FILE_LIMITS.name - 5)}`);
});

test('taken is every name, and every one a file had before', () => {
  expect(takenNames({ files: [stored('avondmeer', ['meer', 'img-2041']), stored('strand')] })).toEqual(new Set(['avondmeer', 'meer', 'img-2041', 'strand']));
  expect(takenNames({ files: [] })).toEqual(new Set());
});

test('a name that is free stays as it is, any other gets the first number that is free', () => {
  expect(freeName('zonnestraal', new Set())).toBe('zonnestraal');
  expect(freeName('zonnestraal', new Set(['zonnestraal']))).toBe('zonnestraal-2');
  expect(freeName('zonnestraal', new Set(['zonnestraal', 'zonnestraal-2', 'zonnestraal-4']))).toBe('zonnestraal-3');
  // the number of the photo itself is not counted on
  expect(freeName('img-2041', new Set(['img-2041']))).toBe('img-2041-2');
});

test.each(['zon', 'a'.repeat(FILE_LIMITS.name), `${'a'.repeat(FILE_LIMITS.name - 3)}-bc`])('a hundred files with one name each get their own, all of them names: %s', (wanted) => {
  const taken = new Set<string>();
  for (let i = 0; i < 100; i += 1) taken.add(freeName(wanted, taken));
  expect(taken.size).toBe(100);
  expect([...taken].filter((name) => !isFileName(name) || name.includes('--'))).toEqual([]);
  expect([...taken].filter((name) => name.endsWith('-99'))).toHaveLength(1);
});
