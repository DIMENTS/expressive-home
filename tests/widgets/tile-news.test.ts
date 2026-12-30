import { expect, test } from 'vitest';
import { generateDashboard } from '../../src/dashboard/generate';
import type { DeviceTileSpec, TileSpec } from '../../src/dashboard/types';
import { toSnapshot } from '../../src/homey/map';
import type { Device } from '../../src/homey/types';
import { createTranslate } from '../../src/i18n';
import { formatValue } from '../../src/i18n/format';
import { ALARM_DANGER } from '../../src/recognition/table';
import { TEMPLATE_KINDS } from '../../src/templates/types';
import { demoRaw } from '../../src/ui/app/demo';
import { flowView, tileView, type TileView } from '../../src/ui/model/tile-view';
import { tileNews, type TileNews } from '../../src/widgets/tile-news';
import { cap, device } from '../helpers/build';
import { heating } from '../helpers/devices';
import { tileOf } from '../helpers/every-tile';

const nl = createTranslate('nl');
const en = createTranslate('en');
const size = { cols: 2, rows: 1, width: 320, height: 150, wide: true };
const taken = [{ x: 4, y: 100, width: 312, height: 48 }];

/** What a widget hears of a tile; `over`: what else the dashboard makes of its view. */
function news(spec: TileSpec, own: Device | undefined, t = nl, over: Partial<TileView> = {}): TileNews | null {
  const view = tileView(spec as DeviceTileSpec, own, t);
  return tileNews({ spec, device: own, view: { ...view, ...over }, t, size, taken });
}
const climate = (own: Device, more: Partial<TileSpec> = {}): TileSpec => ({ ...tileOf('climate').spec, deviceId: own.id, ...more }) as TileSpec;
const generic = (own: Device, capabilityId: string): TileSpec => ({ ...tileOf('generic').spec, deviceId: own.id, capabilityId }) as TileSpec;
const alarm = (id: string, value: boolean, title = id) => cap(id, { type: 'boolean', value, title, titleTrue: 'Rook!', titleFalse: 'Geen rook' });

// ----- a thermostat -----

test('a thermostat: what the dashboard says of it, in its language, with the bare numbers beside it', () => {
  const own = heating.ownMode;
  expect(news(climate(own), own)).toEqual({
    kind: 'climate', name: 'Woonkamer', icon: tileView(climate(own) as DeviceTileSpec, own, nl).icon, state: tileView(climate(own) as DeviceTileSpec, own, nl).state,
    text: '20,5° · naar 21°', value: null, level: null,
    device: {
      name: 'Woonkamer', class: 'thermostat',
      capabilities: {
        measure_temperature: { title: 'measure_temperature', type: 'number', value: 20.5, text: '20,5', unit: '°C' },
        target_temperature: { title: 'target_temperature', type: 'number', value: 21, text: '21', unit: '°C', min: 7, max: 30, ...(own.capabilities['target_temperature']!.step === null ? {} : { step: own.capabilities['target_temperature']!.step }) },
        netatmo_thermostat_mode: { title: 'netatmo_thermostat_mode', type: 'enum', value: 'schedule', text: formatValue(own.capabilities['netatmo_thermostat_mode'], 'tile', nl).text, unit: '' },
      },
    },
    size, taken,
  });
  expect(news(climate(own), own, en)).toMatchObject({ text: tileView(climate(own) as DeviceTileSpec, own, en).stateText, device: { capabilities: { measure_temperature: { value: 20.5, text: '20.5' } } } });
});

test('the name of the tile itself goes first, and that of its device stays beside it', () => {
  const own = heating.ownMode;
  expect(news(climate(own, { label: 'Beneden' }), own)).toMatchObject({ name: 'Beneden', device: { name: 'Woonkamer' } });
});

// ----- every kind, and a whole house -----

test('every kind of tile, in both languages: the words of the dashboard, and every value as it is written there', () => {
  for (const t of [nl, en]) {
    for (const kind of TEMPLATE_KINDS) {
      const { spec, device: own } = tileOf(kind);
      if (!own) {
        expect([kind, spec.kind]).toEqual(['flow', 'flow']);
        continue;
      }
      const view = tileView(spec as DeviceTileSpec, own, t);
      const said = news(spec, own, t)!;
      expect(said, kind).toMatchObject({ kind, name: view.name, icon: view.icon, state: view.state, text: view.stateText, level: view.level });
      expect(said.value && { text: said.value.text, unit: said.value.unit }, kind).toEqual(view.value);
      const values = own.capabilityOrder.map((id) => own.capabilities[id]!).filter(({ baseId }) => !ALARM_DANGER.includes(baseId));
      expect(Object.entries(said.device!.capabilities).map(([id, { value, text, unit }]) => [id, value, text, unit]), kind)
        .toEqual(values.map((one) => [one.id, one.value, formatValue(one, 'tile', t).text, formatValue(one, 'tile', t).unit]));
    }
  }
});

test('the large value of a sensor and of a tank, with its number', () => {
  expect(news(tileOf('sensor').spec, tileOf('sensor').device!)!.value).toEqual({ text: '11,4', unit: '°C', number: 11.4 });
  expect(news(tileOf('tank').spec, tileOf('tank').device!)).toMatchObject({ value: { text: '64', unit: '%', number: 64 }, level: 64 });
  const silent = device({ id: 'weather', caps: [cap('measure_temperature')] });
  expect(news(tileOf('sensor').spec, silent)!.value).toEqual({ text: '–', unit: '', number: null });
});

test('a button for a flow has no device', () => {
  const { spec } = tileOf('flow');
  const flow = { id: 'flow', name: 'Alles uit', kind: 'flow' as const, startable: true };
  const view: TileView = { icon: 'play_arrow', state: 'neutral', stateText: '', warn: false, value: null, subText: '', cells: [], level: null, tap: 'press', ...flowView(spec as never, flow, nl) };
  expect(tileNews({ spec, device: undefined, view, t: nl, size, taken: [] })).toEqual({
    kind: 'flow', name: 'Alles uit', icon: 'play_arrow', state: 'neutral', text: '', value: null, level: null, device: null, size, taken: [],
  });
});

test('of the example house every tile says only what is its own: no id, no room and no other device', () => {
  const house = toSnapshot(demoRaw());
  const tiles = generateDashboard(house, { grouping: 'type' }).sections.flatMap((section) => section.tiles).filter(({ kind }) => (TEMPLATE_KINDS as readonly string[]).includes(kind) && kind !== 'flow') as DeviceTileSpec[];
  expect(tiles.length).toBeGreaterThan(15);
  const rooms = Object.values(house.zones).map(({ name }) => name);
  for (const spec of tiles) {
    const own = house.devices[spec.deviceId]!;
    const said = news(spec, own);
    if (!said) { expect(['danger', 'unavailable'], own.name).toContain(tileView(spec, own, nl).state); continue; }
    expect(Object.keys(said)).toEqual(['kind', 'name', 'icon', 'state', 'text', 'value', 'level', 'device', 'size', 'taken']);
    expect(Object.keys(said.device!)).toEqual(['name', 'class', 'capabilities']);
    const written = JSON.stringify(said);
    for (const id of [own.id, own.zoneId, own.driverId, spec.id]) if (id) expect(written, own.name).not.toContain(id);
    // a value of its own can be called as another device is
    const its = [own.name, ...Object.values(own.capabilities).flatMap(({ title, options }) => [title, ...options.map((option) => option.title)])];
    for (const other of [...Object.values(house.devices).map(({ name }) => name), ...rooms].filter((name) => !its.includes(name))) expect(written, own.name).not.toContain(`"${other}"`);
  }
});

// ----- the state, and what is never told -----

test('past a limit of the owner it is the state of the device itself; the edge is of the dashboard', () => {
  const own = tileOf('light').device!;
  expect(news(tileOf('light').spec, own, nl, { state: 'warn' })).toEqual(news(tileOf('light').spec, own));
  expect(news(tileOf('light').spec, own, nl, { state: 'warn' })!.state).toBe('on');
  own.capabilities['onoff']!.value = false;
  expect(news(tileOf('light').spec, own, nl, { state: 'warn' })!.state).toBe('off');
  expect(news(tileOf('sensor').spec, tileOf('sensor').device!, nl, { state: 'warn' })!.state).toBe('neutral');
});

test('in alarm, or when the device does not answer or is gone, there is no news at all', () => {
  const own = tileOf('climate').device!;
  expect(news(climate(own), { ...own, available: false })).toBeNull();
  expect(news(climate(own), undefined)).toBeNull();
  // by a limit of the owner, and by the device itself
  expect(news(climate(own), own, nl, { state: 'danger' })).toBeNull();
  const smoke = device({ id: 'smoke', caps: [alarm('alarm_smoke', true)] });
  expect(news(generic(smoke, 'alarm_smoke'), smoke)).toBeNull();
});

test('nothing says that there is an alarm, or that there is none', () => {
  const own = device({ id: 'smoke', name: 'Gang', caps: [cap('measure_temperature', { value: 20 }), ...ALARM_DANGER.map((id) => alarm(id, false)), alarm('alarm_smoke.attic', false), alarm('alarm_contact', true), alarm('alarm_motion', false)] });
  const said = news(generic(own, 'alarm_contact'), own)!;
  expect(Object.keys(said.device!.capabilities)).toEqual(['measure_temperature', 'alarm_contact', 'alarm_motion']);
  expect([said.state, said.text]).toEqual(['on', 'Rook!']);
  // a tile of such an alarm says nothing of it either, whatever it says on the dashboard
  for (const id of ['alarm_smoke', 'alarm_smoke.attic', 'alarm_battery']) expect(news(generic(own, id), own)).toMatchObject({ state: 'neutral', text: '', value: null });
  // and an alarm that this tile is not about is as if it were not there
  const hall = tileOf('sensor').spec;
  const [quiet, loud] = [false, true].map((value) => device({ id: 'weather', caps: [cap('measure_temperature', { value: 20 }), alarm('alarm_smoke', value)] }));
  expect(news(hall, loud)).toEqual(news(hall, quiet));
});

test('an empty battery is a warning of the dashboard, not news', () => {
  const lamp = (value: boolean): Device => device({ id: 'pumpmode', caps: [cap('pump_mode', { type: 'enum' }), alarm('alarm_battery', value)] });
  const { spec } = tileOf('generic');
  expect(tileView(spec as DeviceTileSpec, lamp(true), nl)).toMatchObject({ warn: true, stateText: nl('tile.lowBattery') });
  expect(news(spec, lamp(true))).toEqual(news(spec, lamp(false)));
  expect(JSON.stringify(news(spec, lamp(true)))).not.toMatch(/warn|attery|atterij/);
});

// ----- how much, and how often -----

test('at most sixty values, and no text longer than two hundred letters', () => {
  const long = '🙂a'.repeat(400);
  const caps = Array.from({ length: 90 }, (_, i) => cap(`text_${i}`, { type: 'string', title: long, value: long, units: long }));
  const own = device({ id: 'pumpmode', name: long, deviceClass: long, caps: [cap('pump_mode', { type: 'string', value: long }), ...caps] });
  const said = news({ ...tileOf('generic').spec, label: long } as TileSpec, own)!;
  expect(Object.keys(said.device!.capabilities)).toHaveLength(60);
  const texts: string[] = [];
  JSON.stringify(said, (_, value: unknown) => { if (typeof value === 'string') texts.push(value); return value; });
  expect(texts.filter((one) => one.length > 190).length).toBeGreaterThan(60);
  for (const one of texts) {
    expect(one.length).toBeLessThanOrEqual(200);
    // no half a letter at the end
    expect(one).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
  }
});

test('the same tile gives the same text, letter for letter; what does not concern it changes nothing', () => {
  for (const kind of TEMPLATE_KINDS.filter((one) => one !== 'flow')) {
    const { spec, device: own } = tileOf(kind);
    const before = JSON.stringify(news(spec, own!));
    expect(JSON.stringify(news(spec, { ...structuredClone(own!), zoneId: 'z-2', driverId: 'another' })), kind).toBe(before);
  }
  // the same value once more is no news
  const again = structuredClone(heating.ownMode);
  for (const one of Object.values(again.capabilities)) one.lastUpdated = '2026-01-01T12:00:00.000Z';
  expect(JSON.stringify(news(climate(again), again))).toBe(JSON.stringify(news(climate(again), heating.ownMode)));
});

test('a camera and a widget are never drawn by one', () => {
  for (const kind of ['camera', 'widget'] as const) {
    const { spec, device: own } = tileOf(kind);
    expect(tileNews({ spec, device: own ?? undefined, view: tileView(tileOf('light').spec as DeviceTileSpec, tileOf('light').device!, nl), t: nl, size, taken })).toBeNull();
  }
});
