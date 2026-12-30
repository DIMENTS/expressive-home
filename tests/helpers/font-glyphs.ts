import { brotliDecompressSync } from 'node:zlib';

// Opens a font as the web packs it, far enough to see which letters it can draw and how it can vary.

const CMAP = 0;
const FVAR = 47;
const [GLYF, LOCA, NAMED] = [10, 11, 63];

export interface FontGlyphs {
  has(letter: string): boolean;
  /** What it can vary in, with the least and the most, such as `wght` from 100 to 900. */
  axes: { tag: string; min: number; max: number }[];
}

export function fontGlyphs(bytes: Uint8Array): FontGlyphs {
  const file = Buffer.from(bytes);
  let at = 48;
  const number = (): number => {
    let value = 0;
    for (;;) {
      const byte = file.readUInt8(at++);
      value = value * 128 + (byte & 0x7f);
      if (byte < 0x80) return value;
    }
  };

  const tables = new Map<number, { from: number; length: number }>();
  let from = 0;
  for (let count = file.readUInt16BE(12); count > 0; count -= 1) {
    const flags = file.readUInt8(at++);
    const [table, way] = [flags & 63, flags >> 6];
    if (table === NAMED) at += 4;
    const whole = number();
    const rewritten = table === GLYF || table === LOCA ? way === 0 : way !== 0;
    const length = rewritten ? number() : whole;
    tables.set(table, { from, length });
    from += length;
  }
  const open = brotliDecompressSync(file.subarray(at, at + file.readUInt32BE(20)));
  const table = (which: number): Buffer => {
    const { from: start, length } = tables.get(which)!;
    return open.subarray(start, start + length);
  };

  const cmap = table(CMAP);
  const maps = Array.from({ length: cmap.readUInt16BE(2) }, (_, i) => cmap.subarray(cmap.readUInt32BE(4 + i * 8 + 4)));
  const glyph = (map: Buffer, code: number): number => {
    if (map.readUInt16BE(0) === 12) {
      for (let group = 0; group < map.readUInt32BE(12); group += 1) {
        const [first, last, start] = [0, 4, 8].map((offset) => map.readUInt32BE(16 + group * 12 + offset));
        if (code >= first! && code <= last!) return start! + code - first!;
      }
      return 0;
    }
    if (map.readUInt16BE(0) !== 4 || code > 0xffff) return 0;
    const twice = map.readUInt16BE(6);
    for (let i = 0; i < twice; i += 2) {
      if (map.readUInt16BE(14 + i) < code) continue;
      const first = map.readUInt16BE(16 + twice + i);
      if (first > code) return 0;
      const delta = map.readUInt16BE(16 + 2 * twice + i);
      const where = 16 + 3 * twice + i;
      const offset = map.readUInt16BE(where);
      if (offset === 0) return (code + delta) & 0xffff;
      const found = map.readUInt16BE(where + offset + (code - first) * 2);
      return found === 0 ? 0 : (found + delta) & 0xffff;
    }
    return 0;
  };

  const axes: FontGlyphs['axes'] = [];
  if (tables.has(FVAR)) {
    const fvar = table(FVAR);
    for (let i = 0; i < fvar.readUInt16BE(8); i += 1) {
      const axis = fvar.subarray(fvar.readUInt16BE(4) + i * fvar.readUInt16BE(10));
      axes.push({ tag: axis.toString('latin1', 0, 4), min: axis.readInt32BE(4) / 65536, max: axis.readInt32BE(12) / 65536 });
    }
  }
  return { has: (letter) => maps.some((map) => glyph(map, letter.codePointAt(0)!) !== 0), axes };
}
