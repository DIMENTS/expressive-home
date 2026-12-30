import { expect, test } from 'vitest';
import { createTranslate } from '../../src/i18n';
import { starterText } from '../../src/templates/starters';
import type { TemplateEntry, TemplateKinds } from '../../src/templates/types';
import type { SeenFile } from '../../src/files/types';
import type { LiveTheme } from '../../src/theme/live-file';
import type { ThemeFile } from '../../src/theme/look';
import { PACK_LIMITS, fromPackText, packText, type StylePack } from '../../src/theme/package-file';
import { packOf, partsOf, type OutPart, type OutSource } from '../../src/theme/package-out';
import { withPicks } from '../../src/theme/picks';
import { fromPackCode, toPackCode, toShareCode } from '../../src/theme/share-code';
import { withoutAssets } from '../../src/theme/theme-assets';
import { fakeFiles } from '../helpers/files';
import { DIAL, FONT, ICON, LIVE, PHOTO, RING, lineOf, plainTheme, ringText, someBytes } from '../helpers/style-packs';

const NAMES = { rooms: ['Woonkamer', 'Keuken'], devices: ['Light', 'Leeslamp'], zones: ['Beneden'] };
const THEME = plainTheme().id;
const CONTENTS: Record<string, Uint8Array> = { nachtletter: FONT, maan: ICON, auto: PHOTO, ster: ICON.map((byte) => byte), meer: someBytes(2000, 5) };
const HOUSE_FILES: Partial<SeenFile>[] = [
  { name: 'nachtletter', kind: 'font', bytes: FONT.length }, { name: 'maan', kind: 'icon', bytes: ICON.length }, { name: 'ster', kind: 'icon', bytes: ICON.length },
  { name: 'auto', kind: 'photo', bytes: PHOTO.length }, { name: 'meer', kind: 'photo', bytes: 2000 },
];
const entry = (id: string, text: string, more: Partial<TemplateEntry> = {}): TemplateEntry => ({ id, text, from: 'house', rev: 3, ...more });
const strak = '<template name="Strak" for="sensor climate"><slot name="buiten" label="Buiten" for="sensor"/><face size="small"><icon src="asset:ster"/><value/></face></template>';

interface Said { theme?: ThemeFile; live?: LiveTheme; items?: TemplateEntry[]; kinds?: TemplateKinds; tiles?: string[]; files?: ReturnType<typeof fakeFiles> }
const source = ({ theme = plainTheme(), live, items = [], kinds = {}, tiles, files = fakeFiles(HOUSE_FILES, CONTENTS) }: Said = {}): OutSource => ({
  theme, ...(live ? { live } : {}), templates: { items, themes: { [theme.id]: { kinds, items: [], files: [] } } }, ...(tiles ? { tiles } : {}), files, names: NAMES,
});
const styled = (more: Partial<ThemeFile> = {}): ThemeFile => plainTheme({
  format: 2, values: { both: { 'font-family': 'asset:nachtletter' }, light: { 'page-photo': 'asset:auto' } }, css: { version: 2, text: '::part(tile) { background-image: url("asset:maan"); }\n' }, app: '1.9.0', ...more,
});
const whole = (): OutSource => source({ theme: styled(), live: LIVE, items: [entry(RING, ringText), entry(DIAL, strak)], kinds: { light: RING, sensor: DIAL, guard: false, any: 'tpl-start-plain' } });
const every = (parts: readonly OutPart[]): Set<string> => new Set(parts.map(({ id }) => id));
const but = (from: OutSource, ...ids: string[]): Set<string> => new Set(partsOf(from).map(({ id }) => id).filter((id) => !ids.includes(id)));
const file = { as: 'file', comments: true } as const;
const code = { as: 'code', comments: true } as const;
const names = (parts: readonly OutPart[]): string[] => parts.map(({ kind, name }) => `${kind} ${name}`);

// ----- what there is to choose from -----

test('a theme with nothing else has one part, and goes out as it always did', async () => {
  const theme = plainTheme();
  expect(partsOf(source({ theme }))).toEqual([{ id: 'look', kind: 'look', name: 'Avondlicht', bytes: 0, found: [], on: true, code: true }]);
  const { pack, left, bytes } = await packOf(source({ theme }), new Set(['look']), code);
  expect([toPackCode(pack), left, bytes]).toEqual([toShareCode(theme), [], toShareCode(theme).length]);
});

test('the parts stand in one order: the look, what is live, the templates, the icons together, the letters and the photos', () => {
  const parts = partsOf(whole());
  expect(names(parts)).toEqual(['look Avondlicht', 'live sfeerlamp, buiten', 'template Maanring', 'template Strak', 'icons maan, ster', 'font nachtletter', 'photo auto']);
  expect(parts.map(({ on }) => on)).toEqual([true, true, true, true, true, true, false]);
  expect(parts.map((part) => part.code)).toEqual([true, true, true, true, true, false, false]);
  expect(parts[0]).toMatchObject({ text: styled().css!.text, bytes: styled().css!.text.length, files: ['nachtletter', 'auto', 'maan'] });
  expect(parts[1]).toMatchObject({ slots: ['sfeerlamp', 'buiten'] });
  expect(parts[2]).toMatchObject({ id: RING, for: ['light'], text: ringText, bytes: ringText.length });
  expect(parts[2]).not.toHaveProperty('slots');
  expect(parts[3]).toMatchObject({ id: DIAL, for: ['sensor', 'climate'], slots: ['Buiten'], files: ['ster'] });
  expect(parts[4]).toMatchObject({ files: ['maan', 'ster'], bytes: 2 * ICON.length });
  expect(parts[5]).toMatchObject({ files: ['nachtletter'], bytes: FONT.length });
});

test('the templates of single tiles go along only when they are asked for, each once', () => {
  const items = [entry(RING, ringText), entry(DIAL, strak)];
  expect(names(partsOf(source({ items, kinds: { light: RING } })))).toEqual(['look Avondlicht', 'template Maanring']);
  expect(names(partsOf(source({ items, kinds: { light: RING }, tiles: [RING, DIAL, DIAL, 'tpl-gonegonegonegone', 'widget:abc'] })))).toEqual(['look Avondlicht', 'template Maanring', 'template Strak', 'icons ster']);
});

test.each(['nl', 'en'] as const)('one of the app itself as it was added in %s is no part: only its id goes along', async (language) => {
  const text = starterText('tpl-start-ring', createTranslate(language))!;
  const from = source({ items: [entry('tpl-start-ring', text)], kinds: { climate: 'tpl-start-ring' }, tiles: ['tpl-start-ring'] });
  expect(names(partsOf(from))).toEqual(['look Avondlicht']);
  const { pack } = await packOf(from, new Set(['look']), file);
  expect(pack.templates).toEqual({ items: [], kinds: { climate: 'tpl-start-ring' } });
});

test('one of the app that the house changed is a part like any other, with an id of its own that stays the same for this theme', async () => {
  const chosen = starterText('tpl-start-photo', createTranslate('nl'), 'asset:auto')!;
  const from = (text: string, theme = plainTheme()): OutSource => source({ theme, items: [entry('tpl-start-photo', text)], kinds: { car: 'tpl-start-photo', tank: 'tpl-start-photo' } });
  const [, part, photo] = partsOf(from(chosen));
  expect([part?.kind, part?.text, photo?.id]).toEqual(['template', chosen, 'file:auto']);
  expect(part!.id).toMatch(/^tpl-[a-z0-9]{16}$/);
  const { pack } = await packOf(from(chosen), new Set(['look', part!.id]), file);
  expect(pack.templates).toEqual({ items: [{ id: part!.id, text: chosen }], kinds: { car: part!.id, tank: part!.id } });
  expect(partsOf(from(chosen.replace('xl', 'l')))[1]!.id).toBe(part!.id);
  expect(partsOf(from(chosen, plainTheme({ id: 't-fedcba9876543210' })))[1]!.id).not.toBe(part!.id);
});

test('a widget never goes along, for a kind neither', async () => {
  const from = source({ items: [entry(RING, ringText)], kinds: { light: RING, sensor: 'widget:w-0123456789abcdef' as never } });
  expect((await packOf(from, every(partsOf(from)), file)).pack.templates).toEqual({ items: [{ id: RING, text: ringText }], kinds: { light: RING } });
});

test('the files come from letters, photos, shapes, icons of a kind and CSS, and one that is gone or lost has no part', () => {
  const theme = withPicks(styled({ values: { both: { 'font-family': 'asset:nachtletter', 'font-display': 'asset:titels' }, dark: { 'page-photo': 'asset:meer' } } }), { iconOn: { file: 'asset:vorm' }, iconFile: { icon: 'lightbulb', ref: { file: 'asset:lampje', colours: true } } });
  const files = fakeFiles([...HOUSE_FILES, { name: 'titels', kind: 'font' }, { name: 'vorm', kind: 'icon' }, { name: 'lampje', kind: 'icon' }]);
  const list = (from: ReturnType<typeof fakeFiles>): string[] => partsOf(source({ theme, files: from })).filter(({ kind }) => kind !== 'look').flatMap((part) => part.files!).sort();
  expect(list(files)).toEqual(['lampje', 'maan', 'meer', 'nachtletter', 'titels', 'vorm']);
  expect(list(fakeFiles([{ name: 'titels', kind: 'font', lost: 'key' }, { name: 'vorm', kind: 'icon' }]))).toEqual(['vorm']);
});

test('an icon that is too large for a code, or one too many, stays behind there', async () => {
  const icon = (name: string, bytes: number): Partial<SeenFile> => ({ name, kind: 'icon', bytes });
  const all = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name, at) => [name, someBytes(name === 'a' ? 9000 : 7000, at + 1)]));
  const theme = styled({ values: {}, css: { version: 2, text: Object.keys(all).map((name) => `::part(tile-${name}) { background: url("asset:${name}"); }`).join('\n') } });
  const from = source({ theme, files: fakeFiles(Object.entries(all).map(([name, bytes]) => icon(name, bytes.length)), all) });
  expect(partsOf(from)[1]).toMatchObject({ kind: 'icons', code: true });
  const { pack, left, bytes } = await packOf(from, every(partsOf(from)), code);
  expect([...pack.bytes.keys()]).toEqual(['b', 'c', 'd', 'e']);
  expect(left).toMatchObject([{ id: 'icons', name: 'a, f, g', files: ['a', 'f', 'g'], bytes: 23_000 }]);
  expect(pack.files).toHaveLength(7);
  expect(bytes).toBe(toPackCode(pack).length);
  const only = source({ theme: styled({ values: {}, css: { version: 2, text: '::part(tile) { background: url("asset:a"); }' } }), files: fakeFiles([icon('a', 9000)], all) });
  expect(partsOf(only)[1]).toMatchObject({ kind: 'icons', code: false });
});

// ----- what was ticked -----

test('what was ticked comes back from the file exactly', async () => {
  const from = whole();
  const { pack, left, bytes } = await packOf(from, every(partsOf(from)), file);
  expect(fromPackText(packText(pack))).toEqual({ ok: true, pack, dropped: [] });
  expect(pack).toEqual({
    theme: styled(), live: LIVE,
    templates: { items: [{ id: RING, text: ringText }, { id: DIAL, text: strak }], kinds: { light: RING, sensor: DIAL, guard: false, any: 'tpl-start-plain' } },
    files: [lineOf('nachtletter', 'font', FONT), lineOf('auto', 'photo', PHOTO), lineOf('maan', 'icon', ICON), lineOf('ster', 'icon', ICON)],
    bytes: new Map([['nachtletter', FONT], ['auto', PHOTO], ['maan', ICON], ['ster', ICON]]),
  } satisfies StylePack);
  expect([left, bytes]).toEqual([[], new TextEncoder().encode(packText(pack)).length]);
});

test('a code holds the icons, and says that the letters and the photos stay behind', async () => {
  const from = whole();
  const { pack, left, bytes } = await packOf(from, but(from, 'file:auto'), code);
  expect(names(left)).toEqual(['font nachtletter', 'photo auto']);
  expect([...pack.bytes.keys()]).toEqual(['maan', 'ster']);
  expect(pack.files.map(({ name }) => name)).toEqual(['nachtletter', 'auto', 'maan', 'ster']);
  expect(bytes).toBe(toPackCode(pack).length);
  expect(fromPackCode(toPackCode(pack))).toEqual({ ok: true, pack, dropped: [] });
});

test('a template that was turned off takes its kinds with it, and a file only when nothing else names that', async () => {
  const from = whole();
  const { pack } = await packOf(from, but(from, DIAL), file);
  expect(pack.templates).toEqual({ items: [{ id: RING, text: ringText }], kinds: { light: RING, guard: false, any: 'tpl-start-plain' } });
  expect(pack.files.map(({ name }) => name)).toEqual(['nachtletter', 'auto', 'maan']);
  const shared = source({ theme: styled({ values: {}, css: { version: 2, text: '/* asset:ster */' } }), items: [entry(DIAL, strak)], kinds: { sensor: DIAL } });
  expect((await packOf(shared, but(shared, DIAL), file)).pack.files.map(({ name }) => name)).toEqual(['ster']);
});

test('a file that was turned off is still said, without its contents', async () => {
  const from = whole();
  const { pack, left } = await packOf(from, but(from, 'file:auto', 'icons'), file);
  expect(pack.files.map(({ name }) => name)).toEqual(['nachtletter', 'auto', 'maan', 'ster']);
  expect(pack.files[1]).toEqual(lineOf('auto', 'photo', PHOTO));
  expect([[...pack.bytes.keys()], left]).toEqual([['nachtletter'], []]);
});

test('what is live and the look can be turned off as well; the name and the base stay, for a pack always has a theme', async () => {
  const from = whole();
  expect((await packOf(from, but(from, 'live'), file)).pack).not.toHaveProperty('live');
  const { pack } = await packOf(from, but(from, 'look'), file);
  expect(pack.theme).toEqual({ format: 1, id: THEME, name: 'Avondlicht', maker: 'noorderlicht', base: 'glas', seed: null, userSeed: true, knobs: {}, app: '1.9.0' });
  expect(pack.files.map(({ name }) => name)).toEqual(['ster']);
  expect(fromPackText(packText(pack))).toEqual({ ok: true, pack, dropped: [] });
});

test('a file whose contents cannot be had has no line, and is said to stay behind', async () => {
  const files = fakeFiles(HOUSE_FILES, CONTENTS);
  const from = { ...whole(), files };
  files.bytes.mockResolvedValueOnce(null);
  const { pack, left } = await packOf(from, every(partsOf(from)), file);
  expect([pack.files.map(({ name }) => name), names(left)]).toEqual([['auto', 'maan', 'ster'], ['font nachtletter']]);
});

test('a theme that only names files that are not here goes out as it always did', async () => {
  const theme = styled({ css: { version: 1, text: '::part(tile) { color: red; }' } });
  const from = source({ theme, files: fakeFiles([]) });
  expect(partsOf(from)).toHaveLength(1);
  expect(toPackCode((await packOf(from, new Set(['look']), code)).pack)).toBe(toShareCode(withoutAssets(theme)));
});

test('no more templates go along than a pack can hold, and the last of them stay behind', async () => {
  const ids = Array.from({ length: PACK_LIMITS.templates + 2 }, (_, at) => `tpl-${String(at).padStart(16, '0')}`);
  const from = source({ items: ids.map((id, at) => entry(id, ringText.replace('Maanring', `Ring ${at}`))), tiles: ids });
  const { pack, left } = await packOf(from, every(partsOf(from)), file);
  expect([pack.templates!.items.length, names(left)]).toEqual([PACK_LIMITS.templates, ['template Ring 20', 'template Ring 21']]);
});

test('what is too large says of how much', async () => {
  const files = fakeFiles([{ name: 'auto', bytes: PACK_LIMITS.whole + 1 }], { auto: new Uint8Array(PACK_LIMITS.whole + 1) });
  const from = source({ theme: styled({ values: { both: { 'page-photo': 'asset:auto' } }, css: undefined }), files });
  expect((await packOf(from, every(partsOf(from)), file)).over).toEqual({ bytes: PACK_LIMITS.whole + 1, limit: PACK_LIMITS.whole });
  expect((await packOf(from, new Set(['look']), file)).over).toBeNull();
  const ids = Array.from({ length: PACK_LIMITS.templates }, (_, at) => `tpl-${String(at).padStart(16, '0')}`);
  const long = (at: number): string => ringText.replace('in het midden', String.fromCharCode(97 + at).repeat(15_000));
  const many = source({ items: ids.map((id, at) => entry(id, long(at))), tiles: ids });
  const { over, pack } = await packOf(many, every(partsOf(many)), file);
  expect([over!.limit, over!.bytes > PACK_LIMITS.bytes, fromPackText(packText(pack))]).toEqual([PACK_LIMITS.bytes, true, { ok: false, reason: 'too-big' }]);
  // hardly anything in here comes twice, so a code cannot make it smaller
  const mixed = (at: number): string => ringText.replace('in het midden', [...someBytes(15_000, at + 1)].map((byte) => (byte % 36).toString(36)).join(''));
  const dense = source({ items: ids.slice(0, 15).map((id, at) => entry(id, mixed(at))), tiles: ids });
  const [asFile, asCode] = [await packOf(dense, every(partsOf(dense)), file), await packOf(dense, every(partsOf(dense)), code)];
  expect([asFile.over, asCode.over]).toEqual([null, { bytes: asCode.bytes, limit: PACK_LIMITS.codeLength }]);
});

// ----- names of this house -----

const told = `<!-- voor de WOONKAMER -->
<template name="Ring van de keuken" for="light"><slot name="lees" label="Leeslamp" for="light"/>
  <face size="small"><text>Beneden is het {if lees.dim = "Keuken"}{lees.light}{end}</text><!-- Light, in het midden --></face>
  <css>.a { color: red; } /* Keuken */</css>
</template>`;
const marked = (part: OutPart): string[] => part.found.map(({ name, what, where, from, to }) => `${where} ${what} ${name}: ${(part.text ?? part.name).slice(from, to)}`);

test('a name of this house is found in comments, labels, text and CSS, with its place, and not in the tags themselves', () => {
  const [, part] = partsOf(source({ items: [entry(RING, told)], kinds: { light: RING } }));
  expect(marked(part!)).toEqual([
    'comment room Woonkamer: WOONKAMER', 'text room Keuken: keuken', 'text device Leeslamp: Leeslamp', 'text zone Beneden: Beneden', 'text room Keuken: Keuken', 'comment device Light: Light', 'text room Keuken: Keuken',
  ]);
});

test('a name of this house is found in what a block is shown for, however its quotation marks are written, and the names of values are not', () => {
  const when = [
    `<name when='name = "Leeslamp"'/>`, '<name when="room = &quot;De Keuken&quot; and light"/>', '<name when="room = “woonkamer”"/>', '<stack when="name = &quot;Rust &amp; Ruimte&quot;"><name/></stack>',
    // one that nobody can read goes along as well
    `<name when='room = "Beneden'/>`, '<icon name="leeslamp"/>',
  ];
  const text = `<template name="Strak" for="light"><face size="small">${when.join('')}</face></template>`;
  const from = source({ items: [entry(RING, text)], kinds: { light: RING } });
  const [, part] = partsOf({ ...from, names: { ...NAMES, devices: [...NAMES.devices, 'Rust & Ruimte', 'when'] } });
  expect(marked(part!)).toEqual([
    'text device Leeslamp: Leeslamp', 'text room Keuken: Keuken', 'text room Woonkamer: woonkamer', 'text device Rust & Ruimte: Rust &amp; Ruimte', 'text zone Beneden: Beneden', 'text device Leeslamp: leeslamp',
  ]);
});

test('a name of this house is found in a text with a mistake in it, as that goes along as well', () => {
  const texts = ['{if room = Keuken}Aan{end}', '{if name = &quot;Leeslamp&quot;}Aan{end}', 'Hier {Beneden', '{when} {if when}Uit{end}'];
  const text = `<template name="Strak" for="light"><face size="small">${texts.map((one) => `<text>${one}</text>`).join('')}</face></template>`;
  const from = source({ items: [entry(RING, text)], kinds: { light: RING } });
  const [, part] = partsOf({ ...from, names: { ...NAMES, devices: [...NAMES.devices, 'when'] } });
  expect(marked(part!)).toEqual(['text room Keuken: Keuken', 'text device Leeslamp: Leeslamp', 'text zone Beneden: Beneden']);
});

test('a name is found in the CSS of the theme, in a place that follows something and in the name of a file', () => {
  const theme = styled({ values: {}, css: { version: 2, text: '/* zoals in de keuken */ ::part(tile) { background: url("asset:foto-woonkamer"), url("asset:leeslamp"); }' } });
  const live: LiveTheme = { seed: { source: 'lamp', colours: {}, slot: 'keuken' } };
  const files = fakeFiles([{ name: 'foto-woonkamer' }, { name: 'leeslamp', kind: 'icon' }]);
  const parts = partsOf(source({ theme, live, files }));
  expect(parts.map(marked)).toEqual([
    ['text room Keuken: keuken', 'text room Woonkamer: woonkamer', 'text device Leeslamp: leeslamp'], ['text room Keuken: keuken'], ['file device Leeslamp: leeslamp'], ['file room Woonkamer: woonkamer'],
  ]);
  expect(parts[3]!.found[0]).toMatchObject({ file: 'foto-woonkamer' });
});

test('without the comments what they say is not found any more, and no comment goes out', async () => {
  const broken = '<template name="Half" for="sensor"><!-- Woonkamer --><face size="small"><name/></template>';
  const from = source({ items: [entry(RING, told), entry(DIAL, broken)], kinds: { light: RING, sensor: DIAL } });
  const parts = partsOf(from, { comments: false });
  expect(parts.flatMap(({ found }) => found).filter(({ where }) => where === 'comment')).toEqual([]);
  expect(marked(parts[1]!)).toContain('text device Leeslamp: Leeslamp');
  expect(partsOf(from)[2]!.found).toMatchObject([{ name: 'Woonkamer', where: 'comment' }]);
  const { pack } = await packOf(from, every(parts), { as: 'file', comments: false });
  expect(packText(pack)).not.toContain('<!--');
  expect(pack.templates!.items[0]!.text).toBe(parts[1]!.text);
  expect(packText((await packOf(from, every(parts), file)).pack)).toContain('<!-- voor de WOONKAMER -->');
});

test('nothing of the house itself goes along: no device, no place that was filled in, no side of the world', async () => {
  const DEVICE = '11111111-2222-3333-4444-555555555555';
  const live = { ...LIVE, house: { south: true }, south: true, seed: { ...LIVE.seed!, deviceId: DEVICE } } as unknown as LiveTheme;
  const theme = { ...styled(), themeSlots: { sfeerlamp: { deviceId: DEVICE } }, slots: { buiten: { deviceId: DEVICE } } } as ThemeFile;
  const from = source({ theme, live, items: [{ ...entry(RING, ringText, { waiting: true, consent: 3 }), example: DEVICE } as TemplateEntry], kinds: { light: RING } });
  for (const as of ['file', 'code'] as const) {
    const { pack } = await packOf(from, every(partsOf(from)), { as, comments: true });
    const text = packText(pack);
    for (const word of [DEVICE, 'south', 'Slots', 'waiting', 'consent', '"rev"', 'Leeslamp']) expect(text).not.toContain(word);
  }
});

test('what goes out is new: nothing of the house is changed, and no contents are read before something is made', async () => {
  const files = fakeFiles(HOUSE_FILES, CONTENTS);
  const from = { ...whole(), files };
  const before = JSON.stringify({ ...from, files: null });
  const parts = partsOf(from);
  expect(files.bytes).not.toHaveBeenCalled();
  await packOf(from, every(parts), { as: 'file', comments: false });
  expect(files.bytes.mock.calls.every(([, size]) => size === 'whole')).toBe(true);
  expect(JSON.stringify({ ...from, files: null })).toBe(before);
});
