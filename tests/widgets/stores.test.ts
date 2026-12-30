import { expect, test } from 'vitest';
import type { WidgetSettingValue } from '../../src/dashboard/types';
import {
  applyStoreOps, emptyStore, jsonOf, newStoreId, parseStoreOps, placedStores, readStoreDoc, STORE_ID, STORE_MAX, storeBytes, storeRights, type Json, type StoreDoc, type StoreOp,
} from '../../src/widgets/stores';
import { parseWidgetFile, type WidgetFile } from '../../src/widgets/widget-file';
import { board, deepFreeze, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';

/** Applies, and checks that what went in is not touched and that what comes out can be written down and read again. */
function apply(doc: StoreDoc, ops: StoreOp[], how: Partial<Parameters<typeof applyStoreOps>[2]> = {}) {
  const out = applyStoreOps(deepFreeze(doc), deepFreeze(ops), { now: 1000, ...how });
  expect(readStoreDoc(JSON.parse(JSON.stringify(out.doc)))).toEqual(out.doc);
  return out;
}
/** A store with these values, each made in a request of its own. */
const storeOf = (values: Record<string, Json>): StoreDoc => Object.entries(values).reduce((doc, [key, value], index) => apply(doc, [{ set: key, value }], { now: index + 1, by: 'phone' }).doc, emptyStore());
const valuesOf = (doc: StoreDoc): Record<string, Json> => Object.fromEntries(Object.entries(doc.entries).map(([key, { value }]) => [key, value]));
const text = (bytes: number): string => 'x'.repeat(bytes - 2);

test('the last one to arrive wins, per key; two keys do not touch each other', () => {
  const doc = storeOf({ milk: 1, bread: 1 });
  const one = apply(doc, [{ set: 'milk', value: 2 }]).doc;
  const two = apply(one, [{ set: 'bread', value: { done: true } }]).doc;
  const three = apply(two, [{ set: 'milk', value: 3 }]).doc;
  expect(valuesOf(three)).toEqual({ milk: 3, bread: { done: true } });
  expect([three.rev, three.entries['milk']!.rev, three.entries['bread']!.rev]).toEqual([5, 5, 4]);
  expect(apply(three, [{ remove: 'milk' }])).toEqual({ doc: { version: 1, rev: 6, entries: { bread: three.entries['bread'] } }, results: ['ok'], gone: ['milk'] });
});

test('a change that saw an older revision is a conflict, and what is there stays', () => {
  const doc = apply(storeOf({ milk: 1, bread: 1 }), [{ set: 'milk', value: 2 }]).doc;
  for (const op of [{ set: 'milk', value: 9, if: 1 }, { set: 'milk', value: 9, if: 0 }, { remove: 'milk', if: 1 }, { set: 'gone', value: 9, if: 2 }] as StoreOp[]) {
    expect(apply(doc, [op])).toEqual({ doc, results: ['conflict'], gone: [] });
  }
  expect(valuesOf(apply(doc, [{ set: 'milk', value: 9, if: 3 }, { set: 'new', value: 1, if: 0 }, { remove: 'bread', if: 2 }]).doc)).toEqual({ milk: 9, new: 1 });
  // the rest of the request goes on
  const some = apply(doc, [{ set: 'milk', value: 9, if: 1 }, { set: 'bread', value: 9 }]);
  expect([some.results, valuesOf(some.doc)]).toEqual([['conflict', 'ok'], { milk: 2, bread: 9 }]);
});

test('one request may change a key twice, both having seen what was there before it', () => {
  const doc = storeOf({ milk: 1 });
  const twice = apply(doc, [{ set: 'milk', value: 2, if: 1 }, { set: 'milk', value: 3, if: 1 }, { set: 'new', value: 1, if: 0 }, { set: 'new', value: 2, if: 0 }]);
  expect([twice.results, valuesOf(twice.doc), twice.doc.rev]).toEqual([['ok', 'ok', 'ok', 'ok'], { milk: 3, new: 2 }, 2]);
  const back = apply(doc, [{ remove: 'milk', if: 1 }, { set: 'milk', value: 4, if: 1 }]);
  expect([back.results, valuesOf(back.doc), back.gone]).toEqual([['ok', 'ok'], { milk: 4 }, []]);
  // both saw something older
  expect(apply(doc, [{ set: 'milk', value: 2, if: 5 }, { set: 'milk', value: 3, if: 5 }]).results).toEqual(['conflict', 'conflict']);
});

test('what is there already, or gone already, is fine and makes nothing new, also with an old revision', () => {
  const doc = storeOf({ milk: { text: 'Melk', done: false }, bread: 1 });
  const same = apply(doc, [{ set: 'milk', value: { text: 'Melk', done: false } }, { set: 'bread', value: 1, if: 0 }, { remove: 'eggs' }, { remove: 'eggs', if: 7 }], { now: 9000, by: 'tablet' });
  expect(same.results).toEqual(['ok', 'ok', 'ok', 'ok']);
  expect(same.doc).toBe(doc);
  expect(same.gone).toEqual([]);
  expect(apply(doc, [])).toEqual({ doc, results: [], gone: [] });
});

test('one request with several changes is one revision', () => {
  const { doc } = apply(storeOf({ a: 1 }), [{ set: 'a', value: 2 }, { set: 'b', value: 1 }, { set: 'c', value: 1 }]);
  expect(doc.rev).toBe(2);
  expect(Object.values(doc.entries).map(({ rev }) => rev)).toEqual([2, 2, 2]);
});

test('when a key was made, and by whom, stays; when it changed goes along', () => {
  const made = apply(emptyStore(), [{ set: 'milk', value: 1 }], { now: 100, by: 'phone' }).doc;
  expect(made.entries['milk']).toEqual({ value: 1, rev: 1, made: 100, at: 100, by: 'phone' });
  const changed = apply(made, [{ set: 'milk', value: 2 }], { now: 200, by: 'tablet' }).doc;
  expect(changed.entries['milk']).toEqual({ value: 2, rev: 2, made: 100, at: 200, by: 'phone' });
  // one that was gone in between is made again
  const again = apply(apply(changed, [{ remove: 'milk' }]).doc, [{ set: 'milk', value: 3 }], { now: 300 }).doc;
  expect(again.entries['milk']).toEqual({ value: 3, rev: 4, made: 300, at: 300 });
});

test('a value or a key that is too big is refused, and the rest goes on', () => {
  const { doc, results } = apply(emptyStore(), [
    { set: 'fits', value: text(STORE_MAX.value) }, { set: 'over', value: text(STORE_MAX.value + 1) },
    { set: 'k'.repeat(STORE_MAX.key), value: 1 }, { set: 'k'.repeat(STORE_MAX.key + 1), value: 1 }, { set: 'after', value: 1 },
  ]);
  expect(results).toEqual(['ok', 'too-big', 'ok', 'too-big', 'ok']);
  expect(Object.keys(doc.entries)).toEqual(['fits', 'k'.repeat(64), 'after']);
  expect([STORE_MAX.value, STORE_MAX.key, STORE_MAX.keys, STORE_MAX.bytes]).toEqual([8192, 64, 500, 65536]);
  // what is counted is what it takes, and not how many letters it has
  expect(apply(emptyStore(), [{ set: 'a', value: 'é'.repeat(4095) }, { set: 'b', value: 'é'.repeat(4096) }]).results).toEqual(['ok', 'too-big']);
  expect(apply(emptyStore(), [{ set: '🥛'.repeat(64), value: 1 }, { set: '🥛'.repeat(65), value: 1 }]).results).toEqual(['ok', 'too-big']);
});

test('a store holds five hundred keys; what is in it can still change, and there is room again after removing', () => {
  const full = apply(emptyStore(), Array.from({ length: STORE_MAX.keys }, (_, n) => ({ set: `k${n}`, value: n }))).doc;
  expect(Object.keys(full.entries)).toHaveLength(500);
  const more = apply(full, [{ set: 'more', value: 1 }, { set: 'k1', value: 'x' }, { remove: 'k2' }, { set: 'more', value: 1 }, { set: 'most', value: 1 }]);
  expect(more.results).toEqual(['full', 'ok', 'ok', 'ok', 'full']);
});

test('a store holds 64 kB, keys and values together', () => {
  const filled = apply(emptyStore(), Array.from({ length: 9 }, (_, n) => ({ set: `k${n}`, value: text(n < 7 ? 8192 : 4000) }))).doc;
  const left = STORE_MAX.bytes - storeBytes(filled);
  expect(left).toBeGreaterThan(100);
  const size = left - '"z"'.length;
  expect(apply(filled, [{ set: 'z', value: text(size + 1) }]).results).toEqual(['full']);
  const { doc } = apply(filled, [{ set: 'z', value: text(size) }]);
  expect(storeBytes(doc)).toBe(STORE_MAX.bytes);
  // full: smaller may, larger may not, and what goes makes room
  expect(apply(doc, [{ set: 'y', value: 1 }, { set: 'z', value: text(size - 1) }, { set: 'z', value: text(size + 1) }, { remove: 'k1' }, { set: 'y', value: 1 }]).results).toEqual(['full', 'ok', 'full', 'ok', 'ok']);
});

test('what the house has left counts for how much the store grows in the whole request', () => {
  const doc = storeOf({ a: text(100), b: text(100) });
  // "c" and its value take 103 together
  expect(apply(doc, [{ set: 'c', value: text(100) }], { room: 103 }).results).toEqual(['ok']);
  expect(apply(doc, [{ set: 'c', value: text(100) }], { room: 102 }).results).toEqual(['house-full']);
  expect(apply(doc, [{ set: 'c', value: text(50) }, { set: 'd', value: text(50) }, { set: 'e', value: 1 }], { room: 60 }).results).toEqual(['ok', 'house-full', 'ok']);
  // smaller always may, and so may putting something in the place of what goes
  expect(apply(doc, [{ set: 'a', value: text(99) }, { remove: 'b' }, { set: 'c', value: text(100) }], { room: 0 }).results).toEqual(['ok', 'ok', 'ok']);
  expect(apply(doc, [{ set: 'a', value: text(99) }, { set: 'b', value: text(102) }], { room: -500 }).results).toEqual(['ok', 'house-full']);
});

test('the bytes of a store are those of its keys and values, as they are written', () => {
  expect(storeBytes(emptyStore())).toBe(0);
  expect(storeBytes(storeOf({ a: 1, 'é': ['ü', null], q: '"' }))).toBe('"a"1'.length + '"é"["ü",null]'.length + 2 + '"q""\\""'.length);
});

test('changes from outside are checked, and only what a change can say is taken over', () => {
  expect(parseStoreOps([{ set: 'milk', value: { text: 'Melk' }, if: 3, by: 'someone', at: 5 }, { remove: 'bread', if: 0, value: 1 }, { set: 'x', value: null }]))
    .toEqual([{ set: 'milk', value: { text: 'Melk' }, if: 3 }, { remove: 'bread', if: 0 }, { set: 'x', value: null }]);
  for (const wrong of [
    null, 'x', {}, { set: 'a', value: 1 }, [null], ['x'], [[]], [{}], [{ set: 'a' }], [{ set: 'a', remove: 'a', value: 1 }], [{ set: 1, value: 1 }], [{ value: 1 }], [{ remove: null }],
    ...[-1, 1.5, '3', null, NaN, 2 ** 60].map((seen) => [{ set: 'a', value: 1, if: seen }]), [{ remove: 'a', if: '3' }], [{ set: 'a', value: undefined }], [{ set: 'a', value: NaN }], [{ set: 'fine', value: 1 }, { set: '', value: 1 }],
  ]) expect(parseStoreOps(wrong), JSON.stringify(wrong)).toBeNull();
});

test('a list of changes can be empty, and holds five hundred at most', () => {
  expect(parseStoreOps([])).toEqual([]);
  const many = (length: number) => Array.from({ length }, (_, n) => ({ set: `k${n}`, value: n }));
  expect(parseStoreOps(many(STORE_MAX.ops))).toHaveLength(500);
  expect(parseStoreOps(many(STORE_MAX.ops + 1))).toBeNull();
});

test.each(['__proto__', 'constructor', 'prototype', '', 'a\nb', '\u0000', 'a\u007f', '\u0085'])('%j is no key', (key) => {
  expect(parseStoreOps([{ set: key, value: 1 }])).toBeNull();
  expect(parseStoreOps([{ remove: key }])).toBeNull();
  expect(readStoreDoc(JSON.parse(`{"version":1,"rev":1,"entries":{${JSON.stringify(key)}:{"value":1,"rev":1,"made":1,"at":1}}}`))).toBeNull();
  // and one that did not come through the check never gets in
  const { doc, results } = applyStoreOps(emptyStore(), [{ set: key, value: { polluted: true } }, { set: 'fine', value: 1 }], { now: 1 });
  expect([results, Object.keys(doc.entries)]).toEqual([['too-big', 'ok'], ['fine']]);
  expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
});

test('any other text is a key like another, whatever an object has by that name', () => {
  const names = ['toString', 'hasOwnProperty', 'item:1', 'é 🥛', ' ', '1', '0'];
  const doc = storeOf(Object.fromEntries(names.map((name) => [name, name])));
  expect(Object.keys(valuesOf(doc)).sort()).toEqual([...names].sort());
  expect(apply(emptyStore(), [{ remove: 'toString' }, { set: 'toString', value: 1, if: 0 }]).results).toEqual(['ok', 'ok']);
});

test('what is broken is no store, and never an error', () => {
  const entry = { value: 1, rev: 1, made: 5, at: 6, by: 'phone' };
  const good = { version: 1, rev: 3, entries: { milk: entry, bread: { value: [null, { a: 'b' }], rev: 3, made: 1, at: 2 } } };
  expect(readStoreDoc(good)).toEqual(good);
  expect(readStoreDoc(JSON.parse(JSON.stringify(emptyStore())))).toEqual(emptyStore());
  expect(readStoreDoc({ ...good, later: 1, entries: { milk: { ...entry, later: 1 } } })).toEqual({ version: 1, rev: 3, entries: { milk: entry } });
  const withEntry = (over: object) => ({ ...good, entries: { milk: { ...entry, ...over } } });
  for (const wrong of [
    undefined, null, 0, '', 'x', '{}', [], {}, { ...good, version: 2 }, { ...good, version: '1' }, { ...good, rev: -1 }, { ...good, rev: 1.5 }, { ...good, rev: undefined }, { ...good, entries: [] }, { ...good, entries: null }, { ...good, entries: { milk: null } },
    withEntry({ value: undefined }), withEntry({ rev: 0 }), withEntry({ rev: 4 }), withEntry({ rev: '1' }), withEntry({ made: null }), withEntry({ at: 'now' }), withEntry({ by: 7 }), withEntry({ value: { a: () => 1 } }),
  ]) expect(readStoreDoc(wrong), JSON.stringify(wrong)).toBeNull();
  // one that is over a limit is still read: only what comes in is held to it
  const large = { version: 1, rev: 1, entries: Object.fromEntries(Array.from({ length: STORE_MAX.keys + 5 }, (_, n) => [`k${n}`, { ...entry, value: text(200) }])) };
  const read = readStoreDoc(large)!;
  expect(storeBytes(read)).toBeGreaterThan(STORE_MAX.bytes);
  expect(apply(read, [{ set: 'k1', value: 1 }, { set: 'k2', value: text(201) }, { set: 'new', value: 1 }, { remove: 'k3' }]).results).toEqual(['ok', 'full', 'full', 'ok']);
});

test('only what can be written as JSON is a value', () => {
  const good: Json[] = [null, true, 0, -1.5, '', 'é', [], {}, [1, [2, { a: null }]], { text: 'Melk', done: false, order: ['a'] }];
  for (const value of good) {
    expect(jsonOf(value)).toEqual(value);
    if (typeof value === 'object' && value !== null) expect(jsonOf(value)).not.toBe(value);
  }
  // as JSON writes it, a field without a value is not there
  expect(jsonOf({ a: 1, b: undefined })).toEqual({ a: 1 });
  const round: unknown[] = [];
  round.push(round);
  for (const wrong of [
    undefined, NaN, Infinity, 1n, Symbol('x'), () => 1, new Date(0), new Map(), new Set(), /x/, new Uint8Array(2), [undefined], [1, , 2], { a: NaN }, { a: [() => 1] }, round, JSON.parse('{"a":{"__proto__":{"b":1}}}'),
  ]) expect(jsonOf(wrong)).toBeUndefined();
});

test('a value that is very deep, or holds itself over and over, is refused at once', () => {
  const deep = JSON.parse('['.repeat(20_000) + ']'.repeat(20_000)) as unknown;
  expect(jsonOf(deep)).toBeUndefined();
  let doubled: unknown = 'x'.repeat(1000);
  for (let n = 0; n < 60; n += 1) doubled = [doubled, doubled];
  expect(jsonOf(doubled)).toBeUndefined();
  expect(jsonOf(new Array(4_000_000_000))).toBeUndefined();
  expect(parseStoreOps(Array.from({ length: STORE_MAX.ops }, () => ({ set: 'a', value: doubled })))).toBeNull();
  const nested = (depth: number) => JSON.parse('['.repeat(depth) + ']'.repeat(depth)) as unknown;
  expect(jsonOf(nested(20))).toEqual(nested(20));
});

test('the stores on the dashboards: each by its id and its widget, with how many dashboards it is on and the first name that says something', () => {
  const [a, b, c] = [newStoreId(), newStoreId(), newStoreId()] as [string, string, string];
  const placed = (id: string, widget: string, settings: Record<string, WidgetSettingValue>) => tileLayout({ kind: 'widget', id, size: 'wide', widget, settings });
  const layout = hubLayout([
    overview(null),
    board('d-1', [
      ownSection('own:a', [placed('1', 'list', { store: a, title: '  ' }), sensorTile('s', 'lamp'), placed('2', 'list', { store: a, title: 'Boodschappen' }), placed('3', 'list', {})]),
      ownSection('own:b', [placed('4', 'own:notes', { store: b }), placed('5', 'list', { store: a, title: 'Later' })]),
    ]),
    board('d-2', [ownSection('own:c', [placed('6', 'list', { store: a }), placed('7', 'own:notes', { store: 'x', title: 'Geen' }), placed('8', 'clock', { store: 12 }), placed('9', 'own:other', { store: b, title: 'Van een ander' })])]),
    board('d-3', [ownSection('own:panel:d-3', [placed('10', 'own:notes', { store: b, title: ' Notities ' }), placed('11', 'list', { store: c.toUpperCase() })])]),
  ]);
  expect(placedStores(layout)).toEqual([
    { id: a, widget: 'list', title: 'Boodschappen', boards: 2 },
    { id: b, widget: 'own:notes', title: 'Notities', boards: 2 },
    // another widget that names the same store is something else, and never takes its place
    { id: b, widget: 'own:other', title: 'Van een ander', boards: 1 },
  ]);
  expect(placedStores(undefined)).toEqual([]);
  expect(placedStores(hubLayout([overview(null)]))).toEqual([]);
});

test('the list keeps something, and then away from home too; what comes from elsewhere does not by its name', () => {
  expect(storeRights('list')).toEqual({ store: true, away: true });
  for (const widget of ['clock', 'own:list', 'own:notes', 'app:com.example/list', 'constructor', '']) expect(storeRights(widget, [])).toEqual({ store: false, away: false });
});

test('an own widget keeps something by its permissions: away from home only when it asks for that, and never when it controls', () => {
  const file = (id: string, permissions: string[], settings: unknown[] = [{ id: 'store', type: 'store', title: 'Store' }]): WidgetFile => {
    const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id, name: id, html: '', css: '', js: '', permissions, settings });
    if (!parsed.ok) throw new Error(parsed.reason);
    return parsed.widget;
  };
  const kept = file('kept', ['storage']);
  const away = file('away', ['storage', 'storage-away']);
  const plain = file('plain', ['weather'], []);
  // no file of this kind is taken in; one that got here all the same gets nothing by it
  const [lamps, flows] = (['control', 'flows'] as const).map((more) => ({ ...away, id: more, permissions: ['storage', 'storage-away', more] }) as WidgetFile);
  const alone = { ...away, id: 'alone', permissions: ['storage-away'] } as WidgetFile;
  const own = [kept, away, plain, lamps!, flows!, alone];
  expect(Object.fromEntries(['own:kept', 'own:away', 'own:plain', 'own:control', 'own:flows', 'own:alone', 'own:gone', 'kept', 'app:com.example/kept', 'list'].map((widget) => [widget, storeRights(widget, own)]))).toEqual({
    'own:kept': { store: true, away: false }, 'own:away': { store: true, away: true }, 'own:plain': { store: false, away: false },
    'own:control': { store: true, away: false }, 'own:flows': { store: true, away: false }, 'own:alone': { store: false, away: false },
    'own:gone': { store: false, away: false }, kept: { store: false, away: false }, 'app:com.example/kept': { store: false, away: false }, list: { store: true, away: true },
  });
});

test('the id of a new store is one of its own, in the letters it is known by', () => {
  const ids = Array.from({ length: 50 }, () => newStoreId());
  expect(new Set(ids).size).toBe(50);
  for (const id of ids) expect(id).toMatch(STORE_ID);
  for (const wrong of ['', 'x', 'A'.repeat(32), '0'.repeat(31), '0'.repeat(33), `${'0'.repeat(32)}\n`]) expect(STORE_ID.test(wrong), JSON.stringify(wrong)).toBe(false);
});
