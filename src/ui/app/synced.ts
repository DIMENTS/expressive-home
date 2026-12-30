// A page with a key that is paired with the app on its hub, through the door of that app: the dashboards, the looks, the
// templates and the own widgets of the house come from the hub, at home and away; the key, the devices and controlling stay as they are.
import { cloudUrl, isHomeyId } from '../../homey/routes';
import { createDoorFiles } from '../../served/door-files';
import { createDoorLink, type DoorLink, type Mismatch } from '../../served/door-link';
import { createLooksSync } from '../../served/looks-sync';
import { createServedStore, type Refusal } from '../../served/store';
import type { FileSource } from '../../files/source';
import type { LooksDoc } from '../../theme/looks-doc';
import type { LookOp } from '../../theme/look-ops';
import { createServedTemplates } from '../../templates/library-source';
import type { TemplateLibrary } from '../../templates/source';
import { createServedWidgets, type WidgetLibrary } from '../../widgets/library-source';
import type { ConfigStore } from '../../storage/config';
import { openFileStore } from '../../storage/file-store';
import { RequestError } from '../../served/link';
import type { DoorCan } from '../../sync/protocol';
import { appWidgetCall, appWidgetRowOf, type AppWidgetRow } from '../../widgets/app-widget-link';
import type { LiveHandle, LiveListener } from '../../widgets/app-live';
import { createAwayLive, type AwayLive } from '../../widgets/away-live';
import { createDoorStores } from '../../widgets/store-hub';
import type { StoreTransport } from '../../widgets/stores';

/** Where this browser keeps its pairing with the app on a hub: one, with the hub it is for. */
export const AWAY_KEY = 'dashboard.away';
const TOKEN = /^[\w-]{20,100}$/;
const CODE = /^\d{8}$/;
const PATH = '/api/app/app.expressive.home/sync';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type AwayPairResult = 'ok' | 'code' | 'locked' | 'full' | 'busy' | 'unreachable';

/** The pairing of this browser with the app on this hub; null for any other hub, or none. */
export function awayPairing(storage: Storage, homeyId: string | null): string | null {
  if (homeyId === null) return null;
  try {
    const kept: unknown = JSON.parse(storage.getItem(AWAY_KEY) ?? 'null');
    if (typeof kept !== 'object' || kept === null) return null;
    const { homeyId: id, token } = kept as Record<string, unknown>;
    return id === homeyId && typeof token === 'string' && TOKEN.test(token) ? token : null;
  } catch {
    return null;
  }
}

/** Keeps the pairing with the app on this hub, or (null) forgets it; one with another hub, that another page made since, stays. */
export function keepAwayPairing(storage: Storage, homeyId: string, token: string | null): void {
  try {
    if (token !== null) storage.setItem(AWAY_KEY, JSON.stringify({ homeyId, token }));
    else if (awayPairing(storage, homeyId) !== null) storage.removeItem(AWAY_KEY);
  } catch {
    // a browser that keeps nothing: the page pairs again next time
  }
}

/** Pairs this browser with the app on its hub, with a code for away made in the settings of the app; through the cloud. */
export async function pairAway(storage: Storage, fetch: (url: string, init?: RequestInit) => Promise<Response>, homeyId: string, code: string, name: string): Promise<AwayPairResult> {
  if (!CODE.test(code) || !isHomeyId(homeyId)) return 'code';
  try {
    const response = await fetch(`${cloudUrl(homeyId)}${PATH}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ call: 'pair', code, name }), credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
    });
    const answer: unknown = await response.json().catch(() => null);
    if (typeof answer !== 'object' || answer === null) return 'unreachable';
    const { token, error } = answer as Record<string, unknown>;
    if (typeof token === 'string' && TOKEN.test(token)) {
      keepAwayPairing(storage, homeyId, token);
      return 'ok';
    }
    return error === 'code' || error === 'locked' || error === 'full' || error === 'busy' ? error : 'unreachable';
  } catch {
    return 'unreachable';
  }
}

/** What the app needs of a page with a key that is paired with its hub. */
export interface Synced {
  /** The hub this page is paired with. */
  homeyId: string;
  configStore: ConfigStore;
  mayArrange(): boolean;
  /** Whether the dashboards that were read last from the settings are those that the hub has, and not the copy that is kept here. */
  givenByHub(): boolean;
  knownRole(): 'edit' | 'use' | null;
  widgets: WidgetLibrary;
  /** The templates of the house, through the door. */
  templates: TemplateLibrary;
  /** The files of the house, through the door; absent where this page does not get them. */
  files?: FileSource;
  /** What the widgets of the house keep, through the door. */
  stores: StoreTransport;
  sendLooks(ops: LookOp[]): void | Promise<boolean>;
  onLooks(listener: (doc: LooksDoc) => void): void;
  onLooksRefused(listener: () => void): void;
  onLooksTooBig(listener: () => void): void;
  onConflict(listener: () => void): void;
  onUnsaved(listener: () => void): void;
  /** The pairing was taken away on the hub: the copy here is its own from now on. */
  onUnpaired(listener: (by: 'hub' | 'here') => void): void;
  /** The hub will never take a change as it is: too big, another shape of the documents, or not one it can read. */
  onRefused(listener: (why: Refusal) => void): void;
  /** Whether the app on the hub keeps the documents in another shape, and which side is older; null when they agree. */
  mismatch(): Mismatch | null;
  /** Whether the hub answered the last look. */
  up(): boolean;
  /** Takes this device off the hub and forgets the pairing here. */
  unpair(): Promise<void>;
  /** The page may be closed, or closes: what waits to be saved on the hub goes now. */
  flush(closing?: boolean): void;
  /** What the door can do besides the documents; null while that is not known yet. */
  can(): readonly DoorCan[] | null;
  /** Hears when what the door can do changed. */
  onCan(listener: () => void): () => void;
  /**
   * Where the page of a widget of an app is: straight from the cloud of the hub, for this tile. `update` when the app on
   * the hub cannot pass on widgets yet, `wait` while that is not known; null when it is no widget of an app.
   */
  appPage(ref: string, instanceId: string): string | 'update' | 'wait' | null;
  /** What the hub says of one widget of an app, through the door. */
  appRow(ref: string): Promise<AppWidgetRow | undefined>;
  /** A request of such a widget to its own back end, through the door; null when it is refused. */
  appApi(ref: string, method: string, path: string, body: unknown): Promise<{ status: number; body: unknown } | null>;
  /** The live news of the app of such a widget, asked for through the door. */
  live(ref: string, listener: LiveListener): LiveHandle;
  /** The calendars, titles and times only; it fails with 426 when the app on the hub cannot give them yet. */
  readCalendar(): Promise<unknown>;
  /** Who is home, each a name and a word, for the Who's home widgets that stand; 426 when the app on the hub cannot give that yet. */
  readPeople(): Promise<unknown>;
  link: DoorLink;
}

const APP_REF = /^app:([a-z0-9][a-z0-9._-]{0,79})\/([a-z0-9][a-z0-9._-]{0,79})$/;
/** A calendar or Who's home just placed on this page may not be saved on the hub yet: the door is asked again after these waits. */
export const CALENDAR_AGAIN_MS = [2_000, 5_000] as const;
/** How long a page waits, once it is no longer paired, until nothing of the files of the house is left in its browser. */
const FORGET_MS = 2_000;
/** What a page says when the app on its hub is of before what it asks. */
const UPDATE = (): RequestError => new RequestError(426, { error: 'update' });

const statusOf = (error: unknown): number | null => {
  const { statusCode, status } = (typeof error === 'object' && error !== null ? error : {}) as { statusCode?: unknown; status?: unknown };
  return typeof statusCode === 'number' ? statusCode : typeof status === 'number' ? status : null;
};

/** Something the key of this browser reads, and whether it has the right to. */
interface KeyRead { may(): boolean; read(): Promise<unknown> }

/**
 * Who is home on a page paired with the app on its hub: with the key of this browser when it has the right and its library
 * can read users, else through the door. A hub out of reach is no reason to ask the door.
 */
export async function peopleAway(key: KeyRead, door: () => Promise<unknown>): Promise<unknown> {
  if (key.may()) {
    try {
      return await key.read();
    } catch (error) {
      if (statusOf(error) !== 403 && statusOf(error) !== 404) throw error;
    }
  }
  return door();
}

/** Moods, Logic and the timeline never go through the door: without the right of the key they are only to be seen at home. */
export async function homeOnly(key: KeyRead): Promise<unknown> {
  const none = (): RequestError => new RequestError(404, { error: 'home-only' });
  if (!key.may()) throw none();
  try {
    return await key.read();
  } catch (error) {
    throw statusOf(error) === 403 ? none() : error;
  }
}

/** What this tab is called at the door: random, and without a secure context, so no randomUUID. */
function pageName(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** The parts of a page with a key that come from the app on its hub, through its door. */
export function createSynced(storage: Storage, homeyId: string, deps: {
  fetch(url: string, init?: RequestInit): Promise<Response>;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  now(): number;
}): Synced {
  const link = createDoorLink({
    fetch: deps.fetch,
    // always through the cloud: at home that answers in a fifth of a second too, and the page needs no permission for the local network
    base: () => (isHomeyId(homeyId) ? cloudUrl(homeyId) : null),
    token: () => awayPairing(storage, homeyId),
    keepToken: (token) => keepAwayPairing(storage, homeyId, token),
    setTimeout: deps.setTimeout, clearTimeout: deps.clearTimeout, now: deps.now,
  });
  const served = createServedStore(storage, link, { key: { paired: () => awayPairing(storage, homeyId) !== null, forgetPairing: () => keepAwayPairing(storage, homeyId, null) } });
  let lastLooks: LooksDoc | null = null;
  let onLooks: (doc: LooksDoc) => void = () => {};
  let onRefused: () => void = () => {};
  let onTooBig: () => void = () => {};
  const looks = createLooksSync({
    link: link as unknown as Parameters<typeof createLooksSync>[0]['link'],
    adopt: (doc) => { lastLooks = doc; onLooks(doc); },
    refused: () => onRefused(),
    tooBig: () => onTooBig(),
    away: true,
    setTimeout: deps.setTimeout, clearTimeout: deps.clearTimeout,
  });
  const files = createDoorFiles({ link, shelf: openFileStore(storage).away, homeyId, urls: URL });
  const templates = createServedTemplates(link, storage, { away: true, target: typeof window === 'undefined' ? undefined : window });
  /** Takes the files of the house out of this browser; one that does not answer is emptied at the next start. */
  const forgotten = (): Promise<void> => Promise.race([files.forget(), new Promise<void>((done) => { deps.setTimeout(done, FORGET_MS); })]);
  /** What the widgets of apps say of themselves, asked once a page as at home; what the door could not say is asked again. */
  const rows = new Map<string, Promise<AppWidgetRow | undefined>>();
  let live: AwayLive | null = null;
  const away = (): AwayLive => (live ??= createAwayLive({
    page: pageName(),
    ask: (body) => link.call('app-news', body),
    visible: () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
    onVisible: (fn) => {
      if (typeof document === 'undefined') return () => {};
      const seen = (): void => { if (document.visibilityState !== 'hidden') fn(); };
      document.addEventListener('visibilitychange', seen);
      return () => document.removeEventListener('visibilitychange', seen);
    },
    setTimeout: deps.setTimeout, clearTimeout: deps.clearTimeout, now: deps.now, random: () => Math.random(),
  }));
  /**
   * What the door gives of a widget that stands; asked again a little later when it has none yet, as it may just be placed
   * here. Who is home that the hub does not know of, also then, is only to be seen at home.
   */
  async function widgetRead(call: 'calendar' | 'people'): Promise<unknown> {
    await link.whenUp();
    for (const again of [...CALENDAR_AGAIN_MS, null]) {
      const can = link.can();
      if (can !== null && !can.includes(call)) throw UPDATE();
      try {
        return (await link.call(call, {}))[call] ?? null;
      } catch (error) {
        // a door that has not said what it can, and does not know the question, is of before
        if (can === null && error instanceof RequestError && error.status === 400) throw UPDATE();
        const none = error instanceof RequestError && error.status === 404 && (error.body as { error?: unknown } | null)?.error === 'none';
        if (!none) throw error;
        if (again === null) throw call === 'people' ? new RequestError(404, { error: 'home-only' }) : error;
        await new Promise<void>((done) => { deps.setTimeout(done, again); });
      }
    }
    return null;
  }
  const release = link.hold();
  // a page that opens out of sight does not look until it is seen
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') link.sleep();
  return {
    homeyId,
    configStore: served.store,
    mayArrange: () => served.mayArrange(),
    givenByHub: () => served.givenByHub(),
    knownRole: () => served.knownRole(),
    widgets: createServedWidgets(link),
    templates,
    files,
    stores: createDoorStores(link),
    sendLooks: (ops) => looks.send(ops),
    onLooks: (listener) => { onLooks = listener; if (lastLooks) listener(lastLooks); },
    onLooksRefused: (listener) => { onRefused = listener; },
    onLooksTooBig: (listener) => { onTooBig = listener; },
    onConflict: (listener) => served.onConflict(listener),
    onUnsaved: (listener) => served.onUnsaved(listener),
    // whoever hears of it starts the page anew, and then nothing would take them away any more
    onUnpaired: (listener) => served.onUnpaired((by) => { void forgotten().then(() => listener(by)); }),
    onRefused: (listener) => served.onRefused(listener),
    mismatch: () => link.mismatch(),
    up: () => link.up(),
    can: () => link.can(),
    onCan: (listener) => link.onCan(listener),
    appPage(ref, instanceId) {
      const can = link.can();
      if (can === null) return 'wait';
      if (!can.includes('app-widgets')) return 'update';
      const named = APP_REF.exec(ref);
      if (!named || !isHomeyId(homeyId)) return null;
      const address = new URL(`${cloudUrl(homeyId)}/app/${named[1]}/widgets/${named[2]}/index.html`);
      // Homey's own script reads the id of the widget from the address
      address.searchParams.set('widgetInstanceId', instanceId);
      return address.href;
    },
    appRow(ref) {
      const kept = rows.get(ref);
      if (kept) return kept;
      const asked = link.call('app-widget', { ref }).then((answer) => appWidgetRowOf(answer['row']) ?? undefined, () => undefined);
      rows.set(ref, asked);
      void asked.then((row) => { if (row === undefined && rows.get(ref) === asked) rows.delete(ref); });
      return asked;
    },
    appApi: (ref, method, path, body) => appWidgetCall((asked, how, route, sent) => link.call('app-widget-api', { ref: asked, method: how, route, body: sent }), ref, method, path, body),
    live: (ref, listener) => away().listen(ref, listener),
    readCalendar: () => widgetRead('calendar'),
    readPeople: () => widgetRead('people'),
    flush: (closing = false) => served.flush(closing),
    async unpair() {
      // from here on it is no news that the pairing ended
      release();
      // a hub that cannot be reached now keeps the device in its list; the owner can take it away there
      await link.request('POST', 'api/unpair', {}).catch(() => {});
      keepAwayPairing(storage, homeyId, null);
      templates.forget();
      await forgotten();
    },
    link,
  };
}
