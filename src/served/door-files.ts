import { readFilesView } from '../files';
import { FILE_LIMITS } from '../files/limits';
import { createPageFiles, AGAIN_MS, type PageFilesDeps } from '../files/page-files';
import { createNoFiles, type FileSource } from '../files/source';
import type { FilePart, FilesView, SeenFile } from '../files/types';
import type { FileShelf } from '../storage/file-store';
import type { DoorLink } from './door-link';
import { RequestError } from './link';

// The files of the house for a page away from home: only to look at, through the door of the app on the hub. What came in
// once stays in this browser, the list with it, as what is behind a number never changes; so they are there without a
// connection too. Once this device is no longer paired nothing of it is left.

export interface DoorFilesDeps {
  link: Pick<DoorLink, 'call' | 'on' | 'later' | 'up' | 'whenUp' | 'boot' | 'can' | 'onCan'>;
  shelf: FileShelf;
  homeyId: string;
  urls: PageFilesDeps['urls'];
}
/** `forget`: takes everything of the house out of this browser, for good; settles when it is gone. */
export type DoorFiles = FileSource & { forget(): Promise<void> };

/** How many pieces are asked for at the same time: each stands in the memory of the hub until it is sent. */
const AT_ONCE = 2;
/** How long a door that is busy is left alone. */
export const BUSY_MS = 5000;
/** How long this browser gets to give what it has, before the hub is asked for it. */
export const NEAR_MS = 2000;

const errorOf = (error: unknown): unknown => (error instanceof RequestError ? (error.body as { error?: unknown } | null)?.error : null);
const isBusy = (error: unknown): boolean => errorOf(error) === 'busy';
const isUnpaired = (error: unknown): boolean => errorOf(error) === 'not-paired';

const idOf = (key: string): string => key.slice(0, key.indexOf('/'));

/** Bytes written as text; null when that is not what they are. */
function bytesFrom(text: unknown): Uint8Array | null {
  if (typeof text !== 'string') return null;
  try {
    const letters = atob(text);
    const bytes = new Uint8Array(letters.length);
    for (let at = 0; at < letters.length; at += 1) bytes[at] = letters.charCodeAt(at);
    return bytes;
  } catch {
    return null;
  }
}

/** Questions one after another, so many at the same time; those that come `first` before the others, and none while the door is busy. */
function createTurns(ask: (body: Record<string, unknown>) => Promise<Record<string, unknown>>, later: PageFilesDeps['later']) {
  const waiting: { first: boolean; go(): void }[] = [];
  let open = 0;
  let resting = false;
  function next(): void {
    while (!resting && open < AT_ONCE && waiting.length > 0) {
      open += 1;
      waiting.splice(Math.max(0, waiting.findIndex(({ first }) => first)), 1)[0]!.go();
    }
  }
  return async function turn(body: Record<string, unknown>, first: boolean): Promise<Record<string, unknown>> {
    for (;;) {
      await new Promise<void>((go) => { waiting.push({ first, go }); next(); });
      try {
        return await ask(body);
      } catch (error) {
        if (!isBusy(error)) throw error;
        if (!resting) later(() => { resting = false; next(); }, BUSY_MS);
        resting = true;
      } finally {
        open -= 1;
        next();
      }
    }
  };
}

export function createDoorFiles({ link, shelf, homeyId, urls }: DoorFilesDeps): DoorFiles {
  const nothing = createNoFiles().view();
  const mine = `${homeyId}/`;
  const listKey = `${mine}list`;
  /** Null: there is no list yet, not even a kept one. */
  let view: FilesView | null = null;
  /** Which start of the app it is: at each it looks anew which files are lost, and the list keeps its number then. */
  let boot: string | null = null;
  /** Of the list that the door gave this page its number and of which start it is, and the last number that was heard of; null: none. */
  let got: { revision: number; boot: string | null } | null = null;
  let heard: number | null = null;
  let reading = false;
  let waits: (() => void) | null = null;
  /** No longer paired, or stopped: nothing is asked or kept any more. */
  let over = false;
  let gone: Promise<void> | null = null;
  /** What this browser did not keep, or not yet: it lasts as long as the page. */
  const unkept = new Map<string, Uint8Array>();
  /** This browser did not answer in time: until it does it is not waited for again. */
  let silent = false;
  const has = (id: string): boolean => !over && (view?.files.some((file) => file.id === id) ?? false);

  const turn = createTurns((body) => {
    if (over) throw new Error('no longer paired');
    return link.call('file', body);
  }, link.later);

  /** All pieces of a file, or null when one of them is not right. */
  async function pieces({ id, bytes: all, small }: SeenFile, part: 'whole' | 'small'): Promise<Uint8Array | null> {
    const whole = new Uint8Array(part === 'small' ? small : all);
    let at = 0;
    for (let piece = 0, count = 1; piece < count; piece += 1) {
      const answer = await turn({ id, part, piece }, part === 'small');
      const bytes = bytesFrom(answer['data']);
      if (!bytes?.length || answer['piece'] !== piece || answer['total'] !== whole.length || at + bytes.length > whole.length || !has(id)) return null;
      whole.set(bytes, at);
      at += bytes.length;
      count = Number(answer['pieces']);
    }
    return at === whole.length ? whole : null;
  }
  async function light(id: string): Promise<Uint8Array | null> {
    const { light: text } = await turn({ id, part: 'light', piece: 0 }, true);
    return typeof text === 'string' && text.length <= FILE_LIMITS.light ? new TextEncoder().encode(text) : null;
  }

  /** What this browser has of it; null also when it does not say so in time. */
  const near = (key: string): Promise<Uint8Array | null> => new Promise((done) => {
    const stop = link.later(() => { silent = true; done(null); }, silent ? 0 : NEAR_MS);
    void shelf.get(key).then((bytes) => {
      silent = false;
      stop();
      done(bytes);
    });
  });
  async function far(file: SeenFile, part: FilePart): Promise<Uint8Array | null> {
    if (!link.up()) await link.whenUp();
    if (!has(file.id) || !link.up() || !link.can()?.includes('files')) return null;
    try {
      const bytes = part === 'light' ? await light(file.id) : await pieces(file, part);
      // thrown away, or no longer paired, while it came in
      if (!bytes || !has(file.id)) return null;
      const key = `${file.id}/${part}`;
      unkept.set(key, bytes);
      void shelf.put(mine + key, bytes).then((kept) => { if (kept) unkept.delete(key); });
      return bytes;
    } catch (error) {
      if (isUnpaired(error)) void forget();
      return null;
    }
  }

  const page = createPageFiles({
    urls, later: link.later, far,
    file: (id) => (over ? null : view?.files.find((file) => file.id === id && !file.lost) ?? null),
    photos: () => view?.photos ?? 'whole',
    near: async (id, part) => unkept.get(`${id}/${part}`) ?? near(`${mine}${id}/${part}`),
  });

  const why = (): ReturnType<FileSource['why']> => (over ? 'none' : view ? null : link.can()?.includes('files') ?? true ? 'wait' : 'update');
  let said = why();
  const sayWhy = (): void => {
    if (why() !== said) page.tell();
    said = why();
  };

  /** Another list; out of this browser goes what is not in it any more. */
  async function take(next: FilesView, from: string | null): Promise<void> {
    const [before, now] = [JSON.stringify(view), JSON.stringify(next)];
    got = { revision: next.revision, boot: from };
    if (before === now) return;
    view = next;
    page.listed();
    page.tell();
    said = why();
    for (const key of [...unkept.keys()]) if (!has(idOf(key))) unkept.delete(key);
    if (next.files.length > 0) await shelf.put(listKey, new TextEncoder().encode(now));
    await tidy();
  }
  /** Nothing stays of another house, nor of a file that is not in the list. */
  async function tidy(): Promise<void> {
    const keys = await shelf.keys();
    if (over) return;
    const stays = (key: string): boolean => key.startsWith(mine) && (view === null || (key === listKey ? view.files.length > 0 : has(idOf(key.slice(mine.length)))));
    await shelf.drop(keys.filter((key) => !stays(key)));
  }

  /** Reads the list as often as there is a newer one. */
  async function readList(): Promise<void> {
    waits?.();
    waits = null;
    if (reading || over || heard === null || (heard === got?.revision && got.boot === boot)) return;
    // a house that never had a file: there is nothing to ask for
    if (heard === 0) { void take(nothing, boot); return; }
    reading = true;
    const [asked, from] = [heard, boot];
    let next: FilesView | null = null;
    let wait = AGAIN_MS;
    try {
      next = readFilesView((await link.call('files', {}))['view']);
    } catch (error) {
      if (isUnpaired(error)) void forget();
      if (isBusy(error)) wait = BUSY_MS;
    }
    reading = false;
    if (over) return;
    if (next) {
      if (heard === asked) heard = next.revision;
      void take(next, from);
      void readList();
    } else {
      waits = link.later(() => { void readList(); }, wait);
    }
  }
  const hear = (revision: number | undefined): void => {
    if (revision === undefined) return;
    heard = revision;
    void readList();
  };

  /** What this browser still has of the house; of another one nothing stays. */
  async function begin(): Promise<void> {
    const kept = await shelf.get(listKey);
    if (kept && !over && got === null) {
      try {
        view = readFilesView(JSON.parse(new TextDecoder().decode(kept)));
      } catch { /* the door gives it anew */ }
      sayWhy();
    }
    await tidy();
  }
  void begin();

  function end(): void {
    over = true;
    view = null;
    waits?.();
    for (const stop of stops) stop();
    unkept.clear();
    page.listed();
  }
  function forget(): Promise<void> {
    if (!gone) {
      end();
      page.tell();
      gone = shelf.clear();
    }
    return gone;
  }

  const stops = [
    link.on('open', ({ files }) => {
      boot = link.boot();
      hear(files);
      page.again();
    }),
    link.on('files', ({ revision }) => hear(revision)),
    link.on('unpaired', () => { void forget(); }),
    link.onCan(sayWhy),
  ];

  return {
    where: 'door',
    why,
    mayChange: () => false,
    view: () => view ?? nothing,
    address: page.address, bytes: page.bytes, light: page.light, onChange: page.onChange,
    add: async () => ({ no: 'away' }),
    change: async () => ({ no: 'away' }),
    stop() {
      end();
      page.stop();
    },
    forget,
  };
}
