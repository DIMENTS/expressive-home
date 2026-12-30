import { createHash } from 'node:crypto';
import { detectImageMime } from '../controls/camera-image';
import { checkFile, type CheckedFile } from '../files/check';
import { addFile, applyFileOps, COLOURS, expireTrash, goneNames, isClaim, isColour, normalizeFilesDoc, parseFileOps, pointing, usageOf, viewOf } from '../files/index';
import { FILE_LIMITS, FILE_READS } from '../files/limits';
import { isFileName } from '../files/names';
import { iconOfOther, keptOffTiles } from '../files/no-tile';
import type { FileKind, FilePart, FilesDoc, FilesNo, FilesView, FileType, NewFile, SeenFile, StoredFile } from '../files/types';
import type { Userdata, UserdataPath } from './userdata';

// The files of the house on the hub: the list in the settings of the app, the contents sealed in its folder. Contents are
// written before the list names them and go after it no longer does, so an app that stops halfway leaves at most contents
// that nobody names.

export interface SharedFilesDeps {
  /** The list as it was kept; throws when that cannot be told now. */
  load(): unknown;
  save(doc: FilesDoc): void;
  userdata: Userdata;
  now(): number;
  random(size: number): Buffer;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** The names that widgets still have, of files that may be gone: no other file gets one of those. */
  held?(): ReadonlySet<string>;
  log?(text: string): void;
}

type Piece = { bytes: Buffer; pieces: number; total: number };

const DAY_MS = 86_400_000;
/** So much further than the time that went by, and the clock was put right. */
const CLOCK_MS = 3_600_000;
/** What stands in the folder of a file: its number, and for the small version and the light map a letter behind it. */
const CONTENTS = /^([0-9a-f]{32})(?:-[sl])?$/;

type Obj = Record<string, unknown>;
const isRecord = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Where a part of a file is kept; null when it has no such part. */
function nameOf({ id, small, light }: Pick<StoredFile, 'id' | 'small' | 'light'>, part: FilePart): string | null {
  if (part === 'whole') return id;
  if (part === 'small') return small > 0 ? `${id}-s` : null;
  return part === 'light' && light ? `${id}-l` : null;
}
const partsOf = (file: Pick<StoredFile, 'id' | 'small' | 'light'>): string[] => (['whole', 'small', 'light'] as const).flatMap((part) => nameOf(file, part) ?? []);
const pathOf = (name: string): UserdataPath => `files/${name}`;

/** What a part is, by the kind of the file; a small version can be another kind of picture than its photo, and its beginning tells. */
export const typeOf = (file: Pick<StoredFile, 'type'>, part: FilePart, beginning: Uint8Array): FileType => (part === 'small' && detectImageMime(beginning)) || file.type;

/** Bytes written as text; null for anything that is not exactly that. */
function bytesFrom(value: unknown): Uint8Array | null {
  if (typeof value !== 'string') return null;
  const bytes = Buffer.from(value, 'base64');
  return bytes.toString('base64') === value ? bytes : null;
}

/** A file as it comes from a page, with its contents as text; null when that is not how one comes. What it holds is not looked at yet. */
function newFileFrom(raw: unknown): NewFile | null {
  if (!isRecord(raw)) return null;
  const { name, kind, light, colours, average, from = 'house', claim, replace } = raw;
  const [whole, small] = [bytesFrom(raw['data']), raw['small'] === undefined ? undefined : bytesFrom(raw['small'])];
  if (!isFileName(name) || !whole || small === null || (light !== undefined && typeof light !== 'string')) return null;
  if ((replace !== undefined && !isFileName(replace)) || (from !== 'house' && from !== 'package')) return null;
  if (colours !== undefined && !(Array.isArray(colours) && colours.length <= COLOURS && colours.every(isColour))) return null;
  if ((average !== undefined && !isColour(average)) || (claim !== undefined && !isClaim(claim))) return null;
  return {
    name, kind: kind as FileKind, whole, from, ...(small ? { small } : {}), ...(light === undefined ? {} : { light }),
    ...(colours?.length ? { colours } : {}), ...(average === undefined ? {} : { average }), ...(claim === undefined ? {} : { claim }), ...(replace === undefined ? {} : { replace }),
  };
}

/** So many at the same time; the others wait until it is their turn. */
function atOnce(most: number) {
  let open = 0;
  const waiting: (() => void)[] = [];
  return async <T>(act: () => Promise<T>): Promise<T> => {
    // whoever is done gives its place to the next
    if (open < most) open += 1;
    else await new Promise<void>((go) => { waiting.push(go); });
    try {
      return await act();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else open -= 1;
    }
  };
}

/** What was read last, up to so many bytes; what nobody asked for the longest goes first. */
function createAtHand(most: number) {
  const pieces = new Map<string, Piece>();
  let size = 0;
  const drop = (name: string): void => {
    size -= pieces.get(name)?.bytes.length ?? 0;
    pieces.delete(name);
  };
  return {
    get(name: string): Piece | null {
      const found = pieces.get(name);
      if (!found) return null;
      pieces.delete(name);
      pieces.set(name, found);
      return found;
    },
    put(name: string, piece: Piece): void {
      drop(name);
      pieces.set(name, piece);
      size += piece.bytes.length;
      for (const oldest of pieces.keys()) {
        if (size <= most) break;
        drop(oldest);
      }
    },
  };
}

/**
 * The library of the house. Nothing here throws: what cannot be done says why not, and what cannot be read is null. A file
 * whose contents are gone, or were sealed with another key, stays in the list and says so; adding it again makes it whole.
 */
export function createSharedFiles(deps: SharedFilesDeps) {
  const { userdata } = deps;
  let doc: FilesDoc = normalizeFilesDoc(null);
  /** The settings said what there is, so contents that the list does not name are nobody's. */
  let told = false;
  let readable = true;
  try {
    const kept = deps.load();
    doc = normalizeFilesDoc(kept);
    told = isRecord(kept) && Array.isArray(kept['files']) && Array.isArray(kept['trash']);
  } catch {
    readable = false;
    deps.log?.('The list of files cannot be read now, so there are no files until the next start');
  }
  userdata.counts('files', () => usageOf(doc));

  /** What there is in the folder and was not found to be broken. */
  let there: ReadonlySet<string> = new Set();
  const listeners = new Set<(revision: number) => void>();
  const at = (): string => new Date(deps.now()).toISOString();
  const key = (): string => deps.random(8).toString('hex');

  /** What became of the contents of each file, by what is known now. */
  function lost(): (file: StoredFile) => 'key' | 'missing' | null {
    const seal = userdata.keyId();
    return (file) => (partsOf(file).some((name) => !there.has(name)) ? 'missing' : file.seal === seal ? null : 'key');
  }
  const view = (who: 'edit' | 'use' | 'away'): FilesView => viewOf(doc, who, { lost: lost(), noTile: keptOffTiles, other: iconOfOther });
  const info = (id: string, trash = false): StoredFile | null => [...doc.files, ...(trash ? doc.trash : [])].find((file) => file.id === id) ?? null;

  async function look(): Promise<boolean> {
    if (!readable || !(await userdata.ready())) return false;
    let found = await userdata.names('files');
    // a folder that cannot be read for a moment looks as empty as one that is
    if (found.length === 0 && doc.files.length + doc.trash.length > 0) found = await userdata.names('files');
    there = new Set(found.map(({ name }) => name));
    if (!told) {
      // the list that is kept next says what there is, so it has to say of these that they were there before it
      const [named, ids] = [pointing(doc), new Set(found.flatMap(({ name }) => CONTENTS.exec(name)?.[1] ?? []))];
      const unknown = [...ids].filter((id) => !named.has(id)).map((id) => ({ id }));
      if (unknown.length > 0) doc = { ...doc, unread: [...(doc.unread ?? []), ...unknown] };
    }
    return true;
  }
  const looked = look();

  // adding, changing and tidying up go one after another, so each knows what the one before it left
  let last: Promise<unknown> = looked;
  function inTurn<T>(act: () => Promise<T>): Promise<T> {
    const next = last.then(act);
    last = next.catch(() => {});
    return next;
  }

  async function takeAway(names: readonly string[]): Promise<void> {
    for (const name of names) await userdata.remove(pathOf(name));
    there = new Set([...there].filter((name) => !names.includes(name)));
  }

  /** Another list, kept first; then the contents go that nothing names any more. False: it could not be kept, and nothing changed. */
  async function become(next: FilesDoc): Promise<boolean> {
    try {
      deps.save(next);
    } catch {
      deps.log?.('The list of files could not be kept; nothing was changed');
      return false;
    }
    const before = doc;
    doc = next;
    const named = pointing(next);
    // a line that cannot be read may speak of contents in a way that is not known here
    const unread = JSON.stringify(next.unread ?? []);
    const gone = [...before.files, ...before.trash].filter(({ id }) => !named.has(id) && !unread.includes(id));
    await takeAway([...new Set(gone.flatMap(partsOf))]);
    for (const listener of [...listeners]) listener(doc.revision);
    return true;
  }

  /** All parts of a file, or nothing. */
  async function write(file: Pick<StoredFile, 'id' | 'small' | 'light'>, { whole, small }: CheckedFile, light: string | undefined): Promise<boolean> {
    const parts: Record<FilePart, Uint8Array | undefined> = { whole, small, light: light === undefined ? undefined : Buffer.from(light) };
    for (const part of ['whole', 'small', 'light'] as const) {
      const [name, bytes] = [nameOf(file, part), parts[part]];
      if (!name || !bytes) continue;
      if (await userdata.write(pathOf(name), bytes) !== 'ok') {
        await takeAway(partsOf(file));
        return false;
      }
      there = new Set([...there, name]);
    }
    return true;
  }

  async function add(by: string, raw: unknown): Promise<{ file: SeenFile; same: boolean; revision: number } | { no: FilesNo }> {
    const given = newFileFrom(raw);
    if (!given) return { no: 'bad' };
    const checked = checkFile(given);
    if ('no' in checked) return checked;
    const { type, whole, small, width, height, variable } = checked;
    const { name, kind, light, colours, average, from = 'house', claim, replace } = given;
    const hash = createHash('sha256').update(whole).digest('hex');

    // the same contents are not kept twice, so those that are there have to open; if not, this makes them whole
    const alike = new Map([...doc.files, ...doc.trash].filter((line) => line.hash === hash && line.kind === kind).map((line) => [line.id, line]));
    for (const line of alike.values()) {
      const parts = lost()(line) ? [] : partsOf(line);
      for (const part of parts) if (!(await userdata.read(pathOf(part)))) there = new Set([...there].filter((each) => each !== part));
    }

    const id = deps.random(16).toString('hex');
    const now = at();
    const added = (seal: string) => {
      const gone = lost();
      return addFile(doc, {
        id, name, kind, type, bytes: whole.length, small: small?.length ?? 0, light: light !== undefined,
        ...(width === undefined ? {} : { width }), ...(height === undefined ? {} : { height }), ...(variable ? { variable } : {}),
        ...(colours ? { colours } : {}), ...(average === undefined ? {} : { average }), added: now, hash, seal, by, from,
        ...(claim === undefined ? {} : { claim }),
      }, now, key, {
        ...(replace === undefined ? {} : { replace }), lost: (file) => gone(file) !== null, not: goneNames(doc, { hash, kind }), ...(deps.held ? { held: deps.held() } : {}),
      });
    };
    const answer = (called: string, same: boolean) => ({ file: view('edit').files.find((file) => file.name === called)!, same, revision: doc.revision });

    const first = added('');
    if ('no' in first) return first;
    if (first.same) return first.doc === doc || await become(first.doc) ? answer(first.file.name, true) : { no: 'disk' };
    // contents that were there already, under another name or thrown away, are not written again
    if (!pointing(first.doc).has(id)) return await become(first.doc) ? answer(first.file.name, false) : { no: 'disk' };

    const [used, will] = [usageOf(doc), usageOf(first.doc)];
    const room = await userdata.fits('files', { bytes: will.bytes - used.bytes, files: will.files - used.files }, whole.length + (small?.length ?? 0) + (light?.length ?? 0));
    if (room !== 'ok') return { no: room };
    const own = first.doc.files.find((file) => file.id === id)!;
    if (!(await write(own, checked, light))) return { no: 'disk' };
    // only now there is a key for sure
    const made = added(userdata.keyId() ?? '');
    if ('no' in made || !(await become(made.doc))) {
      await takeAway(partsOf(own));
      return 'no' in made ? made : { no: 'disk' };
    }
    return answer(made.file.name, false);
  }

  async function change(raw: unknown): Promise<{ revision: number } | { no: FilesNo }> {
    const ops = parseFileOps(raw);
    if (!ops) return { no: 'bad' };
    const next = applyFileOps(doc, ops, at(), key, deps.held?.());
    if ('no' in next) return next;
    return next.doc === doc || await become(next.doc) ? { revision: doc.revision } : { no: 'disk' };
  }

  /**
   * What was thrown away long enough ago goes, and contents that nothing names. Of those the app may just not know whose they
   * are: they stay when the settings did not say what there is, when a line of the list cannot be read, or when they are not
   * older than what was thrown away may be. `ahead`: how far the clock went ahead of the time that went by.
   */
  async function tidy(ahead: number): Promise<void> {
    const now = deps.now();
    const next = expireTrash(doc, now, ahead);
    if (next !== doc) await become(next);
    if (!told || doc.unread) return;
    const named = pointing(doc);
    const nobodys = (await userdata.names('files')).filter(({ name, at: written }) => {
      const id = CONTENTS.exec(name)?.[1];
      return id !== undefined && !named.has(id) && now - written > FILE_LIMITS.trashDays * DAY_MS;
    });
    await takeAway(nobodys.map(({ name }) => name));
  }

  let stopped = false;
  let timer: unknown = null;
  /** What the clock says when the timer goes off; null before the first time. */
  let due: number | null = null;
  async function daily(): Promise<void> {
    timer = null;
    const ahead = due === null ? 0 : deps.now() - due;
    // nobody waits for this, so nobody else would catch what goes wrong in it
    await inTurn(async () => { if (await looked) await tidy(ahead > CLOCK_MS ? ahead : 0); }).catch(() => { deps.log?.('Tidying up the files stopped halfway'); });
    if (stopped) return;
    due = deps.now() + DAY_MS;
    timer = deps.setTimeout(() => { void daily(); }, DAY_MS);
  }
  void daily();

  const reading = atOnce(FILE_READS.readers);
  /** The small versions: every tile asks for one. */
  const atHand = createAtHand(FILE_READS.smallCache);

  return {
    /** Settles after the folder was looked at once, and until then every file seems to be missing. False: no files here. */
    ready: (): Promise<boolean> => looked,
    revision: (): number => doc.revision,
    view,
    /** Of the library; with `trash` also of what was thrown away. */
    info,
    add: (by: string, raw: unknown): ReturnType<typeof add> => inTurn(async () => (await looked ? add(by, raw) : { no: 'disk' })),
    change: (raw: unknown): ReturnType<typeof change> => inTurn(async () => (await looked ? change(raw) : { no: 'disk' })),
    /** One piece, opened; `light` is one piece of text. Also of what was thrown away: whoever gives it out looks who may see that. */
    async piece(id: string, part: FilePart, n: number): Promise<Piece | null> {
      const file = info(id, true);
      const name = file && nameOf(file, part);
      if (!name || lost()(file)) return null;
      const place = `${name}/${n}`;
      const near = (): Piece | null => (part === 'small' ? atHand.get(place) : null);
      return near() ?? reading(async () => {
        // somebody else can have read it while this one waited
        const known = near();
        if (known) return known;
        const piece = await userdata.piece(pathOf(name), n);
        if (piece && part === 'small') atHand.put(place, piece);
        return piece;
      });
    },
    /** Hears of every new list. */
    subscribe(listener: (revision: number) => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    stop(): void {
      stopped = true;
      deps.clearTimeout(timer);
    },
  };
}

export type SharedFiles = ReturnType<typeof createSharedFiles>;
