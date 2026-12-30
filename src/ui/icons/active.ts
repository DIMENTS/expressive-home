import { picturesHere } from '../pictures-here';
import { ICONS, type IconName } from './icons';
import { loadSet } from './sets/index';
import type { IconSet, SetDrawings } from './sets/types';

// Which drawing stands for an icon now, for the whole page: the one of Material, of the set that was chosen, or a file of the house.

/** An icon as the <svg> it is. The same drawing is the same object each time, so who shows it can tell whether something changed. */
export interface Drawing {
  svg: string;
  /** `svg` is drawn with a pen, in the colour of its stroke, and not a solid shape. */
  line: boolean;
  /** The viewBox. */
  box: string;
  /** The solid one for what is on, where there is one. */
  filled: string | null;
}
/** Of a file that stands for an icon: where it is, to show it in its own colours, or the sheet that cuts it out of the colour of the text around it. */
export type OwnIcon = { address: string } | { mask: CSSStyleSheet };

/** How long until drawings that did not come in are asked for again: twice as long each time, and never longer than an hour. */
export const [FIRST_WAIT_MS, LONGEST_WAIT_MS] = [5_000, 3_600_000];
/** The pen that all sets of lines are drawn with. */
const PEN = ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';

/** Everything on the page that shows an icon. */
const listeners = new Set<() => void>();
const tell = (): void => { for (const run of listeners) run(); };
/** Tells them so, when it is by something that is not kept here. */
export { tell as iconsChange };

/** Hears each time that an icon can look different: another set, or something that came in. Returns how to stop. */
export function onIcons(run: () => void): () => void {
  listeners.add(run);
  return () => { listeners.delete(run); };
}

let chosen: IconSet | null = null;
/** The set of the page, also while it is still coming in; null is Material. */
export const iconSetNow = (): IconSet | null => chosen;
/** Every set that somebody asked for: its drawings, or how it stands with it. */
const sets = new Map<IconSet, SetDrawings | 'loading' | 'broken'>();

function fetchSet(set: IconSet, wait = FIRST_WAIT_MS): void {
  loadSet(set).then((drawings) => { sets.set(set, drawings); tell(); }, () => {
    setTimeout(() => { fetchSet(set, Math.min(2 * wait, LONGEST_WAIT_MS)); }, wait);
    if (sets.get(set) === 'broken') return;
    sets.set(set, 'broken');
    tell();
  });
}

/** The set, once it is in; it is fetched the first time somebody asks for it. */
function drawingsOf(set: IconSet): SetDrawings | null {
  if (!sets.has(set)) {
    sets.set(set, 'loading');
    fetchSet(set);
  }
  const drawings = sets.get(set)!;
  return typeof drawings === 'string' ? null : drawings;
}

/** Null: nobody asked for it. A set that is broken is asked for again by itself; until it is in, its icons are those of Material. */
export function iconSetState(set: IconSet): 'loading' | 'ready' | 'broken' | null {
  const state = sets.get(set) ?? null;
  return state === null || typeof state === 'string' ? state : 'ready';
}

/** The set for every icon on the page; null is Material. It shows when all of it is in, everywhere at once. */
export function useIconSet(set: IconSet | null): void {
  if (set === chosen) return;
  chosen = set;
  if (set) drawingsOf(set);
  tell();
}

const material = new Map<IconName, Drawing>();
const drawn = new Map<IconSet, Map<IconName, Drawing>>();
/** What was made before under this name, or what `make` gives now. */
function kept<Name, Made>(all: Map<Name, Made>, name: Name, make: () => Made): Made {
  const made = all.get(name) ?? make();
  all.set(name, made);
  return made;
}

/** The drawing of an icon: of the set of the page, or of the one that is asked for. What that does not have, or not yet, is of Material. */
export function drawingOf(name: string, set: IconSet | 'material' | null = null): Drawing {
  const icon = Object.hasOwn(ICONS, name) ? name as IconName : 'info';
  const from = set ?? chosen ?? 'material';
  const all = from === 'material' ? null : drawingsOf(from);
  const both = all?.icons[icon];
  if (from === 'material' || !all || !both) {
    return kept(material, icon, () => {
      const { outline, fill } = ICONS[icon];
      return { svg: outline, line: false, box: /viewBox="([^"]*)"/.exec(outline)![1]!, filled: fill };
    });
  }
  return kept(kept(drawn, from, () => new Map<IconName, Drawing>()), icon, () => {
    const whole = (shapes: string, pen = ''): string => `<svg viewBox="${all.box}"${pen}>${shapes}</svg>`;
    const [shape, fill] = both;
    return { svg: whole(shape, all.line ? PEN : ''), line: all.line, box: all.box, filled: fill === undefined ? null : whole(fill) };
  });
}

/** Only what is on the page already: nothing is left of a mask without its picture, and a picture that is not there is a broken one. */
const pictureHere = picturesHere(tell, (run, ms) => { setTimeout(run, ms); });
const coloured = new Map<string, OwnIcon>();
const masks = new Map<string, OwnIcon | null>();

/** A sheet that cuts `.mask` along the picture at an address; null in a browser that makes no sheets of its own. */
function maskOf(address: string): OwnIcon | null {
  try {
    const mask = new CSSStyleSheet();
    const picture = `url("${address.replace(/["\\\n]/g, encodeURIComponent)}")`;
    mask.replaceSync(`.mask { -webkit-mask-image: ${picture}; mask-image: ${picture}; }`);
    return { mask };
  } catch {
    return null;
  }
}

/** The file at an address as an icon, in its own colours or in the one of the text; null while it is not there, and when that cannot be done here. */
export function ownIcon(address: string, colours: boolean): OwnIcon | null {
  if (!pictureHere(address)) return null;
  return colours ? kept(coloured, address, () => ({ address })) : kept(masks, address, () => maskOf(address));
}
