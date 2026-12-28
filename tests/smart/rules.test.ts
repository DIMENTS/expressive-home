import { expect, test } from 'vitest';
import type { ShowRule } from '../../src/dashboard/types';
import { holds, shownValue } from '../../src/smart/rules';
import { cap, device } from '../helpers/build';

const ref = (deviceId: string, capabilityId: string) => ({ deviceId, capabilityId });
const air = device({ id: 'air', caps: [
  cap('measure_co2', { value: 1040, units: 'ppm' }), cap('measure_humidity', { value: 0.62, min: 0, max: 1 }),
  cap('alarm_contact', { type: 'boolean', value: true }), cap('operational_state', { type: 'enum', value: 'done', options: [{ id: 'done', title: 'Klaar' }] }),
  cap('measure_temperature', { value: null }),
] });
const devices = { air, away: { ...air, id: 'away', available: false } };
const check = (rule: ShowRule, self: Parameters<typeof holds>[2] = null): boolean => holds(rule, devices, self);

test('a yes or no, a number and a choice', () => {
  expect(check({ value: ref('air', 'alarm_contact'), is: true })).toBe(true);
  expect(check({ value: ref('air', 'alarm_contact'), is: false })).toBe(false);
  expect(check({ value: ref('air', 'measure_co2'), above: 1000 })).toBe(true);
  expect(check({ value: ref('air', 'measure_co2'), above: 1040 })).toBe(false);
  expect(check({ value: ref('air', 'measure_co2'), below: 1040 })).toBe(false);
  expect(check({ value: ref('air', 'measure_co2'), below: 1041 })).toBe(true);
  expect(check({ value: ref('air', 'operational_state'), oneOf: ['running', 'done'] })).toBe(true);
  expect(check({ value: ref('air', 'operational_state'), oneOf: ['running'] })).toBe(false);
});

test('between counts both ends', () => {
  expect(check({ value: ref('air', 'measure_co2'), above: 1040, below: 1040 })).toBe(true);
  expect(check({ value: ref('air', 'measure_co2'), above: 1000, below: 1039 })).toBe(false);
  expect(check({ value: ref('air', 'measure_co2'), above: 1041, below: 2000 })).toBe(false);
});

test('a value of 0 to 1 counts in percent, as the dashboard shows it', () => {
  expect(shownValue(air.capabilities['measure_humidity'])).toBeCloseTo(62);
  expect(check({ value: ref('air', 'measure_humidity'), above: 60 })).toBe(true);
  expect(check({ value: ref('air', 'measure_humidity'), above: 70 })).toBe(false);
});

test('doubt is showing: gone, unavailable, never read, empty, or of another kind', () => {
  for (const rule of [
    { value: ref('nobody', 'measure_co2'), above: 5000 }, { value: ref('away', 'measure_co2'), above: 5000 },
    { value: ref('air', 'measure_nothing'), above: 5000 }, { value: ref('air', 'measure_temperature'), above: 5000 },
    { value: ref('air', 'measure_co2'), is: true }, { value: ref('air', 'measure_co2'), oneOf: ['x'] }, { value: ref('air', 'alarm_contact'), above: 5 },
  ] as ShowRule[]) expect([rule, check(rule)]).toEqual([rule, true]);
});

test('the tile itself: busy is on or in alarm, alarm is red; unavailable is doubt', () => {
  expect([check({ self: 'active' }, 'on'), check({ self: 'active' }, 'danger'), check({ self: 'active' }, 'off'), check({ self: 'active' }, 'neutral')]).toEqual([true, true, false, false]);
  expect([check({ self: 'alarm' }, 'danger'), check({ self: 'alarm' }, 'on'), check({ self: 'alarm' }, 'warn')]).toEqual([true, false, false]);
  expect([check({ self: 'active' }, 'unavailable'), check({ self: 'alarm' }, 'unavailable'), check({ self: 'alarm' }, null)]).toEqual([true, true, true]);
});
