import { describe, expect, test } from 'vitest';
import { RequestError, type LinkEvents } from '../../src/served/link';
import { LOOKS_RETRY_MS, createLooksSync } from '../../src/served/looks-sync';
import type { ThemeFile } from '../../src/theme/look';
import { applyLookOps } from '../../src/theme/look-ops';
import { emptyLooksDoc, type LooksDoc } from '../../src/theme/looks-doc';
import { BY_LAMP, PAGE_BY_SKY } from '../helpers/live-themes';

const A = 't-aaaaaaaaaaaaaaaa';
const avond: ThemeFile = { format: 1, id: A, name: 'Avondlicht', maker: '', base: 'glas', seed: null, userSeed: true, knobs: {}, app: '' };

function bed(more: { away?: boolean } = {}) {
  const listeners: Record<string, ((value: unknown) => void)[]> = {};
  let hub: LooksDoc = emptyLooksDoc();
  let answer: 'ok' | 'use-only' | 'too-big' | 'offline' = 'ok';
  /** What of a change makes the hub say that it is too big. */
  let grows: readonly string[] = ['save'];
  const asked: string[] = [];
  const posted: unknown[][] = [];
  const timers: (() => void)[] = [];
  /** While it is there, what is read comes back only when it is let go: what the hub had when it was asked. */
  let gate: Promise<void> | null = null;
  const link = {
    on<K extends keyof LinkEvents>(type: K, listener: (value: LinkEvents[K]) => void) { (listeners[type] ??= []).push(listener as (value: unknown) => void); return () => {}; },
    async request(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<unknown> {
      asked.push(`${method} ${path}`);
      if (method === 'POST' && answer !== 'offline') posted.push((body as { ops: unknown[] }).ops);
      if (answer === 'offline') throw new TypeError('offline');
      if (method === 'GET') {
        const doc = hub;
        if (gate) await gate;
        return doc;
      }
      if (answer === 'use-only') throw new RequestError(403, { error: 'use-only' });
      if (answer === 'too-big' && (body as { ops: object[] }).ops.some((op) => grows.some((kind) => kind in op))) throw new RequestError(413, { error: 'too-big' });
      hub = { ...applyLookOps(hub, (body as { ops: [] }).ops), revision: hub.revision + 1 };
      return hub;
    },
  };
  const adopted: LooksDoc[] = [];
  let refusals = 0;
  let tooBig = 0;
  const sync = createLooksSync({
    link, adopt: (doc) => adopted.push(doc), refused: () => { refusals += 1; }, tooBig: () => { tooBig += 1; },
    setTimeout: (fn, ms) => { expect(ms).toBe(LOOKS_RETRY_MS); timers.push(fn); return timers.length; }, clearTimeout: () => {}, ...more,
  });
  const emit = <K extends keyof LinkEvents>(type: K, value: LinkEvents[K]) => { for (const listener of listeners[type] ?? []) listener(value); };
  const settle = () => new Promise((done) => { setTimeout(done, 0); });
  const slowReads = (): (() => void) => {
    let release: () => void = () => {};
    gate = new Promise((done) => { release = () => { gate = null; done(); }; });
    return release;
  };
  return { sync, emit, settle, asked, posted: () => posted, adopted, timers, slowReads, refusals: () => refusals, tooBig: () => tooBig, setAnswer: (next: typeof answer, what = grows) => { answer = next; grows = what; }, setHub: (doc: LooksDoc) => { hub = doc; } };
}

test('when the stream opens, the looks are read if the hub has another number than this page knows', async () => {
  const b = bed();
  b.setHub({ ...emptyLooksDoc(), revision: 3 });
  b.emit('open', { revision: 0, role: 'use', looks: 3 });
  await b.settle();
  expect(b.adopted.map((doc) => doc.revision)).toEqual([3]);
  b.emit('open', { revision: 0, role: 'use', looks: 3 });
  await b.settle();
  expect(b.asked).toEqual(['GET api/looks']);
});

test('a hub of 1.0.0, which knows no looks, is not asked for them', async () => {
  const b = bed();
  b.emit('open', { revision: 0, role: 'edit', looks: null });
  await b.settle();
  expect(b.asked).toEqual([]);
});

test('news from another device is read, a rescue with it', async () => {
  const b = bed();
  b.setHub({ ...emptyLooksDoc(), revision: 2, house: { theme: 'glas', seed: null, mode: 'dark' } });
  b.emit('looks', { revision: 2 });
  await b.settle();
  expect(b.adopted.at(-1)!.house.theme).toBe('glas');
  b.setHub({ ...emptyLooksDoc(), revision: 3, rescue: 1 });
  b.emit('looks', { revision: 3 });
  await b.settle();
  expect(b.adopted.at(-1)).toMatchObject({ revision: 3, rescue: 1 });
});

test('a stream that opens with a rescue this page did not see reads, also with the same number', async () => {
  const b = bed();
  b.setHub({ ...emptyLooksDoc(), revision: 4 });
  b.emit('open', { revision: 0, role: 'use', looks: 4, rescue: 0 });
  await b.settle();
  b.setHub({ ...emptyLooksDoc(), revision: 4, rescue: 1 });
  b.emit('open', { revision: 0, role: 'use', looks: 4, rescue: 1 });
  await b.settle();
  expect([b.asked, b.adopted.at(-1)!.rescue]).toEqual([['GET api/looks', 'GET api/looks'], 1]);
});

test('a change goes to the hub, and what the hub has afterwards is taken over', async () => {
  const b = bed();
  b.sync.send([{ save: avond }, { house: { theme: A, seed: null, mode: 'auto' } }]);
  await b.settle();
  expect(b.asked).toEqual(['POST api/looks']);
  expect(b.adopted.at(-1)).toMatchObject({ revision: 1, house: { theme: A }, themes: [avond] });
  expect(b.sync.pending()).toBe(0);
});

test('without a connection a change waits, stays shown, and goes when the stream is back', async () => {
  const b = bed();
  b.setAnswer('offline');
  b.sync.send([{ save: avond }]);
  await b.settle();
  expect(b.sync.pending()).toBe(1);
  b.setHub({ ...emptyLooksDoc(), revision: 5, house: { theme: 'helder', seed: null, mode: 'auto' } });
  b.setAnswer('ok');
  b.emit('looks', { revision: 5 });
  await b.settle();
  // what the hub has, with the change that waits on top
  expect(b.adopted.at(-1)).toMatchObject({ house: { theme: 'helder' }, themes: [avond] });
  b.emit('open', { revision: 0, role: 'edit', looks: 5 });
  await b.settle();
  expect([b.sync.pending(), b.adopted.at(-1)!.revision]).toEqual([0, 6]);
});

test('a change that fails is tried again after a while', async () => {
  const b = bed();
  b.setAnswer('offline');
  b.sync.send([{ save: avond }]);
  await b.settle();
  expect(b.timers).toHaveLength(1);
  b.setAnswer('ok');
  b.timers[0]!();
  await b.settle();
  expect(b.sync.pending()).toBe(0);
});

test('a device whose right was taken away: its changes are refused, it says so, and it takes over what the hub has', async () => {
  const b = bed();
  b.setAnswer('use-only');
  b.sync.send([{ save: avond }]);
  await b.settle();
  expect([b.sync.pending(), b.refusals(), b.asked]).toEqual([0, 1, ['POST api/looks', 'GET api/looks']]);
});

test('a theme that makes all themes together too big is dropped and told; what was sent with it still goes', async () => {
  const b = bed();
  b.emit('open', { revision: 0, role: 'edit', looks: 0, rescue: 0 });
  await b.settle();
  b.setAnswer('too-big');
  b.sync.send([{ save: avond }, { house: { mode: 'dark' } }]);
  await b.settle();
  b.setAnswer('ok');
  await b.settle();
  await b.settle();
  expect([b.sync.pending(), b.timers.length, b.refusals(), b.tooBig()]).toEqual([0, 0, 0, 1]);
  // what was sent with it still goes, without the theme that was too big
  expect(b.adopted.at(-1)!.house.mode).toBe('dark');
  expect(b.adopted.at(-1)!.themes).toEqual([]);
});

test('news that comes while the looks are being read is read after it', async () => {
  const b = bed();
  const release = b.slowReads();
  b.setHub({ ...emptyLooksDoc(), revision: 1 });
  b.emit('looks', { revision: 1 });
  await b.settle();
  b.setHub({ ...emptyLooksDoc(), revision: 2, house: { theme: 'glas', seed: null, mode: 'dark' } });
  b.emit('looks', { revision: 2 });
  await b.settle();
  release();
  await b.settle();
  expect(b.asked).toEqual(['GET api/looks', 'GET api/looks']);
  expect(b.adopted.at(-1)).toMatchObject({ revision: 2, house: { theme: 'glas' } });
});

test('an answer that was overtaken by a newer one is not shown', async () => {
  const b = bed();
  const release = b.slowReads();
  b.setHub({ ...emptyLooksDoc(), revision: 1 });
  b.emit('looks', { revision: 1 });
  await b.settle();
  b.sync.send([{ save: avond }]);
  await b.settle();
  expect(b.adopted.at(-1)).toMatchObject({ revision: 2, themes: [avond] });
  release();
  await b.settle();
  expect(b.adopted.map((doc) => doc.revision)).toEqual([2]);
});

test('a lower number with a rescue that was not seen yet still counts', async () => {
  const b = bed();
  b.setHub({ ...emptyLooksDoc(), revision: 5 });
  b.emit('looks', { revision: 5 });
  await b.settle();
  b.setHub({ ...emptyLooksDoc(), revision: 3, rescue: 1 });
  b.emit('looks', { revision: 3 });
  await b.settle();
  expect(b.adopted.map((doc) => [doc.revision, doc.rescue])).toEqual([[5, 0], [3, 1]]);
});

test('an app on the hub that began anew, with fewer changes than this page knows: what it has now is shown', async () => {
  const b = bed();
  b.setHub({ ...emptyLooksDoc(), revision: 7, house: { theme: 'glas', seed: null, mode: 'dark' } });
  b.emit('open', { revision: 0, role: 'edit', looks: 7, rescue: 0 });
  await b.settle();
  // an answer of before is still on its way when the stream opens anew
  const release = b.slowReads();
  b.emit('looks', { revision: 8 });
  await b.settle();
  b.setHub(emptyLooksDoc());
  b.emit('open', { revision: 0, role: 'edit', looks: 0, rescue: 0 });
  await b.settle();
  release();
  await b.settle();
  expect(b.adopted.at(-1)).toEqual(emptyLooksDoc());
});

test('the mark of a theme taken in always goes in a request of its own: a hub of 1.3 that refuses it keeps everything else', async () => {
  const b = bed();
  const bodies: unknown[][] = [];
  b.setAnswer('offline');
  b.sync.send([{ save: avond }]);
  b.sync.send([{ takenIn: { id: A, on: true } }]);
  b.sync.send([{ house: { theme: A } }]);
  await b.settle();
  b.setAnswer('ok');
  // the stream comes back: what waited goes, the mark apart from what came before and after it
  const posts = b.asked.length;
  b.emit('open', { revision: 0, role: 'edit', looks: 0 });
  await b.settle();
  await b.settle();
  await b.settle();
  bodies.push(...b.posted());
  expect(b.asked.length).toBeGreaterThan(posts);
  expect(bodies).toEqual([[{ save: avond }], [{ takenIn: { id: A, on: true } }], [{ house: { theme: A } }]]);
});

test.each([[true, 'other'], [undefined, 'house']] as const)('CSS that waits is shown as the hub will keep it: away from home (%s) it is %s', async (away, from) => {
  const b = bed(away ? { away } : {});
  b.setAnswer('offline');
  b.sync.send([{ save: avond }, { css: { id: A, text: '::part(tile) { border-radius: 0 }', from: 'house' } }]);
  await b.settle();
  // the hub cannot be told yet, and has news of its own
  b.setAnswer('ok');
  b.setHub({ ...emptyLooksDoc(), revision: 3 });
  b.emit('looks', { revision: 3 });
  await b.settle();
  expect(b.adopted.at(-1)).toMatchObject({ revision: 3, cssFrom: { [A]: from } });
});

test.each([
  ['a theme', { liveTheme: { id: A, live: PAGE_BY_SKY } }],
  ['the house', { liveHouse: { seed: BY_LAMP } }],
  ['CSS alone', { css: { id: A, text: '::part(tile) { color: red }', from: 'house' } }],
] as const)('what %s would follow or look like and is too big is dropped and told once, not sent again and again', async (_what, op) => {
  const b = bed();
  b.setHub({ ...emptyLooksDoc(), themes: [avond] });
  b.emit('open', { revision: 0, role: 'edit', looks: 0, rescue: 0 });
  await b.settle();
  b.setAnswer('too-big', ['liveTheme', 'liveHouse', 'css']);
  b.sync.send([op, { house: { mode: 'dark' } }]);
  for (let i = 0; i < 6; i += 1) await b.settle();
  expect([b.sync.pending(), b.timers.length, b.refusals()]).toEqual([0, 0, 0]);
  expect(b.posted().length).toBeLessThanOrEqual(2);
  expect(b.adopted.at(-1)!).not.toHaveProperty('live');
  expect(b.adopted.at(-1)!.themes).toEqual([avond]);
});

test('what a change makes a theme follow is shown at once and goes along with the theme', async () => {
  const b = bed();
  b.emit('open', { revision: 0, role: 'edit', looks: 0, rescue: 0 });
  await b.settle();
  const ops = [{ save: avond }, { liveTheme: { id: A, live: PAGE_BY_SKY } }, { house: { theme: A } }];
  b.sync.send(ops);
  await b.settle();
  expect(b.posted()).toEqual([ops]);
  expect(b.adopted.at(-1)).toMatchObject({ house: { theme: A }, themes: [avond], live: { themes: { [A]: PAGE_BY_SKY } } });
});

test.each([
  [{ seed: null }, { house: { south: true } }], [{ south: false }, { house: { seed: BY_LAMP } }], [{ seed: null, south: false }, undefined],
] as const)('%j of the house only takes something away, so it still gets through beside something that is too large', async (liveHouse, live) => {
  const b = bed();
  b.setHub({ ...emptyLooksDoc(), themes: [avond], live: { house: { seed: BY_LAMP, south: true } } });
  b.emit('open', { revision: 0, role: 'edit', looks: 0, rescue: 0 });
  await b.settle();
  b.setAnswer('too-big', ['liveTheme']);
  const large = { liveTheme: { id: A, live: PAGE_BY_SKY } };
  b.sync.send([{ liveHouse }, large]);
  for (let i = 0; i < 6; i += 1) await b.settle();
  expect(b.posted()).toEqual([[{ liveHouse }, large], [{ liveHouse }]]);
  expect(b.adopted.at(-1)!.live).toEqual(live);
});

const B = 't-bbbbbbbbbbbbbbbb';
const other: ThemeFile = { ...avond, id: B, name: 'Zee' };

test('what only takes something away gets through, also beside a theme that is too large', async () => {
  const b = bed();
  const css = { version: 1, text: '::part(tile) { color: red }' };
  b.setHub({ ...emptyLooksDoc(), themes: [{ ...avond, css }], cssFrom: { [A]: 'house' }, live: { house: { seed: BY_LAMP }, themes: { [A]: PAGE_BY_SKY } } });
  b.emit('open', { revision: 0, role: 'edit', looks: 0, rescue: 0 });
  await b.settle();
  b.setAnswer('offline');
  const away = [{ css: { id: A, text: null, from: 'house' } }, { liveTheme: { id: A, live: null } }, { liveHouse: null }, { house: { mode: 'dark' } }] as const;
  b.sync.send(away);
  b.sync.send([{ save: other }]);
  await b.settle();
  b.setAnswer('too-big', ['save']);
  b.emit('open', { revision: 0, role: 'edit', looks: 0, rescue: 0 });
  for (let i = 0; i < 6; i += 1) await b.settle();
  expect(b.posted()).toEqual([[...away, { save: other }], away]);
  expect([b.sync.pending(), b.tooBig()]).toEqual([0, 1]);
  expect(b.adopted.at(-1)).toMatchObject({ house: { mode: 'dark' }, themes: [avond] });
  expect(b.adopted.at(-1)!).not.toHaveProperty('live');
  expect(b.adopted.at(-1)!.themes[0]).not.toHaveProperty('css');
});

test('what came along with a theme that was dropped goes with it, so that theme does not change by half', async () => {
  const b = bed();
  b.setHub({ ...emptyLooksDoc(), themes: [avond, other] });
  b.emit('open', { revision: 0, role: 'edit', looks: 0, rescue: 0 });
  await b.settle();
  b.setAnswer('too-big');
  // the first word about the theme is a change of its own; the rest came along with what was saved
  const before = [{ liveTheme: { id: A, live: null } }] as const;
  const after = [{ css: { id: B, text: null, from: 'house' } }, { house: { mode: 'dark' } }] as const;
  b.sync.send([...before, { save: { ...avond, name: 'Groot' } }, { css: { id: A, text: null, from: 'house' } }, { liveTheme: { id: A, live: null } }, ...after]);
  for (let i = 0; i < 6; i += 1) await b.settle();
  expect(b.posted().slice(1)).toEqual([[...before, ...after]]);
  expect([b.sync.pending(), b.tooBig()]).toEqual([0, 1]);
});

test('a hub that says too big to what only takes something away is not asked again and again', async () => {
  const b = bed();
  b.setAnswer('too-big', ['css']);
  b.sync.send([{ css: { id: A, text: null, from: 'house' } }]);
  for (let i = 0; i < 6; i += 1) await b.settle();
  expect([b.posted().length, b.sync.pending(), b.timers.length, b.tooBig()]).toEqual([1, 0, 0, 1]);
});

describe('whoever sent a change hears what became of it', () => {
  const B = 't-bbbbbbbbbbbbbbbb';
  const told = (kept: Promise<boolean>): boolean[] => {
    const heard: boolean[] = [];
    void kept.then((one) => heard.push(one));
    return heard;
  };

  test('that the hub has it, once it has all of it, and nothing while it cannot be reached', async () => {
    const b = bed();
    b.setAnswer('offline');
    const heard = told(b.sync.send([{ save: avond }, { house: { theme: A } }]));
    await b.settle();
    expect(heard).toEqual([]);
    b.setAnswer('ok');
    b.timers.at(-1)!();
    await b.settle();
    expect(heard).toEqual([true]);
    expect(await b.sync.send([])).toBe(true);
  });

  test('that it was too much, also when what came with it was kept, and nothing of that to whoever else sent something', async () => {
    const b = bed();
    b.setAnswer('too-big');
    const [mine, other] = [told(b.sync.send([{ save: avond }, { house: { mode: 'dark' } }])), told(b.sync.send([{ house: { mode: 'light' } }]))];
    for (let i = 0; i < 4; i += 1) await b.settle();
    expect([mine, other]).toEqual([[false], [true]]);
  });

  test('that this device may not', async () => {
    const b = bed();
    b.setAnswer('use-only');
    const [one, two] = [told(b.sync.send([{ save: avond }])), told(b.sync.send([{ save: { ...avond, id: B } }]))];
    for (let i = 0; i < 4; i += 1) await b.settle();
    expect([one, two]).toEqual([[false], [false]]);
  });
});
