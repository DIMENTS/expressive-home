import { expect, test } from 'vitest';
import type { ShowRule } from '../../src/dashboard/types';
import { createTranslate, t } from '../../src/i18n';
import { ruleText } from '../../src/smart/describe';
import { cap, device } from '../helpers/build';

const ref = (deviceId: string, capabilityId: string) => ({ deviceId, capabilityId });
const air = device({ id: 'air', name: 'Luchtkwaliteit', caps: [
  cap('measure_co2', { title: 'CO₂', units: 'ppm', value: 900 }), cap('measure_humidity', { title: 'Luchtvochtigheid', min: 0, max: 1, value: 0.5 }),
  cap('alarm_contact', { title: 'Contact', type: 'boolean', titleTrue: 'Open', titleFalse: 'Dicht', value: false }),
  cap('operational_state', { title: 'Programma', type: 'enum', options: [{ id: 'done', title: 'Klaar' }, { id: 'run', title: 'Bezig' }], value: 'run' }),
] });
const devices = { air };
const text = (rule: ShowRule, own: string | null = 'air', translate = t) => ruleText(rule, translate, devices, {}, own);

test('a condition in a few words, the own device by its value alone', () => {
  expect(text({ self: 'active' })).toBe('alleen als aan');
  expect(text({ self: 'alarm' })).toBe('alleen bij alarm');
  expect(text({ value: ref('air', 'measure_co2'), above: 1000 })).toBe('alleen als CO₂ boven 1.000 ppm');
  expect(text({ value: ref('air', 'measure_humidity'), below: 30 })).toBe('alleen als Luchtvochtigheid onder 30%');
  expect(text({ value: ref('air', 'measure_co2'), above: 400, below: 1000 })).toBe('alleen als CO₂ tussen 400 ppm en 1.000 ppm');
  expect(text({ value: ref('air', 'alarm_contact'), is: true })).toBe('alleen als Contact: Open');
  expect(text({ value: ref('air', 'operational_state'), oneOf: ['done', 'run'] })).toBe('alleen als Programma: Klaar of Bezig');
});

test('another device by its name and value; a gone one by what was known of it', () => {
  expect(text({ value: ref('air', 'alarm_contact'), is: false }, 'lamp')).toBe('alleen als Luchtkwaliteit · Contact: Dicht');
  expect(ruleText({ value: ref('raam', 'alarm_contact'), is: true }, t, devices, { raam: 'Raam', 'raam/alarm_contact': 'Contact' }, null)).toBe('alleen als Raam (weg) · Contact: Ja');
  expect(ruleText({ value: ref('raam', 'x'), above: 5 }, t, devices, {}, null)).toBe('alleen als raam (weg) · x boven 5');
});

test('in English', () => {
  expect(text({ value: ref('air', 'measure_co2'), above: 1000 }, 'air', createTranslate('en'))).toBe('only when CO₂ is above 1,000 ppm');
});
