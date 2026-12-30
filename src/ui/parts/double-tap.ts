/** Two taps this soon after each other are one double tap. How it behaves, not how it looks: a theme has no say in it. */
export const DOUBLE_TAP_MS = 300;
/** The second tap may land this far from the first, in CSS pixels. */
export const DOUBLE_TAP_PX = 24;

interface Place { x: number; y: number }

export interface DoubleTap { tap(at: Place | null): void; press(ms: number): void; drop(): void }

/**
 * Tells a double tap from single ones, for whoever has something to do for both: only then a single tap has to wait whether a
 * second one comes. It hears taps from its owner and listens to nothing itself, so buttons and sliders keep their own.
 * `waiting` says at once that a tap was felt, so it can be shown, and when that is over, just before what came of it.
 */
export function createDoubleTap(on: { single(): void; double(): void; waiting(on: boolean): void }): DoubleTap {
  let first: { at: Place; timer: ReturnType<typeof setTimeout> } | null = null;
  const drop = (): void => {
    if (!first) return;
    clearTimeout(first.timer);
    first = null;
    on.waiting(false);
  };
  const alone = (): void => { drop(); on.single(); };
  return {
    /** `at`: where the finger was; null is a key, which never waits and takes the place of a tap that did. */
    tap(at) {
      if (at === null) { alone(); return; }
      if (first && Math.hypot(at.x - first.at.x, at.y - first.at.y) <= DOUBLE_TAP_PX) { drop(); on.double(); return; }
      if (first) alone();
      first = { at, timer: setTimeout(alone, DOUBLE_TAP_MS) };
      on.waiting(true);
    },
    /** Another press has begun, which can take this long: what comes of that says whether the tap before it was a single one. */
    press(ms) {
      if (!first) return;
      clearTimeout(first.timer);
      first.timer = setTimeout(alone, ms);
    },
    /** Forgets a tap that still waits, without doing anything for it. */
    drop,
  };
}
