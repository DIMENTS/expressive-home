import { calendarView, type CalendarsRead } from './calendars';
import { cameraOf, withoutCameraDetails } from '../controls/camera';
import { parseCameraTimestamp } from '../controls/camera-image';
import { CameraError, type CameraService } from './cameras';
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { can, FEATURE_SCOPES, WIDGET_SCOPES } from '../homey/permissions';
import { isButton } from '../homey/buttons';
import type { HistoryPeriod, HistorySource } from '../homey/client';
import type { CapabilityValue, Flow, FlowAccess } from '../homey/types';
import { createHistoryCache } from './history-cache';
import type { Buttons } from './buttons';
import type { FlowKey } from './flow-key';
import { FRESH_MS, STRUCTURE_MS, withoutSecrets, type HubEvent, type HubLink } from './hub-link';
import type { Night } from './night';
import { canViewCameras, type PairedDevice, type Pairing } from './pairing';
import type { SharedLayouts } from './shared-layouts';
import type { SharedLooks } from './shared-looks';
import type { SharedTemplates } from './shared-templates';
import type { SharedWidgets } from './shared-widgets';
import type { AppWidgets } from './app-widgets';
import { parseWants, placedAppWidgets, type HubLive } from './app-live';
import { slimWeather } from '../widgets/weather';
import { moodPlaced, slimMoods, slimPeople, slimTimeline, slimVariables, variablePlaced } from './widget-reads';
import { moodGuards } from '../controls/mood-guards';
import { variableChange } from '../widgets/logic';
import { ENERGY_PERIODS, periodArgs, slimEnergy, type EnergyPeriod } from '../widgets/energy';
import { createDocuments, type Refusal } from './documents';
import { createWallTablets, knownBoard, type WallAction, type WallResult } from './wall-tablets';
import { cleanMessage } from '../wall/message';
import { DOOR_LIMITS, STORES_ASKED, type HomeCan } from '../sync/protocol';
import type { TemplatesDoc } from '../templates/types';
import { parseStoreOps } from '../widgets/stores';
import { parseStoreAsk, parseStoreAsks, parseStoreManage, type WidgetStores } from './widget-stores';
import { FILE_LIMITS } from '../files/limits';
import type { FilePart, FilesNo, StoredFile } from '../files/types';
import { typeOf, type SharedFiles } from './files';

export interface HomeServerDeps {
  pairing: Pairing;
  layouts: SharedLayouts;
  /** The house's theme, its themes and the dashboards with a theme of their own. */
  looks: SharedLooks;
  /** The own widgets of the house. */
  widgets: SharedWidgets;
  /** The templates of the house; absent where they are not kept. */
  templates?: SharedTemplates;
  /** Widgets of other apps on the hub, through this app; absent where it cannot be done. */
  appWidgets?: AppWidgets;
  /** The live news of those apps for their widgets; absent where it cannot be had. */
  appLive?: HubLive;
  /** The calendars the app reads for the calendar widget; the links stay inside, only appointments come out. */
  calendars?: { read(): CalendarsRead };
  /** The files of the house; absent where they cannot be kept. */
  files?: Pick<SharedFiles, 'view' | 'info' | 'piece' | 'add' | 'change' | 'revision' | 'subscribe'>;
  /** What widgets keep; absent where that cannot be kept. */
  stores?: Pick<WidgetStores, 'infos' | 'read' | 'write' | 'claim' | 'manage' | 'revision' | 'subscribe'>;
  /** Still camera image proxy; absent where cameras are disabled. */
  cameras?: CameraService;
  /** What a flow said of the night of the wall tablets. */
  night: Night;
  /** The key with which flows are started, when the app itself may not. */
  flowKey: FlowKey;
  /** The buttons that start a flow with the card of the app. */
  buttons: Buttons;
  /** The mark of this version of the dashboard; '' when it is not known. */
  build(): string;
  hub: HubLink;
  /** A file of the dashboard by its path from the root ("/index.html"), or null. */
  file(path: string): Promise<{ body: Uint8Array; type: string } | null>;
  /** The id of the hub, also before the hub was read. */
  homeyId(): string | null;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  /** The time zone of the hub, for the days of Homey Energy; UTC without it. */
  timeZone?(): string;
  /** The clock for how long history is kept; the system's without it. */
  now?(): number;
  log?(message: string): void;
}

/** How long the weather and a report of Homey Energy are kept before the hub is asked again. */
export const READ_KEPT_MS = {
  weather: 10 * 60_000, day: 5 * 60_000, week: 30 * 60_000, month: 30 * 60_000,
  moods: 30_000, people: 30_000, variables: 10_000, timeline: 10_000,
} as const;
/** How many variables one device may change in a while. */
export const LOGIC_MOST = 5;
export const LOGIC_WINDOW_MS = 10_000;

/** The periods a page may ask history for, and the changes of on and off. */
const PERIODS: readonly string[] = ['lastHour', 'today', 'last24Hours', 'last7Days', 'last31Days', 'year'];
/** The list of logs changes seldom: it is read again after this long. */
const SOURCES_MS = 60_000;

/** A sign of life on every open stream, so a browser notices a connection that silently went. */
export const PING_MS = 20_000;
export const COOKIE = 'mh_device';
const COOKIE_SECONDS = 400 * 24 * 3600;
const SMALL_BODY = 8 * 1024;
/** Twelve widgets at their largest, with room for the escaping of JSON. */
const WIDGETS_BODY = 3 * 1024 * 1024;
/** The page of the frame an own widget runs in: only in a frame of this server, and always sandboxed. */
export const WIDGET_FRAME_PATH = '/widget-frame.html';
/** Where the files of a widget of another app are passed on. */
export const APP_WIDGET_PREFIX = '/app-widget/';
/**
 * What a page of a widget of another app may: the files of this server (named by its address: the sandbox gives the
 * page no origin of its own), its inline code, no network, never without the sandbox.
 */
export const appWidgetPolicy = (host: string): string => {
  const own = `http://${host}`;
  return `sandbox allow-scripts; default-src ${own} 'unsafe-inline' 'unsafe-eval' data: blob:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
};
/** The files Homey adds to the page of every widget, passed on from the hub at their own paths. */
const isHomeyWidgetFile = (path: string): boolean => path === '/js/crossframe.js' || path.startsWith('/widgets/');
/** A layout of a few large dashboards; far more than any home has. */
const LAYOUT_BODY = 4 * 1024 * 1024;
/** A few themes at their largest. */
const LOOKS_BODY = 512 * 1024;
/** All templates of a house at once, as at the door. */
const TEMPLATES_BODY = DOOR_LIMITS.templates;
/** Twenty widgets of apps with fifty long names each. */
const APP_LIVE_BODY = 128 * 1024;
/** The largest font with nothing beside it, or the largest photo with its small version and its light map, as text. */
const FILE_BODY = 3 * 1024 * 1024;
/** As many changes of files as one question may hold, with the longest names. */
const FILES_OPS_BODY = 128 * 1024;
/** All that one widget may keep, a few times over. */
const STORES_BODY = 512 * 1024;
/** How often a device may change one store: so many times on end, and once more after every so many milliseconds. */
const STORE_CHANGES = 20;
const STORE_CHANGE_MS = 1000;
/** Each file that is being added stands whole in memory. */
const ADDING_MOST = 2;
/** Where the contents of a file are. */
const FILE_PREFIX = '/api/file/';
/** What a browser says it asks for when it opens something as a page. */
const OPENED: readonly unknown[] = ['document', 'iframe', 'frame', 'object', 'embed'];
/** The status of each reason why nothing was added or changed. */
const FILES_NO: Partial<Record<FilesNo, number>> = { gone: 404, name: 409, aliases: 409, full: 413, count: 413, disk: 413, 'too-big': 413, kind: 415 };
/** A stream that a browser no longer reads is closed instead of kept in memory. */
const MAX_UNSENT = 4 * 1024 * 1024;
/** A stream this far behind gets no news of apps until it caught up: what it shows of the hub goes first. */
export const NEWS_LAG = 256 * 1024;

/** What news of apps is written to: a stream, with the apps it missed news of while it was behind. */
interface NewsStream { response: Pick<ServerResponse, 'writableLength' | 'writableEnded' | 'destroyed'> & { write(text: string): unknown }; missed: Set<string> }

const open = (stream: NewsStream): boolean => !stream.response.writableEnded && !stream.response.destroyed;

/** A stream that caught up hears of the apps it missed news of, so their widgets start anew. */
export function catchUp(stream: NewsStream): void {
  if (stream.missed.size === 0 || !open(stream) || stream.response.writableLength > NEWS_LAG) return;
  for (const app of stream.missed) stream.response.write(`event: app-gap\ndata: ${JSON.stringify({ app })}\n\n`);
  stream.missed.clear();
}

/** News of an app on a stream, as text made once; skipped, and remembered, while the stream is too far behind. */
export function writeNews(stream: NewsStream, app: string, event: string, text: string): void {
  if (!open(stream)) return;
  if (stream.response.writableLength > NEWS_LAG) { stream.missed.add(app); return; }
  catchUp(stream);
  stream.response.write(`event: ${event}\ndata: ${text}\n\n`);
}
const MAX_STREAMS = 120;

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

const PRIVATE_IPV4 = /^(?:10|127)(?:\.\d{1,3}){3}$|^192\.168(?:\.\d{1,3}){2}$|^172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}$|^169\.254(?:\.\d{1,3}){2}$/;
/** A name without a dot, or of the own network: no name that a website on the internet can point at the hub. */
const LOCAL_NAME = /^[a-z0-9-]+(?:\.(?:local|lan|home\.arpa))?$/i;

/** Whether who asks is on the own network. */
export function isLocalAddress(address: string | undefined): boolean {
  return PRIVATE_IPV4.test((address ?? '').replace(/^::ffff:/i, ''));
}

/** Whether the Host header is an address on the own network (against DNS rebinding). */
export function isLocalHost(host: string | undefined): boolean {
  const name = (host ?? '').replace(/:\d{1,5}$/, '');
  return PRIVATE_IPV4.test(name) || LOCAL_NAME.test(name);
}

/** The path of a file inside the folder of the dashboard; null when it points outside it. */
export function filePath(raw: string): string | null {
  let path: string;
  try {
    path = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (path.includes('\0') || path.includes('\\') || path.split('/').includes('..')) return null;
  return path.endsWith('/') ? `${path}index.html` : path;
}

function cookieOf(request: IncomingMessage): string {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === COOKIE) return value.join('=');
  }
  return '';
}

/** Puts the pairing in the browser, or (an empty token) takes it out. Not readable by a script, only sent to this address. */
const cookie = (token: string): string => `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token === '' ? 0 : COOKIE_SECONDS}`;

async function bodyOf(request: IncomingMessage, limit: number, tooLarge = 'too-large'): Promise<Record<string, unknown>> {
  if (!/^application\/json\b/i.test(request.headers['content-type'] ?? '')) throw new HttpError(415, 'json-only');
  // said before any of it is read: a browser that is cut off halfway never hears why
  if (Number(request.headers['content-length']) > limit) throw new HttpError(413, tooLarge);
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > limit) throw new HttpError(413, tooLarge);
    parts.push(part);
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(parts).toString('utf8'));
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // not JSON
  }
  throw new HttpError(400, 'bad-json');
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Settles when the browser took all that was written to it, or went away. */
const taken = (response: ServerResponse): Promise<void> => new Promise((done) => {
  if (response.destroyed) { done(); return; }
  const settle = (): void => {
    response.off('drain', settle);
    response.off('close', settle);
    done();
  };
  response.on('drain', settle);
  response.on('close', settle);
});

/**
 * Refuses what another site asks for. A browser only says so on a page that came over https, so what holds everywhere is
 * the pairing: it never goes along from another site.
 */
function ofOwnSite(request: IncomingMessage): void {
  const site = request.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') throw new HttpError(403, 'fetch-site');
}

/** The status of an answer of the hub that failed; null when it has none. */
function hubStatus(error: unknown): number | null {
  const { statusCode, status } = (typeof error === 'object' && error !== null ? error : {}) as { statusCode?: unknown; status?: unknown };
  return typeof statusCode === 'number' ? statusCode : typeof status === 'number' ? status : null;
}

/**
 * The server of the app on the hub: the files of the dashboard, pairing, and for paired devices what the
 * hub has, its live reports, controlling, and the shared layouts. The browser only ever talks to this server.
 */
export function createHomeServer(deps: HomeServerDeps) {
  const streams = new Set<{ response: ServerResponse; deviceId: string; id: string; missed: Set<string> }>();
  /** This start of the app: the folder with the files is looked at once each start, so what is lost can be another answer after the next. */
  const boot = randomBytes(6).toString('hex');
  const documents = createDocuments(deps);
  /** Streams that got their last word; what a browser does not take by the next ping is cut off. */
  const ending = new Set<ServerResponse>();
  /** From a flow to the page of a wall tablet: only over the streams of devices at home. */
  const wall = createWallTablets({
    streams: () => [...streams],
    send: (streamId, data) => {
      for (const stream of streams) if (stream.id === streamId) send(stream, 'wall', data);
    },
    paired: (deviceId) => deps.pairing.list().some((one) => one.id === deviceId && one.via !== 'cloud'),
    mayViewCameras: (deviceId) => deps.pairing.list().some((one) => one.id === deviceId && canViewCameras(one)),
    seenAsWall: (deviceId) => deps.pairing.seenAsWall(deviceId),
    now: () => (deps.now ?? Date.now)(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    id: () => randomBytes(9).toString('hex'),
  });

  function json(response: ServerResponse, status: number, value: unknown, headers: Record<string, string> = {}): void {
    response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
    response.end(JSON.stringify(value));
  }

  /**
   * What may be done: what the app may; starting flows when there is a key for that; and what the widgets of moods,
   * Logic, who is home and the timeline need, as the app reads and sets that for the pages itself.
   */
  function scopes(own: string[]): string[] {
    const flows = deps.flowKey.usable() && !can(own, FEATURE_SCOPES.startFlows) ? [FEATURE_SCOPES.startFlows] : [];
    return [...own, ...flows, ...Object.values(WIDGET_SCOPES).filter((scope) => !can(own, scope))];
  }

  /** How flows that are no buttons can be started. */
  function flowAccess(own: string[]): FlowAccess {
    if (can(scopes(own), FEATURE_SCOPES.startFlows)) return 'works';
    return deps.flowKey.state() === 'refused' ? 'refused' : 'none';
  }

  /** What a page gets of the flows: the buttons first, then the flows of the hub. */
  const flowsOf = (flows: Flow[]): Flow[] => [...deps.buttons.list(), ...flows.map(({ buttons: _names, off: _off, ...flow }) => flow)];

  /** The paired device of a request, or a refusal. */
  function device(request: IncomingMessage): PairedDevice {
    const found = deps.pairing.find(cookieOf(request));
    if (!found) throw new HttpError(401, 'not-paired');
    return found;
  }

  function send(stream: { response: ServerResponse }, event: string, data: unknown): void {
    const { response } = stream;
    if (response.writableEnded || response.destroyed) return;
    if (response.writableLength > MAX_UNSENT) {
      response.destroy();
      return;
    }
    response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  function openStream(request: IncomingMessage, response: ServerResponse): void {
    const paired = device(request);
    const { id, role, name } = paired;
    if (streams.size >= MAX_STREAMS) throw new HttpError(503, 'busy');
    response.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    const stream = { response, deviceId: id, id: randomBytes(12).toString('hex'), missed: new Set<string>() };
    streams.add(stream);
    response.on('close', () => {
      streams.delete(stream);
      ending.delete(response);
      deps.appLive?.drop(stream.id);
      wall.drop(stream.id);
    });
    const looks = deps.looks.get();
    send(stream, 'hello', { revision: deps.layouts.get().revision, looks: looks.revision, rescue: looks.rescue, widgets: deps.widgets.get().revision, role, route: deps.hub.route(), ready: deps.hub.snapshot() !== null, night: deps.night.get(), build: deps.build(), stream: stream.id, name, cameras: canViewCameras(paired), ...(deps.files ? { files: deps.files.revision(), boot } : {}), ...(deps.stores ? { stores: deps.stores.revision() } : {}), ...(deps.templates ? { templates: deps.templates.get().revision } : {}) });
  }

  async function control(request: IncomingMessage, response: ServerResponse): Promise<void> {
    device(request);
    const body = await bodyOf(request, SMALL_BODY);
    device(request);
    const [deviceId, capabilityId, value] = [text(body['deviceId']), text(body['capabilityId']), body['value']];
    const known = deps.hub.snapshot()?.devices;
    const target = known && Object.hasOwn(known, deviceId) ? known[deviceId] : undefined;
    const capability = target && Object.hasOwn(target.capabilities, capabilityId) ? target.capabilities[capabilityId] : undefined;
    if (!capability?.setable) throw new HttpError(404, 'unknown-capability');
    if (value !== null && !['boolean', 'number', 'string'].includes(typeof value)) throw new HttpError(400, 'bad-value');
    await onHub(() => deps.hub.setCapability(deviceId, capabilityId, value as CapabilityValue));
    json(response, 200, {});
  }

  async function startFlow(request: IncomingMessage, response: ServerResponse): Promise<void> {
    device(request);
    const id = text((await bodyOf(request, SMALL_BODY))['id']);
    const { name } = device(request);
    if (isButton(id)) {
      let pressed = false;
      await onHub(async () => { pressed = await deps.buttons.press(id, name); });
      if (!pressed) throw new HttpError(404, 'unknown-flow');
      json(response, 200, {});
      return;
    }
    const flow = deps.hub.snapshot()?.flows.find((f) => f.id === id && f.startable);
    if (!flow) throw new HttpError(404, 'unknown-flow');
    await onHub(() => (deps.flowKey.usable() ? deps.flowKey.start(flow) : deps.hub.startFlow(flow)));
    json(response, 200, {});
  }

  async function onHub(act: () => Promise<void>): Promise<void> {
    try {
      await act();
    } catch (error) {
      deps.log?.(`Not done: ${withoutSecrets(error)}`);
      throw new HttpError(502, 'hub-refused');
    }
  }

  const now = deps.now ?? Date.now;
  const history = createHistoryCache({ read: (source, period) => deps.hub.readSeries(source, period), switches: (source) => deps.hub.readSwitches(source), now });
  let sources: { at: number; list: Promise<HistorySource[]> } | null = null;
  // a new connection with the hub: what was read of the old one is not kept
  deps.hub.subscribe((event) => { if (event.type === 'reset') { history.clear(); sources = null; } });

  /** The logs with history; every value the hub has is known, so the recorded logs of the app are found too. */
  async function historySources(): Promise<HistorySource[]> {
    if (sources && Math.abs(now() - sources.at) < SOURCES_MS) return sources.list;
    const devices = Object.values(deps.hub.snapshot()?.devices ?? {});
    const known = devices.flatMap((d) => Object.keys(d.capabilities).map((capabilityId) => ({ deviceId: d.id, capabilityId })));
    const mine = { at: now(), list: deps.hub.listHistory(known) };
    sources = mine;
    mine.list.catch(() => { if (sources === mine) sources = null; });
    return mine.list;
  }

  async function fromHub<T>(read: () => Promise<T>): Promise<T> {
    try {
      return await read();
    } catch (error) {
      deps.log?.(`History not read: ${withoutSecrets(error)}`);
      throw new HttpError(502, 'hub-refused');
    }
  }

  /**
   * What the hub answered for its weather and its energy, slimmed and kept a while: every page asks, the hub is asked seldom.
   * One answer per kind, with what it is of: the report of another day takes the place of the one before.
   */
  const kept = new Map<string, { at: number; of: string; value: unknown }>();
  /** Counts the changes of a slot: a read that began before one is not kept after it. */
  const changed = new Map<string, number>();
  async function keptRead(slot: string, of: string, maxAge: number, read: () => Promise<unknown>, slim: (raw: unknown) => unknown): Promise<unknown> {
    const hit = kept.get(slot);
    if (hit && hit.of === of && Math.abs(now() - hit.at) < maxAge) return hit.value;
    const begun = changed.get(slot) ?? 0;
    const value = slim(await readHub(read));
    if ((changed.get(slot) ?? 0) === begun) kept.set(slot, { at: now(), of, value });
    return value;
  }
  /** What was kept of a slot is old now, and so is what is being read of it. */
  function forget(slot: string): void {
    kept.delete(slot);
    changed.set(slot, (changed.get(slot) ?? 0) + 1);
  }
  /**
   * What the hub answers, read now; what it refuses is said as such. A 401 is the app renewing its own right: no answer,
   * so a page keeps what it had.
   */
  async function readHub(read: () => Promise<unknown>): Promise<unknown> {
    try {
      return await read();
    } catch (error) {
      const code = hubStatus(error);
      if (code === 403) throw new HttpError(403, 'no-right');
      if (code === 404) throw new HttpError(404, 'none');
      deps.log?.(`Not read: ${withoutSecrets(error)}`);
      throw new HttpError(502, 'hub-refused');
    }
  }
  /** Sets something of a widget on the hub: what the hub refuses is said as a no of the right, the rest as not done. */
  async function setOnHub(act: () => Promise<void>): Promise<void> {
    try {
      await act();
    } catch (error) {
      if (hubStatus(error) === 403) throw new HttpError(403, 'no-right');
      deps.log?.(`Not done: ${withoutSecrets(error)}`);
      throw new HttpError(502, 'hub-refused');
    }
  }
  deps.hub.subscribe((event) => { if (event.type === 'reset') kept.clear(); });

  async function readWeather(request: IncomingMessage, response: ServerResponse): Promise<void> {
    device(request);
    const weather = await keptRead('weather', '', READ_KEPT_MS.weather, () => deps.hub.readWeather(), slimWeather);
    device(request);
    json(response, 200, { weather });
  }

  /** What the widgets of moods, Logic, who is home and the timeline show, read once for every tablet. */
  async function readForWidgets(request: IncomingMessage, response: ServerResponse, kind: 'moods' | 'variables' | 'people' | 'timeline'): Promise<void> {
    device(request);
    const value = kind === 'moods' ? { moods: await keptRead('moods', '', READ_KEPT_MS.moods, () => deps.hub.readMoods(), slimMoods) }
      : kind === 'variables' ? { variables: await keptRead('variables', '', READ_KEPT_MS.variables, () => deps.hub.readVariables(), slimVariables) }
        : kind === 'people' ? { people: await keptRead('people', '', READ_KEPT_MS.people, () => deps.hub.readPeople(), slimPeople) }
          // who sends is only for choosing: without it the timeline still shows
          : await keptRead('timeline', '', READ_KEPT_MS.timeline,
            async () => Promise.all([deps.hub.readTimeline(), deps.hub.readTimelineOwners().catch(() => null)]),
            (raw) => slimTimeline((raw as [unknown, unknown])[0], (raw as [unknown, unknown])[1]));
    device(request);
    json(response, 200, value);
  }

  /**
   * Sets a mood, read afresh: only one that can stand in a moods widget of the house, and one that sets something guarded,
   * or something the app does not know, only after the question was asked on the page (`confirmed`).
   */
  async function setMood(request: IncomingMessage, response: ServerResponse): Promise<void> {
    device(request);
    const body = await bodyOf(request, SMALL_BODY);
    counted(moodSets, device(request));
    const id = text(body['id']);
    const moods = slimMoods(await readHub(() => deps.hub.readMoods()));
    const mood = moods.find((one) => one.id === id);
    if (!mood) throw new HttpError(404, 'unknown-mood');
    if (!moodPlaced(deps.layouts.get(), deps.homeyId(), moods, id)) throw new HttpError(404, 'not-placed');
    const known = deps.hub.snapshot()?.devices ?? {};
    const guards = moodGuards(mood, (deviceId) => (Object.hasOwn(known, deviceId) ? known[deviceId] : undefined));
    if (guards.length > 0 && body['confirmed'] !== true) throw new HttpError(409, 'confirm');
    // unpaired while the hub was read: nothing is set
    device(request);
    await setOnHub(() => deps.hub.setMood(id));
    json(response, 200, {});
  }

  /** When each device last asked to set a mood or change a variable, for at most five of each in ten seconds. */
  const [moodSets, changes] = [new Map<string, number[]>(), new Map<string, number[]>()];
  /** Counts a question to set something, before the hub is asked anything: one too many is refused, whatever it asks. */
  function counted(asked: Map<string, number[]>, paired: PairedDevice, most: number = LOGIC_MOST, window: number = LOGIC_WINDOW_MS): void {
    const recent = (asked.get(paired.id) ?? []).filter((at) => Math.abs(now() - at) < window);
    if (recent.length >= most) throw new HttpError(429, 'too-many');
    asked.set(paired.id, [...recent, now()]);
  }
  /** Changes a variable, read afresh: only to a value of its own kind, never text, and only one in a Logic widget of the house with Adjust on. */
  async function setVariable(request: IncomingMessage, response: ServerResponse): Promise<void> {
    device(request);
    const body = await bodyOf(request, SMALL_BODY);
    counted(changes, device(request));
    const id = text(body['id']);
    const variable = slimVariables(await readHub(() => deps.hub.readVariables())).find((one) => one.id === id);
    if (!variable) throw new HttpError(404, 'unknown-variable');
    const value = variableChange(variable, body['value']);
    if (value === null) throw new HttpError(400, 'bad-value');
    if (!variablePlaced(deps.layouts.get(), deps.homeyId(), id)) throw new HttpError(404, 'not-placed');
    device(request);
    await setOnHub(() => deps.hub.setVariable(id, value));
    // what was kept is old now
    forget('variables');
    json(response, 200, {});
  }

  /** The calendars as the page reads them: the calendars, and their appointments in one list with the calendar they are of. */
  function readCalendars(request: IncomingMessage, response: ServerResponse): void {
    device(request);
    if (!deps.calendars) throw new HttpError(404, 'none');
    json(response, 200, { calendar: calendarView(deps.calendars.read()) });
  }

  async function readEnergy(request: IncomingMessage, response: ServerResponse): Promise<void> {
    device(request);
    const period = new URLSearchParams((request.url ?? '').split('?')[1] ?? '').get('period') ?? '';
    if (!(ENERGY_PERIODS as readonly string[]).includes(period)) throw new HttpError(400, 'bad-period');
    const timeZone = deps.timeZone?.() ?? 'UTC';
    // another day, week or month is another report
    const of = JSON.stringify(periodArgs(period as EnergyPeriod, new Date(now()), timeZone));
    const report = await keptRead(`energy:${period}`, of, READ_KEPT_MS[period as EnergyPeriod], () => deps.hub.readEnergy(period as EnergyPeriod, timeZone), slimEnergy);
    device(request);
    json(response, 200, { report });
  }

  async function readHistory(request: IncomingMessage, response: ServerResponse): Promise<void> {
    device(request);
    const query = new URLSearchParams((request.url ?? '').split('?')[1] ?? '');
    const period = query.get('period') ?? '';
    if (period !== 'switches' && !PERIODS.includes(period)) throw new HttpError(400, 'bad-period');
    const source = (await fromHub(historySources)).find((one) => one.log === query.get('log'));
    if (!source) throw new HttpError(404, 'unknown-log');
    const answer = period === 'switches'
      ? { switches: await fromHub(() => history.switches(source)) }
      : { series: await fromHub(() => history.series(source, period as HistoryPeriod)) };
    // the right can be gone while the hub was asked
    device(request);
    json(response, 200, answer);
  }

  /** A refusal of the shared documents as an answer of this server. */
  function refused(refusal: Refusal, bad: string): never {
    if (refusal.error === 'role') throw new HttpError(403, 'use-only');
    if (refusal.error === 'at-home') throw new HttpError(403, 'at-home');
    if (refusal.error === 'too-big') throw new HttpError(413, 'too-big');
    if (refusal.error === 'full') throw new HttpError(403, 'full');
    throw new HttpError(400, bad);
  }

  async function putLayouts(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (device(request).role !== 'edit') throw new HttpError(403, 'use-only');
    const body = await bodyOf(request, LAYOUT_BODY);
    // the owner can have taken the device away while it was sending, or its right
    const done = documents.putLayouts(device(request).role, body);
    if ('error' in done) refused(done, 'bad-layouts');
    json(response, done.ok ? 200 : 409, done.doc);
  }

  async function postLooks(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (device(request).role !== 'edit') throw new HttpError(403, 'use-only');
    const body = await bodyOf(request, LOOKS_BODY);
    // the right can be gone while it was sending
    const done = documents.looksOps(device(request).role, body['ops']);
    if ('error' in done) refused(done, 'bad-looks');
    json(response, 200, done.doc);
  }

  async function postWidgets(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (device(request).role !== 'edit') throw new HttpError(403, 'use-only');
    const body = await bodyOf(request, WIDGETS_BODY);
    const done = documents.widgetsOps(device(request).role, body['ops']);
    if ('error' in done) refused(done, 'bad-widgets');
    json(response, 200, done.doc);
  }

  /** The templates; without them these addresses are not there. */
  function templatesNow(): TemplatesDoc {
    const doc = documents.templates();
    if (!doc) throw new HttpError(404, 'not-found');
    return doc;
  }

  async function postTemplates(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (device(request).role !== 'edit') throw new HttpError(403, 'use-only');
    templatesNow();
    const body = await bodyOf(request, TEMPLATES_BODY, 'too-big');
    const done = documents.templatesOps(device(request).role, body['ops']);
    if ('error' in done) refused(done, 'bad-templates');
    json(response, 200, done.doc);
  }

  async function appWidgetApi(request: IncomingMessage, response: ServerResponse): Promise<void> {
    device(request);
    if (!deps.appWidgets) throw new HttpError(404, 'not-found');
    const body = await bodyOf(request, LOOKS_BODY);
    device(request);
    const ref = text(body['ref']);
    // only a widget that stands on a dashboard of this house may reach its back end
    if (!placedAppWidgets(deps.layouts.get()).has(ref)) throw new HttpError(404, 'unknown-route');
    const answer = await deps.appWidgets.api(ref, text(body['method']), text(body['route']), body['body']).catch(() => undefined);
    if (answer === null) throw new HttpError(404, 'unknown-route');
    if (answer === undefined) throw new HttpError(502, 'hub-refused');
    json(response, 200, { status: answer.status, body: answer.body });
  }

  /** What the widgets of apps on a page listen to, for one stream of that page's own device. */
  async function appLivePost(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { id } = device(request);
    if (!deps.appLive) throw new HttpError(404, 'not-found');
    const body = await bodyOf(request, APP_LIVE_BODY);
    device(request);
    const streamId = text(body['stream']);
    const stream = [...streams].find((one) => one.id === streamId && one.deviceId === id);
    if (!stream) throw new HttpError(404, 'unknown-stream');
    const wants = parseWants(body['wants']);
    if (!wants) throw new HttpError(400, 'bad-wants');
    // whether a widget stands on a dashboard is looked at whenever news is listened to: it may be saved just after this
    deps.appLive.want(stream.id, wants);
    json(response, 200, {});
  }

  /** A page of a device says of one of its own streams whether it is a wall tablet, or that what was sent came, or asks for the wake of a trial. */
  async function wallPost(request: IncomingMessage, response: ServerResponse): Promise<void> {
    device(request);
    const body = await bodyOf(request, SMALL_BODY);
    const { id } = device(request);
    if (Object.hasOwn(body, 'ack')) {
      if (typeof body['ack'] !== 'string') throw new HttpError(400, 'bad-ack');
      if (!wall.ack(id, body['ack'])) throw new HttpError(404, 'unknown-ack');
      json(response, 200, {});
      return;
    }
    const streamId = text(body['stream']);
    if (![...streams].some((one) => one.id === streamId && one.deviceId === id)) throw new HttpError(404, 'unknown-stream');
    if (Object.hasOwn(body, 'try')) {
      // a trial of switching the screen off: woken over this stream when it is over; nothing else beside it
      if (Object.keys(body).length !== 2 || !wall.tryWake(streamId, body['try'])) throw new HttpError(400, 'bad-try');
      json(response, 200, {});
      return;
    }
    if (!wall.report(streamId, body)) throw new HttpError(400, 'bad-report');
    json(response, 200, {});
  }

  /** A file of a widget of another app, from the hub's own web server, kept in its sandbox. */
  /** A file Homey adds to every widget page: read by a page without an origin of its own, so open to it. */
  async function homeyWidgetFile(method: string, path: string, response: ServerResponse): Promise<void> {
    if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'method');
    const found = deps.appWidgets ? await deps.appWidgets.homeyFile(path).catch(() => null) : null;
    if (!found || found.status !== 200) throw new HttpError(404, 'not-found');
    response.setHeader('cross-origin-resource-policy', 'cross-origin');
    // a module script of a sandboxed page is fetched with CORS
    response.setHeader('access-control-allow-origin', '*');
    response.writeHead(200, { 'content-type': found.type, 'content-length': String(found.body.length), 'cache-control': 'no-cache' });
    response.end(method === 'HEAD' ? undefined : found.body);
  }

  async function appWidgetFile(method: string, path: string, host: string, response: ServerResponse): Promise<void> {
    if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'method');
    const [app = '', widget = '', ...rest] = path.slice(APP_WIDGET_PREFIX.length).split('/');
    const found = deps.appWidgets ? await deps.appWidgets.file(`app:${app}/${widget}`, rest.join('/')).catch(() => null) : null;
    if (!found || found.status !== 200) throw new HttpError(404, 'not-found');
    response.setHeader('x-frame-options', 'SAMEORIGIN');
    response.setHeader('content-security-policy', appWidgetPolicy(host));
    // the same CORS answer as Homey's own files, for module scripts of the widget itself
    response.setHeader('access-control-allow-origin', '*');
    // loaded by a page without an origin of its own, in the sandbox
    response.setHeader('cross-origin-resource-policy', 'cross-origin');
    response.writeHead(200, { 'content-type': found.type, 'content-length': String(found.body.length), 'cache-control': 'no-cache' });
    response.end(method === 'HEAD' ? undefined : found.body);
  }

  async function pair(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = await bodyOf(request, SMALL_BODY);
    const result = deps.pairing.redeem(text(body['code']), text(body['name']));
    if (!result.ok) throw new HttpError(result.reason === 'locked' ? 429 : 403, result.reason);
    // the first start of this hub: the only device, one that may arrange, and nobody ever saved a dashboard or chose a look
    const first = result.device.role === 'edit' && deps.pairing.list().length === 1 && deps.layouts.get().revision === 0 && deps.looks.get().revision === 0;
    json(response, 200, { device: result.device, first }, { 'set-cookie': cookie(result.token) });
  }

  /** What a page at home hears that this app can do: own widgets of the second version of their file, keeping something for widgets, templates, and keeping a panel over the whole screen. */
  const homeCan: HomeCan[] = ['widgets-2', ...(deps.stores ? ['stores' as const] : []), ...(deps.templates ? ['templates' as const] : []), 'panel-full', 'faces', 'pages'];

  function session(request: IncomingMessage, response: ServerResponse): void {
    const token = cookieOf(request);
    const found = deps.pairing.find(token);
    if (!found) json(response, 200, { paired: false });
    else json(response, 200, { paired: true, device: { name: found.name, role: found.role, cameras: canViewCameras(found) }, homeyId: deps.homeyId(), can: homeCan }, { 'set-cookie': cookie(token) });
  }

  async function readCamera(method: string, path: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (method !== 'GET') throw new HttpError(405, 'method');
    ofOwnSite(request);

    const rawParts = path.slice('/api/camera/'.length).split('/');
    if (rawParts.length !== 2 || rawParts.some((part) => part === '' || /%2f|%5c/i.test(part))) {
      throw new HttpError(400, 'bad-camera-path');
    }
    let deviceId: string;
    let imageId: string;
    try {
      deviceId = decodeURIComponent(rawParts[0]!);
      imageId = decodeURIComponent(rawParts[1]!);
    } catch {
      throw new HttpError(400, 'bad-camera-path');
    }
    const badSegment = (value: string): boolean => value === '' || value === '.' || value === '..' || value.includes('..') || value.includes('/') || value.includes('\\') || value.includes('\0');
    if (badSegment(deviceId) || badSegment(imageId)) throw new HttpError(400, 'bad-camera-path');

    const caller = device(request);
    if (!canViewCameras(caller)) throw new HttpError(403, 'camera-forbidden');

    const devices = deps.hub.snapshot()?.devices;
    const target = devices && Object.hasOwn(devices, deviceId) ? devices[deviceId] : undefined;
    const camera = target ? cameraOf(target) : null;
    const image = camera?.images.find((entry) => entry.id === imageId);
    if (!camera || !image || !deps.cameras) throw new HttpError(404, 'camera-not-found');

    const query = new URL(request.url ?? '/', 'http://local').searchParams;
    const fresh = query.get('fresh') === '1';
    const priority = query.get('priority') === 'high' ? 'high' : 'normal';

    let result;
    try {
      result = await deps.cameras.fetch(deviceId, imageId, { fresh, priority, isBattery: camera.isBattery, updatedAt: image.lastUpdated });
    } catch (error) {
      if (error instanceof CameraError) {
        throw new HttpError(error.status, error.code === 'budget' ? 'camera-budget' : error.code);
      }
      throw error;
    }

    // Re-check device pairing and camera permission after await to close revocation races.
    const after = device(request);
    if (!canViewCameras(after)) throw new HttpError(403, 'camera-forbidden');

    const updated = parseCameraTimestamp(result.updatedAt);
    response.writeHead(200, {
      'content-type': result.type,
      'content-length': String(result.bytes.byteLength),
      'cache-control': 'no-store, private',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'x-camera-source': result.source,
      ...(updated === null ? {} : { 'x-camera-updated': updated }),
    });
    response.end(result.bytes);
  }

  function library(): NonNullable<HomeServerDeps['files']> {
    if (!deps.files) throw new HttpError(404, 'none');
    return deps.files;
  }

  /** A file as long as the device of a request may see it: what was thrown away only while it may put that back. */
  function fileFor(request: IncomingMessage, id: string): StoredFile {
    const { role } = device(request);
    const file = library().info(id, role === 'edit');
    if (!file) throw new HttpError(404, 'gone');
    return file;
  }

  /** What is behind a number, a piece at a time. That never changes, so a browser may keep it for a day without asking. */
  async function readFile(method: string, path: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (method !== 'GET') throw new HttpError(405, 'method');
    ofOwnSite(request);
    if (OPENED.includes(request.headers['sec-fetch-dest'])) throw new HttpError(403, 'fetch-dest');
    const id = path.slice(FILE_PREFIX.length);
    const file = fileFor(request, id);
    const query = new URLSearchParams((request.url ?? '').split('?')[1] ?? '');
    const [size, light] = [query.get('size') ?? 'whole', query.get('part')];
    if ((size !== 'whole' && size !== 'small') || (light !== null && light !== 'light')) throw new HttpError(400, 'bad');
    const part: FilePart = light ?? size;

    const etag = `"${id}-${part}"`;
    const headers = { 'cache-control': 'private, max-age=86400', etag, 'content-security-policy': "sandbox; default-src 'none'" };
    if ((request.headers['if-none-match'] ?? '').split(',').some((one) => one.trim().replace(/^W\//, '') === etag)) {
      response.writeHead(304, headers);
      response.end();
      return;
    }

    const read = async (n: number) => {
      const piece = await library().piece(id, part, n);
      // unpaired, or thrown away, while it was read: once something was sent this cuts it off
      fileFor(request, id);
      if (!piece) throw new HttpError(404, 'gone');
      return piece;
    };
    const first = await read(0);
    let { bytes } = first;
    // kept as the text it came as, and never more than one piece
    if (part === 'light') bytes = Buffer.from(JSON.stringify({ light: bytes.toString('utf8') }));
    response.writeHead(200, {
      'content-type': part === 'light' ? 'application/json; charset=utf-8' : typeOf(file, part, bytes), 'content-length': String(part === 'light' ? bytes.length : first.total), ...headers,
    });
    for (let n = 1; n < first.pieces; n += 1) {
      // the next one is only read when the browser took this one
      if (!response.write(bytes)) await taken(response);
      if (response.destroyed) return;
      ({ bytes } = await read(n));
    }
    response.end(bytes);
  }

  /** The device of a request that changes the files. Asked again once all of it came: its right can be gone by then. */
  function mayChangeFiles(request: IncomingMessage): PairedDevice {
    const paired = device(request);
    if (paired.role !== 'edit') throw new HttpError(403, 'use-only');
    return paired;
  }
  const filesNo = (no: FilesNo): HttpError => new HttpError(FILES_NO[no] ?? 400, no);

  /** When each device added files, and how many are being added now. */
  const adds = new Map<string, number[]>();
  let adding = 0;
  /** The files that are still coming in: of which device, and how much came over its connection by the last ping (-1: there was none yet). */
  const incoming = new Set<{ deviceId: string; socket: IncomingMessage['socket']; came: number; stop: (why: HttpError) => void }>();
  /** A file as it comes in, for as long as something comes of it and its device is paired: a silent one would keep its place for minutes. */
  async function fileBody(request: IncomingMessage, response: ServerResponse, deviceId: string): Promise<Record<string, unknown>> {
    let end!: (why: HttpError) => void;
    const stopped = new Promise<never>((_done, fail) => { end = fail; });
    // with the connection goes what came of it so far
    const one = { deviceId, socket: request.socket, came: -1, stop: (why: HttpError) => { response.setHeader('connection', 'close'); end(why); } };
    incoming.add(one);
    try {
      return await Promise.race([bodyOf(request, FILE_BODY, 'too-big'), stopped]);
    } finally {
      incoming.delete(one);
    }
  }
  async function postFile(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const paired = mayChangeFiles(request);
    const files = library();
    if (adding >= ADDING_MOST) throw new HttpError(503, 'busy');
    counted(adds, paired, FILE_LIMITS.addsPerMinute, 60_000);
    adding += 1;
    try {
      const body = await fileBody(request, response, paired.id);
      const done = await files.add(mayChangeFiles(request).id, body);
      if ('no' in done) throw filesNo(done.no);
      json(response, 200, done);
    } finally {
      adding -= 1;
    }
  }

  async function postFilesOps(request: IncomingMessage, response: ServerResponse): Promise<void> {
    mayChangeFiles(request);
    const files = library();
    const body = await bodyOf(request, FILES_OPS_BODY, 'too-big');
    mayChangeFiles(request);
    const done = await files.change(body['ops']);
    if ('no' in done) throw filesNo(done.no);
    json(response, 200, done);
  }

  /** What widgets keep; without it these addresses are not there. */
  function widgetStores(): NonNullable<HomeServerDeps['stores']> {
    if (!deps.stores) throw new HttpError(404, 'not-found');
    return deps.stores;
  }

  /** The stores a page asks for, or without any the list of all there are. */
  function readStores(request: IncomingMessage, response: ServerResponse): void {
    const { id } = device(request);
    const stores = widgetStores();
    const of = new URLSearchParams((request.url ?? '').split('?')[1] ?? '').get('of');
    if (of === null) { json(response, 200, { stores: stores.infos() }); return; }
    let raw: unknown = null;
    try {
      raw = JSON.parse(of);
    } catch {
      // not JSON
    }
    const asks = parseStoreAsks(raw, STORES_ASKED.home);
    if (!asks) throw new HttpError(400, 'bad');
    json(response, 200, { answers: asks.map((ask) => stores.read(ask, { device: id, away: false })) });
  }

  /** For each device and store: when it may change that as often on end as ever again. */
  const storeChanges = new Map<string, number>();
  function countedStore(paired: PairedDevice, id: string): void {
    const [at, most] = [now(), STORE_CHANGES * STORE_CHANGE_MS];
    // further away than it can be: the clock was put back
    for (const [key, full] of storeChanges) if (full <= at || full - at > most) storeChanges.delete(key);
    const key = `${paired.id} ${id}`;
    const full = (storeChanges.get(key) ?? at) + STORE_CHANGE_MS;
    if (full - at > most) throw new HttpError(429, 'too-many');
    storeChanges.set(key, full);
  }

  /** Changes what a widget keeps, which is using it; or does something with a store, which is arranging. */
  async function postStores(request: IncomingMessage, response: ServerResponse): Promise<void> {
    device(request);
    const stores = widgetStores();
    const body = await bodyOf(request, STORES_BODY, 'too-big');
    // the owner can have taken the device away while it was sending, or its right
    const paired = device(request);
    if (Object.hasOwn(body, 'manage')) {
      if (paired.role !== 'edit') throw new HttpError(403, 'use-only');
      const op = parseStoreManage(body['manage']);
      if (!op) throw new HttpError(400, 'bad');
      if (stores.manage(op) !== 'ok') throw new HttpError(403, 'none');
      json(response, 200, { stores: stores.infos() });
      return;
    }
    const ask = parseStoreAsk(body);
    if (!ask) throw new HttpError(400, 'bad');
    countedStore(paired, ask.id);
    const ops = parseStoreOps(body['ops']);
    if (!ops) throw new HttpError(400, 'bad');
    json(response, 200, { answer: stores.write(ask, ops, { device: paired.id, away: false }) });
  }

  async function api(method: string, path: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (path.startsWith('/api/camera/')) {
      await readCamera(method, path, request, response);
      return;
    }
    if (path.startsWith(FILE_PREFIX)) {
      await readFile(method, path, request, response);
      return;
    }
    switch (`${method} ${path}`) {
      case 'GET /api/session': session(request, response); return;
      case 'POST /api/pair': await pair(request, response); return;
      case 'POST /api/unpair':
        await bodyOf(request, SMALL_BODY);
        deps.pairing.remove(device(request).id);
        json(response, 200, {}, { 'set-cookie': cookie('') });
        return;
      case 'GET /api/snapshot': {
        device(request);
        await Promise.all([deps.hub.refresh(FRESH_MS), deps.buttons.refresh(FRESH_MS)]);
        const caller = device(request);
        const snapshot = deps.hub.snapshot();
        if (!snapshot) throw new HttpError(503, 'hub-unreachable');
        const devices = canViewCameras(caller) ? snapshot.devices : Object.fromEntries(Object.entries(snapshot.devices).map(([id, one]) => [id, withoutCameraDetails(one)]));
        json(response, 200, { snapshot: { ...snapshot, devices, scopes: scopes(snapshot.scopes), flowAccess: flowAccess(snapshot.scopes), flows: flowsOf(snapshot.flows) }, route: deps.hub.route() });
        return;
      }
      case 'GET /api/events': openStream(request, response); return;
      case 'POST /api/control': await control(request, response); return;
      case 'POST /api/flow': await startFlow(request, response); return;
      case 'GET /api/layouts': device(request); json(response, 200, deps.layouts.get()); return;
      case 'PUT /api/layouts': await putLayouts(request, response); return;
      case 'GET /api/looks': device(request); json(response, 200, deps.looks.get()); return;
      case 'POST /api/looks': await postLooks(request, response); return;
      case 'GET /api/history/sources': device(request); json(response, 200, { sources: await fromHub(historySources) }); return;
      case 'GET /api/history': await readHistory(request, response); return;
      case 'GET /api/weather': await readWeather(request, response); return;
      case 'GET /api/calendar': readCalendars(request, response); return;
      case 'GET /api/energy': await readEnergy(request, response); return;
      case 'GET /api/moods': await readForWidgets(request, response, 'moods'); return;
      case 'GET /api/logic': await readForWidgets(request, response, 'variables'); return;
      case 'POST /api/mood': await setMood(request, response); return;
      case 'POST /api/logic': await setVariable(request, response); return;
      case 'GET /api/people': await readForWidgets(request, response, 'people'); return;
      case 'GET /api/timeline': await readForWidgets(request, response, 'timeline'); return;
      case 'GET /api/widgets': device(request); json(response, 200, deps.widgets.get()); return;
      case 'POST /api/widgets': await postWidgets(request, response); return;
      case 'GET /api/templates': device(request); json(response, 200, templatesNow()); return;
      case 'POST /api/templates': await postTemplates(request, response); return;
      case 'GET /api/files': { const { role } = device(request); json(response, 200, library().view(role)); return; }
      case 'POST /api/files': await postFile(request, response); return;
      case 'POST /api/files-ops': await postFilesOps(request, response); return;
      case 'GET /api/stores': readStores(request, response); return;
      case 'POST /api/stores': await postStores(request, response); return;
      case 'GET /api/app-widgets': device(request); json(response, 200, deps.appWidgets ? await deps.appWidgets.list() : { state: 'no-key', widgets: [] }); return;
      case 'POST /api/app-widget-api': await appWidgetApi(request, response); return;
      case 'POST /api/app-live': await appLivePost(request, response); return;
      case 'POST /api/wall': await wallPost(request, response); return;
      case 'GET /api/app-widget-autocomplete': {
        // choosing a setting is arranging
        if (device(request).role !== 'edit') throw new HttpError(403, 'use-only');
        const asked = new URL(request.url ?? '/', 'http://local').searchParams;
        const found = deps.appWidgets ? await deps.appWidgets.autocomplete(asked.get('ref') ?? '', asked.get('setting') ?? '', asked.get('query') ?? '') : null;
        json(response, 200, { results: found ?? [] });
        return;
      }
      default: throw new HttpError(404, 'not-found');
    }
  }

  async function serveFile(method: string, path: string, response: ServerResponse): Promise<void> {
    if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'method');
    const wanted = filePath(path);
    const found = wanted === null ? null : await deps.file(wanted);
    if (!found) throw new HttpError(404, 'not-found');
    if (path === WIDGET_FRAME_PATH) {
      // framed by the dashboard only, and never run without the sandbox, also when it is opened by itself
      response.setHeader('x-frame-options', 'SAMEORIGIN');
      response.setHeader('content-security-policy', 'sandbox allow-scripts');
    }
    response.writeHead(200, { 'content-type': found.type, 'content-length': String(found.body.length), 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
    response.end(method === 'HEAD' ? undefined : found.body);
  }

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    response.setHeader('x-content-type-options', 'nosniff');
    response.setHeader('x-frame-options', 'DENY');
    response.setHeader('referrer-policy', 'no-referrer');
    response.setHeader('cross-origin-resource-policy', 'same-origin');
    // a browser that goes away in the middle is no reason to stop
    response.on('error', () => {});
    const { host, origin } = request.headers;
    const method = request.method ?? 'GET';
    try {
      if (!isLocalAddress(request.socket.remoteAddress)) throw new HttpError(403, 'address');
      if (!isLocalHost(host)) throw new HttpError(403, 'host');
      // writing only from a page of this server itself
      if (method !== 'GET' && method !== 'HEAD' && origin !== `http://${host}`) throw new HttpError(403, 'origin');
      const path = (request.url ?? '/').split('?')[0]!;
      if (path.startsWith('/api/')) await api(method, path, request, response);
      else if (path.startsWith(APP_WIDGET_PREFIX)) await appWidgetFile(method, path, host ?? '', response);
      else if (isHomeyWidgetFile(path)) await homeyWidgetFile(method, path, response);
      else await serveFile(method, path, response);
    } catch (error) {
      if (response.headersSent) { response.destroy(); return; }
      const known = error instanceof HttpError;
      if (!known) deps.log?.(`Request failed: ${error instanceof Error ? error.message : 'unknown'}`);
      json(response, known ? error.status : 500, { error: known ? error.code : 'failed' });
    }
  }

  const tell = (event: HubEvent): void => { for (const stream of [...streams]) send(stream, 'hub', event); };
  const stopHub = deps.hub.subscribe((event) => {
    // a new connection of this app with the hub: the live news of apps begins anew too
    if (event.type === 'reset') {
      deps.appLive?.restart();
      deps.cameras?.reset();
    }
    // the names and times of camera pictures only go to a device that may view them
    if (event.type === 'device') {
      const hidden = withoutCameraDetails(event.device);
      if (hidden !== event.device) {
        const allowed = new Set(deps.pairing.list().filter(canViewCameras).map((entry) => entry.id));
        for (const stream of [...streams]) send(stream, 'hub', allowed.has(stream.deviceId) ? event : { type: 'device', device: hidden });
        return;
      }
    }
    if (event.type === 'cameraImage') {
      deps.cameras?.invalidate(event.deviceId, event.imageId);
      const allowed = new Set(deps.pairing.list().filter(canViewCameras).map((entry) => entry.id));
      for (const stream of [...streams]) {
        if (allowed.has(stream.deviceId)) send(stream, 'hub', event);
      }
      return;
    }
    tell(event.type === 'structure' ? { ...event, flows: flowsOf(event.flows) } : event);
  });
  const stopButtons = deps.buttons.subscribe(() => {
    const snapshot = deps.hub.snapshot();
    if (snapshot) tell({ type: 'structure', zones: snapshot.zones, flows: flowsOf(snapshot.flows) });
  });
  const stopLayouts = deps.layouts.subscribe((revision) => {
    for (const stream of [...streams]) send(stream, 'layouts', { revision });
    deps.appLive?.placedChanged();
  });
  const stopLooks = deps.looks.subscribe((revision, reset) => { for (const stream of [...streams]) send(stream, 'looks', { revision, reset }); });
  const stopWidgets = deps.widgets.subscribe((revision) => { for (const stream of [...streams]) send(stream, 'widgets', { revision }); });
  const stopFiles = deps.files?.subscribe((revision) => { for (const stream of [...streams]) send(stream, 'files', { revision }); });
  const stopStores = deps.stores?.subscribe((id, revision) => { for (const stream of [...streams]) send(stream, 'store', { id, revision }); });
  const stopTemplates = deps.templates?.subscribe((revision) => { for (const stream of [...streams]) send(stream, 'templates', { revision }); });
  const stopNight = deps.night.subscribe(() => { for (const stream of [...streams]) send(stream, 'night', deps.night.get()); });
  const stopFlowKey = deps.flowKey.subscribe(() => {
    deps.appLive?.restart();
    const snapshot = deps.hub.snapshot();
    if (snapshot) for (const stream of [...streams]) send(stream, 'hub', { type: 'scopes', scopes: scopes(snapshot.scopes), flowAccess: flowAccess(snapshot.scopes) });
  });
  const stopPairing = deps.pairing.subscribe((id) => {
    for (const stream of [...streams]) {
      if (stream.deviceId !== id) continue;
      send(stream, 'unpaired', {});
      streams.delete(stream);
      ending.add(stream.response);
      stream.response.end();
    }
    for (const one of incoming) if (one.deviceId === id) one.stop(new HttpError(401, 'not-paired'));
    deps.cameras?.revoke(deps.pairing.list().some(canViewCameras));
  });
  const stopRole = deps.pairing.onRole((id, role) => { for (const stream of [...streams]) if (stream.deviceId === id) send(stream, 'role', { role }); });
  const stopCameras = deps.pairing.onCameras((id, allowed) => {
    // with the right come the names and times of the pictures; without it they go
    const cameraDevices = Object.values(deps.hub.snapshot()?.devices ?? {}).map((one) => ({ one, hidden: withoutCameraDetails(one) })).filter(({ one, hidden }) => hidden !== one);
    for (const stream of [...streams]) {
      if (stream.deviceId !== id) continue;
      send(stream, 'access', { cameras: allowed });
      for (const { one, hidden } of cameraDevices) send(stream, 'hub', { type: 'device', device: allowed ? one : hidden });
    }
    if (!allowed) deps.cameras?.revoke(deps.pairing.list().some(canViewCameras));
  });
  const stopName = deps.pairing.onName((id, name) => { for (const stream of [...streams]) if (stream.deviceId === id) send(stream, 'name', { name }); });
  const stopAppLive = deps.appLive?.subscribe((ids, event, text, app) => {
    const wanted = new Set(ids);
    for (const stream of [...streams]) if (wanted.has(stream.id)) writeNews(stream, app, event, text);
  });
  const ping = deps.setInterval(() => {
    for (const response of [...ending]) response.destroy();
    for (const one of incoming) {
      if (one.socket.bytesRead === one.came) one.stop(new HttpError(503, 'busy'));
      one.came = one.socket.bytesRead;
    }
    for (const stream of [...streams]) {
      send(stream, 'ping', {});
      catchUp(stream);
      deps.pairing.touch(stream.deviceId);
    }
    // the hub does not tell of a new flow or room: it is asked while someone looks
    if (streams.size > 0) {
      void deps.hub.refresh(STRUCTURE_MS);
      void deps.buttons.refresh(STRUCTURE_MS);
    }
  }, PING_MS);
  const server: Server = createServer((request, response) => { void handle(request, response); });

  return {
    server,
    /** How many browsers are listening now. */
    streams: (): number => streams.size,
    wall: {
      /** The devices that are wall tablets now. */
      walls: (): string[] => wall.walls(),
      /** To one device at home, or to all wall tablets ('all'); settles when a page said it came, or why not. */
      async send(target: string, action: WallAction): Promise<WallResult> {
        if (action.do === 'show' && !knownBoard(deps.layouts.get().layouts[deps.homeyId() ?? ''] ?? null, deps.hub.snapshot(), action.board)) {
          return { ok: false, why: 'unknown-board' };
        }
        if (action.do === 'camera') {
          // before the hub answered no page knows of any camera either
          const snapshot = deps.hub.snapshot();
          if (!snapshot) return { ok: false, why: 'not-arrived' };
          const device = snapshot.devices[action.deviceId];
          return device && cameraOf(device) !== null ? wall.send(target, action) : { ok: false, why: 'unknown-camera' };
        }
        if (action.do !== 'message') return wall.send(target, action);
        const text = cleanMessage(action.text);
        return text === '' ? { ok: false, why: 'empty' } : wall.send(target, { ...action, text });
      },
    },
    async close(): Promise<void> {
      stopHub();
      stopButtons();
      stopLayouts();
      stopLooks();
      stopWidgets();
      stopFiles?.();
      stopStores?.();
      stopTemplates?.();
      stopNight();
      stopFlowKey();
      stopPairing();
      stopRole();
      stopCameras();
      stopName();
      stopAppLive?.();
      deps.clearInterval(ping);
      wall.stop();
      for (const stream of [...streams]) {
        streams.delete(stream);
        stream.response.end();
      }
      await new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); });
    },
  };
}
