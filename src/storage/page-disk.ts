// What this browser keeps for the widgets, in a database of its own, apart from every other: two parts of the page never
// have to raise a version together. Where a browser keeps nothing, or has no room, it goes on in memory while the page is open.

export interface PageDisk {
  /** False: nothing outlives the page (a browser that keeps nothing, or has no room). */
  lasting(): boolean;
  get(key: string): Promise<unknown>;
  /**
   * Reads and writes in one transaction, so two tabs never undo each other; undefined removes. `next` waits for nothing, and
   * is asked again when the browser refused.
   */
  change<T>(key: string, next: (before: unknown) => T | undefined): Promise<T | undefined>;
  /** The same for several keys: all of them change, or none does. */
  changeAll(changes: ReadonlyMap<string, (before: unknown) => unknown>): Promise<void>;
  /** What is kept under keys that begin so, in their order. */
  all(prefix: string): Promise<[string, unknown][]>;
  remove(prefix: string): Promise<void>;
  /** Asks the browser to keep it; false where that cannot be asked. */
  persist(): Promise<boolean>;
}

/** Whether this browser ever made a database, and a word to its other tabs that something in it changed. */
export interface StoreTabs {
  there(): boolean;
  tell(): void;
  listen(listener: () => void): () => void;
}

export const STORES_DB = 'expressive-home-stores';
/** In the plain storage of the browser, as a database says nothing to another tab; it holds only a number. */
export const STORES_KEY = 'dashboard.stores';
const SHELF = 'kept';

export function createStoreTabs(storage: Pick<Storage, 'getItem' | 'setItem'>, target?: Pick<Window, 'addEventListener' | 'removeEventListener'>): StoreTabs {
  const read = (): string | null => {
    try { return storage.getItem(STORES_KEY); } catch { return null; }
  };
  return {
    there: () => read() !== null,
    tell() {
      // only another number than before is told
      try { storage.setItem(STORES_KEY, String(Math.max((Number(read()) || 0) + 1, Date.now()))); } catch { /* the other tabs read it when they are looked at */ }
    },
    listen(listener) {
      const heard = (event: StorageEvent): void => { if (event.key === STORES_KEY || event.key === null) listener(); };
      target?.addEventListener('storage', heard);
      return () => target?.removeEventListener('storage', heard);
    },
  };
}

function browserIdb(): IDBFactory | undefined {
  try { return globalThis.indexedDB; } catch { return undefined; }
}

/** Every key that begins with this. */
const beginning = (prefix: string): IDBKeyRange =>
  prefix === '' ? IDBKeyRange.lowerBound(prefix) : IDBKeyRange.bound(prefix, prefix.slice(0, -1) + String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1), false, true);

/** A mistake of who asked, not of the browser. */
class NextFailed extends Error {
  constructor(readonly why: unknown) { super('next failed'); }
}

function createDisk(name: string, idb: IDBFactory | null | undefined, tabs?: Pick<StoreTabs, 'there' | 'tell'>): PageDisk {
  /** What the database did not take; undefined: taken away. Used from the first refusal on. */
  const memory = new Map<string, unknown>();
  let refused = !idb;
  /** It could not be opened: there is nothing to read either. One that was open before is only away for a moment. */
  let shut = !idb;
  let opened = false;
  let connection: Promise<IDBDatabase> | null = null;
  /** In memory one change waits for the other, as in a database. */
  let turn: Promise<void> = Promise.resolve();

  const connect = (): Promise<IDBDatabase> => (connection ??= new Promise((done, fail) => {
    // noted before it is made: what is in it can then always be found, also to take it away
    if (tabs && !tabs.there()) tabs.tell();
    const asked = idb!.open(name, 1);
    asked.onupgradeneeded = () => { asked.result.createObjectStore(SHELF); };
    asked.onsuccess = () => {
      const db = asked.result;
      db.onclose = () => { connection = null; };
      db.onversionchange = () => { db.close(); connection = null; };
      opened = true;
      done(db);
    };
    asked.onerror = () => fail(asked.error);
  }));

  async function opens(): Promise<boolean> {
    if (shut) return false;
    try {
      await connect();
      return true;
    } catch (error) {
      connection = null;
      if (opened) throw error;
      [shut, refused] = [true, true];
      return false;
    }
  }

  /** One transaction; fails when anything in it was refused, and then nothing of it is there. */
  async function run<T>(mode: IDBTransactionMode, act: (shelf: IDBObjectStore, give: (value: T) => void) => void): Promise<T | undefined> {
    const begin = (db: IDBDatabase): Promise<T | undefined> => {
      const work = db.transaction(SHELF, mode);
      return new Promise((done, fail) => {
        let given: T | undefined;
        let wrong: unknown;
        work.oncomplete = () => done(given);
        work.onabort = () => fail(wrong ?? work.error);
        act(work.objectStore(SHELF), (value) => {
          given = value;
          if (value instanceof NextFailed) { wrong = value; work.abort(); }
        });
      });
    };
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

  /** What the database has; undefined when there is none. One that is there and cannot be read fails: it never seems empty. */
  async function read<T>(act: (shelf: IDBObjectStore, give: (value: T) => void) => void): Promise<T | undefined> {
    return (await opens()) ? run('readonly', act) : undefined;
  }
  const drop = async (which: string | IDBKeyRange): Promise<void> => {
    if (await opens()) await run('readwrite', (shelf) => { shelf.delete(which); }).catch(() => {});
  };

  const get = async (key: string): Promise<unknown> => {
    const found = memory.has(key) ? undefined : await read<unknown>((shelf, give) => { const asked = shelf.get(key); asked.onsuccess = () => give(asked.result); });
    // it can have been put in memory while the database was asked
    return memory.has(key) ? structuredClone(memory.get(key)) : found;
  };

  async function inMemory(changes: ReadonlyMap<string, (before: unknown) => unknown>): Promise<void> {
    const before = await Promise.all([...changes.keys()].map(async (key) => [key, await get(key)] as const));
    const after = before.map(([key, value]) => [key, structuredClone(changes.get(key)!(value))] as const);
    refused = true;
    for (const [key, value] of after) memory.set(key, value);
    for (const [key, value] of after) if (value === undefined) await drop(key);
  }

  async function changeAll(changes: ReadonlyMap<string, (before: unknown) => unknown>): Promise<void> {
    if (!refused && await opens()) {
      try {
        await run<NextFailed>('readwrite', (shelf, give) => {
          for (const [key, next] of changes) {
            const asked = shelf.get(key);
            asked.onsuccess = () => {
              try {
                const after = next(asked.result);
                if (after === undefined) shelf.delete(key);
                else shelf.put(after, key);
              } catch (error) {
                give(new NextFailed(error));
              }
            };
          }
        });
        return;
      } catch (error) {
        if (error instanceof NextFailed) throw error.why;
      }
    }
    const own = turn.then(() => inMemory(changes));
    turn = own.catch(() => {});
    await own;
  }

  /** Without a database there is nothing to look through, and looking would make one. */
  const never = (): boolean => connection === null && tabs !== undefined && !tabs.there();

  return {
    lasting: () => !refused,
    get,
    changeAll,
    async change(key, next) {
      let after: ReturnType<typeof next>;
      await changeAll(new Map([[key, (before) => (after = next(before))]]));
      return after!;
    },
    async all(prefix) {
      const found = never() ? null : await read<[string, unknown][]>((shelf, give) => {
        const keys = shelf.getAllKeys(beginning(prefix));
        const values = shelf.getAll(beginning(prefix));
        values.onsuccess = () => give(keys.result.map((key, at) => [String(key), values.result[at]]));
      });
      const together = new Map(found ?? []);
      for (const [key, value] of memory) if (key.startsWith(prefix)) together.set(key, structuredClone(value));
      return [...together].filter(([, value]) => value !== undefined).sort(([a], [b]) => (a < b ? -1 : 1));
    },
    async remove(prefix) {
      for (const key of [...memory.keys()]) if (key.startsWith(prefix)) memory.delete(key);
      if (!shut && !never()) await drop(beginning(prefix));
    },
    async persist() {
      if (refused) return false;
      // over http, as at home, a browser has nothing to ask this of
      try { return await navigator.storage.persist(); } catch { return false; }
    },
  };
}

/** `tabs`: says whether there is a database at all, so that none is made only to find that nothing is in it. */
export const openPageDisk = (name: string, idb: IDBFactory | undefined = browserIdb(), tabs?: Pick<StoreTabs, 'there' | 'tell'>): PageDisk => createDisk(name, idb, tabs);

/** Keeps nothing longer than the page is open. */
export const memoryDisk = (): PageDisk => createDisk('', null);
