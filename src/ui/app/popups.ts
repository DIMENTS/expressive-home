import type { PopupTarget } from '../../dashboard/types';
import type { HomeySnapshot } from '../../homey/types';
import { findPopup, MAX_POPUPS, popupKey, type PopupSource, type PopupView } from '../model/popup-view';
import type { PopupHistory } from './popup-history';

/** What came of asking for a pop-up: it opened, it was open already, it no longer exists, or there are too many. */
export type Opened = 'open' | 'back' | 'gone' | 'full';

export interface Popups {
  /** What is open, the lowest first; only the last one is seen. */
  readonly stack: readonly PopupTarget[];
  /** Whether one is on the screen; one that waits to open is not yet. */
  readonly isOpen: boolean;
  /** While steps are being taken away it opens after that; of more than one, the last. */
  open(target: PopupTarget): Opened;
  /** One pop-up back. */
  back(): Promise<void>;
  /** Off the screen at once, also one that waits to open; done when the steps are gone too, and something else can happen. */
  closeAll(): Promise<void>;
  /** Closes all of them and then does something else: at once when there is no step to wait for, and in turn. */
  after(next: () => void): void;
  /** How many windows and questions lie over the page now: over a pop-up each of them has a step. */
  overlays(count: number): void;
  /** Someone went so many steps back: the windows on top close first, then the pop-ups. */
  wentBack(count: number): void;
  /** The layout changed: what is no longer there closes, with everything on top of it. */
  refresh(): void;
  dispose(): void;
}

/**
 * Which pop-ups are open. Every one of them, and every window over them, is one step in the history; which step belongs
 * to what does not matter, as going back always closes what is on top.
 */
export function createPopups(deps: {
  history: PopupHistory;
  exists(target: PopupTarget): boolean;
  /** Another stack: the screen has to be drawn again. */
  changed(): void;
  /** Someone went back while a window or a question lies over the pop-up: the highest one is to close, as if it was cancelled. */
  closeOverlay(): void;
}): Popups {
  const { history } = deps;
  let stack: readonly PopupTarget[] = [];
  /** The windows over it that have a step. */
  let over = 0;
  /** So many times steps are being taken away now, and when the last of them is done. */
  let removing = 0;
  let removed: Promise<void> = Promise.resolve();
  /** What opens after that. */
  let next: PopupTarget | null = null;

  function remove(steps: number): Promise<void> {
    if (steps === 0) return removed;
    removing += 1;
    removed = history.unwind(steps).then(() => {
      removing -= 1;
      const target = next;
      next = null;
      // while more of them go it waits again
      if (target) open(target);
    });
    return removed;
  }

  /** Closes everything above the lowest `count`; without a pop-up a window over the page has no step either. */
  function keep(count: number): Promise<void> {
    next = null;
    if (count >= stack.length) return removed;
    const steps = stack.length - count + (count === 0 ? over : 0);
    if (count === 0) over = 0;
    stack = stack.slice(0, count);
    deps.changed();
    return remove(steps);
  }

  function open(target: PopupTarget): Opened {
    if (!deps.exists(target)) return 'gone';
    const key = popupKey(target);
    const at = stack.findIndex((one) => popupKey(one) === key);
    if (at >= 0) {
      void keep(at + 1);
      return 'back';
    }
    if (stack.length >= MAX_POPUPS) return 'full';
    if (removing > 0) {
      next = target;
      return 'open';
    }
    stack = [...stack, target];
    history.push();
    deps.changed();
    return 'open';
  }

  return {
    get stack() { return stack; },
    get isOpen() { return stack.length > 0; },
    open,
    back: () => keep(Math.max(0, stack.length - 1)),
    closeAll: () => keep(0),
    after(next) {
      const waits = stack.length > 0 || removing > 0;
      const gone = keep(0);
      if (waits) void gone.then(next);
      else next();
    },
    overlays(count) {
      const wanted = stack.length > 0 ? count : 0;
      const more = wanted - over;
      over = wanted;
      for (let step = 0; step < more; step += 1) history.push();
      if (more < 0) void remove(-more);
    },
    wentBack(count) {
      next = null;
      const windows = Math.min(count, over);
      over -= windows;
      for (let step = 0; step < windows; step += 1) deps.closeOverlay();
      const left = Math.max(0, stack.length - (count - windows));
      if (left === stack.length) return;
      stack = stack.slice(0, left);
      deps.changed();
    },
    refresh() {
      const at = stack.findIndex((target) => !deps.exists(target));
      if (at >= 0) void keep(at);
    },
    dispose() { next = null; },
  };
}

export interface PopupViews {
  /** What a pop-up shows now, the same object every time; null when it is not there. */
  find(target: PopupTarget): PopupView | null;
  /** Another device or room on the hub, or one that went: it is worked out anew. */
  clear(): void;
}

/**
 * What pop-ups show, worked out once: every tile with such a tap asks for it with every drawing. Another layout or
 * language it sees by itself; what is on the hub is read only when something has to be worked out.
 */
export function createPopupViews(now: () => Omit<PopupSource, 'snapshot'>, read: () => HomeySnapshot | null): PopupViews {
  const found = new Map<string, PopupView | null>();
  let of: Omit<PopupSource, 'snapshot'> | null = null;
  return {
    find(target) {
      const { layout, dashboard, t } = now();
      if (of?.layout !== layout || of.dashboard !== dashboard || of.t !== t) found.clear();
      of = { layout, dashboard, t };
      const key = popupKey(target);
      const known = found.get(key);
      if (known !== undefined) return known;
      const snapshot = read();
      if (!snapshot) return null;
      const view = findPopup({ layout, dashboard, snapshot, t }, target);
      found.set(key, view);
      return view;
    },
    clear() { found.clear(); },
  };
}
