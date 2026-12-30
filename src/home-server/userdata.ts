import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import * as disk from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import { FILE_LIMITS, STORE_LIMITS, USERDATA_LIMITS } from '../files/limits';

// The one folder of the app on the hub that holds larger things: files of the house, and what widgets keep. Whatever is in
// it is sealed, as Homey can serve that folder to others.

export type UserdataGroup = 'files' | 'stores';
/** After the slash only small letters, digits and dashes, at most 80 of them. */
export type UserdataPath = `${UserdataGroup}/${string}`;
export interface Usage { bytes: number; files: number }

export interface UserdataDeps {
  folder: string;
  /** The key as it was kept; throws when that cannot be told now. */
  load(): unknown;
  save(key: string): void;
  random(size: number): Buffer;
  /** How many bytes are free where the folder is; null: that cannot be told. */
  free?(folder: string): Promise<number | null>;
  log?(text: string): void;
}

const GROUPS: readonly UserdataGroup[] = ['files', 'stores'];
const LIMITS: Readonly<Record<UserdataGroup, Usage>> = { files: FILE_LIMITS, stores: STORE_LIMITS };
const PATH = /^(?:files|stores)\/[a-z0-9-]{1,80}$/;
const NAME = /^[a-z0-9-]{1,80}$/;
/** What is being written has a dot before its name, so that it never is the name of a file. */
const HALF = /^\.[a-z0-9-]{1,80}$/;

const KEY = 32;
const NONCE = 12;
const TAG = 16;
const MORE = NONCE + TAG;

/**
 * A file on the disk starts with this and with version 1; then how much there is in it, and how much every piece holds, so
 * that it can still be read when pieces get another size. Then the pieces, each with its nonce and its tag before it.
 */
const START = Buffer.from('EHF\u0001', 'latin1');
const HEAD = START.length + 8;

interface Shape { length: number; size: number; pieces: number }

/** Nothing at all is one piece too: without a seal it could be anybody's. */
const piecesOf = (length: number, size: number): number => Math.max(1, Math.ceil(length / size));
/** What a piece belongs to is sealed with it: in another place, of another file or of a shorter one it does not open. */
const placeOf = (path: string, n: number, { length, size, pieces }: Shape): Buffer => Buffer.from(`${path}/${n}/${pieces}/${length}/${size}`);

/** What stands on the disk for these contents: AES-256-GCM, a piece at a time, so that one can be opened without the rest. */
export function sealPieces(key: Buffer, path: UserdataPath, bytes: Uint8Array): Buffer {
  const size = FILE_LIMITS.piece;
  const shape: Shape = { length: bytes.length, size, pieces: piecesOf(bytes.length, size) };
  const head = Buffer.alloc(HEAD);
  START.copy(head);
  head.writeUInt32BE(shape.length, START.length);
  head.writeUInt32BE(shape.size, START.length + 4);
  return Buffer.concat([head, ...Array.from({ length: shape.pieces }, (_, n) => {
    const nonce = randomBytes(NONCE);
    const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG });
    cipher.setAAD(placeOf(path, n, shape));
    const inside = Buffer.concat([cipher.update(bytes.subarray(n * size, (n + 1) * size)), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), inside]);
  })]);
}

/** Throws when anything of it is not as it was sealed. */
function openPiece(key: Buffer, path: string, shape: Shape, n: number, sealed: Buffer): Buffer {
  const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, NONCE), { authTagLength: TAG });
  decipher.setAAD(placeOf(path, n, shape));
  decipher.setAuthTag(sealed.subarray(NONCE, MORE));
  return Buffer.concat([decipher.update(sealed.subarray(MORE)), decipher.final()]);
}

/** Null when the head is not one, or says anything else than how much there is on the disk. */
function shapeOf(head: Buffer, onDisk: number): Shape | null {
  if (!head.subarray(0, START.length).equals(START)) return null;
  const [length, size] = [head.readUInt32BE(START.length), head.readUInt32BE(START.length + 4)];
  if (size === 0) return null;
  const pieces = piecesOf(length, size);
  return onDisk === HEAD + pieces * MORE + length ? { length, size, pieces } : null;
}

/** So many bytes from that place; throws when they are not there. */
async function bytesAt(file: FileHandle, at: number, length: number): Promise<Buffer> {
  const bytes = Buffer.alloc(length);
  for (let done = 0; done < length;) {
    const { bytesRead } = await file.read(bytes, done, length - done, at + done);
    if (bytesRead === 0) throw new Error('It ends too soon');
    done += bytesRead;
  }
  return bytes;
}

/** Null where Node cannot tell it, or the disk says it has no size at all. */
async function freeOnDisk(folder: string): Promise<number | null> {
  // a hub with an older Node has no such question
  if (typeof disk.statfs !== 'function') return null;
  const { bavail, bsize, blocks } = await disk.statfs(folder);
  return blocks > 0 ? bavail * bsize : null;
}

function keyFrom(kept: unknown): Buffer | null {
  const key = typeof kept === 'string' ? Buffer.from(kept, 'base64') : null;
  return key?.length === KEY ? key : null;
}

/** Only the code: what else an error says could hold more than belongs in a log. */
const codeOf = (error: unknown): string => String((error as { code?: unknown } | null)?.code ?? 'no code');
const over = (used: number, more: number, most: number): boolean => more > 0 && used + more > most;

/**
 * Files of the house and what widgets keep, sealed in one folder. Nothing here throws: what cannot be read is null, and what
 * cannot be written is `disk`. Whoever writes asks `fits` first; only that looks at what has to stay free on the hub.
 */
export function createUserdata(deps: UserdataDeps) {
  let key: Buffer | null = null;
  const usages = new Map<UserdataGroup, () => Usage>();
  const free = deps.free ?? freeOnDisk;

  /** The key there is; throws when it cannot be told whether there is one. */
  const kept = (): Buffer | null => (key ??= keyFrom(deps.load()));
  const known = (): Buffer | null => { try { return kept(); } catch { return null; } };

  /** The key to seal with, made the first time. Null when it cannot be kept: what it sealed would be lost with the next start. */
  function sealWith(): Buffer | null {
    try {
      const before = kept();
      if (before) return before;
      const made = deps.random(KEY);
      deps.save(made.toString('base64'));
      return (key = made);
    } catch {
      deps.log?.('The key for files cannot be read or kept now; nothing was written');
      return null;
    }
  }

  // writing and taking away go one after another; reading waits for nobody
  let last: Promise<unknown> = Promise.resolve();
  function inTurn<T>(act: () => Promise<T>): Promise<T> {
    const next = last.then(act);
    last = next.catch(() => {});
    return next;
  }

  /** Both groups are there and can be written in; what was left halfway by a stop goes. */
  async function look(): Promise<boolean> {
    try {
      for (const group of GROUPS) {
        const inside = join(deps.folder, group);
        await disk.mkdir(inside, { recursive: true });
        await disk.access(inside, constants.R_OK | constants.W_OK | constants.X_OK);
        for (const name of await disk.readdir(inside)) if (HALF.test(name)) await disk.rm(join(inside, name), { force: true }).catch(() => {});
      }
      return true;
    } catch (error) {
      deps.log?.(`There is no folder to keep files in: ${codeOf(error)}`);
      return false;
    }
  }
  let looked: Promise<boolean> | null = null;
  const ready = (): Promise<boolean> => (looked ??= inTurn(look));

  /** Whatever writes comes after the first look, also when nobody asked for that. */
  function changing<T>(path: UserdataPath, act: (path: string) => Promise<T>, otherwise: T): Promise<T> {
    const looking = ready();
    return inTurn(async () => (PATH.test(path) && (await looking) ? act(join(deps.folder, path)) : otherwise));
  }

  async function put(path: UserdataPath, place: string, bytes: Uint8Array): Promise<'ok' | 'disk'> {
    const sealing = sealWith();
    if (!sealing) return 'disk';
    const [group, name] = path.split('/') as [string, string];
    const half = join(deps.folder, group, `.${name}`);
    try {
      const file = await disk.open(half, 'w');
      try {
        await file.writeFile(sealPieces(sealing, path, bytes));
        // without this a file with its new name can be empty after the power went
        await file.sync();
      } finally {
        await file.close();
      }
      await disk.rename(half, place);
      return 'ok';
    } catch (error) {
      deps.log?.(`A file could not be written: ${codeOf(error)}`);
      await disk.rm(half, { force: true }).catch(() => {});
      return 'disk';
    }
  }

  /** Something of a file that is as it was written; null for anything else. */
  async function reading<T>(path: UserdataPath, act: (shape: Shape, piece: (n: number) => Promise<Buffer>) => Promise<T | null>): Promise<T | null> {
    const opening = known();
    if (!PATH.test(path) || !opening) return null;
    let file: FileHandle | null = null;
    try {
      file = await disk.open(join(deps.folder, path), 'r');
      const from = file;
      const shape = shapeOf(await bytesAt(from, 0, HEAD), (await from.stat()).size);
      if (!shape) return null;
      const { length, size } = shape;
      return await act(shape, async (n) => openPiece(opening, path, shape, n, await bytesAt(from, HEAD + n * (MORE + size), MORE + Math.min(size, length - n * size))));
    } catch {
      return null;
    } finally {
      await file?.close().catch(() => {});
    }
  }

  return {
    /** The folder is there and can be written in; false: nothing can be kept here until the next start. */
    ready,
    /** Which key it is, without telling anything of it; null while nothing was ever written. */
    keyId(): string | null {
      const now = known();
      return now && createHash('sha256').update(now).digest('hex').slice(0, 8);
    },
    /** All of it or nothing: when it stops halfway, what was there still is. */
    write: (path: UserdataPath, bytes: Uint8Array): Promise<'ok' | 'disk'> => changing(path, (place) => put(path, place, bytes), 'disk'),
    read: (path: UserdataPath): Promise<Buffer | null> => reading(path, async ({ pieces }, piece) => {
      const all: Buffer[] = [];
      for (let n = 0; n < pieces; n += 1) all.push(await piece(n));
      return Buffer.concat(all);
    }),
    /** One piece, counted from 0, without reading the others. */
    piece: (path: UserdataPath, n: number): Promise<{ bytes: Buffer; pieces: number; total: number } | null> => reading(path, async ({ pieces, length }, piece) => (
      Number.isInteger(n) && n >= 0 && n < pieces ? { bytes: await piece(n), pieces, total: length } : null
    )),
    remove: (path: UserdataPath): Promise<void> => changing(path, async (place) => {
      await disk.rm(place, { force: true }).catch((error: unknown) => { deps.log?.(`A file could not be taken away: ${codeOf(error)}`); });
    }, undefined),
    /** Every file of a group, with when it was written. */
    async names(group: UserdataGroup): Promise<{ name: string; at: number }[]> {
      const inside = join(deps.folder, group);
      const names = await disk.readdir(inside).catch(() => []);
      const files = await Promise.all(names.filter((name) => NAME.test(name)).map(async (name) => {
        const about = await disk.stat(join(inside, name)).catch(() => null);
        return about?.isFile() ? [{ name, at: Math.round(about.mtimeMs) }] : [];
      }));
      return files.flat();
    },
    /** What a group uses it says itself, each time it is asked. */
    counts(group: UserdataGroup, usage: () => Usage): void { usages.set(group, usage); },
    /**
     * Whether so much more has room: in its group, in the folder and on the hub. What asks for no more is never refused.
     * `writes`: how much is written for it, where that is not the same: what was lost already counts, and still takes its room.
     */
    async fits(group: UserdataGroup, extra: Usage, writes: number = extra.bytes): Promise<'ok' | 'full' | 'count' | 'disk'> {
      const none: Usage = { bytes: 0, files: 0 };
      const used = new Map(GROUPS.map((each) => [each, usages.get(each)?.() ?? none]));
      const [own, all] = [used.get(group)!, [...used.values()].reduce((sum, { bytes, files }) => ({ bytes: sum.bytes + bytes, files: sum.files + files }), none)];
      if (over(own.files, extra.files, LIMITS[group].files) || over(all.files, extra.files, USERDATA_LIMITS.files)) return 'count';
      if (over(own.bytes, extra.bytes, LIMITS[group].bytes) || over(all.bytes, extra.bytes, USERDATA_LIMITS.bytes)) return 'full';
      const left = writes > 0 ? await free(deps.folder).catch(() => null) : null;
      return left !== null && left < USERDATA_LIMITS.spare + writes ? 'disk' : 'ok';
    },
  };
}

export type Userdata = ReturnType<typeof createUserdata>;
