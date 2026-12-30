import { FIRST_WAIT_MS, iconSetNow, iconsChange, LONGEST_WAIT_MS } from '../active';
import type { IconSet } from '../sets/types';
import { livingFor, PULSES, readLiving, TURNS } from './index';

// Whether icons move while what they stand for is on, for the whole page, and how each of them does.

type Living = Awaited<ReturnType<typeof readLiving>>;

/**
 * How an icon moves: by a drawing of its own, with parts that do, or `whole`: by this class around the ordinary one. The
 * motion is in the sheet, which counts only in the shadow tree it hangs in. The same motion is the same object each time.
 */
export type Motion = { sheet: CSSStyleSheet } & ({ svg: string } | { whole: 'turn' | 'glow' });

let on = false;
let drawings: Living | null = null;
let asked = false;

function fetchDrawings(wait = FIRST_WAIT_MS): void {
  asked = true;
  readLiving().then((came) => { drawings = came; iconsChange(); }, () => {
    setTimeout(() => { fetchDrawings(Math.min(2 * wait, LONGEST_WAIT_MS)); }, wait);
  });
}

/** Lets the icons of what is on move, everywhere at once and as soon as their drawings are in; off is how it always was. */
export function setLiving(next: boolean): void {
  if (next === on) return;
  on = next;
  if (on && !asked) fetchDrawings();
  if (drawings) iconsChange();
}

/** The drawings that move; null while nobody chose them, and until they are in. */
export const livingNow = (): Living | null => (on ? drawings : null);

const made = new Map<string, Motion>();
function kept(key: string, motion: Motion): Motion {
  const known = made.get(key) ?? motion;
  made.set(key, known);
  return known;
}

/** How this icon moves now, in the set of the page or in the one that is asked for; null when it stands still. */
export function motionOf(name: string, set: IconSet | 'material' | null = null): Motion | null {
  const living = livingFor(name, true);
  const all = livingNow();
  // none in a browser that makes no sheets of its own
  const sheet = all?.livingStyles.styleSheet;
  if (living === null || !all || !sheet) return null;
  // the drawings are in the lines of Material: beside another set they would be of another hand
  if ((set ?? iconSetNow() ?? 'material') === 'material') return kept(living, { sheet, svg: all.LIVING[living] });
  const whole = TURNS.has(living) ? 'turn' : PULSES.has(living) ? 'glow' : null;
  return whole && kept(whole, { sheet, whole });
}
