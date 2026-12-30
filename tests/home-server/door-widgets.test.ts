import { createHash, randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import type { CalendarsRead } from '../../src/home-server/calendars';
import { createDocuments } from '../../src/home-server/documents';
import { createDoor, DOOR_RATE, type DoorDeps } from '../../src/home-server/door';
import { createPairing } from '../../src/home-server/pairing';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import { KNOWN_KINDS } from '../../src/layout/keep-widgets';
import { SHARED_FORMAT } from '../../src/sync/protocol';
import { board, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';

// The door gives a device paired from outside what a page at home has of the widgets of other apps and of the calendar:
// only for what stands on a dashboard of the house, only the routes of that widget, with the key that stays on the hub;
// the calendar without places or names. A device from outside never puts a widget of an app on a dashboard itself.

const ID = '5f2a00000000000000000c81';
const RELAY = 'app:com.example.relay/switches';
const OTHER = 'app:com.example.other/w';
const appTile = (id: string, widget: string, settings: Record<string, string | number | boolean | null> = {}) => tileLayout({ kind: 'widget', id, size: 'wide', widget, settings });
const withTiles = (tiles: ReturnType<typeof tileLayout>[]) => ({ [ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'device-13'), ...tiles])])]) });

const READ: CalendarsRead = {
  timeZone: 'Europe/Amsterdam',
  calendars: [{ id: 'c-abcd', name: 'Werk', colour: 2, source: 'link', updatedAt: 1000, problem: null, events: [
    { title: 'Tandarts', location: 'Dorpsstraat 1', start: 5000, end: 6000 },
    { title: 'Vrij', startDate: '2026-12-05', endDate: '2026-12-06' },
  ] }],
};

type Api = NonNullable<DoorDeps['appWidgets']>['api'];

function setup(options: { list?: () => Promise<{ state: string; widgets: unknown[] }>; api?: Api; calendars?: boolean; read?: CalendarsRead } = {}) {
  let now = 1_000_000;
  let n = 10_000_000;
  const pairing = createPairing({
    load: () => [], save: () => {}, now: () => now, token: () => randomBytes(32).toString('base64url'),
    code: () => '123456', awayCode: () => String(n++), fingerprint: (token) => createHash('sha256').update(token).digest('hex'),
  });
  const layouts = createSharedLayouts({ load: () => undefined, save: () => {} });
  const looks = createSharedLooks({ load: () => undefined, save: () => {} });
  const widgets = createSharedWidgets({ load: () => undefined, save: () => {} });
  const listed: number[] = [];
  const asked: unknown[][] = [];
  const list = options.list ?? (async () => ({ state: 'ok', widgets: [{ ref: RELAY, app: 'com.example.relay', name: { en: 'Switches' } }] }));
  const api: Api = options.api ?? (async (...args) => { asked.push(args); return { status: 200, body: { on: true } }; });
  const door = createDoor({
    pairing, documents: createDocuments({ layouts, looks, widgets }), now: () => now, boot: 'b-1',
    appWidgets: { list: async () => { listed.push(now); return list() as never; }, api },
    ...(options.calendars === false ? {} : { calendars: { read: () => options.read ?? READ } }),
  });
  const pair = async (role: 'use' | 'edit' | null = null): Promise<string> => {
    const { code } = pairing.openAwayCode(role);
    return ((await door.handle({ call: 'pair', code, name: 'Telefoon' })) as { token: string }).token;
  };
  /** As a tablet at home saves it. */
  const place = (tiles: ReturnType<typeof tileLayout>[]) => layouts.put(layouts.get().revision, { layouts: withTiles(tiles), sectionSeeds: {}, knows: [...KNOWN_KINDS] });
  return { door, pairing, layouts, pair, place, listed, asked, later: (ms: number) => { now += ms; } };
}

test('a session says what the door can do besides the dashboards', async () => {
  const s = setup();
  const token = await s.pair();
  expect(await s.door.handle({ call: 'session', token })).toMatchObject({ can: ['app-widgets', 'calendar', 'panel-full', 'pages'] });
  const bare = setup({ calendars: false });
  expect(await bare.door.handle({ call: 'session', token: await bare.pair() })).toMatchObject({ can: ['app-widgets', 'panel-full', 'pages'] });
});

test('nothing of widgets or the calendar without a pairing from outside', async () => {
  const s = setup();
  s.place([appTile('w-1', RELAY), tileLayout({ kind: 'widget', id: 'cal', size: 'wide', widget: 'calendar', settings: {} })]);
  const home = s.pairing.redeem(s.pairing.newCode('edit').code, 'Tablet');
  if (!home.ok) throw new Error('not paired');
  for (const token of ['onzin', home.token, undefined]) {
    for (const call of ['app-widget', 'app-widget-api', 'app-news', 'calendar']) {
      expect([call, await s.door.handle({ call, token, ref: RELAY, method: 'GET', route: '/', page: 'abcdefgh12' })]).toEqual([call, { error: 'not-paired' }]);
    }
  }
  expect(s.asked).toEqual([]);
});

test('what a widget says of itself, only for one that stands on a dashboard; the list is read once a minute', async () => {
  const s = setup();
  const token = await s.pair();
  expect(await s.door.handle({ call: 'app-widget', token, ref: RELAY })).toEqual({ error: 'none' });
  s.place([appTile('w-1', RELAY)]);
  expect(await s.door.handle({ call: 'app-widget', token, ref: RELAY })).toEqual({ row: { ref: RELAY, app: 'com.example.relay', name: { en: 'Switches' } } });
  expect(await s.door.handle({ call: 'app-widget', token, ref: 'clock' })).toEqual({ error: 'bad' });
  await s.door.handle({ call: 'app-widget', token, ref: RELAY });
  expect(s.listed).toHaveLength(1);
  s.later(60_001);
  await s.door.handle({ call: 'app-widget', token, ref: RELAY });
  expect(s.listed).toHaveLength(2);
});

test('without the key that may do everything, or refused by the hub, the widget says so', async () => {
  const none = setup({ list: async () => ({ state: 'no-key', widgets: [] }), api: async () => null });
  none.place([appTile('w-1', RELAY)]);
  const token = await none.pair();
  expect(await none.door.handle({ call: 'app-widget', token, ref: RELAY })).toEqual({ error: 'no-key' });
  expect(await none.door.handle({ call: 'app-widget-api', token, ref: RELAY, method: 'GET', route: '/state' })).toEqual({ error: 'no-key' });
  const refused = setup({ list: async () => ({ state: 'refused', widgets: [] }), api: async () => { throw new Error('403'); } });
  refused.place([appTile('w-1', RELAY)]);
  const other = await refused.pair();
  expect(await refused.door.handle({ call: 'app-widget', token: other, ref: RELAY })).toEqual({ error: 'refused' });
  expect(await refused.door.handle({ call: 'app-widget-api', token: other, ref: RELAY, method: 'GET', route: '/state' })).toEqual({ error: 'refused' });
});

test('a question to the back end of a widget that stands goes on, only to its own routes', async () => {
  const s = setup();
  s.place([appTile('w-1', RELAY)]);
  const token = await s.pair();
  expect(await s.door.handle({ call: 'app-widget-api', token, ref: RELAY, method: 'post', route: '/toggle?id=2', body: { on: false } })).toEqual({ status: 200, body: { on: true } });
  expect(s.asked).toEqual([[RELAY, 'POST', '/toggle?id=2', { on: false }]]);
  for (const [ref, method, route] of [[OTHER, 'GET', '/'], [RELAY, 'PATCH', '/'], [RELAY, 'GET', '../../manager/users'], [RELAY, 'GET', '/%2e%2e/x'], [RELAY, 'GET', '/a/../../b'], ['clock', 'GET', '/']]) {
    const answer = await s.door.handle({ call: 'app-widget-api', token, ref, method, route });
    expect([ref, route, answer]).toEqual([ref, route, { error: ref === OTHER ? 'none' : 'bad' }]);
  }
  expect(s.asked).toHaveLength(1);
});

test('a kijken device may use the widgets that stand, as at home', async () => {
  const s = setup();
  s.place([appTile('w-1', RELAY)]);
  const use = await s.pair('use');
  expect(await s.door.handle({ call: 'app-widget-api', token: use, ref: RELAY, method: 'GET', route: '/' })).toEqual({ status: 200, body: { on: true } });
});

test('too much in or out is refused; an answer that came after the device was unpaired is not given', async () => {
  let answer: { status: number; body: unknown } = { status: 200, body: 'x'.repeat(1024 * 1024 + 10) };
  let unpair: (() => void) | null = null;
  const s = setup({ api: async () => { unpair?.(); return answer; } });
  s.place([appTile('w-1', RELAY)]);
  const token = await s.pair();
  expect(await s.door.handle({ call: 'app-widget-api', token, ref: RELAY, method: 'POST', route: '/', body: 'y'.repeat(512 * 1024 + 10) })).toEqual({ error: 'too-big' });
  expect(await s.door.handle({ call: 'app-widget-api', token, ref: RELAY, method: 'GET', route: '/' })).toEqual({ error: 'too-big' });
  answer = { status: 200, body: { on: true } };
  unpair = () => { for (const device of s.pairing.list()) s.pairing.remove(device.id); };
  expect(await s.door.handle({ call: 'app-widget-api', token, ref: RELAY, method: 'GET', route: '/' })).toEqual({ error: 'not-paired' });
});

test('the back ends of widgets have a limit of their own, apart from the dashboards', async () => {
  const s = setup();
  s.place([appTile('w-1', RELAY)]);
  const token = await s.pair();
  for (let i = 0; i < DOOR_RATE.widgetApi; i += 1) await s.door.handle({ call: 'app-widget-api', token, ref: RELAY, method: 'GET', route: '/' });
  expect(await s.door.handle({ call: 'app-widget-api', token, ref: RELAY, method: 'GET', route: '/' })).toEqual({ error: 'busy' });
  expect(await s.door.handle({ call: 'session', token })).toMatchObject({ device: { name: 'Telefoon' } });
  s.later(60_001);
  for (let i = 0; i < DOOR_RATE.paired; i += 1) await s.door.handle({ call: 'session', token });
  expect(await s.door.handle({ call: 'session', token })).toEqual({ error: 'busy' });
  expect(await s.door.handle({ call: 'app-widget-api', token, ref: RELAY, method: 'GET', route: '/' })).toEqual({ status: 200, body: { on: true } });
});

test('a question that is too big still counts in its bucket: a device cannot send them without end', async () => {
  const s = setup();
  s.place([appTile('w-1', RELAY)]);
  const token = await s.pair();
  const big = 'x'.repeat(600 * 1024);
  for (let i = 0; i < DOOR_RATE.widgetApi; i += 1) expect(await s.door.handle({ call: 'app-widget-api', token, ref: RELAY, method: 'POST', route: '/', body: big })).toEqual({ error: 'too-big' });
  expect(await s.door.handle({ call: 'app-widget-api', token, ref: RELAY, method: 'POST', route: '/', body: big })).toEqual({ error: 'busy' });
  expect(await s.door.handle({ call: 'app-widget-api', token, ref: RELAY, method: 'GET', route: '/' })).toEqual({ error: 'busy' });
});

test('the calendar only with a calendar widget on a dashboard; titles and times, without places, names or links', async () => {
  const s = setup();
  const token = await s.pair();
  expect(await s.door.handle({ call: 'calendar', token })).toEqual({ error: 'none' });
  s.place([tileLayout({ kind: 'widget', id: 'cal', size: 'wide', widget: 'calendar', settings: {} })]);
  const answer = await s.door.handle({ call: 'calendar', token });
  expect(answer).toEqual({ calendar: {
    timeZone: 'Europe/Amsterdam',
    calendars: [{ id: 'c-abcd', colour: 2, updatedAt: 1000, problem: null }],
    events: [{ calendar: 'c-abcd', title: 'Tandarts', start: 5000, end: 6000 }, { calendar: 'c-abcd', title: 'Vrij', startDate: '2026-12-05', endDate: '2026-12-06' }],
  } });
  expect(JSON.stringify(answer)).not.toMatch(/Dorpsstraat|Werk|link/);
  const bare = setup({ calendars: false });
  bare.place([tileLayout({ kind: 'widget', id: 'cal', size: 'wide', widget: 'calendar', settings: {} })]);
  expect(await bare.door.handle({ call: 'calendar', token: await bare.pair() })).toEqual({ error: 'none' });
});

test('the calendars of IcalCalendar, whose names are in what they are called, go out under another name, unless a tile at home chose one', async () => {
  const app = (name: string, colour: number) => ({ id: `app:no.runely.calendar:${name}`, name, colour, source: 'app' as const, updatedAt: 1000, problem: null, events: [{ title: `Bij ${colour}`, start: 5000, end: 6000 }] });
  const s = setup({ read: { timeZone: 'Europe/Amsterdam', calendars: [...READ.calendars, app('Anna privé', 3), app('Sport', 4)] } });
  const token = await s.pair();
  s.place([tileLayout({ kind: 'widget', id: 'cal', size: 'wide', widget: 'calendar', settings: {} })]);
  const all = await s.door.handle({ call: 'calendar', token }) as { calendar: { calendars: { id: string }[]; events: { calendar: string; title: string }[] } };
  expect(JSON.stringify(all)).not.toMatch(/Anna|Sport|runely/);
  const ids = all.calendar.calendars.map(({ id }) => id);
  expect(ids[0]).toBe('c-abcd');
  expect(new Set(ids).size).toBe(3);
  // each appointment still goes with its own calendar
  expect(all.calendar.events.filter(({ title }) => title === 'Bij 3').map(({ calendar }) => calendar)).toEqual([ids[1]]);
  expect(all.calendar.events.filter(({ title }) => title === 'Bij 4').map(({ calendar }) => calendar)).toEqual([ids[2]]);
  // a tile at home that shows only one of them names it in the layouts the device reads anyway: that one keeps its name
  s.place([tileLayout({ kind: 'widget', id: 'cal', size: 'wide', widget: 'calendar', settings: { calendar: 'app:no.runely.calendar:Sport' } })]);
  const one = await s.door.handle({ call: 'calendar', token }) as { calendar: { calendars: { id: string }[] } };
  expect(one.calendar.calendars.map(({ id }) => id)).toContain('app:no.runely.calendar:Sport');
  expect(JSON.stringify(one)).not.toMatch(/Anna/);
});

test('from outside no widget of an app is put on a dashboard, and none gets other settings; moving and removing may', async () => {
  const s = setup();
  s.place([appTile('w-1', RELAY, { channel: 1 })]);
  const edit = await s.pair('edit');
  const save = async (tiles: ReturnType<typeof tileLayout>[]) => s.door.handle({ call: 'put-layouts', token: edit, format: SHARED_FORMAT, base: s.layouts.get().revision, layouts: withTiles(tiles), sectionSeeds: {}, knows: [...KNOWN_KINDS] });
  expect(await save([appTile('w-1', RELAY, { channel: 1 }), appTile('w-2', OTHER)])).toEqual({ error: 'at-home' });
  expect(await save([appTile('w-1', RELAY, { channel: 1 }), appTile('w-2', RELAY)])).toEqual({ error: 'at-home' });
  expect(await save([appTile('w-1', RELAY, { channel: 2 })])).toEqual({ error: 'at-home' });
  expect(await save([appTile('w-1', OTHER, { channel: 1 })])).toEqual({ error: 'at-home' });
  // narrower, and moved to another dashboard before a sensor there
  const narrow = tileLayout({ kind: 'widget', id: 'w-1', size: 'single', widget: RELAY, settings: { channel: 1 } });
  const moved = { [ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'device-13')])]), board('d-2', [ownSection('own:b', [narrow, sensorTile('t-2', 'device-13')])])]) };
  expect(await s.door.handle({ call: 'put-layouts', token: edit, format: SHARED_FORMAT, base: s.layouts.get().revision, layouts: moved, sectionSeeds: {}, knows: [...KNOWN_KINDS] })).toMatchObject({ ok: true });
  const sections = s.layouts.get().layouts[ID]!.dashboards.find((one) => one.id === 'd-2')!.sections!;
  expect(sections[0]!.tiles.map(({ id, size }) => [id, size])).toEqual([['w-1', 'single'], ['t-2', 'single']]);
  // and then away
  expect(await save([])).toMatchObject({ ok: true });
  // other widgets stay free to place from outside
  expect(await save([tileLayout({ kind: 'widget', id: 'k', size: 'single', widget: 'clock', settings: {} })])).toMatchObject({ ok: true });
});

test('from outside no widget is chosen to draw a tile; a tile that has one may move, get another size and go', async () => {
  const s = setup();
  const drawn = (template?: { use: string | false }, size: 'single' | 'wide' = 'single', id = 'k-1') => sensorTile(id, 'device-13', 'measure_temperature', { size, ...(template ? { template } : {}) });
  const ring = { use: 'widget:ring' };
  const edit = await s.pair('edit');
  const put = (layout: ReturnType<typeof hubLayout>) => s.door.handle({ call: 'put-layouts', token: edit, format: SHARED_FORMAT, base: s.layouts.get().revision, layouts: { [ID]: layout }, sectionSeeds: {}, knows: [...KNOWN_KINDS] });
  const save = (tiles: ReturnType<typeof tileLayout>[]) => put(hubLayout([overview(null), board('d-1', [ownSection('own:a', tiles)])]));
  s.place([drawn()]);
  expect(await save([drawn(ring)])).toEqual({ error: 'at-home' });
  expect(await save([drawn({ use: 'tpl-aaaaaaaaaaaaaaaa' })])).toMatchObject({ ok: true });
  s.place([drawn(ring)]);
  expect(await save([drawn({ use: 'widget:meter' })])).toEqual({ error: 'at-home' });
  expect(await save([drawn(ring), drawn(ring, 'single', 'k-2')])).toEqual({ error: 'at-home' });
  expect(await put(hubLayout([overview(null), board('d-1', [ownSection('own:a', [])]), board('d-2', [ownSection('own:b', [drawn(ring, 'wide')])])]))).toMatchObject({ ok: true });
  const there = s.layouts.get().layouts[ID]!.dashboards.find((one) => one.id === 'd-2')!.sections![0]!.tiles;
  expect(there.map(({ size, template }) => [size, template])).toEqual([['wide', ring]]);
  expect(await save([])).toMatchObject({ ok: true });
  // once it is gone it is not put back from outside
  expect(await save([drawn(ring)])).toEqual({ error: 'at-home' });
});

test('from outside a widget that draws a tile is not moved to another device, another flow or another kind of tile', async () => {
  const s = setup();
  const template = { use: 'widget:ring' };
  const of = (spec: object, id = 'k-1') => tileLayout({ id, size: 'single', ...spec } as never, { template });
  const edit = await s.pair('edit');
  const save = (tiles: ReturnType<typeof tileLayout>[]) => s.door.handle({ call: 'put-layouts', token: edit, format: SHARED_FORMAT, base: s.layouts.get().revision, layouts: withTiles(tiles), sectionSeeds: {}, knows: [...KNOWN_KINDS] });
  const flow = { kind: 'flow', flowId: 'flow-1', flowKind: 'flow' };
  const climate = { kind: 'climate', deviceId: 'device-14' };
  s.place([of(climate), of(flow, 'k-2')]);
  expect(await save([of({ kind: 'guard', deviceId: 'front-door-lock' }), of(flow, 'k-2')])).toEqual({ error: 'at-home' });
  expect(await save([of({ ...climate, deviceId: 'device-15' }), of(flow, 'k-2')])).toEqual({ error: 'at-home' });
  expect(await save([of({ ...climate, kind: 'guard' }), of(flow, 'k-2')])).toEqual({ error: 'at-home' });
  expect(await save([of(climate), of({ ...flow, flowId: 'flow-2' }, 'k-2')])).toEqual({ error: 'at-home' });
  // what was there is still arranged, also by a page that sends nothing of what draws it
  expect(await save([of(flow, 'k-2'), of(climate)])).toMatchObject({ ok: true });
  expect(await save([tileLayout({ id: 'k-1', size: 'single', ...climate } as never)])).toMatchObject({ ok: true });
});

test('from outside a widget of an app is not copied into the layout of another hub', async () => {
  const s = setup();
  const ID2 = '5f2a00000000000000000c82';
  const both = (here: ReturnType<typeof tileLayout>[], there: ReturnType<typeof tileLayout>[]) => ({
    [ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', here)])]),
    [ID2]: hubLayout([overview(null), board('d-1', [ownSection('own:a', there)])]),
  });
  s.layouts.put(s.layouts.get().revision, { layouts: both([], [appTile('w-1', RELAY)]), sectionSeeds: {}, knows: [...KNOWN_KINDS] });
  const edit = await s.pair('edit');
  const save = async (layouts: ReturnType<typeof both>) => s.door.handle({ call: 'put-layouts', token: edit, format: SHARED_FORMAT, base: s.layouts.get().revision, layouts, sectionSeeds: {}, knows: [...KNOWN_KINDS] });
  expect(await save(both([appTile('w-1', RELAY)], [appTile('w-1', RELAY)]))).toEqual({ error: 'at-home' });
  expect(await save(both([], [appTile('w-1', RELAY)]))).toMatchObject({ ok: true });
});

test('news of apps through the door: per tab, only paired, in a bucket of its own; unpairing lets the tabs go', async () => {
  let now = 1_000_000;
  const told: string[] = [];
  const dropped: string[] = [];
  let say: ((streams: string[], event: 'app-event' | 'app-gap', text: string, app: string) => void) | null = null;
  const pairing = createPairing({
    load: () => [], save: () => {}, now: () => now, token: () => randomBytes(32).toString('base64url'),
    code: () => '123456', awayCode: () => '10000000', fingerprint: (token) => createHash('sha256').update(token).digest('hex'),
  });
  const layouts = createSharedLayouts({ load: () => undefined, save: () => {} });
  const door = createDoor({
    pairing, now: () => now, boot: 'b-1',
    documents: createDocuments({ layouts, looks: createSharedLooks({ load: () => undefined, save: () => {} }), widgets: createSharedWidgets({ load: () => undefined, save: () => {} }) }),
    appLive: { want: (stream) => { told.push(stream); }, drop: (stream) => { dropped.push(stream); }, subscribe: (fn) => { say = fn; return () => { say = null; }; } },
    setTimeout: () => null, clearTimeout: () => {},
  });
  const { code } = pairing.openAwayCode(null);
  const token = ((await door.handle({ call: 'pair', code, name: 'Telefoon' })) as { token: string }).token;
  const [device] = pairing.list();
  const wants = [{ ref: RELAY, events: ['changed'] }];
  expect(await door.handle({ call: 'app-news', token, page: 'x', wants })).toEqual({ error: 'bad' });
  expect(await door.handle({ call: 'app-news', token, page: 'tab00001', wants: 'all' })).toEqual({ error: 'bad' });
  const first = await door.handle({ call: 'app-news', token, page: 'tab00001', wants }) as { cursor: string };
  expect(told).toEqual([`door:${device!.id}:tab00001`]);
  say!([`door:${device!.id}:tab00001`], 'app-event', JSON.stringify({ app: 'com.example.relay', event: 'changed', data: 1 }), 'com.example.relay');
  expect(await door.handle({ call: 'app-news', token, page: 'tab00001', since: first.cursor })).toMatchObject({ news: [{ app: 'com.example.relay', event: 'changed', data: 1 }], gaps: [] });
  // four asked so far, the two refused ones included
  for (let i = 4; i < DOOR_RATE.news; i += 1) expect(await door.handle({ call: 'app-news', token, page: 'tab00001' })).toHaveProperty('cursor');
  expect(await door.handle({ call: 'app-news', token, page: 'tab00001' })).toEqual({ error: 'busy' });
  expect(await door.handle({ call: 'session', token })).toMatchObject({ can: ['panel-full', 'pages'] });
  await door.handle({ call: 'unpair', token });
  expect(dropped).toEqual([`door:${device!.id}:tab00001`]);
  door.stop();
  expect(say).toBeNull();
});

test('from outside no Who’s home is put on a dashboard and none shows others; asleep, width, moving and removing may', async () => {
  const s = setup();
  const who = (id: string, settings: Record<string, string | boolean>, size: 'single' | 'wide' = 'wide') => tileLayout({ kind: 'widget', id, size, widget: 'people', settings });
  s.place([who('p-1', { who: 'u1,u2', sleep: true })]);
  const edit = await s.pair('edit');
  const save = async (tiles: ReturnType<typeof tileLayout>[]) => s.door.handle({ call: 'put-layouts', token: edit, format: SHARED_FORMAT, base: s.layouts.get().revision, layouts: withTiles(tiles), sectionSeeds: {}, knows: [...KNOWN_KINDS] });
  expect(await save([who('p-1', { who: 'u1,u2', sleep: true }), who('p-2', { who: 'u1' })])).toEqual({ error: 'at-home' });
  expect(await save([who('p-1', { who: 'u1,u2,u3', sleep: true })])).toEqual({ error: 'at-home' });
  expect(await save([who('p-1', { who: '', sleep: true })])).toEqual({ error: 'at-home' });
  expect(await save([who('p-9', { who: 'u1,u2', sleep: true })])).toEqual({ error: 'at-home' });
  // asleep, the order of the same people, and the width may change; and then it may go
  expect(await save([who('p-1', { who: 'u2,u1', sleep: false }, 'single')])).toMatchObject({ ok: true });
  expect(await save([])).toMatchObject({ ok: true });
  expect(await save([who('p-1', { who: 'u1,u2', sleep: true })])).toEqual({ error: 'at-home' });
});

test('from outside no Logic is made to change variables: not a new one, not by turning that on, not with other variables', async () => {
  const s = setup();
  const logic = (id: string, settings: Record<string, string | boolean>) => tileLayout({ kind: 'widget', id, size: 'wide', widget: 'logic', settings });
  s.place([logic('l-1', { variables: 'v1,v2', adjust: true }), logic('l-2', { variables: 'v3', adjust: false })]);
  const edit = await s.pair('edit');
  const save = async (tiles: ReturnType<typeof tileLayout>[]) => s.door.handle({ call: 'put-layouts', token: edit, format: SHARED_FORMAT, base: s.layouts.get().revision, layouts: withTiles(tiles), sectionSeeds: {}, knows: [...KNOWN_KINDS] });
  const l2 = logic('l-2', { variables: 'v3', adjust: false });
  expect(await save([logic('l-1', { variables: 'v1,v2', adjust: true }), l2, logic('l-3', { variables: 'v4', adjust: true })])).toEqual({ error: 'at-home' });
  expect(await save([logic('l-1', { variables: 'v1,v2', adjust: true }), logic('l-2', { variables: 'v3', adjust: true })])).toEqual({ error: 'at-home' });
  expect(await save([logic('l-1', { variables: 'v1,v2,v5', adjust: true }), l2])).toEqual({ error: 'at-home' });
  expect(await save([logic('l-1', { variables: 'v1', adjust: true }), l2])).toEqual({ error: 'at-home' });
  // a Logic that only shows may be placed and changed; turning changing off may
  expect(await save([logic('l-1', { variables: 'v1,v2', adjust: true }), logic('l-2', { variables: 'v3,v6', adjust: false }), logic('l-4', { variables: 'v7' })])).toMatchObject({ ok: true });
  expect(await save([logic('l-1', { variables: 'v1,v2,v8', adjust: false })])).toMatchObject({ ok: true });
  expect(await save([logic('l-1', { variables: 'v1,v2,v8', adjust: true })])).toEqual({ error: 'at-home' });
});

test('from outside a Who’s home or a changing Logic is not copied into the layout of another hub; at home it may', async () => {
  const s = setup();
  const ID2 = '5f2a00000000000000000c82';
  const who = tileLayout({ kind: 'widget', id: 'p-1', size: 'wide', widget: 'people', settings: { who: 'u1' } });
  const logic = tileLayout({ kind: 'widget', id: 'l-1', size: 'wide', widget: 'logic', settings: { variables: 'v1', adjust: true } });
  const both = (here: ReturnType<typeof tileLayout>[], there: ReturnType<typeof tileLayout>[]) => ({
    [ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', here)])]),
    [ID2]: hubLayout([overview(null), board('d-1', [ownSection('own:a', there)])]),
  });
  s.layouts.put(s.layouts.get().revision, { layouts: both([who, logic], []), sectionSeeds: {}, knows: [...KNOWN_KINDS] });
  const edit = await s.pair('edit');
  const save = async (layouts: ReturnType<typeof both>) => s.door.handle({ call: 'put-layouts', token: edit, format: SHARED_FORMAT, base: s.layouts.get().revision, layouts, sectionSeeds: {}, knows: [...KNOWN_KINDS] });
  expect(await save(both([who, logic], [who]))).toEqual({ error: 'at-home' });
  expect(await save(both([who, logic], [logic]))).toEqual({ error: 'at-home' });
  expect(await save(both([who, logic], []))).toMatchObject({ ok: true });
  // a tablet at home that may arrange puts them anywhere
  const home = createDocuments({ layouts: s.layouts, looks: createSharedLooks({ load: () => undefined, save: () => {} }), widgets: createSharedWidgets({ load: () => undefined, save: () => {} }) });
  expect(home.putLayouts('edit', { base: s.layouts.get().revision, layouts: both([who, logic], [who, logic]), sectionSeeds: {}, knows: [...KNOWN_KINDS] })).toMatchObject({ ok: true });
});

test('from outside no widget is added, of any version, also not by a device that may arrange', async () => {
  const s = setup();
  const edit = await s.pair('edit');
  const file = { format: 'expressive-home-widget', id: 'room-card', name: 'Room', html: '', css: '', js: '' };
  for (const add of [{ ...file, version: 1 }, { ...file, version: 2, permissions: [] }]) {
    expect(await s.door.handle({ call: 'widgets-ops', token: edit, format: SHARED_FORMAT, ops: [{ add }] })).toEqual({ error: 'role' });
  }
  expect(await s.door.handle({ call: 'widgets', token: edit })).toEqual({ revision: 0, widgets: [] });
});
