import { FILES_DB, openFileStore } from '../../src/storage/file-store';
import { fakeIdb } from './fake-idb';

/** The plain storage of a browser, that every tab of it shares; `refuses`: it lets nobody write. */
export function plainStorage() {
  const kept = new Map<string, string>();
  const own = {
    kept, refuses: false,
    getItem: (key: string): string | null => kept.get(key) ?? null,
    setItem: (key: string, value: string): void => { if (own.refuses) throw new DOMException('no', 'QuotaExceededError'); kept.set(key, value); },
    removeItem: (key: string): void => { kept.delete(key); },
  };
  return own;
}

/** What one browser keeps of files, in memory; every `tab()` is a page of its own in it, and `kept()` is all there is. */
export function filesBrowser() {
  const { idb, state } = fakeIdb();
  const storage = plainStorage();
  return { state, storage, tab: () => openFileStore(storage, idb), kept: () => state.kept(FILES_DB) };
}

/** Addresses of contents, as a browser makes them; `there` has each that was not taken back, with its kind and its contents. */
export function memoryUrls() {
  const there = new Map<string, Blob>();
  let last = 0;
  return {
    there,
    createObjectURL: (blob: Blob | MediaSource): string => { last += 1; there.set(`blob:page/${last}`, blob as Blob); return `blob:page/${last}`; },
    revokeObjectURL: (address: string): void => { there.delete(address); },
    /** What an address shows; null when there is nothing behind it any more. */
    async seen(address: string | null): Promise<{ type: string; bytes: Uint8Array } | null> {
      const blob = address === null ? undefined : there.get(address);
      return blob ? { type: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()) } : null;
    },
  };
}
