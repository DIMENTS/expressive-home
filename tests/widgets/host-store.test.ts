import { afterEach, describe, expect, test, vi } from 'vitest';
import { memoryDisk } from '../../src/storage/page-disk';
import { createWidgetHost, HOST_LIMITS, type HostDeps } from '../../src/widgets/host';
import { createStoreClient } from '../../src/widgets/store-client';
import { STORE_MAX, type StoreAsk, type StoreTransport, type WidgetStore } from '../../src/widgets/stores';
import { parseWidgetFile, type WidgetFile } from '../../src/widgets/widget-file';
import { fakeStore } from '../helpers/fake-stores';
import { hubStores } from '../helpers/hub-stores';
import { OTHER_STORE, STORE } from '../helpers/lists';

// What an own widget keeps goes through the host: it asks there, and hears there of what changed. It never sees which store
// it is, nor which device wrote in it.

type Message = Record<string, unknown>;

afterEach(() => { vi.useRealTimers(); });

const file = (permissions: string[], settings: Message[]): WidgetFile => {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id: 'notes', name: 'Notes', html: '', css: '', js: '', permissions, settings });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
};
const NOTES = file(['storage'], [{ id: 'store', type: 'store', title: 'Kept in' }]);

/** A placed widget that started, with a clock that only goes on when a test says so. */
function bed(store: WidgetStore | undefined, { widget = NOTES, settings = { store: STORE } as Record<string, string>, ready = true, ...over }: Partial<HostDeps> & { settings?: Record<string, string>; ready?: boolean } = {}) {
  const posted: Message[] = [];
  let now = 1000;
  let timers: { id: number; at: number; fn: () => void }[] = [];
  let count = 0;
  let visible = true;
  const host = createWidgetHost({
    post: (message) => { posted.push(structuredClone(message)); },
    widget, spec: { kind: 'widget', id: 't-1', size: 'single', widget: 'own:notes', settings }, language: 'en', instance: 't-1',
    device: () => undefined, theme: () => ({ tokens: {}, mode: 'light', density: 'comfortable' }), canControl: () => true,
    setCapability: vi.fn(), guard: vi.fn(), startFlow: vi.fn(async () => true), openDevice: vi.fn(), ask: vi.fn(async () => true),
    now: () => now,
    setTimeout: (fn, ms) => { count += 1; timers.push({ id: count, at: now + ms, fn }); return count; },
    clearTimeout: (id) => { timers = timers.filter((timer) => timer.id !== id); },
    onState: () => {}, onHeight: vi.fn(), onLeave: vi.fn(), paused: () => true, visible: () => visible,
    ...(store ? { store } : {}), ...over,
  });
  const from = (message: Message): void => host.receive({ eh: 'widget', ...message });
  let calls = 0;
  const answerOf = (id: number): unknown => posted.find((message) => message['type'] === 'answer' && message['id'] === id)?.['result'];
  /** A question that is asked, whose answer is looked at later. */
  const asks = (method: string, ...args: unknown[]): (() => unknown) => {
    calls += 1;
    const id = calls;
    from({ type: 'call', id, method, args });
    return () => answerOf(id);
  };
  const soon = async (): Promise<void> => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); };
  const ask = async (method: string, ...args: unknown[]): Promise<unknown> => { const answer = asks(method, ...args); await soon(); return answer(); };
  const run = (ms: number): void => {
    const until = now + ms;
    const next = () => timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
    for (let timer = next(); timer; timer = next()) { const due = timer; timers = timers.filter((one) => one !== due); now = Math.max(now, due.at); due.fn(); }
    now = until;
  };
  from({ type: 'hello' });
  if (ready) from({ type: 'ready' });
  return {
    host, posted, from, asks, ask, soon, run,
    want: (): void => from({ type: 'want', what: 'store' }),
    /** What it was told of its store, in the order it was told. */
    told: (): unknown[] => posted.flatMap((message) => (message['type'] === 'news' ? message['store'] as unknown[] ?? [] : [])),
    news: (): Message[] => posted.filter((message) => message['type'] === 'news'),
    show: (on: boolean): void => { visible = on; host.visible(); },
  };
}

const ok = (value: unknown) => ({ ok: true, value });
const no = (reason: string) => ({ ok: false, reason });
const EVERY: [string, unknown[]][] = [
  ['store.get', ['a']], ['store.keys', []], ['store.set', ['a', 1]], ['store.remove', ['a']], ['store.batch', [[{ set: 'a', value: 1 }]]], ['store.update', ['a', 0, 1]],
];

describe('who may', () => {
  test('without the permission nothing of a store reaches the widget, and nothing of the widget a store', async () => {
    const store = fakeStore();
    for (const widget of [file(['devices'], [{ id: 'one', type: 'device', title: 'One' }]), { ...NOTES, version: 1, sizes: ['single'], settings: [] } as unknown as WidgetFile]) {
      const b = bed(store.face, { widget });
      for (const [method, args] of EVERY) expect(await b.ask(method, ...args), method).toEqual(no('not-allowed'));
      b.want();
      store.elsewhere([{ set: 'a', value: 1 }]);
      b.run(1000);
      expect([b.told(), store.listeners.size, store.looking()]).toEqual([[], 0, 0]);
      b.host.stop();
    }
    expect(store.change).not.toHaveBeenCalled();
  });

  test('only the store of its own setting: none without a choice, and not another that was given', async () => {
    const store = fakeStore();
    for (const [settings, given, reason] of [[{}, undefined, 'none'], [{ store: 'one' }, undefined, 'none'], [{}, store, 'none'], [{ store: STORE }, undefined, 'unavailable'], [{ store: OTHER_STORE }, store, 'unavailable']] as const) {
      const b = bed(given?.face, { settings });
      for (const [method, args] of EVERY) expect(await b.ask(method, ...args), method).toEqual(no(reason));
      expect(store.listeners.size).toBe(0);
    }
    expect(store.change).not.toHaveBeenCalled();
  });

  test('where this device may only look, it reads and nothing more', async () => {
    const store = fakeStore();
    store.elsewhere([{ set: 'a', value: 1 }]);
    store.set({ may: false });
    const b = bed(store.face);
    for (const [method, args] of EVERY.slice(2)) expect(await b.ask(method, ...args), method).toEqual(no('not-allowed'));
    expect(await b.ask('store.get', 'a')).toEqual(ok({ value: 1, revision: 1 }));
  });
});

describe('reading and writing', () => {
  test('a key with its value and revision, null and 0 for one that is not there, and the keys in their order', async () => {
    const store = fakeStore();
    store.elsewhere([{ set: 'row/b', value: { text: 'Milk' } }, { set: 'row/a', value: null }, { set: 'title', value: 'Shop' }]);
    const b = bed(store.face);
    expect(await b.ask('store.get', 'row/b')).toEqual(ok({ value: { text: 'Milk' }, revision: 1 }));
    expect(await b.ask('store.get', 'row/a')).toEqual(ok({ value: null, revision: 1 }));
    expect(await b.ask('store.get', 'row/c')).toEqual(ok({ value: null, revision: 0 }));
    expect(await b.ask('store.keys')).toEqual(ok(['row/a', 'row/b', 'title']));
    expect(await b.ask('store.keys', 'row/')).toEqual(ok(['row/a', 'row/b']));
    expect(await b.ask('store.keys', '')).toEqual(ok(['row/a', 'row/b', 'title']));
  });

  test('a change says whether it still waits; several at once are one change of the store', async () => {
    const store = fakeStore();
    const b = bed(store.face);
    expect(await b.ask('store.set', 'a', [1, { b: 2 }])).toEqual(ok({ waiting: false }));
    expect(await b.ask('store.batch', [{ set: 'b', value: 2 }, { remove: 'a' }])).toEqual(ok({ waiting: false }));
    expect(await b.ask('store.batch', [])).toEqual(ok({ waiting: false }));
    expect(store.kept()).toEqual({ b: 2 });
    expect(store.change.mock.calls).toEqual([[[{ set: 'a', value: [1, { b: 2 }] }]], [[{ set: 'b', value: 2 }, { remove: 'a' }]]]);
    // the hub cannot be reached, or it has no room on its disk: for the widget that is the same
    store.answer((_, index) => (index === 1 ? 'waiting' : undefined));
    expect(await b.ask('store.batch', [{ set: 'c', value: 3 }, { set: 'd', value: 4 }])).toEqual(ok({ waiting: true }));
    store.answer(() => 'waiting');
    expect(await b.ask('store.remove', 'b')).toEqual(ok({ waiting: true }));
  });

  test('an update only goes through on what the widget saw; else it hears what is there now', async () => {
    const store = fakeStore();
    const b = bed(store.face);
    expect(await b.ask('store.update', 'a', 0, 'one')).toEqual(ok({ revision: 1, waiting: false }));
    store.elsewhere([{ set: 'a', value: 'two' }]);
    expect(await b.ask('store.update', 'a', 1, 'three')).toEqual({ ok: false, reason: 'conflict', value: 'two', revision: 2 });
    expect(await b.ask('store.update', 'a', 2, 'three')).toEqual(ok({ revision: 3, waiting: false }));
    store.elsewhere([{ remove: 'a' }]);
    expect(await b.ask('store.update', 'a', 3, 'four')).toEqual({ ok: false, reason: 'conflict', value: null, revision: 0 });
    expect(store.kept()).toEqual({});
  });

  test('an update that was written over before its answer came does not go for what is there now', async () => {
    const store = fakeStore();
    const b = bed(store.face);
    store.change.mockImplementationOnce(async () => { store.elsewhere([{ set: 'a', value: 'mine' }]); store.elsewhere([{ set: 'a', value: 'theirs' }]); return ['ok']; });
    expect(await b.ask('store.update', 'a', 0, 'mine')).toEqual({ ok: false, reason: 'conflict', value: 'theirs', revision: 2 });
  });

  test('what is no JSON, and a key that cannot be one, never goes to the store', async () => {
    const store = fakeStore();
    const b = bed(store.face);
    const round: Message = {};
    round['self'] = round;
    for (const value of [undefined, NaN, new Date(0), new Map(), { at: Infinity }, [undefined], 1n, round]) {
      expect(await b.ask('store.set', 'a', value)).toEqual(no('bad'));
      expect(await b.ask('store.update', 'a', 0, value)).toEqual(no('bad'));
      expect(await b.ask('store.batch', [{ set: 'b', value: 1 }, { set: 'a', value }])).toEqual(no('bad'));
    }
    for (const key of ['', 'a\nb', 'a\u0000', '__proto__', 'constructor', 'prototype', 1, null, undefined, ['a']]) {
      expect(await b.ask('store.get', key)).toEqual(no('bad'));
      expect(await b.ask('store.set', key, 1)).toEqual(no('bad'));
      expect(await b.ask('store.remove', key)).toEqual(no('bad'));
      expect(await b.ask('store.update', key, 0, 1)).toEqual(no('bad'));
      expect(await b.ask('store.batch', [{ set: 'b', value: 1 }, { remove: key }])).toEqual(no('bad'));
    }
    for (const revision of [undefined, null, -1, 0.5, '0']) expect(await b.ask('store.update', 'a', revision, 1)).toEqual(no('bad'));
    for (const changes of [undefined, {}, 'a', [null], [{}], [{ set: 'a' }], [{ set: 'a', value: 1, remove: 'a' }], [{ set: 'a', value: 1, if: 0 }]]) expect(await b.ask('store.batch', changes)).toEqual(no('bad'));
    expect(await b.ask('store.keys', 1)).toEqual(no('bad'));
    expect(store.change).not.toHaveBeenCalled();
  });

  test('what is too large is not taken, nor anything with it', async () => {
    const store = fakeStore();
    const b = bed(store.face);
    const long = 'x'.repeat(STORE_MAX.value);
    expect(await b.ask('store.set', 'a', long)).toEqual(no('too-big'));
    expect(await b.ask('store.set', 'k'.repeat(STORE_MAX.key + 1), 1)).toEqual(no('too-big'));
    expect(await b.ask('store.update', 'a', 0, long)).toEqual(no('too-big'));
    expect(await b.ask('store.batch', [{ set: 'b', value: 1 }, { set: 'a', value: long }])).toEqual(no('too-big'));
    expect(store.change).not.toHaveBeenCalled();
  });

  test.each([['full', 'full'], ['house-full', 'full'], ['not-allowed', 'not-allowed'], ['gone', 'gone'], ['too-big', 'too-big']] as const)('a hub that says %s: the widget hears %s', async (said, reason) => {
    const store = fakeStore();
    store.answer((_, index) => (index === 1 ? said : undefined));
    const b = bed(store.face);
    expect(await b.ask('store.batch', [{ set: 'a', value: 1 }, { set: 'b', value: 1 }])).toEqual(no(reason));
  });

  test('at most twenty changes shortly after each other and sixty in a minute; several at once count as one, and reading does not', async () => {
    const store = fakeStore();
    const b = bed(store.face);
    expect(HOST_LIMITS.storeWrites).toEqual({ perMinute: 60, together: 20 });
    let taken = 0;
    const write = async (): Promise<unknown> => { taken += 1; return b.ask('store.batch', [{ set: 'a', value: taken }, { set: 'b', value: taken }]); };
    // what was refused does not count
    for (let i = 0; i < 30; i += 1) await b.ask('store.set', '', 1);
    for (let i = 0; i < 20; i += 1) expect(await write()).toEqual(ok({ waiting: false }));
    expect(await write()).toEqual(no('too-often'));
    expect(await b.ask('store.set', 'a', 1)).toEqual(no('too-often'));
    for (let i = 0; i < 30; i += 1) expect(await b.ask('store.get', 'a')).toEqual(ok({ value: 20, revision: 20 }));
    // however it spreads them, no minute has more than sixty
    let through = 20;
    for (let second = 1; second < 60; second += 1) {
      b.run(1000);
      while ((await write() as { ok: boolean }).ok) through += 1;
    }
    expect(through).toBe(60);
  });

  test('a question waits for a store that is being read', async () => {
    const store = fakeStore();
    store.elsewhere([{ set: 'a', value: 1 }]);
    store.set({ stand: 'reading', readAt: null });
    const b = bed(store.face);
    const [get, set] = [b.asks('store.get', 'a'), b.asks('store.set', 'b', 2)];
    await b.soon();
    expect([get(), set(), store.change.mock.calls]).toEqual([undefined, undefined, []]);
    store.set({ stand: 'ready', readAt: 1 });
    await b.soon();
    expect([get(), set()]).toEqual([ok({ value: 1, revision: 1 }), ok({ waiting: false })]);
  });

  test('it does not wait for long: a widget that asks before it says that it is ready still begins, and hears when there is something after all', async () => {
    const store = fakeStore();
    store.elsewhere([{ set: 'a', value: 1 }, { set: 'b', value: 2 }]);
    store.set({ stand: 'reading', readAt: null });
    const b = bed(store.face, { ready: false, paused: () => false });
    b.want();
    await b.soon();
    const [get, set] = [b.asks('store.get', 'a'), b.asks('store.set', 'c', 3)];
    b.run(2000);
    await b.soon();
    expect([get(), set()]).toEqual([undefined, undefined]);
    b.run(3000);
    await b.soon();
    expect([get(), set()]).toEqual([no('unavailable'), no('unavailable')]);
    // the next one does not wait all over: together they would take too long
    expect(await b.ask('store.keys')).toEqual(no('unavailable'));
    b.from({ type: 'ready' });
    b.run(1000);
    expect([b.host.state(), b.told(), store.change.mock.calls]).toEqual(['ready', [], []]);
    store.set({ stand: 'ready', readAt: 1 });
    b.run(1000);
    expect(b.told()).toEqual([{ keys: ['a', 'b'], by: 'elsewhere' }]);
    expect(await b.ask('store.get', 'a')).toEqual(ok({ value: 1, revision: 1 }));
    // that is said once
    store.set({ readAt: 2 });
    b.run(1000);
    expect(b.told()).toHaveLength(1);
  });

  test('one that came in time is no news, and neither is one that nobody asked for', async () => {
    for (const asks of [true, false]) {
      const store = fakeStore();
      store.elsewhere([{ set: 'a', value: 1 }]);
      store.set({ stand: 'reading', readAt: null });
      const b = bed(store.face);
      b.want();
      const get = asks ? b.asks('store.get', 'a') : null;
      b.run(asks ? 2000 : 20_000);
      store.set({ stand: 'ready', readAt: 1 });
      await b.soon();
      b.run(20_000);
      expect([get?.(), b.told()]).toEqual([asks ? ok({ value: 1, revision: 1 }) : undefined, []]);
    }
  });

  test('without the hub it goes on with what this device has of it; with nothing of it there is nothing to give', async () => {
    const store = fakeStore();
    store.elsewhere([{ set: 'a', value: 1 }]);
    store.set({ stand: 'offline' });
    store.answer(() => 'waiting');
    const b = bed(store.face);
    expect([await b.ask('store.get', 'a'), await b.ask('store.set', 'a', 2)]).toEqual([ok({ value: 1, revision: 1 }), ok({ waiting: true })]);
    for (const facts of [{ stand: 'offline', readAt: null }, { stand: 'update', readAt: null }, { stand: 'none', readAt: null }] as const) {
      store.set(facts);
      for (const [method, args] of EVERY) expect(await b.ask(method, ...args), `${facts.stand} ${method}`).toEqual(no('unavailable'));
    }
    // and once there is, it hears that
    b.want();
    store.set({ stand: 'ready', readAt: 1 });
    b.run(1000);
    expect(b.told()).toEqual([{ keys: ['a'], by: 'elsewhere' }]);
  });
});

describe('what the widget hears', () => {
  test('only once it wants to, and then which keys changed and whether that was elsewhere', async () => {
    const store = fakeStore();
    const b = bed(store.face);
    store.elsewhere([{ set: 'a', value: 1 }]);
    b.run(1000);
    expect(b.told()).toEqual([]);
    b.want();
    b.run(1000);
    expect(b.told()).toEqual([]);
    store.elsewhere([{ set: 'b', value: 1 }, { remove: 'a' }]);
    expect(b.told()).toEqual([{ keys: ['a', 'b'], by: 'elsewhere' }]);
    b.run(1000);
    await b.ask('store.set', 'c', 1);
    expect(b.told().slice(1)).toEqual([{ keys: ['c'], by: 'here' }]);
  });

  test('changes shortly after each other are told together, no more often than other news', () => {
    const store = fakeStore();
    const b = bed(store.face);
    b.want();
    for (let i = 0; i < 40; i += 1) { store.elsewhere([{ set: `k${i % 3}`, value: i }]); b.run(25); }
    b.run(1000);
    expect(b.news().length).toBeLessThanOrEqual(HOST_LIMITS.newsPerSecond + 1);
    expect(b.told()).toContainEqual({ keys: ['k0', 'k1', 'k2'], by: 'elsewhere' });
    expect(new Set(b.told().flatMap((one) => (one as { keys: string[] }).keys))).toEqual(new Set(['k0', 'k1', 'k2']));
  });

  test('why something was put back: also of a change that was refused later', () => {
    const store = fakeStore();
    const b = bed(store.face);
    b.want();
    for (const [reason, said] of [['conflict', 'conflict'], ['house-full', 'full'], ['full', 'full'], ['not-allowed', 'not-allowed']] as const) {
      const before = b.told().length;
      store.elsewhere([{ set: 'a', value: reason }], { reason });
      b.run(1000);
      expect(b.told().slice(before)).toEqual([{ keys: ['a'], by: 'elsewhere', reason: said }]);
    }
  });

  test('a store that is taken away says so once, answers so, and the widget goes on', async () => {
    const store = fakeStore();
    store.elsewhere([{ set: 'a', value: 1 }]);
    const b = bed(store.face);
    b.want();
    store.set({ stand: 'gone' });
    store.set({ stand: 'gone' });
    b.run(1000);
    expect(b.told()).toEqual([{ keys: [], by: 'elsewhere', reason: 'gone' }]);
    for (const stand of ['gone', 'missing', 'unreadable'] as const) {
      store.set({ stand });
      for (const [method, args] of EVERY) expect(await b.ask(method, ...args), method).toEqual(no('gone'));
    }
    expect([b.host.state(), store.change.mock.calls]).toEqual(['ready', []]);
    // somebody put it back
    store.set({ stand: 'ready' });
    b.run(1000);
    expect(b.told().slice(1)).toEqual([{ keys: ['a'], by: 'elsewhere' }]);
    expect(await b.ask('store.get', 'a')).toEqual(ok({ value: 1, revision: 1 }));
  });

  test('of the store it sees no mark, no clock and no device, only whether there is one', async () => {
    const store = fakeStore();
    store.elsewhere([{ set: 'a', value: 1 }]);
    const b = bed(store.face);
    b.want();
    for (const [method, args] of EVERY) await b.ask(method, ...args);
    store.elsewhere([{ set: 'z', value: 1 }]);
    b.run(1000);
    expect(b.posted.find(({ type }) => type === 'load')!['settings']).toEqual({ store: true });
    expect(JSON.stringify(b.posted)).not.toMatch(new RegExp(`${STORE}|"(?:own|by_?|made|at|rev|may|where)":(?!"(?:here|elsewhere)")`));
  });

  test('somebody looks at it only while the widget is in sight, and after the widget nobody does', () => {
    const store = fakeStore();
    const b = bed(store.face);
    expect(store.looking()).toBe(1);
    b.show(true);
    expect(store.looking()).toBe(1);
    b.show(false);
    expect([store.looking(), store.listeners.size]).toEqual([0, 1]);
    b.show(true);
    expect(store.looking()).toBe(1);
    b.host.stop();
    expect([store.looking(), store.listeners.size]).toEqual([0, 0]);
    b.show(true);
    expect(store.looking()).toBe(0);
  });

  test('a widget that is stopped hears nothing more and lets go of its store', () => {
    const store = fakeStore();
    const b = bed(store.face);
    b.want();
    b.host.left();
    store.elsewhere([{ set: 'a', value: 1 }]);
    b.run(1000);
    expect([b.told(), store.listeners.size, store.looking()]).toEqual([[], 0, 0]);
  });
});

/** A hub that keeps the store of the notes, with as many pages as are asked for; the clock is that of the test. */
async function hub() {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 2, 11, 0) });
  const timers = { setTimeout: (fn: () => void, ms: number): unknown => setTimeout(fn, ms), clearTimeout: (handle: unknown): void => clearTimeout(handle as ReturnType<typeof setTimeout>) };
  const { stores, rights } = await hubStores([{ id: STORE, widget: 'own:notes', title: '', boards: 2 }], timers);
  rights['own:notes'] = { store: true, away: false };
  const pages: ((id: string) => void)[] = [];
  stores.subscribe((id) => { for (const news of [...pages]) news(id); });
  /** A page: each widget on it goes through the one client that it has. */
  const page = (device: string) => {
    const who = { device, away: false };
    const way: StoreTransport = {
      where: 'home', most: 256 * 1024, lookMs: 0, up: () => true, can: () => true, onUp: () => () => {},
      read: async (asks: readonly StoreAsk[]) => structuredClone(asks.map((ask) => stores.read(ask, who))),
      write: async (ask, ops) => structuredClone(stores.write(ask, ops, who)),
      list: async () => stores.infos(false), manage: async (op) => { stores.manage(op); },
      onNews: (listener) => { pages.push(listener); return () => { pages.splice(pages.indexOf(listener), 1); }; },
    };
    const client = createStoreClient({ way, disk: memoryDisk(), hub: 'hub', now: () => Date.now(), ...timers, visible: () => true, onVisible: () => () => {} });
    return (over: Parameters<typeof bed>[1] = {}) => bed(client.open('own:notes', STORE), { now: () => Date.now(), ...timers, ...over });
  };
  return { stores, page };
}

test('two pages with the same widget on one hub see the same within a round, and each hears the other as elsewhere', async () => {
  const { stores, page } = await hub();
  const [kitchen, hall] = [page('kitchen-tablet')(), page('hall-tablet')()];
  await vi.advanceTimersByTimeAsync(1000);
  kitchen.want();
  hall.want();
  const written = kitchen.asks('store.set', 'note', 'Bread');
  await vi.advanceTimersByTimeAsync(1000);
  expect(written()).toEqual(ok({ waiting: false }));
  const seen = await hall.ask('store.get', 'note') as { value: { revision: number } };
  const { revision } = seen.value;
  expect([seen, revision > 0]).toEqual([ok({ value: 'Bread', revision }), true]);
  expect(await kitchen.ask('store.get', 'note')).toEqual(seen);
  expect(hall.told()).toEqual([{ keys: ['note'], by: 'elsewhere' }]);
  expect(kitchen.told()).toEqual([{ keys: ['note'], by: 'here' }]);

  // both saw the same revision, and only one of them can go on from it
  const [first, second] = [hall.asks('store.update', 'note', revision, 'Bread and milk'), kitchen.asks('store.update', 'note', revision, 'Bread, eggs')];
  await vi.advanceTimersByTimeAsync(1000);
  expect([first(), second()]).toEqual([ok({ revision: revision + 1, waiting: false }), { ok: false, reason: 'conflict', value: 'Bread and milk', revision: revision + 1 }]);
  expect(await kitchen.ask('store.get', 'note')).toEqual(await hall.ask('store.get', 'note'));
  expect(JSON.stringify([kitchen.posted, hall.posted])).not.toMatch(/tablet/);

  stores.manage({ remove: STORE });
  await vi.advanceTimersByTimeAsync(1000);
  expect(hall.told().at(-1)).toEqual({ keys: ['note'], by: 'elsewhere', reason: 'gone' });
  expect([await hall.ask('store.get', 'note'), hall.host.state()]).toEqual([no('gone'), 'ready']);
  for (const one of [kitchen, hall]) one.host.stop();
});

test('two widgets on one page with the same store: what the one changes comes from elsewhere for the other', async () => {
  const { page } = await hub();
  const place = page('kitchen-tablet');
  const [left, right] = [place(), place()];
  await vi.advanceTimersByTimeAsync(1000);
  for (const one of [left, right]) one.want();
  const write = async (one: typeof left, value: string): Promise<void> => {
    const said = one.asks('store.set', 'note', value);
    await vi.advanceTimersByTimeAsync(1000);
    expect(said()).toEqual(ok({ waiting: false }));
  };
  await write(left, 'Bread');
  expect([left.told(), right.told()]).toEqual([[{ keys: ['note'], by: 'here' }], [{ keys: ['note'], by: 'elsewhere' }]]);
  await write(right, 'Bread and milk');
  expect([left.told().slice(1), right.told().slice(1)]).toEqual([[{ keys: ['note'], by: 'elsewhere' }], [{ keys: ['note'], by: 'here' }]]);
  for (const one of [left, right]) one.host.stop();
});

test('what is put back later because it was refused is only here for the widget that wrote it', async () => {
  const store = fakeStore();
  const [left, right] = [bed(store.face), bed(store.face)];
  for (const one of [left, right]) one.want();
  await left.ask('store.set', 'a', 1);
  await right.ask('store.set', 'b', 1);
  // both wrote this one, and it is as the last of them left it
  await left.ask('store.set', 'c', 1);
  await right.ask('store.set', 'c', 2);
  for (const one of [left, right]) one.run(1000);
  const before = [left.told().length, right.told().length] as const;
  store.tell({ keys: ['a', 'b', 'c'], by: 'here', reason: 'house-full' });
  for (const one of [left, right]) one.run(1000);
  expect(left.told().slice(before[0])).toEqual(expect.arrayContaining([{ keys: ['a'], by: 'here', reason: 'full' }, { keys: ['b', 'c'], by: 'elsewhere', reason: 'full' }]));
  expect(right.told().slice(before[1])).toEqual(expect.arrayContaining([{ keys: ['b', 'c'], by: 'here', reason: 'full' }, { keys: ['a'], by: 'elsewhere', reason: 'full' }]));
});

test('a page that opens on a store that was closed: the widget begins without it, and hears when somebody opened it', async () => {
  const { stores, page } = await hub();
  const before = page('hall-tablet')();
  await vi.advanceTimersByTimeAsync(1000);
  before.asks('store.set', 'note', 'Bread');
  await vi.advanceTimersByTimeAsync(1000);
  before.host.stop();
  stores.manage({ close: 'own:notes' });

  const now = page('kitchen-tablet')({ ready: false, paused: () => false });
  await vi.advanceTimersByTimeAsync(0);
  now.want();
  const get = now.asks('store.get', 'note');
  await vi.advanceTimersByTimeAsync(HOST_LIMITS.readyMs / 2);
  expect(get()).toEqual(no('unavailable'));
  now.from({ type: 'ready' });
  expect(now.host.state()).toBe('ready');
  stores.manage({ open: STORE });
  await vi.advanceTimersByTimeAsync(2000);
  expect(now.told()).toEqual([{ keys: ['note'], by: 'elsewhere' }]);
  expect(await now.ask('store.get', 'note')).toEqual(ok({ value: 'Bread', revision: expect.any(Number) }));
  now.host.stop();
});
