import { expect, test } from 'vitest';
import { cap, device } from '../helpers/build';
import { CARE_BELOW, CARE_BELOW_DEFAULT, careList } from '../../src/widgets/care';
import { hasLowBattery } from '../../src/recognition/recognize';

const battery = (level: number) => cap('measure_battery', { value: level });
const sensor = (id: string, level: number, extra: Partial<Parameters<typeof device>[0]> = {}) => device({ id, name: id, deviceClass: 'sensor', caps: [battery(level)], ...extra });

test('the limits to choose from are 10, 15, 20 and 30, with 15 as the default like the tiles', () => {
  expect(CARE_BELOW).toEqual([10, 15, 20, 30]);
  expect(CARE_BELOW_DEFAULT).toBe(15);
});

test('a low battery counts below the limit, the same rule as the tiles; the limit can be chosen', () => {
  const devices = [sensor('Deur', 12), sensor('Raam', 18), sensor('Gang', 40)];
  expect(careList(devices).map((item) => item.device.id)).toEqual(['Deur']);
  expect(careList(devices, { below: 20 }).map((item) => item.device.id)).toEqual(['Deur', 'Raam']);
  expect(careList(devices, { below: 10 })).toEqual([]);
  // the tiles keep their own limit
  expect(hasLowBattery(sensor('x', 18))).toBe(false);
  expect(hasLowBattery(sensor('x', 18), 20)).toBe(true);
});

test('a battery alarm counts whatever the level, and says no number when there is none', () => {
  const alarm = device({ id: 'Rook', name: 'Rook', caps: [cap('alarm_battery', { type: 'boolean', value: true })] });
  expect(careList([alarm])).toEqual([{ device: alarm, reason: 'battery', level: null, message: null }]);
});

test('what Homey calls unreachable counts, with Homey’s own reason, unless that is switched off', () => {
  const gone = device({ id: 'Stekker', name: 'Stekker', available: false, unavailableMessage: '  Geen verbinding  ' });
  const quiet = device({ id: 'Lamp', name: 'Lamp', available: false, unavailableMessage: '   ' });
  expect(careList([gone, quiet])).toEqual([
    { device: quiet, reason: 'unavailable', level: null, message: null },
    { device: gone, reason: 'unavailable', level: null, message: 'Geen verbinding' },
  ]);
  expect(careList([gone], { unresponsive: false })).toEqual([]);
});

test('an unreachable device with a low battery is listed once, as not answering; with that off, for its battery', () => {
  const both = sensor('Bel', 5, { available: false });
  expect(careList([both]).map(({ reason, level }) => [reason, level])).toEqual([['unavailable', 5]]);
  expect(careList([both], { unresponsive: false }).map(({ reason, level }) => [reason, level])).toEqual([['battery', 5]]);
});

test('first what does not answer, then the lowest battery; a battery alarm without a number after the numbers; then by name', () => {
  const list = careList([
    sensor('b-12', 12), device({ id: 'alarm', name: 'Alarm', caps: [cap('alarm_battery', { type: 'boolean', value: true })] }),
    sensor('a-3', 3), device({ id: 'zz', name: 'Zolder', available: false }), sensor('c-12', 12), device({ id: 'aa', name: 'Achter', available: false }),
  ]);
  expect(list.map((item) => item.device.id)).toEqual(['aa', 'zz', 'a-3', 'b-12', 'c-12', 'alarm']);
});

test('a home battery, the battery of the camper, a car, a charge point and a docked vacuum cleaner or mower never count', () => {
  const never = [
    device({ id: 'accu', deviceClass: 'battery', caps: [battery(4)] }),
    device({ id: 'victron', caps: [cap('battery_soc', { value: 4 })] }),
    device({ id: 'flagged', energy: { cumulative: false, homeBattery: true }, caps: [battery(4)] }),
    device({ id: 'auto', deviceClass: 'car', caps: [battery(4)], available: false }),
    device({ id: 'laadpaal', deviceClass: 'evcharger', caps: [battery(4)], available: false }),
    device({ id: 'stofzuiger', deviceClass: 'vacuumcleaner', caps: [cap('vacuumcleaner_state', { type: 'enum', value: 'docked' }), battery(4)] }),
    device({ id: 'maaier', deviceClass: 'lawnmower', caps: [cap('mower_state', { type: 'enum', value: 'docked' }), battery(4)] }),
  ];
  expect(careList(never)).toEqual([]);
  // out cleaning, the vacuum cleaner can be low
  const out = device({ id: 'stofzuiger', deviceClass: 'vacuumcleaner', caps: [cap('vacuumcleaner_state', { type: 'enum', value: 'cleaning' }), battery(4)] });
  expect(careList([out]).map((item) => item.device.id)).toEqual(['stofzuiger']);
});

test('what the owner ticked under "Niet meetellen" is left out', () => {
  const devices = [sensor('Deur', 12), device({ id: 'Stekker', name: 'Stekker', available: false })];
  expect(careList(devices, { skip: ['Stekker'] }).map((item) => item.device.id)).toEqual(['Deur']);
  expect(careList(devices, { skip: ['Deur', 'Stekker'] })).toEqual([]);
});

test('a limit that is not one of the choices falls back to the default', () => {
  const devices = [sensor('Deur', 12), sensor('Raam', 18)];
  for (const below of [0, -5, 99, Number.NaN, 12]) expect(careList(devices, { below }).map((item) => item.device.id)).toEqual(['Deur']);
});
