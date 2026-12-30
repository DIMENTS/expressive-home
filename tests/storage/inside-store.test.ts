import { expect, test } from 'vitest';
import { INSIDE_KEY, createInsideStore } from '../../src/storage/inside-store';
import { MAX_OUTCOMES, type InsideOutcomes } from '../../src/ui/model/inside-check';

const APP = '1.9.0';
function memory(start: Record<string, string> = {}) {
  const items = new Map(Object.entries(start));
  return { items, getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); }, removeItem: (key: string) => { items.delete(key); } };
}
const found: InsideOutcomes = new Map([
  ['a1 comfortable light single', { kind: 'light', found: 'outside' }],
  ['a1 phone hero wide', { kind: 'hero', found: 'low' }],
]);

test('what was found is there again after a new start, in the same order and under its own name', () => {
  const storage = memory({ 'dashboard.config': 'as it was' });
  expect(createInsideStore(storage, APP).save(found)).toBe(true);
  expect([...storage.items.keys()]).toEqual(['dashboard.config', INSIDE_KEY]);
  expect(INSIDE_KEY).toBe('dashboard.inside');
  expect([...createInsideStore(storage, APP).load()]).toEqual([...found]);
});

test('nothing kept yet is nothing found, and nothing found leaves nothing behind', () => {
  const storage = memory();
  expect(createInsideStore(storage, APP).load().size).toBe(0);
  createInsideStore(storage, APP).save(found);
  expect(createInsideStore(storage, APP).save(new Map())).toBe(true);
  expect(storage.items.size).toBe(0);
});

test('another version of the app draws its tiles its own way: what was measured before does not count', () => {
  const storage = memory();
  createInsideStore(storage, APP).save(found);
  expect(createInsideStore(storage, '1.10.0').load().size).toBe(0);
  expect(createInsideStore(storage, APP).load().size).toBe(2);
});

test('broken content is nothing found, and of a list with something broken in it the rest counts', () => {
  const kept = (own: unknown): string => JSON.stringify({ version: 1, app: APP, found: own });
  for (const raw of ['', '{', 'null', '[]', '7', '{"version":2,"app":"1.9.0","found":[]}', kept(null), kept({}), kept('x')]) expect([raw, createInsideStore(memory({ [INSIDE_KEY]: raw }), APP).load().size]).toEqual([raw, 0]);
  const some = kept([['a', 'light', 'outside'], ['b', 'light', 'fine'], ['c', 7, 'small'], 'd', null, ['', 'light', 'small'], ['e', 'light', 'ok'], ['f'.repeat(300), 'light', 'small'], ['g', 'hero', 'low']]);
  expect([...createInsideStore(memory({ [INSIDE_KEY]: some }), APP).load()]).toEqual([['a', { kind: 'light', found: 'outside' }], ['g', { kind: 'hero', found: 'low' }]]);
});

test('a list that is too long is cut to the newest', () => {
  const long = JSON.stringify({ version: 1, app: APP, found: Array.from({ length: MAX_OUTCOMES + 3 }, (_, i) => [`k${i}`, 'light', 'small']) });
  const read = createInsideStore(memory({ [INSIDE_KEY]: long }), APP).load();
  expect([read.size, read.has('k2'), read.has('k3')]).toEqual([MAX_OUTCOMES, false, true]);
});

test('a browser that keeps nothing says so, and nothing breaks', () => {
  const refuse = () => { throw new Error('refused'); };
  const store = createInsideStore({ getItem: refuse, setItem: refuse, removeItem: refuse }, APP);
  expect(store.load().size).toBe(0);
  expect(store.save(found)).toBe(false);
  expect(store.save(new Map())).toBe(false);
});
