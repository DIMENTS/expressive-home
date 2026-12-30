import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { FILE_LIMITS } from '../../src/files/limits';
import { AGAIN_MS, TOGETHER_MS } from '../../src/files/page-files';
import { createFileLookup } from '../../src/files/resolve';
import type { FileOp, FilesView } from '../../src/files/types';
import { createDocuments } from '../../src/home-server/documents';
import { createDoor } from '../../src/home-server/door';
import { createSharedFiles } from '../../src/home-server/files';
import { createPairing } from '../../src/home-server/pairing';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import { createUserdata } from '../../src/home-server/userdata';
import { BUSY_MS, createDoorFiles, NEAR_MS } from '../../src/served/door-files';
import { createDoorLink, POLL_MS } from '../../src/served/door-link';
import { FILES_KEY, openFileStore } from '../../src/storage/file-store';
import { jpegOf, pngOf } from '../helpers/file-bytes';
import { filesBrowser, memoryUrls } from '../helpers/memory-files';

// The files of the house on a paired phone away from home, through the real door: what was shown once is there without a
// connection, and nothing is left of it once the phone is no longer paired.

const HUB = '5f2a00000000000000000c81';
const cleanup: (() => void)[] = [];
afterEach(() => { for (const act of cleanup.splice(0)) act(); });

const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
/** Another photo for every number, of so many bytes at least. */
const photo = (n: number, length = 0): Uint8Array => {
  const whole = jpegOf(100 + n, 100);
  return new Uint8Array(Buffer.concat([whole.subarray(0, -2), new Uint8Array(Math.max(0, length - whole.length)).fill(5), whole.subarray(-2)]));
};
/** As large as a photo may be: two whole pieces and most of a third. */
const LAKE = photo(1, FILE_LIMITS.photo);
const LITTLE = pngOf(48, 31);
const LIGHT = base64(new Uint8Array(2 + 6 * 24 * 16).fill(9));

type Answer = Record<string, unknown>;
/** Which bytes these are: comparing a large photo byte by byte takes a test long. */
const print = (bytes: Uint8Array | null | undefined): string | null => (bytes ? `${bytes.length} ${createHash('sha256').update(bytes).digest('hex')}` : null);

/** The app on the hub with the files of the house and its door. */
async function house() {
  const folder = mkdtempSync(join(tmpdir(), 'mh-'));
  cleanup.push(() => rmSync(folder, { recursive: true, force: true }));
  let kept: string | undefined;
  let key: string | undefined;
  let now = 1_000_000;
  const files = createSharedFiles({
    load: () => (kept === undefined ? undefined : JSON.parse(kept)), save: (doc) => { kept = JSON.stringify(doc); },
    userdata: createUserdata({ folder, load: () => key, save: (next) => { key = next; }, random: randomBytes }),
    now: () => Date.now(), random: randomBytes, setTimeout: () => 0, clearTimeout: () => {},
  });
  expect(await files.ready()).toBe(true);
  let away = 10_000_000;
  const pairing = createPairing({
    load: () => [], save: () => {}, now: () => now, token: () => randomBytes(32).toString('base64url'),
    code: () => '123456', awayCode: () => String((away += 1)), fingerprint: (token) => createHash('sha256').update(token).digest('hex'),
  });
  const [layouts, looks, widgets] = [createSharedLayouts({ load: () => undefined, save: () => {} }), createSharedLooks({ load: () => undefined, save: () => {} }), createSharedWidgets({ load: () => undefined, save: () => {} })];
  const door = createDoor({ pairing, documents: createDocuments({ layouts, looks, widgets, files }), files, now: () => now, boot: 'b-1' });
  const paired = pairing.redeemAway(pairing.openAwayCode('edit').code, 'Telefoon');
  if (!paired.ok) throw new Error('not paired');
  return {
    door, token: paired.token, later: (ms: number) => { now += ms; },
    takeAway: () => { pairing.remove(paired.device.id); },
    async add(name: string, whole: Uint8Array, more: Answer = {}) {
      const answer = await files.add('laptop', { name, kind: 'photo', data: base64(whole), ...more });
      if ('no' in answer) throw new Error(`refused: ${answer.no}`);
      return answer.file.id;
    },
    async change(...ops: FileOp[]) { expect(await files.change(ops)).toHaveProperty('revision'); },
  };
}
type House = Awaited<ReturnType<typeof house>>;

const breathe = (): Promise<void> => new Promise((done) => { setTimeout(done, 0); });
/** Waits until something is so, without the clock of the page going on. */
async function until(what: string, so: () => boolean): Promise<void> {
  const end = Date.now() + 4000;
  while (!so()) {
    if (Date.now() > end) throw new Error(`never happened: ${what}`);
    await breathe();
  }
}
/** Long enough for whatever would still happen by itself. */
const settle = async (): Promise<void> => { for (let turn = 0; turn < 30; turn += 1) await breathe(); };

/** A page on the phone, with a clock of its own that only goes when asked. `door`: what it answers instead, or nothing. */
function page(h: House, browser: ReturnType<typeof filesBrowser>, { hub = HUB, away = false, door }: { hub?: string; away?: boolean; door?: (body: Answer, real: () => Promise<Answer>) => unknown } = {}) {
  const asked: Answer[] = [];
  const net = { away, open: 0, most: 0 };
  let token: string | null = h.token;
  let now = 0;
  let last = 0;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  const link = createDoorLink({
    fetch: async (_url, init) => {
      if (net.away) throw new TypeError('Failed to fetch');
      const body = JSON.parse(init!.body as string) as Answer;
      asked.push(body);
      const counts = body['call'] === 'file' ? 1 : 0;
      net.open += counts;
      net.most = Math.max(net.most, net.open);
      try {
        const real = (): Promise<Answer> => h.door.handle(body);
        const answer = door ? await door(body, real) : await real();
        if (answer instanceof Error) throw answer;
        return new Response(JSON.stringify(answer));
      } finally {
        net.open -= counts;
      }
    },
    base: () => 'https://hub.example', token: () => token, keepToken: (next) => { token = next; }, now: () => now,
    setTimeout: (fn, ms) => { timers.push({ at: now + ms, fn, id: (last += 1) }); return last; },
    clearTimeout: (handle) => { const at = timers.findIndex(({ id }) => id === handle); if (at >= 0) timers.splice(at, 1); },
  });
  const urls = memoryUrls();
  const files = createDoorFiles({ link, shelf: browser.tab().away, homeyId: hub, urls });
  const told = vi.fn();
  files.onChange(told);
  link.hold();
  const find = createFileLookup(files);
  /** Time goes on, with everything that comes of it. */
  const pass = async (ms: number): Promise<void> => {
    const end = now + ms;
    for (;;) {
      const due = timers.filter(({ at }) => at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers.splice(timers.indexOf(due), 1);
      now = Math.max(now, due.at);
      due.fn();
      await settle();
    }
    now = end;
    await settle();
  };
  return {
    link, files, urls, told, net, pass, find,
    of: (call: string) => asked.filter((body) => body['call'] === call),
    lake: () => find('asset:avondmeer', 'photo'),
    /** The bytes behind the address that a name has now. */
    seen: async (name = 'avondmeer') => print((await urls.seen(find(name, 'photo')?.address() ?? null))?.bytes),
    read: async (name = 'avondmeer', size?: 'whole' | 'small') => print(await find(name, 'photo')!.bytes(size)),
  };
}

test('a large photo comes in whole, its small version first, and is only asked for once', async () => {
  const h = await house();
  const id = await h.add('avondmeer', LAKE, { small: base64(LITTLE), light: LIGHT });
  const browser = filesBrowser();
  const p = page(h, browser);
  expect([p.files.where, p.files.why(), p.files.view().files, p.lake()]).toEqual(['door', 'wait', [], null]);
  await p.pass(TOGETHER_MS);
  expect([p.files.why(), p.told.mock.calls.length, p.of('files').length, p.of('file')]).toEqual([null, 1, 1, []]);
  // nobody asked for it yet, so nothing of it came in
  expect(p.lake()!.address()).toBeNull();
  await until('it is there', () => p.urls.there.size === 2);
  expect(p.of('file').map(({ part, piece }) => [part, piece])).toEqual([['small', 0], ['whole', 0], ['whole', 1], ['whole', 2]]);
  expect(p.of('file').every((body) => body['id'] === id)).toBe(true);
  // what comes in together is told once
  await p.pass(TOGETHER_MS);
  expect(p.told).toHaveBeenCalledTimes(2);
  expect([await p.seen(), (await p.urls.seen(p.lake()!.address()))!.type]).toEqual([print(LAKE), 'image/jpeg']);
  expect(await p.urls.seen(p.lake()!.address('small'))).toEqual({ type: 'image/png', bytes: LITTLE });
  expect([await p.read(), await p.read('avondmeer', 'small'), await p.lake()!.light(), await p.lake()!.light()]).toEqual([print(LAKE), print(LITTLE), LIGHT, LIGHT]);
  expect(p.of('file').map(({ part }) => part)).toEqual(['small', 'whole', 'whole', 'whole', 'light']);
  expect(Object.keys(browser.kept()).sort()).toEqual([`${HUB}/${id}/light`, `${HUB}/${id}/small`, `${HUB}/${id}/whole`, `${HUB}/list`]);
});

test('while the whole photo is on its way its small version stands there', async () => {
  const h = await house();
  await h.add('avondmeer', LAKE, { small: base64(LITTLE) });
  let go: () => void = () => {};
  const waits = new Promise<void>((done) => { go = done; });
  const p = page(h, filesBrowser(), { door: async (body, real) => { if (body['part'] === 'whole') await waits; return real(); } });
  await p.pass(0);
  p.lake()!.address();
  await until('the small one is there', () => p.urls.there.size === 1);
  expect([await p.seen(), p.lake()!.address() === p.lake()!.address('small')]).toEqual([print(LITTLE), true]);
  go();
  await until('so is the whole one', () => p.urls.there.size === 2);
  expect(await p.seen()).toBe(print(LAKE));
});

test('a new start without a connection has the photo with its light map, and asks nothing; a list without it takes it away', async () => {
  const h = await house();
  await h.add('avondmeer', LAKE, { small: base64(LITTLE), light: LIGHT });
  const browser = filesBrowser();
  const first = page(h, browser);
  await first.pass(0);
  first.lake()!.address();
  await until('it is there', () => first.urls.there.size === 2);
  await first.lake()!.light();

  const p = page(h, browser, { away: true });
  await until('the kept list is read', () => p.files.why() === null);
  await p.pass(TOGETHER_MS);
  expect([p.lake()!.address(), p.told.mock.calls.length]).toEqual([null, 1]);
  await until('it is there', () => p.urls.there.size > 0);
  expect([await p.seen(), await p.lake()!.light(), p.urls.there.size]).toEqual([print(LAKE), LIGHT, 1]);
  await p.pass(POLL_MS);
  expect([p.of('files'), p.of('file')]).toEqual([[], []]);

  await h.change({ do: 'remove', name: 'avondmeer' });
  p.net.away = false;
  await p.pass(POLL_MS);
  expect([p.of('files').length, p.of('file').length, p.lake(), p.urls.there.size]).toEqual([1, 0, null, 0]);
  expect(browser.kept()).toEqual({});
});

test('a page that opens without a connection waits with a photo it does not have, and asks for it when the hub is back', async () => {
  const h = await house();
  await h.add('avondmeer', photo(1));
  const browser = filesBrowser();
  await page(h, browser).pass(0);
  const p = page(h, browser, { away: true });
  await until('the kept list is read', () => p.files.why() === null);
  expect(p.lake()!.address()).toBeNull();
  await p.pass(0);
  expect(await p.lake()!.bytes()).toBeNull();
  p.net.away = false;
  await p.pass(POLL_MS);
  await until('it is there', () => p.urls.there.size === 1);
  expect(await p.seen()).toBe(print(photo(1)));
});

describe('the list', () => {
  test('that the door gives as it was kept is no news, and is not kept once more', async () => {
    const h = await house();
    await h.add('avondmeer', photo(1));
    const browser = filesBrowser();
    await page(h, browser).pass(0);
    const p = page(h, browser);
    await until('the kept list is read', () => p.files.why() === null);
    const view = p.files.view();
    browser.state.refuses = 'write';
    await p.pass(TOGETHER_MS);
    expect([p.of('files').length, p.told.mock.calls.length, p.files.view() === view]).toEqual([1, 1, true]);
    // and it is not asked for again
    await p.pass(POLL_MS * 2);
    expect(p.of('files')).toHaveLength(1);
  });

  test('of a house without files is not asked for, and nothing is opened in the browser', async () => {
    const h = await house();
    const browser = filesBrowser();
    const p = page(h, browser);
    await p.pass(POLL_MS * 3);
    expect([p.files.why(), p.files.view().files, p.of('files'), browser.state.opens, browser.storage.kept.size]).toEqual([null, [], [], 0, 0]);
  });

  test('is read again when something changed at home, and not for a connection that came back', async () => {
    const h = await house();
    await h.add('avondmeer', photo(1));
    const browser = filesBrowser();
    const p = page(h, browser);
    await p.pass(0);
    p.lake()!.address();
    await until('it is there', () => p.urls.there.size === 1);
    const other = await h.add('strand', photo(2));
    await p.pass(POLL_MS + TOGETHER_MS);
    expect([p.files.view().files.map(({ name }) => name), p.of('files').length]).toEqual([['avondmeer', 'strand'], 2]);
    p.net.away = true;
    await p.pass(POLL_MS);
    p.net.away = false;
    await p.pass(POLL_MS);
    expect([p.link.up(), p.of('files').length]).toEqual([true, 2]);
    // thrown away at home: its address goes, and what the phone has of it
    await h.change({ do: 'remove', name: 'avondmeer' });
    await p.pass(POLL_MS + TOGETHER_MS);
    expect([p.lake(), p.urls.there.size, Object.keys(browser.kept())]).toEqual([null, 0, [`${HUB}/list`]]);
    expect(p.files.address(other)).toBeNull();
  });

  test('is read once more after a new start of the app, also under the same number: what was gone from the disk can be back, and the other way around', async () => {
    const h = await house();
    await h.add('avondmeer', photo(1));
    const app = { boot: 'one', lost: false };
    const p = page(h, filesBrowser(), { door: async (body, real) => {
      const answer = await real();
      if (body['call'] === 'session') return { ...answer, boot: app.boot };
      const view = answer['view'] as FilesView;
      return body['call'] === 'files' && app.lost ? { ...answer, view: { ...view, files: view.files.map((file) => ({ ...file, lost: 'missing' })) } } : answer;
    } });
    const now = async (change: Partial<typeof app>): Promise<unknown[]> => {
      Object.assign(app, change);
      await p.pass(POLL_MS + TOGETHER_MS);
      return [p.of('files').length, p.files.view().files[0]?.lost, p.lake() !== null];
    };
    expect(await now({})).toEqual([1, undefined, true]);
    expect(await now({ lost: true })).toEqual([1, undefined, true]);
    expect(await now({ boot: 'two' })).toEqual([2, 'missing', false]);
    expect(await now({ boot: 'three', lost: false })).toEqual([3, undefined, true]);
    p.told.mockClear();
    expect(await now({ boot: 'four' })).toEqual([4, undefined, true]);
    expect(p.told).not.toHaveBeenCalled();
  });

  test('that did not come is asked for again', async () => {
    const h = await house();
    await h.add('avondmeer', photo(1));
    const answers: unknown[] = [new TypeError('Failed to fetch'), { error: 'busy' }, { view: 'half' }];
    const p = page(h, filesBrowser(), { door: (body, real) => (body['call'] === 'files' && answers.length > 0 ? answers.shift() : real()) });
    await p.pass(0);
    expect([p.files.why(), p.of('files').length]).toEqual(['wait', 1]);
    await p.pass(AGAIN_MS);
    expect(p.of('files')).toHaveLength(2);
    await p.pass(BUSY_MS);
    expect(p.of('files')).toHaveLength(3);
    await p.pass(AGAIN_MS);
    expect([p.files.why(), p.lake()!.info.name, p.of('files').length]).toEqual([null, 'avondmeer', 4]);
  });

  test('that changed while it was on its way is read once more', async () => {
    const h = await house();
    await h.add('avondmeer', photo(1));
    let slow: Promise<void> | null = null;
    let go: () => void = () => {};
    const p = page(h, filesBrowser(), { door: async (body, real) => { const answer = await real(); if (body['call'] === 'files' && slow) await slow; return answer; } });
    slow = new Promise((done) => { go = done; });
    await p.pass(0);
    await h.add('strand', photo(2));
    await p.pass(POLL_MS);
    slow = null;
    go();
    await until('both are there', () => p.files.view().files.length === 2);
    await p.pass(POLL_MS);
    expect(p.of('files')).toHaveLength(2);
  });
});

describe('what was read and did not come', () => {
  test('is told of when it can be asked for again: with the hub that is back, or after a while', async () => {
    const h = await house();
    await h.add('avondmeer', photo(1), { light: LIGHT });
    let broken = true;
    const p = page(h, filesBrowser(), { door: (body, real) => (broken && body['call'] === 'file' ? new TypeError('Failed to fetch') : real()) });
    await p.pass(TOGETHER_MS);
    const ways: [string, () => Promise<unknown>, unknown, () => Promise<void>][] = [
      ['light', () => p.lake()!.light(), LIGHT, async () => { p.net.away = true; await p.pass(POLL_MS); p.net.away = false; await p.pass(POLL_MS); }],
      ['bytes', () => p.read(), print(photo(1)), () => p.pass(AGAIN_MS)],
    ];
    for (const [, read, right, back] of ways) {
      broken = true;
      expect([await read(), await read()]).toEqual([null, null]);
      await p.pass(TOGETHER_MS);
      const before = p.told.mock.calls.length;
      broken = false;
      await back();
      await p.pass(TOGETHER_MS);
      expect([p.told.mock.calls.length - before, await read()]).toEqual([1, right]);
      // once it came there is nothing more to say
      await p.pass(AGAIN_MS * 2);
      expect(p.told.mock.calls.length - before).toBe(1);
    }
  });

  test('is not told of when the file is no longer there', async () => {
    const h = await house();
    await h.add('avondmeer', photo(1), { light: LIGHT });
    await h.add('strand', photo(2));
    const p = page(h, filesBrowser(), { door: (body, real) => (body['call'] === 'file' ? new TypeError('Failed to fetch') : real()) });
    await p.pass(0);
    expect(await p.lake()!.light()).toBeNull();
    await h.change({ do: 'remove', name: 'avondmeer' });
    await p.pass(POLL_MS + TOGETHER_MS);
    const before = p.told.mock.calls.length;
    await p.pass(AGAIN_MS * 2);
    expect(p.told).toHaveBeenCalledTimes(before);
  });
});

describe('no longer paired', () => {
  /** A phone that has a photo, and its browser. */
  async function withPhoto() {
    const h = await house();
    await h.add('avondmeer', LAKE, { small: base64(LITTLE), light: LIGHT });
    const browser = filesBrowser();
    const p = page(h, browser);
    await p.pass(0);
    p.lake()!.address();
    await until('it is there', () => p.urls.there.size === 2);
    return { h, browser, p };
  }
  const nothing = { files: [], trash: [], used: { bytes: 0, files: 0 } };

  test('nothing is left of it: no address, no photo and no list', async () => {
    const { h, browser, p } = await withPhoto();
    const { id } = p.lake()!.info;
    h.takeAway();
    await p.pass(POLL_MS + TOGETHER_MS);
    expect([p.files.view(), p.files.address(id), await p.files.bytes(id), p.urls.there.size, browser.kept()]).toEqual([expect.objectContaining(nothing), null, null, 0, {}]);
    const next = page(h, browser, { away: true });
    await next.pass(POLL_MS);
    expect(next.files.why()).toBe('wait');
  });

  test('by itself: it can be waited for', async () => {
    const { browser, p } = await withPhoto();
    await p.files.forget();
    expect([p.files.why(), p.urls.there.size, browser.kept()]).toEqual(['none', 0, {}]);
    // whatever the hub still says
    await p.pass(POLL_MS);
    expect([p.files.view(), browser.kept()]).toEqual([expect.objectContaining(nothing), {}]);
  });

  test('halfway a photo: nothing of it is kept or shown', async () => {
    const h = await house();
    await h.add('avondmeer', LAKE);
    const browser = filesBrowser();
    const p = page(h, browser, { door: (body, real) => { if (body['piece'] === 1) h.takeAway(); return real(); } });
    await p.pass(0);
    p.lake()!.address();
    await until('nothing is kept', () => Object.keys(browser.kept()).length === 0);
    await settle();
    expect([p.of('file').length, p.files.view(), p.urls.there.size, browser.kept()]).toEqual([2, expect.objectContaining(nothing), 0, {}]);
  });

  test('while an answer was on its way that still has a piece: nothing of it is kept', async () => {
    const h = await house();
    await h.add('avondmeer', photo(1));
    const browser = filesBrowser();
    let go: () => void = () => {};
    const waits = new Promise<void>((done) => { go = done; });
    const p = page(h, browser, { door: async (body, real) => { const answer = await real(); if (body['call'] === 'file') await waits; return answer; } });
    await p.pass(0);
    const { id } = p.lake()!.info;
    const asked = p.files.bytes(id);
    await until('it is asked for', () => p.of('file').length === 1);
    await p.files.forget();
    go();
    expect([await asked, browser.kept()]).toEqual([null, {}]);
  });

  test('taken away while the page was closed: the first answer empties the phone', async () => {
    const { h, browser } = await withPhoto();
    h.takeAway();
    const p = page(h, browser);
    await p.pass(TOGETHER_MS);
    expect([p.files.view(), browser.kept()]).toEqual([expect.objectContaining(nothing), {}]);
  });

  test('another house never sees the files of the one before, and does not leave them there', async () => {
    const { h, browser } = await withPhoto();
    const p = page(h, browser, { hub: '5f2a00000000000000000c82', away: true });
    await until('nothing is left', () => Object.keys(browser.kept()).length === 0);
    await p.pass(POLL_MS);
    expect([p.files.why(), p.files.view().files]).toEqual(['wait', []]);
  });
});

describe('a piece that is not right', () => {
  const wrong: [string, (answer: Answer) => unknown][] = [
    ['is missing', () => ({ error: 'none' })],
    ['does not come', () => new TypeError('Failed to fetch')],
    ['is too short', (answer) => ({ ...answer, data: (answer['data'] as string).slice(4) })],
    ['is too long', (answer) => ({ ...answer, data: `AAAA${answer['data'] as string}` })],
    ['is empty', (answer) => ({ ...answer, data: '' })],
    ['is another one', (answer) => ({ ...answer, piece: 0 })],
    ['is of another file', (answer) => ({ ...answer, total: 7 })],
    ['is no contents', (answer) => ({ ...answer, data: '%%%' })],
    ['is the last too early', (answer) => ({ ...answer, pieces: 2 })],
  ];
  test.each(wrong)('%s: nothing of the photo is kept, and it is asked for again later', async (_what, bad) => {
    const h = await house();
    await h.add('avondmeer', LAKE);
    const browser = filesBrowser();
    let broken = true;
    const p = page(h, browser, { door: async (body, real) => (broken && body['piece'] === 1 ? bad(await real()) : real()) });
    await p.pass(0);
    p.lake()!.address();
    await until('it was asked for', () => p.of('file').length >= 2);
    await settle();
    expect([p.urls.there.size, Object.keys(browser.kept())]).toEqual([0, [`${HUB}/list`]]);
    // who asks again gets nothing more, and no question is added
    const before = p.of('file').length;
    expect(p.lake()!.address()).toBeNull();
    await settle();
    expect(p.of('file')).toHaveLength(before);
    broken = false;
    await p.pass(AGAIN_MS);
    await until('it is there', () => p.urls.there.size === 1);
    expect(await p.seen()).toBe(print(LAKE));
  });

  test('a light map that is none is not kept', async () => {
    const h = await house();
    await h.add('avondmeer', photo(1), { light: LIGHT });
    const browser = filesBrowser();
    const p = page(h, browser, { door: (body, real) => (body['part'] === 'light' ? { light: 'x'.repeat(FILE_LIMITS.light + 1) } : real()) });
    await p.pass(0);
    expect([await p.lake()!.light(), Object.keys(browser.kept())]).toEqual([null, [`${HUB}/list`]]);
  });

  test('what the browser kept of another length is asked for again', async () => {
    const h = await house();
    const id = await h.add('avondmeer', photo(1));
    const browser = filesBrowser();
    await browser.tab().away.put(`${HUB}/${id}/whole`, new Uint8Array(3));
    const p = page(h, browser);
    await p.pass(0);
    expect(await p.lake()!.bytes()).toEqual(photo(1));
    expect(await browser.tab().away.get(`${HUB}/${id}/whole`)).toEqual(photo(1));
  });
});

describe('how much is asked at a time', () => {
  test('never more than two pieces, the small versions before the whole ones, and one file once however many ask', async () => {
    const h = await house();
    for (let n = 1; n <= 5; n += 1) await h.add(`foto${n}`, photo(n, FILE_LIMITS.piece + 10), { small: base64(pngOf(40 + n, 30)) });
    const p = page(h, filesBrowser(), { door: async (_body, real) => { await breathe(); return real(); } });
    await p.pass(0);
    const names = p.files.view().files.map(({ name }) => name);
    for (const name of [...names, ...names]) p.find(name, 'photo')!.address();
    for (const name of names) void p.find(name, 'photo')!.bytes('small');
    await until('all are there', () => p.urls.there.size === 10);
    expect([p.net.most, p.of('file').length]).toEqual([2, 15]);
    expect(p.of('file').slice(0, 5).map(({ part }) => part)).toEqual(['small', 'small', 'small', 'small', 'small']);
  });

  test('a door that is busy gets five seconds of rest, and then the rest is asked for', async () => {
    const h = await house();
    for (const n of [1, 2, 3]) await h.add(`foto${n}`, photo(n));
    let busy = true;
    const p = page(h, filesBrowser(), { door: (body, real) => (busy && body['call'] === 'file' ? { error: 'busy' } : real()) });
    await p.pass(0);
    const asked = [1, 2, 3].map((n) => p.find(`foto${n}`, 'photo')!.bytes());
    await settle();
    expect(p.of('file')).toHaveLength(2);
    await p.pass(BUSY_MS - 1);
    expect(p.of('file')).toHaveLength(2);
    busy = false;
    await p.pass(1);
    expect(await Promise.all(asked)).toEqual([photo(1), photo(2), photo(3)]);
    expect(p.of('file')).toHaveLength(5);
  });

  test('where photos only go out small, the whole one is not asked for: the small one stands for it', async () => {
    const h = await house();
    const large = await h.add('avondmeer', LAKE, { small: base64(LITTLE) });
    const bare = await h.add('strand', photo(2));
    const p = page(h, filesBrowser(), { door: async (body, real) => { const answer = await real(); return body['call'] === 'files' ? { view: { ...answer['view'] as Answer, photos: 'small' } } : answer; } });
    await p.pass(0);
    expect([p.files.address(large), p.files.address(bare), await p.files.bytes(large), await p.files.bytes(bare)]).toEqual([null, null, LITTLE, null]);
    await settle();
    expect([await p.seen(), p.of('file').map(({ id, part }) => [id, part])]).toEqual([print(LITTLE), [[large, 'small']]]);
  });
});

test('an app on the hub of before has no files to ask for: it has to be updated', async () => {
  const h = await house();
  await h.add('avondmeer', photo(1));
  const p = page(h, filesBrowser(), {
    door: async (body, real) => {
      if (body['call'] !== 'session') return { error: 'bad' };
      const { can: _can, revisions, ...session } = await real() as { can: unknown; revisions: Answer };
      const { files: _files, ...before } = revisions;
      return { ...session, revisions: before };
    },
  });
  expect(p.files.why()).toBe('wait');
  await p.pass(TOGETHER_MS);
  expect([p.files.why(), p.told.mock.calls.length]).toEqual(['update', 1]);
  await p.pass(POLL_MS * 2);
  expect([p.of('files'), p.of('file'), p.files.view().files, p.told.mock.calls.length]).toEqual([[], [], [], 1]);
});

test('nothing is added or changed through the door, and that is said without asking it', async () => {
  const h = await house();
  await h.add('avondmeer', photo(1));
  const p = page(h, filesBrowser());
  await p.pass(0);
  expect(p.files.mayChange()).toBe(false);
  expect(await p.files.add({ name: 'strand', kind: 'photo', whole: photo(2) })).toEqual({ no: 'away' });
  expect(await p.files.change([{ do: 'remove', name: 'avondmeer' }])).toEqual({ no: 'away' });
  expect([p.of('files').length, p.of('file').length]).toEqual([1, 0]);
});

test.each(['write', 'open'] as const)('a browser that keeps nothing (%s) shows it all the same, and asks for it once while the page is open', async (refuses) => {
  const h = await house();
  await h.add('avondmeer', LAKE, { small: base64(LITTLE), light: LIGHT });
  const browser = filesBrowser();
  browser.state.refuses = refuses;
  const p = page(h, browser);
  await p.pass(0);
  p.lake()!.address();
  await until('it is there', () => p.urls.there.size === 2);
  expect([await p.seen(), await p.read(), await p.lake()!.light(), await p.lake()!.light()]).toEqual([print(LAKE), print(LAKE), LIGHT, LIGHT]);
  expect([p.of('file').length, browser.kept()]).toEqual([5, {}]);
  expect(browser.storage.kept.has(FILES_KEY)).toBe(true);
});

describe('a browser that does not answer', () => {
  /** It had files before, or this is its first page. */
  function silent({ before }: { before: boolean }) {
    const browser = filesBrowser();
    if (before) browser.storage.setItem(FILES_KEY, 'away');
    return { ...browser, tab: () => openFileStore(browser.storage, { open: () => ({}) } as unknown as IDBFactory) };
  }

  test.each([true, false])('holds nothing up for long: it all comes from the hub, once while the page is open (files before: %s)', async (before) => {
    const h = await house();
    await h.add('avondmeer', LAKE, { small: base64(LITTLE), light: LIGHT });
    await h.add('strand', photo(2));
    const p = page(h, silent({ before }));
    await p.pass(0);
    expect([p.files.why(), p.lake()!.address()]).toEqual([null, null]);
    const light = p.lake()!.light();
    await p.pass(NEAR_MS);
    await until('it is there', () => p.urls.there.size === 2);
    expect([await p.seen(), await light]).toEqual([print(LAKE), LIGHT]);
    // for the next one nobody waits that long again
    p.find('strand', 'photo')!.address();
    await p.pass(0);
    await until('so is the other', () => p.urls.there.size === 3);
    const asked = p.of('file').length;
    expect([await p.read(), await p.lake()!.light(), p.of('file').length]).toEqual([print(LAKE), LIGHT, asked]);
  });
});

test('what is lost on the hub, or of no file here, is not asked for', async () => {
  const h = await house();
  const id = await h.add('avondmeer', photo(1), { light: LIGHT });
  const p = page(h, filesBrowser(), { door: async (body, real) => { const answer = await real(); return body['call'] === 'files' ? { view: { ...answer['view'] as Answer, files: (answer['view'] as { files: Answer[] }).files.map((file) => ({ ...file, lost: 'missing' })) } } : answer; } });
  await p.pass(0);
  for (const one of [id, '0'.repeat(32)]) expect([p.files.address(one), await p.files.bytes(one), await p.files.light(one)]).toEqual([null, null, null]);
  expect(p.of('file')).toEqual([]);
});

test('a source that is stopped asks and tells nothing more, and takes its addresses back', async () => {
  const h = await house();
  await h.add('avondmeer', photo(1));
  const browser = filesBrowser();
  const p = page(h, browser);
  await p.pass(0);
  p.lake()!.address();
  await until('it is there', () => p.urls.there.size === 1);
  p.files.stop();
  const before = p.told.mock.calls.length;
  await h.add('strand', photo(2));
  await p.pass(POLL_MS * 2);
  expect([p.of('files').length, p.told.mock.calls.length, p.urls.there.size]).toEqual([1, before, 0]);
  // what the phone keeps is for the next page
  expect(Object.keys(browser.kept())).toHaveLength(2);
});
