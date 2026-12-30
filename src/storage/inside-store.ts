import { INSIDE_FOUND, withFound, type InsideFound, type InsideOutcomes } from '../ui/model/inside-check';

/** What measuring the inside of tiles found on this device. Its own key: a page of before never reads it, so it can never drop it. */
export const INSIDE_KEY = 'dashboard.inside';

export interface InsideStore {
  load(): InsideOutcomes;
  /** False when the browser refused. */
  save(outcomes: InsideOutcomes): boolean;
}

type SimpleStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Far longer than any key there is: what is longer was not written here. */
const KEY_MAX = 200;
const isText = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= KEY_MAX;
const isFound = (value: unknown): value is InsideFound => INSIDE_FOUND.includes(value as InsideFound);

/** The outcomes in what was kept; none of another version of the app, which draws its tiles its own way. */
function read(raw: string | null, app: string): InsideOutcomes {
  const none: InsideOutcomes = new Map();
  let stored: { version?: unknown; app?: unknown; found?: unknown } | null;
  try {
    stored = JSON.parse(raw ?? 'null') as typeof stored;
  } catch {
    return none;
  }
  if (typeof stored !== 'object' || stored?.version !== 1 || stored.app !== app || !Array.isArray(stored.found)) return none;
  const rows = (stored.found as unknown[]).flatMap((row) => {
    if (!Array.isArray(row)) return [];
    const [key, kind, found] = row as unknown[];
    return isText(key) && isText(kind) && isFound(found) ? [{ key, kind, found }] : [];
  });
  return withFound(none, rows);
}

export function createInsideStore(storage: SimpleStorage, app: string): InsideStore {
  return {
    load() {
      try {
        return read(storage.getItem(INSIDE_KEY), app);
      } catch {
        return new Map();
      }
    },
    save(outcomes) {
      try {
        if (outcomes.size === 0) storage.removeItem(INSIDE_KEY);
        else storage.setItem(INSIDE_KEY, JSON.stringify({ version: 1, app, found: [...outcomes].map(([key, { kind, found }]) => [key, kind, found]) }));
        return true;
      } catch {
        return false;
      }
    },
  };
}
