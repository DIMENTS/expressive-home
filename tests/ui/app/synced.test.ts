// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import { AWAY_KEY, awayPairing, createSynced, homeOnly, keepAwayPairing, pairAway, peopleAway } from '../../../src/ui/app/synced';
import { RequestError } from '../../../src/served/link';
import { AWAY_LIVE } from '../../../src/widgets/away-live';
import { LIVE_TIMES } from '../../../src/widgets/app-live';

// Where a page with a key keeps its pairing with the app on its hub, and how it pairs: per hub, through the door of the app.

const ID = '5f2a00000000000000000c81';
const TOK = 'a'.repeat(43);
const NEW = 'b'.repeat(43);

afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

test('the pairing is kept per hub, and only for that hub', () => {
  expect(awayPairing(localStorage, ID)).toBeNull();
  keepAwayPairing(localStorage, ID, TOK);
  expect(awayPairing(localStorage, ID)).toBe(TOK);
  expect(awayPairing(localStorage, '5f2a00000000000000000c82')).toBeNull();
  expect(awayPairing(localStorage, null)).toBeNull();
  keepAwayPairing(localStorage, ID, null);
  expect(localStorage.getItem(AWAY_KEY)).toBeNull();
  // whatever else stands there is no pairing
  localStorage.setItem(AWAY_KEY, '{"homeyId":"x"}');
  expect(awayPairing(localStorage, ID)).toBeNull();
});

test('pairing asks the door through the cloud, keeps the token, and says how it went', async () => {
  const calls: { url: string; body: unknown }[] = [];
  const answers: unknown[] = [{ token: NEW, device: { name: 'Telefoon', role: 'use' } }, { error: 'code' }, { error: 'locked' }, { error: 'full' }, new TypeError('Failed to fetch')];
  const fetch = async (url: string, init?: RequestInit) => {
    calls.push({ url, body: JSON.parse(init!.body as string) });
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return new Response(JSON.stringify(answer), { status: 200 });
  };
  expect(await pairAway(localStorage, fetch, ID, '12345678', 'Telefoon')).toBe('ok');
  expect(calls[0]).toEqual({ url: `https://${ID}.connect.athom.com/api/app/app.expressive.home/sync`, body: { call: 'pair', code: '12345678', name: 'Telefoon' } });
  expect(awayPairing(localStorage, ID)).toBe(NEW);
  for (const result of ['code', 'locked', 'full', 'unreachable']) expect(await pairAway(localStorage, fetch, ID, '87654321', 'X')).toBe(result);
  // a code that is not eight digits is not even sent
  const before = calls.length;
  expect(await pairAway(localStorage, fetch, ID, '1234', 'X')).toBe('code');
  expect(calls.length).toBe(before);
});

test('a door that is too busy says so', async () => {
  const fetch = async () => new Response(JSON.stringify({ error: 'busy' }), { status: 200 });
  expect(await pairAway(localStorage, fetch, ID, '12345678', 'X')).toBe('busy');
});


/** A page paired with the app on its hub, with a door that answers as `door` says, and a clock that only moves when asked. */
function paired(door: (body: Record<string, unknown>) => unknown) {
  keepAwayPairing(localStorage, ID, TOK);
  const asked: Record<string, unknown>[] = [];
  let now = 0;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  let id = 0;
  const synced = createSynced(localStorage, ID, {
    fetch: async (_url, init) => {
      const body = JSON.parse(init!.body as string) as Record<string, unknown>;
      asked.push(body);
      const answer = door(body);
      if (answer instanceof Error) throw answer;
      return new Response(JSON.stringify(answer), { status: 200 });
    },
    setTimeout: (fn, ms) => { timers.push({ at: now + ms, fn, id: (id += 1) }); return id; },
    clearTimeout: (handle) => { const at = timers.findIndex((t) => t.id === handle); if (at >= 0) timers.splice(at, 1); },
    now: () => now,
  });
  const tick = async (ms: number): Promise<void> => {
    const end = now + ms;
    for (;;) {
      const due = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers.splice(timers.indexOf(due), 1);
      now = Math.max(now, due.at);
      due.fn();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    now = end;
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { synced, asked, tick };
}

const SESSION = { device: { name: 'Telefoon', role: 'use' }, format: 2, boot: 'b1', revisions: { layouts: 0, looks: 0, rescue: 0, widgets: 0 } };

test('the page of a widget of an app comes straight from the cloud of the hub, once the door says it can pass on its widgets', async () => {
  let can: string[] | undefined = ['app-widgets', 'calendar'];
  const { synced, tick } = paired((body) => (body['call'] === 'session' ? { ...SESSION, ...(can ? { can } : {}) } : {}));
  const told: string[] = [];
  synced.onCan(() => told.push(String(synced.can())));
  expect(synced.appPage('app:com.example.relay/switches', 'w-1')).toBe('wait');
  await tick(0);
  expect(synced.appPage('app:com.example.relay/switches', 'w 1')).toBe(`https://${ID}.connect.athom.com/app/com.example.relay/widgets/switches/index.html?widgetInstanceId=w+1`);
  expect(synced.appPage('clock', 'w-1')).toBeNull();
  // an app of before passes on no widgets
  can = undefined;
  await tick(15_000);
  expect(synced.appPage('app:com.example.relay/switches', 'w-1')).toBe('update');
  expect(told).toEqual(['app-widgets,calendar', '']);
});

test('what a widget says of itself and what it asks its back end go through the door; a no is nothing', async () => {
  const { synced, asked } = paired((body) => {
    if (body['call'] === 'app-widget') return body['ref'] === 'app:a/w' ? { row: { ref: 'app:a/w', app: 'a', name: { en: 'W' }, settings: [{ id: 'x', type: 'text', title: { en: 'X' } }] } } : { row: null };
    if (body['call'] === 'app-widget-api') return body['route'] === '/ok' ? { status: 200, body: { on: true } } : { error: 'no-key' };
    return SESSION;
  });
  expect(await synced.appRow('app:a/w')).toEqual({ ref: 'app:a/w', app: 'a', name: { en: 'W' }, settings: [{ id: 'x', type: 'text', title: { en: 'X' } }] });
  expect(await synced.appRow('app:a/other')).toBeUndefined();
  expect(await synced.appApi('app:a/w', 'POST', '/ok', { on: false })).toEqual({ status: 200, body: { on: true } });
  expect(await synced.appApi('app:a/w', 'GET', '/key', undefined)).toBeNull();
  expect(asked.filter((body) => body['call'] !== 'session')).toEqual([
    { call: 'app-widget', token: TOK, ref: 'app:a/w' }, { call: 'app-widget', token: TOK, ref: 'app:a/other' },
    { call: 'app-widget-api', token: TOK, ref: 'app:a/w', method: 'POST', route: '/ok', body: { on: false } },
    { call: 'app-widget-api', token: TOK, ref: 'app:a/w', method: 'GET', route: '/key' },
  ].map((body) => expect.objectContaining(body)));
});

test('what a widget says of itself is asked once a page, as at home; what the door could not say is asked again', async () => {
  const { synced, asked } = paired((body) => {
    if (body['call'] === 'app-widget') return body['ref'] === 'app:a/w' ? { row: { ref: 'app:a/w', app: 'a', name: { en: 'W' } } } : { row: null };
    return SESSION;
  });
  for (let i = 0; i < 3; i += 1) expect(await synced.appRow('app:a/w')).toMatchObject({ ref: 'app:a/w' });
  for (let i = 0; i < 2; i += 1) expect(await synced.appRow('app:a/other')).toBeUndefined();
  expect(asked.filter((body) => body['call'] === 'app-widget').map((body) => body['ref'])).toEqual(['app:a/w', 'app:a/other', 'app:a/other']);
});

test('a calendar just placed on this page may not be saved on the hub yet: the door is asked again a little later', async () => {
  let placed = false;
  const { synced, asked, tick } = paired((body) => {
    if (body['call'] === 'session') return { ...SESSION, can: ['calendar'] };
    return placed ? { calendar: { timeZone: 'UTC', calendars: [], events: [] } } : { error: 'none' };
  });
  // the answer of the door takes a few turns to come in
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  await tick(0);
  const read = synced.readCalendar();
  await settle();
  placed = true;
  await tick(2_000);
  expect(await read).toEqual({ timeZone: 'UTC', calendars: [], events: [] });
  // still none after that: then there is none
  placed = false;
  const none = synced.readCalendar();
  const failed = expect(none).rejects.toMatchObject({ status: 404 });
  await settle();
  await tick(2_000);
  await settle();
  await tick(5_000);
  await settle();
  await failed;
  expect(asked.filter((body) => body['call'] === 'calendar')).toHaveLength(5);
});

test('the calendar through the door; an app of before says to update it', async () => {
  let can: string[] | undefined = ['calendar'];
  let old = false;
  const { synced, tick } = paired((body) => {
    if (body['call'] === 'session') return { ...SESSION, ...(can ? { can } : {}) };
    return old ? { error: 'bad' } : { calendar: { timeZone: 'UTC', calendars: [], events: [] } };
  });
  await tick(0);
  expect(await synced.readCalendar()).toEqual({ timeZone: 'UTC', calendars: [], events: [] });
  can = undefined;
  await tick(15_000);
  await expect(synced.readCalendar()).rejects.toMatchObject({ status: 426 });
  // a door that can give the calendar and says no to it had something else go wrong: that is no reason to update the app
  can = ['calendar'];
  old = true;
  await tick(15_000);
  await expect(synced.readCalendar()).rejects.toBeInstanceOf(RequestError);
  await expect(synced.readCalendar()).rejects.toMatchObject({ status: 400 });
});

test('who is home through the door; one just placed is asked again a little later; an app of before says to update it', async () => {
  let can: string[] | undefined = ['people'];
  let placed = false;
  const { synced, asked, tick } = paired((body) => {
    if (body['call'] === 'session') return { ...SESSION, ...(can ? { can } : {}) };
    return placed ? { people: [{ id: 'away:1', name: 'Sanne', state: 'home' }] } : { error: 'none' };
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  await tick(0);
  const read = synced.readPeople();
  await settle();
  placed = true;
  await tick(2_000);
  expect(await read).toEqual([{ id: 'away:1', name: 'Sanne', state: 'home' }]);
  expect(asked.filter((body) => body['call'] === 'people')).toEqual([{ call: 'people', token: TOK }, { call: 'people', token: TOK }]);
  can = ['calendar'];
  await tick(15_000);
  await expect(synced.readPeople()).rejects.toMatchObject({ status: 426 });
  expect(asked.filter((body) => body['call'] === 'people')).toHaveLength(2);
});

test('who is home through the door when the app on the hub may not read users: said at once, and not asked again', async () => {
  const { synced, asked, tick } = paired((body) => (body['call'] === 'session' ? { ...SESSION, can: ['people'] } : { error: 'no-key' }));
  await tick(0);
  await expect(synced.readPeople()).rejects.toMatchObject({ status: 404, body: { error: 'no-key' } });
  expect(asked.filter((body) => body['call'] === 'people')).toHaveLength(1);
});

test('who is home through the door when none stands on the dashboards of the hub, also a little later: only to be seen at home', async () => {
  const { synced, tick } = paired((body) => (body['call'] === 'session' ? { ...SESSION, can: ['people'] } : { error: 'none' }));
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  await tick(0);
  const failed = expect(synced.readPeople()).rejects.toMatchObject({ status: 404, body: { error: 'home-only' } });
  await settle();
  await tick(2_000);
  await settle();
  await tick(5_000);
  await settle();
  await failed;
});

test('who is home on a paired page: with the key of this browser when it may, else through the door', async () => {
  const door = vi.fn(async () => 'door');
  const refused = Object.assign(new Error('Missing Scopes'), { statusCode: 403 });
  expect(await peopleAway({ may: () => true, read: async () => 'key' }, door)).toBe('key');
  expect(door).not.toHaveBeenCalled();
  expect(await peopleAway({ may: () => true, read: async () => { throw refused; } }, door)).toBe('door');
  // a library of the hub that cannot read users at all
  expect(await peopleAway({ may: () => true, read: async () => { throw Object.assign(new Error('This hub has no such manager'), { statusCode: 404 }); } }, door)).toBe('door');
  const read = vi.fn(async () => 'key');
  expect(await peopleAway({ may: () => false, read }, door)).toBe('door');
  expect(read).not.toHaveBeenCalled();
  // the hub out of reach is no reason to go through the door
  const offline = new Error('offline');
  await expect(peopleAway({ may: () => true, read: async () => { throw offline; } }, door)).rejects.toBe(offline);
});

test('moods, Logic and the timeline on a paired page without the right: only to be seen at home', async () => {
  const refused = Object.assign(new Error('Missing Scopes'), { statusCode: 403 });
  expect(await homeOnly({ may: () => true, read: async () => 'key' })).toBe('key');
  await expect(homeOnly({ may: () => true, read: async () => { throw refused; } })).rejects.toMatchObject({ status: 404, body: { error: 'home-only' } });
  const read = vi.fn(async () => 'key');
  await expect(homeOnly({ may: () => false, read })).rejects.toMatchObject({ status: 404, body: { error: 'home-only' } });
  expect(read).not.toHaveBeenCalled();
  const offline = new Error('offline');
  await expect(homeOnly({ may: () => true, read: async () => { throw offline; } })).rejects.toBe(offline);
});

test('the news of apps is asked for under a name of this tab made with random bytes', async () => {
  const random = vi.spyOn(crypto, 'getRandomValues');
  const { synced, asked, tick } = paired((body) => (body['call'] === 'session' ? { ...SESSION, can: ['app-widgets'] } : { cursor: 'c1', news: [], gaps: [] }));
  synced.live('app:a/w', { names: () => ['changed'], news: () => {}, restart: () => {} }).changed();
  await tick(LIVE_TIMES.sendMs);
  const news = asked.filter((body) => body['call'] === 'app-news');
  expect(news).toEqual([{ call: 'app-news', token: TOK, page: expect.stringMatching(/^[0-9a-f]{16}$/), wants: [{ ref: 'app:a/w', events: ['changed'] }] }]);
  expect(random).toHaveBeenCalled();
  await tick(AWAY_LIVE.pollMs);
  expect(asked.filter((body) => body['call'] === 'app-news').at(-1)).toMatchObject({ page: news[0]!['page'], since: 'c1' });
});
