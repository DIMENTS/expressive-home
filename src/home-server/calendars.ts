import { calendarUrl, fetchCalendar, type FetchProblem, type FetchResult, type Validators } from './calendar-fetch';
import type { SharedDocument } from './shared-layouts';
import { calendarWindow, cleanText, dateInZone, dayAfter, DAYS_AHEAD, EVENTS_MAX, calendarEventFrom, parseCalendar, windowEvents, type CalendarEvent, type ParseResult } from './calendar-parse';

// The calendars of the house on the hub: links somebody added in the settings of the app, and the calendars of the app
// IcalCalendar (through the back end of its widget, only with the key that may do everything). They are fetched one
// after another every 15 minutes, only while a calendar widget is on a dashboard; the last good result is kept. A link is
// a secret: it goes to the fetcher and into storage, never into an answer or the log.

export const CALENDARS_MAX = 8;
export const CALENDAR_NAME_MAX = 40;
export const CALENDAR_COLOURS = 6;
export const CALENDAR_REFRESH_MS = 15 * 60_000;
/** IcalCalendar, its widget "Upcoming events", and the route of the widget's back end that gives its events. */
export const ICAL_APP = 'no.runely.calendar';
export const ICAL_WIDGET = 'next-events';
export const ICAL_ROUTE = `/?daysAhead=${DAYS_AHEAD}`;
const APP_PREFIX = `app:${ICAL_APP}:`;
/** At most this many items of an answer of IcalCalendar are looked at. */
const APP_ITEMS_MAX = 5000;
const ID = /^c-[a-z0-9]{4,32}$/;

export type CalendarSource = 'link' | 'app';
export type CalendarProblem = FetchProblem | 'not-a-calendar' | 'too-many-repeats';
/** What is known of IcalCalendar: not there, there but without a key that may do everything, read, or not readable. */
export type AppState = 'none' | 'needs-key' | 'ok' | 'unreadable';
export type AddProblem = 'bad-link' | 'bad-name' | 'too-many' | 'exists';
export type AddResult = { ok: true; id: string; problem: CalendarProblem | null } | { ok: false; problem: AddProblem };
export type RemoveResult = 'removed' | 'not-found' | 'not-removable';

/** A calendar as the settings and the pages see it: never its link. */
export interface CalendarInfo { id: string; name: string; colour: number; source: CalendarSource; updatedAt: number | null; problem: CalendarProblem | null }
export interface ListedCalendar extends CalendarInfo { count: number }
export interface ReadCalendar extends CalendarInfo { events: CalendarEvent[] }

/** What is kept on the hub. `windowDate`: the first day of the window the events were read for. */
export interface StoredLink {
  id: string; name: string; link: string; colour: number;
  etag: string | null; lastModified: string | null; updatedAt: number | null; windowDate: string | null; tooManyRepeats: boolean;
  events: CalendarEvent[];
}

/** What a page gets: the calendars with their appointments, never a link. */
export type CalendarsRead = { timeZone: string; calendars: ReadCalendar[] };

/** The calendar widgets on the dashboards of the house. */
function calendarTiles(doc: SharedDocument) {
  return Object.values(doc.layouts).flatMap((layout) => layout.dashboards.flatMap((board) => (board.sections ?? []).flatMap((section) => section.tiles.flatMap((tile) => (tile.spec.kind === 'widget' && tile.spec.widget === 'calendar' ? [tile.spec] : [])))));
}

/** Whether a calendar widget stands on any dashboard of the house: only then are calendars read, and given away from home. */
export function placedCalendar(doc: SharedDocument): boolean {
  return calendarTiles(doc).length > 0;
}

/** The calendars that calendar widgets on the dashboards were set to show, as the layouts name them. */
export function chosenCalendars(doc: SharedDocument): Set<string> {
  return new Set(calendarTiles(doc).flatMap(({ settings }) => (typeof settings['calendar'] === 'string' && settings['calendar'] !== '' ? [settings['calendar']] : [])));
}

/**
 * The calendars as a page reads them: the calendars, and their appointments in one list with the calendar they are of.
 * Away from home only titles and times: no places, and no names or sources of the calendars. A calendar of an app is
 * called after its name there, so it gets another, unless a widget was set to show it: the layouts name that one anyway.
 */
export function calendarView({ timeZone, calendars }: CalendarsRead, away: { chosen: ReadonlySet<string> } | null = null) {
  let hidden = 0;
  const ids = new Map(calendars.map(({ id }) => [id, away && id.startsWith(APP_PREFIX) && !away.chosen.has(id) ? `away:${hidden += 1}` : id]));
  return {
    timeZone,
    calendars: calendars.map(({ id, name, colour, source, updatedAt, problem }) => (away ? { id: ids.get(id)!, colour, updatedAt, problem } : { id, name, colour, source, updatedAt, problem })),
    events: calendars.flatMap(({ id, events }) => events.map((event) => {
      const [calendar, where] = [ids.get(id)!, away ? {} : { location: event.location ?? null }];
      return 'startDate' in event
        ? { calendar, title: event.title, ...where, startDate: event.startDate, endDate: event.endDate }
        : { calendar, title: event.title, ...where, start: event.start, end: event.end };
    })),
  };
}
export interface StoredApp { id: string; name: string; colour: number; updatedAt: number | null; events: CalendarEvent[] }
export interface StoredCalendars { links: StoredLink[]; apps: StoredApp[] }

export interface CalendarsDeps {
  load(): unknown;
  save(value: StoredCalendars): void;
  /** Whether a calendar widget is on a dashboard of the house. */
  placed(): boolean;
  /** The time zone of the hub. */
  timeZone(): string;
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  fetch?(link: string, known: Validators): Promise<FetchResult>;
  parse?(text: string, options: { now: number; timeZone: string }): Promise<ParseResult>;
  /** Whether an app is installed on the hub. */
  appInstalled?(app: string): boolean | Promise<boolean>;
  /** A route of the back end of a widget of an app; null when there is no key that may do everything. */
  appApi?(app: string, widget: string, method: 'GET', route: string): Promise<{ status: number; body: unknown } | null>;
  newId?(): string;
  log?(message: string): void;
}

interface Link extends StoredLink { failed: CalendarProblem | null }
interface App extends StoredApp { failed: CalendarProblem | null }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const length = (text: string): number => Array.from(text).length;
const header = (value: unknown): string | null => (typeof value === 'string' && value.length <= 200 ? value : null);
const moment = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A random id: randomUUID only exists in a secure context. */
function randomId(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(10));
  return `c-${[...bytes].map((byte) => (byte % 36).toString(36)).join('')}`;
}

const eventsFrom = (raw: unknown): CalendarEvent[] => (Array.isArray(raw) ? raw.map(calendarEventFrom).filter((event) => event !== null).slice(0, EVENTS_MAX) : []);
const colourFrom = (raw: unknown): number | null => (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= CALENDAR_COLOURS ? raw : null);
const nameFrom = (raw: unknown): string | null => {
  const name = cleanText(raw);
  return name !== '' && length(name) <= CALENDAR_NAME_MAX ? name : null;
};

function linkFrom(raw: unknown): Omit<Link, 'colour'> & { colour: number | null } | null {
  if (!isRecord(raw) || typeof raw['id'] !== 'string' || !ID.test(raw['id']) || typeof raw['link'] !== 'string') return null;
  const name = nameFrom(raw['name']);
  const url = calendarUrl(raw['link']);
  if (name === null || !url) return null;
  return {
    id: raw['id'], name, link: url.href, colour: colourFrom(raw['colour']),
    etag: header(raw['etag']), lastModified: header(raw['lastModified']), updatedAt: moment(raw['updatedAt']),
    windowDate: typeof raw['windowDate'] === 'string' && DATE.test(raw['windowDate']) ? raw['windowDate'] : null,
    tooManyRepeats: raw['tooManyRepeats'] === true, events: eventsFrom(raw['events']), failed: null,
  };
}

function appFrom(raw: unknown): Omit<App, 'colour'> & { colour: number | null } | null {
  if (!isRecord(raw) || typeof raw['id'] !== 'string' || !raw['id'].startsWith(APP_PREFIX)) return null;
  const name = nameFrom(raw['name']);
  if (name === null || raw['id'] !== `${APP_PREFIX}${name}`) return null;
  return { id: raw['id'], name, colour: colourFrom(raw['colour']), updatedAt: moment(raw['updatedAt']), events: eventsFrom(raw['events']), failed: null };
}

/** The first colour nobody has; with more calendars than colours, the one used least, the lowest first. */
function freeColour(used: number[]): number {
  let best = 1;
  for (let colour = 1; colour <= CALENDAR_COLOURS; colour += 1) {
    const count = used.filter((one) => one === colour).length;
    if (count === 0) return colour;
    if (count < used.filter((one) => one === best).length) best = colour;
  }
  return best;
}

/** An instant or a date of IcalCalendar as a date in the zone of the hub, and whether it is the midnight that begins it. */
function appDate(value: string, zone: string): { date: string; midnight: boolean } | null {
  if (DATE.test(value)) return { date: value, midnight: true };
  const at = Date.parse(value);
  return /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(at) ? dateInZone(at, zone) : null;
}

/** One event of IcalCalendar in the shape its widget's back end gives; null for anything else. */
function appEvent(item: unknown, zone: string): { calendar: string; event: CalendarEvent } | null {
  if (!isRecord(item)) return null;
  const { id, title, start, end, allDay, calendar, location } = item;
  if (typeof id !== 'string' || typeof title !== 'string' || typeof start !== 'string' || typeof allDay !== 'boolean' || typeof calendar !== 'string') return null;
  if (!(end === null || end === undefined || typeof end === 'string') || !(location === null || location === undefined || typeof location === 'string')) return null;
  // a longer name is cut, as everywhere
  const name = cleanText(calendar, CALENDAR_NAME_MAX);
  if (name === '') return null;
  const place = cleanText(location);
  const text = place === '' ? { title: cleanText(title) } : { title: cleanText(title), location: place };
  if (allDay) {
    const from = appDate(start, zone);
    if (!from) return null;
    const to = typeof end === 'string' ? appDate(end, zone) : null;
    // an end at a midnight is not included; an end later in a day (the end of the last day) is
    let endDate = to === null ? dayAfter(from.date) : to.midnight ? to.date : dayAfter(to.date);
    if (endDate <= from.date) endDate = dayAfter(from.date);
    return { calendar: name, event: { ...text, startDate: from.date, endDate } };
  }
  const at = /^\d{4}-\d{2}-\d{2}T/.test(start) ? Date.parse(start) : Number.NaN;
  if (!Number.isFinite(at)) return null;
  const until = typeof end === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(end) ? Date.parse(end) : at;
  return { calendar: name, event: { ...text, start: at, end: Number.isFinite(until) && until > at ? until : at } };
}

/** The events of IcalCalendar per calendar name, in the order they come; null when the answer has no recognisable shape. */
function appCalendars(body: unknown, zone: string, now: number): Map<string, CalendarEvent[]> | null {
  if (!Array.isArray(body)) return null;
  const items = body.slice(0, APP_ITEMS_MAX);
  const found = new Map<string, CalendarEvent[]>();
  let recognised = 0;
  for (const item of items) {
    const one = appEvent(item, zone);
    if (!one) continue;
    recognised += 1;
    const events = found.get(one.calendar);
    if (events) events.push(one.event);
    else if (found.size < CALENDARS_MAX) found.set(one.calendar, [one.event]);
  }
  if (items.length > 0 && recognised === 0) return null;
  for (const [name, events] of found) {
    const shown = windowEvents(events, now, zone);
    if (shown.length === 0) found.delete(name);
    else found.set(name, shown);
  }
  return found;
}

export function createCalendars(deps: CalendarsDeps) {
  const fetch = deps.fetch ?? ((link: string, known: Validators) => fetchCalendar(link, known));
  const parse = deps.parse ?? ((text: string, options: { now: number; timeZone: string }) => parseCalendar(text, options));
  let links: Link[] = [];
  let apps: App[] = [];
  let appState: AppState = 'none';
  let timer: unknown = null;
  let chain: Promise<unknown> = Promise.resolve();
  let waiting: Promise<void> | null = null;
  let lastRound: number | null = null;

  {
    let raw: unknown = null;
    try {
      raw = deps.load();
    } catch {
      // nothing was kept
    }
    const stored = isRecord(raw) ? raw : {};
    const seen = new Set<string>();
    const used: number[] = [];
    /** Each id once, and each colour once while there are colours left. */
    const take = <T extends { id: string; colour: number | null }>(list: unknown, from: (raw: unknown) => T | null): (T & { colour: number })[] => {
      const taken: (T & { colour: number })[] = [];
      for (const raw of Array.isArray(list) ? list : []) {
        const one = from(raw);
        if (!one || seen.has(one.id) || taken.length >= CALENDARS_MAX) continue;
        seen.add(one.id);
        const colour = one.colour !== null && !used.includes(one.colour) ? one.colour : freeColour(used);
        used.push(colour);
        taken.push({ ...one, colour });
      }
      return taken;
    };
    links = take(stored['links'], linkFrom);
    apps = take(stored['apps'], appFrom);
    if (apps.length > 0) appState = 'ok';
  }

  const toStore = (): StoredCalendars => ({
    links: links.map(({ failed: _failed, ...link }) => ({ ...link, events: [...link.events] })),
    apps: apps.map(({ failed: _failed, ...app }) => ({ ...app, events: [...app.events] })),
  });
  /** What counts as a change: not when it was fetched, nor what the server said of its version. */
  const content = (): string => JSON.stringify({
    links: links.map((link) => [link.id, link.name, link.link, link.colour, link.tooManyRepeats, link.events]),
    apps: apps.map((app) => [app.id, app.name, app.colour, app.events]),
  });
  let saved = content();
  function persist(): void {
    const now = content();
    if (now === saved) return;
    try {
      deps.save(toStore());
      saved = now;
    } catch {
      // tried again at the next change or round
      deps.log?.('Calendars: could not be saved');
    }
  }

  const colours = (): number[] => [...links, ...apps].map((one) => one.colour);
  const problemOf = (link: Link): CalendarProblem | null => link.failed ?? (link.tooManyRepeats ? 'too-many-repeats' : null);
  const info = (one: Link | App, source: CalendarSource): CalendarInfo => ({
    id: one.id, name: one.name, colour: one.colour, source, updatedAt: one.updatedAt, problem: source === 'link' ? problemOf(one as Link) : one.failed,
  });
  const all = (): [Link | App, CalendarSource][] => [...links.map((one): [Link, CalendarSource] => [one, 'link']), ...apps.map((one): [App, CalendarSource] => [one, 'app'])];

  /** One job after another: never two fetches at the same time. */
  function queued<T>(job: () => Promise<T>): Promise<T> {
    const run = chain.then(job, job);
    chain = run.catch(() => undefined);
    return run;
  }

  async function fetchOne(id: string): Promise<void> {
    const link = links.find((one) => one.id === id);
    if (!link) return;
    const now = deps.now();
    const zone = deps.timeZone();
    const window = calendarWindow(now, zone);
    // what the server said of the version only helps while the events were read for the same window
    const known: Validators = link.windowDate === window.startDate ? { etag: link.etag, lastModified: link.lastModified } : {};
    let failed: CalendarProblem | null = null;
    let read: { result: Extract<FetchResult, { kind: 'text' }>; parsed: ParseResult } | null = null;
    let same = false;
    try {
      const result = await fetch(link.link, known);
      if (result.kind === 'problem') failed = result.problem;
      else if (result.kind === 'not-modified') same = true;
      else {
        const parsed = await parse(result.text, { now, timeZone: zone });
        if (parsed.problem === 'not-a-calendar') failed = 'not-a-calendar';
        else read = { result, parsed };
      }
    } catch {
      failed = 'unreachable';
    }
    // removed in the meantime: nothing comes back
    const current = links.find((one) => one.id === id);
    if (!current) return;
    current.failed = failed;
    if (failed) deps.log?.(`Calendar ${id}: ${failed}`);
    if (same) current.updatedAt = now;
    if (read) {
      Object.assign(current, {
        events: read.parsed.events, tooManyRepeats: read.parsed.problem === 'too-many-repeats', updatedAt: now, windowDate: window.startDate,
        etag: read.result.etag, lastModified: read.result.lastModified,
      });
      if (current.tooManyRepeats) deps.log?.(`Calendar ${id}: too-many-repeats`);
    }
    persist();
  }

  /** The calendars of IcalCalendar as it gives them now: one that was there keeps its colour, a new one gets a free one. */
  function setApps(found: Map<string, CalendarEvent[]>, now: number): void {
    const kept = new Map(apps.filter((one) => found.has(one.name)).map((one) => [one.name, one.colour]));
    const used = [...links.map((one) => one.colour), ...kept.values()];
    apps = [...found].map(([name, events]) => {
      let colour = kept.get(name);
      if (colour === undefined) {
        colour = freeColour(used);
        used.push(colour);
      }
      return { id: `${APP_PREFIX}${name}`, name, colour, updatedAt: now, events, failed: null };
    });
  }

  async function readApp(): Promise<void> {
    const installed = await Promise.resolve(deps.appInstalled?.(ICAL_APP) ?? false).catch(() => false);
    const now = deps.now();
    if (!installed) {
      appState = 'none';
      apps = [];
      return;
    }
    const answer = deps.appApi ? await deps.appApi(ICAL_APP, ICAL_WIDGET, 'GET', ICAL_ROUTE).catch(() => undefined) : null;
    if (answer === null || answer?.status === 401 || answer?.status === 403) {
      appState = 'needs-key';
      apps = [];
      return;
    }
    if (answer === undefined || answer.status !== 200) {
      for (const app of apps) app.failed = 'unreachable';
      deps.log?.('IcalCalendar: unreachable');
      return;
    }
    const found = appCalendars(answer.body, deps.timeZone(), now);
    if (!found) {
      appState = 'unreadable';
      deps.log?.('IcalCalendar: unreadable');
      return;
    }
    appState = 'ok';
    setApps(found, now);
  }

  async function round(): Promise<void> {
    if (!deps.placed()) return;
    lastRound = deps.now();
    for (const { id } of [...links]) await fetchOne(id);
    await readApp();
    persist();
  }

  /** Fetches every calendar, one after another, when a calendar widget is placed; a round that waits is not asked twice. */
  function refresh(): Promise<void> {
    if (waiting) return waiting;
    const mine = queued(async () => {
      waiting = null;
      try {
        await round();
      } catch {
        // never a rejection nobody hears: the next round tries again
        deps.log?.('Calendars: a round failed');
      }
    });
    waiting = mine;
    return mine;
  }

  function arm(): void {
    timer = deps.setTimeout(() => {
      timer = null;
      arm();
      void refresh();
    }, CALENDAR_REFRESH_MS);
  }

  return {
    /** For the settings of the app: every calendar, how it is doing and how many events it has now; never a link. */
    list(): { calendars: ListedCalendar[]; app: AppState } {
      const now = deps.now();
      const zone = deps.timeZone();
      return { calendars: all().map(([one, source]) => ({ ...info(one, source), count: windowEvents(one.events, now, zone).length })), app: appState };
    },
    /** For the pages: the calendars and their events in the window of now; nothing while no calendar widget is placed. */
    read(): CalendarsRead {
      const zone = deps.timeZone();
      const now = deps.now();
      // what is kept is given at once, so a widget that was just placed is filled; and fetched now when it is old
      if (deps.placed() && (lastRound === null || now - lastRound > CALENDAR_REFRESH_MS + 60_000)) void refresh();
      return { timeZone: zone, calendars: all().map(([one, source]) => ({ ...info(one, source), events: windowEvents(one.events, now, zone) })) };
    },
    /** Adds a calendar link from the settings of the app, and fetches it at once; done when that fetch is. */
    async add(link: unknown, name: unknown): Promise<AddResult> {
      const url = typeof link === 'string' ? calendarUrl(link) : null;
      if (!url) return { ok: false, problem: 'bad-link' };
      const shown = nameFrom(name);
      if (shown === null) return { ok: false, problem: 'bad-name' };
      if (links.some((one) => one.link === url.href)) return { ok: false, problem: 'exists' };
      if (links.length >= CALENDARS_MAX) return { ok: false, problem: 'too-many' };
      const taken = new Set(all().map(([one]) => one.id));
      let id = (deps.newId ?? randomId)();
      for (let tries = 0; taken.has(id) && tries < 10; tries += 1) id = (deps.newId ?? randomId)();
      if (taken.has(id) || !ID.test(id)) return { ok: false, problem: 'too-many' };
      links.push({ id, name: shown, link: url.href, colour: freeColour(colours()), etag: null, lastModified: null, updatedAt: null, windowDate: null, tooManyRepeats: false, events: [], failed: null });
      persist();
      await queued(() => fetchOne(id));
      const added = links.find((one) => one.id === id);
      return { ok: true, id, problem: added ? problemOf(added) : null };
    },
    /** Removes a calendar link; the calendars of IcalCalendar are removed in that app. */
    remove(id: unknown): RemoveResult {
      if (typeof id !== 'string') return 'not-found';
      if (apps.some((one) => one.id === id)) return 'not-removable';
      const before = links.length;
      links = links.filter((one) => one.id !== id);
      if (links.length === before) return 'not-found';
      persist();
      return 'removed';
    },
    refresh,
    /** Fetches now when a widget is placed, and every 15 minutes. */
    start(): void {
      if (timer !== null) return;
      arm();
      void refresh();
    },
    stop(): void {
      if (timer !== null) deps.clearTimeout(timer);
      timer = null;
    },
  };
}

export type Calendars = ReturnType<typeof createCalendars>;
