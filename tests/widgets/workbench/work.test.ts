import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { permissionsOf, WIDGET_PERMISSIONS } from '../../../src/widgets/permissions';
import type { SettingType } from '../../../src/widgets/settings';
import { parseWidgetFile, spanOf, toWidgetCode, toWidgetFileText, WIDGET_FILE_LIMIT, type WidgetFile } from '../../../src/widgets/widget-file';
import {
  addSetting, choiceLines, choicesFrom, claimWork, fileOf, moveSetting, newWork, openWork, parsedWork, readFile, setAbout, setCode, setDraws, setFile, setPermission, setSetting, toFormat2,
  type RawWidget, type Work,
} from '../../../src/widgets/workbench/work';

type Raw = Record<string, unknown>;

const raw = (over: Raw = {}): Raw => ({
  format: 'expressive-home-widget', version: 2, id: 'room-card', name: { en: 'Room card', nl: 'Kamerkaart' }, description: { en: 'A room' }, icon: null, widgetVersion: '2.0.0',
  permissions: ['devices', 'storage'], sizes: { cols: [1, 4], rows: [1, 3], panel: true, full: false },
  settings: [{ id: 'room', type: 'zone', title: { en: 'Room' } }, { id: 'lamps', type: 'class', title: { en: 'Lamps' }, kind: 'lights', zone: 'room' }, { id: 'store', type: 'store', title: { en: 'Notes' } }],
  html: '<p></p>', css: 'p { }', js: 'const a = 1;', texts: { en: { hi: 'Hi' } }, ...over,
});
const widget = (over: Raw = {}): WidgetFile => {
  const parsed = parseWidgetFile(raw(over));
  if (!parsed.ok) throw new Error(parsed.field);
  return parsed.widget;
};
const work = (over: Raw = {}): Work => openWork(widget(over), 'house');
const example = (name: string): string => readFileSync(`docs/widgets/${name}.widget.json`, 'utf8');
/** What the file has at a place, whatever is right about it. */
const file = (of: Work): Raw => JSON.parse(fileOf(of)) as Raw;
const settings = (of: Work): Raw[] => file(of)['settings'] as Raw[];
const wrong = (of: Work): string | undefined => { const parsed = parsedWork(of); return parsed.ok ? undefined : parsed.field ?? parsed.reason; };
/** Nothing given is ever changed: it is frozen as deep as it goes. */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) { for (const one of Object.values(value)) frozen(one); Object.freeze(value); }
  return value;
}

// ----- where it is from -----

test('a new one is a copy of what it begins with, under a name of its own', () => {
  const starter = frozen(widget({ widgetVersion: '3.4.5' }));
  const one = newWork(starter, [], 'nl');
  expect(one).toMatchObject({ from: 'house', broken: null, raw: { id: 'mijn-widget', widgetVersion: '1.0.0', js: 'const a = 1;' } });
  expect(one).not.toHaveProperty('ask');
  expect(newWork(starter, ['mijn-widget', 'room-card'], 'nl').raw['id']).toBe('mijn-widget-2');
  expect(newWork(starter, ['my-widget', 'my-widget-2'], 'en').raw['id']).toBe('my-widget-3');
  expect(parsedWork(one)).toEqual({ ok: true, widget: { ...starter, id: 'mijn-widget', widgetVersion: '1.0.0' } });
  const [a, b] = [newWork(starter, [], 'nl').key, newWork(starter, [], 'nl').key];
  expect(a).toMatch(/^[a-z0-9]{16}$/);
  expect(b).not.toBe(a);
});

test('one that is opened goes on where it was, as whose it is, with its version one higher', () => {
  const version = (from: string): unknown => openWork(widget({ widgetVersion: from }), 'house').raw['widgetVersion'];
  expect(['2.0.0', '1.9', '2.0.9', '3', '1.0-beta2', '1.0.0-beta', '2026-09', 'beta', ''].map(version)).toEqual(['2.0.1', '1.10', '2.0.10', '4', '1.0-beta3', '1.0.1-beta', '2026-10', 'beta', '1.0.0']);
  expect(openWork(widget(), 'house')).toMatchObject({ from: 'house', broken: null, raw: { id: 'room-card' } });
  expect(openWork(widget(), 'other')).toMatchObject({ from: 'other' });
  expect(openWork(widget(), 'other')).not.toHaveProperty('ask');
});

test('one that nobody said who made it is somebody else’s until that is said, once', () => {
  const unknown = frozen(openWork(widget(), null));
  expect(unknown).toMatchObject({ from: 'other', ask: true });
  const mine = claimWork(unknown, true);
  const theirs = claimWork(unknown, false);
  expect([mine.from, 'ask' in mine, theirs.from, 'ask' in theirs]).toEqual(['house', false, 'other', false]);
  // after that, and for what is known to be of somebody else, there is no way back
  expect(claimWork(theirs, true)).toBe(theirs);
  expect(claimWork(mine, false)).toBe(mine);
  const other = openWork(widget(), 'other');
  expect(claimWork(other, true)).toBe(other);
});

test('a file and a code are of somebody else, and anything else is no widget', () => {
  const text = example('gauge');
  for (const given of [text, `\n ${text}`, toWidgetCode(widget()), toWidgetCode(widget({ version: 1, sizes: ['wide'], settings: [] }))]) {
    const read = readFile(given)!;
    expect(read).toMatchObject({ from: 'other', broken: null });
    expect(read).not.toHaveProperty('ask');
    expect(parsedWork(read).ok).toBe(true);
  }
  expect(readFile(text)!.raw['widgetVersion']).toBe('1.0.0');
  for (const given of ['', 'hello', '{', '[]', '{}', '"text"', 'EW2.abc.1', 'EH1.abc.1', JSON.stringify(raw({ version: 3 })), JSON.stringify({ ...raw(), format: 'theme' }), JSON.stringify(raw({ js: 'x'.repeat(WIDGET_FILE_LIMIT * 2) }))]) {
    expect(readFile(given), given.slice(0, 40)).toBeNull();
  }
});

test('a file that is not right yet, or too large, can be opened to make it right', () => {
  expect(wrong(readFile(JSON.stringify(raw({ id: 'Not Good' })))!)).toBe('id');
  expect(wrong(readFile(JSON.stringify(raw({ js: 'x'.repeat(WIDGET_FILE_LIMIT) })))!)).toBe('too-big');
  expect(readFile(JSON.stringify({ ...raw(), js: undefined }))).toBeNull();
});

// ----- the code and the file -----

test('a change of one part is one in the file, that keeps the order it always has', () => {
  const before = frozen(work());
  const after = setCode(before, 'js', 'const b = 2;');
  expect(after).toMatchObject({ key: before.key, raw: { js: 'const b = 2;', html: '<p></p>' } });
  expect(setCode(after, 'js', 'const b = 2;')).toBe(after);
  expect(fileOf(after)).toBe(toWidgetFileText(widget({ js: 'const b = 2;', widgetVersion: '2.0.1' })));
  const shuffled = Object.fromEntries(Object.entries(raw()).reverse()) as RawWidget;
  expect(fileOf({ ...before, raw: shuffled })).toBe(toWidgetFileText(widget()));
  for (const name of ['gauge', 'big-switch']) {
    const read = parseWidgetFile(JSON.parse(example(name)));
    expect(fileOf(readFile(example(name))!)).toBe(read.ok && toWidgetFileText(read.widget));
  }
});

test('the file as text sets every part, and says nothing new when it is the same', () => {
  const before = frozen(work());
  const after = setFile(before, JSON.stringify(raw({ html: '<b></b>', css: 'b { }', js: '', name: 'Other' })));
  expect(after).toMatchObject({ key: before.key, from: 'house', broken: null, raw: { html: '<b></b>', css: 'b { }', js: '', name: 'Other' } });
  expect(setFile(before, fileOf(before))).toBe(before);
});

test('a file that cannot be read stays as it was typed, and the parts stay what they were', () => {
  const before = frozen(work());
  for (const text of ['{ "format": "expressive', '[]', '7', '{}', JSON.stringify({ ...raw(), js: undefined }), JSON.stringify(raw({ html: 3 }))]) {
    const broken = setFile(before, text);
    expect(broken, text).toMatchObject({ broken: text, raw: { html: '<p></p>', css: 'p { }', js: 'const a = 1;' } });
    expect(fileOf(broken)).toBe(text);
    expect(setFile(broken, text)).toBe(broken);
    // what is not there to be read is no widget to put in the house either
    expect(parsedWork(broken).ok).toBe(false);
    expect(setFile(broken, fileOf(before))).toEqual(before);
  }
  expect(wrong(setFile(before, '{'))).toBe('damaged');
  expect(wrong(setFile(before, JSON.stringify(raw({ html: 3 }))))).toBe('html');
});

test('what no part of the form knows stays where it is', () => {
  const given = raw({ author: 'somebody', settings: [{ id: 'title', type: 'text', title: 'Title', note: 'mine' }] });
  let one = readFile(JSON.stringify(given))!;
  one = setPermission(addSetting(setAbout(setSetting(setCode(one, 'css', ''), 0, { title: { en: 'New' } }), { id: 'other' }), 'number'), 'weather', true);
  expect(file(one)).toMatchObject({ author: 'somebody', id: 'other', settings: [{ note: 'mine', title: { en: 'New' } }, { type: 'number' }] });
  expect(Object.keys(file(one)).at(-1)).toBe('author');
});

test('what is said of the widget itself changes on its own, and what is taken out is gone', () => {
  const before = frozen(work({ icon: 'speed' }));
  const after = setAbout(before, { name: { nl: 'Kaart' }, sizes: { cols: [2, 2], rows: [1, 1], panel: false, full: true } });
  expect(after.raw).toMatchObject({ name: { nl: 'Kaart' }, sizes: { cols: [2, 2], full: true }, icon: 'speed' });
  expect(setAbout(after, { name: { nl: 'Kaart' } })).toBe(after);
  expect(setAbout(before, {})).toBe(before);
  expect(setAbout(before, { icon: undefined }).raw).not.toHaveProperty('icon');
});

// ----- its settings -----

test('a setting that is added has a name of its own, and the file stays right', () => {
  let one = work({ settings: [], permissions: [] });
  for (const type of ['device', 'device', 'text', 'capability', 'dropdown', 'zone', 'class', 'devices', 'asset', 'flow', 'board', 'store'] as SettingType[]) {
    one = addSetting(one, type);
    expect(wrong(one), type).toBeUndefined();
  }
  expect(settings(one).map(({ id }) => id)).toEqual(['device', 'device-2', 'text', 'capability', 'dropdown', 'zone', 'class', 'devices', 'asset', 'flow', 'board', 'store']);
  expect(settings(one)[1]).toEqual({ id: 'device-2', type: 'device', title: { en: 'Device 2' } });
  // a setting is of no use without its permission
  expect(file(one)['permissions']).toEqual(['devices', 'flows', 'storage', 'boards', 'assets']);
  const parsed = parsedWork(one);
  expect(parsed.ok && toWidgetFileText(parsed.widget)).toBe(fileOf(one));
  // never more than there is room for
  expect(settings(one)).toHaveLength(12);
  expect(addSetting(one, 'text')).toBe(one);
});

test('a widget has one store, and one of the first format no setting that came later', () => {
  const one = work();
  expect(addSetting(one, 'store')).toBe(one);
  const first = work({ version: 1, sizes: ['single'], settings: [] });
  expect(addSetting(first, 'zone')).toBe(first);
  expect(addSetting(first, 'date')).toBe(first);
  const more = addSetting(first, 'device');
  expect(wrong(more)).toBeUndefined();
  expect(file(more)).not.toHaveProperty('permissions');
});

test('a setting changes, goes, and moves up and down', () => {
  const before = frozen(work());
  const after = setSetting(before, 0, { id: 'place', title: { en: 'Place' } });
  expect(settings(after)[0]).toEqual({ id: 'place', type: 'zone', title: { en: 'Place' } });
  expect(setSetting(after, 0, { id: 'place' })).toBe(after);
  expect(settings(setSetting(before, 1, { kind: undefined }))[1]).toEqual({ id: 'lamps', type: 'class', title: { en: 'Lamps' }, zone: 'room' });
  expect(settings(setSetting(before, 1, null)).map(({ id }) => id)).toEqual(['room', 'store']);
  expect(settings(moveSetting(before, 0, 1)).map(({ id }) => id)).toEqual(['lamps', 'room', 'store']);
  expect(settings(moveSetting(before, 2, -1)).map(({ id }) => id)).toEqual(['room', 'store', 'lamps']);
  for (const same of [moveSetting(before, 0, -1), moveSetting(before, 2, 1), setSetting(before, 7, null), setSetting(before, 7, { id: 'x' }), setSetting(before, -1, null)]) expect(same).toBe(before);
});

test('a setting that becomes another kind keeps its name, and nothing of the kind it was', () => {
  const one = work({ permissions: [], settings: [{ id: 'low', type: 'number', title: { en: 'Low' }, default: 3, min: 1, max: 9 }] });
  expect(settings(setSetting(one, 0, { type: 'text' }))[0]).toEqual({ id: 'low', type: 'text', title: { en: 'Low' } });
  const choice = setSetting(one, 0, { type: 'dropdown' });
  expect(settings(choice)[0]).toMatchObject({ id: 'low', type: 'dropdown', title: { en: 'Low' } });
  expect(wrong(choice)).toBeUndefined();
  const store = setSetting(one, 0, { type: 'store' });
  expect(settings(store)[0]).toEqual({ id: 'store', type: 'store', title: { en: 'Low' } });
  expect(file(store)['permissions']).toEqual(['storage']);
  // a second store, or a kind this file cannot have, is none
  const two = work({ settings: [{ id: 'store', type: 'store', title: 'Notes' }, { id: 'a', type: 'text', title: 'A' }] });
  expect(setSetting(two, 1, { type: 'store' })).toBe(two);
  expect(setSetting(two, 1, { type: 'date' })).toBe(two);
});

test('choices are lines of a word and its title, and the title in the other language is kept', () => {
  const values = [{ id: 'big', title: { en: 'Big', nl: 'Groot' } }, { id: 'low', title: { en: 'Low' } }];
  expect(choiceLines(values, 'nl')).toBe('big = Groot\nlow = Low');
  expect(choicesFrom('big = Groot\nlow = Low', 'nl', values)).toEqual(values);
  expect(choicesFrom(' big=Reus \n\nnew = A = b\nplain\n = nothing\n', 'nl', values)).toEqual([
    { id: 'big', title: { en: 'Big', nl: 'Reus' } }, { id: 'new', title: { nl: 'A = b' } }, { id: 'plain', title: { nl: 'plain' } },
  ]);
  expect(choicesFrom('low = Laag', 'nl', values)).toEqual([{ id: 'low', title: { en: 'Low', nl: 'Laag' } }]);
  // another word for the same title is the same choice; a second one with that title is not
  expect(choicesFrom('huge = Groot\nlow = Low', 'nl', values)).toEqual([{ id: 'huge', title: { en: 'Big', nl: 'Groot' } }, { id: 'low', title: { en: 'Low' } }]);
  expect(choicesFrom('big = Groot\nhuge = Groot', 'nl', values)).toEqual([{ id: 'big', title: { en: 'Big', nl: 'Groot' } }, { id: 'huge', title: { nl: 'Groot' } }]);
  const one = addSetting(work({ settings: [], permissions: [] }), 'dropdown');
  expect(settings(setSetting(one, 0, { values: choicesFrom('a = A\nb = B', 'en', []) }))[0]!['values']).toEqual([{ id: 'a', title: { en: 'A' } }, { id: 'b', title: { en: 'B' } }]);
});

// ----- what it may do -----

test('a permission comes with the one it needs, and goes with those that need it, always in the same order', () => {
  const none = frozen(work({ settings: [], permissions: [] }));
  const of = (one: Work): unknown => file(one)['permissions'];
  expect(of(setPermission(none, 'control', true))).toEqual(['devices', 'control']);
  expect(of(setPermission(none, 'history', true))).toEqual(['devices', 'history']);
  expect(of(setPermission(none, 'storage-away', true))).toEqual(['storage', 'storage-away']);
  const every = [...WIDGET_PERMISSIONS].reverse().reduce((one, permission) => setPermission(one, permission, true), none as Work);
  expect(of(every)).toEqual(WIDGET_PERMISSIONS);
  expect(of(setPermission(every, 'devices', false))).toEqual(['flows', 'zones', 'storage', 'storage-away', 'weather', 'energy', 'boards', 'assets']);
  expect(of(setPermission(every, 'weather', false))).not.toContain('weather');
  expect(setPermission(every, 'weather', true)).toBe(every);
  expect(setPermission(none, 'weather', false)).toBe(none);
  // the first format has none
  const first = work({ version: 1, sizes: ['single'], settings: [] });
  expect(setPermission(first, 'weather', true)).toBe(first);
  // a list that is none becomes one
  expect(of(setPermission({ ...none, raw: { ...none.raw, permissions: 'all' } }, 'weather', true))).toEqual(['weather']);
});

test('a widget of the first format becomes one of the second that does the same', () => {
  for (const name of ['gauge', 'big-switch']) {
    const before = frozen(readFile(example(name))!);
    const [was, now] = [parsedWork(before), parsedWork(toFormat2(before))];
    if (!was.ok || !now.ok || now.widget.version !== 2) throw new Error(name);
    expect(now.widget).toEqual({ ...was.widget, version: 2, permissions: [...permissionsOf(was.widget)], sizes: spanOf(was.widget) });
    expect(permissionsOf(now.widget)).toEqual(permissionsOf(was.widget));
    expect(fileOf(toFormat2(before))).toBe(toWidgetFileText(now.widget));
  }
  const second = work();
  expect(toFormat2(second)).toBe(second);
  // also one that is not right yet
  const wild = readFile(JSON.stringify(raw({ version: 1, id: 'Not Good', permissions: undefined, sizes: 'all', settings: [null, { id: 'a', type: 'flow' }] })))!;
  expect(file(toFormat2(wild))).toMatchObject({ version: 2, permissions: ['flows'], sizes: { cols: [1, 4], rows: [1, 3], panel: true, full: false } });
});

// ----- the kinds of tiles it draws -----

test('a widget that draws tiles is read as one', () => {
  const ring = work({ permissions: [], settings: [], draws: { kinds: ['climate'] } });
  expect(parsedWork(ring)).toMatchObject({ ok: true, widget: { draws: { kinds: ['climate'] } } });
  expect(readFile(fileOf(ring))?.raw['draws']).toEqual({ kinds: ['climate'] });
  expect(Object.keys(file(ring)).indexOf('draws')).toBe(Object.keys(file(ring)).indexOf('sizes') + 1);
});

test('with a kind to draw it has no permissions, no settings and not the whole screen; without one it has them back', () => {
  const before = work({ sizes: { cols: [1, 4], rows: [1, 3], panel: true, full: true } });
  const draws = setDraws(before, ['light', 'climate']);
  expect([file(draws)['draws'], file(draws)['permissions'], file(draws)['settings'], file(draws)['sizes']])
    .toEqual([{ kinds: ['light', 'climate'] }, [], [], { cols: [1, 4], rows: [1, 3], panel: true, full: false }]);
  expect(parsedWork(draws).ok).toBe(true);
  // another kind, and what is written meanwhile, take nothing away from what is kept
  const more = setCode(setDraws(draws, ['climate']), 'js', 'const b = 2;');
  expect(file(more)['draws']).toEqual({ kinds: ['climate'] });
  expect(file(setDraws(more, []))).toEqual({ ...file(before), js: 'const b = 2;' });
  expect(setDraws(before, [])).toBe(before);
  expect(setDraws(more, ['climate'])).toBe(more);
});

test('what drew tiles from the start has nothing to get back, and a file of version 1 draws none', () => {
  const ring = work({ permissions: [], settings: [], draws: { kinds: ['climate'] } });
  expect(file(setDraws(ring, []))).toMatchObject({ permissions: [], settings: [] });
  expect(file(setDraws(ring, []))).not.toHaveProperty('draws');
  const first = work({ version: 1, sizes: ['wide'], settings: [], permissions: undefined });
  expect(setDraws(first, ['light'])).toBe(first);
});
