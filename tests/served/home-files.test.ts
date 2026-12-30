import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { FILE_LIMITS } from '../../src/files/limits';
import { AGAIN_MS, TOGETHER_MS } from '../../src/files/page-files';
import { createFileLookup } from '../../src/files/resolve';
import type { FileOp, FilesView, NewFile } from '../../src/files/types';
import { createSharedFiles } from '../../src/home-server/files';
import { createUserdata } from '../../src/home-server/userdata';
import { createHomeFiles, LIST_AGAIN_MS, LIST_EVERY_MS, PATIENCE_MS, TURN_MS, type HomeFiles } from '../../src/served/home-files';
import { RequestError, type LinkEvents } from '../../src/served/link';
import { jpegOf, pngOf } from '../helpers/file-bytes';
import { bed, closeBeds, device, sleep, SPEED, until, type Bed } from './bed';

// The files of the house on a page that the app on the hub served, over a real connection: what one device adds the others
// have within a second, and nothing is left of it once a device is no longer paired.

const cleanup: (() => void)[] = [];
afterEach(async () => {
  await closeBeds();
  for (const act of cleanup.splice(0)) act();
});

/** Another photo for every number. */
const photo = (n: number): Uint8Array => jpegOf(100 + n, 100);
const LIGHT = Buffer.from(new Uint8Array(2 + 6 * 24 * 16).fill(9)).toString('base64');
const given = (name: string, n: number, more: Partial<NewFile> = {}): NewFile => ({ name, kind: 'photo', whole: photo(n), small: pngOf(48, 30 + n), light: LIGHT, ...more });

/** A hub with the files of the house. */
async function house() {
  const folder = mkdtempSync(join(tmpdir(), 'mh-'));
  cleanup.push(() => rmSync(folder, { recursive: true, force: true }));
  let kept: string | undefined;
  let key: string | undefined;
  const files = createSharedFiles({
    load: () => (kept === undefined ? undefined : JSON.parse(kept)), save: (doc) => { kept = JSON.stringify(doc); },
    userdata: createUserdata({ folder, load: () => key, save: (next) => { key = next; }, random: randomBytes }),
    now: () => Date.now(), random: randomBytes, setTimeout: () => 0, clearTimeout: () => {},
  });
  expect(await files.ready()).toBe(true);
  return Object.assign(await bed({ files }), { files });
}

/** A page of a device with its files. `answers`: every contents it asked for, how, and what came of it. */
async function page(b: Bed, role: 'use' | 'edit' = 'edit', delays: Parameters<typeof device>[1] = {}) {
  const d = device(b, delays);
  const answers: { path: string; cache: string | undefined; status: number; keeps: string | null }[] = [];
  const files = createHomeFiles(d.link, {
    fetch: async (path, init) => {
      const response = await d.fetch(path, init);
      answers.push({ path, cache: init?.cache, status: response.status, keeps: response.headers.get('cache-control') });
      return response;
    },
    mayChange: () => d.served.mayArrange(),
  });
  d.served.onUnpaired(() => files.forget());
  cleanup.push(() => files.stop());
  const told = vi.fn();
  files.onChange(told);
  await d.pair(role);
  return {
    ...d, files, told, answers, find: createFileLookup(files),
    names: () => files.view().files.map(({ name }) => name),
    lists: () => d.log.filter((line) => line === 'GET api/files').length,
    id: () => b.pairing.list().at(-1)!.id,
  };
}
async function added(files: HomeFiles, file: NewFile) {
  const answer = await files.add(file);
  if ('no' in answer) throw new Error(`refused: ${answer.no}`);
  return answer;
}

describe('adding and changing', () => {
  test('what one device adds is on it at once and on the others within a second, with its contents', async () => {
    const b = await house();
    const [one, other] = [await page(b), await page(b, 'use')];
    expect([one.files.where, one.files.why(), one.names(), one.lists(), one.files.address('0'.repeat(32))]).toEqual(['home', null, [], 0, null]);
    await sleep(TOGETHER_MS);
    for (const { told } of [one, other]) told.mockClear();
    const { file, same } = await added(one.files, given('avondmeer', 1));
    expect([same, file.name, one.names(), one.files.view().files[0]]).toEqual([false, 'avondmeer', ['avondmeer'], file]);
    await until('the other has it', () => other.names().length === 1, LIST_EVERY_MS);
    for (const { files, find, told } of [one, other]) {
      const found = find('asset:avondmeer', 'photo')!;
      expect([found.address(), found.address('small')]).toEqual([`/api/file/${file.id}`, `/api/file/${file.id}?size=small`]);
      expect([await found.bytes(), await found.bytes('small'), await found.light()]).toEqual([photo(1), pngOf(48, 31), LIGHT]);
      expect(files.view()).toMatchObject({ revision: 1, used: { files: 1 }, photos: 'whole' });
      await until('it is told', () => told.mock.calls.length > 0);
      await sleep(TOGETHER_MS);
      expect(told).toHaveBeenCalledTimes(1);
    }
    expect((await added(one.files, given('avondmeer', 1))).same).toBe(true);
    // under a name that is taken other contents get the next one
    expect((await added(one.files, given('avondmeer', 2))).file.name).toBe('avondmeer-2');
  });

  test('the light map is asked for once, however many want it', async () => {
    const b = await house();
    const { files, answers } = await page(b);
    const { file } = await added(files, given('avondmeer', 1));
    expect(await Promise.all([files.light(file.id), files.light(file.id)])).toEqual([LIGHT, LIGHT]);
    expect(await files.light(file.id)).toBe(LIGHT);
    expect(answers.map(({ path }) => path)).toEqual([`/api/file/${file.id}?part=light`]);
  });

  test('what is changed is in the list when it is done, and what cannot be done says why', async () => {
    const b = await house();
    const { files, names } = await page(b);
    await added(files, given('avondmeer', 1));
    await added(files, given('strand', 2));
    expect(await files.change([{ do: 'remove', name: 'strand' }, { do: 'rename', name: 'avondmeer', to: 'meer' }])).toBeNull();
    expect([names(), files.view().trash.map(({ name }) => name)]).toEqual([['meer'], ['strand']]);
    expect(await files.change([{ do: 'restore', key: files.view().trash[0]!.key }])).toBeNull();
    expect(names()).toEqual(['meer', 'strand']);
    for (const [ops, no] of [[[{ do: 'remove', name: 'nobody' }], 'gone'], [[{ do: 'rename', name: 'meer', to: 'strand' }], 'name'], [[{ do: 'burn', name: 'meer' }], 'bad']] as [FileOp[], string][]) {
      expect(await files.change(ops)).toEqual({ no });
    }
    expect(await files.add(given('x', 3, { kind: 'icon' }))).toEqual({ no: 'kind' });
    expect(names()).toEqual(['meer', 'strand']);
  });

  test('what is too large is not even sent, and without a connection nothing is there', async () => {
    const b = await house();
    const p = await page(b);
    expect(await p.files.add(given('a', 1, { whole: new Uint8Array(FILE_LIMITS.photo + 1) }))).toEqual({ no: 'too-big' });
    expect(p.log).not.toContain('POST api/files');
    p.net.away = true;
    expect(await p.files.add(given('a', 1))).toEqual({ no: 'unreachable' });
    expect(await p.files.change([{ do: 'remove', name: 'a' }])).toEqual({ no: 'unreachable' });
    expect(p.names()).toEqual([]);
  });

  test('only a device that may edit changes anything, from the moment it may', async () => {
    const b = await house();
    const [one, other] = [await page(b), await page(b, 'use')];
    await added(one.files, given('avondmeer', 1));
    await one.files.change([{ do: 'remove', name: 'avondmeer' }]);
    await added(one.files, given('strand', 2));
    await until('the other has it', () => other.names().includes('strand'));
    expect([one.files.mayChange(), other.files.mayChange(), other.files.view().trash]).toEqual([true, false, []]);
    expect([await other.files.add(given('x', 3)), await other.files.change([{ do: 'remove', name: 'strand' }])]).toEqual([{ no: 'role' }, { no: 'role' }]);
    expect(other.log.filter((line) => line.startsWith('POST api/files'))).toEqual([]);
    other.told.mockClear();
    b.pairing.setRole(other.id(), 'edit');
    // what was thrown away is only for who may put it back
    await until('it sees what was thrown away', () => other.files.view().trash.length === 1);
    expect(other.files.mayChange()).toBe(true);
    await until('that is told', () => other.told.mock.calls.length > 0);
    await added(other.files, given('x', 3));
    b.pairing.setRole(other.id(), 'use');
    await until('it may no longer', () => !other.files.mayChange() && other.files.view().trash.length === 0);
  });
});

describe('the list', () => {
  test('is not asked for in a house without files, and is once in one that has some', async () => {
    const b = await house();
    const first = await page(b);
    await sleep(LIST_EVERY_MS / SPEED);
    expect([first.files.why(), first.lists(), first.told.mock.calls.length]).toEqual([null, 0, 1]);
    await added(first.files, given('avondmeer', 1));
    const next = await page(b);
    await until('it has the list', () => next.names().length === 1);
    await sleep(LIST_EVERY_MS * 2 / SPEED);
    expect([next.lists(), next.answers]).toEqual([1, []]);
  });

  test('is not read again over a new connection when nothing changed, and is when something did', async () => {
    const b = await house();
    const [one, other] = [await page(b), await page(b)];
    await added(one.files, given('avondmeer', 1));
    await until('the other has it', () => other.names().length === 1);
    const again = async (): Promise<void> => {
      other.leave();
      await until('it is gone', () => !other.link.up());
      other.comeBack();
      other.link.wake();
      await until('it is back', () => other.link.up());
      await sleep(LIST_EVERY_MS * 2 / SPEED);
    };
    const before = other.lists();
    await again();
    expect(other.lists()).toBe(before);
    other.leave();
    await added(one.files, given('strand', 2));
    await again();
    expect([other.lists(), other.names()]).toEqual([before + 1, ['avondmeer', 'strand']]);
  });

  test('a hub without files has none, and is asked for nothing', async () => {
    const { files, lists, told } = await page(await bed());
    expect([files.why(), files.mayChange(), files.view().files, lists()]).toEqual(['none', false, [], 0]);
    expect(await files.add(given('a', 1))).toEqual({ no: 'role' });
    await sleep(TOGETHER_MS * 2 / SPEED);
    expect(told).toHaveBeenCalledTimes(1);
  });
});

describe('no longer paired', () => {
  /** A page that used two photos. `refused`: what comes of every address it had, when the browser has to let go of them. */
  async function shown(delays: Parameters<typeof device>[1] = {}) {
    const b = await house();
    const p = await page(b, 'edit', delays);
    const [{ file: lake }, { file: beach }] = [await added(p.files, given('avondmeer', 1)), await added(p.files, given('strand', 2))];
    p.files.address(lake.id);
    p.files.address(lake.id);
    p.files.address(lake.id, 'small');
    await p.files.bytes(beach.id);
    await p.files.light(beach.id);
    await sleep(TOGETHER_MS);
    p.told.mockClear();
    p.answers.length = 0;
    const refused = [`/api/file/${beach.id}`, `/api/file/${beach.id}?part=light`, `/api/file/${lake.id}`, `/api/file/${lake.id}?size=small`]
      .sort((one, other) => one.localeCompare(other)).map((path) => ({ path, cache: 'reload', status: 401, keeps: 'no-store' }));
    const nothingLeft = async (): Promise<void> => {
      await until('the list is empty', () => p.names().length === 0);
      expect([p.files.why(), p.files.mayChange(), p.files.address(lake.id), await p.files.bytes(beach.id), await p.files.light(beach.id)]).toEqual(['wait', false, null, null, null]);
      await until('that is told', () => p.told.mock.calls.length > 0);
      await until('all are asked for', () => p.answers.length === refused.length);
    };
    const answers = () => [...p.answers].sort((one, other) => one.path.localeCompare(other.path));
    return { b, p, lake, refused, answers, nothingLeft };
  }

  test('the list is empty at once, and every address that was given is asked for once more, so that the browser lets go of it', async () => {
    const { b, p, lake, refused, answers, nothingLeft } = await shown();
    b.pairing.remove(p.id());
    await nothingLeft();
    await sleep(50);
    expect(answers()).toEqual(refused);
    // paired again on the same page, it has them again
    await p.pair();
    await until('the list is back', () => p.names().length === 2);
    expect(await p.files.bytes(lake.id)).toEqual(photo(1));
  });

  test('a page that unpairs itself, and so lets go of its stream before the hub can say anything, keeps nothing either', async () => {
    const { b, p, refused, answers, nothingLeft } = await shown();
    await p.controller.disconnect();
    expect(b.pairing.list()).toEqual([]);
    await nothingLeft();
    expect(answers()).toEqual(refused);
  });

  test('a page that could not unpair itself is still paired, and keeps them', async () => {
    const { b, p } = await shown();
    p.net.failing = 'POST api/unpair';
    await p.controller.disconnect();
    await sleep(TOGETHER_MS);
    expect([b.pairing.list().length, p.names(), p.files.why(), p.files.mayChange()]).toEqual([1, ['avondmeer', 'strand'], null, true]);
    expect([p.told.mock.calls, p.answers]).toEqual([[], []]);
  });

  test('a page that is refused before its stream says why keeps nothing, and asks for every address once, also when the stream says it after all', async () => {
    const { b, p, refused, answers, nothingLeft } = await shown({ stream: 150 });
    b.pairing.remove(p.id());
    // it reads the house anew before the word of the hub is there
    await p.controller.start();
    await nothingLeft();
    await sleep(400);
    expect(answers()).toEqual(refused);
  });

  test('halfway an answer: nothing of it is given or shown', async () => {
    const b = await house();
    const p = await page(b);
    const { file } = await added(p.files, given('avondmeer', 1));
    p.net.down = 60;
    const asked = Promise.all([p.files.bytes(file.id), p.files.light(file.id)]);
    await sleep(20);
    p.files.forget();
    expect([await asked, p.names()]).toEqual([[null, null], []]);
  });
});

/** The way to a hub that a test speaks for, with a clock of its own that only goes when asked. */
function hub(answer: (method: string, path: string, body?: unknown) => unknown) {
  const listeners = new Map<string, Set<(value: never) => void>>();
  const timers: { at: number; fn: () => void }[] = [];
  const asked: string[] = [];
  let now = 0;
  const later = (fn: () => void, ms: number): (() => void) => {
    const timer = { at: now + ms, fn };
    timers.push(timer);
    return () => { const at = timers.indexOf(timer); if (at >= 0) timers.splice(at, 1); };
  };
  const settle = async (): Promise<void> => { for (let turn = 0; turn < 4; turn += 1) await new Promise((done) => { setTimeout(done, 0); }); };
  const ask = async (method: string, path: string, body?: unknown): Promise<unknown> => {
    asked.push(`${method} ${path}`);
    const value = await answer(method, path, body);
    if (value instanceof Error) throw value;
    return value;
  };
  const files = createHomeFiles({
    request: ask, later,
    on: (type, listener) => {
      const own = listeners.get(type) ?? new Set();
      listeners.set(type, own.add(listener as (value: never) => void));
      return () => { own.delete(listener as (value: never) => void); };
    },
  }, { fetch: async (path) => { const value = await ask('GET', path); return value instanceof Response ? value : new Response(JSON.stringify(value)); }, mayChange: () => true });
  cleanup.push(() => files.stop());
  const told = vi.fn();
  files.onChange(told);
  return {
    files, asked, told,
    emit: <K extends keyof LinkEvents>(type: K, value: LinkEvents[K]): void => { for (const listener of listeners.get(type) ?? []) listener(value as never); },
    open(files?: number, role: 'use' | 'edit' = 'edit'): void { this.emit('open', { revision: 1, role, looks: 1, ...(files === undefined ? {} : { files }) }); },
    async pass(ms: number): Promise<void> {
      const end = now + ms;
      await settle();
      for (;;) {
        const due = timers.filter(({ at }) => at <= end).sort((one, other) => one.at - other.at)[0];
        if (!due) break;
        timers.splice(timers.indexOf(due), 1);
        now = Math.max(now, due.at);
        due.fn();
        await settle();
      }
      now = end;
    },
    waiting: () => timers.length,
  };
}
const LAKE = { id: 'a'.repeat(32), name: 'avondmeer', aliases: [], kind: 'photo', type: 'image/jpeg', bytes: 3, small: 0, light: true, added: '2026-01-01T00:00:00.000Z' } as const;
const list = (revision: number): FilesView => ({ revision, files: [{ ...LAKE, aliases: [] }], trash: [], used: { bytes: 3, files: 1 }, limit: { bytes: 9, files: 9 }, photos: 'whole' });

test('however much changes elsewhere, the list is read once a second at most, and the last of it always', async () => {
  let revision = 1;
  const h = hub(() => list(revision));
  h.open(1);
  await h.pass(0);
  for (let n = 0; n < 25; n += 1) {
    revision += 1;
    h.emit('files', { revision });
    await h.pass(LIST_EVERY_MS / 10);
  }
  await h.pass(LIST_EVERY_MS * 3);
  expect([h.asked.length, h.files.view().revision]).toEqual([4, 26]);
});

test('a list that did not come is asked for again, and what is not a list is none', async () => {
  const answers: unknown[] = [new TypeError('Failed to fetch'), { files: 'half' }, new RequestError(503, { error: 'not-connected' })];
  const h = hub(() => answers.shift() ?? list(4));
  h.open(4);
  for (const count of [1, 2, 3]) {
    await h.pass(0);
    expect([h.asked.length, h.files.why()]).toEqual([count, 'wait']);
    await h.pass(LIST_AGAIN_MS - 1);
    expect(h.asked).toHaveLength(count);
    await h.pass(1);
  }
  expect([h.asked.length, h.files.why(), h.files.view().revision]).toEqual([4, null, 4]);
  await h.pass(AGAIN_MS);
  expect(h.asked).toHaveLength(4);
});

test('a hub that began anew with fewer changes is asked again, and one with an app of before in its place has no files any more', async () => {
  let revision = 9;
  const h = hub(() => list(revision));
  h.open(9);
  await h.pass(LIST_EVERY_MS);
  revision = 2;
  h.open(2);
  await h.pass(LIST_EVERY_MS);
  expect([h.asked.length, h.files.view().revision]).toEqual([2, 2]);
  h.open();
  expect([h.files.why(), h.files.mayChange(), h.files.view().files, h.files.address(LAKE.id)]).toEqual(['none', false, [], null]);
  h.open(2);
  await h.pass(LIST_EVERY_MS);
  expect([h.asked.length, h.files.why(), h.files.view().files.length]).toEqual([3, null, 1]);
});

test('after a new start of the app the list is read once more under the same number: what was gone from the disk can be back, and the other way around', async () => {
  let lost: 'missing' | null = null;
  const h = hub(() => ({ ...list(3), files: [{ ...LAKE, ...(lost ? { lost } : {}) }] }));
  const open = async (boot?: string): Promise<unknown[]> => {
    h.emit('open', { revision: 1, role: 'edit', looks: 1, files: 3, ...(boot === undefined ? {} : { boot }) });
    await h.pass(LIST_EVERY_MS + TOGETHER_MS);
    return [h.asked.length, h.files.view().files[0]?.lost, h.files.address(LAKE.id) !== null];
  };
  expect(await open('one')).toEqual([1, undefined, true]);
  // the same app over a new connection has nothing else to say
  lost = 'missing';
  expect(await open('one')).toEqual([1, undefined, true]);
  h.told.mockClear();
  expect(await open('two')).toEqual([2, 'missing', false]);
  expect(h.told).toHaveBeenCalledTimes(1);
  lost = null;
  expect(await open('three')).toEqual([3, undefined, true]);
  // nothing else in it: it was read, and nobody is told
  h.told.mockClear();
  expect(await open('four')).toEqual([4, undefined, true]);
  expect(h.told).not.toHaveBeenCalled();
});

test('a list of the start before that comes in after the new one is read once more', async () => {
  let give: (view: unknown) => void = () => {};
  const answers = [new Promise((done) => { give = done; }), { ...list(3), files: [{ ...LAKE, lost: 'missing' }] }];
  const h = hub(() => answers.shift());
  h.emit('open', { revision: 1, role: 'edit', looks: 1, files: 3, boot: 'one' });
  await h.pass(LIST_EVERY_MS);
  h.emit('open', { revision: 1, role: 'edit', looks: 1, files: 3, boot: 'two' });
  give(list(3));
  await h.pass(LIST_EVERY_MS);
  expect([h.asked.length, h.files.view().files[0]?.lost]).toEqual([2, 'missing']);
});

test('files go to the hub one after the other; one that is busy is asked again, for a minute at most', async () => {
  const [busy, often] = [new RequestError(503, { error: 'busy' }), new RequestError(429, { error: 'too-many' })];
  const answers: unknown[] = [busy, often, { file: LAKE, same: false, revision: 1 }];
  const names: unknown[] = [];
  const h = hub((method, _path, body) => {
    if (method === 'GET') return list(1);
    names.push((body as { name: string }).name);
    return answers.shift() ?? busy;
  });
  h.open(0);
  const done: unknown[] = [];
  for (const name of ['avondmeer', 'strand']) void h.files.add(given(name, 1)).then((answer) => done.push('no' in answer ? answer.no : answer.file.name));
  await h.pass(0);
  expect(names).toEqual(['avondmeer']);
  await h.pass(TURN_MS * 2);
  expect([names, done]).toEqual([['avondmeer', 'avondmeer', 'avondmeer', 'strand'], ['avondmeer']]);
  await h.pass(PATIENCE_MS - TURN_MS);
  expect(done).toEqual(['avondmeer']);
  await h.pass(TURN_MS);
  const tries = names.length;
  expect(done).toEqual(['avondmeer', 'busy']);
  await h.pass(PATIENCE_MS);
  expect(names).toHaveLength(tries);
});

test('contents that did not come, or not whole, are told of when they can be asked for again', async () => {
  let contents: () => unknown = () => new TypeError('Failed to fetch');
  const h = hub((_method, path) => (path === 'api/files' ? list(1) : contents()));
  h.open(1);
  await h.pass(TOGETHER_MS);
  const wrong: (() => unknown)[] = [() => new TypeError('Failed to fetch'), () => new Response('{"error":"gone"}', { status: 404 }), () => new Response(new Uint8Array(2))];
  for (const [at, make] of wrong.entries()) {
    contents = make;
    h.told.mockClear();
    expect([await h.files.bytes(LAKE.id), await h.files.light(LAKE.id)]).toEqual([null, null]);
    await h.pass(TOGETHER_MS);
    expect(h.told).not.toHaveBeenCalled();
    if (at === 0) h.open(1);
    else await h.pass(AGAIN_MS);
    await h.pass(TOGETHER_MS);
    expect(h.told).toHaveBeenCalledTimes(1);
  }
  contents = () => new Response(new Uint8Array([1, 2, 3]));
  expect(await h.files.bytes(LAKE.id)).toEqual(new Uint8Array([1, 2, 3]));
  contents = () => ({ light: 'a map' });
  expect(await h.files.light(LAKE.id)).toBe('a map');
  h.told.mockClear();
  await h.pass(AGAIN_MS * 2);
  expect(h.told).not.toHaveBeenCalled();
});

test('what is lost, or has no small version, has no address', async () => {
  const [lost, bare] = [{ ...LAKE, id: 'b'.repeat(32), name: 'strand', aliases: [], lost: 'missing' as const }, { ...LAKE, aliases: [], light: false }];
  const h = hub(() => ({ ...list(1), files: [lost, bare] }));
  h.open(1);
  await h.pass(0);
  expect([h.files.address(lost.id), await h.files.bytes(lost.id), await h.files.light(lost.id)]).toEqual([null, null, null]);
  expect([h.files.address(bare.id), h.files.address(bare.id, 'small'), await h.files.bytes(bare.id, 'small'), await h.files.light(bare.id)]).toEqual([`/api/file/${bare.id}`, null, null, null]);
  expect(h.asked).toEqual(['GET api/files']);
});

test('a source that is stopped asks and tells nothing more, and leaves nothing waiting', async () => {
  const h = hub(() => list(1));
  h.open(1);
  await h.pass(0);
  h.told.mockClear();
  h.files.stop();
  h.emit('files', { revision: 2 });
  h.emit('unpaired', null);
  await h.pass(AGAIN_MS);
  expect([h.asked.length, h.told.mock.calls, h.waiting()]).toEqual([1, [], 0]);
});
