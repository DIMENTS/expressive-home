import { describe, expect, test } from 'vitest';
import type { Capability } from '../../src/homey/types';
import { createTranslate, type Translate } from '../../src/i18n';
import { formatClash, formatted, VALUE_FORMATS, type ValueFormat } from '../../src/value-text/format';
import type { ScopeValue } from '../../src/value-text/scope';
import { cap } from '../helpers/build';

const nl = createTranslate('nl');
const en = createTranslate('en');
const NOW = new Date('2026-11-24T19:08:00Z');

const ofCap = (id: string, partial: Partial<Capability>): ScopeValue => ({ kind: 'cap', cap: cap(id, partial) });
const power = (value: number): ScopeValue => ofCap('measure_power', { units: 'W', decimals: 2, value });
const POWER = power(1840);
const WARM = ofCap('measure_temperature', { units: '°C', decimals: 2, value: 11.43 });
const words = (text: string, since?: string | null): ScopeValue => ({ kind: 'words', text, ...(since === undefined ? {} : { since }) });
const write = (value: ScopeValue, formats: ValueFormat[] = [], t: Translate = nl) => formatted(value, formats, t, NOW);

test.each<[ValueFormat[], string, string, string, string]>([
  [[], '1,8 kW', '11,4 °C', '1.8 kW', '11.4 °C'],
  [['number'], '1,8', '11,4', '1.8', '11.4'],
  [['unit'], 'kW', '°C', 'kW', '°C'],
  [['full'], '1,8 kW', '11,43 °C', '1.8 kW', '11.43 °C'],
  [['0'], '2 kW', '11 °C', '2 kW', '11 °C'],
  [['1'], '1,8 kW', '11,4 °C', '1.8 kW', '11.4 °C'],
  [['2'], '1,84 kW', '11,43 °C', '1.84 kW', '11.43 °C'],
  [['3'], '1,840 kW', '11,430 °C', '1.840 kW', '11.430 °C'],
  [['upper'], '1,8 kW', '11,4 °C', '1.8 kW', '11.4 °C'],
  [['lower'], '1,8 kW', '11,4 °C', '1.8 kW', '11.4 °C'],
  [['1', 'number'], '1,8', '11,4', '1.8', '11.4'],
  [['number', '2'], '1,84', '11,43', '1.84', '11.43'],
  [['full', 'number'], '1,8', '11,43', '1.8', '11.43'],
  [['0', 'unit'], 'kW', '°C', 'kW', '°C'],
  [['unit', 'upper'], 'kW', '°C', 'kW', '°C'],
])('%j of a power and of a temperature, in Dutch and in English', (formats, ...expected) => {
  expect([write(POWER, formats), write(WARM, formats), write(POWER, formats, en), write(WARM, formats, en)]).toEqual(expected);
});

test('a number that is said in words is those words, until it is the number that is asked for', () => {
  const shut: ScopeValue = { kind: 'number', value: 0, shown: { text: '0', unit: '%' }, said: 'Dicht' };
  expect([[], ['full'], ['upper'], ['lower']].map((formats) => write(shut, formats as ValueFormat[]))).toEqual(['Dicht', 'Dicht', 'DICHT', 'dicht']);
  expect([['number'], ['unit'], ['0'], ['1'], ['full', 'number'], ['number', 'upper']].map((formats) => write(shut, formats as ValueFormat[]))).toEqual(['0', '%', '0%', '0,0%', '0', '0']);
});

test('a percentage has no space before its sign, and can have decimals', () => {
  const dim = ofCap('dim', { min: 0, max: 1, decimals: 2, value: 0.8 });
  expect([write(dim), write(dim, ['1']), write(dim, ['number']), write(dim, ['unit'])]).toEqual(['80%', '80,0%', '80', '%']);
});

test('the words of a value follow the hub, and have no unit', () => {
  const open = ofCap('alarm_contact', { type: 'boolean', value: true, titleTrue: 'Open', titleFalse: 'Dicht' });
  expect([write(open), write(open, ['number']), write(open, ['unit']), write(open, ['upper']), write(open, ['lower']), write(open, ['2'])]).toEqual(['Open', 'Open', '', 'OPEN', 'open', 'Open']);
  expect([write({ kind: 'truth', value: true }), write({ kind: 'truth', value: false }), write({ kind: 'truth', value: true }, ['upper'], en)]).toEqual(['Ja', 'Nee', 'YES']);
});

test('what is not known is a dash without a unit, and what is not there is nothing', () => {
  for (const value of [{ kind: 'unknown' }, { kind: 'missing' }, ofCap('measure_power', { units: 'W', value: null })] satisfies ScopeValue[]) {
    expect([write(value), write(value, ['number']), write(value, ['unit']), write(value, ['2']), write(value, ['upper'])], value.kind).toEqual(['–', '–', '', '–', '–']);
  }
  for (const formats of [[], ['number'], ['unit'], ['age'], ['upper']] satisfies ValueFormat[][]) expect(write({ kind: 'empty' }, formats), formats.join()).toBe('');
});

test('capitals and lower case change the words and never a unit', () => {
  expect(write(words('Aan · 80%'), ['upper'])).toBe('AAN · 80%');
  expect(write(words('Aan · 1,8 kW'), ['upper'])).toBe('AAN · 1,8 kW');
  expect(write(words('CO₂ · boven 1.000 ppm'), ['upper'])).toBe('CO₂ · BOVEN 1.000 ppm');
  expect(write(words('Laadt · 7,4 kW · 210 km'), ['upper'])).toBe('LAADT · 7,4 kW · 210 km');
  expect(write(words('Verwarmt · 20,5 °C'), ['lower'])).toBe('verwarmt · 20,5 °C');
  expect(write(words('Aan · 45 W'), ['lower'])).toBe('aan · 45 W');
  // a word after a number is no unit, also when it begins like one
  expect(write(words('Klaar over 12 minuten en 3 kwartier'), ['upper'])).toBe('KLAAR OVER 12 MINUTEN EN 3 KWARTIER');
  expect(write(words('Été'), ['upper'])).toBe('ÉTÉ');
});

describe('a number that belongs to no single value of a device', () => {
  const net = (value: number, text: string, unit: string): ScopeValue => ({ kind: 'number', value, shown: { text, unit } });

  test('is written as the dashboard writes it, and in parts', () => {
    const over = net(1234, '+1,2', 'kW');
    expect([write(over), write(over, ['number']), write(over, ['unit']), write(over, ['full'])]).toEqual(['+1,2 kW', '+1,2', 'kW', '+1,2 kW']);
    const four = net(4, '4', '');
    expect([write(four), write(four, ['number']), write(four, ['unit']), write(four, ['upper'])]).toEqual(['4', '4', '', '4']);
  });

  test('keeps its sign with a number of decimals', () => {
    expect([write(net(1234, '+1,2', 'kW'), ['2']), write(net(-1234, '−1,2', 'kW'), ['0']), write(net(-300, '−300', 'W'), ['1'])]).toEqual(['+1,23 kW', '−1 kW', '−300,0 W']);
    // the large unit follows from the decimals that are asked for, as everywhere
    expect([write(net(999.6, '+1', 'kW'), ['1']), write(net(999.6, '+1', 'kW'), ['0'])]).toEqual(['+999,6 W', '+1 kW']);
    expect(write(net(0, '0', 'W'), ['1'])).toBe('0,0 W');
  });

  test('takes its decimals in the unit it has', () => {
    expect([write(net(80, '80', '%'), ['1']), write(net(4, '4', ''), ['0']), write(net(3.456, '3,5', 'kW'), ['2'])]).toEqual(['80,0%', '4', '3,46 kW']);
  });
});

describe('how long ago it changed', () => {
  const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

  test('of a value of a device, of words and of a number', () => {
    const on = ofCap('onoff', { type: 'boolean', value: true, lastUpdated: ago(12) });
    expect([write(on, ['age']), write(on, ['age'], en), write(on, ['age', 'upper'])]).toEqual(['12 minuten', '12 minutes', '12 MINUTEN']);
    expect(write(words('Aan', ago(3124)), ['age'])).toBe('2 dagen en 4 uur');
    expect(write({ kind: 'number', value: 80, shown: { text: '80', unit: '' }, since: ago(61) }, ['age'])).toBe('1 uur en 1 minuut');
  });

  test('is a dash without a time, and never negative', () => {
    expect([write(words('Aan'), ['age']), write(words('Aan', null), ['age']), write(words('Aan', 'gisteren'), ['age']), write({ kind: 'unknown' }, ['age']), write({ kind: 'truth', value: true }, ['age'])]).toEqual(['–', '–', '–', '–', '–']);
    expect([write(words('Aan', ago(-30)), ['age']), write(words('Aan', ago(0)), ['age'])]).toEqual(['minder dan een minuut', 'minder dan een minuut']);
  });
});

describe('formats that do not go together', () => {
  test.each<[ValueFormat[]]>([[[]], [['number']], [['1', 'number']], [['number', '1']], [['full', 'unit']], [['2', 'upper']], [['age', 'upper']], [['lower', 'age']], [['number', '1', 'lower']]])('%j go together', (formats) => {
    expect(formatClash(formats)).toBeNull();
  });

  test.each<[ValueFormat[], [ValueFormat, ValueFormat]]>([
    [['number', 'unit'], ['number', 'unit']], [['full', '2'], ['full', '2']], [['0', '3'], ['0', '3']], [['upper', 'lower'], ['upper', 'lower']],
    [['number', 'number'], ['number', 'number']], [['age', 'number'], ['age', 'number']], [['1', 'age'], ['1', 'age']], [['age', 'full'], ['age', 'full']], [['age', 'age'], ['age', 'age']],
    [['number', '1', '2'], ['1', '2']],
  ])('%j do not', (formats, clash) => {
    expect(formatClash(formats)).toEqual(clash);
  });

  test('every format is known by its word', () => {
    expect([...VALUE_FORMATS]).toEqual(['number', 'unit', 'full', 'age', 'upper', 'lower', '0', '1', '2', '3']);
  });
});
