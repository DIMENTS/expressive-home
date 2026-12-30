import { vi } from 'vitest';
import type { WidgetTileSpec } from '../../src/dashboard/types';
import type { MenuGroup } from '../../src/ui/parts/menu';
import type { SnackbarMessage } from '../../src/ui/parts/snackbar';
import { rowKey } from '../../src/widgets/list';
import {
  applyStoreOps, emptyStore, storeBytes,
  type ShownEntry, type StoreChange, type StoreClient, type StoreDoc, type StoreInfo, type StoreManage, type StoreOp, type StoreReason, type StoreSight, type WidgetStore,
} from '../../src/widgets/stores';
import { STORE } from './lists';

type Said = 'ok' | 'waiting' | StoreReason;
type Facts = Omit<StoreSight, 'entries' | 'bytes' | 'waiting'>;
/** A line as a test writes it: its text, and what is not as usual about it. */
export interface Line { text: string; id?: string; done?: boolean; made?: number; own?: boolean; waiting?: boolean }

export const LONG_AGO = -3_600_000;

/** One store in the memory of the test: it keeps to the rules of a real one, and the test tells what else is the matter with it. */
export function fakeStore(id = STORE) {
  const listeners = new Set<(sight: StoreSight, change: StoreChange | null) => void>();
  const waits = new Set<string>();
  const other = new Set<string>();
  let doc: StoreDoc = emptyStore();
  let facts: Facts = { stand: 'ready', where: 'home', may: true, disk: false, readAt: Date.now(), ahead: 0 };
  let answers: ((op: StoreOp, index: number) => Said | undefined) | null = null;
  let looking = 0;

  const sight = (): StoreSight => {
    const entries = new Map(Object.entries(doc.entries).map(([key, { value, rev, made, at }]): [string, ShownEntry] =>
      [key, { value, rev, made, at, ...(other.has(key) ? {} : { own: true }), waiting: waits.has(key) }]));
    return { ...facts, entries, bytes: storeBytes(doc), waiting: waits.size };
  };
  const tell = (change: StoreChange | null = null): void => { for (const listener of [...listeners]) listener(sight(), change); };
  const keysOf = (ops: readonly StoreOp[]): string[] => ops.map((op) => ('set' in op ? op.set : op.remove));

  const face: WidgetStore = {
    id,
    get: sight,
    change: vi.fn(async (ops: readonly StoreOp[]): Promise<Said[]> => {
      const said = ops.map((op, index) => answers?.(op, index));
      const taken = ops.filter((_, index) => said[index] === undefined || said[index] === 'waiting');
      const { doc: after, results } = applyStoreOps(doc, taken, { now: Date.now() + facts.ahead });
      doc = after;
      for (const [index, op] of ops.entries()) if (said[index] === 'waiting') waits.add(keysOf([op])[0]!);
      tell({ keys: keysOf(taken), by: 'here' });
      let at = 0;
      return ops.map((op, index) => {
        const result = said[index] === undefined || said[index] === 'waiting' ? results[at++] as Said : said[index];
        return result === 'ok' && said[index] === 'waiting' ? 'waiting' : result;
      });
    }),
    revive: vi.fn(async () => 'ok' as const),
    listen(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    look: vi.fn(() => {
      looking += 1;
      return () => { looking -= 1; };
    }),
  };
  /** Changes it as another device would; `quiet`: without telling anybody. */
  const elsewhere = (ops: readonly StoreOp[], how: { made?: number; quiet?: true; reason?: StoreReason } = {}): void => {
    const before = new Set(Object.keys(doc.entries));
    doc = applyStoreOps(doc, ops, { now: how.made ?? Date.now() + facts.ahead }).doc;
    for (const key of keysOf(ops)) if (!before.has(key)) other.add(key);
    if (!how.quiet) tell({ keys: keysOf(ops), by: 'elsewhere', ...(how.reason ? { reason: how.reason } : {}) });
  };
  let count = 0;
  /** Puts lines on it, the first one on top, without telling anybody. */
  const lines = (...given: (string | Line)[]): void => {
    for (const each of given) {
      const { text, id: own = `r${count + 1}`, done = false, made = Date.now() + LONG_AGO, own: mine = true, waiting = false } = typeof each === 'string' ? { text: each } as Line : each;
      count += 1;
      const key = rowKey(own);
      elsewhere([{ set: key, value: { text, done, order: `${String(count).padStart(4, '0')}h` } }], { made, quiet: true });
      if (mine) other.delete(key);
      if (waiting) waits.add(key);
    }
  };
  return {
    face, tell, lines, elsewhere,
    change: vi.mocked(face.change), revive: vi.mocked(face.revive),
    set(next: Partial<Facts>): void { facts = { ...facts, ...next }; tell(); },
    /** What the changes to come are answered with; undefined is what the rules say. */
    answer(how: typeof answers): void { answers = how; },
    waits, listeners, looking: () => looking,
    /** What it has now, a key with its value. */
    kept: (): Record<string, unknown> => Object.fromEntries(Object.entries(doc.entries).map(([key, { value }]) => [key, value])),
  };
}
export type FakeStore = ReturnType<typeof fakeStore>;

/** The stores of one hub, in memory; `opened`: which were asked for, with the widget that asked. */
export function fakeStores(...stores: FakeStore[]) {
  const opened: string[] = [];
  const client: StoreClient = {
    open(widget, id) {
      opened.push(`${widget} ${id}`);
      const found = stores.find(({ face }) => face.id === id);
      if (!found) throw new Error(`no such store ${id}`);
      return found.face;
    },
    infos: { get: () => null, refresh: () => {}, listen: () => () => {} },
    manage: async () => 'ok', offered: () => 'yes', forget: async () => {}, stop: () => {},
  };
  return { client, opened };
}

/** What the page knows of the stores of the hub; `infos` null: they are not read yet. */
export function fakeInfos(infos: StoreInfo[] | null, { offered = 'yes' as ReturnType<StoreClient['offered']> } = {}) {
  const listeners = new Set<() => void>();
  const state = { infos, answer: 'ok' as 'ok' | 'refused' | 'unreachable', refreshed: 0 };
  const manage = vi.fn(async (_op: StoreManage) => state.answer);
  return {
    state, manage, listeners,
    client: {
      offered: () => offered, manage,
      infos: { get: () => state.infos, refresh: () => { state.refreshed += 1; }, listen: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; } },
    },
    say(next: StoreInfo[]): void { state.infos = next; for (const listener of [...listeners]) listener(); },
  };
}

/** What a list asks of the app, each a spy; `told`: the messages. */
export function fakeLists() {
  const told: SnackbarMessage[] = [];
  return { told, access: { open: vi.fn(), menu: vi.fn(async (_anchor: HTMLElement, _label: string, _groups: MenuGroup[]): Promise<string | null> => null), tell: vi.fn((message: SnackbarMessage) => { told.push(message); }), settings: vi.fn() } };
}

export const listSpec = (settings: WidgetTileSpec['settings'] = {}, more: Partial<WidgetTileSpec> = {}): WidgetTileSpec =>
  ({ kind: 'widget', id: 'w-1', size: 'wide', widget: 'list', settings: { title: 'Boodschappen', store: STORE, ...settings }, ...more });
