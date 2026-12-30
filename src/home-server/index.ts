import { createHash, randomBytes, randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { createHomeyApiClient, type HomeyApiLib } from '../homey/api-client';
import type { HomeyClient } from '../homey/client';
import { BUTTON_CARD } from '../homey/buttons';
import { isHomeyId } from '../homey/routes';
import { createButtons, type ButtonCard } from './buttons';
import { anyCamera } from '../controls/camera';
import { createCameras } from './cameras';
import { createFlowKey, type FlowKeyResult, type FlowKeyState } from './flow-key';
import { createHubLink, withoutSecrets } from './hub-link';
import { createRecorder, type SdkInsights } from './recorder';
import { pickHero } from '../dashboard/hero';
import type { CapRef } from '../dashboard/types';
import { createNight, type NightWord } from './night';
import { createPairing, type CodeState, type OpenCode, type PairedDevice, type Role, type Slot } from './pairing';
import { qrCode } from './qr';
import { createHomeServer, isLocalHost } from './server';
import { boardChoices, cameraChoices, tabletChoices, type FlowChoice } from './wall-choices';
import type { WallAction, WallResult } from './wall-tablets';
import { heldByWidgets } from '../files/held';
import { createSharedFiles } from './files';
import { createSharedLayouts } from './shared-layouts';
import { createSharedLooks, type ThemeChoice } from './shared-looks';
import { looksFromStore, looksToStore } from '../theme/full-themes';
import { createDocuments } from './documents';
import { createDoor } from './door';
import { createSharedTemplates } from './shared-templates';
import { createSharedWidgets } from './shared-widgets';
import type { TemplateShelf } from '../templates/kept';
import { usedByTiles } from '../templates/library';
import { lookMark } from '../theme/look-mark';
import { createUserdata } from './userdata';
import { createWidgetStores } from './widget-stores';
import { apiPath, createAppWidgets } from './app-widgets';
import { createCalendars, placedCalendar } from './calendars';
import { createHubLive, listedFrom, placedAppWidgets, type LiveSession, type LiveState } from './app-live';
import type { ModePreference } from '../theme/types';
import type { HomeySnapshot } from '../homey/types';
import type { HubLayout } from '../layout/types';
import '../i18n/english';
import { createTranslate, type Language } from '../i18n';
import { placedStores, storeRights } from '../widgets/stores';

/** The part of `this.homey` of the Homey Apps SDK that the app uses. */
export interface HomeySdk {
  version: string;
  settings: { get(key: string): unknown; set(key: string, value: unknown): void; unset(key: string): void };
  api: { getOwnerApiToken(): Promise<string>; getLocalUrl(): Promise<string> };
  cloud: { getHomeyId(): Promise<string>; getLocalAddress(): Promise<string> };
  flow?: { getTriggerCard(id: string): ButtonCard };
  i18n?: { getLanguage(): string };
  /** The time zone the owner set for the hub; an app itself runs in UTC. */
  clock?: { getTimezone(): string };
  insights?: SdkInsights;
}

export interface StartOptions {
  homey: HomeySdk;
  /** From the package homey-api; not needed with an own `createClient` (in tests). */
  HomeyAPIV3Local?: HomeyApiLib['HomeyAPIV3Local'];
  createClient?(): Promise<HomeyClient>;
  /** The folder with the files of the dashboard. */
  folder: string;
  /** The folder for what the house itself adds, such as photos; without one it cannot. */
  userdata?: string;
  port: number;
  /** How long the hub may take to answer a request with the key for flows. */
  hubTimeout?: number;
  /** How long the hub may take to tell its address. */
  addressTimeout?: number;
  log?(message: string): void;
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};
const KEYS = { calendars: 'calendars', recording: 'recordedHistory', record: 'recordHistory', devices: 'pairedDevices', layouts: 'sharedLayouts', looks: 'sharedLooks', looksFull: 'sharedLooksFull', looksCss: 'sharedLooksCss', looksTakenIn: 'sharedLooksTakenIn', looksLive: 'sharedLooksLive', widgets: 'sharedWidgets', homeyId: 'homeyId', night: 'wallNight', flowKey: 'flowKey', address: 'homeAddress', buttons: 'dashboardButtons', layoutsKept: 'sharedLayoutsKept', layoutsPanels: 'sharedLayoutsPanels', widgetsKept: 'sharedWidgetsKept', files: 'sharedFiles', filesKey: 'filesKey', stores: 'widgetStores', templates: 'sharedTemplates', looksTemplates: 'sharedLooksTemplates' } as const;
const HUB_MS = 10_000;
/** What only happens after this long keeps no app alive that has nothing else to do. */
const LONG_MS = 3_600_000;
/** The settings do not wait longer than this for the address of the hub. */
export const ADDRESS_MS = 3000;
/** Stands in for the address of the hub: the client checks its shape, and the library gets the real one. */
const OWN_ADDRESS = '127.0.0.1';

/**
 * A copy of what an app of before does not know, for who goes back to one. It is never in the way of what it is a copy of:
 * one that cannot be kept is taken away, as an old one would bring back what is long gone.
 */
function copyUnder(homey: HomeySdk, key: string, log?: (message: string) => void) {
  const attempt = (act: () => unknown): unknown => {
    try {
      return act();
    } catch {
      log?.(`The copy ${key} cannot be read or kept now; going back to an app of before can lose what is new`);
      return undefined;
    }
  };
  const drop = (): unknown => attempt(() => homey.settings.unset(key));
  return {
    load: (): unknown => attempt(() => homey.settings.get(key)),
    save(copy: unknown): void {
      if (copy === null) { drop(); return; }
      if (attempt(() => { homey.settings.set(key, copy); return true; }) !== true) drop();
    },
  };
}

/** One of the two keys of the templates. */
function shelfUnder(homey: HomeySdk, key: string): TemplateShelf {
  const put = (value: unknown): void => {
    if (value === undefined || value === null) homey.settings.unset(key);
    else homey.settings.set(key, value);
  };
  return {
    load: () => homey.settings.get(key),
    save(value) {
      const was = homey.settings.get(key);
      put(value);
      return () => put(was);
    },
  };
}

/** Files of one folder, never outside it. */
export function filesOf(folder: string) {
  const root = normalize(folder + sep);
  return async (path: string): Promise<{ body: Uint8Array; type: string } | null> => {
    const type = TYPES[extname(path).toLowerCase()];
    const full = normalize(join(root, path));
    if (!type || !full.startsWith(root)) return null;
    try {
      return { body: await readFile(full), type };
    } catch {
      return null;
    }
  };
}

/** The client of the web app, over the local address and with the token of the app itself (homey-api, createAppAPI). */
export async function createOwnClient(homey: HomeySdk, HomeyAPIV3Local: HomeyApiLib['HomeyAPIV3Local'], homeyId: string, log?: (message: string) => void): Promise<HomeyClient> {
  const token = await homey.api.getOwnerApiToken();
  const baseUrl = await homey.api.getLocalUrl();
  log?.(`Connecting to the hub over ${withoutSecrets(new Error(baseUrl))}`);
  class OwnApi {
    constructor(options: ConstructorParameters<HomeyApiLib['HomeyAPIV3Local']>[0]) {
      return new HomeyAPIV3Local({ ...options, token, baseUrl, properties: { id: homeyId, softwareVersion: homey.version } });
    }
  }
  // the hub is this very machine: the ping that chooses a route always finds it
  const ping = async (): Promise<Response> => new Response('', { status: 200, headers: { 'X-Homey-ID': homeyId, 'X-Homey-Version': homey.version } });
  return createHomeyApiClient({ HomeyAPIV3Local: OwnApi as unknown as HomeyApiLib['HomeyAPIV3Local'] }, { homeyId, localAddress: OWN_ADDRESS, apiKey: token }, {
    fetch: ping as typeof fetch,
    setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
    addOnlineListener: () => () => {}, now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    onFailure: (error) => log?.(`The hub said: ${withoutSecrets(error).replaceAll(token, '…')}`),
  });
}

/** The language of the hub, for what it shows itself: Dutch, or else English. */
function hubLanguage(homey: HomeySdk): Language {
  try {
    return homey.i18n?.getLanguage() === 'nl' ? 'nl' : 'en';
  } catch {
    return 'en';
  }
}

/** The id of the hub as it was kept. */
function keptHomeyId(homey: HomeySdk): string | null {
  const stored = homey.settings.get(KEYS.homeyId);
  return typeof stored === 'string' && isHomeyId(stored) ? stored : null;
}

/** The id of the hub; kept, so it is known without internet too. */
async function readHomeyId(homey: HomeySdk): Promise<string | null> {
  const stored = keptHomeyId(homey);
  try {
    const id = await homey.cloud.getHomeyId();
    if (isHomeyId(id)) {
      if (id !== stored) homey.settings.set(KEYS.homeyId, id);
      return id;
    }
  } catch {
    // without internet: the one that was kept
  }
  return stored;
}

/** The words of the values a hero records, as Insights shows them. */
const RECORDED_WORDS = { solar: 'hero.solar', consumption: 'hero.consumption', shore: 'hero.shore' } as const;

/** The values the heroes show, in the order in which they count: the automatic one, then each dashboard's own. */
export function heroValues(layout: HubLayout | null, snapshot: HomeySnapshot | null): CapRef[] {
  const refs: CapRef[] = [];
  const hero = snapshot ? pickHero(snapshot) : null;
  if (hero) refs.push(hero.primary, ...hero.stats.flatMap((stat) => ('ref' in stat ? [stat.ref] : [])));
  for (const dashboard of layout?.dashboards ?? []) {
    for (const section of dashboard.sections ?? []) {
      const own = section.hero;
      if (!own) continue;
      refs.push(own.main, ...(own.line ? [own.line] : []), ...own.stats.flatMap((stat) => ('net' in stat ? [] : [stat])));
    }
  }
  return refs;
}

/** "Expressive Home: Zon": the word of its role in the automatic hero, else the name of the value; never a device's name. */
export function recordedTitle(ref: CapRef, snapshot: HomeySnapshot | null): Record<string, string> {
  const hero = snapshot ? pickHero(snapshot) : null;
  const stat = hero?.stats.find((one) => 'ref' in one && one.ref.deviceId === ref.deviceId && one.ref.capabilityId === ref.capabilityId);
  const role = stat && stat.role !== 'net' && stat.role !== 'value' ? stat.role : null;
  const title = snapshot?.devices[ref.deviceId]?.capabilities[ref.capabilityId]?.title ?? ref.capabilityId;
  const [en, nl] = [createTranslate('en'), createTranslate('nl')];
  return { en: `Expressive Home: ${role ? en(RECORDED_WORDS[role]) : title}`, nl: `Expressive Home: ${role ? nl(RECORDED_WORDS[role]) : title}` };
}

/** What the settings show for another device. */
export interface ShownCode extends OpenCode { address: string | null; link: string | null; qr: string[] | null }

/** A hub that did not tell its address is asked again after this many times the time it may take. */
const ASK_AGAIN = 10;

/** The address of the hub on the own network; the last one that is known when the hub does not tell it in time. */
function addressOf(homey: HomeySdk, ms: number): () => Promise<string | null> {
  const own = (value: unknown): string | null => (typeof value === 'string' && /^\d+(?:\.\d+){3}$/.test(value) && isLocalHost(value) ? value : null);
  let known = own(homey.settings.get(KEYS.address));
  let asking: { at: number; answer: Promise<void> } | null = null;
  async function ask(): Promise<void> {
    try {
      const found = own((await homey.cloud.getLocalAddress()).split(':')[0]);
      if (found !== null && found !== known) homey.settings.set(KEYS.address, found);
      known = found ?? known;
    } catch {
      // the last one that is known
    }
  }
  return async () => {
    const now = Date.now();
    if (!asking || Math.abs(now - asking.at) > ms * ASK_AGAIN) {
      const mine = { at: now, answer: ask() };
      asking = mine;
      void mine.answer.then(() => { if (asking === mine) asking = null; });
    }
    // nobody waits for the same silence twice
    const left = ms - (now - asking.at);
    if (left <= 0) return known;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([asking.answer, new Promise<void>((done) => { timer = setTimeout(done, left); })]);
    clearTimeout(timer);
    return known;
  };
}

/** The flow card of the buttons; null when the app does not have it. */
function buttonCard(homey: HomeySdk): ButtonCard | null {
  try {
    return homey.flow?.getTriggerCard(BUTTON_CARD) ?? null;
  } catch {
    return null;
  }
}

/** Starts everything the app on the hub does; what it gives back is for the settings of the app and for stopping it. */
export async function startHomeServer(options: StartOptions) {
  const { homey, log } = options;
  // without internet the SDK can keep one waiting: nothing here waits for it
  let homeyId = keptHomeyId(homey);
  void readHomeyId(homey).then((id) => { homeyId = id ?? homeyId; });
  const pairing = createPairing({
    load: () => homey.settings.get(KEYS.devices),
    save: (devices) => homey.settings.set(KEYS.devices, devices),
    now: () => Date.now(),
    token: () => randomBytes(32).toString('base64url'),
    code: () => String(randomInt(1_000_000)).padStart(6, '0'),
    awayCode: () => String(randomInt(100_000_000)).padStart(8, '0'),
    fingerprint: (token) => createHash('sha256').update(token).digest('hex'),
  });
  const layouts = createSharedLayouts({ load: () => homey.settings.get(KEYS.layouts), save: (doc) => homey.settings.set(KEYS.layouts, doc), kept: copyUnder(homey, KEYS.layoutsKept, log), panels: copyUnder(homey, KEYS.layoutsPanels, log) });
  // whole themes of format 2 apart, with a shadow in the place a hub of 1.1 reads, and the CSS, the themes taken in from
  // someone else and what follows something apart again: going back loses nothing
  const looks = createSharedLooks({
    load: () => looksFromStore(homey.settings.get(KEYS.looks), homey.settings.get(KEYS.looksFull), homey.settings.get(KEYS.looksCss), homey.settings.get(KEYS.looksTakenIn), homey.settings.get(KEYS.looksLive)),
    save: (doc) => {
      const stored = looksToStore(doc);
      // what an older version cannot read first: an app that stops halfway leaves shadows that still have it
      if (stored.live) homey.settings.set(KEYS.looksLive, stored.live);
      else homey.settings.unset(KEYS.looksLive);
      homey.settings.set(KEYS.looksTakenIn, stored.takenIn);
      homey.settings.set(KEYS.looksCss, stored.css);
      homey.settings.set(KEYS.looksFull, stored.full);
      homey.settings.set(KEYS.looks, stored.doc);
    },
  });
  const widgets = createSharedWidgets({ load: () => homey.settings.get(KEYS.widgets), save: (doc) => homey.settings.set(KEYS.widgets, doc), kept: copyUnder(homey, KEYS.widgetsKept, log) });
  const templates = createSharedTemplates({
    library: shelfUnder(homey, KEYS.templates), chosen: shelfUnder(homey, KEYS.looksTemplates), themes: () => looks.get().themes.map(({ id }) => id),
    lookOf(theme) {
      const file = looks.get().themes.find(({ id }) => id === theme);
      return file ? lookMark(file) : null;
    },
    used: () => usedByTiles(Object.values(layouts.get().layouts)),
  });
  const userdata = options.userdata === undefined ? null : createUserdata({
    folder: options.userdata, load: () => homey.settings.get(KEYS.filesKey), save: (key) => homey.settings.set(KEYS.filesKey, key), random: randomBytes, log,
  });
  const library = userdata && createSharedFiles({
    load: () => homey.settings.get(KEYS.files), save: (doc) => homey.settings.set(KEYS.files, doc), userdata, now: () => Date.now(), random: randomBytes,
    held: () => heldByWidgets(Object.values(layouts.get().layouts)),
    setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>), log,
  });
  // before anybody can ask for them; without a folder that can be written in everything else is there all the same
  const files = library && await library.ready() ? library : null;
  if (!files) library?.stop();
  const night = createNight({ load: () => homey.settings.get(KEYS.night), save: (value) => homey.settings.set(KEYS.night, value), now: () => Date.now() });
  const ownAddress = addressOf(homey, options.addressTimeout ?? ADDRESS_MS);
  let localUrl: string | null = null;
  const flowKey = createFlowKey({
    load: () => homey.settings.get(KEYS.flowKey), save: (value) => homey.settings.set(KEYS.flowKey, value),
    request: async (method, path, key, sent) => {
      const signal = AbortSignal.timeout(options.hubTimeout ?? HUB_MS);
      const late = new Promise<never>((_done, fail) => { signal.addEventListener('abort', () => fail(new Error('The hub is slow')), { once: true }); });
      // the time goes on after an answer: then nobody waits for it
      late.catch(() => {});
      const base = localUrl ?? await Promise.race([homey.api.getLocalUrl(), late]);
      localUrl = null;
      // never on to another address: the key is for this hub only
      const response = await fetch(`${base}${path}`, {
        method, redirect: 'error', ...(method === 'POST' || method === 'PUT' ? { body: JSON.stringify(sent ?? {}) } : {}), signal,
        headers: { authorization: `Bearer ${key}`, ...(method === 'POST' || method === 'PUT' ? { 'content-type': 'application/json' } : {}), ...(homeyId === null ? {} : { 'x-homey-id': homeyId }) },
      });
      const text = await response.text();
      localUrl = base;
      let body: unknown = null;
      try {
        body = JSON.parse(text);
      } catch {
        // not JSON
      }
      return { status: response.status, body };
    },
  });
  // the page names its files by what is in them: another page is another version
  const build = await readFile(join(options.folder, 'index.html')).then((page) => createHash('sha256').update(page).digest('hex').slice(0, 16), () => '');
  const hub = createHubLink({
    createClient: async () => {
      if (options.createClient) return options.createClient();
      homeyId ??= await readHomeyId(homey);
      if (homeyId === null || !options.HomeyAPIV3Local) throw new Error('The id of the hub is not known yet');
      return createOwnClient(homey, options.HomeyAPIV3Local, homeyId, log);
    },
    setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>), now: () => Date.now(), log,
  });
  const buttons = createButtons({
    load: () => homey.settings.get(KEYS.buttons), save: (names) => homey.settings.set(KEYS.buttons, names), card: buttonCard(homey), flows: () => hub.snapshot()?.flows ?? [], updated: () => { void hub.refresh(0); },
    setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>), now: () => Date.now(),
  });
  const appWidgets = createAppWidgets({
    keyRequest: (method, path, body) => flowKey.wideRequest(method, path, body),
    fetchFile: async (path) => {
      const base = await homey.api.getLocalUrl();
      // the files of a widget are on the hub's web server without a key; never on to another address
      const response = await fetch(`${base}${path}`, { redirect: 'error', signal: AbortSignal.timeout(options.hubTimeout ?? HUB_MS) });
      return { status: response.status, type: response.headers.get('content-type') ?? 'application/octet-stream', body: new Uint8Array(await response.arrayBuffer()) };
    },
  });
  const appLive = createHubLive({
    hasKey: () => flowKey.state() === 'wide',
    open: async () => {
      const Api = options.HomeyAPIV3Local;
      if (!Api) return null;
      homeyId ??= await readHomeyId(homey);
      const id = homeyId;
      if (id === null) throw new Error('The id of the hub is not known yet');
      const baseUrl = await homey.api.getLocalUrl();
      // the key goes only into the library, for this hub's own address
      return flowKey.wideSession((key) => new Api({ token: key, baseUrl, strategy: [], properties: { id, softwareVersion: homey.version }, debug: () => {} }) as unknown as LiveSession);
    },
    listed: async () => listedFrom(await flowKey.wideRequest('GET', '/api/manager/dashboards/appwidget').catch(() => null)),
    placed: () => placedAppWidgets(layouts.get()),
    setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>), now: () => Date.now(), log,
  });
  const timeZone = (): string => {
    try {
      return homey.clock?.getTimezone() || 'UTC';
    } catch {
      return 'UTC';
    }
  };
  const calendars = createCalendars({
    load: () => homey.settings.get(KEYS.calendars), save: (value) => homey.settings.set(KEYS.calendars, value),
    placed: () => placedCalendar(layouts.get()), timeZone, now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    // the hub says whether an app is there; a device of it says so too
    appInstalled: async (app) => (await hub.appInstalled(app)) || Object.values(hub.snapshot()?.devices ?? {}).some((d) => d.driverId?.includes(app) === true),
    appApi: async (app, widget, method, route) => {
      const where = apiPath(app, widget, method, route);
      return where && flowKey.state() === 'wide' ? flowKey.wideRequest(method, where) : null;
    },
    log,
  });
  const hubId = (): string | null => homeyId ?? hub.snapshot()?.homeyId ?? null;
  const widgetStores = userdata && createWidgetStores({
    load: () => homey.settings.get(KEYS.stores), save: (index) => homey.settings.set(KEYS.stores, index), boot: randomBytes(6).toString('hex'), disk: userdata,
    placed: () => placedStores(layouts.get().layouts[hubId() ?? '']), rights: (widget) => storeRights(widget, widgets.get().widgets), now: () => Date.now(),
    setTimeout: (fn, ms) => {
      const timer = setTimeout(fn, ms);
      if (ms > LONG_MS) timer.unref();
      return timer;
    },
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>), log,
  });
  // as with the files: known before anybody can ask
  const stores = widgetStores && await widgetStores.ready ? widgetStores : null;
  // the door for a device away from home: the same documents, pairing, widgets of apps, calendars, who is home and what widgets keep, through the cloud
  const door = createDoor({
    pairing, documents: createDocuments({ layouts, looks, widgets, templates, ...(files ? { files } : {}) }), ...(files ? { files } : {}), ...(stores ? { stores } : {}),
    now: () => Date.now(), boot: randomBytes(6).toString('hex'), appWidgets, appLive, calendars,
    people: { homeyId: hubId, read: () => hub.readPeople() },
    setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  });
  const cameras = createCameras({
    getLocalUrl: () => homey.api.getLocalUrl(),
    getToken: () => homey.api.getOwnerApiToken(),
    resolveUrl: (deviceId, imageId) => hub.cameraImageUrl(deviceId, imageId),
    now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    log,
  });
  const http = createHomeServer({
    timeZone, ...(files ? { files } : {}), ...(stores ? { stores } : {}),
    appWidgets, appLive, calendars, cameras, pairing, layouts, looks, widgets, templates, night, flowKey, buttons, build: () => build, hub, file: filesOf(options.folder), homeyId: hubId,
    setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>), log,
  });
  await new Promise<void>((done, fail) => {
    http.server.once('error', fail);
    // the own network is IPv4: an address of IPv6 can be one on the internet
    http.server.listen(options.port, '0.0.0.0', () => {
      http.server.off('error', fail);
      http.server.on('error', (error) => log?.(`Server: ${error.message}`));
      done();
    });
  });
  const recorder = createRecorder({
    insights: homey.insights,
    wanted: () => heroValues(layouts.get().layouts[homeyId ?? ''] ?? null, hub.snapshot()),
    value: (ref) => hub.snapshot()?.devices[ref.deviceId]?.capabilities[ref.capabilityId]?.value,
    kept: () => hub.listHistory([]),
    title: (ref) => recordedTitle(ref, hub.snapshot()),
    load: () => homey.settings.get(KEYS.recording), save: (state) => homey.settings.set(KEYS.recording, state),
    enabled: () => homey.settings.get(KEYS.record) !== false,
    now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>), log,
  });
  const stopObserving = hub.subscribe((event) => {
    if (event.type === 'capability') recorder.observe(event.deviceId, event.capabilityId, event.value);
    if (event.type === 'reset') void recorder.refresh();
  });
  // a calendar widget that is placed: its calendars are fetched now, not at the next round
  let calendarPlaced = placedCalendar(layouts.get());
  const stopLayouts = layouts.subscribe(() => {
    stores?.layoutsChanged();
    void recorder.refresh();
    const placed = placedCalendar(layouts.get());
    if (placed && !calendarPlaced) void calendars.refresh();
    calendarPlaced = placed;
  });
  const stopWidgets = widgets.subscribe(() => stores?.widgetsChanged());
  hub.start();
  void buttons.refresh();
  void recorder.start();
  calendars.start();

  const address = async (): Promise<string | null> => {
    const own = await ownAddress();
    return own === null ? null : `http://${own}:${options.port}`;
  };

  return {
    port: (): number => {
      const bound = http.server.address();
      return typeof bound === 'object' && bound !== null ? bound.port : options.port;
    },
    /** For the settings of the app. */
    newCode: (role: Role) => pairing.newCode(role),
    devices: (): PairedDevice[] => pairing.list(),
    /** Whether the hub has a camera, so the settings only ask for the right to view them where there are any. */
    hasCameras: (): boolean => anyCamera(hub.snapshot()?.devices ?? {}),
    removeDevice: (id: string): boolean => pairing.remove(id),
    renameDevice: (id: string, name: string): boolean => pairing.rename(id, name),
    /** For the flow cards of the wall tablets: what can be chosen while typing, and what a card has a tablet do. */
    wallTablets: (query: string): FlowChoice[] => tabletChoices(pairing.list(), query, createTranslate(hubLanguage(homey)), timeZone()),
    wallBoards: (query: string): FlowChoice[] => boardChoices(layouts.get().layouts[homeyId ?? ''] ?? null, hub.snapshot(), query, createTranslate(hubLanguage(homey))),
    wallCameras: (query: string): FlowChoice[] => cameraChoices(hub.snapshot(), query, createTranslate(hubLanguage(homey))),
    async wallSend(target: string, action: WallAction): Promise<WallResult> {
      const result = await http.wall.send(target, action);
      // never what a message says
      if (!result.ok) log?.(`A card for a wall tablet did not arrive: ${result.why}`);
      return result;
    },
    /** What is known of the key for flows; never the key itself. */
    flowKey: (): FlowKeyState => flowKey.state(),
    setFlowKey: (key: unknown): Promise<FlowKeyResult> => flowKey.set(key),
    removeFlowKey: (): void => flowKey.remove(),
    /** How the live news of apps for their widgets is doing, for the settings of the app. */
    appLive: (): LiveState => appLive.state(),
    /** The address to open on another device; null when the hub does not say. */
    address,
    /** The code to pair with, the address that brings it along, and the squares to scan. */
    async code(slot: Slot, role: Role | null, fresh: boolean): Promise<ShownCode> {
      const made = pairing.openCode(slot, role, fresh);
      const base = await address();
      const link = base === null ? null : `${base}/#pair=${made.code}`;
      return { ...made, address: base, link, qr: link === null ? null : qrCode(link) };
    },
    codes: (): Record<Slot, CodeState> => pairing.codes(),
    /** A new code for a phone away from home, and what became of it; never the code itself after it was shown. */
    awayCode: (role: Role | null): OpenCode => pairing.openAwayCode(role),
    awayCodes: () => pairing.awayCodes(),
    setRole: (id: string, role: Role): boolean => pairing.setRole(id, role),
    setCameras: (id: string, allowed: boolean): boolean => pairing.setCameras(id, allowed),
    /** The names of the buttons, for the settings of the app. */
    buttons: (): string[] => buttons.list().map((button) => button.name),
    connected: (): boolean => hub.route() !== null,
    /** A flow on the hub begins or ends the night of the wall tablets. */
    setNight: (on: boolean): void => night.set(on),
    /** The themes a flow card offers; false when a flow names one that is gone. */
    themeChoices: (query: string): ThemeChoice[] => looks.choices(query, hubLanguage(homey)),
    setHouseTheme: (id: string): boolean => looks.setHouseTheme(id),
    setHouseMode: (mode: ModePreference): void => looks.setHouseMode(mode),
    /** What the app may do with Insights, for the settings of the app: shapes, numbers and times only. */
    /** "Zelf opnemen wat Homey niet bijhoudt", for the settings of the app. */
    recording: (): boolean => homey.settings.get(KEYS.record) !== false,
    setRecording(on: boolean): void {
      homey.settings.set(KEYS.record, on);
      if (on) void recorder.start();
      else recorder.stop();
    },
    /** "Opname wissen": every log the app recorded goes; recording goes on when it is on. */
    async wipeRecording(): Promise<void> {
      recorder.stop();
      await recorder.wipe();
      if (homey.settings.get(KEYS.record) !== false) void recorder.start();
    },
    /** Every device back in Rustig, from the settings of the app; no template is drawn any more either. */
    resetLooks(): void {
      templates.pause();
      looks.reset();
    },
    night: (): NightWord | null => night.get(),
    build: (): string => build,
    /** The calendars for the settings of the app: names, colours and how they are doing; never a link. */
    calendars: () => calendars.list(),
    addCalendar: (link: unknown, name: unknown) => calendars.add(String(link ?? ''), String(name ?? '')),
    removeCalendar: (id: string) => calendars.remove(id),
    /** An answer of the door for a device away from home; never throws. */
    door: (body: unknown): Promise<Record<string, unknown>> => door.handle(body),
    /** The files of the house; null when there is no place to keep them. */
    files,
    async close(): Promise<void> {
      cameras.clear();
      recorder.stop();
      calendars.stop();
      files?.stop();
      stopObserving();
      stopLayouts();
      stopWidgets();
      hub.stop();
      await http.close();
      door.stop();
      appLive.stop();
      // nobody changes anything any more: what still waited is written
      await stores?.close();
    },
  };
}
