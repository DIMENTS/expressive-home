import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { STORE_LIMITS } from '../../src/files/limits';
import type { UserdataPath } from '../../src/home-server/userdata';
import { createWidgetStores, type WidgetStoresDeps } from '../../src/home-server/widget-stores';
import { createLink } from '../../src/served/link';
import { memoryDisk, type PageDisk } from '../../src/storage/page-disk';
import { createStoreClient, forgetStores } from '../../src/widgets/store-client';
import { createHomeStores } from '../../src/widgets/store-hub';
import { createLocalStores } from '../../src/widgets/store-local';
import {
  STORE_MAX, StoreNo, type PlacedStore, type StoreAnswer, type StoreAsk, type StoreChange, type StoreClient, type StoreNoWhy, type StoreOp, type StoreSight, type StoreTransport, type WidgetStore,
} from '../../src/widgets/stores';
import { board, hubLayout, ownSection, tileLayout } from '../helpers/layout';

// What widgets keep, as a page sees it: against the real stores of the hub, over a connection that comes and goes, with a
// clock that only goes when a test says so.

const NOON = Date.UTC(2026, 11, 2, 11, 0);
const MINUTE = 60_000;
const idOf = (n: number): string => n.toString(16).padStart(32, '0');
const LIST = idOf(1);
const SHOP = idOf(2);
const HUB = 'hub-one';

beforeEach(() => { vi.useFakeTimers({ now: NOON }); });
afterEach(() => { vi.useRealTimers(); });
const after = (ms = 100): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
const after5 = (): Promise<void> => new Promise((done) => { setTimeout(done, 5); });
const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

interface Asked { read?: StoreAsk[]; write?: StoreOp[]; ask?: StoreAsk; at: number }
/** What a connection does: `lose`: no answer comes back, of a question that never got there or of one that did. */
interface Net { up: boolean; can: boolean | null; lose: 'before' | 'after' | null; no: StoreNoWhy | null; disk: boolean; ms: number; most: number; lookMs: number }

/** A hub with two lists on its dashboards; every device has a browser of its own, and a page can be opened in it again. */
async function house() {
  const files = new Map<string, string>();
  const nameOf = (path: UserdataPath): string => path.slice('stores/'.length);
  const disk: WidgetStoresDeps['disk'] = {
    ready: async () => true, counts: () => {},
    read: async (path) => { const text = files.get(nameOf(path)); return text === undefined ? null : Buffer.from(text); },
    write: async (path, bytes) => { files.set(nameOf(path), Buffer.from(bytes).toString()); return 'ok'; },
    remove: async (path) => { files.delete(nameOf(path)); },
    names: async () => [...files].map(([name]) => ({ name, at: Date.now() })),
  };
  const kept = { index: undefined as unknown };
  const placed: PlacedStore[] = [{ id: LIST, widget: 'list', title: 'Groceries', boards: 1 }, { id: SHOP, widget: 'list', title: 'Shop', boards: 1 }];
  let boots = 0;
  const start = () => createWidgetStores({
    load: () => kept.index, save: (index) => { kept.index = structuredClone(index); }, boot: `boot${boots += 1}`, disk, placed: () => placed, rights: () => ({ store: true, away: true }),
    now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  });
  const hub = { stores: start(), files, kept, placed };
  await after(2000);

  const pages: { news(id: string): void }[] = [];
  const listen = (): void => { hub.stores.subscribe((id) => { for (const page of [...pages]) page.news(id); }); };
  listen();
  const values = (id = LIST): Record<string, unknown> => {
    const answer = hub.stores.read({ id, widget: 'list' }, { device: 'the hub', away: false });
    return 'error' in answer ? { error: answer.error } : Object.fromEntries(Object.entries(answer.entries).map(([key, { value }]) => [key, value]));
  };

  function device(name: string, options: Partial<Omit<Net, 'disk'>> & { away?: boolean; disk?: PageDisk; hubId?: string } = {}) {
    const { away = false, disk: own = memoryDisk(), hubId = HUB, ...start } = options;
    const net: Net = { up: true, can: true, lose: null, no: null, disk: false, ms: 5, most: 256 * 1024, lookMs: 0, ...start };
    const asked: Asked[] = [];
    const [news, ups, seen] = [new Set<(id: string | null) => void>(), new Set<(up: boolean) => void>(), new Set<() => void>()];
    const sight = { visible: true };
    let opened = 0;

    const pass = async <T>(what: Omit<Asked, 'at'>, answer: () => T): Promise<T> => {
      asked.push({ ...json(what), at: Date.now() });
      const { lose, no } = net;
      if (!net.up) throw new StoreNo('lost');
      await new Promise((done) => { setTimeout(done, net.ms); });
      if (no) throw new StoreNo(no);
      if (lose === 'before') throw new StoreNo('lost');
      const given = json(answer());
      if (lose === 'after') throw new StoreNo('lost');
      return given;
    };
    const who = { device: name, away };
    const way: StoreTransport = {
      where: away ? 'away' : 'home', get most() { return net.most; }, get lookMs() { return net.lookMs; },
      read: (asks) => pass({ read: [...asks] }, () => asks.map((ask) => hub.stores.read(ask, who))),
      write: (ask, ops) => pass({ ask, write: [...ops] }, () => {
        const answer = net.disk ? hub.stores.read(ask, who) : hub.stores.write(ask, ops, who);
        return net.disk && !('error' in answer) ? { ...answer, results: ops.map(() => 'disk' as const) } : answer;
      }),
      list: () => pass({}, () => hub.stores.infos(away)),
      manage: (op) => pass({}, () => hub.stores.manage(op)).then(() => {}),
      onNews: (listener) => { news.add(listener); return () => { news.delete(listener); }; },
      onUp: (listener) => { ups.add(listener); return () => { ups.delete(listener); }; },
      up: () => net.up, can: () => net.can,
    };
    // a page away hears nothing by itself
    if (!away) pages.push({ news: (id) => { if (net.up) for (const listener of [...news]) listener(id); } });
    const open = (more: { disk?: PageDisk } = {}): ReturnType<typeof createStoreClient> => {
      opened += 1;
      return createStoreClient({
        way, disk: more.disk ?? own, hub: hubId, now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
        visible: () => sight.visible, onVisible: (listener) => { seen.add(listener); return () => { seen.delete(listener); }; },
      });
    };
    return {
      net, asked, disk: own, open, way, opened: () => opened,
      writes: () => asked.flatMap(({ write }) => (write ? [write] : [])),
      reads: () => asked.flatMap(({ read }) => (read ? [read] : [])),
      kinds: () => asked.map(({ read }) => (read ? 'read' : 'write')),
      connect(up: boolean): void { net.up = up; for (const listener of [...ups]) listener(up); },
      tell: (id: string | null): void => { for (const listener of [...news]) listener(id); },
      show(visible: boolean): void { sight.visible = visible; for (const listener of [...seen]) listener(); },
      listening: () => news.size + ups.size + seen.size,
    };
  }
  return { hub, values, device, async restart() { await hub.stores.close(); hub.stores = start(); await after(2000); listen(); } };
}

const set = (key: string, value: unknown = 1, seen?: number): StoreOp => ({ set: key, value: value as never, ...(seen === undefined ? {} : { if: seen }) });
const remove = (key: string, seen?: number): StoreOp => ({ remove: key, ...(seen === undefined ? {} : { if: seen }) });
const shown = (store: WidgetStore): Record<string, unknown> => Object.fromEntries([...store.get().entries].map(([key, { value }]) => [key, value]));
const waiting = (store: WidgetStore): string[] => [...store.get().entries].flatMap(([key, entry]) => (entry.waiting ? [key] : []));
/** What is read of it comes only when the hub said something already. */
const slowly = (disk: PageDisk, ms = 50): PageDisk => ({ ...disk, get: async (key) => { const found = await disk.get(key); await new Promise((done) => { setTimeout(done, ms); }); return found; } });
/** A store that somebody looks at, with everything it says; what it says while it is read is left out. */
async function listened(client: StoreClient, id = LIST) {
  const store = client.open('list', id);
  const changes: (StoreChange | null)[] = [];
  store.listen((_, change) => changes.push(change));
  await after();
  changes.length = 0;
  return { store, changes, told: () => changes.filter((change) => change !== null) };
}

describe('a change', () => {
  test('stands there at once, and waits only when it did not arrive at once', async () => {
    const { device, values } = await house();
    const phone = device('phone');
    const { store, told } = await listened(phone.open());
    const done = store.change([set('milk', { text: 'Milk' })]);
    expect(store.get()).toMatchObject({ stand: 'ready', where: 'home', may: true, waiting: 0, disk: false });
    expect(store.get().entries.get('milk')).toEqual({ value: { text: 'Milk' }, rev: 0, made: Date.now(), at: Date.now(), own: true, waiting: false });
    await after(10);
    expect([await done, values()]).toEqual([['ok'], { milk: { text: 'Milk' } }]);
    expect(store.get().entries.get('milk')).toMatchObject({ own: true, waiting: false });
    expect(store.get().entries.get('milk')!.rev).toBeGreaterThan(0);
    expect(store.get().bytes).toBe(6 + 15);

    phone.connect(false);
    expect(await store.change([set('bread'), remove('milk')])).toEqual(['waiting', 'waiting']);
    expect([shown(store), waiting(store), store.get().waiting]).toEqual([{ bread: 1 }, ['bread'], 2]);
    phone.connect(true);
    await after();
    expect([values(), waiting(store), store.get().waiting]).toEqual([{ bread: 1 }, [], 0]);
    expect(told()).toEqual([{ keys: ['milk'], by: 'here' }, { keys: ['bread', 'milk'], by: 'here' }]);
  });

  test('an answer that keeps one waiting is not at once either', async () => {
    const { device, values } = await house();
    const phone = device('phone', { ms: 8000 });
    const store = phone.open().open('list', LIST);
    await after(9000);
    const done = [store.change([set('milk')]), store.change([set('bread')])];
    await after(1000);
    expect(waiting(store)).toEqual([]);
    await after(1500);
    expect([await Promise.all(done), waiting(store)]).toEqual([[['waiting'], ['waiting']], ['milk', 'bread']]);
    // and what is changed by then waits from the start
    expect([await store.change([set('eggs')]), waiting(store)]).toEqual([['waiting'], ['milk', 'bread', 'eggs']]);
    phone.net.ms = 5;
    await after(8000);
    expect([values(), waiting(store)]).toEqual([{ milk: 1, bread: 1, eggs: 1 }, []]);
    const quick = store.change([set('butter')]);
    expect(waiting(store)).toEqual([]);
    await after();
    expect(await quick).toEqual(['ok']);
  });

  test('is a copy, and what is not JSON or too large is refused by itself', async () => {
    const { device, values } = await house();
    const phone = device('phone');
    const { store } = await listened(phone.open());
    const value = { rows: ['milk'] };
    const done = store.change([set('a', value), set('big', 'x'.repeat(STORE_MAX.value)), set('k'.repeat(STORE_MAX.key + 1)), set('when', new Date()), set('__proto__')]);
    value.rows.push('bread');
    await after();
    expect([await done, values()]).toEqual([['ok', 'too-big', 'too-big', 'too-big', 'too-big'], { a: { rows: ['milk'] } }]);
    expect(phone.writes()).toEqual([[set('a', { rows: ['milk'] })]]);
  });

  test('one request at a time; what comes meanwhile goes together in the next, in the order it was made', async () => {
    const { device, values } = await house();
    const phone = device('phone');
    const { store } = await listened(phone.open());
    void store.change([set('a')]);
    void store.change([set('b')]);
    void store.change([set('c'), set('a', 2)]);
    void store.change([remove('b'), set('d')]);
    await after();
    // b was new and is gone again: that nobody has to know
    expect(phone.writes()).toEqual([[set('a')], [set('c'), set('a', 2), set('d')]]);
    expect(values()).toEqual({ a: 2, c: 1, d: 1 });
  });

  test('something put back while the first change of it is still on its way is put back', async () => {
    const { device, values } = await house();
    const { store } = await listened(device('phone').open());
    await Promise.all([store.change([set('milk', 'open')]), after()]);
    const both = [store.change([set('milk', 'done')]), store.change([set('milk', 'open')])];
    expect(shown(store)).toEqual({ milk: 'open' });
    await after();
    expect([await Promise.all(both), values()]).toEqual([[['ok'], ['ok']], { milk: 'open' }]);
  });

  test('what is too large for one request goes in parts, in order', async () => {
    const { device, values } = await house();
    const phone = device('phone', { most: 200 });
    const { store } = await listened(phone.open());
    const done = store.change(Array.from({ length: 12 }, (_, n) => set(`row${n}`, 'x'.repeat(20))));
    await after();
    expect(await done).toEqual(Array(12).fill('ok'));
    expect(phone.writes().length).toBeGreaterThan(2);
    for (const ops of phone.writes()) expect(JSON.stringify(ops).length).toBeLessThanOrEqual(200);
    expect(phone.writes().flat().map((op) => (op as { set: string }).set)).toEqual(Array.from({ length: 12 }, (_, n) => `row${n}`));
    expect(Object.keys(values())).toHaveLength(12);
  });

  test('a hub that takes less than was thought gets smaller parts; one change that is too large for it is refused', async () => {
    const { device, values, hub } = await house();
    const phone = device('phone');
    const write = phone.way.write;
    phone.way.write = (ask, ops) => (JSON.stringify(ops).length > 150 ? Promise.reject(new StoreNo('too-big')) : write(ask, ops));
    const { store, told } = await listened(phone.open());
    const done = store.change([...Array.from({ length: 6 }, (_, n) => set(`row${n}`, 'x'.repeat(20))), set('big', 'x'.repeat(300))]);
    await after(500);
    expect(await done).toEqual([...Array(6).fill('ok'), 'too-big']);
    expect([Object.keys(values()).length, Object.keys(shown(store)).length, told().at(-1), hub.stores.infos().length]).toEqual([6, 6, { keys: ['big'], by: 'here', reason: 'too-big' }, 1]);
  });
});

test('what somebody waits for until it is on the disk goes with that, also after it had to wait or was changed again; what was read last says of which mark it is', async () => {
  const { device, hub } = await house();
  const phone = device('phone');
  const { store } = await listened(phone.open());
  const asks = () => phone.asked.flatMap(({ write, ask }) => (write ? [ask!.soon] : []));
  await Promise.all([store.change([set('milk')], { soon: true }), after()]);
  expect(store.get().mark).toBe(hub.stores.infos()[0]!.saved);
  await Promise.all([store.change([set('tea')]), after()]);
  phone.connect(false);
  await store.change([set('bread')], { soon: true });
  await store.change([set('bread', 2)]);
  phone.connect(true);
  await after();
  expect(asks()).toEqual([true, undefined, true]);
  expect(store.get().mark).toBe(hub.stores.infos()[0]!.saved);
});

describe('what others change', () => {
  test('what is there when it is seen for the first time did not change', async () => {
    const { device } = await house();
    const theirs = await listened(device('tablet').open());
    await Promise.all([theirs.store.change([set('milk')]), after()]);
    const store = device('phone').open().open('list', LIST);
    const changes: unknown[] = [];
    store.listen((sight, change) => changes.push([sight.stand, sight.entries.size, change]));
    await after();
    expect(changes).toEqual([['ready', 1, null]]);
  });

  test('also what comes while something is read: at once after it', async () => {
    const { device } = await house();
    const [phone, tablet] = [device('phone', { ms: 200 }), device('tablet')];
    const theirs = await listened(tablet.open());
    const mine = phone.open().open('list', LIST);
    mine.listen(() => {});
    await after(500);
    const read = phone.way.read;
    // what the hub says is what it had when it was asked
    phone.way.read = async (asks) => { phone.way.read = read; const early = await tablet.way.read(asks); await read(asks); return early; };
    void theirs.store.change([set('milk')]);
    await after(20);
    void theirs.store.change([set('bread')]);
    await after(450);
    expect(shown(mine)).toEqual({ milk: 1, bread: 1 });
  });

  test.each(['before', 'during'])('an answer that says what was there earlier comes too late: asked %s a change', async (when) => {
    const { device, values, hub } = await house();
    const phone = device('phone');
    const { store } = await listened(phone.open());
    await Promise.all([store.change([set('milk', 1)]), after()]);
    const read = phone.way.read;
    phone.way.read = async (asks) => { const early = await read(asks); await new Promise((done) => { setTimeout(done, 300); }); return early; };
    const elsewhere = (): unknown => hub.stores.write({ id: LIST, widget: 'list' }, [set('milk', 'tablet')], { device: 'tablet', away: false });
    if (when === 'before') {
      elsewhere();
      await after(20);
      void store.change([set('milk', 2)]);
    } else {
      phone.net.ms = 100;
      void store.change([set('milk', 2)]);
      await after(20);
      phone.net.ms = 5;
      elsewhere();
    }
    await after(150);
    expect([values(), shown(store)]).toEqual([{ milk: 2 }, { milk: 2 }]);
    phone.way.read = () => new Promise(() => {});
    await after(400);
    expect(shown(store)).toEqual({ milk: 2 });
  });

  test('is read also when it was told just before a change that could not go', async () => {
    const { device } = await house();
    const [phone, tablet] = [device('phone'), device('tablet')];
    const [mine, theirs] = [await listened(phone.open()), await listened(tablet.open())];
    const write = phone.way.write;
    phone.way.write = async () => { await after5(); throw new StoreNo('busy'); };
    phone.net.up = false;
    await Promise.all([theirs.store.change([set('milk')]), after()]);
    phone.net.up = true;
    phone.tell(LIST);
    void mine.store.change([set('bread')]);
    await after();
    expect(shown(mine.store)).toEqual({ milk: 1, bread: 1 });
    phone.way.write = write;
  });

  test('is there within a second, and only that store is read, with what was seen of it', async () => {
    const { device } = await house();
    const [phone, tablet] = [device('phone'), device('tablet')];
    const client = phone.open();
    const [one, other] = [await listened(client), await listened(client, SHOP)];
    const there = await listened(tablet.open());
    phone.asked.length = 0;
    void there.store.change([set('milk'), set('bread')]);
    await after();
    expect([shown(one.store), one.told(), other.changes]).toEqual([{ milk: 1, bread: 1 }, [{ keys: ['milk', 'bread'], by: 'elsewhere' }], []]);
    expect(one.store.get().entries.get('milk')).not.toHaveProperty('own');
    expect(phone.reads()).toEqual([[{ id: LIST, widget: 'list', mark: expect.stringMatching(/^boot1:\d+$/) }]]);
    void there.store.change([remove('milk')]);
    await after();
    expect([shown(one.store), one.told().at(-1)]).toEqual([{ bread: 1 }, { keys: ['milk'], by: 'elsewhere' }]);
  });

  test('news that does not say which store reads all that are open, in one question', async () => {
    const { device } = await house();
    const phone = device('phone');
    const client = phone.open();
    const stop = client.open('list', SHOP).listen(() => {});
    await listened(client);
    phone.asked.length = 0;
    phone.tell(null);
    await after();
    expect(phone.reads().map((asks) => asks.map(({ id }) => id))).toEqual([[SHOP, LIST]]);
    // nobody listens to it any more: it is read when somebody does again
    stop();
    phone.tell(null);
    await after();
    expect(phone.reads().at(-1)).toHaveLength(1);
    client.open('list', SHOP).listen(() => {});
    await after();
    expect(phone.reads().at(-1)).toEqual([expect.objectContaining({ id: SHOP })]);
  });

  test('two who listen on one page: what one changes is from here for both', async () => {
    const { device } = await house();
    const client = device('phone').open();
    const [one, other] = [await listened(client), await listened(client)];
    void one.store.change([set('milk')]);
    await after();
    expect([one.told(), other.told(), shown(other.store)]).toEqual([[{ keys: ['milk'], by: 'here' }], [{ keys: ['milk'], by: 'here' }], { milk: 1 }]);
  });

  test('the first change over a connection counts whatever others did; one that had to wait only when nobody did', async () => {
    const { device, values } = await house();
    const [phone, tablet] = [device('phone'), device('tablet')];
    const [mine, theirs] = [await listened(phone.open()), await listened(tablet.open())];
    await Promise.all([mine.store.change([set('milk', 'phone'), set('bread', 'phone')]), after()]);
    phone.net.ms = 0;
    void theirs.store.change([set('milk', 'tablet')]);
    void mine.store.change([set('milk', 'phone again')]);
    await after();
    expect([values(), phone.writes().flat().some((op) => op.if !== undefined)]).toEqual([{ milk: 'tablet', bread: 'phone' }, false]);

    phone.connect(false);
    const { rev } = mine.store.get().entries.get('bread')!;
    void mine.store.change([set('bread', 'waited'), set('milk', 'waited')]);
    await Promise.all([theirs.store.change([set('milk', 'tablet again')]), after()]);
    mine.changes.length = 0;
    phone.connect(true);
    await after();
    expect(phone.writes().at(-1)).toContainEqual(set('bread', 'waited', rev));
    expect([values(), shown(mine.store), waiting(mine.store)]).toEqual([{ milk: 'tablet again', bread: 'waited' }, { milk: 'tablet again', bread: 'waited' }, []]);
    expect(mine.told()).toEqual([{ keys: ['milk'], by: 'elsewhere', reason: 'conflict' }]);
  });

  test.each(['shown again', 'connected again'] as const)('a page that was %s and has not read yet does not know what others did: its change goes only where nobody did anything', async (how) => {
    const { device, values } = await house();
    // away nothing comes by itself, and an answer takes its time
    const [phone, tablet] = [device('phone', { away: true, lookMs: 5000 }), device('tablet')];
    const [mine, theirs] = [await listened(phone.open()), await listened(tablet.open())];
    mine.store.look();
    await Promise.all([theirs.store.change([set('milk'), set('bread'), set('eggs')]), after(6000)]);
    if (how === 'shown again') phone.show(false);
    else phone.connect(false);
    await after(MINUTE);
    await Promise.all([theirs.store.change([set('milk', 'of the tablet'), remove('bread')]), after()]);
    phone.net.ms = 800;
    mine.changes.length = 0;
    if (how === 'shown again') phone.show(true);
    else phone.connect(true);
    await after(50);
    const done = mine.store.change([set('milk', 'ticked'), set('bread', 'ticked'), set('eggs', 'ticked')]);
    // it does not look like one that waits
    expect([shown(mine.store), waiting(mine.store)]).toEqual([{ milk: 'ticked', bread: 'ticked', eggs: 'ticked' }, []]);
    await after(5000);
    expect([await done, values()]).toEqual([['conflict', 'conflict', 'ok'], { milk: 'of the tablet', eggs: 'ticked' }]);
    expect([shown(mine.store), mine.told().filter(({ reason }) => reason)]).toEqual([{ milk: 'of the tablet', eggs: 'ticked' }, [{ keys: ['milk', 'bread'], by: 'elsewhere', reason: 'conflict' }]]);
    // from then on the last one counts again
    phone.net.ms = 5;
    await Promise.all([theirs.store.change([set('milk', 'once more')]), after()]);
    expect(await Promise.all([mine.store.change([set('milk', 'last')]), after()])).toEqual([['ok'], expect.anything()]);
    expect(values()).toMatchObject({ milk: 'last' });
  });

  test('so does the first change on a page that was opened again and still shows what the one before it saw', async () => {
    const { device, values } = await house();
    const [phone, tablet] = [device('phone'), device('tablet')];
    const page = phone.open();
    const theirs = await listened(tablet.open());
    await listened(page);
    await Promise.all([theirs.store.change([set('milk'), set('eggs')]), after()]);
    page.stop();
    await Promise.all([theirs.store.change([set('milk', 'of the tablet')]), after(MINUTE)]);
    phone.net.ms = 800;
    const { store, told } = await listened(phone.open());
    expect(shown(store)).toEqual({ milk: 1, eggs: 1 });
    expect(await Promise.all([store.change([set('milk', 'ticked'), set('eggs', 'ticked')]), after(5000)])).toEqual([['conflict', 'ok'], expect.anything()]);
    expect([values(), told().filter(({ reason }) => reason)]).toEqual([{ milk: 'of the tablet', eggs: 'ticked' }, [{ keys: ['milk'], by: 'elsewhere', reason: 'conflict' }]]);
  });

  test('a change that says which revision it saw is refused when that is not what stands there', async () => {
    const { device, values } = await house();
    const { store } = await listened(device('phone').open());
    await Promise.all([store.change([set('milk')]), after()]);
    const { rev } = store.get().entries.get('milk')!;
    expect(await store.change([set('milk', 2, rev - 1), remove('milk', 0)])).toEqual(['conflict', 'conflict']);
    // two in one breath: the second saw what the first made of it
    const both = [store.change([set('milk', 2, rev)]), store.change([set('milk', 3, rev)])];
    await after();
    expect([await Promise.all(both), values()]).toEqual([[['ok'], ['ok']], { milk: 3 }]);
    expect(await Promise.all([store.change([set('milk', 4, rev)]), after()])).toEqual([['conflict'], expect.anything()]);
    // it is that already
    expect(await store.change([set('milk', 3, rev), remove('bread', 5)])).toEqual(['ok', 'ok']);
  });
});

describe('without a connection', () => {
  test('more changes of one key become one, with what the first of them saw', async () => {
    const { device } = await house();
    const phone = device('phone');
    const { store } = await listened(phone.open());
    await Promise.all([store.change([set('milk'), set('bread')]), after()]);
    const { rev } = store.get().entries.get('milk')!;
    phone.connect(false);
    phone.asked.length = 0;
    for (const value of [2, 3, 4]) await store.change([set('milk', value)]);
    await store.change([set('eggs')]);
    await store.change([set('milk', 5)]);
    // new here and gone again, and changed and put back: nobody has to know
    await store.change([set('new')]);
    await store.change([remove('new')]);
    await store.change([remove('bread')]);
    await store.change([set('bread')]);
    expect([shown(store), store.get().waiting]).toEqual([{ milk: 5, bread: 1, eggs: 1 }, 2]);
    phone.connect(true);
    await after();
    expect(phone.writes()).toEqual([[set('eggs', 1, 0), set('milk', 5, rev)]]);
  });

  test('a change on top of one that waits still says what the first of them saw', async () => {
    const { device, values } = await house();
    const [phone, tablet] = [device('phone'), device('tablet')];
    const [mine, theirs] = [await listened(phone.open()), await listened(tablet.open())];
    await Promise.all([mine.store.change([set('milk', 1)]), after()]);
    const write = phone.way.write;
    phone.way.write = async () => { throw new StoreNo('busy'); };
    await mine.store.change([set('milk', 2)]);
    await Promise.all([theirs.store.change([set('milk', 'tablet')]), after()]);
    expect(shown(mine.store)).toEqual({ milk: 2 });
    await mine.store.change([set('milk', 3)]);
    phone.way.write = write;
    await after(5000);
    expect([values(), mine.told().at(-1)]).toEqual([{ milk: 'tablet' }, { keys: ['milk'], by: 'elsewhere', reason: 'conflict' }]);
  });

  test('a change that waited and is refused takes what came on top of it along', async () => {
    const { device, values } = await house();
    const [phone, tablet] = [device('phone'), device('tablet')];
    const [mine, theirs] = [await listened(phone.open()), await listened(tablet.open())];
    await Promise.all([mine.store.change([set('milk', 1)]), after()]);
    phone.connect(false);
    await mine.store.change([set('milk', 2)]);
    await Promise.all([theirs.store.change([set('milk', 'tablet')]), after()]);
    phone.net.ms = 50;
    phone.connect(true);
    await after(10);
    const top = mine.store.change([set('milk', 3)]);
    await after(500);
    expect([await top, values(), shown(mine.store)]).toEqual([['conflict'], { milk: 'tablet' }, { milk: 'tablet' }]);
  });

  test('says so after a while, and shows what was seen last with when that was', async () => {
    const { device } = await house();
    const phone = device('phone');
    const { store, changes } = await listened(phone.open());
    await Promise.all([store.change([set('milk')]), after()]);
    changes.length = 0;
    const { readAt } = store.get();
    phone.connect(false);
    await after(3000);
    phone.connect(true);
    phone.connect(false);
    await after(3000);
    // a stream that comes back at once is nothing to say
    expect([store.get().stand, changes]).toEqual(['ready', []]);
    await after(5000);
    expect([store.get().stand, store.get().readAt, shown(store), changes]).toEqual(['offline', readAt, { milk: 1 }, [null]]);
    await after(MINUTE);
    phone.connect(true);
    await after();
    expect([store.get().stand, store.get().readAt]).toEqual(['ready', Date.now() - 95]);
  });

  test('a page that never had one says that too', async () => {
    const { device } = await house();
    const store = device('phone', { up: false }).open().open('list', LIST);
    const away = device('tablet', { up: false, away: true }).open().open('list', LIST);
    await after(1000);
    // at home a device always may, from outside only when the hub says so
    expect(store.get()).toMatchObject({ stand: 'reading', readAt: null, may: true });
    expect(away.get()).toMatchObject({ stand: 'reading', readAt: null, may: false });
    await after(5000);
    expect([store.get().stand, away.get().stand]).toEqual(['offline', 'offline']);
  });

  /** A page at home on the real connection, whose stream the test opens and breaks. */
  async function atHome() {
    const { hub } = await house();
    const state = { away: false, streams: 0, greet: (): void => {}, fail: (): void => {} };
    const link = createLink({
      fetch: async (path, init) => {
        if (state.away) throw new TypeError('Failed to fetch');
        const who = { device: 'phone', away: false };
        const { ops, ...ask } = JSON.parse(String(init?.body ?? '{}')) as StoreAsk & { ops: StoreOp[] };
        const asks = init?.method === 'POST' ? [] : JSON.parse(new URL(path, 'http://hub/').searchParams.get('of')!) as StoreAsk[];
        return Response.json(init?.method === 'POST' ? { answer: hub.stores.write(ask, ops, who) } : { answers: asks.map((each) => hub.stores.read(each, who)) });
      },
      openStream: () => {
        const on = new Map<string, (event: { data?: string }) => void>();
        state.streams += 1;
        state.greet = () => on.get('hello')?.({ data: '{}' });
        state.fail = () => on.get('error')?.({});
        // an app that stands still refuses at once
        if (state.away) setTimeout(state.fail, 1);
        return { readyState: 0, addEventListener: (type, listener) => { on.set(type, listener); }, close: () => {} };
      },
      setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>), now: () => Date.now(),
    });
    link.hold();
    const client = createStoreClient({
      way: createHomeStores(link, () => true), disk: memoryDisk(), hub: HUB, now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      visible: () => true, onVisible: () => () => {},
    });
    return { state, link, client };
  }

  test('says so also when the stream is refused over and over, and not for a moment without one after that', async () => {
    const { state, link, client } = await atHome();
    state.greet();
    const { store, changes } = await listened(client);
    expect(await Promise.all([store.change([set('milk')]), after()])).toEqual([['ok'], expect.anything()]);
    changes.length = 0;
    state.away = true;
    state.fail();
    await after(4900);
    expect([store.get().stand, state.streams]).toEqual(['ready', 2]);
    await after(200);
    expect([store.get().stand, changes]).toEqual(['offline', [null]]);
    // it goes on trying, and that is no news
    await after(MINUTE);
    expect([store.get().stand, changes.length, state.streams]).toEqual(['offline', 1, 22]);

    state.away = false;
    await after(3000);
    state.greet();
    await after();
    expect(store.get().stand).toBe('ready');
    // the page was not looked at for a while, and is again: its stream is only just asked for
    link.sleep();
    await after(MINUTE);
    link.wake();
    void store.change([set('bread')]);
    expect(store.get().stand).toBe('ready');
    state.greet();
    await after();
    expect([store.get().stand, shown(store), waiting(store)]).toEqual(['ready', { milk: 1, bread: 1 }, []]);
  });

  test('a page whose stream never comes says so', async () => {
    const { state, client } = await atHome();
    state.away = true;
    state.fail();
    const { store } = await listened(client);
    await after(4000);
    expect(store.get().stand).toBe('reading');
    await after(1000);
    expect(store.get().stand).toBe('offline');
  });

  test('a full list: all cleared, put back and in another order, and everything is there afterwards', async () => {
    const { device, values } = await house();
    const phone = device('phone', { away: true, most: 15 * 1024 });
    const { store, told } = await listened(phone.open());
    const row = (n: number, order: number) => ({ text: `Row ${n} of the list, with some words`, done: true, order: `m${order}` });
    await Promise.all([store.change(Array.from({ length: 300 }, (_, n) => set(`item:${n}`, row(n, n)))), after(1000)]);
    phone.connect(false);
    const rows = [...store.get().entries];
    expect(await store.change(rows.map(([key, { rev }]) => remove(key, rev)))).toEqual(Array(300).fill('waiting'));
    expect(shown(store)).toEqual({});
    await store.change(rows.map(([key, { value }]) => set(key, value, 0)));
    await store.change(rows.map(([key], n) => set(key, row(n, 300 - n))));
    expect(store.get().waiting).toBe(299);
    phone.connect(true);
    await after(1000);
    expect(values()).toEqual(Object.fromEntries(Array.from({ length: 300 }, (_, n) => [`item:${n}`, row(n, 300 - n)])));
    expect([store.get().waiting, told().filter(({ reason }) => reason)]).toEqual([0, []]);
  });

  test('a thousand keys can wait; more than that is refused as a whole', async () => {
    const { device } = await house();
    const phone = device('phone', { up: false });
    const store = phone.open().open('list', LIST);
    expect(new Set(await store.change(Array.from({ length: STORE_MAX.waiting - 1 }, (_, n) => set(`row${n}`))))).toEqual(new Set(['waiting']));
    expect(await store.change([set('one'), set('two')])).toEqual(['full', 'full']);
    expect([store.get().waiting, store.get().entries.has('one')]).toEqual([STORE_MAX.waiting - 1, false]);
    expect(await store.change([set('one'), set('row1', 2)])).toEqual(['waiting', 'waiting']);
  });
});

describe('an attempt without an answer', () => {
  test('that arrived is what the next change goes on from, and nobody else is said to have done it', async () => {
    const { device, values } = await house();
    const phone = device('phone');
    const { store, changes, told } = await listened(phone.open());
    await Promise.all([store.change([set('milk', { done: false })]), after()]);
    changes.length = 0;
    phone.net.lose = 'after';
    void store.change([set('milk', { done: true })]);
    await after(10);
    expect(values()).toEqual({ milk: { done: true } });
    phone.connect(false);
    phone.net.lose = null;
    void store.change([set('milk', { done: false })]);
    await after(MINUTE);
    phone.asked.length = 0;
    phone.connect(true);
    await after(12);
    // it looks first what became of it
    expect(phone.kinds().slice(0, 2)).toEqual(['read', 'write']);
    await after();
    expect(phone.writes()).toHaveLength(1);
    expect([values(), shown(store), store.get().waiting]).toEqual([{ milk: { done: false } }, { milk: { done: false } }, 0]);
    expect(told().filter(({ reason, by }) => reason || by !== 'here')).toEqual([]);
  });

  test('that arrived, while another really changed it after that, is a conflict', async () => {
    const { device, values } = await house();
    const [phone, tablet] = [device('phone'), device('tablet')];
    const [mine, theirs] = [await listened(phone.open()), await listened(tablet.open())];
    await Promise.all([mine.store.change([set('milk', 'open')]), after()]);
    phone.net.lose = 'after';
    void mine.store.change([set('milk', 'done')]);
    await after(10);
    phone.connect(false);
    phone.net.lose = null;
    void mine.store.change([set('milk', 'open')]);
    await Promise.all([theirs.store.change([set('milk', 'skimmed')]), after()]);
    mine.changes.length = 0;
    phone.connect(true);
    await after();
    expect([values(), shown(mine.store), mine.told()]).toEqual([{ milk: 'skimmed' }, { milk: 'skimmed' }, [{ keys: ['milk'], by: 'elsewhere', reason: 'conflict' }]]);
  });

  test('that did not arrive goes again by itself, also while the connection seems to be there', async () => {
    const { device, values } = await house();
    const phone = device('phone');
    const { store } = await listened(phone.open());
    phone.net.lose = 'before';
    void store.change([set('milk'), set('bread')]);
    await after();
    expect([values(), waiting(store)]).toEqual([{}, ['milk', 'bread']]);
    phone.net.lose = null;
    await after(3000);
    expect([values(), waiting(store)]).toEqual([{ milk: 1, bread: 1 }, []]);
  });

  test('of a new key that is taken away again, whether it arrived or not', async () => {
    for (const lose of ['before', 'after'] as const) {
      const { device, values } = await house();
      const phone = device('phone');
      const { store, told } = await listened(phone.open());
      phone.net.lose = lose;
      void store.change([set('milk')]);
      await after(10);
      phone.connect(false);
      phone.net.lose = null;
      await store.change([remove('milk')]);
      phone.connect(true);
      await after();
      expect([values(), shown(store), store.get().waiting, told().filter(({ reason }) => reason)]).toEqual([{}, {}, 0, []]);
    }
  });

  test('is known after the page was opened again too', async () => {
    const { device, values } = await house();
    const phone = device('phone');
    const first = phone.open();
    const { store } = await listened(first);
    await Promise.all([store.change([set('milk', 'open')]), after()]);
    phone.net.lose = 'after';
    void store.change([set('milk', 'done')]);
    await after(10);
    phone.connect(false);
    await store.change([set('milk', 'open')]);
    await after();
    first.stop();
    phone.net.lose = null;

    const again = await listened(phone.open());
    expect([shown(again.store), waiting(again.store)]).toEqual([{ milk: 'open' }, ['milk']]);
    phone.asked.length = 0;
    phone.connect(true);
    await after(12);
    expect(phone.kinds().slice(0, 2)).toEqual(['read', 'write']);
    await after();
    expect([values(), again.told()]).toEqual([{ milk: 'open' }, []]);
  });

  test('is known too when the page was closed before one came, also for what had to wait its turn', async () => {
    const { device, values } = await house();
    const phone = device('phone', { ms: 50 });
    const first = phone.open();
    const { store } = await listened(first);
    await after();
    void store.change([set('milk', 1)]);
    void store.change([set('bread', 1)]);
    await after(70);
    first.stop();
    phone.net.up = false;
    await after();
    // it did arrive; nobody was there to hear it
    expect(values()).toEqual({ milk: 1, bread: 1 });

    const again = await listened(phone.open());
    await again.store.change([set('bread', 2)]);
    phone.connect(true);
    await after(500);
    expect([values(), again.told().filter(({ reason }) => reason)]).toEqual([{ milk: 1, bread: 2 }, []]);
  });

  test('of which something arrives only after it was asked is still our own', async () => {
    const { device, values, hub } = await house();
    const phone = device('phone');
    const { store, told } = await listened(phone.open());
    await Promise.all([store.change([set('milk', 1)]), after()]);
    phone.net.lose = 'before';
    void store.change([set('milk', 2)]);
    await after(10);
    phone.net.lose = null;
    void store.change([set('milk', 3)]);
    const write = phone.way.write;
    phone.way.write = (ask, ops) => {
      phone.way.write = write;
      // what the network held back all that time
      hub.stores.write({ id: LIST, widget: 'list' }, [set('milk', 2)], { device: 'phone', away: false });
      return write(ask, ops);
    };
    await after(5000);
    expect([values(), told().filter(({ reason }) => reason)]).toEqual([{ milk: 3 }, []]);
  });
});

describe('a hub that does not take it now', () => {
  test('too often: again after one, two, four and at most thirty seconds, and never put back', async () => {
    const { device, values } = await house();
    const phone = device('phone', { no: null });
    const { store, told } = await listened(phone.open());
    phone.net.no = 'busy';
    void store.change([set('milk')]);
    await after(2 * MINUTE);
    const at = phone.asked.filter(({ write }) => write).map(({ at: when }) => when);
    expect(at.slice(1).map((when, n) => Math.round((when - at[n]!) / 1000))).toEqual([1, 2, 4, 8, 16, 30, 30]);
    expect([shown(store), waiting(store), told()]).toEqual([{ milk: 1 }, ['milk'], [{ keys: ['milk'], by: 'here' }]]);
    phone.net.no = null;
    await after(31_000);
    expect([values(), waiting(store)]).toEqual([{ milk: 1 }, []]);
    // one after that waits a second again
    phone.net.no = 'busy';
    void store.change([set('bread')]);
    await after(500);
    phone.net.no = null;
    await after(1000);
    expect(values()).toEqual({ milk: 1, bread: 1 });
  });

  test('a question it does not answer is asked again just as patiently', async () => {
    const { device } = await house();
    const phone = device('phone', { no: 'busy' });
    const store = phone.open().open('list', LIST);
    store.listen(() => {});
    await after(100_000);
    const at = phone.asked.map(({ at: when }) => when);
    expect(at.slice(1).map((when, n) => Math.round((when - at[n]!) / 1000))).toEqual([1, 2, 4, 8, 16, 30, 30]);
    phone.net.no = null;
    await after(30_000);
    expect(store.get().stand).toBe('ready');
    // and after an answer from the start
    phone.net.no = 'busy';
    phone.asked.length = 0;
    phone.tell(LIST);
    await after(1100);
    expect(phone.asked).toHaveLength(2);
  });

  test('no room on its disk: every thirty seconds, and it is said as long as it lasts', async () => {
    const { device, values } = await house();
    const phone = device('phone');
    const { store, told } = await listened(phone.open());
    phone.net.disk = true;
    expect(await Promise.all([store.change([set('milk')]), after()])).toEqual([['waiting'], expect.anything()]);
    expect([store.get().disk, waiting(store), store.get().stand]).toEqual([true, ['milk'], 'ready']);
    await store.change([set('bread')]);
    await after(MINUTE);
    expect(phone.writes()).toHaveLength(3);
    phone.net.disk = false;
    await after(30_000);
    expect([values(), store.get().disk, waiting(store), told().filter(({ reason }) => reason)]).toEqual([{ milk: 1, bread: 1 }, false, [], []]);
    phone.net.disk = true;
    await Promise.all([store.change([set('milk', 2)]), after()]);
    expect(store.get().disk).toBe(true);
    // it is as it was: nothing waits for room any more
    await store.change([set('milk', 1)]);
    expect(store.get().disk).toBe(false);
  });

  test('a store that is not on a dashboard yet for the hub: a widget that was just placed is still on its way', async () => {
    const { device, hub } = await house();
    const phone = device('phone');
    const id = idOf(7);
    const { store, changes } = await listened(phone.open(), id);
    expect(store.get().stand).toBe('reading');
    expect(await store.change([set('milk')])).toEqual(['waiting']);
    await after(2000);
    hub.placed.push({ id, widget: 'list', title: '', boards: 1 });
    await after(5000);
    expect([shown(store), waiting(store), store.get().stand]).toEqual([{ milk: 1 }, [], 'ready']);
    phone.net.no = 'busy';
    void store.change([set('bread')]);
    await after(500);
    phone.net.no = null;
    await after(1000);
    expect(waiting(store)).toEqual([]);
    expect(hub.stores.infos().map((info) => info.id)).toEqual([id]);

    hub.placed.pop();
    phone.tell(id);
    await after(MINUTE / 2);
    expect(store.get().stand).toBe('ready');
    changes.length = 0;
    await after(MINUTE);
    expect([store.get().stand, changes]).toEqual(['none', [null]]);
    phone.asked.length = 0;
    await after(10 * MINUTE);
    expect(phone.asked.length).toBeGreaterThanOrEqual(9);
    expect(phone.asked.length).toBeLessThanOrEqual(11);
  });

  test('a store that was on no dashboard is asked for again when a widget shows it again', async () => {
    const { device, hub } = await house();
    const phone = device('phone');
    const id = idOf(7);
    const store = phone.open().open('list', id);
    const stop = store.listen(() => {});
    // before the hub said anything
    expect(await Promise.all([store.change([set('milk')]), after()])).toEqual([['waiting'], expect.anything()]);
    await store.change([remove('milk')]);
    await after(2 * MINUTE);
    stop();
    await after(5 * MINUTE);
    phone.asked.length = 0;
    await after(5 * MINUTE);
    expect([store.get().stand, phone.asked]).toEqual(['none', []]);
    hub.placed.push({ id, widget: 'list', title: '', boards: 1 });
    store.listen(() => {});
    await after();
    expect(store.get().stand).toBe('ready');
    // and what is refused after that is tried again soon
    phone.net.no = 'busy';
    void store.change([set('milk')]);
    await after(500);
    phone.net.no = null;
    await after(600);
    expect(waiting(store)).toEqual([]);
  });

  test('a store that is there again takes a change at once, however long it was not', async () => {
    const { device, hub, values } = await house();
    const phone = device('phone');
    const { store } = await listened(phone.open());
    await Promise.all([store.change([set('tea')]), after()]);
    hub.stores.manage({ close: 'list' });
    await after(4.5 * MINUTE);
    expect([store.get().stand, await store.change([set('milk')])]).toEqual(['none', ['waiting']]);
    hub.stores.manage({ open: LIST });
    await after();
    // what waited too
    expect([store.get().stand, values(), waiting(store)]).toEqual(['ready', { tea: 1, milk: 1 }, []]);
    expect(await Promise.all([store.change([set('bread')]), after()])).toEqual([['ok'], expect.anything()]);
  });
});

describe('a real no', () => {
  const refusedOnce = async (reason: 'full' | 'too-big' | 'house-full') => {
    const { device, values } = await house();
    const phone = device('phone');
    const { store, told } = await listened(phone.open());
    await Promise.all([store.change([set('milk')]), after()]);
    const write = phone.way.write;
    phone.way.write = async (ask) => { phone.way.write = write; return { ...(await phone.way.read([ask]))[0]!, results: [reason, reason] } as StoreAnswer; };
    const done = store.change([set('milk', 2), set('bread')]);
    expect(shown(store)).toEqual({ milk: 2, bread: 1 });
    await after();
    expect([await done, shown(store), values(), store.get().waiting, told().at(-1)]).toEqual([[reason, reason], { milk: 1 }, { milk: 1 }, 0, { keys: ['milk', 'bread'], by: 'here', reason }]);
  };
  test.each(['full', 'too-big', 'house-full'] as const)('%s: what really stands there comes back, with why', refusedOnce);

  test('a list that is really full takes what still fits', async () => {
    const { device, values } = await house();
    const { store } = await listened(device('phone').open());
    const done = store.change(Array.from({ length: STORE_MAX.keys + 1 }, (_, n) => set(`row${n}`)));
    await after();
    expect([(await done).filter((result) => result === 'full').length, Object.keys(values()).length, store.get().entries.size]).toEqual([1, STORE_MAX.keys, STORE_MAX.keys]);
  });

  test('not allowed from outside any more: what waited goes back, and nothing more is taken', async () => {
    const { device, values, hub } = await house();
    const phone = device('phone', { away: true });
    const { store, told } = await listened(phone.open());
    await Promise.all([store.change([set('milk')]), after()]);
    phone.connect(false);
    await store.change([set('milk', 2), set('bread')]);
    hub.stores.manage({ away: LIST, widget: 'list', on: false });
    phone.asked.length = 0;
    phone.net.up = true;
    phone.tell(LIST);
    await after();
    expect(phone.kinds()).toEqual(['read']);
    expect([shown(store), store.get().may, told().at(-1), values()]).toEqual([{ milk: 1 }, false, { keys: ['milk', 'bread'], by: 'here', reason: 'not-allowed' }, { milk: 1 }]);
    expect(await store.change([set('eggs')])).toEqual(['not-allowed']);
    expect(shown(store)).toEqual({ milk: 1 });
    expect(await phone.disk.get(`seen:${HUB}:${LIST}`)).toMatchObject({ may: false });
  });

  test('nothing of what was refused comes back with the page, also not what had yet to be sent', async () => {
    const { device, values, hub } = await house();
    const phone = device('phone', { away: true, most: 40 });
    const first = phone.open();
    const { store } = await listened(first);
    await Promise.all([store.change([set('milk')]), after()]);
    phone.connect(false);
    const done = store.change([set('bread'), set('eggs'), set('butter'), set('milk', 2)]);
    phone.connect(true);
    hub.stores.manage({ away: LIST, widget: 'list', on: false });
    await after();
    await done;
    expect([store.get().waiting, await phone.disk.all('wait:')]).toEqual([0, []]);
    first.stop();
    hub.stores.manage({ away: LIST, widget: 'list', on: true });
    expect([shown((await listened(phone.open())).store), values()]).toEqual([{ milk: 1 }, { milk: 1 }]);
  });

  test('taken away on another device: it is empty here, and comes back when it does there', async () => {
    const { device, hub } = await house();
    const phone = device('phone');
    const { store, told } = await listened(phone.open());
    await Promise.all([store.change([set('milk')]), after()]);
    phone.connect(false);
    await store.change([set('bread')]);
    hub.stores.manage({ remove: LIST });
    phone.connect(true);
    await after();
    expect([store.get().stand, shown(store), store.get().waiting, told().at(-1)]).toEqual(['gone', {}, 0, { keys: ['bread'], by: 'here', reason: 'gone' }]);
    expect(await store.change([set('eggs')])).toEqual(['gone']);
    await after();
    expect(await phone.disk.all('')).toEqual([]);
    hub.stores.manage({ restore: LIST });
    await after();
    expect([store.get().stand, shown(store)]).toEqual(['ready', { milk: 1 }]);
  });

  test('a device that is not known any more asks nothing until it is', async () => {
    const { device } = await house();
    const phone = device('phone');
    const { store } = await listened(phone.open());
    phone.net.no = 'unpaired';
    phone.asked.length = 0;
    await Promise.all([store.change([set('milk')]), after()]);
    phone.tell(LIST);
    await after(10 * MINUTE);
    expect([phone.kinds(), waiting(store)]).toEqual([['write'], ['milk']]);
    phone.net.no = null;
    phone.connect(true);
    await after();
    expect([waiting(store), shown(store)]).toEqual([[], { milk: 1 }]);

    phone.net.no = 'unpaired';
    phone.asked.length = 0;
    phone.tell(LIST);
    await after(10 * MINUTE);
    expect(phone.kinds()).toEqual(['read']);
  });
});

describe('a page that is opened again', () => {
  test('shows at once what was seen last and what waited, and then what the hub has', async () => {
    const { device, values } = await house();
    const [phone, tablet] = [device('phone'), device('tablet')];
    const first = phone.open();
    const { store } = await listened(first);
    await Promise.all([store.change([set('milk'), set('bread')]), after()]);
    phone.connect(false);
    await store.change([set('eggs'), remove('bread')]);
    await after();
    const before = json([...store.get().entries]);
    const { readAt } = store.get();
    first.stop();

    const theirs = await listened(tablet.open());
    await Promise.all([theirs.store.change([set('milk', 2)]), after()]);
    const again = phone.open().open('list', LIST);
    const changes: (StoreChange | null)[] = [];
    again.listen((_, change) => changes.push(change));
    await after(10);
    expect([json([...again.get().entries]), again.get().stand, again.get().waiting]).toEqual([before, 'ready', 2]);
    expect(Math.abs(again.get().readAt! - readAt!)).toBeLessThan(MINUTE);
    phone.connect(true);
    await after();
    expect([values(), shown(again), again.get().waiting]).toEqual([{ milk: 2, eggs: 1 }, { milk: 2, eggs: 1 }, 0]);
    expect(changes.filter((change) => change)).toEqual([{ keys: ['milk'], by: 'elsewhere' }]);
    await after();
    expect((await phone.disk.all('')).map(([key]) => key)).toEqual([`seen:${HUB}:${LIST}`]);
  });

  test('what waited goes, also of a store that no widget shows now', async () => {
    const { device, values } = await house();
    const phone = device('phone');
    const first = phone.open();
    phone.connect(false);
    await first.open('list', SHOP).change([set('bolts')]);
    await after();
    first.stop();
    phone.net.up = true;
    phone.open();
    await after();
    expect([values(SHOP), await phone.disk.all('wait:')]).toEqual([{ bolts: 1 }, []]);
  });

  test('what is changed before what was left is there comes on top of it, and all of it goes in the order it was made', async () => {
    const { device, values } = await house();
    const phone = device('phone');
    const first = phone.open();
    const { store } = await listened(first);
    phone.connect(false);
    for (const key of ['tea', 'milk', 'bread', 'eggs']) await store.change([set(key)]);
    await store.change([set('milk', 2)]);
    await after();
    first.stop();

    const again = phone.open().open('list', LIST);
    void again.change([set('eggs', 2), set('butter')]);
    await after();
    expect([shown(again), waiting(again)]).toEqual([{ tea: 1, bread: 1, milk: 2, eggs: 2, butter: 1 }, ['tea', 'bread', 'milk', 'eggs', 'butter']]);
    phone.asked.length = 0;
    phone.connect(true);
    await after();
    expect(phone.writes()).toEqual([[set('tea', 1, 0), set('bread', 1, 0), set('milk', 2, 0), set('eggs', 2, 0), set('butter', 1, 0)]]);
    expect(values()).toEqual({ tea: 1, bread: 1, milk: 2, eggs: 2, butter: 1 });
  });

  test('a slow disk does not put what was seen last over what the hub just said', async () => {
    const { device } = await house();
    const [phone, tablet] = [device('phone'), device('tablet')];
    const first = phone.open();
    const { store } = await listened(first);
    await Promise.all([store.change([set('milk', 'seen')]), after()]);
    phone.connect(false);
    await store.change([set('bread')]);
    await after();
    first.stop();
    phone.net.up = true;
    const theirs = await listened(tablet.open());
    await Promise.all([theirs.store.change([set('milk', 'now')]), after()]);
    const again = phone.open({ disk: slowly(phone.disk) }).open('list', LIST);
    again.listen(() => {});
    await after(30);
    expect(shown(again)).toEqual({ milk: 'now' });
    phone.way.read = () => new Promise(() => {});
    phone.way.write = () => new Promise(() => {});
    await after(500);
    expect(shown(again)).toEqual({ milk: 'now', bread: 1 });
  });

  test('nor what was in a list that is taken away', async () => {
    const { device, hub } = await house();
    const phone = device('phone');
    const first = phone.open();
    const { store } = await listened(first);
    await Promise.all([store.change([set('milk')]), after()]);
    first.stop();
    hub.stores.manage({ remove: LIST });
    const again = phone.open({ disk: slowly(phone.disk) }).open('list', LIST);
    again.listen(() => {});
    await after(500);
    expect([again.get().stand, shown(again)]).toEqual(['gone', {}]);
  });

  test('what was left does not go over something newer that is on its way already', async () => {
    const { device, values } = await house();
    const phone = device('phone');
    const first = phone.open();
    const { store } = await listened(first);
    phone.connect(false);
    await store.change([set('milk', 'left')]);
    await after();
    first.stop();
    phone.net.up = true;
    const again = phone.open().open('list', LIST);
    void again.change([set('milk', 'newer')]);
    await after(500);
    expect([values(), shown(again), await phone.disk.all('wait:')]).toEqual([{ milk: 'newer' }, { milk: 'newer' }, []]);
  });

  test('when it was read last is right to the minute, without keeping it anew every time', async () => {
    const { device } = await house();
    const own = memoryDisk();
    const kept = vi.fn();
    const phone = device('phone', { away: true, lookMs: 5000, disk: { ...own, change: (key, next) => { kept(key); return own.change(key, next); } } });
    const first = phone.open();
    const { store } = await listened(first);
    store.look();
    await after(10 * MINUTE);
    expect(kept.mock.calls.length).toBeLessThanOrEqual(11);
    const { readAt } = store.get();
    first.stop();
    phone.net.up = false;
    const again = await listened(phone.open());
    expect(readAt! - again.store.get().readAt!).toBeLessThanOrEqual(MINUTE + 5000);
  });

  test('two tabs that send the same do not get in each other’s way', async () => {
    const { device, values } = await house();
    const phone = device('phone');
    const first = phone.open();
    const { store } = await listened(first);
    await Promise.all([store.change([set('milk'), set('bread')]), after()]);
    phone.connect(false);
    await store.change([set('milk', 2), remove('bread'), set('eggs')]);
    await after();
    first.stop();
    const tabs = [await listened(phone.open()), await listened(phone.open())];
    phone.connect(true);
    await after();
    expect(phone.writes().length).toBeGreaterThanOrEqual(3);
    expect([values(), ...tabs.map((tab) => shown(tab.store)), ...tabs.map((tab) => tab.told().filter(({ reason }) => reason)), await phone.disk.all('wait:')])
      .toEqual([{ milk: 2, eggs: 1 }, { milk: 2, eggs: 1 }, { milk: 2, eggs: 1 }, [], [], []]);
  });

  test('a tab that is done leaves what another tab still has waiting', async () => {
    const { device } = await house();
    const phone = device('phone');
    const [one, other] = [await listened(phone.open()), await listened(phone.open())];
    phone.net.ms = 50;
    void one.store.change([set('milk')]);
    await after(20);
    void other.store.change([set('milk', 2)]);
    await after(40);
    expect([waiting(one.store), await phone.disk.all('wait:')]).toMatchObject([[], [[`wait:${HUB}:${LIST}:milk`, { to: { value: 2 } }]]]);
    await after(200);
    expect(await phone.disk.all('wait:')).toEqual([]);
  });

  test.each([
    // which page made the last change, and which one has a connection first
    ['second', 'first', 'before'], ['second', 'second', 'before'], ['second', 'together', 'before'], ['first', 'together', 'before'], ['first', 'second', 'before'],
    ['second', 'first', 'after'], ['second', 'together', 'after'],
  ] as const)('of two pages of one browser that changed the same without a connection the last change goes, and nobody else is said to have done it: made in the %s, connected first: %s, the second opened %s the first change', async (last, ahead, opened) => {
    const { device, values } = await house();
    const disk = memoryDisk();
    // each with a connection of its own, as one of them can be hidden
    const pages = [device('phone', { disk }), device('phone', { disk })] as const;
    const one = await listened(pages[0].open());
    await Promise.all([one.store.change([set('milk', { text: 'Milk', done: false })]), after()]);
    const before = opened === 'before' ? await listened(pages[1].open()) : null;
    for (const page of pages) page.connect(false);
    const older = last === 'second' ? one : before!;
    await older.store.change([set('milk', { text: 'Milk', done: true })]);
    await after(MINUTE);
    const other = before ?? await listened(pages[1].open());
    const newer = last === 'second' ? other : one;
    await newer.store.change([set('milk', { text: 'Oat milk', done: opened === 'after' })]);
    await after(MINUTE);
    const order = ahead === 'second' ? [pages[1], pages[0]] : [...pages];
    for (const page of order) {
      page.connect(true);
      if (ahead !== 'together') await after(5000);
    }
    await after(MINUTE);
    const kept = { milk: { text: 'Oat milk', done: opened === 'after' } };
    expect([values(), shown(one.store), shown(other.store)]).toEqual([kept, kept, kept]);
    expect([...one.told(), ...other.told()].filter(({ reason }) => reason)).toEqual([]);
    expect([one.store.get().waiting, other.store.get().waiting, await disk.all('wait:')]).toEqual([0, 0, []]);
  });

  test('of two pages of one browser both hear that somebody else was before them', async () => {
    const { device, values } = await house();
    const [phone, tablet] = [device('phone'), device('tablet')];
    const [one, other] = [await listened(phone.open()), await listened(phone.open())];
    await Promise.all([one.store.change([set('milk')]), after()]);
    phone.connect(false);
    await one.store.change([set('milk', 'first page')]);
    await after(MINUTE);
    await other.store.change([set('milk', 'second page')]);
    const theirs = await listened(tablet.open());
    await Promise.all([theirs.store.change([set('milk', 'of the tablet')]), after()]);
    phone.connect(true);
    await after(MINUTE);
    expect([values(), shown(one.store), shown(other.store)]).toEqual(Array(3).fill({ milk: 'of the tablet' }));
    for (const { told } of [one, other]) expect(told().filter(({ reason }) => reason)).toEqual([{ keys: ['milk'], by: 'elsewhere', reason: 'conflict' }]);
  });

  test('a disk that does not answer any more holds nothing back', async () => {
    const { device, values } = await house();
    const phone = device('phone');
    const { store } = await listened(phone.open());
    phone.connect(false);
    await store.change([set('milk')]);
    await after();
    phone.disk.all = () => new Promise(() => {});
    phone.connect(true);
    await after(5000);
    expect([values(), store.get().waiting]).toEqual([{ milk: 1 }, 0]);
  });

  test('a page that keeps trying does not put its older change over the newer one that another page left', async () => {
    const { device, values } = await house();
    const phone = device('phone');
    const first = phone.open();
    const one = await listened(first);
    await Promise.all([one.store.change([set('milk')]), after()]);
    const second = phone.open();
    const other = await listened(second);
    phone.net.no = 'busy';
    await Promise.all([one.store.change([set('milk', 'older')]), after()]);
    phone.connect(false);
    await other.store.change([set('milk', 'newer')]);
    second.stop();
    phone.net.up = true;
    await after(MINUTE);
    first.stop();
    phone.net.no = null;
    const last = await listened(phone.open());
    await after(MINUTE);
    expect([values(), shown(last.store)]).toEqual([{ milk: 'newer' }, { milk: 'newer' }]);
  });

  test('something kept that makes no sense is as if it is not there', async () => {
    const { device } = await house();
    const phone = device('phone', { up: false });
    for (const [key, value] of [[`seen:${HUB}:${LIST}`, { version: 2, entries: [] }], [`wait:${HUB}:${LIST}:milk`, 'x'], [`wait:${HUB}:${LIST}:eggs`, { version: 1, widget: 'list' }], [`wait:${HUB}:short`, null]] as const) await phone.disk.change(key, () => value);
    const { store } = await listened(phone.open());
    expect([shown(store), store.get().waiting, store.get().stand]).toEqual([{}, 0, 'reading']);
  });

  test('a hub that started again meanwhile gives everything once more, and nothing seems to have changed', async () => {
    const { device, restart, hub } = await house();
    const phone = device('phone');
    const { store, told } = await listened(phone.open());
    await Promise.all([store.change([set('milk')]), after(5000)]);
    phone.connect(false);
    await store.change([set('bread')]);
    await restart();
    phone.connect(true);
    await after();
    expect([shown(store), told().map(({ by }) => by), hub.stores.infos().length]).toEqual([{ milk: 1, bread: 1 }, ['here', 'here'], 1]);
  });
});

describe('contents that are gone from the hub', () => {
  /** A hub that was put back: it knows the list, and its file is not there. */
  async function putBack(ofPhone: Parameters<Awaited<ReturnType<typeof house>>['device']>[1] = {}) {
    const own = await house();
    const [phone, tablet] = [own.device('phone', ofPhone), own.device('tablet')];
    const pages = [phone.open(), tablet.open()] as const;
    const mine = await listened(pages[0]);
    await Promise.all([mine.store.change([set('milk'), set('bread')]), after(5000)]);
    const theirs = await listened(pages[1]);
    for (const device of [phone, tablet]) device.connect(false);
    await own.hub.stores.close();
    own.hub.files.clear();
    await own.restart();
    return { ...own, phone, tablet, mine, theirs };
  }

  test('what was seen last stays, is shown, and nothing writes over it', async () => {
    const { phone, mine, values } = await putBack();
    phone.connect(true);
    await after();
    expect([values(), mine.store.get().stand, shown(mine.store)]).toEqual([{ error: 'missing' }, 'missing', { milk: 1, bread: 1 }]);
    expect(await mine.store.change([set('eggs')])).toEqual(['gone']);
    const again = await listened(phone.open());
    expect([again.store.get().stand, shown(again.store)]).toEqual(['missing', { milk: 1, bread: 1 }]);
    expect(await phone.disk.get(`seen:${HUB}:${LIST}`)).toMatchObject({ entries: [['milk', { value: 1 }], ['bread', { value: 1 }]] });
  });

  test('a device puts back what it has, and a second one only what is not there yet', async () => {
    const { phone, tablet, mine, theirs, values } = await putBack();
    await mine.store.change([set('eggs')]);
    await theirs.store.change([set('milk', 'of the tablet'), set('butter'), remove('bread')]);
    phone.connect(true);
    tablet.connect(true);
    await after();
    expect(await Promise.all([mine.store.revive(), after()])).toEqual(['ok', expect.anything()]);
    // what waited on the other device arrives now too, as far as nobody was before it
    expect(values()).toEqual({ milk: 1, bread: 1, eggs: 1, butter: 1 });
    expect(phone.asked.filter(({ write }) => write).at(-1)).toMatchObject({ ask: { anew: true }, write: [set('milk', 1, 0), set('bread', 1, 0), set('eggs', 1, 0)] });
    theirs.changes.length = 0;
    tablet.asked.length = 0;
    // it was too late for the button: the list stands there again
    expect(await Promise.all([theirs.store.revive(), after()])).toEqual(['ok', expect.anything()]);
    expect(mine.store.get()).toMatchObject({ stand: 'ready', waiting: 0 });
    expect(shown(theirs.store)).toEqual(shown(mine.store));
    expect(tablet.asked).toEqual([]);
  });

  test('two that do it at the same time', async () => {
    const { phone, tablet, mine, theirs, values } = await putBack();
    await theirs.store.change([set('milk', 'of the tablet'), set('butter'), remove('bread')]);
    phone.connect(true);
    tablet.connect(true);
    await after();
    tablet.net.ms = 20;
    expect(await Promise.all([mine.store.revive(), theirs.store.revive(), after()])).toEqual(['ok', 'ok', expect.anything()]);
    expect([values(), shown(mine.store), shown(theirs.store)]).toEqual(Array(3).fill({ milk: 1, bread: 1, butter: 1 }));
    expect(theirs.told().filter(({ reason }) => reason)).toEqual([]);
  });

  test('in parts, over a connection that falls away halfway', async () => {
    const { phone, mine, values } = await putBack();
    phone.net.most = 40;
    phone.connect(true);
    await after();
    const write = phone.way.write;
    let parts = 0;
    phone.way.write = (ask, ops) => { parts += 1; phone.net.lose = parts === 2 ? 'after' : null; return write(ask, ops); };
    const done = mine.store.revive();
    await after();
    expect(await done).toBe('waiting');
    phone.net.lose = null;
    await after(3000);
    expect([values(), mine.store.get().waiting, mine.store.get().stand]).toEqual([{ milk: 1, bread: 1 }, 0, 'ready']);
  });

  test('a device that may not is told so after one request, and what it still has stands there as before', async () => {
    const { phone, tablet, mine, theirs, hub } = await putBack({ away: true, most: 40 });
    await mine.store.change([set('eggs')]);
    // while it was away that was switched off, and a store without its contents does not say so
    hub.stores.manage({ away: LIST, widget: 'list', on: false });
    phone.connect(true);
    await after();
    expect(mine.store.get()).toMatchObject({ stand: 'missing', may: true });
    phone.asked.length = 0;
    expect(await Promise.all([mine.store.revive(), after()])).toEqual(['not-allowed', expect.anything()]);
    await after(MINUTE);
    expect(phone.kinds()).toEqual(['write']);
    const left = { milk: 1, bread: 1, eggs: 1 };
    expect([mine.store.get().stand, mine.store.get().may, shown(mine.store), waiting(mine.store)]).toEqual(['missing', false, left, ['eggs']]);
    // and it asks no second time
    expect([await mine.store.revive(), phone.kinds()]).toEqual(['not-allowed', ['write']]);
    const again = await listened(phone.open());
    expect([shown(again.store), waiting(again.store)]).toEqual([left, ['eggs']]);
    // somebody at home may
    tablet.connect(true);
    await after();
    expect(await Promise.all([theirs.store.revive(), after()])).toEqual(['ok', expect.anything()]);
    phone.tell(LIST);
    await after();
    expect([mine.store.get().stand, shown(mine.store), mine.store.get().waiting]).toEqual(['ready', { milk: 1, bread: 1 }, 0]);
  });

  test('what was taken away here and had yet to be sent stays away after such a no, also when the page is opened again', async () => {
    const { phone, mine, hub } = await putBack({ away: true });
    await mine.store.change([remove('bread')]);
    hub.stores.manage({ away: LIST, widget: 'list', on: false });
    phone.connect(true);
    await after();
    expect(await Promise.all([mine.store.revive(), after()])).toEqual(['not-allowed', expect.anything()]);
    expect([shown(mine.store), mine.store.get().waiting]).toEqual([{ milk: 1 }, 1]);
    const again = await listened(phone.open());
    expect([shown(again.store), again.store.get().waiting]).toEqual([{ milk: 1 }, 1]);
  });

  test('what was taken away here and had yet to be sent stays away too when the page is closed before the hub answers', async () => {
    const { phone, mine, values } = await putBack();
    await mine.store.change([remove('bread')]);
    phone.connect(true);
    await after();
    phone.net.lose = 'before';
    expect(await Promise.all([mine.store.revive(), after()])).toEqual(['waiting', expect.anything()]);
    phone.net.lose = null;
    const again = await listened(phone.open());
    expect([again.store.get().stand, shown(again.store)]).toEqual(['missing', { milk: 1 }]);
    expect(await Promise.all([again.store.revive(), after()])).toEqual(['ok', expect.anything()]);
    expect([values(), again.told().filter(({ reason }) => reason), await phone.disk.all('wait:')]).toEqual([{ milk: 1 }, [], []]);
  });

  test('what is taken away while it cannot begin yet stays away, also when the page is opened again', async () => {
    const { phone, mine, hub, values } = await putBack();
    phone.connect(true);
    await after();
    // the dashboard it is on is still on its way to the hub
    const placed = hub.placed.splice(0, 1);
    expect(await Promise.all([mine.store.revive(), after()])).toEqual(['waiting', expect.anything()]);
    expect(await mine.store.change([remove('bread')])).toEqual(['waiting']);
    await after();
    expect([shown(mine.store), shown((await listened(phone.open())).store)]).toEqual([{ milk: 1 }, { milk: 1 }]);
    hub.placed.push(...placed);
    await after(MINUTE);
    expect([values(), shown(mine.store), mine.store.get().waiting]).toEqual([{ milk: 1 }, { milk: 1 }, 0]);
  });

  test('one that begins without anything is empty too when the page is opened again without a connection', async () => {
    const { phone, mine, values } = await putBack();
    await mine.store.change([remove('milk'), remove('bread')]);
    phone.connect(true);
    await after();
    expect(await Promise.all([mine.store.revive(), after()])).toEqual(['ok', expect.anything()]);
    expect([values(), shown(mine.store)]).toEqual([{}, {}]);
    phone.connect(false);
    expect(shown((await listened(phone.open())).store)).toEqual({});
  });

  test.each([
    ['taken away', 'gone', {}], ['not to be read any more', 'unreadable', { milk: 1, bread: 1 }],
  ] as const)('one that was %s meanwhile is asked for once', async (_, error, left) => {
    const { phone, mine } = await putBack();
    phone.connect(true);
    await after();
    phone.way.write = async (ask, ops) => { phone.asked.push({ ask, write: [...ops], at: Date.now() }); await after5(); return { id: LIST, error }; };
    phone.asked.length = 0;
    expect(await Promise.all([mine.store.revive(), after(MINUTE)])).toEqual(['gone', expect.anything()]);
    expect([phone.kinds(), mine.store.get().stand, shown(mine.store), mine.store.get().waiting]).toEqual([['write'], error, left, 0]);
  });

  test('to ask it twice while the hub does not answer yet is to ask it once', async () => {
    const { phone, mine, hub } = await putBack({ away: true });
    await mine.store.change([set('eggs')]);
    hub.stores.manage({ away: LIST, widget: 'list', on: false });
    phone.connect(true);
    await after();
    phone.net.no = 'busy';
    phone.asked.length = 0;
    expect(await Promise.all([mine.store.revive(), after()])).toEqual(['waiting', expect.anything()]);
    expect(await Promise.all([mine.store.revive(), after()])).toEqual(['waiting', expect.anything()]);
    expect(phone.writes()).toEqual([[set('milk', 1, 0), set('bread', 1, 0), set('eggs', 1, 0)]]);
    phone.net.no = null;
    await after(MINUTE);
    expect(phone.writes()).toHaveLength(2);
    expect([mine.store.get().stand, shown(mine.store), waiting(mine.store)]).toEqual(['missing', { milk: 1, bread: 1, eggs: 1 }, ['eggs']]);
  });

  test('a no from the way there is the same: nothing of it goes', async () => {
    const { phone, mine } = await putBack();
    await mine.store.change([set('eggs')]);
    phone.connect(true);
    await after();
    phone.net.no = 'not-allowed';
    mine.changes.length = 0;
    phone.asked.length = 0;
    expect(await Promise.all([mine.store.revive(), after(7)])).toEqual(['not-allowed', expect.anything()]);
    phone.net.no = null;
    await after(MINUTE);
    expect([phone.writes().length, mine.store.get().stand, mine.store.get().may, shown(mine.store), waiting(mine.store), mine.told()]).toEqual([1, 'missing', false, { milk: 1, bread: 1, eggs: 1 }, ['eggs'], []]);
  });

  test('one that is on no dashboard is not asked for over and over either, and can still be begun later', async () => {
    const { phone, hub, device, values } = await putBack();
    phone.connect(true);
    await after();
    const client = phone.open();
    // nothing shows it on this page
    const store = client.open('list', LIST);
    await after();
    const placed = hub.placed.splice(0, 1);
    phone.asked.length = 0;
    expect(await Promise.all([store.revive(), after(10 * MINUTE)])).toEqual(['waiting', expect.anything()]);
    expect(phone.kinds().length).toBeLessThan(12);
    expect([store.get().stand, shown(store), store.get().waiting]).toEqual(['none', { milk: 1, bread: 1 }, 0]);
    hub.placed.push(...placed);
    store.listen(() => {});
    await after();
    expect([store.get().stand, shown(store)]).toEqual(['missing', { milk: 1, bread: 1 }]);
    expect(await Promise.all([store.revive(), after()])).toEqual(['ok', expect.anything()]);
    expect([values(), shown((await listened(device('another').open())).store)]).toEqual([{ milk: 1, bread: 1 }, { milk: 1, bread: 1 }]);
  });

  /** Other lists take up what the house may keep, but for so many bytes; what is returned gives that room back. */
  function fillHouse({ hub }: Awaited<ReturnType<typeof house>>, left: number): () => void {
    const [who, asks] = [{ device: 'the hub', away: false }, Array.from({ length: 17 }, (_, n): StoreAsk => ({ id: idOf(100 + n), widget: 'list' }))];
    hub.placed.push(...asks.map(({ id }) => ({ id, widget: 'list', title: '', boards: 1 })));
    let room = STORE_LIMITS.bytes - hub.stores.infos().reduce((sum, { bytes }) => sum + bytes, 0) - left;
    for (const ask of asks) {
      for (let n = 0; n < 8 && room > 0; n += 1) {
        // the key with its quotes, and the quotes of the value
        const size = Math.min(8000, room - 6);
        hub.stores.write(ask, [set(`k${n}`, 'x'.repeat(size))], who);
        room -= size + 6;
      }
    }
    return () => { hub.stores.write(asks[0]!, [remove('k0'), remove('k1')], who); };
  }

  test('a house that is full takes what still fits, and the rest is never lost: it waits here until there is room', async () => {
    const all = await putBack({ away: true, most: 60 });
    const { phone, mine, values, hub } = all;
    await mine.store.change([set('eggs', 'x'.repeat(30)), set('tea')]);
    const free = fillHouse(all, 14);
    phone.connect(true);
    await after();
    mine.changes.length = 0;
    phone.asked.length = 0;
    // milk takes 7 bytes and bread 8
    expect(await Promise.all([mine.store.revive(), after()])).toEqual(['house-full', expect.anything()]);
    const left = { milk: 1, bread: 1, eggs: 'x'.repeat(30), tea: 1 };
    expect([values(), shown(mine.store)]).toEqual([{ milk: 1, tea: 1 }, left]);
    expect(mine.store.get()).toMatchObject({ stand: 'ready', waiting: 2, disk: true });
    expect([waiting(mine.store).sort(), mine.told().filter(({ reason }) => reason)]).toEqual([['bread', 'eggs'], []]);
    // it keeps asking, and not all the time
    await after(20 * MINUTE);
    expect(phone.writes().length).toBeGreaterThan(6);
    expect(phone.writes().length).toBeLessThan(16);
    // what fits arrives at once, whatever waits
    phone.asked.length = 0;
    expect(await Promise.all([mine.store.change([remove('milk')]), after()])).toEqual([['ok'], expect.anything()]);
    expect([phone.writes(), values()]).toEqual([[[remove('milk')]], { tea: 1 }]);
    // it is still the only copy when it is changed, also while it is on its way once more, and when the page is opened again
    phone.net.ms = 1000;
    while (!JSON.stringify(phone.writes().at(-1)).includes('bread')) await after(500);
    void mine.store.change([set('bread', 'half')]);
    await after(5000);
    phone.net.ms = 5;
    expect([shown(mine.store).bread, waiting(mine.store).sort(), mine.told().filter(({ reason }) => reason)]).toEqual(['half', ['bread', 'eggs'], []]);
    const again = await listened(phone.open());
    expect([shown(again.store), again.store.get().waiting, again.store.get().disk]).toEqual([{ bread: 'half', eggs: 'x'.repeat(30), tea: 1 }, 2, true]);
    free();
    await after(6 * MINUTE);
    const contents = { bread: 'half', eggs: 'x'.repeat(30), tea: 1 };
    expect([values(), shown(again.store), again.store.get().waiting, again.store.get().disk]).toEqual([contents, contents, 0, false]);
    expect([await phone.disk.all('wait:'), hub.stores.infos().find(({ id }) => id === LIST)?.boards]).toEqual([[], 1]);
  });

  test('with nothing left here it begins empty', async () => {
    const { hub, device, restart, values } = await house();
    const tablet = device('tablet');
    const { store } = await listened(tablet.open());
    await Promise.all([store.change([set('milk')]), after(5000)]);
    await hub.stores.close();
    hub.files.clear();
    await restart();
    const phone = device('phone');
    const mine = await listened(phone.open());
    expect([mine.store.get().stand, shown(mine.store)]).toEqual(['missing', {}]);
    phone.net.no = 'busy';
    expect(await Promise.all([mine.store.revive(), after(500)])).toEqual(['waiting', expect.anything()]);
    phone.net.no = null;
    phone.net.lose = 'after';
    await after(700);
    phone.net.lose = null;
    phone.asked.length = 0;
    await after(5000);
    // that it began was not heard, and is seen
    expect([values(), mine.store.get().stand, phone.writes()]).toEqual([{}, 'ready', []]);
  });
});

describe('contents that are gone from the hub, when another device begins first', () => {
  /** A phone that was behind when the hub lost everything, a tablet that was not, and a new screen without anything. */
  async function behind({ third, ...how }: { away?: boolean; third?: true } = {}) {
    const own = await house();
    const [phone, tablet, wall] = [own.device('phone'), own.device('tablet', how), own.device('wall')];
    const mine = await listened(phone.open());
    const page = tablet.open();
    const theirs = await listened(page);
    // one that also has all of it
    if (third) await listened(wall.open());
    await Promise.all([mine.store.change([set('milk'), set('bread')]), after()]);
    phone.connect(false);
    await Promise.all([theirs.store.change([set('eggs'), set('butter'), set('milk', 'ticked')]), after(5000)]);
    tablet.connect(false);
    if (third) wall.connect(false);
    await own.hub.stores.close();
    own.hub.files.clear();
    await own.restart();
    return { ...own, phone, tablet, wall, mine, theirs, page };
  }
  const full = { milk: 1, bread: 1, eggs: 1, butter: 1 };

  test('what only this device still has goes there too, and what is there by then stays', async () => {
    const { phone, tablet, mine, theirs, values } = await behind();
    // changed here before the hub was there again: one that the other device has, and one that it does not have
    await theirs.store.change([set('eggs', 'ticked'), set('tea')]);
    phone.connect(true);
    tablet.connect(true);
    await after();
    expect([theirs.store.get().stand, mine.store.get().stand]).toEqual(['missing', 'missing']);
    theirs.changes.length = 0;
    expect(await Promise.all([mine.store.revive(), after()])).toEqual(['ok', expect.anything()]);
    const all = { ...full, eggs: 'ticked', tea: 1 };
    expect([values(), shown(theirs.store), shown(mine.store)]).toEqual([all, all, all]);
    expect([theirs.told().filter(({ reason }) => reason), theirs.store.get().waiting, await tablet.disk.all('wait:')]).toEqual([[], 0, []]);
    // of what it took off the list nothing comes back, and it is sent only once
    tablet.asked.length = 0;
    await Promise.all([mine.store.change([remove('butter')]), after(MINUTE)]);
    expect([Object.keys(values()).includes('butter'), tablet.writes()]).toEqual([false, []]);
  });

  test('one that has nothing and begins it empty takes nothing away from who still has something', async () => {
    const { tablet, wall, theirs, values } = await behind();
    const empty = await listened(wall.open());
    tablet.connect(true);
    await after();
    expect([empty.store.get().stand, shown(empty.store), theirs.store.get().stand]).toEqual(['missing', {}, 'missing']);
    expect(await Promise.all([empty.store.revive(), after()])).toEqual(['ok', expect.anything()]);
    const all = { ...full, milk: 'ticked' };
    expect([values(), shown(theirs.store), shown(empty.store)]).toEqual([all, all, all]);
  });

  test('also when its page was closed meanwhile, or closes before it could send them', async () => {
    const { phone, tablet, mine, page, values } = await behind();
    tablet.connect(true);
    await after();
    page.stop();
    phone.connect(true);
    await after();
    expect(await Promise.all([mine.store.revive(), after()])).toEqual(['ok', expect.anything()]);
    expect(values()).toEqual({ milk: 1, bread: 1 });
    // it reads what is there now, and what it sends gets lost
    const write = tablet.way.write;
    tablet.way.write = async () => { throw new StoreNo('lost'); };
    const second = tablet.open();
    const again = await listened(second);
    expect(shown(again.store)).toEqual(full);
    second.stop();
    tablet.way.write = write;
    const last = await listened(tablet.open());
    await after(MINUTE);
    expect([values(), shown(last.store), await tablet.disk.all('wait:')]).toEqual([full, full, []]);
  });

  /** The tablet saw that everything was gone and was closed; then the phone began again with the less that it had. */
  async function begunAgain(how?: { away?: boolean }) {
    const all = await behind(how);
    const { phone, tablet, mine, page, values } = all;
    tablet.connect(true);
    await after();
    page.stop();
    tablet.connect(false);
    phone.connect(true);
    await after();
    await Promise.all([mine.store.revive(), after()]);
    expect(values()).toEqual({ milk: 1, bread: 1 });
    return all;
  }
  /** Milk is not on the hub as this device saw it, bread is, and eggs and butter are not there. */
  const touched = [set('eggs', 'here'), set('bread', 'here'), remove('butter'), set('milk', 'here')];

  test.each([['at home', 150, false], ['away', 800, true]] as const)('%s, what is changed on a page that has not heard that yet goes, unless somebody else made something else of it', async (_, ms, away) => {
    const { tablet, values } = await begunAgain({ away });
    Object.assign(tablet.net, { up: true, ms });
    const { store, told } = await listened(tablet.open());
    expect(shown(store)).toEqual({ ...full, milk: 'ticked' });
    const done = store.change(touched);
    await after(5000);
    const all = { milk: 1, bread: 'here', eggs: 'here' };
    expect([await done, values(), shown(store)]).toEqual([['ok', 'ok', 'ok', 'conflict'], all, all]);
    expect(told().filter(({ reason }) => reason)).toEqual([{ keys: ['milk'], by: 'elsewhere', reason: 'conflict' }]);
    expect([store.get().waiting, await tablet.disk.all('wait:')]).toEqual([0, []]);
  });

  test.each([['together', 256 * 1024], ['in parts', 40]] as const)('so does what waited here from before it was heard, also when the page is opened again: %s', async (_, most) => {
    const { tablet, values } = await begunAgain();
    tablet.net.most = most;
    const first = tablet.open();
    const early = await listened(first);
    await early.store.change(touched);
    await after();
    first.stop();
    const { store, told } = await listened(tablet.open());
    expect(shown(store)).toEqual({ milk: 'here', bread: 'here', eggs: 'here' });
    tablet.connect(true);
    await after(MINUTE);
    const all = { milk: 1, bread: 'here', eggs: 'here' };
    expect([values(), shown(store)]).toEqual([all, all]);
    expect(told().filter(({ reason }) => reason)).toEqual([{ keys: ['milk'], by: 'elsewhere', reason: 'conflict' }]);
    expect([store.get().waiting, await tablet.disk.all('wait:')]).toEqual([0, []]);
  });

  test('a line that nobody had put back yet goes as it was changed here, also when a third device is just before it with the same line as it was', async () => {
    const { phone, tablet, wall, mine, theirs, values } = await behind({ third: true });
    await theirs.store.change([set('eggs', 'here')]);
    for (const each of [phone, wall, tablet]) each.connect(true);
    await after();
    expect(theirs.store.get().stand).toBe('missing');
    const write = tablet.way.write;
    tablet.way.write = async (ask, ops) => { await new Promise((done) => { setTimeout(done, 20); }); return write(ask, ops); };
    expect(await Promise.all([mine.store.revive(), after(MINUTE)])).toEqual(['ok', expect.anything()]);
    expect([values(), shown(theirs.store)]).toEqual(Array(2).fill({ ...full, eggs: 'here' }));
    expect(theirs.told().filter(({ reason }) => reason)).toEqual([]);
  });

  test('a disk that never answers holds nothing of that back', async () => {
    const own = await house();
    const [phone, tablet] = [own.device('phone'), own.device('tablet')];
    const theirs = await listened(tablet.open({ disk: { ...tablet.disk, get: () => new Promise(() => {}) } }));
    await Promise.all([theirs.store.change([set('milk'), set('bread')]), after(5000)]);
    tablet.connect(false);
    await own.hub.stores.close();
    own.hub.files.clear();
    await own.restart();
    tablet.connect(true);
    const mine = await listened(phone.open());
    expect([theirs.store.get().stand, mine.store.get().stand]).toEqual(['missing', 'missing']);
    expect(await Promise.all([mine.store.revive(), after()])).toEqual(['ok', expect.anything()]);
    expect([own.values(), shown(theirs.store)]).toEqual([{ milk: 1, bread: 1 }, { milk: 1, bread: 1 }]);
  });

  describe('and the disk of this device is slower than the hub', () => {
    const keys = Object.keys(full).sort();
    const kept = async (disk: PageDisk): Promise<unknown> => {
      const seen = await disk.get(`seen:${HUB}:${LIST}`) as { entries: [string, unknown][]; lost?: true };
      return [seen.entries.map(([key]) => key).sort(), seen.lost];
    };
    /** The tablet was closed before it was gone. */
    async function closed() {
      const own = await behind();
      const { tablet, page, phone } = own;
      page.stop();
      tablet.net.up = true;
      phone.connect(true);
      await after();
      return own;
    }

    test.each([50, 300])('a page that is opened for the first time since adds what it has: %i ms', async (ms) => {
      const { tablet, mine, values } = await closed();
      const { store } = await listened(tablet.open({ disk: slowly(tablet.disk, ms) }));
      await after(500);
      expect([store.get().stand, Object.keys(shown(store)).sort()]).toEqual(['missing', keys]);
      expect(await kept(tablet.disk)).toEqual([keys, true]);
      expect(await Promise.all([mine.store.revive(), after(1000)])).toEqual(['ok', expect.anything()]);
      expect([values(), shown(store), await kept(tablet.disk)]).toEqual([full, full, [keys, undefined]]);
    });

    test('also when it was closed again before the other device began', async () => {
      const { tablet, mine, values } = await closed();
      const first = tablet.open({ disk: slowly(tablet.disk) });
      await listened(first);
      await after(500);
      first.stop();
      expect(await Promise.all([mine.store.revive(), after()])).toEqual(['ok', expect.anything()]);
      expect(values()).toEqual({ milk: 1, bread: 1 });
      const { store } = await listened(tablet.open());
      await after(1000);
      expect([values(), shown(store)]).toEqual([full, full]);
    });

    test('also when the hub says what it has by now before the disk says that it was gone', async () => {
      const { tablet, values } = await begunAgain();
      tablet.net.up = true;
      const { store } = await listened(tablet.open({ disk: slowly(tablet.disk, 300) }));
      expect(shown(store)).toEqual({ milk: 1, bread: 1 });
      await after(1000);
      expect([values(), shown(store), await kept(tablet.disk)]).toEqual([full, full, [keys, undefined]]);
      // and only once
      const theirs = tablet.open({ disk: slowly(tablet.disk, 300) });
      await Promise.all([store.change([remove('eggs')]), after()]);
      await listened(theirs);
      await after(MINUTE);
      expect(Object.keys(values()).sort()).toEqual(['bread', 'butter', 'milk']);
    });

    test('also when the other device begins between the two', async () => {
      const { tablet, mine, values } = await closed();
      const { store } = await listened(tablet.open({ disk: slowly(tablet.disk, 300) }));
      expect([store.get().stand, shown(store)]).toEqual(['missing', {}]);
      expect(await Promise.all([mine.store.revive(), after()])).toEqual(['ok', expect.anything()]);
      expect(shown(store)).toEqual({ milk: 1, bread: 1 });
      await after(1000);
      expect([values(), shown(store), await kept(tablet.disk)]).toEqual([full, full, [keys, undefined]]);
    });

    test.each(['here', 'elsewhere'])('what is taken away %s before the disk says what this device had stays away', async (where) => {
      const { tablet, mine, values } = await begunAgain();
      tablet.net.up = true;
      const { store } = await listened(tablet.open({ disk: slowly(tablet.disk, 300) }));
      expect(shown(store)).toEqual({ milk: 1, bread: 1 });
      await Promise.all([(where === 'here' ? store : mine.store).change([remove('bread')]), after()]);
      expect(shown(store)).toEqual({ milk: 1 });
      await after(1000);
      const all = { milk: 1, eggs: 1, butter: 1 };
      expect([values(), shown(store)]).toEqual([all, all]);
    });

    test('and when it begins again itself before it knows what it has, that goes along', async () => {
      const { tablet, values } = await closed();
      const { store } = await listened(tablet.open({ disk: slowly(tablet.disk, 300) }));
      expect([store.get().stand, shown(store)]).toEqual(['missing', {}]);
      expect(await Promise.all([store.revive(), after(1000)])).toEqual(['ok', expect.anything()]);
      const all = { ...full, milk: 'ticked' };
      expect([values(), shown(store)]).toEqual([all, all]);
    });
  });

  test('one that may only read it takes what is there, without a word', async () => {
    const { hub, device, restart, values } = await house();
    const [phone, tablet] = [device('phone', { away: true }), device('tablet')];
    const [mine, theirs] = [await listened(phone.open()), await listened(tablet.open())];
    await Promise.all([theirs.store.change([set('milk'), set('bread')]), after(5000)]);
    phone.tell(LIST);
    await after();
    hub.stores.manage({ away: LIST, widget: 'list', on: false });
    for (const each of [phone, tablet]) each.connect(false);
    await hub.stores.close();
    hub.files.clear();
    await restart();
    phone.connect(true);
    await after();
    expect([mine.store.get().stand, shown(mine.store)]).toEqual(['missing', { milk: 1, bread: 1 }]);
    hub.stores.write({ id: LIST, widget: 'list', anew: true }, [set('eggs')], { device: 'the hub', away: false });
    phone.tell(LIST);
    await after();
    expect([values(), shown(mine.store), mine.told().filter(({ reason }) => reason), phone.writes()]).toEqual([{ eggs: 1 }, { eggs: 1 }, [], []]);
  });
});

describe('while somebody looks', () => {
  test('a page away asks every five seconds, all lists together, only when it is seen and has a connection', async () => {
    const { device } = await house();
    const phone = device('phone', { away: true, lookMs: 5000 });
    const client = phone.open();
    const [one, other] = [await listened(client), await listened(client, SHOP)];
    phone.asked.length = 0;
    await after(20_000);
    expect(phone.asked).toEqual([]);
    const stops = [one.store.look(), other.store.look(), one.store.look()];
    await after(15_200);
    expect(phone.reads().map((asks) => asks.map(({ id }) => id))).toEqual(Array(3).fill([LIST, SHOP]));
    stops[1]!();
    stops[2]!();
    stops[2]!();
    phone.asked.length = 0;
    await after(5000);
    expect(phone.reads().map((asks) => asks.map(({ id }) => id))).toEqual([[LIST]]);
    phone.show(false);
    phone.asked.length = 0;
    await after(MINUTE);
    expect(phone.asked).toEqual([]);
    phone.show(true);
    await after();
    expect(phone.asked).toHaveLength(1);
    phone.connect(false);
    await after(MINUTE);
    expect(phone.asked).toHaveLength(1);
    phone.connect(true);
    await after(5200);
    expect(phone.asked).toHaveLength(3);
    stops[0]!();
    phone.asked.length = 0;
    await after(MINUTE);
    expect(phone.asked).toEqual([]);
  });

  test('what comes from elsewhere is there within five seconds, and nothing is told when nothing changed', async () => {
    const { device } = await house();
    const [phone, tablet] = [device('phone', { away: true, lookMs: 5000 }), device('tablet')];
    const mine = await listened(phone.open());
    mine.store.look();
    await after(5200);
    mine.changes.length = 0;
    await after(30_000);
    expect(mine.changes).toEqual([]);
    const theirs = await listened(tablet.open());
    await Promise.all([theirs.store.change([set('milk')]), after(5000)]);
    expect([shown(mine.store), mine.told()]).toEqual([{ milk: 1 }, [{ keys: ['milk'], by: 'elsewhere' }]]);
    // the time it was read is shown in minutes
    mine.changes.length = 0;
    await after(3 * MINUTE);
    expect(mine.changes).toEqual([null, null, null]);
  });

  test('where news comes by itself nothing is asked', async () => {
    const { device } = await house();
    const phone = device('phone');
    const { store } = await listened(phone.open());
    phone.asked.length = 0;
    store.look();
    await after(10 * MINUTE);
    expect(phone.asked).toEqual([]);
  });
});

describe('unpaired', () => {
  test.each([[true], [false]])('everything of the hub goes, also out of memory, and nothing of it comes back; the lists of the browser itself stay (a change on its way: %s)', async (changing) => {
    const { device } = await house();
    const phone = device('phone');
    const client = phone.open();
    for (const key of [`kept:${HUB}:${LIST}`, `asked:${HUB}`, `seen:other:${LIST}`]) await phone.disk.change(key, () => key);
    const { store, changes } = await listened(client);
    await Promise.all([store.change([set('milk')]), after()]);
    phone.connect(false);
    await store.change([set('bread')]);
    phone.net.up = true;
    phone.tell(LIST);
    // the answer to one of these is still on its way
    await after(1);
    const change = changing ? store.change([set('eggs')]) : ['waiting'];
    changes.length = 0;
    await client.forget();
    expect([shown(store), store.get().waiting, changes.length]).toEqual([{}, 0, 1]);
    expect(await change).toEqual(['waiting']);
    phone.asked.length = 0;
    phone.connect(true);
    phone.tell(null);
    expect(await store.change([set('late')])).toEqual(['not-allowed']);
    client.open('list', SHOP).listen(() => {});
    client.infos.refresh();
    await after(10 * MINUTE);
    expect([shown(store), phone.asked, phone.listening()]).toEqual([{}, [], 0]);
    expect((await phone.disk.all('')).map(([key]) => key)).toEqual([`kept:${HUB}:${LIST}`, `seen:other:${LIST}`]);
  });

  test('a page that starts takes away what is of a hub it is not paired with', async () => {
    const disk = memoryDisk();
    const keys = ['kept:h1:a', 'kept:h10:a', 'seen:h1:a', 'seen:h10:a', 'wait:h1:a:milk', 'wait:h10:a:milk', 'asked:h1', 'asked:h10'];
    const fill = async (): Promise<void> => { for (const key of keys) await disk.change(key, () => 1); };
    const left = async (): Promise<string[]> => (await disk.all('')).map(([key]) => key);
    await fill();
    await forgetStores(disk, 'h10');
    expect(await left()).toEqual(['asked:h10', 'kept:h10:a', 'kept:h1:a', 'seen:h10:a', 'wait:h10:a:milk']);
    await fill();
    await forgetStores(disk, 'h1');
    expect(await left()).toEqual(['asked:h1', 'kept:h10:a', 'kept:h1:a', 'seen:h1:a', 'wait:h1:a:milk']);
    await fill();
    await forgetStores(disk, null);
    expect(await left()).toEqual(['kept:h10:a', 'kept:h1:a']);
  });

  test('a page that stops asks nothing more, and what waited is there for the next', async () => {
    const { device, values } = await house();
    const phone = device('phone');
    const client = phone.open();
    const { store } = await listened(client);
    store.look();
    phone.net.lose = 'after';
    void store.change([set('milk')]);
    client.stop();
    phone.net.lose = null;
    await after(10 * MINUTE);
    expect([phone.writes().length, phone.listening()]).toEqual([1, 0]);
    await listened(phone.open());
    expect([values(), await phone.disk.all('wait:')]).toEqual([{ milk: 1 }, []]);
  });
});

describe('the rest', () => {
  test('whether it is offered: not known yet, not on an app of before, and yes', async () => {
    const { device } = await house();
    const phone = device('phone', { can: null });
    const client = phone.open();
    const { store } = await listened(client);
    expect([client.offered(), store.get().stand, phone.asked]).toEqual(['wait', 'reading', []]);
    phone.net.can = false;
    phone.tell(null);
    await after();
    expect([client.offered(), store.get().stand, phone.asked]).toEqual(['no', 'update', []]);
    // what is changed waits until the app on the hub can do it
    expect(await store.change([set('milk')])).toEqual(['waiting']);
    await after(MINUTE);
    expect(phone.asked).toEqual([]);
    phone.net.can = true;
    phone.tell(null);
    await after();
    expect([client.offered(), store.get().stand, waiting(store)]).toEqual(['yes', 'ready', []]);
  });

  test('that it can is noticed also when nobody says so', async () => {
    const { device } = await house();
    const phone = device('phone', { can: null });
    const { store } = await listened(phone.open());
    const client = phone.open();
    client.infos.listen(() => {});
    client.infos.refresh();
    phone.net.can = true;
    await after(2000);
    expect([store.get().stand, client.infos.get()]).toEqual(['ready', []]);

    const old = device('old', { can: null });
    const theirs = await listened(old.open());
    old.net.can = false;
    await after(2000);
    expect([theirs.store.get().stand, theirs.changes]).toEqual(['update', [null]]);
  });

  test('the browser is asked once to keep it, at the first change', async () => {
    const { device } = await house();
    const persist = vi.fn(async () => true);
    const phone = device('phone', { disk: { ...memoryDisk(), persist } });
    const { store } = await listened(phone.open());
    expect(persist).not.toHaveBeenCalled();
    await Promise.all([store.change([set('milk')]), after()]);
    await Promise.all([store.change([set('bread')]), after()]);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  test('a browser that keeps nothing is no reason not to work', async () => {
    const { device, values } = await house();
    const no = async (): Promise<never> => { throw new Error('no'); };
    const phone = device('phone', { disk: { lasting: () => false, get: no, change: no, changeAll: no, all: no, remove: no, persist: no } });
    const client = phone.open();
    const { store } = await listened(client);
    await Promise.all([store.change([set('milk')]), after()]);
    expect([values(), shown(store)]).toEqual([{ milk: 1 }, { milk: 1 }]);
    await client.forget();
    expect(shown(store)).toEqual({});
  });

  test('the clock of the hub: how far it is from the one here', async () => {
    const { device } = await house();
    const phone = device('phone');
    const { read, write } = phone.way;
    phone.way.read = async (asks) => (await read(asks)).map((answer) => ('error' in answer ? answer : { ...answer, now: answer.now + 3_600_000 }));
    phone.way.write = async (ask, ops) => { const answer = await write(ask, ops); return 'error' in answer ? answer : { ...answer, now: answer.now + 3_600_000 }; };
    const { store } = await listened(phone.open());
    expect(store.get().ahead).toBe(3_600_000);
    phone.connect(false);
    await store.change([set('milk')]);
    expect(store.get().entries.get('milk')!.made).toBe(Date.now() + 3_600_000);
  });

  test('the list of all stores: read when somebody wants it, and again with news', async () => {
    const { device, hub } = await house();
    const [phone, tablet] = [device('phone'), device('tablet')];
    const client = phone.open();
    const { store } = await listened(client);
    await Promise.all([store.change([set('milk')]), after()]);
    expect(client.infos.get()).toBeNull();
    const heard = vi.fn();
    const stop = client.infos.listen(heard);
    client.infos.refresh();
    await after();
    expect([client.infos.get(), heard.mock.calls.length]).toEqual([[expect.objectContaining({ id: LIST, name: 'Groceries', away: true })], 1]);
    expect(await Promise.all([tablet.open().manage({ remove: LIST }), after()])).toEqual(['ok', expect.anything()]);
    expect(client.infos.get()).toMatchObject([{ id: LIST, removed: expect.any(Number) }]);
    // news while it is being read
    const list = phone.way.list;
    phone.way.list = async () => { phone.way.list = list; const early = hub.stores.infos(); await after5(); return early; };
    phone.tell(null);
    hub.stores.manage({ restore: LIST });
    await after();
    expect(client.infos.get()).toMatchObject([{ id: LIST }]);
    expect(client.infos.get()![0]).not.toHaveProperty('removed');
    hub.stores.manage({ remove: LIST });
    await after(200);
    stop();
    heard.mockClear();
    hub.stores.manage({ restore: LIST });
    await after();
    expect(heard).not.toHaveBeenCalled();
  });

  test('the list of all stores is asked for again when no answer came, as long as somebody wants it', async () => {
    const { device } = await house();
    const phone = device('phone', { no: 'busy' });
    const { infos } = phone.open();
    const stop = infos.listen(() => {});
    infos.refresh();
    await after(12_000);
    expect([infos.get(), phone.asked.length]).toEqual([null, 3]);
    phone.net.no = null;
    await after(5000);
    expect([infos.get(), phone.asked.length]).toEqual([[], 4]);
    phone.net.no = 'busy';
    infos.refresh();
    await after();
    stop();
    await after(MINUTE);
    expect(phone.asked).toHaveLength(5);
  });

  test('what somebody does with a store: done, refused, or nobody there', async () => {
    const { device } = await house();
    const phone = device('phone');
    const client = phone.open();
    const { store } = await listened(client);
    await Promise.all([store.change([set('milk')]), after()]);
    expect(await Promise.all([client.manage({ remove: LIST }), after()])).toEqual(['ok', expect.anything()]);
    expect(store.get().stand).toBe('gone');
    for (const [no, result] of [['not-allowed', 'refused'], ['lost', 'unreachable'], ['busy', 'unreachable']] as const) {
      phone.net.no = no;
      expect(await Promise.all([client.manage({ restore: LIST }), after()])).toEqual([result, expect.anything()]);
    }
  });

  test('two widgets that name the same store: the one it is not of gets nothing', async () => {
    const { device, hub } = await house();
    hub.placed.push({ id: LIST, widget: 'own:other', title: '', boards: 1 });
    const phone = device('phone');
    const client = phone.open();
    const { store } = await listened(client);
    await Promise.all([store.change([set('milk')]), after()]);
    const other = client.open('own:other', LIST);
    other.listen(() => {});
    phone.tell(LIST);
    await after();
    expect([shown(other), shown(store)]).toEqual([{}, { milk: 1 }]);
    await after(2 * MINUTE);
    expect([shown(other), other.get().stand, shown(store)]).toEqual([{}, 'none', { milk: 1 }]);
    expect(client.open('list', LIST).id).toBe(LIST);
  });
});

describe('an own widget that becomes another version', () => {
  const OWN = 'own:notes';
  /** A house with a widget that has something in its store, open on a phone. */
  async function used(options: { away?: boolean } = {}) {
    const at = await house();
    at.hub.placed.push({ id: idOf(5), widget: OWN, title: '', boards: 1 });
    at.hub.stores.write({ id: idOf(5), widget: OWN }, [set('secret'), set('other')], { device: 'tablet', away: false });
    const phone = at.device('phone', options);
    const client = phone.open();
    const store = client.open(OWN, idOf(5));
    store.listen(() => {});
    await after();
    expect([store.get().stand, shown(store)]).toEqual(['ready', { secret: 1, other: 1 }]);
    return { ...at, phone, client, store };
  }

  test('the new one gets nothing of what was read before: only what the hub says from then on', async () => {
    const { client, store, phone } = await used();
    phone.net.up = false;
    client.renew(OWN);
    expect([store.get().stand, shown(store), store.get().readAt]).toEqual(['reading', {}, null]);
    phone.connect(false);
    await after(10_000);
    expect([store.get().stand, shown(store)]).toEqual(['offline', {}]);
    phone.connect(true);
    await after();
    expect([store.get().stand, shown(store)]).toEqual(['ready', { secret: 1, other: 1 }]);
  });

  test('when its storage was closed there is nothing for the new one, on no page and at no moment', async () => {
    const { client, store, hub } = await used();
    const seen: Record<string, unknown>[] = [];
    hub.stores.manage({ close: OWN });
    client.renew(OWN);
    store.listen(() => { seen.push(shown(store)); });
    await after(2 * MINUTE);
    expect([store.get().stand, shown(store), seen.filter((one) => Object.keys(one).length > 0)]).toEqual(['none', {}, []]);
  });

  test.each(['read', 'write'] as const)('an answer that was on its way already (%s) is not for the new one', async (kind) => {
    const { client, hub, phone } = await used();
    const other = idOf(6);
    hub.placed.push({ id: other, widget: OWN, title: '', boards: 1 });
    hub.stores.write({ id: other, widget: OWN }, [set('secret')], { device: 'tablet', away: false });
    // the hub answers at once, and the answer takes a while
    const slow = <A extends unknown[], T>(ask: (...args: A) => Promise<T>) => async (...args: A): Promise<T> => {
      const answer = await ask(...args);
      await new Promise((done) => { setTimeout(done, 1000); });
      return answer;
    };
    Object.assign(phone.way, { read: slow(phone.way.read), write: slow(phone.way.write) });
    const store = client.open(OWN, other);
    if (kind === 'write') void store.change([set('mine')]);
    const seen: string[] = [];
    store.listen(() => { seen.push(...Object.keys(shown(store))); });
    await after(500);
    hub.stores.manage({ close: OWN });
    client.renew(OWN);
    seen.length = 0;
    await after(MINUTE / 2);
    expect([shown(store), seen]).toEqual([{}, []]);
  });

  test('a change that was on its way arrives, and what comes back with it is read whole', async () => {
    const { client, store, phone, hub } = await used();
    phone.net.ms = 500;
    void store.change([set('late', 2)]);
    await after(10);
    client.renew(OWN);
    await after(5000);
    expect([store.get().stand, shown(store)]).toEqual(['ready', { secret: 1, other: 1, late: 2 }]);
    expect(Object.keys((hub.stores.read({ id: idOf(5), widget: OWN }, { device: 'the hub', away: false }) as { entries: object }).entries)).toHaveLength(3);
  });

  test('what the one before it still had to send is not shown to the new one either, unless it reads there, and what it writes itself is', async () => {
    for (const closed of [true, false]) {
      const { client, store, hub, phone } = await used();
      phone.connect(false);
      await after(10_000);
      void store.change([set('unsent', 2)]);
      client.renew(OWN);
      expect([shown(store), store.get().waiting]).toEqual([{}, 1]);
      void store.change([set('mine', 3)]);
      expect(shown(store)).toEqual({ mine: 3 });
      if (closed) hub.stores.manage({ close: OWN });
      phone.connect(true);
      await after(2 * MINUTE);
      expect(shown(store)).toEqual(closed ? { mine: 3 } : { secret: 1, other: 1, unsent: 2, mine: 3 });
    }
  });

  test('other widgets keep what they have', async () => {
    const { client } = await used();
    const { store } = await listened(client);
    await Promise.all([store.change([set('milk')]), after()]);
    client.renew(OWN);
    expect([store.get().stand, shown(store)]).toEqual(['ready', { milk: 1 }]);
  });

  test.each([false, true])('a page that opens later (away: %s) does not know which version its browser kept something for, so an own widget waits for the hub; a list does not', async (away) => {
    const { client, phone, hub } = await used({ away });
    hub.stores.write({ id: LIST, widget: 'list' }, [set('milk')], { device: 'tablet', away: false });
    await listened(client);
    await after();
    client.stop();
    phone.net.ms = 60_000;
    const later = phone.open();
    const [own, list] = [later.open(OWN, idOf(5)), later.open('list', LIST)];
    await after(10);
    expect([shown(own), own.get().readAt, shown(list)]).toEqual([{}, null, { milk: 1 }]);
    await after(MINUTE);
    expect(shown(own)).toEqual({ secret: 1, other: 1 });
  });
});

test('in a browser of its own nothing waits, and what is kept is kept once', async () => {
  const disk = memoryDisk();
  const layout = hubLayout([board('b', [ownSection('s', [tileLayout({ kind: 'widget', id: 'w', size: 'wide', widget: 'list', settings: { store: LIST, title: 'Mine' } })])])]);
  const open = (): StoreClient => createStoreClient({
    way: createLocalStores({ disk, hub: () => HUB, where: 'here', layout: () => layout, rights: () => ({ store: true, away: true }), now: () => Date.now() }),
    disk, hub: HUB, now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>), visible: () => true, onVisible: () => () => {},
  });
  const client = open();
  const { store, told } = await listened(client);
  expect(await Promise.all([store.change([set('milk')]), after()])).toEqual([['ok'], expect.anything()]);
  expect([store.get().where, shown(store), told(), client.offered()]).toEqual(['here', { milk: 1 }, [{ keys: ['milk'], by: 'here' }], 'yes']);
  expect((await disk.all('')).map(([key]) => key)).toEqual([`kept:${HUB}:${LIST}`]);
  // there is nothing of a hub to forget here
  await client.forget();
  expect([shown(store), shown((await listened(open())).store)]).toEqual([{ milk: 1 }, { milk: 1 }]);
});

/** Two devices that change whatever they like, 200 times, over connections that keep falling away, and pages that are opened again. */
async function shake(seed: number, apart: boolean) {
  // the same numbers every time: what goes wrong can be looked at
  const random = (most: number): number => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((seed / 2_147_483_648) * most); };
  const { device, values, restart } = await house();
  const pages = [device('phone', { away: true, most: 400, lookMs: 5000 }), device('tablet')].map((each, at) => {
    const show = (): { client: StoreClient; store: WidgetStore } => {
      const client = each.open();
      const store = client.open('list', LIST);
      store.listen((_, change) => { if (change?.reason) refused.push(change.reason); });
      store.look();
      return { client, store };
    };
    const refused: string[] = [];
    return { each, at, show, refused, wants: {} as Record<string, unknown>, ...show() };
  });
  await after();
  for (let n = 0; n < 200; n += 1) {
    const page = pages[random(2)]!;
    const { each } = page;
    const ops = Array.from({ length: 1 + random(3) }, () => {
      const key = `row${random(12)}${apart ? `of${page.at}` : ''}`;
      return random(4) === 0 ? remove(key) : set(key, { text: `${apart ? random(3) : n}`, done: random(2) === 1 });
    });
    for (const op of ops) { if ('set' in op) page.wants[op.set] = op.value; else delete page.wants[op.remove]; }
    void page.store.change(ops);
    const luck = random(20);
    if (luck < 3) each.connect(!each.net.up);
    else if (luck < 8) each.net.lose = ([null, 'before', 'after'] as const)[random(3)]!;
    else if (luck < 10) each.net.no = random(2) === 0 ? 'busy' : null;
    else if (luck === 10) each.net.disk = !each.net.disk;
    else if (luck === 11) {
      page.client.stop();
      // what was being kept is
      await after(0);
      Object.assign(page, page.show());
    }
    else if (luck === 12) each.net.ms = [5, 700, 3000][random(3)]!;
    else if (luck === 13) await restart();
    await after(random(3) === 0 ? 0 : random(3000));
  }
  for (const { each } of pages) {
    Object.assign(each.net, { lose: null, no: null, disk: false });
    each.connect(true);
  }
  await after(2 * MINUTE);
  return { pages, contents: values(), left: await Promise.all(pages.map(({ each }) => each.disk.all('wait:'))) };
}

test('two devices that change whatever they like, over connections that keep falling away, end up with the same', async () => {
  const { pages, contents, left } = await shake(20_261_202, false);
  expect(Object.keys(contents).length).toBeGreaterThan(3);
  expect(pages.map(({ store }) => [shown(store), store.get().waiting])).toEqual(Array(2).fill([contents, 0]));
  expect([left, new Set(pages.flatMap(({ refused }) => refused))]).toEqual([[[], []], new Set(['conflict'])]);
});

test('what only one of them changes is what that one made of it, and nobody is said to have been in between', async () => {
  const { pages, contents, left } = await shake(7, true);
  expect(contents).toEqual({ ...pages[0]!.wants, ...pages[1]!.wants });
  expect([left, pages.map(({ refused }) => refused)]).toEqual([[[], []], [[], []]]);
});
