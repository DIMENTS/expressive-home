import { expect } from 'vitest';
import type { Device } from '../../src/homey/types';
import { createLiveLook, type HouseFacts, type LiveShown } from '../../src/ui/app/live-look';
import type { ReadState } from '../../src/widgets/live-reads';
import { readWeather, type Weather } from '../../src/widgets/weather';
import { cap, device } from './build';

// A page whose look follows something, with a clock, a house, fingers and spare time of its own.

export const [SECOND, MINUTE, HOUR] = [1000, 60_000, 3_600_000];
const MIDNIGHT = new Date(2026, 10, 26).getTime();
export const at = (clock: string): number => {
  const [hours, minutes, seconds = 0] = clock.split(':').map(Number);
  return MIDNIGHT + hours! * HOUR + minutes! * MINUTE + seconds * SECOND;
};
const clockOf = (time: number): string => new Date(time).toTimeString().slice(0, 8);

/** The weather of a day on which the sun comes up between seven and eight and goes down between seventeen and eighteen hours. */
export function sunny(now: number): Weather {
  const icon = (time: number): string => { const hour = new Date(time).getHours(); return hour >= 8 && hour < 18 ? 'clear_day' : 'clear_night'; };
  const hour = Math.floor(now / HOUR) * HOUR;
  return readWeather({
    when: new Date(now).toISOString(), iconId: icon(now), temperature: 7, forecast: [],
    forecastHourly: Array.from({ length: 5 }, (_, i) => ({ iconId: icon(hour + i * HOUR), temperature: 7, time: (hour + i * HOUR) / 1000 })),
  })!;
}
export const read = (value: Weather | null, now: number): ReadState<Weather> => ({ value, at: now, error: null });

export const lamp = (hue: number | null, more: { saturation?: number; on?: boolean; id?: string; available?: boolean } = {}): Device => device({
  id: more.id ?? 'lamp-1', deviceClass: 'light', available: more.available ?? true,
  caps: [
    cap('onoff', { value: more.on ?? true }), cap('dim', { value: 1 }),
    ...(hue === null ? [] : [cap('light_hue', { value: (hue % 360) / 360 }), cap('light_saturation', { value: more.saturation ?? 1 })]),
  ],
});

export interface Step { at: string; id: string | null; fade: boolean; shown: LiveShown | null }

/** What a house has now in the places of its theme; a number by its place and what it is, such as `garden.measure_temperature`. */
export interface House { lamps?: Record<string, Device | undefined>; numbers?: Record<string, number | null>; net?: number | null }

/** A page with a clock, fingers and spare time of its own; nothing happens by itself. `day`: the midnight before it, if it is another day. */
export function page(clock: string, { house, day = MIDNIGHT }: { house?: House; day?: number } = {}) {
  let now = at(clock) - MIDNIGHT + day;
  let asked = 0;
  let count = 0;
  let visible = true;
  let fingers = 0;
  let fades = true;
  let frameMs = 20;
  const timers = new Map<number, { at: number; run: () => void }>();
  const frames: { at: number; run: () => void }[] = [];
  const spare = new Set<() => void>();
  const back = new Set<() => void>();
  const release = new Set<() => void>();
  const steps: Step[] = [];
  const listen = (to: Set<() => void>) => (run: () => void) => { to.add(run); return () => { to.delete(run); }; };
  const facts: HouseFacts | undefined = house && {
    lamp: (slot) => { asked += 1; return house.lamps?.[slot]; },
    read: (slot, prop) => { asked += 1; return house.numbers?.[`${slot}.${prop}`] ?? null; },
    net: () => { asked += 1; return house.net ?? null; },
  };
  const live = createLiveLook({
    now: () => now, ...(facts ? { house: facts } : {}),
    setTimeout: (run, ms) => { timers.set(count += 1, { at: now + Math.max(0, ms), run }); return count; },
    clearTimeout: (handle) => { timers.delete(handle as number); },
    idle: listen(spare), visible: () => visible, onVisible: listen(back), touched: () => fingers > 0, onRelease: listen(release),
    fades: () => fades,
    apply: (shown, fade) => { steps.push({ at: clockOf(now), id: shown?.id ?? null, fade, shown }); },
    drawn: (run) => { frames.push({ at: now + frameMs, run }); },
  });
  const pass = (until: number): void => {
    for (;;) {
      const next = [...[...timers].map(([handle, timer]) => ({ ...timer, end: () => timers.delete(handle) })), ...frames.map((frame) => ({ ...frame, end: () => frames.splice(frames.findIndex(({ run }) => run === frame.run), 1) }))]
        .filter((due) => due.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      expect(timers.size).toBeLessThanOrEqual(1);
      now = Math.max(now, next.at);
      next.end();
      next.run();
    }
    now = Math.max(now, until);
  };
  return {
    live, steps, timers, spare, listeners: () => back.size + release.size,
    now: () => now,
    to: (time: string) => pass(at(time)),
    wait: (ms: number) => pass(now + ms),
    /** The clock is put to another time; what waits does so as long as it would have. */
    put: (time: string) => {
      const by = at(time) - now;
      now += by;
      for (const timer of [...timers.values(), ...frames]) timer.at += by;
    },
    /** Runs what waits for spare time, one after the other, and tells how much there was. */
    rest: (most = Infinity) => {
      let ran = 0;
      while (spare.size > 0 && ran < most) { expect(spare.size).toBe(1); const [run] = spare; spare.delete(run!); run!(); ran += 1; }
      return ran;
    },
    hear: (kept: boolean | null = null) => { live.weather(read(sunny(now), now), kept); },
    /** The weather is heard, of one kind all day. */
    sky: (iconId: string) => { live.weather(read(readWeather({ when: new Date(now).toISOString(), iconId, temperature: 7, forecast: [], forecastHourly: [] }), now), null); },
    /** Something of the house changes. */
    tell: (next: House) => { Object.assign(house!, next); live.changed(); },
    /** How often something of the house was asked for. */
    asked: () => asked,
    see: (on: boolean) => { visible = on; if (on) for (const run of [...back]) run(); },
    down: () => { fingers += 1; },
    up: () => { fingers -= 1; if (fingers === 0) for (const run of [...release]) run(); },
    fades: (on: boolean) => { fades = on; },
    frame: (ms: number) => { frameMs = ms; },
    ids: () => steps.map((step) => step.id),
    times: () => steps.map((step) => step.at),
  };
}
