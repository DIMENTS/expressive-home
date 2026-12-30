import { TEMPLATE_LIMITS } from './types';

/** What a chart or a photo in view has of the room: a place, or a wait for one. */
export interface Seat {
  has(): boolean;
  /** Out of view: whoever waits longest gets its place. */
  leave(): void;
}

/** How many charts and different photos of templates a dashboard shows at a time, those on a pop-up over it included. */
export interface TemplateRoom {
  /** `given`: a place came free for it later on; whether there is one at once, the seat says. */
  chart(given: () => void): Seat;
  /** `file`: its name in the library; the same photo on two tiles takes one place. */
  photo(file: string, given: () => void): Seat;
}

/** Places for a number of different things; more of one thing share a place. */
function createPlaces(limit: number) {
  /** Who asks, by what they show, in the order they came. */
  const asked = new Map<unknown, Set<() => void>>();
  const placed = new Set<unknown>();

  function take(what: unknown, given: () => void): Seat {
    const tell = (): void => { given(); };
    const together = asked.get(what) ?? new Set();
    asked.set(what, together.add(tell));
    if (placed.size < limit) placed.add(what);
    return {
      has: () => together.has(tell) && placed.has(what),
      leave() {
        if (!together.delete(tell) || together.size > 0) return;
        asked.delete(what);
        if (!placed.delete(what)) return;
        const next = [...asked].find(([one]) => !placed.has(one));
        if (!next) return;
        placed.add(next[0]);
        for (const one of [...next[1]]) one();
      },
    };
  }

  return { take };
}

export function createTemplateRoom(): TemplateRoom {
  const charts = createPlaces(TEMPLATE_LIMITS.shownCharts);
  const photos = createPlaces(TEMPLATE_LIMITS.shownImages);
  return {
    chart: (given) => charts.take({}, given),
    photo: (file, given) => photos.take(file, given),
  };
}
