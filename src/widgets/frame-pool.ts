// How many widgets that draw a tile run at the same time. Each has a frame of its own, which costs memory and time, and an old
// tablet on the wall has little of both. So a frame begins only when its tile is in view and the page is calm, two at a time
// and up to a limit, and goes when nobody has looked at it for a while. A tile without a frame is drawn by the theme.

/** `laptop` and `small`: the most frames on a page, `small` on a tablet on the wall and on a phone. */
export const POOL_LIMITS = { laptop: 16, small: 8, starting: 2, awayMs: 30_000, calmMs: 300, failures: 2 } as const;

/** What a tile tells. */
export interface PoolSeat {
  seen(visible: boolean): void;
  /** Its frame draws. */
  ready(): void;
  /** Its frame does not begin or answers no more; the tile has taken it away itself. Counts also before a frame began. */
  failed(): void;
  /** The tile goes, and its frame with it. */
  drop(): void;
}

export interface FramePool {
  /** A tile with a widget: `start` when its frame can begin, `stop` when it has to go. It can begin again after both. */
  join(widgetId: string, seat: { start(): void; stop(): void }): PoolSeat;
  /** Somebody scrolls or swipes. */
  busy(): void;
  /** Whether the picture of rest lies over the page. */
  rest(on: boolean): void;
  /** An ordinary own widget: it counts and is never stopped, as what it shows would be lost. Gives back how it leaves. */
  ordinary(): () => void;
  /** Whether a widget failed so often that it begins nowhere on this page any more. */
  off(widgetId: string): boolean;
  /** Somebody asks for it once more. */
  again(widgetId: string): void;
  end(): void;
}

interface Deps {
  /** The most frames on this page now. A new answer counts from the next thing that is told. */
  max(): number;
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** Another widget is off, or on again. */
  changed?(): void;
}

/** `turn`: its place in the row of those that wait. `begun`: the number of its frame; null without one. `away`: since when it is out of view. */
interface Place { id: string; start(): void; stop(): void; turn: number; begun: number | null; starting: boolean; away: number | null }

export function createFramePool(deps: Deps): FramePool {
  const places = new Set<Place>();
  const failures = new Map<string, number>();
  let ordinary = 0;
  let count = 0;
  let calmFrom = -Infinity;
  let resting: number | null = null;
  let clock: unknown = null;
  let ended = false;

  const isOff = (id: string): boolean => (failures.get(id) ?? 0) >= POOL_LIMITS.failures;
  const running = (): Place[] => [...places].filter(({ begun }) => begun !== null);
  const waiting = (): Place[] => [...places].filter(({ id, begun, away }) => begun === null && away === null && !isOff(id));
  /** The moment a frame that nobody sees has to go. */
  const until = ({ away }: Place): number => Math.min(away ?? Infinity, resting ?? Infinity) + POOL_LIMITS.awayMs;
  /** The one that is missed least: out of view for longest, else the last that began. */
  const least = (all: Place[]): Place => all.reduce((one, other) => ((other.away ?? Infinity) - (one.away ?? Infinity) || one.begun! - other.begun!) < 0 ? other : one);

  /** The one thing that has to be done now, if there is any. */
  function due(now: number): (() => void) | null {
    const frames = running();
    const stop = (place: Place) => (): void => {
      place.begun = null;
      place.starting = false;
      place.stop();
    };
    const room = Math.max(deps.max() - ordinary, 0);
    const gone = frames.find((place) => isOff(place.id) || until(place) <= now);
    if (gone) return stop(gone);
    if (frames.length > room) return stop(least(frames));
    const next = waiting().sort((a, b) => a.turn - b.turn)[0];
    if (!next || room === 0 || resting !== null || now < calmFrom || frames.filter(({ starting }) => starting).length >= POOL_LIMITS.starting) return null;
    if (frames.length === room) {
      const missed = least(frames);
      return missed.away === null ? null : stop(missed);
    }
    return () => {
      count += 1;
      next.begun = count;
      next.starting = true;
      next.start();
    };
  }

  function step(): void {
    if (ended) return;
    // one at a time: what begins or goes can tell something itself
    for (let act = due(deps.now()); act; act = due(deps.now())) act();
    if (clock !== null) deps.clearTimeout(clock);
    const now = deps.now();
    const moments = [...running().map(until), ...(calmFrom > now && waiting().length > 0 ? [calmFrom] : [])].filter(Number.isFinite);
    clock = !ended && moments.length > 0 ? deps.setTimeout(() => { clock = null; step(); }, Math.max(Math.min(...moments) - now, 0)) : null;
  }

  return {
    join(id, { start, stop }) {
      const place: Place = { id, start, stop, turn: 0, begun: null, starting: false, away: deps.now() };
      const last = (): void => { count += 1; place.turn = count; };
      places.add(place);
      const told = (what: () => void) => (): void => {
        if (!places.has(place)) return;
        what();
        step();
      };
      return {
        seen(visible) {
          if (visible === (place.away === null)) return;
          told(() => {
            place.away = visible ? null : deps.now();
            if (visible && place.begun === null) last();
          })();
        },
        ready: told(() => { place.starting = false; }),
        failed: told(() => {
          place.begun = null;
          place.starting = false;
          last();
          const before = isOff(id);
          failures.set(id, (failures.get(id) ?? 0) + 1);
          if (isOff(id) !== before) deps.changed?.();
        }),
        drop: told(() => { places.delete(place); }),
      };
    },
    busy() {
      calmFrom = deps.now() + POOL_LIMITS.calmMs;
      step();
    },
    rest(on) {
      resting = on ? resting ?? deps.now() : null;
      step();
    },
    ordinary() {
      let there = true;
      ordinary += 1;
      step();
      return () => {
        if (!there) return;
        there = false;
        ordinary -= 1;
        step();
      };
    },
    off: isOff,
    again(id) {
      const before = isOff(id);
      failures.delete(id);
      if (before) deps.changed?.();
      step();
    },
    end() {
      ended = true;
      if (clock !== null) deps.clearTimeout(clock);
      clock = null;
    },
  };
}
