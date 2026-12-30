import { crc32 as zipCrc } from 'node:zlib';
import type { FileKind, FileType } from '../../src/files/types';
import type { LiveTheme } from '../../src/theme/live-file';
import type { PackFile, StylePack } from '../../src/theme/package-file';
import type { ThemeFile } from '../../src/theme/look';

/** Bytes that are the same every time, and different for another number. */
export function someBytes(length: number, seed = 7): Uint8Array {
  let now = seed;
  return Uint8Array.from({ length }, () => { now = (now * 48_271) % 2_147_483_647; return now % 256; });
}

const TYPE: Record<FileKind, FileType> = { photo: 'image/webp', font: 'font/woff2', icon: 'image/svg+xml' };
const crcOf = (bytes: Uint8Array): string => zipCrc(bytes).toString(16).padStart(8, '0');
/** What a package says of one file. */
export const lineOf = (name: string, kind: FileKind, bytes: Uint8Array, type = TYPE[kind]): PackFile => ({ name, kind, type, bytes: bytes.length, crc: crcOf(bytes) });
export const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');

export const RING = 'tpl-9v3m0q2k7x1c8z4r';
export const DIAL = 'tpl-2b8n5w0e3r6t1y7u';
export const FONT = someBytes(900);
export const ICON = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h20v20H2z"/></svg>');
export const PHOTO = someBytes(5000, 11);

export const ringText = '<template name="Maanring" for="light"><face size="small"><name/><!-- in het midden --></face></template>';
export const LIVE: LiveTheme = {
  seed: { source: 'sky', colours: { night: '#2b4c8c', morning: '#e08a4f' } },
  both: { 'page-bg': { source: 'lamp', colours: {}, slot: 'sfeerlamp' } },
  dark: { 'tile-bg': { source: 'value', colours: { low: '#1d2b44', high: '#442b1d' }, slot: 'buiten', prop: 'measure_temperature', from: 0, to: 25 } },
};

/** A whole package as it stands in a file. Codes that others packed hold this very text (fixtures/pack-codes.json): it stays as it is. */
export const packFile = (): Record<string, unknown> => ({
  format: 3,
  id: 't-4k2p9x0q7m1c8z3r', name: 'Nachtzwaluw', maker: 'voorbeeldmaker', base: 'leeg', seed: '#5b5fc7', userSeed: false, knobs: { roundness: 'round' }, app: '1.9.0',
  values: { both: { 'font-family': 'asset:nachtletter' }, light: { 'page-bg': '#f4f1ff' }, dark: { 'page-bg': '#12101c' } },
  css: { version: 2, text: ':part(tile) { border-radius: 4px; }\n' },
  live: structuredClone(LIVE),
  templates: {
    version: 1,
    items: [{ id: RING, text: ringText }, { id: DIAL, text: '<template name="Strak" for="sensor"><face size="small"><value/></face></template>' }],
    kinds: { light: RING, sensor: DIAL, guard: false, any: 'tpl-start-plain' },
  },
  files: [lineOf('nachtletter', 'font', FONT), lineOf('maan', 'icon', ICON), lineOf('auto', 'photo', PHOTO)],
  embedded: { nachtletter: base64(FONT), maan: base64(ICON), auto: base64(PHOTO) },
});

export const plainTheme = (more: Partial<ThemeFile> = {}): ThemeFile => ({
  format: 1, id: 't-0123456789abcdef', name: 'Avondlicht', maker: 'noorderlicht', base: 'glas', seed: '#3a5ba9', userSeed: false, knobs: { roundness: 'very-round' }, app: '1.1.0', ...more,
});
export const packOfTheme = (theme: ThemeFile, more: Partial<StylePack> = {}): StylePack => ({ theme, files: [], bytes: new Map(), ...more });
