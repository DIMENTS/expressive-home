import ICAL from 'ical.js';
import { setImmediate as nextTurn } from 'node:timers/promises';

// Reading a calendar (iCalendar text) into the events of a short window around today, on the hub. The app runs on one
// thread with the server of the dashboard, so the work is bounded: steps per repeating event, computing time per
// calendar, and room for the server between events.

/** How many days after today are read; the window also holds yesterday. */
export const DAYS_AHEAD = 14;
/** At most this many events per calendar: the earliest. */
export const EVENTS_MAX = 300;
/** A title or place is cut at this many characters. */
export const TEXT_MAX = 200;
/** A repeating event is followed for at most this many times. */
export const REPEAT_STEPS = 2000;
/** Computing time for one calendar, by default. */
export const PARSE_BUDGET_MS = 2000;
/** Inside the library a step may test the rule a number of times; a rule that never comes true ends here. */
const CHECKS_PER_STEP = 25;
/** The clock is looked at once per this many tests of a rule. */
const CHECKS_PER_LOOK = 512;
/** After this long the thread goes to others for a moment. */
const SLICE_MS = 10;
const DAY_MS = 86_400_000;

/** An event with a time: begin and end in milliseconds (UTC); a whole day: dates, the end not included. */
export type CalendarEvent = { title: string; location?: string } & ({ start: number; end: number } | { startDate: string; endDate: string });
export type ParseProblem = 'not-a-calendar' | 'too-many-repeats';
/** The events, earliest first; `too-many-repeats` when a limit was hit (what was read up to then is kept). */
export interface ParseResult { events: CalendarEvent[]; problem: ParseProblem | null }

export interface ParseOptions {
  /** The moment the window is around. */
  now: number;
  /** The time zone of the hub: of today, and of times without a zone. */
  timeZone: string;
  budgetMs?: number;
  /** A clock for the computing time, in milliseconds. */
  clock?(): number;
  /** Gives the thread to others for a moment. */
  pause?(): Promise<void>;
}

// ——— time zones, through the zone database of the runtime ———

interface Wall { year: number; month: number; day: number; hour: number; minute: number; second: number }

const formats = new Map<string, Intl.DateTimeFormat | null>();

function formatIn(zone: string): Intl.DateTimeFormat | null {
  const known = formats.get(zone);
  if (known !== undefined) return known;
  let format: Intl.DateTimeFormat | null = null;
  try {
    format = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  } catch {
    // not a zone
  }
  // names come from calendars on the internet: never an endless list
  if (formats.size >= 64) formats.clear();
  formats.set(zone, format);
  return format;
}

const isZone = (zone: unknown): zone is string => typeof zone === 'string' && zone !== '' && zone.length <= 64 && formatIn(zone) !== null;

function wallAt(at: number, zone: string): Wall {
  const parts = formatIn(zone)!.formatToParts(at);
  const get = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24, minute: get('minute'), second: get('second') };
}

const wallMs = (wall: Wall): number => Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);

function offsetAt(at: number, zone: string): number {
  const whole = Math.floor(at / 1000) * 1000;
  return wallMs(wallAt(whole, zone)) - whole;
}

/** The moment a clock in a zone shows a time; a time skipped by summer time lands just after the gap. */
function zonedToUtc(wall: Wall, zone: string): number {
  const guess = wallMs(wall);
  return guess - offsetAt(guess - offsetAt(guess, zone), zone);
}

const pad = (value: number, length: number): string => String(value).padStart(length, '0');
const dateText = (wall: Pick<Wall, 'year' | 'month' | 'day'>): string => `${pad(wall.year, 4)}-${pad(wall.month, 2)}-${pad(wall.day, 2)}`;
const midnight = (year: number, month: number, day: number): Wall => {
  const date = new Date(Date.UTC(year, month - 1, day));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), hour: 0, minute: 0, second: 0 };
};

/** The window that is read: from the midnight that begins yesterday to the one that ends the 14th day after today. */
export function calendarWindow(now: number, timeZone: string): { start: number; end: number; startDate: string; endDate: string } {
  const zone = isZone(timeZone) ? timeZone : 'UTC';
  const today = wallAt(now, zone);
  const first = midnight(today.year, today.month, today.day - 1);
  const last = midnight(today.year, today.month, today.day + DAYS_AHEAD + 1);
  return { start: zonedToUtc(first, zone), end: zonedToUtc(last, zone), startDate: dateText(first), endDate: dateText(last) };
}

// ——— reading ———

type Time = ICAL.Time;
type Component = ICAL.Component;

/** A limit of one repeating event was hit. */
const TOO_MANY = new Error('too many repeats');
/** The computing time of the calendar is up. */
const OUT_OF_TIME = new Error('out of time');

/**
 * Called for every test of a recurrence rule inside the library, while an event is worked out. Some rules never come
 * true (a day 30 of February every day), and the library would look for them forever.
 */
let guard: (() => void) | null = null;
{
  const iterator = ICAL.RecurIterator.prototype as unknown as Record<string, unknown>;
  const check = iterator['check_contracting_rules'];
  if (typeof check === 'function') {
    iterator['check_contracting_rules'] = function guarded(this: unknown, ...args: unknown[]): unknown {
      guard?.();
      return (check as (...rest: unknown[]) => unknown).apply(this, args);
    };
  }
}

/** The calendars in a text; null when it holds none. */
function calendarsIn(text: string): Component[] | null {
  if (!/BEGIN:VCALENDAR/i.test(text)) return null;
  let parsed: unknown;
  try {
    parsed = ICAL.parse(text);
  } catch {
    return null;
  }
  const list: unknown[] = Array.isArray(parsed) && Array.isArray(parsed[0]) ? parsed : [parsed];
  const roots = list.filter((jcal): jcal is unknown[] => Array.isArray(jcal) && jcal[0] === 'vcalendar').map((jcal) => new ICAL.Component(jcal));
  return roots.length > 0 ? roots : null;
}

/** On one line, without control characters, cut at 200 characters (never in the middle of one). */
export function cleanText(value: unknown, max = TEXT_MAX): string {
  if (typeof value !== 'string') return '';
  const flat = value.slice(0, max * 8).replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim();
  const points = Array.from(flat.slice(0, max * 2));
  return points.length > max ? points.slice(0, max).join('').trimEnd() : flat;
}

/** The date a moment falls on in a zone, and whether it is the midnight that begins it. */
export function dateInZone(at: number, timeZone: string): { date: string; midnight: boolean } {
  const wall = wallAt(at, isZone(timeZone) ? timeZone : 'UTC');
  return { date: dateText(wall), midnight: wall.hour === 0 && wall.minute === 0 && wall.second === 0 };
}

/** The date after a date. */
export function dayAfter(date: string): string {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return dateText(midnight(year, month, day + 1));
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** An event as read here (as it was kept), with its own fields only; null for anything else. */
export function calendarEventFrom(value: unknown): CalendarEvent | null {
  if (typeof value !== 'object' || value === null) return null;
  const { title, location, start, end, startDate, endDate } = value as Record<string, unknown>;
  const place = typeof location === 'string' && location.length <= TEXT_MAX * 2 ? location : undefined;
  if (typeof title !== 'string' || title.length > TEXT_MAX * 2 || (location !== undefined && place === undefined)) return null;
  const text = place === undefined ? { title } : { title, location: place };
  if (start !== undefined) return typeof start === 'number' && Number.isFinite(start) && typeof end === 'number' && Number.isFinite(end) && end >= start ? { ...text, start, end } : null;
  return typeof startDate === 'string' && DATE.test(startDate) && typeof endDate === 'string' && DATE.test(endDate) && endDate > startDate ? { ...text, startDate, endDate } : null;
}

/** The events of a list that lie in the window around now, earliest first, at most 300. */
export function windowEvents(events: readonly CalendarEvent[], now: number, timeZone: string): CalendarEvent[] {
  const zone = isZone(timeZone) ? timeZone : 'UTC';
  const window = calendarWindow(now, zone);
  const found: { at: number; end: number; event: CalendarEvent }[] = [];
  for (const event of events) {
    if ('start' in event) {
      if ((event.end > event.start ? event.end <= window.start : event.start < window.start) || event.start >= window.end) continue;
      found.push({ at: event.start, end: event.end, event });
    } else {
      if (event.endDate <= window.startDate || event.startDate >= window.endDate) continue;
      const [year = 0, month = 1, day = 1] = event.startDate.split('-').map(Number);
      const at = zonedToUtc(midnight(year, month, day), zone);
      found.push({ at, end: at, event });
    }
  }
  found.sort((a, b) => a.at - b.at || a.end - b.end);
  return found.slice(0, EVENTS_MAX).map((one) => one.event);
}

const tzidOf = (component: Component, name: string): string | null => {
  const tzid = component.getFirstProperty(name)?.getParameter('tzid');
  return typeof tzid === 'string' ? tzid : null;
};
const cancelled = (component: Component): boolean => String(component.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED';

/** The events of one UID: the series (normally one) and the times of it that were changed. */
interface Series { masters: Component[]; exceptions: Component[] }

function seriesIn(root: Component): Series[] {
  const byUid = new Map<string, Series>();
  const all: Series[] = [];
  for (const vevent of root.getAllSubcomponents('vevent')) {
    const uid = vevent.getFirstPropertyValue('uid');
    const key = typeof uid === 'string' && uid !== '' ? uid : null;
    let series = key === null ? undefined : byUid.get(key);
    if (!series) {
      series = { masters: [], exceptions: [] };
      all.push(series);
      if (key !== null) byUid.set(key, series);
    }
    (vevent.hasProperty('recurrence-id') ? series.exceptions : series.masters).push(vevent);
  }
  return all;
}

interface Found { at: number; end: number; event: CalendarEvent }

/** The reading of one calendar. */
class Reading {
  readonly window: ReturnType<typeof calendarWindow>;
  readonly found: Found[] = [];
  problem: ParseProblem | null = null;
  /** The zone of floating times in the calendar that is read now. */
  floating: string;
  private used = 0;
  private sliceStart: number;

  constructor(private readonly options: ParseOptions, readonly zone: string, private readonly budget: number, private readonly clock: () => number) {
    this.window = calendarWindow(options.now, zone);
    this.floating = zone;
    this.sliceStart = clock();
  }

  spent(): number {
    return this.used + (this.clock() - this.sliceStart);
  }

  async breathe(): Promise<void> {
    const now = this.clock();
    if (now - this.sliceStart < SLICE_MS) return;
    this.used += now - this.sliceStart;
    await (this.options.pause ?? (() => nextTurn()))();
    this.sliceStart = this.clock();
  }

  /** The moment of a time: by its zone when that is known, else as floating. */
  utc(time: Time, tzid: string | null): number {
    const zone = time.zone;
    if (zone === ICAL.Timezone.utcTimezone) return time.toUnixTime() * 1000;
    const named = isZone(zone?.tzid) ? zone!.tzid : isZone(tzid) ? tzid : null;
    if (named) return zonedToUtc(time, named);
    // a description in the calendar under a name the zone database does not know
    if (zone && zone !== ICAL.Timezone.localTimezone) return time.toUnixTime() * 1000;
    return zonedToUtc(time, this.floating);
  }

  /** What a time of a series is known by, to match a changed time with it. */
  key(time: Time, tzid: string | null): string {
    return time.isDate ? `d${dateText(time)}` : `t${this.utc(time, tzid)}`;
  }

  /** Whether the series has reached the end of the window. */
  beyond(time: Time, tzid: string | null): boolean {
    return time.isDate ? dateText(time) >= this.window.endDate : this.utc(time, tzid) >= this.window.end;
  }

  add(component: Component, start: Time, end: Time, startTzid: string | null, endTzid: string | null): void {
    const title = cleanText(component.getFirstPropertyValue('summary'));
    const location = cleanText(component.getFirstPropertyValue('location'));
    const text = location === '' ? { title } : { title, location };
    if (start.isDate) {
      const startDate = dateText(start);
      let endDate = dateText(end);
      if (endDate <= startDate) endDate = dateText(midnight(start.year, start.month, start.day + 1));
      if (endDate <= this.window.startDate || startDate >= this.window.endDate) return;
      const at = zonedToUtc(midnight(start.year, start.month, start.day), this.zone);
      this.keep({ at, end: at, event: { ...text, startDate, endDate } });
      return;
    }
    const from = this.utc(start, startTzid);
    const to = Math.max(from, end.isDate ? from : this.utc(end, endTzid));
    if ((to > from ? to <= this.window.start : from < this.window.start) || from >= this.window.end) return;
    this.keep({ at: from, end: to, event: { ...text, start: from, end: to } });
  }

  private keep(found: Found): void {
    this.found.push(found);
    if (this.found.length > EVENTS_MAX * 2) this.tidy();
  }

  tidy(): void {
    this.found.sort((a, b) => a.at - b.at || a.end - b.end);
    this.found.length = Math.min(this.found.length, EVENTS_MAX);
  }

  /** Watches the tests of rules inside the library while one series is worked out. */
  watch<T>(work: () => T): T {
    let checks = 0;
    guard = () => {
      checks += 1;
      if (checks > REPEAT_STEPS * CHECKS_PER_STEP) throw TOO_MANY;
      if (checks % CHECKS_PER_LOOK === 0 && this.spent() > this.budget) throw OUT_OF_TIME;
    };
    try {
      return work();
    } finally {
      guard = null;
    }
  }

  outOfTime(): boolean {
    return this.spent() > this.budget;
  }
}

/**
 * Where a daily or weekly series can begin without changing its times: a whole number of its periods later, well before
 * the window. A daily event from years ago then does not run into the limit of steps.
 */
function fastForward(start: Time, rules: ICAL.Recur[], master: Component, durationDays: number, windowStartDate: string): Time {
  const rule = rules[0];
  if (rules.length !== 1 || !rule || master.hasProperty('rdate') || rule.count || (rule.freq !== 'DAILY' && rule.freq !== 'WEEKLY')) return start;
  const period = (rule.freq === 'WEEKLY' ? 7 : 1) * Math.max(1, rule.interval || 1);
  const room = (Date.parse(windowStartDate) - Date.UTC(start.year, start.month - 1, start.day)) / DAY_MS - durationDays - 2;
  const periods = Math.floor(room / period);
  if (!(periods > 1)) return start;
  const moved = start.clone();
  // the clock time stays; the first time given is always well before the window, so it does not matter that it may
  // not fit the rule
  moved.adjust(periods * period, 0, 0, 0);
  return moved;
}

function expandMaster(reading: Reading, master: Component, changed: Set<string>): void {
  const event = new ICAL.Event(master, { exceptions: [] });
  const start = event.startDate;
  if (!start) return;
  const startTzid = tzidOf(master, 'dtstart');
  if (!event.isRecurring()) {
    reading.add(master, start, event.endDate, startTzid, tzidOf(master, 'dtend') ?? startTzid);
    return;
  }
  // loose dates are sorted one by one before anything is checked: a great many of them would hold the hub up
  const loose = ['rdate', 'exdate'].reduce((n, name) => n + master.getAllProperties(name).reduce((m, property) => m + property.getValues().length, 0), 0);
  if (loose > REPEAT_STEPS) throw TOO_MANY;
  const rules = master.getAllProperties('rrule').map((property) => property.getFirstValue() as ICAL.Recur);
  // a rule of seconds or minutes is never followed
  if (rules.some((rule) => rule.freq === 'SECONDLY' || rule.freq === 'MINUTELY')) throw TOO_MANY;
  const duration = event.duration;
  const durationDays = Math.max(0, Math.ceil(duration.toSeconds() / 86_400));
  const expansion = new ICAL.RecurExpansion({ component: master, dtstart: fastForward(start, rules, master, durationDays, reading.window.startDate) });
  for (let steps = 0; ; steps += 1) {
    if (steps >= REPEAT_STEPS) throw TOO_MANY;
    const next = expansion.next() as Time | undefined;
    if (!next || reading.beyond(next, startTzid)) return;
    if (changed.has(reading.key(next, startTzid))) continue;
    const end = next.clone();
    end.addDuration(duration);
    reading.add(master, next, end, startTzid, startTzid);
  }
}

function expandSeries(reading: Reading, series: Series): void {
  const masters = series.masters.filter((master) => !cancelled(master));
  // a series that was called off takes its changed times with it
  if (series.masters.length > 0 && masters.length === 0) return;
  const changed = new Set<string>();
  for (const exception of series.exceptions) {
    const id = exception.getFirstPropertyValue('recurrence-id');
    if (id instanceof ICAL.Time) changed.add(reading.key(id, tzidOf(exception, 'recurrence-id')));
  }
  let problem: unknown = null;
  for (const master of masters) {
    try {
      expandMaster(reading, master, changed);
    } catch (error) {
      if (error === OUT_OF_TIME) throw error;
      problem ??= error;
    }
  }
  // a time that was struck out stays out, also when it was changed too
  const struck = new Set<string>();
  for (const master of masters) {
    for (const property of master.getAllProperties('exdate')) {
      const tzid = property.getParameter('tzid');
      for (const value of property.getValues()) if (value instanceof ICAL.Time) struck.add(reading.key(value, typeof tzid === 'string' ? tzid : null));
    }
  }
  for (const exception of series.exceptions) {
    if (cancelled(exception)) continue;
    try {
      const id = exception.getFirstPropertyValue('recurrence-id');
      if (id instanceof ICAL.Time && struck.has(reading.key(id, tzidOf(exception, 'recurrence-id')))) continue;
      const event = new ICAL.Event(exception, { exceptions: [] });
      const start = event.startDate;
      const startTzid = tzidOf(exception, 'dtstart');
      if (start) reading.add(exception, start, event.endDate, startTzid, tzidOf(exception, 'dtend') ?? startTzid);
    } catch {
      // a broken event is skipped
    }
  }
  if (problem !== null) throw problem;
}

/**
 * The events of a calendar between the start of yesterday and 14 days ahead, in the time zone of the hub. Repeats are
 * worked out with their exceptions and moved times; what was cancelled goes; times without a zone are in the zone of
 * the calendar (X-WR-TIMEZONE) or else of the hub. Never throws.
 */
export async function parseCalendar(text: string, options: ParseOptions): Promise<ParseResult> {
  const roots = calendarsIn(text);
  if (!roots) return { events: [], problem: 'not-a-calendar' };
  const zone = isZone(options.timeZone) ? options.timeZone : 'UTC';
  const reading = new Reading(options, zone, options.budgetMs ?? PARSE_BUDGET_MS, options.clock ?? (() => performance.now()));
  try {
    for (const root of roots) {
      const own = root.getFirstPropertyValue('x-wr-timezone');
      reading.floating = isZone(own) ? own : zone;
      for (const series of seriesIn(root)) {
        if (reading.outOfTime()) throw OUT_OF_TIME;
        try {
          reading.watch(() => expandSeries(reading, series));
        } catch (error) {
          if (error === OUT_OF_TIME) throw error;
          if (error === TOO_MANY) reading.problem = 'too-many-repeats';
          // anything else: a broken event, skipped
        }
        await reading.breathe();
      }
    }
  } catch (error) {
    // out of time is said; anything else unexpected ends the reading with what was read up to then
    if (error === OUT_OF_TIME) reading.problem = 'too-many-repeats';
  }
  reading.tidy();
  return { events: reading.found.map((found) => found.event), problem: reading.problem };
}
