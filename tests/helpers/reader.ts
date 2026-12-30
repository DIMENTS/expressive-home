import { deepActiveElement } from '../../src/ui/parts/focus-trap';
import { renderedText } from './deep';

// What somebody has who uses only the keys and a screen reader: the stops of Tab, a press of a button, and what is read out.

const STOP = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]';

/** Every element in the order in which a browser draws them, through shadow roots and what is put in a slot. */
function* drawn(element: Element): Generator<HTMLElement> {
  if (element instanceof HTMLElement) yield element;
  const children = element.shadowRoot ? element.shadowRoot.children : element instanceof HTMLSlotElement && element.assignedElements().length > 0 ? element.assignedElements() : element.children;
  for (const child of children) yield* drawn(child);
}

/** Everything that Tab comes to, in that order. */
export const tabStops = (root: Element): HTMLElement[] =>
  [...drawn(root)].filter((element) => element.matches(STOP) && element.tabIndex >= 0 && element.getAttribute('tabindex') !== '-1' && !element.closest('[hidden]'));

/** What something is called where it has the focus. */
export const nameOf = (element: Element | null | undefined): string => {
  const label = element?.getAttribute('aria-label');
  if (label) return label;
  const root = element?.getRootNode() as ShadowRoot | undefined;
  const written = element?.id ? root?.querySelector(`label[for="${element.id}"]`) : null;
  return (written ? renderedText(written) : element ? renderedText(element) : '').replace(/\s+/g, ' ').trim();
};

/** The shadow roots around an element, from the inside out. */
function* rootsOf(element: Element | null): Generator<ShadowRoot> {
  for (let root = element?.getRootNode(); root instanceof ShadowRoot; root = root.host.getRootNode()) yield root;
}

/** Tab as a browser does it: first the key, and then the focus goes there. A part that holds both where it was and where it goes tells nobody around it. */
export function tabTo(stop: HTMLElement): void {
  const from = deepActiveElement();
  from?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, composed: true, cancelable: true }));
  const around = [...rootsOf(from)];
  const both = [...rootsOf(stop)].find((root) => around.includes(root));
  const inside = (event: Event): void => { event.stopPropagation(); };
  for (const type of ['focusout', 'focusin']) both?.addEventListener(type, inside);
  stop.focus();
  for (const type of ['focusout', 'focusin']) both?.removeEventListener(type, inside);
}

/** Enter as a browser does it: a button that has the focus is clicked, unless something else came of the key. `settled`: once all is drawn. */
export async function enter(settled: () => Promise<void>): Promise<void> {
  const target = deepActiveElement() as HTMLElement;
  const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true, cancelable: true });
  target.dispatchEvent(event);
  if (!event.defaultPrevented && target.localName === 'button') target.click();
  await settled();
}

/** What is read out from now on: every text that comes in a place of the page that a screen reader listens to. */
export function hears(root: Element): { listen: () => void; so: () => string[] } {
  const heard: string[] = [];
  const places = new Map<Element, string>();
  const observer = new MutationObserver(() => { listen(); });
  const listen = (): void => {
    for (const element of drawn(root)) {
      if (!element.matches('[role="status"], [role="alert"], [aria-live]')) continue;
      const text = element.textContent;
      const was = places.get(element);
      places.set(element, text);
      // one that comes with a text in it is not read by most of them
      if (was === undefined) observer.observe(element, { childList: true, characterData: true, subtree: true });
      else if (text !== was && text.trim() !== '') heard.push(text.trim());
    }
  };
  listen();
  return {
    /** Also to what came on the page since. */
    listen,
    /** Everything since the last time. */
    so: () => { listen(); return heard.splice(0); },
  };
}
