import type { NoReason, Reply } from './host';
import { fitsStore, isStoreKey, parseStoreOps, type StoreChange, type StoreOp, type StoreReason, type StoreSight, type StoreStand, type WidgetStore } from './stores';

/** What a widget hears of its store. */
export interface StoreNews { keys: string[]; by: 'here' | 'elsewhere'; reason?: NoReason }
/** An update that saw something else than what is there: with what is there now, so that the widget can go on from it. */
export interface StoreConflict { ok: false; reason: 'conflict'; value: unknown; revision: number }

const STORE_CALLS = ['store.get', 'store.keys', 'store.set', 'store.remove', 'store.batch', 'store.update'] as const;
export type StoreCall = (typeof STORE_CALLS)[number];
export const isStoreCall = (method: unknown): method is StoreCall => (STORE_CALLS as readonly unknown[]).includes(method);

const no = (reason: NoReason): { ok: false; reason: NoReason } => ({ ok: false, reason });
/** A house that is full is for a widget the same as a store that is. */
const reasonOf = (reason: StoreReason): NoReason => (reason === 'house-full' ? 'full' : reason);
/** There is nothing in it any more, whatever happened to it. */
const GONE: ReadonlySet<StoreStand> = new Set(['gone', 'missing', 'unreadable']);

/** Whether there is something to read of it, now or from when the hub was there last. */
const isThere = ({ stand, readAt }: StoreSight): boolean => stand === 'ready' || (stand === 'offline' && readAt !== null);

export interface HostStoreDeps {
  /** Whether there is room for one more change. */
  counted(): boolean;
  /** There is something to tell. */
  changed(): void;
  /** How long the first question waits for a store that is still being read. */
  waitMs: number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/**
 * The store of an own widget, as the widget may have it: values with their revision, and which keys changed. Which store it
 * is, and which device wrote in it, stays here.
 */
export function createHostStore(store: WidgetStore, { counted, changed, waitMs, ...timers }: HostStoreDeps) {
  let wanted = false;
  let gone = GONE.has(store.get().stand);
  /** The widget heard that there is nothing to read: once there is, it hears that too. */
  let missed = false;
  let looking: (() => void) | null = null;
  const waiting: (() => void)[] = [];
  let timer: unknown = null;
  /** It takes long to read: whoever asks now does not wait for it, so that a widget with many questions begins in time too. */
  let late = false;
  /** This widget is changing something just now; and what it was the last to change, of the widgets on this page. */
  let writing = false;
  const own = new Set<string>();
  /** What is to be told, together for what happened in the same way. */
  const pending = new Map<string, { by: StoreNews['by']; reason?: NoReason; keys: Set<string> }>();

  function note(by: StoreNews['by'], keys: readonly string[], reason?: NoReason): void {
    if (!wanted) return;
    const how = `${by} ${reason ?? ''}`;
    const known = pending.get(how) ?? { by, ...(reason ? { reason } : {}), keys: new Set<string>() };
    for (const key of keys) known.keys.add(key);
    pending.set(how, known);
    changed();
  }

  /** Another widget on the page can have the same store: what that one does comes from elsewhere for this one. */
  function tell({ keys, by, reason }: StoreChange): void {
    const why = reason && reasonOf(reason);
    const mine = by === 'here' && (writing || why) ? keys.filter((key) => own.has(key)) : [];
    const others = keys.filter((key) => !mine.includes(key));
    if (!why) for (const key of others) own.delete(key);
    if (mine.length > 0) note('here', mine, why);
    if (others.length > 0) note('elsewhere', others, why);
  }

  function release(): void {
    if (timer !== null) timers.clearTimeout(timer);
    timer = null;
    for (const go of waiting.splice(0)) go();
  }

  const unlisten = store.listen((sight, change) => {
    if (sight.stand !== 'reading') {
      late = false;
      release();
    }
    const was = gone;
    gone = GONE.has(sight.stand);
    if (gone && !was) {
      missed = true;
      note('elsewhere', change?.keys ?? [], 'gone');
      return;
    }
    if (missed && isThere(sight)) {
      missed = false;
      note('elsewhere', [...sight.entries.keys()]);
    }
    if (change) tell(change);
  });

  /** The store once it is read, or why there is nothing of it. */
  async function sight(): Promise<StoreSight | { ok: false; reason: NoReason }> {
    while (store.get().stand === 'reading' && !late) {
      timer ??= timers.setTimeout(() => { late = true; release(); }, waitMs);
      await new Promise<void>((go) => { waiting.push(go); });
    }
    const now = store.get();
    if (isThere(now)) return now;
    missed = true;
    return no(GONE.has(now.stand) ? 'gone' : 'unavailable');
  }

  /** The value says whether anything of it still waits. */
  async function write(ops: readonly StoreOp[]): Promise<Reply<boolean>> {
    const now = await sight();
    if ('ok' in now) return now;
    if (!now.may) return no('not-allowed');
    if (!ops.every((op) => ('set' in op ? fitsStore(op.set, op.value) : fitsStore(op.remove, null)))) return no('too-big');
    if (ops.length === 0) return { ok: true, value: false };
    if (!counted()) return no('too-often');
    for (const op of ops) own.add('set' in op ? op.set : op.remove);
    writing = true;
    const going = store.change(ops);
    writing = false;
    const said = await going;
    const refused = said.find((one): one is StoreReason => one !== 'ok' && one !== 'waiting');
    return refused ? no(reasonOf(refused)) : { ok: true, value: said.includes('waiting') };
  }

  async function change(raw: unknown): Promise<Reply<{ waiting: boolean }>> {
    const ops = parseStoreOps(raw);
    // a revision belongs to one key and its answer: that is an update
    if (!ops || ops.some((op) => op.if !== undefined)) return no('bad');
    const reply = await write(ops);
    return reply.ok ? { ok: true, value: { waiting: reply.value } } : reply;
  }

  async function update([key, revision, value]: unknown[]): Promise<Reply<{ revision: number; waiting: boolean }> | StoreConflict> {
    const ops = typeof revision === 'number' ? parseStoreOps([{ set: key, value, if: revision }]) : null;
    const [op] = ops ?? [];
    if (!op || !('set' in op)) return no('bad');
    const reply = await write([op]);
    if (!reply.ok && reply.reason !== 'conflict') return reply;
    const now = store.get().entries.get(op.set);
    // written over by the time the answer came: the widget may not take that for what it wrote itself
    if (!reply.ok || JSON.stringify(now?.value) !== JSON.stringify(op.value)) return { ok: false, reason: 'conflict', value: now?.value ?? null, revision: now?.rev ?? 0 };
    return { ok: true, value: { revision: now?.rev ?? 0, waiting: reply.value } };
  }

  return {
    async call(method: StoreCall, args: unknown[]): Promise<Reply<unknown>> {
      const [first, value] = args;
      switch (method) {
        case 'store.get': {
          if (!isStoreKey(first)) return no('bad');
          const now = await sight();
          if ('ok' in now) return now;
          const entry = now.entries.get(first);
          return { ok: true, value: { value: entry?.value ?? null, revision: entry?.rev ?? 0 } };
        }
        case 'store.keys': {
          const prefix = args.length === 0 ? '' : first;
          if (typeof prefix !== 'string') return no('bad');
          const now = await sight();
          return 'ok' in now ? now : { ok: true, value: [...now.entries.keys()].filter((key) => key.startsWith(prefix)).sort() };
        }
        case 'store.set': return change([{ set: first, value }]);
        case 'store.remove': return change([{ remove: first }]);
        case 'store.batch': return change(first);
        case 'store.update': return update(args);
      }
    },
    /** The widget wants to hear what changes from now on. */
    want(): void { wanted = true; },
    /** What changed since this was asked last. */
    news(): StoreNews[] {
      const all = [...pending.values()].map(({ keys, ...how }) => ({ keys: [...keys].sort(), ...how }));
      pending.clear();
      return all;
    },
    /** Whether anybody can see the widget: a store that somebody looks at is kept up to date more closely. */
    look(seen: boolean): void {
      if (seen) looking ??= store.look();
      else { looking?.(); looking = null; }
    },
    stop(): void {
      unlisten();
      if (timer !== null) timers.clearTimeout(timer);
      looking?.();
      looking = null;
    },
  };
}
