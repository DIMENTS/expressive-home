// Whether a file is one whole font as the web packs it, from its head and its list of tables. What is packed is not opened:
// the browser that loads the font looks at that itself.

const HEAD = 48;
const MOST_TABLES = 64;
/** What may be inside: letters of either kind. A collection of more fonts may not. */
const FLAVOURS: ReadonlySet<number> = new Set([0x00010000, 0x4f54544f, 0x74727565]);
/** Tables everybody knows go by their number; any other one has this number, and its four letters after it. */
const [GLYF, LOCA, FVAR, NAMED] = [10, 11, 47, 63];
const FVAR_NAMED = 0x66766172;

const filled = (length: number): number => Math.ceil(length / 4) * 4;

/** `variable`: its letters can become bolder or wider by degrees. Null for what is no such font, or not all of it. */
export function woff2Info(bytes: Uint8Array): { variable: boolean } | null {
  if (bytes.length < HEAD) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = view.getUint16(12);
  if (view.getUint32(0) !== 0x774f4632 || !FLAVOURS.has(view.getUint32(4)) || view.getUint32(8) !== bytes.length || tables < 1 || tables > MOST_TABLES) return null;

  let at = HEAD;
  /** A number of seven bits a byte, up to 32 bits; false when it is none. */
  const number = (): boolean => {
    let value = 0;
    for (let count = 0; count < 5; count += 1) {
      const byte = bytes[at];
      if (byte === undefined || (count === 0 && byte === 0x80)) return false;
      at += 1;
      value = value * 128 + (byte & 0x7f);
      if (byte < 0x80) return value < 2 ** 32;
    }
    return false;
  };

  let variable = false;
  for (let count = 0; count < tables; count += 1) {
    const flags = bytes[at];
    if (flags === undefined) return null;
    at += 1;
    const table = flags & 63;
    if (table === FVAR) variable = true;
    if (table === NAMED) {
      if (at + 4 > bytes.length) return null;
      if (view.getUint32(at) === FVAR_NAMED) variable = true;
      at += 4;
    }
    // a table that was written in another way to pack it better says how long that is too; the letters themselves always are, unless they say not
    const way = flags >> 6;
    const rewritten = table === GLYF || table === LOCA ? way === 0 : way !== 0;
    if (!number() || (rewritten && !number())) return null;
  }

  // after the list comes what is packed, then maybe something about the font and something of its maker, and nothing else
  const packed = view.getUint32(20);
  if (packed === 0 || at + packed > bytes.length) return null;
  let end = filled(at + packed);
  for (const part of [28, 40]) {
    const from = view.getUint32(part);
    if (from === 0) continue;
    if (from !== end) return null;
    end = filled(from + view.getUint32(part + 4));
  }
  return end === filled(bytes.length) ? { variable } : null;
}
