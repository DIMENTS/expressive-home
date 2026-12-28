import { expect, test } from 'vitest';
import { groupedLike, logicSettings, numberFrom, shownVariables, stepVariable, variableChange, variableStep, variableText, type Variable } from '../../src/widgets/logic';
import { createTranslate } from '../../src/i18n';

const nl = createTranslate('nl');
const en = createTranslate('en');
const yes: Variable = { id: 'guests', name: 'Gasten', type: 'boolean', value: true };
const count: Variable = { id: 'washes', name: 'Wasbeurten', type: 'number', value: 3 };
const target: Variable = { id: 'target', name: 'Streeftemperatuur', type: 'number', value: 20.5 };
const words: Variable = { id: 'status', name: 'Status', type: 'string', value: 'Iedereen thuis' };

test('only a value of its own kind goes to the hub: yes/no, a finite number; text never', () => {
  expect(variableChange(yes, false)).toBe(false);
  expect(variableChange(yes, 1)).toBeNull();
  expect(variableChange(yes, 'false')).toBeNull();
  expect(variableChange(count, 4)).toBe(4);
  expect(variableChange(count, -2.5)).toBe(-2.5);
  expect(variableChange(count, Number.NaN)).toBeNull();
  expect(variableChange(count, Number.POSITIVE_INFINITY)).toBeNull();
  expect(variableChange(count, true)).toBeNull();
  expect(variableChange(count, '4')).toBeNull();
  expect(variableChange(words, 'Niemand thuis')).toBeNull();
  expect(variableChange(words, true)).toBeNull();
});

test('a typed number: a comma or a point, a minus; nothing else', () => {
  expect(['3', ' 3 ', '2,5', '2.5', '-1', '-0,25', ',5', '.5', '+4', '20,'].map(numberFrom)).toEqual([3, 3, 2.5, 2.5, -1, -0.25, 0.5, 0.5, 4, 20]);
  expect(['', ' ', '-', ',', '1,2,3', '1.2.3', '1,2.3', '3 4', '1e3', 'drie', '0x10', 'Infinity', '1 000'].map(numberFrom)).toEqual(Array(13).fill(null));
  // a point or comma before three digits could mean thousands, in one language or the other
  expect(['1.000', '20,500', '999.999', '-1.000', '+2,000'].map(groupedLike)).toEqual(Array(5).fill(true));
  expect(['0.125', '0,500', '1.25', '1,5', '1.2500', '1000', '-12.5', '1234.567'].map(groupedLike)).toEqual(Array(8).fill(false));
});

test('the step: 1 for a whole number, 0.1 otherwise; a step leaves no tail of the sum behind', () => {
  expect([variableStep(3), variableStep(-2), variableStep(20.5), variableStep(0.25)]).toEqual([1, 1, 0.1, 0.1]);
  expect(stepVariable(3, 1)).toBe(4);
  expect(stepVariable(3, -1)).toBe(2);
  expect(stepVariable(20.5, 1)).toBe(20.6);
  expect(stepVariable(0.2, 1)).toBe(0.3);
  expect(stepVariable(0.25, -1)).toBe(0.15);
});

test('as it is shown: yes or no, a number with at most two decimals in the language of the page, text as it is', () => {
  expect([variableText(yes, nl), variableText({ ...yes, value: false }, nl), variableText(yes, en)]).toEqual(['Ja', 'Nee', 'Yes']);
  expect([variableText(target, nl), variableText(target, en), variableText({ ...count, value: 1 / 3 }, nl), variableText({ ...count, value: 1234.5 }, nl)]).toEqual(['20,5', '20.5', '0,33', '1.234,5']);
  expect(variableText(words, nl)).toBe('Iedereen thuis');
  expect(variableText({ ...count, value: null }, nl)).toBe('–');
});

test('the variables chosen, in the order they were chosen; one that is gone is left out', () => {
  const all = [yes, count, target, words];
  expect(shownVariables(all, { variables: 'target,guests,gone' }).map((v) => v.id)).toEqual(['target', 'guests']);
  expect(shownVariables(all, {})).toEqual([]);
  expect(shownVariables(all, { variables: '' })).toEqual([]);
});

test('the settings: the variables by name to tick, at most eight; changing them on the dashboard, off unless chosen, said honestly', () => {
  const defs = logicSettings([words, yes, count], nl);
  expect(defs.map((def) => [def.id, def.type, def.default])).toEqual([['variables', 'pick', undefined], ['adjust', 'checkbox', false]]);
  expect(defs[0]!.values).toEqual([{ id: 'guests', title: 'Gasten' }, { id: 'status', title: 'Status' }, { id: 'washes', title: 'Wasbeurten' }]);
  expect(defs[1]!.help).toContain('flow');
  expect(logicSettings([], nl)[0]!.none).toBe('Je Homey heeft nog geen variabelen.');
  // a variable without a name still has a line to tick
  expect(logicSettings([{ ...yes, name: '' }], nl)[0]!.values).toEqual([{ id: 'guests', title: 'Variabele zonder naam' }]);
});
