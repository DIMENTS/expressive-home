import type { HubLayout } from '../layout/types';
import { permissionsOf } from './permissions';
import type { WidgetFile } from './widget-file';

// What a widget keeps: a small book of keys and values, the same on every device. The app on the hub and a browser without
// that app both keep it by the rules here, so that a change means the same wherever it is made.

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/**
 * Of one store: how much it holds in bytes and keys, the most of one value in bytes and of one key in letters, the most
 * changes in one request, the most keys that wait on a device, and the most of one request from outside in bytes. How much
 * the house keeps together stands in STORE_LIMITS (src/files/limits.ts).
 */
export const STORE_MAX = { bytes: 64 * 1024, keys: 500, value: 8 * 1024, key: 64, ops: 500, waiting: 1000, awayWrite: 16 * 1024 } as const;
export const STORE_ID = /^[0-9a-f]{32}$/;

/** `rev`: of the store when this was written last; `by`: the device that made it, never sent on. */
export interface StoreEntry { value: Json; rev: number; made: number; at: number; by?: string }
export interface StoreDoc { version: 1; rev: number; entries: Record<string, StoreEntry> }

/** `if`: the revision this change saw, 0 for a key that was not there. Absent: the last one that arrives wins. */
export type StoreOp = { set: string; value: Json; if?: number } | { remove: string; if?: number };
/** `disk`: not taken, as the hub cannot write it now; what is changed waits on the device and is tried again. */
export type StoreResult = 'ok' | 'conflict' | 'full' | 'too-big' | 'house-full' | 'disk';

/**
 * `mark`: what the last answer gave; absent asks for everything. `anew`, with a change: begins again where the contents are gone
 * (`missing`); nothing on any other store. `soon`, with a change: it is written to the disk at once, for who waits for that.
 */
export interface StoreAsk { id: string; widget: string; mark?: string; anew?: true; soon?: true }
export interface GivenEntry { value: Json; rev: number; made: number; at: number; own?: true }
/** `gone`: taken away by somebody; `missing`: the index knows it, and its contents are gone from the hub. */
export type StoreError = 'none' | 'gone' | 'unreadable' | 'missing';
export type StoreAnswer =
  | { id: string; error: StoreError }
  | { id: string; mark: string; whole: boolean; entries: Record<string, GivenEntry>; gone: string[];
      /** Whether this device may write, and the clock of who keeps it. */
      may: boolean; now: number; results?: StoreResult[] };
export interface StoreInfo {
  id: string; widget: string; name: string; bytes: number; changed: number | null; boards: number; away: boolean; removed?: number; unreadable?: true; missing?: true;
  /** Closed when its widget began a new store: nothing reads it until somebody chooses it again. */
  closed?: true;
  /** What changed is not on the disk of the hub yet, as that has no room. */
  disk?: true;
  /** The mark up to which it is on the disk of the hub: what is newer is gone when the hub stops just like that. */
  saved?: string;
}
/** What a mark says: which start of the hub gave it, and up to which revision. After another start a revision says nothing of what was kept. */
export function readMark(mark: unknown): { start: string; rev: number } | null {
  const [, start, rev] = (typeof mark === 'string' && /^(.*):(\d+)$/.exec(mark)) || [];
  return start === undefined ? null : { start, rev: Number(rev) };
}
/** `open`: a store by its id; `close`: every store of a widget (`own:<id>`). */
export type StoreManage = { remove: string } | { restore: string } | { away: string; widget: string; on: boolean } | { open: string } | { close: string };

/**
 * Why a question brought no answer. `lost`: nothing came back, so a change can have arrived; with every other one it did not.
 * `busy`: later it can go through; `unpaired`: this device is not known there any more.
 */
export type StoreNoWhy = 'lost' | 'busy' | 'too-big' | 'not-allowed' | 'unpaired';
export class StoreNo extends Error {
  constructor(readonly why: StoreNoWhy) { super(why); }
}

/** The way from a page to where its stores are kept. What fails, fails with a `StoreNo`. */
export interface StoreTransport {
  where: 'home' | 'away' | 'here' | 'demo';
  read(asks: readonly StoreAsk[]): Promise<StoreAnswer[]>;
  write(ask: StoreAsk, ops: readonly StoreOp[]): Promise<StoreAnswer>;
  list(): Promise<StoreInfo[]>;
  manage(op: StoreManage): Promise<void>;
  /** The most of one write, as JSON in bytes. */
  most: number;
  /** Something changed: which store, or null when that is not known. */
  onNews(listener: (id: string | null) => void): () => void;
  up(): boolean;
  onUp(listener: (up: boolean) => void): () => void;
  /** How often to ask while somebody looks; 0 where news comes by itself. */
  lookMs: number;
  /** Whether stores can be kept there; null while that is not known. */
  can(): boolean | null;
}

export type StoreStand = 'reading' | 'ready' | 'offline' | 'update' | StoreError;
export type StoreReason = 'conflict' | 'full' | 'too-big' | 'house-full' | 'not-allowed' | 'gone';
export interface ShownEntry extends GivenEntry { waiting: boolean }
export interface StoreSight {
  stand: StoreStand; where: StoreTransport['where'];
  entries: ReadonlyMap<string, ShownEntry>;
  may: boolean; bytes: number; waiting: number;
  /** The hub has no room to keep changes now: they wait here. */
  disk: boolean;
  /** When it was last read, on the clock of this device. */
  readAt: number | null;
  /** What to add to the clock of this device for the clock of who keeps it. */
  ahead: number;
  /** The mark of what was read last. */
  mark?: string;
}
export interface StoreChange { keys: readonly string[]; by: 'here' | 'elsewhere'; reason?: StoreReason }
export interface WidgetStore {
  id: string;
  get(): StoreSight;
  /** Of one call either every change is taken to be sent, or none (`full`). `soon`: the hub writes it to its disk at once. */
  change(ops: readonly StoreOp[], how?: { soon?: true }): Promise<('ok' | 'waiting' | StoreReason)[]>;
  /**
   * With the stand `missing`: puts back on the hub what this device still has of it; what is there by then stays. What had no
   * room there (`full`, `house-full`) goes on waiting here; with any other reason everything is as it was.
   */
  revive(): Promise<'ok' | 'waiting' | StoreReason>;
  listen(listener: (sight: StoreSight, change: StoreChange | null) => void): () => void;
  /** Somebody looks at it, until what is returned is called. */
  look(): () => void;
}
export interface StoreClient {
  open(widget: string, id: string): WidgetStore;
  infos: { get(): readonly StoreInfo[] | null; refresh(): void; listen(listener: () => void): () => void };
  manage(op: StoreManage): Promise<'ok' | 'refused' | 'unreachable'>;
  offered(): 'yes' | 'no' | 'wait';
  /** What this browser has of stores on a hub; never the stores of the browser itself. */
  forget(): Promise<void>;
  stop(): void;
}

type Obj = Record<string, unknown>;
const isRecord = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** What an object has by itself: under such a name something else could be found, or changed, than what was kept. */
const RESERVED: readonly string[] = ['__proto__', 'constructor', 'prototype'];
const CONTROL = /\p{Cc}/u;
/** Whether something can be the name of a value. */
export const isStoreKey = (value: unknown): value is string => typeof value === 'string' && value !== '' && !CONTROL.test(value) && !RESERVED.includes(value);

const bytesOf = (text: string): number => new TextEncoder().encode(text).length;
/** What one key takes with its value. */
const sizeOf = (key: string, value: Json): number => bytesOf(JSON.stringify(key)) + bytesOf(JSON.stringify(value));
/** Whether a value and its key are not too large by themselves. */
export const fitsStore = (key: string, value: Json): boolean => [...key].length <= STORE_MAX.key && bytesOf(JSON.stringify(value)) <= STORE_MAX.value;

/** How deep a value may go, and how much there may be of all values of one request: letters, and one for each value and field. */
const DEEPEST = 64;
const MOST = 512 * 1024;

/**
 * A copy of a value as plain JSON, or undefined when it holds anything else. `left` counts down: a value that holds itself,
 * or the same thing over and over, would otherwise never end.
 */
function copyOf(value: unknown, left: { count: number }, depth = 0): Json | undefined {
  left.count -= typeof value === 'string' ? value.length + 1 : 1;
  if (left.count < 0 || depth > DEEPEST) return undefined;
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (Array.isArray(value)) {
    const list: Json[] = [];
    for (const item of value) {
      const copy = copyOf(item, left, depth + 1);
      if (copy === undefined) return undefined;
      list.push(copy);
    }
    return list;
  }
  // a date, a map and the like would be written as something else
  if (Object.prototype.toString.call(value) !== '[object Object]') return undefined;
  const fields: [string, Json][] = [];
  for (const [key, field] of Object.entries(value as Obj)) {
    if (field === undefined) continue;
    left.count -= key.length;
    const copy = key === '__proto__' ? undefined : copyOf(field, left, depth + 1);
    if (copy === undefined) return undefined;
    fields.push([key, copy]);
  }
  return Object.fromEntries(fields);
}

/** What cannot be written as JSON is refused: undefined. A field without a value is left out, as JSON does. */
export const jsonOf = (value: unknown): Json | undefined => copyOf(value, { count: MOST });

export const emptyStore = (): StoreDoc => ({ version: 1, rev: 0, entries: {} });

/**
 * A kept store, or null when anything in it is broken or of a later version: with a part of it gone it would look whole.
 * One that holds more than it may is read, as only what comes in is held to the limits.
 */
export function readStoreDoc(raw: unknown): StoreDoc | null {
  if (!isRecord(raw) || raw['version'] !== 1 || !isCount(raw['rev']) || !isRecord(raw['entries'])) return null;
  const entries: [string, StoreEntry][] = [];
  for (const [key, entry] of Object.entries(raw['entries'])) {
    const value = isRecord(entry) ? jsonOf(entry['value']) : undefined;
    if (!isRecord(entry) || value === undefined || !isStoreKey(key)) return null;
    const { rev, made, at, by } = entry;
    if (!isCount(rev) || rev < 1 || rev > raw['rev'] || !isTime(made) || !isTime(at) || (by !== undefined && typeof by !== 'string')) return null;
    entries.push([key, { value, rev, made, at, ...(by === undefined ? {} : { by }) }]);
  }
  return { version: 1, rev: raw['rev'], entries: Object.fromEntries(entries) };
}

/** Changes as they come from outside; null when any of them is wrong. How large each may be is for `applyStoreOps`, which refuses only that one. */
export function parseStoreOps(raw: unknown): StoreOp[] | null {
  if (!Array.isArray(raw) || raw.length > STORE_MAX.ops) return null;
  const left = { count: MOST };
  const ops: StoreOp[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) return null;
    const { set, remove, value: given, if: seen } = entry;
    if ((set === undefined) === (remove === undefined) || (seen !== undefined && !isCount(seen))) return null;
    const saw = seen === undefined ? {} : { if: seen };
    if (isStoreKey(remove)) { ops.push({ remove, ...saw }); continue; }
    const value = isStoreKey(set) ? copyOf(given, left) : undefined;
    if (!isStoreKey(set) || value === undefined) return null;
    ops.push({ set, value, ...saw });
  }
  return ops;
}

/** Of the keys and values together, as JSON in bytes. */
export const storeBytes = (doc: StoreDoc): number => Object.entries(doc.entries).reduce((sum, [key, { value }]) => sum + sizeOf(key, value), 0);

/**
 * A store after the changes of one request, with what became of each. All of them together are one revision, and without any
 * change it is the same store. `by`: the device that asks; `room`: how many bytes the house has left for it to grow by.
 */
export function applyStoreOps(doc: StoreDoc, ops: readonly StoreOp[], how: { now: number; by?: string; room?: number }): { doc: StoreDoc; results: StoreResult[]; gone: string[] } {
  const rev = doc.rev + 1;
  const entries = new Map(Object.entries(doc.entries));
  const before = storeBytes(doc);
  let bytes = before;
  let changed = false;

  const take = (op: StoreOp): StoreResult => {
    const key = 'set' in op ? op.set : op.remove;
    const now = entries.get(key);
    // what already is as it was asked is fine, whatever the one who asks saw
    if ('set' in op ? now && JSON.stringify(now.value) === JSON.stringify(op.value) : !now) return 'ok';
    // two changes of one key in a request both saw what was there before it
    if (op.if !== undefined && op.if !== (Object.hasOwn(doc.entries, key) ? doc.entries[key]!.rev : 0)) return 'conflict';
    const was = now ? sizeOf(key, now.value) : 0;
    if (!('set' in op)) {
      entries.delete(key);
      bytes -= was;
      changed = true;
      return 'ok';
    }
    if (!isStoreKey(key) || !fitsStore(key, op.value)) return 'too-big';
    if (!now && entries.size >= STORE_MAX.keys) return 'full';
    const size = sizeOf(key, op.value);
    const after = bytes - was + size;
    // what takes less room than before always may, also in a store that holds too much
    if (size > was && after > STORE_MAX.bytes) return 'full';
    if (size > was && after - before > (how.room ?? Infinity)) return 'house-full';
    const by = now ? now.by : how.by;
    entries.set(key, { value: op.value, rev, made: now?.made ?? how.now, at: how.now, ...(by === undefined ? {} : { by }) });
    bytes = after;
    changed = true;
    return 'ok';
  };

  const results = ops.map(take);
  if (!changed) return { doc, results, gone: [] };
  return {
    doc: { version: 1, rev, entries: Object.fromEntries(entries) },
    results, gone: Object.keys(doc.entries).filter((key) => !entries.has(key)),
  };
}

export interface PlacedStore { id: string; widget: string; title: string; boards: number }

/**
 * The stores of the widgets on the dashboards, each with the first title that says something. Two widgets that name the
 * same store are two of them: which one it belongs to is for who keeps it to say.
 */
export function placedStores(layout: HubLayout | undefined): PlacedStore[] {
  const found = new Map<string, PlacedStore>();
  for (const board of layout?.dashboards ?? []) {
    const here = new Set<string>();
    for (const { spec } of (board.sections ?? []).flatMap(({ tiles }) => tiles)) {
      if (spec.kind !== 'widget') continue;
      const { store: id, title } = spec.settings;
      if (typeof id !== 'string' || !STORE_ID.test(id)) continue;
      const key = `${id} ${spec.widget}`;
      const placed = found.get(key) ?? { id, widget: spec.widget, title: '', boards: 0 };
      placed.title ||= typeof title === 'string' ? title.trim() : '';
      if (!here.has(key)) placed.boards += 1;
      here.add(key);
      found.set(key, placed);
    }
  }
  return [...found.values()];
}

/** Whether a widget may keep something, and whether that can be changed away from home; `own`: the own widgets of the house. */
export function storeRights(widget: string, own: readonly WidgetFile[] = []): { store: boolean; away: boolean } {
  if (widget === 'list') return { store: true, away: true };
  const file = own.find(({ id }) => widget === `own:${id}`);
  const may = file ? permissionsOf(file) : new Set();
  const store = may.has('storage');
  // what somebody writes away from home never reaches a widget that controls something
  return { store, away: store && may.has('storage-away') && !may.has('control') && !may.has('flows') };
}

/** From getRandomValues: randomUUID only exists on a secure origin. */
export const newStoreId = (): string => [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
