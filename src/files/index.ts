import { AWAY_PHOTOS, FILE_LIMITS } from './limits';
import { freeName, isFileName, takenNames } from './names';
import type { FileInfo, FileKind, FileOp, FilesDoc, FilesNo, FilesView, FileType, SeenFile, StoredFile, TrashFile } from './types';

// The list of the files of a house, and every change that can be made to it. The hub and a browser with a library of its
// own keep it by the same rules. Every change gives a new list with the next number; what changes nothing gives the same one.

const DAY_MS = 86_400_000;
/** The most changes of one request, and the most lines that are kept without being read. */
const MOST = 500;
/** The most colours that are kept of one file. */
export const COLOURS = 4;
const ID = /^[0-9a-f]{32}$/;
/** SHA-256 of the contents. */
const HASH = /^[0-9a-f]{64}$/;
const KEY = /^[\w-]{1,64}$/;
/** Short, as it stands with every file of a package. */
const CLAIM = /^[\w-]{1,16}$/;
const COLOUR = /^#[0-9a-f]{6}$/i;
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/;
const TYPES: Readonly<Record<FileKind, readonly FileType[]>> = { photo: ['image/webp', 'image/jpeg', 'image/png'], font: ['font/woff2'], icon: ['image/svg+xml'] };
/** What only a line has that was thrown away. */
const THROWN = ['key', 'gone', 'why'] as const;
const NONE: ReadonlySet<string> = new Set();

type Obj = Record<string, unknown>;
const isRecord = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isSide = (value: unknown): value is number => isCount(value) && value > 0;
const isTime = (value: unknown): value is string => isText(value) && TIME.test(value) && !Number.isNaN(Date.parse(value));
export const isColour = (value: unknown): value is string => isText(value) && COLOUR.test(value);
export const isKind = (value: unknown): value is FileKind => isText(value) && Object.hasOwn(TYPES, value);
/** Whether a file of this kind can be of that type. */
export const isType = (kind: FileKind, value: unknown): value is FileType => (TYPES[kind] as readonly unknown[]).includes(value);
const isKey = (value: unknown): value is string => isText(value) && KEY.test(value);
export const isClaim = (value: unknown): value is string => isText(value) && CLAIM.test(value);

/** What every page may know of a file, or null when anything of it is broken or of a later version. */
function infoFrom(raw: Obj): FileInfo | null {
  const { id, name, aliases, kind, type, bytes, small, light, width, height, colours, average, variable, added } = raw;
  if (!isText(id) || !ID.test(id) || !isFileName(name) || !isKind(kind) || !isType(kind, type)) return null;
  if (!isCount(bytes) || !isCount(small) || typeof light !== 'boolean' || !isTime(added)) return null;
  const before = new Set((Array.isArray(aliases) ? aliases : []).filter(isFileName).filter((alias) => alias !== name));
  const right = (Array.isArray(colours) ? colours : []).filter(isColour).slice(0, COLOURS);
  return {
    id, name, aliases: [...before].slice(0, FILE_LIMITS.aliases), kind, type, bytes, small, light,
    ...(isSide(width) ? { width } : {}), ...(isSide(height) ? { height } : {}),
    ...(right.length > 0 ? { colours: right } : {}), ...(isColour(average) ? { average } : {}), ...(variable === true ? { variable } : {}),
    added,
  };
}

const isFrom = (value: unknown): value is StoredFile['from'] => value === 'house' || value === 'package';

/** A line of the list, or null when anything it needs is broken or of a later version. */
function fileFrom(raw: unknown): StoredFile | null {
  if (!isRecord(raw)) return null;
  const { hash, seal, by, from, claim } = raw;
  const info = infoFrom(raw);
  if (!info || !isText(hash) || !HASH.test(hash) || !isText(seal) || !isText(by) || !isFrom(from)) return null;
  return { ...info, hash, seal, by, from, ...(isClaim(claim) ? { claim } : {}) };
}

/** The same of something that was thrown away; `read` is what reads the file in it. */
function trashFrom<T>(raw: unknown, read: (raw: unknown) => T | null): (T & Pick<TrashFile, 'key' | 'gone' | 'why'>) | null {
  const file = read(raw);
  const { key, gone, why } = isRecord(raw) ? raw : {};
  return file && isKey(key) && isTime(gone) && (why === 'removed' || why === 'replaced') ? { ...file, key, gone, why } : null;
}

/** The same contents. */
const alike = (one: Pick<StoredFile, 'hash' | 'kind'>, other: Pick<StoredFile, 'hash' | 'kind'>): boolean => one.hash === other.hash && one.kind === other.kind;
/** What is no list is one line that cannot be read. */
const linesOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
/** Whether a line says itself that it was thrown away; one that does not is read as a file, so that nothing is lost for it. */
const wasThrown = (line: unknown): boolean => isRecord(line) && THROWN.some((field) => field in line);

/** Every name means one file: a second one gets a number, and a name of before that is taken falls away. */
function namesApart(files: readonly StoredFile[]): StoredFile[] {
  const all = takenNames({ files });
  const names = new Set<string>();
  const named = files.map((file) => {
    const name = names.has(file.name) ? freeName(file.name, all) : file.name;
    names.add(name);
    all.add(name);
    return { ...file, name };
  });
  return named.map((file) => ({
    ...file,
    aliases: file.aliases.filter((alias) => {
      const free = !names.has(alias);
      names.add(alias);
      return free;
    }),
  }));
}

/**
 * A kept list, every line checked again. What cannot be read, and what is above the most there can be, stays in `unread` just
 * as it was, and is tried again the next time.
 */
export function normalizeFilesDoc(raw: unknown): FilesDoc {
  const kept: Obj = isRecord(raw) ? raw : { unread: raw };
  const files: StoredFile[] = [];
  const trash: TrashFile[] = [];
  const unread: unknown[] = [];
  const contents = new Map<string, StoredFile>();
  const take = (line: unknown, asThrown: boolean): void => {
    const thrown = asThrown ? trashFrom(line, fileFrom) : null;
    const file = asThrown ? thrown : fileFrom(line);
    const first = file && contents.get(file.id);
    const twice = thrown && trash.some(({ key }) => key === thrown.key);
    // what is behind an id never changes, so two that say otherwise cannot both be right
    if (!file || twice || (first && !alike(first, file)) || files.length + trash.length >= FILE_LIMITS.files) { unread.push(line); return; }
    if (!first) contents.set(file.id, file);
    if (thrown) trash.push(thrown);
    else files.push(file);
  };
  const gone = linesOf(kept['trash']);
  for (const line of linesOf(kept['files'])) take(line, false);
  for (const line of gone.filter(wasThrown)) take(line, true);
  for (const line of [...gone.filter((line) => !wasThrown(line)), ...linesOf(kept['unread'])]) take(line, wasThrown(line));
  return {
    version: 1, revision: isCount(kept['revision']) ? kept['revision'] : 0, files: namesApart(files), trash,
    ...(unread.length > 0 ? { unread: unread.slice(0, MOST) } : {}),
  };
}

/** Of every id how many names have it, also among what was thrown away and what cannot be read: only without any may its contents go. */
export function pointing(doc: FilesDoc): Map<string, number> {
  const count = new Map<string, number>();
  for (const line of [...doc.files, ...doc.trash, ...(doc.unread ?? [])]) {
    const id = isRecord(line) ? line['id'] : null;
    if (isText(id) && ID.test(id)) count.set(id, (count.get(id) ?? 0) + 1);
  }
  return count;
}

/** The room it takes, with what was thrown away: contents with more than one name count once. */
export function usageOf(doc: FilesDoc): { bytes: number; files: number } {
  const sizes = new Map([...doc.files, ...doc.trash].map(({ id, bytes, small }) => [id, bytes + small]));
  return { bytes: [...sizes.values()].reduce((sum, size) => sum + size, 0), files: sizes.size };
}

const nextOf = (doc: FilesDoc, change: Partial<Pick<FilesDoc, 'files' | 'trash'>>): FilesDoc => ({ ...doc, revision: doc.revision + 1, ...change });
/** The file that a name means, also a name of before. */
const named = (files: readonly StoredFile[], name: string): StoredFile | undefined => files.find((file) => file.name === name || file.aliases.includes(name));

/** Of a file only what every page may know. */
const infoOf = ({ id, name, aliases, kind, type, bytes, small, light, width, height, colours, average, variable, added }: StoredFile): FileInfo => ({
  id, name, aliases, kind, type, bytes, small, light,
  ...(width === undefined ? {} : { width }), ...(height === undefined ? {} : { height }),
  ...(colours ? { colours } : {}), ...(average === undefined ? {} : { average }), ...(variable ? { variable } : {}),
  added,
});

/** A file without what only stands with one that was thrown away, and without the claim of a page to it. */
const storedOf = (file: StoredFile): StoredFile => ({ ...infoOf(file), hash: file.hash, seal: file.seal, by: file.by, from: file.from });
/** Everything of a file is of its contents, but for its names, and for who brought it in, when and from where. */
const namesOf = ({ name, aliases }: StoredFile) => ({ name, aliases });
const originOf = ({ added, by, from }: Pick<StoredFile, 'added' | 'by' | 'from'>) => ({ added, by, from });

/**
 * What was thrown away, now that a file gets names that nobody had. What was replaced under one of those has no place any more:
 * from now on it comes back as a file of its own. Only what is in `same` was replaced in the place of this very file.
 */
const placeless = (trash: readonly TrashFile[], names: readonly string[], same: readonly TrashFile[] = []): TrashFile[] => (
  trash.map((line) => (line.why === 'replaced' && names.includes(line.name) && !same.includes(line) ? { ...line, why: 'removed' } : line))
);

/** Other contents in the place of a file. What was there goes to what was thrown away, unless another name still has it. */
function put(files: readonly StoredFile[], trash: readonly TrashFile[], old: StoredFile, contents: StoredFile, at: string, key: () => string): { files: StoredFile[]; trash: TrashFile[]; file: StoredFile } {
  const file: StoredFile = { ...contents, ...namesOf(old) };
  const next = files.map((line) => (line === old ? file : line));
  // what was replaced here before and is back again was not thrown away any more
  const rest = trash.filter((line) => line.why !== 'replaced' || line.id !== file.id || ![old.name, ...old.aliases].includes(line.name));
  return { files: next, trash: next.some(({ id }) => id === old.id) ? rest : [...rest, { ...storedOf(old), key: key(), gone: at, why: 'replaced' }], file };
}

/** Of the names that something still has, the ones that are not free for this file: whatever had such a name last was something else. */
function heldFrom({ hash, kind }: Pick<StoredFile, 'hash' | 'kind'>, trash: readonly TrashFile[], held: ReadonlySet<string>): Set<string> {
  return new Set([...held].filter((name) => {
    const last = trash.filter((line) => line.name === name || line.aliases.includes(name)).at(-1);
    return !last || !alike(last, { hash, kind });
  }));
}

/**
 * The file that is meant by one that is offered: the one with its name, or, when that has other contents or is not free for
 * it, the one with these contents that got a number for it before. So what is offered twice does not come in twice.
 */
function meant(files: readonly StoredFile[], given: Pick<StoredFile, 'name' | 'hash' | 'kind'>, not: ReadonlySet<string>): StoredFile | undefined {
  const tried = new Set<string>();
  for (let name = given.name; ; name = freeName(given.name, tried)) {
    const file = named(files, name);
    if (!file && !not.has(name)) return named(files, given.name);
    if (file && alike(file, given)) return file;
    tried.add(name);
  }
}

/**
 * The names of what was thrown away, for as long as that can come back. What names one of those means that very file, so
 * something else that comes in may not have it; only the same contents may, also when others were thrown away under that name.
 */
export function goneNames(doc: FilesDoc, given: Pick<StoredFile, 'hash' | 'kind'>): Set<string> {
  const own = takenNames({ files: doc.trash.filter((line) => alike(line, given)) });
  return new Set([...takenNames({ files: doc.trash })].filter((name) => !own.has(name)));
}

/**
 * The list with a file added, or with new contents for the one named `replace`. `same`: it was there already, with these
 * contents and under this name or one with a number, so nothing changed, except that what a package brought is of the house
 * once somebody of the house adds it as well. The file in the answer can have the id of contents that were there already: then
 * those of the file that was given are not needed.
 *
 * `lost`: whose contents cannot be read any more. Adding such a file again makes it whole: the same contents under any name,
 * or other contents of that kind under its own, as no two browsers make the same bytes of one photo; not what came with a
 * package, as that could be anything. Every name that had what was lost then gets what came in.
 *
 * `not`: names that a file of its own does not get, although no file has them now.
 *
 * `held`: names that something still has, whether there is such a file or not. Another file than the one that had it last gets
 * a number instead; not one of a package, which names its files itself.
 */
export function addFile(
  doc: FilesDoc, given: Omit<StoredFile, 'aliases'>, at: string, key: () => string,
  how: { replace?: string; lost?(file: StoredFile): boolean; not?: ReadonlySet<string>; held?: ReadonlySet<string> } = {},
): { doc: FilesDoc; file: StoredFile; same: boolean } | { no: FilesNo } {
  if (!isFileName(given.name)) return { no: 'bad' };
  const { lost = () => false, not = NONE, held = NONE } = how;
  const off = new Set([...not, ...heldFrom(given, doc.trash, given.from === 'house' ? held : NONE)]);
  const old = how.replace === undefined ? meant(doc.files, given, off) : named(doc.files, how.replace);
  if (how.replace !== undefined && !old) return { no: 'gone' };
  if (how.replace !== undefined && old!.kind !== given.kind) return { no: 'kind' };
  if (old && alike(old, given) && !lost(old)) {
    if (old.from === 'house' || given.from !== 'house') return { doc, file: old, same: true };
    const own: StoredFile = { ...storedOf(old), by: given.by, from: given.from };
    return { doc: nextOf(doc, { files: doc.files.map((line) => (line === old ? own : line)) }), file: own, same: true };
  }

  const lines: readonly StoredFile[] = [...doc.files, ...doc.trash];
  // contents that are there already, also only among what was thrown away, are not kept twice
  const there = lines.find((line) => alike(line, given) && !lost(line));
  const fresh: StoredFile = { ...storedOf(there ?? { ...given, aliases: [] }), ...originOf(given), name: given.name, aliases: [] };

  const anew = old && old.kind === given.kind && (how.replace !== undefined || given.from === 'house') ? old.id : null;
  const broken = new Set(lines.filter((line) => lost(line) && (alike(line, given) || line.id === anew)).map(({ id }) => id));
  const whole = (line: StoredFile): StoredFile => ({ ...fresh, ...namesOf(line), ...(alike(line, given) ? originOf(line) : {}) });
  let files = doc.files.map((line) => (broken.has(line.id) ? whole(line) : line));
  let trash = doc.trash.map((line) => (broken.has(line.id) ? { ...whole(line), key: line.key, gone: line.gone, why: line.why } : line));
  let file: StoredFile;
  if (old && broken.has(old.id)) {
    file = files[doc.files.indexOf(old)]!;
  } else if (old && how.replace !== undefined) {
    ({ files, trash, file } = put(files, trash, old, fresh, at, key));
  } else {
    file = { ...fresh, name: freeName(given.name, new Set([...takenNames(doc), ...off])), ...(given.claim === undefined ? {} : { claim: given.claim }) };
    files.push(file);
    trash = placeless(trash, [file.name]);
  }

  const next = nextOf(doc, { files, trash });
  const [before, after] = [usageOf(doc), usageOf(next)];
  if (files.length + trash.length > FILE_LIMITS.files) return { no: 'count' };
  if (after.bytes > before.bytes && after.bytes > FILE_LIMITS.bytes) return { no: 'full' };
  return { doc: next, file, same: false };
}

/** One change; the same list when there was nothing to do. */
function change(doc: FilesDoc, op: FileOp, at: string, key: () => string, held: ReadonlySet<string>): FilesDoc | FilesNo {
  if (op.do === 'restore' || op.do === 'forget') {
    const line = doc.trash.find((thrown) => thrown.key === op.key);
    if (!line) return 'gone';
    const trash = doc.trash.filter((thrown) => thrown !== line);
    if (op.do === 'forget') return { ...doc, trash };
    const file = storedOf(line);
    const now = line.why === 'replaced' ? named(doc.files, file.name) : undefined;
    if (now?.kind === file.kind) {
      const { files, trash: rest } = put(doc.files, trash, now, file, at, key);
      return { ...doc, files, trash: rest };
    }
    // what others are called, or were, stays theirs
    const taken = new Set([...takenNames(doc), ...heldFrom(file, doc.trash, held)]);
    const name = freeName(file.name, taken);
    const back: StoredFile = { ...file, name, aliases: file.aliases.filter((alias) => alias !== name && !taken.has(alias)) };
    // what was replaced under a name that this file still had when it was thrown away later, was replaced in its place
    const same = trash.slice(0, doc.trash.indexOf(line)).filter((thrown) => [file.name, ...file.aliases].includes(thrown.name));
    return { ...doc, files: [...doc.files, back], trash: placeless(trash, [name, ...back.aliases], same) };
  }

  const file = named(doc.files, op.name);
  if (!file) return 'gone';
  const becomes = (next: StoredFile): FilesDoc => ({ ...doc, files: doc.files.map((line) => (line === file ? next : line)) });
  if (op.do === 'remove') {
    if (op.claim !== undefined && op.claim !== file.claim) return 'gone';
    return { ...doc, files: doc.files.filter((line) => line !== file), trash: [...doc.trash, { ...storedOf(file), key: key(), gone: at, why: 'removed' }] };
  }
  if (op.do === 'keep') return file.id !== op.id ? 'gone' : file.claim === undefined ? doc : becomes(storedOf(file));
  if (op.do === 'drop-alias') return file.aliases.includes(op.alias) ? becomes({ ...file, aliases: file.aliases.filter((alias) => alias !== op.alias) }) : 'gone';
  if (!isFileName(op.to)) return 'bad';
  if (op.to === file.name) return doc;
  const other = named(doc.files, op.to);
  if (other ? other !== file : heldFrom(file, doc.trash, held).has(op.to)) return 'name';
  const aliases = [...file.aliases.filter((alias) => alias !== op.to), file.name];
  if (aliases.length > FILE_LIMITS.aliases) return 'aliases';
  return { ...becomes({ ...storedOf(file), name: op.to, aliases }), trash: other ? doc.trash : placeless(doc.trash, [op.to]) };
}

/** All of the changes, or none with the first reason why not. `held`: as with `addFile()`. */
export function applyFileOps(doc: FilesDoc, ops: readonly FileOp[], at: string, key: () => string, held: ReadonlySet<string> = NONE): { doc: FilesDoc } | { no: FilesNo } {
  let next = doc;
  for (const op of ops) {
    const after = change(next, op, at, key, held);
    if (typeof after === 'string') return { no: after };
    next = after;
  }
  return { doc: next === doc ? doc : nextOf(next, {}) };
}

function opFrom(raw: unknown): FileOp | null {
  if (!isRecord(raw)) return null;
  const { do: what, name, to, alias, key, claim, id } = raw;
  if ((what === 'restore' || what === 'forget') && isKey(key)) return { do: what, key };
  if (!isFileName(name)) return null;
  if (what === 'remove') return claim === undefined ? { do: what, name } : isClaim(claim) ? { do: what, name, claim } : null;
  if (what === 'keep') return isText(id) && ID.test(id) ? { do: what, name, id } : null;
  if (what === 'rename' && isFileName(to)) return { do: what, name, to };
  return what === 'drop-alias' && isFileName(alias) ? { do: what, name, alias } : null;
}

/** Changes as they come from outside; null when any of them is wrong. */
export function parseFileOps(raw: unknown): FileOp[] | null {
  if (!Array.isArray(raw) || raw.length > MOST) return null;
  const ops = raw.map(opFrom);
  return ops.every((op) => op !== null) ? ops : null;
}

/**
 * Without what was thrown away seven days ago or longer; with a clock that went back it simply stays longer. `ahead`: how far
 * the clock went ahead of the time that really went by, as when one that was behind is put right: that is no part of the
 * seven days, so what is there was thrown away so much later by the clock of now.
 */
export function expireTrash(doc: FilesDoc, now: number, ahead = 0): FilesDoc {
  const moved = ahead > 0 ? doc.trash.map((line) => {
    const gone = Date.parse(line.gone);
    return { ...line, gone: new Date(Math.max(gone, Math.min(gone + ahead, now))).toISOString() };
  }) : doc.trash;
  const trash = moved.filter(({ gone }) => now - Date.parse(gone) < FILE_LIMITS.trashDays * DAY_MS);
  return trash.length === doc.trash.length && trash.every(({ gone }, at) => gone === doc.trash[at]!.gone) ? doc : nextOf(doc, { trash });
}

/** The list as a page sees it: one that may edit at home, one that only uses the dashboard there, or one away from home. */
export function viewOf(
  doc: FilesDoc, who: 'edit' | 'use' | 'away', of: { lost?(file: StoredFile): 'key' | 'missing' | null; noTile?(file: StoredFile): boolean; other?(file: StoredFile): boolean } = {},
): FilesView {
  const edit = who === 'edit';
  const seen = (file: StoredFile): SeenFile => {
    const lost = of.lost?.(file) ?? null;
    return { ...infoOf(file), ...(lost ? { lost } : {}), ...(of.noTile?.(file) ? { noTile: true } : {}), ...(edit ? { by: file.by, from: file.from, ...(file.claim === undefined ? {} : { claim: file.claim }) } : of.other?.(file) ? { other: true } : {}) };
  };
  return {
    revision: doc.revision,
    files: doc.files.map(seen),
    trash: edit ? doc.trash.map((line) => ({ ...seen(line), key: line.key, gone: line.gone, why: line.why })) : [],
    used: usageOf(doc),
    limit: { bytes: FILE_LIMITS.bytes, files: FILE_LIMITS.files },
    photos: who === 'away' ? AWAY_PHOTOS : 'whole',
  };
}

function seenFrom(raw: unknown): SeenFile | null {
  const info = isRecord(raw) ? infoFrom(raw) : null;
  if (!info) return null;
  const { lost, noTile, other, by, from, claim } = raw as Obj;
  return {
    ...info, ...(lost === 'key' || lost === 'missing' ? { lost } : {}), ...(noTile === true ? { noTile } : {}), ...(other === true ? { other } : {}), ...(isText(by) ? { by } : {}),
    ...(isFrom(from) ? { from } : {}), ...(isClaim(claim) ? { claim } : {}),
  };
}

/** The library as a page got it from the hub, or kept it: without the files it cannot read, or null when it is none at all. */
export function readFilesView(raw: unknown): FilesView | null {
  if (!isRecord(raw) || !isCount(raw['revision']) || !Array.isArray(raw['files'])) return null;
  const both = (value: unknown, otherwise: FilesView['used']): FilesView['used'] => (
    isRecord(value) && isCount(value['bytes']) && isCount(value['files']) ? { bytes: value['bytes'], files: value['files'] } : otherwise
  );
  return {
    revision: raw['revision'],
    files: raw['files'].flatMap((line) => seenFrom(line) ?? []),
    trash: linesOf(raw['trash']).flatMap((line) => trashFrom(line, seenFrom) ?? []),
    used: both(raw['used'], { bytes: 0, files: 0 }),
    limit: both(raw['limit'], { bytes: FILE_LIMITS.bytes, files: FILE_LIMITS.files }),
    photos: raw['photos'] === 'small' ? 'small' : 'whole',
  };
}
