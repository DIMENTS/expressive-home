/** The element that really has focus, looking through shadow roots. */
export function deepActiveElement(doc: Document = document): HTMLElement | null {
  let active = doc.activeElement as HTMLElement | null;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement as HTMLElement;
  return active;
}

/** Where Tab stops of itself: also at what only says it is off, so that its reason can be read. */
function isFocusable(element: HTMLElement): boolean {
  return element.tabIndex >= 0 && !(element as HTMLButtonElement).disabled;
}

/** Every focusable element under a node in the order a user reaches them, through shadow roots and slots. */
export function focusables(root: ParentNode): HTMLElement[] {
  const found: HTMLElement[] = [];
  const visit = (element: Element): void => {
    if (!(element instanceof HTMLElement) || element.hidden || element.hasAttribute('inert')) return;
    if (element instanceof HTMLSlotElement) {
      for (const assigned of element.assignedElements({ flatten: true })) visit(assigned);
      return;
    }
    if (isFocusable(element)) found.push(element);
    // an element with a shadow root shows its light children through its slots
    const inner: ParentNode = element.shadowRoot ?? element;
    for (const child of Array.from(inner.children)) visit(child);
  };
  for (const child of Array.from(root.children)) visit(child);
  return found;
}

/** What had the focus, and what it stood in beside the window, the nearest first. */
interface Origin { element: HTMLElement | null; hosts: HTMLElement[] }
interface Trap { root: HTMLElement | ShadowRoot; host: HTMLElement; from: Origin }
/** An element that knows where the focus goes in it when what had it is gone. */
type TakesFocus = HTMLElement & { focusContent?: () => void };
/** The traps that are on, the newest last. */
const traps: Trap[] = [];
/** Who hears of every window that opens or closes. */
const watchers = new Set<() => void>();
const tellWatchers = (): void => { for (const watcher of [...watchers]) watcher(); };
/** What lies over every window and is in the round of each, as long as it is there. */
const beside = new Set<HTMLElement>();
/** The keys passed on to a host, which come by the page once more. */
const passedOn = new WeakSet<Event>();

/** Nothing has the focus: what had it was taken away, or the page itself was clicked. */
const focusLost = (doc: Document): boolean => {
  const active = doc.activeElement;
  return active === null || active === doc.body || !active.isConnected;
};

/** On the page and shown: not taken off, and not inside something hidden or inert, as a panel on a narrow window is. */
function shown(host: HTMLElement): boolean {
  if (!host.isConnected) return false;
  for (let node: Node | null = host; node; node = node instanceof ShadowRoot ? node.host : node.parentNode) {
    if (node instanceof HTMLElement && (node.hidden || node.inert)) return false;
  }
  return true;
}

/** The newest window that is shown. */
const topTrap = (): Trap | undefined => [...traps].reverse().find((trap) => shown(trap.host));

/** Whether a window is open that this element is not in. */
export function behindWindow(element: HTMLElement): boolean {
  const top = topTrap();
  if (!top) return false;
  for (let node: Node | null = element; node; node = node instanceof ShadowRoot ? node.host : node.parentNode) if (node === top.host) return false;
  return true;
}
/** Hears of every window that opens or closes, until what is returned is called. */
export function onWindows(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => { watchers.delete(watcher); };
}

/** To a screen reader a window with something beside it is not modal: it would keep to the window alone. */
function sayModal({ root }: Trap, modal = beside.size === 0): void {
  root.querySelector('[aria-modal]')?.setAttribute('aria-modal', String(modal));
}

/** Escape and Tab while nothing has the focus, or what lies over the window, go to the newest trap that is shown, as if the focus had stayed in it. */
function onPageKey(event: KeyboardEvent): void {
  if (event.defaultPrevented || passedOn.has(event) || (event.key !== 'Escape' && event.key !== 'Tab')) return;
  const top = topTrap();
  if (!top || !(focusLost(top.host.ownerDocument) || [...beside].some(holdsFocus))) return;
  if (event.key === 'Tab') {
    const list = focusables(top.root);
    (event.shiftKey ? list.at(-1) : list[0])?.focus();
    // only when the focus really went in; otherwise the page keeps its Tab
    if (!focusLost(top.host.ownerDocument)) event.preventDefault();
    return;
  }
  event.preventDefault();
  const again = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
  passedOn.add(again);
  top.host.dispatchEvent(again);
}

/** The elements whose shadow an element stands in, the nearest first. */
function hostsOf(element: HTMLElement | null): HTMLElement[] {
  const hosts: HTMLElement[] = [];
  for (let root = element?.getRootNode(); root instanceof ShadowRoot; root = root.host.getRootNode()) hosts.push(root.host as HTMLElement);
  return hosts;
}

/** Whether the focus is in the shadow of `host`. */
export function holdsFocus(host: HTMLElement): boolean {
  for (let active = host.ownerDocument.activeElement; active; active = active.shadowRoot?.activeElement ?? null) {
    if (active === host) return true;
  }
  return false;
}

/**
 * The focus back to what had it. When that is gone or cannot have it any more, to what it stood in, as near as there is,
 * and else, as when nothing had it, to the window that is on top now.
 */
function giveBack({ element, hosts }: Origin): void {
  if (element?.isConnected) {
    element.focus();
    if (deepActiveElement(element.ownerDocument) === element && !focusLost(element.ownerDocument)) return;
  }
  for (const host of hosts as TakesFocus[]) {
    if (!host.focusContent || !shown(host)) continue;
    host.focusContent();
    // one that holds the open window as well can put it on what lies behind that
    if (holdsFocus(host) && !behindWindow(deepActiveElement(host.ownerDocument)!)) return;
  }
  (topTrap()?.host as TakesFocus | undefined)?.focusContent?.();
}

/** What gives the focus back to an element later, or when that is gone by then to what it stands in, as near as there is. */
export function wayBack(element: HTMLElement | null): () => void {
  const from = { element, hosts: hostsOf(element) };
  return () => giveBack(from);
}

/** Puts something that lies over every window in the round of the one that is open, after its last button, until what is returned is called. */
export function joinTraps(host: HTMLElement): () => void {
  beside.add(host);
  for (const trap of traps) sayModal(trap);
  return () => {
    beside.delete(host);
    for (const trap of traps) sayModal(trap);
  };
}

/**
 * Keeps Tab and Shift+Tab inside `host` (searching for focusable elements in `root`) and, when
 * stopped, gives focus back to the element that had it before, or when that is gone to what it stood in. When nothing has
 * the focus, Escape and Tab on the page go to the newest trap that is shown. A trap stopped under another hands where to
 * go back to on to it.
 */
export function trapFocus(root: HTMLElement | ShadowRoot, host: HTMLElement): () => void {
  const before = deepActiveElement(host.ownerDocument);
  // no further than what the window itself is in: that can have another window open
  const around = hostsOf(host);
  const trap: Trap = { root, host, from: { element: before, hosts: hostsOf(before).filter((one) => !around.includes(one)) } };
  if (traps.length === 0) host.ownerDocument.addEventListener('keydown', onPageKey);
  traps.push(trap);
  sayModal(trap);
  tellWatchers();
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Tab') return;
    const list = focusables(root);
    const over = [...beside].flatMap((each) => focusables(each.shadowRoot ?? each));
    if (list.length + over.length === 0) { event.preventDefault(); return; }
    const index = list.indexOf(deepActiveElement(host.ownerDocument) as HTMLElement);
    if (event.shiftKey && index <= 0) {
      event.preventDefault();
      (over.at(-1) ?? list.at(-1))!.focus();
    } else if (!event.shiftKey && (index === -1 || index === list.length - 1)) {
      event.preventDefault();
      (over[0] ?? list[0])!.focus();
    }
  };
  host.addEventListener('keydown', onKey);
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    host.removeEventListener('keydown', onKey);
    const at = traps.indexOf(trap);
    if (at >= 0) traps.splice(at, 1);
    sayModal(trap, true);
    tellWatchers();
    if (traps.length === 0) host.ownerDocument.removeEventListener('keydown', onPageKey);
    // under another trap the focus stays where it is; that one goes back to where this one came from
    const above = at >= 0 ? traps[at] : undefined;
    if (above) {
      above.from = trap.from;
      return;
    }
    giveBack(trap.from);
  };
}
