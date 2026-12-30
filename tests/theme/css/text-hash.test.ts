import { expect, test } from 'vitest';
import { textHash } from '../../../src/theme/css/text-hash';

test('a text always has the same short sum, of letters and digits', () => {
  expect(textHash('::part(tile) { color: red }')).toBe(textHash('::part(tile) { color: red }'));
  for (const text of ['', 'a', '::part(tile) { color: red }', '’ € 😀', 'x'.repeat(20_000)]) expect([text.length, textHash(text)]).toEqual([text.length, expect.stringMatching(/^[a-z0-9]{1,11}$/)]);
});

test('it is the same in every browser and after every start: what is kept under it is found again', () => {
  expect([textHash(''), textHash('a'), textHash('::part(tile-icon) { rotate: 3deg }')]).toMatchInlineSnapshot(`
    [
      "wvjl67o803",
      "262p94epp1d",
      "1b4qklcic7k",
    ]
  `);
});

test('one letter more, less, or in another place is another sum', () => {
  const texts = new Set<string>();
  const base = '::part(tile-icon) { rotate: 3deg; scale: 1.2 } ::part(tile-name) { font-size: 2em }';
  for (let at = 0; at < base.length; at += 1) {
    for (const letter of ['', 'a', '0', '9', ' ', 'z']) texts.add(base.slice(0, at) + letter + base.slice(at + 1));
    texts.add(base.slice(0, at) + base.slice(at + 1) + base[at]!);
  }
  for (let size = 0; size < 4000; size += 1) texts.add(`::part(tile) { padding: ${size}px }`);
  expect(new Set([...texts].map(textHash)).size).toBe(texts.size);
});
