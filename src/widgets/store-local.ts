import { STORE_LIMITS } from '../files/limits';
import type { HubLayout } from '../layout/types';
import type { PageDisk, StoreTabs } from '../storage/page-disk';
import {
  applyStoreOps, emptyStore, placedStores, readStoreDoc, StoreNo, storeBytes,
  type GivenEntry, type PlacedStore, type StoreAnswer, type StoreAsk, type StoreDoc, type StoreError, type StoreInfo, type StoreManage, type StoreOp, type StoreResult, type StoreTransport,
} from './stores';

// What widgets keep in a browser without the app on the hub, and in the example house: only on this device, by the same
// rules as on the hub.

export interface LocalStoresDeps {
  disk: PageDisk;
  /** The hub whose dashboards are shown: each has its own stores. */
  hub(): string | null;
  where: 'here' | 'demo';
  layout(): HubLayout | undefined;
  rights(widget: string): { store: boolean; away: boolean };
  now(): number;
  /** The other tabs of this browser: they hear that something changed, not what. */
  tabs?: Pick<StoreTabs, 'tell' | 'listen'>;
}

/** How long a store can come back after it was taken away: as long as on the hub. */
export const KEPT_MS = 7 * 86_400_000;
const MOST = 256 * 1024;

/** The name stays with it: when the browser is paired its dashboards are gone, and the store is still there. */
interface Kept { version: 1; widget: string; name: string; doc: StoreDoc; changed: number; removed?: number; closed?: true }
/** `doc` null: something in it is broken. */
type Read = Omit<Kept, 'doc'> & { doc: StoreDoc | null };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Null: there is nothing, or it was taken away too long ago to come back. What this version does not know is broken to it. */
function readKept(raw: unknown, now: number): Read | null {
  if (raw === undefined) return null;
  const { version, widget, name, doc, changed, removed, closed } = isRecord(raw) ? raw : {};
  if (typeof removed === 'number' && now - removed >= KEPT_MS) return null;
  return {
    version: 1, widget: typeof widget === 'string' ? widget : '', name: typeof name === 'string' ? name : '',
    doc: version === 1 ? readStoreDoc(doc) : null, changed: typeof changed === 'number' ? changed : 0,
    ...(typeof removed === 'number' ? { removed } : {}), ...(closed === true ? { closed } : {}),
  };
}
const prefixOf = (house: string): string => `kept:${house}:`;

export interface KeptStore { id: string; widget: string; name: string; doc: StoreDoc }

/** What this browser kept by itself for the dashboards of a hub, for who wants to take it along; not what was taken away or cannot be read. */
export async function keptStores(disk: PageDisk, house: string, now: number): Promise<KeptStore[]> {
  return (await disk.all(prefixOf(house))).flatMap(([key, raw]) => {
    const kept = readKept(raw, now);
    return kept?.doc && kept.removed === undefined ? [{ id: key.slice(prefixOf(house).length), widget: kept.widget, name: kept.name, doc: kept.doc }] : [];
  });
}
/** Takes one away for good, unless something in it was changed since it was read. */
export async function dropKept(disk: PageDisk, house: string, { id, doc }: KeptStore): Promise<void> {
  await disk.change(prefixOf(house) + id, (raw) => (isRecord(raw) && isRecord(raw['doc']) && raw['doc']['rev'] === doc.rev ? undefined : raw));
}

export function createLocalStores({ disk, hub, where, layout, rights, now, tabs }: LocalStoresDeps): StoreTransport {
  const listeners = new Set<(id: string | null) => void>();
  let stopTabs: (() => void) | null = null;

  const placed = (): PlacedStore[] => placedStores(layout());
  /** Where the widget that asks stands on a dashboard with this store; null when it does not, or may not keep anything. */
  const placeOf = ({ id, widget }: StoreAsk): PlacedStore | null => (rights(widget).store && placed().find((each) => each.id === id && each.widget === widget)) || null;

  function noOf(kept: Read | null, { id, widget }: StoreAsk): StoreError | null {
    // a new one is of the first widget on a dashboard that names it
    if (!kept) return placed().find((each) => each.id === id && rights(each.widget).store)?.widget === widget ? null : 'none';
    if ((kept.widget !== '' && kept.widget !== widget) || kept.closed) return 'none';
    return kept.removed !== undefined ? 'gone' : kept.doc ? null : 'unreadable';
  }

  function answer({ id, mark }: StoreAsk, doc: StoreDoc, results?: StoreResult[]): StoreAnswer {
    const whole = mark !== String(doc.rev);
    const entries = whole ? Object.entries(doc.entries).map(([key, { value, rev, made, at }]): [string, GivenEntry] => [key, { value, rev, made, at, own: true }]) : [];
    return { id, mark: String(doc.rev), whole, entries: Object.fromEntries(entries), gone: [], may: true, now: now(), ...(results ? { results } : {}) };
  }
  /** By the clock: a store that begins again never gives a revision of before. */
  const begun = (): StoreDoc => ({ ...emptyStore(), rev: now() });

  function news(id: string): void {
    for (const listener of [...listeners]) listener(id);
    tabs?.tell();
  }

  async function read(ask: StoreAsk): Promise<StoreAnswer> {
    const house = hub();
    const place = placeOf(ask);
    if (house === null || !place) return { id: ask.id, error: 'none' };
    const key = prefixOf(house) + ask.id;
    const kept = readKept(await disk.get(key), now());
    const error = noOf(kept, ask);
    if (error) return { id: ask.id, error };
    // off the dashboards it is still known by its last name
    if (kept && place.title && place.title !== kept.name) await disk.change(key, (raw) => (isRecord(raw) ? { ...raw, name: place.title } : raw));
    return answer(ask, kept?.doc ?? begun());
  }

  /** What is kept of this hub; what was taken away too long ago goes now. */
  async function keptOf(house: string): Promise<[string, Read][]> {
    const found = (await disk.all(prefixOf(house))).map(([key, raw]) => [key, readKept(raw, now())] as const);
    for (const [key, kept] of found) if (!kept) await disk.change(key, (raw) => (readKept(raw, now()) ? raw : undefined));
    return found.flatMap(([key, kept]) => (kept ? [[key.slice(prefixOf(house).length), kept]] : []));
  }

  async function write(ask: StoreAsk, ops: readonly StoreOp[]): Promise<StoreAnswer> {
    const house = hub();
    const place = placeOf(ask);
    if (house === null || !place) return { id: ask.id, error: 'none' };
    const others = (await keptOf(house)).filter(([id]) => id !== ask.id);
    const used = others.reduce((sum, [, { doc }]) => sum + (doc ? storeBytes(doc) : 0), 0);
    let given: StoreAnswer | null = null;
    let changed = false;
    await disk.change(prefixOf(house) + ask.id, (raw) => {
      changed = false;
      const kept = readKept(raw, now());
      const error = noOf(kept, ask);
      if (error) {
        given = { id: ask.id, error };
        return raw;
      }
      const doc = kept?.doc ?? begun();
      const room = kept || others.length < STORE_LIMITS.files ? Math.max(0, STORE_LIMITS.bytes - used - storeBytes(doc)) : 0;
      const next = applyStoreOps(doc, ops, { now: now(), room });
      given = answer(ask, next.doc, next.results);
      changed = next.doc !== doc;
      return changed ? { version: 1, widget: ask.widget, name: place.title || (kept?.name ?? ''), doc: next.doc, changed: now() } satisfies Kept : raw;
    });
    if (changed) news(ask.id);
    return given!;
  }

  /** What cannot be read now never seems empty. */
  const orUnreadable = (id: string, asked: Promise<StoreAnswer>): Promise<StoreAnswer> => asked.catch(() => ({ id, error: 'unreadable' }));

  return {
    where, most: MOST, lookMs: 0,
    read: (asks) => Promise.all(asks.map((ask) => orUnreadable(ask.id, read(ask)))),
    write: (ask, ops) => orUnreadable(ask.id, write(ask, ops)),
    async list() {
      const house = hub();
      if (house === null) return [];
      const places = placed();
      return (await keptOf(house)).map(([id, { widget, name, doc, changed, removed, closed }]): StoreInfo => {
        const place = places.find((each) => each.id === id && each.widget === widget);
        return {
          id, widget, name: place?.title || name, bytes: doc ? storeBytes(doc) : 0, changed, boards: place?.boards ?? 0, away: false,
          ...(removed === undefined ? {} : { removed }), ...(closed ? { closed } : {}), ...(doc ? {} : { unreadable: true }),
        };
      });
    },
    async manage(op: StoreManage) {
      const house = hub();
      const kept = house === null ? [] : await keptOf(house);
      const ids = 'close' in op ? kept.filter(([, { widget }]) => widget === op.close).map(([id]) => id)
        : 'away' in op ? [] : kept.filter(([id]) => id === ('remove' in op ? op.remove : 'restore' in op ? op.restore : op.open)).map(([id]) => id);
      if (ids.length === 0 && !('close' in op)) throw new StoreNo('not-allowed');
      for (const id of ids) {
        await disk.change(prefixOf(house!) + id, (raw) => {
          if (!isRecord(raw)) return raw;
          const { removed, closed, ...rest } = raw;
          return {
            ...rest,
            ...('remove' in op ? { removed: removed ?? now() } : 'restore' in op || removed === undefined ? {} : { removed }),
            ...('close' in op ? { closed: true } : 'open' in op || closed === undefined ? {} : { closed }),
          };
        });
        news(id);
      }
    },
    onNews(listener) {
      listeners.add(listener);
      stopTabs ??= tabs?.listen(() => { for (const each of [...listeners]) each(null); }) ?? null;
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        stopTabs?.();
        stopTabs = null;
      };
    },
    up: () => true,
    onUp: () => () => {},
    can: () => true,
  };
}
