import { vi } from 'vitest';
import { HOLD_GO_MS, type MhHoldButton } from '../../src/ui/parts/hold-button';
import { inside, record } from './mount';

/** The clock of every time is later than that of the one before: when something scrolled last is known to all. */
let clock = 3_000_000;

/**
 * How often a guarded button does what it says when this scrolls, a finger comes down on the button so many milliseconds
 * later, and it stays there for long enough. The browser tells of an element that scrolls to nobody outside its own tree.
 */
export function heldAfterScroll(scroller: Element, button: MhHoldButton, after: number): number {
  vi.useFakeTimers({ now: (clock += 60_000), toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  try {
    const went = record(button, 'go');
    const finger = (type: string) => inside(button, 'button').dispatchEvent(new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, pointerType: 'touch', bubbles: true, composed: true, cancelable: true }));
    scroller.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(after);
    finger('pointerdown');
    vi.advanceTimersByTime(HOLD_GO_MS);
    finger('pointerup');
    return went.length;
  } finally {
    vi.useRealTimers();
  }
}
