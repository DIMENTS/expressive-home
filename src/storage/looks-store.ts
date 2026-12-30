import type { DeviceLook } from '../theme/choose';
import { normalizeBoards, normalizeCount, normalizeCssFrom, normalizeLooksDoc, normalizeMode, normalizeSeed, normalizeTakenIn, normalizeThemes, type CssFrom, type LooksDoc } from '../theme/looks-doc';
import type { ThemeCss, ThemeFile } from '../theme/look';
import { normalizeLive, type LooksLive } from '../theme/live-doc';
import { isCssVersion, isThemeId } from '../theme/theme-file';
import { joinCss, joinThemes, looksFromStore, looksToStore, splitCss, splitThemes } from '../theme/full-themes';

/** Its own key: a page of 1.0.0 never reads it, so it can never drop it. */
export const LOOKS_KEY = 'dashboard.looks';
/** The whole themes of format 2, apart: a page of 1.1 rewrites the key above with only what it knows. */
export const FULL_LOOKS_KEY = 'dashboard.looks.full';
/** The CSS of themes, apart again: a page of 1.2 rewrites both keys above with only what it knows. */
export const CSS_LOOKS_KEY = 'dashboard.looks.css';
/** Per theme, the CSS of version 1 of someone else this device allowed in full, as text: a changed CSS is not allowed. */
export const CSS_ALLOWED_KEY = 'dashboard.looks.cssAllowed';
/** The same for CSS of a later version, with that version: a page of 1.8 rewrites the key above with only what it knows. */
export const CSS_ALLOWED_2_KEY = 'dashboard.looks.cssAllowed2';
/** Per theme, the CSS that was written on this page away from home, as text; what was taken in from someone else is not in it. */
export const CSS_WRITTEN_KEY = 'dashboard.looks.cssWritten';
/** The themes taken in from someone else, of this browser and of the house as last heard: a page of 1.3 rewrites the keys above. */
export const TAKEN_IN_KEY = 'dashboard.looks.takenIn';
/** What follows something, of the themes of this browser and of the house as last heard: a page of 1.8 rewrites the keys above. */
export const LIVE_LOOKS_KEY = 'dashboard.looks.live';

/** What this browser keeps of looks. */
export interface StoredLooks {
  version: 1;
  /** The last role the hub gave this device; null in a browser with its own key, or before it was known. */
  role: 'edit' | 'use' | null;
  /** What this device chose; null until the first start after the update. */
  device: DeviceLook | null;
  /** Themes and dashboard themes of a browser with its own key, which has no house. */
  own: { themes: ThemeFile[]; boards: Record<string, string>; cssFrom?: Record<string, CssFrom>; takenIn?: string[]; live?: LooksLive };
  /** The last that was heard of the hub, so a device starts in the right look before the hub answers. */
  hub: LooksDoc | null;
  /** The number of rescues this device last saw on the hub; null: it never saw the looks of a house. */
  rescue: number | null;
}

export interface LooksStore {
  load(): StoredLooks;
  /** False when the browser refused. */
  save(looks: StoredLooks): boolean;
}

type SimpleStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const emptyStoredLooks = (): StoredLooks => ({ version: 1, role: null, device: null, own: { themes: [], boards: {} }, hub: null, rescue: null });

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const flag = (raw: unknown, fallback: boolean): boolean => (typeof raw === 'boolean' ? raw : fallback);

export function normalizeDeviceLook(raw: unknown): DeviceLook | null {
  if (!isRecord(raw)) return null;
  return {
    followStyle: flag(raw['followStyle'], true),
    followMode: flag(raw['followMode'], true),
    theme: isThemeId(raw['theme']) ? raw['theme'] : 'rustig',
    seed: normalizeSeed(raw['seed']),
    mode: normalizeMode(raw['mode']),
    fromBefore: flag(raw['fromBefore'], false),
    helder: flag(raw['helder'], false),
    ignoreBoards: flag(raw['ignoreBoards'], false),
  };
}

/** `liveRaw` is there also where the looks themselves are gone or cannot be read: it waits for its themes, and the next save keeps it. */
function normalize(raw: unknown, fullRaw: unknown, cssRaw: unknown, takenRaw: unknown, liveRaw: unknown): StoredLooks {
  const live = isRecord(liveRaw) ? liveRaw : {};
  if (!isRecord(raw) || raw['version'] !== 1) {
    const none = emptyStoredLooks();
    const ownLive = normalizeLive(live['own']);
    return ownLive ? { ...none, own: { ...none.own, live: ownLive } } : none;
  }
  const own = isRecord(raw['own']) ? raw['own'] : {};
  const full = isRecord(fullRaw) ? fullRaw : {};
  const css = isRecord(cssRaw) ? cssRaw : {};
  const ownThemes = joinCss(normalizeThemes(joinThemes(normalizeThemes(own['themes']), full['own'])), css['own']);
  const ownFrom = normalizeCssFrom(ownThemes.cssFrom, ownThemes.themes);
  const taken = isRecord(takenRaw) ? takenRaw : {};
  const ownTaken = normalizeTakenIn(taken['own'], ownThemes.themes);
  const ownLive = normalizeLive(live['own'], ownThemes.themes.map(({ id }) => id));
  return {
    version: 1,
    role: raw['role'] === 'edit' || raw['role'] === 'use' ? raw['role'] : null,
    device: normalizeDeviceLook(raw['device']),
    own: {
      themes: ownThemes.themes, boards: normalizeBoards(own['boards']),
      ...(Object.keys(ownFrom).length > 0 ? { cssFrom: ownFrom } : {}), ...(ownTaken.length > 0 ? { takenIn: ownTaken } : {}),
      ...(ownLive ? { live: ownLive } : {}),
    },
    hub: raw['hub'] === null || raw['hub'] === undefined ? null : normalizeLooksDoc(looksFromStore(raw['hub'], full['hub'], css['hub'], taken['hub'], live['hub'])),
    rescue: raw['rescue'] === null || raw['rescue'] === undefined ? null : normalizeCount(raw['rescue']),
  };
}

/** The looks of this browser, under their own key; reading never fails, writing says whether it worked. */
export function createLooksStore(storage: SimpleStorage): LooksStore {
  return {
    load() {
      try {
        return normalize(readJson(storage, LOOKS_KEY), readJson(storage, FULL_LOOKS_KEY), readJson(storage, CSS_LOOKS_KEY), readJson(storage, TAKEN_IN_KEY), readJson(storage, LIVE_LOOKS_KEY));
      } catch {
        return emptyStoredLooks();
      }
    },
    save(looks) {
      try {
        const own = splitThemes(looks.own.themes);
        const ownCss = splitCss(looks.own.themes, looks.own.cssFrom);
        const hub = looks.hub === null ? null : looksToStore(looks.hub);
        // JSON leaves out the one that is not there
        if (looks.own.live === undefined && hub?.live === undefined) storage.removeItem(LIVE_LOOKS_KEY);
        else storage.setItem(LIVE_LOOKS_KEY, JSON.stringify({ own: looks.own.live, hub: hub?.live }));
        const taken = { own: looks.own.takenIn ?? [], hub: hub?.takenIn ?? [] };
        if (taken.own.length + taken.hub.length === 0) storage.removeItem(TAKEN_IN_KEY);
        else storage.setItem(TAKEN_IN_KEY, JSON.stringify(taken));
        const css = { own: ownCss, hub: hub?.css ?? {} };
        if (Object.keys(css.own).length + Object.keys(css.hub).length === 0) storage.removeItem(CSS_LOOKS_KEY);
        else storage.setItem(CSS_LOOKS_KEY, JSON.stringify(css));
        // the whole themes first: a page that stops halfway leaves shadows that still have them
        const full = { own: own.full, hub: hub?.full ?? {} };
        if (Object.keys(full.own).length + Object.keys(full.hub).length === 0) storage.removeItem(FULL_LOOKS_KEY);
        else storage.setItem(FULL_LOOKS_KEY, JSON.stringify(full));
        const { cssFrom: _from, takenIn: _taken, live: _live, ...ownRest } = looks.own;
        storage.setItem(LOOKS_KEY, JSON.stringify({ ...looks, own: { ...ownRest, themes: own.shadows }, hub: hub?.doc ?? null }));
        return true;
      } catch {
        return false;
      }
    },
  };
}

function readJson(storage: SimpleStorage, key: string): unknown {
  try {
    return JSON.parse(storage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

const isText = (raw: unknown): raw is string => typeof raw === 'string';
const isVersioned = (raw: unknown): raw is ThemeCss => isRecord(raw) && isCssVersion(raw['version']) && isText(raw['text']);

/** What is noted of a theme under a key; undefined for nothing, or for what is not of its kind. */
function noted<T>(storage: SimpleStorage, key: string, id: string, isKind: (raw: unknown) => raw is T): T | undefined {
  const all = readJson(storage, key);
  const entry = isRecord(all) && Object.hasOwn(all, id) ? all[id] : undefined;
  return isKind(entry) ? entry : undefined;
}

/** Notes this of a theme under a key, or takes away what is noted of it (null); false when the browser refused. */
function note<T>(storage: SimpleStorage, key: string, id: string, value: T | null, isKind: (raw: unknown) => raw is T): boolean {
  const before = readJson(storage, key);
  const all: Record<string, T> = isRecord(before) ? Object.fromEntries(Object.entries(before).filter((entry): entry is [string, T] => isKind(entry[1]))) : {};
  if (value === null) delete all[id];
  else all[id] = value;
  try {
    storage.setItem(key, JSON.stringify(all));
    return true;
  } catch {
    return false;
  }
}

/** Whether this device allowed exactly this CSS of someone else in full, in this version of own CSS. */
export function allowedCss(storage: SimpleStorage, id: string, text: string, version: number): boolean {
  if (version === 1) return noted(storage, CSS_ALLOWED_KEY, id, isText) === text;
  const allowed = noted(storage, CSS_ALLOWED_2_KEY, id, isVersioned);
  return allowed?.text === text && allowed.version === version;
}

/** Allows this CSS of someone else, in this version, in full on this device, or no longer. */
export function allowCss(storage: SimpleStorage, id: string, text: string, on: boolean, version: number): boolean {
  if (version === 1) return note(storage, CSS_ALLOWED_KEY, id, on ? text : null, isText);
  return note(storage, CSS_ALLOWED_2_KEY, id, on ? { version, text } : null, isVersioned);
}

/** Whether exactly this CSS was written on this page away from home: the hub keeps it as someone else's, this page knows better. */
export const writtenCss = (storage: SimpleStorage, id: string, text: string): boolean => noted(storage, CSS_WRITTEN_KEY, id, isText) === text;

/** Notes that this CSS was written on this page away from home, or that the theme now has other CSS or CSS of someone else. */
export const noteWrittenCss = (storage: SimpleStorage, id: string, text: string, on: boolean): boolean => note(storage, CSS_WRITTEN_KEY, id, on ? text : null, isText);
