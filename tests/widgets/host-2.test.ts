import { describe, expect, test, vi } from 'vitest';
import type { WidgetSettingValue } from '../../src/dashboard/types';
import type { Device, Zone } from '../../src/homey/types';
import { DEVICES_MAX } from '../../src/widgets/chosen';
import type { EnergyPeriod, EnergyReport } from '../../src/widgets/energy';
import { createWidgetHost, HOST_LIMITS, type HostDeps, type WidgetHouse, type WidgetPlace } from '../../src/widgets/host';
import type { ReadSource, ReadState } from '../../src/widgets/live-reads';
import type { WidgetPermission } from '../../src/widgets/permissions';
import type { Weather } from '../../src/widgets/weather';
import { pickedValue } from '../../src/widgets/picked';
import { parseWidgetFile, type WidgetFile } from '../../src/widgets/widget-file';
import { cap, device } from '../helpers/build';
import { asPicked } from '../helpers/picked';

type Message = Record<string, unknown>;

/** A widget file with a setting for whatever its permissions give, and without what they do not. */
const SETTINGS: { needs: WidgetPermission; setting: Message }[] = [
  { needs: 'devices', setting: { id: 'room', type: 'zone', title: 'Room' } },
  { needs: 'devices', setting: { id: 'kind', type: 'class', title: 'Kind', zone: 'room' } },
  { needs: 'devices', setting: { id: 'one', type: 'device', title: 'One' } },
  { needs: 'devices', setting: { id: 'some', type: 'devices', title: 'Some' } },
  { needs: 'flows', setting: { id: 'flow', type: 'flow', title: 'Flow' } },
  { needs: 'boards', setting: { id: 'board', type: 'board', title: 'Board' } },
  { needs: 'assets', setting: { id: 'photo', type: 'asset', title: 'Photo' } },
  { needs: 'assets', setting: { id: 'letter', type: 'asset', title: 'Letter', file: 'font' } },
  { needs: 'storage', setting: { id: 'store', type: 'store', title: 'Store' } },
];
function parsed(raw: Message): WidgetFile {
  const file = parseWidgetFile({ format: 'expressive-home-widget', id: 'room-card', name: 'Room card', html: '', css: '', js: '', ...raw });
  if (!file.ok) throw new Error(file.reason);
  return file.widget;
}
const file = (permissions: WidgetPermission[], settings: Message[] = SETTINGS.filter(({ needs }) => permissions.includes(needs)).map(({ setting }) => setting)): WidgetFile => parsed({ version: 2, permissions, settings });

const lampCaps = (value = false) => [cap('onoff', { type: 'boolean', setable: true, value }), cap('measure_power', { value: 3 })];
const lamp = (id: string, zoneId: string | null, value = false): Device => device({ id, name: id, zoneId, deviceClass: 'light', caps: lampCaps(value) });
const door = device({ id: 'door', name: 'Front door', zoneId: 'hall', deviceClass: 'lock', caps: [cap('locked', { type: 'boolean', setable: true, value: true })] });
const ZONES: Zone[] = [{ id: 'home', name: 'Home', parentId: null, order: 0 }, { id: 'kitchen', name: 'Kitchen', parentId: 'home', order: 2 }, { id: 'hall', name: 'Hall', parentId: 'home', icon: 'door', order: 1 }];

/** Something the hub is asked every while, that says what a test wants it to. */
function source<T>() {
  const listeners = new Set<(state: ReadState<T>) => void>();
  let state: ReadState<T> = { value: null, at: null, error: null };
  const say = (next: Partial<ReadState<T>>): void => {
    state = { ...state, at: 1, error: null, ...next };
    for (const listener of [...listeners]) listener(state);
  };
  const read: ReadSource<T> = {
    get: () => state,
    listen: (listener) => {
      listeners.add(listener);
      if (state.at !== null || state.error !== null) listener(state);
      return () => { listeners.delete(listener); };
    },
    refresh: () => {}, clear: () => {},
  };
  return { read, say, listening: () => listeners.size };
}
const WEATHER = { temperature: 12 } as Weather;
const report = (consumed: number): EnergyReport => ({
  totals: { consumed, generated: null, batteryCharged: null, batteryDischarged: null, imported: null, exported: null }, slots: [],
  devices: [{ id: 'spot', consumed: 2 }, { id: 'elsewhere', consumed: 1 }],
});

/** A placed widget with a house around it, and a clock that only goes on when a test says so. */
function bed(widget: WidgetFile, chosen: Record<string, WidgetSettingValue> = {}, over: Partial<HostDeps> = {}) {
  const house = {
    devices: Object.fromEntries([lamp('spot', 'kitchen'), lamp('strip', 'kitchen'), lamp('elsewhere', 'home'), door].map((one) => [one.id, one])) as Record<string, Device>,
    zones: Object.fromEntries(ZONES.map((zone) => [zone.id, zone])) as Record<string, Zone>,
  };
  const weather = source<Weather>();
  const energy = { day: source<EnergyReport>(), week: source<EnergyReport>(), month: source<EnergyReport>() };
  const has: WidgetHouse = {
    snapshot: () => ({ ...house }),
    history: vi.fn(async () => ({ ok: true as const, value: { unit: 'W', start: 0, end: 10, step: 5, points: [{ at: 0, value: 3 }] } })),
    weather: weather.read, energy: (period: EnergyPeriod) => energy[period].read,
    openBoard: vi.fn(),
    asset: vi.fn(async () => ({ ok: true as const, value: { bytes: new ArrayBuffer(4), type: 'image/webp', kind: 'image' as const } })),
  };
  const posted: { at: number; message: Message }[] = [];
  const states: string[] = [];
  let now = 1000;
  let timers: { id: number; at: number; fn: () => void }[] = [];
  let count = 0;
  const deps: HostDeps = {
    post: (message) => { posted.push({ at: now, message: structuredClone(message) }); },
    widget, spec: { kind: 'widget', id: 't-1', size: 'single', widget: 'own:room-card', settings: asPicked(widget, chosen) }, language: 'en', instance: 't-1',
    device: (id) => house.devices[id],
    theme: () => ({ tokens: {}, mode: 'light', density: 'comfortable' }),
    canControl: () => true,
    setCapability: vi.fn(), guard: vi.fn(), startFlow: vi.fn(async () => true), openDevice: vi.fn(), ask: vi.fn(async () => true),
    now: () => now,
    setTimeout: (fn, ms) => { count += 1; timers.push({ id: count, at: now + ms, fn }); return count; },
    clearTimeout: (id) => { timers = timers.filter((timer) => timer.id !== id); },
    onState: (state) => { states.push(state); }, onHeight: vi.fn(), onLeave: vi.fn(), paused: () => true,
    house: has,
    ...over,
  };
  const host = createWidgetHost(deps);
  const from = (message: Message) => host.receive({ eh: 'widget', ...message });
  const settle = () => new Promise((done) => { setTimeout(done, 0); });
  /** The clock goes on, and what was to happen by then happens at its own time. */
  const run = (ms: number): void => {
    const until = now + ms;
    for (let next = first(until); next; next = first(until)) {
      timers = timers.filter((timer) => timer !== next);
      now = Math.max(now, next.at);
      next.fn();
    }
    now = until;
  };
  const first = (until: number) => timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
  let calls = 0;
  /** What the widget hears back of one question. */
  const ask = async (method: string, ...args: unknown[]): Promise<unknown> => {
    calls += 1;
    const id = calls;
    from({ type: 'call', id, method, args });
    await settle();
    return posted.find(({ message }) => message['type'] === 'answer' && message['id'] === id)?.message['result'];
  };
  const sent = (type: string) => posted.filter(({ message }) => message['type'] === type).map(({ message }) => message);
  const start = (): Message => { from({ type: 'hello' }); from({ type: 'ready' }); return sent('load')[0]!; };
  /** A device as it is from now on. */
  const put = (next: Device): void => {
    const known = house.devices[next.id];
    house.devices = { ...house.devices, [next.id]: next };
    host.device(next);
    if (known?.zoneId !== next.zoneId) host.structure();
  };
  return { host, deps, house, has, weather, energy, posted, states, from, run, settle, ask, sent, start, put, news: () => sent('news'), back: (ms: number) => { now -= ms; }, asleep: (ms: number) => { now += ms; } };
}

const EVERY: WidgetPermission[] = ['devices', 'control', 'flows', 'zones', 'history', 'storage', 'weather', 'energy', 'boards', 'assets'];
const NO = { ok: false, reason: 'not-allowed' };
const newsDevices = (message: Message | undefined) => message?.['devices'] as { changed: Message[]; gone: string[]; groups?: Record<string, string[]> } | undefined;

test('a question without its permission is not allowed, and nothing of it reaches the house', async () => {
  const chosen = { room: 'kitchen', one: 'spot', flow: 'f1', board: 'b1', photo: 'asset:lake' };
  const asks: [WidgetPermission, unknown, string, ...unknown[]][] = [
    ['control', 'not-allowed', 'setCapabilityValue', 'spot', 'onoff', true], ['flows', 'not-allowed', 'startFlow', 'f1'], ['boards', 'not-allowed', 'openBoard', 'b1'],
    ['zones', NO, 'zones'], ['zones', NO, 'zones', 'kitchen'], ['history', NO, 'history', 'spot', 'measure_power', 'lastHour'], ['weather', NO, 'weather'], ['energy', NO, 'energy', 'day'], ['assets', NO, 'asset', 'photo'],
  ];
  for (const [right, answer, method, ...args] of asks) {
    const b = bed(file(EVERY.filter((one) => one !== right)), chosen);
    expect(await b.ask(method, ...args), method).toEqual(answer);
    b.from({ type: 'want', what: right });
    for (const never of [b.deps.setCapability, b.deps.startFlow, b.has.openBoard, b.has.history, b.has.asset]) expect(never).not.toHaveBeenCalled();
    if (right === 'weather' || right === 'energy') expect([b.weather.listening(), b.energy.day.listening()]).toEqual([0, 0]);
  }
  const reads = bed(file(['weather']), chosen);
  expect(await reads.ask('openDevice', 'spot')).toBe('not-allowed');
  expect(reads.deps.openDevice).not.toHaveBeenCalled();
});

test('with its permission each of them works', async () => {
  const b = bed(file(EVERY), { room: 'kitchen', one: 'spot', flow: 'f1', board: 'b1', photo: 'asset:lake' });
  expect(await b.ask('setCapabilityValue', 'spot', 'onoff', true)).toBe('done');
  expect(await b.ask('startFlow', 'f1')).toBe('done');
  expect(await b.ask('openDevice', 'spot')).toBe('done');
  expect(await b.ask('deleteEverything')).toBe('refused');
  expect(b.deps.setCapability).toHaveBeenCalledWith('spot', 'onoff', true);
});

test('a widget of version 1 names no permissions, so it gets nothing of what is new', async () => {
  const b = bed(parsed({ version: 1, settings: [{ id: 'one', type: 'device', title: 'One' }, { id: 'flow', type: 'flow', title: 'Flow' }] }), { one: 'spot', flow: 'f1', board: 'b1', photo: 'asset:lake' });
  for (const ask of [['zones'], ['history', 'spot', 'measure_power', 'lastHour'], ['weather'], ['energy', 'day'], ['asset', 'photo']] as [string, ...unknown[]][]) expect(await b.ask(...ask)).toEqual(NO);
  expect(await b.ask('openBoard', 'b1')).toBe('not-allowed');
  b.from({ type: 'want', what: 'weather' });
  expect(b.weather.listening()).toBe(0);
  // and what it had it has
  expect(await b.ask('setCapabilityValue', 'spot', 'onoff', true)).toBe('done');
  expect(await b.ask('setCapabilityValue', 'strip', 'onoff', true)).toBe('refused');
});

test('a widget of version 1 hears of its device at once, and of its size and sight as news', () => {
  let place: WidgetPlace = { cols: 1, rows: 1, panel: false, full: false, width: 150, height: 90 };
  const b = bed(parsed({ version: 1, settings: [{ id: 'one', type: 'device', title: 'One' }] }), { one: 'spot' }, { place: () => place, visible: () => true });
  expect(b.start()).toMatchObject({ groups: { one: ['spot'] }, place, visible: true, settings: { one: 'spot' } });
  for (const value of [true, false, true, false, true, false]) b.put(lamp('spot', 'kitchen', value));
  expect(b.sent('device')).toHaveLength(6);
  b.host.structure();
  expect(b.news()).toEqual([]);
  place = { ...place, cols: 2, width: 320 };
  b.host.place();
  expect(b.news()).toEqual([{ type: 'news', place }]);
});

test('a device of a widget of version 1 that was not there when it started stays away, as it always did', () => {
  let visible = true;
  const b = bed(parsed({ version: 1, settings: [{ id: 'one', type: 'device', title: 'One' }] }), { one: 'late' }, { visible: () => visible });
  expect(b.start()['devices']).toEqual({});
  b.put(lamp('late', 'kitchen'));
  visible = false;
  b.host.visible();
  expect(b.news()).toEqual([{ type: 'news', visible: false }]);
});

test('a room gives only what is in it; what comes into it later is news, and what leaves it can no longer be controlled', async () => {
  const b = bed(file(['devices', 'control']), { room: 'kitchen' });
  const load = b.start();
  expect(Object.keys(load['devices'] as object)).toEqual(['spot', 'strip']);
  expect(load['groups']).toMatchObject({ room: ['spot', 'strip'] });
  expect(b.host.chosen.devices).toEqual(['spot', 'strip']);
  b.put(lamp('new', 'kitchen'));
  expect(newsDevices(b.news()[0])).toMatchObject({ changed: [{ id: 'new', capabilities: { onoff: { value: false } } }], gone: [], groups: { room: ['new', 'spot', 'strip'] } });
  expect(await b.ask('setCapabilityValue', 'new', 'onoff', true)).toBe('done');
  b.run(1000);
  b.put(lamp('spot', 'hall'));
  expect(newsDevices(b.news()[1])).toMatchObject({ changed: [], gone: ['spot'], groups: { room: ['new', 'strip'] } });
  expect(await b.ask('setCapabilityValue', 'spot', 'onoff', true)).toBe('refused');
  expect(b.host.chosen.devices).toEqual(['new', 'strip']);
  // what is not in the room is no news
  b.run(1000);
  b.put(lamp('spot', 'hall', true));
  b.put(lamp('elsewhere', 'home', true));
  b.run(1000);
  expect(b.news()).toHaveLength(2);
});

test('a device that is of another kind now leaves the widget before anything of it is told', () => {
  const b = bed(file(['devices'], [{ id: 'kind', type: 'class', title: 'Kind', kind: 'lights' }]), { kind: 'lights' });
  b.start();
  b.put({ ...lamp('spot', 'kitchen', true), deviceClass: 'socket' });
  expect(newsDevices(b.news()[0])).toMatchObject({ changed: [], gone: ['spot'] });
});

test.each([
  ['moved to another room', (b: ReturnType<typeof bed>) => { b.put(lamp('spot', 'hall')); }],
  ['was taken away', (b: ReturnType<typeof bed>) => { delete b.house.devices['spot']; b.host.structure(); }],
])('a device that %s and is back before its turn to be told is told as it is now', (_, leaves) => {
  const b = bed(file(['devices', 'zones']), { room: 'kitchen' });
  b.start();
  b.put(lamp('strip', 'kitchen', true));
  expect(b.news()).toHaveLength(1);
  leaves(b);
  b.run(100);
  // nobody listens to a device that is not the widget's, so of its return only the house is news
  b.house.devices['spot'] = lamp('spot', 'kitchen', true);
  b.host.structure();
  b.run(1000);
  expect(b.news()).toHaveLength(2);
  expect(newsDevices(b.news()[1])).toMatchObject({ changed: [{ id: 'spot', zoneId: 'kitchen', capabilities: { onoff: { value: true } } }], gone: [], groups: { room: ['spot', 'strip'] } });
});

test('a device that moves from one setting to the other is news as well', () => {
  const b = bed(file(['devices'], [{ id: 'a', type: 'zone', title: 'A' }, { id: 'b', type: 'zone', title: 'B' }]), { a: 'kitchen', b: 'hall' });
  b.start();
  b.put(lamp('spot', 'hall'));
  b.run(1000);
  expect(newsDevices(b.news().at(-1))).toMatchObject({ gone: [], groups: { a: ['strip'], b: ['door', 'spot'] } });
});

test('a widget gets no more devices than the most, of a room that has more', () => {
  const b = bed(file(['devices']), { room: 'hall' });
  for (let i = 0; i < DEVICES_MAX + 40; i += 1) b.house.devices[`l-${i}`] = lamp(`l-${i}`, 'hall');
  b.host.structure();
  expect(Object.keys(b.start()['devices'] as object)).toHaveLength(DEVICES_MAX);
});

test('a lock in the room always goes through the question of the dashboard, at most once per half minute', async () => {
  const b = bed(file(['devices', 'control']), { room: 'hall' });
  b.start();
  expect(await b.ask('setCapabilityValue', 'door', 'locked', false)).toBe('done');
  expect(b.deps.ask).toHaveBeenCalledWith('door', 'locked', false, 'Room card');
  expect(b.deps.guard).toHaveBeenCalledWith('door', 'locked', false);
  expect(b.deps.setCapability).not.toHaveBeenCalled();
  expect(await b.ask('setCapabilityValue', 'door', 'locked', false)).toBe('refused');
  b.run(HOST_LIMITS.questionMs);
  vi.mocked(b.deps.ask).mockResolvedValueOnce(false);
  expect(await b.ask('setCapabilityValue', 'door', 'locked', false)).toBe('declined');
  expect(b.deps.guard).toHaveBeenCalledTimes(1);
});

test('history is only of its own devices, over the periods of a chart, and at most ten times a minute', async () => {
  const b = bed(file(['devices', 'history']), { room: 'kitchen' });
  b.start();
  expect(await b.ask('history', 'elsewhere', 'measure_power', 'lastHour')).toEqual(NO);
  expect(await b.ask('history', 'spot', 'measure_power', 'year')).toEqual({ ok: false, reason: 'bad' });
  expect(await b.ask('history', 'spot', 'constructor', 'lastHour')).toEqual({ ok: false, reason: 'none' });
  expect(await b.ask('history', 'spot', 7, 'lastHour')).toEqual({ ok: false, reason: 'none' });
  expect(b.has.history).not.toHaveBeenCalled();
  vi.mocked(b.has.history).mockResolvedValueOnce({ ok: false, reason: 'none' });
  expect(await b.ask('history', 'spot', 'onoff', 'lastHour')).toEqual({ ok: false, reason: 'none' });
  vi.mocked(b.has.history).mockRejectedValueOnce(new Error('away'));
  expect(await b.ask('history', 'spot', 'measure_power', 'lastHour')).toEqual({ ok: false, reason: 'unavailable' });
  for (let i = 2; i < HOST_LIMITS.history; i += 1) expect(await b.ask('history', 'spot', 'measure_power', 'last7Days')).toMatchObject({ ok: true, value: { unit: 'W', points: [{ at: 0, value: 3 }] } });
  expect(b.has.history).toHaveBeenLastCalledWith({ deviceId: 'spot', capabilityId: 'measure_power' }, 'last7Days');
  expect(await b.ask('history', 'spot', 'measure_power', 'lastHour')).toEqual({ ok: false, reason: 'too-often' });
  b.run(HOST_LIMITS.historyWindowMs);
  expect(await b.ask('history', 'spot', 'measure_power', 'lastHour')).toMatchObject({ ok: true });
});

test('the history of a device that left the room while it was read is not given any more', async () => {
  const b = bed(file(['devices', 'history']), { room: 'kitchen' });
  b.start();
  const reply = await b.has.history({ deviceId: 'spot', capabilityId: 'measure_power' }, 'lastHour');
  vi.mocked(b.has.history).mockImplementationOnce(async () => { b.put(lamp('spot', 'hall')); return reply; });
  expect(await b.ask('history', 'spot', 'measure_power', 'lastHour')).toEqual(NO);
});

test('a dashboard opens only while somebody is busy in the widget: the focus of the last tap alone says nothing', async () => {
  let busy = false;
  const b = bed(file(['devices', 'boards']), { one: 'spot', board: 'b1' }, { focused: () => true, busy: () => busy });
  expect(await b.ask('openBoard', 'b1')).toBe('refused');
  expect(b.has.openBoard).not.toHaveBeenCalled();
  // the window of a device opens as it always did
  expect(await b.ask('openDevice', 'spot')).toBe('done');
  busy = true;
  expect(await b.ask('openBoard', 'b1')).toBe('done');
});

test('only a chosen dashboard opens, only from a widget with the focus, and it counts as a command', async () => {
  let focused = false;
  const b = bed(file(['devices', 'control', 'boards']), { room: 'kitchen', board: 'b1' }, { focused: () => focused });
  expect(await b.ask('openBoard', 'b1')).toBe('refused');
  focused = true;
  expect(await b.ask('openBoard', 'b2')).toBe('refused');
  expect(b.has.openBoard).not.toHaveBeenCalled();
  for (let i = 1; i < HOST_LIMITS.commands; i += 1) await b.ask('setCapabilityValue', 'spot', 'onoff', true);
  expect(await b.ask('openBoard', 'b1')).toBe('done');
  expect(await b.ask('openBoard', 'b1')).toBe('refused');
  expect(vi.mocked(b.has.openBoard).mock.calls).toEqual([['b1']]);
});

test('the weather is read from the moment the widget asks for it, until it stops', async () => {
  const b = bed(file(['weather']));
  b.start();
  expect(b.weather.listening()).toBe(0);
  const first = b.ask('weather');
  expect(await first).toBeUndefined();
  expect(b.weather.listening()).toBe(1);
  b.weather.say({ value: WEATHER });
  await b.settle();
  expect(b.sent('answer')).toEqual([{ type: 'answer', id: 1, result: { ok: true, value: WEATHER } }]);
  expect(await b.ask('weather')).toEqual({ ok: true, value: WEATHER });
  expect(b.weather.listening()).toBe(1);
  // it asked once and did not say that it wants to hear more
  expect(b.news()).toEqual([]);
  b.host.stop();
  expect(b.weather.listening()).toBe(0);
});

test('a widget that wants the weather hears it as news; a widget that stopped by itself no longer listens', () => {
  const b = bed(file(['weather', 'energy']));
  b.start();
  b.from({ type: 'want', what: 'weather' });
  b.from({ type: 'want', what: 'weather' });
  b.from({ type: 'want', what: 'everything' });
  expect([b.weather.listening(), b.energy.day.listening()]).toEqual([1, 0]);
  b.weather.say({ value: WEATHER });
  b.run(1000);
  b.weather.say({ error: 'failed' });
  b.run(1000);
  b.weather.say({ value: null, error: 'none' });
  expect(b.news()).toEqual([{ ok: true, value: WEATHER }, { ok: true, value: WEATHER }, { ok: false, reason: 'unavailable' }].map((weather) => ({ type: 'news', weather })));
  for (let i = 0; i <= HOST_LIMITS.messagesPerSecond; i += 1) b.from({ type: 'pong', n: 0 });
  expect(b.states.at(-1)).toBe('stuck');
  expect(b.weather.listening()).toBe(0);
});

test('what the hub cannot say is unavailable, and what it does not have is none', async () => {
  const b = bed(file(['weather', 'energy', 'zones', 'boards', 'assets']), { board: 'b1', photo: 'asset:lake' });
  b.weather.say({ error: 'no-right' });
  expect(await b.ask('weather')).toEqual({ ok: false, reason: 'unavailable' });
  b.weather.say({ value: null });
  expect(await b.ask('weather')).toEqual({ ok: false, reason: 'none' });
  const bare = bed(file(['weather', 'energy', 'zones', 'boards', 'assets', 'devices', 'history']), { board: 'b1', photo: 'asset:lake', room: 'kitchen' }, { house: undefined });
  for (const ask of [['weather'], ['energy', 'day'], ['zones'], ['asset', 'photo']] as [string, ...unknown[]][]) expect(await bare.ask(...ask)).toEqual({ ok: false, reason: 'unavailable' });
  expect(await bare.ask('openBoard', 'b1')).toBe('refused');
  expect(bare.start()['devices']).toEqual({});
});

test('energy names only the devices of the widget, each period by itself', async () => {
  const b = bed(file(['devices', 'energy']), { room: 'kitchen' });
  b.start();
  b.energy.day.say({ value: report(5) });
  b.energy.week.say({ value: report(30) });
  expect(await b.ask('energy', 'week')).toMatchObject({ ok: true, value: { totals: { consumed: 30 }, devices: [{ id: 'spot', consumed: 2 }] } });
  for (const period of ['year', undefined, 'constructor']) expect(await b.ask('energy', period)).toEqual({ ok: false, reason: 'bad' });
  expect(b.news()).toEqual([]);
  b.from({ type: 'want', what: 'energy' });
  expect(b.news()).toEqual([{ type: 'news', energy: { day: { ok: true, value: { ...report(5), devices: [{ id: 'spot', consumed: 2 }] } }, week: { ok: true, value: { ...report(30), devices: [{ id: 'spot', consumed: 2 }] } } } }]);
  expect(b.energy.month.listening()).toBe(0);
  b.run(1000);
  b.energy.week.say({ value: report(31) });
  expect(Object.keys(b.news()[1]!['energy'] as object)).toEqual(['week']);
});

test('the rooms of the house come in its order and without what is in them', async () => {
  const b = bed(file(['devices', 'zones']), { room: 'kitchen' });
  expect(await b.ask('zones')).toEqual({ ok: true, value: [
    { id: 'home', name: 'Home', parentId: null, icon: null }, { id: 'hall', name: 'Hall', parentId: 'home', icon: 'door' }, { id: 'kitchen', name: 'Kitchen', parentId: 'home', icon: null },
  ] });
  expect(await b.ask('zones', 'hall')).toEqual({ ok: true, value: { id: 'hall', name: 'Hall', parentId: 'home', icon: 'door' } });
  expect(await b.ask('zones', 'constructor')).toEqual({ ok: false, reason: 'none' });
  expect(await b.ask('zones', undefined)).toEqual({ ok: false, reason: 'bad' });
});

test('in which room a device is, is only for a widget that knows the rooms', () => {
  const zoneOf = (permissions: WidgetPermission[]) => {
    const b = bed(file(permissions), { room: 'kitchen' });
    const loaded = (b.start()['devices'] as Record<string, Message>)['spot'];
    b.put(lamp('spot', 'kitchen', true));
    return [loaded, newsDevices(b.news()[0])?.changed[0]].map((one) => one?.['zoneId']);
  };
  expect(zoneOf(['devices', 'zones'])).toEqual(['kitchen', 'kitchen']);
  expect(zoneOf(['devices'])).toEqual([undefined, undefined]);
});

test('a file is only that of a setting, and only of its kind', async () => {
  const b = bed(file(['devices', 'assets']), { photo: 'asset:lake', letter: 'asset:lake', room: 'kitchen' });
  expect(await b.ask('asset', 'photo')).toMatchObject({ ok: true, value: { type: 'image/webp', kind: 'image' } });
  expect(b.has.asset).toHaveBeenLastCalledWith('lake', 'image');
  for (const other of ['lake', 'asset:lake', 'room', 'constructor', 7, undefined, 'https://example.com/a.webp']) expect(await b.ask('asset', other)).toEqual(NO);
  expect(b.has.asset).toHaveBeenCalledTimes(1);
  // a font is asked for, and the name now stands for a photo
  expect(await b.ask('asset', 'letter')).toEqual({ ok: false, reason: 'none' });
  vi.mocked(b.has.asset).mockRejectedValueOnce(new Error('away'));
  expect(await b.ask('asset', 'photo')).toEqual({ ok: false, reason: 'unavailable' });
  expect(await bed(file(['assets'])).ask('asset', 'photo')).toEqual({ ok: false, reason: 'none' });
});

test('a widget that keeps asking for its files is not given them again and again', async () => {
  const b = bed(file(['assets']), { photo: 'asset:lake' });
  b.start();
  for (let i = 0; i < HOST_LIMITS.files; i += 1) expect(await b.ask('asset', 'photo')).toMatchObject({ ok: true });
  expect(await b.ask('asset', 'photo')).toEqual({ ok: false, reason: 'too-often' });
  b.run(HOST_LIMITS.filesWindowMs);
  expect(await b.ask('asset', 'photo')).toMatchObject({ ok: true });
});

test('a hundred changes in a second are four times news, the first at once, and the last value always arrives', () => {
  const b = bed(file(['devices']), { room: 'kitchen' });
  b.start();
  const begin = b.deps.now();
  for (let i = 0; i < 100; i += 1) {
    b.put(lamp(i % 2 ? 'spot' : 'strip', 'kitchen', i >= 98));
    if (i === 0) expect(b.news()).toHaveLength(1);
    b.run(10);
  }
  b.run(5000);
  const times = b.posted.filter(({ message }) => message['type'] === 'news').map(({ at }) => at - begin);
  expect(times.filter((at) => at < 1000)).toHaveLength(HOST_LIMITS.newsPerSecond);
  for (const at of times) expect(times.filter((other) => other >= at && other < at + 1000).length).toBeLessThanOrEqual(HOST_LIMITS.newsPerSecond);
  const last: Record<string, unknown> = {};
  for (const message of b.news()) for (const one of newsDevices(message)!.changed) last[one['id'] as string] = (one['capabilities'] as Record<string, { value: unknown }>)['onoff']!.value;
  expect(last).toEqual({ spot: true, strip: true });
});

test('a room with the most devices, that all keep changing, is at most four times news a second, each time with only what changed since', () => {
  expect(HOST_LIMITS.newsPerSecond).toBe(4);
  const room = Array.from({ length: DEVICES_MAX }, (_, i) => lamp(`lamp-${String(i).padStart(3, '0')}`, 'attic'));
  const b = bed(file(['devices']), { room: 'attic' });
  b.house.zones['attic'] = { id: 'attic', name: 'Attic', parentId: 'home', order: 3 };
  for (const one of room) b.house.devices[one.id] = one;
  b.host.structure();
  const known = b.start()['devices'] as Record<string, unknown>;
  expect(Object.keys(known)).toHaveLength(DEVICES_MAX);

  // every one of them ten times, one each 5 ms: ten seconds without a pause
  const begin = b.deps.now();
  let since = new Set<string>();
  const wrong: unknown[] = [];
  for (let i = 0; i < DEVICES_MAX * 10; i += 1) {
    const { id } = room[(i * 7) % DEVICES_MAX]!;
    const told = b.news().length;
    since.add(id);
    b.put(lamp(id, 'attic', Math.floor(i / DEVICES_MAX) % 2 === 0));
    b.run(5);
    const heard = b.news().slice(told);
    if (heard.length === 0) continue;
    const { changed, ...rest } = newsDevices(heard[0])!;
    // which devices belong to the room did not change, so that is not said again either
    if (heard.length > 1 || changed.some(({ id: one }) => !since.has(one as string)) || changed.length !== since.size || JSON.stringify(rest) !== '{"gone":[]}') wrong.push([changed.map(({ id: one }) => one), rest]);
    since = new Set();
  }
  expect(wrong).toEqual([]);
  const times = b.posted.filter(({ message }) => message['type'] === 'news').map(({ at }) => at - begin);
  expect(times.length).toBeGreaterThan(9 * HOST_LIMITS.newsPerSecond);
  for (const at of times) expect(times.filter((other) => other >= at && other < at + 1000).length).toBeLessThanOrEqual(HOST_LIMITS.newsPerSecond);
});

test('which devices belong to a setting is said again when that changed, and with a device the widget did not have yet', () => {
  let there = false;
  const b = bed(file(['devices']), { room: 'kitchen' }, { device: (id) => (id === 'spot' && !there ? undefined : b.house.devices[id]) });
  expect(Object.keys(b.start()['devices'] as object)).toEqual(['strip']);
  const said = (): unknown => {
    b.run(1000);
    const news = newsDevices(b.news().at(-1))!;
    return [news.changed.map(({ id }) => id), news.gone, news.groups?.['room']];
  };
  b.put(lamp('strip', 'kitchen', true));
  expect(said()).toEqual([['strip'], [], undefined]);
  // it is of the room all along, and only now there is something to say of it
  there = true;
  b.put(lamp('spot', 'kitchen', true));
  expect(said()).toEqual([['spot'], [], ['spot', 'strip']]);
  b.put(lamp('spot', 'hall', true));
  expect(said()).toEqual([[], ['spot'], ['strip']]);
});

test('a clock that is set back does not hold up the news', () => {
  const b = bed(file(['devices']), { room: 'kitchen' });
  b.start();
  b.put(lamp('spot', 'kitchen', true));
  b.back(500);
  b.put(lamp('spot', 'kitchen', false));
  b.run(1000 / HOST_LIMITS.newsPerSecond);
  expect(b.news()).toHaveLength(2);
});

test('size and sight are in what a widget starts with, and are news only when they change', () => {
  let place: WidgetPlace = { cols: 2, rows: 1, panel: false, full: false, width: 320, height: 90 };
  let visible = false;
  const b = bed(file(['devices']), { room: 'kitchen' }, { place: () => place, visible: () => visible });
  b.host.place();
  expect(b.start()).toMatchObject({ place, visible: false });
  b.host.place();
  b.host.visible();
  expect(b.news()).toEqual([]);
  place = { ...place, rows: 2 };
  visible = true;
  b.host.visible();
  expect(b.news()).toEqual([{ type: 'news', place, visible: true }]);
  b.run(1000);
  b.put(lamp('spot', 'kitchen', true));
  expect(Object.keys(b.news()[1]!)).toEqual(['type', 'devices']);
});

test('a widget that has not started hears no news, and starts with the house as it is then', async () => {
  let give: (bytes: null) => void = () => {};
  const b = bed(file(['devices', 'weather']), { room: 'kitchen' }, { font: () => new Promise((done) => { give = done; }) });
  b.from({ type: 'hello' });
  b.from({ type: 'want', what: 'weather' });
  b.weather.say({ value: WEATHER });
  b.put(lamp('new', 'kitchen'));
  b.put(lamp('spot', 'hall'));
  b.run(1000);
  expect(b.posted).toEqual([]);
  give(null);
  await b.settle();
  expect(Object.keys(b.sent('load')[0]!['devices'] as object)).toEqual(['new', 'strip']);
  expect(b.news()).toEqual([{ type: 'news', weather: { ok: true, value: WEATHER } }]);
});

test('nothing is said any more to a widget that was stopped', async () => {
  const b = bed(file(['devices', 'history']), { room: 'kitchen' });
  b.start();
  b.put(lamp('spot', 'kitchen', true));
  b.put(lamp('spot', 'kitchen', false));
  const answer = b.ask('history', 'spot', 'measure_power', 'lastHour');
  b.host.stop();
  b.host.structure();
  b.put(lamp('spot', 'kitchen', true));
  b.run(5000);
  expect(await answer).toBeUndefined();
  expect(b.news()).toHaveLength(1);
});

const STORE = '0123456789abcdef0123456789abcdef';
const settingsOf = (permissions: WidgetPermission[], chosen: Record<string, WidgetSettingValue>, settings?: Message[]) => bed(file(permissions, settings), chosen).start()['settings'];

test('what was chosen reaches the widget by its kind: never the name of a file or of what keeps its things, and a room only by whoever knows the rooms', () => {
  const chosen = { room: 'kitchen/*', kind: 'lights@here', one: 'spot', some: 'strip,spot,none', flow: 'f1', board: 'b1', photo: 'asset:lake', store: STORE };
  expect(settingsOf(EVERY, chosen)).toEqual({ room: 'kitchen', kind: 'lights', one: 'spot', some: ['spot', 'strip'], flow: 'f1', board: 'b1', photo: true, letter: false, store: true });
  expect(settingsOf(EVERY, {})).toEqual({ room: null, kind: null, one: null, some: [], flow: null, board: null, photo: false, letter: false, store: false });
  const nameless = EVERY.filter((one) => one !== 'zones');
  expect(settingsOf(nameless, chosen)).toMatchObject({ room: true });
  expect(settingsOf(nameless, {})).toMatchObject({ room: false });
  expect(settingsOf(EVERY, { room: 'cellar', kind: 'rockets', one: 'gone', photo: 'https://example.com/a.webp', store: 'x' })).toMatchObject({ room: null, kind: null, one: null, photo: false, store: false });
  expect(JSON.stringify(settingsOf(nameless, chosen))).not.toMatch(/lake|kitchen|0123456789/);
});

const PLAIN = [
  { id: 'title', type: 'text', title: 'Title', default: 'Hello' }, { id: 'about', type: 'textarea', title: 'About' }, { id: 'most', type: 'number', title: 'Most', default: 40 }, { id: 'round', type: 'checkbox', title: 'Round' },
  { id: 'look', type: 'dropdown', title: 'Look', values: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], default: 'a' }, { id: 'one', type: 'device', title: 'One' }, { id: 'value', type: 'capability', title: 'Value', device: 'one' },
];

test('what was filled in reaches the widget as it is, and the default of the file where nothing was', () => {
  const filled = { title: '', about: 'Two\nlines', most: 0, round: false, look: 'b', one: 'spot', value: 'measure_power' };
  expect(settingsOf(['devices'], filled, PLAIN)).toEqual(filled);
  expect(settingsOf(['devices'], {}, PLAIN)).toEqual({ title: 'Hello', most: 40, look: 'a', one: null, value: null });
});

/** A room with an id as a hub gives them; those of the example house are words. */
const ATTIC = '00000000-0000-4000-8000-0000000000a1';
/** What a widget sees of one value, kept for each of its settings. */
function everywhere(value: string): unknown {
  const settings = [...PLAIN, { id: 'flow', type: 'flow', title: 'Flow' }, { id: 'board', type: 'board', title: 'Board' }];
  const b = bed(file(['devices', 'flows', 'boards'], settings), Object.fromEntries(settings.map(({ id }) => [id, value])));
  b.house.zones[ATTIC] = { id: ATTIC, name: 'Attic', parentId: 'home', order: 3 };
  b.host.structure();
  return b.start()['settings'];
}

test('a word that somebody typed is shown, also where a room of the example house has it for its id', () => {
  expect(everywhere('kitchen')).toEqual({ title: 'kitchen', about: 'kitchen', most: 40, look: 'a', one: null, value: null, flow: null, board: null });
});

test('what was kept for a setting that is no longer in the file, or is of another kind there now, stays with the dashboard', () => {
  const kept = { photo: 'asset:lake', store: STORE, room: 'kitchen/*', old: 'kitchen' };
  expect(settingsOf(['devices'], kept, [{ id: 'title', type: 'text', title: 'Title', default: 'Hello' }])).toEqual({ title: 'Hello' });
  for (const value of ['asset:lake', STORE, 'kitchen/*', ATTIC, `${ATTIC}/*`]) expect(everywhere(value), value).toEqual({ title: 'Hello', most: 40, look: 'a', one: null, value: null, flow: null, board: null });
  // nor does a widget of version 1 that took its place get any of it
  expect(bed(parsed({ version: 1 }), kept).start()['settings']).toEqual({ old: 'kitchen' });
});

test('a widget of version 1 gets what was filled in for it, whatever that looks like, and nothing that only version 2 keeps', () => {
  const first = (chosen: Record<string, WidgetSettingValue>) => {
    const settings = ['title', 'about', 'store'].map((id) => ({ id, type: 'text', title: id }));
    const b = bed(parsed({ version: 1, settings: [...settings, { id: 'look', type: 'text', title: 'Look', default: 'round' }] }), chosen);
    b.house.zones[ATTIC] = { id: ATTIC, name: 'Attic', parentId: 'home', order: 3 };
    return b.start()['settings'];
  };
  const typed = { title: 'asset:lake', about: STORE, store: 'kitchen', look: 'image/*', before: 'tv', most: 4, on: true, none: null };
  expect(first(typed)).toEqual(typed);
  const later = { title: pickedValue('asset', 'asset:lake'), about: `${ATTIC}/*`, store: STORE, look: pickedValue('class', 'lights') };
  expect(first(later)).toEqual({ look: 'round' });
  expect(first({ ...later, look: ATTIC, other: ATTIC, photo: 'asset:lake' })).toEqual({ look: 'round' });
});

/** The same widget in the first version of its file, that has no permissions. */
test('nothing that goes to a widget of version 1 names a file or a room, also when its device now stands where that was chosen', () => {
  const settings = ['photo', 'room', 'kind', 'one'].map((id) => ({ id, type: 'device', title: id }));
  const b = bed(parsed({ version: 1, settings }), { photo: pickedValue('asset', 'asset:lake'), room: `${ATTIC}/*`, kind: pickedValue('class', 'lights'), one: 'spot' });
  b.house.zones[ATTIC] = { id: ATTIC, name: 'Attic', parentId: 'home', order: 3 };
  const { settings: seen, groups } = b.start() as { settings: unknown; groups: unknown };
  expect([seen, groups]).toEqual([{ one: 'spot' }, { photo: [], room: [], kind: [], one: ['spot'] }]);
});

const FIRST = parsed({ version: 1, sizes: ['single'], settings: [{ id: 'one', type: 'device', title: 'One' }] });
/** The first page of a frame, that is there when a test says so. */
const page = () => {
  let arrive = (): void => {};
  const there = new Promise<void>((done) => { arrive = done; });
  return { arrive: () => arrive(), framed: () => there };
};

test.each([['1', FIRST], ['2', file(['devices'])]])('the code of a widget waits until its frame has its page: before that nobody could tell that it left (version %s)', async (_version, widget) => {
  const { arrive, framed } = page();
  const b = bed(widget, { one: 'spot' }, { framed });
  b.from({ type: 'hello' });
  await b.settle();
  expect([b.posted, b.states]).toEqual([[], ['loading']]);
  arrive();
  await b.settle();
  expect(b.posted.map(({ message }) => message['type'])).toEqual(['load']);
  expect(b.sent('load')[0]).toMatchObject({ devices: { spot: { id: 'spot' } } });
});

test('a frame that never has its page is stopped in time, and gets no code when it comes after all', async () => {
  const { arrive, framed } = page();
  const b = bed(FIRST, { one: 'spot' }, { framed });
  b.from({ type: 'hello' });
  await b.settle();
  b.run(HOST_LIMITS.readyMs);
  expect(b.states).toEqual(['loading', 'stuck']);
  arrive();
  await b.settle();
  expect(b.posted).toEqual([]);
});

describe.each([['1', FIRST], ['2', file(EVERY)]])('a page that stood still, as in a laptop that slept or a tab the browser froze (version %s)', (_version, widget) => {
  /** A widget that answers every ping, while the test lets it. */
  const answering = () => {
    let answers = true;
    const b = bed(widget, { one: 'spot' }, { paused: () => false });
    const { post } = b.deps;
    b.deps.post = (message, transfer) => { post(message, transfer); if (answers && message['type'] === 'ping') b.from({ type: 'pong', n: message['n'] }); };
    return { ...b, silence: () => { answers = false; } };
  };

  test.each([['just longer than a widget may be silent', HOST_LIMITS.silentMs + 1], ['half a minute', 30_000], ['ten minutes', 600_000]])('a widget that was well is asked again and stays, after %s', (_name, ms) => {
    const b = answering();
    b.start();
    b.run(2 * HOST_LIMITS.pingMs);
    const before = b.sent('ping').length;
    b.asleep(ms);
    b.run(0);
    expect([b.states, b.sent('ping').length]).toEqual([['loading', 'ready'], before + 1]);
    b.run(6 * HOST_LIMITS.pingMs);
    expect(b.states).toEqual(['loading', 'ready']);
  });

  test('one that says nothing after it is stopped in time all the same', () => {
    const b = answering();
    b.start();
    b.silence();
    b.asleep(600_000);
    b.run(0);
    b.run(HOST_LIMITS.silentMs + HOST_LIMITS.pingMs);
    expect(b.states).toEqual(['loading', 'ready', 'stuck']);
  });

  test('one that was just starting gets its time again, and no more than that', () => {
    const [well, never, mute] = [answering(), answering(), answering()];
    for (const b of [well, never]) b.from({ type: 'hello' });
    for (const b of [well, never, mute]) {
      b.asleep(600_000);
      b.run(HOST_LIMITS.readyMs - 1);
      expect(b.states).not.toContain('stuck');
    }
    well.from({ type: 'ready' });
    for (const b of [well, never, mute]) b.run(1);
    expect([well, never, mute].map((b) => b.states.at(-1))).toEqual(['ready', 'stuck', 'stuck']);
  });
});

test.each([['1', FIRST], ['2', file(EVERY)]])('a widget that left its page is stopped for good, and nothing goes to the page that came or comes from it (version %s)', async (_version, widget) => {
  const b = bed(widget, { one: 'spot', flow: 'f1' }, { paused: () => false });
  b.start();
  // a question it asked before, that is answered after it left
  const answer = b.ask('setCapabilityValue', 'spot', 'onoff', true);
  b.host.left();
  expect(await answer).toBeUndefined();
  const before = b.posted.length;
  expect([b.states.at(-1), b.host.state()]).toEqual(['left', 'left']);
  b.put(lamp('spot', 'kitchen', true));
  b.host.structure();
  b.host.place();
  b.host.visible();
  b.host.theme();
  b.weather.say({ value: WEATHER });
  b.from({ type: 'want', what: 'weather' });
  b.from({ type: 'height', px: 300 });
  b.from({ type: 'leave' });
  b.from({ type: 'ready' });
  expect(await b.ask('setCapabilityValue', 'spot', 'onoff', false)).toBeUndefined();
  expect(await b.ask('startFlow', 'f1')).toBeUndefined();
  b.run(3 * HOST_LIMITS.silentMs);
  expect(b.posted).toHaveLength(before);
  expect(b.states).toEqual(['loading', 'ready', 'left']);
  expect(b.deps.setCapability).toHaveBeenCalledTimes(1);
  for (const one of [b.deps.startFlow, b.deps.onHeight, b.deps.onLeave]) expect(one).not.toHaveBeenCalled();
  expect(b.weather.listening()).toBe(0);
});

test('one that leaves while the dashboard still gets its things together hears nothing at all', async () => {
  let give = (_font: ArrayBuffer | null): void => {};
  const b = bed(FIRST, { one: 'spot' }, { font: () => new Promise((done) => { give = done; }) });
  b.from({ type: 'hello' });
  b.host.left();
  give(null);
  await b.settle();
  b.run(HOST_LIMITS.readyMs);
  expect([b.posted, b.states]).toEqual([[], ['loading', 'left']]);
});

test('a widget that was stopped already, or was taken away, does not leave any more', () => {
  const stuck = bed(FIRST);
  stuck.run(HOST_LIMITS.readyMs);
  stuck.host.left();
  expect(stuck.states).toEqual(['stuck']);
  const gone = bed(FIRST);
  gone.host.stop();
  gone.host.left();
  expect(gone.states).toEqual([]);
});
