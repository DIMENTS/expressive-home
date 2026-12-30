// The back button for what lies over the page: every pop-up, and every window over one, is a step in the history of the
// browser, so that going back closes what is on top. The address never changes, nothing opens because of a step, and
// going back over one leaves the page where it is scrolled.

/** What it needs of a window. */
export interface HistoryWindow {
  history: Pick<History, 'state' | 'pushState' | 'go' | 'scrollRestoration'>;
  addEventListener(type: 'popstate', listener: (event: PopStateEvent) => void): void;
  removeEventListener(type: 'popstate', listener: (event: PopStateEvent) => void): void;
}

export interface PopupHistory {
  /** How many steps there are, with those the browser did not take. */
  readonly steps: number;
  /** One more step. */
  push(): void;
  /** Takes so many steps away, or all of them; done once the browser has. It never tells `onBack`. */
  unwind(count?: number): Promise<void>;
  dispose(): void;
}

/** So long the browser is waited for: one that refuses, or a page in a frame, never answers, and none tells when it left the height of the page alone. */
export const UNWIND_MS = 400;
/** So long after that a browser that did not come went back over something else: a step of a frame on the page, that nobody hears of. */
export const LOST_MS = 4000;

let loads = 0;
/** A mark for one load of the page: the time, and a count for two at the same moment. */
export function loadMark(now: number): string {
  loads += 1;
  return `${now.toString(36)}-${loads.toString(36)}`;
}

/** What a step keeps in the browser: of which load it is, and how far it is above the page itself. */
interface Mark { load: string; step: number }

function markOf(state: unknown): Mark | null {
  const mark = typeof state === 'object' && state !== null ? (state as { mhPopup?: unknown }).mhPopup : null;
  if (typeof mark !== 'object' || mark === null) return null;
  const { load, step } = mark as Partial<Mark>;
  return typeof load === 'string' && typeof step === 'number' && Number.isInteger(step) && step > 0 ? { load, step } : null;
}

export function createPopupHistory(deps: {
  window: HistoryWindow;
  /** The mark of this load: a step with another one is of an earlier time, and dead. */
  load: string;
  /** Someone went back: so many steps are gone. */
  onBack(count: number): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}): PopupHistory {
  const { window: page, load } = deps;
  /** Of every step how far it is above the page; null while the browser does not have it. */
  const placed: (number | null)[] = [];
  /** The way back that was asked for, until the browser is there. */
  let going: { to: number; timer: unknown } | null = null;
  /** It took too long. The browser may still go, from wherever it is then, so until it does it is not asked for anything. */
  let overdue = false;
  /** Until it is asked once more all the same, and that it was. */
  let lost: unknown = null;
  let askedAgain = false;
  const waiting: (() => void)[] = [];
  /** Until the browser may put the page back at its height again. */
  let resting: unknown = null;

  /** How far the page is above itself now, by whichever load. */
  const depth = (): number => markOf(page.history.state)?.step ?? 0;

  /** Puts down every step on top that the browser does not have yet. Where it takes no more of them, it works without. */
  function place(): void {
    const from = placed.reduce<number>((after, at, index) => (at === null ? after : index + 1), 0);
    for (let index = from; index < placed.length; index += 1) {
      const step = depth() + 1;
      try {
        // Back here the browser would scroll the page to where it was when the step was put down, after the `popstate`
        // and so over whatever is done by then.
        page.history.scrollRestoration = 'manual';
        page.history.pushState({ ...page.history.state, mhPopup: { load, step } satisfies Mark }, '');
      } catch {
        return;
      }
      // a browser that thinks it is asked too often can also say nothing
      if (depth() !== step) return;
      placed[index] = step;
    }
  }

  function ready(): void {
    for (const done of waiting.splice(0)) done();
  }

  /**
   * Where the page is now the browser may put it back at its height, for when it is loaded anew: what lies under a step
   * may not. Not at once, as after a `popstate` it has yet to look whether it may.
   */
  function rest(): void {
    if (resting !== null) deps.clearTimeout(resting);
    resting = page.history.scrollRestoration === 'auto' ? null : deps.setTimeout(restNow, UNWIND_MS);
  }

  function restNow(): void {
    resting = null;
    page.history.scrollRestoration = 'auto';
  }

  /** Goes back to the highest step that is left, one way at a time; once there, the steps that waited for it are put down. */
  function settle(): void {
    if (going || overdue) return;
    const to = placed.reduce<number>((top, at) => at ?? top, 0);
    const over = depth() - to;
    if (over <= 0) {
      place();
      ready();
      rest();
      return;
    }
    going = { to, timer: deps.setTimeout(tooLong, UNWIND_MS) };
    try {
      page.history.go(-over);
    } catch {
      // the same as no answer
    }
  }

  function tooLong(): void {
    going = null;
    overdue = true;
    ready();
    if (askedAgain) return;
    lost = deps.setTimeout(() => {
      lost = null;
      overdue = false;
      askedAgain = true;
      settle();
    }, LOST_MS);
  }
  function found(): void {
    if (lost !== null) deps.clearTimeout(lost);
    lost = null;
    overdue = false;
    askedAgain = false;
  }

  const arrived = (): void => {
    const mark = markOf(page.history.state);
    const at = mark?.step ?? 0;
    if (going) {
      // someone went back at the same time, and what was asked for is still to come
      if (at > going.to) return;
      deps.clearTimeout(going.timer);
      going = null;
    }
    found();
    const from = placed.findIndex((step) => step !== null && (step > at || mark?.load !== load));
    const gone = from < 0 ? 0 : placed.splice(from).length;
    if (gone > 0) deps.onBack(gone);
    settle();
  };

  page.addEventListener('popstate', arrived);
  // reloaded on a step, or come back to one: nothing of it is open any more
  settle();

  return {
    get steps() { return placed.length; },
    push() {
      placed.push(null);
      if (!going && !overdue) place();
      rest();
    },
    unwind(count = placed.length) {
      const gone = placed.splice(Math.max(0, placed.length - count));
      if (gone.some((at) => at !== null)) settle();
      return going ? new Promise((resolve) => { waiting.push(resolve); }) : Promise.resolve();
    },
    dispose() {
      page.removeEventListener('popstate', arrived);
      if (going) deps.clearTimeout(going.timer);
      going = null;
      found();
      if (resting !== null) {
        deps.clearTimeout(resting);
        restNow();
      }
      ready();
    },
  };
}
