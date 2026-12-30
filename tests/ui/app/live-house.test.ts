import { expect, test } from 'vitest';
import { houseNet } from '../../../src/dashboard/hero';
import type { Device } from '../../../src/homey/types';
import { createTranslate } from '../../../src/i18n';
import { createHouseFacts } from '../../../src/ui/app/live-house';
import { netOf } from '../../../src/ui/model/hero-view';
import { cap, device, snapshot } from '../../helpers/build';

// What a look that follows something can ask of the house: by the places of its theme, and nothing by the name of a device.

const t = createTranslate('nl');
const DEVICES = [
  device({ id: 'sensor-1', deviceClass: 'sensor', caps: [cap('measure_temperature', { value: 15.5, units: '°C' }), cap('measure_power.phase1', { value: 230 }), cap('alarm_contact', { type: 'boolean', value: true })] }),
  device({ id: 'lamp-1', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', value: true }), cap('dim', { value: 0.4, min: 0, max: 1, units: '%' })] }),
  device({ id: 'sun-1', deviceClass: 'solarpanel', caps: [cap('measure_power', { value: 1800 })] }),
  device({ id: 'meter-1', deviceClass: 'sensor', energy: { cumulative: true, homeBattery: false }, caps: [cap('measure_power', { value: 620 })] }),
];
const SLOTS = { buiten: { deviceId: 'sensor-1' }, sfeerlamp: { deviceId: 'lamp-1' }, weg: { deviceId: 'nobody' } };

const facts = (devices: readonly Device[] = DEVICES, slots: Record<string, { deviceId: string }> | null = SLOTS) => {
  const now = snapshot([...devices]);
  return createHouseFacts(() => ({ snapshot: now, getDevice: (id) => now.devices[id], slots: slots ?? undefined, t }));
};

test('a light and a number are found by their place', () => {
  const { lamp, read } = facts();
  expect(lamp('sfeerlamp')).toBe(DEVICES[1]);
  expect([read('buiten', 'measure_temperature'), read('buiten', 'measure_power.phase1')]).toEqual([15.5, 230]);
  // as a text compares it: a range of 0 to 1 in percent
  expect(read('sfeerlamp', 'dim')).toBe(40);
});

test('what is not there, cannot be reached or is no number is not known', () => {
  const { lamp, read } = facts();
  expect([lamp('weg'), lamp('nergens'), lamp('constructor')]).toEqual([undefined, undefined, undefined]);
  for (const [slot, prop] of [['weg', 'measure_temperature'], ['nergens', 'measure_temperature'], ['buiten', 'measure_humidity'], ['buiten', 'alarm_contact'], ['buiten', 'name'], ['buiten', 'constructor']] as const)
    expect([slot, prop, read(slot, prop)]).toEqual([slot, prop, null]);
  expect(facts([{ ...DEVICES[0]!, available: false }]).read('buiten', 'measure_temperature')).toBeNull();
  expect([facts(DEVICES, null).lamp('sfeerlamp'), facts(DEVICES, null).read('buiten', 'measure_temperature')]).toEqual([undefined, null]);
});

test('the net power is the sum the hero shows, and not known when it has a part missing', () => {
  const now = snapshot(DEVICES);
  const shown = netOf(houseNet(now, t.locale), ({ deviceId, capabilityId }) => now.devices[deviceId]?.capabilities[capabilityId], t);
  expect(facts().net()).toBe(1180);
  expect(facts().net()).toBe(shown!.value);
  expect(facts(DEVICES.slice(0, 3)).net()).toBeNull();
});

test('before anything of the house is known nothing is', () => {
  const none = createHouseFacts(() => ({ snapshot: null, getDevice: () => undefined, slots: SLOTS, t }));
  expect([none.lamp('sfeerlamp'), none.read('buiten', 'measure_temperature'), none.net()]).toEqual([undefined, null, null]);
});

test('it is the house of now, and not of when it was asked first', () => {
  let slots = SLOTS;
  let now = snapshot(DEVICES);
  const { lamp, read } = createHouseFacts(() => ({ snapshot: now, getDevice: (id) => now.devices[id], slots, t }));
  expect(read('buiten', 'measure_temperature')).toBe(15.5);
  now = snapshot([device({ ...DEVICES[0]!, caps: [cap('measure_temperature', { value: 4 })] }), ...DEVICES.slice(1)]);
  slots = { ...SLOTS, sfeerlamp: { deviceId: 'sun-1' } };
  expect([read('buiten', 'measure_temperature'), lamp('sfeerlamp')?.id]).toEqual([4, 'sun-1']);
});
