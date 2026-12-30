import { BY_HAND } from '../inert';
import { behindWindow, deepActiveElement, onWindows } from './focus-trap';

// For a while after a tap in a frame the browser lets it take the focus by itself, and then it hears every key that was meant
// for something else. So behind a window, and as long as somebody types in a field just after a tap in it, the frame of a
// widget is shut: nobody can tap in it then. When it has the focus all the same it took that by itself, and it is given back.

/** The kinds of input that nobody types in. */
const NO_TEXT: readonly string[] = ['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'];
const isField = (element: HTMLElement | null): element is HTMLElement => (
  element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && !NO_TEXT.includes(element.type)) || element?.isContentEditable === true
);

/** What can move the focus, or shows where it is: moving it within one element is heard of by nobody around that element. */
const SIGNS = ['focusin', 'focusout', 'mousedown', 'click', 'keydown', 'input'] as const;

/** How long a frame can take the focus after somebody was busy in it, in ms: five seconds in Chromium, and a little more. */
export const LATELY_MS = 6000;
/** How long a field that lost the focus still counts, in ms: the browser says a moment later that a frame took it. */
const SETTLE_MS = 100;
/** How long after the page got another size it is looked at again, in ms: a window can go or come with that, and the page draws it a moment later. */
const SIZED_MS = 100;
/** How often a frame that is shut may take the focus: it can have asked for it just before that. After that it does so on purpose. */
const MOST_TIMES = 2;

/** What to do with a widget: look again whether its frame has to be shut, and stop it. */
interface Orders { follow(): void; stop(): void }
/** `used`: when somebody was last busy in its frame; `times`: how often it took the focus since it was shut. */
interface Guarded { host: HTMLElement; frame: HTMLIFrameElement; orders: Orders; used: number; times: number }
const guarded = new Set<Guarded>();
/** The field that somebody types in. */
let field: HTMLElement | null = null;
/** What had the focus last beside the frames. */
let last: HTMLElement | null = null;
/** The widget that somebody is busy in. */
let busy: Guarded | null = null;
/** The widget that took the focus while its frame is shut by hand: that gives it back too, and can be the first to do so. */
let taker: Guarded | null = null;
let settling: ReturnType<typeof setTimeout> | undefined;
let opening: ReturnType<typeof setTimeout> | undefined;
let sized: ReturnType<typeof setTimeout> | undefined;
let stopWindows: (() => void) | null = null;

const shut = (one: Guarded): boolean => behindWindow(one.host) || (field !== null && Date.now() - one.used < LATELY_MS);
const ownerOf = (active: HTMLElement | null): Guarded | undefined => [...guarded].find((one) => one.frame === active);

function tell(): void {
  clearTimeout(opening);
  const now = Date.now();
  const left = [...guarded].map((one) => one.used + LATELY_MS - now).filter((ms) => ms > 0);
  if (field !== null && left.length > 0) opening = setTimeout(tell, Math.min(...left));
  for (const one of [...guarded]) {
    if (!shut(one)) one.times = 0;
    one.orders.follow();
  }
}
function typeIn(now: HTMLElement | null): void {
  if (now === field) return;
  field = now;
  tell();
}
/** Where the focus is once the browser is done with moving it: in the middle of that it cannot be given back. */
function settle(): void {
  const active = deepActiveElement();
  const one = ownerOf(active) ?? taker;
  taker = null;
  if (!one || !shut(one)) { typeIn(isField(active) ? active : null); return; }
  one.used = Date.now();
  one.times += 1;
  if (one.frame !== active) typeIn(isField(active) ? active : null);
  else if (last?.isConnected) last.focus({ preventScroll: true });
  else active.blur();
  if (one.times > MOST_TIMES) one.orders.stop();
}
function onSign(event: Event): void {
  const active = deepActiveElement();
  const one = ownerOf(active);
  const before = busy;
  busy = one && !shut(one) ? one : null;
  if (one && !busy && one.frame.classList.contains(BY_HAND)) taker = one;
  if (before && before !== busy) { before.used = Date.now(); tell(); }
  if (!one && active && active !== document.body) last = active;
  // Tab can go to a frame next, which has to be open for it
  const tab = event instanceof KeyboardEvent && event.type === 'keydown' && event.key === 'Tab';
  if (tab) typeIn(null);
  else if (isField(active)) typeIn(active);
  clearTimeout(settling);
  settling = setTimeout(settle, tab || (one && !busy) ? 0 : SETTLE_MS);
}
function onSize(): void {
  clearTimeout(sized);
  sized = setTimeout(tell, SIZED_MS);
}

/** Whether the frame of this widget has to be shut now. */
export const isShut = (host: HTMLElement): boolean => [...guarded].some((one) => one.host === host && shut(one));

/** Looks after the frame of a widget until what is returned is called. */
export function guardFrame(host: HTMLElement, frame: HTMLIFrameElement, orders: Orders): () => void {
  const one: Guarded = { host, frame, orders, used: -Infinity, times: 0 };
  guarded.add(one);
  if (guarded.size === 1) {
    for (const sign of SIGNS) window.addEventListener(sign, onSign, true);
    window.addEventListener('blur', onSign);
    window.addEventListener('resize', onSize);
    stopWindows = onWindows(tell);
    settle();
  }
  return () => {
    if (busy === one) busy = null;
    if (taker === one) taker = null;
    if (!guarded.delete(one) || guarded.size > 0) return;
    for (const sign of SIGNS) window.removeEventListener(sign, onSign, true);
    window.removeEventListener('blur', onSign);
    window.removeEventListener('resize', onSize);
    stopWindows?.();
    for (const timer of [settling, opening, sized]) clearTimeout(timer);
    [field, last, stopWindows] = [null, null, null];
  };
}
