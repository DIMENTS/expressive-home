import type { FileLibrary, KeptLibrary, LibraryChange } from '../storage/file-store';
import { createOwnFiles, type OwnFilesDeps } from './own-files';
import type { FileSource } from './source';
import type { FilePart, FilesDoc, SeenFile, StoredFile } from './types';

// The files in the example house: those this page has anyway, and everything that is tried with them. All of that stands in
// the memory of the page: the library under it hears nothing of it, and leaving the example house is the end of it.

export type DemoTools = Pick<OwnFilesDeps, 'urls' | 'now' | 'later' | 'digest' | 'random' | 'held'>;

/** A page does not know the hash of what is kept. This one is its own for the same contents, and that of nothing else. */
const storedOf = ({ lost: _lost, noTile, by = '', from = noTile ? 'package' : 'house', ...info }: SeenFile): StoredFile => ({ ...info, hash: `${info.id}${info.id}`, seal: '', by, from });
const partsOf = ({ id, small, light }: SeenFile): string[] => (
  (['whole', ...(small > 0 ? ['small'] : []), ...(light ? ['light'] : [])] as FilePart[]).map((part) => `${id}/${part}`)
);

/** What is known when the example house is entered; after that nothing is asked of the library but contents. */
function listOf(under: FileSource): { list: FilesDoc; keys: Set<string> } {
  // where there is no list, an empty library is still there to try it all in
  const { revision, files, trash } = under.why() === null ? under.view() : { revision: 0, files: [], trash: [] };
  return {
    list: { version: 1, revision, files: files.map(storedOf), trash: trash.map(({ key, gone, why, ...file }) => ({ ...storedOf(file), key, gone, why })) },
    keys: new Set([...files, ...trash].filter(({ lost }) => !lost).flatMap(partsOf)),
  };
}

export function createDemoFiles(under: FileSource, tools: DemoTools): FileSource {
  let kept: ReturnType<typeof listOf> | null = null;
  const added = new Map<string, Uint8Array>();
  let hears = (): void => {};
  const known = new Promise<void>((done) => {
    const look = (): void => { if (under.why() !== 'wait') { hears(); done(); } };
    hears = under.onChange(look);
    look();
  });
  const now = async (): Promise<KeptLibrary & ReturnType<typeof listOf>> => {
    await known;
    return kept ??= listOf(under);
  };

  const library: FileLibrary = {
    there: () => true,
    async get(key) {
      const mine = added.get(key);
      if (mine || !kept?.keys.has(key)) return mine ?? null;
      const [id, part] = key.split('/') as [string, FilePart];
      if (part !== 'light') return under.bytes(id, part);
      const light = await under.light(id);
      return light === null ? null : new TextEncoder().encode(light);
    },
    read: now,
    async change<T>(next: (kept: KeptLibrary) => LibraryChange<T>): Promise<T | false> {
      const before = await now();
      const { result, list, put = [], drop = [] } = next(before);
      if (!list) return result;
      for (const [key, bytes] of put) added.set(key, bytes);
      for (const key of drop) added.delete(key);
      kept = { list, keys: new Set([...before.keys, ...put.map(([key]) => key)].filter((key) => !drop.includes(key))) };
      return result;
    },
  };

  const own = createOwnFiles({ ...tools, library, left: async () => null, persist: async () => {}, others: { tell: () => {}, on: () => () => {} } });
  // what is said once it was left: there is nothing, so whatever was still being done with these files has nothing to go on with
  const nothing = own.view();
  let left = false;
  return {
    ...own,
    demo: true,
    view: () => (left ? nothing : own.view()),
    stop() {
      left = true;
      hears();
      own.stop();
      added.clear();
      kept = { list: { version: 1, revision: 0, files: [], trash: [] }, keys: new Set() };
    },
  };
}
