// @vitest-environment happy-dom
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { WIDGET_GALLERY_CODE_LIMIT } from '../../src/app/links';
import type { Capability, Device } from '../../src/homey/types';
import { en } from '../../src/i18n/en';
import { memoryDisk } from '../../src/storage/page-disk';
import { HOST_LIMITS, type NoReason, type WidgetHouse } from '../../src/widgets/host';
import type { ReadSource, ReadState } from '../../src/widgets/live-reads';
import { permissionsOf, WIDGET_PERMISSIONS } from '../../src/widgets/permissions';
import { POOL_LIMITS } from '../../src/widgets/frame-pool';
import { redFlags } from '../../src/widgets/flags';
import type { TileNews, TileNewsValue } from '../../src/widgets/tile-news';
import { createStoreClient } from '../../src/widgets/store-client';
import { STORE_MAX, type StoreAsk, type StoreOp, type WidgetStore } from '../../src/widgets/stores';
import type { Weather } from '../../src/widgets/weather';
import { MAX_DEVICES, MAX_SETTINGS, parseWidgetFile, settingTypes, toWidgetCode, WIDGET_KINDS, type WidgetFile } from '../../src/widgets/widget-file';
import { TEMPLATE_KINDS } from '../../src/templates/types';
import { cap, device } from '../helpers/build';
import { fakeStore } from '../helpers/fake-stores';
import { newsOf } from '../helpers/tile-widgets';
import { hubStores } from '../helpers/hub-stores';
import { STORE } from '../helpers/lists';
import { openFrame, runWidget, settled, widgetAt } from '../helpers/widget-in-frame';
import { asksWhatItUses } from '../helpers/widget-uses';

// What makers are told in docs/widgets.md, and the widgets that go with it.

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const MANUAL = readFileSync('docs/widgets.md', 'utf8').replaceAll('\r\n', '\n');
const EXAMPLES = ['gauge', 'big-switch', 'empty', 'one-device', 'room-card', 'list', 'full-panel', 'thermostat-ring'] as const;
const example = (name: typeof EXAMPLES[number]): WidgetFile => widgetAt(`docs/widgets/${name}.widget.json`);

// ----- the files -----

test('every example has a name of its own here', () => {
  expect(readdirSync('docs/widgets').filter((name) => name.endsWith('.widget.json')).sort()).toEqual(EXAMPLES.map((name) => `${name}.widget.json`).sort());
});

test.each(EXAMPLES)('the example widget %s is a good widget file, and the manual names it', (name) => {
  expect(example(name).id).toBe(name);
  expect(MANUAL).toContain(`widgets/${name}.widget.json`);
});

test.each(['empty', 'room-card', 'list', 'full-panel', 'thermostat-ring'] as const)('the example widget %s asks for what it uses and for nothing else, and controls nothing', (name) => {
  const widget = example(name);
  expect(widget.version).toBe(2);
  asksWhatItUses(widget);
  expect(permissionsOf(widget)).not.toContain('control');
  expect(permissionsOf(widget)).not.toContain('flows');
});

test.each(['one-device', 'room-card', 'list'] as const)('the example widget %s has large enough buttons, less movement for who asks for that, and every text in both languages', (name) => {
  const { css, js, texts, name: called, description, settings } = example(name);
  expect(css).toMatch(/button[^{}]*\{[^}]*min-(?:height|block-size): 48px/);
  expect(css).toContain('@media (prefers-reduced-motion: reduce)');
  expect(Object.keys(texts['nl']!).sort()).toEqual(Object.keys(texts['en']!).sort());
  for (const [, key] of js.matchAll(/Homey\.__\('([^']+)'\)/g)) expect(texts['en']).toHaveProperty(key!);
  for (const text of [called, description, ...settings.map(({ title }) => title)]) expect(Object.keys(text).sort()).toEqual(['en', 'nl']);
});

// ----- the manual -----

/** Every name a widget finds in its frame, and every event it can hear there. */
function inTheFrame(): string[] {
  const frame = openFrame(() => {});
  expect(frame.start()).toBe(true);
  frame.say({ type: 'load', widget: { html: '', css: '', js: 'window.givenHomey = Homey;' } });
  const { givenHomey } = window as unknown as { givenHomey: Record<string, unknown> };
  const names = Object.entries(givenHomey).flatMap(([name, value]) => (typeof value === 'function' ? [name] : Object.keys(value as object).map((inner) => `${name}.${inner}`)));
  const events = [...readFileSync('src/widgets/frame/runtime.ts', 'utf8').matchAll(/\bemit\('([\w.]+)'/g)].map(([, name]) => `on('${name}')`);
  return [...new Set([...names.filter((name) => name !== 'on'), ...events])].sort();
}

test('the tables of the manual name what a frame gives, and nothing else', () => {
  const rows = MANUAL.split('\n').filter((line) => line.startsWith('| `Homey.')).map((line) => line.split(' | ')[0]!);
  const named = rows.flatMap((cell) => [...cell.matchAll(/`Homey\.(?:on\('([\w.]+)'|([\w.]+)\()/g)].map(([, event, name]) => (event ? `on('${event}')` : name!)));
  expect([...new Set(named)].sort()).toEqual(inTheFrame());
  expect(new Set(named).size).toBe(named.length);
});

test('the widgets in the manual are taken in as they stand there, and one of version 2 asks for what it uses', () => {
  const widgets = [...MANUAL.matchAll(/```json\n([\s\S]*?)```/g)].map(([, text]) => JSON.parse(text!) as Record<string, unknown>).filter((one) => 'format' in one).map((raw) => parseWidgetFile(raw));
  expect(widgets.map((one) => (one.ok ? one.widget.version : one.field ?? one.reason)).sort()).toEqual([1, 2, 2]);
  for (const one of widgets) if (one.ok && one.widget.version === 2) asksWhatItUses(one.widget);
});

test('the complete example of the manual works as it says, and its script stands below it once more as it is', async () => {
  const text = [...MANUAL.matchAll(/```json\n([\s\S]*?)```/g)].map(([, one]) => one!).find((one) => one.includes('"version": 2'));
  const parsed = parseWidgetFile(JSON.parse(text!));
  if (!parsed.ok) throw new Error(parsed.reason);
  expect(MANUAL).toContain(`\`\`\`js\n${parsed.widget.js}\n\`\`\``);
  const { states, become } = await runWidget(parsed.widget, { settings: { room: 'r1' }, zones: ZONES, devices: ROOM });
  expect(states).toEqual(['loading', 'ready']);
  expect(document.body.textContent).toBe('1lights on');
  await become([...ROOM, lamp('d-two', true)]);
  expect(document.body.textContent).toBe('2lights on');
  await become([]);
  expect(document.body.textContent).toBe('0lights on');
});

test('the example in the manual that draws a tile works as it says, beside a slider too, and its script stands below it once more', async () => {
  const text = [...MANUAL.matchAll(/```json\n([\s\S]*?)```/g)].map(([, one]) => one!).find((one) => one.includes('"draws"'));
  const parsed = parseWidgetFile(JSON.parse(text!));
  if (!parsed.ok) throw new Error(parsed.field ?? parsed.reason);
  expect(MANUAL).toContain(`\`\`\`js\n${parsed.widget.js}\n\`\`\``);
  expect(redFlags(parsed.widget)).toEqual([]);
  const lit = (over: Partial<TileNews>): TileNews => newsOf({ kind: 'light', name: 'Lamp', state: 'on', text: 'On · 60%', level: 60, ...over });
  const { states, tile } = await runWidget(parsed.widget, { tile: lit({}) });
  expect(states).toEqual(['loading', 'ready']);
  const light = document.querySelector<HTMLElement>('.light')!;
  const words = document.querySelector<HTMLElement>('.words')!;
  expect([textOf('.name'), textOf('.state'), light.style.opacity, words.style.width, words.style.height]).toEqual(['Lamp', 'On · 60%', '0.6', '180px', '90px']);
  await tile(lit({ state: 'off', text: 'Off', size: { cols: 2, rows: 1, width: 340, height: 112, wide: true }, taken: [{ x: 10, y: 60, width: 320, height: 42 }] }));
  expect([textOf('.state'), light.style.opacity, words.style.width, words.style.height]).toEqual(['Off', '0', '340px', '60px']);
  await tile(lit({ size: { cols: 2, rows: 1, width: 340, height: 56, wide: true }, taken: [{ x: 150, y: 10, width: 180, height: 36 }] }));
  expect([words.style.width, words.style.height]).toEqual(['150px', '56px']);
});

test('the manual has every kind of tile and every field of one, and the limits of what draws them', () => {
  const draws = MANUAL.slice(MANUAL.indexOf('## A widget that draws a tile\n'), MANUAL.indexOf('## Sending it in'));
  for (const word of [...TEMPLATE_KINDS, ...Object.keys(newsOf())]) expect(draws).toContain(`\`${word}\``);
  for (const limit of [`At most ${POOL_LIMITS.laptop} tiles`, `and ${POOL_LIMITS.small} on a wall tablet or a phone`, `${POOL_LIMITS.awayMs / 1000} seconds`]) expect(draws).toContain(limit);
  expect(POOL_LIMITS).toMatchObject({ starting: 2, failures: 2 });
});

test('of the internet and of what is secret the manual says what the dashboard says, word for word', () => {
  for (const key of ['workbench.secret', 'ownWidgets.wants.neverDraws'] as const) expect(MANUAL).toContain(en[key]);
});

/** Every reason there is: one more in the code does not build until it is here, and then it has to be in the manual. */
const REASONS = { 'not-allowed': 1, none: 1, unavailable: 1, 'too-often': 1, 'too-big': 1, bad: 1, conflict: 1, full: 1, gone: 1 } satisfies Record<NoReason, 1>;

test('the manual has every permission, every kind of setting, every kind of device and every reason', () => {
  for (const word of [...WIDGET_PERMISSIONS, ...settingTypes(2), ...WIDGET_KINDS, ...Object.keys(REASONS)]) expect(MANUAL).toContain(`\`${word}\``);
});

test('the manual gives the limits as they are', () => {
  for (const limit of [
    `at most ${MAX_SETTINGS} settings`, `at most ${MAX_DEVICES} devices`, `${HOST_LIMITS.commands} commands per ${HOST_LIMITS.commandWindowMs / 1000} seconds`, `${HOST_LIMITS.messagesPerSecond} messages per second`,
    `${HOST_LIMITS.history} questions for history per minute`, `${HOST_LIMITS.files} files per minute`, `${HOST_LIMITS.storeWrites.perMinute} times per minute`,
    `${STORE_MAX.bytes / 1024} kB`, `${STORE_MAX.keys} keys`, `${STORE_MAX.value / 1024} kB per value`, `${STORE_MAX.key} characters per key`, `${HOST_LIMITS.storeReadMs / 1000} seconds`,
  ]) expect(MANUAL).toContain(limit);
});

test('the manual promises nobody that a widget cannot reach the internet', () => {
  expect(MANUAL).not.toMatch(/no network at all|no internet|without internet|cannot reach the internet/i);
  expect(MANUAL).toMatch(/dashboard blocks the internet/);
  expect(MANUAL).toMatch(/never (?:put|share|keep) anything secret/i);
});

// ----- the card of a room -----

const ZONES = { house: { id: 'house', name: 'Home', parentId: null }, r1: { id: 'r1', name: 'Kitchen', parentId: 'house' } };
const temperature = (value: number | null): Device => device({
  id: 'd-sensor', name: 'Sensor', zoneId: 'r1', deviceClass: 'sensor',
  caps: [cap('measure_humidity', { value: 52, units: '%', title: 'Humidity' }), cap('measure_temperature', { value, units: '°C', title: 'Temperature' })],
});
const lamp = (id: string, on: boolean): Device => device({ id, name: id, zoneId: 'r1', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', value: on, setable: true })] });
const ROOM = [temperature(21.4), lamp('d-one', true)];

const HOUR = 3_600_000;
function weatherOf(value: Partial<Weather> | null): ReadSource<Weather> {
  const state = { value: value && { at: Date.now(), icon: 'cloud', known: true, temperature: 8.2, unit: '°C', hours: [], days: [], ...value }, at: Date.now(), error: null } as ReadState<Weather>;
  return { get: () => state, listen: (listener) => { listener(state); return () => {}; } } as ReadSource<Weather>;
}
/** A day with a gap in it. */
const series = (values: readonly (number | null)[]): WidgetHouse['history'] => async () =>
  ({ ok: true, value: { unit: '°C', start: 0, end: (values.length - 1) * HOUR, step: HOUR, points: values.map((value, n) => ({ at: n * HOUR, value })) } });

const textOf = (selector: string): string => document.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const buttons = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('button')];
const LARGE = { cols: 2, rows: 3, width: 350, height: 356 };

test('the card of a room says its name, the temperature, the lamps that are on and the weather, and follows them', async () => {
  const { states, become, setCapability } = await runWidget(example('room-card'), { settings: { room: 'r1' }, zones: ZONES, devices: ROOM, house: { weather: weatherOf({}) } });
  expect(states).toEqual(['loading', 'ready']);
  expect(textOf('.name')).toBe('Kitchen');
  expect(textOf('.value')).toBe('21.4 °C');
  expect(textOf('.about')).toBe('1 light on · Outside 8 °C, cloudy');
  await become([temperature(19), lamp('d-one', true), lamp('d-two', true)]);
  expect(textOf('.value')).toBe('19 °C');
  expect(textOf('.about')).toBe('2 lights on · Outside 8 °C, cloudy');
  expect(setCapability).not.toHaveBeenCalled();
});

test('the card speaks the language of the dashboard', async () => {
  await runWidget(example('room-card'), { settings: { room: 'r1' }, zones: ZONES, devices: ROOM, house: { weather: weatherOf({}) }, language: 'nl' });
  expect(textOf('.value')).toBe('21,4 °C');
  expect(textOf('.about')).toBe('1 lamp aan · Buiten 8 °C, bewolkt');
});

test('weather of long ago, or none, is left out', async () => {
  await runWidget(example('room-card'), { settings: { room: 'r1' }, zones: ZONES, devices: [temperature(21)], house: { weather: weatherOf({ at: Date.now() - 7 * HOUR }) } });
  expect(textOf('.about')).toBe('');
});

test('the card never says minus zero', async () => {
  const { become } = await runWidget(example('room-card'), { settings: { room: 'r1' }, zones: ZONES, devices: [temperature(-0.04)], house: { weather: weatherOf({ temperature: -0.3 }) } });
  expect(textOf('.value')).toBe('0 °C');
  expect(textOf('.about')).toBe('Outside 0 °C, cloudy');
  await become([temperature(-0.06)]);
  expect(textOf('.value')).toBe('-0.1 °C');
});

test('a card without a room says what to do', async () => {
  const { states } = await runWidget(example('room-card'), { zones: ZONES, devices: ROOM });
  expect(states).toEqual(['loading', 'ready']);
  expect(textOf('.name')).toBe('Choose a room');
  expect(textOf('.value')).toBe('');
});

test('an empty room has its name and no value', async () => {
  const { states } = await runWidget(example('room-card'), { settings: { room: 'r1' }, zones: ZONES, place: LARGE });
  expect(states).toEqual(['loading', 'ready']);
  expect(textOf('.name')).toBe('Kitchen');
  expect(buttons()).toHaveLength(0);
});

test('a card with room for it draws the last day, with a gap where nothing was measured, and says it in words', async () => {
  const history = vi.fn(series([19, 21.5, null, 20, 20.5]));
  const { size } = await runWidget(example('room-card'), { settings: { room: 'r1' }, zones: ZONES, devices: ROOM, house: { history }, place: { width: 170, height: 112 } });
  // a small one has no room for it, and does not ask
  expect(history).not.toHaveBeenCalled();
  await size(LARGE);
  expect(history.mock.calls).toEqual([[{ deviceId: 'd-sensor', capabilityId: 'measure_temperature' }, 'last24Hours']]);
  expect(document.querySelector('.line')?.getAttribute('d')?.match(/M/g)).toHaveLength(2);
  expect(textOf('figcaption')).toBe('Last 24 hours: 19 to 21.5 °C');
});

test('a tap on another value of the room shows that one, and its day; one that was asked for just now is not asked for again', async () => {
  const history = vi.fn(series([50, 52]));
  await runWidget(example('room-card'), { settings: { room: 'r1' }, zones: ZONES, devices: ROOM, house: { history }, place: LARGE });
  expect(buttons().map((one) => [one.textContent, one.getAttribute('aria-pressed')])).toEqual([['Temperature', 'true'], ['Humidity', 'false']]);
  buttons()[1]!.focus();
  buttons()[1]!.click();
  await settled();
  expect(textOf('.value')).toBe('52 %');
  expect(buttons().map((one) => one.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
  expect(document.activeElement).toBe(buttons()[1]);
  buttons()[0]!.click();
  buttons()[1]!.click();
  await settled();
  expect(history).toHaveBeenCalledTimes(2);
});

test('a card that nobody sees asks for no history until it is seen again', async () => {
  const history = vi.fn(series([19, 20]));
  const { see, size } = await runWidget(example('room-card'), { settings: { room: 'r1' }, zones: ZONES, devices: ROOM, house: { history } });
  await see(false);
  await size(LARGE);
  expect(history).not.toHaveBeenCalled();
  await see(true);
  expect(history).toHaveBeenCalledTimes(1);
});

test('a value without history says so, and shows no line', async () => {
  await runWidget(example('room-card'), { settings: { room: 'r1' }, zones: ZONES, devices: ROOM, place: LARGE });
  expect(document.querySelector('.line')?.getAttribute('d')).toBe('');
  expect(textOf('figcaption')).toBe('No history of this value');
});

const photo = (): HTMLImageElement => document.querySelector<HTMLImageElement>('.photo')!;

test('the photo that was chosen is shown once it is there', async () => {
  // a picture loads when the test says so
  const loading: (() => void)[] = [];
  vi.stubGlobal('Image', class { onload: (() => void) | null = null; set src(_address: string) { loading.push(() => { this.onload?.(); }); } });
  const asset = vi.fn<WidgetHouse['asset']>(async () => ({ ok: true, value: { bytes: new TextEncoder().encode('photo').buffer, type: 'image/webp', kind: 'image' } }));
  await runWidget(example('room-card'), { settings: { room: 'r1', photo: 'asset:lake' }, zones: ZONES, devices: ROOM, house: { asset }, place: LARGE });
  expect(asset.mock.calls).toEqual([['lake', 'image']]);
  expect(photo().hidden).toBe(true);
  expect(loading).toHaveLength(1);
  loading[0]!();
  await settled();
  expect(photo().hidden).toBe(false);
  expect(photo().src).toMatch(/^blob:/);
});

test('a photo that is not there leaves no hole', async () => {
  const asset = vi.fn<WidgetHouse['asset']>(async () => ({ ok: false, reason: 'none' }));
  await runWidget(example('room-card'), { settings: { room: 'r1', photo: 'asset:lake' }, zones: ZONES, devices: ROOM, house: { asset }, place: LARGE });
  expect(asset.mock.calls).toEqual([['lake', 'image']]);
  expect(photo().hidden).toBe(true);
});

// ----- the empty one, and the one of a device -----

const sizes = (selector: string): string[] => [...document.querySelectorAll(selector)].map((one) => one.textContent!);

test('the empty widget has a title and a line, in the language of the dashboard', async () => {
  const { states } = await runWidget(example('empty'));
  expect(states).toEqual(['loading', 'ready']);
  expect(sizes('h1, p')).toEqual(['My widget', 'This is where it begins']);
  document.body.replaceChildren();
  await runWidget(example('empty'), { language: 'nl' });
  expect(sizes('h1, p')).toEqual(['Mijn widget', 'Hier begint het']);
});

const power = (): HTMLButtonElement => buttons()[0]!;
const press = async (): Promise<void> => { power().click(); await settled(); };

test('one device says how it is, and its button switches it', async () => {
  const { states, become, setCapability } = await runWidget(example('one-device'), { settings: { device: 'd-one' }, devices: [lamp('d-one', true)] });
  expect(states).toEqual(['loading', 'ready']);
  expect([textOf('.name'), textOf('.state')]).toEqual(['d-one', 'On']);
  expect([power().hidden, power().getAttribute('aria-label'), power().getAttribute('aria-pressed')]).toEqual([false, 'd-one', 'true']);
  await press();
  expect(setCapability.mock.calls).toEqual([['d-one', 'onoff', false]]);
  // it shows what the device says, and not what was asked of it
  expect(textOf('.state')).toBe('On');
  await become([lamp('d-one', false)]);
  expect([textOf('.state'), power().getAttribute('aria-pressed')]).toEqual(['Off', 'false']);
});

test('one device shows the value that was chosen, as its language writes it', async () => {
  const caps = [
    cap('onoff', { type: 'boolean', value: true, setable: true }), cap('dim', { value: 0.25, units: '%', min: 0, max: 1 }), cap('measure_temperature', { value: 21.46, units: '°C' }),
    cap('alarm_contact', { type: 'boolean', value: true, title: 'Contact' }), cap('mode', { type: 'enum', value: 'eco' }), cap('measure_battery', { value: null, units: '%' }),
  ];
  const said: Record<string, string> = {};
  for (const { id } of caps) {
    await runWidget(example('one-device'), { settings: { device: 'd', value: id }, devices: [device({ id: 'd', name: 'Lamp', caps })], language: 'nl' });
    said[id] = textOf('.state');
    document.body.replaceChildren();
  }
  expect(said).toEqual({ onoff: 'Aan', dim: '25 %', measure_temperature: '21,5 °C', alarm_contact: 'Contact: ja', mode: 'eco', measure_battery: '' });
});

test('one device has no button where there is nothing to switch, and says so when the device is not there', async () => {
  const { states, become } = await runWidget(example('one-device'), { devices: [] });
  expect(states).toEqual(['loading', 'ready']);
  expect([textOf('.name'), textOf('.state'), power().hidden]).toEqual(['Choose a device', '', true]);
  document.body.replaceChildren();
  await runWidget(example('one-device'), { settings: { device: 'd-sensor', value: 'measure_temperature' }, devices: [temperature(19)] });
  expect([textOf('.name'), textOf('.state'), power().hidden]).toEqual(['Sensor', '19 °C', true]);
  document.body.replaceChildren();
  await runWidget(example('one-device'), { settings: { device: 'd-one' }, devices: [{ ...lamp('d-one', true), available: false }] });
  expect([textOf('.state'), power().hidden]).toEqual(['Not reachable', true]);
  await become([]);
});

test('one device that could not be switched says that, until there is news of it', async () => {
  const { become, setCapability } = await runWidget(example('one-device'), { settings: { device: 'd-one' }, devices: [lamp('d-one', true)], locked: true });
  await press();
  expect(setCapability).not.toHaveBeenCalled();
  expect(textOf('.said')).toBe('That did not work');
  await become([lamp('d-one', false)]);
  expect([textOf('.said'), textOf('.state')]).toEqual(['', 'Off']);
});

// ----- the whole dashboard -----

const HOUSE = { ...ZONES, r2: { id: 'r2', name: 'Garden', parentId: 'house' }, r3: { id: 'r3', name: 'Attic', parentId: 'house' } };
const inRoom = (zoneId: string, one: Device): Device => ({ ...one, zoneId });
const PLACES = [...ROOM, lamp('d-two', false), inRoom('r2', lamp('d-out', true)), inRoom('r2', { ...temperature(-0.04), id: 'd-cold' })];
const roomsNow = (): string[] => [...document.querySelectorAll('.room')].map((room) => [...room.children].map((part) => part.textContent || part.querySelectorAll('.on').length).join(' | '));
/** The panel at a moment, by the clock of the test. */
async function openPanel(around: Parameters<typeof runWidget>[1] = {}, at = new Date(2026, 11, 21, 20, 8, 30)) {
  vi.useFakeTimers({ now: at });
  const soon = async <T>(work: Promise<T>): Promise<T> => { await vi.advanceTimersByTimeAsync(20); return work; };
  const panel = await soon(runWidget(example('full-panel'), { zones: HOUSE, devices: PLACES, settings: { room1: 'r1', room3: 'r2' }, ...around }));
  return { ...panel, become: (next: readonly Device[]) => soon(panel.become(next)), see: (next: boolean) => soon(panel.see(next)), leave: (next: Parameters<typeof panel.leave>[0]) => soon(panel.leave(next)) };
}

test('the panel has the time and the rooms that were chosen, with how warm it is and what is on, and follows them', async () => {
  const { states, become } = await openPanel();
  expect(states).toEqual(['loading', 'ready']);
  expect([textOf('.date'), textOf('.time')]).toEqual(['Monday 21 December', '20:08']);
  expect(roomsNow()).toEqual(['Kitchen | 21.4 °C | 1 | 1 light on', 'Garden | 0 °C | 1 | 1 light on']);
  expect(document.querySelectorAll('.lamps')[0]!.children).toHaveLength(2);
  expect(document.querySelector('.lamps')!.getAttribute('aria-hidden')).toBe('true');
  expect(textOf('.foot')).toBe('2 lights on in these rooms');
  const [first] = document.querySelectorAll('.room');
  await become([temperature(20), lamp('d-one', false), lamp('d-two', false), inRoom('r2', lamp('d-out', false))]);
  expect(roomsNow()).toEqual(['Kitchen | 20 °C | 0 | All lights off', 'Garden | – | 0 | All lights off']);
  expect(textOf('.foot')).toBe('');
  expect(document.querySelector('.room')).toBe(first);
});

test('the panel is in the language of the dashboard, and says what to do without a room', async () => {
  const { states } = await openPanel({ settings: {}, language: 'nl' });
  expect(states).toEqual(['loading', 'ready']);
  expect(textOf('.date')).toBe('maandag 21 december');
  expect(roomsNow()).toEqual([]);
  expect(textOf('.foot')).toBe('Kies de kamers bij de instellingen van deze widget');
});

test('the time goes on with the minute, and not where nobody sees it', async () => {
  const { see, become } = await openPanel();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(textOf('.time')).toBe('20:09');
  await see(false);
  const timers = vi.getTimerCount();
  await vi.advanceTimersByTimeAsync(600_000);
  await become([temperature(5)]);
  expect(vi.getTimerCount()).toBe(timers);
  expect(textOf('.time')).toBe('20:09');
  expect(roomsNow()[0]).toBe('Kitchen | 21.4 °C | 1 | 1 light on');
  await see(true);
  expect(textOf('.time')).toBe('20:19');
  expect(roomsNow()[0]).toMatch(/^Kitchen \| 5 °C/);
});

const kept = (): string[] => ['top', 'right', 'bottom', 'left', 'corner'].map((side) => document.documentElement.style.getPropertyValue(`--keep-${side}`));

test('the panel leaves the room that the dashboard needs over a whole screen, and none on a tile', async () => {
  const { leave } = await openPanel({ insets: { top: 0, right: 0, bottom: 20, left: 0, corner: { at: 'br', size: 100 } } });
  expect(kept()).toEqual(['0px', '0px', '20px', '0px', '100px']);
  expect(document.querySelector<HTMLElement>('.panel')!.dataset['corner']).toBe('br');
  // an alarm begins, and the button is in another corner by then
  await leave({ top: 88, right: 0, bottom: 20, left: 0, corner: { at: 'tl', size: 100 } });
  expect(kept()).toEqual(['88px', '0px', '20px', '0px', '100px']);
  expect(document.querySelector<HTMLElement>('.panel')!.dataset['corner']).toBe('tl');
  await leave(null);
  expect(kept()).toEqual(['0px', '0px', '0px', '0px', '0px']);
  expect(document.querySelector<HTMLElement>('.panel')!.dataset['corner']).toBe('');
});

test('the panel moves less for who asks for that', () => {
  expect(example('full-panel').css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ [^}]*transition: none/);
});

// ----- the list -----

const rows = (): string[] => [...document.querySelectorAll('li')].map((row) => `${row.querySelector('input')!.checked ? 'x' : '-'} ${row.textContent!.trim()}`);
const field = (): HTMLInputElement => document.querySelector<HTMLInputElement>('.new')!;
const enter = async (): Promise<void> => { field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await settled(); };
async function add(text: string, how: 'button' | 'enter' = 'enter'): Promise<void> {
  field().value = text;
  if (how === 'enter') return enter();
  document.querySelector<HTMLButtonElement>('.add')!.click();
  await settled();
}
const showList = (store: WidgetStore, around: { still?: true; live?: true } = {}) => runWidget(example('list'), { settings: { store: STORE, title: 'Holiday' }, store, place: LARGE, ...around });
const openList = async (store = fakeStore(), around: { still?: true; live?: true } = {}) => ({ store, ...await showList(store.face, around) });
const tick = async (n: number): Promise<void> => { document.querySelectorAll<HTMLInputElement>('li input')[n]!.click(); await settled(); };

test('the list keeps every line under a key of its own, the newest on top', async () => {
  const { store, states } = await openList();
  expect(states).toEqual(['loading', 'ready']);
  expect(textOf('h1')).toBe('Holiday');
  expect(textOf('.say')).toBe('Nothing on it yet');
  await add('  Tent ');
  await add('Torch', 'button');
  await add('   ');
  expect(rows()).toEqual(['- Torch', '- Tent']);
  expect(field().value).toBe('   ');
  expect(textOf('.say')).toBe('');
  expect(Object.keys(store.kept())).toHaveLength(2);
  for (const key of Object.keys(store.kept())) expect(key).toMatch(/^item:[a-z0-9]+$/);
  await tick(1);
  expect(rows()).toEqual(['- Torch', 'x Tent']);
  expect(Object.values(store.kept())).toContainEqual({ text: 'Tent', done: true });
});

test('what another device changed is there at once, and the focus stays where it was', async () => {
  const { store } = await openList();
  store.elsewhere([{ set: 'item:a', value: { text: 'Tent', done: false } }]);
  await settled();
  document.querySelector<HTMLInputElement>('li input')!.focus();
  store.elsewhere([{ set: 'item:b', value: { text: 'Torch', done: true } }]);
  await settled();
  expect(rows()).toEqual(['x Torch', '- Tent']);
  expect(document.activeElement).toBe(document.querySelectorAll('li input')[1]);
  store.elsewhere([{ remove: 'item:b' }]);
  await settled();
  expect(rows()).toEqual(['- Tent']);
});

test('a line that changed elsewhere meanwhile shows what it is there, and says so', async () => {
  const { store } = await openList();
  store.elsewhere([{ set: 'item:a', value: { text: 'Tent', done: false } }]);
  await settled();
  store.elsewhere([{ set: 'item:a', value: { text: 'Large tent', done: false } }], { quiet: true });
  await tick(0);
  expect(rows()).toEqual(['- Large tent']);
  expect(textOf('.say')).toBe('This line was just changed elsewhere');
});

test('what is ticked goes in one change', async () => {
  const { store } = await openList();
  store.elsewhere([{ set: 'item:a', value: { text: 'Tent', done: true } }, { set: 'item:b', value: { text: 'Torch', done: true } }, { set: 'item:c', value: { text: 'Map', done: false } }]);
  await settled();
  document.querySelector<HTMLButtonElement>('.clear')!.click();
  await settled();
  expect(rows()).toEqual(['- Map']);
  expect(store.change.mock.calls.at(-1)).toEqual([[{ remove: 'item:a' }, { remove: 'item:b' }]]);
  expect(document.querySelector<HTMLButtonElement>('.clear')!.disabled).toBe(true);
  // the button is of no use any more: the focus is not lost with it
  expect(document.activeElement).toBe(document.querySelector('h1'));
});

const WAITS = 'Your Homey did not answer at once; the change is kept and gets there by itself';

test('a change that waits, and one that is refused, are said', async () => {
  const { store } = await openList();
  store.answer(() => 'waiting');
  await add('Tent');
  expect(rows()).toEqual(['- Tent']);
  expect(textOf('.say')).toBe(WAITS);
  store.answer(() => 'full');
  await add('Torch');
  expect(rows()).toEqual(['- Tent']);
  expect(field().value).toBe('Torch');
  expect(textOf('.say')).toBe('The list is full');
});

test('that a change waits is not said for long: nothing tells a widget when it arrived', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { store } = await openList();
  store.answer(() => 'waiting');
  await add('Tent');
  await vi.advanceTimersByTimeAsync(30_000);
  expect(textOf('.say')).toBe(WAITS);
  await vi.advanceTimersByTimeAsync(31_000);
  expect(textOf('.say')).toBe('');
  // what is said after it stays
  await add('Torch');
  store.answer(() => 'full');
  await add('Map');
  await vi.advanceTimersByTimeAsync(61_000);
  expect(textOf('.say')).toBe('The list is full');
});

/** A Homey far away: a change stands in the list at once, as it does in the real one, and what came of it is said when the test lets it. */
function farStore() {
  const store = fakeStore();
  const change = store.change.getMockImplementation()!;
  const under: (() => void)[] = [];
  store.change.mockImplementation(async (ops) => {
    const said = change(ops);
    await new Promise<void>((done) => { under.push(done); });
    return said;
  });
  /** Every answer that is on its way arrives, and those to what follows from it. */
  const arrive = async (): Promise<void> => {
    await settled();
    while (under.length > 0) {
      under.shift()!();
      await settled();
    }
  };
  return { store, arrive };
}
const TENT: StoreOp = { set: 'item:a', value: { text: 'Tent', done: false } };

test('with a Homey far away a new line is there at once, a second Enter gives no second one, and the field is free for the next', async () => {
  const { store, arrive } = farStore();
  await openList(store);
  await add('Milk');
  await enter();
  expect(rows()).toEqual(['- Milk']);
  field().value = 'Eggs';
  await arrive();
  expect(rows()).toEqual(['- Milk']);
  expect(field().value).toBe('Eggs');
  expect(Object.values(store.kept())).toEqual([{ text: 'Milk', done: false }]);
});

test('a line that is refused later goes back into the field, but not over what was typed there since', async () => {
  const { store, arrive } = farStore();
  await openList(store);
  store.answer(() => 'full');
  await add('Milk ');
  expect(field().value).toBe('');
  await arrive();
  expect(rows()).toEqual([]);
  expect(field().value).toBe('Milk ');
  expect(textOf('.say')).toBe('The list is full');
  await enter();
  field().value = 'Eggs';
  await arrive();
  expect(rows()).toEqual([]);
  expect(field().value).toBe('Eggs');
});

test('a line that is ticked and unticked straight away ends up without a tick, and nobody else gets the blame', async () => {
  const { store, arrive } = farStore();
  store.elsewhere([TENT], { quiet: true });
  await openList(store);
  await tick(0);
  expect(rows()).toEqual(['x Tent']);
  await tick(0);
  expect(rows()).toEqual(['- Tent']);
  await arrive();
  expect(rows()).toEqual(['- Tent']);
  expect(store.kept()).toEqual({ 'item:a': { text: 'Tent', done: false } });
  expect(textOf('.say')).toBe('');
  // and the line goes on as any other
  await tick(0);
  await arrive();
  expect(store.kept()).toEqual({ 'item:a': { text: 'Tent', done: true } });
  expect(textOf('.say')).toBe('');
});

test('a tick that is refused later is taken back', async () => {
  const { store, arrive } = farStore();
  store.elsewhere([TENT], { quiet: true });
  await openList(store);
  store.answer(() => 'not-allowed');
  await tick(0);
  await arrive();
  expect(rows()).toEqual(['- Tent']);
  expect(textOf('.say')).toBe('This device may not change the list');
});

test('what is ticked goes at once, also while the tick itself is still on its way, and comes back when that is refused', async () => {
  const { store, arrive } = farStore();
  store.elsewhere([TENT, { set: 'item:b', value: { text: 'Torch', done: false } }], { quiet: true });
  await openList(store);
  const clear = document.querySelector<HTMLButtonElement>('.clear')!;
  await tick(1);
  clear.click();
  await settled();
  expect(rows()).toEqual(['- Torch']);
  await arrive();
  expect(rows()).toEqual(['- Torch']);
  expect(textOf('.say')).toBe('');
  await tick(0);
  await arrive();
  store.answer(() => 'not-allowed');
  clear.click();
  await arrive();
  expect(rows()).toEqual(['x Torch']);
  expect(textOf('.say')).toBe('This device may not change the list');
});

/** The list as it is on a page: through the real stores of a Homey, over a connection that comes and goes. */
async function realList() {
  const { stores, rights } = await hubStores([{ id: STORE, widget: 'own:list', title: '', boards: 1 }]);
  rights['own:list'] = { store: true, away: false };
  const who = { device: 'tablet', away: false };
  const ups = new Set<(up: boolean) => void>();
  let up = true;
  const client = createStoreClient({
    way: {
      where: 'home', most: 256 * 1024, lookMs: 0, up: () => up, can: () => true, onUp: (listener) => { ups.add(listener); return () => { ups.delete(listener); }; }, onNews: () => () => {},
      read: async (asks: readonly StoreAsk[]) => structuredClone(asks.map((ask) => stores.read(ask, who))),
      write: async (ask, ops) => structuredClone(stores.write(ask, ops, who)),
      list: async () => stores.infos(false), manage: async (op) => { stores.manage(op); },
    },
    disk: memoryDisk(), hub: 'hub', now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => { clearTimeout(handle as ReturnType<typeof setTimeout>); }, visible: () => true, onVisible: () => () => {},
  });
  await showList(client.open('own:list', STORE));
  return {
    async connect(next: boolean): Promise<void> { up = next; for (const listener of [...ups]) listener(next); await vi.advanceTimersByTimeAsync(10_000); },
    kept(): unknown[] { const answer = stores.read({ id: STORE, widget: 'own:list' }, who); return 'error' in answer ? [answer.error] : Object.values(answer.entries).map(({ value }) => value); },
  };
}

test('a line that had to wait for the Homey can be ticked once it is there, and nobody else gets the blame', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { connect, kept } = await realList();
  await connect(false);
  await add('Tent');
  expect(rows()).toEqual(['- Tent']);
  expect(textOf('.say')).toBe(WAITS);
  await connect(true);
  expect(kept()).toEqual([{ text: 'Tent', done: false }]);
  await tick(0);
  expect(rows()).toEqual(['x Tent']);
  expect(textOf('.say')).toBe('');
  expect(kept()).toEqual([{ text: 'Tent', done: true }]);
});

test('a list without a place to keep it says what to do', async () => {
  await runWidget(example('list'), { place: LARGE });
  expect(textOf('.say')).toBe('Choose where to keep it, in the settings of this widget');
  expect(field().disabled).toBe(true);
});

test('a list that cannot be read is read as soon as it can', async () => {
  const store = fakeStore();
  store.elsewhere([{ set: 'item:a', value: { text: 'Tent', done: false } }], { quiet: true });
  store.set({ stand: 'offline', readAt: null });
  await openList(store);
  expect(textOf('.say')).toBe('Cannot be read now');
  store.set({ stand: 'ready', readAt: 1 });
  await settled();
  expect(rows()).toEqual(['- Tent']);
  expect(textOf('.say')).toBe('');
});

const MANY = Array.from({ length: 260 }, (_, n) => ({ set: `item:${String(n).padStart(4, '0')}`, value: { text: `Line ${n}`, done: false } }));

test('a store that holds more lines than the list shows does not stop it', async () => {
  const store = fakeStore();
  store.elsewhere(MANY, { quiet: true });
  const { states } = await openList(store, { still: true });
  expect(states).toEqual(['loading', 'ready']);
  expect(rows()).toHaveLength(100);
  expect(rows()[0]).toBe('- Line 259');
});

test.each([['an empty list', 0, { still: true }], ['a full one', 100, { live: true }]] as const)('nor does news of many lines at once, just after it began with %s', async (_, lines, around) => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const store = fakeStore();
  store.elsewhere(MANY.slice(0, lines), { quiet: true });
  const { states } = await openList(store, around);
  expect(rows()).toHaveLength(lines);
  store.elsewhere(MANY.slice(lines));
  await vi.waitFor(() => expect(rows()[0]).toBe('- Line 259'), { timeout: 3000 });
  expect(rows()).toHaveLength(100);
  expect(states).toEqual(['loading', 'ready']);
});

// ----- the ring of a thermostat -----

const heat = (caps: Capability[], state: TileNews['state'], over: Partial<TileNews> = {}): TileNews => {
  const values = caps.map((one): [string, TileNewsValue] => [one.id, { title: one.title, type: one.type, value: one.value, text: String(one.value), unit: one.units ?? '', ...(one.min === null ? {} : { min: one.min }), ...(one.max === null ? {} : { max: one.max }) }]);
  return newsOf({ name: 'Living room', state, device: { name: 'Thermostat', class: 'thermostat', capabilities: Object.fromEntries(values) }, size: { cols: 1, rows: 1, width: 166, height: 112, wide: false }, ...over });
};
const aim = (value: number | null): Capability => cap('target_temperature', { value, units: '°C', setable: true, min: 5, max: 25 });
const is = (value: number | null): Capability => cap('measure_temperature', { value, units: '°C' });
const inMode = (value: string): Capability => cap('thermostat_mode', { type: 'enum', value });
const ring = (tile: TileNews, language = 'en') => runWidget(example('thermostat-ring'), { tile, language });
const card = (): HTMLElement => document.querySelector<HTMLElement>('.card')!;
/** What can be read, and how far the ring goes and where the dot is, in hundredths. */
const drawn = () => ({
  state: card().dataset['state'], now: textOf('.now'), aim: textOf('.to.by'), word: textOf('.word'),
  to: card().classList.contains('empty') ? null : Math.round(Number(document.querySelector<SVGElement>('.fill')!.style.getPropertyValue('stroke-dasharray').split(' ')[2])),
  dot: card().classList.contains('free') ? null : Math.round(Number(/rotate\(([\d.]+)deg\)/.exec(document.querySelector<SVGElement>('.turn')!.style.transform)?.[1]) / 2.7),
});

test('the ring heats, is done, cools and is off, each in a word besides its colour, and follows the tile', async () => {
  const { states, tile } = await ring(heat([aim(20), is(15)], 'on'));
  expect(states).toEqual(['loading', 'ready']);
  expect(textOf('.name')).toBe('Living room');
  expect(drawn()).toEqual({ state: 'heats', now: '15', aim: 'to 20°', word: 'Heating', to: 50, dot: 75 });
  await tile(heat([aim(20), is(20.04)], 'neutral'));
  expect(drawn()).toEqual({ state: 'done', now: '20', aim: 'to 20°', word: 'Done', to: 75, dot: 75 });
  await tile(heat([aim(20), is(22.5), inMode('cool')], 'on'));
  expect(drawn()).toEqual({ state: 'cools', now: '22.5', aim: 'to 20°', word: 'Cooling', to: 88, dot: 75 });
  // on automatic the temperatures say which of the two it is
  await tile(heat([aim(20), is(22.5), inMode('auto')], 'on'));
  expect(drawn().state).toBe('cools');
  await tile(heat([aim(20), is(18), inMode('off')], 'off'));
  expect(drawn()).toEqual({ state: 'off', now: '18', aim: '', word: 'Off', to: null, dot: null });
});

test('the ring speaks the language of the dashboard', async () => {
  const { tile } = await ring(heat([aim(20.5), is(15.5)], 'on'), 'nl');
  expect(drawn()).toMatchObject({ now: '15,5', aim: 'naar 20,5°', word: 'Verwarmt' });
  await tile(heat([aim(20), is(21)], 'neutral'));
  expect(drawn().word).toBe('Klaar');
});

test('without a target the ring says how warm it is and promises nothing; without a measurement it says what it was set to', async () => {
  const { tile } = await ring(heat([aim(null), is(19)], 'neutral'));
  expect(drawn()).toEqual({ state: 'none', now: '19', aim: '', word: '', to: 70, dot: null });
  await tile(heat([aim(20), is(null)], 'on'));
  expect(drawn()).toEqual({ state: 'set', now: '20', aim: '', word: 'Set', to: 75, dot: 75 });
  await tile(heat([aim(null)], 'neutral'));
  expect(drawn()).toEqual({ state: 'none', now: '–', aim: '', word: '', to: null, dot: null });
  // a device that says one more of the same
  await tile(heat([{ ...aim(15), id: 'target_temperature.zone1' }, { ...is(-0.04), id: 'measure_temperature.zone1' }], 'on'));
  expect(drawn()).toEqual({ state: 'heats', now: '0', aim: 'to 15°', word: 'Heating', to: 0, dot: 50 });
});

test('a value outside its range stays on the ring', async () => {
  await ring(heat([aim(25), is(40)], 'neutral'));
  expect(drawn()).toMatchObject({ to: 100, dot: 100 });
});

test.each([[1, 1, 166, 112, 'small'], [1, 1, 166, 60, 'low'], [2, 1, 340, 112, 'wide'], [1, 2, 166, 234, 'tall'], [2, 2, 342, 234, 'tall'], [4, 1, 694, 112, 'wide'], [4, 2, 694, 234, 'wide']])(
  'on a tile of %i by %i the ring stays within it, also beside what the dashboard has there', async (cols, rows, width, height, shape) => {
    const size = { cols, rows, width, height, wide: cols > 1 };
    const { tile } = await ring(heat([aim(20), is(15)], 'on', { size }));
    expect(card().classList.contains(shape)).toBe(true);
    const within = (): number[] => ['left', 'top', 'width', 'height'].map((side) => parseFloat(document.querySelector<HTMLElement>('.room')!.style.getPropertyValue(side)));
    const dial = (): number => parseFloat(card().style.getPropertyValue('--dial'));
    expect(within()).toEqual([0, 0, width, height]);
    expect(dial()).toBeLessThanOrEqual(Math.min(width, height) - 12);
    if (cols === 1) return;
    // the buttons to set it, in the lower right
    const taken = [{ x: width / 2, y: height - 60, width: width / 2, height: 60 }];
    await tile(heat([aim(20), is(15)], 'on', { size, taken }));
    const [x, y, wide, high] = within() as [number, number, number, number];
    expect(x + wide <= width / 2 || y + high <= height - 60).toBe(true);
    expect(dial()).toBeLessThanOrEqual(Math.min(wide, high) - 12);
  });

test('the button in the upper corner of a small tile takes nothing from the ring, only from the words beside it', async () => {
  const { tile } = await ring(heat([aim(20), is(15)], 'on'));
  const before = card().style.getPropertyValue('--dial');
  expect(card().classList.contains('corner')).toBe(false);
  await tile(heat([aim(20), is(15)], 'on', { taken: [{ x: 118, y: 0, width: 48, height: 48 }] }));
  expect(card().style.getPropertyValue('--dial')).toBe(before);
  expect(card().classList.contains('corner')).toBe(true);
});

test('during an alarm the ring hears nothing and leaves everything as it was; it moves only while somebody sees it', async () => {
  const { tile, see } = await ring(heat([aim(20), is(15)], 'on'));
  expect(card().classList.contains('seen')).toBe(true);
  await tile(null);
  expect(drawn().state).toBe('heats');
  expect(card().classList.contains('seen')).toBe(false);
  await tile(heat([aim(20), is(16)], 'on'));
  expect(card().classList.contains('seen')).toBe(true);
  expect(drawn().now).toBe('16');
  await see(false);
  expect(card().classList.contains('seen')).toBe(false);
});

test('the ring stands still for who asks for less movement, has every text in both languages, and only uses values that a widget gets', () => {
  const widget = example('thermostat-ring');
  const { css, html, js, texts, name, description } = widget;
  const calm = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  expect(calm).toMatch(/animation: none/);
  expect(calm).toMatch(/transition: none/);
  expect(Object.keys(texts['nl']!).sort()).toEqual(Object.keys(texts['en']!).sort());
  for (const text of [name, description]) expect(Object.keys(text).sort()).toEqual(['en', 'nl']);
  const own = new Set([...css.matchAll(/--([\w-]+)\s*:/g), ...js.matchAll(/pixels\('([\w-]+)'/g)].map(([, one]) => one));
  const given = new Set([...readFileSync('docs/design/tokens.css', 'utf8').matchAll(/--([\w-]+)\s*:/g)].map(([, one]) => one));
  for (const [, used] of `${css}${html}`.matchAll(/var\(\s*--([\w-]+)/g)) expect(own.has(used) || given.has(used), used).toBe(true);
  expect(redFlags(widget)).toEqual([]);
  expect(toWidgetCode(widget).length).toBeLessThan(WIDGET_GALLERY_CODE_LIMIT);
});
