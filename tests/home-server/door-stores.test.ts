import { createHash, randomBytes } from 'node:crypto';
import { describe, expect, test, vi } from 'vitest';
import { createDocuments } from '../../src/home-server/documents';
import { createDoor, DOOR_RATE, type DoorDeps } from '../../src/home-server/door';
import { createPairing } from '../../src/home-server/pairing';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import { DOOR_LIMITS, SHARED_FORMAT, STORES_ASKED } from '../../src/sync/protocol';
import { STORE_MAX, type PlacedStore, type StoreAnswer, type StoreAsk, type StoreOp } from '../../src/widgets/stores';
import { hubStores, storeId } from '../helpers/hub-stores';

// What widgets keep for a device away from home: it reads what stands on a dashboard, and changes only what the house lets
// be changed from outside. Whatever it writes, nothing on the hub is controlled by it.

const [LIST, NOTES] = [storeId(1), storeId(9)];
const list: StoreAsk = { id: LIST, widget: 'list' };
const notes: StoreAsk = { id: NOTES, widget: 'own:notes' };
const set = (key: string, value: unknown = 1, seen?: number): StoreOp => ({ set: key, value: value as never, ...(seen === undefined ? {} : { if: seen }) });
const atHome = { device: 'laptop', away: false };
type Whole = Extract<StoreAnswer, { mark: string }>;

async function house(more: Partial<DoorDeps> = {}) {
  const lists = Array.from({ length: 5 }, (_, n): PlacedStore => ({ id: storeId(n + 1), widget: 'list', title: `List ${n + 1}`, boards: 1 }));
  const { stores, placed, rights } = await hubStores([...lists, { id: NOTES, widget: 'own:notes', title: 'Notes', boards: 1 }]);
  rights['own:notes'] = { store: true, away: true };
  let now = 1_000_000;
  let away = 10_000_000;
  const pairing = createPairing({
    load: () => [], save: () => {}, now: () => now, token: () => randomBytes(32).toString('base64url'),
    code: () => '123456', awayCode: () => String((away += 1)), fingerprint: (token) => createHash('sha256').update(token).digest('hex'),
  });
  const layouts = createSharedLayouts({ load: () => undefined, save: () => {} });
  const documents = createDocuments({ layouts, looks: createSharedLooks({ load: () => undefined, save: () => {} }), widgets: createSharedWidgets({ load: () => undefined, save: () => {} }) });
  const door = createDoor({ pairing, documents, stores, now: () => now, boot: 'b-1', ...more });
  function phone(role: 'use' | 'edit' = 'use') {
    const made = pairing.redeemAway(pairing.openAwayCode(role).code, 'Phone');
    if (!made.ok) throw new Error('not paired');
    const ask = (call: string, body: Record<string, unknown> = {}) => door.handle({ call, token: made.token, ...body });
    const answerTo = async (question: Promise<Record<string, unknown>>): Promise<StoreAnswer> => {
      const answer = await question;
      expect(Object.keys(answer)).toEqual(['answer']);
      return answer['answer'] as StoreAnswer;
    };
    return {
      id: made.device.id, token: made.token, ask,
      write: (one: StoreAsk, ops: readonly StoreOp[]) => answerTo(ask('store-ops', { ...one, ops })) as Promise<Whole>,
      read: async (...asks: StoreAsk[]): Promise<StoreAnswer[]> => {
        const answer = await ask('stores', { of: asks });
        expect(Object.keys(answer)).toEqual(['answers']);
        return answer['answers'] as StoreAnswer[];
      },
    };
  }
  const values = (ask: StoreAsk = list): Record<string, unknown> => Object.fromEntries(Object.entries((stores.read(ask, atHome) as Whole).entries).map(([key, { value }]) => [key, value]));
  return { door, stores, placed, rights, pairing, layouts, phone, values, later: (ms: number) => { now += ms; } };
}

test('a session says that there are stores, and their number, which goes on with every change', async () => {
  const h = await house();
  const { ask } = h.phone();
  const before = await ask('session') as { revisions: { stores: number } };
  expect(before).toMatchObject({ can: ['stores', 'panel-full', 'pages'], revisions: { layouts: 0, looks: 0, rescue: 0, widgets: 0, stores: h.stores.revision() } });
  h.stores.write(list, [set('milk')], atHome);
  expect(await ask('session')).toMatchObject({ revisions: { stores: h.stores.revision() } });
  expect(h.stores.revision()).not.toBe(before.revisions.stores);
});

test('nothing without a pairing from outside, and nothing after it went', async () => {
  const h = await house();
  h.stores.write(list, [set('milk')], atHome);
  const home = h.pairing.redeem(h.pairing.newCode('edit').code, 'Tablet');
  if (!home.ok) throw new Error('not paired');
  const gone = h.phone('edit');
  expect(await gone.ask('unpair')).toEqual({});
  for (const token of ['nonsense', undefined, home.token, gone.token]) {
    for (const [call, body] of [['stores', {}], ['stores', { of: [list] }], ['store-ops', { ...list, ops: [set('milk', 2)] }], ['store-ops', { manage: { remove: LIST } }]] as const) {
      expect([call, await h.door.handle({ call, token, ...body })]).toEqual([call, { error: 'not-paired' }]);
    }
  }
  expect(h.values()).toEqual({ milk: 1 });
});

test('a phone reads and changes a list, also one that may only use the dashboard, and hears what it made itself', async () => {
  const h = await house();
  const [phone, other] = [h.phone('use'), h.phone('edit')];
  h.stores.write(list, [set('milk', 'Milk')], atHome);
  const first = await phone.write(list, [set('bread', 'Bread')]);
  expect(first).toEqual({
    id: LIST, mark: expect.any(String), whole: true, gone: [], may: true, now: expect.any(Number), results: ['ok'],
    entries: { milk: { value: 'Milk', rev: expect.any(Number), made: expect.any(Number), at: expect.any(Number) }, bread: { value: 'Bread', rev: expect.any(Number), made: expect.any(Number), at: expect.any(Number), own: true } },
  });
  expect((await other.write(list, [{ remove: 'milk' }])).results).toEqual(['ok']);
  expect(await phone.read({ ...list, mark: first.mark })).toMatchObject([{ whole: false, entries: {}, gone: ['milk'] }]);
  expect((await phone.write({ ...list, mark: first.mark }, [set('bread', 'Old', 1)])).results).toEqual(['conflict']);
  expect(h.values()).toEqual({ bread: 'Bread' });
});

test('the list of stores is of those on a dashboard, without who made what', async () => {
  const h = await house();
  const phone = h.phone();
  await phone.write(list, [set('milk')]);
  h.stores.write(notes, [set('note')], atHome);
  h.placed.pop();
  const answer = await phone.ask('stores');
  expect(answer).toEqual({ stores: [{ id: LIST, widget: 'list', name: 'List 1', bytes: expect.any(Number), changed: expect.any(Number), boards: 1, away: true, saved: expect.stringMatching(/^boot:\d+$/) }] });
  expect(h.stores.infos()).toHaveLength(2);
  expect(JSON.stringify([answer, await phone.read(list)])).not.toContain(phone.id);
});

describe('what a device away may not change it still reads', () => {
  test('a store that stands on no dashboard is not there at all', async () => {
    const h = await house();
    const phone = h.phone('edit');
    await phone.write(list, [set('milk')]);
    const [mine] = h.placed.splice(0, 1);
    expect([await phone.write(list, [set('milk', 2)]), await phone.read(list)]).toEqual([{ id: LIST, error: 'none' }, [{ id: LIST, error: 'none' }]]);
    h.placed.push(mine!);
    expect(h.values()).toEqual({ milk: 1 });
    // nor for another widget that names it
    expect(await phone.write({ ...list, widget: 'own:notes' }, [set('milk', 2)])).toEqual({ id: LIST, error: 'none' });
    expect(h.values()).toEqual({ milk: 1 });
  });

  test('a store that is switched off for outside', async () => {
    const h = await house();
    const phone = h.phone('edit');
    await phone.write(list, [set('milk')]);
    expect(h.stores.manage({ away: LIST, widget: 'list', on: false })).toBe('ok');
    const no = await phone.write(list, [set('milk', 2), set('bread')]);
    expect(no).toMatchObject({ may: false, entries: { milk: { value: 1 } } });
    expect(no).not.toHaveProperty('results');
    expect(await phone.read(list)).toMatchObject([{ may: false, entries: { milk: { value: 1 } } }]);
    expect(h.values()).toEqual({ milk: 1 });
    h.stores.manage({ away: LIST, widget: 'list', on: true });
    expect(await phone.write(list, [set('milk', 2)])).toMatchObject({ may: true, results: ['ok'] });
  });

  test('a store of a widget without the right for it, also when it was switched on', async () => {
    const h = await house();
    const phone = h.phone('edit');
    h.stores.write(notes, [set('note')], atHome);
    // an own widget begins with it off
    expect(await phone.write(notes, [set('note', 2)])).toMatchObject({ may: false, entries: { note: { value: 1 } } });
    h.stores.manage({ away: NOTES, widget: 'own:notes', on: true });
    expect(await phone.write(notes, [set('note', 2)])).toMatchObject({ may: true, results: ['ok'] });
    h.rights['own:notes'] = { store: true, away: false };
    expect(await phone.write(notes, [set('note', 3)])).toMatchObject({ may: false, entries: { note: { value: 2 } } });
    expect(await phone.read(notes)).toMatchObject([{ may: false }]);
    h.rights['own:notes'] = { store: false, away: false };
    expect([await phone.write(notes, [set('note', 3)]), await phone.read(notes)]).toEqual([{ id: NOTES, error: 'none' }, [{ id: NOTES, error: 'none' }]]);
    h.rights['own:notes'] = { store: true, away: true };
    expect(h.values(notes)).toEqual({ note: 2 });
  });

  test('more than 16 kB at once, in bytes', async () => {
    const h = await house();
    const phone = h.phone();
    const bodyOf = (fill: string) => ({ ...list, ops: [set('a', 'x'.repeat(8100)), set('b', fill)] });
    const around = JSON.stringify({ call: 'store-ops', token: phone.token, ...bodyOf('') }).length;
    const room = DOOR_LIMITS.storeOps - around;
    expect(await phone.ask('store-ops', bodyOf('x'.repeat(room + 1)))).toEqual({ error: 'too-big' });
    expect(await phone.ask('store-ops', bodyOf('€'.repeat(Math.ceil(room / 3) + 1)))).toEqual({ error: 'too-big' });
    expect(h.stores.infos()).toEqual([]);
    expect(await phone.ask('store-ops', bodyOf('x'.repeat(room)))).toMatchObject({ answer: { results: ['ok', 'ok'] } });
  });

  test('more than sixty times a minute, right or wrong', async () => {
    const h = await house();
    const [phone, other] = [h.phone(), h.phone()];
    expect(await phone.ask('store-ops', {})).toEqual({ error: 'bad' });
    expect(await phone.ask('store-ops', { ...list, ops: [set('milk', 'x'.repeat(DOOR_LIMITS.storeOps))] })).toEqual({ error: 'too-big' });
    for (let n = 2; n < 60; n += 1) expect((await phone.write(list, [set('milk', n)])).results).toEqual(['ok']);
    expect(await phone.ask('store-ops', { ...list, ops: [set('milk', 'no')] })).toEqual({ error: 'busy' });
    expect(h.values()).toEqual({ milk: 59 });
    expect(await phone.read(list)).toMatchObject([{ entries: { milk: { value: 59 } } }]);
    expect((await other.write(list, [set('milk', 'other')])).results).toEqual(['ok']);
    h.later(60_001);
    expect((await phone.write(list, [set('milk', 'yes')])).results).toEqual(['ok']);
  });
});

test('taking a store away, putting it back and what may be done with it is only for at home, whatever is asked', async () => {
  const h = await house();
  h.stores.write(list, [set('milk')], atHome);
  h.stores.write(notes, [set('note')], atHome);
  // both are on the disk by then: how far they are is in the list too
  await new Promise((done) => { setImmediate(done); });
  const before = [h.stores.infos(), h.stores.revision()];
  for (const { ask } of [h.phone('edit'), h.phone('use')]) {
    for (const manage of [{ remove: LIST }, { restore: LIST }, { away: NOTES, widget: 'own:notes', on: true }, { open: LIST }, { close: 'own:notes' }, null, 'nonsense', { remove: 'x'.repeat(DOOR_LIMITS.storeOps) }]) {
      expect(await ask('store-ops', { manage })).toEqual({ error: 'at-home' });
      expect(await ask('store-ops', { manage, ...list, ops: [set('milk', 2)], format: SHARED_FORMAT })).toEqual({ error: 'at-home' });
    }
  }
  expect([h.stores.infos(), h.stores.revision()]).toEqual(before);
  expect(h.values()).toEqual({ milk: 1 });
});

test('the shape of the shared documents says nothing of what widgets keep', async () => {
  const h = await house();
  const { ask } = h.phone('edit');
  for (const format of [SHARED_FORMAT, SHARED_FORMAT - 1, SHARED_FORMAT + 1, undefined]) {
    expect(await ask('store-ops', { ...list, ops: [set('milk', format ?? 0)], format })).toMatchObject({ answer: { results: ['ok'] } });
    expect(await ask('stores', { of: [list], format })).toMatchObject({ answers: [{ entries: { milk: { value: format ?? 0 } } }] });
  }
  expect(await ask('put-layouts', { base: 0, layouts: {} })).toEqual({ error: 'format' });
});

describe('one question never has the hub send very much', () => {
  test(`no more than ${STORES_ASKED.door} stores; the same question twice counts once`, async () => {
    const h = await house();
    const { ask, read } = h.phone();
    const asks = Array.from({ length: 5 }, (_, n): StoreAsk => ({ id: storeId(n + 1), widget: 'list' }));
    const four = asks.slice(0, 4);
    expect((await read(...four, four[0]!, { ...four[3]! })).map(({ id }) => id)).toEqual(four.map(({ id }) => id));
    expect(await ask('stores', { of: asks })).toEqual({ error: 'bad' });
    expect(await read()).toEqual([]);
    for (const of of [null, {}, 'x', [null], [{}], [{ ...list, id: 'milk' }], [{ ...list, widget: 7 }], [{ ...list, mark: 'x'.repeat(65) }]]) expect([of, await ask('stores', { of })]).toEqual([of, { error: 'bad' }]);
    expect(await ask('stores', { of: Array.from({ length: 200 }, () => list) })).toEqual({ error: 'too-big' });
  });

  /** A list of 64 kB in as many keys as it may have, all of them made by one device. */
  const fill = (h: Awaited<ReturnType<typeof house>>, ask: StoreAsk, device: string): void => {
    const keys = Array.from({ length: STORE_MAX.keys }, (_, n) => `item:${String(n).padStart(3, '0')}`);
    const each = Math.floor(STORE_MAX.bytes / keys.length) - JSON.stringify(keys[0]).length - 2;
    const answer = h.stores.write(ask, keys.map((key) => set(key, 'x'.repeat(each))), { device, away: false }) as Whole;
    expect(new Set(answer.results)).toEqual(new Set(['ok']));
  };

  test('four full lists fit in one answer', async () => {
    const h = await house();
    const phone = h.phone();
    const asks = Array.from({ length: 4 }, (_, n): StoreAsk => ({ id: storeId(n + 1), widget: 'list' }));
    for (const ask of asks) fill(h, ask, phone.id);
    const answers = await phone.read(...asks) as Whole[];
    expect(answers.map(({ entries }) => Object.keys(entries).length)).toEqual([500, 500, 500, 500]);
    const size = Buffer.byteLength(JSON.stringify({ answers }));
    expect([size > 4 * STORE_MAX.bytes, size <= DOOR_LIMITS.file]).toEqual([true, true]);
  });

  test('also when more went from them than they hold: then it is all that is there', async () => {
    const h = await house();
    const phone = h.phone();
    const asks = Array.from({ length: 4 }, (_, n): StoreAsk => ({ id: storeId(n + 1), widget: 'list' }));
    for (const ask of asks) h.stores.write(ask, [set('first')], atHome);
    const marked = (await phone.read(...asks) as Whole[]).map(({ mark }, n) => ({ ...asks[n]!, mark }));
    for (const ask of asks) {
      for (const half of [0, 1]) {
        const names = Array.from({ length: 249 }, (_, n) => `${half}${String(n).padStart(3, '0')}`.padEnd(4 + 120, '\u{1F95B}'));
        expect(new Set((h.stores.write(ask, names.map((name) => set(name)), atHome) as Whole).results)).toEqual(new Set(['ok']));
        h.stores.write(ask, names.map((remove) => ({ remove })), atHome);
      }
      h.stores.write(ask, [{ remove: 'first' }], atHome);
      fill(h, ask, phone.id);
    }
    const answers = await phone.read(...marked) as Whole[];
    expect(Buffer.byteLength(JSON.stringify({ answers }))).toBeLessThanOrEqual(DOOR_LIMITS.file);
    expect(answers.map(({ whole, gone, entries }) => [whole, gone.length, Object.keys(entries).length])).toEqual(Array.from({ length: 4 }, () => [true, 0, 500]));
    // one alone fits, and says what went
    expect(await phone.read(marked[0]!)).toMatchObject([{ whole: false, gone: { length: 499 } }]);
  });

  test('an answer in which nothing changed is less than 1 kB, however much there is', async () => {
    const h = await house();
    const phone = h.phone();
    const asks = Array.from({ length: 4 }, (_, n): StoreAsk => ({ id: storeId(n + 1), widget: 'list' }));
    for (const ask of asks) fill(h, ask, phone.id);
    const marked = (await phone.read(...asks) as Whole[]).map(({ mark }, n) => ({ ...asks[n]!, mark }));
    const answers = await phone.read(...marked);
    expect(answers).toMatchObject(marked.map(({ id, mark }) => ({ id, mark, whole: false, entries: {}, gone: [] })));
    expect(Buffer.byteLength(JSON.stringify({ answers }))).toBeLessThan(1024);
  });
});

test('reading, changing and everything else each have a limit of their own', async () => {
  expect(DOOR_RATE).toMatchObject({ stores: 60, storeOps: 60 });
  const h = await house();
  const { ask } = h.phone('edit');
  const questions: [string, Record<string, unknown>][] = [
    ['stores', { of: [list] }], ['store-ops', { ...list, ops: [] }], ['session', {}], ['put-layouts', { format: SHARED_FORMAT, base: -1, layouts: {} }],
  ];
  const isBusy = async ([call, body]: (typeof questions)[number]): Promise<boolean> => (await ask(call, body))['error'] === 'busy';
  for (const full of questions) {
    let fine = 0;
    // a limit that is not there ends here too
    while (fine < 500 && !await isBusy(full)) fine += 1;
    expect([full[0], fine < 500]).toEqual([full[0], true]);
    if (full[0].startsWith('store')) expect([full[0], fine]).toEqual([full[0], 60]);
    // saving a dashboard counts for the device too, so that one is asked once
    for (const other of questions) if (other !== full && !(full[0] === 'session' && other[0] === 'put-layouts')) expect([full[0], other[0], await isBusy(other)]).toEqual([full[0], other[0], false]);
    h.later(60_001);
  }
});

test('a change through the door asks nothing of the hub, and has nothing on it controlled', async () => {
  const asked = vi.fn();
  const spies = (names: string[]) => Object.fromEntries(names.map((name) => [name, (...args: unknown[]) => { asked(name, ...args); return name === 'subscribe' ? () => {} : undefined; }]));
  const h = await house({ appWidgets: spies(['list', 'api']), appLive: spies(['want', 'drop']), calendars: spies(['read']), people: { homeyId: () => null, read: async () => { asked('people'); } } } as unknown as Partial<DoorDeps>);
  const { ask, write } = h.phone('edit');
  const layouts = JSON.stringify(h.layouts.get());
  // whatever a value says
  const orders = [set('onoff', true), set('light', { deviceId: 'device-1', capabilityId: 'onoff', value: true }), set('call', 'POST /api/control')];
  expect((await write(list, orders)).results).toEqual(['ok', 'ok', 'ok']);
  expect(await ask('store-ops', { ...list, ops: orders, deviceId: 'device-1', capabilityId: 'onoff', value: true, id: LIST, call: 'store-ops' })).toHaveProperty('answer');
  expect(asked).not.toHaveBeenCalled();
  expect(JSON.stringify(h.layouts.get())).toBe(layouts);
  // the door itself has nothing with which a store could be taken away
  expect(await ask('store-ops', { ...list, ops: orders })).toMatchObject({ answer: { gone: [], may: true } });
});

test('stores that fail are a no without a word of why', async () => {
  const fails = (): never => { throw new Error('milk in /userdata'); };
  const h = await house({ stores: { read: fails, write: fails, infos: fails, revision: () => 1 } });
  const { ask } = h.phone();
  for (const [call, body] of [['stores', {}], ['stores', { of: [list] }], ['store-ops', { ...list, ops: [] }]] as const) expect(await ask(call, body)).toEqual({ error: 'bad' });
});
