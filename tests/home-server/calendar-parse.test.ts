import { expect, test, vi } from 'vitest';
import { calendarWindow, cleanText, dateInZone, dayAfter, EVENTS_MAX, calendarEventFrom, PARSE_BUDGET_MS, parseCalendar, TEXT_MAX, windowEvents, type CalendarEvent, type ParseOptions } from '../../src/home-server/calendar-parse';
import { busyTime } from '../helpers/busy-for';

// Reading a calendar: what lies between the start of yesterday and 14 days ahead, in the time zone of the hub.

const AMSTERDAM = 'Europe/Amsterdam';
/** Wednesday 2 December 2026, 11:00 in Amsterdam: the window runs from 1 December to 17 December (not included). */
const NOW = Date.UTC(2026, 11, 2, 10, 0);
const utc = (text: string): number => Date.parse(text);

const VTIMEZONE_AMSTERDAM = [
  'BEGIN:VTIMEZONE', 'TZID:Europe/Amsterdam', 'X-LIC-LOCATION:Europe/Amsterdam',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE',
];
/** As another calendar program writes it: a name that is no zone of the time zone database. */
const VTIMEZONE_WINDOWS = [
  'BEGIN:VTIMEZONE', 'TZID:W. Europe Standard Time',
  'BEGIN:STANDARD', 'DTSTART:16010101T030000', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10', 'END:STANDARD',
  'BEGIN:DAYLIGHT', 'DTSTART:16010101T020000', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3', 'END:DAYLIGHT',
  'END:VTIMEZONE',
];

let uid = 0;
function vevent(lines: string[]): string[] {
  const own = lines.some((line) => line.startsWith('UID:')) ? [] : [`UID:event-${++uid}@test`];
  return ['BEGIN:VEVENT', ...own, 'DTSTAMP:20261101T000000Z', ...lines, 'END:VEVENT'];
}
function ics(parts: string[][], head: string[] = []): string {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//Test//EN', ...head, ...parts.flat(), 'END:VCALENDAR', ''].join('\r\n');
}
/** Read with the time this process works for a clock: what else the computer does uses up nothing of the time a calendar gets. */
const read = (text: string, options: Partial<ParseOptions> = {}) => parseCalendar(text, { now: NOW, timeZone: AMSTERDAM, clock: busyTime, ...options });
const titles = (events: CalendarEvent[]): string[] => events.map((event) => event.title);

test('the window: from the start of yesterday to the end of the 14th day ahead, in the zone of the hub', () => {
  expect(calendarWindow(NOW, AMSTERDAM)).toEqual({ start: utc('2026-11-30T23:00:00Z'), end: utc('2026-12-16T23:00:00Z'), startDate: '2026-12-01', endDate: '2026-12-17' });
  expect(calendarWindow(NOW, 'America/New_York')).toEqual({ start: utc('2026-12-01T05:00:00Z'), end: utc('2026-12-17T05:00:00Z'), startDate: '2026-12-01', endDate: '2026-12-17' });
  // a zone that does not exist counts as UTC
  expect(calendarWindow(NOW, 'Nowhere/Never')).toEqual({ start: utc('2026-12-01T00:00:00Z'), end: utc('2026-12-17T00:00:00Z'), startDate: '2026-12-01', endDate: '2026-12-17' });
});

test.each(['', 'hello', '<!doctype html><html><body>Sign in</body></html>', 'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Someone\r\nEND:VCARD\r\n', 'BEGIN:VCALENDAR\r\nthis is no line of a calendar\r\n'])('what is no calendar says so: %j', async (text) => {
  expect(await read(text)).toEqual({ events: [], problem: 'not-a-calendar' });
});

test('an empty calendar is a calendar', async () => {
  expect(await read(ics([]))).toEqual({ events: [], problem: null });
});

test('a timed event: begin and end in milliseconds (UTC), with its title and place', async () => {
  const text = ics([VTIMEZONE_AMSTERDAM, vevent(['DTSTART;TZID=Europe/Amsterdam:20261203T143000', 'DTEND;TZID=Europe/Amsterdam:20261203T153000', 'SUMMARY:Tandarts', 'LOCATION:Dorpsstraat 1']),
    vevent(['DTSTART:20261204T090000Z', 'DTEND:20261204T100000Z', 'SUMMARY:  Call  ', 'LOCATION:'])]);
  expect(await read(text)).toEqual({
    events: [
      { title: 'Tandarts', location: 'Dorpsstraat 1', start: utc('2026-12-03T13:30:00Z'), end: utc('2026-12-03T14:30:00Z') },
      { title: 'Call', start: utc('2026-12-04T09:00:00Z'), end: utc('2026-12-04T10:00:00Z') },
    ],
    problem: null,
  });
});

test('all-day events are dates, the end not included, also over more days and from before the window', async () => {
  const text = ics([
    vevent(['DTSTART;VALUE=DATE:20261203', 'DTEND;VALUE=DATE:20261204', 'SUMMARY:Vuilnis']),
    vevent(['DTSTART;VALUE=DATE:20261205', 'SUMMARY:Zonder einde']),
    vevent(['DTSTART;VALUE=DATE:20261128', 'DTEND;VALUE=DATE:20261203', 'SUMMARY:Vakantie']),
    vevent(['DTSTART;VALUE=DATE:20261126', 'DTEND;VALUE=DATE:20261201', 'SUMMARY:Voorbij']),
  ]);
  expect((await read(text)).events).toEqual([
    { title: 'Vakantie', startDate: '2026-11-28', endDate: '2026-12-03' },
    { title: 'Vuilnis', startDate: '2026-12-03', endDate: '2026-12-04' },
    { title: 'Zonder einde', startDate: '2026-12-05', endDate: '2026-12-06' },
  ]);
});

test('a yearly all-day event shows on its day in this year', async () => {
  const text = ics([vevent(['DTSTART;VALUE=DATE:19801205', 'DTEND;VALUE=DATE:19801206', 'RRULE:FREQ=YEARLY', 'SUMMARY:Verjaardag']), vevent(['DTSTART;VALUE=DATE:19800310', 'RRULE:FREQ=YEARLY', 'SUMMARY:In maart'])]);
  expect(await read(text)).toEqual({ events: [{ title: 'Verjaardag', startDate: '2026-12-05', endDate: '2026-12-06' }], problem: null });
});

test('a weekly event: an exception goes, a moved one moves, also into the window from after it', async () => {
  const text = ics([VTIMEZONE_AMSTERDAM,
    vevent(['UID:weekly@test', 'DTSTART;TZID=Europe/Amsterdam:20261103T190000', 'DTEND;TZID=Europe/Amsterdam:20261103T200000', 'RRULE:FREQ=WEEKLY;BYDAY=TU', 'EXDATE;TZID=Europe/Amsterdam:20261208T190000', 'SUMMARY:Korfbal']),
    vevent(['UID:weekly@test', 'RECURRENCE-ID;TZID=Europe/Amsterdam:20261215T190000', 'DTSTART;TZID=Europe/Amsterdam:20261216T200000', 'DTEND;TZID=Europe/Amsterdam:20261216T213000', 'SUMMARY:Korfbal (verzet)']),
    vevent(['UID:weekly@test', 'RECURRENCE-ID:20261222T180000Z', 'DTSTART;TZID=Europe/Amsterdam:20261210T190000', 'DTEND;TZID=Europe/Amsterdam:20261210T200000', 'SUMMARY:Korfbal (eerder)']),
    vevent(['UID:weekly@test', 'RECURRENCE-ID;TZID=Europe/Amsterdam:20261201T190000', 'DTSTART;TZID=Europe/Amsterdam:20261229T190000', 'DTEND;TZID=Europe/Amsterdam:20261229T200000', 'SUMMARY:Korfbal (later)']),
  ]);
  expect(await read(text)).toEqual({
    events: [
      { title: 'Korfbal (eerder)', start: utc('2026-12-10T18:00:00Z'), end: utc('2026-12-10T19:00:00Z') },
      { title: 'Korfbal (verzet)', start: utc('2026-12-16T19:00:00Z'), end: utc('2026-12-16T20:30:00Z') },
    ],
    problem: null,
  });
});

test('another weekly event shows every week of the window', async () => {
  const text = ics([VTIMEZONE_AMSTERDAM, vevent(['DTSTART;TZID=Europe/Amsterdam:20261102T090000', 'DTEND;TZID=Europe/Amsterdam:20261102T093000', 'RRULE:FREQ=WEEKLY', 'SUMMARY:Maandag'])]);
  expect((await read(text)).events.map((event) => 'start' in event && new Date(event.start).toISOString())).toEqual(['2026-12-07T08:00:00.000Z', '2026-12-14T08:00:00.000Z']);
});

test('what is cancelled goes: a whole series, or one time of it', async () => {
  const text = ics([
    vevent(['DTSTART:20261203T090000Z', 'DTEND:20261203T100000Z', 'STATUS:CANCELLED', 'SUMMARY:Afgezegd']),
    vevent(['UID:daily@test', 'DTSTART:20261201T120000Z', 'DTEND:20261201T123000Z', 'RRULE:FREQ=DAILY;COUNT=3', 'SUMMARY:Lunch']),
    vevent(['UID:daily@test', 'RECURRENCE-ID:20261202T120000Z', 'DTSTART:20261202T120000Z', 'DTEND:20261202T123000Z', 'STATUS:CANCELLED', 'SUMMARY:Lunch']),
    vevent(['UID:gone@test', 'DTSTART:20261201T150000Z', 'RRULE:FREQ=DAILY;COUNT=3', 'STATUS:CANCELLED', 'SUMMARY:Weg']),
    vevent(['UID:gone@test', 'RECURRENCE-ID:20261202T150000Z', 'DTSTART:20261202T160000Z', 'SUMMARY:Weg']),
  ]);
  expect((await read(text)).events.map((event) => 'start' in event && [event.title, new Date(event.start).toISOString()])).toEqual([['Lunch', '2026-12-01T12:00:00.000Z'], ['Lunch', '2026-12-03T12:00:00.000Z']]);
});

test('a floating time is in the time zone of the hub', async () => {
  const text = ics([vevent(['DTSTART:20261203T090000', 'DTEND:20261203T100000', 'SUMMARY:Zwevend'])]);
  expect((await read(text)).events).toEqual([{ title: 'Zwevend', start: utc('2026-12-03T08:00:00Z'), end: utc('2026-12-03T09:00:00Z') }]);
  expect((await read(text, { timeZone: 'America/New_York' })).events).toEqual([{ title: 'Zwevend', start: utc('2026-12-03T14:00:00Z'), end: utc('2026-12-03T15:00:00Z') }]);
});

test('X-WR-TIMEZONE counts for an event without a zone of its own', async () => {
  const text = ics([VTIMEZONE_AMSTERDAM,
    vevent(['DTSTART:20261203T090000', 'DTEND:20261203T100000', 'SUMMARY:Zwevend']),
    vevent(['DTSTART;TZID=Europe/Amsterdam:20261204T090000', 'DTEND;TZID=Europe/Amsterdam:20261204T100000', 'SUMMARY:Eigen zone']),
    vevent(['DTSTART:20261205T090000Z', 'DTEND:20261205T100000Z', 'SUMMARY:UTC']),
  ], ['X-WR-TIMEZONE:America/New_York']);
  expect((await read(text)).events).toEqual([
    { title: 'Zwevend', start: utc('2026-12-03T14:00:00Z'), end: utc('2026-12-03T15:00:00Z') },
    { title: 'Eigen zone', start: utc('2026-12-04T08:00:00Z'), end: utc('2026-12-04T09:00:00Z') },
    { title: 'UTC', start: utc('2026-12-05T09:00:00Z'), end: utc('2026-12-05T10:00:00Z') },
  ]);
  // an X-WR-TIMEZONE that is no zone: the zone of the hub
  expect((await read(text.replace('America/New_York', 'Mars/Olympus'))).events[0]).toEqual({ title: 'Zwevend', start: utc('2026-12-03T08:00:00Z'), end: utc('2026-12-03T09:00:00Z') });
});

test('a zone named without its description: by its name when that is a zone, else as floating', async () => {
  const text = ics([
    vevent(['DTSTART;TZID=America/New_York:20261203T090000', 'DTEND;TZID=America/New_York:20261203T100000', 'SUMMARY:New York']),
    vevent(['DTSTART;TZID=Somewhere Standard Time:20261204T090000', 'DTEND;TZID=Somewhere Standard Time:20261204T100000', 'SUMMARY:Onbekend']),
  ]);
  expect((await read(text)).events).toEqual([
    { title: 'New York', start: utc('2026-12-03T14:00:00Z'), end: utc('2026-12-03T15:00:00Z') },
    { title: 'Onbekend', start: utc('2026-12-04T08:00:00Z'), end: utc('2026-12-04T09:00:00Z') },
  ]);
});

test.each([
  ['the zone database', [VTIMEZONE_AMSTERDAM], 'Europe/Amsterdam'],
  ['the zone database, without a description', [], 'Europe/Amsterdam'],
  ['a description in the calendar', [VTIMEZONE_WINDOWS], 'W. Europe Standard Time'],
])('summer time ends: 09:00 stays 09:00 on the clock, by %s', async (_how, zones, tzid) => {
  // Saturday 24 October 2026; summer time ends in the night to Sunday
  const text = ics([...zones, vevent([`DTSTART;TZID=${tzid}:20261020T090000`, `DTEND;TZID=${tzid}:20261020T100000`, 'RRULE:FREQ=DAILY;COUNT=10', 'SUMMARY:Ochtend'])]);
  const { events, problem } = await read(text, { now: Date.UTC(2026, 9, 24, 10, 0) });
  expect(problem).toBeNull();
  expect(events.map((event) => 'start' in event && new Date(event.start).toISOString())).toEqual([
    '2026-10-23T07:00:00.000Z', '2026-10-24T07:00:00.000Z', '2026-10-25T08:00:00.000Z', '2026-10-26T08:00:00.000Z', '2026-10-27T08:00:00.000Z', '2026-10-28T08:00:00.000Z', '2026-10-29T08:00:00.000Z',
  ]);
  expect(events.every((event) => 'start' in event && event.end - event.start === 3_600_000)).toBe(true);
});

test('the window starts at the midnight of yesterday also when summer time ends in it', () => {
  expect(calendarWindow(Date.UTC(2026, 9, 26, 10, 0), AMSTERDAM)).toMatchObject({ start: utc('2026-10-24T22:00:00Z'), startDate: '2026-10-25' });
});

test('what is outside the window is left out', async () => {
  const text = ics([
    vevent(['DTSTART:20261120T090000Z', 'DTEND:20261120T100000Z', 'SUMMARY:Vorige week']),
    vevent(['DTSTART:20261220T090000Z', 'DTEND:20261220T100000Z', 'SUMMARY:Over drie weken']),
    vevent(['DTSTART:20261130T220000Z', 'DTEND:20261130T230000Z', 'SUMMARY:Eindigt bij het begin']),
    vevent(['DTSTART:20261130T220000Z', 'DTEND:20261201T010000Z', 'SUMMARY:Loopt door']),
    vevent(['DTSTART:20261216T230000Z', 'DTEND:20261217T010000Z', 'SUMMARY:Begint bij het einde']),
    vevent(['DTSTART;VALUE=DATE:20261217', 'SUMMARY:Dag na het einde']),
    vevent(['DTSTART:20261201T080000Z', 'RRULE:FREQ=DAILY;UNTIL=20261130T000000Z', 'SUMMARY:Herhaling voorbij']),
  ]);
  expect(titles((await read(text)).events)).toEqual(['Loopt door']);
});

test('a daily event from years ago is read up to now without running into the limit', async () => {
  const text = ics([VTIMEZONE_AMSTERDAM, vevent(['DTSTART;TZID=Europe/Amsterdam:20150105T083000', 'DTEND;TZID=Europe/Amsterdam:20150105T090000', 'RRULE:FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR', 'EXDATE;TZID=Europe/Amsterdam:20261209T083000', 'SUMMARY:Stand-up'])]);
  const { events, problem } = await read(text);
  expect(problem).toBeNull();
  // the working days of 1 to 16 December, without the 9th
  expect(events.map((event) => 'start' in event && new Date(event.start).toISOString().slice(0, 16))).toEqual(
    ['01', '02', '03', '04', '07', '08', '10', '11', '14', '15', '16'].map((day) => `2026-12-${day}T07:30`),
  );
});

test('every other week from years ago keeps its own weeks', async () => {
  const text = ics([vevent(['DTSTART:20100105T120000Z', 'DTEND:20100105T130000Z', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH', 'SUMMARY:Om de week'])]);
  const start = Date.UTC(2010, 0, 5, 12);
  const expected: string[] = [];
  for (let at = Date.UTC(2026, 11, 1, 12); at < Date.UTC(2026, 11, 17); at += 86_400_000) {
    const weeks = Math.floor((at - start) / (7 * 86_400_000));
    const day = new Date(at).getUTCDay();
    if (weeks % 2 === 0 && (day === 2 || day === 4)) expected.push(new Date(at).toISOString());
  }
  const { events, problem } = await read(text);
  expect(problem).toBeNull();
  expect(expected.length).toBeGreaterThan(2);
  expect(events.map((event) => 'start' in event && new Date(event.start).toISOString())).toEqual(expected);
});

test('an hourly rule from years ago stops at the limit, quickly, and says so; the rest is still read', async () => {
  const text = ics([vevent(['DTSTART:20150101T000000Z', 'DTEND:20150101T001500Z', 'RRULE:FREQ=HOURLY', 'SUMMARY:Elk uur']), vevent(['DTSTART:20261203T090000Z', 'SUMMARY:Gewoon'])]);
  const started = busyTime();
  const { events, problem } = await read(text);
  expect(busyTime() - started).toBeLessThan(2000);
  expect(problem).toBe('too-many-repeats');
  expect(titles(events)).toEqual(['Gewoon']);
});

test('an hourly rule of now is read', async () => {
  const text = ics([vevent(['DTSTART:20261202T080000Z', 'DTEND:20261202T081500Z', 'RRULE:FREQ=HOURLY;INTERVAL=6;COUNT=4', 'SUMMARY:Elke zes uur'])]);
  expect(await read(text)).toMatchObject({ events: { length: 4 }, problem: null });
});

test.each(['FREQ=MINUTELY', 'FREQ=SECONDLY;INTERVAL=30'])('a rule of seconds or minutes is skipped and said: %s', async (rule) => {
  const text = ics([vevent(['DTSTART:20261202T080000Z', `RRULE:${rule}`, 'SUMMARY:Te vaak']), vevent(['DTSTART:20261203T090000Z', 'SUMMARY:Gewoon'])]);
  expect(await read(text)).toEqual({ events: [{ title: 'Gewoon', start: utc('2026-12-03T09:00:00Z'), end: utc('2026-12-03T09:00:00Z') }], problem: 'too-many-repeats' });
});

test.each(['FREQ=DAILY;BYMONTHDAY=-1', 'FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30', 'FREQ=HOURLY;BYMONTH=2;BYMONTHDAY=30'])('a rule that can never come true stops quickly: %s', async (rule) => {
  const text = ics([vevent(['DTSTART:20261201T080000Z', `RRULE:${rule}`, 'SUMMARY:Nooit']), vevent(['DTSTART:20261203T090000Z', 'SUMMARY:Gewoon'])]);
  const started = busyTime();
  const { events, problem } = await read(text);
  expect(busyTime() - started).toBeLessThan(3000);
  expect(problem).toBe('too-many-repeats');
  expect(titles(events)).toContain('Gewoon');
});

test.each([[PARSE_BUDGET_MS - 1, ['Verjaardag', 'Gewoon'], null], [PARSE_BUDGET_MS + 1, [], 'too-many-repeats']] as const)('without a clock of its own the time counts in milliseconds: after %i of them it read %j', async (taken, found, problem) => {
  const text = ics([VTIMEZONE_AMSTERDAM, vevent(['DTSTART;VALUE=DATE:19801203', 'RRULE:FREQ=YEARLY', 'SUMMARY:Verjaardag']), vevent(['DTSTART;TZID=Europe/Amsterdam:20261203T090000', 'SUMMARY:Gewoon'])]);
  // it begins at nought, and by the first look at the clock so much of it is over
  const clock = vi.spyOn(performance, 'now').mockReturnValue(taken).mockReturnValueOnce(0);
  try {
    const { events, problem: said } = await parseCalendar(text, { now: NOW, timeZone: AMSTERDAM });
    expect([titles(events), said]).toEqual([found, problem]);
  } finally {
    clock.mockRestore();
  }
});

test('a calendar that takes too long to work out stops, and says so', async () => {
  let clock = 0;
  const parts = Array.from({ length: 50 }, (_, i) => vevent([`DTSTART:202612${String(1 + (i % 15)).padStart(2, '0')}T090000Z`, `SUMMARY:E${i}`]));
  const { events, problem } = await read(ics(parts), { clock: () => (clock += 100), budgetMs: 2000 });
  expect(problem).toBe('too-many-repeats');
  expect(events.length).toBeGreaterThan(0);
  expect(events.length).toBeLessThan(50);
});

test('it gives the thread to others in between', async () => {
  let clock = 0;
  let pauses = 0;
  const parts = Array.from({ length: 30 }, (_, i) => vevent([`DTSTART:20261203T${String(i % 24).padStart(2, '0')}0000Z`, `SUMMARY:E${i}`]));
  const { events } = await read(ics(parts), { clock: () => (clock += 5), budgetMs: 100_000, pause: async () => { pauses += 1; } });
  expect(events).toHaveLength(30);
  expect(pauses).toBeGreaterThan(0);
});

test('titles and places are cut at 200 characters, on one line', async () => {
  const long = 'x'.repeat(250);
  const text = ics([vevent(['DTSTART:20261203T090000Z', `SUMMARY:${long}`, `LOCATION:Line one\\nline two ${long}`])]);
  const [event] = (await read(text)).events;
  expect(event!.title).toBe('x'.repeat(TEXT_MAX));
  expect(event!.location).toHaveLength(TEXT_MAX);
  expect(event!.location!.startsWith('Line one line two x')).toBe(true);
  // an emoji is not cut in half
  const emoji = ics([vevent(['DTSTART:20261203T090000Z', `SUMMARY:${'a'.repeat(199)}😀😀`])]);
  expect((await read(emoji)).events[0]!.title).toBe(`${'a'.repeat(199)}😀`);
});

test('at most 300 events, the earliest', async () => {
  const parts = Array.from({ length: 320 }, (_, i) => vevent([`DTSTART:${new Date(Date.UTC(2026, 11, 16, 0) - i * 3_600_000).toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`, `SUMMARY:E${i}`]));
  const { events, problem } = await read(ics(parts));
  expect(problem).toBeNull();
  expect(events).toHaveLength(EVENTS_MAX);
  expect(events[0]!.title).toBe('E319');
  expect(events.at(-1)!.title).toBe('E20');
});

test('an exception without its series is an event of its own; a broken event is skipped', async () => {
  const text = ics([
    vevent(['UID:alone@test', 'RECURRENCE-ID:20261203T090000Z', 'DTSTART:20261203T100000Z', 'DTEND:20261203T110000Z', 'SUMMARY:Alleen']),
    vevent(['DTSTART:garbage', 'SUMMARY:Kapot']),
    vevent(['SUMMARY:Zonder begin']),
    vevent(['DTSTART:20261204T090000Z', 'DTEND:20261204T100000Z']),
  ]);
  expect((await read(text)).events).toEqual([
    { title: 'Alleen', start: utc('2026-12-03T10:00:00Z'), end: utc('2026-12-03T11:00:00Z') },
    { title: '', start: utc('2026-12-04T09:00:00Z'), end: utc('2026-12-04T10:00:00Z') },
  ]);
});

test('events of other series do not mix', async () => {
  const text = ics([
    vevent(['UID:a@test', 'DTSTART:20261201T090000Z', 'RRULE:FREQ=DAILY;COUNT=3', 'SUMMARY:A']),
    vevent(['UID:b@test', 'RECURRENCE-ID:20261202T090000Z', 'DTSTART:20261202T100000Z', 'SUMMARY:B verzet']),
    vevent(['UID:b@test', 'DTSTART:20261201T090000Z', 'RRULE:FREQ=DAILY;COUNT=3', 'SUMMARY:B']),
  ]);
  expect((await read(text)).events.map((event) => 'start' in event && `${event.title} ${new Date(event.start).toISOString().slice(8, 13)}`)).toEqual(
    ['A 01T09', 'B 01T09', 'A 02T09', 'B verzet 02T10', 'A 03T09', 'B 03T09'],
  );
});

test('events kept earlier are cut to the window of now, earliest first', () => {
  const events: CalendarEvent[] = [
    { title: 'Later', start: utc('2026-12-10T09:00:00Z'), end: utc('2026-12-10T10:00:00Z') },
    { title: 'Te vroeg', start: utc('2026-11-29T09:00:00Z'), end: utc('2026-11-29T10:00:00Z') },
    { title: 'Hele dag', startDate: '2026-12-10', endDate: '2026-12-11' },
    { title: 'Voorbij', startDate: '2026-11-28', endDate: '2026-12-01' },
    { title: 'Te laat', startDate: '2026-12-17', endDate: '2026-12-18' },
  ];
  expect(titles(windowEvents(events, NOW, AMSTERDAM))).toEqual(['Hele dag', 'Later']);
  expect(windowEvents(Array.from({ length: 400 }, (_, i) => ({ title: `E${i}`, start: NOW + i, end: NOW + i })), NOW, AMSTERDAM)).toHaveLength(EVENTS_MAX);
});

test.each([
  [{ title: 'A', start: 1, end: 2 }, { title: 'A', start: 1, end: 2 }],
  [{ title: 'A', location: 'B', startDate: '2026-12-01', endDate: '2026-12-02' }, { title: 'A', location: 'B', startDate: '2026-12-01', endDate: '2026-12-02' }],
  [{ title: 'A', start: 1, end: 2, startDate: 'x', link: 'https://example.com/secret' }, { title: 'A', start: 1, end: 2 }],
  [{ title: 'A', start: undefined, startDate: '2026-12-01', endDate: '2026-12-02', extra: 1 }, { title: 'A', startDate: '2026-12-01', endDate: '2026-12-02' }],
  [{ title: 'A', start: 2, end: 1 }, null], [{ title: 'A', start: Number.NaN, end: 1 }, null], [{ title: 'A', start: '1', startDate: '2026-12-01', endDate: '2026-12-02' }, null],
  [{ title: 'A', startDate: '2026-12-02', endDate: '2026-12-02' }, null], [{ title: 'A', startDate: 'morgen', endDate: '2026-12-02' }, null],
  [{ start: 1, end: 2 }, null], [{ title: 'A', location: 5, start: 1, end: 2 }, null], [null, null], ['A', null],
])('an event as it was kept: %j', (value, event) => {
  expect(calendarEventFrom(value)).toEqual(event);
});

test('small helpers: text on one line, dates in a zone, the day after', () => {
  expect(cleanText('  a\n\tb  ')).toBe('a b');
  expect(cleanText(5)).toBe('');
  expect(cleanText('abcdef', 3)).toBe('abc');
  expect(dateInZone(utc('2026-12-02T23:00:00Z'), AMSTERDAM)).toEqual({ date: '2026-12-03', midnight: true });
  expect(dateInZone(utc('2026-12-02T23:00:00Z'), 'UTC')).toEqual({ date: '2026-12-02', midnight: false });
  expect([dayAfter('2026-12-31'), dayAfter('2028-02-28'), dayAfter('2026-03-28')]).toEqual(['2027-01-01', '2028-02-29', '2026-03-29']);
});

test('it never throws: what was read up to something unexpected is given', async () => {
  let clock = 0;
  const parts = Array.from({ length: 5 }, (_, i) => vevent([`DTSTART:20261203T0${i}0000Z`, `SUMMARY:E${i}`]));
  const result = await read(ics(parts), { clock: () => (clock += 20), pause: async () => { throw new Error('gone'); } });
  expect(result.events.length).toBeGreaterThan(0);
  expect(result.events.length).toBeLessThan(5);
});

test('an event with a great many loose dates is not worked out: that would hold the hub up, so it says so; the rest is read', async () => {
  const dates = Array.from({ length: 20_000 }, (_, i) => new Date(Date.UTC(2030, 0, 1) - i * 3_600_000).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')).join(',');
  const text = ics([
    vevent(['SUMMARY:Veel', 'DTSTART:20261203T090000Z', 'RRULE:FREQ=DAILY;COUNT=3', `RDATE:${dates}`]),
    vevent(['SUMMARY:Gewoon', 'DTSTART:20261203T100000Z']),
  ]);
  const started = busyTime();
  const { events, problem } = await read(text);
  expect(busyTime() - started).toBeLessThan(1500);
  expect([titles(events), problem]).toEqual([['Gewoon'], 'too-many-repeats']);
});
