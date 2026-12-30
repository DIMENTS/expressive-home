import { DISTANCES, END, LENGTHS, fixedLength, type Step } from './inflate';

/** How far back something can be taken over from, and how much at once at most. */
const WINDOW = 32_768;
const MOST = 258;
const LEAST = 3;
/** How many earlier places are looked at for one step: more hardly makes it smaller. */
const TRIES = 128;
/** Three bytes from further back cost more than the bytes themselves. */
const NEAR = 8192;
const HASHES = 32_768;

/** The bits of a code the other way round: codes are written from their highest bit, everything else from the lowest. */
function turned(code: number, count: number): number {
  let out = 0;
  for (let i = 0; i < count; i += 1) out |= ((code >> i) & 1) << (count - 1 - i);
  return out;
}

/** The code of every letter and length in the tables everybody has: in order of their length, and then of what they stand for. */
const LETTER_CODES = Array.from({ length: 288 }, (_, symbol) => {
  const count = fixedLength(symbol);
  const code = symbol < 144 ? 0x30 + symbol : symbol < END ? 0x190 + symbol - 144 : symbol < 280 ? symbol - END : 0xc0 + symbol - 280;
  return { code: turned(code, count), count };
});

/** The code whose room holds a value. */
function codeFor(list: readonly Step[], value: number): number {
  let code = list.length - 1;
  while (list[code]!.from > value) code -= 1;
  return code;
}
const LENGTH_CODES = Uint8Array.from({ length: MOST + 1 }, (_, length) => (length < LEAST ? 0 : codeFor(LENGTHS, length)));

/**
 * Packs bytes with deflate, without a head: what stood before is pointed at, and the rest is written with the tables
 * everybody has. The same bytes give the same outcome in every browser and on the hub, at once.
 */
export function deflate(bytes: Uint8Array): Uint8Array {
  // a letter takes nine bits at most, and pointing is only done where it is shorter
  const out = new Uint8Array(Math.ceil((bytes.length * 9 + 10) / 8));
  let size = 0;
  let held = 0;
  let waiting = 0;
  const put = (value: number, count: number): void => {
    held |= value << waiting;
    waiting += count;
    while (waiting >= 8) {
      out[size] = held & 0xff;
      size += 1;
      held >>>= 8;
      waiting -= 8;
    }
  };
  const symbol = (value: number): void => { const { code, count } = LETTER_CODES[value]!; put(code, count); };

  /** The last place where three bytes with the same hash stood, and for every place in the window the one before it. */
  const latest = new Int32Array(HASHES).fill(-1);
  const before = new Int32Array(WINDOW);
  const hashAt = (at: number): number => ((bytes[at]! << 10) ^ (bytes[at + 1]! << 5) ^ bytes[at + 2]!) & (HASHES - 1);
  const remember = (at: number): void => {
    if (at + LEAST > bytes.length) return;
    const hash = hashAt(at);
    before[at % WINDOW] = latest[hash]!;
    latest[hash] = at;
  };
  /** The longest that stood before what starts here, the nearest of those; no length when there is nothing worth pointing at. */
  const find = (at: number): { length: number; distance: number } => {
    const most = Math.min(MOST, bytes.length - at);
    let length = 0;
    let distance = 0;
    if (most < LEAST) return { length, distance };
    let from = latest[hashAt(at)]!;
    for (let tries = TRIES; tries > 0 && from >= 0 && at - from <= WINDOW && length < most; tries -= 1) {
      // longer than the longest so far only when the byte after that is the same too
      if (bytes[from + length] === bytes[at + length]) {
        let same = 0;
        while (same < most && bytes[from + same] === bytes[at + same]) same += 1;
        if (same > length) { length = same; distance = at - from; }
      }
      from = before[from % WINDOW]!;
    }
    return length < LEAST || (length === LEAST && distance > NEAR) ? { length: 0, distance: 0 } : { length, distance };
  };

  // one piece, the last, with the tables everybody has
  put(1, 1);
  put(1, 2);
  let found = find(0);
  for (let at = 0; at < bytes.length;) {
    remember(at);
    const next = at + 1 < bytes.length ? find(at + 1) : { length: 0, distance: 0 };
    // a letter by itself, also when what starts one further is longer
    if (found.length === 0 || next.length > found.length) {
      symbol(bytes[at]!);
      at += 1;
      found = next;
      continue;
    }
    const long = LENGTH_CODES[found.length]!;
    symbol(END + 1 + long);
    put(found.length - LENGTHS[long]!.from, LENGTHS[long]!.bits);
    const far = codeFor(DISTANCES, found.distance);
    put(turned(far, 5), 5);
    put(found.distance - DISTANCES[far]!.from, DISTANCES[far]!.bits);
    for (let i = 1; i < found.length; i += 1) remember(at + i);
    at += found.length;
    found = find(at);
  }
  symbol(END);
  // the bits that are left, with empty ones behind them
  put(0, 7);
  return out.slice(0, size);
}
