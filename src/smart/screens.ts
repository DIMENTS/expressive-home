import { kindOf } from '../served/pair-link';

/** What a screen is used as: a wall tablet hangs on the wall, whatever it is made of. */
export type ScreenKind = 'phone' | 'tablet' | 'wall' | 'laptop';

export interface ScreenFacts {
  /** Whether it is set up as a wall tablet. */
  wall: boolean;
  /** Whether it is used with a finger. */
  touched: boolean;
  /** The shorter side of the screen itself, not of the window: it stays the same when a device is turned. */
  side: number;
  /** What was chosen for this device; nothing: it is guessed. */
  chosen?: ScreenKind | null;
}

/** The kind of this screen: a wall tablet that is on, else what was chosen, else what it looks like. */
export function screenKind(facts: ScreenFacts): ScreenKind {
  return facts.wall ? 'wall' : facts.chosen ?? kindOf(facts.touched, facts.side);
}

/** Whether something that was chosen for these screens belongs on this kind; without a choice, or while the kind is not known, everything does. */
export const belongsHere = (screens: readonly ScreenKind[] | undefined, kind: ScreenKind | null): boolean => !screens || kind === null || screens.includes(kind);
