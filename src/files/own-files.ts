import type { FileLibrary, KeptLibrary, LibraryChange } from '../storage/file-store';
import { checkFile } from './check';
import { addFile, applyFileOps, COLOURS, expireTrash, goneNames, isClaim, isColour, normalizeFilesDoc, parseFileOps, pointing, viewOf } from './index';
import { BROWSER_LIMITS } from './limits';
import { keptOffTiles } from './no-tile';
import { createPageFiles, type PageFilesDeps } from './page-files';
import type { FileSource } from './source';
import type { FilePart, FilesDoc, FilesNo, FilesView, NewFile, StoredFile } from './types';

// A library of its own in one browser, for a page that has only a key: by the same rules as the one of the house. All tabs
// of the browser have it together, so every change starts from what is kept at that moment, not from what this page knew.

export interface OwnFilesDeps {
  library: FileLibrary;
  urls: PageFilesDeps['urls'];
  now(): number;
  later: PageFilesDeps['later'];
  /** SHA-256. */
  digest(bytes: Uint8Array): Promise<ArrayBuffer>;
  random(size: number): Uint8Array;
  /** How much the browser can still keep; null when it does not say. */
  left(): Promise<number | null>;
  /** The names that widgets still have, of files that may be gone: no other file gets one of those. */
  held(): Promise<ReadonlySet<string>>;
  /** Asks the browser not to throw anything away by itself. */
  persist(): Promise<unknown>;
  /** The other tabs: telling them that something changed, and hearing that of them or that it may be so. */
  others: { tell(): void; on(listener: () => void): () => void };
}

const hex = (bytes: Uint8Array): string => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
const keysOf = ({ id, small, light }: Pick<StoredFile, 'id' | 'small' | 'light'>): string[] => (
  (['whole', ...(small > 0 ? ['small'] : []), ...(light ? ['light'] : [])] as FilePart[]).map((part) => `${id}/${part}`)
);

interface Kept { doc: FilesDoc; keys: ReadonlySet<string> }
type Done<T> = { doc: FilesDoc; result: T; put?: [string, Uint8Array][] } | { no: FilesNo };
type Act<T> = (doc: FilesDoc, lost: (file: StoredFile) => boolean) => Done<T>;

export function createOwnFiles({ library, urls, now, later, digest, random, left, held, persist, others }: OwnFilesDeps): FileSource {
  let view: FilesView = viewOf(normalizeFilesDoc(null), 'edit');
  let why: 'wait' | 'none' | null = library.there() ? 'wait' : null;
  let stopped = false;

  const page = createPageFiles({
    urls, later, photos: () => 'whole',
    // what was thrown away can still be looked at
    file: (id) => [...view.files, ...view.trash].find((file) => file.id === id && !file.lost) ?? null,
    near: (id, part) => library.get(`${id}/${part}`),
  });

  const lostOf = (keys: ReadonlySet<string>) => (file: StoredFile): 'missing' | null => (keysOf(file).every((key) => keys.has(key)) ? null : 'missing');

  /** What there is now. */
  function take({ doc, keys }: Kept): void {
    const next = viewOf(doc, 'edit', { lost: lostOf(keys), noTile: keptOffTiles });
    if (stopped || (why === null && JSON.stringify(next) === JSON.stringify(view))) return;
    [view, why] = [next, null];
    page.listed();
    page.tell();
  }

  /**
   * One change to what is kept now, with the contents that came in for it. What was thrown away long enough ago goes after
   * it: as long as it stands on a page it can still come back.
   */
  async function become<T>(act: Act<T>): Promise<Done<T>> {
    let after: Kept | null = null;
    const step = ({ list, keys }: KeptLibrary): LibraryChange<Done<T>> => {
      const before = normalizeFilesDoc(list);
      const lost = lostOf(keys);
      const made = act(before, (file) => lost(file) !== null);
      const doc = 'no' in made ? before : expireTrash(made.doc, now());
      if ('no' in made || doc === before) {
        after = { doc: before, keys };
        return { result: made };
      }
      const { put = [] } = made;
      const named = pointing(doc);
      // a line that cannot be read may speak of contents in a way that is not known here
      const unread = JSON.stringify(doc.unread ?? []);
      const drop = [...before.files, ...before.trash].filter(({ id }) => !named.has(id) && !unread.includes(id)).flatMap(keysOf);
      after = { doc, keys: new Set([...keys, ...put.map(([key]) => key)].filter((key) => !drop.includes(key))) };
      return { result: made, list: doc, put, drop };
    };
    if (!library.there()) {
      // nothing is made in the browser for what would not be kept
      const tried = step({ list: undefined, keys: new Set() });
      if (!tried.list) return tried.result;
    }
    const known = view.revision;
    const done = await library.change(step);
    if (done === false) return { no: 'disk' };
    take(after!);
    if (view.revision !== known) others.tell();
    return done;
  }

  /** Reads what is kept; when that fails, what was known before still counts. */
  async function look(): Promise<void> {
    if (!library.there()) return;
    try {
      const { list, keys } = await library.read();
      const doc = normalizeFilesDoc(list);
      take({ doc, keys });
      if (expireTrash(doc, now()) !== doc) await become((before) => ({ doc: before, result: null }));
    } catch {
      if (why !== 'wait') return;
      why = 'none';
      page.tell();
    }
  }
  void look();
  const hears = others.on(() => { void look(); });

  async function add(given: NewFile): ReturnType<FileSource['add']> {
    const { name, kind, light, colours = [], average, from = 'house', claim, replace } = given;
    if (colours.length > COLOURS || !colours.every(isColour) || (average !== undefined && !isColour(average)) || (claim !== undefined && !isClaim(claim))) return { no: 'bad' };
    const checked = checkFile(given);
    if ('no' in checked) return checked;
    const { type, whole, small, width, height, variable } = checked;
    const id = hex(random(16));
    const put: [string, Uint8Array][] = [
      [`${id}/whole`, whole], ...(small ? [[`${id}/small`, small] as [string, Uint8Array]] : []),
      ...(light === undefined ? [] : [[`${id}/light`, new TextEncoder().encode(light)] as [string, Uint8Array]]),
    ];
    const size = put.reduce((sum, [, bytes]) => sum + bytes.length, 0);
    const [hash, room, theirs] = [hex(new Uint8Array(await digest(whole))), await left(), await held()];
    const added = new Date(now()).toISOString();
    let first = false;
    const made = await become((kept, lost) => {
      // what goes anyway makes room for it
      const doc = expireTrash(kept, now());
      const next = addFile(doc, {
        id, name, kind, type, bytes: whole.length, small: small?.length ?? 0, light: light !== undefined,
        ...(width === undefined ? {} : { width }), ...(height === undefined ? {} : { height }), ...(variable ? { variable } : {}),
        ...(colours.length > 0 ? { colours } : {}), ...(average === undefined ? {} : { average }), added, hash, seal: '', by: '', from,
        ...(claim === undefined ? {} : { claim }),
      }, added, () => hex(random(8)), { ...(replace === undefined ? {} : { replace }), lost, not: goneNames(doc, { hash, kind }), held: theirs });
      if ('no' in next) return next;
      first = doc.files.length + doc.trash.length === 0;
      const { doc: after, file, same } = next;
      const result = { name: file.name, same };
      // contents that were there already, under another name or thrown away, are not kept again
      if (!pointing(after).has(id)) return { doc: after, result };
      return room !== null && room < size + BROWSER_LIMITS.spare ? { no: 'disk' } : { doc: after, result, put };
    });
    if ('no' in made) return made;
    // somebody can be asked for it first, and what is said of these files follows from the answer
    if (first) void persist().then(page.tell, () => {});
    const { name: called, same } = made.result;
    return { file: view.files.find((file) => file.name === called)!, same };
  }

  return {
    where: 'browser',
    why: () => why,
    mayChange: () => why !== 'none',
    view: () => view,
    address: page.address, bytes: page.bytes, light: page.light, onChange: page.onChange,
    add,
    async change(raw) {
      const ops = parseFileOps(raw);
      if (!ops) return { no: 'bad' };
      const theirs = await held();
      const made = await become((doc) => {
        const next = applyFileOps(doc, ops, new Date(now()).toISOString(), () => hex(random(8)), theirs);
        return 'no' in next ? next : { doc: next.doc, result: null };
      });
      return 'no' in made ? made : null;
    },
    stop() {
      stopped = true;
      hears();
      page.stop();
    },
  };
}
