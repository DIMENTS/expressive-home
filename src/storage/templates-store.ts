import { usedByTiles } from '../templates/library';
import { createKeptTemplates, pageTemplates, type PageTemplates, type TemplateShelf } from '../templates/kept';
import { lookMark } from '../theme/look-mark';
import { normalizeLayouts } from './layout-normalize';
import { STORAGE_KEY } from './local-store';
import { createLooksStore, CSS_LOOKS_KEY, FULL_LOOKS_KEY, LOOKS_KEY } from './looks-store';

/** The library of a browser with its own key, and beside it what its themes chose: two keys, as on the hub. */
export const TEMPLATES_KEY = 'dashboard.templates';
export const LOOKS_TEMPLATES_KEY = 'dashboard.looks.templates';
/** Per template, the text that this device kept through the door, whole: a mark of it could be made to match. */
export const WRITTEN_TEMPLATES_KEY = 'dashboard.templates.written';
/** Per template, the CSS of somebody else that this device allowed, as text: a changed CSS is not allowed. */
export const TEMPLATES_CSS_KEY = 'dashboard.templates.css';

export type SimpleStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** What is noted per template under a key; nothing when it cannot be read. */
function notes(storage: SimpleStorage, key: string): Map<string, string> {
  try {
    const raw: unknown = JSON.parse(storage.getItem(key) ?? 'null');
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return new Map();
    return new Map(Object.entries(raw).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  } catch {
    return new Map();
  }
}

/** Notes this of a template, or (null) takes away what is noted of it; false when the browser refused. */
function note(storage: SimpleStorage, key: string, id: string, text: string | null): boolean {
  const all = notes(storage, key);
  if (text === null) all.delete(id);
  else all.set(id, text);
  try {
    if (all.size === 0) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(Object.fromEntries(all)));
    return true;
  } catch {
    return false;
  }
}

/** The texts that this device kept through the door, by template. */
export const writtenTemplates = (storage: SimpleStorage): Map<string, string> => notes(storage, WRITTEN_TEMPLATES_KEY);
/** Whether this device kept exactly this text through the door: it works here before somebody at home allows it. */
export const writtenTemplate = (storage: SimpleStorage, id: string, text: string): boolean => writtenTemplates(storage).get(id) === text;
/** Notes that this device kept this text through the door, or that the template is another one now. */
export const noteWrittenTemplate = (storage: SimpleStorage, id: string, text: string, on: boolean): boolean => note(storage, WRITTEN_TEMPLATES_KEY, id, on ? text : null);

/** Whether this device allowed exactly this CSS in a template of somebody else. */
export const allowedTemplateCss = (storage: SimpleStorage, id: string, css: string): boolean => notes(storage, TEMPLATES_CSS_KEY).get(id) === css;
/** Allows this CSS in a template of somebody else on this device, or no longer. */
export const allowTemplateCss = (storage: SimpleStorage, id: string, css: string, on: boolean): boolean => note(storage, TEMPLATES_CSS_KEY, id, on ? css : null);

/** One of the two keys. Saving throws when the browser has no room. */
function shelfUnder(storage: SimpleStorage, key: string): TemplateShelf {
  const put = (text: string | null): void => { if (text === null) storage.removeItem(key); else storage.setItem(key, text); };
  return {
    load() {
      try { return JSON.parse(storage.getItem(key) ?? 'null'); } catch { return null; }
    },
    save(value) {
      const was = storage.getItem(key);
      put(value === undefined ? null : JSON.stringify(value));
      return () => put(was);
    },
  };
}

/** In a browser with its own key: the templates in this browser. `target` tells what another tab changed, until `until` ends or it is stopped. */
export function createLocalTemplates(storage: SimpleStorage, target?: Pick<Window, 'addEventListener' | 'removeEventListener'>, until?: AbortSignal): PageTemplates {
  const looks = createLooksStore(storage);
  const layouts = (): unknown => {
    try { return (JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null') as { layouts?: unknown } | null)?.layouts; } catch { return undefined; }
  };
  const kept = createKeptTemplates({
    library: shelfUnder(storage, TEMPLATES_KEY), chosen: shelfUnder(storage, LOOKS_TEMPLATES_KEY),
    themes: () => looks.load().own.themes.map(({ id }) => id),
    lookOf(theme) {
      const file = looks.load().own.themes.find(({ id }) => id === theme);
      return file ? lookMark(file) : null;
    },
    used: () => usedByTiles(Object.values(normalizeLayouts(layouts()))),
  });
  // null: everything of this address was emptied. A theme that another tab took in can be what something here waits for
  const heard: readonly unknown[] = [TEMPLATES_KEY, LOOKS_TEMPLATES_KEY, LOOKS_KEY, FULL_LOOKS_KEY, CSS_LOOKS_KEY, null];
  const changed = ({ key }: StorageEvent): void => { if (heard.includes(key)) kept.reread(); };
  target?.addEventListener('storage', changed, until ? { signal: until } : undefined);
  return { ...pageTemplates(kept, 'browser'), stop: () => target?.removeEventListener('storage', changed) };
}
