import { expect, test } from 'vitest';
import { across, dateLine, dateText, dayText, fileSize, formatDuration, formatValue, greetingKey, joinValue, timeText } from '../../src/i18n/format';
import { createTranslate, t } from '../../src/i18n';
import type { Capability } from '../../src/homey/types';
import { cap } from '../helpers/build';

const num = (value: unknown, extra: Partial<Capability> = {}) => cap('x', { value: value as never, ...extra });

test.each([
  [num(45.37, { units: 'W', decimals: 2 }), 'tile', '45 W'], [num(45.37, { units: 'W', decimals: 2 }), 'full', '45,37 W'],
  [num(1234, { units: 'W', decimals: 2 }), 'tile', '1,2 kW'], [num(52.25, { units: '%', decimals: 2 }), 'tile', '52%'],
  [num(20.5, { units: '°C', decimals: 1 }), 'tile', '20,5 °C'], [num(13.8, { units: 'V', decimals: 2 }), 'tile', '13,8 V'], [num(13.8, { units: 'V', decimals: 2 }), 'full', '13,8 V'],
  [num(0.8, { units: '%', min: 0, max: 1, decimals: 2 }), 'tile', '80%'], [num(0.65, { min: 0, max: 1 }), 'full', '65%'],
  [num(182.4, { units: 'Mbit/s', decimals: 1 }), 'tile', '182 Mbit/s'], [num(12), 'tile', '12'], [num(null), 'tile', '–'],
  [num('kapot'), 'tile', '–'], [num(Number.NaN), 'tile', '–'],
  [cap('onoff', { type: 'boolean', value: true }), 'tile', 'Aan'], [cap('alarm_x', { type: 'boolean', value: false }), 'full', 'Nee'],
  [cap('alarm_contact', { type: 'boolean', value: true, titleTrue: 'Open', titleFalse: 'Dicht' }), 'tile', 'Open'],
  [cap('mode', { type: 'enum', value: 'a', options: [{ id: 'a', title: 'Automatisch' }] }), 'tile', 'Automatisch'],
  [cap('mode', { type: 'enum', value: 'zz', options: [] }), 'tile', 'zz'], [undefined, 'tile', '–'],
] as const)('formatValue %#', (capability, mode, text) => { expect(joinValue(formatValue(capability, mode, t))).toBe(text); });

test.each([
  // extra cases around the rules for values
  [num(2.5, { units: 'W', decimals: 2 }), 'full', '2,5 W'], [num(2.5, { units: 'W' }), 'tile', '3 W'],
  [num(-226, { units: 'W' }), 'tile', '-226 W'], [num(-1500, { units: 'W' }), 'full', '-1,5 kW'],
  [num(0.123, { units: 'kWh', decimals: 3 }), 'full', '0,123 kWh'], [num(0.123, { units: 'kWh', decimals: 3 }), 'tile', '0,1 kWh'],
  [num(7.25), 'full', '7,3'], [num(150.6), 'full', '151'], [num(12, { units: '' }), 'tile', '12'],
  [cap('onoff.1', { type: 'boolean', value: false }), 'tile', 'Uit'], [cap('x', { type: 'boolean', value: null }), 'tile', '–'],
  [cap('x', { type: 'string', value: '' }), 'tile', '–'], [cap('x', { type: 'string', value: 'Online' }), 'tile', 'Online'],
  [cap('alarm_contact', { type: 'boolean', value: false, titleTrue: 'Open', titleFalse: 'Dicht' }), 'tile', 'Dicht'],
  [cap('x', { type: 'number', value: true }), 'tile', 'Ja'],
] as const)('formatValue edge %#', (capability, mode, text) => { expect(joinValue(formatValue(capability, mode, t))).toBe(text); });

test('the unit stays apart from the number', () => {
  expect(formatValue(num(45.37, { units: 'W', decimals: 2 }), 'tile', t)).toEqual({ text: '45', unit: 'W' });
  expect(formatValue(num(null, { units: 'W' }), 'tile', t)).toEqual({ text: '–', unit: '' });
});

test.each([[3124, '2 dagen en 4 uur'], [1440, '1 dag'], [61, '1 uur en 1 minuut'], [45, '45 minuten'], [0, 'minder dan een minuut'], [-5, ''], [Number.NaN, '']])(
  'formatDuration %d', (m, text) => { expect(formatDuration(m, t)).toBe(text); });

test.each([[1, '1 minuut'], [0.5, 'minder dan een minuut'], [120, '2 uur'], [1441, '1 dag'], [1500, '1 dag en 1 uur'], [Number.POSITIVE_INFINITY, '']])(
  'formatDuration edge %d', (m, text) => { expect(formatDuration(m, t)).toBe(text); });

test.each([[0, 'greeting.night'], [5, 'greeting.night'], [6, 'greeting.morning'], [11, 'greeting.morning'], [12, 'greeting.afternoon'], [17, 'greeting.afternoon'], [18, 'greeting.evening'], [23, 'greeting.evening']])(
  'greeting at %d h', (h, key) => { expect(greetingKey(new Date(2026, 10, 22, h, 0))).toBe(key); });

test('dateLine', () => {
  expect(dateLine(new Date(2026, 10, 22, 14, 32), t)).toBe('Zondag 22 november · 14:32');
  expect(dateLine(new Date(2026, 0, 5, 9, 5), t)).toBe('Maandag 5 januari · 09:05');
  expect(dateLine(new Date(2026, 10, 22, 14, 32), createTranslate('nl'))).toBe('Zondag 22 november · 14:32');
  expect(dateLine(new Date(2026, 10, 22, 14, 32), createTranslate('en'))).toBe('Sunday 22 November · 14:32');
  expect(dateLine(new Date(2026, 0, 5, 21, 5), createTranslate('en'))).toBe('Monday 5 January · 21:05');
});

test('text where a number belongs shows a dash', () => {
  expect(formatValue(cap('x', { type: 'number', value: 'abc' as never }), 'tile', t).text).toBe('–');
  expect(formatValue(cap('x', { type: 'number', value: 'abc' as never }), 'full', t).text).toBe('–');
  // A text capability keeps its own text.
  expect(formatValue(cap('x', { type: 'string', value: 'abc' }), 'tile', t).text).toBe('abc');
});
test('a value that rounds to zero has no minus sign', () => {
  expect(joinValue(formatValue(cap('x', { type: 'number', units: 'W', value: -0.3 }), 'tile', t))).toBe('0 W');
  expect(joinValue(formatValue(cap('x', { type: 'number', units: '°C', decimals: 1, value: -0.04 }), 'full', t))).toBe('0 °C');
  expect(joinValue(formatValue(cap('x', { type: 'number', units: '°C', decimals: 1, value: -0.06 }), 'full', t))).toBe('-0,1 °C');
});
test('the kW threshold is decided after rounding', () => {
  expect(joinValue(formatValue(cap('x', { type: 'number', units: 'W', value: 999.6 }), 'tile', t))).toBe('1 kW');
  expect(joinValue(formatValue(cap('x', { type: 'number', units: 'W', value: 999.4 }), 'tile', t))).toBe('999 W');
  expect(joinValue(formatValue(cap('x', { type: 'number', units: 'W', decimals: 2, value: 999.996 }), 'full', t))).toBe('1 kW');
  expect(joinValue(formatValue(cap('x', { type: 'number', units: 'W', decimals: 2, value: 999.99 }), 'full', t))).toBe('999,99 W');
  expect(joinValue(formatValue(cap('x', { type: 'number', units: 'W', value: -1234 }), 'tile', t))).toBe('-1,2 kW');
});

test('numbers follow the locale', () => {
  expect(joinValue(formatValue(cap('x', { type: 'number', units: '°C', decimals: 1, value: 20.5 }), 'tile', createTranslate('en')))).toBe('20.5 °C');
  expect(formatValue(cap('x', { type: 'number', decimals: 0, value: 1204 }), 'full', createTranslate('en')).text).toBe('1,204');
  expect(formatValue(cap('x', { type: 'number', decimals: 0, value: 1204 }), 'full', createTranslate('nl')).text).toBe('1.204');
  expect(joinValue(formatValue(cap('x', { type: 'number', units: 'W', value: 1234 }), 'tile', createTranslate('en')))).toBe('1.2 kW');
});

test('durations in English count hours in the plural too', () => {
  const english = createTranslate('en');
  expect(formatDuration(3124, english)).toBe('2 days and 4 hours');
  expect(formatDuration(61, english)).toBe('1 hour and 1 minute');
  expect(formatDuration(0.5, english)).toBe('less than a minute');
  expect(formatDuration(3124, t)).toBe('2 dagen en 4 uur');
});

test('the day and the time by themselves', () => {
  const en = createTranslate('en');
  expect([dayText(new Date(2026, 10, 23, 0, 5), t), timeText(new Date(2026, 10, 23, 0, 5), t)]).toEqual(['Maandag 23 november', '00:05']);
  expect([dayText(new Date(2026, 10, 23, 20, 41), en), timeText(new Date(2026, 10, 23, 20, 41), en)]).toEqual(['Monday 23 November', '20:41']);
});

test('the date without the day of the week', () => {
  expect([dateText(new Date(2026, 11, 6, 22, 15), t), dateText(new Date(2026, 11, 6, 22, 15), createTranslate('en'))]).toEqual(['6 december', '6 December']);
});

test('with a number of decimals a value shows exactly that many, also as a percentage and after it became kW', () => {
  const watts = (value: number) => num(value, { units: 'W', decimals: 2 });
  const warm = num(11.43, { units: '°C', decimals: 2 });
  expect(formatValue(watts(1840), 'tile', t, 2)).toEqual({ text: '1,84', unit: 'kW' });
  expect(formatValue(watts(1840), 'tile', t, 0)).toEqual({ text: '2', unit: 'kW' });
  expect(formatValue(watts(1840), 'tile', t, 3)).toEqual({ text: '1,840', unit: 'kW' });
  expect([0, 1, 2].map((places) => joinValue(formatValue(watts(999.6), 'tile', t, places)))).toEqual(['1 kW', '999,6 W', '999,60 W']);
  expect([0, 1, 2, 3].map((places) => formatValue(warm, 'tile', t, places).text)).toEqual(['11', '11,4', '11,43', '11,430']);
  expect(formatValue(num(0.8, { min: 0, max: 1, decimals: 2 }), 'tile', t, 1)).toEqual({ text: '80,0', unit: '%' });
  // the number asked for wins over how precise the window of the device is
  expect(formatValue(warm, 'full', t, 0).text).toBe('11');
  expect(formatValue(watts(1840), 'tile', createTranslate('en'), 2).text).toBe('1.84');
});

test('a number of decimals leaves words, a dash and zero as they are', () => {
  expect(joinValue(formatValue(cap('onoff', { type: 'boolean', value: true }), 'tile', t, 2))).toBe('Aan');
  expect(joinValue(formatValue(cap('mode', { type: 'enum', value: 'a', options: [{ id: 'a', title: 'Automatisch' }] }), 'tile', t, 2))).toBe('Automatisch');
  expect(joinValue(formatValue(num(null, { units: 'W' }), 'tile', t, 2))).toBe('–');
  expect(joinValue(formatValue(num(-0.3, { units: 'W' }), 'tile', t, 0))).toBe('0 W');
  expect(joinValue(formatValue(num(-0.04, { units: '°C' }), 'tile', t, 1))).toBe('0,0 °C');
});

test('without a number of decimals nothing changes', () => {
  const values = [
    num(1840, { units: 'W', decimals: 2 }), num(999.6, { units: 'W' }), num(45.37, { units: 'W', decimals: 2 }), num(11.43, { units: '°C', decimals: 2 }), num(20, { units: '°C', decimals: 1 }),
    num(0.8, { min: 0, max: 1, decimals: 2 }), num(0.655, { min: 0, max: 1, decimals: 3 }), num(76.4, { units: '%', decimals: 1 }), num(1013.25, { units: 'mbar', decimals: 2 }), num(7.25), num(null),
  ];
  expect(values.map((value) => [joinValue(formatValue(value, 'tile', t)), joinValue(formatValue(value, 'full', t))])).toEqual([
    ['1,8 kW', '1,8 kW'], ['1 kW', '1 kW'], ['45 W', '45,37 W'], ['11,4 °C', '11,43 °C'], ['20 °C', '20 °C'],
    ['80%', '80%'], ['66%', '65,5%'], ['76%', '76,4%'], ['1.013 mbar', '1.013,25 mbar'], ['7,3', '7,3'], ['–', '–'],
  ]);
  expect(values.map((value) => formatValue(value, 'tile', t, undefined))).toEqual(values.map((value) => formatValue(value, 'tile', t)));
});

test('how large a file is: whole kilobytes, and from a megabyte on with at most one decimal', () => {
  const kB = 1024;
  const sizes = [0, 1, 500, 900, 386.4 * kB, 999 * kB, 1023.4 * kB, 1023.6 * kB, 1024 * kB, 1100 * kB, 6.13 * kB * kB, 49.96 * kB * kB, 50 * kB * kB];
  expect(sizes.map((bytes) => fileSize(bytes, t))).toEqual(['0 kB', '1 kB', '1 kB', '1 kB', '386 kB', '999 kB', '1.023 kB', '1 MB', '1 MB', '1,1 MB', '6,1 MB', '50 MB', '50 MB']);
  expect([fileSize(6.13 * kB * kB, createTranslate('en')), fileSize(1023 * kB, createTranslate('en'))]).toEqual(['6.1 MB', '1,023 kB']);
});

test('how wide and how high stay together on one line', () => {
  expect(across(1920, 1440)).toBe('1920\u00a0×\u00a01440');
});

test('more than there is room for leaves nothing, never less than that', () => {
  expect([fileSize(-1, t), fileSize(-5_000_000, t)]).toEqual(['0 kB', '0 kB']);
});

test.each([
  // money is told to the cent, and a price per unit to a tenth of one: with one decimal, 0.21 and 0.24 would be the same price
  [num(0.2345, { units: '€/kWh' }), 'tile', '0,235 €/kWh'], [num(0.2345, { units: '€/kWh' }), 'full', '0,235 €/kWh'],
  [num(0.2, { units: '€/kWh' }), 'tile', '0,200 €/kWh'], [num(-0.0123, { units: 'EUR / kWh' }), 'tile', '-0,012 EUR / kWh'],
  [num(0.23456, { units: '€/kWh', decimals: 5 }), 'tile', '0,235 €/kWh'], [num(0.23456, { units: '€/kWh', decimals: 5 }), 'full', '0,23456 €/kWh'],
  [num(0.2345, { units: '€/kWh', decimals: 2 }), 'tile', '0,23 €/kWh'], [num(1.5, { units: '€' }), 'tile', '1,50 €'], [num(1.5, { units: '€' }), 'full', '1,50 €'],
  [num(0.23456, { units: '€', decimals: 4 }), 'tile', '0,235 €'], [num(12.5, { units: 'kr', decimals: 0 }), 'tile', '13 kr'],
  [num(123.45, { units: '€' }), 'tile', '123 €'], [num(123.45, { units: '€' }), 'full', '123,45 €'],
  // no money, however much it looks like it
  [num(23.456, { units: 'ct/kWh' }), 'tile', '23,5 ct/kWh'], [num(0.234, { units: 'krpm' }), 'tile', '0,2 krpm'], [num(0.234), 'tile', '0,2'],
] as const)('money %#', (capability, mode, text) => { expect(joinValue(formatValue(capability, mode, t))).toBe(text); });

test('somebody chose how many decimals a value has: exactly that many, everywhere, unless a text asks for others', () => {
  const chosen = num(0.23, { decimals: 1, places: 3 });
  expect([formatValue(chosen, 'tile', t).text, formatValue(chosen, 'full', t).text, formatValue(chosen, 'tile', t, 1).text]).toEqual(['0,230', '0,230', '0,2']);
  expect(formatValue(num(20.6, { units: '°C', decimals: 1, places: 0 }), 'tile', t).text).toBe('21');
  expect(joinValue(formatValue(num(1234, { units: 'W', places: 2 }), 'tile', t))).toBe('1,23 kW');
  expect(joinValue(formatValue(num(0.8054, { min: 0, max: 1, places: 1 }), 'tile', t))).toBe('80,5%');
  expect(formatValue(num(150.25, { units: '€', places: 2 }), 'tile', t).text).toBe('150,25');
  expect(formatValue(cap('onoff', { type: 'boolean', value: true, places: 2 }), 'tile', t).text).toBe('Aan');
});
