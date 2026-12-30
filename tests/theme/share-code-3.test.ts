import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ThemeFile } from '../../src/theme/look';
import { PACK_LIMITS, parsePack, writtenPack, type StylePack } from '../../src/theme/package-file';
import { fromPackCode, fromShareCode, toPackCode, toShareCode } from '../../src/theme/share-code';
import { busyFor } from '../helpers/busy-for';
import { DIAL, ICON, LIVE, RING, base64, lineOf, packFile, packOfTheme, plainTheme, ringText, someBytes } from '../helpers/style-packs';
import packed from './fixtures/pack-codes.json';

afterEach(() => { vi.unstubAllGlobals(); });

const idOf = (i: number): string => `tpl-${String(i).padStart(16, '0')}`;
const CSS = { version: 2, text: ':part(tile) { border-radius: 4px; }\n:part(name) { letter-spacing: 0.02em; }\n' };
/** Ten templates, what follows something, CSS and four icons. */
function fullPack(): StylePack {
  const icons = ['maan', 'ster', 'zon', 'wolk'].map((name, i) => ({ name, bytes: new TextEncoder().encode(new TextDecoder().decode(ICON).replace('M2 2', `M${i} 2`)) }));
  return {
    theme: plainTheme({ format: 2, name: 'Nacht 🌙 “zee”', values: { both: { 'page-bg': '#101020' } }, css: CSS }),
    live: LIVE,
    templates: { items: Array.from({ length: 10 }, (_, i) => ({ id: idOf(i), text: ringText.replace('Maanring', `Ring ${i}`) })), kinds: { light: idOf(3), guard: false, any: 'tpl-start-plain' } },
    files: icons.map(({ name, bytes }) => lineOf(name, 'icon', bytes)),
    bytes: new Map(icons.map(({ name, bytes }) => [name, bytes])),
  };
}
/** What another packs, or what is packed here on purpose the wrong way. */
const codeOf = (json: string, { format = 3, check = crc32(json).toString(36), options = {} }: { format?: number; check?: string; options?: object } = {}): string =>
  `EH${format}.${(format === 3 ? deflateRawSync(json, options) : Buffer.from(json)).toString('base64url')}.${check}`;
const damaged = { ok: false, reason: 'damaged' };
const large = { ok: false, reason: 'too-big' };

describe('a package as a code', () => {
  test('comes back with its templates, what follows something, its CSS and its icons, whatever breaks its lines', () => {
    const pack = fullPack();
    const code = toPackCode(pack);
    expect(code).toMatch(/^EH3\.[A-Za-z0-9_-]+\.[0-9a-z]+$/);
    expect(fromPackCode(code)).toEqual({ ok: true, pack, dropped: [] });
    expect(fromPackCode(`  ${code.slice(0, 40)}\n ${code.slice(40)}\r\n`)).toEqual({ ok: true, pack, dropped: [] });
    expect(code.length).toBeLessThan(JSON.stringify(writtenPack(pack, 'icons')).length);
  });

  test('is the same code everywhere', () => {
    const small: StylePack = packOfTheme(plainTheme({ name: 'Klein' }), { templates: { items: [{ id: RING, text: ringText }], kinds: { light: RING } } });
    const code = 'EH3.q1ZKyy_KTSxRsjLWUcpMUbJSKtE1MDQyNjE1M7ewTExKTklNU9JRykvMTQXKeeekZuYBubmJ2alFQH5efn5RSmpRTmZyRglQOCmxGKQqPSexGMgrTk0FmadsnGialGgJFCgtTi0KBgumJeYUp-ooZeflJxUrWVUrFeWX5qXkpRYDOUplqUWVumABpVodpcSCAqCYoZ6hngHQhJLU3IKcxJJUsCagwuLM_DwlK0Ogy4EyQMHoaqgfCnJ0LcuMcw0KjbLNKwyTLapMisDaK4AeVbKBGaMA8pZtjJJvYmJeUWZeeoySAjA0gAI5mekZJTFKdjZpicmpCsWZVSBVxbmJOTkgQZAufTsbRV1dhcw8hYzUEoXczJSU1DwFXV07G32QFiAFs8NOqTYW6NPMvBSwo8Em43JhbW0tAA.1mc6gge';
    expect(toPackCode(small)).toBe(code);
    expect(toPackCode(structuredClone(small))).toBe(code);
    // and any other can unpack it
    expect(inflateRawSync(Buffer.from(code.split('.')[1]!, 'base64url')).toString()).toBe(JSON.stringify(writtenPack(small, 'icons')));
  });

  test.each<ThemeFile>([plainTheme(), plainTheme({ format: 2, css: CSS, values: { dark: { 'page-bg': '#101010' } } }), plainTheme({ format: 2, base: 'leeg' })])('of a theme with nothing else is the code of that theme', (theme) => {
    expect(toPackCode(packOfTheme(theme))).toBe(toShareCode(theme));
    const back = fromShareCode(toShareCode(theme));
    expect(fromPackCode(toShareCode(theme))).toEqual({ ok: true, pack: packOfTheme(back.ok ? back.file : theme), dropped: [] });
  });

  test('says the format of what is in it, also when something that is no value of a theme was put in', () => {
    const theme = plainTheme();
    const more = { ...theme, format: 2, values: { both: { deviceId: 'lamp-of-house' } }, knobs: { ...theme.knobs, south: true } } as unknown as ThemeFile;
    expect(toPackCode(packOfTheme(more))).toBe(toShareCode(theme));
  });

  test.each(Object.entries(packed))('packed with %s is read just the same', (_, code) => {
    const { embedded, ...file } = packFile();
    const icon = { maan: (embedded as Record<string, string>)['maan']! };
    expect(fromPackCode(code)).toEqual(parsePack({ ...file, embedded: icon }));
  });

  test('holds of the files only icons, and no more than fit', () => {
    const list = [lineOf('auto', 'photo', someBytes(400)), lineOf('groot', 'icon', someBytes(PACK_LIMITS.codeIcon + 1)), lineOf('maan', 'icon', ICON)];
    const pack = packOfTheme(plainTheme(), { files: list, bytes: new Map([['auto', someBytes(400)], ['groot', someBytes(PACK_LIMITS.codeIcon + 1)], ['maan', ICON]]) });
    const back = { ...pack, bytes: new Map([['maan', ICON]]) };
    expect(fromPackCode(toPackCode(pack))).toEqual({ ok: true, pack: back, dropped: [] });
    // a code that somebody made with more in it
    expect(fromPackCode(codeOf(JSON.stringify(writtenPack(pack, 'all'))))).toEqual({ ok: true, pack: back, dropped: ['embedded.auto', 'embedded.groot'] });
  });
});

describe('a code that is not right', () => {
  const code = toPackCode(fullPack());
  test('with one letter changed, missing or too many is damaged, wherever it is', () => {
    for (let at = 'EH3.'.length; at < code.length; at += 1) {
      if (code[at] === '.') continue;
      expect(fromPackCode(`${code.slice(0, at)}${code[at] === 'a' ? 'b' : 'a'}${code.slice(at + 1)}`), `changed at ${at}`).toEqual(damaged);
      expect(fromPackCode(`${code.slice(0, at)}${code.slice(at + 1)}`), `missing at ${at}`).toEqual(damaged);
    }
    for (let cut = 4; cut < code.length; cut += 7) expect(fromPackCode(code.slice(0, cut)), `cut at ${cut}`).toEqual(damaged);
    expect(fromPackCode(code.replace(/\.(?=[^.]*$)/, 'A.'))).toEqual(damaged);
  });

  test('with another check number, or with what is no package in it, is damaged', () => {
    const json = JSON.stringify(packFile());
    expect(fromPackCode(codeOf(json)).ok).toBe(true);
    expect(fromPackCode(codeOf(json, { check: crc32(`${json} `).toString(36) }))).toEqual(damaged);
    expect(fromPackCode(codeOf('{"format":3'))).toEqual(damaged);
    expect(fromPackCode(codeOf('[]'))).toEqual(damaged);
    expect(fromPackCode(codeOf('7'))).toEqual({ ok: false, reason: 'not-a-theme' });
  });

  test('that says another format than what is in it is damaged', () => {
    const theme = plainTheme({ format: 2, css: CSS });
    expect(fromPackCode(codeOf(JSON.stringify(theme)))).toEqual(damaged);
    for (const format of [1, 2]) expect([format, fromPackCode(codeOf(JSON.stringify(packFile()), { format }))]).toEqual([format, damaged]);
  });

  test('of a later format is too new, however long and whatever is in it', () => {
    for (const later of ['EH4.x', code.replace('EH3', 'EH4'), `EH4.${'x'.repeat(300_000)}`, 'EH12.!.']) expect(fromPackCode(later)).toEqual({ ok: false, reason: 'too-new' });
    expect(fromPackCode('hello')).toEqual({ ok: false, reason: 'not-a-theme' });
    expect(fromPackCode('')).toEqual({ ok: false, reason: 'not-a-theme' });
  });
});

describe('how long it may be', () => {
  /** A good package with text that hardly gets smaller, as a code of exactly so many signs. */
  function codeOfLength(length: number): string {
    const letters = [...someBytes(200_000)].map((byte) => String.fromCharCode(33 + (byte % 90))).join('');
    const items = Array.from({ length: 11 }, (_, i) => ({ id: idOf(i), text: letters.slice(i * 16_000, (i + 1) * 16_000) }));
    const json = JSON.stringify({ format: 3, base: 'glas', templates: { version: 1, items, kinds: {} } });
    for (let room = Math.floor((length * 3) / 4) - json.length - 60; room < 60_000; room += 1) {
      const code = codeOf(json + ' '.repeat(Math.max(0, room)), { options: { level: 0 } });
      if (code.length === length) return code;
      if (code.length > length + 8) break;
    }
    throw new Error('no such code');
  }

  test('a package twice as long as a theme, and not one sign more', () => {
    expect(PACK_LIMITS.codeLength).toBe(262_144);
    expect(fromPackCode(codeOfLength(262_144))).toMatchObject({ ok: true, dropped: [] });
    expect(fromPackCode(codeOfLength(262_145))).toEqual(large);
    for (const start of ['EH1', 'EH2']) {
      expect(fromPackCode(`${start}.${'x'.repeat(131_066)}.1`)).toEqual(damaged);
      expect(fromPackCode(`${start}.${'x'.repeat(131_067)}.1`)).toEqual(large);
    }
  });

  test('a code of 40 kB that would become more than 1 MB is too large, without asking for more room than that', () => {
    const noise = someBytes(24_000).reduce((text, byte) => text + String.fromCharCode(33 + (byte % 90)), '').replace(/["\\]/g, 'x');
    const json = JSON.stringify({ ...packFile(), note: noise }) + '\n'.repeat(4 * PACK_LIMITS.unpacked);
    const code = codeOf(json, { options: { level: 9 } });
    expect(code.length).toBeGreaterThan(35_000);
    expect(code.length).toBeLessThan(45_000);
    const asked: number[] = [];
    vi.stubGlobal('Uint8Array', new Proxy(Uint8Array, {
      construct: (target, args: [number]) => { if (typeof args[0] === 'number') asked.push(args[0]); return new target(...args); },
    }));
    expect(fromPackCode(code)).toEqual(large);
    expect(Math.max(...asked)).toBeLessThanOrEqual(PACK_LIMITS.unpacked);
    expect(asked.reduce((sum, size) => sum + size, 0)).toBeLessThanOrEqual(3 * PACK_LIMITS.unpacked);
  });

  test('what comes out of a code keeps to the limits of a package', () => {
    const items = Array.from({ length: 17 }, (_, i) => ({ id: idOf(i), text: 'x'.repeat(16_000) }));
    expect(fromPackCode(codeOf(JSON.stringify({ format: 3, base: 'glas', templates: { version: 1, items, kinds: {} } })))).toEqual(large);
  });
});

describe('where only a theme is asked for, and in version 1.8.1', () => {
  /** Word for word what 1.8.1 looks at before it opens a code. */
  function in181(text: string): string {
    const code = text.replace(/\s+/g, '');
    if (code.length > 65536 * 2) return 'too-big';
    const match = /^EH(\d+)\.([A-Za-z0-9_-]+)\.([0-9a-z]+)$/.exec(code);
    if (!match) return /^EH\d+\./.test(code) ? 'damaged' : 'not-a-theme';
    const format = Number(match[1]);
    if (format > 2) return 'too-new';
    return 'opened';
  }
  const signs = (length: number): string => `EH3.${'x'.repeat(length - 'EH3.'.length - 2)}.1`;
  test.each([['a package', toPackCode(fullPack()), 'too-new'], ['the longest that is looked at', signs(131_072), 'too-new'], ['one sign more', signs(131_073), 'too-big']])('%s is refused: %#', (_, code, reason) => {
    expect(in181(code)).toBe(reason);
    expect(fromShareCode(code)).toEqual({ ok: false, reason });
  });

  test('a theme without anything else is still opened there', () => {
    expect(in181(toPackCode(packOfTheme(plainTheme({ format: 2, css: CSS }))))).toBe('opened');
  });
});

test('60,000 letters are packed and unpacked at once', () => {
  const words = 'stack row name value icon size colour primary when state measure_temperature align center gap text part'.split(' ');
  const text = (seed: number): string => [...someBytes(2600, seed)].map((byte) => words[byte % words.length]).join(' ').slice(0, 15_000);
  const pack = packOfTheme(plainTheme(), { templates: { items: [RING, DIAL, idOf(1), idOf(2)].map((id, i) => ({ id, text: text(i + 3) })), kinds: {} } });
  expect(JSON.stringify(writtenPack(pack, 'icons')).length).toBeGreaterThan(60_000);
  expect(fromPackCode(toPackCode(pack))).toEqual({ ok: true, pack, dropped: [] });
  expect(busyFor(() => fromPackCode(toPackCode(pack)), 50, 10)).toBeLessThan(50);
});
