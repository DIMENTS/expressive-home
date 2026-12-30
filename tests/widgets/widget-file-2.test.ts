import { readdirSync, readFileSync } from 'node:fs';
import { crc32, deflateRawSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { WIDGET_PERMISSIONS } from '../../src/widgets/permissions';
import { ownSettings } from '../../src/widgets/settings';
import { firstSize, fromWidgetCode, parseWidgetFile, spanOf, toWidgetCode, WIDGET_FILE_LIMIT, type WidgetFile, type WidgetFile2 } from '../../src/widgets/widget-file';

type Raw = Record<string, unknown>;

const settings = (): Raw[] => [
  { id: 'title', type: 'text', title: 'Title', default: 'Room' },
  { id: 'room', type: 'zone', title: { en: 'Room', nl: 'Kamer' } },
  { id: 'lamps', type: 'class', title: 'Which lamps', kind: 'lights', zone: 'room' },
  { id: 'plugs', type: 'devices', title: 'Plugs', kind: 'switches', max: 6 },
  { id: 'page', type: 'board', title: 'Dashboard' },
  { id: 'picture', type: 'asset', title: 'Picture', file: 'icon' },
  { id: 'store', type: 'store', title: 'Keep notes in' },
  { id: 'sensor', type: 'device', title: 'Sensor' },
  { id: 'value', type: 'capability', title: 'Value', device: 'sensor' },
  { id: 'scene', type: 'flow', title: 'Scene' },
];

const good = (over: Raw = {}): Raw => ({
  format: 'expressive-home-widget', version: 2, id: 'room-card', name: { en: 'Room card', nl: 'Kamerkaart' }, description: 'A room at a glance', icon: 'speed',
  widgetVersion: '2.0.0', permissions: ['devices', 'control', 'flows', 'zones', 'history', 'storage', 'weather', 'energy', 'boards', 'assets'],
  sizes: { cols: [1, 4], rows: [1, 2], panel: true, full: true }, settings: settings(),
  html: '<div></div>', css: '', js: 'function onHomeyReady(Homey) { Homey.ready(); }', texts: { en: { none: 'Nothing' } }, ...over,
});

function read(raw: unknown): WidgetFile {
  const parsed = parseWidgetFile(raw);
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
}
const read2 = (raw: unknown): WidgetFile2 => {
  const widget = read(raw);
  if (widget.version !== 2) throw new Error('not of version 2');
  return widget;
};
/** A file with one setting, and just the permissions given. */
const withOne = (permissions: string[], ...some: Raw[]): Raw => good({ permissions, settings: some.map((one) => ({ title: 'X', ...one })) });

test('a good file of version 2 comes back whole, with what it wants, its sizes and every kind of setting', () => {
  const widget = read2(good());
  expect([widget.version, widget.id, widget.widgetVersion]).toEqual([2, 'room-card', '2.0.0']);
  expect(widget.permissions).toEqual(['devices', 'control', 'flows', 'zones', 'history', 'storage', 'weather', 'energy', 'boards', 'assets']);
  expect(widget.sizes).toEqual({ cols: [1, 4], rows: [1, 2], panel: true, full: true });
  expect(widget.settings).toEqual([
    { id: 'title', type: 'text', title: { en: 'Title' }, default: 'Room' },
    { id: 'room', type: 'zone', title: { en: 'Room', nl: 'Kamer' } },
    { id: 'lamps', type: 'class', title: { en: 'Which lamps' }, kind: 'lights', zone: 'room' },
    { id: 'plugs', type: 'devices', title: { en: 'Plugs' }, kind: 'switches', max: 6 },
    { id: 'page', type: 'board', title: { en: 'Dashboard' } },
    { id: 'picture', type: 'asset', title: { en: 'Picture' }, file: 'icon' },
    { id: 'store', type: 'store', title: { en: 'Keep notes in' } },
    { id: 'sensor', type: 'device', title: { en: 'Sensor' } },
    { id: 'value', type: 'capability', title: { en: 'Value' }, device: 'sensor' },
    { id: 'scene', type: 'flow', title: { en: 'Scene' } },
  ]);
  // what was read reads the same again
  expect(read(JSON.parse(JSON.stringify(widget)))).toEqual(widget);
});

test('what a setting leaves out stands in what is read: an image, and as many devices as there may be', () => {
  const widget = read(withOne(['devices', 'assets'], { id: 'a', type: 'asset' }, { id: 'b', type: 'devices' }));
  expect(widget.settings).toEqual([{ id: 'a', type: 'asset', title: { en: 'X' }, file: 'image' }, { id: 'b', type: 'devices', title: { en: 'X' }, max: 12 }]);
});

test('every permission there is may be asked for', () => {
  for (const one of WIDGET_PERMISSIONS) {
    const along = one === 'control' || one === 'history' ? ['devices'] : one === 'storage-away' ? ['storage'] : [];
    expect(read2(withOne([...along, one])).permissions).toEqual([...along, one]);
  }
  expect(read2(withOne([])).permissions).toEqual([]);
});

test.each([
  ['a version after this one', { version: 3 }],
  ['a permission nobody knows yet', { permissions: ['devices', 'calendar'] }],
  ['a permission nobody knows yet, with a setting nobody knows yet', { permissions: ['calendar'], settings: [{ id: 'x', type: 'calendar', title: 'X' }] }],
  ['a widget that draws a kind of tile nobody knows yet', { draws: { kinds: ['clock'] } }],
])('%s is for a newer version', (_, over) => {
  expect(parseWidgetFile(good(over as Raw))).toEqual({ ok: false, reason: 'too-new' });
});

test('what it draws has to be said as kinds of tile', () => {
  expect(parseWidgetFile(good({ draws: ['light'] }))).toEqual({ ok: false, reason: 'bad-field' });
});

test.each([
  ['no permissions', good({ permissions: undefined })],
  ['permissions that are no list', good({ permissions: 'devices' })],
  ['a permission that is no word', withOne([5 as never])],
  ['a permission twice', withOne(['devices', 'zones', 'devices'])],
  ['controlling without devices', withOne(['control'])],
  ['history without devices', withOne(['history'])],
  ['a store away from home without a store', withOne(['storage-away'])],
  ['a store away from home with controlling', withOne(['devices', 'control', 'storage', 'storage-away'])],
  ['a store away from home with flows', withOne(['flows', 'storage', 'storage-away'])],
  ['a device without the permission', withOne(['flows'], { id: 'x', type: 'device' })],
  ['a value without the permission', withOne(['flows'], { id: 'x', type: 'device' }, { id: 'y', type: 'capability', device: 'x' })],
  ['devices without the permission', withOne(['flows'], { id: 'x', type: 'devices' })],
  ['a room without the permission', withOne(['zones'], { id: 'x', type: 'zone' })],
  ['a kind without the permission', withOne(['zones'], { id: 'x', type: 'class' })],
  ['a flow without the permission', withOne(['devices'], { id: 'x', type: 'flow' })],
  ['a dashboard without the permission', withOne(['devices'], { id: 'x', type: 'board' })],
  ['a file without the permission', withOne(['devices'], { id: 'x', type: 'asset' })],
  ['a store without the permission', withOne(['devices'], { id: 'store', type: 'store' })],
  ['a store under another name', withOne(['storage'], { id: 'notes', type: 'store' })],
  ['a second store', withOne(['storage'], { id: 'store', type: 'store' }, { id: 'store2', type: 'store' })],
  ['a second store under the same name', withOne(['storage'], { id: 'store', type: 'store' }, { id: 'store', type: 'store' })],
  ['thirteen devices', withOne(['devices'], { id: 'x', type: 'devices', max: 13 })],
  ['no devices', withOne(['devices'], { id: 'x', type: 'devices', max: 0 })],
  ['half a device', withOne(['devices'], { id: 'x', type: 'devices', max: 1.5 })],
  ['a kind nobody knows', withOne(['devices'], { id: 'x', type: 'class', kind: 'toasters' })],
  ['devices of a kind nobody knows', withOne(['devices'], { id: 'x', type: 'devices', kind: 'other' })],
  ['a file of a kind nobody knows', withOne(['assets'], { id: 'x', type: 'asset', file: 'photo' })],
  ['a setting of an unknown type', withOne(['devices'], { id: 'x', type: 'camera' })],
  ['a setting only the dashboard has', withOne(['devices'], { id: 'x', type: 'anyDevices' })],
  ['a kind in a room that is not there', withOne(['devices'], { id: 'x', type: 'class', zone: 'nope' })],
  ['a kind in a room that comes after it', withOne(['devices'], { id: 'x', type: 'class', zone: 'room' }, { id: 'room', type: 'zone' })],
  ['a kind in a room that is a device', withOne(['devices'], { id: 'room', type: 'device' }, { id: 'x', type: 'class', zone: 'room' })],
  ['a value of more devices at once', withOne(['devices'], { id: 'x', type: 'devices' }, { id: 'y', type: 'capability', device: 'x' })],
  ['thirteen settings', withOne([], ...Array.from({ length: 13 }, (_, i) => ({ id: `s${i}`, type: 'text' })))],
])('%s makes the file wrong', (_, raw) => {
  expect(parseWidgetFile(raw)).toEqual({ ok: false, reason: 'bad-field' });
});

test.each([
  ['the sizes of version 1', ['single']],
  ['no sizes at all', null],
  ['widths the wrong way round', { cols: [3, 1] }],
  ['a width of nothing', { cols: [0, 4] }],
  ['a width over the most', { cols: [1, 5] }],
  ['a height over the most', { rows: [1, 4] }],
  ['half a column', { cols: [1.5, 2] }],
  ['one width', { cols: [2] }],
  ['three widths', { cols: [1, 2, 3] }],
  ['a width that is no list', { cols: 2 }],
  ['a panel that is no yes or no', { panel: 'yes' }],
  ['a whole screen that is no yes or no', { full: 1 }],
])('%s: the file is wrong', (_, sizes) => {
  expect(parseWidgetFile(good({ sizes }))).toEqual({ ok: false, reason: 'bad-field' });
});

test('sizes that are left out: every width and height, no panel and no whole screen', () => {
  expect(spanOf(read(good({ sizes: undefined })))).toEqual({ cols: [1, 4], rows: [1, 3], panel: false, full: false });
  expect(spanOf(read(good({ sizes: { cols: [2, 3] } })))).toEqual({ cols: [2, 3], rows: [1, 3], panel: false, full: false });
});

test('a file cannot choose beforehand what only its user chooses', () => {
  const chosen = settings().filter(({ type }) => ['devices', 'zone', 'class', 'board', 'asset', 'store'].includes(type as string)).map((one) => ({ ...one, default: 'a' }));
  expect(chosen).toHaveLength(6);
  for (const setting of read(good({ settings: chosen })).settings) expect(setting).not.toHaveProperty('default');
  // what version 1 may give along, version 2 may too
  expect(read(withOne([], { id: 'x', type: 'number', default: 5, min: 1, max: 9 })).settings).toEqual([{ id: 'x', type: 'number', title: { en: 'X' }, default: 5, min: 1, max: 9 }]);
});

test('version 1 does not know the settings of version 2, and asks for nothing by itself', () => {
  const old = (over: Raw): Raw => ({ ...good({ version: 1, sizes: ['single'] }), settings: [], ...over });
  for (const setting of settings().filter(({ type }) => ['devices', 'zone', 'class', 'board', 'asset', 'store'].includes(type as string))) {
    expect(parseWidgetFile(old({ settings: [setting] }))).toEqual({ ok: false, reason: 'bad-field' });
  }
  expect(read(old({ permissions: ['calendar'] }))).not.toHaveProperty('permissions');
  expect(parseWidgetFile(old({ draws: ['light'] }))).toEqual({ ok: false, reason: 'bad-field' });
});

test('the sizes of version 1 as a span: narrow is one column, wide is two to four, always any height and a panel', () => {
  const spans = [['single'], ['wide'], ['single', 'wide'], ['wide', 'single']].map((sizes) => spanOf(read(good({ version: 1, sizes, settings: [] }))));
  expect(spans.map(({ cols }) => cols)).toEqual([[1, 1], [2, 4], [1, 4], [1, 4]]);
  for (const { rows, panel, full } of spans) expect([rows, panel, full]).toEqual([[1, 3], true, false]);
});

test('a widget is placed in the first size of version 1, and in the smallest of version 2, as a tile is kept', () => {
  const first = (over: Raw) => firstSize(read(good({ settings: [], ...over })));
  expect([['single'], ['wide'], ['wide', 'single']].map((sizes) => first({ version: 1, sizes }))).toEqual([{ size: 'single' }, { size: 'wide' }, { size: 'wide' }]);
  expect(first({ sizes: undefined })).toEqual({ size: 'single' });
  expect(first({ sizes: { cols: [2, 4] } })).toEqual({ size: 'wide' });
  expect(first({ sizes: { cols: [3, 4], rows: [2, 3] } })).toEqual({ size: 'wide', cols: 3, rows: 2 });
  expect(first({ sizes: { cols: [1, 1], rows: [3, 3] } })).toEqual({ size: 'single', rows: 3 });
});

test('the window for the settings of a widget gets every kind; more devices of an own widget are not those of a group', () => {
  const shown = ownSettings(read(good()), 'nl');
  expect(shown.map(({ id, type }) => [id, type])).toEqual([
    ['title', 'text'], ['room', 'zone'], ['lamps', 'class'], ['plugs', 'someDevices'], ['page', 'board'], ['picture', 'asset'], ['store', 'store'],
    ['sensor', 'device'], ['value', 'capability'], ['scene', 'flow'],
  ]);
  expect(shown[1]!.title).toBe('Kamer');
});

test('the window hears what a setting keeps to: how many, which kind, which room and which files; the most of a number is something else', () => {
  const settings = [
    { id: 'room', type: 'zone', title: 'Room' }, { id: 'lamps', type: 'class', title: 'Lamps', kind: 'lights', zone: 'room' }, { id: 'any', type: 'class', title: 'Any' },
    { id: 'plugs', type: 'devices', title: 'Plugs', max: 4, kind: 'switches' }, { id: 'some', type: 'devices', title: 'Some' },
    { id: 'picture', type: 'asset', title: 'Photo' }, { id: 'letter', type: 'asset', title: 'Font', file: 'font' }, { id: 'number', type: 'number', title: 'Number', min: 1, max: 9 },
  ];
  expect(ownSettings(read(good({ settings })), 'en')).toEqual([
    { id: 'room', type: 'zone', title: 'Room' }, { id: 'lamps', type: 'class', title: 'Lamps', kind: 'lights', zone: 'room' }, { id: 'any', type: 'class', title: 'Any' },
    { id: 'plugs', type: 'someDevices', title: 'Plugs', most: 4, kind: 'switches' }, { id: 'some', type: 'someDevices', title: 'Some', most: 12 },
    { id: 'picture', type: 'asset', title: 'Photo', file: 'image' }, { id: 'letter', type: 'asset', title: 'Font', file: 'font' }, { id: 'number', type: 'number', title: 'Number', min: 1, max: 9 },
  ]);
});

/** The code of a widget as it was before anything was packed: its text in letters and digits. */
const unpackedCode = (widget: WidgetFile): string => {
  const [, , check] = toWidgetCode(widget).split('.');
  return `EW1.${Buffer.from(JSON.stringify(widget)).toString('base64url')}.${check}`;
};

test('a widget of version 2 goes into a packed code and comes back the same, whatever breaks its lines', () => {
  const widget = read(good({ name: { en: 'Café “Nº 5” 🌡️' } }));
  const code = toWidgetCode(widget);
  expect(code).toMatch(/^EW2\.[A-Za-z0-9_-]+\.[0-9a-z]+$/);
  expect(code.length).toBeLessThan(unpackedCode(widget).length);
  expect(fromWidgetCode(`  ${code.slice(0, 30)}\n${code.slice(30)} `)).toEqual({ ok: true, widget });
  expect(toWidgetCode(widget)).toBe(code);
});

test('a letter of a packed code that is changed, missing or too many is noticed, wherever it is', () => {
  const code = toWidgetCode(read(good()));
  const damaged = { ok: false, reason: 'damaged' };
  for (let at = 'EW2.'.length; at < code.length; at += 1) {
    if (code[at] === '.') continue;
    const other = code[at] === 'a' ? 'b' : 'a';
    expect(fromWidgetCode(`${code.slice(0, at)}${other}${code.slice(at + 1)}`), `changed at ${at}`).toEqual(damaged);
    expect(fromWidgetCode(`${code.slice(0, at)}${code.slice(at + 1)}`), `missing at ${at}`).toEqual(damaged);
  }
  expect(fromWidgetCode(code.replace(/\.(?=[^.]*$)/, 'A.'))).toEqual(damaged);
  // a widget in letters and digits under the name of a packed one is not packed
  expect(fromWidgetCode(unpackedCode(read(good())).replace('EW1.', 'EW2.'))).toEqual(damaged);
});

test('a widget of version 1 keeps the code every version reads; one of version 2 in such a code is read all the same', () => {
  const old = read(good({ version: 1, sizes: ['single'], settings: [], permissions: undefined }));
  expect(toWidgetCode(old)).toBe(unpackedCode(old));
  const widget = read(good());
  expect(fromWidgetCode(unpackedCode(widget))).toEqual({ ok: true, widget });
  expect(fromWidgetCode(toWidgetCode(widget).replace('EW2.', 'EW3.'))).toEqual({ ok: false, reason: 'too-new' });
});

test('the largest widget of real code makes a code of 60,000 letters at most', () => {
  const folder = new URL('../../src/widgets/', import.meta.url);
  const source = readdirSync(folder).filter((name) => name.endsWith('.ts')).sort().map((name) => readFileSync(new URL(name, folder), 'utf8')).join('\n');
  let js = source;
  while (JSON.stringify(good({ js })).length > 98_000) js = js.slice(0, -500);
  const widget = read(good({ js }));
  expect(JSON.stringify(widget).length).toBeGreaterThan(95_000);
  expect(JSON.stringify(widget).length).toBeLessThanOrEqual(WIDGET_FILE_LIMIT);
  const code = toWidgetCode(widget);
  expect(code.length).toBeLessThanOrEqual(60_000);
  expect(fromWidgetCode(code)).toEqual({ ok: true, widget });
});

test.each([
  ['1', { version: 1 }],
  ['2', { version: 2, permissions: ['devices'], settings: Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, type: 'devices', title: 'X' })) }],
])('a widget of version %s may be just as large as its file, also with what the file left out: what is taken in is taken in again', (_, over) => {
  const lean = (length: number): Raw => ({ format: 'expressive-home-widget', id: 'lean', name: 'Lean', html: '', css: '', js: 'x'.repeat(length), ...over });
  const added = JSON.stringify(read(lean(0))).length;
  expect(added).toBeGreaterThan(JSON.stringify(lean(0)).length);
  const widget = read(lean(WIDGET_FILE_LIMIT - added));
  expect(JSON.stringify(widget)).toHaveLength(WIDGET_FILE_LIMIT);
  expect(parseWidgetFile(JSON.parse(JSON.stringify(widget)))).toEqual({ ok: true, widget });
  expect(fromWidgetCode(toWidgetCode(widget))).toEqual({ ok: true, widget });
  // one letter more still fits as a file, and not as the widget it becomes
  const larger = lean(WIDGET_FILE_LIMIT - added + 1);
  expect(JSON.stringify(larger).length).toBeLessThan(WIDGET_FILE_LIMIT);
  expect(parseWidgetFile(larger)).toEqual({ ok: false, reason: 'too-big' });
});

test('a small code that would become a huge text is damaged, not opened', () => {
  // a good widget with empty lines behind it
  const code = (lines: number): string => {
    const text = `${JSON.stringify(good())}${'\n'.repeat(lines)}`;
    return `EW2.${deflateRawSync(text).toString('base64url')}.${crc32(text).toString(36)}`;
  };
  expect(fromWidgetCode(code(900_000)).ok).toBe(true);
  expect(code(1_100_000).length).toBeLessThan(4000);
  expect(fromWidgetCode(code(1_100_000))).toEqual({ ok: false, reason: 'damaged' });
});

// ----- which field is wrong -----

test.each<[string, Raw]>([
  ['id', { id: 'Not An Id' }],
  ['id', { id: undefined }],
  ['name', { name: { en: ' ', de: 'Karte' } }],
  ['permissions', { permissions: undefined }],
  ['permissions', { permissions: ['devices', 'devices'] }],
  ['permissions', { permissions: ['control'], settings: [] }],
  ['permissions', { permissions: ['storage', 'storage-away', 'flows'], settings: [] }],
  ['permissions', { permissions: ['devices'] }],
  ['sizes', { sizes: ['single'] }],
  ['sizes.cols', { sizes: { cols: [3, 1] } }],
  ['sizes.rows', { sizes: { cols: [1, 2], rows: [0, 1] } }],
  ['sizes.panel', { sizes: { panel: 'yes' } }],
  ['sizes.full', { sizes: { full: 1 } }],
  ['settings', { settings: {} }],
  ['settings', { permissions: [], settings: Array.from({ length: 13 }, (_, i) => ({ id: `s${i}`, type: 'text', title: 'X' })) }],
  ['settings[1]', { settings: [settings()[0], 'title'] }],
  ['settings[2].id', { settings: [settings()[0], settings()[1], { id: '1x', type: 'text', title: 'X' }] }],
  ['settings[1].id', { settings: [settings()[0], { id: 'title', type: 'text', title: 'X' }] }],
  ['settings[0].id', { settings: [{ id: 'notes', type: 'store', title: 'X' }] }],
  ['settings[2].type', { settings: [settings()[0], settings()[1], { id: 'x', type: 'camera', title: 'X' }] }],
  ['settings[0].type', { permissions: [], settings: [{ id: 'x', title: 'X' }] }],
  ['settings[0].title', { settings: [{ id: 'x', type: 'text', title: '' }] }],
  ['settings[1].values', { settings: [settings()[0], { id: 'x', type: 'dropdown', title: 'X' }] }],
  ['settings[1].values', { settings: [settings()[0], { id: 'x', type: 'dropdown', title: 'X', values: [] }] }],
  ['settings[1].values[3]', { settings: [settings()[0], { id: 'x', type: 'dropdown', title: 'X', values: [...'abc'].map((id) => ({ id, title: id })).concat([{ id: 'd', title: '' }]) }] }],
  ['settings[0].device', { settings: [{ id: 'x', type: 'capability', title: 'X', device: 'nope' }] }],
  ['settings[0].max', { settings: [{ id: 'x', type: 'devices', title: 'X', max: 13 }] }],
  ['settings[0].kind', { settings: [{ id: 'x', type: 'devices', title: 'X', kind: 'toasters' }] }],
  ['settings[1].zone', { settings: [settings()[0], { id: 'x', type: 'class', title: 'X', zone: 'title' }] }],
  ['settings[0].file', { settings: [{ id: 'x', type: 'asset', title: 'X', file: 'photo' }] }],
  ['html', { html: undefined }],
  ['css', { css: 5 }],
  ['js', { js: null }],
])('the field %s is named when it is the one that is wrong', (field, over) => {
  const parsed = parseWidgetFile(good(over));
  expect(parsed).toMatchObject({ ok: false, reason: 'bad-field' });
  expect(parsed.ok ? null : parsed.field).toBe(field);
  // the same from a code or the text of a file
  const read = fromWidgetCode(JSON.stringify(good(over)));
  expect(read.ok ? null : read.field).toBe(field);
});

test('of more fields that are wrong the first in the order of the file is named', () => {
  const wrong: [string, Raw][] = [
    ['id', { id: '' }], ['name', { name: '' }], ['permissions', { permissions: null }], ['sizes.rows', { sizes: { rows: 2 } }],
    ['settings[0].type', { settings: [{ id: 'x', type: 'camera' }] }], ['html', { html: 1 }], ['css', { css: 1 }], ['js', { js: 1 }],
  ];
  for (let first = 0; first < wrong.length; first += 1) {
    const parsed = parseWidgetFile(good(Object.assign({}, ...wrong.slice(first).map(([, over]) => over)) as Raw));
    expect(parsed.ok ? null : parsed.field).toBe(wrong[first]![0]);
  }
  // within one setting too: what it is, before what it needs
  const setting = parseWidgetFile(withOne(['devices'], { id: '1', type: 'camera', title: '' }));
  expect(setting.ok ? null : setting.field).toBe('settings[0].id');
  // version 1 as well
  const old = parseWidgetFile({ ...good({ version: 1, sizes: ['single'] }), settings: [{ id: 'x', type: 'zone', title: 'X' }] });
  expect(old.ok ? null : old.field).toBe('settings[0].type');
});

test('what a file may leave out is filled in however wrong it is, and never makes the file wrong', () => {
  const widget = read(good({ description: 5, icon: 'Not An Icon', widgetVersion: 'one two', texts: { nl: 'geen' } }));
  expect(widget).toMatchObject({ description: {}, icon: null, widgetVersion: '', texts: {} });
});

test('a field is named only where a field is wrong, and it is no part of what is copied or sent', () => {
  for (const raw of [null, good({ version: 3 }), good({ permissions: ['calendar'] }), good({ html: 'a'.repeat(WIDGET_FILE_LIMIT) })]) expect(parseWidgetFile(raw)).not.toHaveProperty('field');
  for (const text of ['{', 'EW2.a.a', 'hello']) expect(fromWidgetCode(text)).not.toHaveProperty('field');
  expect(JSON.stringify(parseWidgetFile(good({ js: 5 })))).toBe('{"ok":false,"reason":"bad-field"}');
});
