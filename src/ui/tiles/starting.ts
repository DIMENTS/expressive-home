// Which widgets were starting when a page hung. A frame can take the whole page with it, and then nothing of the dashboard runs
// any more to say so: only what was written before that is there to read for the next page.

/** Which widgets were starting when the page went: after a reload they wait for the button to try again. */
export const STARTING_KEY = 'dashboard.widgetStarting';
/** Before the id of a widget that draws tiles: its mark is not of one tile. */
export const FACE_MARK = 'face:';
/** The same of every page of this browser, for one that is started anew: the storage of a tab is gone by then. */
const PAGES_KEY = 'dashboard.widgetStarting.pages';
/** How often a page says that it still runs, and after how long without that it hung. */
const BEAT_MS = 2_000;
const HUNG_MS = 10_000;

interface Page { at: number; ids: string[] }

const strings = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : []);

function pages(): Record<string, Page> {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(PAGES_KEY) ?? '{}');
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).map(([page, of]) => [page, { at: Number((of as Partial<Page> | null)?.at) || 0, ids: strings((of as Partial<Page> | null)?.ids) }]));
  } catch { return {}; }
}

function writePages(all: Record<string, Page>): void {
  try {
    if (Object.keys(all).length === 0) window.localStorage.removeItem(PAGES_KEY);
    else window.localStorage.setItem(PAGES_KEY, JSON.stringify(all));
  } catch { /* without the storage only a reload of the tab knows it */ }
}

/** This page among those of the browser. */
const own = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
/** What starts on this page; any other mark was left by one that hung. */
const live = new Set<string>();
let beat: ReturnType<typeof setInterval> | null = null;

/** Tells the other pages of this browser what starts here; `at`: 0 for what a page that hung left, which is so whoever reads it. */
function tell(): void {
  const all = pages();
  const left = starting.all().filter((id) => !live.has(id));
  const now = document.hidden ? [] : [...live];
  delete all[own];
  delete all[`${own}-left`];
  if (now.length > 0) all[own] = { at: Date.now(), ids: now };
  if (left.length > 0) all[`${own}-left`] = { at: 0, ids: left };
  writePages(all);
  if (now.length > 0) beat ??= setInterval(tell, BEAT_MS);
  else if (beat !== null) {
    clearInterval(beat);
    beat = null;
  }
}

/** The widgets that are starting now, by the id of their tile: one still there after a reload hung the page. */
export const starting = {
  all(): string[] {
    try {
      return strings(JSON.parse(window.sessionStorage.getItem(STARTING_KEY) ?? '[]'));
    } catch { return []; }
  },
  write(ids: string[]): void {
    try {
      if (ids.length === 0) window.sessionStorage.removeItem(STARTING_KEY);
      else window.sessionStorage.setItem(STARTING_KEY, JSON.stringify(ids));
    } catch { /* without the storage there is no mark */ }
  },
  has: (id: string): boolean => starting.all().includes(id),
  /** A page hung while it started, and nobody tried it again since. */
  left: (id: string): boolean => !live.has(id) && starting.has(id),
  add(id: string): void {
    live.add(id);
    if (!starting.has(id)) starting.write([...starting.all(), id]);
    tell();
  },
  remove(id: string): void {
    live.delete(id);
    starting.write(starting.all().filter((other) => other !== id));
    tell();
  },
};

/** What pages that hung left, in this browser: from now on this page knows it. */
function takeOver(): void {
  const all = pages();
  const before = starting.all();
  // what this tab knows of itself is of the page that was in it: a page that does run says so again in a moment
  const hung = Object.entries(all).filter(([, { at, ids }]) => Math.abs(Date.now() - at) > HUNG_MS || ids.every((id) => before.includes(id)));
  if (hung.length === 0 && before.length === 0) return;
  for (const [page] of hung) delete all[page];
  writePages(all);
  starting.write([...new Set([...before, ...hung.flatMap(([, { ids }]) => ids)])]);
  tell();
}

if (typeof window !== 'undefined') {
  takeOver();
  // a page that is left on purpose did not hang; a page that hangs runs nothing of this
  window.addEventListener('pagehide', () => {
    starting.write(starting.all().filter((id) => !live.has(id)));
    live.clear();
    tell();
  });
  document.addEventListener('visibilitychange', tell);
}
