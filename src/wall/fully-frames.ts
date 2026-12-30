import type { WidgetFrom } from '../widgets/widget-library';

// Whether the kiosk app Fully Kiosk also gives its JavaScript interface to a frame inside the page. A frame that has it
// can run code in the dashboard itself, past every limit of an own widget.

/** What a try on a real tablet with Fully showed: `unknown` until there was one. */
export type FullyInFrames = 'unknown' | 'yes' | 'no';

/**
 * The outcome of that try, set by hand. What counts is what the measuring page says of a frame like that of a widget of an
 * app: the frame of an own widget clears the interface away itself, but a frame made inside it would have it again.
 */
export const FULLY_IN_FRAMES: FullyInFrames = 'unknown';

/**
 * Whether an own widget does not start on this screen: one from somebody else, where Fully is, unless frames are known to
 * be without its interface. A widget that was there before it was kept where each is from has no mark, and goes on.
 */
export const heldHere = (fully: boolean, from: WidgetFrom | null, frames: FullyInFrames = FULLY_IN_FRAMES): boolean =>
  fully && from === 'other' && frames !== 'no';

/**
 * Whether widgets draw no tiles on this screen. Those of this house do not either: such a widget runs by itself on every
 * tile of a kind, where nobody put it by hand.
 */
export const facesHeldHere = (fully: boolean, frames: FullyInFrames = FULLY_IN_FRAMES): boolean => fully && frames !== 'no';
