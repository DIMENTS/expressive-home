// The database of a browser, in memory: as much of IndexedDB as the pages use. Everything goes through microtasks, so that a
// test with a clock of its own needs no waiting. Transactions run one after the other, one that nothing is asked of any more
// is over, and what a refused one did is undone.

type Shelf = Map<string, unknown>;
interface Range { lower: string; upper?: string; lowerOpen: boolean; upperOpen: boolean }

const range = (lower: string, upper: string, lowerOpen = false, upperOpen = false): Range => ({ lower, upper, lowerOpen, upperOpen });
const within = (key: string, asked: string | Range): boolean => (typeof asked === 'string' ? key === asked
  : (asked.lowerOpen ? key > asked.lower : key >= asked.lower) && (asked.upper === undefined || (asked.upperOpen ? key < asked.upper : key <= asked.upper)));
/** A few turns of what waits, as a browser takes its time. */
const pause = async (): Promise<void> => { for (let turn = 0; turn < 3; turn += 1) await null; };

export function fakeIdb() {
  const databases = new Map<string, Map<string, Shelf>>();
  const connections = new Set<{ dropped: boolean; onclose: (() => void) | null }>();
  const state = {
    /** How often a page opened a database. */
    opens: 0,
    /** What the browser refuses: to open anything, to write as it is full, or to read as something is wrong with it. */
    refuses: null as 'open' | 'write' | 'read' | null,
    /** Everything that is kept in a database. */
    kept: (name: string): Record<string, unknown> => Object.fromEntries([...databases.get(name)?.values() ?? []].flatMap((shelf) => [...shelf])),
    names: (): string[] => [...databases.keys()],
    /** The browser takes every open connection away, as it does with a page that was out of sight for long. */
    drop(tell = true): void {
      for (const connection of [...connections]) {
        connection.dropped = true;
        if (tell) connection.onclose?.();
      }
      connections.clear();
    },
  };
  const waiting = new Map<string, Promise<void>>();

  function transaction(name: string, shelfName: string, mode: IDBTransactionMode) {
    const shelf = databases.get(name)!.get(shelfName);
    if (!shelf) throw new DOMException('No such shelf', 'NotFoundError');
    const tasks: (() => void)[] = [];
    let over = false;
    let failed: DOMException | null = null;
    const own = {
      error: null as DOMException | null,
      oncomplete: null as (() => void) | null, onabort: null as (() => void) | null, onerror: null as (() => void) | null,
      abort(): void { failed ??= new DOMException('Called off', 'AbortError'); },
      objectStore: () => ({
        get: (key: string) => ask(() => structuredClone(read().get(key))),
        getAllKeys: (asked: Range) => ask(() => [...read().keys()].filter((key) => within(key, asked)).sort()),
        getAll: (asked: Range) => ask(() => [...read().keys()].filter((key) => within(key, asked)).sort().map((key) => structuredClone(shelf.get(key)))),
        put: (value: unknown, key: string) => {
          const copy = structuredClone(value);
          return ask(() => {
            if (mode !== 'readwrite') throw new DOMException('Only to read', 'ReadOnlyError');
            if (state.refuses === 'write') throw new DOMException('No room', 'QuotaExceededError');
            shelf.set(key, copy);
          });
        },
        delete: (asked: string | Range) => ask(() => { for (const key of [...shelf.keys()]) if (within(key, asked)) shelf.delete(key); }),
      }),
    };
    function read(): Shelf {
      if (state.refuses === 'read') throw new DOMException('Cannot be read', 'UnknownError');
      return shelf!;
    }
    function ask(act: () => unknown) {
      if (over) throw new DOMException('This transaction is over', 'TransactionInactiveError');
      const request = { result: undefined as unknown, error: null as DOMException | null, onsuccess: null as (() => void) | null, onerror: null as (() => void) | null };
      tasks.push(() => {
        try {
          request.result = act();
        } catch (error) {
          request.error = error as DOMException;
          failed = request.error;
          request.onerror?.();
          return;
        }
        request.onsuccess?.();
      });
      return request;
    }
    const run = async (): Promise<void> => {
      await pause();
      const before = new Map(shelf);
      for (let task = tasks.shift(); task && !failed; task = tasks.shift()) {
        task();
        await pause();
      }
      over = true;
      if (failed) {
        shelf.clear();
        for (const [key, value] of before) shelf.set(key, value);
        own.error = failed;
        own.onabort?.();
      } else own.oncomplete?.();
    };
    waiting.set(name, (waiting.get(name) ?? Promise.resolve()).then(run));
    return own;
  }

  const factory = {
    open(name: string) {
      state.opens += 1;
      const request = { result: undefined as unknown, error: null as DOMException | null, onsuccess: null as (() => void) | null, onerror: null as (() => void) | null, onupgradeneeded: null as (() => void) | null };
      void pause().then(async () => {
        if (state.refuses === 'open') {
          request.error = new DOMException('Not here', 'UnknownError');
          request.onerror?.();
          return;
        }
        const connection = {
          dropped: false, onclose: null as (() => void) | null, onversionchange: null as (() => void) | null,
          close(): void { connection.dropped = true; connections.delete(connection); },
          createObjectStore(shelf: string): void { databases.get(name)!.set(shelf, new Map()); },
          transaction(shelf: string, mode: IDBTransactionMode) {
            if (connection.dropped) throw new DOMException('The connection is gone', 'InvalidStateError');
            return transaction(name, shelf, mode);
          },
        };
        connections.add(connection);
        request.result = connection;
        if (!databases.has(name)) {
          databases.set(name, new Map());
          request.onupgradeneeded?.();
          await pause();
        }
        request.onsuccess?.();
      });
      return request;
    },
  };
  // a page finds it beside the database, not in it
  (globalThis as { IDBKeyRange?: unknown }).IDBKeyRange ??= { bound: range, lowerBound: (lower: string): Range => ({ lower, lowerOpen: false, upperOpen: false }) };
  return { state, idb: factory as unknown as IDBFactory };
}
