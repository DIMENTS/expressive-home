import { expect, test } from 'vitest';
import { calendarDays, calendarNext, readCalendar, type Calendar } from '../../src/widgets/calendar';
import { busyTime } from '../helpers/busy-for';

// What the hub says of its calendars, read with care, and what the widget makes of it in the time zone of the hub.

const ZONE = 'Europe/Amsterdam';
/** Monday 30 November 2026, 11:08 in Amsterdam. */
const NOW = Date.UTC(2026, 10, 30, 10, 8);
const at = (day: number, hour: number, minute = 0) => Date.UTC(2026, 10, day, hour - 1, minute);

const raw = {
  timeZone: ZONE,
  calendars: [
    { id: 'a', name: 'Gezin', colour: 1, source: 'link', updatedAt: NOW - 60_000, problem: null },
    { id: 'b', name: 'Werk', colour: 2, source: 'link', updatedAt: NOW - 60_000, problem: null },
    { id: 'app:no.runely.calendar:Sport', name: 'Sport', colour: 3, source: 'app', updatedAt: null, problem: 'unreachable', link: 'https://example.com/secret.ics' },
  ],
  events: [
    { calendar: 'b', title: 'Overleg', location: null, start: at(30, 9, 30), end: at(30, 10) },
    { calendar: 'a', title: 'Oud papier buiten zetten', location: null, startDate: '2026-11-30', endDate: '2026-12-01' },
    { calendar: 'a', title: 'Tandarts', location: 'Dorpsstraat 12', start: at(30, 14, 30), end: at(30, 15) },
    { calendar: 'app:no.runely.calendar:Sport', title: 'Voetbaltraining', location: null, start: at(30, 19), end: at(30, 20, 30) },
    { calendar: 'a', title: 'Bakker bezorgt', location: null, start: Date.UTC(2026, 11, 1, 7, 15), end: Date.UTC(2026, 11, 1, 7, 30) },
    { calendar: 'a', title: 'Verjaardag oma', location: null, startDate: '2026-12-02', endDate: '2026-12-03' },
    { calendar: 'zz', title: 'Of a calendar that is not there', location: null, start: at(30, 12), end: at(30, 13) },
    { calendar: 'a', title: 42, start: 'soon' },
  ],
};

test('it reads what it knows and leaves out the rest: an unknown calendar, a broken event, and anything like a link', () => {
  const calendar = readCalendar(raw)!;
  expect(calendar.calendars.map((c) => c.id)).toEqual(['a', 'b', 'app:no.runely.calendar:Sport']);
  expect(JSON.stringify(calendar)).not.toContain('secret');
  expect(calendar.events.map((e) => e.title)).toEqual(['Oud papier buiten zetten', 'Overleg', 'Tandarts', 'Voetbaltraining', 'Bakker bezorgt', 'Verjaardag oma']);
  expect([readCalendar(null), readCalendar({ events: 'x' }), readCalendar({ timeZone: ZONE })]).toEqual([null, null, null]);
});

test('the next appointment: the one that runs now or comes first, and how many come after it today', () => {
  const calendar = readCalendar(raw)!;
  expect(calendarNext(calendar, NOW, {})).toEqual({ event: expect.objectContaining({ title: 'Tandarts' }), day: 0, laterToday: 1 });
  // during the dentist it is the dentist still
  expect(calendarNext(calendar, at(30, 14, 45), {}).event?.title).toBe('Tandarts');
  // late in the evening: tomorrow's
  expect(calendarNext(calendar, at(30, 21), {})).toEqual({ event: expect.objectContaining({ title: 'Bakker bezorgt' }), day: 1, laterToday: 0 });
  // only some calendars
  expect(calendarNext(calendar, NOW, { calendars: ['b'] }).event).toBeNull();
});

test('the days: today from now with what lasts the whole day apart, then the days after it', () => {
  const calendar = readCalendar(raw)!;
  const [today, tomorrow, wednesday] = calendarDays(calendar, NOW, { count: 3 });
  expect([today!.day, today!.date, today!.allDay.map((e) => e.title), today!.timed.map((e) => e.title)]).toEqual([0, '2026-11-30', ['Oud papier buiten zetten'], ['Tandarts', 'Voetbaltraining']]);
  expect([tomorrow!.date, tomorrow!.timed.map((e) => e.title)]).toEqual(['2026-12-01', ['Bakker bezorgt']]);
  expect([wednesday!.allDay.map((e) => e.title), wednesday!.timed]).toEqual([['Verjaardag oma'], []]);
  // the window shows the whole day, what is over too
  const [whole] = calendarDays(calendar, NOW, { count: 1, past: true });
  expect(whole!.timed.map((e) => [e.title, e.over])).toEqual([['Overleg', true], ['Tandarts', false], ['Voetbaltraining', false]]);
});

test('a day of the hub is a day in its time zone, also at night and for a device elsewhere', () => {
  const calendar: Calendar = readCalendar({ ...raw, events: [{ calendar: 'a', title: 'Late', location: null, start: Date.UTC(2026, 10, 30, 23, 30), end: Date.UTC(2026, 11, 1, 0, 30) }] })!;
  // 00:30 on Tuesday in Amsterdam, not Monday as in London
  const [, tuesday] = calendarDays(calendar, NOW, { count: 2 });
  expect(tuesday!.timed.map((e) => e.title)).toEqual(['Late']);
});

test('a full calendar (eight calendars of 300) is read and laid out in days quickly, also on a slow tablet', () => {
  const many = { ...raw, events: Array.from({ length: 2400 }, (_, i) => ({ calendar: ['a', 'b'][i % 2], title: `Afspraak ${i}`, location: null, start: NOW + i * 600_000, end: NOW + i * 600_000 + 1_800_000 })) };
  const started = busyTime();
  const calendar = readCalendar(many)!;
  calendarDays(calendar, NOW, { count: 7, past: true });
  calendarNext(calendar, NOW, {});
  expect(calendar.events).toHaveLength(2400);
  expect(busyTime() - started).toBeLessThan(250);
});

test('away from home the calendars come without names or sources: they are read all the same, without a name', () => {
  const away = readCalendar({
    timeZone: ZONE,
    calendars: [{ id: 'a', colour: 1, updatedAt: NOW, problem: null }],
    events: [{ calendar: 'a', title: 'Tandarts', start: at(30, 14, 30), end: at(30, 15) }],
  })!;
  expect(away.calendars).toEqual([{ id: 'a', name: '', colour: 1, source: 'link', updatedAt: NOW, problem: null }]);
  expect(away.events.map((event) => [event.title, event.location])).toEqual([['Tandarts', null]]);
});
