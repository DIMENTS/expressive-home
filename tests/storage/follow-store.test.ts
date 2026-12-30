import { expect, test } from 'vitest';
import { FOLLOW_KEY, createFollowStore } from '../../src/storage/follow-store';
import { BY_LAMP, BY_SKY } from '../helpers/live-themes';

const memory = (first?: string) => {
  const items = new Map<string, string>(first === undefined ? [] : [[FOLLOW_KEY, first]]);
  return { items, getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); }, removeItem: (key: string) => { items.delete(key); } };
};

test('what this device follows and its own lamp are kept under a key of their own, which is there only while there is something', () => {
  const storage = memory();
  const store = createFollowStore(storage);
  expect(FOLLOW_KEY).toBe('dashboard.looks.follow');
  expect(store.load()).toBeNull();
  const lamp = { deviceId: 'lamp-1' };
  for (const follow of [{ seed: BY_SKY }, { seed: BY_LAMP, lamp }, { lamp }]) {
    expect(store.save(follow)).toBe(true);
    expect(JSON.parse(storage.items.get(FOLLOW_KEY)!)).toEqual(follow);
    expect(createFollowStore(storage).load()).toEqual(follow);
  }
  for (const nothing of [null, {}]) {
    store.save({ seed: BY_SKY });
    expect(store.save(nothing)).toBe(true);
    expect([...storage.items.keys()]).toEqual([]);
    expect(store.load()).toBeNull();
  }
});

test('nonsense is nothing, and what is wrong of it falls away', () => {
  const load = (raw: unknown) => createFollowStore(memory(typeof raw === 'string' ? raw : JSON.stringify(raw))).load();
  for (const raw of ['{not json', 'null', '7', '[]', '{}', { seed: 'sky' }, { seed: { source: 'moon', colours: {} } }, { lamp: 'lamp-1' }, { lamp: {} }, { lamp: { deviceId: '__proto__' } }, { more: 1 }]) expect([raw, load(raw)]).toEqual([raw, null]);
  expect(load({ seed: { ...BY_SKY, colours: { ...BY_SKY.colours, noon: '#ffffff', day: 'red' } }, lamp: 7, more: 1 })).toEqual({ seed: BY_SKY });
  expect(load({ seed: 'sky', lamp: { deviceId: 'lamp-1', more: 1 } })).toEqual({ lamp: { deviceId: 'lamp-1' } });
});

test('a browser that refuses to keep it: it holds for as long as the page is there', () => {
  let refuse = true;
  const storage = memory(JSON.stringify({ seed: BY_LAMP }));
  const stubborn = {
    ...storage,
    setItem: (key: string, value: string) => { if (refuse) throw new Error('full'); storage.setItem(key, value); },
    removeItem: (key: string) => { if (refuse) throw new Error('blocked'); storage.removeItem(key); },
  };
  const store = createFollowStore(stubborn);
  expect(store.save({ seed: BY_SKY })).toBe(false);
  expect(store.load()).toEqual({ seed: BY_SKY });
  expect(createFollowStore(stubborn).load()).toEqual({ seed: BY_LAMP });
  expect(store.save(null)).toBe(false);
  expect(store.load()).toBeNull();
  // once it keeps things again, what another tab kept is read
  refuse = false;
  expect(store.save({ seed: BY_SKY })).toBe(true);
  storage.setItem(FOLLOW_KEY, JSON.stringify({ seed: BY_LAMP }));
  expect(store.load()).toEqual({ seed: BY_LAMP });
  const unreadable = { ...storage, getItem: () => { throw new Error('blocked'); } };
  expect(createFollowStore(unreadable).load()).toBeNull();
});
