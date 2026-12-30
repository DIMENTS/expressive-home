import { scrolledJustNow, watchScroll } from './hold-dim';
import { menuShown } from './menu';

/** A finger that comes down this close to the left or right edge is for the phone itself: going back. */
export const SWIPE_EDGE_PX = 24;
/** Within this long it has to turn out to swipe; before a hold begins to dim (HOLD_DIM_MS). */
export const SWIPE_BEGIN_MS = 200;
/** And this far across. */
export const SWIPE_BEGIN_PX = 16;
/** Going across at least this many times as far as up or down; less is scrolling. */
export const SWIPE_SLOPE = 2;
/** Lifted past this part of the width, the page changes. */
export const SWIPE_PART = 0.35;
/** Or this fast, in pixels per millisecond, over at least a short way. */
export const SWIPE_SPEED = 0.5;
export const SWIPE_FLICK_PX = 60;
/** Where there is nothing to go to, the page gives way with this part of the movement, and no further than the most. */
export const SWIPE_STRETCH = 0.2;
export const SWIPE_STRETCH_MAX_PX = 48;
/**
 * On a part that a finger goes across itself: a slider, a chart, a row that moves sideways. A swipe never begins on it or on
 * anything in it, also when it does nothing with the finger yet, so that nobody who tries it ends up on another page. A part
 * writes it as a plain attribute around all that the finger can come down on; what lies over the part needs it too, for there
 * the finger is on what lies on top. A part that needs the finger only at times, such as a plan that is zoomed in, has it only
 * then: it is read when the finger comes down.
 */
export const OWN_SWIPE = 'data-own-swipe';
/** On a part of the page beside the content on which a finger swipes too: where the page is empty, or a message on it. */
export const SWIPES_TOO = 'data-swipes-too';

/** The speed is that of the last moment. */
const SPEED_MS = 100;
/** The click that ends a swipe comes at once; after this long another click is another click. */
const SWALLOW_MS = 100;
/** A page is zoomed in above this; a browser rounds. */
const ZOOMED = 1.01;
/** What is typed or chosen in, and a page of its own: they use a finger as they like. */
const OWN_FINGER: ReadonlySet<string> = new Set(['input', 'textarea', 'select', 'iframe']);

/** Where a swipe goes: a finger that goes to the left brings the next one. */
export type SwipeSide = 'previous' | 'next';

/** What a finger does that went this far across and down in this long. */
export function swipeVerdict(dx: number, dy: number, ms: number): 'wait' | 'swipe' | 'no' {
  const [across, down] = [Math.abs(dx), Math.abs(dy)];
  if (ms > SWIPE_BEGIN_MS) return 'no';
  if (across >= SWIPE_BEGIN_PX) return across >= down * SWIPE_SLOPE ? 'swipe' : 'no';
  return down >= SWIPE_BEGIN_PX ? 'no' : 'wait';
}

/** Whether the page changes when the finger is lifted here, going this fast. */
export function swipeLands(dx: number, speed: number, width: number): boolean {
  const across = Math.abs(dx);
  return across >= width * SWIPE_PART || (across >= SWIPE_FLICK_PX && speed * Math.sign(dx) >= SWIPE_SPEED);
}

/** How far the page gives way where there is nothing to go to. */
export function swipeStretch(dx: number): number {
  return Math.sign(dx) * Math.min(Math.abs(dx) * SWIPE_STRETCH, SWIPE_STRETCH_MAX_PX);
}

/** Whether something wider lies in it, which the finger can move sideways. */
function scrollsAcross(part: Element): boolean {
  return part.scrollWidth > part.clientWidth && /^(?:auto|scroll)$/.test(getComputedStyle(part).overflowX);
}

/** Whether a touch, by the way of its event, begins on something within the content that needs the finger itself. */
export function startsOwnSwipe(path: readonly EventTarget[], main: Element): boolean {
  const end = path.indexOf(main);
  return path.slice(0, end === -1 ? path.length : end).some((part) => part instanceof Element
    && (part.hasAttribute(OWN_SWIPE) || OWN_FINGER.has(part.localName) || (part.getAttribute('contenteditable') ?? 'false') !== 'false' || scrollsAcross(part)));
}

export interface SwipeHandlers {
  /** Asked at the touch, and again when it turns out to swipe. */
  enabled(): boolean;
  /** Whether the content is on its way out: a finger that comes down now is not for what stands there once it is lifted. */
  leaves?(): boolean;
  /** Such a finger turns out to swipe: what comes is there at once, and the next movement goes on from that. */
  arrive?(): void;
  /** Whether there is something to go to on that side. */
  has(side: SwipeSide): boolean;
  /** Once, at the start; a finger that turns round shows the other side in `move`. */
  begin(side: SwipeSide): void;
  /** `offset` is how far the page goes along; `ready`: lifted here, it changes. */
  move(offset: number, side: SwipeSide, ready: boolean): void;
  /** Once for every `begin`; null: it comes back. */
  end(side: SwipeSide | null): void;
}

const isFinger = (event: PointerEvent): boolean => event.pointerType === 'touch' || event.pointerType === 'pen';
const isZoomed = (): boolean => (window.visualViewport?.scale ?? 1) > ZOOMED;

/**
 * Swiping the content sideways with one finger. Everything that a finger does already goes first: a swipe only begins when
 * the finger goes across soon and clearly, and one that turns up or down is given back, so that the page scrolls. The browser
 * is told finger by finger to leave a movement alone, and only while it goes across. `page` is what the content stands in,
 * with the parts beside it on which a finger swipes too (SWIPES_TOO). Returns how to stop, which also ends what is going on.
 */
export function observeSwipe(main: HTMLElement, handlers: SwipeHandlers, page: HTMLElement = main): () => void {
  /** A finger that swipes, or still can. */
  let press: { id: number; x: number; y: number; at: number } | null = null;
  let swiping = false;
  /** It turned out to swipe while the content was still on its way out. */
  let early = false;
  let side: SwipeSide = 'next';
  /** It goes across, though perhaps not far enough yet. */
  let leans = false;
  /** Where it was: from the last place before the last moment on, so that the first and the last tell how fast it goes. */
  let trail: { at: number; x: number }[] = [];
  /** A finger that swiped, or came down while the content went, until it is lifted: however it ended, it is no tap, and lying still it opens no menu. */
  let swept: number | null = null;
  let liftedAt = Number.NEGATIVE_INFINITY;

  const may = (): boolean => !isZoomed() && handlers.enabled();

  function finish(to: SwipeSide | null): void {
    if (!press) return;
    const { id } = press;
    press = null;
    if (!swiping) return;
    swiping = false;
    try {
      main.releasePointerCapture?.(id);
    } catch {
      // it was lifted, or taken away
    }
    handlers.end(to);
  }

  const giveUp = (): void => finish(null);

  /** Notes where the finger is, and how far across it went. */
  function follow(event: PointerEvent, from: number): number {
    const { clientX: x, timeStamp: at } = event;
    trail.push({ at, x });
    while (trail.length > 2 && at - trail[1]!.at >= SPEED_MS) trail.shift();
    const dx = x - from;
    if (dx !== 0) side = dx < 0 ? 'next' : 'previous';
    return dx;
  }

  function speed(): number {
    const [first, last] = [trail[0]!, trail.at(-1)!];
    return last.at > first.at ? (last.x - first.x) / (last.at - first.at) : 0;
  }

  function start(id: number): void {
    swiping = true;
    swept = id;
    try {
      main.setPointerCapture?.(id);
    } catch {
      // the finger was lifted just now; its pointerup ends it
    }
    handlers.begin(side);
  }

  function onDown(event: PointerEvent): void {
    // a second finger; or the first one again, when nobody told that it was lifted
    giveUp();
    if (!event.isPrimary) return;
    swept = handlers.leaves?.() === true ? event.pointerId : null;
    if (!isFinger(event) || event.button > 0) return;
    const path = event.composedPath();
    const on = path.find((part): part is Element => part === main || (part instanceof Element && part.hasAttribute(SWIPES_TOO)));
    if (!on || Math.min(event.clientX, window.innerWidth - event.clientX) < SWIPE_EDGE_PX) return;
    if (menuShown() || scrolledJustNow() || !may() || startsOwnSwipe(path, on)) return;
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp };
    leans = false;
    early = false;
    trail = [{ at: event.timeStamp, x: event.clientX }];
  }

  function onMove(event: PointerEvent): void {
    if (press?.id !== event.pointerId) return;
    const dx = follow(event, press.x);
    const dy = event.clientY - press.y;
    if (!swiping) {
      leans = dx !== 0 && Math.abs(dx) >= Math.abs(dy) * SWIPE_SLOPE;
      const verdict = early ? 'swipe' : swipeVerdict(dx, dy, event.timeStamp - press.at);
      if (verdict === 'wait') return;
      if (verdict === 'no' || !may()) {
        giveUp();
        return;
      }
      if (handlers.leaves?.()) {
        if (!early) handlers.arrive?.();
        early = true;
        return;
      }
      start(event.pointerId);
    } else if (Math.abs(dy) > Math.abs(dx)) {
      giveUp();
      return;
    }
    const goes = handlers.has(side);
    handlers.move(goes ? dx : swipeStretch(dx), side, goes && swipeLands(dx, 0, window.innerWidth));
  }

  function onUp(event: PointerEvent): void {
    // a busy phone tells of no movement between what came and the lifting
    if (press?.id === event.pointerId && early && !swiping && !handlers.leaves?.() && may()) start(press.id);
    if (event.pointerId === swept) {
      swept = null;
      liftedAt = event.timeStamp;
    }
    if (press?.id !== event.pointerId) return;
    const dx = follow(event, press.x);
    finish(swipeLands(dx, speed(), window.innerWidth) && handlers.has(side) ? side : null);
  }

  function onCancel(event: PointerEvent): void {
    if (event.pointerId === swept) swept = null;
    if (press?.id === event.pointerId) giveUp();
  }

  /** The finger was taken away: nobody tells when it is lifted. A part inside loses it when the content takes it. */
  function onLost(event: PointerEvent): void {
    if (event.target === main && press?.id === event.pointerId) giveUp();
  }

  function onTouchMove(event: Event): void {
    if (press && event.cancelable && (swiping || early || (leans && event.timeStamp - press.at <= SWIPE_BEGIN_MS))) event.preventDefault();
  }

  function onClick(event: Event): void {
    const age = event.timeStamp - liftedAt;
    if (age < 0 || age >= SWALLOW_MS) return;
    liftedAt = Number.NEGATIVE_INFINITY;
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function onMenu(event: Event): void {
    if (swept === null) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  // on the window and on the way down: before a menu closes by the same touch, and before a slider keeps it to itself
  const stopScroll = watchScroll();
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onCancel, true);
  window.addEventListener('blur', giveUp);
  document.addEventListener('visibilitychange', giveUp);
  main.addEventListener('lostpointercapture', onLost);
  for (const part of new Set([main, page])) part.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
  main.addEventListener('click', onClick, true);
  main.addEventListener('contextmenu', onMenu, true);
  return () => {
    giveUp();
    stopScroll();
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onCancel, true);
    window.removeEventListener('blur', giveUp);
    document.removeEventListener('visibilitychange', giveUp);
    main.removeEventListener('lostpointercapture', onLost);
    for (const part of new Set([main, page])) part.removeEventListener('touchmove', onTouchMove, true);
    main.removeEventListener('click', onClick, true);
    main.removeEventListener('contextmenu', onMenu, true);
  };
}
