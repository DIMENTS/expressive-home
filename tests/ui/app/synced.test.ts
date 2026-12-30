// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { AWAY_KEY, awayPairing, createSynced, homeOnly, keepAwayPairing, pairAway, peopleAway } from '../../../src/ui/app/synced';
import { RequestError } from '../../../src/served/link';
import { SHARED_FORMAT } from '../../../src/sync/protocol';
import { AWAY_LIVE } from '../../../src/widgets/away-live';
import { LIVE_TIMES } from '../../../src/widgets/app-live';
import { FILES_DB, openFileStore } from '../../../src/storage/file-store';
import { fakeIdb } from '../../helpers/fake-idb';

// Where a page with a key keeps its pairing with the app on its hub, and how it pairs: per hub, through the door of the app.

const ID = '5f2a00000000000000000c81';
const OTHER = '5f2a00000000000000000c82';
const TOK = 'a'.repeat(43);
const NEW = 'b'.repeat(43);

afterEach(() => { localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test('the pairing is kept per hub, and only for that hub', () => {
  expect(awayPairing(localStorage, ID)).toBeNull();
  keepAwayPairing(localStorage, ID, TOK);
  expect(awayPairing(localStorage, ID)).toBe(TOK);
  expect(awayPairing(localStorage, OTHER)).toBeNull();
  expect(awayPairing(localStorage, null)).toBeNull();
  // only its own is forgotten
  keepAwayPairing(localStorage, OTHER, null);
  expect(awayPairing(localStorage, ID)).toBe(TOK);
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

test('a page that opens while the hub is away has no own widget that could ask for what it kept; it comes with the first answer', async () => {
  const card = { format: 'expressive-home-widget', version: 2, id: 'card', name: 'Card', html: '', css: '', js: '', permissions: ['storage'] };
  let up = true;
  const door = (body: Record<string, unknown>): unknown => (!up ? new TypeError('offline')
    : body['call'] === 'session' ? { ...SESSION, revisions: { ...SESSION.revisions, widgets: 1 } } : body['call'] === 'widgets' ? { revision: 1, widgets: [card] } : {});
  const first = paired(door);
  await first.tick(0);
  expect(first.synced.widgets.list().map(({ id }) => id)).toEqual(['card']);
  up = false;
  // what is open keeps it
  await first.tick(60_000);
  expect([first.synced.up(), first.synced.widgets.list().length]).toEqual([false, 1]);
  const later = paired(door);
  await later.tick(60_000);
  expect([later.synced.up(), later.synced.widgets.list()]).toEqual([false, []]);
  up = true;
  await later.tick(60_000);
  expect(later.synced.widgets.list().map(({ id }) => id)).toEqual(['card']);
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

test('own CSS that waits for the hub counts here as it will there: not as the house’s', async () => {
  const theme = { format: 1, id: 't-00000000000000c1', name: 'Terminal', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.4.0' } as const;
  const { synced, tick } = paired((body) => {
    if (body['call'] === 'session') return { ...SESSION, device: { name: 'Telefoon', role: 'edit' }, revisions: { layouts: 0, looks: 4, rescue: 0, widgets: 0 } };
    if (body['call'] === 'looks') return { revision: 4, house: { theme: 'rustig', seed: null, mode: 'auto' }, themes: [], boards: {}, rescue: 0 };
    if (body['call'] === 'looks-ops') return new TypeError('Failed to fetch');
    return { error: 'bad' };
  });
  const shown: unknown[] = [];
  synced.onLooks((doc) => shown.push(doc));
  synced.sendLooks([{ save: theme }, { css: { id: theme.id, text: '::part(tile) { border-radius: 0 }', from: 'house' } }]);
  await tick(0);
  await tick(0);
  expect(shown.at(-1)).toMatchObject({ revision: 4, cssFrom: { [theme.id]: 'other' } });
});

describe('the files of the house on a paired page', () => {
  /** A browser that still has a photo of the house, and a library of its own. */
  async function withPhoto() {
    const { idb, state } = fakeIdb();
    vi.stubGlobal('indexedDB', idb);
    const store = openFileStore(localStorage);
    await store.away.put(`${ID}/${'a'.repeat(32)}/whole`, new Uint8Array(3));
    await store.own.change(() => ({ result: true, list: { version: 1, revision: 1, files: [], trash: [] } }));
    return { state, kept: () => Object.keys(state.kept(FILES_DB)) };
  }
  const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

  test('come through the door, and a house without any opens nothing in the browser', async () => {
    const { idb, state } = fakeIdb();
    vi.stubGlobal('indexedDB', idb);
    const { synced, asked, tick } = paired((body) => (body['call'] === 'session' ? { ...SESSION, can: ['files'], revisions: { ...SESSION.revisions, files: 0 } } : {}));
    expect([synced.files!.where, synced.files!.why()]).toEqual(['door', 'wait']);
    await tick(15_000);
    expect([synced.files!.why(), state.opens, asked.filter((body) => String(body['call']).startsWith('file'))]).toEqual([null, 0, []]);
  });

  test('are gone before the page hears that it is no longer paired, and starts anew', async () => {
    const { kept } = await withPhoto();
    const { synced, tick } = paired(() => ({ error: 'not-paired' }));
    const left: string[][] = [];
    synced.onUnpaired(() => { left.push(kept()); });
    void synced.configStore.load();
    await tick(0);
    await settled();
    // the library of this browser itself has nothing to do with the house
    expect(left).toEqual([['list']]);
    expect(awayPairing(localStorage, ID)).toBeNull();
  });

  test('are gone when this page took itself off the hub, also when the hub does not answer', async () => {
    const { kept } = await withPhoto();
    const { synced } = paired(() => new TypeError('Failed to fetch'));
    await synced.unpair();
    expect([kept(), awayPairing(localStorage, ID)]).toEqual([['list'], null]);
  });

  /** Two pages of one browser, each with a photo of the house on it. */
  async function twoPages(door: (body: Record<string, unknown>) => unknown = (body) => (body['call'] === 'session' ? SESSION : {})) {
    const id = 'a'.repeat(32);
    const file = { id, name: 'avondmeer', aliases: [], kind: 'photo', type: 'image/jpeg', bytes: 3, small: 0, light: false, added: '2026-01-01T00:00:00.000Z' };
    const browser = await withPhoto();
    await openFileStore(localStorage).away.put(`${ID}/list`, new TextEncoder().encode(JSON.stringify({ revision: 1, files: [file], trash: [], used: { bytes: 3, files: 1 }, limit: { bytes: 9, files: 9 }, photos: 'whole' })));
    const pages = [paired(door), paired(door)] as const;
    for (const { synced, tick } of pages) {
      void synced.configStore.load();
      await tick(0);
      await settled();
      synced.files!.address(id);
      await settled();
      expect([synced.files!.view().files.length, synced.files!.address(id)]).toEqual([1, expect.stringMatching(/^blob:/)]);
    }
    const heard = pages.map(({ synced }) => { const listener = vi.fn(); synced.onUnpaired(listener); return listener; });
    return { ...browser, id, one: { ...pages[0], heard: heard[0]! }, two: { ...pages[1], heard: heard[1]! } };
  }

  test.each(['takes itself off', 'is taken off'])('are gone from every open page of the browser when one of them %s the hub', async (how) => {
    let known = true;
    const { one, two, id, kept } = await twoPages((body) => (body['call'] === 'session' ? (known ? SESSION : { error: 'not-paired' }) : {}));
    if (how === 'is taken off') known = false;
    if (known) await one.synced.unpair();
    else await one.tick(15_000);
    known = true;
    await settled();
    expect([awayPairing(localStorage, ID), kept(), two.heard.mock.calls]).toEqual([null, ['list'], []]);
    const asked = two.asked.length;
    await two.tick(15_000);
    await settled();
    expect([two.synced.files!.view().files, two.synced.files!.address(id), two.asked.length, two.heard.mock.calls]).toEqual([[], null, asked, [['hub']]]);
    // the page that did it itself starts anew by itself, and not because the hub said so
    await one.tick(60_000);
    expect(one.heard.mock.calls).toEqual(how === 'is taken off' ? [['hub']] : []);
  });

  test('are gone from a page that is open when another one is paired with another house, and that pairing stays', async () => {
    const { two } = await twoPages();
    keepAwayPairing(localStorage, OTHER, NEW);
    await two.tick(15_000);
    await settled();
    expect([two.synced.files!.view().files, two.heard.mock.calls, awayPairing(localStorage, OTHER)]).toEqual([[], [['hub']], NEW]);
  });

  test('hold nothing up for longer than two seconds: a browser that does not answer empties itself at the next start', async () => {
    await withPhoto();
    vi.stubGlobal('indexedDB', { open: () => ({}) });
    const { synced, tick } = paired(() => ({ error: 'not-paired' }));
    const heard = vi.fn();
    synced.onUnpaired(heard);
    void synced.configStore.load();
    await tick(0);
    await settled();
    await tick(1_999);
    expect(heard).not.toHaveBeenCalled();
    await tick(1);
    expect(heard).toHaveBeenCalledExactlyOnceWith('hub');
  });
});

test('the templates of the house come through the door, and what this device kept of them is forgotten with the pairing', async () => {
  const TEMPLATE = 'tpl-aaaaaaaaaaaaaaaa';
  const TEXT = '<template name="Strak" for="any"><face size="small"><name/></face></template>';
  const WRITTEN = 'dashboard.templates.written';
  const library = { revision: 4, items: [{ id: TEMPLATE, text: TEXT, from: 'other', rev: 4, waiting: true }], themes: {} };
  for (const by of ['hub', 'here'] as const) {
    let gone = false;
    const { synced, asked, tick } = paired((body) => {
      if (gone) return { error: 'not-paired' };
      if (body['call'] === 'session') return { ...SESSION, device: { name: 'Telefoon', role: 'edit' }, revisions: { ...SESSION.revisions, templates: 3 }, can: ['templates'] };
      if (body['call'] === 'templates') return { revision: 3, items: [], themes: {} };
      if (body['call'] === 'templates-ops') return { doc: library };
      return {};
    });
    expect([synced.templates.where(), synced.templates.why()]).toEqual(['away', 'wait']);
    await tick(0);
    expect([synced.templates.why(), synced.templates.list().revision]).toEqual([null, 3]);
    expect(await synced.templates.change([{ save: { id: TEMPLATE, text: TEXT } }])).toEqual({ ok: true });
    expect(asked.at(-1)).toEqual({ call: 'templates-ops', token: TOK, format: SHARED_FORMAT, ops: [{ save: { id: TEMPLATE, text: TEXT } }] });
    expect([synced.templates.list(), synced.templates.writtenHere(TEMPLATE, TEXT), localStorage.getItem(WRITTEN)]).toEqual([library, true, JSON.stringify({ [TEMPLATE]: TEXT })]);
    if (by === 'hub') {
      gone = true;
      await tick(15_000);
    } else {
      const left = synced.unpair();
      await tick(3_000);
      await left;
    }
    expect([synced.templates.why(), synced.templates.writtenHere(TEMPLATE, TEXT), localStorage.getItem(WRITTEN)]).toEqual(['none', false, null]);
    localStorage.clear();
  }
});

test('a template that another window of this browser kept through the door works here as soon as that window noted it', async () => {
  const TEMPLATE = 'tpl-aaaaaaaaaaaaaaaa';
  const TEXT = '<template name="Strak" for="any"><face size="small"><name/></face></template>';
  const { synced, tick } = paired((body) => {
    if (body['call'] === 'session') return { ...SESSION, revisions: { ...SESSION.revisions, templates: 4 }, can: ['templates'] };
    return body['call'] === 'templates' ? { revision: 4, items: [{ id: TEMPLATE, text: TEXT, from: 'other', rev: 4, waiting: true }], themes: {} } : {};
  });
  await tick(0);
  expect([synced.templates.list().items.length, synced.templates.writtenHere(TEMPLATE, TEXT)]).toEqual([1, false]);
  localStorage.setItem('dashboard.templates.written', JSON.stringify({ [TEMPLATE]: TEXT }));
  window.dispatchEvent(new StorageEvent('storage', { key: 'dashboard.templates.written' }));
  expect(synced.templates.writtenHere(TEMPLATE, TEXT)).toBe(true);
});
