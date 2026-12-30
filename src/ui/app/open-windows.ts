import { nothing, type ReactiveController, type ReactiveControllerHost } from 'lit';
import type { AnyWindow, WindowScripts } from './windows';

// How a window comes on the page. As long as nobody asked for it there is nothing of it. The first time it is drawn closed,
// and opened as soon as the browser knows it that way: then it comes in, takes the focus and gives it back as one that had
// been there all along. From then on it stays.
//
// Somebody who waits for a window can go on meanwhile: to something else, or away from what it was asked for from. Then that
// window does not come any more, as it would lie over what is done by then; and none comes while something is held, as it
// would break off the opening of a lock.

/** So long somebody waits for a window without being told. */
export const SLOW_MS = 500;
/** After this long it is told that it does not come. When it comes after all, it is there the next time. */
export const GIVE_UP_MS = 20_000;

export interface OpenWindowsDeps {
  scripts(): WindowScripts;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** What somebody has before them besides these windows. Something more or less in it: who waited for a window has gone on. */
  front(): readonly unknown[];
  /** Whether somebody waits so long for a window that it has to be told; false: nobody waits any more. */
  slow(waiting: boolean): void;
  /** A window does not come. Whoever hears this closes it, or it would lie over the page unseen. */
  failed(close: () => void): void;
}

/** What says that something is held, or let go of. */
const HOLDING = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'keydown', 'keyup', 'blur'] as const;

/** A window that was asked for. */
interface Asked {
  tag: AnyWindow;
  /** Its script still has to come; it is drawn closed, and then the browser looks at it that way; it can be open. */
  stand: 'waits' | 'closed' | 'looked at' | 'there';
  close: () => void;
  timers: unknown[];
  /** Somebody had to wait for it. */
  late: boolean;
}

type Host = ReactiveControllerHost & { readonly renderRoot: HTMLElement | DocumentFragment };
type Drawn = Element & { updateComplete?: Promise<unknown> };

export class OpenWindows implements ReactiveController {
  private readonly asked = new Map<string, Asked>();
  /** What the drawing that is under way has: what it has not goes off the page, and starts anew. */
  private readonly drawing = new Set<string>();
  /** Which windows that drawing has open. */
  private readonly opens = new Set<string>();
  /** What somebody had before them after the drawing before it, those windows as well; false: a window that was still waited for. */
  private before = new Map<unknown, boolean>();
  private onPage = false;
  /** A finger or a key is down. */
  private held = false;
  private told = false;
  private hears = false;

  constructor(private readonly host: Host, private readonly deps: OpenWindowsDeps) {
    host.addController(this);
  }

  /**
   * A window as it is to be drawn now. `open`: whether it should be; `draw` gets whether it is. `close` is what its own close
   * does, also for one that somebody leaves before it came. `key` tells two uses of the same window apart.
   */
  draw(tag: AnyWindow, open: boolean, close: () => void, draw: (open: boolean, close: () => void) => unknown, key: string = tag): unknown {
    this.drawing.add(key);
    if (open) this.opens.add(key);
    const known = this.asked.get(key);
    if (known && known.stand !== 'waits') return draw(open && known.stand === 'there', close);
    // off the page nobody sees it, and it would keep the focus of what is there to itself
    if (!open || !this.onPage) {
      this.forget(key);
      return nothing;
    }
    if (this.deps.scripts().isThere(tag) && !(known && this.held)) {
      this.forget(key);
      this.asked.set(key, { tag, stand: 'closed', close, timers: [], late: known !== undefined });
      return draw(false, close);
    }
    if (known) known.close = close;
    else this.wait(key, tag, close);
    return nothing;
  }

  /** Whether somebody waits for a window now. */
  get waiting(): boolean {
    return [...this.asked.values()].some(({ stand }) => stand === 'waits');
  }

  /** Whether somebody holds something now, on the page or in a window. */
  get holds(): boolean {
    return this.held;
  }

  hostConnected(): void {
    this.onPage = true;
    this.host.requestUpdate();
    for (const type of HOLDING) window.addEventListener(type, this.onHold, { capture: true, passive: true });
  }

  hostUpdate(): void {
    this.drawing.clear();
    this.opens.clear();
  }

  hostUpdated(): void {
    for (const key of [...this.asked.keys()]) if (!this.drawing.has(key)) this.forget(key);
    this.leaveBehind();
    for (const [key, one] of this.asked) if (one.stand === 'closed') void this.lookAt(key, one);
    this.followWaiting();
  }

  hostDisconnected(): void {
    for (const type of HOLDING) window.removeEventListener(type, this.onHold, true);
    this.held = false;
    this.onPage = false;
    for (const key of [...this.asked.keys()]) this.forget(key);
    this.followWaiting();
  }

  private wait(key: string, tag: AnyWindow, close: () => void): void {
    const one: Asked = { tag, stand: 'waits', close, timers: [], late: true };
    this.asked.set(key, one);
    const waits = (): boolean => this.asked.get(key) === one;
    const fail = (): void => {
      // it is there, and only waits until somebody lets go
      if (!waits() || this.deps.scripts().isThere(tag)) return;
      this.forget(key);
      this.followWaiting();
      this.deps.failed(() => { one.close(); this.host.requestUpdate(); });
    };
    one.timers.push(this.deps.setTimeout(() => { if (waits()) this.tell(true); }, SLOW_MS), this.deps.setTimeout(fail, GIVE_UP_MS));
    this.deps.scripts().load(tag).then(() => { if (waits()) this.host.requestUpdate(); }, fail);
  }

  /** Whoever opened or closed something else, or went to another dashboard, does not wait any more for what was asked for before that. */
  private leaveBehind(): void {
    const { before } = this;
    const now = new Map<unknown, boolean>(this.deps.front().map((what) => [what, true]));
    for (const key of this.opens) now.set(key, this.asked.get(key)?.stand === 'there');
    this.before = now;
    const more = [...now.keys()].some((what) => !before.has(what));
    const less = [...before].some(([what, there]) => there && !now.has(what));
    if (!more && !less) return;
    const behind = [...this.asked].filter(([key, one]) => this.comes(one) && before.has(key));
    for (const [, one] of behind) one.close();
    if (behind.length > 0) this.host.requestUpdate();
  }

  /** Whether somebody had to wait for it and it is not open yet. */
  private comes({ late, stand }: Asked): boolean {
    return late && stand !== 'there';
  }

  private readonly onHold = (event: Event): void => {
    const { key } = event as KeyboardEvent;
    if (key !== undefined && key !== 'Enter' && key !== ' ') return;
    // of the window of the browser itself, not of a part that gives the focus to another
    if (event.type === 'blur' && event.target !== window) return;
    // a mouse that let go outside the page says so when it is back
    const held = event.type === 'pointermove' ? this.held && (event as PointerEvent).buttons !== 0 : event.type === 'pointerdown' || event.type === 'keydown';
    if (held === this.held) return;
    this.held = held;
    // what was pressed does its work first
    if (!held && [...this.asked.values()].some((one) => this.comes(one))) this.deps.setTimeout(() => this.host.requestUpdate(), 0);
  };

  /** Has the browser work out what it looks like closed: only then does opening it move. */
  private async lookAt(key: string, one: Asked): Promise<void> {
    one.stand = 'looked at';
    for (const element of this.host.renderRoot.querySelectorAll<Drawn>(one.tag)) {
      await element.updateComplete;
      // the sheet or the dialog that it is made of
      for (const inside of element.shadowRoot?.querySelectorAll<Drawn>('*') ?? []) await inside.updateComplete;
      element.getBoundingClientRect();
    }
    if (this.asked.get(key) !== one) return;
    if (one.late && this.held) {
      // it opens when that lets go
      one.stand = 'closed';
      return;
    }
    one.stand = 'there';
    this.host.requestUpdate();
  }

  private forget(key: string): void {
    for (const timer of this.asked.get(key)?.timers ?? []) this.deps.clearTimeout(timer);
    this.asked.delete(key);
  }

  private tell(waiting: boolean): void {
    if (waiting === this.told) return;
    this.told = waiting;
    this.deps.slow(waiting);
  }

  private followWaiting(): void {
    const { waiting } = this;
    if (!waiting) this.tell(false);
    if (waiting === this.hears) return;
    this.hears = waiting;
    if (waiting) window.addEventListener('keydown', this.onKey, true);
    else window.removeEventListener('keydown', this.onKey, true);
  }

  /** Escape leaves the window that is waited for, and nothing that lies under it. */
  private readonly onKey = (event: KeyboardEvent): void => {
    const last = event.key === 'Escape' ? [...this.asked.values()].filter(({ stand }) => stand === 'waits').at(-1) : undefined;
    if (!last) return;
    event.preventDefault();
    event.stopPropagation();
    last.close();
    this.host.requestUpdate();
  };
}
