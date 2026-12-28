import type { OffTried } from './screen';

// A trial of switching the screen of a wall tablet off, before Off can be chosen: the screen is off for a minute and a
// half, as a night would have it, and the app on the hub wakes the page over its stream, as a flow would.

/** How long the screen is off in a trial, in seconds; the app on the hub wakes the page when it is over. */
export const TRY_S = 90;
/** The wake of the app may come this much later by the clock, and the trial still worked. */
export const TRY_LATE_MS = 12_000;
/** A wake sooner than this before its time: the clock went wrong, and it did not work. */
const TRY_EARLY_MS = 2000;
/** This long after the wake the screen is looked at: it must be on again. */
export const TRY_CHECK_MS = 5000;
/** What breaks a trial off when it reaches the page: somebody is there. */
const TOUCHES = ['pointerdown', 'keydown'] as const;

export interface TrialDeps {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** Where a touch or a key reaches the page. */
  target: EventTarget;
  /** Kept at once on this device: the mark before the screen goes off, how it ended, or what was before it. */
  keep(tried: OffTried | null): void;
  /** Asks the app on the hub for its wake; what says afterwards whether the stream lived all the while; null: not taken. */
  ask(seconds: number): Promise<{ lived(): boolean } | null>;
  /** It began or it is over: the screen is to be off, or on again. */
  changed(): void;
  /** Whether the screen is on, where it can be told. */
  isOn(): boolean | null;
}

/**
 * It worked only when the wake of the app came on time by the clock (a page that froze hears it late), nothing switched
 * the screen on from outside (the power button), the stream lived all the while, and a moment after the wake the screen
 * is on again. A flow or a touch breaks it off: then it counts for nothing, and what was kept before it comes back. When
 * no wake comes, the page switches the screen on itself after a while.
 */
export function createTrial(deps: TrialDeps) {
  let running: { at: number; before: OffTried | null; lived: (() => boolean) | null; net: unknown } | null = null;
  /** After a wake that came as it should: the screen is looked at before it counts. */
  let checking: { at: number; timer: unknown } | null = null;

  const onTouch = (): void => { end(undefined); };

  /** The screen is off for it no more: how it ended, undefined for broken off, or 'mark' to keep the mark for now. */
  function end(tried: OffTried | undefined | 'mark'): void {
    if (!running) return;
    const { net, before } = running;
    running = null;
    deps.clearTimeout(net);
    for (const type of TOUCHES) deps.target.removeEventListener(type, onTouch, true);
    if (tried !== 'mark') deps.keep(tried === undefined ? before : tried);
    deps.changed();
  }

  /** How it ended once the screen was looked at, or by the power button meanwhile. */
  function checked(ok: boolean): void {
    if (!checking) return;
    const { at, timer } = checking;
    checking = null;
    deps.clearTimeout(timer);
    deps.keep({ at, ok });
    deps.changed();
  }

  return {
    /** The screen is off for it. */
    get trying(): boolean { return running !== null; },
    /** It is not over yet: off, or the screen is still to be looked at. */
    get busy(): boolean { return running !== null || checking !== null; },
    /** Off for a minute and a half; what was kept of a trial before comes back if it is broken off. */
    start(before: OffTried | null): void {
      if (running || checking) return;
      const at = deps.now();
      // before the screen goes off: a page that stops while it is off says so when it starts again
      deps.keep({ at, ok: false });
      const trial = { at, before, lived: null as (() => boolean) | null, net: deps.setTimeout(() => end({ at, ok: false }), TRY_S * 1000 + TRY_LATE_MS) };
      running = trial;
      for (const type of TOUCHES) deps.target.addEventListener(type, onTouch, true);
      deps.changed();
      void deps.ask(TRY_S).then((asked) => {
        if (running !== trial) return;
        if (asked === null) end({ at, ok: false });
        else trial.lived = asked.lived;
      });
    },
    /** The wake of the app for a trial came over the stream; one for a trial that is over does nothing. */
    woken(): void {
      if (!running) return;
      const { at, lived } = running;
      const late = deps.now() - at - TRY_S * 1000;
      if (late < -TRY_EARLY_MS || late > TRY_LATE_MS || lived === null || !lived()) {
        end({ at, ok: false });
        return;
      }
      // the mark stays until the screen is seen to be on again
      checking = { at, timer: deps.setTimeout(() => checked(deps.isOn() !== false), TRY_CHECK_MS) };
      end('mark');
    },
    /** The screen came on from outside, as by the power button, or would not go off: it did not work. */
    outside(): void {
      if (running) end({ at: running.at, ok: false });
      else checked(false);
    },
    /** Something else of a flow came, or an alarm: broken off. */
    abort(): void {
      end(undefined);
    },
  };
}

export type Trial = ReturnType<typeof createTrial>;
