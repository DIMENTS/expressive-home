import { INCOMING_LIMITS } from './limits';
import { freeName, isFileName, nameFrom, takenNames } from './names';
import { prepareFile, type FileProblem, type PrepareTools } from './prepare';
import type { FileSource } from './source';
import type { FileKind, FilesNo, NewFile, SeenFile } from './types';

// Files that come with something somebody else made. They stay on this page until somebody of the house says yes: what is
// shown before that was made anew here, and only what was made anew ever goes to the house.

/** `for`: where the package uses it, as it is told to whoever is asked. */
export interface Incoming { name: string; kind: FileKind; bytes: Uint8Array; for: string[] }

/**
 * One that waits for a yes. `asked`: its name in the package; `name`: the one it gets, or that of the file of the house that
 * it is. `preview`: an address of what was made of it, and null for a font. `why`: it does not come in; then `limit` says how
 * large it may be when it is too large. `there`: the house has it now, so nothing comes in for it.
 */
export interface Waiting {
  asked: string;
  name: string;
  kind: FileKind;
  bytes: number;
  for: string[];
  preview: string | null;
  colours?: string[];
  why: FileProblem | null;
  limit?: number;
  there?: true;
}

/** What came of a yes. `failed` can be tried again with another yes. */
export interface CameIn { added: string[]; failed: { name: string; no: FilesNo }[] }

/**
 * `there`: the id of the file of the house that it is, or became. `ours`: a yes that is not over brought it in; null when it
 * went to the house and no answer came, so that it can be there. `others`: the files that it is not then, as they were there
 * before it went, and those that another package was allowed to have.
 */
interface Row { waiting: Omit<Waiting, 'there'>; file: NewFile | null; there: string | null; ours: boolean | null; others: Set<string> }

/** What a file is when its bytes are not of the kind that the package says. */
const NOT_THAT: Readonly<Record<FileKind, FileProblem>> = { photo: 'broken', icon: 'svg', font: 'font' };
/** What is said of one file, and what of the room for all of them; after anything but the first the next one is not tried. */
const OF_ONE: readonly FilesNo[] = ['bad', 'kind', 'too-big', 'gone', 'name', 'aliases'];
export const ofOneFile = (no: FilesNo): boolean => OF_ONE.includes(no);
const NO_ROOM: readonly FilesNo[] = ['full', 'count', 'disk'];

const equal = (one: Uint8Array, other: Uint8Array): boolean => one.length === other.length && one.every((byte, at) => byte === other[at]);
/** What tells a file of the house from every other: one can stand there twice, under two names. */
const lineOf = ({ id, name }: SeenFile): string => `${id} ${name}`;
const sizeOf = ({ whole, small }: NewFile): number => whole.length + (small?.length ?? 0);

/** Whether it is more than one package may bring; then nothing of it is opened. */
export const tooMuch = (files: readonly Pick<Incoming, 'bytes'>[]): boolean =>
  files.length > INCOMING_LIMITS.files || files.reduce((sum, { bytes }) => sum + bytes.length, 0) > INCOMING_LIMITS.bytes;

/** How long until it is tried again to take back what a house without an answer kept. */
export const BACK_AGAIN_MS = 10_000;

/** What this page claims with what it brings in; from getRandomValues, as randomUUID only exists on a secure origin. */
const newClaim = (): string => [...crypto.getRandomValues(new Uint8Array(12))].map((byte) => (byte % 36).toString(36)).join('');

/**
 * What is being done with a library for packages. `claim`: that of this page to what it brought in. `last`: what comes after it
 * finds the house as it leaves it, also in another window. `owed`: what has to go out of the house after a no; it stays here
 * until it went. `tried`: that failed before. `waits`: ends the waiting until it can be tried again.
 */
interface Desk { claim: string; last: Promise<unknown>; owed: Set<Row>; tried: boolean; waits: (() => void) | null }
const desks = new WeakMap<FileSource, Desk>();
function deskOf(source: FileSource): Desk {
  const desk = desks.get(source) ?? { claim: newClaim(), last: Promise.resolve(), owed: new Set(), tried: false, waits: null };
  desks.set(source, desk);
  return desk;
}
function inTurn<T>(desk: Desk, act: () => Promise<T>): Promise<T> {
  const done = desk.last.then(act);
  desk.last = done.catch(() => {});
  return done;
}

export function createIncoming(source: FileSource, tools?: PrepareTools) {
  const desk = deskOf(source);
  /** Goes up when the files of a package are let go of: whatever was still being done with them ends. */
  let turn = 0;
  let rows: readonly Row[] = [];
  let release: (() => void) | null = null;
  let coming: { turn: number; done: Promise<CameIn> } | null = null;

  function drop(): void {
    for (const row of rows) desk.owed.add(row);
    turn += 1;
    rows = [];
    release?.();
    if (desk.owed.size > 0) void inTurn(desk, settle);
  }

  /** Waits until it is known what the house has. */
  const listed = (): Promise<void> => new Promise((go) => {
    if (source.why() !== 'wait') { go(); return; }
    const off = source.onChange(() => { if (source.why() !== 'wait') release?.(); });
    release = () => { off(); release = null; go(); };
  });

  /** What was thrown away can still come back under its names, so nothing of a package gets those. */
  const goneNames = (): Set<string> => takenNames({ files: source.view().trash });

  /** The file of the house with this name, or with the number it got before, that has one of these contents. */
  async function same(wanted: string, kind: FileKind, contents: readonly Uint8Array[]): Promise<SeenFile | null> {
    const tried = new Set<string>();
    const gone = goneNames();
    for (let name = wanted; ; name = freeName(wanted, tried)) {
      const file = source.view().files.find((one) => one.name === name || one.aliases.includes(name));
      if (!file && !gone.has(name)) return null;
      if (file && file.kind === kind && !file.lost && contents.some(({ length }) => length === file.bytes)) {
        const own = await source.bytes(file.id);
        if (own && contents.some((bytes) => equal(bytes, own))) return file;
      }
      tried.add(name);
    }
  }

  /** What is made of it here, and of what it shows only that. */
  async function prepared({ name: asked, kind, bytes, for: places }: Incoming, wanted: string): Promise<Pick<Row, 'waiting' | 'file'>> {
    const out = await prepareFile({ name: asked, size: bytes.length, bytes: async () => bytes }, wanted, undefined, tools);
    const waiting: Waiting = { asked, name: wanted, kind, bytes: bytes.length, for: places, preview: null, why: null };
    if (!out.ok) return { waiting: { ...waiting, why: out.why, ...(out.limit === undefined ? {} : { limit: out.limit }) }, file: null };
    const { file, preview } = out.made;
    if (file.kind !== kind) return { waiting: { ...waiting, why: NOT_THAT[kind] }, file: null };
    return { waiting: { ...waiting, bytes: file.whole.length, preview: preview || null, ...(file.colours ? { colours: file.colours } : {}) }, file };
  }

  /**
   * Makes everything anew and finds a name for it. It lets go of the files before these, and gives nothing when it was let
   * go of itself in the meantime. Together too much is no good as a whole.
   */
  async function look(files: readonly Incoming[]): Promise<Waiting[]> {
    drop();
    const mine = turn;
    if (tooMuch(files)) {
      return files.map(({ name, kind, bytes, for: places }) => ({ asked: name, name, kind, bytes: bytes.length, for: places, preview: null, why: 'big', limit: INCOMING_LIMITS.bytes }));
    }
    const wanted = files.map(({ name, kind }) => (isFileName(name) ? name : nameFrom(name, kind)));
    const made: Pick<Row, 'waiting' | 'file'>[] = [];
    for (const [at, file] of files.entries()) {
      made.push(await prepared(file, wanted[at]!));
      if (mine !== turn) return [];
    }
    await listed();
    await desk.last;
    const next: Row[] = [];
    const given = new Set<string>();
    for (const [at, { waiting, file }] of made.entries()) {
      if (mine !== turn) return [];
      // no two browsers make the same bytes of one photo, so first of all what came in is compared
      const there = file && await same(waiting.name, waiting.kind, [files[at]!.bytes, file.whole]);
      const taken = new Set([...takenNames(source.view()), ...goneNames()]);
      const free = !taken.has(waiting.name) && !given.has(waiting.name);
      const name = there ? there.name : free ? waiting.name : freeName(waiting.name, new Set([...taken, ...given, ...wanted]));
      given.add(name);
      next.push({ waiting: { ...waiting, name }, file, there: there?.id ?? null, ours: false, others: new Set() });
    }
    if (mine !== turn) return [];
    rows = next;
    return waiting();
  }

  /** Whether the house has it now. */
  function inHouse(): (row: Row) => boolean {
    const ids = new Set(source.view().files.map(({ id }) => id));
    return ({ there }) => there !== null && ids.has(there);
  }

  /** What waits now, under the names it has now. */
  function waiting(): Waiting[] {
    const has = inHouse();
    return rows.map((row) => (has(row) ? { ...row.waiting, there: true } : row.waiting));
  }

  /** What still has to come in. */
  function open(): Row[] {
    const has = inHouse();
    return rows.filter((row) => row.file && !has(row));
  }

  /** How much too little room there is for what has to come in. */
  function short(): { bytes: number; files: number } {
    const { used, limit } = source.view();
    const all = open();
    if (all.length === 0) return { bytes: 0, files: 0 };
    return {
      bytes: Math.max(0, used.bytes + all.reduce((sum, { file }) => sum + sizeOf(file!), 0) - limit.bytes),
      files: Math.max(0, used.files + all.length - limit.files),
    };
  }

  /** Why nothing can come in now; null when it can, and when the house has all of it already. */
  function closed(): FilesNo | null {
    if (open().length === 0) return null;
    const why = source.why();
    if (why === 'update') return 'update';
    if (why !== null) return why === 'wait' ? 'unreachable' : 'bad';
    if (!source.mayChange()) return source.where === 'door' ? 'away' : 'role';
    const { bytes, files } = short();
    return files > 0 ? 'count' : bytes > 0 ? 'full' : null;
  }

  /**
   * What the house has of one that a yes brought in. What somebody of the house gave another name since, or added as well, is
   * theirs, and what was said yes to on another page as well is no longer claimed here. Without an answer nobody said which name
   * it got, so then its contents tell which file it is; null when those cannot be read now.
   */
  async function broughtIn({ waiting: { name, kind }, file, there, ours, others }: Row): Promise<SeenFile[] | null> {
    const files = source.view().files.filter((one) => one.claim === desk.claim && !others.has(lineOf(one)));
    if (ours !== null) return ours ? files.filter((one) => one.name === name && one.id === there) : [];
    const found: SeenFile[] = [];
    for (const one of files) {
      if (one.kind !== kind || one.lost || one.aliases.length > 0 || one.bytes !== file!.whole.length) continue;
      const own = await source.bytes(one.id);
      if (!own) return null;
      if (equal(own, file!.whole)) found.push(one);
    }
    return found;
  }

  /** The same of all of them: what they are called now, and which of them are there. */
  async function allBroughtIn(from: readonly Row[]): Promise<{ names: Set<string>; gone: Row[] } | null> {
    const [names, gone]: [Set<string>, Row[]] = [new Set(), []];
    for (const row of from) {
      const files = await broughtIn(row);
      if (!files) return null;
      if (files.length > 0) gone.push(row);
      for (const { name } of files) names.add(name);
    }
    return { names, gone };
  }

  /**
   * Leaves the house as it was before the first yes: what is only thrown away would still take its room. False when it is all
   * still there. After a silence, and that is what it is when it is tried again, the list can be of before that: then the house
   * has to say something first, as others can have changed it, and what got there without an answer is not in it yet.
   */
  async function takeBack(all: readonly Row[], again = false): Promise<boolean> {
    const from = all.filter(({ ours }) => ours !== false);
    if (from.length === 0) return true;
    let there = source.why() === null ? await allBroughtIn(from) : null;
    const asks = again || (there !== null && there.names.size > 0 && from.some(({ ours }) => ours === null));
    if (asks && source.why() === null) there = await source.change([]) ? null : await allBroughtIn(from);
    if (!there) return false;
    const { names, gone } = there;
    if (names.size > 0) {
      const before = new Set(source.view().trash.map(({ key }) => key));
      if (await source.change([...names].map((name) => ({ do: 'remove', name, claim: desk.claim })))) return false;
      const keys = source.view().trash.filter(({ key, name }) => !before.has(key) && names.has(name)).map(({ key }) => key);
      if (keys.length > 0) await source.change(keys.map((key) => ({ do: 'forget', key })));
    }
    for (const row of gone) row.there = null;
    for (const row of from) if (asks || row.ours) row.ours = false;
    return true;
  }

  /** Takes back what is owed. What cannot go now is tried again as soon as something is heard of the house, and after a while. */
  async function settle(): Promise<boolean> {
    desk.waits?.();
    const done = await takeBack([...desk.owed], desk.tried);
    for (const row of desk.owed) if (row.ours === false) desk.owed.delete(row);
    desk.tried = desk.owed.size > 0;
    if (!desk.tried) return done;
    const again = (): void => { desk.waits?.(); void inTurn(desk, settle); };
    const [off, timer] = [source.onChange(again), setTimeout(again, BACK_AGAIN_MS)];
    desk.waits = () => { off(); clearTimeout(timer); desk.waits = null; };
    return done;
  }

  async function bring(mine: number): Promise<CameIn> {
    if (mine !== turn) return { added: [], failed: [] };
    const all = rows;
    const added: string[] = [];
    const failed: CameIn['failed'] = [];
    const refused = new Set<Row>();
    let stop: FilesNo | null = null;
    /** Brings in what is not there, but for what was refused before. */
    async function fill(): Promise<void> {
      const known = takenNames(source.view());
      const before = new Set(source.view().files.map(lineOf));
      stop = closed();
      for (const row of open()) {
        if (mine !== turn) break;
        if (refused.has(row)) continue;
        const { name } = row.waiting;
        if (stop) { failed.push({ name, no: stop }); continue; }
        const answer = await source.add({ ...row.file!, name, from: 'package', claim: desk.claim });
        if ('no' in answer) {
          refused.add(row);
          failed.push({ name, no: answer.no });
          if (answer.no === 'unreachable' && row.ours !== null) [row.ours, row.others] = [null, before];
          if (!ofOneFile(answer.no)) stop = answer.no;
          continue;
        }
        // somebody can have taken the name since the question
        row.waiting = { ...row.waiting, name: answer.file.name };
        row.there = answer.file.id;
        row.ours = answer.same ? row.ours === null : !known.has(answer.file.name);
        if (!answer.same) added.push(answer.file.name);
      }
    }
    /** What the house has of it now. */
    const here = (): SeenFile[] => source.view().files.filter(({ id, name }) => all.some(({ waiting, there }) => there === id && waiting.name === name));
    /**
     * Says that this yes counts for what another page brought in as well: without that a no there would still take it back.
     * Gives what the house did not hear of.
     */
    async function keep(again = true): Promise<CameIn['failed']> {
      const theirs = here().filter(({ claim }) => claim !== undefined && claim !== desk.claim);
      const refusal = theirs.length > 0 ? await source.change(theirs.map(({ name, id }) => ({ do: 'keep', name, id }))) : null;
      if (!refusal) return [];
      if (refusal.no === 'gone' && again && !await source.change([])) {
        // the no there was just before this yes, so then it comes in from here
        await fill();
        return mine === turn && !stop ? keep(false) : [];
      }
      return theirs.map(({ name }) => ({ name, no: refusal.no }));
    }
    await fill();
    const unheard = mine === turn && !stop ? await keep() : [];
    failed.push(...unheard);
    const left = mine !== turn;
    // the end of the yes: from now on it is of the house, also what is still owed of a package before it
    if (!left && !stop && unheard.length === 0) {
      for (const row of all) row.ours = false;
      const lines = here().map(lineOf);
      for (const { others } of desk.owed) for (const line of lines) others.add(line);
    }
    const stays = !left && !(stop && NO_ROOM.includes(stop));
    if (stays || !await (left ? settle() : takeBack(all))) return { added, failed };
    return { added: [], failed: left ? [] : open().map(({ waiting: { name } }) => ({ name, no: stop! })) };
  }

  return {
    look,
    waiting,
    /** The colour of all of a picture together, by its name in the package; undefined of what has none. */
    average: (asked: string): string | undefined => rows.find((row) => row.waiting.asked === asked)?.file?.average,
    /**
     * Every name that has to be another one in the package. Known before the yes, and once more after it: the house can have
     * changed. What does not come in gets a name that nothing has, so that it never means a file of the house.
     */
    renamed(): ReadonlyMap<string, string> {
      const names = new Map<string, string>();
      for (const { waiting: { asked, name } } of rows) if (asked !== name && !names.has(asked)) names.set(asked, name);
      return names;
    },
    short,
    closed,
    /** A yes brought in a part, and the rest can still come. */
    halfway: (): boolean => rows.some(({ ours }) => ours),
    /**
     * The yes: all of it, one after the other. Without room for all of it nothing comes in, nor stays of a yes before it. When
     * the house stops halfway, what came in stays for the next yes, and goes when the files are let go of. A yes is over when
     * every file had its answer, also what was there of a yes on another page: then it is of the house, also when that refused
     * another one for what it is.
     */
    accept(): Promise<CameIn> {
      if (coming?.turn === turn) return coming.done;
      const mine = turn;
      const own = { turn, done: inTurn(desk, () => bring(mine)) };
      const over = (): void => { if (coming === own) coming = null; };
      own.done.then(over, over);
      coming = own;
      return own.done;
    },
    drop,
  };
}

export type IncomingFiles = ReturnType<typeof createIncoming>;
