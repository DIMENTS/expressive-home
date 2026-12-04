import { expect, test, vi } from 'vitest';
import type { FetchResult, Validators } from '../../src/home-server/calendar-fetch';
import { createCalendars, CALENDAR_REFRESH_MS, CALENDARS_MAX, ICAL_APP, ICAL_ROUTE, ICAL_WIDGET, type CalendarsDeps } from '../../src/home-server/calendars';

// The calendars of the house on the hub: links somebody added in the settings of the app, and the calendars of the app
// IcalCalendar. The link is a secret: it goes to the fetcher and to storage, nowhere else.

const ZONE = 'Europe/Amsterdam';
/** Wednesday 2 December 2026, 11:00 in Amsterdam. */
const NOW = Date.UTC(2026, 11, 2, 10, 0);
const DAY = 86_400_000;
const LINK = 'https://calendar.example.com/calendar/ical/secret-token-123/basic.ics';
const OTHER = 'webcal://p42-caldav.example.net/published/2/other-secret-456';
const SECRETS = ['calendar.example.com', 'secret-token-123', 'basic.ics', 'p42-caldav', 'other-secret-456', 'published/2'];

const ics = (...events: string[]): string => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events, 'END:VCALENDAR', ''].join('\r\n');
const timed = (uid: string, start: string, title: string): string => ['BEGIN:VEVENT', `UID:${uid}`, `DTSTART:${start}`, `DTEND:${start.replace(/T(\d\d)/, (_, hour: string) => `T${String(Number(hour) + 1).padStart(2, '0')}`)}`, `SUMMARY:${title}`, 'END:VEVENT'].join('\r\n');
const CALENDAR = ics(timed('a', '20261203T090000Z', 'Tandarts'), timed('b', '20261205T120000Z', 'Lunch'), timed('c', '20261101T090000Z', 'Lang geleden'));

type Answer = FetchResult | Error | (() => Promise<FetchResult>);

function setup(options: { stored?: unknown; placed?: boolean; installed?: boolean; app?: CalendarsDeps['appApi'] | null } = {}) {
  const state = { stored: options.stored, saves: 0, placed: options.placed ?? true, now: NOW, installed: options.installed ?? false };
  const answers = new Map<string, Answer>();
  const fetched: { link: string; known: Validators }[] = [];
  const logs: string[] = [];
  const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
  let ids = 0;
  const appApi = vi.fn<NonNullable<CalendarsDeps['appApi']>>(async () => null);
  const deps: CalendarsDeps = {
    load: () => state.stored,
    save: (value) => { state.stored = structuredClone(value); state.saves += 1; },
    placed: () => state.placed,
    timeZone: () => ZONE,
    now: () => state.now,
    setTimeout: (fn, ms) => { const timer = { fn, ms, cleared: false }; timers.push(timer); return timer; },
    clearTimeout: (handle) => { (handle as { cleared: boolean }).cleared = true; },
    fetch: async (link, known) => {
      fetched.push({ link, known });
      const answer = answers.get(link) ?? { kind: 'text', text: CALENDAR, etag: '"v1"', lastModified: null };
      if (answer instanceof Error) throw answer;
      return typeof answer === 'function' ? answer() : answer;
    },
    appInstalled: (app) => app === ICAL_APP && state.installed,
    newId: () => `c-test${++ids}`,
    log: (message) => { logs.push(message); },
  };
  if (options.app !== null) deps.appApi = options.app ?? appApi;
  const make = () => createCalendars(deps);
  return { state, answers, fetched, logs, timers, appApi, deps, make, calendars: make() };
}

/** Every answer the module gives to the outside, as text. */
const outside = (calendars: ReturnType<typeof createCalendars>, logs: string[], extra: unknown[] = []): string => JSON.stringify([calendars.list(), calendars.read(), logs, extra]);

test('without calendars: an empty list, and for the page the zone of the hub and nothing else', () => {
  const s = setup();
  expect(s.calendars.list()).toEqual({ calendars: [], app: 'none' });
  expect(s.calendars.read()).toEqual({ timeZone: ZONE, calendars: [] });
});

test('a calendar is added, fetched at once, and listed without its link', async () => {
  const s = setup();
  const added = await s.calendars.add(`  ${LINK} `, '  Gezin ');
  expect(added).toEqual({ ok: true, id: 'c-test1', problem: null });
  expect(s.fetched).toEqual([{ link: LINK, known: {} }]);
  expect(s.calendars.list()).toEqual({ calendars: [{ id: 'c-test1', name: 'Gezin', colour: 1, source: 'link', updatedAt: NOW, problem: null, count: 2 }], app: 'none' });
  expect(s.calendars.read()).toEqual({
    timeZone: ZONE,
    calendars: [{
      id: 'c-test1', name: 'Gezin', colour: 1, source: 'link', updatedAt: NOW, problem: null,
      events: [{ title: 'Tandarts', start: Date.UTC(2026, 11, 3, 9), end: Date.UTC(2026, 11, 3, 10) }, { title: 'Lunch', start: Date.UTC(2026, 11, 5, 12), end: Date.UTC(2026, 11, 5, 13) }],
    }],
  });
  // the link is kept on the hub, for the next time
  expect(JSON.stringify(s.state.stored)).toContain(LINK);
});

test('a webcal link is kept as https', async () => {
  const s = setup();
  await s.calendars.add(OTHER, 'Werk');
  expect(s.fetched[0]!.link).toBe('https://p42-caldav.example.net/published/2/other-secret-456');
});

test.each([
  ['http://calendar.example.com/a.ics', 'Gezin', 'bad-link'],
  ['not a link', 'Gezin', 'bad-link'],
  [42, 'Gezin', 'bad-link'],
  [LINK, '', 'bad-name'],
  [LINK, '   ', 'bad-name'],
  [LINK, 'x'.repeat(41), 'bad-name'],
  [LINK, null, 'bad-name'],
])('what is not a link or a name is refused: %j %j', async (link, name, problem) => {
  const s = setup();
  expect(await s.calendars.add(link, name)).toEqual({ ok: false, problem });
  expect([s.fetched, s.state.saves]).toEqual([[], 0]);
});

test('a name of 40 characters fits, also with an emoji', async () => {
  const s = setup();
  expect(await s.calendars.add(LINK, `${'x'.repeat(39)}😀`)).toMatchObject({ ok: true });
});

test('the same link twice is refused, also written as webcal', async () => {
  const s = setup();
  await s.calendars.add(LINK, 'Gezin');
  expect(await s.calendars.add(LINK.replace('https://', 'webcal://'), 'Nog eens')).toEqual({ ok: false, problem: 'exists' });
});

test('at most eight calendars', async () => {
  const s = setup();
  for (let i = 0; i < CALENDARS_MAX; i += 1) expect(await s.calendars.add(`${LINK}?n=${i}`, `Agenda ${i}`)).toMatchObject({ ok: true });
  expect(await s.calendars.add(`${LINK}?n=9`, 'Een te veel')).toEqual({ ok: false, problem: 'too-many' });
});

test('every calendar keeps its colour: the first free one, also when another goes', async () => {
  const s = setup();
  for (const name of ['A', 'B', 'C']) await s.calendars.add(`${LINK}?${name}`, name);
  expect(s.calendars.remove('c-test2')).toBe('removed');
  await s.calendars.add(`${LINK}?D`, 'D');
  const colours = () => Object.fromEntries(s.calendars.list().calendars.map((one) => [one.name, one.colour]));
  expect(colours()).toEqual({ A: 1, C: 3, D: 2 });
  for (const name of ['E', 'F', 'G', 'H']) await s.calendars.add(`${LINK}?${name}`, name);
  // six colours: after that the one used least, the lowest first
  expect(colours()).toEqual({ A: 1, C: 3, D: 2, E: 4, F: 5, G: 6, H: 1 });
  // and after a restart the same
  expect(Object.fromEntries(s.make().list().calendars.map((one) => [one.name, one.colour]))).toEqual(colours());
});

test('ids are random and stay', async () => {
  const s = setup();
  delete s.deps.newId;
  const calendars = s.make();
  await calendars.add(LINK, 'Gezin');
  await calendars.add(`${LINK}?2`, 'Werk');
  const [one, two] = calendars.list().calendars;
  expect(one!.id).toMatch(/^c-[a-z0-9]{10}$/);
  expect(one!.id).not.toBe(two!.id);
  expect(s.make().list().calendars.map((calendar) => calendar.id)).toEqual([one!.id, two!.id]);
});

test('removing: only a calendar from a link, by its id', async () => {
  const s = setup();
  await s.calendars.add(LINK, 'Gezin');
  expect(s.calendars.remove('c-nope')).toBe('not-found');
  expect(s.calendars.remove(5)).toBe('not-found');
  expect(s.calendars.remove('c-test1')).toBe('removed');
  expect(s.calendars.list().calendars).toEqual([]);
  expect(JSON.stringify(s.state.stored)).not.toContain(LINK);
});

test('a calendar removed while it is fetched does not come back', async () => {
  const s = setup();
  let release: (answer: FetchResult) => void = () => {};
  s.answers.set(LINK, () => new Promise((done) => { release = done; }));
  const adding = s.calendars.add(LINK, 'Gezin');
  await vi.waitFor(() => expect(s.fetched).toHaveLength(1));
  expect(s.calendars.remove('c-test1')).toBe('removed');
  release({ kind: 'text', text: CALENDAR, etag: null, lastModified: null });
  expect(await adding).toEqual({ ok: true, id: 'c-test1', problem: null });
  expect(s.calendars.list().calendars).toEqual([]);
  expect(JSON.stringify(s.state.stored)).not.toContain(LINK);
});

test('what went wrong is told in fixed words, and the last good result stays', async () => {
  const s = setup();
  await s.calendars.add(LINK, 'Gezin');
  const listed = (): unknown => s.calendars.list().calendars[0];
  s.state.now = NOW + 15 * 60_000;
  s.answers.set(LINK, { kind: 'problem', problem: 'unreachable' });
  await s.calendars.refresh();
  expect(listed()).toMatchObject({ updatedAt: NOW, problem: 'unreachable', count: 2 });
  expect(s.calendars.read().calendars[0]!.events).toHaveLength(2);
  s.answers.set(LINK, { kind: 'text', text: '<html>Sign in</html>', etag: null, lastModified: null });
  await s.calendars.refresh();
  expect(listed()).toMatchObject({ updatedAt: NOW, problem: 'not-a-calendar', count: 2 });
  s.answers.set(LINK, new Error(`connect ECONNREFUSED ${LINK}`));
  await s.calendars.refresh();
  expect(listed()).toMatchObject({ updatedAt: NOW, problem: 'unreachable', count: 2 });
  s.answers.delete(LINK);
  await s.calendars.refresh();
  expect(listed()).toMatchObject({ updatedAt: NOW + 15 * 60_000, problem: null, count: 2 });
});

test('a calendar with too many repeats shows what could be read, and says so', async () => {
  const s = setup();
  s.answers.set(LINK, { kind: 'text', text: ics(timed('a', '20261203T090000Z', 'Tandarts'), ['BEGIN:VEVENT', 'UID:m', 'DTSTART:20261203T090000Z', 'RRULE:FREQ=MINUTELY', 'END:VEVENT'].join('\r\n')), etag: '"v1"', lastModified: null });
  expect(await s.calendars.add(LINK, 'Gezin')).toEqual({ ok: true, id: 'c-test1', problem: 'too-many-repeats' });
  expect(s.calendars.list().calendars[0]).toMatchObject({ problem: 'too-many-repeats', count: 1 });
  // not changed since: it still says so
  s.answers.set(LINK, { kind: 'not-modified' });
  await s.calendars.refresh();
  expect(s.calendars.list().calendars[0]).toMatchObject({ problem: 'too-many-repeats', count: 1 });
});

test('it is only saved when something changed', async () => {
  const s = setup();
  await s.calendars.add(LINK, 'Gezin');
  const saves = s.state.saves;
  s.state.now = NOW + 15 * 60_000;
  await s.calendars.refresh();
  s.answers.set(LINK, { kind: 'not-modified' });
  await s.calendars.refresh();
  s.answers.set(LINK, { kind: 'problem', problem: 'timeout' });
  await s.calendars.refresh();
  expect(s.state.saves).toBe(saves);
  s.answers.set(LINK, { kind: 'text', text: ics(timed('a', '20261203T090000Z', 'Tandarts (verzet)')), etag: '"v2"', lastModified: null });
  await s.calendars.refresh();
  expect(s.state.saves).toBe(saves + 1);
});

test('what the server said of the version is asked again the same day; the next day it is read anew', async () => {
  const s = setup();
  await s.calendars.add(LINK, 'Gezin');
  s.state.now = NOW + 15 * 60_000;
  await s.calendars.refresh();
  expect(s.fetched[1]!.known).toEqual({ etag: '"v1"', lastModified: null });
  s.state.now = NOW + DAY;
  await s.calendars.refresh();
  expect(s.fetched[2]!.known).toEqual({});
});

test('after a restart without internet the last good result is still there, with when it was', async () => {
  const s = setup();
  await s.calendars.add(LINK, 'Gezin');
  s.answers.set(LINK, { kind: 'problem', problem: 'unreachable' });
  s.state.now = NOW + 3 * 3_600_000;
  const again = s.make();
  expect(again.read().calendars).toEqual([expect.objectContaining({ id: 'c-test1', name: 'Gezin', updatedAt: NOW, problem: null, events: expect.arrayContaining([expect.objectContaining({ title: 'Tandarts' })]) })]);
  await again.refresh();
  expect(again.list().calendars[0]).toMatchObject({ updatedAt: NOW, problem: 'unreachable' });
});

test('the page gets only the events of the window of now', async () => {
  const s = setup();
  await s.calendars.add(LINK, 'Gezin');
  s.answers.set(LINK, { kind: 'problem', problem: 'unreachable' });
  // three days later, without internet: what lies before yesterday is gone
  s.state.now = NOW + 3 * DAY;
  expect(s.calendars.read().calendars[0]!.events.map((event) => event.title)).toEqual(['Lunch']);
});

test('without a calendar widget on a dashboard, nothing is fetched; what is kept is given, so a widget just placed is filled at once', async () => {
  const s = setup({ placed: false });
  await s.calendars.add(LINK, 'Gezin');
  expect(s.fetched).toHaveLength(1);
  await s.calendars.refresh();
  expect(s.fetched).toHaveLength(1);
  expect(s.calendars.read().calendars.map((calendar) => calendar.name)).toEqual(['Gezin']);
  await new Promise((done) => setTimeout(done, 10));
  expect(s.fetched).toHaveLength(1);
  // the settings still list it
  expect(s.calendars.list().calendars).toHaveLength(1);
});

test('every 15 minutes while a widget is placed, one calendar after another', async () => {
  const s = setup({ placed: false });
  await s.calendars.add(LINK, 'Gezin');
  await s.calendars.add(OTHER, 'Werk');
  s.fetched.length = 0;
  s.calendars.start();
  await Promise.resolve();
  expect(s.fetched).toEqual([]);
  expect(s.timers.at(-1)!.ms).toBe(CALENDAR_REFRESH_MS);
  s.state.placed = true;
  const waiting: ((answer: FetchResult) => void)[] = [];
  for (const link of [LINK, 'https://p42-caldav.example.net/published/2/other-secret-456']) s.answers.set(link, () => new Promise((done) => { waiting.push(done); }));
  const armed = s.timers.at(-1)!;
  // it went off: no longer waiting
  armed.cleared = true;
  armed.fn();
  await vi.waitFor(() => expect(s.fetched).toHaveLength(1));
  await new Promise((done) => setTimeout(done, 10));
  // the second waits for the first
  expect(s.fetched).toHaveLength(1);
  waiting[0]!({ kind: 'not-modified' });
  await vi.waitFor(() => expect(s.fetched).toHaveLength(2));
  waiting[1]!({ kind: 'not-modified' });
  expect(s.timers.at(-1)!.ms).toBe(CALENDAR_REFRESH_MS);
  expect(s.timers.filter((timer) => !timer.cleared)).toHaveLength(1);
  s.calendars.stop();
  expect(s.timers.every((timer) => timer.cleared)).toBe(true);
});

test('started with a widget placed, it fetches at once', async () => {
  const s = setup();
  await s.calendars.add(LINK, 'Gezin');
  s.calendars.start();
  await vi.waitFor(() => expect(s.fetched).toHaveLength(2));
  s.calendars.stop();
});

test('a page that asks after a widget was placed gets the calendars fetched, not only after 15 minutes', async () => {
  const s = setup({ placed: false });
  await s.calendars.add(LINK, 'Gezin');
  s.state.placed = true;
  s.state.now = NOW + 2 * 3_600_000;
  s.calendars.read();
  await vi.waitFor(() => expect(s.fetched).toHaveLength(2));
  // fresh: a page that asks again does not fetch again
  s.calendars.read();
  await new Promise((done) => setTimeout(done, 10));
  expect(s.fetched).toHaveLength(2);
});

test('what was kept and makes no sense is left out', () => {
  for (const stored of [null, 'x', [], { links: 'x' }, { links: [{ id: 'c-1' }] }, { links: [{ id: '../x', name: 'A', link: LINK, colour: 1, events: [] }] }, { links: [{ id: 'c-abcdef', name: 'A', link: 'http://x.example/a', colour: 1, events: [] }] }]) {
    expect(setup({ stored }).calendars.list().calendars).toEqual([]);
  }
  const kept = setup({ stored: { links: [{ id: 'c-abcdef', name: 'A', link: LINK, colour: 9, events: [{ title: 'Goed', start: NOW, end: NOW + 1 }, { title: 5 }, { title: 'Verkeerd', start: NOW, end: NOW - 1 }] }], apps: [{ id: 'elders', name: 'B', colour: 1, events: [] }] } });
  expect(kept.calendars.list().calendars).toEqual([{ id: 'c-abcdef', name: 'A', colour: 1, source: 'link', updatedAt: null, problem: null, count: 1 }]);
});

// ——— IcalCalendar ———

const appEvent = (calendar: string, title: string, start: string, end: string | null, allDay = false) => ({ id: `${calendar}-${title}`, title, start, end, allDay, daySpan: 1, calendar, location: null, color: '#ff0000' });

test('IcalCalendar is not there: nothing of it', async () => {
  const s = setup();
  await s.calendars.refresh();
  expect(s.calendars.list().app).toBe('none');
  expect(s.appApi).not.toHaveBeenCalled();
});

test('IcalCalendar without a key that may do everything: the list says so, and nothing else', async () => {
  for (const app of [null, undefined]) {
    const s = setup({ installed: true, app });
    await s.calendars.refresh();
    expect(s.calendars.list()).toEqual({ calendars: [], app: 'needs-key' });
    expect(s.calendars.read().calendars).toEqual([]);
  }
});

test('the calendars of IcalCalendar, by name, with a colour after those of the links', async () => {
  const s = setup({ installed: true });
  await s.calendars.add(LINK, 'Gezin');
  s.appApi.mockResolvedValue({ status: 200, body: [
    appEvent('Werk', 'Overleg', '2026-12-03T09:00:00.000Z', '2026-12-03T10:00:00.000Z'),
    appEvent('Sport', 'Wedstrijd', '2026-12-05T13:00:00.000Z', null),
    // a whole day, at the midnight of the hub, the end not included
    appEvent('Werk', 'Studiedag', '2026-12-03T23:00:00.000Z', '2026-12-04T23:00:00.000Z', true),
    // a whole day that ends at the end of its last day
    appEvent('Sport', 'Toernooi', '2026-12-06T23:00:00.000Z', '2026-12-08T22:59:59.000Z', true),
    { ...appEvent('Werk', 'Plaats', '2026-12-04T09:00:00.000Z', '2026-12-04T10:00:00.000Z'), location: '  Kantoor ' },
    appEvent('Werk', 'Lang geleden', '2026-11-01T09:00:00.000Z', '2026-11-01T10:00:00.000Z'),
    { title: 'Zonder vorm' }, 'x', null, { ...appEvent('Werk', 'Geen tijd', 'morgen', null) },
  ] });
  await s.calendars.refresh();
  expect(s.appApi).toHaveBeenCalledWith(ICAL_APP, ICAL_WIDGET, 'GET', ICAL_ROUTE);
  expect(ICAL_ROUTE).toBe('/?daysAhead=14');
  expect(s.calendars.list()).toEqual({
    calendars: [
      { id: 'c-test1', name: 'Gezin', colour: 1, source: 'link', updatedAt: NOW, problem: null, count: 2 },
      { id: 'app:no.runely.calendar:Werk', name: 'Werk', colour: 2, source: 'app', updatedAt: NOW, problem: null, count: 3 },
      { id: 'app:no.runely.calendar:Sport', name: 'Sport', colour: 3, source: 'app', updatedAt: NOW, problem: null, count: 2 },
    ],
    app: 'ok',
  });
  const [, work, sport] = s.calendars.read().calendars;
  expect(work!.events).toEqual([
    { title: 'Overleg', start: Date.UTC(2026, 11, 3, 9), end: Date.UTC(2026, 11, 3, 10) },
    { title: 'Studiedag', startDate: '2026-12-04', endDate: '2026-12-05' },
    { title: 'Plaats', location: 'Kantoor', start: Date.UTC(2026, 11, 4, 9), end: Date.UTC(2026, 11, 4, 10) },
  ]);
  expect(sport!.events).toEqual([
    { title: 'Wedstrijd', start: Date.UTC(2026, 11, 5, 13), end: Date.UTC(2026, 11, 5, 13) },
    { title: 'Toernooi', startDate: '2026-12-07', endDate: '2026-12-09' },
  ]);
  expect(s.calendars.remove('app:no.runely.calendar:Werk')).toBe('not-removable');
  // kept for a restart, with their colours
  expect(s.make().list().calendars.map((one) => [one.id, one.colour])).toEqual([['c-test1', 1], ['app:no.runely.calendar:Werk', 2], ['app:no.runely.calendar:Sport', 3]]);
});

test('an answer of IcalCalendar in another shape: what is recognised counts; nothing recognised is said', async () => {
  const s = setup({ installed: true });
  s.appApi.mockResolvedValue({ status: 200, body: [appEvent('Werk', 'Overleg', '2026-12-03T09:00:00.000Z', '2026-12-03T10:00:00.000Z')] });
  await s.calendars.refresh();
  for (const body of [{ events: [] }, [{ name: 'x', when: 'tomorrow' }], 'text']) {
    s.appApi.mockResolvedValue({ status: 200, body });
    await s.calendars.refresh();
    expect(s.calendars.list()).toMatchObject({ app: 'unreadable', calendars: [{ id: 'app:no.runely.calendar:Werk', count: 1 }] });
  }
  expect(s.logs.some((line) => line.includes('IcalCalendar'))).toBe(true);
  s.appApi.mockResolvedValue({ status: 200, body: [] });
  await s.calendars.refresh();
  expect(s.calendars.list()).toEqual({ calendars: [], app: 'ok' });
});

test('IcalCalendar that does not answer keeps its last result; a key that is refused is said', async () => {
  const s = setup({ installed: true });
  s.appApi.mockResolvedValue({ status: 200, body: [appEvent('Werk', 'Overleg', '2026-12-03T09:00:00.000Z', '2026-12-03T10:00:00.000Z')] });
  await s.calendars.refresh();
  s.appApi.mockResolvedValue({ status: 500, body: null });
  await s.calendars.refresh();
  expect(s.calendars.list()).toMatchObject({ app: 'ok', calendars: [{ id: 'app:no.runely.calendar:Werk', problem: 'unreachable', count: 1 }] });
  s.appApi.mockRejectedValue(new Error('gone'));
  await s.calendars.refresh();
  expect(s.calendars.list()).toMatchObject({ app: 'ok', calendars: [{ problem: 'unreachable', count: 1 }] });
  s.appApi.mockResolvedValue({ status: 403, body: null });
  await s.calendars.refresh();
  expect(s.calendars.list()).toEqual({ calendars: [], app: 'needs-key' });
});

test('IcalCalendar removed from the hub: its calendars go', async () => {
  const s = setup({ installed: true });
  s.appApi.mockResolvedValue({ status: 200, body: [appEvent('Werk', 'Overleg', '2026-12-03T09:00:00.000Z', '2026-12-03T10:00:00.000Z')] });
  await s.calendars.refresh();
  s.state.installed = false;
  await s.calendars.refresh();
  expect(s.calendars.list()).toEqual({ calendars: [], app: 'none' });
});

// ——— the link is a secret ———

test('no link, nor any part of one, in any answer to the outside or in the log', async () => {
  const s = setup({ installed: true });
  s.appApi.mockResolvedValue({ status: 200, body: [appEvent('Werk', 'Overleg', '2026-12-03T09:00:00.000Z', '2026-12-03T10:00:00.000Z')] });
  const answers: unknown[] = [];
  answers.push(await s.calendars.add(LINK, 'Gezin'), await s.calendars.add(OTHER, 'Werk'), await s.calendars.add(LINK, 'Nog eens'));
  for (const problem of ['unreachable', 'not-found', 'too-big', 'not-allowed', 'timeout', 'bad-link'] as const) {
    s.answers.set(LINK, { kind: 'problem', problem });
    await s.calendars.refresh();
    expect(s.calendars.list().calendars[0]!.problem).toBe(problem);
    expect(outside(s.calendars, s.logs, answers)).not.toMatch(new RegExp(SECRETS.join('|')));
  }
  s.answers.set(LINK, new Error(`getaddrinfo ENOTFOUND calendar.example.com ${LINK}`));
  s.answers.set('https://p42-caldav.example.net/published/2/other-secret-456', { kind: 'text', text: `<html>${OTHER}</html>`, etag: null, lastModified: null });
  await s.calendars.refresh();
  answers.push(s.calendars.remove('c-test1'), s.calendars.remove('c-test2'));
  const text = outside(s.calendars, s.logs, answers);
  expect(s.logs.length).toBeGreaterThan(0);
  for (const secret of [LINK, OTHER, ...SECRETS]) expect(text).not.toContain(secret);
});

test('a calendar of IcalCalendar with a long name is cut to 40 characters, not left out', async () => {
  const s = setup({ installed: true });
  const long = `Feestdagen en schoolvakanties in ${'Nederland '.repeat(4)}`;
  s.appApi.mockResolvedValue({ status: 200, body: [appEvent(long, 'Sinterklaas', '2026-12-05T09:00:00.000Z', null)] });
  await s.calendars.refresh();
  const [calendar] = s.calendars.list().calendars;
  expect(calendar!.name).toHaveLength(40);
  expect(calendar!.id).toBe(`app:no.runely.calendar:${calendar!.name}`);
  expect(s.make().list().calendars.map((one) => one.id)).toEqual([calendar!.id]);
});

test('events that were kept are given on with their own fields only', () => {
  const s = setup({ stored: { links: [{ id: 'c-abcdef', name: 'A', link: LINK, colour: 1, events: [
    { title: 'Tijd', start: NOW, end: NOW + 1, link: LINK, extra: { deep: true } },
    { title: 'Dag', start: undefined, startDate: '2026-12-03', endDate: '2026-12-04', link: LINK },
  ] }] } });
  expect(s.calendars.read().calendars[0]!.events).toEqual([{ title: 'Tijd', start: NOW, end: NOW + 1 }, { title: 'Dag', startDate: '2026-12-03', endDate: '2026-12-04' }]);
  expect(JSON.stringify(s.calendars.read())).not.toContain('secret-token-123');
});

test('storage that fails does not stop anything, and is tried again', async () => {
  const s = setup();
  let broken = true;
  const save = s.deps.save;
  s.deps.save = (value) => {
    if (broken) throw new Error(`disk full ${LINK}`);
    save(value);
  };
  const calendars = s.make();
  expect(await calendars.add(LINK, 'Gezin')).toEqual({ ok: true, id: 'c-test1', problem: null });
  await expect(calendars.refresh()).resolves.toBeUndefined();
  expect(s.logs.join('\n')).not.toContain('secret-token-123');
  broken = false;
  s.state.now = NOW + DAY;
  await calendars.refresh();
  expect(JSON.stringify(s.state.stored)).toContain('Gezin');
});
