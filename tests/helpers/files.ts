import { vi } from 'vitest';
import { FILE_LIMITS } from '../../src/files/limits';
import { applyFileOps } from '../../src/files/index';
import { freeName, takenNames } from '../../src/files/names';
import { createFileLookup } from '../../src/files/resolve';
import type { FileSource } from '../../src/files/source';
import type { FileKind, FileOp, FilesNo, FilesView, NewFile, SeenFile, SeenTrash } from '../../src/files/types';
import type { FilesContext } from '../../src/ui/app/context';

const KINDS: Record<FileKind, Pick<SeenFile, 'type' | 'bytes' | 'small' | 'light'>> = {
  photo: { type: 'image/webp', bytes: 400_000, small: 40_000, light: true },
  font: { type: 'font/woff2', bytes: 30_000, small: 0, light: false },
  icon: { type: 'image/svg+xml', bytes: 900, small: 0, light: false },
};

/** What a test can say of where the files come from; everything else is that of a page at home that may change them. */
interface Way { where: FileSource['where']; why: ReturnType<FileSource['why']>; mayChange: boolean; photos: FilesView['photos'] }

const AT = '2026-01-01T00:00:00.000Z';
/** A file that nobody claims to have brought in. */
const unclaimed = ({ claim: _claim, ...file }: SeenFile): SeenFile => file;
const equal = (one: Uint8Array, other: Uint8Array): boolean => one.length === other.length && one.every((byte, at) => byte === other[at]);

/**
 * Files in memory, for whatever shows them: a photo unless a kind is said. Every question is a spy, so a test can count
 * them. `bytes` and `light`: the contents by name; of what is not named the contents say which file and which size they are.
 */
export function fakeFiles(files: Partial<SeenFile>[], bytes: Readonly<Record<string, Uint8Array>> = {}, light: Readonly<Record<string, string>> = {}) {
  /** The id a name has now: the same name in another list is the same file. */
  const ids = new Map<string, string>();
  /** What is behind an id, from the first time it is seen: that never changes, so new contents ask for another one. */
  const behind = new Map<string, Pick<NewFile, 'whole' | 'small' | 'light'>>();
  let last = 0;
  const nextId = (): string => { last += 1; return last.toString(16).padStart(32, '0'); };
  const seen = (file: Partial<SeenFile>): SeenFile => {
    const { name = 'avondmeer', kind = 'photo' } = file;
    const id = file.id ?? ids.get(name) ?? nextId();
    if (!ids.has(name)) ids.set(name, id);
    const [whole, small] = ['whole', 'small'].map((size) => bytes[name] ?? new TextEncoder().encode(`${name} ${size}`));
    if (!behind.has(id)) behind.set(id, { whole: whole!, small: small!, light: light[name] ?? `${name} light` });
    return { id, name, aliases: [], kind, ...KINDS[kind], ...(kind === 'photo' ? { width: 1600, height: 900 } : {}), added: AT, ...file };
  };
  const thrown = (file: Partial<SeenTrash>, at: number): SeenTrash => ({ key: `gone-${at + 1}`, gone: AT, why: 'removed', ...file, ...seen(file) });
  const listeners = new Set<() => void>();
  let way: Way = { where: 'home', why: null, mayChange: true, photos: 'whole' };
  let refusal: FilesNo | null = null;
  let view!: FilesView;
  let revision = 0;
  /** One file can have two names, and what was thrown away still takes its room. */
  const lay = (list: SeenFile[], trash: SeenTrash[]): void => {
    revision += 1;
    const sizes = new Map([...trash, ...list].map((file) => [file.id, file.bytes + file.small]));
    view = {
      revision, files: list, trash, used: { bytes: [...sizes.values()].reduce((sum, size) => sum + size, 0), files: sizes.size },
      limit: { bytes: FILE_LIMITS.bytes, files: FILE_LIMITS.files }, photos: way.photos,
    };
  };
  const tell = (): void => { for (const listener of [...listeners]) listener(); };
  const called = (name: string): SeenFile | undefined => view.files.find((file) => [file.name, ...file.aliases].includes(name));
  /** The file with that name, or, when that has other contents, the one with these that got a number for it before. */
  const meant = (wanted: string, twins: readonly SeenFile[], gone: ReadonlySet<string>): SeenFile | undefined => {
    const tried = new Set<string>();
    for (let name = wanted; ; name = freeName(wanted, tried)) {
      const file = called(name);
      if (!file && !gone.has(name)) return called(wanted);
      if (file && twins.includes(file)) return file;
      tried.add(name);
    }
  };
  const there = (id: string): SeenFile | undefined => [...view.files, ...view.trash].find((file) => file.id === id && !file.lost);
  lay(files.map(seen), []);
  return {
    get where() { return way.where; },
    why: () => way.why,
    mayChange: () => way.mayChange,
    view: () => view,
    address: vi.fn((id: string, size: 'whole' | 'small' = 'whole'): string | null => (there(id) ? `/api/file/${id}${size === 'small' ? '?size=small' : ''}` : null)),
    bytes: vi.fn(async (id: string, size: 'whole' | 'small' = 'whole'): Promise<Uint8Array | null> => {
      const file = there(id);
      return file && (size === 'whole' || file.small > 0) ? behind.get(id)![size] ?? null : null;
    }),
    light: vi.fn(async (id: string): Promise<string | null> => (there(id)?.light ? behind.get(id)!.light ?? null : null)),
    /**
     * It stands in the list at once, unless the test said why not. As in every library a name means one file: with the
     * same contents it was there already, with others the new one gets the next name that is free, and only the first time.
     * What was thrown away still has its names.
     */
    add: vi.fn(async ({ whole, small, light: map, replace, name: wanted, ...more }: NewFile): Promise<{ file: SeenFile; same: boolean } | { no: FilesNo }> => {
      if (refusal) return { no: refusal };
      const twin = view.files.filter((file) => !file.lost && equal(behind.get(file.id)!.whole, whole));
      const back = takenNames({ files: view.trash.filter((file) => file.kind === more.kind && equal(behind.get(file.id)!.whole, whole)) });
      const gone = new Set([...takenNames({ files: view.trash })].filter((name) => !back.has(name)));
      const old = replace === undefined ? meant(wanted, twin, gone) : called(replace);
      if (replace !== undefined && !old) return { no: 'gone' };
      if (replace !== undefined && old!.kind !== more.kind) return { no: 'kind' };
      if (old && twin.includes(old)) {
        if (old.from !== 'package' || more.from === 'package') return { file: old, same: true };
        // what the house adds as well is of the house
        const own: SeenFile = { ...unclaimed(old), from: 'house' };
        lay(view.files.map((line) => (line === old ? own : line)), view.trash);
        tell();
        return { file: own, same: true };
      }
      // contents that are lost are given anew under the name they had
      const instead = replace !== undefined || (old?.lost && old.kind === more.kind) ? old : undefined;
      const { name, aliases } = instead ?? { name: freeName(wanted, new Set([...takenNames(view), ...gone])), aliases: [] };
      const id = twin[0]?.id ?? nextId();
      if (!twin[0]) behind.set(id, { whole, ...(small ? { small } : {}), ...(map === undefined ? {} : { light: map }) });
      ids.set(name, id);
      const file = twin[0] ? { ...unclaimed(twin[0]), name, aliases, ...(more.claim === undefined ? {} : { claim: more.claim }) } : seen({ ...more, id, name, aliases, bytes: whole.length, small: small?.length ?? 0, light: map !== undefined });
      const list = instead ? view.files.map((line) => (line === instead ? file : line)) : [...view.files, file];
      const goes = instead && !instead.lost && !list.some((line) => line.id === instead.id);
      lay(list, goes ? [...view.trash, { ...instead, key: `gone-${view.trash.length + 1}`, gone: AT, why: 'replaced' }] : view.trash);
      tell();
      return { file, same: false };
    }),
    /** Only what was asked for: what came of it the test says with put(). */
    change: vi.fn(async (_ops: FileOp[]): Promise<{ no: FilesNo } | null> => (refusal ? { no: refusal } : null)),
    onChange: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    stop: vi.fn(),
    /** Another list, as if it was changed somewhere else, with what was thrown away; whoever listens hears of it. */
    put(next: Partial<SeenFile>[], trash: Partial<SeenTrash>[] = []): void { lay(next.map(seen), trash.map(thrown)); tell(); },
    /** Another way to the files, such as a phone away from home that may only look; whoever listens hears of it. */
    say(next: Partial<Way>): void { way = { ...way, ...next }; view = { ...view, photos: way.photos }; tell(); },
    /** What is added or changed from now on is refused, with this reason; null: no longer. */
    refuse(why: FilesNo | null): void { refusal = why; },
    /** How many listen now. */
    heard: (): number => listeners.size,
  } satisfies FileSource & Record<string, unknown>;
}

/** The same files, of which every change that is asked for is made as well, by the rules of a real library. */
export function changing(source: ReturnType<typeof fakeFiles>): ReturnType<typeof fakeFiles> {
  let last = 0;
  const stored = <T extends SeenFile>(file: T): T & { hash: string; seal: string; by: string; from: 'house' } => ({ ...file, hash: file.id, seal: '', by: '', from: 'house' });
  source.change.mockImplementation(async (ops) => {
    const { files, trash } = source.view();
    const next = applyFileOps({ version: 1, revision: 0, files: files.map(stored), trash: trash.map(stored) }, ops, AT, () => { last += 1; return `thrown-${last}`; });
    if ('no' in next) return next;
    source.put(next.doc.files, next.doc.trash);
    return null;
  });
  return source;
}

/** What tiles and panels get of a source, as the app gives it to them. */
export function filesContext(source: FileSource, off: () => boolean = () => false): FilesContext {
  let version = 0;
  source.onChange(() => { version += 1; });
  return { find: createFileLookup(source, off), source, version: () => version };
}
