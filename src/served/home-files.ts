import { readFilesView } from '../files';
import { FILE_LIMITS } from '../files/limits';
import { AGAIN_MS, TOGETHER_MS } from '../files/page-files';
import { createNoFiles, type FileSource } from '../files/source';
import type { FilePart, FilesNo, FilesView, NewFile, SeenFile } from '../files/types';
import { RequestError, type Link, type Role } from './link';

// The files of the house for a page that the app on the hub served. Every file has an address there, which the browser keeps
// for a day by itself; the live stream says when the list is another one.

export interface HomeFilesDeps {
  fetch(path: string, init?: RequestInit): Promise<Response>;
  /** Whether this device may add and change files now. */
  mayChange(): boolean;
}
/** `forget`: this device is no longer paired, so nothing of the house stays, also not in what the browser kept by itself. */
export type HomeFiles = FileSource & { forget(): void };

/** However much changes elsewhere, the list is not read more often than this. */
export const LIST_EVERY_MS = 1000;
/** How long until a list that did not come is asked for again. */
export const LIST_AGAIN_MS = 5000;
/** How long a hub that is busy is left alone, and how long a file waits for its turn in all. */
export const TURN_MS = 3000;
export const PATIENCE_MS = 60_000;
/** How long a file may take to the hub, and contents from it. */
const SEND_MS = 120_000;
const READ_MS = 30_000;

/** What the hub itself says when it does not add or change something. */
const SAID: readonly unknown[] = ['kind', 'too-big', 'full', 'count', 'disk', 'name', 'aliases', 'gone'] satisfies FilesNo[];
const saidBy = ({ body }: RequestError): unknown => (body as { error?: unknown } | null)?.error;
const isBusy = (error: unknown): boolean => error instanceof RequestError && (error.status === 503 || error.status === 429);
function noOf(error: unknown): FilesNo {
  if (!(error instanceof RequestError)) return 'unreachable';
  const said = saidBy(error);
  if (error.status === 401 || said === 'use-only') return 'role';
  return isBusy(error) ? 'busy' : SAID.includes(said) ? said as FilesNo : 'bad';
}

function textOf(bytes: Uint8Array): string {
  let letters = '';
  for (const byte of bytes) letters += String.fromCharCode(byte);
  return btoa(letters);
}

export function createHomeFiles(link: Pick<Link, 'request' | 'on' | 'later'>, deps: HomeFilesDeps): HomeFiles {
  const nothing = createNoFiles().view();
  const listeners = new Set<() => void>();
  /** Null: there is no list yet. */
  let view: FilesView | null = null;
  /** This hub has no files. */
  let none = false;
  /** What this device may, and the number of the list that the hub has now; null: that was not said yet. */
  let role: Role | null = null;
  let revision: number | null = null;
  /** Which start of the app it is: at each it looks anew which files are lost, and the list keeps its number then. */
  let boot: string | undefined;
  /** Of which list, for which right and of which start `view` is. */
  let got: { revision: number; role: Role | null; boot: string | undefined } | null = null;
  let reading: Promise<void> | null = null;
  /** Nothing is read until this is over. */
  let rest: (() => void) | null = null;
  /** Goes up when the pairing ends: what was asked before that gives nothing any more. */
  let epoch = 0;
  const lights = new Map<string, Promise<string | null>>();
  /** Every address of contents that this page used: the browser can have kept what came of it. */
  const used = new Set<string>();
  /** Contents did not come: whoever wanted them hears when they can be asked for again. */
  let missed: (() => void) | null = null;
  let telling: (() => void) | null = null;

  function tell(): void {
    telling ??= link.later(() => {
      telling = null;
      for (const listener of [...listeners]) listener();
    }, TOGETHER_MS);
  }

  function restFor(ms: number): void {
    rest?.();
    rest = link.later(() => { rest = null; follow(); }, ms);
  }

  function take(next: FilesView, of: NonNullable<typeof got>): void {
    got = of;
    if (view !== null && JSON.stringify(next) === JSON.stringify(view)) return;
    view = next;
    for (const id of [...lights.keys()]) if (!fileOf(id)) lights.delete(id);
    tell();
  }

  async function readList(): Promise<void> {
    const [mark, asked, may, from] = [epoch, revision, role, boot];
    restFor(LIST_EVERY_MS);
    const next = await link.request('GET', 'api/files').then(readFilesView, () => null);
    if (mark !== epoch) return;
    if (!next) { restFor(LIST_AGAIN_MS); return; }
    // what the stream said while it was on its way can be newer still
    if (revision === asked) revision = next.revision;
    take(next, { revision: next.revision, role: may, boot: from });
  }
  /** Reads the list, or waits for the one that is on its way. */
  function look(): Promise<void> {
    reading ??= readList().finally(() => { reading = null; follow(); });
    return reading;
  }
  /** Reads the list when the hub has another one, gives this device another one, or began anew. */
  function follow(): void {
    if (rest || reading || revision === null || (got?.revision === revision && got.role === role && got.boot === boot)) return;
    // a house that never had a file: there is nothing to ask for
    if (revision === 0) take(nothing, { revision, role, boot });
    else void look();
  }
  /** Waits for the list that a change here made, so that whoever asked for the change finds it there. */
  async function reach(made: unknown): Promise<void> {
    if (typeof made !== 'number') return;
    const [mark, there] = [epoch, () => (got?.revision ?? -1) >= made];
    if (!there()) revision = Math.max(made, revision ?? 0);
    // one that was on its way already can be of just before
    for (let turn = 0; turn < 2 && mark === epoch && !there(); turn += 1) await look();
  }

  function become(next: Role | null): void {
    if (next === null || next === role) return;
    role = next;
    // whether something can be changed is another answer now
    if (view !== null) tell();
  }

  const mayChange = (): boolean => !none && deps.mayChange();

  async function send({ whole, small, ...file }: NewFile): ReturnType<FileSource['add']> {
    if (whole.length > FILE_LIMITS[file.kind]) return { no: 'too-big' };
    const body = { ...file, data: textOf(whole), ...(small ? { small: textOf(small) } : {}) };
    let patient = true;
    const stop = link.later(() => { patient = false; }, PATIENCE_MS);
    try {
      for (;;) {
        if (!mayChange()) return { no: 'role' };
        try {
          const { file: line, same, revision: made } = await link.request('POST', 'api/files', body, SEND_MS) as Record<string, unknown>;
          await reach(made);
          const own = readFilesView({ revision: 0, files: [line] })?.files[0];
          return own ? { file: view?.files.find(({ name }) => name === own.name) ?? own, same: same === true } : { no: 'bad' };
        } catch (error) {
          if (!patient || !isBusy(error)) return { no: noOf(error) };
        }
        await new Promise<void>((go) => { link.later(go, TURN_MS); });
      }
    } finally {
      stop();
    }
  }
  /** The hub takes few files at the same time, of the whole house: this page sends one after the other. */
  let last: Promise<unknown> = Promise.resolve();
  function add(file: NewFile): ReturnType<FileSource['add']> {
    const own = last.then(() => send(file));
    last = own.catch(() => {});
    return own;
  }

  function fileOf(id: string): SeenFile | null {
    return [...view?.files ?? [], ...view?.trash ?? []].find((file) => file.id === id && !file.lost) ?? null;
  }
  function addressOf(id: string, part: FilePart): string {
    const address = `/api/file/${id}${part === 'light' ? '?part=light' : part === 'small' ? '?size=small' : ''}`;
    used.add(address);
    return address;
  }
  /** Which file is meant, when it has this size. */
  const sized = (id: string, size: 'whole' | 'small'): SeenFile | null => {
    const file = fileOf(id);
    return file && (size === 'whole' || file.small > 0) ? file : null;
  };

  async function contents<T>(id: string, part: FilePart, read: (response: Response) => Promise<T | null>): Promise<T | null> {
    const mark = epoch;
    const abort = new AbortController();
    const stop = link.later(() => abort.abort(), READ_MS);
    let found: T | null = null;
    try {
      const response = await deps.fetch(addressOf(id, part), { credentials: 'same-origin', signal: abort.signal });
      if (response.ok) found = await read(response);
    } catch { /* it is told when it can be asked for again */ }
    stop();
    if (mark !== epoch) return null;
    if (found === null && fileOf(id)) missed ??= link.later(again, AGAIN_MS);
    return found;
  }
  function again(): void {
    if (missed) tell();
    missed?.();
    missed = null;
  }

  function forget(): void {
    epoch += 1;
    for (const off of [rest, missed]) off?.();
    [rest, missed, role, revision, got, none] = [null, null, null, null, null, false];
    lights.clear();
    if (view !== null) tell();
    view = null;
    const all = [...used];
    used.clear();
    // to each of them the hub says no now, which may not be kept, and that takes the place of what was
    void (async () => { for (const address of all) await deps.fetch(address, { credentials: 'same-origin', cache: 'reload' }).catch(() => {}); })();
  }

  const stops = [
    link.on('open', ({ files, role: may, boot: start }) => {
      become(may);
      [revision, boot] = [files ?? null, start];
      if (files === undefined && !none) {
        [none, view, got] = [true, null, null];
        tell();
      } else if (files !== undefined) {
        none = false;
      }
      follow();
      again();
    }),
    link.on('files', (news) => { revision = news.revision; follow(); }),
    link.on('role', (may) => { become(may); follow(); }),
    link.on('unpaired', forget),
  ];

  return {
    where: 'home',
    why: () => (view ? null : none ? 'none' : 'wait'),
    mayChange,
    view: () => view ?? nothing,
    address: (id, size = 'whole') => (sized(id, size) ? addressOf(id, size) : null),
    async bytes(id, size = 'whole') {
      const file = sized(id, size);
      // an answer that was cut off is none
      return file && contents(id, size, async (response) => {
        const bytes = new Uint8Array(await response.arrayBuffer());
        return bytes.length === (size === 'small' ? file.small : file.bytes) ? bytes : null;
      });
    },
    async light(id) {
      if (!fileOf(id)?.light) return null;
      const asked = lights.get(id) ?? contents(id, 'light', async (response) => {
        const { light } = await response.json() as { light?: unknown };
        return typeof light === 'string' ? light : null;
      });
      lights.set(id, asked);
      const light = await asked;
      if (light === null && lights.get(id) === asked) lights.delete(id);
      return light;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    add,
    async change(ops) {
      if (!mayChange()) return { no: 'role' };
      try {
        const { revision: made } = await link.request('POST', 'api/files-ops', { ops }) as Record<string, unknown>;
        await reach(made);
        return null;
      } catch (error) {
        return { no: noOf(error) };
      }
    },
    stop() {
      epoch += 1;
      revision = null;
      for (const stop of stops) stop();
      listeners.clear();
      for (const off of [rest, missed, telling]) off?.();
    },
    forget,
  };
}
