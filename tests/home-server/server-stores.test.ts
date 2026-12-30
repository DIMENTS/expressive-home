import { createHash, randomBytes } from 'node:crypto';
import { request as httpRequest, type ClientRequest, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, test } from 'vitest';
import { createButtons } from '../../src/home-server/buttons';
import { createFlowKey } from '../../src/home-server/flow-key';
import { createHubLink } from '../../src/home-server/hub-link';
import { createNight } from '../../src/home-server/night';
import { createPairing } from '../../src/home-server/pairing';
import { createHomeServer } from '../../src/home-server/server';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import type { WidgetStores } from '../../src/home-server/widget-stores';
import { STORES_ASKED } from '../../src/sync/protocol';
import { memoryDisk } from '../../src/storage/page-disk';
import { createStoreClient } from '../../src/widgets/store-client';
import { createHomeStores } from '../../src/widgets/store-hub';
import { STORE_MAX, type StoreAnswer, type StoreAsk, type StoreInfo, type StoreManage, type StoreOp } from '../../src/widgets/stores';
import { fakeHub, HOMEY_ID } from '../helpers/fake-hub';
import { quickestOf } from '../helpers/busy-for';
import { hubStores, storeId } from '../helpers/hub-stores';
import { liveStream, received, socketsOf } from '../helpers/live-stream';
import { until } from '../helpers/until';
import { bed, closeBeds, device as pageOf } from '../served/bed';

// What widgets keep, at home: every paired device reads and changes it, only one that may arrange takes a store away or says
// what may be done with it, and every page hears at once in which store something changed.

const cleanup: (() => unknown)[] = [];
afterEach(async () => { await closeBeds(); for (const act of cleanup.splice(0).reverse()) await act(); });

const [LIST, SHOP, NOTES] = [storeId(1), storeId(2), storeId(3)];
const list: StoreAsk = { id: LIST, widget: 'list' };
const shop: StoreAsk = { id: SHOP, widget: 'list' };
const placedHere = () => [
  { id: LIST, widget: 'list', title: 'Groceries', boards: 2 }, { id: SHOP, widget: 'list', title: 'Shop', boards: 1 }, { id: NOTES, widget: 'own:notes', title: 'Notes', boards: 1 },
];
const set = (key: string, value: unknown = 1, seen?: number): StoreOp => ({ set: key, value: value as never, ...(seen === undefined ? {} : { if: seen }) });
const asking = (asks: unknown): string => `/api/stores?${new URLSearchParams({ of: typeof asks === 'string' ? asks : JSON.stringify(asks) }).toString()}`;

interface Answer { status: number; body: Record<string, unknown> }
type Whole = Extract<StoreAnswer, { mark: string }>;
const only = ({ status, body }: Answer): Whole => {
  expect([status, Object.keys(body)]).toEqual([200, ['answer']]);
  return body['answer'] as Whole;
};
const valuesOf = ({ entries }: Whole): Record<string, unknown> => Object.fromEntries(Object.entries(entries).map(([key, { value }]) => [key, value]));

/** `over`: other stores over the real ones; null: a hub without stores. */
async function home(over: ((real: WidgetStores) => Omit<WidgetStores, 'ready'>) | null = (real) => real) {
  const { stores, placed, rights } = await hubStores(placedHere());
  rights['own:notes'] = { store: true, away: false };
  const clock = { now: 1_000_000 };
  const hub = createHubLink({ createClient: async () => fakeHub(), setTimeout: () => 0, clearTimeout: () => {}, now: () => 0 });
  let codes = 100_000;
  const pairing = createPairing({
    load: () => [], save: () => {}, now: () => Date.now(), token: () => randomBytes(32).toString('base64url'),
    code: () => String((codes += 1)), awayCode: () => '12345678', fingerprint: (token) => createHash('sha256').update(token).digest('hex'),
  });
  const server = createHomeServer({
    pairing, hub, ...(over ? { stores: over(stores) } : {}),
    layouts: createSharedLayouts({ load: () => undefined, save: () => {} }), looks: createSharedLooks({ load: () => undefined, save: () => {} }), widgets: createSharedWidgets({ load: () => undefined, save: () => {} }),
    night: createNight({ load: () => undefined, save: () => {}, now: () => 0 }), flowKey: createFlowKey({ load: () => undefined, save: () => {}, request: async () => ({ status: 200, body: {} }) }),
    buttons: createButtons({ load: () => undefined, save: () => {}, card: null, flows: () => [], setTimeout: () => 0, clearTimeout: () => {}, now: () => 0 }),
    build: () => 'abc', homeyId: () => HOMEY_ID, setInterval: () => 0, clearInterval: () => {}, file: async () => null, now: () => clock.now,
  });
  cleanup.push(() => server.close());
  const sockets = socketsOf(server.server);
  await new Promise<void>((done) => { server.server.listen(0, '127.0.0.1', done); });
  const { port } = server.server.address() as AddressInfo;
  const host = `127.0.0.1:${port}`;

  function open(method: string, path: string, headers: Record<string, string> = {}): { sending: ClientRequest; answer: Promise<IncomingMessage> } {
    const sending = httpRequest({ host: '127.0.0.1', port, method, path, headers: { host, ...(method === 'GET' ? {} : { origin: `http://${host}`, 'content-type': 'application/json' }), ...headers } });
    const answer = new Promise<IncomingMessage>((done, fail) => { sending.on('response', done); sending.on('error', fail); });
    answer.catch(() => {});
    return { sending, answer };
  }
  async function read(response: IncomingMessage): Promise<Answer> {
    const parts: Buffer[] = [];
    for await (const part of response) parts.push(part as Buffer);
    return { status: response.statusCode!, body: JSON.parse(Buffer.concat(parts).toString('utf8')) as Record<string, unknown> };
  }
  async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answer> {
    const { sending, answer } = open(method, path, headers);
    sending.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
    return read(await answer);
  }
  /** A device of this house, with what it asks. */
  function device(role: 'use' | 'edit' = 'use') {
    const made = pairing.redeem(pairing.newCode(role).code, 'Tablet');
    if (!made.ok) throw new Error('not paired');
    const cookie = `mh_device=${made.token}`;
    const as = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => call(method, path, body, { cookie, ...headers });
    return {
      id: made.device.id, cookie, as, gone: () => { pairing.remove(made.device.id); },
      write: (ask: StoreAsk, ops: unknown) => as('POST', '/api/stores', { ...ask, ops }),
      manage: (manage: unknown) => as('POST', '/api/stores', { manage }),
      read: async (...asks: unknown[]): Promise<StoreAnswer[]> => {
        const { status, body } = await as('GET', asking(asks));
        expect([status, Object.keys(body)]).toEqual([200, ['answers']]);
        return body['answers'] as StoreAnswer[];
      },
      /** What it sends arrives in two parts: `rest` sends the second and gives the answer. */
      async half(body: unknown): Promise<() => Promise<Answer>> {
        const text = JSON.stringify(body);
        const { sending, answer } = open('POST', '/api/stores', { cookie, 'content-length': String(Buffer.byteLength(text)) });
        sending.write(text.slice(0, 10));
        await received(sockets, sending);
        return async () => { sending.end(text.slice(10)); return read(await answer); };
      },
    };
  }
  const listen = (cookie: string) => liveStream(server.server, cookie);
  const values = (ask: StoreAsk = list): Record<string, unknown> => valuesOf(stores.read(ask, { device: 'the hub', away: false }) as Whole);
  return { stores, placed, pairing, server, clock, host, call, device, listen, values };
}

describe('who may do what', () => {
  test('every paired device reads and changes, and hears which it made itself but not who made the rest', async () => {
    const h = await home();
    const [phone, tablet] = [h.device('use'), h.device('edit')];
    expect(await phone.read(list)).toEqual([{ id: LIST, mark: expect.any(String), whole: true, entries: {}, gone: [], may: true, now: expect.any(Number) }]);
    const first = only(await phone.write(list, [set('milk', 'Milk'), set('bread', 'Bread')]));
    expect(first).toMatchObject({ id: LIST, whole: true, results: ['ok', 'ok'], may: true, entries: { milk: { value: 'Milk', own: true }, bread: { value: 'Bread', own: true } } });
    expect(only(await tablet.write(list, [set('eggs', 'Eggs')])).results).toEqual(['ok']);

    // what changed since the last answer comes along with the answer to a change
    const next = only(await phone.write({ ...list, mark: first.mark }, [{ remove: 'bread' }, set('milk', 'Oat milk', 0)]));
    expect(next).toMatchObject({ whole: false, results: ['ok', 'conflict'], gone: ['bread'], entries: { eggs: { value: 'Eggs' } } });
    expect(Object.keys(next.entries)).toEqual(['eggs']);
    expect(next.entries['eggs']).not.toHaveProperty('own');
    expect(await tablet.read({ ...list, mark: next.mark })).toEqual([{ ...next, entries: {}, gone: [], now: expect.any(Number), results: undefined }]);
    expect(h.values()).toEqual({ milk: 'Milk', eggs: 'Eggs' });

    const all = await phone.as('GET', '/api/stores');
    expect([all.status, all.body]).toEqual([200, { stores: h.stores.infos() }]);
    expect(all.body['stores']).toMatchObject([{ id: LIST, widget: 'list', name: 'Groceries', boards: 2, away: true }]);
    for (const { id } of [phone, tablet]) expect(JSON.stringify([first, next, all.body])).not.toContain(id);
  });

  test('taking away, putting back and what may be done with a store: only with the right to arrange', async () => {
    const h = await home();
    const [use, edit] = [h.device('use'), h.device('edit')];
    await use.write(list, [set('milk')]);
    await use.write({ id: NOTES, widget: 'own:notes' }, [set('note')]);
    const before = h.stores.infos();
    const ops: StoreManage[] = [{ remove: LIST }, { restore: LIST }, { away: LIST, widget: 'list', on: false }, { open: LIST }, { close: 'own:notes' }];
    for (const op of ops) expect([op, await use.manage(op)]).toEqual([op, { status: 403, body: { error: 'use-only' } }]);
    expect(h.stores.infos()).toEqual(before);

    const infoOf = async (op: StoreManage, id = LIST): Promise<StoreInfo> => {
      const { status, body } = await edit.manage(op);
      expect([status, body]).toEqual([200, { stores: h.stores.infos() }]);
      return (body['stores'] as StoreInfo[]).find((info) => info.id === id)!;
    };
    expect((await infoOf({ remove: LIST })).removed).toEqual(expect.any(Number));
    expect(await use.read(list)).toEqual([{ id: LIST, error: 'gone' }]);
    expect(await infoOf({ restore: LIST })).not.toHaveProperty('removed');
    expect((await infoOf({ away: LIST, widget: 'list', on: false })).away).toBe(false);
    expect((await infoOf({ close: 'own:notes' }, NOTES)).closed).toBe(true);
    expect(await infoOf({ open: NOTES }, NOTES)).not.toHaveProperty('closed');
    expect(h.values()).toEqual({ milk: 1 });
  });

  test('a store that is switched off for outside goes on at home, for every device', async () => {
    const h = await home();
    const [use, edit] = [h.device('use'), h.device('edit')];
    await use.write(list, [set('milk')]);
    expect((await edit.manage({ away: LIST, widget: 'list', on: false })).status).toBe(200);
    // an own widget without the right for it begins with it off
    const notes: StoreAsk = { id: NOTES, widget: 'own:notes' };
    for (const [n, { read, write }] of [use, edit].entries()) {
      for (const ask of [list, notes]) {
        expect([ask.id, only(await write(ask, [set('bread', n)]))]).toMatchObject([ask.id, { may: true, results: ['ok'] }]);
        expect([ask.id, await read(ask)]).toMatchObject([ask.id, [{ may: true, entries: { bread: { value: n } } }]]);
      }
    }
    expect(h.stores.infos()).toMatchObject([{ id: LIST, away: false }, { id: NOTES, away: false }]);
  });

  test('what cannot be done with a store is refused, as in a browser without a hub', async () => {
    const h = await home();
    const edit = h.device('edit');
    // no such store, and a widget whose stores never change away from home
    for (const op of [{ remove: LIST }, { restore: SHOP }, { open: SHOP }, { away: NOTES, widget: 'own:notes', on: true }]) {
      expect([op, await edit.manage(op)]).toEqual([op, { status: 403, body: { error: 'none' } }]);
    }
    expect(h.stores.infos()).toEqual([]);
  });

  test('without a pairing of home there is nothing, also not with one from outside', async () => {
    const h = await home();
    await h.device().write(list, [set('milk')]);
    const phone = h.pairing.redeemAway(h.pairing.openAwayCode('edit').code, 'Phone');
    if (!phone.ok) throw new Error('not paired');
    const before = [h.stores.infos(), h.values()];
    for (const cookie of ['', 'mh_device=nonsense', `mh_device=${phone.token}`]) {
      for (const [method, path, body] of [
        ['GET', '/api/stores'], ['GET', asking([list])], ['GET', asking('nonsense')], ['POST', '/api/stores', { ...list, ops: [set('milk', 2)] }], ['POST', '/api/stores', { manage: { remove: LIST } }], ['POST', '/api/stores', {}],
      ] as const) {
        expect([path, body, await h.call(method, path, body, { cookie })]).toEqual([path, body, { status: 401, body: { error: 'not-paired' } }]);
      }
    }
    expect([h.stores.infos(), h.values()]).toEqual(before);
  });

  test('a device that was taken away, or lost its right, while it was sending changes nothing', async () => {
    const h = await home();
    const [one, two, three] = [h.device('edit'), h.device('edit'), h.device('edit')];
    await one.write(list, [set('milk')]);
    const [change, manage, lost] = [await one.half({ ...list, ops: [set('milk', 2)] }), await two.half({ manage: { remove: LIST } }), await three.half({ manage: { remove: LIST } })];
    one.gone();
    two.gone();
    h.pairing.setRole(three.id, 'use');
    const gone = { status: 401, body: { error: 'not-paired' } };
    expect([await change(), await manage(), await lost()]).toEqual([gone, gone, { status: 403, body: { error: 'use-only' } }]);
    expect(h.values()).toEqual({ milk: 1 });
    expect(h.stores.infos()[0]).not.toHaveProperty('removed');
  });
});

describe('what a question may hold', () => {
  test(`no more than ${STORES_ASKED.home} stores in one question; the same question twice counts once`, async () => {
    const h = await home();
    const { as, read } = h.device();
    const asks = Array.from({ length: STORES_ASKED.home }, (_, n) => ({ id: storeId(n + 1), widget: 'list' }));
    const answers = await read(...asks, asks[0], { ...asks[1] });
    expect(answers.map(({ id }) => id)).toEqual(asks.map(({ id }) => id));
    expect(answers.map((answer) => ('error' in answer ? answer.error : 'read'))).toEqual(['read', 'read', ...Array.from({ length: 8 }, () => 'none')]);
    expect(await as('GET', asking([...asks, { id: storeId(11), widget: 'list' }]))).toEqual({ status: 400, body: { error: 'bad' } });
    expect(await read()).toEqual([]);
  });

  const wrong: [string, unknown][] = [
    ['no store', {}], ['nothing', null], ['a number for a store', { ...list, id: 1 }], ['another kind of mark', { ...list, id: 'milk' }], ['capitals', { ...list, id: 'A'.repeat(32) }], ['no widget', { id: LIST }],
    ['a widget that cannot be', { ...list, widget: 'x' }], ['a very long widget', { ...list, widget: `own:${'x'.repeat(4000)}` }], ['a number for the place', { ...list, mark: 1 }], ['a very long place', { ...list, mark: '1'.repeat(65) }],
    ['to begin again as a word', { ...list, anew: 'yes' }],
  ];
  test.each(wrong)('a question about %s is no question', async (_, ask) => {
    const h = await home();
    const { as } = h.device('edit');
    const bad = { status: 400, body: { error: 'bad' } };
    expect(await as('GET', asking([list, ask]))).toEqual(bad);
    if (ask !== null) expect(await as('POST', '/api/stores', { ...ask as object, ops: [set('milk')] })).toEqual(bad);
    expect(h.stores.infos()).toEqual([]);
  });

  test.each([['nothing', undefined], ['no list', {}], ['a change of nothing', [{}]], ['a key that is not one', [set('')]], ['too many', Array.from({ length: STORE_MAX.ops + 1 }, () => set('milk'))]])('a change with %s changes nothing', async (_, ops) => {
    const h = await home();
    expect(await h.device().write(list, ops)).toEqual({ status: 400, body: { error: 'bad' } });
    expect(h.stores.infos()).toEqual([]);
  });

  test.each<[string, unknown]>([
    ['nothing', null], ['no word it knows', { drop: LIST }], ['two at once', { remove: LIST, restore: LIST }], ['no store', { remove: 'milk' }], ['away without a widget', { away: LIST, on: true }], ['away without on or off', { away: LIST, widget: 'list' }],
    ['every list of the house', { close: 'list' }], ['something that is no widget', { close: 'own:' }],
  ])('%s is nothing to do with a store', async (_, op) => {
    const h = await home();
    const edit = h.device('edit');
    await edit.write(list, [set('milk')]);
    const before = h.stores.infos();
    expect(await edit.manage(op)).toEqual({ status: 400, body: { error: 'bad' } });
    expect(h.stores.infos()).toEqual(before);
  });

  test('what is asked is no list of stores', async () => {
    const h = await home();
    const { as } = h.device();
    for (const of of ['', 'nonsense', '{}', 'null', '"x"', '[1]']) expect([of, await as('GET', asking(of))]).toEqual([of, { status: 400, body: { error: 'bad' } }]);
  });

  test('only a page of the server itself, with JSON up to 512 kB', async () => {
    const h = await home();
    const { as, write } = h.device();
    for (const origin of ['http://evil.example', 'null']) expect(await as('POST', '/api/stores', { ...list, ops: [set('milk')] }, { origin })).toEqual({ status: 403, body: { error: 'origin' } });
    expect((await as('POST', '/api/stores', '{}', { 'content-type': 'text/plain' })).status).toBe(415);
    const [around, most] = [JSON.stringify({ ...list, ops: [], more: '' }).length, 512 * 1024];
    expect(await as('POST', '/api/stores', { ...list, ops: [], more: 'x'.repeat(most - around + 1) })).toEqual({ status: 413, body: { error: 'too-big' } });
    expect((await as('POST', '/api/stores', { ...list, ops: [], more: 'x'.repeat(most - around) })).status).toBe(200);
    // as much as one page sends at once
    expect(only(await write(list, Array.from({ length: 30 }, (_, n) => set(`item:${n}`, 'x'.repeat(8000))))).results).toEqual(Array.from({ length: 30 }, (_, n) => (n < 8 ? 'ok' : 'full')));
  });
});

test('a device changes a store twenty times on end, right or wrong, and after that once a second; another device or store is not held up', async () => {
  const h = await home();
  const [one, other] = [h.device(), h.device()];
  const often = { status: 429, body: { error: 'too-many' } };
  for (let n = 0; n < 19; n += 1) expect(only(await one.write(list, [set('milk', n)])).results).toEqual(['ok']);
  expect((await one.write(list, 'nonsense')).status).toBe(400);
  expect(await one.write(list, [set('milk', 'no')])).toEqual(often);
  expect(h.values()).toEqual({ milk: 18 });
  expect(only(await one.write(shop, [set('milk')])).results).toEqual(['ok']);
  expect(only(await other.write(list, [set('bread')])).results).toEqual(['ok']);
  // looking goes on
  expect(await one.read(list)).toMatchObject([{ entries: { milk: { value: 18 } } }]);
  expect((await one.as('GET', '/api/stores')).status).toBe(200);

  h.clock.now += 999;
  expect(await one.write(list, [set('milk', 'no')])).toEqual(often);
  for (let n = 0; n < 3; n += 1) {
    h.clock.now += 1000;
    expect((await one.write(list, [set('milk', n)])).status).toBe(200);
    expect(await one.write(list, [set('milk', 'no')])).toEqual(often);
  }
  // after a while without any it is twenty again, and no more
  h.clock.now += 3_600_000;
  for (let n = 0; n < 20; n += 1) expect((await one.write(list, [set('milk', n)])).status).toBe(200);
  expect(await one.write(list, [set('milk', 'no')])).toEqual(often);
  // a clock that is put back holds nobody up for that long
  h.clock.now -= 3_600_000;
  expect((await one.write(list, [set('milk', 'yes')])).status).toBe(200);
});

describe('news', () => {
  test('a page hears the number of the stores when it comes, and then in which store something changed', async () => {
    let listening = 0;
    const h = await home((real) => ({ ...real, subscribe: (listener) => { const stop = real.subscribe(listener); listening += 1; return () => { listening -= 1; stop(); }; } }));
    const [edit, use] = [h.device('edit'), h.device('use')];
    await edit.write(list, [set('milk')]);
    const start = h.stores.revision();
    const heard = [await h.listen(edit.cookie), await h.listen(use.cookie)];
    for (const { events } of heard) expect(events[0]).toEqual(['hello', expect.objectContaining({ stores: start })]);
    await use.write(shop, [set('nails')]);
    await edit.manage({ remove: LIST });
    // nothing changed, so there is no news
    await use.write(shop, [set('nails')]);
    await Promise.all(heard.map((stream) => stream.arrived()));
    for (const { events } of heard) expect(events.slice(1)).toEqual([['store', { id: SHOP, revision: start + 1 }], ['store', { id: LIST, revision: start + 2 }]]);
    // it stops with the server
    expect(listening).toBe(1);
    await h.server.close();
    expect(listening).toBe(0);
  });

  test('what one page writes stands on another within a second', async () => {
    const { stores } = await hubStores(placedHere());
    const b = await bed({ stores });
    const [a, other] = [pageOf(b), pageOf(b)];
    // Once both stand there, nothing that a page puts off for a second or longer is done any more: whatever still comes did not
    // wait for that, on a busy computer as well, and from the first change on.
    let ready = false;
    const open = async (page: ReturnType<typeof pageOf>) => {
      await page.pair('use');
      const client = createStoreClient({
        way: createHomeStores(page.link, () => true), disk: memoryDisk(), hub: HOMEY_ID, now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(() => { if (!ready || ms < 1000) fn(); }, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
        visible: () => true, onVisible: () => () => {},
      });
      cleanup.push(() => client.stop());
      const store = client.open('list', LIST);
      store.listen(() => {});
      await until('it is read', () => store.get().stand === 'ready', 4000);
      return store;
    };
    const [from, to] = [await open(a), await open(other)];
    ready = true;
    // time and again another text, as only another one says that it came
    let nth = 0;
    const there = await quickestOf(async () => {
      const text = `Milk ${nth += 1}`;
      expect(await from.change([set('milk', text)])).toEqual(['ok']);
      await until('the other page has it', () => to.get().entries.get('milk')?.value === text);
    }, 1000);
    expect(there).toBeLessThan(1000);
    expect([from.get().entries.get('milk')?.own, to.get().entries.get('milk')?.own]).toEqual([true, undefined]);
    // and the other way, while both go on
    const back = await quickestOf(async () => {
      const text = `Bread ${nth += 1}`;
      await to.change([{ remove: 'milk' }, set('bread', text)]);
      await until('it came back', () => from.get().entries.get('bread')?.value === text && !from.get().entries.has('milk'));
    }, 1000);
    expect(back).toBeLessThan(1000);
  });
});

test('a session names stores where there are any; without them there is no such address, and nothing is said of it', async () => {
  const there = await home();
  expect((await there.device().as('GET', '/api/session')).body).toMatchObject({ paired: true, can: ['widgets-2', 'stores', 'panel-full', 'faces', 'pages'] });
  const h = await home(null);
  const edit = h.device('edit');
  expect((await edit.as('GET', '/api/session')).body).toMatchObject({ paired: true, can: ['widgets-2', 'panel-full', 'faces', 'pages'] });
  for (const [method, path, body] of [['GET', '/api/stores'], ['GET', asking([list])], ['POST', '/api/stores', { ...list, ops: [] }], ['POST', '/api/stores', { manage: { remove: LIST } }]] as const) {
    expect([path, await edit.as(method, path, body)]).toEqual([path, { status: 404, body: { error: 'not-found' } }]);
  }
  const { events: [hello] } = await h.listen(edit.cookie);
  expect(hello![0]).toBe('hello');
  expect(hello![1]).not.toHaveProperty('stores');
});
