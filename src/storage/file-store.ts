import type { FilesDoc } from '../files/types';

// What a browser keeps of files, in a database of its own: those of the house it is paired with, so that they are there
// without a connection, and apart from those a library of its own, for a browser with only a key. That there is a database
// is noted in the plain storage: without that note nothing is opened, not even to clear it.

/** Contents by name. A browser that keeps nothing has an empty one, and says so of everything that is put in. */
export interface FileShelf {
  get(key: string): Promise<Uint8Array | null>;
  /** False: not kept. */
  put(key: string, bytes: Uint8Array): Promise<boolean>;
  drop(keys: readonly string[]): Promise<void>;
  keys(): Promise<string[]>;
  clear(): Promise<void>;
}

/** The library as it is kept: the list, which nobody looked at yet, and the names of all contents. */
export interface KeptLibrary { list: unknown; keys: ReadonlySet<string> }
/** Without a list nothing is written. */
export interface LibraryChange<T> { result: T; list?: FilesDoc; put?: readonly (readonly [string, Uint8Array])[]; drop?: readonly string[] }

export interface FileLibrary {
  /** Whether anything was ever kept in it; that asks nothing of the database. */
  there(): boolean;
  get(key: string): Promise<Uint8Array | null>;
  /** Fails when it is there and cannot be read now, so that it never seems empty. */
  read(): Promise<KeptLibrary>;
  /**
   * Reads and writes in one go, the list with its contents: two tabs never undo each other, and nothing is ever there by
   * half. `next` waits for nothing. False: it was not kept, and everything is as it was.
   */
  change<T>(next: (kept: KeptLibrary) => LibraryChange<T>): Promise<T | false>;
}

export const FILES_DB = 'expressive-home-files';
/** Which of the two were ever used. */
export const FILES_KEY = 'dashboard.files';
type Shelf = 'away' | 'own';
/** Where the list stands among the contents; every other key has a slash in it. */
const LIST = 'list';

function browserIdb(): IDBFactory | undefined {
  try { return globalThis.indexedDB; } catch { return undefined; }
}

const all = (): IDBKeyRange => IDBKeyRange.lowerBound('');
/** A browser keeps everything that bytes were cut out of. */
const only = (bytes: Uint8Array): Uint8Array => (bytes.byteLength === bytes.buffer.byteLength ? bytes : new Uint8Array(bytes));

export function openFileStore(storage: Pick<Storage, 'getItem' | 'setItem'>, idb: IDBFactory | undefined = browserIdb()): { away: FileShelf; own: FileLibrary } {
  const noted = (): string[] => {
    try { return (storage.getItem(FILES_KEY) ?? '').split(' ').filter(Boolean); } catch { return []; }
  };
  const used = (shelf: Shelf): boolean => noted().includes(shelf);
  /** False: it could not be noted, and then nothing is kept that nobody would find again to take it away. */
  function note(shelf: Shelf): boolean {
    try {
      if (!used(shelf)) storage.setItem(FILES_KEY, [...noted(), shelf].join(' '));
    } catch { /* it is looked at now */ }
    return used(shelf);
  }

  let connection: Promise<IDBDatabase> | null = null;
  const connect = (): Promise<IDBDatabase> => {
    const own = connection ?? new Promise<IDBDatabase>((done, fail) => {
      if (!idb) throw new Error('No database here');
      const asked = idb.open(FILES_DB, 1);
      asked.onupgradeneeded = () => { for (const shelf of ['away', 'own'] satisfies Shelf[]) asked.result.createObjectStore(shelf); };
      asked.onsuccess = () => {
        const db = asked.result;
        db.onclose = () => { connection = null; };
        db.onversionchange = () => { db.close(); connection = null; };
        done(db);
      };
      asked.onerror = () => fail(asked.error);
    });
    connection = own;
    own.catch(() => { if (connection === own) connection = null; });
    return own;
  };

  /** One transaction; fails when anything in it was refused, and then nothing of it is there. */
  async function run<T>(name: Shelf, mode: IDBTransactionMode, act: (shelf: IDBObjectStore, give: (value: T) => void, stop: () => void) => void): Promise<T | undefined> {
    const begin = (db: IDBDatabase): Promise<T | undefined> => new Promise((done, fail) => {
      const work = db.transaction(name, mode);
      let given: T | undefined;
      work.oncomplete = () => done(given);
      work.onabort = () => fail(work.error);
      act(work.objectStore(name), (value) => { given = value; }, () => work.abort());
    });
    const asked = connect();
    const db = await asked;
    try {
      return await begin(db);
    } catch (error) {
      // a browser can take the connection of a page away without a word
      if (!(error instanceof DOMException) || error.name !== 'InvalidStateError') throw error;
      if (connection === asked) connection = null;
      return begin(await connect());
    }
  }

  const get = async (shelf: Shelf, key: string): Promise<Uint8Array | null> => {
    if (!used(shelf)) return null;
    const found = await run<unknown>(shelf, 'readonly', (own, give) => { const asked = own.get(key); asked.onsuccess = () => give(asked.result); }).catch(() => null);
    return found instanceof Uint8Array ? found : null;
  };
  /** True: it is done. */
  const write = async (shelf: Shelf, act: (own: IDBObjectStore) => void): Promise<boolean> => run<null>(shelf, 'readwrite', act).then(() => true, () => false);

  /** What there is of the library, for whoever is in a transaction. */
  const library = (own: IDBObjectStore, then: (kept: KeptLibrary) => void): void => {
    const list = own.get(LIST);
    const keys = own.getAllKeys(all());
    keys.onsuccess = () => then({ list: list.result, keys: new Set(keys.result.map(String).filter((key) => key !== LIST)) });
  };

  return {
    away: {
      get: (key) => get('away', key),
      put: async (key, bytes) => note('away') && write('away', (own) => { own.put(only(bytes), key); }),
      async drop(keys) {
        if (keys.length > 0 && used('away')) await write('away', (own) => { for (const key of keys) own.delete(key); });
      },
      async keys() {
        if (!used('away')) return [];
        return await run<string[]>('away', 'readonly', (own, give) => { const asked = own.getAllKeys(all()); asked.onsuccess = () => give(asked.result.map(String)); }).catch(() => null) ?? [];
      },
      async clear() {
        if (used('away')) await write('away', (own) => { own.delete(all()); });
      },
    },
    own: {
      there: () => used('own'),
      get: (key) => get('own', key),
      read: async () => (used('own') ? (await run<KeptLibrary>('own', 'readonly', library))! : { list: undefined, keys: new Set() }),
      async change<T>(next: (kept: KeptLibrary) => LibraryChange<T>): Promise<T | false> {
        if (!note('own')) return false;
        const mistakes: unknown[] = [];
        const made = await run<{ result: T }>('own', 'readwrite', (own, give, stop) => {
          library(own, (kept) => {
            try {
              const change = next(kept);
              give(change);
              if (!change.list) return;
              own.put(change.list, LIST);
              for (const key of change.drop ?? []) own.delete(key);
              for (const [key, bytes] of change.put ?? []) own.put(only(bytes), key);
            } catch (mistake) {
              mistakes.push(mistake);
              stop();
            }
          });
        }).catch(() => null);
        // of who asked, not of the browser
        if (mistakes.length > 0) throw mistakes[0];
        return made ? made.result : false;
      },
    },
  };
}
