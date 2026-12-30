import { expect, test } from 'vitest';
import { sectionFor } from '../../src/dashboard/classify';
import { SECTION_ORDER, type WidgetSettingValue, type WidgetTileSpec } from '../../src/dashboard/types';
import type { Device, Zone } from '../../src/homey/types';
import { chosenOf as chosenFrom, DEVICES_MAX } from '../../src/widgets/chosen';
import { chosenIds } from '../../src/widgets/host';
import { pickedValue } from '../../src/widgets/picked';
import { parseWidgetFile, WIDGET_KINDS, type WidgetFile } from '../../src/widgets/widget-file';
import { cap, device } from '../helpers/build';
import { busyFor } from '../helpers/busy-for';
import { asPicked } from '../helpers/picked';
import { climate, plainLamp, plug, remote, tank } from '../dashboard/samples';

const widget = (settings: Record<string, unknown>[], version: 1 | 2 = 2): WidgetFile => {
  const parsed = parseWidgetFile({
    format: 'expressive-home-widget', version, id: 'room-card', name: 'Room', html: '', css: '', js: '', settings,
    ...(version === 2 ? { permissions: ['devices', 'flows', 'boards', 'assets', 'storage'] } : {}),
  });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
};
const ROOM = { id: 'room', type: 'zone', title: 'Room' };
const KIND = { id: 'kind', type: 'class', title: 'Kind' };
const LAMPS = { id: 'lamps', type: 'class', title: 'Lamps', kind: 'lights', zone: 'room' };
const SOME = { id: 'some', type: 'devices', title: 'Devices' };
const tile = (settings: Record<string, WidgetSettingValue>): WidgetTileSpec => ({ kind: 'widget', id: 't-1', size: 'single', widget: 'own:room-card', settings });
/** What was chosen in the window of the widget. */
const chosenOf: typeof chosenFrom = (file, spec, house) => chosenFrom(file, { ...spec, settings: asPicked(file, spec.settings) }, house);

const zone = (id: string, parentId: string | null, order?: number): Zone => ({ id, name: id, parentId, ...(order === undefined ? {} : { order }) });
const houseOf = (devices: Device[], zones: Zone[]) => ({ devices: Object.fromEntries(devices.map((one) => [one.id, one])), zones: Object.fromEntries(zones.map((one) => [one.id, one])) });
const lamp = (id: string, zoneId: string | null, name = id): Device => ({ ...plainLamp, id, name, zoneId });
const socket = (id: string, zoneId: string | null, name = id): Device => ({ ...plug, id, name, zoneId });

// the attic comes before the kitchen by its name, and after it in the order of the house
const ZONES = [zone('home', null, 0), zone('kitchen', 'home', 1), zone('attic', 'home', 2), zone('pantry', 'kitchen', 0)];
const HOUSE = houseOf([
  lamp('l-attic', 'attic'), lamp('l-pantry', 'pantry'), lamp('l-kitchen', 'kitchen', 'Zink'), socket('p-kitchen', 'kitchen', 'Broodrooster'), lamp('l-loose', null), socket('p-attic', 'attic'),
], ZONES);
const devicesOf = (settings: Record<string, unknown>[], chosen: Record<string, WidgetSettingValue>, house: Parameters<typeof chosenOf>[2] = HOUSE) => chosenOf(widget(settings), tile(chosen), house).devices;

test('a room gives what is in it, by name; with those inside also what is in them', () => {
  expect(devicesOf([ROOM], { room: 'kitchen' })).toEqual(['p-kitchen', 'l-kitchen']);
  expect(devicesOf([ROOM], { room: 'kitchen/*' })).toEqual(['p-kitchen', 'l-kitchen', 'l-pantry']);
  expect(devicesOf([ROOM], { room: 'home' })).toEqual([]);
  expect(devicesOf([ROOM], { room: 'home/*' })).toEqual(['p-kitchen', 'l-kitchen', 'l-pantry', 'l-attic', 'p-attic']);
  expect(devicesOf([ROOM], { room: 'cellar' })).toEqual([]);
});

test('rooms that point at each other are gone through once', () => {
  const house = houseOf([lamp('a', 'one'), lamp('b', 'two'), lamp('c', 'self')], [zone('one', 'two'), zone('two', 'one'), zone('self', 'self')]);
  expect(devicesOf([ROOM], { room: 'one/*' }, house)).toEqual(['a', 'b']);
  expect(devicesOf([ROOM], { room: 'two/*' }, house).sort()).toEqual(['a', 'b']);
  expect(devicesOf([ROOM], { room: 'self/*' }, house)).toEqual(['c']);
});

test('a device that comes into the room belongs to it; one that moved or is gone does not', () => {
  const { 'l-kitchen': _, ...rest } = HOUSE.devices;
  const house = { ...HOUSE, devices: { ...rest, 'p-kitchen': { ...HOUSE.devices['p-kitchen']!, zoneId: 'attic' }, new: lamp('new', 'kitchen') } };
  expect(devicesOf([ROOM], { room: 'kitchen' }, house)).toEqual(['new']);
});

test('a kind keeps to the chosen room when it says so, and gives the whole house otherwise', () => {
  expect(devicesOf([ROOM, LAMPS], { lamps: 'lights' })).toEqual(['l-kitchen', 'l-pantry', 'l-attic', 'l-loose']);
  const here = (room: Record<string, WidgetSettingValue>) => chosenOf(widget([ROOM, LAMPS]), tile({ ...room, lamps: 'lights@here' }), HOUSE).groups['lamps'];
  expect(here({ room: 'kitchen' })).toEqual(['l-kitchen']);
  expect(here({ room: 'kitchen/*' })).toEqual(['l-kitchen', 'l-pantry']);
  expect(here({})).toEqual([]);
  expect(here({ room: null })).toEqual([]);
  expect(here({ room: 'cellar' })).toEqual([]);
  // a kind that names no room has none to keep to
  expect(devicesOf([ROOM, KIND], { room: 'cellar', kind: 'lights@here' })).toEqual([]);
  expect(chosenOf(widget([ROOM, KIND]), tile({ room: 'kitchen', kind: 'lights@here' }), HOUSE).groups['kind']).toEqual([]);
});

test('a kind the file does not ask for gives nothing; without one in the file any kind can be chosen', () => {
  expect(devicesOf([ROOM, LAMPS], { lamps: 'switches' })).toEqual([]);
  expect(chosenOf(widget([ROOM, LAMPS]), tile({ room: 'kitchen', lamps: 'switches@here' }), HOUSE).groups['lamps']).toEqual([]);
  expect(devicesOf([KIND], { kind: 'switches' })).toEqual(['p-kitchen', 'p-attic']);
  for (const kind of ['other', 'flows', 'light', 'lights@', 'lights@there', 'lights@here@here', 'constructor']) expect(devicesOf([KIND], { kind }), kind).toEqual([]);
});

test('the kinds are the groups of the dashboard that hold devices, and a device is of the kind of its group', () => {
  expect(WIDGET_KINDS).toEqual(SECTION_ORDER.filter((kind) => kind !== 'other' && kind !== 'flows'));
  const locked = () => cap('locked', { type: 'boolean', setable: true, value: true });
  const samples: [Device, string | null][] = [
    [device({ id: 'lock', deviceClass: 'lock', caps: [locked()] }), 'security'],
    [device({ id: 'car', deviceClass: 'car', caps: [locked(), cap('measure_battery', { value: 60 })] }), 'vehicles'],
    [device({ id: 'point', deviceClass: 'socket', energy: { cumulative: false, homeBattery: false, evCharger: true }, caps: [cap('onoff', { type: 'boolean', setable: true, value: true }), cap('measure_power', { value: 3600 })] }), 'vehicles'],
    [plug, 'switches'], [plainLamp, 'lights'], [climate, 'climate'], [tank, 'water'], [remote, null],
  ];
  const house = houseOf(samples.map(([one]) => one), []);
  for (const [one, kind] of samples) {
    expect(sectionFor(one)).toBe(kind ?? 'other');
    for (const asked of WIDGET_KINDS) expect(devicesOf([KIND], { kind: asked }, house).includes(one.id), `${one.id} ${asked}`).toBe(asked === kind);
  }
});

test('devices chosen one by one: as many as the setting allows, of its kind, and only what is in the house', () => {
  const ids = Array.from({ length: 13 }, (_, n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`);
  const house = houseOf(ids.map((id) => lamp(id, 'kitchen')), ZONES);
  expect(ids.slice(0, 12).join(',').length).toBeLessThanOrEqual(500);
  expect(devicesOf([SOME], { some: ids.slice(0, 12).join(',') }, house)).toEqual(ids.slice(0, 12));
  expect(devicesOf([SOME], { some: ids.join(',') }, house)).toEqual(ids.slice(0, 12));
  expect(devicesOf([{ ...SOME, max: 2 }], { some: ids.join(',') }, house)).toEqual(ids.slice(0, 2));
  expect(devicesOf([SOME], { some: 'l-attic,gone,p-kitchen,l-attic,' })).toEqual(['p-kitchen', 'l-attic']);
  expect(devicesOf([{ ...SOME, kind: 'lights' }], { some: 'p-kitchen,l-attic' })).toEqual(['l-attic']);
});

test('of more devices than a widget may have, it gets the first, the same ones every time', () => {
  const many = Array.from({ length: 240 }, (_, n) => lamp(`d-${n}`, 'kitchen', `Lamp ${String((n * 7) % 60).padStart(3, '0')}`));
  const settings = [SOME, ROOM, LAMPS];
  const chosen = { some: 'l-attic', room: 'kitchen', lamps: 'lights@here' };
  const attic = lamp('l-attic', 'attic');
  const first = chosenOf(widget(settings), tile(chosen), houseOf([attic, ...many], ZONES));
  expect(first.found).toBe(241);
  expect(first.devices).toHaveLength(DEVICES_MAX);
  expect(DEVICES_MAX).toBe(200);
  // what is over is in no group either
  expect(first.devices[0]).toBe('l-attic');
  expect(first.groups).toEqual({ some: ['l-attic'], room: first.devices.slice(1), lamps: first.devices.slice(1) });
  expect(chosenOf(widget(settings), tile(chosen), houseOf([...many].reverse().concat(attic), [...ZONES].reverse()))).toEqual(first);
  const all = chosenOf(widget([ROOM]), tile({ room: 'kitchen' }), houseOf(many, ZONES));
  expect([all.devices.length, all.found]).toEqual([200, 240]);
});

test('each setting says what belongs to it, also a device that is in two of them', () => {
  const { devices, groups, found } = chosenOf(widget([{ id: 'one', type: 'device', title: 'One' }, SOME, ROOM, LAMPS]), tile({ one: 'l-attic', some: 'p-kitchen,l-attic', room: 'kitchen' }), HOUSE);
  expect(groups).toEqual({ one: ['l-attic'], some: ['p-kitchen', 'l-attic'], room: ['p-kitchen', 'l-kitchen'], lamps: [] });
  expect(devices).toEqual(['l-attic', 'p-kitchen', 'l-kitchen']);
  expect(found).toBe(3);
});

test('flows, boards, files and the store come from their own settings', () => {
  const file = widget([
    { id: 'start', type: 'flow', title: 'Flow' }, { id: 'again', type: 'flow', title: 'Flow' }, { id: 'page', type: 'board', title: 'Board' },
    { id: 'picture', type: 'asset', title: 'Photo' }, { id: 'letter', type: 'asset', title: 'Font', file: 'font' }, { id: 'store', type: 'store', title: 'Store' },
  ]);
  const id = '0f3c'.repeat(8);
  expect(chosenOf(file, tile({ start: 'f-1', again: 'f-1', page: 'b-3', picture: 'asset:avondmeer', store: id }), HOUSE))
    .toEqual({ devices: [], groups: {}, found: 0, flows: ['f-1'], boards: ['b-3'], assets: { picture: 'avondmeer' }, store: id });
  expect(chosenOf(file, tile({ picture: 'avondmeer', letter: 'https://example.com/a.woff2', store: id.toUpperCase() }), HOUSE)).toMatchObject({ assets: {}, store: null });
});

test.each<[string, WidgetSettingValue]>([
  ['a name every object has', '__proto__'], ['a number', 12], ['true', true], ['500 letters', 'x'.repeat(500)], ['nothing', null], ['empty', ''], ['commas', ',,,'], ['all rooms of nothing', '/*'],
])('%s in a setting gives nothing', (_, value) => {
  const file = widget([
    { id: 'one', type: 'device', title: 'One' }, SOME, ROOM, KIND, { id: 'start', type: 'flow', title: 'Flow' }, { id: 'page', type: 'board', title: 'Board' },
    { id: 'picture', type: 'asset', title: 'Photo' }, { id: 'store', type: 'store', title: 'Store' },
  ]);
  const given = chosenOf(file, tile(Object.fromEntries(file.settings.map(({ id }) => [id, value]))), HOUSE);
  expect(given).toEqual({ devices: [], groups: { one: [], some: [], room: [], kind: [] }, found: 0, flows: [], boards: [], assets: {}, store: null });
});

test('while the house is not known, a widget of version 2 gets no device', () => {
  const settings = { one: 'l-attic', some: 'l-attic', room: 'kitchen', lamps: 'lights' };
  expect(chosenOf(widget([{ id: 'one', type: 'device', title: 'One' }, SOME, ROOM, LAMPS]), tile(settings), null)).toMatchObject({ devices: [], found: 0 });
});

test('a setting that is kept with the tile and is not in the file gives nothing', () => {
  expect(chosenOf(widget([]), tile({ room: 'kitchen', store: '0f3c'.repeat(8) }), HOUSE)).toEqual({ devices: [], groups: {}, found: 0, flows: [], boards: [], assets: {}, store: null });
});

test('a widget of version 1 gets what it got before, whatever the house has', () => {
  const file = widget([
    { id: 'one', type: 'device', title: 'One' }, { id: 'two', type: 'device', title: 'Two' }, { id: 'same', type: 'device', title: 'Same' }, { id: 'empty', type: 'device', title: 'Empty' }, { id: 'start', type: 'flow', title: 'Flow' },
  ], 1);
  const spec = tile({ one: 'l-pantry', two: 'gone', same: 'l-pantry', empty: '', start: 'f-1', other: 'l-attic' });
  for (const house of [HOUSE, null]) {
    const { devices, flows, groups } = chosenOf(file, spec, house);
    expect({ devices, flows }).toEqual(chosenIds(file, spec));
    expect(groups).toEqual({ one: ['l-pantry'], two: ['gone'], same: ['l-pantry'], empty: [] });
  }
});

test('two hundred devices out of a thousand are found at once', () => {
  const zones = [zone('home', null, 0), ...Array.from({ length: 40 }, (_, n) => zone(`z-${n}`, 'home', n))];
  const kinds = [lamp, socket];
  const house = houseOf(Array.from({ length: 1000 }, (_, n) => kinds[n % 2]!(`d-${n}`, `z-${n % 40}`, `Apparaat ${(n * 7919) % 1000}`)), zones);
  const file = widget([ROOM, LAMPS]);
  const spec = tile({ room: 'home/*', lamps: 'lights' });
  expect(chosenOf(file, spec, house).devices).toHaveLength(DEVICES_MAX);
  expect(busyFor(() => chosenOf(file, spec, house), 10, 20)).toBeLessThan(10);
});

test('a word that an earlier version kept for a list or a text is no choice of a kind, a dashboard or a file', () => {
  const lists = widget([{ id: 'kind', type: 'dropdown', title: 'Colour', values: [{ id: 'security', title: 'Green' }, { id: 'lights', title: 'Blue' }] }], 1);
  expect(lists.settings[0]!.values!.map(({ id }) => id)).toEqual(['security', 'lights']);
  const later = widget([ROOM, KIND, LAMPS, { id: 'page', type: 'board', title: 'Board' }, { id: 'picture', type: 'asset', title: 'Photo' }]);
  for (const kind of ['lights', 'security', 'lights@here']) {
    expect(chosenFrom(later, tile({ room: 'home/*', kind, lamps: kind, page: 'overview', picture: 'asset:avondmeer' }), HOUSE)).toMatchObject({ groups: { kind: [], lamps: [] }, boards: [], assets: {} });
  }
  // nor is one that was chosen for a setting of another type
  const other = { kind: pickedValue('board', 'lights'), page: pickedValue('class', 'overview'), picture: pickedValue('board', 'asset:avondmeer') };
  expect(chosenFrom(later, tile(other), HOUSE)).toMatchObject({ groups: { kind: [] }, boards: [], assets: {} });
});

test.each([1, 2] as const)('no list of a widget file of version %s can hold what the window of a widget keeps', (version) => {
  for (const type of ['class', 'board', 'asset'] as const) {
    expect(pickedValue(type, '').length).toBeGreaterThan(40);
    expect(() => widget([{ id: 'kind', type: 'dropdown', title: 'Colour', values: [{ id: pickedValue(type, ''), title: 'Blue' }] }], version)).toThrow('bad-field');
  }
});
