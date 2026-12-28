import { expect, test } from 'vitest';
import { moodGuards } from '../../src/controls/mood-guards';
import type { Device } from '../../src/homey/types';
import type { Mood } from '../../src/widgets/moods';
import { cap, device } from '../helpers/build';
import { cars, cookers, guards, mowers } from '../helpers/devices';

const lamp = (id: string, name: string) => device({ id, name, deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: false }), cap('dim', { setable: true, min: 0, max: 1, value: 0 })] });
const ceiling = lamp('ceiling', 'Plafond');
const reading = lamp('reading', 'Leeslamp');
const sensor = device({ id: 'thermo', name: 'Thermometer', deviceClass: 'sensor', caps: [cap('measure_temperature', { value: 20 })] });
const known: Device[] = [ceiling, reading, sensor, guards.lock, guards.garage, guards.alarm, guards.alarmAsSensor, cookers.oven, cars.tesla, mowers.full];
const getDevice = (id: string) => known.find((d) => d.id === id);
const mood = (devices: Mood['devices']): Mood => ({ id: 'm', name: 'Nacht', zone: null, devices });
const guarded = (devices: Mood['devices']) => moodGuards(mood(devices), getDevice);

test('only lamps: no guard, it may go with one tap', () => {
  expect(guarded({ ceiling: ['onoff', 'dim'], reading: ['onoff'] })).toEqual([]);
});

test('a lock, a garage door and an alarm are guarded, whatever the mood sets them to, by name and in the order of the mood', () => {
  expect(guarded({ ceiling: ['onoff'], lock: ['locked'], alarm: ['homealarm_state'] })).toEqual([{ deviceId: 'lock', name: 'Voordeur' }, { deviceId: 'alarm', name: 'Alarm' }]);
  expect(guarded({ garage: ['garagedoor_closed'] })).toEqual([{ deviceId: 'garage', name: 'Garage' }]);
  // an alarm that calls itself a sensor
  expect(guarded({ alarm2: ['homealarm_state'] })).toEqual([{ deviceId: 'alarm2', name: 'Bewaking' }]);
});

test('a guarded kind of device is guarded even for a state that is no danger by itself: an oven, a car, a mower', () => {
  expect(guarded({ oven: ['target_temperature'] })).toEqual([{ deviceId: 'oven', name: 'Oven' }]);
  expect(guarded({ [cars.tesla.id]: ['target_temperature'] })).toEqual([{ deviceId: cars.tesla.id, name: cars.tesla.name }]);
  expect(guarded({ mower: ['mower_state'] })).toEqual([{ deviceId: 'mower', name: 'Grasmaaier' }]);
});

test('in doubt it is guarded: a device the page does not know, a state it does not have, cannot set, or none at all', () => {
  expect(guarded({ gone: ['onoff'] })).toEqual([{ deviceId: 'gone', name: null }]);
  expect(guarded({ ceiling: ['onoff', 'light_hue'] })).toEqual([{ deviceId: 'ceiling', name: 'Plafond' }]);
  expect(guarded({ thermo: ['measure_temperature'] })).toEqual([{ deviceId: 'thermo', name: 'Thermometer' }]);
  expect(guarded({ reading: [] })).toEqual([{ deviceId: 'reading', name: 'Leeslamp' }]);
});

test('a mood whose devices cannot be read is guarded, by a device nobody can name', () => {
  expect(guarded(null)).toEqual([{ deviceId: '', name: null }]);
});

test('a mood without devices sets nothing, and is no danger', () => {
  expect(guarded({})).toEqual([]);
});
