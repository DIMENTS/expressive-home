import { scrolledJustNow, watchScroll } from './hold-dim';

/** A press this long opens the device window. */
export const LONG_PRESS_MS = 500;
/** Moving the finger further than this cancels the long press. */
export const LONG_PRESS_MOVE_PX = 10;
/** The menu of the browser that comes this soon after a key for it, or after the finger that held something is lifted, belongs to that. */
export const MENU_KEY_MS = 1_000;

/** How a long press came about: held down, or the browser's menu (a right click, or a long touch on some phones). */
export type LongPressHow = 'press' | 'menu';

export interface LongPressOptions {
  /** How long a press takes; LONG_PRESS_MS by default. */
  ms?: () => number;
  /** A menu while a press is still down is left to that press, which ends by itself; asked with whether that press is of a mouse. */
  pressOverMenu?: (mouse: boolean) => boolean;
  /** Whether something else answered the menu, such as a button on what is pressed; then it is no long press. */
  answersMenu?: (menu: Event) => boolean;
  /** Where `ms` is longer than LONG_PRESS_MS: a press that was let go between the two is nothing at all, not a tap. */
  tooShortIsNothing?: () => boolean;
}

/** Waits for what the browser still gives of a press or a key that did its work already. */
let waits: AbortController | null = null;

/** Begins to wait, instead of for what was waited for before: until the next press, or what is returned says so. */
function waitFor(): { listening: AddEventListenerOptions; end: () => void; endIn: (ms: number) => void } {
  waits?.abort();
  const over = new AbortController();
  waits = over;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listening = { capture: true, signal: over.signal };
  const end = (): void => over.abort();
  over.signal.addEventListener('abort', () => clearTimeout(timer));
  window.addEventListener('pointerdown', end, listening);
  return { listening, end, endIn: (ms) => { clearTimeout(timer); timer = setTimeout(end, ms); } };
}

const toNothing = (event: Event): void => {
  event.preventDefault();
  event.stopImmediatePropagation();
};

/**
 * For whoever answers a key for a menu with one of its own: the browser gives its menu as well, on what has the focus by
 * then. That one does nothing, wherever it comes; the next is somebody's own again, as is one after a press.
 */
export function swallowKeyMenu(): void {
  const { listening, end, endIn } = waitFor();
  window.addEventListener('contextmenu', (event) => { toNothing(event); end(); }, listening);
  endIn(MENU_KEY_MS);
}

/**
 * A press did what it was for: what the browser still gives of it does nothing, wherever it comes, as something else can lie
 * there by now. The menu of a finger comes while it lies there on one device, and once it is lifted on another; a mouse has
 * another press for its menu. The click on what was pressed itself is left to that. A key after it is somebody's own again.
 */
function swallowRest(target: HTMLElement, press: PointerEvent, lifted: boolean): void {
  const { listening, end, endIn } = waitFor();
  const onLifted = (): void => {
    if (press.pointerType === 'touch' || press.pointerType === 'pen') endIn(MENU_KEY_MS);
    else end();
  };
  window.addEventListener('contextmenu', toNothing, listening);
  // of a key or a screen reader: nothing was lifted
  window.addEventListener('click', (event) => { if (event.detail > 0 && !event.composedPath().includes(target)) toNothing(event); }, listening);
  window.addEventListener('keydown', end, listening);
  if (lifted) onLifted();
  else for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, (event) => { if (event.pointerId === press.pointerId) onLifted(); }, listening);
}

/**
 * Calls `onLongPress` after a press of LONG_PRESS_MS without moving more than LONG_PRESS_MOVE_PX, and
 * on a right click (without the browser's own menu). The click that ends a long press is swallowed,
 * so the tile does not also toggle. A second finger stops a press, and one that stops the scrolling begins none. While
 * `enabled` says no, a press is an ordinary press and a right click does nothing. Returns a function that removes every
 * listener.
 */
export function observeLongPress(target: HTMLElement, onLongPress: (how: LongPressHow) => void, enabled: () => boolean = () => true, options: LongPressOptions = {}): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let start: { x: number; y: number; id: number; mouse: boolean; since: number } | null = null;
  let swallowClick = false;
  /** This finger stopped the scrolling: however long it lies there, it opens nothing. */
  let stopped = false;
  const cancel = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    start = null;
  };
  const onEnd = (): void => {
    cancel();
    stopped = false;
  };
  const onUp = (event: PointerEvent): void => {
    const tooShort = start !== null && options.tooShortIsNothing?.() === true && Date.now() - start.since >= LONG_PRESS_MS;
    if (tooShort) swallowClick = true;
    if (tooShort || stopped) swallowRest(target, event, true);
    onEnd();
  };
  const onDown = (event: PointerEvent): void => {
    if (event.button !== undefined && event.button > 0) return;
    // a second finger: no press at all
    const second = start !== null && event.pointerId !== start.id;
    cancel();
    if (second) return;
    swallowClick = false;
    stopped = event.pointerType !== 'mouse' && scrolledJustNow();
    if (stopped || !enabled()) return;
    start = { x: event.clientX, y: event.clientY, id: event.pointerId, mouse: event.pointerType === 'mouse', since: Date.now() };
    timer = setTimeout(() => {
      timer = null;
      start = null;
      swallowClick = true;
      swallowRest(target, event, false);
      onLongPress('press');
    }, options.ms?.() ?? LONG_PRESS_MS);
  };
  const onMove = (event: PointerEvent): void => {
    if (!start) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > LONG_PRESS_MOVE_PX) cancel();
  };
  const onClick = (event: Event): void => {
    if (!swallowClick) return;
    swallowClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const onMenu = (event: Event): void => {
    event.preventDefault();
    if (stopped || (start !== null && options.pressOverMenu?.(start.mouse))) return;
    cancel();
    if (enabled() && !options.answersMenu?.(event)) onLongPress('menu');
  };
  const stopScroll = watchScroll();
  target.addEventListener('pointerdown', onDown);
  target.addEventListener('pointermove', onMove);
  target.addEventListener('pointerup', onUp);
  for (const type of ['pointercancel', 'pointerleave'] as const) target.addEventListener(type, onEnd);
  target.addEventListener('click', onClick, { capture: true });
  target.addEventListener('contextmenu', onMenu);
  return () => {
    cancel();
    stopScroll();
    target.removeEventListener('pointerdown', onDown);
    target.removeEventListener('pointermove', onMove);
    target.removeEventListener('pointerup', onUp);
    for (const type of ['pointercancel', 'pointerleave'] as const) target.removeEventListener(type, onEnd);
    target.removeEventListener('click', onClick, { capture: true });
    target.removeEventListener('contextmenu', onMenu);
  };
}
