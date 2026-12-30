import { isPart, PARTS_VERSION, STATE_NAMES } from '../../theme/css/parts';

/** A piece of the dashboard as own CSS knows it: its name, and what it is besides now. */
export interface NamedPiece { element: Element; name: string; states: string[] }
/** A part of the screen, in pixels from its corner. */
export interface Area { left: number; top: number; right: number; bottom: number }

/** What the dashboard draws over a widget on the whole screen, and the workbench with the trial in it: own CSS reaches none of it. */
const OUT_OF_REACH = new Set(['mh-corner-button', 'mh-full-alarm', 'mh-workbench']);

function named(element: Element, version: number): NamedPiece | null {
  const words = (element.getAttribute('part') ?? '').split(/\s+/);
  // a camera is a tile as well: the last name says the most
  const name = words.filter((word) => isPart(word, version)).at(-1);
  return name === undefined ? null : { element, name, states: words.filter((word) => word !== name && (isPart(word, version) || STATE_NAMES.includes(word))) };
}

/** The innermost piece on the path of an event that own CSS of this version has a name for; null for none. */
export function partAt(path: readonly EventTarget[], version = PARTS_VERSION): NamedPiece | null {
  const elements = path.filter((one): one is Element => one instanceof Element);
  if (elements.some(({ localName }) => OUT_OF_REACH.has(localName))) return null;
  for (const element of elements) {
    const piece = named(element, version);
    if (piece) return piece;
  }
  return null;
}

/** What an element stands in, through slots and shadows. */
const around = (node: Node): Node | null => (node instanceof Element && node.assignedSlot) || (node instanceof ShadowRoot ? node.host : node.parentNode);

/** What lies at a place of the screen beside a window, from the innermost out as the path of an event has it; empty for nothing. The window can lie over it. */
export function pathBeside(window: Element, x: number, y: number): Node[] {
  // what lies over it is seen in every shadow, as something from outside
  const topIn = (root: Document | ShadowRoot): Element | undefined => root.elementsFromPoint(x, y).find((element) => element !== window && element.getRootNode() === root);
  let inner = topIn(window.getRootNode() as Document | ShadowRoot);
  for (let next = inner; next; next = next.shadowRoot ? topIn(next.shadowRoot) : undefined) inner = next;
  const path: Node[] = [];
  for (let node: Node | null = inner ?? null; node; node = around(node)) path.push(node);
  return path;
}

/** An element and all that is drawn in it, in the order of the page, through slots and shadows. */
function* drawnIn(element: Element, but?: Element): Generator<Element> {
  if (element === but || OUT_OF_REACH.has(element.localName) || (element instanceof HTMLElement && element.hidden)) return;
  yield element;
  const slotted = element instanceof HTMLSlotElement ? element.assignedElements() : [];
  for (const child of slotted.length > 0 ? slotted : (element.shadowRoot ?? element).children) yield* drawnIn(child, but);
}

const isSeen = (element: Element, { left, top, right, bottom }: DOMRect): boolean => right > left && bottom > top && !['hidden', 'collapse'].includes(getComputedStyle(element).visibility);

/** The innermost piece with a name at a place beside a window. What own CSS draws takes no taps: it is looked for in the piece that does. */
export function pieceAt(window: Element, x: number, y: number, version = PARTS_VERSION): NamedPiece | null {
  const touched = partAt(pathBeside(window, x, y), version);
  if (!touched) return null;
  return [...drawnIn(touched.element)].reduce<NamedPiece>((found, element) => {
    const piece = named(element, version);
    if (!piece) return found;
    const rect = element.getBoundingClientRect();
    return x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom && isSeen(element, rect) ? piece : found;
  }, touched);
}

/** Every piece with a name that can be seen in an area beside a window, in the order of the page. */
export function piecesBeside(window: Element, area: Area, version = PARTS_VERSION): NamedPiece[] {
  const root = window.getRootNode() as Document | ShadowRoot;
  return [...root.children].flatMap((child) => [...drawnIn(child, window)]).flatMap((element) => {
    const piece = named(element, version);
    if (!piece) return [];
    const rect = element.getBoundingClientRect();
    return rect.left < area.right && rect.right > area.left && rect.top < area.bottom && rect.bottom > area.top && isSeen(element, rect) ? [piece] : [];
  });
}

/** Where in CSS the first rule for a piece alone is, `::part(tile)`: behind what opens it when that is on the same line, else behind the name. Null for none. */
export function ruleAt(css: string, name: string): number | null {
  const bare = css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, (comment) => ' '.repeat(comment.length));
  const found = new RegExp(`::part\\(\\s*${name}\\s*\\)`, 'i').exec(bare);
  if (!found) return null;
  const behind = found.index + found[0].length;
  return behind + (/^[^\n{}]*\{/.exec(bare.slice(behind))?.[0].length ?? 0);
}
