// The door of the app on the hub for a device away from home: one open question of the app's own web API, reached through
// the cloud of Athom without a key. It answers only the questions it knows, only to a device paired from outside with a code
// for away: the shared documents, of which a template that comes in waits for a yes at home before any screen draws it; of
// the widgets that stand on a dashboard of the house what a page at home has of them (the widgets of other apps, their news,
// the calendar without places or names, who is home with only a name and a word);
// the files of the house, only to look at; and what widgets keep, which such a device also changes where the house lets it.
// Never controlling, flows, history or anything else of the hub. It never throws (the hub would pass the text of an error on) and never logs what it is asked.
import { DOOR_CALLS, DOOR_LIMITS, SHARED_FORMAT, STORES_ASKED, type DoorCall, type DoorCan, type DoorError } from '../sync/protocol';
import { apiPath, parseAppRef, type AppWidgetRow, type AppWidgets } from './app-widgets';
import { parseWants, placedAppWidgets, type HubLive } from './app-live';
import { calendarView, chosenCalendars, placedCalendar, type CalendarsRead } from './calendars';
import { createDoorNews } from './door-news';
import { awayPeople, placedSettings } from './widget-reads';
import type { Documents, Refusal } from './documents';
import { typeOf, type SharedFiles } from './files';
import type { PairedDevice, Pairing } from './pairing';
import { parseStoreAsk, parseStoreAsks, type WidgetStores } from './widget-stores';
import { AWAY_PHOTOS } from '../files/limits';
import type { FilePart } from '../files/types';
import { parseStoreOps } from '../widgets/stores';

/**
 * How many questions a minute, each in a bucket of its own so one cannot use up another: of all without a valid pairing
 * together, of pairing, of measuring, of one paired device, and of the changes of one paired device (one every two seconds).
 * The widgets of one device have buckets of their own: a busy widget does not hold up saving a layout, nor the other way.
 * So do its files, of which `file` is one piece (sixty photos of three); `fileAll` is that of all devices together, as each
 * piece stands in the memory of the hub while it goes out. And so does what widgets keep: reading it, and changing it.
 */
export const DOOR_RATE = { unpaired: 30, pair: 20, measure: 10, paired: 120, changes: 30, widgetApi: 120, news: 30, widget: 30, files: 30, file: 180, fileAll: 360, stores: 60, storeOps: 60 } as const;
const MINUTE_MS = 60_000;
const MAX_TOKEN = 100;
const MAX_NAME = 200;
/** How long the list of the widgets of apps is kept before the hub is asked again. */
const LIST_KEPT_MS = 60_000;
/** How long the users are kept before the hub is asked again, as at home. */
const PEOPLE_KEPT_MS = 30_000;
const PAGE = /^[A-Za-z0-9_-]{8,40}$/;
const PARTS: readonly unknown[] = ['whole', 'small', 'light'] satisfies FilePart[];

export interface DoorDeps {
  pairing: Pairing;
  documents: Documents;
  now(): number;
  /** Tells one start of the app from the next: a page that sees it change asks everything anew. */
  boot: string;
  /** The files of the house, only what reads them; absent where they cannot be kept. */
  files?: Pick<SharedFiles, 'view' | 'info' | 'piece'>;
  /** What widgets keep: to read and to change, never to take away; absent where it cannot be kept. */
  stores?: Pick<WidgetStores, 'infos' | 'read' | 'write' | 'revision'>;
  /** The widgets of other apps on the hub; absent where it cannot be done. */
  appWidgets?: Pick<AppWidgets, 'list' | 'api'>;
  /** Their live news; absent where it cannot be had. */
  appLive?: Pick<HubLive, 'want' | 'drop' | 'subscribe'>;
  /** The calendars of the calendar widget. */
  calendars?: { read(): CalendarsRead };
  /** The users of the hub, for who is home; and which hub this is, as the layouts call it. */
  people?: { homeyId(): string | null; read(): Promise<unknown> };
  setTimeout?(fn: () => void, ms: number): unknown;
  clearTimeout?(handle: unknown): void;
}

type Answer = Record<string, unknown>;
type ListState = Awaited<ReturnType<AppWidgets['list']>>;
const no = (error: DoorError): Answer => ({ error });
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isCall = (value: unknown): value is DoorCall => typeof value === 'string' && (DOOR_CALLS as readonly string[]).includes(value);
const text = (value: unknown, max: number): string => (typeof value === 'string' && value.length <= max ? value : '');

/** The size of what arrived, as JSON in bytes, as at home; anything that is not JSON counts as too much. */
function size(value: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(value) ?? '').length;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

export function createDoor(deps: DoorDeps) {
  /** Questions in the minute that runs now, per bucket. */
  let minute = -1;
  const counts = new Map<string, number>();
  let listed: { at: number; read: Promise<ListState> } | null = null;
  let users: { at: number; read: Promise<unknown> } | null = null;
  const news = deps.appLive && deps.setTimeout && deps.clearTimeout
    ? createDoorNews({ live: deps.appLive, boot: deps.boot, now: deps.now, setTimeout: deps.setTimeout, clearTimeout: deps.clearTimeout })
    : null;
  const stopUnpaired = news ? deps.pairing.subscribe((id) => news.dropDevice(id)) : null;
  const can: DoorCan[] = [...(deps.appWidgets ? ['app-widgets' as const] : []), ...(deps.calendars ? ['calendar' as const] : []), ...(deps.people ? ['people' as const] : []), ...(deps.files ? ['files' as const] : []), ...(deps.stores ? ['stores' as const] : []), ...(deps.documents.templates() ? ['templates' as const] : []), 'panel-full', 'pages'];

  /** Whether one more question fits in its bucket this minute. */
  function allowed(bucket: string, limit: number): boolean {
    const now = Math.floor(deps.now() / MINUTE_MS);
    if (now !== minute) {
      minute = now;
      counts.clear();
    }
    const used = counts.get(bucket) ?? 0;
    if (used >= limit) return false;
    counts.set(bucket, used + 1);
    return true;
  }

  const refusal = (done: Refusal): Answer => no(done.error);
  const placed = (ref: string): boolean => placedAppWidgets(deps.documents.layouts()).has(ref);

  /** The widgets of apps as the hub lists them, kept a minute; a list that could not be read is not kept. */
  function list(appWidgets: Pick<AppWidgets, 'list'>): Promise<ListState> {
    if (listed && deps.now() - listed.at < LIST_KEPT_MS) return listed.read;
    const read = appWidgets.list().catch((): ListState => ({ state: 'unreachable', widgets: [] }));
    const kept = { at: deps.now(), read };
    listed = kept;
    void read.then((done) => { if (done.state === 'unreachable' && listed === kept) listed = null; });
    return read;
  }

  /** What a widget of an app that stands says of itself; its row is null when the hub cannot say it now. */
  async function appWidget(body: Record<string, unknown>): Promise<Answer> {
    const ref = text(body['ref'], 200);
    if (!parseAppRef(ref)) return no('bad');
    if (!deps.appWidgets || !placed(ref)) return no('none');
    const { state, widgets } = await list(deps.appWidgets);
    if (state === 'no-key' || state === 'refused') return no(state);
    return { row: widgets.find((row: AppWidgetRow) => row.ref === ref) ?? null };
  }

  /** A question of a widget that stands to its own back end, with the key that stays on the hub. */
  async function appWidgetApi(body: Record<string, unknown>): Promise<Answer> {
    const ref = text(body['ref'], 200);
    const method = text(body['method'], 10).toUpperCase();
    const route = text(body['route'], 2000);
    const named = parseAppRef(ref);
    if (!named) return no('bad');
    if (!deps.appWidgets || !placed(ref)) return no('none');
    if (!apiPath(named.app, named.widget, method, route)) return no('bad');
    const answer = await deps.appWidgets.api(ref, method, route, body['body']).catch(() => undefined);
    if (answer === undefined) return no('refused');
    if (answer === null) return no((await list(deps.appWidgets)).state === 'refused' ? 'refused' : 'no-key');
    if (size(answer.body) > DOOR_LIMITS.widgetAnswer) return no('too-big');
    return { status: answer.status, body: answer.body };
  }

  function calendar(): Answer {
    const layouts = deps.documents.layouts();
    if (!deps.calendars || !placedCalendar(layouts)) return no('none');
    return { calendar: calendarView(deps.calendars.read(), { chosen: chosenCalendars(layouts) }) };
  }

  /** The Who's home widgets on the dashboards of this hub, by their settings; none on those of another hub count. */
  const placedPeople = (people: NonNullable<DoorDeps['people']>) => placedSettings(deps.documents.layouts(), people.homeyId(), 'people');

  /** The users as the hub gives them, kept a while for every device; what could not be read is not kept. */
  function readUsers(people: NonNullable<DoorDeps['people']>): Promise<unknown> {
    // a clock that is put back keeps nothing for longer
    if (users && Math.abs(deps.now() - users.at) < PEOPLE_KEPT_MS) return users.read;
    const kept = { at: deps.now(), read: people.read() };
    users = kept;
    kept.read.catch(() => { if (users === kept) users = null; });
    return kept.read;
  }

  /** Who is home, only for a Who's home that stands; looked at again after the hub answered. */
  async function people(): Promise<Answer> {
    const source = deps.people;
    if (!source || placedPeople(source).length === 0) return no('none');
    let raw: unknown;
    try {
      raw = await readUsers(source);
    } catch (error) {
      const { statusCode } = (isRecord(error) ? error : {}) as { statusCode?: unknown };
      // a hub without users to read is no different for the page from an app that may not read them
      return no(statusCode === 401 || statusCode === 403 || statusCode === 404 ? 'no-key' : 'refused');
    }
    const placed = placedPeople(source);
    return placed.length === 0 ? no('none') : { people: awayPeople(raw, placed) };
  }

  function appNews(device: PairedDevice, body: Record<string, unknown>): Answer {
    const page = text(body['page'], 40);
    if (!PAGE.test(page)) return no('bad');
    if (!news) return no('none');
    const wants = body['wants'] === undefined ? null : parseWants(body['wants']);
    if (wants === null && body['wants'] !== undefined) return no('bad');
    return { ...news.ask(device.id, page, wants, body['since']) };
  }

  /** The questions of the widgets of a paired device, in buckets of their own; after waiting on the hub the device is looked up again. */
  async function widgetCall(call: 'app-widget' | 'app-widget-api' | 'app-news' | 'calendar' | 'people', device: PairedDevice, token: string, body: Record<string, unknown>): Promise<Answer> {
    const [bucket, limit] = call === 'app-widget-api' ? ['api', DOOR_RATE.widgetApi] : call === 'app-news' ? ['news', DOOR_RATE.news] : ['widget', DOOR_RATE.widget];
    // counted first: a question that is too big still costs the hub its measuring
    if (!allowed(`${bucket}:${device.id}`, limit)) return no('busy');
    if (size(body) > DOOR_LIMITS.widgetApi) return no('too-big');
    if (call === 'app-news') return appNews(device, body);
    if (call === 'calendar') return calendar();
    const answer = call === 'people' ? await people() : call === 'app-widget' ? await appWidget(body) : await appWidgetApi(body);
    // unpaired while the hub answered: nothing goes out
    return deps.pairing.findAway(token)?.id === device.id ? answer : no('not-paired');
  }

  /** One piece of a file. A photo is only given whole where that is how photos go out; letters and drawings always are. */
  async function filePiece(files: NonNullable<DoorDeps['files']>, body: Record<string, unknown>): Promise<Answer> {
    const [id, n] = [body['id'], body['piece']];
    if (typeof id !== 'string' || !PARTS.includes(body['part']) || typeof n !== 'number' || !Number.isInteger(n) || n < 0) return no('bad');
    const part = body['part'] as FilePart;
    // what was thrown away is not looked for
    const file = files.info(id);
    if (!file) return no('none');
    if (AWAY_PHOTOS === 'small' && file.kind === 'photo' && part === 'whole') return no('too-big');
    const piece = await files.piece(id, part, n);
    // past the end of what is there, or nothing there at all
    if (!piece) return no(n > 0 && await files.piece(id, part, 0) ? 'bad' : 'none');
    const bytes = Buffer.from(piece.bytes);
    if (part === 'light') return { light: bytes.toString('utf8') };
    return { data: bytes.toString('base64'), piece: n, pieces: piece.pieces, type: typeOf(file, part, bytes), total: piece.total };
  }

  /** The files of the house for a paired device, in buckets of their own; after waiting on the folder the device is looked up again. */
  async function fileCall(call: 'files' | 'file', device: PairedDevice, token: string, body: Record<string, unknown>): Promise<Answer> {
    if (!allowed(`${call}:${device.id}`, DOOR_RATE[call])) return no('busy');
    if (!deps.files) return no('bad');
    if (call === 'files') return { view: deps.files.view('away') };
    // after its own, so that what one device asks too much takes nothing from another
    if (!allowed('fileAll', DOOR_RATE.fileAll)) return no('busy');
    const answer = await filePiece(deps.files, body);
    return deps.pairing.findAway(token)?.id === device.id ? answer : no('not-paired');
  }

  /** What widgets keep, in buckets of its own. Which of it a device away may change, the stores say themselves. */
  function storeCall(call: 'stores' | 'store-ops', device: PairedDevice, body: Record<string, unknown>): Answer {
    const reads = call === 'stores';
    // counted first, as with the widgets
    if (!allowed(`${call}:${device.id}`, reads ? DOOR_RATE.stores : DOOR_RATE.storeOps)) return no('busy');
    const { stores } = deps;
    if (!stores) return no('bad');
    // taking a store away, or saying what may be done with it, is for who is at home
    if (!reads && Object.hasOwn(body, 'manage')) return no('at-home');
    if (size(body) > (reads ? DOOR_LIMITS.small : DOOR_LIMITS.storeOps)) return no('too-big');
    const who = { device: device.id, away: true };
    if (!reads) {
      const [ask, ops] = [parseStoreAsk(body), parseStoreOps(body['ops'])];
      return ask && ops ? { answer: stores.write(ask, ops, who) } : no('bad');
    }
    if (body['of'] === undefined) return { stores: stores.infos(true) };
    const asks = parseStoreAsks(body['of'], STORES_ASKED.door);
    if (!asks) return no('bad');
    const answers = asks.map((ask) => stores.read(ask, who));
    // the names of all that went can take more room than what is left: then only that, which always fits
    return size({ answers }) <= DOOR_LIMITS.file ? { answers } : { answers: asks.map(({ id, widget }) => stores.read({ id, widget }, who)) };
  }

  function paired(call: DoorCall, device: PairedDevice, body: Record<string, unknown>): Answer {
    const changes = call === 'put-layouts' || call === 'looks-ops' || call === 'widgets-ops' || call === 'templates-ops';
    if (changes && !allowed(`changes:${device.id}`, DOOR_RATE.changes)) return no('busy');
    if (changes && body['format'] !== SHARED_FORMAT) return no('format');
    switch (call) {
      case 'session':
        return { device: { name: device.name, role: device.role }, format: SHARED_FORMAT, boot: deps.boot, revisions: { ...deps.documents.revisions(), ...(deps.stores ? { stores: deps.stores.revision() } : {}) }, can };
      case 'layouts': return { ...deps.documents.layouts() };
      case 'looks': return { ...deps.documents.looks() };
      case 'widgets': return { ...deps.documents.widgets() };
      case 'put-layouts': {
        if (size(body) > DOOR_LIMITS.layouts) return no('too-big');
        const done = deps.documents.putLayouts(device.role, body, true);
        if ('error' in done) return refusal(done);
        return done.ok ? { ok: true, doc: done.doc } : { error: 'conflict', doc: done.doc };
      }
      case 'looks-ops': {
        if (size(body) > DOOR_LIMITS.looks) return no('too-big');
        const done = deps.documents.looksOps(device.role, body['ops'], true);
        return 'error' in done ? refusal(done) : { doc: done.doc };
      }
      case 'templates': {
        const doc = deps.documents.templates();
        if (!doc) return no('bad');
        return size(doc) > DOOR_LIMITS.templates ? no('too-big') : { ...doc };
      }
      case 'templates-ops': {
        if (size(body) > DOOR_LIMITS.templates) return no('too-big');
        const done = deps.documents.templatesOps(device.role, body['ops'], true);
        if ('error' in done) return refusal(done);
        return size(done) > DOOR_LIMITS.templates ? no('too-big') : { doc: done.doc };
      }
      // own widgets are code that runs on every tablet at home: from outside they are only seen
      case 'widgets-ops': return no('role');
      case 'unpair':
        deps.pairing.remove(device.id);
        return {};
      default: return no('bad');
    }
  }

  async function answer(request: unknown): Promise<Answer> {
    if (!isRecord(request) || !isCall(request['call'])) return allowed('unpaired', DOOR_RATE.unpaired) ? no('bad') : no('busy');
    const call = request['call'];
    if (call === 'pair' || call === 'measure') {
      if (!allowed(call, DOOR_RATE[call])) return no('busy');
      if (call === 'measure') return { size: typeof request['fill'] === 'string' && request['fill'].length <= DOOR_LIMITS.measure ? request['fill'].length : 0 };
      if (size(request) > DOOR_LIMITS.small) return no('too-big');
      const result = deps.pairing.redeemAway(text(request['code'], 20), text(request['name'], MAX_NAME));
      return result.ok ? { token: result.token, device: { name: result.device.name, role: result.device.role } } : no(result.reason);
    }
    const token = text(request['token'], MAX_TOKEN);
    const device = deps.pairing.findAway(token);
    if (!device) return allowed('unpaired', DOOR_RATE.unpaired) ? no('not-paired') : no('busy');
    if (call === 'app-widget' || call === 'app-widget-api' || call === 'app-news' || call === 'calendar' || call === 'people') return widgetCall(call, device, token, request);
    if (call === 'files' || call === 'file') return fileCall(call, device, token, request);
    if (call === 'stores' || call === 'store-ops') return storeCall(call, device, request);
    if (!allowed(`device:${device.id}`, DOOR_RATE.paired)) return no('busy');
    return paired(call, device, request);
  }

  return {
    /** The answer to one question; never fails. */
    async handle(request: unknown): Promise<Answer> {
      try {
        return await answer(request);
      } catch {
        return no('bad');
      }
    },
    stop(): void {
      stopUnpaired?.();
      news?.stop();
    },
  };
}

export type Door = ReturnType<typeof createDoor>;
