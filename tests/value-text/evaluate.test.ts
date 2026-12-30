import { describe, expect, test } from 'vitest';
import type { Capability } from '../../src/homey/types';
import { createTranslate, type Translate } from '../../src/i18n';
import { fillText, truthOf } from '../../src/value-text/evaluate';
import { parseValueText, type Condition } from '../../src/value-text/parse';
import type { ScopeValue, ValueScope } from '../../src/value-text/scope';
import { cap } from '../helpers/build';

const nl = createTranslate('nl');
const en = createTranslate('en');
const NOW = new Date('2026-11-24T19:08:00Z');

type Known = Record<string, ScopeValue>;
const scopeOf = (known: Known, t: Translate = nl): ValueScope => ({ t, now: NOW, names: () => [], read: (name) => (Object.hasOwn(known, name) ? known[name]! : { kind: 'missing' }) });
const read = (text: string) => {
  const parsed = parseValueText(text);
  if (!parsed.ok) throw new Error(`${text} cannot be read: ${parsed.error.code}`);
  return parsed;
};
const fill = (text: string, known: Known = {}, t: Translate = nl) => fillText(read(text), scopeOf(known, t));
const holds = (condition: string, known: Known = {}) => {
  const [node] = read(`{if ${condition}}x{end}`).nodes;
  if (node?.type !== 'choice') throw new Error(condition);
  return truthOf(node.branches[0]!.when as Condition, scopeOf(known));
};

const ofCap = (id: string, partial: Partial<Capability>, is?: boolean): ScopeValue => ({ kind: 'cap', cap: cap(id, partial), ...(is === undefined ? {} : { is }) });
const words = (text: string, is?: boolean): ScopeValue => ({ kind: 'words', text, ...(is === undefined ? {} : { is }) });
const number = (value: number, unit = ''): ScopeValue => ({ kind: 'number', value, shown: { text: String(value), unit } });
const truth = (value: boolean): ScopeValue => ({ kind: 'truth', value });
const celsius = (value: number | null) => ofCap('measure_temperature', { units: '°C', decimals: 1, value });
const dim = (value: number | null) => ofCap('dim', { min: 0, max: 1, decimals: 2, value });
const onoff = (value: boolean | null) => ofCap('onoff', { type: 'boolean', value, lastUpdated: '2026-11-24T18:56:00Z' });
const mode = (value: string | number | null) => ofCap('thermostat_mode', { type: 'enum', value, options: [{ id: 'heat', title: 'Verwarmen' }, { id: 'off', title: 'Uit' }, { id: '2', title: 'Zuinig' }] });
const UNKNOWN: ScopeValue = { kind: 'unknown' };
const EMPTY: ScopeValue = { kind: 'empty' };

describe('a text with its values in it', () => {
  const morning: Known = { hour: number(9), name: words('Eettafel') };
  const temperature = '{if measure_temperature >= 25}Warm{elif measure_temperature < 5}Koud{else}{measure_temperature}{end}';
  test.each<[string, Known, string, string]>([
    ['{greeting}. Buiten {buiten:number}°, accu {accu}', { greeting: words('Goedenavond'), buiten: celsius(11.4), accu: number(76, '%') }, 'Goedenavond. Buiten 11,4°, accu 76%', 'Goedenavond. Buiten 11.4°, accu 76%'],
    ['Licht: {on} van {count} aan', { on: number(4), count: number(10) }, 'Licht: 4 van 10 aan', 'Licht: 4 van 10 aan'],
    ['{if active}{dim}{else}was {dim}{end}', { active: truth(true), dim: dim(0.8) }, '80%', '80%'],
    ['{if active}{dim}{else}was {dim}{end}', { active: truth(false), dim: dim(0.9) }, 'was 90%', 'was 90%'],
    [temperature, { measure_temperature: celsius(25) }, 'Warm', 'Warm'],
    [temperature, { measure_temperature: celsius(4.9) }, 'Koud', 'Koud'],
    [temperature, { measure_temperature: celsius(17.6) }, '17,6 °C', '17.6 °C'],
    ['{if hour < 12}Goedemorgen{else}Hallo{end}, {name}', morning, 'Goedemorgen, Eettafel', 'Goedemorgen, Eettafel'],
    ['{if hour < 12}Goedemorgen{else}Hallo{end}, {name}', { ...morning, hour: number(12) }, 'Hallo, Eettafel', 'Hallo, Eettafel'],
    ['Veranderd: {onoff:age} geleden', { onoff: onoff(true) }, 'Veranderd: 12 minuten geleden', 'Veranderd: 12 minutes geleden'],
    ['{{dit}} blijft staan', {}, '{dit} blijft staan', '{dit} blijft staan'],
  ])('%s with %j', (text, known, dutch, english) => {
    expect([fill(text, known, nl), fill(text, known, en)]).toEqual([dutch, english]);
  });

  test('a choice in a choice, and one that nothing in it holds for', () => {
    const text = '{if a}{if b}ab{else}a{end}{elif b}b{end}.';
    const of = (a: boolean, b: boolean) => fill(text, { a: truth(a), b: truth(b) });
    expect([of(true, true), of(true, false), of(false, true), of(false, false)]).toEqual(['ab.', 'a.', 'b.', '.']);
  });

  test('what is not known or not there is a dash, and what has nothing to show is nothing', () => {
    expect(fill('a {x} b', { x: UNKNOWN })).toBe('a – b');
    expect(fill('a {x} b')).toBe('a – b');
    expect(fill('a {x} b', { x: EMPTY })).toBe('a  b');
    expect(fill('{x:number}{x:unit}', { x: UNKNOWN })).toBe('–');
    expect(fill('{constructor}{__proto__}')).toBe('––');
  });

  test('braces in a value stay as they are', () => {
    expect(fill('{name}', { name: words('{accu} {if a}') })).toBe('{accu} {if a}');
  });

  test('an unknown condition takes what is left, also when it is turned around', () => {
    const gone: Known = { measure_temperature: UNKNOWN };
    expect(fill('{if not (measure_temperature > 25)}Niet warm{end}', gone)).toBe('');
    expect(fill('{if not (measure_temperature > 25)}Niet warm{end}', { measure_temperature: celsius(20) })).toBe('Niet warm');
    expect(fill('{if measure_temperature > 25}Warm{elif onoff}Aan{else}?{end}', { ...gone, onoff: onoff(true) })).toBe('Aan');
    expect(fill('{if measure_temperature > 25}Warm{else}?{end}', gone)).toBe('?');
  });
});

describe('unknown in a condition', () => {
  const known: Known = { yes: truth(true), no: truth(false), gone: UNKNOWN };
  test.each<[string, boolean | null]>([
    ['gone', null], ['not gone', null], ['not (gone and yes)', null], ['not yes', false], ['not no', true],
    ['gone and no', false], ['no and gone', false], ['gone and yes', null], ['yes and gone', null], ['yes and yes', true],
    ['gone or yes', true], ['yes or gone', true], ['gone or no', null], ['no or gone', null], ['no or no', false],
    ['nowhere', null], ['gone or no and gone', null], ['(gone or yes) and no', false],
  ])('%s is %s', (condition, expected) => {
    expect(holds(condition, known)).toBe(expected);
  });
});

describe('comparing', () => {
  test('a number is in the unit of the hub, whatever the dashboard makes of it', () => {
    const measure_power = ofCap('measure_power', { units: 'W', value: 1840 });
    expect(['> 1500', '> 1840', '>= 1840', '< 2', '<= 1840', '= 1840', '!= 1840', '= 1,84'].map((rest) => holds(`measure_power ${rest}`, { measure_power }))).toEqual([true, false, true, false, true, true, false, false]);
    expect(['>= 22,5', '>= 22.5', '> 22,5', '= -3'].map((rest) => holds(`measure_temperature ${rest}`, { measure_temperature: celsius(22.5) }))).toEqual([true, true, false, false]);
  });

  test('a range of 0 to 1 is compared in percent', () => {
    expect(['> 50', '= 80', '< 1'].map((rest) => holds(`dim ${rest}`, { dim: dim(0.8) }))).toEqual([true, true, false]);
    // 0.07 and 0.57 are no round numbers times a hundred
    for (const percent of [7, 14, 28, 29, 55, 56, 57, 58]) expect([percent, holds(`dim = ${percent}`, { dim: dim(percent / 100) }), holds(`dim >= ${percent}`, { dim: dim(percent / 100) })]).toEqual([percent, true, true]);
  });

  test('a state goes by the word of the hub, not by the word on the dashboard', () => {
    expect(['= "heat"', '!= "heat"', '= "Verwarmen"', '= "off"'].map((rest) => holds(`thermostat_mode ${rest}`, { thermostat_mode: mode('heat') }))).toEqual([true, false, false, false]);
    // an app can give its states as numbers; the words of the hub are text all the same
    expect(holds('thermostat_mode = "2"', { thermostat_mode: mode(2) })).toBe(true);
  });

  test('yes and no, words and numbers of the text itself', () => {
    expect([holds('onoff = true', { onoff: onoff(true) }), holds('onoff = false', { onoff: onoff(true) }), holds('onoff != true', { onoff: onoff(false) })]).toEqual([true, false, true]);
    expect([holds('active = false', { active: truth(false) }), holds('day = "dinsdag"', { day: words('dinsdag') }), holds('day != "dinsdag"', { day: words('dinsdag') })]).toEqual([true, true, false]);
    expect([holds('on > 3', { on: number(4) }), holds('on = 3', { on: number(4) })]).toEqual([true, false]);
    // nothing to show is a text without a letter
    expect([holds('line = ""', { line: EMPTY }), holds('line = "x"', { line: EMPTY }), holds('line > 1', { line: EMPTY })]).toEqual([true, false, null]);
  });

  test('a number that is said in words goes by both', () => {
    const shut: Known = { rol: { kind: 'number', value: 0, shown: { text: '0', unit: '%' }, said: 'Dicht' } };
    expect(['= 0', '< 50', '> 0', '= "Dicht"', '!= "Dicht"', '= "Open"', '= true'].map((rest) => holds(`rol ${rest}`, shut))).toEqual([true, true, false, true, false, false, null]);
    expect(fill('{rol}, {rol:number}% open', shut)).toBe('Dicht, 0% open');
  });

  test('what cannot be compared is unknown, also when it asks for a difference', () => {
    const known: Known = { onoff: onoff(true), day: words('dinsdag'), on: number(4), thermostat_mode: mode('heat'), gone: UNKNOWN, dim: dim(null), nan: number(Number.NaN), broken: ofCap('measure_power', { value: 'veel' }) };
    for (const condition of ['onoff = 1', 'onoff > 0', 'day = 2', 'day != 2', 'day > 1', 'on = "4"', 'on = true', 'thermostat_mode = 1', 'thermostat_mode != true', 'gone = 1', 'gone != 1', 'gone = "x"', 'nowhere != 1', 'dim > 50', 'dim != 50', 'nan < 1', 'broken = "veel"']) {
      expect([condition, holds(condition, known)]).toEqual([condition, null]);
    }
  });
});

describe('a name alone', () => {
  test.each<[string, ScopeValue, boolean | null]>([
    ['on', onoff(true), true], ['off', onoff(false), false], ['a number', celsius(11.4), true], ['zero', celsius(0), false], ['below zero', celsius(-3), true], ['no value', celsius(null), null], ['not a number', celsius(Number.NaN), null],
    ['a state', mode('heat'), true], ['the state off', mode('off'), false], ['text', ofCap('speaker_track', { type: 'string', value: 'Lied' }), true], ['text without a letter', ofCap('speaker_track', { type: 'string', value: '' }), false],
    ['text where a number belongs', ofCap('measure_power', { value: 'veel' }), null],
    ['words', words('Buitensensor'), true], ['no words', words(' '), false], ['the word off', words('off'), false], ['a count', number(4), true], ['a count of none', number(0), false],
    ['yes', truth(true), true], ['no', truth(false), false], ['nothing to show', EMPTY, false], ['unknown', UNKNOWN, null], ['missing', { kind: 'missing' }, null],
    // what the place itself says of it goes first
    ['zero of a device that is there', ofCap('measure_temperature', { value: 0 }, true), true], ['no value of a device that is there', ofCap('measure_temperature', { value: null }, true), true],
    ['words of which that is not known', { kind: 'words', text: 'Onbekend', is: null }, null],
    ['words that are off', words('Uit', false), false], ['a number that counts as none', { ...number(3), is: false } as ScopeValue, false], ['unknown, but certainly not there', { kind: 'unknown', is: false }, false],
  ])('%s', (_, value, expected) => {
    expect(holds('x', { x: value })).toBe(expected);
  });
});

describe('never too much and never an error', () => {
  test('after a thousand steps the rest is a dash', () => {
    // a condition of twenty names is twenty-one steps, and none of them holds
    const long = `{if ${Array.from({ length: 20 }, () => 'a').join(' or ')}}x${`{elif ${Array.from({ length: 20 }, () => 'a').join(' or ')}}x`.repeat(60)}{else}y{end}`;
    expect(fill(`voor ${long} na`, { a: truth(false) })).toBe('voor –');
    const some = `{if a}x${'{elif a}x'.repeat(900)}{else}y{end}`;
    expect(fill(`voor ${some} na`, { a: truth(false) })).toBe('voor y na');
  });

  test('what comes out is at most a thousand characters, and none of them is cut in half', () => {
    const cut = fill('a{x}{x}', { x: words('🔋'.repeat(700)) });
    expect([...cut]).toHaveLength(1000);
    expect(cut).toBe(`a${'🔋'.repeat(999)}`);
    expect(fill('{x}', { x: words('b'.repeat(1000)) })).toHaveLength(1000);
  });

  test('a place that fails gives a dash', () => {
    const failing: ValueScope = { t: nl, now: NOW, names: () => [], read: (name) => { if (name === 'x') throw new Error('gone'); return words('goed'); } };
    expect(fillText(read('a {x} {y} {if x}ja{else}nee{end}'), failing)).toBe('a – goed nee');
    expect(truthOf({ op: 'is', name: 'x', at: { from: 0, to: 1 } }, failing)).toBeNull();
    const odd = { kind: 'cap', cap: null } as unknown as ScopeValue;
    expect(fill('{x}{if x}ja{end}{if x > 1}ja{end}', { x: odd })).toBe('–');
  });
});
