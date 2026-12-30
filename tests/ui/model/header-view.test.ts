import { expect, test } from 'vitest';
import { t } from '../../../src/i18n';
import type { TileSpec } from '../../../src/dashboard/types';
import type { TileSmart } from '../../../src/smart/clock';
import { alarmChips, alarmsShown, headerChips } from '../../../src/ui/model/header-view';
import { cap, device } from '../../helpers/build';

const alarmed = (name: string) => device({ id: name.toLowerCase(), name, caps: [cap('alarm_generic', { type: 'boolean', title: 'Algemeen alarm', value: true })] });
const base = { route: 'local' as const, connecting: false, canControl: true, demo: false };

test('the route chip comes first, then at most three danger alarms and a counter', () => {
  const devices = ['Echo', 'Bravo', 'Delta', 'Alfa', 'Charlie'].map(alarmed);
  expect(headerChips({ ...base, devices }, t)).toEqual([
    { kind: 'route', route: 'local', connecting: false },
    { kind: 'alarm', deviceId: 'alfa', text: 'Alfa · Algemeen alarm' },
    { kind: 'alarm', deviceId: 'bravo', text: 'Bravo · Algemeen alarm' },
    { kind: 'alarm', deviceId: 'charlie', text: 'Charlie · Algemeen alarm' },
    { kind: 'more', count: 2 },
  ]);
});

test('an alarm of a limit has a chip as an alarm of a device has', () => {
  const limits = [{ id: 'limit:fr/t', deviceId: 'fr', level: 'alarm' as const, name: 'Vriezer', what: 'boven -12 °C', full: 'Temperatuur boven -12 °C' }];
  expect(headerChips({ ...base, devices: [], limits }, t)).toEqual([
    { kind: 'route', route: 'local', connecting: false }, { kind: 'alarm', deviceId: 'fr', text: 'Vriezer · boven -12 °C' },
  ]);
});

test('activity and status flags make no chip', () => {
  const devices = [device({ id: 'm', name: 'Melder', caps: [cap('alarm_motion', { type: 'boolean', value: true }), cap('alarm_no_ac_input', { type: 'boolean', value: true })] })];
  expect(headerChips({ ...base, devices }, t)).toEqual([{ kind: 'route', route: 'local', connecting: false }]);
});

test('read-only and demo chips follow the alarms', () => {
  const chips = headerChips({ ...base, devices: [alarmed('Alfa')], canControl: false, demo: true }, t);
  expect(chips.map((c) => c.kind)).toEqual(['route', 'alarm', 'readonly', 'demo']);
});

test('while connecting the route chip says so', () => {
  expect(headerChips({ ...base, route: null, connecting: true, devices: [] }, t)[0]).toEqual({ kind: 'route', route: null, connecting: true });
});

// ----- every alarm, for a window over the page -----

const freezer = { id: 'limit:fr/t', deviceId: 'fr', level: 'alarm' as const, name: 'Vriezer', what: 'boven -12 °C', full: 'Temperatuur boven -12 °C' };

test('all alarms, of devices and then of limits, in the words of the header and with nothing left out', () => {
  const devices = ['Echo', 'Bravo', 'Delta', 'Alfa', 'Charlie'].map(alarmed);
  expect(alarmChips(devices, [freezer], t)).toEqual([
    { kind: 'alarm', id: 'alfa/alarm_generic', deviceId: 'alfa', text: 'Alfa · Algemeen alarm' },
    { kind: 'alarm', id: 'bravo/alarm_generic', deviceId: 'bravo', text: 'Bravo · Algemeen alarm' },
    { kind: 'alarm', id: 'charlie/alarm_generic', deviceId: 'charlie', text: 'Charlie · Algemeen alarm' },
    { kind: 'alarm', id: 'delta/alarm_generic', deviceId: 'delta', text: 'Delta · Algemeen alarm' },
    { kind: 'alarm', id: 'echo/alarm_generic', deviceId: 'echo', text: 'Echo · Algemeen alarm' },
    { kind: 'alarm', id: 'limit:fr/t', deviceId: 'fr', text: 'Vriezer · boven -12 °C' },
  ]);
  expect(alarmChips([], [], t)).toEqual([]);
});

test('a warning is no alarm: a flat battery, attention of a limit, something that moves', () => {
  const sensor = device({ id: 'm', name: 'Melder', caps: [cap('alarm_battery', { type: 'boolean', title: 'Batterij', value: true }), cap('alarm_motion', { type: 'boolean', value: true })] });
  expect(alarmChips([sensor], [{ ...freezer, level: 'warn' }], t)).toEqual([]);
});

const smoke = (values: Record<string, boolean>) => device({ id: 'k', name: 'Rookmelder', caps: Object.entries(values).map(([id, value]) => cap(id, { type: 'boolean', title: id, value })) });
const tile = (spec: Partial<TileSpec>) => ({ id: 't', deviceId: 'k', size: 'single', ...spec }) as Parameters<typeof alarmsShown>[0];
const past = (levels: TileSmart['levels']): TileSmart => ({ hidden: false, elsewhere: false, level: Object.values(levels).includes('alarm') ? 'alarm' : null, levels });

test('the alarms a red tile tells of are those it names, not every alarm of its device', () => {
  const both = smoke({ alarm_smoke: true, alarm_co: true });
  expect(alarmsShown(tile({ kind: 'generic', capabilityId: 'alarm_co' }), both, undefined, t)).toEqual(['k/alarm_co']);
  expect(alarmsShown(tile({ kind: 'fan' }), both, undefined, t)).toEqual(['k/alarm_smoke']);
  // quiet, or a tile that does not turn red with it
  expect(alarmsShown(tile({ kind: 'generic', capabilityId: 'alarm_co' }), smoke({ alarm_smoke: true, alarm_co: false }), undefined, t)).toEqual([]);
  expect(alarmsShown(tile({ kind: 'sensor', capabilityId: 'measure_temperature', showCapabilityTitle: false }), both, undefined, t)).toEqual([]);
  expect(alarmsShown(tile({ kind: 'light', dimCapabilityId: 'dim', onoffCapabilityId: null }), both, undefined, t)).toEqual([]);
});

test('a device that is gone or away has no red tile', () => {
  expect(alarmsShown(tile({ kind: 'generic', capabilityId: 'alarm_co' }), undefined, undefined, t)).toEqual([]);
  expect(alarmsShown(tile({ kind: 'generic', capabilityId: 'alarm_co' }), { ...smoke({ alarm_co: true }), available: false }, undefined, t)).toEqual([]);
});

test('a tile that is red by its limits tells of each of those values; attention is no alarm', () => {
  const air = device({ id: 'k', name: 'Lucht', caps: [cap('measure_co2', { value: 1500 }), cap('measure_temperature', { value: 31 }), cap('measure_humidity', { value: 80 })] });
  const limits = { measure_co2: { alarm: { above: 1000 } }, measure_temperature: { alarm: { above: 30 } }, measure_humidity: { warn: { above: 70 } } };
  const multi = tile({ kind: 'multi', capabilityIds: ['measure_co2', 'measure_temperature', 'measure_humidity'], limits });
  expect(alarmsShown(multi, air, past({ measure_co2: 'alarm', measure_temperature: 'alarm', measure_humidity: 'warn' }), t)).toEqual(['limit:k/measure_co2', 'limit:k/measure_temperature']);
  expect(alarmsShown(multi, air, past({ measure_co2: null, measure_temperature: null, measure_humidity: 'warn' }), t)).toEqual([]);
  expect(alarmsShown(tile({ kind: 'sensor', capabilityId: 'measure_co2', showCapabilityTitle: false, limits }), air, past({ measure_co2: 'alarm' }), t)).toEqual(['limit:k/measure_co2']);
});
