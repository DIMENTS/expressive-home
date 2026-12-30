import { deepActiveElement, focusables } from './parts/focus-trap';

/** The class of an element that is inert by hand; the styles around it give it `pointer-events: none`. */
export const BY_HAND = 'inert-by-hand';
/** What is written on such an element beside that class. */
const MARKS = { tabindex: '-1', 'aria-hidden': 'true' };
/** The focus that comes this long after Tab was pressed came by it. */
const TAB_MS = 500;

/** How to put back what stood on an element that is inert by hand. */
const held = new WeakMap<HTMLElement, () => void>();
/** What lost the focus last, and which way somebody is going with Tab. */
let left: HTMLElement | null = null;
let going: { way: 'on' | 'back'; at: number } | null = null;
let following = false;

const hasFocus = (element: HTMLElement): boolean => (element.getRootNode() as Document | ShadowRoot).activeElement === element;

/** The focus out of an element it should not be in: back to where it came from, and for somebody who tabs further on. */
function sendAway(element: HTMLElement, from: HTMLElement | null): void {
  const way = going && performance.now() - going.at < TAB_MS ? going.way : null;
  going = null;
  if (way === null && from !== null && from !== element && from.isConnected) {
    from.focus();
    if (!hasFocus(element)) return;
  }
  // where it stands among what Tab reaches
  element.setAttribute('tabindex', '0');
  const all = focusables(element.ownerDocument.body);
  element.setAttribute('tabindex', MARKS.tabindex);
  const at = all.indexOf(element);
  for (const other of way === 'back' ? all.slice(0, at).reverse() : all.slice(at + 1)) {
    other.focus();
    if (!hasFocus(element)) return;
  }
  element.blur();
}

/** What the page has to know of the focus for it; once, and only where a browser does not know `inert`. */
function follow({ ownerDocument: page }: HTMLElement): void {
  if (following) return;
  following = true;
  const view = page.defaultView!;
  page.addEventListener('focusout', (event) => { left = event.composedPath()[0] as HTMLElement; }, true);
  view.addEventListener('keydown', (event) => { going = event.key === 'Tab' ? { way: event.shiftKey ? 'back' : 'on', at: performance.now() } : null; }, true);
  view.addEventListener('pointerdown', () => { going = null; }, true);
  // the page in a frame that gets the focus takes it from this window, and the element of the frame hears nothing of it
  view.addEventListener('blur', () => view.setTimeout(() => {
    const element = deepActiveElement(page);
    if (element && held.has(element)) sendAway(element, left);
  }));
}

/**
 * Whether nothing of an element can be used, by touch, by key or by a screen reader. A browser that does not know `inert`
 * gets it by hand: Tab passes it by, a screen reader does not find it, and the focus goes away when it comes all the same.
 */
export function setInert(element: HTMLElement, inert: boolean): void {
  if ('inert' in HTMLElement.prototype) {
    element.inert = inert;
    return;
  }
  if (inert === held.has(element)) return;
  if (!inert) {
    held.get(element)!();
    held.delete(element);
    return;
  }
  follow(element);
  const before = Object.keys(MARKS).map((name) => [name, element.getAttribute(name)] as const);
  const classed = element.hasAttribute('class');
  for (const [name, value] of Object.entries(MARKS)) element.setAttribute(name, value);
  element.classList.add(BY_HAND);
  const onFocus = (event: FocusEvent): void => sendAway(element, (event.relatedTarget as HTMLElement | null) ?? left);
  element.addEventListener('focus', onFocus);
  held.set(element, () => {
    element.removeEventListener('focus', onFocus);
    for (const [name, value] of before) if (value === null) element.removeAttribute(name); else element.setAttribute(name, value);
    element.classList.remove(BY_HAND);
    if (!classed && element.className === '') element.removeAttribute('class');
  });
  if (hasFocus(element)) element.blur();
}
