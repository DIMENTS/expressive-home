import { describe, expect, test } from 'vitest';
import { fromField, leadOf, openSlots, renameSlot, suggestSlotName, toField, usedSlots } from '../../src/value-text/fields';
import { parseValueText } from '../../src/value-text/parse';
import { slotNameProblem, type Slots } from '../../src/value-text/types';

const out: Slots = { buiten: { deviceId: 'out' } };
const both: Slots = { ...out, accu: { deviceId: 'accu', capabilityId: 'measure_battery' } };

describe('a text in the field', () => {
  test('a plain name with a brace in it shows that twice, and is stored as it was', () => {
    expect(toField('Rek {links}', undefined)).toEqual({ text: 'Rek {{links}}', slots: {} });
    expect(fromField('Rek {{links}}', {})).toEqual({ plain: 'Rek {links}', value: null });
    for (const name of ['Licht', '}{', '{{x}}', ' Licht ', 'a\nb']) expect(fromField(toField(name, undefined).text, {})).toEqual({ plain: name, value: null });
  });

  test('no name is an empty field, and the other way round', () => {
    expect(toField(null, undefined)).toEqual({ text: '', slots: {} });
    expect([fromField('', {}), fromField('  ', both)]).toEqual([{ plain: null, value: null }, { plain: null, value: null }]);
  });

  test('a text with values stands there as it was typed, and leaves the plain name alone', () => {
    const value = { text: 'Buiten {buiten}, {{zo}}', slots: out };
    expect(toField('Buiten', value)).toEqual(value);
    expect(toField(null, { text: '{time}' })).toEqual({ text: '{time}', slots: {} });
    expect(fromField(value.text, out)).toEqual({ plain: null, value });
    // without a device it holds none, not an empty list
    expect(fromField('Het is {time}', both)).toEqual({ plain: null, value: { text: 'Het is {time}' } });
  });

  test('a text without a value left in it is a plain name again', () => {
    expect(fromField('Buiten', both)).toEqual({ plain: 'Buiten', value: null });
  });

  test('what cannot be read is not stored', () => {
    expect([fromField('Buiten {buiten', out), fromField('}', {}), fromField('{if buiten}x', out)]).toEqual([null, null, null]);
  });

  test('what goes in is not changed', () => {
    const slots = { ...both };
    const field = toField('x', { text: '{buiten}', slots });
    field.slots['nieuw'] = { deviceId: 'new' };
    fromField('{buiten}', slots);
    expect(slots).toEqual(both);
  });
});

describe('the devices of a text', () => {
  test('one that the text does not name falls away', () => {
    expect(usedSlots(parseValueText('{buiten.name}'), both)).toEqual(out);
    expect(usedSlots(parseValueText('{if accu < 20 and buiten}x{end}'), both)).toEqual(both);
    expect(usedSlots(parseValueText('buiten'), both)).toEqual({});
    // while the text cannot be read, nobody knows which it names
    expect(usedSlots(parseValueText('{buiten} {'), both)).toEqual(both);
  });

  test('a name without a device is told once, also in a condition', () => {
    expect(openSlots(parseValueText('{zolder} {buiten} {zolder.name}{if kelder > 5}x{end}'), both)).toEqual(['zolder', 'kelder']);
    // a name with a meaning of its own, or of a value, is no device to choose
    expect(openSlots(parseValueText('{time} {greeting} {on} {dim} {measure_power.l1} {Zolder} {constructor} {__proto__}'), {})).toEqual([]);
    expect(openSlots(parseValueText('{zolder} {'), {})).toEqual([]);
  });

  test('another name goes everywhere it stands, and leaves the words around it alone', () => {
    expect(renameSlot('buiten {buiten:number}, { buiten.name:upper }{if (buiten > 5) and not buiten.state="buiten" or buitenom}buiten{elif buiten}{{buiten}}{end}', 'buiten', 'tuin'))
      .toBe('buiten {tuin:number}, { tuin.name:upper }{if (tuin > 5) and not tuin.state="buiten" or buitenom}buiten{elif tuin}{{buiten}}{end}');
  });

  test('a name that is also the word for how a value is written', () => {
    expect(renameSlot('{full:full} {if full}{full:0:number}{end}', 'full', 'vol')).toBe('{vol:full} {if vol}{vol:0:number}{end}');
  });

  test('also in a text that cannot be read yet', () => {
    expect(renameSlot('{buiten} {if buiten > } {buiten', 'buiten', 'tuin')).toBe('{tuin} {if tuin > } {tuin');
  });
});

describe('a plain name from a text with values', () => {
  test.each([
    ['Licht: {on} van {count} aan', 'Licht'], ['Licht ({on})', 'Licht'], ['Buiten – {buiten}', 'Buiten'], ['  Zon · {net}', 'Zon'], ['Rek {{links}} - {on}', 'Rek {links}'],
    ['{on} lampen', ''], ['{if on}Licht{end}', ''], [': {on}', ''], ['Licht', 'Licht'], ['', ''], ['Licht {', ''],
  ])('%s', (text, lead) => {
    expect(leadOf(parseValueText(text))).toBe(lead);
  });
});

describe('a name in the text for a device', () => {
  test.each([
    ['Buitensensor', 'buitensensor'], ['Été 2', 'ete_2'], ['  Lamp (boven)  ', 'lamp_boven'], ['3 fasen', 'fasen'], ['_x_', 'x'], ['Straße', 'strasse'],
    ['Een heel erg lange naam voor een sensor', 'een_heel_erg_lange_naam'],
  ])('%s is %s', (device, name) => {
    expect(suggestSlotName(device)).toBe(name);
  });

  test('a word with a meaning of its own, or one that is taken, gets a number', () => {
    expect([suggestSlotName('Time'), suggestSlotName('dim'), suggestSlotName('Net')]).toEqual(['time2', 'dim2', 'net2']);
    expect([suggestSlotName('Buiten', ['buiten']), suggestSlotName('Buiten', ['buiten', 'buiten2', 'buiten3'])]).toEqual(['buiten2', 'buiten4']);
    const long = 'een_heel_erg_lange_naam';
    expect(suggestSlotName('Een heel erg lange naam voor', [long])).toBe(`${long}2`);
    expect(suggestSlotName('abcdefghijklmnopqrstuvwxyz', ['abcdefghijklmnopqrstuvwx'])).toBe('abcdefghijklmnopqrstuvw2');
  });

  test('one that begins as a value of a device does is written in one word, for a number would not help', () => {
    expect([suggestSlotName('Light bed'), suggestSlotName('Alarm zolder'), suggestSlotName('Alarm zolder', ['alarmzolder'])]).toEqual(['lightbed', 'alarmzolder', 'alarmzolder2']);
  });

  test('a name without a letter gets a word of the dashboard', () => {
    expect([suggestSlotName('123'), suggestSlotName('', []), suggestSlotName('Кухня', [], 'apparaat'), suggestSlotName('!', ['apparaat'], 'apparaat')]).toEqual(['device', 'device', 'apparaat', 'apparaat2']);
  });

  test('is always one that can be used', () => {
    for (const name of ['Light', 'measure_power', 'Target temperature', 'if', 'constructor', 'toString', '__proto__', 'Speaker 1', 'Volume_set', 'Vacuumcleaner state', 'true', 'ÅØ', 'x'.repeat(80)]) {
      const suggested = suggestSlotName(name, ['light', 'x']);
      expect([name, suggested, slotNameProblem(suggested, ['light', 'x'])]).toEqual([name, suggested, null]);
    }
  });
});
