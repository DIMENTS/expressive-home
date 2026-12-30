import type { BlockPath } from '../../templates/edit';
import { dropIndex, type Point, type Slot } from '../model/drop';
import { DRAG_THRESHOLD_PX, TOUCH_HOLD_MS } from '../parts/drag';
import { themePixels } from '../theme-pixels';

/** A line of the tree: a face, or a block with whether others can stand in it and how many do. Its place is in the window. */
export interface TreeLine { path: BlockPath; holds: boolean; count: number; rect: Slot }
/** Where a block comes when it is let go: a path as `move` takes it, and the line in the window that shows it. */
export interface Landing { to: BlockPath; top: number }

/** What is being dragged on. */
export interface BlockDragHost {
  /** Every line there is, from top to bottom. */
  lines(): TreeLine[];
  /** Whether a block can come there. */
  can(path: BlockPath, to: BlockPath): boolean;
  /** Shows where it would come; null: nowhere. */
  preview(path: BlockPath | null, landing: Landing | null): void;
  drop(path: BlockPath, to: BlockPath): void;
}

/** So far to the side is a level deeper or less deep. */
export const LEVEL_STEP = themePixels('space-20');
/** Within this distance of the top or bottom of what scrolls it scrolls along, the closer the faster. */
const EDGE = themePixels('target-min');
const SCROLL_DIVISOR = 4;

const isIn = (path: BlockPath, inside: BlockPath): boolean => inside.length <= path.length && inside.every((step, at) => path[at] === step);

/** The places between two lines, the deepest first: in the one above, behind it, and behind each block it is in that ends there. */
function placesBetween(above: TreeLine, below: TreeLine | undefined): BlockPath[] {
  if (below && isIn(below.path, above.path)) return [below.path];
  const places: BlockPath[] = above.holds ? [[...above.path, above.count]] : [];
  const least = below && below.path[0] === above.path[0] ? below.path.length : 2;
  for (let deep = above.path.length; deep >= least; deep -= 1) places.push([...above.path.slice(0, deep - 1), above.path[deep - 1]! + 1]);
  return places;
}

/** Where a block comes: between the two lines the pointer is closest to, at the level it is moved to. */
function landingAt(host: BlockDragHost, path: BlockPath, point: Point, start: Point): Landing | null {
  const lines = host.lines().filter((line) => !isIn(line.path, path));
  // above the first face there is nothing
  const at = Math.max(1, dropIndex(lines.map(({ rect }) => rect), point, 'column'));
  const above = lines[at - 1];
  if (!above) return null;
  const level = path.length + Math.round((point.x - start.x) / LEVEL_STEP);
  const [to] = placesBetween(above, lines[at]).filter((place) => host.can(path, place)).sort((one, other) => Math.abs(one.length - level) - Math.abs(other.length - level));
  return to ? { to, top: above.rect.top + above.rect.height } : null;
}

/** What an element is in that can scroll up and down; null when only the page does. */
function scrollerOf(element: Element): Element | null {
  for (let node: Node | null = element; node; node = node instanceof ShadowRoot ? node.host : (node as Element).assignedSlot ?? node.parentNode) {
    if (node instanceof Element && node.scrollHeight > node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}

const pathOf = (event: Event): { path: BlockPath; grip: boolean; from: HTMLElement } | null => {
  let grip = false;
  for (const node of event.composedPath()) {
    if (!(node instanceof HTMLElement)) continue;
    if (node instanceof HTMLButtonElement) return null;
    if (node.hasAttribute('data-grip')) grip = true;
    const path = node.dataset['path']?.split('.').map(Number);
    if (path) return path.length > 1 ? { path, grip, from: node } : null;
  }
  return null;
};

/**
 * Dragging a block of a tree with the mouse and the finger: up and down for its place, to the side for how deep. As with
 * a tile a mouse drags from anywhere and a finger from the dots, or elsewhere after holding still, so that the list can
 * scroll. Escape and a cancelled pointer end it without a drop. Returns how to stop, which also ends a drag that is going on.
 */
export function attachBlockDrag(root: ShadowRoot, host: BlockDragHost): () => void {
  let press: { path: BlockPath; from: HTMLElement; pointerId: number; start: Point; hold: ReturnType<typeof setTimeout> | null } | null = null;
  let dragging = false;
  let landing: Landing | null = null;
  let point: Point = { x: 0, y: 0 };
  let scroller: Element | null = null;
  let frame = 0;

  const end = (): void => {
    if (press?.hold != null) clearTimeout(press.hold);
    press = null;
    for (const [type, listener] of onWindow) window.removeEventListener(type, listener as EventListener, true);
    if (!dragging) return;
    cancelAnimationFrame(frame);
    dragging = false;
    landing = null;
    host.preview(null, null);
  };
  const update = (): void => {
    if (!press) return;
    landing = landingAt(host, press.path, point, press.start);
    host.preview(press.path, landing);
  };
  const scrollAlong = (): void => {
    if (!dragging) return;
    const rect = scroller?.getBoundingClientRect();
    const [top, bottom] = rect ? [Math.max(0, rect.top), Math.min(window.innerHeight, rect.bottom)] : [0, window.innerHeight];
    const [above, below] = [top + EDGE - point.y, point.y - (bottom - EDGE)];
    const step = below > 0 ? below : above > 0 ? -above : 0;
    if (step !== 0) {
      (scroller ?? window).scrollBy(0, Math.round(step / SCROLL_DIVISOR));
      update();
    }
    frame = requestAnimationFrame(scrollAlong);
  };
  const begin = (): void => {
    if (!press || dragging) return;
    if (press.hold !== null) clearTimeout(press.hold);
    dragging = true;
    scroller = scrollerOf(press.from);
    frame = requestAnimationFrame(scrollAlong);
    update();
  };

  const onDown = (event: Event): void => {
    const { isPrimary, button, pointerType, pointerId, clientX, clientY } = event as PointerEvent;
    if (press || !isPrimary || button > 0) return;
    const found = pathOf(event);
    if (!found) return;
    point = { x: clientX, y: clientY };
    press = { path: found.path, from: found.from, pointerId, start: point, hold: pointerType === 'touch' && !found.grip ? setTimeout(begin, TOUCH_HOLD_MS) : null };
    for (const [type, listener] of onWindow) window.addEventListener(type, listener as EventListener, true);
  };
  const onMove = (event: PointerEvent): void => {
    if (!press || event.pointerId !== press.pointerId) return;
    point = { x: event.clientX, y: event.clientY };
    if (dragging) { update(); return; }
    if (Math.hypot(point.x - press.start.x, point.y - press.start.y) <= DRAG_THRESHOLD_PX) return;
    // a finger that moves before it held still scrolls the list
    if (press.hold !== null) end();
    else begin();
  };
  const onUp = (event: PointerEvent): void => {
    if (!press || event.pointerId !== press.pointerId) return;
    if (!dragging) { end(); return; }
    point = { x: event.clientX, y: event.clientY };
    update();
    const { path } = press;
    const to = landing?.to;
    end();
    // the click that the release gives would choose what lies there
    const swallow = (click: Event): void => { click.preventDefault(); click.stopImmediatePropagation(); };
    window.addEventListener('click', swallow, { capture: true });
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
    if (to) host.drop(path, to);
  };
  const onCancel = (event: PointerEvent): void => { if (event.pointerId === press?.pointerId) end(); };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || !dragging) return;
    event.preventDefault();
    event.stopPropagation();
    end();
  };
  const onWindow: [string, unknown][] = [
    ['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onCancel], ['keydown', onKey], ['contextmenu', (event: Event) => { if (dragging) event.preventDefault(); }],
  ];
  // once a finger drags, the list must not scroll with it; before that it scrolls as always
  const onTouchMove = (event: Event): void => { if (dragging && event.cancelable) event.preventDefault(); };

  root.addEventListener('pointerdown', onDown);
  root.addEventListener('touchmove', onTouchMove, { passive: false });
  return () => {
    end();
    root.removeEventListener('pointerdown', onDown);
    root.removeEventListener('touchmove', onTouchMove);
  };
}
