import { applyWidgetOps, emptyWidgetsDoc, keepLaterWidgets, laterWidgets, normalizeWidgetsDoc, widgetFrom, type Faces, type WidgetFrom, type WidgetOp, type WidgetsDoc } from './widget-library';
import type { WidgetFile } from './widget-file';

/** What became of a change of the own widgets. */
export type WidgetChange = 'ok' | 'refused' | 'unreachable';

/** The own widgets of the open house, wherever they are kept. */
export interface WidgetLibrary {
  list(): WidgetFile[];
  /** Where a widget is from; null for one that came in where that is not kept: before it was, or on an app or a page of before. */
  from(id: string): WidgetFrom | null;
  /** Which of them draws a kind of tile in the whole house; empty when none was chosen. */
  faces(): Faces;
  change(ops: WidgetOp[]): Promise<WidgetChange>;
  /** Hears every change, also one made on another device or in another tab. */
  subscribe(listener: () => void): () => void;
}

interface LinkLike {
  on(type: 'open', listener: (value: { widgets?: number | null }) => void): () => void;
  on(type: 'widgets', listener: (value: { revision: number }) => void): () => void;
  request(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown>;
}

const NO_FACES: Faces = {};

const errorStatus = (error: unknown): number | null =>
  (typeof error === 'object' && error !== null && typeof (error as { status?: unknown }).status === 'number' ? (error as { status: number }).status : null);

/** On a device served by the app on the hub: the widgets of the house, on the hub. */
export function createServedWidgets(link: LinkLike): WidgetLibrary {
  let doc: WidgetsDoc = { revision: -1, widgets: [] };
  const listeners = new Set<() => void>();
  const adopt = (next: WidgetsDoc): void => {
    if (next.revision === doc.revision && JSON.stringify(next) === JSON.stringify(doc)) return;
    doc = next;
    for (const listener of [...listeners]) listener();
  };
  const read = async (): Promise<void> => {
    try { adopt(normalizeWidgetsDoc(await link.request('GET', 'api/widgets'))); } catch { /* the next news reads again */ }
  };
  // a hub of an earlier version says nothing of widgets, and is not asked
  link.on('open', ({ widgets }) => { if (typeof widgets === 'number' && widgets !== doc.revision) void read(); });
  link.on('widgets', ({ revision }) => { if (revision !== doc.revision) void read(); });
  return {
    list: () => doc.widgets,
    from: (id) => widgetFrom(doc, id),
    faces: () => doc.faces ?? NO_FACES,
    async change(ops) {
      try {
        adopt(normalizeWidgetsDoc(await link.request('POST', 'api/widgets', { ops })));
        return 'ok';
      } catch (error) {
        const status = errorStatus(error);
        return status === 403 || status === 400 ? 'refused' : 'unreachable';
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export const WIDGETS_KEY = 'dashboard.widgets';
/**
 * Per house what a page of before does not know of its widgets, beside the list: another tab that still shows such a page
 * leaves it out when it saves. There only while there is something to keep.
 */
export const WIDGETS_KEPT_KEY = 'dashboard.widgets.kept';
const MAX_HUBS = 5;

type SimpleStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** In a browser with its own key: the widgets per hub, in this browser. What `target` hears of another tab is told until `until` ends. */
export function createLocalWidgets(storage: SimpleStorage, hubId: () => string | null, target?: Pick<Window, 'addEventListener'>, until?: AbortSignal): WidgetLibrary {
  const listeners = new Set<() => void>();
  const read = (key: string): string | null => {
    try { return storage.getItem(key); } catch { return null; }
  };
  const perHub = (key: string): Record<string, unknown> => {
    try {
      const raw: unknown = JSON.parse(read(key) ?? '{}');
      return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    } catch {
      return {};
    }
  };
  const docOf = (hub: string | null): WidgetsDoc => {
    const lists = perHub(WIDGETS_KEY);
    if (hub === null || !Object.hasOwn(lists, hub)) return emptyWidgetsDoc();
    const kept = perHub(WIDGETS_KEPT_KEY);
    return keepLaterWidgets(normalizeWidgetsDoc(lists[hub]), Object.hasOwn(kept, hub) ? kept[hub] : null);
  };
  /** Whether it is there now; null takes it away. */
  const put = (key: string, text: string | null): boolean => {
    try {
      if (text === null) storage.removeItem(key);
      else storage.setItem(key, text);
      return true;
    } catch {
      return false;
    }
  };
  /** Saves the lists with their copy; false when there is no room, and then everything is as it was. */
  const save = (lists: string, copy: string | null): boolean => {
    const before = read(WIDGETS_KEPT_KEY);
    // the copy first: a page that stops halfway leaves one that still has everything. Without room for it the widgets
    // themselves go first, and an older one never stays: it would bring back what was taken away since
    if (!put(WIDGETS_KEPT_KEY, copy)) put(WIDGETS_KEPT_KEY, null);
    if (put(WIDGETS_KEY, lists)) return true;
    // the copy can be what takes the room
    put(WIDGETS_KEPT_KEY, null);
    if (put(WIDGETS_KEY, lists)) return true;
    put(WIDGETS_KEPT_KEY, before);
    return false;
  };
  let cache: { hub: string | null; doc: WidgetsDoc } | null = null;
  const current = (): WidgetsDoc => {
    const hub = hubId();
    if (cache?.hub !== hub) cache = { hub, doc: docOf(hub) };
    return cache.doc;
  };
  const tell = (): void => { for (const listener of [...listeners]) listener(); };
  target?.addEventListener('storage', (event) => { if ((event as StorageEvent).key === WIDGETS_KEY) { cache = null; tell(); } }, until ? { signal: until } : undefined);
  return {
    list: () => current().widgets,
    from: (id) => widgetFrom(current(), id),
    faces: () => current().faces ?? NO_FACES,
    async change(ops) {
      const hub = hubId();
      if (hub === null) return 'refused';
      const next = applyWidgetOps(current(), ops);
      const others = Object.entries(perHub(WIDGETS_KEY)).filter(([id]) => id !== hub).slice(-(MAX_HUBS - 1));
      const later = laterWidgets(next);
      const kept = [
        ...Object.entries(perHub(WIDGETS_KEPT_KEY)).filter(([id]) => others.some(([other]) => other === id)),
        ...(later ? [[hub, later]] : []),
      ];
      const lists = JSON.stringify(Object.fromEntries([...others, [hub, { ...next, revision: next.revision + 1 }]]));
      if (!save(lists, kept.length > 0 ? JSON.stringify(Object.fromEntries(kept)) : null)) return 'refused';
      cache = null;
      tell();
      return 'ok';
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
