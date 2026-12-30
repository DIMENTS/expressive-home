import { describe, expect, test } from 'vitest';
import { FILE_LIMITS, INCOMING_LIMITS } from '../../src/files/limits';
import { SKY_FILLED, type LiveTheme } from '../../src/theme/live-file';
import { normalizeThemes } from '../../src/theme/looks-doc';
import { PACK_LIMITS, codeIcons, fromPackText, packApp, packFormat, packText, parsePack, writtenPack, type PackFile, type StylePack } from '../../src/theme/package-file';
import { toFileText } from '../../src/theme/share-code';
import { minimumApp, parseThemeFile, written } from '../../src/theme/theme-file';
import type { ThemeFile } from '../../src/theme/look';
import { DIAL, FONT, ICON, LIVE, PHOTO, RING, base64, lineOf, packFile, packOfTheme, plainTheme, ringText, someBytes } from '../helpers/style-packs';

const BARE = { format: 3, id: 't-4k2p9x0q7m1c8z3r', base: 'rustig' };
function taken(raw: unknown): { pack: StylePack; dropped: string[] } {
  const parsed = parsePack(raw);
  if (!parsed.ok) throw new Error(parsed.reason);
  return { pack: parsed.pack, dropped: parsed.dropped };
}
const template = (id: string, text = ringText) => ({ id, text });
const templates = (items: unknown, kinds: unknown = {}, more: object = {}) => ({ ...BARE, templates: { version: 1, items, kinds, ...more } });
const idOf = (i: number): string => `tpl-${String(i).padStart(16, '0')}`;

describe('there and back', () => {
  test('a whole package comes back exactly as it was written', () => {
    const { pack, dropped } = taken(packFile());
    expect(dropped).toEqual([]);
    expect(pack.theme).toMatchObject({ format: 2, id: 't-4k2p9x0q7m1c8z3r', name: 'Nachtzwaluw', base: 'leeg', css: { version: 2 } });
    expect(pack.live).toEqual(LIVE);
    expect(pack.templates!.items.map(({ id }) => id)).toEqual([RING, DIAL]);
    expect(pack.templates!.kinds).toEqual({ light: RING, sensor: DIAL, guard: false, any: 'tpl-start-plain' });
    expect([...pack.bytes]).toEqual([['nachtletter', FONT], ['maan', ICON], ['auto', PHOTO]]);
    expect(JSON.stringify(writtenPack(pack, 'all'))).toBe(JSON.stringify(packFile()));
    expect(fromPackText(packText(pack))).toEqual({ ok: true, pack, dropped: [] });
  });

  test('with parts that are empty or left out it is the same from the first time it is written', () => {
    const { userSeed: _user, ...file } = packFile();
    const { pack, dropped } = taken({ ...file, values: { both: {}, light: {}, dark: {} }, css: { version: 2, text: '…' } });
    expect([dropped, pack.theme.userSeed, pack.theme.values]).toEqual([[], true, undefined]);
    expect(fromPackText(packText(pack))).toEqual({ ok: true, pack, dropped: [] });
  });

  test.each<[string, ThemeFile]>([
    ['1', plainTheme()],
    ['2', plainTheme({ format: 2, values: { dark: { 'page-bg': '#101010' } }, css: { version: 1, text: ':part(tile) { margin: 0 }' } })],
    ['2, that no longer needs it', plainTheme({ format: 2, values: { both: {} } })],
  ])('a theme of format %s is a package with only a theme, and is written just as a theme is', (_, theme) => {
    const parsed = parseThemeFile(theme);
    expect(parsePack(theme)).toEqual({ ok: true, pack: packOfTheme(parsed.ok ? parsed.file : plainTheme()), dropped: [] });
    for (const embed of ['none', 'icons', 'all'] as const) expect(JSON.stringify(writtenPack(packOfTheme(theme), embed))).toBe(JSON.stringify(written(theme)));
    expect(packText(packOfTheme(theme))).toBe(toFileText(theme));
    expect(fromPackText(toFileText(theme))).toMatchObject({ ok: true, pack: { files: [] } });
  });

  test('the theme in it is one of the lowest format that holds it, as it can be kept', () => {
    const { pack } = taken({ ...BARE, name: 'Kaal', templates: { version: 1, items: [], kinds: { light: false } } });
    expect(pack.theme).toMatchObject({ format: 1, name: 'Kaal' });
    expect(normalizeThemes([pack.theme])).toHaveLength(1);
  });

  test('nothing that keeps themes ever takes a package for one', () => {
    expect(parseThemeFile(packFile())).toEqual({ ok: false, reason: 'too-new' });
    expect(normalizeThemes([packFile()])).toEqual([]);
  });
});

describe('the format, and the oldest version that shows it all', () => {
  const of = (theme: ThemeFile, more: Partial<StylePack> = {}) => { const pack = packOfTheme(theme, more); return [packFormat(pack), packApp(pack)]; };
  test('only what an older version does not know makes it a package', () => {
    const plain = plainTheme();
    const values = plainTheme({ format: 2, values: { both: { 'page-bg': '#fff' } } });
    expect(of(plain)).toEqual([1, minimumApp(plain)]);
    expect(of(values)).toEqual([2, minimumApp(values)]);
    expect(of(plain, { templates: { items: [], kinds: {} }, live: {} })).toEqual([1, minimumApp(plain)]);
    expect(of(plain, { templates: { items: [], kinds: { light: false } } })).toEqual([3, '1.9.0']);
    expect(of(plain, { templates: { items: [template(RING)], kinds: {} } })).toEqual([3, '1.9.0']);
    expect(of(plain, { live: { seed: SKY_FILLED } })).toEqual([3, '1.9.0']);
    expect(of(plain, { files: [lineOf('maan', 'icon', ICON)] })).toEqual([3, '1.9.0']);
  });

  test('one file that is named in a value or in the CSS is enough', () => {
    expect(of(plainTheme({ format: 2, values: { dark: { 'page-photo': 'asset:auto' } } }))).toEqual([3, '1.9.0']);
    expect(of(plainTheme({ format: 2, css: { version: 1, text: ':part(tile) { background-image: url("asset:auto") }' } }))).toEqual([3, '1.9.0']);
  });
});

describe('templates', () => {
  test('no more than there may be, none that is too long, each once, and none that would be one the app has itself', () => {
    const items = Array.from({ length: PACK_LIMITS.templates + 1 }, (_, i) => template(idOf(i)));
    const many = taken(templates(items));
    expect([many.pack.templates!.items.length, many.dropped]).toEqual([PACK_LIMITS.templates, [`templates.items.${idOf(PACK_LIMITS.templates)}`]]);
    const long = 'é'.repeat(PACK_LIMITS.templateBytes / 2);
    const { pack, dropped } = taken(templates([template(RING, long), template(DIAL, `${long}.`), template(RING, 'another'), template('tpl-start-dimmer'), template('widget:abc'), { id: idOf(1) }, 'x', { ...template(idOf(2)), rev: 4 }]));
    expect(pack.templates!.items).toEqual([template(RING, long), template(idOf(2))]);
    expect(dropped).toEqual([DIAL, RING, 'tpl-start-dimmer', 'widget:abc', idOf(1), '6', `${idOf(2)}.rev`].map((at) => `templates.items.${at}`));
  });

  test('a kind has a template that came along, one the app has, or the plain tile; never a widget', () => {
    const { pack, dropped } = taken(templates([template(RING), template(DIAL, 'x'.repeat(PACK_LIMITS.templateBytes + 1))], {
      light: RING, sensor: DIAL, climate: 'tpl-9999999999999999', guard: false, any: 'tpl-start-plain', switch: 'widget:abc', camera: false, toaster: RING, fan: true, cover: null,
    }));
    expect(pack.templates!.kinds).toEqual({ light: RING, guard: false, any: 'tpl-start-plain' });
    expect(dropped).toEqual([`templates.items.${DIAL}`, ...['sensor', 'climate', 'switch', 'camera', 'toaster', 'fan', 'cover'].map((kind) => `templates.kinds.${kind}`)]);
  });

  test('what is no list of templates falls away as a whole; one of a later kind is too new', () => {
    for (const wrong of ['x', [], null, { items: [template(RING)], kinds: {} }, { version: 0, items: [template(RING)] }, { version: '1', items: [template(RING)] }]) {
      expect([wrong, taken({ ...BARE, templates: wrong })]).toEqual([wrong, { pack: expect.not.objectContaining({ templates: expect.anything() }) as StylePack, dropped: ['templates'] }]);
    }
    expect(parsePack({ ...BARE, templates: { version: 2, items: [], kinds: {} } })).toEqual({ ok: false, reason: 'too-new' });
    const { pack, dropped } = taken(templates('x', [], { slots: { lamp: { deviceId: 'x' } } }));
    expect([pack.templates, dropped]).toEqual([undefined, ['templates.slots', 'templates.items', 'templates.kinds']]);
  });
});

describe('files', () => {
  const files = (list: unknown, embedded?: unknown) => taken({ ...BARE, files: list, ...(embedded === undefined ? {} : { embedded }) });
  test('each says its name, kind, type, size and check number, and says it once', () => {
    const good = [lineOf('auto', 'photo', PHOTO, 'image/jpeg'), lineOf('maan', 'icon', ICON), lineOf('letter', 'font', FONT)];
    const line = good[1]!;
    const wrong = [
      { ...line, name: 'Maan' }, { ...line, name: 7 }, { ...line, name: 'a', kind: 'sound' }, { ...line, name: 'b', type: 'image/png' }, { ...line, name: 'c', bytes: 0 }, { ...line, name: 'd', bytes: 1.5 }, { ...line, name: 'e', bytes: '9' },
      { ...line, name: 'f', crc: 'ABCDEF01' }, { ...line, name: 'g', crc: 'abcdef0' }, { ...line, name: 'h', crc: 12345678 }, 'maan', null,
    ];
    const { pack, dropped } = files([...good, ...wrong, { ...line, bytes: 5 }, { ...line, name: 'ster', deviceId: 'x' }]);
    expect(pack.files).toEqual([...good, { ...line, name: 'ster' }]);
    expect(pack.bytes.size).toBe(0);
    expect(dropped).toEqual(['3', '4', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', '13', '14', 'maan', 'ster.deviceId'].map((at) => `files.${at}`));
    expect(files('x').dropped).toEqual(['files']);
  });

  test('two hundred files, and not one more', () => {
    const list = Array.from({ length: PACK_LIMITS.files + 1 }, (_, i) => lineOf(`maan-${i}`, 'icon', ICON));
    expect(files(list.slice(1)).pack.files).toHaveLength(PACK_LIMITS.files);
    expect(parsePack({ ...BARE, files: list })).toEqual({ ok: false, reason: 'too-big' });
    expect([PACK_LIMITS.files, PACK_LIMITS.whole]).toEqual([INCOMING_LIMITS.files, INCOMING_LIMITS.bytes]);
  });

  test('contents without a line, of another size or with another check number fall away; the line stays', () => {
    const lines = [lineOf('auto', 'photo', PHOTO), lineOf('maan', 'icon', ICON), lineOf('letter', 'font', FONT), lineOf('ster', 'icon', ICON)];
    const other = Uint8Array.from(FONT, (byte, i) => (i === 400 ? byte ^ 1 : byte));
    const { pack, dropped } = files(lines, { auto: base64(PHOTO.subarray(1)), maan: base64(ICON), letter: base64(other), ster: 7, zon: base64(ICON), 'Not a name': 'x' });
    expect(pack.files).toEqual(lines);
    expect([...pack.bytes.keys()]).toEqual(['maan']);
    expect(dropped).toEqual(['auto', 'letter', 'ster', 'zon', 'Not a name'].map((name) => `embedded.${name}`));
    // just as many signs, but no contents
    expect(files([lineOf('maan', 'icon', someBytes(3))], { maan: '!!!!' })).toMatchObject({ dropped: ['embedded.maan'] });
    expect(files(lines, 'x').dropped).toEqual(['embedded']);
    expect(files(undefined, { maan: base64(ICON) }).dropped).toEqual(['embedded.maan']);
  });

  test.each(['photo', 'font', 'icon'] as const)('a %s is never larger than its kind may be', (kind) => {
    const most = someBytes(FILE_LIMITS[kind]);
    expect(files([lineOf('one', kind, most)], { one: base64(most) }).pack.bytes.get('one')).toHaveLength(most.length);
    const more = someBytes(FILE_LIMITS[kind] + 1);
    expect(parsePack({ ...BARE, files: [lineOf('one', kind, more)], embedded: { one: base64(more) } })).toEqual({ ok: false, reason: 'too-big' });
  });

  test('all contents together fit in what one package may bring, to the byte', () => {
    const whole = someBytes(FILE_LIMITS.photo);
    const list = (last: number) => {
      const parts = [...Array.from({ length: PACK_LIMITS.whole / FILE_LIMITS.photo - 1 }, () => whole), whole.subarray(0, last), someBytes(1)];
      return { ...BARE, files: parts.map((bytes, i) => lineOf(`deel-${i}`, 'photo', bytes)), embedded: Object.fromEntries(parts.map((bytes, i) => [`deel-${i}`, base64(bytes)])) };
    };
    expect(taken(list(FILE_LIMITS.photo - 1)).pack.bytes.size).toBe(9);
    expect(parsePack(list(FILE_LIMITS.photo))).toEqual({ ok: false, reason: 'too-big' });
  });
});

describe('how large it may be', () => {
  const css = (length: number) => ({ version: 2, text: 'x'.repeat(length) });
  test('the theme in it keeps its own limit', () => {
    expect(parsePack({ ...BARE, css: css(65_000) }).ok).toBe(true);
    expect(parsePack({ ...BARE, css: css(65_600) })).toEqual({ ok: false, reason: 'too-big' });
  });

  test('all of it without the contents of its files has a limit of its own', () => {
    const items = Array.from({ length: PACK_LIMITS.templates }, (_, i) => template(idOf(i), 'x'.repeat(10_000)));
    const size = (raw: object): number => new TextEncoder().encode(JSON.stringify(raw)).length;
    const raw = templates(items, {}, { note: '' });
    const upTo = (more: number) => templates(items, {}, { note: 'é'.repeat((PACK_LIMITS.bytes - size(raw)) / 2 | 0) + 'x'.repeat((PACK_LIMITS.bytes - size(raw)) % 2 + more) });
    expect(size(upTo(0))).toBe(PACK_LIMITS.bytes);
    expect(parsePack(upTo(0))).toMatchObject({ ok: true, dropped: ['templates.note'] });
    expect(parsePack(upTo(1))).toEqual({ ok: false, reason: 'too-big' });
    // the contents do not count for it
    const photo = someBytes(300_000);
    expect(parsePack({ ...upTo(0), templates: { version: 1, items }, files: [lineOf('auto', 'photo', photo)], embedded: { auto: base64(photo) } }).ok).toBe(true);
  });

  test('the text of a file is measured before it is read', () => {
    expect(fromPackText(`"${'x'.repeat(PACK_LIMITS.fileLength)}`)).toEqual({ ok: false, reason: 'too-big' });
    expect(fromPackText('{"format":')).toEqual({ ok: false, reason: 'not-a-theme' });
    expect(fromPackText('['.repeat(200_000))).toEqual({ ok: false, reason: 'not-a-theme' });
    // a theme alone in a file has the room it always had
    const theme = JSON.stringify(plainTheme());
    expect(fromPackText(theme + ' '.repeat(131_072 - theme.length)).ok).toBe(true);
    expect(fromPackText(theme + ' '.repeat(131_073 - theme.length))).toEqual({ ok: false, reason: 'too-big' });
  });

  test('a large file of a later format says that it is of a later version, not that it has to be smaller', () => {
    const large = (format: unknown): string => JSON.stringify({ ...packFile(), format, embedded: { auto: 'x'.repeat(200_000) } });
    for (const format of [4, 12]) expect(fromPackText(large(format))).toEqual({ ok: false, reason: 'too-new' });
    // what is no format of a package has no more room than a theme
    for (const format of [1, 2, 0, -4, 4.5, '4', null, undefined]) expect([format, fromPackText(large(format))]).toEqual([format, { ok: false, reason: 'too-big' }]);
    for (const none of [`"${'x'.repeat(200_000)}"`, `[${'4,'.repeat(100_000)}4]`]) expect(fromPackText(none)).toEqual({ ok: false, reason: 'too-big' });
  });
});

test('what is no theme, or of a later format, is refused as a theme is', () => {
  for (const raw of [null, undefined, 7, 'x', [], {}, { format: 3 }, { format: 0, base: 'glas' }, { format: '3', base: 'glas' }, { format: 3.5, base: 'glas' }]) expect([raw, parsePack(raw)]).toEqual([raw, { ok: false, reason: 'not-a-theme' }]);
  expect(parsePack({ ...packFile(), format: 4 })).toEqual({ ok: false, reason: 'too-new' });
  expect(parsePack({ ...packFile(), base: 'later' })).toEqual({ ok: false, reason: 'too-new' });
});

test('what a theme does not know, and what follows something it may not, is named and left out', () => {
  const { pack, dropped } = taken({
    ...packFile(), south: true, themeSlots: { a: 1 },
    live: { ...LIVE, south: true, both: { ...LIVE.both, 'c-error': SKY_FILLED } },
  });
  expect(pack.live).toEqual(LIVE);
  expect(dropped.sort()).toEqual(['live.both.c-error', 'live.south', 'south', 'themeSlots']);
  expect(JSON.stringify(pack)).not.toMatch(/south|Slots/);
});

describe('what is written', () => {
  const icon = (name: string, bytes: number): [PackFile, Uint8Array] => { const own = someBytes(bytes, name.length + 1); return [lineOf(name, 'icon', own), own]; };
  const packWith = (list: [PackFile, Uint8Array][]): StylePack => packOfTheme(plainTheme(), { files: list.map(([line]) => line), bytes: new Map(list.map(([line, bytes]) => [line.name, bytes])) });

  test('in a code only the icons that fit go along: each by itself, and together', () => {
    const { codeIcon, codeIcons: together } = PACK_LIMITS;
    const pack = packWith([
      icon('een', codeIcon), icon('te-groot', codeIcon + 1), [lineOf('auto', 'photo', PHOTO), PHOTO], icon('twee', codeIcon), icon('drie', codeIcon), icon('vier', codeIcon - 100), icon('vijf', 101), icon('zes', 100), icon('zeven', 1),
    ]);
    const kept = ['een', 'twee', 'drie', 'vier', 'zes'];
    expect(kept.reduce((sum, name) => sum + pack.bytes.get(name)!.length, 0)).toBe(together);
    expect([...codeIcons(pack.files)]).toEqual(kept);
    const shown = writtenPack(pack, 'icons');
    expect(Object.keys(shown['embedded'] as object)).toEqual(kept);
    expect(shown['files']).toEqual(pack.files);
    expect(writtenPack(pack, 'none')).not.toHaveProperty('embedded');
    expect(Object.keys(writtenPack(pack, 'all')['embedded'] as object)).toEqual(pack.files.map(({ name }) => name));
  });

  test('a file of which the contents did not come keeps its line', () => {
    const { pack } = taken(packFile());
    const less = { ...pack, bytes: new Map([...pack.bytes].filter(([name]) => name !== 'auto')) };
    const back = fromPackText(packText(less));
    expect(back).toEqual({ ok: true, pack: less, dropped: [] });
    expect(back.ok && back.pack.files.map(({ name }) => name)).toEqual(['nachtletter', 'maan', 'auto']);
  });

  test('never which device is chosen, a place that is filled in, or where on earth the house is, also when it is put in', () => {
    const { pack } = taken(packFile());
    const more = { slots: { lamp: { deviceId: 'lamp-of-house' } }, themeSlots: { x: { lamp: { deviceId: 'lamp-of-house' } } }, houseSlots: { lamp: { deviceId: 'lamp-of-house' } }, south: true, deviceId: 'lamp-of-house' };
    const full = {
      ...pack, ...more,
      theme: { ...pack.theme, ...more },
      live: { ...pack.live, ...more, seed: { ...pack.live!.seed, ...more } } as LiveTheme,
      templates: { ...pack.templates!, ...more, items: pack.templates!.items.map((item) => ({ ...item, ...more })), kinds: { ...pack.templates!.kinds, ...more } as StylePack['templates'] extends { kinds: infer K } | undefined ? K : never },
      files: pack.files.map((line) => ({ ...line, ...more })),
    };
    for (const embed of ['none', 'icons', 'all'] as const) expect(JSON.stringify(writtenPack(full, embed))).toBe(JSON.stringify(writtenPack(pack, embed)));
    const theme = plainTheme();
    expect(packText(packOfTheme({ ...theme, ...more } as ThemeFile))).toBe(toFileText(theme));
  });

  test('nor in the values, the knobs or the CSS of the theme', () => {
    const { pack } = taken(packFile());
    const more = { slots: { lamp: { deviceId: 'lamp-of-house' } }, themeSlots: {}, south: true, deviceId: 'lamp-of-house' };
    const withMore = (theme: ThemeFile): ThemeFile => ({
      ...theme, knobs: { ...theme.knobs, ...more }, values: { ...theme.values, ...more, both: { ...theme.values?.both, ...more } }, css: { ...theme.css!, ...more },
    } as unknown as ThemeFile);
    const alone = plainTheme({ format: 2, values: { both: { 'page-bg': '#e8e8f0' }, dark: {} }, css: { version: 1, text: ':part(tile) { margin: 0 }' } });
    for (const embed of ['none', 'icons', 'all'] as const) {
      expect(JSON.stringify(writtenPack({ ...pack, theme: withMore(pack.theme) }, embed))).toBe(JSON.stringify(writtenPack(pack, embed)));
      expect(JSON.stringify(writtenPack(packOfTheme(withMore(alone)), embed))).toBe(JSON.stringify(written(alone)));
    }
    // a knob that every theme has, with something else in it
    expect(writtenPack(packOfTheme(plainTheme({ knobs: { roundness: more } as unknown as ThemeFile['knobs'] })), 'all')['knobs']).toEqual({});
  });
});
