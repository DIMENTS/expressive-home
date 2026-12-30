import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { FILE_LIMITS, STORE_LIMITS, USERDATA_LIMITS } from '../../src/files/limits';
import { createUserdata, sealPieces, type Usage, type UserdataPath } from '../../src/home-server/userdata';

// A real folder; only what a disk does in between, or refuses, is looked at and put in its way here.
const disk = vi.hoisted(() => ({
  did: [] as string[],
  /** Every place that was opened, also only to read. */
  opened: [] as string[],
  /** At which step it stops, with which code; `half`: a part was written before that. */
  stops: null as null | { at: string; code: string },
  waits: null as null | Promise<void>,
  space: { bavail: 1e6, bsize: 4096, blocks: 1e7 } as { bavail: number; bsize: number; blocks: number } | null,
}));

vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  const name = (path: unknown): string => String(path).split('/').slice(-2).join('/');
  const step = async (what: string): Promise<void> => {
    disk.did.push(what);
    if (disk.stops && what.startsWith(disk.stops.at)) throw Object.assign(new Error(`${disk.stops.code}: ${what}`), { code: disk.stops.code });
  };
  const mocked = {
    ...real,
    open: async (path: string, flags?: string) => {
      disk.opened.push(path);
      const file = await real.open(path, flags);
      if (flags === undefined || flags === 'r') return file;
      const writeFile = file.writeFile.bind(file);
      const sync = file.sync.bind(file);
      file.writeFile = (async (bytes: Buffer) => {
        await disk.waits;
        if (disk.stops?.at === 'write') await writeFile(bytes.subarray(0, bytes.length / 2));
        await step(`write ${name(path)}`);
        await writeFile(bytes);
      }) as typeof file.writeFile;
      file.sync = async () => { await step(`sync ${name(path)}`); await sync(); };
      return file;
    },
    rename: async (from: string, to: string) => { await step(`rename ${name(from)} ${name(to)}`); await real.rename(from, to); },
    statfs: async () => { if (!disk.space) throw new Error('ENOSYS'); return disk.space; },
  };
  return { ...mocked, default: mocked };
});

const PIECE = FILE_LIMITS.piece;
const HEAD = 12;
const MORE = 12 + 16;
const PLENTY = { bavail: 1e6, bsize: 4096, blocks: 1e7 };

let folder = '';
beforeEach(() => {
  Object.assign(disk, { did: [], opened: [], stops: null, waits: null, space: PLENTY });
  folder = join(mkdtempSync(join(tmpdir(), 'mh-')), 'userdata');
});
afterEach(() => { rmSync(join(folder, '..'), { recursive: true, force: true }); });

type Deps = Parameters<typeof createUserdata>[0];
/** What the app keeps between two starts: the key. */
function home(more: Partial<Deps> = {}, kept: { key?: unknown } = {}) {
  const log = vi.fn();
  const save = vi.fn((key: string) => { kept.key = key; });
  const start = (over: Partial<Deps> = {}) => createUserdata({ folder, load: () => kept.key, save, random: randomBytes, log, ...more, ...over });
  return { kept, log, save, start, data: start() };
}
const on = (path: string): string => join(folder, path);
const bytesOf = (length: number): Buffer => Buffer.from(Array.from({ length }, (_, at) => (at * 31 + (at >> 8)) & 255));

describe('what is written', () => {
  test.each([['nothing', 0, 1], ['one byte', 1, 1], ['exactly one piece', PIECE, 1], ['one piece and one byte', PIECE + 1, 2], ['a megabyte and a half', 1_500_000, 4]])('comes back as it was: %s', async (_name, length, pieces) => {
    const { data } = home();
    const bytes = bytesOf(length);
    expect(await data.write('files/a', bytes)).toBe('ok');
    expect((await data.read('files/a'))!.equals(bytes)).toBe(true);
    expect(readFileSync(on('files/a'))).toHaveLength(HEAD + pieces * MORE + length);
    const each = [];
    for (let n = 0; n < pieces; n += 1) {
      const piece = await data.piece('files/a', n);
      expect(piece).toMatchObject({ pieces, total: length });
      each.push(piece!.bytes);
    }
    expect(Buffer.concat(each).equals(bytes)).toBe(true);
    for (const n of [-1, 0.5, pieces, NaN, Infinity]) expect([n, await data.piece('files/a', n)]).toEqual([n, null]);
  });

  test('one piece is read without the others: what happened to those changes nothing', async () => {
    const { data } = home();
    const bytes = bytesOf(3 * PIECE);
    await data.write('files/a', bytes);
    const sealed = readFileSync(on('files/a'));
    for (const n of [0, 2]) sealed.fill(0, HEAD + n * (MORE + PIECE), HEAD + (n + 1) * (MORE + PIECE));
    writeFileSync(on('files/a'), sealed);
    expect((await data.piece('files/a', 1))!.bytes.equals(bytes.subarray(PIECE, 2 * PIECE))).toBe(true);
    expect([await data.piece('files/a', 0), await data.piece('files/a', 2), await data.read('files/a')]).toEqual([null, null, null]);
  });

  test('is never the same on the disk twice, and nothing of it can be read there', async () => {
    const { data } = home();
    const text = 'a photo of the garden '.repeat(40);
    await data.write('files/a', Buffer.from(text));
    const first = readFileSync(on('files/a'));
    await data.write('files/a', Buffer.from(text));
    const second = readFileSync(on('files/a'));
    expect(first.subarray(HEAD).equals(second.subarray(HEAD))).toBe(false);
    for (const sealed of [first, second]) expect(sealed.toString('latin1')).not.toContain('garden');
    expect(readdirSync(on('files'))).toEqual(['a']);
  });

  test('is still there after a new start, and nothing that was not there comes back', async () => {
    const { start } = home();
    await start().write('stores/b', Buffer.from('milk'));
    const again = start();
    expect(String(await again.read('stores/b'))).toBe('milk');
    expect([await again.read('files/b'), await again.piece('files/b', 0)]).toEqual([null, null]);
  });

  test('with another size of a piece is read by the size it was written with', async () => {
    const { data, kept } = home();
    await data.write('files/a', Buffer.alloc(1));
    const [bytes, size] = [bytesOf(25), 10];
    const head = Buffer.alloc(HEAD);
    head.write('EHF\u0001', 'latin1');
    head.writeUInt32BE(bytes.length, 4);
    head.writeUInt32BE(size, 8);
    const pieces = [0, 1, 2].map((n) => {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', Buffer.from(kept.key as string, 'base64'), nonce);
      cipher.setAAD(Buffer.from(`files/a/${n}/3/${bytes.length}/${size}`));
      const inside = Buffer.concat([cipher.update(bytes.subarray(n * size, (n + 1) * size)), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), inside]);
    });
    writeFileSync(on('files/a'), Buffer.concat([head, ...pieces]));
    expect((await data.read('files/a'))!.equals(bytes)).toBe(true);
    expect((await data.piece('files/a', 2))!.bytes.equals(bytes.subarray(20))).toBe(true);
  });
});

describe('what is not as it was written is not there: never an error, never a part of it', () => {
  /** What is read of a file after something was done to it on the disk. */
  async function after(change: (sealed: Buffer) => Buffer, bytes = bytesOf(3 * PIECE)): Promise<unknown[]> {
    const { data } = home();
    await data.write('files/a', bytes);
    writeFileSync(on('files/a'), change(readFileSync(on('files/a'))));
    return [await data.read('files/a'), await data.piece('files/a', 0)];
  }
  const flip = (at: number, bit = 1) => (sealed: Buffer): Buffer => { sealed[at]! ^= bit; return sealed; };

  test.each(Array.from({ length: HEAD }, (_, at) => at))('a bit of the head: byte %i', async (at) => {
    for (const bit of [1, 128]) expect(await after(flip(at, bit), bytesOf(100))).toEqual([null, null]);
  });

  test.each([['the nonce', HEAD], ['the tag', HEAD + 12], ['the contents', HEAD + MORE], ['the last byte', HEAD + MORE + 99]])('a bit of %s', async (_name, at) => {
    expect(await after(flip(at), bytesOf(100))).toEqual([null, null]);
  });

  test('two pieces in each other’s place', async () => {
    const whole = MORE + PIECE;
    expect(await after((sealed) => Buffer.concat([sealed.subarray(0, HEAD), sealed.subarray(HEAD + whole, HEAD + 2 * whole), sealed.subarray(HEAD, HEAD + whole), sealed.subarray(HEAD + 2 * whole)]))).toEqual([null, null]);
  });

  test('a file that was cut off, also where a piece ends and also when the head says so, or that something was put behind', async () => {
    const shorter = (length: number) => (sealed: Buffer): Buffer => sealed.subarray(0, length);
    for (const length of [0, 3, HEAD, HEAD + MORE, HEAD + MORE + PIECE, HEAD + 3 * (MORE + PIECE) - 1]) expect([length, ...await after(shorter(length))]).toEqual([length, null, null]);
    expect(await after((sealed) => { sealed.writeUInt32BE(PIECE, 4); return sealed.subarray(0, HEAD + MORE + PIECE); })).toEqual([null, null]);
    // nothing at all is sealed too
    expect(await after((sealed) => { sealed.writeUInt32BE(0, 4); return sealed.subarray(0, HEAD); })).toEqual([null, null]);
    expect(await after((sealed) => Buffer.concat([sealed, Buffer.alloc(1)]))).toEqual([null, null]);
  });

  test('a head that speaks of far more than there is, or of pieces of nothing', async () => {
    const says = (length: number, size: number) => (sealed: Buffer): Buffer => { sealed.writeUInt32BE(length, 4); sealed.writeUInt32BE(size, 8); return sealed; };
    for (const [length, size] of [[0xffffffff, PIECE], [0xffffffff, 0xffffffff], [100, 0], [0, 0], [100, 1]] as const) expect(await after(says(length, size), bytesOf(100))).toEqual([null, null]);
  });

  test('a file under another name or in another group', async () => {
    const { data } = home();
    await data.write('files/a', Buffer.from('contents'));
    for (const path of ['files/b', 'files/a-s', 'stores/a'] as const) {
      writeFileSync(on(path), readFileSync(on('files/a')));
      expect([path, await data.read(path), await data.piece(path, 0)]).toEqual([path, null, null]);
    }
  });

  test('a file that was sealed with another key', async () => {
    const { data } = home();
    await data.write('files/a', Buffer.from('contents'));
    const other = home();
    await other.data.write('files/b', Buffer.alloc(1));
    expect([await other.data.read('files/a'), await other.data.piece('files/a', 0)]).toEqual([null, null]);
    expect([await home().data.read('files/a')]).toEqual([null]);
  });

  test('a folder where a file should be', async () => {
    const { data } = home();
    await data.ready();
    mkdirSync(on('files/a'));
    expect([await data.read('files/a'), await data.piece('files/a', 0), await data.names('files')]).toEqual([null, null, []]);
  });
});

describe('the key', () => {
  test('is made with the first thing that is written, once, and is never in the log', async () => {
    const { data, kept, save, log } = home();
    await data.ready();
    await data.read('files/a');
    expect([data.keyId(), save.mock.calls.length]).toEqual([null, 0]);
    await Promise.all([data.write('files/a', Buffer.alloc(1)), data.write('stores/b', Buffer.alloc(1))]);
    disk.stops = { at: 'write', code: 'ENOSPC' };
    await data.write('files/c', Buffer.alloc(1));
    expect(save).toHaveBeenCalledTimes(1);
    const key = Buffer.from(kept.key as string, 'base64');
    expect(key).toHaveLength(32);
    expect(data.keyId()).toBe(createHash('sha256').update(key).digest('hex').slice(0, 8));
    const told = log.mock.calls.flat().join('\n');
    expect(told).toContain('ENOSPC');
    for (const secret of [kept.key as string, key.toString('hex'), data.keyId()!]) expect(told).not.toContain(secret);
  });

  test('of before is used again', async () => {
    const { start, save } = home();
    const first = start();
    await first.write('files/a', Buffer.alloc(1));
    const second = start();
    expect(second.keyId()).toBe(first.keyId());
    await second.write('files/b', Buffer.alloc(1));
    expect(save).toHaveBeenCalledTimes(1);
  });

  test.each([[undefined], [null], [''], ['not a key'], [7], [Buffer.alloc(31).toString('base64')], [Buffer.alloc(33).toString('base64')]])('that cannot be one is as none: %j', async (key) => {
    const { data, save } = home({}, { key });
    expect(data.keyId()).toBeNull();
    expect(await data.write('files/a', Buffer.alloc(1))).toBe('ok');
    expect(save).toHaveBeenCalledTimes(1);
  });

  test('that cannot be kept is not used: what it sealed would be lost after a new start', async () => {
    const save = vi.fn(() => { throw new Error('the settings are full'); });
    const { data, log } = home({ save });
    expect([await data.write('files/a', Buffer.alloc(1)), data.keyId(), existsSync(on('files/a'))]).toEqual(['disk', null, false]);
    expect(await data.write('files/a', Buffer.alloc(1))).toBe('disk');
    expect(save).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalled();
  });

  test('that cannot be read now is not replaced by another', async () => {
    const { data: before, kept } = home();
    await before.write('files/a', Buffer.from('contents'));
    let broken = true;
    const save = vi.fn();
    const { data } = home({ save, load: () => { if (broken) throw new Error('busy'); return kept.key; } });
    expect([data.keyId(), await data.write('files/b', Buffer.alloc(1)), save.mock.calls.length]).toEqual([null, 'disk', 0]);
    broken = false;
    expect([String(await data.read('files/a')), await data.write('files/b', Buffer.alloc(1)), save.mock.calls.length]).toEqual(['contents', 'ok', 0]);
  });
});

describe('writing', () => {
  test('goes to a name for the time being, onto the disk, and only then to its own name', async () => {
    const { data } = home();
    await data.write('files/a', Buffer.from('one'));
    expect(disk.did).toEqual(['write files/.a', 'sync files/.a', 'rename files/.a files/a']);
  });

  test.each(['write', 'sync', 'rename'])('that stops at the %s leaves what was there, and nothing half', async (at) => {
    const { data, log } = home();
    await data.write('files/a', Buffer.from('before'));
    for (const code of ['ENOSPC', 'EIO']) {
      disk.stops = { at, code };
      expect(await data.write('files/a', Buffer.from('after'))).toBe('disk');
      expect(await data.write('files/new', Buffer.from('after'))).toBe('disk');
    }
    expect(readdirSync(on('files'))).toEqual(['a']);
    expect(String(await data.read('files/a'))).toBe('before');
    expect(log.mock.calls.flat().join('\n')).toContain('EIO');
    disk.stops = null;
    expect([await data.write('files/a', Buffer.from('after')), String(await data.read('files/a'))]).toEqual(['ok', 'after']);
  });

  test('and taking away go one after another, in the order they were asked; reading does not wait for them', async () => {
    const { data } = home();
    await data.write('files/a', Buffer.from('before'));
    let go = (): void => {};
    disk.waits = new Promise<void>((done) => { go = done; });
    const said: string[] = [];
    const all = [
      data.write('files/a', Buffer.from('one')).then(() => said.push('one')),
      data.remove('files/a').then(() => said.push('gone')),
      data.write('files/b', Buffer.from('two')).then(() => said.push('two')),
      data.write('files/a', Buffer.from('last')).then(() => said.push('last')),
    ];
    expect([String(await data.read('files/a')), said]).toEqual(['before', []]);
    go();
    await Promise.all(all);
    expect([said, String(await data.read('files/a')), String(await data.read('files/b'))]).toEqual([['one', 'gone', 'two', 'last'], 'last', 'two']);
  });
});

describe('the folder', () => {
  test('is made where there is none, with both groups', async () => {
    const { data } = home();
    expect(await data.ready()).toBe(true);
    expect(readdirSync(folder).sort()).toEqual(['files', 'stores']);
  });

  test('is cleared of what was left halfway, in both groups; what was written is still there', async () => {
    const { start } = home();
    const before = start();
    for (const path of ['files/a', 'stores/a'] as const) await before.write(path, Buffer.from(path));
    for (const path of ['files/.a', 'files/.b-s', 'stores/.c']) writeFileSync(on(path), 'half');
    const data = start();
    expect(await data.ready()).toBe(true);
    expect([readdirSync(on('files')), readdirSync(on('stores'))]).toEqual([['a'], ['a']]);
    expect([String(await data.read('files/a')), String(await data.read('stores/a'))]).toEqual(['files/a', 'stores/a']);
  });

  test('is looked at once, also when two ask, and never in the middle of a writing', async () => {
    const { data } = home();
    const written = data.write('files/a', Buffer.from('one'));
    expect(await Promise.all([data.ready(), data.ready(), written])).toEqual([true, true, 'ok']);
    writeFileSync(on('files/.b'), 'half');
    expect([await data.ready(), readdirSync(on('files'))]).toEqual([true, ['.b', 'a']]);
  });

  test('that cannot be written in is no place to keep anything: that is told, and nothing fails', async () => {
    writeFileSync(join(folder, '..', 'taken'), '');
    const { data, save, log } = home({ folder: join(folder, '..', 'taken', 'userdata') });
    expect(await data.ready()).toBe(false);
    expect([await data.write('files/a', Buffer.alloc(1)), await data.read('files/a'), await data.piece('files/a', 0), await data.names('files'), await data.remove('files/a')]).toEqual(['disk', null, null, [], undefined]);
    expect([save.mock.calls.length, log.mock.calls.length]).toEqual([0, 1]);
  });

  test('tells which files there are of a group and when each was written, without what was left halfway', async () => {
    const { data } = home();
    for (const path of ['files/a', 'files/a-s', 'stores/b'] as const) await data.write(path, Buffer.alloc(1));
    writeFileSync(on('files/.c'), 'half');
    writeFileSync(on('files/Not-ours.txt'), '');
    utimesSync(on('files/a'), 1000, 2000);
    const names = await data.names('files');
    expect(names.map(({ name }) => name).sort()).toEqual(['a', 'a-s']);
    expect(names.find(({ name }) => name === 'a')!.at).toBe(2_000_000);
    expect(Math.abs(names.find(({ name }) => name === 'a-s')!.at - Date.now())).toBeLessThan(60_000);
    await data.remove('files/a');
    await data.remove('files/never-there');
    expect([(await data.names('files')).map(({ name }) => name), await data.read('files/a')]).toEqual([['a-s'], null]);
  });

  const noPaths = ['files/../stores/a', 'files/..', 'files/', 'files/a/b', 'files/A', 'files/.a', 'files/a b', 'files/a\n', '/files/a', 'other/a', 'files', '', `files/${'a'.repeat(81)}`];

  test.each(noPaths)('opens nothing to read under a name such as %j', async (name) => {
    const { data } = home();
    // there is a key and there are files, so that only the name is in the way
    for (const path of ['files/a', 'stores/a'] as const) await data.write(path, Buffer.from('x'));
    disk.opened = [];
    expect([await data.read(name as UserdataPath), await data.piece(name as UserdataPath, 0), disk.opened]).toEqual([null, null, []]);
    expect([String(await data.read('stores/a')), disk.opened]).toEqual(['x', [on('stores/a')]]);
  });

  test.each(noPaths)('takes nothing in under a name such as %j', async (name) => {
    const { data } = home();
    await data.ready();
    const path = name as UserdataPath;
    expect([await data.write(path, Buffer.from('x')), await data.read(path), await data.piece(path, 0)]).toEqual(['disk', null, null]);
    writeFileSync(on('stores/a'), 'x');
    await data.remove(path);
    expect([readdirSync(folder).sort(), readdirSync(on('files')), readdirSync(on('stores'))]).toEqual([['files', 'stores'], [], ['a']]);
  });
});

describe('whether something still fits', () => {
  const none: Usage = { bytes: 0, files: 0 };
  /** Files and stores that say they use so much. */
  const using = (files: Partial<Usage>, stores: Partial<Usage> = {}, more: Partial<Deps> = {}) => {
    const { data } = home({ free: async () => null, ...more });
    data.counts('files', () => ({ ...none, ...files }));
    data.counts('stores', () => ({ ...none, ...stores }));
    return data;
  };

  test('is up to its own group first: in bytes and in files', async () => {
    const files = using({ bytes: FILE_LIMITS.bytes - 10, files: FILE_LIMITS.files - 1 });
    expect(await files.fits('files', { bytes: 10, files: 1 })).toBe('ok');
    expect(await files.fits('files', { bytes: 11, files: 1 })).toBe('full');
    expect(await files.fits('files', { bytes: 10, files: 2 })).toBe('count');
    const stores = using({}, { bytes: STORE_LIMITS.bytes - 10, files: STORE_LIMITS.files - 1 });
    expect(await stores.fits('stores', { bytes: 10, files: 1 })).toBe('ok');
    expect(await stores.fits('stores', { bytes: 11, files: 1 })).toBe('full');
    expect(await stores.fits('stores', { bytes: 10, files: 2 })).toBe('count');
  });

  test('and then to both together', async () => {
    const bytes = using({ bytes: FILE_LIMITS.bytes - 1000 }, { bytes: USERDATA_LIMITS.bytes - FILE_LIMITS.bytes + 990 });
    expect(await bytes.fits('files', { bytes: 10, files: 1 })).toBe('ok');
    expect(await bytes.fits('files', { bytes: 11, files: 1 })).toBe('full');
    const files = using({ files: FILE_LIMITS.files - 10 }, { files: USERDATA_LIMITS.files - FILE_LIMITS.files + 9 });
    expect(await files.fits('files', { bytes: 1, files: 1 })).toBe('ok');
    expect(await files.fits('files', { bytes: 1, files: 2 })).toBe('count');
  });

  test('is asked anew every time, and a group that says nothing uses nothing', async () => {
    const { data } = home({ free: async () => null });
    expect(await data.fits('files', { bytes: FILE_LIMITS.bytes, files: 1 })).toBe('ok');
    let bytes = 0;
    data.counts('files', () => ({ bytes, files: 0 }));
    expect(await data.fits('files', { bytes: 1, files: 1 })).toBe('ok');
    bytes = FILE_LIMITS.bytes;
    expect(await data.fits('files', { bytes: 1, files: 1 })).toBe('full');
    // what asks for no more room is never refused, also when there is too much already
    bytes = FILE_LIMITS.bytes * 2;
    expect(await data.fits('files', none)).toBe('ok');
  });

  test('leaves room on the hub itself', async () => {
    const ask = vi.fn(async (_folder: string): Promise<number | null> => USERDATA_LIMITS.spare + 10);
    const data = using({}, {}, { free: ask });
    expect([await data.fits('files', { bytes: 10, files: 1 }), await data.fits('files', { bytes: 11, files: 1 })]).toEqual(['ok', 'disk']);
    expect(ask).toHaveBeenCalledWith(folder);
    // what is written again takes that room as well, although nothing more is counted, and also when there is too much already
    expect([await data.fits('files', none, 10), await data.fits('files', none, 11)]).toEqual(['ok', 'disk']);
    expect(await using({ bytes: FILE_LIMITS.bytes * 2 }).fits('files', none, 11)).toBe('ok');
    expect(await using({}, {}, { free: async () => { throw new Error('no'); } }).fits('files', { bytes: 11, files: 1 })).toBe('ok');
  });

  test('asks the disk itself for what is free, and goes by its own limits where that cannot be told', async () => {
    const { data } = home();
    await data.ready();
    disk.space = { bavail: USERDATA_LIMITS.spare / 4096, bsize: 4096, blocks: 1e7 };
    expect(await data.fits('files', { bytes: 1, files: 1 })).toBe('disk');
    disk.space = { bavail: USERDATA_LIMITS.spare / 4096 + 1, bsize: 4096, blocks: 1e7 };
    expect(await data.fits('files', { bytes: 4096, files: 1 })).toBe('ok');
    for (const space of [null, { bavail: 0, bsize: 0, blocks: 0 }]) {
      disk.space = space;
      expect(await data.fits('files', { bytes: 1, files: 1 })).toBe('ok');
      expect(await data.fits('files', { bytes: FILE_LIMITS.bytes + 1, files: 1 })).toBe('full');
    }
  });
});

test('sealing takes as many pieces as there are, and one for nothing at all', () => {
  const key = randomBytes(32);
  for (const [length, pieces] of [[0, 1], [1, 1], [PIECE, 1], [PIECE + 1, 2]] as const) expect(sealPieces(key, 'files/a', new Uint8Array(length))).toHaveLength(HEAD + pieces * MORE + length);
});
