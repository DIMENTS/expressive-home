import { crc32, fromBase64Url, toBase64Url } from './bytes';
import { deflate } from './deflate';
import { unpacked } from './inflate';
import type { ThemeFile } from './look';
import { PACK_LIMITS, codeIcons, onlyTheme, parsePack, writtenPack, type ParsedPack, type StylePack } from './package-file';
import { LIMITS_LOOKS, parseThemeFile, written, type ParsedTheme } from './theme-file';

const LATEST_CODE = 2;
/** A whole package: its text is packed first. */
const PACK_CODE = 3;
const CODE = /^EH(\d+)\.([A-Za-z0-9_-]+)\.([0-9a-z]+)$/;

const textOf = (shown: object): Uint8Array => new TextEncoder().encode(JSON.stringify(shown));
/** A code: its format, what it holds in letters and digits, and a check number of the text itself, before it was packed. */
const codeOf = (format: number, text: Uint8Array, held = text): string => `EH${format}.${toBase64Url(held)}.${crc32(text).toString(36)}`;

/** A theme as a code to paste: its format, the theme in letters and digits, and a check number. */
export function toShareCode(file: ThemeFile): string {
  const shown = written(file);
  return codeOf(shown.format, textOf(shown));
}

/** A package as a code to paste, with of its files only the icons that fit; a theme with nothing else has the code of that theme. */
export function toPackCode(pack: StylePack): string {
  const shown = writtenPack(pack, 'icons');
  const format = shown['format'] as number;
  const text = textOf(shown);
  return codeOf(format, text, format === PACK_CODE ? deflate(text) : text);
}

/** The letters and digits of a code as the bytes they stand for; null when somebody else would have written them otherwise. */
function bytesIn(written: string): Uint8Array | null {
  const bytes = fromBase64Url(written);
  return bytes && toBase64Url(bytes) === written ? bytes : null;
}

/** What the text of a code holds; null when its check number is wrong, or when it says another format than the code does. */
function heldIn(bytes: Uint8Array, format: number, check: string): { raw: unknown } | null {
  if (crc32(bytes).toString(36) !== check) return null;
  try {
    const raw: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    // the format in the code and in the theme are one: a code of 1 never carries a theme of 2
    return typeof raw === 'object' && raw !== null && (raw as Record<string, unknown>)['format'] !== format ? null : { raw };
  } catch {
    return null;
  }
}

const DAMAGED = { ok: false, reason: 'damaged' } as const;
export type FromCode = ParsedTheme | { ok: false; reason: 'damaged' };

/** A pasted code back into a theme; spaces and line breaks in it do not matter, a changed or missing letter does. */
export function fromShareCode(text: string): FromCode {
  const code = text.replace(/\s+/g, '');
  if (code.length > LIMITS_LOOKS.fileBytes * 2) return { ok: false, reason: 'too-big' };
  const match = CODE.exec(code);
  if (!match) return { ok: false, reason: /^EH\d+\./.test(code) ? 'damaged' : 'not-a-theme' };
  const format = Number(match[1]);
  if (format > LATEST_CODE) return { ok: false, reason: 'too-new' };
  if (format !== 1 && format !== 2) return { ok: false, reason: 'not-a-theme' };
  const bytes = bytesIn(match[2]!);
  const held = bytes && heldIn(bytes, format, match[3]!);
  return held ? parseThemeFile(held.raw) : DAMAGED;
}

export type FromPackCode = ParsedPack | { ok: false; reason: 'damaged' };

/** The contents of files that do not belong in a code fall away, whoever made it: all but the icons that fit. */
function asCode(parsed: ParsedPack): ParsedPack {
  if (!parsed.ok) return parsed;
  const { pack, dropped } = parsed;
  const icons = codeIcons(pack.files);
  const gone = [...pack.bytes.keys()].filter((name) => !icons.has(name));
  if (gone.length === 0) return parsed;
  return { ok: true, pack: { ...pack, bytes: new Map([...pack.bytes].filter(([name]) => icons.has(name))) }, dropped: [...dropped, ...gone.map((name) => `embedded.${name}`)] };
}

/** A pasted code back into a package, or a theme with nothing else; how long it is counts first, by its format. */
export function fromPackCode(text: string): FromPackCode {
  const code = text.replace(/\s+/g, '');
  const format = Number(/^EH(\d+)\./.exec(code)?.[1] ?? 0);
  if (format > PACK_CODE) return { ok: false, reason: 'too-new' };
  if (format < PACK_CODE) {
    const theme = fromShareCode(code);
    return theme.ok ? onlyTheme(theme) : theme;
  }
  if (code.length > PACK_LIMITS.codeLength) return { ok: false, reason: 'too-big' };
  const match = CODE.exec(code);
  const packed = match && bytesIn(match[2]!);
  if (!packed) return DAMAGED;
  const bytes = unpacked(packed, PACK_LIMITS.unpacked);
  if (typeof bytes === 'string') return { ok: false, reason: bytes };
  const held = heldIn(bytes, format, match[3]!);
  return held ? asCode(parsePack(held.raw)) : DAMAGED;
}

/** A theme as the text of a file. */
export function toFileText(file: ThemeFile): string {
  return `${JSON.stringify(written(file), null, 2)}\n`;
}

/** The text of a file back into a theme. */
export function fromFileText(text: string): ParsedTheme {
  // a file is written with room (indented); the theme itself is measured without it
  if (text.length > LIMITS_LOOKS.fileBytes * 2) return { ok: false, reason: 'too-big' };
  try {
    return parseThemeFile(JSON.parse(text));
  } catch {
    return { ok: false, reason: 'not-a-theme' };
  }
}
