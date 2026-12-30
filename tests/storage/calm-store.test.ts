import { expect, test, vi } from 'vitest';
import { CALM_KEY, MAX_MEASURED, calmNow, createCalmStore, withHand, withMeasured, type CalmStored } from '../../src/storage/calm-store';

// Whether this device draws sparingly: what somebody chose on it, and what it measured itself of each theme.

function memory(start: Record<string, string> = {}) {
  const items = new Map(Object.entries(start));
  return { items, getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); } };
}
const nothing: CalmStored = { version: 1, hand: null, measured: {} };

test('what was chosen and measured is there again after a new start, under a key of its own that leaves the rest alone', () => {
  const storage = memory({ 'dashboard.config': 'as it was' });
  const store = createCalmStore(storage);
  expect(store.load()).toEqual(nothing);
  expect([...storage.items.keys()]).toEqual(['dashboard.config']);
  expect(store.change((now) => withHand(now, true))).toEqual({ ...nothing, hand: true });
  expect(store.change((now) => withMeasured(now, 'a1', 'heavy'))).toEqual({ ...nothing, hand: true, measured: { a1: 'heavy' } });
  expect(CALM_KEY).toBe('dashboard.calm');
  expect([...storage.items.keys()]).toEqual(['dashboard.config', CALM_KEY]);
  expect(createCalmStore(storage).load()).toEqual({ ...nothing, hand: true, measured: { a1: 'heavy' } });
});

test('a change begins with what is kept now: a choice made meanwhile in another window is not lost', () => {
  const storage = memory();
  const [one, two] = [createCalmStore(storage), createCalmStore(storage)];
  one.load();
  two.change((now) => withHand(now, false));
  expect(one.change((now) => withMeasured(now, 'a1', 'heavy'))).toEqual({ ...nothing, hand: false, measured: { a1: 'heavy' } });
});

test('broken content is as if nothing was kept, and of what is half broken the rest counts', () => {
  for (const raw of ['', '{', 'null', '[]', '7', '"x"', '{"version":2,"hand":true,"measured":{}}', '{"hand":true}']) expect([raw, createCalmStore(memory({ [CALM_KEY]: raw })).load()]).toEqual([raw, nothing]);
  const kept = (own: object) => createCalmStore(memory({ [CALM_KEY]: JSON.stringify({ version: 1, ...own }) })).load();
  expect(kept({ hand: 'yes', measured: { a: 'heavy', b: 'slow', c: 7, d: null, e: 'light' } })).toEqual({ ...nothing, measured: { a: 'heavy', e: 'light' } });
  expect(kept({ hand: false, measured: ['heavy'] })).toEqual({ ...nothing, hand: false });
  expect(kept({ hand: true })).toEqual({ ...nothing, hand: true });
  expect(kept({ measured: { ['x'.repeat(300)]: 'heavy', '': 'heavy' } })).toEqual(nothing);
});

test('a browser that keeps nothing still knows it for as long as the page stays', () => {
  const refuse = () => { throw new Error('refused'); };
  for (const storage of [{ getItem: refuse, setItem: refuse }, { getItem: () => null, setItem: refuse }]) {
    const store = createCalmStore(storage);
    expect(store.load()).toEqual(nothing);
    store.change((now) => withHand(now, true));
    expect(store.change((now) => withMeasured(now, 'a1', 'light'))).toEqual({ ...nothing, hand: true, measured: { a1: 'light' } });
    expect(store.load().hand).toBe(true);
    expect(createCalmStore(storage).load()).toEqual(nothing);
  }
});

test('of many themes only the last are remembered, and always the one that was measured just now', () => {
  let stored = nothing;
  for (let at = 0; at < MAX_MEASURED + 2; at += 1) stored = withMeasured(stored, `k${at}`, 'light');
  expect([Object.keys(stored.measured).length, stored.measured['k1'], stored.measured['k2'], stored.measured[`k${MAX_MEASURED + 1}`]]).toEqual([MAX_MEASURED, undefined, 'light', 'light']);
  // a name of figures alone, which an object puts in front of all others
  stored = withMeasured(stored, '4711', 'heavy');
  expect([Object.keys(stored.measured).length, stored.measured['4711'], stored.measured['k2']]).toEqual([MAX_MEASURED, 'heavy', undefined]);
  // the same theme once more takes no more room
  const again = withMeasured(stored, '4711', 'light');
  expect([Object.keys(again.measured).length, again.measured['4711']]).toEqual([MAX_MEASURED, 'light']);
});

test('nothing is changed in what was there', () => {
  const before = Object.freeze({ ...nothing, measured: Object.freeze({ a1: 'heavy' as const }) });
  expect([withHand(before, true).hand, withMeasured(before, 'b2', 'light').measured]).toEqual([true, { a1: 'heavy', b2: 'light' }]);
  expect(before).toEqual({ ...nothing, measured: { a1: 'heavy' } });
});

test('what somebody chose goes before anything that was measured, for every theme, and nothing is suggested any more', () => {
  const measured = { a1: 'heavy' as const, b2: 'light' as const };
  for (const self of [false, true]) for (const theme of ['a1', 'b2', 'c3', '']) for (const hand of [true, false]) {
    expect([self, theme, calmNow({ version: 1, hand, measured }, theme, self)]).toEqual([self, theme, { on: hand, suggest: false }]);
  }
});

test('nobody chose: a device that may do so itself is sparing with a theme it found heavy, any other suggests it', () => {
  const stored: CalmStored = { version: 1, hand: null, measured: { a1: 'heavy', b2: 'light' } };
  expect(calmNow(stored, 'a1', true)).toEqual({ on: true, suggest: false });
  expect(calmNow(stored, 'a1', false)).toEqual({ on: false, suggest: true });
  // one that was light, one that was not measured yet, no own CSS, and names every object has
  for (const theme of ['b2', 'c3', '', 'constructor', '__proto__']) for (const self of [false, true]) expect([theme, calmNow(stored, theme, self)]).toEqual([theme, { on: false, suggest: false }]);
});

test('reading what is kept writes nothing', () => {
  const storage = memory();
  const put = vi.spyOn(storage, 'setItem');
  createCalmStore(storage).load();
  expect(put).not.toHaveBeenCalled();
});
