import type { MhDial } from './dial';
import { MhHoldButton } from './hold-button';
import type { MhPlanPoint } from './plan-point';
import { MhSlider } from './slider';

// What a finger is down on can go away under it: a window closes, or shows something else. Nothing of that press counts then.

/** By their name: few pages have a dial or a floor plan, and the others need not load them. */
const BY_NAME = ['mh-dial', 'mh-plan-point'] as const;
const isNamed = (element: Element): element is MhDial | MhPlanPoint => (BY_NAME as readonly string[]).includes(element.localName) && 'letGo' in element;

/** Lets go of every button, slider, dial and point of a floor plan that is held in something that goes away, however deep in it. */
export function letGoIn(root: ParentNode): void {
  for (const element of root.querySelectorAll('*')) {
    if (element instanceof MhHoldButton || element instanceof MhSlider || isNamed(element)) element.letGo();
    else if (element.shadowRoot) letGoIn(element.shadowRoot);
  }
}

/** The click that ends a press comes at once; after this long another click is another click. */
const SWALLOW_MS = 100;
const LIFTED = ['pointerup', 'pointercancel'] as const;

/** The press that goes on now taps nothing where it is lifted, and opens no menu for as long as it lies there: something else stands there by then. */
function tapNothing(): void {
  // the page it began on: that can be gone by the time this is over
  const page = window;
  const stop = (): void => {
    page.removeEventListener('click', onClick, true);
    page.removeEventListener('contextmenu', swallow, true);
    page.removeEventListener('pointerdown', stop, true);
    for (const type of LIFTED) page.removeEventListener(type, onLifted, true);
  };
  const swallow = (event: Event): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const onClick = (event: MouseEvent): void => {
    // of a key: nothing was lifted
    if (event.detail === 0) return;
    swallow(event);
    stop();
  };
  const onLifted = (): void => { setTimeout(stop, SWALLOW_MS); };
  page.addEventListener('click', onClick, true);
  page.addEventListener('contextmenu', swallow, true);
  page.addEventListener('pointerdown', stop, true);
  for (const type of LIFTED) page.addEventListener(type, onLifted, true);
}

/** Knows whether a finger, or the button of a mouse, is down on something in a window. */
export class PressIn {
  private down = false;
  private readonly onLifted = (): void => { this.down = false; };

  constructor(host: HTMLElement) {
    host.addEventListener('pointerdown', () => {
      this.down = true;
      for (const type of LIFTED) window.addEventListener(type, this.onLifted, { capture: true, once: true });
    }, true);
  }

  /** What it is down on goes away: it does nothing any more, and neither does lifting it over what comes in its place. */
  letGo(): void {
    if (this.down) tapNothing();
    this.down = false;
  }
}
