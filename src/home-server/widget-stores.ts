import { STORE_LIMITS } from '../files/limits';
import {
  applyStoreOps, emptyStore, readMark, readStoreDoc, STORE_ID, STORE_MAX, storeBytes,
  type GivenEntry, type PlacedStore, type StoreAnswer, type StoreAsk, type StoreDoc, type StoreError, type StoreInfo, type StoreManage, type StoreOp, type StoreResult,
} from '../widgets/stores';
import { isWidgetRef, ownWidgetId } from '../widgets/widget-ref';
import type { Userdata, UserdataPath } from './userdata';

// What widgets keep, on the hub: in memory, with a sealed file for each store. The index in the settings of the app says only
// whose a store is, so that ticking something off never writes the settings.

interface StoreLine { widget: string; name: string; away: boolean; removed?: number; closed?: true }
/**
 * `unread`: lines this version cannot read, just as they were, and null for a file of which the line got lost. As long as there
 * are any, no file is taken for one that is left over.
 */
export interface StoreIndex { version: 1; stores: Record<string, StoreLine>; unread?: Record<string, unknown> }
/** `away`: it asks from outside the house. */
export interface StoreAsker { device: string; away: boolean }

export interface WidgetStoresDeps {
  /** The index as it was kept; throws when that cannot be told now. */
  load(): unknown;
  save(index: StoreIndex): void;
  /** Another one with every start of the app. */
  boot: string;
  disk: Pick<Userdata, 'ready' | 'read' | 'write' | 'remove' | 'names' | 'counts'>;
  /** The stores of the widgets on the dashboards. */
  placed(): readonly PlacedStore[];
  rights(widget: string): { store: boolean; away: boolean };
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  log?(message: string): void;
}

/** How long changes of one store are taken together before it is written. */
export const STORE_WRITE_MS = 2000;
/** How many files a minute, for the whole house: the memory of a hub wears. */
export const HOUSE_WRITES = 30;
/** How long a store can come back after it was taken away. */
export const STORE_KEPT_MS = 7 * 86_400_000;
/** The most revisions of one store that are not on the disk; with more, a new start could give one a second time. */
export const UNSAVED_MOST = 900;

const MINUTE = 60_000;
const DAY = 86_400_000;
/** How much higher the revision is after a start than what the file says. */
const AHEAD = 1000;
/** How long before a folder that seems to miss something is asked again. */
const AGAIN_MS = 1000;

interface Kept {
  /** Null: a file that the index does not name and no widget on a dashboard asks for. */
  line: StoreLine | null;
  held: StoreDoc | 'missing' | 'unreadable';
  bytes: number;
  changed: number | null;
  /** Whether the index may name it: a new one only when its file is there. */
  named: boolean;
  /** Up to which revision it is on the disk; and whether the last try to write it failed. */
  saved: number;
  failed: boolean;
  /** When to write it; null: nothing to write. */
  due: number | null;
  /** The keys that were taken away, with the revision, and from which revision on they are all here. */
  gone: Map<string, number>;
  since: number;
  /** Its file is being taken away. */
  leaving: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const pathOf = (id: string): UserdataPath => `stores/${id}`;

// what comes from outside, at home and at the door: nothing here looks at that again

const isId = (value: unknown): value is string => typeof value === 'string' && STORE_ID.test(value);
/** Far more than a mark takes. */
const MARK_MOST = 64;

/** Which store a question is about; null when it is no such question. */
export function parseStoreAsk(raw: unknown): StoreAsk | null {
  if (!isRecord(raw)) return null;
  const { id, widget, mark, anew, soon } = raw;
  if (!isId(id) || !isWidgetRef(widget) || [anew, soon].some((flag) => flag !== undefined && flag !== true)) return null;
  if (mark !== undefined && (typeof mark !== 'string' || mark.length > MARK_MOST)) return null;
  return { id, widget, ...(mark === undefined ? {} : { mark }), ...(anew ? { anew: true } : {}), ...(soon ? { soon: true } : {}) };
}

/** The stores of one question, each once; null when any of them is wrong, or when there are more than `most`. */
export function parseStoreAsks(raw: unknown, most: number): StoreAsk[] | null {
  if (!Array.isArray(raw)) return null;
  const asks = new Map<string, StoreAsk>();
  for (const one of raw) {
    const ask = parseStoreAsk(one);
    if (!ask) return null;
    asks.set(JSON.stringify(ask), ask);
  }
  return asks.size > most ? null : [...asks.values()];
}

/** What somebody does with a store: one thing at a time. Closing is for the stores of an own widget. */
export function parseStoreManage(raw: unknown): StoreManage | null {
  if (!isRecord(raw)) return null;
  const { remove, restore, open, away, close, widget, on } = raw;
  if ([remove, restore, open, away, close].filter((what) => what !== undefined).length !== 1) return null;
  if (isId(remove)) return { remove };
  if (isId(restore)) return { restore };
  if (isId(open)) return { open };
  if (isId(away) && isWidgetRef(widget) && typeof on === 'boolean') return { away, widget, on };
  if (isWidgetRef(close) && ownWidgetId(close) !== null) return { close };
  return null;
}

/** `lost`: it names nothing at all, so that whose the files are cannot be told. */
function readIndex(raw: unknown): { lines: Map<string, StoreLine>; unread: Map<string, unknown>; lost: boolean } {
  const [lines, unread] = [new Map<string, StoreLine>(), new Map<string, unknown>()];
  const named = (part: string): [string, unknown][] => (isRecord(raw) && isRecord(raw[part]) ? Object.entries(raw[part]) : []);
  // a later version than the one that put a line aside can read it
  for (const [id, line] of new Map([...named('unread'), ...named('stores')])) {
    if (!STORE_ID.test(id) || !isRecord(line) || typeof line['widget'] !== 'string') {
      unread.set(id, line);
      continue;
    }
    const { widget, name, away, removed, closed } = line;
    lines.set(id, {
      widget, name: typeof name === 'string' ? name : '', away: away === true,
      ...(typeof removed === 'number' ? { removed } : {}), ...(closed === true ? { closed } : {}),
    });
  }
  return { lines, unread, lost: lines.size + unread.size === 0 };
}

/**
 * The stores of the widgets of a house. Nothing here goes by itself but what somebody took away, after a week. What was
 * taken in is in memory at once and on the disk a moment later; when the hub cannot write, nothing more is taken.
 */
export function createWidgetStores(deps: WidgetStoresDeps) {
  const kept = new Map<string, Kept>();
  const listeners = new Set<(id: string, revision: number) => void>();
  // by the clock, so that it goes on above what an earlier start gave without being kept
  let revision = deps.now();
  /** Whether anything is taken or told: not before the files were read, and not after closing. */
  let open = false;
  let stopped = false;
  let unread = new Map<string, unknown>();

  const used = (): number => [...kept.values()].reduce((sum, { bytes }) => sum + bytes, 0);
  deps.disk.counts('stores', () => ({ bytes: used(), files: kept.size }));

  function news(id: string): void {
    revision += 1;
    for (const listener of [...listeners]) listener(id, revision);
  }

  /**
   * Where a store goes on after a start, or begins: above every revision it ever gave, so that no change that waited on a
   * device takes something for what it saw. The file can be behind by a little, or be of long ago.
   */
  const beyond = (rev: number): number => Math.max(rev + AHEAD, deps.now());

  function keptOf(line: StoreLine | null, held: Kept['held'], more: Partial<Kept> = {}): Kept {
    const doc = typeof held === 'string' ? emptyStore() : held;
    return { line, held, bytes: storeBytes(doc), changed: null, named: false, saved: doc.rev, failed: false, due: null, gone: new Map(), since: doc.rev, leaving: false, ...more };
  }
  const begun = (): StoreDoc => ({ ...emptyStore(), rev: beyond(0) });

  // the index

  let written = '';
  const indexOf = (): StoreIndex => ({
    version: 1, stores: Object.fromEntries([...kept].flatMap(([id, { line, named }]) => (line && named ? [[id, line]] : []))),
    ...(unread.size > 0 ? { unread: Object.fromEntries(unread) } : {}),
  });
  /** Only when it says something else than the last time. */
  function keepIndex(): void {
    const index = indexOf();
    const text = JSON.stringify(index);
    if (text === written) return;
    try {
      deps.save(index);
      written = text;
    } catch {
      deps.log?.('The index of what widgets keep could not be saved');
    }
  }

  /** Whose a store is that the index does not name: of the first widget on a dashboard that asks for it. A list begins with outside on, any other widget with it off. */
  function lineOf(id: string): StoreLine | null {
    const owner = deps.placed().find((placed) => placed.id === id && deps.rights(placed.widget).store);
    return owner ? { widget: owner.widget, name: owner.title, away: owner.widget === 'list' } : null;
  }

  /** A store with whose it is; a file without a line gets that back here. */
  function find(id: string): Kept | null {
    const one = kept.get(id) ?? null;
    if (one && !one.line && !one.leaving) {
      one.line = lineOf(id);
      if (one.line) {
        unread.delete(id);
        keepIndex();
      }
    }
    return one;
  }

  function changeLine(id: string, one: Kept, line: StoreLine): void {
    one.line = line;
    keepIndex();
    news(id);
  }

  // the disk: one file at a time, so that the house keeps to its limit

  let writes: number[] = [];
  let timer: unknown = null;
  let writing: Promise<void> | null = null;

  /** When the house may write again. */
  function turn(): number {
    const now = deps.now();
    writes = writes.filter((at) => at <= now && now - at < MINUTE);
    return writes.length < HOUSE_WRITES ? now : writes[0]! + MINUTE;
  }

  async function put(id: string, one: Kept): Promise<void> {
    const doc = one.held as StoreDoc;
    one.due = null;
    writes.push(deps.now());
    const failed = (await deps.disk.write(pathOf(id), Buffer.from(JSON.stringify(doc)))) !== 'ok';
    if (failed) one.due = deps.now() + MINUTE;
    else {
      one.saved = doc.rev;
      one.named = true;
      keepIndex();
    }
    if (failed === one.failed) return;
    one.failed = failed;
    if (failed) deps.log?.('What a widget keeps could not be written');
    news(id);
  }

  /** Writes what is due, or waits until something is. */
  function arm(): void {
    if (timer !== null) deps.clearTimeout(timer);
    timer = null;
    if (writing || stopped) return;
    const next = [...kept].reduce<[string, Kept] | null>((first, each) => (each[1].due === null || each[1].leaving || (first && first[1].due! <= each[1].due) ? first : each), null);
    if (!next) return;
    const wait = Math.max(next[1].due!, turn()) - deps.now();
    // nothing waits longer than a minute: when it seems to, the clock was put back
    if (wait > 0 && wait <= MINUTE) { timer = deps.setTimeout(arm, wait); return; }
    writing = put(...next).then(() => { writing = null; arm(); });
  }

  function writeIn(one: Kept, ms: number): void {
    one.due = Math.min(one.due ?? Infinity, deps.now() + ms);
    arm();
  }

  /** The hub could not write it, or is so far behind that a new start could give a revision again. */
  const isBehind = ({ held, saved, failed }: Kept): boolean => failed || (typeof held !== 'string' && held.rev - saved >= UNSAVED_MOST);

  // what is taken away for good

  let sweeping: Promise<void> = Promise.resolve();
  let sweepTimer: unknown = null;

  async function sweep(): Promise<void> {
    const past = (at: number | null | undefined): boolean => typeof at === 'number' && deps.now() - at >= STORE_KEPT_MS;
    for (const [id, one] of [...kept]) {
      if (!(one.line ? past(one.line.removed) : unread.size === 0 && past(one.changed) && !deps.placed().some((placed) => placed.id === id))) continue;
      one.leaving = true;
      await deps.disk.remove(pathOf(id));
      // the line stays as long as the file does: without it, a widget that names the store would have it back
      if ((await deps.disk.names('stores')).some(({ name }) => name === id)) { one.leaving = false; continue; }
      kept.delete(id);
      keepIndex();
      news(id);
    }
  }
  function sweepDaily(): void {
    sweeping = sweep();
    sweepTimer = deps.setTimeout(sweepDaily, DAY);
  }

  // the start

  async function docOf(id: string): Promise<StoreDoc | null> {
    const bytes = await deps.disk.read(pathOf(id));
    try {
      return bytes && readStoreDoc(JSON.parse(bytes.toString('utf8')));
    } catch {
      return null;
    }
  }

  async function load(): Promise<boolean> {
    if (!(await deps.disk.ready())) return false;
    let index: ReturnType<typeof readIndex>;
    try {
      index = readIndex(deps.load());
    } catch {
      deps.log?.('The index of what widgets keep cannot be read now; there are no stores until the next start');
      return false;
    }
    const names = async (): Promise<[string, number][]> => (await deps.disk.names('stores')).map(({ name, at }) => [name, at]);
    const files = new Map(await names());
    const named = [...index.lines.keys(), ...index.unread.keys()].filter(isId);
    // a folder that cannot be read for a moment says that it is empty
    if (named.some((id) => !files.has(id))) {
      await new Promise<void>((done) => { deps.setTimeout(done, AGAIN_MS); });
      for (const [name, at] of await names()) files.set(name, at);
    }
    const ids = new Set([...named, ...[...files.keys()].filter(isId)]);
    const read = await Promise.all([...ids].map(async (id) => [id, await docOf(id)] as const));
    for (const [id, doc] of read) {
      const held = doc ? { ...doc, rev: beyond(doc.rev) } : files.has(id) ? 'unreadable' : 'missing';
      // with a clock that is behind, the next start would go on from the same revision: nothing is taken until the file says how far this one is
      const again = doc && doc.rev + AHEAD > deps.now() ? { due: deps.now(), saved: doc.rev } : {};
      kept.set(id, keptOf(index.lines.get(id) ?? null, held, { named: true, changed: files.get(id) ?? null, ...again }));
    }
    unread = index.unread;
    written = JSON.stringify(indexOf());
    // at the next start the index would say nothing of them, and that it can be trusted
    if (index.lost || unread.size > 0) for (const [id, { line }] of kept) if (!line && !unread.has(id)) unread.set(id, null);
    if (stopped) return true;
    open = true;
    layoutsChanged();
    widgetsChanged();
    arm();
    sweepDaily();
    return true;
  }

  // what is asked

  /** The store a widget asks for, with whose it is; `one` is null as long as nobody wrote in it. */
  function look({ id, widget }: StoreAsk): { one: Kept | null; line: StoreLine } | StoreError {
    if (!open) return 'none';
    const one = find(id);
    const line = one ? one.line : lineOf(id);
    const here = deps.placed().some((placed) => placed.id === id && placed.widget === widget);
    if (!line || !here || line.widget !== widget || line.closed || !deps.rights(widget).store) return 'none';
    return line.removed === undefined ? { one, line } : 'gone';
  }

  const mayWrite = ({ away, widget }: StoreLine, who: StoreAsker): boolean => !who.away || (away && deps.rights(widget).away);

  /** The revision of an answer of this start, or null for any other. */
  function seenAt(mark: string | undefined): number | null {
    const seen = readMark(mark);
    return seen?.start === deps.boot ? seen.rev : null;
  }

  function answer(ask: StoreAsk, one: Kept | null, line: StoreLine, who: StoreAsker, results?: StoreResult[]): StoreAnswer {
    if (one && typeof one.held === 'string') return { id: ask.id, error: one.held };
    const doc = one ? one.held as StoreDoc : emptyStore();
    const seen = seenAt(ask.mark);
    const from = one && seen !== null && seen >= one.since && seen <= doc.rev ? seen : null;
    const entries = Object.entries(doc.entries).filter(([, { rev }]) => from === null || rev > from)
      .map(([key, { value, rev, made, at, by }]): [string, GivenEntry] => [key, { value, rev, made, at, ...(by === who.device ? { own: true } : {}) }]);
    return {
      id: ask.id, mark: `${deps.boot}:${doc.rev}`, whole: from === null, entries: Object.fromEntries(entries),
      gone: from === null ? [] : [...one!.gone].filter(([, rev]) => rev > from).map(([key]) => key),
      may: mayWrite(line, who), now: deps.now(), ...(results ? { results } : {}),
    };
  }

  /** What a request made of a store, and what went from it. */
  function take(one: Kept, doc: StoreDoc, gone: readonly string[]): void {
    one.held = doc;
    one.bytes = storeBytes(doc);
    one.changed = deps.now();
    for (const key of [...one.gone.keys()]) if (Object.hasOwn(doc.entries, key)) one.gone.delete(key);
    for (const key of gone) one.gone.set(key, doc.rev);
    for (const [key, rev] of one.gone) {
      if (one.gone.size <= STORE_MAX.keys) break;
      one.gone.delete(key);
      one.since = rev;
    }
  }

  function write(ask: StoreAsk, ops: readonly StoreOp[], who: StoreAsker): StoreAnswer {
    const found = look(ask);
    if (typeof found === 'string') return { id: ask.id, error: found };
    const { line } = found;
    let { one } = found;
    if (!mayWrite(line, who)) return answer(ask, one, line, who);
    const anew = one?.held === 'missing' && ask.anew === true;
    if (one && anew) Object.assign(one, keptOf(line, begun(), { named: true }));
    if (one && typeof one.held === 'string') return answer(ask, one, line, who);
    if (one && isBehind(one)) return answer(ask, one, line, who, ops.map(() => 'disk'));

    const doc = one ? one.held as StoreDoc : begun();
    const room = one || kept.size < STORE_LIMITS.files ? Math.max(0, STORE_LIMITS.bytes - used()) : 0;
    const next = applyStoreOps(doc, ops, { now: deps.now(), by: who.device, room });
    const changed = next.doc !== doc;
    const fresh = anew || (changed && !one);
    if (changed) {
      if (!one) kept.set(ask.id, one = keptOf(line, doc));
      take(one, next.doc, next.gone);
    }
    if (one && (changed || anew)) {
      // a new one at once: until its file is there, a new start knows nothing of it
      writeIn(one, fresh || ask.soon ? 0 : STORE_WRITE_MS);
      news(ask.id);
    }
    return answer(ask, one, line, who, next.results);
  }

  /** An empty store that is there before anybody wrote in it. */
  function begin(id: string, line: StoreLine): Kept {
    const one = keptOf(line, begun());
    kept.set(id, one);
    writeIn(one, 0);
    return one;
  }

  /**
   * What the tiles of a widget name is known as its storage from now on, also where nobody wrote in it: what somebody wrote
   * can still wait on a device, and would otherwise go to whatever has the id of the widget by then, without a question.
   */
  function claim(widget: string): void {
    if (!open) return;
    for (const { id, title } of deps.placed().filter((each) => each.widget === widget)) {
      const one = find(id);
      if (one?.line || one?.leaving || (!one && kept.size >= STORE_LIMITS.files)) continue;
      const line = lineOf(id) ?? { widget, name: title, away: false };
      // what another widget on a dashboard names first is the storage of that one
      if (line.widget !== widget) continue;
      unread.delete(id);
      changeLine(id, one ?? begin(id, line), line);
    }
  }

  function manage(op: StoreManage): 'ok' | 'none' {
    if (!open) return 'none';
    if ('close' in op) {
      for (const id of [...kept.keys()]) {
        const one = find(id);
        if (one?.line?.widget === op.close && !one.line.closed) changeLine(id, one, { ...one.line, closed: true });
      }
      return 'ok';
    }
    if ('away' in op) {
      if (op.on && !deps.rights(op.widget).away) return 'none';
      let one = find(op.away);
      const line = one ? one.line : lineOf(op.away);
      if (one?.leaving || line?.widget !== op.widget || (!one && kept.size >= STORE_LIMITS.files)) return 'none';
      if (!one) one = begin(op.away, line);
      else if (line.away === op.on) return 'ok';
      changeLine(op.away, one, { ...line, away: op.on });
      return 'ok';
    }
    const id = 'remove' in op ? op.remove : 'restore' in op ? op.restore : op.open;
    const one = find(id);
    if (!one?.line || one.leaving) return 'none';
    const { removed, closed, ...line } = one.line;
    if ('remove' in op && removed === undefined) changeLine(id, one, { ...one.line, removed: deps.now() });
    if ('restore' in op && removed !== undefined) changeLine(id, one, { ...line, ...(closed ? { closed } : {}) });
    if ('open' in op && closed) changeLine(id, one, { ...line, ...(removed === undefined ? {} : { removed }) });
    return 'ok';
  }

  function layoutsChanged(): void {
    if (!open) return;
    const placed = deps.placed();
    for (const id of kept.keys()) {
      const line = find(id)?.line;
      const title = line && placed.find((each) => each.id === id && each.widget === line.widget)?.title;
      // off the dashboards, or without a title, it is still known by the last one
      if (title && title !== line.name) kept.get(id)!.line = { ...line, name: title };
    }
    keepIndex();
  }

  function widgetsChanged(): void {
    if (!open) return;
    for (const [id, one] of [...kept]) if (one.line?.away && !deps.rights(one.line.widget).away) changeLine(id, one, { ...one.line, away: false });
  }

  const ready = load();

  return {
    /** False: this hub has no folder to write in, so there are no stores. */
    ready,
    /** Of all stores together. */
    revision: (): number => revision,
    /** Every store there is something of; `placedOnly`: of the widgets on a dashboard. */
    infos(placedOnly = false): StoreInfo[] {
      const placed = deps.placed();
      return [...kept].flatMap(([id, one]) => {
        const { line, held, bytes, changed } = one;
        const boards = placed.find((each) => each.id === id && each.widget === line?.widget)?.boards ?? 0;
        if (!line || (placedOnly && boards === 0)) return [];
        const { widget, name, away, removed, closed } = line;
        return [{
          id, widget, name, bytes, changed, boards, away, ...(removed === undefined ? {} : { removed }), ...(closed ? { closed } : {}),
          ...(typeof held === 'string' ? { [held]: true } : {}), ...(isBehind(one) ? { disk: true as const } : {}), saved: `${deps.boot}:${one.saved}`,
        }];
      });
    },
    read(ask: StoreAsk, who: StoreAsker): StoreAnswer {
      const found = look(ask);
      return typeof found === 'string' ? { id: ask.id, error: found } : answer(ask, found.one, found.line, who);
    },
    /** An answer without `results`: nothing was changed, as this device may not. */
    write,
    claim,
    manage,
    layoutsChanged,
    /** The own widgets of the house changed: what a widget may not any more is switched off for good. */
    widgetsChanged,
    /** Which store changed, and the revision of all of them. */
    subscribe(listener: (id: string, revision: number) => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** Takes nothing more, and writes everything that still waits. */
    async close(): Promise<void> {
      stopped = true;
      open = false;
      await ready;
      for (const handle of [timer, sweepTimer]) if (handle !== null) deps.clearTimeout(handle);
      await writing;
      await sweeping;
      for (const [id, one] of kept) if (one.due !== null) await put(id, one);
    },
  };
}

export type WidgetStores = ReturnType<typeof createWidgetStores>;
