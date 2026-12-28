import { expect, test } from 'vitest';
import type { DeviceTileSpec, TileSpec } from '../../../src/dashboard/types';
import { createTranslate, t } from '../../../src/i18n';
import {
  draftOf, limitRows, numberText, parseNumber, ruleKind, ruleOfDraft, selfChoices, setLimit, tapChoices,
} from '../../../src/ui/model/smart-settings';
import { cap, device } from '../../helpers/build';

const ref = { deviceId: 'air', capabilityId: 'measure_co2' };
const co2 = cap('measure_co2', { title: 'CO₂', units: 'ppm', value: 1200 });
const contact = cap('alarm_contact', { type: 'boolean', title: 'Contact', value: false });
const program = cap('operational_state', { type: 'enum', title: 'Programma', value: 'done', options: [{ id: 'running', title: 'Bezig' }, { id: 'done', title: 'Klaar' }] });

test('a condition can look at a yes or no, a number or a choice that can be read', () => {
  expect([ruleKind(co2), ruleKind(contact), ruleKind(program)]).toEqual(['number', 'boolean', 'enum']);
  expect(ruleKind(cap('button', { type: 'boolean', getable: false, setable: true }))).toBeNull();
  expect(ruleKind(cap('label', { type: 'string', value: 'x' }))).toBeNull();
  expect(ruleKind(undefined)).toBeNull();
});

test('of the tile itself: active and alarm for a tile with a state, only alarm for one with limits, nothing else', () => {
  const lamp: TileSpec = { kind: 'light', id: 't', deviceId: 'd', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' };
  const sensor: DeviceTileSpec = { kind: 'sensor', id: 't', deviceId: 'd', size: 'single', capabilityId: 'measure_co2', showCapabilityTitle: false };
  const flow: TileSpec = { kind: 'flow', id: 't', flowId: 'f', flowKind: 'flow', size: 'single' };
  expect(selfChoices(lamp)).toEqual(['active', 'alarm']);
  expect(selfChoices(sensor)).toEqual([]);
  expect(selfChoices({ ...sensor, limits: { measure_co2: { alarm: { above: 2000 } } } })).toEqual(['alarm']);
  expect(selfChoices(flow)).toEqual([]);
});

test('a number is typed the way the language writes it; empty is no number, the rest is wrong', () => {
  expect([parseNumber(''), parseNumber('  '), parseNumber('1000'), parseNumber('21,5'), parseNumber('−12'), parseNumber('-3.5'), parseNumber('abc'), parseNumber('1.000,5')])
    .toEqual([undefined, undefined, 1000, 21.5, -12, -3.5, null, null]);
  // three digits after one mark: a thousand, as people write it
  expect([parseNumber('1.000'), parseNumber('1,000'), parseNumber('0,125')]).toEqual([1000, 1000, 0.125]);
  expect([numberText(21.5, t), numberText(-12, t), numberText(1000, t), numberText(undefined, t)]).toEqual(['21,5', '−12', '1000', '']);
  expect(numberText(21.5, createTranslate('en'))).toBe('21.5');
});

test('a draft becomes a condition only when it is whole', () => {
  expect(ruleOfDraft({ kind: 'number', ref, how: 'above', from: '1000', to: '' })).toEqual({ value: ref, above: 1000 });
  expect(ruleOfDraft({ kind: 'number', ref, how: 'below', from: '', to: '400' })).toEqual({ value: ref, below: 400 });
  expect(ruleOfDraft({ kind: 'number', ref, how: 'between', from: '18', to: '24' })).toEqual({ value: ref, above: 18, below: 24 });
  expect(ruleOfDraft({ kind: 'number', ref, how: 'between', from: '24', to: '18' })).toBeNull();
  expect(ruleOfDraft({ kind: 'number', ref, how: 'above', from: 'x', to: '' })).toBeNull();
  expect(ruleOfDraft({ kind: 'boolean', ref, is: false })).toEqual({ value: ref, is: false });
  expect(ruleOfDraft({ kind: 'enum', ref, oneOf: [] })).toBeNull();
  expect(ruleOfDraft({ kind: 'enum', ref, oneOf: ['done'] })).toEqual({ value: ref, oneOf: ['done'] });
});

test('a condition back into a draft, and a new one starting from the value of now', () => {
  expect(draftOf({ value: ref, above: 18, below: 24 }, co2, t)).toEqual({ kind: 'number', ref, how: 'between', from: '18', to: '24' });
  expect(draftOf(null, co2, t, ref)).toEqual({ kind: 'number', ref, how: 'above', from: '1200', to: '' });
  expect(draftOf(null, contact, t, ref)).toEqual({ kind: 'boolean', ref, is: true });
  expect(draftOf(null, program, t, ref)).toEqual({ kind: 'enum', ref, oneOf: ['done'] });
});

test('what a tap can do, with what the tile does now named as such', () => {
  const ids = (list: ReturnType<typeof tapChoices>) => list.map((choice) => [choice.id, choice.label, choice.disabled ?? false]);
  expect(ids(tapChoices('toggle', true, t))).toEqual([
    ['default', 'Aan of uit (zoals nu)', false], ['open', 'Het venster openen', false], ['flow', 'Een flow starten', false],
    ['place', 'Naar een dashboard of kamer', false], ['nothing', 'Niets', false],
  ]);
  expect(ids(tapChoices('open', false, t)).map(([id, , disabled]) => [id, disabled])).toEqual([['default', false], ['flow', true], ['place', false], ['nothing', false]]);
  expect(tapChoices('press', true, t)[0]!.label).toBe('Indrukken (zoals nu)');
});

test('the values with limits of a tile, with their unit', () => {
  const air = device({ id: 'air', caps: [co2, cap('measure_humidity', { title: 'Vocht', units: '%', value: 0.5, min: 0, max: 1 })] });
  const multi: DeviceTileSpec = { kind: 'multi', id: 't', deviceId: 'air', size: 'wide', capabilityIds: ['measure_co2', 'measure_humidity'] };
  expect(limitRows(multi, air, t)).toEqual([{ key: 'measure_co2', title: 'CO₂', unit: 'ppm' }, { key: 'measure_humidity', title: 'Vocht', unit: '%' }]);
  const tank: DeviceTileSpec = { kind: 'tank', id: 't', deviceId: 'w', size: 'single', levelCapabilityId: null, volumeCapabilityId: 'v', capacityCapabilityId: 'c' };
  expect(limitRows(tank, device({ id: 'w' }), t)).toEqual([{ key: 'level', title: 'Niveau', unit: '%' }]);
});

test('a limit set, changed or cleared; nothing left is no limits at all', () => {
  const one = setLimit(undefined, 'measure_co2', 'warn', 'above', 1000);
  expect(one).toEqual({ measure_co2: { warn: { above: 1000 } } });
  const two = setLimit(one, 'measure_co2', 'alarm', 'above', 2000);
  expect(two).toEqual({ measure_co2: { warn: { above: 1000 }, alarm: { above: 2000 } } });
  expect(setLimit(two, 'measure_co2', 'warn', 'above', undefined)).toEqual({ measure_co2: { alarm: { above: 2000 } } });
  expect(setLimit(one, 'measure_co2', 'warn', 'above', undefined)).toBeNull();
});
