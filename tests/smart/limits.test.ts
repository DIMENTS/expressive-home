import { expect, test } from 'vitest';
import type { DeviceTileSpec } from '../../src/dashboard/types';
import { limitLevels } from '../../src/smart/limits';
import { cap, device } from '../helpers/build';

const sensor: DeviceTileSpec = { kind: 'sensor', id: 't-1', deviceId: 'f', size: 'single', capabilityId: 'measure_temperature', showCapabilityTitle: false };
const freezer = (value: number | null, extra = {}) => device({ id: 'f', caps: [cap('measure_temperature', { value, units: '°C' })], ...extra });
const limits = { measure_temperature: { warn: { above: -15 }, alarm: { above: -12, below: -30 } } };

test('alarm goes before attention, past either side', () => {
  expect(limitLevels(sensor, freezer(-18), limits)).toEqual({ measure_temperature: null });
  expect(limitLevels(sensor, freezer(-14), limits)).toEqual({ measure_temperature: 'warn' });
  expect(limitLevels(sensor, freezer(-11), limits)).toEqual({ measure_temperature: 'alarm' });
  expect(limitLevels(sensor, freezer(-31), limits)).toEqual({ measure_temperature: 'alarm' });
  expect(limitLevels(sensor, freezer(-12), limits)).toEqual({ measure_temperature: 'warn' });
});

test('no number, an unavailable device or no device: no colour', () => {
  expect(limitLevels(sensor, freezer(null), limits)).toEqual({ measure_temperature: null });
  expect(limitLevels(sensor, freezer(-5, { available: false }), limits)).toEqual({ measure_temperature: null });
  expect(limitLevels(sensor, undefined, limits)).toEqual({ measure_temperature: null });
  expect(limitLevels(sensor, freezer(-5), undefined)).toEqual({});
});

test('a tank by its level in percent, also when worked out from what is in it', () => {
  const tank: DeviceTileSpec = { kind: 'tank', id: 't-2', deviceId: 'w', size: 'single', levelCapabilityId: null, volumeCapabilityId: 'volume', capacityCapabilityId: 'capacity' };
  const water = device({ id: 'w', caps: [cap('volume', { value: 9 }), cap('capacity', { value: 100 })] });
  expect(limitLevels(tank, water, { level: { warn: { below: 25 }, alarm: { below: 10 } } })).toEqual({ level: 'alarm' });
  expect(limitLevels(tank, water, { level: { warn: { below: 25 } } })).toEqual({ level: 'warn' });
});

test('a multi-value tile per value, of 0 to 1 in percent', () => {
  const multi: DeviceTileSpec = { kind: 'multi', id: 't-3', deviceId: 'a', size: 'wide', capabilityIds: ['measure_co2', 'measure_humidity'] };
  const air = device({ id: 'a', caps: [cap('measure_co2', { value: 1040 }), cap('measure_humidity', { value: 0.75, min: 0, max: 1 })] });
  expect(limitLevels(multi, air, { measure_co2: { warn: { above: 1000 } }, measure_humidity: { alarm: { above: 70 } } })).toEqual({ measure_co2: 'warn', measure_humidity: 'alarm' });
});
