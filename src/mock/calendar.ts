import type { Language } from '../i18n/index';
import { addDays, dayOf } from '../widgets/calendar';

// The calendar of the example house: three calendars with appointments around now, as the app on a hub would answer.

type Words = readonly [nl: string, en: string];
const CALENDARS: readonly { id: string; name: Words; colour: number; source: 'link' | 'app' }[] = [
  { id: 'gezin', name: ['Gezin', 'Family'], colour: 1, source: 'link' },
  { id: 'werk', name: ['Werk', 'Work'], colour: 2, source: 'link' },
  { id: 'app:no.runely.calendar:Sport', name: ['Sport', 'Sport'], colour: 3, source: 'app' },
];
const MINUTE = 60_000;

/** Midnight of a day in a time zone, in ms: the moment whose day it becomes. */
function midnight(date: string, timeZone: string): number {
  const guess = Date.parse(`${date}T00:00:00Z`);
  // the zone is at most fourteen hours away; step back to the first minute that is of this day
  for (let at = guess - 14 * 60 * MINUTE; at <= guess + 14 * 60 * MINUTE; at += 15 * MINUTE) if (dayOf(at, timeZone) === date) return at;
  return guess;
}

/** Appointments of today and the coming days, one of them soon after now. */
export function mockCalendar(now: number, language: Language, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone): unknown {
  const say = (words: Words): string => words[language === 'en' ? 1 : 0];
  const today = dayOf(now, timeZone);
  const at = (day: number, hour: number, minute = 0): number => midnight(addDays(today, day), timeZone) + (hour * 60 + minute) * MINUTE;
  // the next one begins at the next whole half hour after a while
  const soon = Math.ceil((now + 30 * MINUTE) / (30 * MINUTE)) * 30 * MINUTE;
  const timed = (calendar: string, title: Words, start: number, minutes: number, location: string | null = null) => ({ calendar, title: say(title), location, start, end: start + minutes * MINUTE });
  const whole = (calendar: string, title: Words, day: number, days = 1) => ({ calendar, title: say(title), location: null, startDate: addDays(today, day), endDate: addDays(today, day + days) });
  return {
    timeZone,
    calendars: CALENDARS.map(({ id, name, colour, source }) => ({ id, name: say(name), colour, source, updatedAt: now - 4 * MINUTE, problem: null })),
    events: [
      whole('gezin', ['Oud papier buiten zetten', 'Put out the paper recycling'], 0),
      timed('werk', ['Overleg', 'Meeting'], at(0, 9, 30), 30),
      timed('gezin', ['Tandarts', 'Dentist'], soon, 30, 'Dorpsstraat 12'),
      timed('app:no.runely.calendar:Sport', ['Voetbaltraining', 'Football practice'], Math.max(soon + 3 * 60 * MINUTE, at(0, 19)), 90),
      timed('gezin', ['Bakker bezorgt', 'Bakery delivery'], at(1, 8, 15), 15),
      timed('werk', ['Lunch', 'Lunch'], at(1, 12), 60),
      whole('gezin', ['Verjaardag oma', 'Grandma’s birthday'], 2),
      timed('app:no.runely.calendar:Sport', ['Zwemles', 'Swimming lesson'], at(2, 16), 60),
      timed('werk', ['Werkdag thuis', 'Working from home'], at(3, 9), 480),
      whole('gezin', ['Weekendje weg', 'Weekend away'], 4, 3),
    ],
  };
}
