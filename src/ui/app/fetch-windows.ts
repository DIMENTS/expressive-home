import { livePage, type LivePage } from './live-look';
import { WINDOW_TAGS, type WindowScripts } from './windows';

// The scripts of the windows come once the dashboard stands still, one at a time and while the page has nothing else to do.
// They are fetched and read, and nothing of them runs until somebody opens a window: so a page that hangs on the wall for
// weeks opens every window, also when the dashboard was replaced by another version meanwhile, and nobody notices it.

/** The meta tag in which the build says what the files of the windows are called; without it, as while developing, nothing is fetched. */
export const WINDOW_SCRIPTS = 'window-scripts';

/** So long after the dashboard is there the first one comes, and so long there is between two. */
export const FIRST_MS = 5000;
export const BETWEEN_MS = 500;
/** While somebody is busy it is looked at again this often. */
export const BUSY_MS = 2000;
/** One that did not come is asked for again after so long, twice as long every time; after so many times it is left. */
export const AGAIN_MS = 30_000;
export const TIMES = 6;

export interface FetchDeps {
  page: Pick<LivePage, 'setTimeout' | 'clearTimeout' | 'idle' | 'visible' | 'touched'>;
  names: readonly string[];
  /** Fetches one and reads it; rejects when it does not come. */
  fetch(name: string): Promise<void>;
  /** Somebody is in a window, or arranges the dashboard. */
  busy(): boolean;
  /** Nothing of this version is to be had any more. */
  over(): boolean;
}

/** Fetches them one after the other; returns what stops it. */
export function fetchQuietly({ page, names, fetch, busy, over }: FetchDeps): () => void {
  const left = [...names];
  let failed = 0;
  let stopped = false;
  let cancel = (): void => {};
  const later = (ms: number): void => {
    if (stopped) return;
    const timer = page.setTimeout(look, ms);
    cancel = () => page.clearTimeout(timer);
  };
  function look(): void {
    if (over() || left.length === 0) return;
    if (!page.visible() || page.touched() || busy()) { later(BUSY_MS); return; }
    cancel = page.idle(() => {
      if (page.touched() || busy()) { later(BUSY_MS); return; }
      fetch(left[0]!).then(() => {
        left.shift();
        failed = 0;
        later(BETWEEN_MS);
      }, () => {
        failed += 1;
        if (failed < TIMES) later(AGAIN_MS * 2 ** (failed - 1));
      });
    });
  }
  later(FIRST_MS);
  return () => { stopped = true; cancel(); };
}

/** A file in the head as one that is needed soon: the browser fetches and reads it, and keeps it for this page. */
const ahead = (doc: Document) => (href: string): Promise<void> => new Promise((done, no) => {
  const link = doc.createElement('link');
  link.rel = 'modulepreload';
  link.crossOrigin = '';
  link.href = href;
  link.onload = () => done();
  link.onerror = () => { link.remove(); no(new Error(href)); };
  doc.head.append(link);
});

/** Fetches the windows of this page, unless the browser was asked to save data. A browser that cannot fetch without running runs them as well. */
export function fetchWindows(win: Window & typeof globalThis, { scripts, busy, over }: Pick<FetchDeps, 'busy' | 'over'> & { scripts: WindowScripts }): () => void {
  const { document: doc, navigator } = win;
  const names = (doc.querySelector(`meta[name="${WINDOW_SCRIPTS}"]`)?.getAttribute('content') ?? '').split(' ').filter((name) => name !== '');
  if (names.length === 0 || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return () => {};
  const page = livePage(win);
  const reads = doc.createElement('link').relList.supports('modulepreload');
  const stop = reads ? fetchQuietly({ page, names, fetch: ahead(doc), busy, over })
    : fetchQuietly({ page, names: WINDOW_TAGS, fetch: (tag) => scripts.load(tag as (typeof WINDOW_TAGS)[number]), busy, over });
  return () => { stop(); page.stop(); };
}
