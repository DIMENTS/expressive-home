import type { HistoryPeriod, HistorySeries, HistorySource, HistorySwitches } from '../homey/client';

export interface HistoryCacheDeps {
  read(source: HistorySource, period: HistoryPeriod): Promise<HistorySeries | null>;
  switches(source: HistorySource): Promise<HistorySwitches | null>;
  now(): number;
  /** How many answers are kept at most; the oldest goes first. */
  limit?: number;
  /** How many logs are read from the hub at the same time. */
  parallel?: number;
}

/** An answer is never kept longer than this, whatever the hub says. */
export const HISTORY_KEEP_MS = 300_000;
/** The changes of on and off have no time to keep from the hub: a minute. */
const SWITCHES_KEEP_MS = 60_000;
const LIMIT = 200;
const PARALLEL = 3;

/**
 * Remembers what the hub answered about history, so that many devices do not ask it the same: equal requests are
 * joined, an answer is kept as long as the hub says it stays the same, and only a few logs are read at a time.
 */
export function createHistoryCache(deps: HistoryCacheDeps) {
  const limit = deps.limit ?? LIMIT;
  const parallel = deps.parallel ?? PARALLEL;
  const kept = new Map<string, { until: number; answer: Promise<unknown> }>();
  const waiting: (() => void)[] = [];
  let reading = 0;

  /** One slot of the few: a slot that frees up goes straight to who waited, so there are never more. */
  async function turn<T>(read: () => Promise<T>): Promise<T> {
    if (reading >= parallel) await new Promise<void>((go) => waiting.push(go));
    else reading += 1;
    try {
      return await read();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else reading -= 1;
    }
  }

  /** An answer, and when it came. */
  interface Came<T> { value: T; at: number }

  function remembered<T>(key: string, read: () => Promise<T>, keep: (answer: T) => number): Promise<Came<T>> {
    const now = deps.now();
    const found = kept.get(key);
    if (found && found.until > now) {
      // the newest use goes to the end, so the least used goes first
      kept.delete(key);
      kept.set(key, found);
      return found.answer as Promise<Came<T>>;
    }
    const entry = { until: Number.POSITIVE_INFINITY, answer: turn(read).then((value): Came<T> => ({ value, at: deps.now() })) as Promise<unknown> };
    kept.delete(key);
    kept.set(key, entry);
    while (kept.size > limit) kept.delete(kept.keys().next().value!);
    entry.answer.then(
      (answer) => { const { value, at } = answer as Came<T>; entry.until = at + Math.min(Math.max(keep(value), 0), HISTORY_KEEP_MS); },
      () => { if (kept.get(key) === entry) kept.delete(key); },
    );
    return entry.answer as Promise<Came<T>>;
  }

  return {
    /** A series; one that was kept says how long it still holds, not how long it held when it came. */
    series: async (source: HistorySource, period: HistoryPeriod): Promise<HistorySeries | null> => {
      const { value, at } = await remembered(`${source.log}\n${period}`, () => deps.read(source, period), (answer) => answer?.updatesIn ?? HISTORY_KEEP_MS);
      return value && value.updatesIn !== null ? { ...value, updatesIn: Math.max(0, value.updatesIn - Math.max(0, deps.now() - at)) } : value;
    },
    switches: async (source: HistorySource): Promise<HistorySwitches | null> =>
      (await remembered(`${source.log}\nswitches`, () => deps.switches(source), () => SWITCHES_KEEP_MS)).value,
    /** Forgets everything, for a new connection with the hub. */
    clear: (): void => { kept.clear(); },
  };
}

export type HistoryCache = ReturnType<typeof createHistoryCache>;
