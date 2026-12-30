import { beforeEach, describe, expect, test, vi } from 'vitest';
import { STORE_LIMITS } from '../../src/files/limits';
import { STORE_KEPT_MS } from '../../src/home-server/widget-stores';
import type { HubLayout } from '../../src/layout/types';
import { memoryDisk, openPageDisk, STORES_DB, type PageDisk } from '../../src/storage/page-disk';
import { createLocalStores, dropKept, KEPT_MS, keptStores, type LocalStoresDeps } from '../../src/widgets/store-local';
import { STORE_MAX, type StoreAnswer, type StoreAsk, type StoreOp } from '../../src/widgets/stores';
import { fakeIdb } from '../helpers/fake-idb';
import { board, hubLayout, ownSection, tileLayout } from '../helpers/layout';

// What widgets keep in a browser without the app on the hub: by the rules of the hub, and only on this device.

const NOON = Date.UTC(2026, 11, 2, 11, 0);
const idOf = (n: number): string => n.toString(16).padStart(32, '0');
const LIST = idOf(1);
const NOTES = idOf(2);
const list: StoreAsk = { id: LIST, widget: 'list' };
const notes: StoreAsk = { id: NOTES, widget: 'own:notes' };

type Placed = { id: string; widget: string; title?: string };
const layoutOf = (...boards: Placed[][]): HubLayout => hubLayout(boards.map((tiles, at) => board(`board${at}`, [ownSection(`s${at}`, tiles.map(({ id, widget, title = '' }, n) =>
  tileLayout({ kind: 'widget', id: `w${at}-${n}`, size: 'wide', widget, settings: { store: id, title } })))])));

let now = NOON;
beforeEach(() => { now = NOON; });

/** One browser; a page can be opened in it more than once. */
function browser(disk: PageDisk = memoryDisk()) {
  const state = {
    hub: 'hub-one' as string | null,
    layout: layoutOf([{ id: LIST, widget: 'list', title: 'Groceries' }, { id: NOTES, widget: 'own:notes' }], [{ id: LIST, widget: 'list' }]) as HubLayout | undefined,
    rights: { list: { store: true, away: true }, 'own:notes': { store: true, away: false } } as Record<string, { store: boolean; away: boolean }>,
  };
  const heard = new Set<() => void>();
  const page = (more: Partial<LocalStoresDeps> = {}) => {
    let own: (() => void) | null = null;
    return createLocalStores({
      disk, hub: () => state.hub, where: 'here', layout: () => state.layout, rights: (widget) => state.rights[widget] ?? { store: false, away: false }, now: () => now,
      tabs: {
        tell: () => { for (const listener of [...heard]) if (listener !== own) listener(); },
        listen: (listener) => { own = listener; heard.add(listener); return () => heard.delete(listener); },
      },
      ...more,
    });
  };
  return { disk, state, page };
}

type Way = ReturnType<ReturnType<typeof browser>['page']>;
type Whole = Extract<StoreAnswer, { mark: string }>;
const set = (key: string, value: unknown = 1, seen?: number): StoreOp => ({ set: key, value: value as never, ...(seen === undefined ? {} : { if: seen }) });
const good = (answer: StoreAnswer | undefined): Whole => { if (!answer || 'error' in answer) throw new Error(`Not read: ${answer?.error}`); return answer; };
const read = async (way: Way, ask = list): Promise<Whole> => good((await way.read([ask]))[0]);
const write = async (way: Way, ops: StoreOp[], ask = list): Promise<Whole> => good(await way.write(ask, ops));
const valuesOf = ({ entries }: Whole): Record<string, unknown> => Object.fromEntries(Object.entries(entries).map(([key, { value }]) => [key, value]));

describe('the rules of the hub', () => {
  test('what is written is there, also on the next page, and everything in it is of this device', async () => {
    const { page } = browser();
    const way = page();
    expect(await read(way)).toMatchObject({ id: LIST, whole: true, entries: {}, gone: [], may: true, now: NOON });
    now += 1000;
    expect((await write(way, [set('milk'), set('bread', 2)])).results).toEqual(['ok', 'ok']);
    now += 1000;
    const { entries, may } = await read(page());
    expect([Object.keys(entries), may]).toEqual([['milk', 'bread'], true]);
    expect(entries['milk']).toEqual({ value: 1, rev: entries['bread']!.rev, made: NOON + 1000, at: NOON + 1000, own: true });
    expect([way.where, way.up(), way.can(), way.lookMs]).toEqual(['here', true, true, 0]);
  });

  test('with what was seen only what nobody else changed is taken', async () => {
    const { page } = browser();
    const [one, other] = [page(), page()];
    const { rev } = (await write(one, [set('milk')])).entries['milk']!;
    await write(other, [set('milk', 2)]);
    const answer = await write(one, [set('milk', 3, rev), set('eggs', 1, 0), { remove: 'bread' }]);
    expect(answer.results).toEqual(['conflict', 'ok', 'ok']);
    expect(valuesOf(await read(one))).toEqual({ milk: 2, eggs: 1 });
  });

  test('two tabs that write at the same time lose nothing', async () => {
    const { idb } = fakeIdb();
    const house = browser();
    const [one, other] = [house.page({ disk: openPageDisk(STORES_DB, idb) }), house.page({ disk: openPageDisk(STORES_DB, idb) })];
    await Promise.all(Array.from({ length: 10 }, (_, n) => write(n % 2 ? one : other, [set(`row${n}`)])));
    expect(Object.keys((await read(one)).entries)).toHaveLength(10);
  });

  test('a mark that is still right gives nothing again, also not after a store began anew', async () => {
    const { page } = browser();
    const way = page();
    const { mark } = await write(way, [set('milk')]);
    expect(await read(way, { ...list, mark })).toMatchObject({ mark, whole: false, entries: {}, gone: [] });
    await write(way, [{ remove: 'milk' }, set('bread')]);
    expect(await read(way, { ...list, mark })).toMatchObject({ whole: true, entries: { bread: { value: 1 } } });
    await way.manage({ remove: LIST });
    now += KEPT_MS;
    now += 1;
    await write(way, [set('eggs')]);
    expect(await read(way, { ...list, mark })).toMatchObject({ whole: true, entries: { eggs: { value: 1 } } });
  });

  test('each hub has its own', async () => {
    const { page, state } = browser();
    const way = page();
    await write(way, [set('milk')]);
    state.hub = 'hub-one-more';
    expect(valuesOf(await read(way))).toEqual({});
    expect(await way.list()).toEqual([]);
    state.hub = null;
    expect([await way.read([list]), await way.write(list, [set('milk', 2)]), await way.list()]).toEqual([[{ id: LIST, error: 'none' }], { id: LIST, error: 'none' }, []]);
    state.hub = 'hub-one';
    expect(valuesOf(await read(way))).toEqual({ milk: 1 });
  });

  test('only a store on a dashboard, of the widget it began with, that may keep something', async () => {
    const { page, state } = browser();
    const way = page();
    await write(way, [set('milk')]);
    await write(way, [set('note')], notes);
    const none = (id: string): StoreAnswer => ({ id, error: 'none' });
    expect(await way.read([{ id: idOf(9), widget: 'list' }])).toEqual([none(idOf(9))]);
    state.layout = layoutOf([{ id: LIST, widget: 'own:notes' }, { id: NOTES, widget: 'own:notes' }]);
    expect(await way.read([list, { id: LIST, widget: 'own:notes' }])).toEqual([none(LIST), none(LIST)]);
    expect(await way.write({ id: LIST, widget: 'own:notes' }, [set('milk', 2)])).toEqual(none(LIST));
    state.rights['own:notes'] = { store: false, away: false };
    expect(await way.read([notes])).toEqual([none(NOTES)]);
    state.layout = undefined;
    expect(await way.read([list])).toEqual([none(LIST)]);
  });

  test('a house holds no more than it does on a hub', async () => {
    const { page, state } = browser();
    const way = page();
    const ids = Array.from({ length: STORE_LIMITS.files + 1 }, (_, n) => idOf(n + 1));
    state.layout = layoutOf(ids.map((id) => ({ id, widget: 'list' })));
    for (const id of ids.slice(0, -1)) expect((await write(way, [set('a')], { id, widget: 'list' })).results).toEqual(['ok']);
    expect((await write(way, [set('a')], { id: ids.at(-1)!, widget: 'list' })).results).toEqual(['house-full']);
    expect((await write(way, [set('b')], { id: LIST, widget: 'list' })).results).toEqual(['ok']);
    const full = Array.from({ length: 8 }, (_, n) => set(`big${n}`, 'x'.repeat(8000)));
    const results = [];
    for (const id of ids.slice(0, 17)) results.push(...(await write(way, full, { id, widget: 'list' })).results!);
    expect(results).toContain('house-full');
    expect((await way.list()).reduce((sum, { bytes }) => sum + bytes, 0)).toBeLessThanOrEqual(STORE_LIMITS.bytes);
  });

  test('something that is broken is said, and never written over', async () => {
    const { page, disk } = browser();
    const way = page();
    await write(way, [set('milk')]);
    await disk.change(`kept:hub-one:${LIST}`, (before) => ({ ...before as object, doc: { version: 2 } }));
    const broken = await disk.get(`kept:hub-one:${LIST}`);
    expect(await way.read([list])).toEqual([{ id: LIST, error: 'unreadable' }]);
    expect(await way.write(list, [set('milk', 2)])).toEqual({ id: LIST, error: 'unreadable' });
    expect(await disk.get(`kept:hub-one:${LIST}`)).toEqual(broken);
    expect(await way.list()).toMatchObject([{ id: LIST, unreadable: true, name: 'Groceries' }]);
  });

  test('what a later version kept in another way stays as it is', async () => {
    const { page, disk } = browser();
    for (const other of [{ version: 2, widget: 'list', name: 'Later', doc: { version: 1, rev: 1, entries: {} } }, { version: 2 }, 'later']) {
      await disk.change(`kept:hub-one:${LIST}`, () => other);
      expect(await page().read([list])).toEqual([{ id: LIST, error: 'unreadable' }]);
      expect(await page().write(list, [set('milk')])).toEqual({ id: LIST, error: 'unreadable' });
      expect(await page().list()).toMatchObject([{ id: LIST, unreadable: true }]);
      expect(await disk.get(`kept:hub-one:${LIST}`)).toEqual(other);
    }
  });

  test('a database that cannot be read for a moment does not look like an empty store', async () => {
    const { idb, state } = fakeIdb();
    const { page } = browser(openPageDisk(STORES_DB, idb));
    const way = page();
    await write(way, [set('milk')]);
    state.refuses = 'read';
    expect(await way.read([list, notes])).toEqual([{ id: LIST, error: 'unreadable' }, { id: NOTES, error: 'unreadable' }]);
    expect(await way.write(list, [set('bread')])).toEqual({ id: LIST, error: 'unreadable' });
    state.refuses = null;
    expect(valuesOf(await read(way))).toEqual({ milk: 1 });
  });
});

describe('the stores of the browser', () => {
  test('are listed with the name of the widget, which is kept for when the dashboards are gone', async () => {
    const { page, state, disk } = browser();
    const way = page();
    expect(await way.list()).toEqual([]);
    await write(way, [set('milk')]);
    now += 5000;
    await write(way, [set('note')], notes);
    expect(await way.list()).toEqual([
      { id: LIST, widget: 'list', name: 'Groceries', bytes: 7, changed: NOON, boards: 2, away: false },
      { id: NOTES, widget: 'own:notes', name: '', bytes: 7, changed: NOON + 5000, boards: 1, away: false },
    ]);
    state.layout = layoutOf([{ id: LIST, widget: 'list', title: 'Shop' }]);
    await read(way);
    state.layout = layoutOf([]);
    expect(await way.list()).toMatchObject([{ name: 'Shop', boards: 0 }, { name: '', boards: 0 }]);
    expect(await disk.get(`kept:hub-one:${LIST}`)).toMatchObject({ name: 'Shop', widget: 'list' });
  });

  test('taken away is gone, and comes back whole within seven days', async () => {
    expect(KEPT_MS).toBe(STORE_KEPT_MS);
    const { page } = browser();
    const way = page();
    await write(way, [set('milk')]);
    await way.manage({ remove: LIST });
    const gone = { id: LIST, error: 'gone' };
    expect([await way.read([list]), await way.write(list, [set('milk', 2)])]).toEqual([[gone], gone]);
    expect(await way.list()).toMatchObject([{ id: LIST, removed: NOON }]);
    now += KEPT_MS - 1;
    await way.manage({ restore: LIST });
    expect(valuesOf(await read(way))).toEqual({ milk: 1 });
    expect((await way.list())[0]).not.toHaveProperty('removed');
  });

  test('after seven days it is gone for good, also when nobody looked in the meantime', async () => {
    const { page, disk } = browser();
    await write(page(), [set('milk')]);
    await page().manage({ remove: LIST });
    now += KEPT_MS;
    expect(valuesOf(await read(page()))).toEqual({});
    await expect(page().manage({ restore: LIST })).rejects.toMatchObject({ why: 'not-allowed' });
    expect([await page().list(), await disk.all('kept:')]).toEqual([[], []]);
  });

  test('closed for its widget until somebody opens it again, as on the hub', async () => {
    const { page, state } = browser();
    const way = page();
    state.layout = layoutOf([{ id: LIST, widget: 'list' }, { id: NOTES, widget: 'own:notes' }, { id: idOf(3), widget: 'own:notes' }]);
    for (const ask of [list, notes, { id: idOf(3), widget: 'own:notes' }]) await write(way, [set('a')], ask);
    await way.manage({ remove: idOf(3) });
    await way.manage({ close: 'own:notes' });
    expect(await way.read([list, notes, { id: idOf(3), widget: 'own:notes' }])).toMatchObject([{ whole: true }, { error: 'none' }, { error: 'none' }]);
    expect((await way.list()).map(({ closed }) => closed)).toEqual([undefined, true, true]);
    await way.manage({ open: NOTES });
    expect(valuesOf(await read(way, notes))).toEqual({ a: 1 });
    expect(await way.read([{ id: idOf(3), widget: 'own:notes' }])).toMatchObject([{ error: 'none' }]);
  });

  test('what does not exist, and what only a hub can do, is refused', async () => {
    const { page } = browser();
    const way = page();
    await write(way, [set('milk')]);
    for (const op of [{ remove: NOTES }, { restore: NOTES }, { open: NOTES }, { away: LIST, widget: 'list', on: true }]) await expect(way.manage(op)).rejects.toMatchObject({ why: 'not-allowed' });
    await way.manage({ close: 'own:none' });
    expect(await way.list()).toHaveLength(1);
  });
});

describe('the other tabs, and a browser that is full', () => {
  test('another tab hears it, and the page itself which store it was', async () => {
    const { page } = browser();
    const [one, other] = [page(), page()];
    const heard = { one: vi.fn(), other: vi.fn() };
    const stop = [one.onNews(heard.one), other.onNews(heard.other)];
    await write(one, [set('milk')]);
    expect([heard.one.mock.calls, heard.other.mock.calls]).toEqual([[[LIST]], [[null]]]);
    // nothing changed: nothing to tell
    await write(one, [set('milk')]);
    await write(one, []);
    expect([heard.one, heard.other].map((spy) => spy.mock.calls.length)).toEqual([1, 1]);
    await other.manage({ remove: LIST });
    expect([heard.one, heard.other].map((spy) => spy.mock.calls.length)).toEqual([2, 2]);
    for (const end of stop) end();
    await one.manage({ restore: LIST });
    expect([heard.one, heard.other].map((spy) => spy.mock.calls.length)).toEqual([2, 2]);
  });

  test('a full browser goes on as long as the page is open, and says that it does not last', async () => {
    const { idb, state } = fakeIdb();
    const { page, disk } = browser(openPageDisk(STORES_DB, idb));
    const way = page();
    await write(way, [set('milk')]);
    expect(disk.lasting()).toBe(true);
    state.refuses = 'write';
    expect((await write(way, [set('bread')])).results).toEqual(['ok']);
    expect(valuesOf(await read(way))).toEqual({ milk: 1, bread: 1 });
    expect(disk.lasting()).toBe(false);
  });

  test('a store of a widget that is not on a dashboard opens no database', async () => {
    const { idb, state } = fakeIdb();
    const house = browser(openPageDisk(STORES_DB, idb));
    house.state.layout = layoutOf([]);
    const way = house.page();
    await way.read([list, notes]);
    await way.write(list, [set('milk')]);
    expect(state.opens).toBe(0);
  });

  test('a full store and one value that is too large, as everywhere', async () => {
    const way = browser().page();
    expect((await write(way, [set('big', 'x'.repeat(STORE_MAX.value)), set('milk')])).results).toEqual(['too-big', 'ok']);
    const rows = Array.from({ length: STORE_MAX.keys }, (_, n) => set(`row${n}`));
    expect((await write(way, rows)).results!.filter((result) => result === 'full')).toHaveLength(1);
  });
});

describe('what is kept, for who wants to take it along', () => {
  test('of one hub everything that can be read, with its widget and its last name; not what was taken away or is broken', async () => {
    const { disk, state, page } = browser();
    const way = page();
    await write(way, [set('milk')]);
    await write(way, [set('text')], notes);
    const [there] = await keptStores(disk, 'hub-one', now);
    expect(there).toMatchObject({ id: LIST, widget: 'list', name: 'Groceries', doc: { version: 1, entries: { milk: { value: 1 } } } });
    expect((await keptStores(disk, 'hub-one', now)).map(({ id }) => id)).toEqual([LIST, NOTES]);
    expect(await keptStores(disk, 'hub', now)).toEqual([]);
    // the dashboards are of the hub by now
    state.layout = hubLayout([]);
    expect(await keptStores(disk, 'hub-one', now)).toHaveLength(2);

    await way.manage({ remove: NOTES });
    await disk.change(`kept:hub-one:${idOf(3)}`, () => ({ version: 2, widget: 'list', name: 'Later', doc: {}, changed: now }));
    expect((await keptStores(disk, 'hub-one', now)).map(({ id }) => id)).toEqual([LIST]);
    // looking changes nothing
    expect(await disk.all('kept:')).toHaveLength(3);
  });

  test('one goes as it was read; when something was changed in it since, it stays', async () => {
    const { disk, page } = browser();
    const way = page();
    await write(way, [set('milk')]);
    const [before] = await keptStores(disk, 'hub-one', now);
    now += 1000;
    await write(way, [set('bread')]);
    await dropKept(disk, 'hub-one', before!);
    const [since] = await keptStores(disk, 'hub-one', now);
    expect(Object.keys(since!.doc.entries)).toEqual(['milk', 'bread']);
    await dropKept(disk, 'hub-one', since!);
    expect(await disk.all('kept:')).toEqual([]);
  });
});
