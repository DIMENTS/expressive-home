// The calendars the app on the hub reads for the dashboard, as it answers them: their names, a colour number and the
// appointments of the days around now. Days are counted in the time zone of the hub. Whatever else comes is left out,
// so nothing like the address of a calendar can reach a tile.

export interface CalendarInfo {
  id: string;
  name: string;
  /** 1 to 6: one of the colours of calendars of the theme. */
  colour: number;
  source: 'link' | 'app';
  /** When it was last read, in ms; null when never. */
  updatedAt: number | null;
  /** What went wrong the last time, in a fixed word; null when nothing. */
  problem: string | null;
}

export interface CalendarEvent {
  calendar: string;
  title: string;
  location: string | null;
  allDay: boolean;
  /** In ms; for a whole day null. */
  start: number | null;
  end: number | null;
  /** For a whole day, as the hub counts days: the first day, and the day after the last. */
  startDate: string | null;
  endDate: string | null;
  /** The first and the last day it is on, in the time zone of the hub: worked out once, when it is read. */
  firstDay: string;
  lastDay: string;
}

export interface Calendar { timeZone: string; calendars: CalendarInfo[]; events: CalendarEvent[] }

/** How long a text may be, and how many appointments are read at most. */
export const CALENDAR_LIMITS = { text: 200, events: 2400 } as const;
/** How many days ahead the next appointment is looked for. */
export const NEXT_DAYS = 7;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, CALENDAR_LIMITS.text) : null);
const time = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

function zoneOf(value: unknown): string | null {
  if (typeof value !== 'string' || value === '') return null;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return value;
  } catch {
    return null;
  }
}

function infoOf(raw: unknown): CalendarInfo | null {
  if (!isRecord(raw)) return null;
  // away from home a calendar comes without its name
  const [id, name] = [text(raw['id']), text(raw['name']) ?? ''];
  const colour = raw['colour'];
  if (id === null || typeof colour !== 'number' || !Number.isInteger(colour) || colour < 1 || colour > 6) return null;
  return { id, name, colour, source: raw['source'] === 'app' ? 'app' : 'link', updatedAt: time(raw['updatedAt']), problem: text(raw['problem']) };
}

function eventOf(raw: unknown, ids: ReadonlySet<string>, timeZone: string): CalendarEvent | null {
  if (!isRecord(raw)) return null;
  const [calendar, title] = [text(raw['calendar']), text(raw['title'])];
  if (calendar === null || !ids.has(calendar) || title === null) return null;
  const location = text(raw['location']);
  const [startDate, endDate] = [raw['startDate'], raw['endDate']];
  if (typeof startDate === 'string' && typeof endDate === 'string' && DATE.test(startDate) && DATE.test(endDate) && endDate > startDate) {
    return { calendar, title, location, allDay: true, start: null, end: null, startDate, endDate, firstDay: startDate, lastDay: addDays(endDate, -1) };
  }
  const [start, end] = [time(raw['start']), time(raw['end'])];
  if (start === null || end === null || end < start) return null;
  return { calendar, title, location, allDay: false, start, end, startDate: null, endDate: null, firstDay: dayOf(start, timeZone), lastDay: dayOf(Math.max(start, end - 1), timeZone) };
}

/** One way of writing days per time zone: making one is slow, and a calendar asks thousands of times. */
const DAY_FORMATS = new Map<string, Intl.DateTimeFormat>();

/** The day of a moment in a time zone, as "2026-11-30". */
export function dayOf(ms: number, timeZone: string): string {
  let format = DAY_FORMATS.get(timeZone);
  if (!format) DAY_FORMATS.set(timeZone, format = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }));
  return format.format(ms);
}

/** A day so many days after another. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** How many days lie between two days. */
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** In order: by day, a whole day before what has a time, then by time. */
const order = (event: CalendarEvent): string => (event.allDay ? `${event.firstDay}|0|` : `${event.firstDay}|1|${String(event.start).padStart(16, '0')}`);

/** What the hub answered, read with care; null when it is not a calendar answer. */
export function readCalendar(raw: unknown): Calendar | null {
  if (!isRecord(raw)) return null;
  const timeZone = zoneOf(raw['timeZone']);
  if (timeZone === null || !Array.isArray(raw['calendars']) || !Array.isArray(raw['events'])) return null;
  const calendars = raw['calendars'].map(infoOf).filter((info): info is CalendarInfo => info !== null);
  const ids = new Set(calendars.map((info) => info.id));
  const keyed = raw['events'].slice(0, CALENDAR_LIMITS.events).map((event) => eventOf(event, ids, timeZone))
    .filter((event): event is CalendarEvent => event !== null).map((event) => ({ event, key: order(event) }));
  keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return { timeZone, calendars, events: keyed.map(({ event }) => event) };
}

export interface CalendarChoice {
  /** Only these calendars; absent or empty is all of them. */
  calendars?: readonly string[];
}

const chosen = (calendar: Calendar, choice: CalendarChoice): CalendarEvent[] =>
  (choice.calendars && choice.calendars.length > 0 ? calendar.events.filter((event) => choice.calendars!.includes(event.calendar)) : calendar.events);

/** The appointment that runs now or comes first in the coming days, the day it is on (0 is today), and how many come after it today. */
export function calendarNext(calendar: Calendar, now: number, choice: CalendarChoice): { event: CalendarEvent | null; day: number; laterToday: number } {
  const today = dayOf(now, calendar.timeZone);
  const last = addDays(today, NEXT_DAYS - 1);
  const timed = chosen(calendar, choice).filter((event) => !event.allDay && event.end! > now && event.firstDay <= last);
  const event = timed[0] ?? null;
  if (!event) return { event: null, day: 0, laterToday: 0 };
  const day = Math.max(0, daysBetween(today, event.firstDay));
  const laterToday = day === 0 ? timed.filter((other) => other !== event && other.firstDay === today).length : 0;
  return { event, day, laterToday };
}

export interface CalendarDayEvent extends CalendarEvent { over: boolean }
export interface CalendarDay { day: number; date: string; allDay: CalendarEvent[]; timed: CalendarDayEvent[] }

/** Today and the days after it: what lasts the whole day apart; today from now on, unless what is over is asked for too. */
export function calendarDays(calendar: Calendar, now: number, options: CalendarChoice & { count: number; past?: boolean }): CalendarDay[] {
  const { timeZone } = calendar;
  const today = dayOf(now, timeZone);
  const events = chosen(calendar, options);
  return Array.from({ length: options.count }, (_, day): CalendarDay => {
    const date = addDays(today, day);
    const allDay = events.filter((event) => event.allDay && event.firstDay <= date && date <= event.lastDay);
    const timed = events
      .filter((event) => !event.allDay && event.firstDay <= date && date <= event.lastDay)
      .map((event) => ({ ...event, over: event.end! <= now }))
      .filter((event) => day > 0 || options.past === true || !event.over);
    return { day, date, allDay, timed };
  });
}
