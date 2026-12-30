import { readdirSync, readFileSync } from 'node:fs';
import { constants, deflateRawSync, inflateRawSync } from 'node:zlib';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { deflate } from '../../src/theme/deflate';
import { inflate, unpacked } from '../../src/theme/inflate';
import { busyFor } from '../helpers/busy-for';

afterEach(() => { vi.unstubAllGlobals(); });

const MB = 1_000_000;
const plain = (bytes: Uint8Array | null): Uint8Array | null => bytes && Uint8Array.from(bytes);
const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);
const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');
const packed = (bytes: Uint8Array, options = {}): Uint8Array => plain(deflateRawSync(bytes, options))!;

/** The same row of numbers every time. */
function row(seed: number) {
  let now = seed;
  return (below: number): number => { now = (now * 48_271) % 2_147_483_647; return now % below; };
}
const noise = (length: number, below = 256, seed = 7): Uint8Array => { const next = row(seed); return Uint8Array.from({ length }, () => next(below)); };

/** Real code: files of this app after each other, the same ones each time. */
const folder = new URL('../../src/widgets/', import.meta.url);
const code = bytesOf(readdirSync(folder).filter((name) => name.endsWith('.ts')).sort().map((name) => readFileSync(new URL(name, folder), 'utf8')).join('\n')).slice(0, 100_000);

const samples: [string, Uint8Array][] = [
  ['nothing', new Uint8Array()],
  ['one byte', Uint8Array.of(200)],
  ['two bytes', Uint8Array.of(0, 255)],
  ['a word three times', bytesOf('widget widget widget')],
  ['every byte there is', Uint8Array.from({ length: 512 }, (_, i) => i % 256)],
  ['noise', noise(70_000)],
  ['noise of four letters', noise(70_000, 4)],
  ['100 kB of one letter', new Uint8Array(100_000).fill(97)],
  ['a run just as long as one step can be, and one more', new Uint8Array(259).fill(5)],
  ['what comes back at the very edge of what is looked back at, and one past it', Uint8Array.from([...noise(32_768, 256, 3), ...noise(300, 256, 3), 9, ...noise(300, 256, 3)])],
  ['real code', code],
  ['words with accents and signs of more bytes', bytesOf('Een café, één “meter” · 21,5 °C 🌡️ '.repeat(40))],
];

describe('packing', () => {
  test.each(samples)('%s: any other reader gets it back', (_, bytes) => {
    expect(hex(inflateRawSync(deflate(bytes)))).toBe(hex(bytes));
    expect(plain(inflate(deflate(bytes), MB))).toEqual(plain(bytes));
  });

  test('the same everywhere, bit for bit', () => {
    expect(hex(deflate(new Uint8Array()))).toBe('0300');
    // three letters, then nine of what stood three before
    expect(hex(deflate(bytesOf('abcabcabcabc')))).toBe('4b4c4a862300');
    expect(deflate(code)).toEqual(deflate(Uint8Array.from(code)));
  });

  test('never much larger than what goes in, and real code far smaller', () => {
    for (const [, bytes] of samples) expect(deflate(bytes).length).toBeLessThanOrEqual(Math.ceil((bytes.length * 9 + 10) / 8));
    expect(deflate(code).length).toBeLessThan(code.length / 2);
    expect(deflate(new Uint8Array(100_000).fill(97)).length).toBeLessThan(700);
  });

  test('what goes in stays as it was, also as a part of something larger', () => {
    const whole = Uint8Array.from([1, 2, 3, ...bytesOf('abcabcabc'), 4, 5]);
    const before = hex(whole);
    expect(hex(inflateRawSync(deflate(whole.subarray(3, 12))))).toBe(hex(bytesOf('abcabcabc')));
    expect(hex(whole)).toBe(before);
  });
});

describe('unpacking', () => {
  const ways: [string, object][] = [
    ['kept as it is', { level: 0 }],
    ['with the tables everybody has', { strategy: constants.Z_FIXED }],
    ['with tables of its own', { level: 9 }],
    ['with tables of its own, only letters', { strategy: constants.Z_HUFFMAN_ONLY }],
    ['in many small pieces', { level: 6, memLevel: 1 }],
  ];
  test.each(ways)('what another packs %s comes back', (_, options) => {
    for (const [name, bytes] of samples) expect(plain(inflate(packed(bytes, options), MB)), name).toEqual(plain(bytes));
  });

  test('up to the most there may be, and not one byte more', () => {
    for (const options of [{ level: 0 }, { strategy: constants.Z_FIXED }, { level: 9 }]) {
      const bytes = packed(code, options);
      expect(inflate(bytes, code.length)).toHaveLength(code.length);
      expect(inflate(bytes, code.length - 1)).toBeNull();
    }
    expect(inflate(deflate(new Uint8Array()), 0)).toHaveLength(0);
    expect(inflate(deflate(Uint8Array.of(1)), 0)).toBeNull();
  });

  test('a small code that would become 50 MB is refused, without asking for that much room', () => {
    const bomb = packed(new Uint8Array(50 * MB));
    expect(bomb.length).toBeLessThan(60_000);
    const asked: number[] = [];
    vi.stubGlobal('Uint8Array', new Proxy(Uint8Array, {
      construct: (target, args: [number]) => { asked.push(typeof args[0] === 'number' ? args[0] : 0); return new target(...args); },
    }));
    expect(inflate(bomb, MB)).toBeNull();
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.reduce((sum, size) => sum + size, 0)).toBeLessThanOrEqual(3 * MB);
  });

  const short = bytesOf('A room, a room at a glance: 21 degrees. A room, and what is on in a room. '.repeat(6));
  const streams: [string, Uint8Array][] = [
    ['kept as it is', packed(short, { level: 0 })],
    ['with the tables everybody has', packed(short, { strategy: constants.Z_FIXED })],
    ['with tables of its own', packed(short, { level: 9 })],
    ['packed here', deflate(short)],
  ];

  test.each(streams)('cut off anywhere, or with something behind it, it is damaged: %s', (_, bytes) => {
    for (let length = 0; length < bytes.length; length += 1) expect(inflate(bytes.subarray(0, length), MB), String(length)).toBeNull();
    expect(inflate(Uint8Array.from([...bytes, 0]), MB)).toBeNull();
    expect(inflate(bytes, MB)).toHaveLength(short.length);
  });

  test.each([
    ['a kind of piece that does not exist', '07'],
    ['a piece kept as it is with a length that is not its own', '01050000000000000000'],
    ['looking back before the beginning', '4b0402'],
    ['a table with more letters than there are', 'fdff'.padEnd(200, 'f')],
    ['a table without an end', '05e0'.padEnd(80, '0')],
    ['a table that says again what was not said', '0d00020000000000000000000000000000000000'],
  ])('%s is damaged', (_, text) => {
    expect(() => inflateRawSync(Buffer.from(text, 'hex'))).toThrow();
    expect(inflate(plain(Buffer.from(text, 'hex'))!, MB)).toBeNull();
  });

  test('changed anywhere, or made up of anything, it is never read otherwise than another reads it, and always ends', () => {
    const next = row(11);
    const theirs = (bytes: Uint8Array): Uint8Array | null => { try { return plain(inflateRawSync(bytes)); } catch { return null; } };
    let read = 0;
    const same = (bytes: Uint8Array): void => {
      const ours = inflate(bytes, MB);
      if (ours) { read += 1; expect(plain(ours)).toEqual(theirs(bytes)); }
    };
    for (const [, bytes] of streams) {
      for (let at = 0; at < bytes.length * 8; at += 1) {
        const other = Uint8Array.from(bytes);
        other[at >> 3]! ^= 1 << (at & 7);
        same(other);
      }
    }
    // a letter changed in a piece kept as it is is read as that letter: a check number has to notice
    expect(read).toBeGreaterThan(0);
    for (let i = 0; i < 4000; i += 1) {
      const any = Uint8Array.from({ length: 1 + next(60) }, () => next(256));
      // the last piece at once, half of them with tables of their own
      any[0] = (any[0]! & 0b1111_1000) | (next(2) === 0 ? 0b101 : 0b011);
      same(any);
    }
  });
});

test('100 kB is packed and unpacked in less than 200 ms', () => {
  for (const bytes of [code, noise(100_000), noise(100_000, 4), new Uint8Array(100_000).fill(97)]) {
    expect(inflate(deflate(bytes), MB)).toHaveLength(100_000);
    expect(busyFor(() => inflate(deflate(bytes), MB), 200)).toBeLessThan(200);
  }
});

test('it can say why there is nothing: damaged, or more than there may be', () => {
  const bytes = deflate(bytesOf('widget widget widget'));
  expect(plain(unpacked(bytes, 20) as Uint8Array)).toEqual(plain(bytesOf('widget widget widget')));
  expect(unpacked(bytes, 19)).toBe('too-big');
  expect(unpacked(packed(noise(500), { level: 0 }), 499)).toBe('too-big');
  expect(unpacked(bytes.subarray(1), 20)).toBe('damaged');
  expect(unpacked(new Uint8Array(), 20)).toBe('damaged');
});
