import { expect, test } from 'vitest';
import { slotNameProblem, slotsOf, VALUE_TEXT_LIMITS, valueTextOf, type ValuePlace } from '../../src/value-text/types';

const outside = { deviceId: 'd-outside' };
const battery = { deviceId: 'd-battery', capabilityId: 'measure_battery' };
const parsed = (text: string): unknown => JSON.parse(text);

test('a name of a place in a text is a short lower case word', () => {
  for (const name of ['buiten', 'accu_2', 'a', 'x'.repeat(24)]) expect([name, slotNameProblem(name)]).toEqual([name, null]);
  expect(slotNameProblem('')).toBe('empty');
  for (const name of ['Buiten', '2e', '_a', 'a b', 'a-b', 'a.b', 'buiten\n', 'é', '__proto__', 'x'.repeat(25)]) expect([name, slotNameProblem(name)]).toEqual([name, 'shape']);
});

test('a name that means something already cannot be a place', () => {
  const words = [
    'value', 'state', 'name', 'room', 'level', 'greeting', 'net', 'time', 'date', 'day', 'on', 'count', 'alarm', 'line', 'active', 'warn', 'unavailable', 'hour', 'minute', 'weekday',
    'if', 'elif', 'else', 'end', 'and', 'or', 'not', 'true', 'false', 'constructor', 'prototype',
  ];
  for (const name of words) expect([name, slotNameProblem(name)]).toEqual([name, 'reserved']);
});

test('a name of a value of a device cannot be a place', () => {
  const values = [
    'dim', 'onoff', 'locked', 'button', 'presence', 'measure_temperature', 'meter_power', 'alarm_motion', 'target_temperature', 'light_hue', 'volume_set', 'speaker_playing',
    'windowcoverings_set', 'thermostat_mode', 'garagedoor_closed', 'homealarm_state', 'vacuumcleaner_state',
  ];
  for (const name of values) expect([name, slotNameProblem(name)]).toEqual([name, 'capability']);
  // only whole words, and only what begins that way
  for (const name of ['dimmer', 'lichten', 'my_measure_', 'light', 'measure']) expect([name, slotNameProblem(name)]).toEqual([name, null]);
});

test('a name is there once', () => {
  expect(slotNameProblem('buiten', ['buiten', 'accu'])).toBe('taken');
  expect(slotNameProblem('binnen', ['buiten', 'accu'])).toBeNull();
});

test('places keep what is right: a good name with a device, and one value of it when there is one', () => {
  expect(slotsOf({
    buiten: { ...outside, extra: 1 }, accu: battery,
    Wrong: outside, dim: outside, net: outside, empty: {}, words: 'd-outside', nothing: null, list: [outside],
    proto: { deviceId: '__proto__' }, builder: { deviceId: 'constructor' }, long: { deviceId: 'x'.repeat(201) },
    half: { deviceId: 'd-outside', capabilityId: '__proto__' }, digit: { deviceId: 'd-outside', capabilityId: 4 },
  })).toEqual({ buiten: outside, accu: battery });
});

test('no places, or none that is right, is nothing', () => {
  for (const raw of [undefined, null, 'x', 4, [], [outside], {}, { Wrong: outside }]) expect(slotsOf(raw)).toBeUndefined();
});

test('there are at most eight places', () => {
  const raw = Object.fromEntries(['Wrong', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((name) => [name, outside]));
  expect(Object.keys(slotsOf(raw)!)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
  expect(VALUE_TEXT_LIMITS.slots).toBe(8);
});

test('places are only what is written down itself, never what an object inherits', () => {
  expect(slotsOf(Object.create({ buiten: outside }))).toBeUndefined();
  const slots = slotsOf(parsed('{"buiten":{"deviceId":"d-outside"},"__proto__":{"accu":{"deviceId":"d-battery"}},"constructor":{"deviceId":"d-outside"}}'))!;
  expect(Object.keys(slots)).toEqual(['buiten']);
  for (const name of ['accu', 'constructor', '__proto__', 'toString']) expect([name, Object.hasOwn(slots, name)]).toEqual([name, false]);
  expect(slotsOf({ buiten: Object.create({ deviceId: 'd-outside' }) })).toBeUndefined();
});

test('a text with values keeps its text and its places, also places the text does not name', () => {
  expect(valueTextOf({ text: 'Buiten {buiten}', slots: { buiten: outside, accu: battery }, extra: true }, 'title')).toEqual({ text: 'Buiten {buiten}', slots: { buiten: outside, accu: battery } });
  expect(valueTextOf({ text: '{greeting}' }, 'greeting')).toEqual({ text: '{greeting}' });
  const without = valueTextOf({ text: 'Het is {time}', slots: { Wrong: outside } }, 'title')!;
  expect(Object.keys(without)).toEqual(['text']);
});

test('without a text there is nothing', () => {
  for (const raw of [undefined, null, 'x', [], {}, { text: 4 }, { text: '' }, { text: '  ' }, { text: '\n' }, { slots: { buiten: outside } }]) expect(valueTextOf(raw, 'title')).toBeUndefined();
  expect(valueTextOf(Object.create({ text: 'x' }), 'title')).toBeUndefined();
});

test('a text over the limit of its place is refused, never cut off', () => {
  const places: [ValuePlace, number][] = [['greeting', 160], ['title', 120], ['heroName', 120], ['heroLine', 120], ['note', 500], ['plan', 120]];
  for (const [place, length] of places) {
    expect(valueTextOf({ text: 'x'.repeat(length) }, place)).toEqual({ text: 'x'.repeat(length) });
    expect([place, valueTextOf({ text: 'x'.repeat(length + 1) }, place)]).toEqual([place, undefined]);
    // a character counts once, however it is stored
    expect(valueTextOf({ text: '🌡'.repeat(length) }, place)).toEqual({ text: '🌡'.repeat(length) });
  }
});

test('a text on a floor plan names no devices: it is about the one it stands under', () => {
  expect(valueTextOf({ text: '{value} en {outside}', slots: { outside: { deviceId: 'd9' } } }, 'plan')).toEqual({ text: '{value} en {outside}' });
});

test('a new line is a space, except in a note', () => {
  expect(valueTextOf({ text: 'Hallo\nBuiten\r\n{buiten}\rnu' }, 'greeting')).toEqual({ text: 'Hallo Buiten {buiten} nu' });
  expect(valueTextOf({ text: 'Hallo\n\nBuiten' }, 'note')).toEqual({ text: 'Hallo\n\nBuiten' });
  // counted after that: what fits as one line is not refused for how the line ended
  expect(valueTextOf({ text: `${'x'.repeat(118)}\r\ny` }, 'title')).toEqual({ text: `${'x'.repeat(118)} y` });
});

test('reading a text with values again changes nothing', () => {
  const once = valueTextOf({ text: ' Buiten\n{buiten} ', slots: { buiten: battery } }, 'heroName');
  expect(valueTextOf(JSON.parse(JSON.stringify(once)), 'heroName')).toEqual(once);
});
