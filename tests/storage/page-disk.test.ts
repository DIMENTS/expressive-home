import { afterEach, describe, expect, test, vi } from 'vitest';
import { createStoreTabs, memoryDisk, openPageDisk, STORES_DB, STORES_KEY, type PageDisk } from '../../src/storage/page-disk';
import { fakeIdb } from '../helpers/fake-idb';

// What a browser keeps for the widgets, in a database of its own; and what happens where it keeps nothing.

afterEach(() => { vi.unstubAllGlobals(); });

const plus = (n: number) => (before: unknown): number => (typeof before === 'number' ? before : 0) + n;

describe('the database of the page', () => {
  test('what is kept is there for the next page', async () => {
    const { idb, state } = fakeIdb();
    const page = openPageDisk(STORES_DB, idb);
    expect(await page.get('kept:one')).toBeUndefined();
    expect(await page.change('kept:one', () => ({ milk: true }))).toEqual({ milk: true });
    expect(await page.get('kept:one')).toEqual({ milk: true });
    expect(await openPageDisk(STORES_DB, idb).get('kept:one')).toEqual({ milk: true });
    expect([page.lasting(), state.names()]).toEqual([true, ['expressive-home-stores']]);
  });

  test('two changes of one key at the same time both count, also from two tabs', async () => {
    const { idb } = fakeIdb();
    const [one, other] = [openPageDisk(STORES_DB, idb), openPageDisk(STORES_DB, idb)];
    await Promise.all([one.change('count', plus(1)), other.change('count', plus(10)), one.change('count', plus(100)), other.change('count', plus(1000))]);
    expect(await one.get('count')).toBe(1111);
  });

  test('changes of several keys go in together, or none of them', async () => {
    const { idb, state } = fakeIdb();
    const page = openPageDisk(STORES_DB, idb);
    await page.changeAll(new Map([['a', () => 1], ['b', () => 2]]));
    expect(state.kept(STORES_DB)).toEqual({ a: 1, b: 2 });
    await expect(page.changeAll(new Map<string, (before: unknown) => unknown>([['a', plus(1)], ['b', () => { throw new Error('wrong'); }]]))).rejects.toThrow('wrong');
    expect(state.kept(STORES_DB)).toEqual({ a: 1, b: 2 });
    // a mistake of the page says nothing about the browser
    expect(page.lasting()).toBe(true);
  });

  test('undefined takes a key away', async () => {
    const { idb, state } = fakeIdb();
    const page = openPageDisk(STORES_DB, idb);
    await page.change('a', () => 1);
    expect(await page.change('a', () => undefined)).toBeUndefined();
    expect([await page.get('a'), state.kept(STORES_DB)]).toEqual([undefined, {}]);
  });

  test('everything that begins the same is found and taken away together, and nothing beside it', async () => {
    const { idb, state } = fakeIdb();
    const page = openPageDisk(STORES_DB, idb);
    for (const key of ['wait:h1:a', 'wait:h1:b', 'wait:h1:\uffff\uffffz', 'wait:h10:a', 'wait:h1', 'seen:h1:a']) await page.change(key, () => key);
    expect((await page.all('wait:h1:')).map(([key]) => key)).toEqual(['wait:h1:a', 'wait:h1:b', 'wait:h1:\uffff\uffffz']);
    await page.remove('wait:h1:');
    expect(Object.keys(state.kept(STORES_DB)).sort()).toEqual(['seen:h1:a', 'wait:h1', 'wait:h10:a']);
    // every key begins with nothing, as it does in memory
    expect((await page.all('')).map(([key]) => key)).toEqual(['seen:h1:a', 'wait:h1', 'wait:h10:a']);
    await page.remove('');
    expect(state.kept(STORES_DB)).toEqual({});
  });

  test('it is opened at the first question and not before, and once', async () => {
    const { idb, state } = fakeIdb();
    const page = openPageDisk(STORES_DB, idb);
    expect(state.opens).toBe(0);
    await Promise.all([page.get('a'), page.get('b'), page.change('c', () => 1)]);
    expect(state.opens).toBe(1);
  });

  test.each([true, false])('a connection that the browser took away is made again (told: %s)', async (told) => {
    const { idb, state } = fakeIdb();
    const page = openPageDisk(STORES_DB, idb);
    await page.change('a', () => 1);
    state.drop(told);
    expect(await page.get('a')).toBe(1);
    state.drop(told);
    await page.change('a', plus(1));
    expect([state.kept(STORES_DB), page.lasting()]).toEqual([{ a: 2 }, true]);
  });
});

describe('where the browser keeps nothing', () => {
  const same = async (page: PageDisk): Promise<void> => {
    await Promise.all([page.change('a:1', plus(1)), page.change('a:1', plus(1)), page.change('b', () => 'b')]);
    expect([await page.get('a:1'), await page.all('a:'), page.lasting()]).toEqual([2, [['a:1', 2]], false]);
    await page.remove('a:');
    expect([await page.get('a:1'), await page.get('b'), await page.all('a:')]).toEqual([undefined, 'b', []]);
    expect(await page.persist()).toBe(false);
  };

  test('without a database everything works as long as the page is open', async () => {
    vi.stubGlobal('indexedDB', undefined);
    await same(openPageDisk(STORES_DB));
    await same(memoryDisk());
  });

  test('a browser that does not even let the page look for it', async () => {
    vi.stubGlobal('indexedDB', null);
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, get: () => { throw new DOMException('no', 'SecurityError'); } });
    await same(openPageDisk(STORES_DB));
  });

  test('one that refuses to open it', async () => {
    const { idb, state } = fakeIdb();
    state.refuses = 'open';
    await same(openPageDisk(STORES_DB, idb));
    await same(openPageDisk(STORES_DB, { open: () => { throw new DOMException('no', 'SecurityError'); } } as unknown as IDBFactory));
  });

  test('one that is full goes on in memory, with what was there before', async () => {
    const { idb, state } = fakeIdb();
    const page = openPageDisk(STORES_DB, idb);
    await page.changeAll(new Map([['a:1', () => 1], ['a:2', () => 2], ['a:3', () => 3]]));
    state.refuses = 'write';
    expect(await page.change('a:1', plus(10))).toBe(11);
    expect(page.lasting()).toBe(false);
    await page.change('a:4', () => 4);
    await Promise.all([page.change('a:2', plus(20)), page.change('a:2', plus(200))]);
    expect(await page.all('a:')).toEqual([['a:1', 11], ['a:2', 222], ['a:3', 3], ['a:4', 4]]);
    expect(state.kept(STORES_DB)).toEqual({ 'a:1': 1, 'a:2': 2, 'a:3': 3 });
    // to take away still works, also from the disk: nothing of it is there for the next page
    await page.change('a:3', () => undefined);
    expect([await page.get('a:3'), state.kept(STORES_DB)]).toEqual([undefined, { 'a:1': 1, 'a:2': 2 }]);
    await page.remove('a:');
    expect([await page.all('a:'), state.kept(STORES_DB)]).toEqual([[], {}]);
  });

  test('one that is full and then takes the connection away still has what was there', async () => {
    const { idb, state } = fakeIdb();
    const page = openPageDisk(STORES_DB, idb);
    await page.changeAll(new Map([['a:1', () => 1], ['a:2', () => 2]]));
    state.refuses = 'write';
    await page.change('a:1', plus(10));
    state.drop();
    expect([await page.get('a:2'), await page.all('a:')]).toEqual([2, [['a:1', 11], ['a:2', 2]]]);
  });

  test('one that cannot read it now says so, and never that there is nothing', async () => {
    const { idb, state } = fakeIdb();
    const page = openPageDisk(STORES_DB, idb);
    await page.change('a:1', () => 1);
    state.refuses = 'read';
    await expect(page.get('a:1')).rejects.toThrow();
    await expect(page.all('a:')).rejects.toThrow();
    await expect(page.change('a:1', plus(1))).rejects.toThrow();
    state.refuses = null;
    expect(await page.get('a:1')).toBe(1);
  });

  test('one that was open once and cannot be opened again for a moment does not seem empty either', async () => {
    const { idb, state } = fakeIdb();
    const page = openPageDisk(STORES_DB, idb);
    await page.change('a:1', () => 1);
    state.drop();
    state.refuses = 'open';
    await expect(page.get('a:1')).rejects.toThrow();
    await expect(page.change('a:1', plus(1))).rejects.toThrow();
    state.refuses = null;
    expect([await page.change('a:1', plus(1)), page.lasting()]).toEqual([2, true]);
  });

  test('what comes out of memory is a copy, as it is out of a database', async () => {
    const page = memoryDisk();
    const given = { rows: ['milk'] };
    await page.change('a', () => given);
    given.rows.push('bread');
    const read = await page.get('a') as typeof given;
    expect(read).toEqual({ rows: ['milk'] });
    read.rows.push('eggs');
    expect(await page.all('a')).toEqual([['a', { rows: ['milk'] }]]);
  });

  test('memory needs nothing of a browser, also to clear it', async () => {
    vi.stubGlobal('IDBKeyRange', undefined);
    const page = memoryDisk();
    for (const key of ['a:1', 'a:2', 'b:1']) await page.change(key, () => 1);
    await page.remove('a:');
    expect(await page.all('')).toEqual([['b:1', 1]]);
  });
});

describe('asking the browser to keep it', () => {
  test('a page over http, where that cannot be asked, and a browser that says no', async () => {
    const { idb } = fakeIdb();
    vi.stubGlobal('navigator', {});
    expect(await openPageDisk(STORES_DB, idb).persist()).toBe(false);
    vi.stubGlobal('navigator', { storage: { persist: async () => { throw new Error('no'); } } });
    expect(await openPageDisk(STORES_DB, idb).persist()).toBe(false);
    vi.stubGlobal('navigator', { storage: { persist: async () => true } });
    expect(await openPageDisk(STORES_DB, idb).persist()).toBe(true);
  });
});

describe('the word to the other tabs', () => {
  function browser() {
    const kept = new Map<string, string>();
    const tabs: { on: Set<(event: { key: string | null }) => void> }[] = [];
    const tab = () => {
      const own = { on: new Set<(event: { key: string | null }) => void>() };
      tabs.push(own);
      const storage = {
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (key: string, value: string) => {
          if (kept.get(key) === value) return;
          kept.set(key, value);
          for (const other of tabs) if (other !== own) for (const listener of [...other.on]) listener({ key });
        },
      };
      const target = {
        addEventListener: (_: string, listener: (event: { key: string | null }) => void) => { own.on.add(listener); },
        removeEventListener: (_: string, listener: (event: { key: string | null }) => void) => { own.on.delete(listener); },
      };
      return createStoreTabs(storage, target as unknown as Window);
    };
    return { kept, tab };
  }

  test('is only a number, another one every time, and the other tabs hear it', () => {
    const { kept, tab } = browser();
    const [one, other] = [tab(), tab()];
    const heard = vi.fn();
    const own = vi.fn();
    const stop = other.listen(heard);
    one.listen(own);
    expect(one.there()).toBe(false);
    one.tell();
    const first = kept.get(STORES_KEY)!;
    one.tell();
    expect(first).toMatch(/^\d+$/);
    expect(kept.get(STORES_KEY)).not.toBe(first);
    expect([heard.mock.calls.length, own.mock.calls.length, other.there()]).toEqual([2, 0, true]);
    stop();
    one.tell();
    expect(heard).toHaveBeenCalledTimes(2);
  });

  test('a browser that keeps nothing is no reason to stop', () => {
    const tabs = createStoreTabs({ getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } });
    tabs.tell();
    tabs.listen(() => {})();
    expect(tabs.there()).toBe(false);
  });

  test('a database is noted before it is made, and one that was never made is not opened to look through it', async () => {
    const { idb, state } = fakeIdb();
    const { kept, tab } = browser();
    const page = openPageDisk(STORES_DB, idb, tab());
    expect(await page.all('seen:')).toEqual([]);
    await page.remove('seen:');
    expect([state.opens, kept.size]).toEqual([0, 0]);
    // a widget that asks for its own does open it
    const asked = page.get('kept:h:1');
    expect(kept.has(STORES_KEY)).toBe(true);
    await asked;
    await page.change('seen:h:1', () => 1);
    const first = kept.get(STORES_KEY);
    const next = openPageDisk(STORES_DB, idb, tab());
    expect(await next.all('seen:')).toEqual([['seen:h:1', 1]]);
    expect([state.opens, kept.get(STORES_KEY)]).toEqual([2, first]);
  });
});
