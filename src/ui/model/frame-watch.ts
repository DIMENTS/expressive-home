import type { Measured } from '../../storage/calm-store';

// Whether this device keeps up with what a theme has it draw, by the time between two pictures.

/** For how long it looks. */
const MEASURE_MS = 60_000;
/** What has just come on the screen may take its time for a moment. */
const SETTLE_MS = 2000;
/** A picture that takes longer is seen to be late. */
const LATE_MS = 20;
/** On a screen that shows fewer in a second: so many times what one takes there. */
const LATE = 1.5;
/** No screen takes longer than this for a picture; what always does is a device that cannot keep up. */
const SLOWEST_MS = 35;
const USUAL_MS = 1000 / 60;
/** What takes longer is a device that slept: the time in between was no measuring. */
const SLEPT_MS = 1000;

export interface FrameWatchDeps {
  now(): number;
  /** Runs it with the next picture, and gives by what name that can be called off. */
  frame(run: (now: number) => void): number;
  cancel(id: number): void;
  /** Whether what is drawn now is the dashboard, in view and with nothing over it. */
  counts(): boolean;
  /** For how long it looks. */
  ms?: number;
}

export interface FrameWatch {
  /**
   * Begins, or goes on: to be told again whenever something may have changed in what counts. While nothing does, no picture
   * is asked for. Tells once what it found.
   */
  start(done: (found: Measured) => void): void;
  /** Ends it, and forgets what it saw. */
  stop(): void;
}

/** Heavy: more than one in ten was late. */
function found(gaps: readonly number[]): Measured {
  // the middle one of the faster half: what a picture takes when nothing holds it up
  const usual = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 4)]!;
  const late = Math.max(LATE_MS, LATE * (usual > SLOWEST_MS ? USUAL_MS : usual));
  return gaps.filter((gap) => gap > late).length * 10 > gaps.length ? 'heavy' : 'light';
}

export function createFrameWatch({ now, frame, cancel, counts, ms = MEASURE_MS }: FrameWatchDeps): FrameWatch {
  let tell: ((found: Measured) => void) | null = null;
  let asked: number | null = null;
  /** From when on a picture counts, and when the last one was that did. */
  let from = 0;
  let last: number | null = null;
  let gaps: number[] = [];
  let seen = 0;

  const hold = (): void => {
    if (asked !== null) cancel(asked);
    [asked, last] = [null, null];
  };
  const stop = (): void => {
    hold();
    [tell, gaps, seen] = [null, [], 0];
  };
  const look = (at: number): void => {
    asked = null;
    if (!counts()) { hold(); return; }
    if (last !== null) {
      gaps.push(at - last);
      seen += Math.min(at - last, SLEPT_MS);
    }
    if (at >= from) last = at;
    if (seen < ms) { asked = frame(look); return; }
    const [done, all] = [tell!, gaps];
    stop();
    done(found(all));
  };
  return {
    start(done) {
      tell = done;
      if (!counts()) { hold(); return; }
      if (asked !== null) return;
      from = now() + SETTLE_MS;
      asked = frame(look);
    },
    stop,
  };
}
