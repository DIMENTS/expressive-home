import type { HistorySource } from '../../src/homey/client';
import { expect, test, vi } from 'vitest';
import example from '../../src/mock/fixtures/voorbeeld.raw.json';
import { createMockClient } from '../../src/mock/mock-client';
import type { ClientEvent } from '../../src/homey/client';
import type { RawHomey } from '../../src/homey/types';

const raw = example as unknown as RawHomey;

test('connect returns the mapped fixture and reports a local route', async () => {
  const client = createMockClient(raw);
  const events: ClientEvent[] = [];
  client.subscribe((e) => events.push(e));
  const snap = await client.connect();
  expect(Object.keys(snap.devices)).toHaveLength(7);
  expect(events).toContainEqual({ type: 'route', route: 'local' });
});

test('setting a capability echoes a live event', async () => {
  const client = createMockClient(raw);
  const snap = await client.connect();
  const lamp = Object.values(snap.devices).find((d) => d.deviceClass === 'light')!;
  const events: ClientEvent[] = [];
  const stop = client.subscribe((e) => events.push(e));
  await client.setCapability(lamp.id, 'onoff', false);
  expect(events).toContainEqual({ type: 'capability', deviceId: lamp.id, capabilityId: 'onoff', value: false, at: expect.any(String) });
  stop();
  await client.setCapability(lamp.id, 'onoff', true);
  expect(events).toHaveLength(1);
});

test('refuses read-only, unknown and failing controls', async () => {
  const client = createMockClient(raw, { failControl: (_d, c) => c === 'dim' });
  const snap = await client.connect();
  const lamp = Object.values(snap.devices).find((d) => d.deviceClass === 'light')!;
  const plug = Object.values(snap.devices).find((d) => d.deviceClass === 'socket')!;
  await expect(client.setCapability(plug.id, 'measure_power', 1)).rejects.toThrow();
  await expect(client.setCapability('nope', 'onoff', true)).rejects.toThrow();
  await expect(client.setCapability(lamp.id, 'dim', 0.1)).rejects.toThrow();
});

test('does not mutate the fixture and keeps clients independent', async () => {
  const before = JSON.stringify(raw);
  const a = createMockClient(raw);
  const b = createMockClient(raw);
  const lamp = Object.values((await a.connect()).devices).find((d) => d.deviceClass === 'light')!;
  await a.setCapability(lamp.id, 'onoff', !lamp.capabilities['onoff']!.value);
  expect(JSON.stringify(raw)).toBe(before);
  const other = (await b.connect()).devices[lamp.id]!;
  expect(other.capabilities['onoff']!.value).toBe(lamp.capabilities['onoff']!.value);
});

test('startFlow resolves for known flows and rejects otherwise', async () => {
  const client = createMockClient(raw);
  const snap = await client.connect();
  await expect(client.startFlow(snap.flows[0]!)).resolves.toBeUndefined();
  await expect(client.startFlow({ id: 'nope', kind: 'flow' })).rejects.toThrow();
});

test('disconnect removes all listeners', async () => {
  const client = createMockClient(raw);
  const events: ClientEvent[] = [];
  client.subscribe((e) => events.push(e));
  client.disconnect();
  client.emitCapability('x', 'y', 1);
  expect(events).toHaveLength(0);
});

test('simulate jitters measure_power by at most 5 percent every 2000 ms', async () => {
  const client = createMockClient(raw);
  const snap = await client.connect();
  let tick = () => {};
  const setIntervalFn = vi.fn((fn: () => void, _ms: number) => { tick = fn; return 1; });
  client.simulate({ setInterval: setIntervalFn, clearInterval: () => {} });
  expect(setIntervalFn).toHaveBeenCalledWith(expect.any(Function), 2000);
  const events: ClientEvent[] = [];
  client.subscribe((e) => events.push(e));
  tick();
  const power = events.filter((e) => e.type === 'capability');
  expect(power.length).toBeGreaterThan(0);
  for (const e of power) {
    if (e.type !== 'capability') continue;
    const cap = snap.devices[e.deviceId]!.capabilities[e.capabilityId]!;
    expect(cap.baseId).toBe('measure_power');
    const old = cap.value as number;
    expect(Math.abs((e.value as number) - old)).toBeLessThanOrEqual(Math.abs(old) * 0.05 + 1e-9);
  }
});

const ref = (source: HistorySource) => ({ deviceId: source.deviceId, capabilityId: source.capabilityId, type: source.type });
const source = (deviceId: string, capabilityId: string, type: HistorySource['type'] = 'number'): HistorySource => ({ log: `homey:device:${deviceId}:${capabilityId}`, kind: 'device', type, deviceId, capabilityId });

test('the example hub keeps history of power, the battery, the climate and of on and off', async () => {
  const client = createMockClient(raw);
  const snap = await client.connect();
  const refs = (await client.listHistory()).map(ref);
  const named = (name: string) => Object.values(snap.devices).find((d) => d.name === name)!.id;
  expect(refs).toContainEqual({ deviceId: named('Zonnepaneel'), capabilityId: 'measure_power', type: 'number' });
  expect(refs).toContainEqual({ deviceId: named('Thuisaccu'), capabilityId: 'battery_soc', type: 'number' });
  expect(refs.some((r) => r.capabilityId === 'measure_temperature')).toBe(true);
  expect(refs.some((r) => r.capabilityId === 'onoff' && r.type === 'boolean')).toBe(true);
  // A sensor's own battery is no home battery.
  expect(refs).not.toContainEqual(expect.objectContaining({ deviceId: named('Sensor 1'), capabilityId: 'measure_battery' }));
});
test('each period has its own step and length; before the hub measured the points are empty', async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(2026, 10, 22, 14, 32));
    const client = createMockClient(raw);
    const snap = await client.connect();
    const solar = Object.values(snap.devices).find((d) => d.name === 'Zonnepaneel')!;
    const today = (await client.readSeries(source(solar.id, 'measure_power'), 'today'))!;
    const midnight = new Date(2026, 10, 22).getTime();
    expect(today.points.length).toBeGreaterThan(100);
    expect(today.points.every((p) => p.at >= midnight && p.at <= Date.now())).toBe(true);
    expect(today.step).toBe(300_000);
    // The sun shines in the middle of the day only.
    expect(today.points.find((p) => new Date(p.at).getHours() === 3)!.value).toBe(0);
    expect(Math.max(...today.points.map((p) => p.value ?? 0))).toBeGreaterThan(300);
    const battery = Object.values(snap.devices).find((d) => d.name === 'Thuisaccu')!;
    const day = (await client.readSeries(source(battery.id, 'battery_soc'), 'last24Hours'))!;
    // a day of about 30 points up and down, ending at the charge of now
    expect(day.points.every((p) => p.value! >= 0 && p.value! <= 100)).toBe(true);
    const live = battery.capabilities['battery_soc']!.value as number;
    expect(Math.abs(day.points.at(-1)!.value! - live)).toBeLessThan(1);
    expect((await client.readSeries(source(battery.id, 'battery_soc'), 'last7Days'))!.points).toHaveLength(168);
    // the last hour as Insights gives it: a point every five seconds
    const hour = (await client.readSeries(source(battery.id, 'battery_soc'), 'lastHour'))!;
    expect([hour.step, hour.updatesIn, hour.end - hour.start]).toEqual([5_000, 5_000, 3_600_000]);
    // both ends of the hour, when now is on a step
    expect(hour.points.length).toBe(721);
    expect((await client.readSeries(source(battery.id, 'battery_soc'), 'last31Days'))!.step).toBe(21_600_000);
    const year = (await client.readSeries(source(battery.id, 'battery_soc'), 'year'))!;
    expect(year.points.filter((p) => p.value === null).length).toBeGreaterThan(900);
  } finally {
    vi.useRealTimers();
  }
});
test('on and off: the last fifty changes, ending in the state of now', async () => {
  const client = createMockClient(raw);
  const snap = await client.connect();
  const lamp = Object.values(snap.devices).find((d) => d.capabilities['onoff'])!;
  const switches = (await client.readSwitches(source(lamp.id, 'onoff', 'boolean')))!;
  expect(switches.changes).toHaveLength(50);
  expect(switches.changes.at(-1)!.on).toBe(lamp.capabilities['onoff']!.value === true);
  expect(switches.changes.every((c, i) => i === 0 || (c.at > switches.changes[i - 1]!.at && c.on !== switches.changes[i - 1]!.on))).toBe(true);
});
test('a test can give its own history', async () => {
  const client = createMockClient(raw, { history: (_source, period, now) => ({ start: now, end: now, step: 1, updatesIn: null, points: [{ at: now - 1000, value: period === 'today' ? 1 : 2 }] }) });
  await client.connect();
  expect((await client.readSeries(source('device-5', 'measure_power'), 'today'))!.points).toEqual([{ at: expect.any(Number), value: 1 }]);
});
test('a log the hub does not keep is none', async () => {
  const client = createMockClient(raw);
  await client.connect();
  expect(await client.readSeries(source('nope', 'measure_power'), 'today')).toBeNull();
  expect(await client.readSwitches(source('nope', 'onoff', 'boolean'))).toBeNull();
});

test('disconnect stops the simulation', async () => {
  const client = createMockClient(raw);
  await client.connect();
  let tick: (() => void) | null = null;
  const clearIntervalFn = vi.fn((_handle: unknown) => { tick = null; });
  client.simulate({ setInterval: (fn) => { tick = fn; return 'handle'; }, clearInterval: clearIntervalFn });
  client.disconnect();
  expect(clearIntervalFn).toHaveBeenCalledWith('handle');
  expect(tick).toBeNull();
});

test('the simulation can send a set number of reports per second, spread over the devices', async () => {
  const client = createMockClient(raw);
  await client.connect();
  let tick = () => {};
  let interval = 0;
  client.simulate({ setInterval: (fn, ms) => { tick = fn; interval = ms; return 1; }, clearInterval: () => {} }, { eventsPerSecond: 17 });
  const events: ClientEvent[] = [];
  client.subscribe((e) => events.push(e));
  const ticks = Math.round(1000 / interval);
  for (let i = 0; i < ticks; i += 1) tick();
  const reports = events.filter((e) => e.type === 'capability');
  expect(reports.length).toBeGreaterThanOrEqual(16);
  expect(reports.length).toBeLessThanOrEqual(18);
  expect(new Set(reports.map((e) => e.type === 'capability' && e.deviceId)).size).toBeGreaterThan(2);
});

test('the example hub has weather and Homey Energy in the shapes a real hub gives, with its own devices', async () => {
  const { readWeather, hoursAfter, daysAfter } = await import('../../src/widgets/weather');
  const { readEnergyReport } = await import('../../src/widgets/energy');
  const { houseRaw } = await import('../../src/mock/house');
  const client = createMockClient(houseRaw('nl'));
  const snapshot = await client.connect();
  const weather = readWeather(await client.readWeather!())!;
  const now = Date.now();
  expect(weather.known).toBe(true);
  expect(hoursAfter(weather, now, 4)).toHaveLength(4);
  expect(daysAfter(weather, now, 5)).toHaveLength(5);
  const day = readEnergyReport(await client.readEnergy!('day', 'UTC'))!;
  expect(day.slots).toHaveLength(24);
  expect(day.totals.consumed).toBeGreaterThan(0);
  expect(day.devices.length).toBeGreaterThan(3);
  expect(day.devices.every((device) => Object.hasOwn(snapshot.devices, device.id))).toBe(true);
  const month = readEnergyReport(await client.readEnergy!('month', 'UTC'))!;
  expect(month.slots.length).toBeGreaterThanOrEqual(28);
  expect(readEnergyReport(await client.readEnergy!('week', 'UTC'))!.slots).toHaveLength(7);
});

test('the example house has moods (one sets the lock and the alarm), variables, people and notifications, with made-up names in the language of the page', async () => {
  const { houseRaw } = await import('../../src/mock/house');
  const { exampleWidgets } = await import('../../src/mock/widgets');
  const { moodsFrom } = await import('../../src/widgets/moods');
  const { variablesFrom } = await import('../../src/widgets/logic');
  const { usersFrom } = await import('../../src/widgets/people');
  const { notificationsFrom, ownersFrom } = await import('../../src/widgets/timeline');
  const now = Date.parse('2026-12-07T15:00:00Z');
  const client = createMockClient(houseRaw('nl'), { widgets: () => exampleWidgets('house', 'nl', now) });
  const snapshot = await client.connect();
  const moods = moodsFrom(await client.readMoods!());
  expect(moods.length).toBeGreaterThanOrEqual(5);
  expect(moods.every((mood) => mood.devices !== null && Object.keys(mood.devices).every((id) => Object.hasOwn(snapshot.devices, id)))).toBe(true);
  expect(moods.every((mood) => mood.zone !== null && Object.hasOwn(snapshot.zones, mood.zone))).toBe(true);
  const night = moods.find((mood) => mood.devices?.['hall-lock'])!;
  expect(night.devices?.['hall-lock']).toEqual(['locked']);
  expect(night.devices?.['hall-alarm']).toEqual(['homealarm_state']);
  expect(moods.filter((mood) => mood.zone === 'living').length).toBeGreaterThanOrEqual(3);
  const variables = variablesFrom(await client.readVariables!());
  expect(new Set(variables.map((variable) => variable.type))).toEqual(new Set(['boolean', 'number', 'string']));
  expect(variables.some((variable) => typeof variable.value === 'number' && !Number.isInteger(variable.value))).toBe(true);
  const people = usersFrom(await client.readPeople!());
  expect(people.some((person) => !person.enabled)).toBe(true);
  expect(people.some((person) => person.present === true && person.asleep === true)).toBe(true);
  expect(people.some((person) => person.present === false)).toBe(true);
  expect(people.some((person) => person.enabled && person.present === null)).toBe(true);
  const notices = notificationsFrom(await client.readTimeline!());
  expect(notices.length).toBeGreaterThanOrEqual(5);
  expect(Math.max(...notices.map((notice) => notice.at))).toBeGreaterThan(now - 10 * 60_000);
  expect(notices.some((notice) => notice.at < now - 24 * 3_600_000)).toBe(true);
  const owners = ownersFrom(await client.readTimelineOwners!());
  expect(owners.map((owner) => owner.id)).toContain('homey:manager:flow');
  expect(notices.every((notice) => owners.some((owner) => owner.id === notice.owner))).toBe(true);
  const english = createMockClient(houseRaw('en'), { widgets: () => exampleWidgets('house', 'en', now) });
  const englishMoods = moodsFrom(await english.readMoods!());
  expect(englishMoods.map((mood) => mood.id)).toEqual(moods.map((mood) => mood.id));
  expect(englishMoods.map((mood) => mood.name)).not.toEqual(moods.map((mood) => mood.name));
});

test('setting a mood sets its devices as commands would; a variable keeps what it is set to, of its own kind only', async () => {
  const { houseRaw } = await import('../../src/mock/house');
  const { exampleWidgets } = await import('../../src/mock/widgets');
  const { variablesFrom } = await import('../../src/widgets/logic');
  const client = createMockClient(houseRaw('nl'), { widgets: (now) => exampleWidgets('house', 'nl', now) });
  await client.connect();
  const events: ClientEvent[] = [];
  client.subscribe((event) => events.push(event));
  const moods = await client.readMoods!() as Record<string, { id: string; devices: Record<string, unknown> }>;
  const night = Object.values(moods).find((mood) => mood.devices['hall-lock'])!;
  expect(await client.readMood!(night.id)).toEqual(night);
  await client.setMood!(night.id);
  expect(events).toContainEqual(expect.objectContaining({ type: 'capability', deviceId: 'hall-alarm', capabilityId: 'homealarm_state', value: 'armed' }));
  await expect(client.readMood!('gone')).rejects.toMatchObject({ statusCode: 404 });
  await expect(client.setMood!('gone')).rejects.toMatchObject({ statusCode: 404 });
  const flag = variablesFrom(await client.readVariables!()).find((variable) => variable.type === 'boolean')!;
  await client.setVariable!(flag.id, !flag.value);
  expect(variablesFrom(await client.readVariables!()).find((variable) => variable.id === flag.id)!.value).toBe(!flag.value);
  await expect(client.setVariable!(flag.id, 3)).rejects.toMatchObject({ statusCode: 400 });
  await expect(client.setVariable!('gone', true)).rejects.toMatchObject({ statusCode: 404 });
  const text = variablesFrom(await client.readVariables!()).find((variable) => variable.type === 'string')!;
  await expect(client.setVariable!(text.id, 1)).rejects.toMatchObject({ statusCode: 400 });
});

test('the example camper has the shapes of the camper: seven variables (three numbers, four yes/no), two people and no moods', async () => {
  const { demoRaw } = await import('../../src/ui/app/demo');
  const { exampleWidgets } = await import('../../src/mock/widgets');
  const { variablesFrom } = await import('../../src/widgets/logic');
  const { usersFrom } = await import('../../src/widgets/people');
  const { notificationsFrom } = await import('../../src/widgets/timeline');
  const client = createMockClient(demoRaw(), { widgets: (now) => exampleWidgets('camper', 'nl', now) });
  await client.connect();
  expect(await client.readMoods!()).toEqual({});
  const variables = variablesFrom(await client.readVariables!());
  expect(variables.map((variable) => variable.type).sort()).toEqual(['boolean', 'boolean', 'boolean', 'boolean', 'number', 'number', 'number']);
  expect(usersFrom(await client.readPeople!()).filter((person) => person.enabled)).toHaveLength(2);
  expect(notificationsFrom(await client.readTimeline!()).length).toBeGreaterThan(0);
});

test('a hub without example widgets cannot read them', async () => {
  const client = createMockClient(raw);
  expect([client.readMoods, client.readVariables, client.readPeople, client.readTimeline, client.setMood, client.setVariable]).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
});
