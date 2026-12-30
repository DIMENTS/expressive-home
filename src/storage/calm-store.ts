/** Whether this device draws sparingly. Its own key: a page of before never reads it, so it can never drop it. */
export const CALM_KEY = 'dashboard.calm';

/** What this device needed for a theme: more than it has, or not. */
export type Measured = 'heavy' | 'light';

export interface CalmStored {
  version: 1;
  /** What somebody chose on this device; null: nobody did. */
  hand: boolean | null;
  /** What this device found of the own CSS of a theme (`OwnCss.key`), the oldest first. */
  measured: Readonly<Record<string, Measured>>;
}

export interface CalmStore {
  load(): CalmStored;
  /** Changes what is kept now, also by another window, and gives what came of it. */
  change(how: (now: CalmStored) => CalmStored): CalmStored;
}

type SimpleStorage = Pick<Storage, 'getItem' | 'setItem'>;

const NOTHING: CalmStored = Object.freeze({ version: 1, hand: null, measured: Object.freeze({}) });
/** The most themes of which it is remembered: one that is forgotten is only measured again. */
export const MAX_MEASURED = 50;
/** Far longer than any key there is: what is longer was not written here. */
const KEY_MAX = 200;

export const withHand = (now: CalmStored, on: boolean): CalmStored => ({ ...now, hand: on });

export function withMeasured(now: CalmStored, theme: string, found: Measured): CalmStored {
  const others = Object.entries(now.measured).filter(([key]) => key !== theme);
  return { ...now, measured: Object.fromEntries([...others.slice(Math.max(0, others.length - MAX_MEASURED + 1)), [theme, found]]) };
}

/**
 * Whether this device draws sparingly with this theme now. What somebody chose goes before anything else, for every
 * theme. Otherwise a device that may do so itself (`self`) does with a theme that it found heavy, and any other suggests it.
 */
export function calmNow(stored: CalmStored, theme: string, self: boolean): { on: boolean; suggest: boolean } {
  if (stored.hand !== null) return { on: stored.hand, suggest: false };
  const heavy = measuredOf(stored, theme) === 'heavy';
  return { on: heavy && self, suggest: heavy && !self };
}

/** What this device found of a theme; null while it was not measured. */
export const measuredOf = ({ measured }: CalmStored, theme: string): Measured | null => (Object.hasOwn(measured, theme) ? measured[theme]! : null);

function read(raw: string | null): CalmStored {
  let stored: { version?: unknown; hand?: unknown; measured?: unknown } | null;
  try {
    stored = JSON.parse(raw ?? 'null') as typeof stored;
  } catch {
    return NOTHING;
  }
  if (typeof stored !== 'object' || stored?.version !== 1) return NOTHING;
  const { hand, measured } = stored;
  const rows = typeof measured === 'object' && measured !== null && !Array.isArray(measured) ? Object.entries(measured) : [];
  return {
    version: 1,
    hand: typeof hand === 'boolean' ? hand : null,
    measured: Object.fromEntries(rows.filter((row): row is [string, Measured] => row[0] !== '' && row[0].length <= KEY_MAX && (row[1] === 'heavy' || row[1] === 'light'))),
  };
}

export function createCalmStore(storage: SimpleStorage): CalmStore {
  /** What the browser refused to keep: it holds for as long as the page is there. */
  let refused: CalmStored | null = null;
  const load = (): CalmStored => {
    if (refused) return refused;
    try {
      return read(storage.getItem(CALM_KEY));
    } catch {
      return NOTHING;
    }
  };
  return {
    load,
    change(how) {
      const next = how(load());
      try {
        storage.setItem(CALM_KEY, JSON.stringify(next));
        refused = null;
      } catch {
        refused = next;
      }
      return next;
    },
  };
}
