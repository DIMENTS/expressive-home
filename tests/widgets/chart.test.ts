import { expect, test } from 'vitest';
import { CHART_PERIODS, chartChoice, chartRoom, chartSettings, sameUnits, shownValues, valueId } from '../../src/widgets/chart';
import type { HistorySource } from '../../src/homey/client';
import { cap, device } from '../helpers/build';
import { builtInSettings } from '../../src/widgets/settings';
import { createTranslate, t } from '../../src/i18n';

test('what a chart shows: its values as device and value, at most four, the period, the form and taller', () => {
  expect(chartChoice({})).toEqual({ values: [], period: 'last24Hours', form: 'apart', taller: false });
  expect(chartChoice({ values: 'd1/measure_temperature,d2/measure_temperature.inside', period: 'lastHour', form: 'together', taller: true })).toEqual({
    values: [{ deviceId: 'd1', capabilityId: 'measure_temperature' }, { deviceId: 'd2', capabilityId: 'measure_temperature.inside' }],
    period: 'lastHour', form: 'together', taller: true,
  });
  // broken ones are left out; never more than four
  expect(chartChoice({ values: 'nodevice,/x,y/,a/b,c/d,e/f,g/h,i/j' }).values.map(valueId)).toEqual(['a/b', 'c/d', 'e/f', 'g/h']);
  expect(chartChoice({ period: 'year', form: 'other', taller: 'yes' })).toMatchObject({ period: 'last24Hours', form: 'apart', taller: false });
  expect(CHART_PERIODS).toEqual(['lastHour', 'last24Hours', 'last7Days', 'last31Days']);
});

test('how many values fit: narrow one, wide two, taller four, compact at most two', () => {
  expect(chartRoom({ wide: false, taller: false, compact: false })).toBe(1);
  expect(chartRoom({ wide: true, taller: false, compact: false })).toBe(2);
  expect(chartRoom({ wide: true, taller: true, compact: false })).toBe(4);
  expect(chartRoom({ wide: true, taller: true, compact: true })).toBe(2);
  expect(chartRoom({ wide: false, taller: false, compact: true })).toBe(1);
});

test('together only with the same unit', () => {
  expect(sameUnits(['°C', '°C'])).toBe(true);
  expect(sameUnits(['°C'])).toBe(true);
  expect(sameUnits(['°C', '%'])).toBe(false);
  expect(sameUnits([null, null])).toBe(true);
  expect(sameUnits([])).toBe(true);
});

test('its settings: the values, the period, the form and taller, in both languages', () => {
  expect(builtInSettings('chart', t)).toEqual([
    { id: 'values', type: 'values', title: 'Waarden', none: 'Nog geen waarden met geschiedenis.' },
    { id: 'period', type: 'dropdown', title: 'Periode', default: 'last24Hours', values: [{ id: 'lastHour', title: 'Uur' }, { id: 'last24Hours', title: 'Dag' }, { id: 'last7Days', title: 'Week' }, { id: 'last31Days', title: 'Maand' }] },
    { id: 'form', type: 'dropdown', title: 'Vorm', default: 'apart', values: [{ id: 'apart', title: 'Onder elkaar' }, { id: 'together', title: 'Samen' }] },
    { id: 'taller', type: 'checkbox', title: 'Hoger (breed)', default: false },
  ]);
  expect(builtInSettings('chart', createTranslate('en')).map((def) => def.title)).toEqual(['Values', 'Period', 'Layout', 'Taller (wide)']);
});

test('what a chart shows of its choice: what is still there and has history, as many as fit, by the name of its device', () => {
  const temperature = (id: string, name: string) => device({ id, name, caps: [cap('measure_temperature', { title: 'Temperatuur', units: '°C' })] });
  const station = device({ id: 'c', name: 'Weerstation', caps: [
    cap('measure_temperature', { title: 'Temperatuur', units: '°C' }), cap('measure_humidity', { title: 'Luchtvochtigheid', units: '%' }),
    cap('alarm_motion', { type: 'boolean', title: 'Beweging' }),
  ] });
  const devices = [temperature('a', 'Woonkamer'), temperature('b', 'Slaapkamer'), station];
  const get = (id: string) => devices.find((one) => one.id === id);
  const log = (deviceId: string, capabilityId: string, kind: HistorySource['kind'] = 'device'): HistorySource => ({ log: `${kind}:${deviceId}:${capabilityId}`, kind, type: 'number', deviceId, capabilityId });
  const sources = [log('a', 'measure_temperature', 'recorded'), log('a', 'measure_temperature'), log('c', 'measure_temperature'), log('c', 'measure_humidity')];
  const refs = ['gone/measure_temperature', 'a/measure_temperature', 'b/measure_temperature', 'c/measure_temperature', 'c/measure_humidity', 'c/alarm_motion', 'a/nothing']
    .map((id) => chartChoice({ values: id }).values[0]!);
  // before the logs are known: everything that is still there and has numbers
  expect(shownValues(refs, get, null, 4, t).map((value) => value.name)).toEqual(['Woonkamer', 'Slaapkamer', 'Weerstation · Temperatuur', 'Weerstation · Luchtvochtigheid']);
  // once known, only what has history; the room left goes to the next
  expect(shownValues(refs, get, sources, 2, t).map((value) => value.name)).toEqual(['Woonkamer', 'Weerstation · Temperatuur']);
  expect(shownValues(refs, get, sources, 1, t)[0]!.source).toEqual(sources[1]);
  expect(shownValues(refs, get, null, 1, t)[0]!.source).toBeNull();
  expect(shownValues(refs, get, [], 4, t)).toEqual([]);
  // a device without a name still has one
  expect(shownValues([{ deviceId: 'x', capabilityId: 'measure_power' }], () => device({ id: 'x', name: ' ', caps: [cap('measure_power')] }), null, 1, t)[0]!.name).toBe('Naamloos apparaat');
});

test('"Samen" can only be chosen with one unit; chosen before another unit came, the window says why it stands apart', () => {
  const defs = builtInSettings('chart', t);
  const form = (units: (string | null)[], chosen: 'apart' | 'together') => chartSettings(defs, units, chosen, t).find((def) => def.id === 'form')!;
  expect(form(['°C', '°C'], 'apart')).toEqual(defs.find((def) => def.id === 'form'));
  expect(form(['°C', '%'], 'apart').values).toEqual([{ id: 'apart', title: 'Onder elkaar' }, { id: 'together', title: 'Samen · Alleen met dezelfde eenheid', disabled: true }]);
  expect(form(['°C', '%'], 'apart').help).toBeUndefined();
  expect(form(['°C', '%'], 'together').help).toBe('Niet alle waarden hebben dezelfde eenheid; ze staan onder elkaar tot dat weer klopt.');
  // the other settings stay as they are
  expect(chartSettings(defs, ['°C', '%'], 'together', t).map((def) => def.id)).toEqual(['values', 'period', 'form', 'taller']);
});
