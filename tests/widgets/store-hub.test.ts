import { describe, expect, test, vi } from 'vitest';
import type { DoorLink } from '../../src/served/door-link';
import { RequestError, type LinkEvents } from '../../src/served/link';
import { DOOR_LIMITS, STORES_ASKED } from '../../src/sync/protocol';
import { createDoorStores, createHomeStores } from '../../src/widgets/store-hub';
import { STORE_MAX, type StoreAsk, type StoreTransport } from '../../src/widgets/stores';

// The two ways to the stores on a hub: the requests of a page that the app served, and the questions to its door.

const idOf = (n: number): string => n.toString(16).padStart(32, '0');
const askOf = (n: number): StoreAsk => ({ id: idOf(n), widget: 'list' });
const answerOf = ({ id }: StoreAsk) => ({ id, mark: 'boot:5', whole: true, entries: { milk: { value: 1, rev: 5, made: 1, at: 2 } }, gone: [], may: true, now: 9 });

function link() {
  const listeners = new Map<string, Set<(value: unknown) => void>>();
  const state = { up: true, can: ['stores'] as string[] | null };
  const canned = new Set<() => void>();
  return {
    state,
    emit: <K extends keyof LinkEvents>(type: K, value: LinkEvents[K]): void => { for (const listener of [...listeners.get(type) ?? []]) listener(value); },
    canChanged: () => { for (const listener of [...canned]) listener(); },
    listening: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0) + canned.size,
    on: (type: string, listener: (value: never) => void) => {
      const set = listeners.get(type) ?? new Set();
      listeners.set(type, set.add(listener as (value: unknown) => void));
      return () => { set.delete(listener as (value: unknown) => void); };
    },
    up: () => state.up,
    can: () => state.can as ReturnType<DoorLink['can']>,
    onCan: (listener: () => void) => { canned.add(listener); return () => { canned.delete(listener); }; },
  };
}

function home(reply: (method: string, path: string, body: unknown) => unknown, can: () => boolean | null = () => true) {
  const own = link();
  const request = vi.fn(async (method: string, path: string, body?: unknown) => { const answer = reply(method, path, body); if (answer instanceof Error) throw answer; return answer; });
  return { ...own, request, way: createHomeStores({ ...own, request } as never, can) };
}
function door(reply: (name: string, body: Record<string, unknown>) => unknown) {
  const own = link();
  const call = vi.fn(async (name: string, body: Record<string, unknown>) => { const answer = reply(name, body); if (answer instanceof Error) throw answer; return answer; });
  return { ...own, call, way: createDoorStores({ ...own, call } as never) };
}
const asksIn = (path: string): StoreAsk[] => JSON.parse(new URL(path, 'http://hub/').searchParams.get('of')!) as StoreAsk[];

describe('at home', () => {
  test('stores are asked together, no more in one question than it may name', async () => {
    const { way, request } = home((_, path) => ({ answers: asksIn(path).map(answerOf) }));
    const asks = Array.from({ length: STORES_ASKED.home + 2 }, (_, n) => ({ ...askOf(n), mark: 'boot:4' }));
    const answers = await way.read(asks);
    expect(answers.map(({ id }) => id)).toEqual(asks.map(({ id }) => id));
    expect(answers[0]).toEqual(answerOf(asks[0]!));
    expect(request.mock.calls.map(([method, path]) => [method, asksIn(path).length])).toEqual([['GET', STORES_ASKED.home], ['GET', 2]]);
    expect(asksIn(request.mock.calls[0]![1])[0]).toEqual(asks[0]);
    expect(await way.read([])).toEqual([]);
    expect(request).toHaveBeenCalledTimes(2);
  });

  test('a change, the list, and what somebody does with a store', async () => {
    const infos = [{ id: idOf(1), widget: 'list', name: 'Groceries', bytes: 1, changed: 1, boards: 1, away: true }];
    const { way, request } = home((method, _, body) => (method === 'GET' || 'manage' in (body as object) ? { stores: infos } : { answer: { ...answerOf(askOf(1)), results: ['ok'] } }));
    expect(await way.write({ ...askOf(1), mark: 'boot:4', anew: true }, [{ set: 'milk', value: 1, if: 0 }])).toEqual({ ...answerOf(askOf(1)), results: ['ok'] });
    expect(await way.list()).toEqual(infos);
    await way.manage({ remove: idOf(1) });
    expect(request.mock.calls).toEqual([
      ['POST', 'api/stores', { ...askOf(1), mark: 'boot:4', anew: true, ops: [{ set: 'milk', value: 1, if: 0 }] }],
      ['GET', 'api/stores'],
      ['POST', 'api/stores', { manage: { remove: idOf(1) } }],
    ]);
    expect([way.where, way.most, way.lookMs, way.up()]).toEqual(['home', 256 * 1024, 0, true]);
  });

  test('whether it can is known by who asked the hub', () => {
    let can: boolean | null = null;
    const { way } = home(() => ({}), () => can);
    expect(way.can()).toBeNull();
    can = false;
    expect(way.can()).toBe(false);
  });

  test.each([
    [new RequestError(401, { error: 'not-paired' }), 'unpaired'], [new RequestError(403, { error: 'use-only' }), 'not-allowed'], [new RequestError(413, null), 'too-big'],
    [new RequestError(429, { error: 'too-many' }), 'busy'], [new RequestError(503, { error: 'busy' }), 'busy'], [new RequestError(404, null), 'busy'], [new RequestError(400, null), 'busy'],
    // the change can have arrived with these
    [new RequestError(500, null), 'lost'], [new RequestError(502, null), 'lost'], [new TypeError('Failed to fetch'), 'lost'], [new DOMException('too long', 'AbortError'), 'lost'],
  ])('%s is %s', async (error, why) => {
    const { way } = home(() => error);
    for (const asked of [way.read([askOf(1)]), way.write(askOf(1), []), way.list(), way.manage({ open: idOf(1) })]) await expect(asked).rejects.toMatchObject({ why });
  });
});

describe('through the door', () => {
  test('the same questions, with fewer stores and smaller changes', async () => {
    const { way, call } = door((name, body) => (name === 'store-ops' ? { answer: { ...answerOf(askOf(1)), results: ['ok'] } } : body['of'] ? { answers: (body['of'] as StoreAsk[]).map(answerOf) } : { stores: [] }));
    const asks = Array.from({ length: 5 }, (_, n) => askOf(n));
    expect(await way.read(asks)).toHaveLength(5);
    expect(await way.list()).toEqual([]);
    expect(await way.write(askOf(1), [{ remove: 'milk' }])).toMatchObject({ results: ['ok'] });
    expect(call.mock.calls).toEqual([['stores', { of: asks.slice(0, STORES_ASKED.door) }], ['stores', { of: asks.slice(STORES_ASKED.door) }], ['stores', {}], ['store-ops', { ...askOf(1), ops: [{ remove: 'milk' }] }]]);
    expect([way.where, way.lookMs]).toEqual(['away', 5000]);
    // what goes around the change has room too, and one value of the largest fits
    expect(way.most).toBeLessThanOrEqual(DOOR_LIMITS.storeOps - 1024);
    expect(way.most).toBeGreaterThan(STORE_MAX.value + 1024);
  });

  test.each([
    [new RequestError(401, { error: 'not-paired' }), 'unpaired'], [new RequestError(403, { error: 'at-home' }), 'not-allowed'], [new RequestError(413, { error: 'too-big' }), 'too-big'],
    [new RequestError(503, { error: 'busy' }), 'busy'], [new RequestError(503, { error: 'not-running' }), 'busy'], [new RequestError(503, { error: 'no-route' }), 'busy'],
    // an app on the hub that went back to one without stores
    [new RequestError(400, { error: 'bad' }), 'busy'],
    // the cloud gave up; the hub can have had it
    [new RequestError(503, { error: 'unreachable' }), 'lost'], [new TypeError('Failed to fetch'), 'lost'],
  ])('%s is %s', async (error, why) => {
    const { way } = door(() => error);
    for (const asked of [way.read([askOf(1)]), way.write(askOf(1), []), way.list(), way.manage({ open: idOf(1) })]) await expect(asked).rejects.toMatchObject({ why });
  });

  test('whether it can comes from the door, and is told when it changes', () => {
    const { way, state, canChanged } = door(() => ({}));
    const heard = vi.fn();
    const stop = way.onNews(heard);
    state.can = null;
    expect(way.can()).toBeNull();
    state.can = ['files'];
    expect(way.can()).toBe(false);
    state.can = ['files', 'stores'];
    expect(way.can()).toBe(true);
    canChanged();
    expect(heard.mock.calls).toEqual([[null]]);
    stop();
    canChanged();
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe.each([['home', () => home(() => ({}))], ['away', () => door(() => ({}))]] as [string, () => Pick<ReturnType<typeof link>, 'emit' | 'listening' | 'state'> & { way: StoreTransport }][])('both (%s)', (_, make) => {
  test('news of a store, and whether there is a connection', () => {
    const { way, emit, state, listening } = make();
    const [news, up] = [vi.fn(), vi.fn()];
    const stops = [way.onNews(news), way.onUp(up)];
    emit('store', { id: idOf(1), revision: 3 });
    emit('store', { id: null, revision: 4 });
    emit('open', { revision: 1, role: 'use', looks: null });
    emit('lost', null);
    emit('unpaired', null);
    expect([news.mock.calls, up.mock.calls]).toEqual([[[idOf(1)], [null]], [[true], [false], [false]]]);
    state.up = false;
    expect(way.up()).toBe(false);
    for (const stop of stops) stop();
    expect(listening()).toBe(0);
  });

  test.each([null, 'no', { answers: 'no' }, { answers: [null, { id: 3 }, { id: idOf(1) }, { id: idOf(1), error: 'other' }, { id: idOf(1), mark: 'a', whole: true, entries: { a: { value: 1 } }, gone: [], may: true, now: 1 }] }])('an answer that makes no sense is none: %j', async (raw) => {
    const { way } = _ === 'home' ? home(() => raw) : door(() => raw);
    await expect(way.read([askOf(1)])).rejects.toMatchObject({ why: 'lost' });
    await expect(way.write(askOf(1), [])).rejects.toMatchObject({ why: 'lost' });
    await expect(way.list()).rejects.toMatchObject({ why: 'lost' });
  });

  test('a store that is not there is an answer', async () => {
    for (const error of ['none', 'gone', 'unreadable', 'missing']) {
      const raw = { answers: [{ id: idOf(1), error }], answer: { id: idOf(1), error } };
      const { way } = _ === 'home' ? home(() => raw) : door(() => raw);
      expect([await way.read([askOf(1)]), await way.write(askOf(1), [])]).toEqual([[{ id: idOf(1), error }], { id: idOf(1), error }]);
    }
  });
});
