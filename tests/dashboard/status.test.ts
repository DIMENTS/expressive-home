import { expect, test } from 'vitest';
import { cap, device } from '../helpers/build';
import { alarmLabels, statusLabels } from '../../src/dashboard/status';

const alarm = (id: string, on: boolean) => device({ id, name: id, caps: [cap('alarm_generic', { type: 'boolean', value: on })] });

test('the route label is always first', () => {
  expect(statusLabels([], null)).toEqual([{ kind: 'route', route: null }]);
  expect(statusLabels([alarm('a', false)], 'local')).toEqual([{ kind: 'route', route: 'local' }]);
});
test('at most three alarms, the rest is counted', () => {
  const labels = statusLabels(['a', 'b', 'c', 'd', 'e'].map((id) => alarm(id, true)), 'cloud');
  expect(labels).toEqual([
    { kind: 'route', route: 'cloud' },
    { kind: 'alarm', deviceId: 'a', capabilityId: 'alarm_generic' },
    { kind: 'alarm', deviceId: 'b', capabilityId: 'alarm_generic' },
    { kind: 'alarm', deviceId: 'c', capabilityId: 'alarm_generic' },
    { kind: 'more', count: 2 },
  ]);
});

test('an alarm of a limit counts as an alarm, after those of devices; attention does not count', () => {
  const limits = [
    { id: 'limit:fr/t', deviceId: 'fr', level: 'alarm' as const, name: 'Vriezer', what: 'boven -12 °C', full: 'Temperatuur boven -12 °C' },
    { id: 'limit:k/t', deviceId: 'k', level: 'warn' as const, name: 'Kelder', what: 'boven 18 °C', full: 'Temperatuur boven 18 °C' },
  ];
  expect(statusLabels(['a', 'b', 'c'].map((id) => alarm(id, true)), 'local', 'nl', limits)).toEqual([
    { kind: 'route', route: 'local' },
    { kind: 'alarm', deviceId: 'a', capabilityId: 'alarm_generic' },
    { kind: 'alarm', deviceId: 'b', capabilityId: 'alarm_generic' },
    { kind: 'alarm', deviceId: 'c', capabilityId: 'alarm_generic' },
    { kind: 'more', count: 1 },
  ]);
  expect(statusLabels([], 'local', 'nl', limits)).toEqual([{ kind: 'route', route: 'local' }, { kind: 'limit', deviceId: 'fr', name: 'Vriezer', what: 'boven -12 °C' }]);
});

test('only danger alarms become header labels', () => {
  const sensor = device({ id: 'm', name: 'Melder', caps: [cap('alarm_motion', { type: 'boolean', value: true }), cap('alarm_generic', { type: 'boolean', value: true }), cap('alarm_power.mains', { type: 'boolean', value: true })] });
  expect(statusLabels([sensor], 'local')).toEqual([{ kind: 'route', route: 'local' }, { kind: 'alarm', deviceId: 'm', capabilityId: 'alarm_generic' }]);
});

test('all alarms, for where there is room for every one of them', () => {
  const limits = [
    { id: 'limit:fr/t', deviceId: 'fr', level: 'alarm' as const, name: 'Vriezer', what: 'boven -12 °C', full: 'Temperatuur boven -12 °C' },
    { id: 'limit:k/t', deviceId: 'k', level: 'warn' as const, name: 'Kelder', what: 'boven 18 °C', full: 'Temperatuur boven 18 °C' },
  ];
  expect(alarmLabels(['d', 'b', 'c', 'a'].map((id) => alarm(id, true)), 'nl', limits)).toEqual([
    ...['a', 'b', 'c', 'd'].map((deviceId) => ({ kind: 'alarm', deviceId, capabilityId: 'alarm_generic' })),
    { kind: 'limit', deviceId: 'fr', name: 'Vriezer', what: 'boven -12 °C' },
  ]);
});
