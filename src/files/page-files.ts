import { detectImageMime } from '../controls/camera-image';
import type { FilePart, SeenFile } from './types';

// The contents of files on a page that no address gives them to: they come out of the browser itself, or piece by piece from
// somewhere else. What somebody wants to show gets an address of its own here, that is good as long as the page is open.

type Size = 'whole' | 'small';

export interface PageFilesDeps {
  urls: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>;
  /** Returns how to call it off. */
  later(fn: () => void, ms: number): () => void;
  /** The file with this id, as the list has it now; null when there is none, or when its contents are lost. */
  file(id: string): SeenFile | null;
  /** How much of a photo this page can get. */
  photos(): Size;
  /** What this browser has of it. */
  near(id: string, part: FilePart): Promise<Uint8Array | null>;
  /** What has to come from elsewhere, whole or not at all; it never fails. Absent: there is nowhere else. */
  far?(file: SeenFile, part: FilePart): Promise<Uint8Array | null>;
}

/** How long until something that did not come is tried again. */
export const AGAIN_MS = 60_000;
/** What comes in within this time is told once: whoever hears of it draws everything anew. */
export const TOGETHER_MS = 50;

const keyOf = (id: string, part: FilePart): string => `${id}/${part}`;
const idOf = (key: string): string => key.slice(0, key.indexOf('/'));

export function createPageFiles({ urls, later, file: known, photos, near, far = async () => null }: PageFilesDeps) {
  const listeners = new Set<() => void>();
  const addresses = new Map<string, string>();
  /** What somebody asked an address of and is on its way, and what did not come. */
  const wanted = new Set<string>();
  const failed = new Map<string, () => void>();
  /** What was read and did not come: whoever wanted it hears when it can be asked for again. */
  const missed = new Set<string>();
  /** What is asked for elsewhere now: one question, however many want it. */
  const coming = new Map<string, Promise<Uint8Array | null>>();
  let telling: (() => void) | null = null;
  let trying: (() => void) | null = null;

  function tell(): void {
    telling ??= later(() => {
      telling = null;
      for (const listener of [...listeners]) listener();
    }, TOGETHER_MS);
  }

  /** What the browser has of it, when that is all of it. */
  async function here(file: SeenFile, part: FilePart): Promise<Uint8Array | null> {
    const bytes = await near(file.id, part);
    return part === 'light' || bytes?.length === (part === 'small' ? file.small : file.bytes) ? bytes : null;
  }
  function elsewhere(file: SeenFile, part: FilePart): Promise<Uint8Array | null> {
    const key = keyOf(file.id, part);
    const asked = coming.get(key) ?? far(file, part).finally(() => { coming.delete(key); });
    coming.set(key, asked);
    return asked;
  }

  /** Which size of a file is given when this one is asked for; null when there is none. */
  function sizeOf(file: SeenFile, size: Size): Size | null {
    if (size === 'whole' && !(file.kind === 'photo' && photos() === 'small')) return 'whole';
    return file.small > 0 ? 'small' : null;
  }

  /** Gets a file an address. The small version of what has to come from elsewhere comes first, and stands for it meanwhile. */
  async function hold(file: SeenFile, size: Size): Promise<void> {
    const key = keyOf(file.id, size);
    if (addresses.has(key) || wanted.has(key) || failed.has(key)) return;
    wanted.add(key);
    let bytes = await here(file, size);
    if (!bytes && size === 'whole' && file.small > 0) await hold(file, 'small');
    bytes ??= await elsewhere(file, size);
    // no longer in the list
    if (!wanted.delete(key)) return;
    if (!bytes) {
      failed.set(key, () => { void hold(file, size); });
      tryLater();
      return;
    }
    // a small version can be another kind of picture than its photo, and its beginning tells
    const type = (size === 'small' && detectImageMime(bytes)) || file.type;
    addresses.set(key, urls.createObjectURL(new Blob([bytes as BlobPart], { type })));
    tell();
  }

  const tryLater = (): void => { trying ??= later(again, AGAIN_MS); };
  /** Tries once more what did not come. */
  function again(): void {
    trying?.();
    trying = null;
    if (missed.size > 0) tell();
    missed.clear();
    const all = [...failed.values()];
    failed.clear();
    for (const go of all) go();
  }

  function letGo(gone: (key: string) => boolean): void {
    for (const [key, address] of [...addresses]) {
      if (!gone(key)) continue;
      addresses.delete(key);
      urls.revokeObjectURL(address);
    }
    for (const waiting of [wanted, failed, missed]) for (const key of [...waiting.keys()]) if (gone(key)) waiting.delete(key);
  }

  async function read(file: SeenFile, part: FilePart): Promise<Uint8Array | null> {
    const bytes = await here(file, part) ?? await elsewhere(file, part);
    if (!bytes && known(file.id)) {
      missed.add(keyOf(file.id, part));
      tryLater();
    }
    return bytes;
  }

  return {
    address(id: string, size: Size = 'whole'): string | null {
      const file = known(id);
      const own = file && sizeOf(file, size);
      if (!file || !own) return null;
      const address = addresses.get(keyOf(id, own));
      if (address) return address;
      void hold(file, own);
      return addresses.get(keyOf(id, 'small')) ?? null;
    },
    async bytes(id: string, size: Size = 'whole'): Promise<Uint8Array | null> {
      const file = known(id);
      const own = file && sizeOf(file, size);
      return file && own ? read(file, own) : null;
    },
    async light(id: string): Promise<string | null> {
      const file = known(id);
      const bytes = file?.light ? await read(file, 'light') : null;
      return bytes && new TextDecoder().decode(bytes);
    },
    onChange(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** Something that is answered here is another answer now. */
    tell,
    again,
    /** The list is another one: what is no longer in it has no address any more. */
    listed(): void { letGo((key) => !known(idOf(key))); },
    stop(): void {
      for (const off of [telling, trying]) off?.();
      listeners.clear();
      letGo(() => true);
    },
  };
}
