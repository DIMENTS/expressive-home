import type { DemoTools } from '../../files/demo-files';
import { heldByWidgets } from '../../files/held';
import { normalizeFilesDoc } from '../../files/index';
import { createOwnFiles, type OwnFilesDeps } from '../../files/own-files';
import { createNoFiles, type FileSource } from '../../files/source';
import { FILES_DB, openFileStore, type FileLibrary } from '../../storage/file-store';
import { createLocalConfigStore } from '../../storage/local-store';
import type { Synced } from './synced';

/** What a page that the app on the hub did not serve has to go by. */
export interface BrowserPage {
  /** Only of a page that is paired with the app on the hub of its key. */
  synced?: Pick<Synced, 'files'> | undefined;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  /** The hub of the key; null without one. */
  homeyId: string | null;
}

/** Null in a browser that has none, or that refuses a page everything of its own. */
function openChannel(): BroadcastChannel | null {
  try { return new BroadcastChannel(FILES_DB); } catch { return null; }
}

/** The other pages of this browser. One that slept heard nothing, so it looks again once it is in sight. */
function otherPages(): OwnFilesDeps['others'] {
  const channel = openChannel();
  return {
    tell: () => channel?.postMessage('changed'),
    on(listener) {
      const seen = (): void => { if (document.visibilityState === 'visible') listener(); };
      document.addEventListener('visibilitychange', seen);
      channel?.addEventListener('message', listener);
      return () => {
        document.removeEventListener('visibilitychange', seen);
        channel?.close();
      };
    },
  };
}

// a browser only has this on a page that came over a safe connection
const digests = (): SubtleCrypto | undefined => globalThis.crypto.subtle;

/** What a library asks of the page it is on. */
export function fileTools(): Omit<DemoTools, 'held'> {
  const random = (size: number): Uint8Array => crypto.getRandomValues(new Uint8Array(size));
  return {
    urls: URL, now: () => Date.now(), random,
    later(fn, ms) {
      const timer = setTimeout(fn, ms);
      return () => clearTimeout(timer);
    },
    // without it only the example house has files: there the same photo is then not known again, and nothing else is amiss
    digest: async (bytes) => digests()?.digest('SHA-256', bytes as BufferSource) ?? random(32).buffer as ArrayBuffer,
  };
}

/** Whether there are files in the library of this browser itself, for a page that has those of a house. Without a note of it nothing is read. */
export async function ownFilesLeft(own: Pick<FileLibrary, 'there' | 'read'>): Promise<boolean> {
  if (!own.there()) return false;
  try {
    return normalizeFilesDoc((await own.read()).list).files.length > 0;
  } catch {
    return false;
  }
}

/** The files of such a page: those of the house where it is paired, and otherwise a library in this browser alone. */
export function browserFiles({ synced, storage }: BrowserPage): FileSource {
  if (synced) return synced.files ?? createNoFiles();
  const { away, own } = openFileStore(storage);
  // no longer paired, perhaps since this page was closed: nothing of the house stays
  void away.clear();
  if (!digests()) return createNoFiles();
  return createOwnFiles({
    ...fileTools(), library: own, others: otherPages(),
    // as they are kept in this browser, where every page of it can change them
    held: async () => heldByWidgets(Object.values((await createLocalConfigStore(storage).load()).layouts)),
    async left() {
      try {
        const { quota, usage = 0 } = await navigator.storage.estimate();
        return quota === undefined ? null : quota - usage;
      } catch {
        return null;
      }
    },
    persist: async () => navigator.storage.persist(),
  });
}
