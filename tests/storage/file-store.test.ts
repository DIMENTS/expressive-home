import { expect, test, vi } from 'vitest';
import { FILES_DB, FILES_KEY, openFileStore } from '../../src/storage/file-store';
import { filesBrowser, plainStorage } from '../helpers/memory-files';

// What a browser keeps of files: those of the house it is paired with, and a library of its own, in one database that is
// only there once something was kept.

const [one, two] = [new Uint8Array([1, 2, 3]), new Uint8Array([4])];
/** The list of the library with these names in it; what a list looks like is not looked at here. */
const list = (...names: string[]) => ({ version: 1 as const, revision: names.length, files: names as never[], trash: [] });
const names = (kept: unknown): string[] => (kept as { files: string[] } | undefined)?.files ?? [];

test('what was put on the shelf is there for the next page, until it is dropped or all of it goes', async () => {
  const browser = filesBrowser();
  const page = browser.tab();
  expect(await page.away.put('h/a/whole', one)).toBe(true);
  expect(await page.away.put('h/a/small', two)).toBe(true);
  expect(await page.away.put('i/b/whole', two)).toBe(true);
  const next = browser.tab();
  expect([await next.away.get('h/a/whole'), await next.away.get('h/b/whole')]).toEqual([one, null]);
  expect((await next.away.keys()).sort()).toEqual(['h/a/small', 'h/a/whole', 'i/b/whole']);
  await next.away.drop(['h/a/whole', 'nothing']);
  expect([await page.away.get('h/a/whole'), await page.away.keys()]).toEqual([null, ['h/a/small', 'i/b/whole']]);
  await page.away.clear();
  expect([await next.away.keys(), browser.kept()]).toEqual([[], {}]);
});

test('a database is only made when something is put in it: until then nothing is opened, also not to clear it', async () => {
  const browser = filesBrowser();
  const page = browser.tab();
  expect([await page.away.get('a'), await page.away.keys(), await page.own.get('a'), page.own.there()]).toEqual([null, [], null, false]);
  await page.away.drop(['a']);
  await page.away.clear();
  expect(await page.own.read()).toEqual({ list: undefined, keys: new Set() });
  expect([browser.state.opens, browser.storage.kept.size]).toEqual([0, 0]);
  const put = page.away.put('a', one);
  // noted before it is made, so that what is in it can always be found, also to take it away
  expect(browser.storage.kept.has(FILES_KEY)).toBe(true);
  await put;
  expect([browser.state.opens, browser.state.names()]).toEqual([1, [FILES_DB]]);
  // the shelf of the house says nothing of a library of one's own
  const next = browser.tab();
  expect([next.own.there(), await next.own.read(), browser.state.opens]).toEqual([false, { list: undefined, keys: new Set() }, 1]);
});

test('the list of the library and its contents go in together, or nothing does', async () => {
  const browser = filesBrowser();
  const { own } = browser.tab();
  expect(await own.change(() => ({ result: 'first', list: list('a'), put: [['a/whole', one], ['a/small', two]] }))).toBe('first');
  expect([own.there(), await own.get('a/whole'), await own.read()]).toEqual([true, one, { list: list('a'), keys: new Set(['a/whole', 'a/small']) }]);
  expect(await own.change(({ list: before, keys }) => ({ result: [names(before), keys.size], list: list('b'), put: [['b/whole', two]], drop: ['a/whole', 'a/small'] }))).toEqual([['a'], 2]);
  expect(await browser.tab().own.read()).toEqual({ list: list('b'), keys: new Set(['b/whole']) });
  // nothing to change is nothing to write
  expect(await own.change(({ keys }) => ({ result: keys.size }))).toBe(1);
  browser.state.refuses = 'write';
  expect(await own.change(() => ({ result: 'late', list: list('b', 'c'), put: [['c/whole', one]], drop: ['b/whole'] }))).toBe(false);
  browser.state.refuses = null;
  expect(await own.read()).toEqual({ list: list('b'), keys: new Set(['b/whole']) });
  // the house's shelf is another one, and clearing it leaves the library as it is
  await browser.tab().away.put('h/x/whole', one);
  await browser.tab().away.clear();
  expect(await own.read()).toEqual({ list: list('b'), keys: new Set(['b/whole']) });
});

test('two tabs that change the library at the same time both count', async () => {
  const browser = filesBrowser();
  const tabs = [browser.tab(), browser.tab()];
  const add = (tab: number, name: string) => tabs[tab]!.own.change(({ list: before }) => ({ result: name, list: list(...names(before), name), put: [[`${name}/whole`, one]] }));
  await Promise.all([add(0, 'a'), add(1, 'b'), add(0, 'c'), add(1, 'd')]);
  const { list: after, keys } = await tabs[0]!.own.read();
  expect([names(after).sort(), [...keys].sort()]).toEqual([['a', 'b', 'c', 'd'], ['a/whole', 'b/whole', 'c/whole', 'd/whole']]);
});

test('a mistake in what a change wants is told, and changes nothing', async () => {
  const browser = filesBrowser();
  const { own } = browser.tab();
  await own.change(() => ({ result: 1, list: list('a') }));
  await expect(own.change(() => { throw new Error('wrong'); })).rejects.toThrow('wrong');
  expect((await own.read()).list).toEqual(list('a'));
});

test('only the bytes that were meant are kept, and not everything they were cut out of', async () => {
  const browser = filesBrowser();
  const { away } = browser.tab();
  await away.put('a', new Uint8Array(1000).subarray(10, 13));
  const kept = await away.get('a');
  expect([kept, kept!.buffer.byteLength]).toEqual([new Uint8Array(3), 3]);
});

test.each([true, false])('a connection that the browser took away is made again (told: %s)', async (told) => {
  const browser = filesBrowser();
  const page = browser.tab();
  await page.away.put('a', one);
  browser.state.drop(told);
  expect(await page.away.get('a')).toEqual(one);
  browser.state.drop(told);
  expect(await page.own.change(() => ({ result: true, list: list('a') }))).toBe(true);
});

test('where a browser keeps nothing that is said, and nothing fails', async () => {
  const full = filesBrowser();
  const refusing = filesBrowser();
  refusing.state.refuses = 'open';
  full.state.refuses = 'write';
  const throwing = { open: () => { throw new DOMException('no', 'SecurityError'); } } as unknown as IDBFactory;
  for (const { away, own } of [full.tab(), refusing.tab(), openFileStore(plainStorage(), throwing), openFileStore(plainStorage(), undefined)]) {
    expect([await away.put('a', one), await away.get('a'), await away.keys()]).toEqual([false, null, []]);
    await away.drop(['a']);
    await away.clear();
    expect(await own.change(() => ({ result: 1, list: list('a') }))).toBe(false);
    expect(await own.get('a')).toBeNull();
  }
  vi.stubGlobal('indexedDB', null);
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, get: () => { throw new DOMException('no', 'SecurityError'); } });
  expect(await openFileStore(plainStorage()).away.put('a', one)).toBe(false);
  vi.unstubAllGlobals();
});

test('where it cannot be noted that there is something, nothing is kept: nobody would ever take it away again', async () => {
  const browser = filesBrowser();
  browser.storage.refuses = true;
  const { away, own } = browser.tab();
  expect([await away.put('a', one), await own.change(() => ({ result: 1, list: list('a') })), browser.state.opens]).toEqual([false, false, 0]);
  const { away: blind } = openFileStore({ getItem: () => { throw new Error('no'); }, setItem: () => {} });
  expect([await blind.put('a', one), await blind.keys()]).toEqual([false, []]);
});

test('a library that is there and cannot be read now never seems empty', async () => {
  const browser = filesBrowser();
  const { own } = browser.tab();
  await own.change(() => ({ result: 1, list: list('a'), put: [['a/whole', one]] }));
  browser.state.refuses = 'read';
  await expect(own.read()).rejects.toThrow();
  expect([await own.get('a/whole'), await own.change(() => ({ result: 1, list: list() }))]).toEqual([null, false]);
  browser.state.refuses = null;
  expect(names((await own.read()).list)).toEqual(['a']);
});
