import { pixels } from '../pixels';

/** How much of the page is left free between the field and the keyboard. */
const FREE_PX = 16;
/** Less than this is a page that was rounded, not a keyboard. */
const ROUNDED_PX = 1;

/** What scrolls around an element, also outside the shadow tree it is in; the page itself when nothing else does. */
function scrollerOf(element: Element): Element | null {
  const above = (node: Element): Element | null => {
    const root = node.getRootNode();
    return node.assignedSlot ?? node.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
  };
  for (let node = above(element); node; node = above(node)) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node;
  }
  return document.scrollingElement;
}

/**
 * Keeps a field in sight while the keyboard of a touch screen lies over the page: what is around it scrolls as far as is
 * needed, and a sheet gets the height of the keyboard as `--_keyboard` on its panel, to end above it. When the keyboard
 * goes, or when this is stopped, everything goes back, unless somebody scrolled meanwhile. A browser that does not say what
 * can be seen of the page is left alone.
 */
export function aboveKeyboard({ field, sheet }: { field(): HTMLElement | null; sheet?: HTMLElement | undefined }): () => void {
  const view = window.visualViewport;
  if (!view) return () => {};
  let moved: { scroller: Element; from: number; to: number } | null = null;

  const back = (): void => {
    if (moved && Math.abs(moved.scroller.scrollTop - moved.to) <= ROUNDED_PX) moved.scroller.scrollTop = moved.from;
    moved = null;
  };
  /** How much of the page is covered from below; a page that was zoomed in shows less of itself without a keyboard. */
  const lift = (): number => {
    const under = view.scale > 1.01 ? 0 : window.innerHeight - view.offsetTop - view.height;
    const covered = under > ROUNDED_PX ? under : 0;
    if (covered > 0) sheet?.style.setProperty('--_keyboard', pixels(covered));
    else sheet?.style.removeProperty('--_keyboard');
    return covered;
  };
  const place = (): void => {
    if (lift() === 0) {
      back();
      return;
    }
    const target = field();
    const scroller = target && scrollerOf(target);
    if (!scroller) return;
    const under = target.getBoundingClientRect().bottom + FREE_PX - view.offsetTop - view.height;
    if (under <= 0) return;
    const now = scroller.scrollTop;
    const from = moved && moved.scroller === scroller && Math.abs(now - moved.to) <= ROUNDED_PX ? moved.from : now;
    scroller.scrollTop = now + under;
    moved = { scroller, from, to: scroller.scrollTop };
  };

  view.addEventListener('resize', place);
  // whoever moves the page about is not pulled back to the field
  view.addEventListener('scroll', lift);
  place();
  return () => {
    view.removeEventListener('resize', place);
    view.removeEventListener('scroll', lift);
    sheet?.style.removeProperty('--_keyboard');
    back();
  };
}
