import { WINDOW_SCRIPTS } from './fetch-windows';
import type { WindowTag } from './windows';

// A page that stays open can be older than the dashboard its address has by now: the files it did not fetch yet are gone.

/** What is at the address of this page: the same as this page, another version, or nothing that answers. */
export type ServedPage = 'same' | 'newer' | 'unreachable';

/** Longer than this the page does not wait for an answer. */
const ANSWER_MS = 5000;

/** The names of the files a page was built with stand in it, so another version always has other ones. */
const filesOf = (doc: Document): string[] => [
  ...[...doc.querySelectorAll('script[type="module"][src]')].map((script) => script.getAttribute('src')!),
  ...(doc.querySelector(`meta[name="${WINDOW_SCRIPTS}"]`)?.getAttribute('content') ?? '').split(' '),
].map((path) => path.split('/').at(-1)!).filter((name) => name !== '');

export async function servedPage(doc: Document, fetch: typeof window.fetch): Promise<ServedPage> {
  const late = new AbortController();
  const timer = setTimeout(() => late.abort(), ANSWER_MS);
  try {
    const response = await fetch(doc.location.pathname, { cache: 'no-store', signal: late.signal });
    if (!response.ok) return 'unreachable';
    const page = await response.text();
    return filesOf(doc).every((name) => page.includes(name)) ? 'same' : 'newer';
  } catch {
    return 'unreachable';
  } finally {
    clearTimeout(timer);
  }
}

/** The windows of a widget, which come back for the tile they were opened from. */
export const WIDGET_WINDOWS = ['mh-list-panel', 'mh-calendar-panel', 'mh-care-panel', 'mh-chart-panel', 'mh-mood-panel', 'mh-logic-panel', 'mh-people-panel', 'mh-timeline-panel'] as const satisfies readonly WindowTag[];
/** `done`: what was ticked off is unfolded in the window of a list. */
export interface AgainWidget { window: (typeof WIDGET_WINDOWS)[number]; tile: string; done: boolean }

/** What somebody asked for when the page was loaded anew for it: the dashboard that was open, and the window. */
export interface Again { at: number; board: string | null; panel: 'theme' | 'settings' | 'wall' | null; device: string | null; widget: AgainWidget | null }

const AGAIN_KEY = 'dashboard.window';
/** Later than this nobody expects a window any more. */
const AGAIN_MS = 60_000;
const PANELS: readonly unknown[] = ['theme', 'settings', 'wall'];

export function keepAgain(storage: Pick<Storage, 'setItem'>, again: Again): void {
  try { storage.setItem(AGAIN_KEY, JSON.stringify(again)); } catch { /* then only the dashboard is there */ }
}

function widgetFrom(raw: unknown): AgainWidget | null {
  const { window, tile, done } = (raw ?? {}) as Partial<Record<keyof AgainWidget, unknown>>;
  const known = WIDGET_WINDOWS.find((one) => one === window);
  return known && typeof tile === 'string' ? { window: known, tile, done: done === true } : null;
}

/** What was kept just before this page was loaded; it counts once. */
export function againFrom(storage: Pick<Storage, 'getItem' | 'removeItem'>, now: number): Again | null {
  try {
    const raw = JSON.parse(storage.getItem(AGAIN_KEY) ?? 'null') as Partial<Again> | null;
    storage.removeItem(AGAIN_KEY);
    if (typeof raw?.at !== 'number' || now < raw.at || now - raw.at > AGAIN_MS) return null;
    const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
    return { at: raw.at, board: text(raw.board), panel: PANELS.includes(raw.panel) ? raw.panel! : null, device: text(raw.device), widget: widgetFrom(raw.widget) };
  } catch {
    return null;
  }
}

/** Whether somebody may be typing here: there is something in a field, or a page inside this one, which cannot be seen into, has the focus. */
export function typesIn(host: Element | null): boolean {
  const root = host?.shadowRoot;
  if (!root) return false;
  if (root.activeElement?.localName === 'iframe') return true;
  for (const element of root.querySelectorAll('*')) {
    if ((element.localName === 'textarea' || (element.localName === 'input' && !['range', 'checkbox', 'radio'].includes((element as HTMLInputElement).type))) && (element as HTMLInputElement).value !== '') return true;
    if (typesIn(element)) return true;
  }
  return false;
}
