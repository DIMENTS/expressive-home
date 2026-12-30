/** Where the lengths or distances of one code start, and how many bits after the code say which of them it is. */
export interface Step { from: number; bits: number }

/** Codes one after the other: the first ones have a value each, and after those the room doubles every `each` codes. */
function steps(first: number, codes: number, each: number): Step[] {
  let from = first;
  return Array.from({ length: codes }, (_, code) => {
    const step = { from, bits: Math.max(0, Math.floor(code / each) - 1) };
    from += 1 << step.bits;
    return step;
  });
}

/** How much is taken over from before, for the codes from 257 on: 3 to 258 bytes. */
export const LENGTHS: readonly Step[] = [...steps(3, 28, 4), { from: 258, bits: 0 }];
/** How far before it stands: 1 to 32,768 bytes. */
export const DISTANCES: readonly Step[] = steps(1, 30, 2);

/** The code that ends a piece. */
export const END = 256;
const LONGEST_CODE = 15;
/** The order in which the lengths of the codes for lengths are given. */
const LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15] as const;

class Wrong extends Error {}
/** More comes out than there may be. */
class TooMuch extends Error {}
const wrong = (): never => { throw new Wrong(); };

/** Codes by their length: how many there are of each, and what they stand for, in order. */
interface Table { counts: Uint16Array; symbols: Uint16Array }

/**
 * A table from the length of the code of every symbol, 0 for one that does not occur. The codes have to fill the room
 * there is, except that there may be a `lone` one of one bit, or none.
 */
function tableOf(lengths: readonly number[], lone: boolean): Table {
  const counts = new Uint16Array(LONGEST_CODE + 1);
  for (const length of lengths) counts[length]! += 1;
  counts[0] = 0;
  let room = 1;
  let longest = 0;
  const starts = [0, 0];
  for (let length = 1; length <= LONGEST_CODE; length += 1) {
    const count = counts[length]!;
    room = room * 2 - count;
    if (room < 0) wrong();
    if (count > 0) longest = length;
    starts.push(starts[length]! + count);
  }
  if (room > 0 && !(lone && longest <= 1)) wrong();
  const symbols = new Uint16Array(lengths.length);
  lengths.forEach((length, symbol) => { if (length > 0) { symbols[starts[length]!] = symbol; starts[length]! += 1; } });
  return { counts, symbols };
}

/** The length of the code of every letter and length in the tables everybody has. */
export const fixedLength = (symbol: number): number => (symbol < 144 ? 8 : symbol < END ? 9 : symbol < 280 ? 7 : 8);
let fixed: { letters: Table; distances: Table } | null = null;
const fixedTables = (): { letters: Table; distances: Table } => (fixed ??= {
  letters: tableOf(Array.from({ length: 288 }, (_, symbol) => fixedLength(symbol)), false), distances: tableOf(Array.from({ length: 32 }, () => 5), false),
});

function unpack(bytes: Uint8Array, limit: number): Uint8Array {
  let out = new Uint8Array(Math.min(limit, bytes.length * 4));
  let size = 0;
  /** The place of the next bit. */
  let at = 0;

  const bit = (): number => {
    const byte = bytes[at >> 3];
    if (byte === undefined) return wrong();
    const value = (byte >> (at & 7)) & 1;
    at += 1;
    return value;
  };
  const bits = (count: number): number => {
    let value = 0;
    for (let i = 0; i < count; i += 1) value |= bit() << i;
    return value;
  };
  const symbolIn = ({ counts, symbols }: Table): number => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let length = 1; length <= LONGEST_CODE; length += 1) {
      code |= bit();
      const count = counts[length]!;
      if (code - first < count) return symbols[index + code - first]!;
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    return wrong();
  };
  /** Room for more bytes; it grows with what really comes out, up to the most there may be. */
  const grow = (more: number): void => {
    if (size + more > limit) throw new TooMuch();
    if (size + more <= out.length) return;
    const larger = new Uint8Array(Math.min(limit, Math.max(size + more, out.length * 2)));
    larger.set(out.subarray(0, size));
    out = larger;
  };

  const kept = (): void => {
    at = (at + 7) & ~7;
    const length = bits(16);
    if ((bits(16) ^ length) !== 0xffff) wrong();
    const from = at >> 3;
    if (from + length > bytes.length) wrong();
    grow(length);
    out.set(bytes.subarray(from, from + length), size);
    size += length;
    at += length * 8;
  };
  const ownTables = (): { letters: Table; distances: Table } => {
    const letters = bits(5) + 257;
    const distances = bits(5) + 1;
    const given = bits(4) + 4;
    if (letters > 286 || distances > DISTANCES.length) wrong();
    const short = LENGTH_ORDER.map(() => 0);
    for (let i = 0; i < given; i += 1) short[LENGTH_ORDER[i]!] = bits(3);
    const table = tableOf(short, false);
    const lengths: number[] = [];
    while (lengths.length < letters + distances) {
      const symbol = symbolIn(table);
      if (symbol < 16) { lengths.push(symbol); continue; }
      // the last length again, or a row of codes that do not occur
      const again = symbol === 16 ? lengths.at(-1) ?? wrong() : 0;
      const times = symbol === 16 ? 3 + bits(2) : symbol === 17 ? 3 + bits(3) : 11 + bits(7);
      for (let i = 0; i < times; i += 1) lengths.push(again);
    }
    if (lengths.length > letters + distances || lengths[END] === 0) wrong();
    return { letters: tableOf(lengths.slice(0, letters), true), distances: tableOf(lengths.slice(letters), true) };
  };
  const coded = ({ letters, distances }: { letters: Table; distances: Table }): void => {
    for (;;) {
      const symbol = symbolIn(letters);
      if (symbol === END) return;
      if (symbol < END) {
        grow(1);
        out[size] = symbol;
        size += 1;
        continue;
      }
      const long = LENGTHS[symbol - END - 1] ?? wrong();
      const length = long.from + bits(long.bits);
      const far = DISTANCES[symbolIn(distances)] ?? wrong();
      const distance = far.from + bits(far.bits);
      if (distance > size) wrong();
      grow(length);
      // one by one: what is taken over may be made by the same step
      for (let i = 0; i < length; i += 1) { out[size] = out[size - distance]!; size += 1; }
    }
  };

  for (let last = 0; last === 0;) {
    last = bit();
    const kind = bits(2);
    if (kind === 0) kept();
    else if (kind === 1) coded(fixedTables());
    else if (kind === 2) coded(ownTables());
    else wrong();
  }
  // nothing comes after the end but the empty bits of its byte
  while ((at & 7) !== 0) if (bit() !== 0) wrong();
  if (at >> 3 !== bytes.length) wrong();
  return out.slice(0, size);
}

/**
 * What was packed with deflate, without a head, as it was, or why it is not there: it is damaged, or it would become more
 * than `limit` bytes. It never asks for much more room than what has really come out.
 */
export function unpacked(bytes: Uint8Array, limit: number): Uint8Array | 'damaged' | 'too-big' {
  try {
    return unpack(bytes, limit);
  } catch (error) {
    if (error instanceof TooMuch) return 'too-big';
    if (error instanceof Wrong) return 'damaged';
    throw error;
  }
}

/** The same for who need not know why: null when it is damaged or would become too large. */
export function inflate(bytes: Uint8Array, limit: number): Uint8Array | null {
  const out = unpacked(bytes, limit);
  return typeof out === 'string' ? null : out;
}
