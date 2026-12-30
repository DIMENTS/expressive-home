import { describe, expect, test } from 'vitest';
import type { DeviceTileSpec } from '../../src/dashboard/types';
import type { Device, RawHomey } from '../../src/homey/types';
import { toSnapshot } from '../../src/homey/map';
import { houseNet } from '../../src/dashboard/hero';
import { createTranslate, type Translate } from '../../src/i18n';
import { houseRaw } from '../../src/mock/house';
import { createTemplateScope } from '../../src/templates/scope';
import { tileView } from '../../src/ui/model/tile-view';
import { CHOICE, complete, completeCondition, putSlot, type Completion, type CompletionItem } from '../../src/value-text/complete';
import { fillText } from '../../src/value-text/evaluate';
import { parseValueText } from '../../src/value-text/parse';
import { createScope, type ScopeFacts, type ScopeValue, type ValueScope } from '../../src/value-text/scope';
import type { Slots } from '../../src/value-text/types';
import { cap, device, snapshot } from '../helpers/build';

const nl = createTranslate('nl');
const en = createTranslate('en');
const NOW = new Date(2026, 10, 24, 19, 8);

const house = Object.values(toSnapshot(houseRaw('nl') as RawHomey).devices);
const named = (name: string): Device => house.find((one) => one.name === name)!;
const heating = device({ id: 'heating', name: 'Thermostaat', caps: [
  cap('thermostat_mode', { type: 'enum', setable: true, value: 'heat', options: [{ id: 'heat', title: 'Verwarmen' }, { id: 'cool', title: 'Koelen' }, { id: 'off', title: 'Uit' }] }),
  cap('target_temperature', { setable: true, units: '°C', value: 20.5, decimals: 1 }),
] });
const meter = device({ id: 'meter', name: 'Meter', caps: [cap('measure_power', { units: 'W', value: 1840 }), cap('measure_power.l1', { title: 'Vermogen fase 1', units: 'W', value: 210 })] });
const lamp = device({ id: 'lamp', name: 'Eettafel', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: true }), cap('dim', { title: 'Dimmen', setable: true, min: 0, max: 1, value: 0.8, lastUpdated: NOW.toISOString() })] });
const DEVICES = [named('Buitensensor'), named('Thuisaccu'), heating, meter, lamp];
const SLOTS: Slots = { buiten: { deviceId: named('Buitensensor').id }, accu: { deviceId: named('Thuisaccu').id } };
const MORE: Slots = { ...SLOTS, cv: { deviceId: 'heating' }, meter: { deviceId: 'meter' }, lamp: { deviceId: 'lamp' } };

const scopeOf = (t: Translate = nl, partial: Partial<ScopeFacts> = {}): ValueScope => {
  const hub = snapshot(DEVICES);
  return createScope({ place: 'greeting', slots: SLOTS, now: NOW, t, snapshot: hub, getDevice: (id) => hub.devices[id], net: houseNet(toSnapshot(houseRaw('nl') as RawHomey)), ...partial });
};

/** What can be filled in where the text has a |, with the text itself without it. */
function at(marked: string, { scope = scopeOf(), t = scope.t, force = false }: { scope?: ValueScope; t?: Translate; force?: boolean } = {}): { text: string; found: Completion | null } {
  const caret = marked.indexOf('|');
  const text = marked.slice(0, caret) + marked.slice(caret + 1);
  return { text, found: complete(text, caret, scope, t, force) };
}
const more = { scope: scopeOf(nl, { slots: MORE }) };
const itemsOf = (marked: string, options?: Parameters<typeof at>[1]): CompletionItem[] => at(marked, options).found?.items ?? [];
const labels = (marked: string, options?: Parameters<typeof at>[1]) => itemsOf(marked, options).map(({ label }) => label);
const rows = (marked: string, options?: Parameters<typeof at>[1]) => itemsOf(marked, options).map(({ label, about, now }) => [label, about, now]);
/** The text after one of the choices, with a | where the caret comes. */
function chosen(marked: string, label: string, options?: Parameters<typeof at>[1]): string {
  const { text, found } = at(marked, options);
  const item = found!.items.find((one) => one.label === label);
  if (!item) throw new Error(`${label} is not in ${found!.items.map((one) => one.label).join(' ')}`);
  const caret = found!.from + (item.caret ?? item.insert.length);
  const after = text.slice(0, found!.from) + item.insert + text.slice(found!.to);
  return `${after.slice(0, caret)}|${after.slice(caret)}`;
}
const PICK = 'Apparaat kiezen…';

describe('after a brace', () => {
  test('every value of this place, with what it is now', () => {
    expect(rows('{|', { scope: scopeOf(nl, { slots: undefined }) })).toEqual([
      ['greeting}', 'de gewone begroeting', 'Goedenavond'], ['time}', 'de tijd', '19:08'], ['date}', 'de datum', 'dinsdag 24 november'], ['day}', 'de dag', 'dinsdag'], ['net}', 'zon min verbruik van het huis', '–'],
      ['if …', 'Keuze invoegen', ''], [PICK, '', ''],
    ]);
    expect(labels('{|', { scope: scopeOf(nl, { place: 'title', slots: undefined, counts: { on: 4, count: 10, alarm: 0 } }) })).toEqual(['on}', 'count}', 'alarm}', 'time}', 'date}', 'day}', 'net}', 'if …', PICK]);
  });

  test('the devices of the text first by their main value, then all they have', () => {
    const all = rows('{|');
    expect(all.slice(5, 7)).toEqual([['buiten}', 'Buitensensor', '11,4 °C'], ['accu}', 'Thuisaccu', '76%']]);
    expect(all.slice(7, 13)).toEqual([
      ['buiten.measure_temperature}', 'Temperatuur', '11,4 °C'], ['buiten.measure_humidity}', 'Luchtvochtigheid', '78%'], ['buiten.measure_battery}', 'Batterij', '88%'],
      ['buiten.name}', 'de naam', 'Buitensensor'], ['buiten.room}', 'de kamer', ''], ['buiten.state}', 'de stand in woorden', '11,4 °C'],
    ]);
    expect(all.at(-1)).toEqual([PICK, '', '']);
  });

  test('in the other language', () => {
    expect(rows('{ti|', { scope: scopeOf(en) })).toEqual([['time}', 'the time', '19:08'], ['Choose a device…', '', '']]);
    expect(at('{|', { scope: scopeOf(en) }).found?.heading).toBe('What you can insert');
  });

  test('only what begins with what is typed', () => {
    expect(labels('{da|')).toEqual(['date}', 'day}', PICK]);
    expect(labels('Het is { DA|')).toEqual(['date}', 'day}', PICK]);
    expect(labels('{bui|')).toEqual(['buiten}', 'buiten.measure_temperature}', 'buiten.measure_humidity}', 'buiten.measure_battery}', 'buiten.name}', 'buiten.room}', 'buiten.state}', PICK]);
    expect(labels('{zolder|')).toEqual([PICK]);
  });

  test('what is chosen takes the place of what was typed, and the caret stands behind the brace', () => {
    expect(chosen('Het is {ti|', 'time}')).toBe('Het is {time}|');
    expect(chosen('Het is {ti| en {day}', 'time}')).toBe('Het is {time}| en {day}');
    expect(chosen('Het is {ti|} uur', 'time}')).toBe('Het is {time}| uur');
    expect(chosen('Het is {ti|em} uur', 'time}')).toBe('Het is {time}| uur');
    expect(chosen('Het is { ti|em, zei ik', 'time}')).toBe('Het is {time}|, zei ik');
    expect(chosen('{|{day}', 'time}')).toBe('{time}|{day}');
  });

  test('no more devices are offered when the text has all it can have', () => {
    const full = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`s${i}`, { deviceId: 'lamp' }]));
    expect(labels('{ti|', { scope: scopeOf(nl, { slots: full }) })).toEqual(['time}']);
  });
});

describe('after the name of a device', () => {
  test('its number, its main value, what else it measures and its name', () => {
    const { found } = at('Buiten {buiten|');
    expect(found?.heading).toBe('Keuzes voor {buiten …}');
    expect(found?.items.map(({ label, about, now }) => [label, about, now])).toEqual([
      [':number}', 'alleen het getal', '11,4'], ['}', 'hoofdwaarde', '11,4 °C'], ['.measure_humidity}', 'Luchtvochtigheid', '78%'], ['.name}', 'de naam', 'Buitensensor'], [PICK, '', ''],
    ]);
    expect(chosen('Buiten {buiten|', ':number}')).toBe('Buiten {buiten:number}|');
    expect(chosen('Buiten {buiten|}°', '}')).toBe('Buiten {buiten}|°');
    expect(chosen('Buiten {buiten|:number}°', '.name}')).toBe('Buiten {buiten.name}|°');
  });

  test('the same with a way of writing it behind, that one first', () => {
    expect(labels('{buiten:number|}')).toEqual([':number}', '}', '.measure_humidity}', '.name}', PICK]);
    expect(rows('{buiten:0|}').slice(0, 2)).toEqual([[':0}', '0 cijfers achter de komma', '11 °C'], [':number}', 'alleen het getal', '11,4']]);
  });

  test('a main value in words has no number apart', () => {
    expect(labels('{cv|', more)).toEqual(['}', '.thermostat_mode}', '.target_temperature}', '.name}', PICK]);
    // one that cannot be reached could have one
    expect(rows('{buiten|', { scope: scopeOf(nl, { away: 'buiten' }) })).toEqual([[':number}', 'alleen het getal', '–'], ['}', 'hoofdwaarde', '–'], ['.measure_temperature}', 'Temperatuur', '–'], ['.measure_humidity}', 'Luchtvochtigheid', '–'], ['.measure_battery}', 'Batterij', '–'], ['.name}', 'de naam', 'Buitensensor'], [PICK, '', '']]);
  });

  test('another device whose name begins the same stays in reach', () => {
    const found = labels('{buiten|', { scope: scopeOf(nl, { slots: { ...SLOTS, buiten2: { deviceId: 'heating' } } }) });
    expect(found).toEqual([':number}', '}', '.measure_humidity}', '.name}', 'buiten2}', 'buiten2.thermostat_mode}', 'buiten2.target_temperature}', 'buiten2.name}', 'buiten2.room}', 'buiten2.state}', PICK]);
  });

  test('after a dot everything it has', () => {
    const { found } = at('{buiten.|');
    expect(found?.heading).toBe('Keuzes voor {buiten …}');
    expect(found?.items.map(({ label }) => label)).toEqual(['.measure_temperature}', '.measure_humidity}', '.measure_battery}', '.name}', '.room}', '.state}']);
    expect(labels('{buiten.measure_h|')).toEqual(['.measure_humidity}']);
    expect(chosen('{buiten.measure_h|', '.measure_humidity}')).toBe('{buiten.measure_humidity}|');
    expect(at('{buiten.x|').found).toBeNull();
    expect(labels('{meter.measure_power|', more)).toEqual([':number}', '}', '.measure_power.l1}']);
    expect(rows('{meter.measure_power|', more)[1]).toEqual(['}', 'measure_power', '1,8 kW']);
  });

  test('a value of the place itself', () => {
    expect(rows('{time|')).toEqual([['}', 'de tijd', '19:08'], [PICK, '', '']]);
    const net: ValueScope = { ...scopeOf(), read: (name): ScopeValue => (name === 'net' ? { kind: 'number', value: 1240, shown: { text: '+1,2', unit: 'kW' } } : { kind: 'missing' }) };
    expect(rows('{net|', { scope: net })).toEqual([[':number}', 'alleen het getal', '+1,2'], ['}', 'zon min verbruik van het huis', '+1,2 kW'], [PICK, '', '']]);
  });
});

describe('after a colon', () => {
  test('how a number can be written, with what it then looks like', () => {
    const { found } = at('{meter:|', more);
    expect(found?.heading).toBe('Keuzes voor {meter …}');
    expect(found?.items.map(({ label, about, now }) => [label, about, now])).toEqual([
      [':number}', 'alleen het getal', '1,8'], [':unit}', 'alleen de eenheid', 'kW'], [':full}', 'zo precies als in het venster van het apparaat', '1,8 kW'],
      [':0}', '0 cijfers achter de komma', '2 kW'], [':1}', '1 cijfer achter de komma', '1,8 kW'], [':2}', '2 cijfers achter de komma', '1,84 kW'], [':3}', '3 cijfers achter de komma', '1,840 kW'],
      [':age}', 'hoe lang geleden het veranderde', '–'],
    ]);
  });

  test('how words can be written', () => {
    expect(rows('{cv:|', more)).toEqual([[':age}', 'hoe lang geleden het veranderde', '–'], [':upper}', 'in hoofdletters', expect.any(String)], [':lower}', 'in kleine letters', expect.any(String)]]);
    // the day does not change at a moment that can be told
    expect(rows('{day:|')).toEqual([[':upper}', 'in hoofdletters', 'DINSDAG'], [':lower}', 'in kleine letters', 'dinsdag']]);
  });

  test('what begins so, and goes with what is there already', () => {
    expect(labels('{meter:u|', more)).toEqual([':unit}']);
    expect(labels('{meter:1:|', more)).toEqual([':1:number}', ':1:unit}']);
    expect(chosen('{meter:1:n|}!', ':1:number}', more)).toBe('{meter:1:number}|!');
    expect(at('{meter:getal|', more).found).toBeNull();
    expect(at('{meter:number:unit:|', more).found).toBeNull();
    expect(chosen('Nu { meter : u|', ':unit}', more)).toBe('Nu {meter:unit}|');
  });

  test('all of them for what is not known yet', () => {
    expect(labels('{zolder:|')).toHaveLength(10);
  });
});

describe('in a condition', () => {
  test('first the names, also those that only work there', () => {
    const found = rows('{if |}{else}{end}', { scope: scopeOf(nl, { slots: undefined }) });
    expect(found.map(([label]) => label)).toEqual(['greeting', 'time', 'date', 'day', 'net', 'hour', 'minute', 'weekday', PICK]);
    expect(found[5]).toEqual(['hour', 'het uur, 0 tot 23', '19']);
    expect(labels('{if ho|}')).toEqual(['hour', PICK]);
    expect(chosen('{if ho|}ja{end}', 'hour')).toBe('{if hour |}ja{end}');
    expect(chosen('{if ho| < 12}ja{end}', 'hour')).toBe('{if hour |< 12}ja{end}');
    expect(chosen('{if m|in > 5}ja{end}', 'minute')).toBe('{if minute |> 5}ja{end}');
    for (const text of ['{if (|', '{if not |', '{if net > 0 and |', '{if net > 0 or (|', '{elif |']) expect([text, labels(text).slice(0, 2)]).toEqual([text, ['greeting', 'time']]);
  });

  test('then how to compare it', () => {
    const { found } = at('{if hour |}{end}');
    expect(found?.heading).toBe('Keuzes voor hour');
    expect(found?.items.map(({ label, about }) => [label, about])).toEqual([
      ['>', 'groter dan'], ['>=', 'groter dan of gelijk aan'], ['<', 'kleiner dan'], ['<=', 'kleiner dan of gelijk aan'], ['=', 'gelijk aan'], ['!=', 'niet gelijk aan'],
      ['and', 'en ook'], ['or', 'of anders'], ['}', 'einde van de voorwaarde'],
    ]);
    expect(labels('{if hour >|')).toEqual(['>', '>=']);
    expect(chosen('{if hour >|}{end}', '>=')).toBe('{if hour >= |}{end}');
    expect(chosen('{if hour |}{end}', '<')).toBe('{if hour < |}{end}');
    expect(chosen('{if hour |}{end}', '}')).toBe('{if hour }|{end}');
    // words are the same or not
    expect(labels('{if day |')).toEqual(['=', '!=', 'and', 'or', '}']);
  });

  test('a choice has the words of the hub', () => {
    expect(rows('{if cv.thermostat_mode = |}{end}', more)).toEqual([['"heat"}', 'Verwarmen', 'Verwarmen'], ['"cool"}', 'Koelen', ''], ['"off"}', 'Uit', '']]);
    expect(labels('{if cv.thermostat_mode = "co|', more)).toEqual(['"cool"}']);
    expect(labels('{if cv.thermostat_mode = co|', more)).toEqual(['"cool"}']);
    expect(chosen('{if cv.thermostat_mode = "co|}koel{end}', '"cool"}', more)).toBe('{if cv.thermostat_mode = "cool"}|koel{end}');
    expect(chosen('{if cv.thermostat_mode = "h|eat" and lamp}x{end}', '"heat"', more)).toBe('{if cv.thermostat_mode = "heat"| and lamp}x{end}');
  });

  test('a number says its unit, of the hub and not of the tile', () => {
    expect(rows('{if meter.measure_power > 1500|}{end}', more)).toEqual([['1500}', 'W', '1,8 kW']]);
    expect(rows('{if meter.measure_power > |}{end}', more)).toEqual([['1840}', 'W', '1,8 kW']]);
    expect(rows('{if meter > 1500|}{end}', more)).toEqual([['1500}', 'W', '1,8 kW']]);
    expect(rows('{if lamp.dim > 50|', more)).toEqual([['50}', '%', '80%']]);
    expect(rows('{if lamp > |', more)).toEqual([['80}', '%', '80%']]);
    expect(rows('{if buiten >= |')).toEqual([['11,4}', '°C', '11,4 °C']]);
    expect(rows('{if buiten >= |', { scope: scopeOf(en) })).toEqual([['11.4}', '°C', '11.4 °C']]);
    expect(rows('{if hour < 12|')).toEqual([['12}', '', '19']]);
    expect(chosen('{if hour < 12|}{else}{end}', '12}')).toBe('{if hour < 12}|{else}{end}');
    expect(chosen('{if hour < 12|', '12}')).toBe('{if hour < 12}|');
    expect(at('{if hour < twaalf|').found).toBeNull();
    const net: ValueScope = { ...scopeOf(), read: () => ({ kind: 'number', value: 1240.4, shown: { text: '+1,2', unit: 'kW' } }) };
    expect(rows('{if net > |', { scope: net })).toEqual([['1240,4}', 'W', '+1,2 kW']]);
  });

  test('a number that is read as a thousand times less says so, and the one without its sign comes under it', () => {
    expect(rows('{if meter > 1.500|}{end}', more)).toEqual([['1.500}', '1,5 W', '1,8 kW'], ['1500}', 'W', '1,8 kW']]);
    expect(rows('{if meter > 1,500|}{end}', { scope: scopeOf(en, { slots: MORE }) })).toEqual([['1,500}', '1.5 W', '1.8 kW'], ['1500}', 'W', '1.8 kW']]);
    expect(rows('{if hour < 1.000|')).toEqual([['1.000}', '1', '19'], ['1000}', '', '19']]);
    expect(chosen('{if meter > 1.500|}{end}', '1500}', more)).toBe('{if meter > 1500}|{end}');
    // three decimals as the language writes them are just that
    expect(rows('{if meter > 1,125|}{end}', more)).toEqual([['1,125}', 'W', '1,8 kW']]);
  });

  test('what is off or closed is compared as when it is on, so the list does not change with it', () => {
    const blind = (value: number) => device({ id: 'blind', name: 'Rolluik', deviceClass: 'blinds', caps: [cap('windowcoverings_set', { setable: true, min: 0, max: 1, value })] });
    const scope = (value: number) => ({ scope: scopeOf(nl, { slots: { rol: { deviceId: 'blind' } }, getDevice: () => blind(value) }) });
    expect(labels('{if rol |', scope(0))).toEqual(['>', '>=', '<', '<=', '=', '!=', 'and', 'or', '}']);
    expect(labels('{if rol |', scope(0))).toEqual(labels('{if rol |', scope(0.6)));
    expect([rows('{if rol = |', scope(0)), rows('{if rol < 50|', scope(0))]).toEqual([[['0}', '%', 'Dicht']], [['50}', '%', 'Dicht']]]);
    expect(rows('{rol|', scope(0)).slice(0, 2)).toEqual([[':number}', 'alleen het getal', '0'], ['}', 'hoofdwaarde', 'Dicht']]);
    expect(rows('{rol:|', scope(0)).filter(([label]) => [':unit}', ':0}', ':upper}'].includes(label!)).map(([label, , now]) => [label, now])).toEqual([[':unit}', '%'], [':0}', '0%'], [':upper}', 'DICHT']]);
  });

  test('on or off, and words', () => {
    expect(rows('{if lamp.onoff = |', more)).toEqual([['true}', 'Aan', 'Aan'], ['false}', 'Uit', '']]);
    expect(labels('{if lamp.onoff = f|', more)).toEqual(['false}']);
    // words of the house itself are the same everywhere, and so is the time
    expect(rows('{if buiten.name = |')).toEqual([['"Buitensensor"}', '', 'Buitensensor']]);
    expect(rows('{if time = |')).toEqual([['"19:08"}', '', '19:08']]);
  });

  test('what the app says in words is compared by what is behind it, which is the same in every language', () => {
    const lock = device({ id: 'lock', name: 'Voordeur', deviceClass: 'lock', caps: [cap('locked', { type: 'boolean', setable: true, value: false })] });
    const hub = snapshot([...DEVICES, lock]);
    const door = { scope: scopeOf(nl, { slots: { deur: { deviceId: 'lock' }, ...MORE }, getDevice: (id) => hub.devices[id] }) };
    for (const name of ['deur', 'deur.state']) expect([name, rows(`{if ${name} = |`, door)]).toEqual([name, [['deur.locked = true}', 'Op slot', ''], ['deur.locked = false}', 'Van slot', 'Van slot']]]);
    expect(rows('{if cv = |', door)).toEqual([['cv.thermostat_mode = "heat"}', 'Verwarmen', 'Naar 20,5°'], ['cv.thermostat_mode = "cool"}', 'Koelen', ''], ['cv.thermostat_mode = "off"}', 'Uit', '']]);
    expect(rows('{if lamp.state = |', door)).toEqual([['lamp.onoff = true}', 'Aan', 'Aan · 80%'], ['lamp.onoff = false}', 'Uit', '']]);
    expect(rows('{if deur.locked = |', door).map(([label, about]) => [label, about])).toEqual([['true}', 'Op slot'], ['false}', 'Van slot']]);
    expect(at('{if deur = |', door).found?.heading).toBe('Keuzes voor deur');
    // all of the comparison gives way, also when a word is begun or stands there already
    expect(chosen('{if deur = |}dicht{end}', 'deur.locked = true}', door)).toBe('{if deur.locked = true}|dicht{end}');
    expect(chosen('{if lamp and deur != "Van s|', 'deur.locked != false}', door)).toBe('{if lamp and deur.locked != false}|');
    expect(chosen('{if (deur = "Van slot"|) or net}x{end}', 'deur.locked = false', door)).toBe('{if (deur.locked = false|) or net}x{end}');
    expect(labels('{if deur = o|', door)).toEqual(['deur.locked = true}']);
    expect(at('{if deur = "Open|', door).found).toBeNull();
  });

  test('a day is a day of the week, by its number', () => {
    const week = [['1', 'maandag'], ['2', 'dinsdag'], ['3', 'woensdag'], ['4', 'donderdag'], ['5', 'vrijdag'], ['6', 'zaterdag'], ['7', 'zondag']] as const;
    expect(rows('{if day = |')).toEqual(week.map(([number, name]) => [`weekday = ${number}}`, name, number === '2' ? 'dinsdag' : '']));
    expect(rows('{if weekday = |')).toEqual(week.map(([number, name]) => [`${number}}`, name, number === '2' ? '2' : '']));
    expect(rows('{if day = |', { scope: scopeOf(en) })[1]).toEqual(['weekday = 2}', 'Tuesday', 'Tuesday']);
    expect(chosen('{if day = din|}x{end}', 'weekday = 2}')).toBe('{if weekday = 2}|x{end}');
    expect(chosen('{if day != "|', 'weekday != 7}')).toBe('{if weekday != 7}|');
    expect(rows('{if weekday > |')).toEqual([['2}', '', '2']]);
  });

  test('nothing is offered for words that nothing else says', () => {
    for (const text of ['{if date = |', '{if greeting = |', '{if greeting = "Goede|']) expect([text, at(text).found]).toEqual([text, null]);
    const line: ScopeValue = { kind: 'words', text: 'Nog ongeveer 2 uur' };
    expect(at('{if line = |', { scope: scopeOf(nl, { place: 'heroLine', line }) }).found).toBeNull();
  });

  test('whatever is offered says the same on a screen in another language', () => {
    const turned = (one: Device): Device => ({ ...one, capabilities: Object.fromEntries(Object.entries(one.capabilities).map(([id, own]) => [id, typeof own.value === 'boolean' ? { ...own, value: !own.value } : own])) });
    let compared = 0;
    for (const one of [...house, ...house.map(turned), ...DEVICES]) for (const place of ['greeting', 'heroLine'] as const) {
      const scopes = [nl, en].map((t) => scopeOf(t, { place, slots: { it: { deviceId: one.id } }, getDevice: () => one, value: { kind: 'cap', cap: Object.values(one.capabilities)[0]! }, line: { kind: 'words', text: t('hero.solarNow') } }));
      for (const { name } of scopes[0]!.names()) for (const sign of ['=', '!=']) for (const scope of scopes) {
        const text = `{if ${name} ${sign} `;
        const found = complete(text, text.length, scope, scope.t);
        for (const { insert, now, label } of found?.items ?? []) {
          const whole = `${text.slice(0, found!.from)}${insert}yes{else}no{end}`;
          const parsed = parseValueText(whole);
          if (!parsed.ok) throw new Error(`${whole} cannot be read`);
          const said = scopes.map((screen) => fillText(parsed, screen));
          expect([one.name, whole, said[1]]).toEqual([one.name, whole, said[0]]);
          // what it is now is what holds; a number in the list can have fewer decimals than it really has
          if (now !== '' && !/\d\}$/.test(label)) expect([one.name, whole, said[0]]).toEqual([one.name, whole, sign === '=' ? 'yes' : 'no']);
          compared += 1;
        }
      }
    }
    expect(compared).toBeGreaterThan(500);
  });

  test('no words after what only works with a number', () => {
    for (const text of ['{if day < |}{end}', '{if day >= |', '{if lamp.onoff > |', '{if cv.thermostat_mode < |']) expect([text, at(text, more).found]).toEqual([text, null]);
  });

  test('nothing for what is not known', () => {
    expect(at('{if zolder = |').found).toBeNull();
    expect(at('{if = |').found).toBeNull();
    expect(at('{if net > 0 0 |').found).toBeNull();
  });

  test('after a comparison another one, or the end', () => {
    for (const text of ['{if net > 0 |', '{if day = "x" |', '{if (net > 0) |', '{if (net > 0)|']) expect([text, labels(text)]).toEqual([text, ['and', 'or', '}']]);
    expect(labels('{if net > 0 a|')).toEqual(['and']);
    expect(chosen('{if net > 0 |}{end}', 'and')).toBe('{if net > 0 and |}{end}');
    expect(chosen('{if (net > 0)|}{end}', 'or')).toBe('{if (net > 0) or |}{end}');
    expect(chosen('{if net > 0 |', '}')).toBe('{if net > 0 }|');
  });

  test('nothing to compare with or to go on with where that stands there already', () => {
    for (const text of ['{if net |> 0}a{end}', '{if net | > 0}a{end}', '{if net |and lamp}a{end}', '{if net | or lamp}a{end}', '{if net > 0 | and lamp}a{end}', '{if (net |> 0) and lamp}a{end}']) expect([text, at(text, more).found]).toEqual([text, null]);
    // before another name, a turn around or a bracket no name fits, and before a value no other one
    for (const text of ['{if | net > 0}a{end}', '{if |not net}a{end}', '{if |(net > 0)}a{end}', '{if net > | 0}a{end}']) expect([text, at(text, more).found]).toEqual([text, null]);
    // behind a name between brackets something can come
    expect(labels('{if (net |) and lamp}a{end}', more)).toEqual(['>', '>=', '<', '<=', '=', '!=', 'and', 'or']);
  });

  test('what stands there can be replaced, and the rest of the condition stays', () => {
    expect(chosen('{if |net > 0}a{end}', 'hour', more)).toBe('{if hour |> 0}a{end}');
    expect(chosen('{if |and lamp}a{end}', 'net', more)).toBe('{if net |and lamp}a{end}');
    expect(chosen('{if net >| 0}a{end}', '>=', more)).toBe('{if net >= |0}a{end}');
    expect(chosen('{if lamp > |0 and net}a{end}', '80', more)).toBe('{if lamp > 80| and net}a{end}');
    expect(chosen('{if lamp > |and net}a{end}', '80', more)).toBe('{if lamp > 80| and net}a{end}');
    expect(chosen('{if cv.thermostat_mode = |"cool"}a{end}', '"heat"}', more)).toBe('{if cv.thermostat_mode = "heat"}|a{end}');
    expect(chosen('{if net > 0 o|r lamp}a{end}', 'or', more)).toBe('{if net > 0 or |lamp}a{end}');
  });

  test('what comes out can be read', () => {
    let text = '|';
    for (const [typed, label] of [['', '{if …}'], ['ho', 'hour'], ['', '<'], ['12', '12}'], ['voor {', 'time}']] as const) text = chosen(text.replace('|', `${typed}|`), label, { force: typed === '' });
    expect(text).toBe('{if hour < 12}voor {time}|{else}{end}');
    expect(parseValueText(text.replace('|', '')).ok).toBe(true);
  });
});

describe('a choice in the text', () => {
  test('can be put in, with the caret where its condition comes', () => {
    expect(chosen('{i|', 'if …')).toBe('{if |}{else}{end}');
    expect(chosen('{|} en', 'if …')).toBe('{if |}{else}{end} en');
    expect(CHOICE).toEqual({ insert: '{if }{else}{end}', caret: 4 });
  });

  test('can be carried on and closed while it is open', () => {
    const last = (text: string) => itemsOf(text).slice(-5).map(({ label, about }) => [label, about]);
    expect(last('{if net}ja{|').slice(1)).toEqual([['elif …', 'anders, met een voorwaarde'], ['else}', 'als niets ervan klopt'], ['end}', 'einde van de keuze'], [PICK, '']]);
    expect(labels('{if net}ja{e|')).toEqual(['elif …', 'else}', 'end}', PICK]);
    expect(labels('{if net}ja{else}nee{e|')).toEqual(['end}', PICK]);
    expect(labels('{if net}ja{else}nee{end}{e|')).toEqual([PICK]);
    expect(labels('{if net}{if net}{else}{end}{e|')).toEqual(['elif …', 'else}', 'end}', PICK]);
    expect(chosen('{if net}ja{e|', 'elif …')).toBe('{if net}ja{elif |}');
    expect(chosen('{if net}ja{e|', 'end}')).toBe('{if net}ja{end}|');
  });

  test('stays whole when the caret comes in one of its words', () => {
    for (const text of ['{|if net > 0}a{end}', '{i|f lamp.onoff}x{end}', '{if| lamp.onoff}x{end}', '{if net}a{el|if day}b{end}', '{if net}a{e|lse}b{end}', '{if net}a{else}b{en|d}']) {
      for (const force of [false, true]) expect([text, at(text, { ...more, force }).found]).toEqual([text, null]);
    }
    // without a condition it is still being made; one that is closed already keeps its end
    expect(chosen('{if|}', 'if …')).toBe('{if |}{else}{end}');
    expect(chosen('{if|}x{end}', 'if …')).toBe('{if |}x{end}');
    expect(chosen('{if net}{if|}{end}', 'if …')).toBe('{if net}{if |}{else}{end}{end}');
    expect(chosen('{if net}a{elif|}b{end}', 'elif …')).toBe('{if net}a{elif |}b{end}');
  });

  test('gets no second end, and nothing after what is left', () => {
    const last = (text: string) => labels(text, { force: true }).filter((label) => /^\{?(?:if|elif|else|end)\b/.test(label));
    expect(last('{if net}a|{end}')).toEqual(['{if …}', '{elif …}', '{else}']);
    expect(last('{if net}a|{else}b{end}')).toEqual(['{if …}', '{elif …}']);
    expect(last('{if net}a|{elif day}b{end}')).toEqual(['{if …}', '{elif …}']);
    expect(last('{if net}a{else}b|{end}')).toEqual(['{if …}']);
    expect(last('{if net}a|{if day}b{else}c{end}')).toEqual(['{if …}', '{elif …}', '{else}', '{end}']);
    expect(last('{if net}{if day}b|{else}c{end}')).toEqual(['{if …}', '{elif …}', '{end}']);
  });

  test('nothing after its other words', () => {
    for (const text of ['{else |', '{end x|', '{end |}']) expect([text, at(text).found]).toEqual([text, null]);
  });
});

describe('outside the braces', () => {
  test('nothing by itself', () => {
    for (const text of ['|', 'Hallo|', 'Hallo |{time}', '{time}|', '{{|', '{{dit|}}', '{{dit}}|', '}|', '{|{dit}}']) expect([text, at(text).found]).toEqual([text, null]);
  });

  test('everything when it is asked for, braces and all', () => {
    const { found } = at('Hallo |, {day}', { force: true });
    expect(found).toMatchObject({ from: 6, to: 6, heading: 'Wat je kunt invoegen' });
    expect(found?.items.slice(0, 2)).toEqual([{ insert: '{greeting}', label: '{greeting}', about: 'de gewone begroeting', now: 'Goedenavond' }, { insert: '{time}', label: '{time}', about: 'de tijd', now: '19:08' }]);
    expect(found?.items.slice(-2).map(({ label }) => label)).toEqual(['{if …}', PICK]);
    expect(chosen('Hallo |, {day}', '{accu.name}', { force: true })).toBe('Hallo {accu.name}|, {day}');
    expect(chosen('{{|}}', '{time}', { force: true })).toBe('{{{time}|}}');
  });

  test('inside the braces it makes no difference', () => {
    for (const text of ['{da|', '{buiten|', '{if hour |', '{buiten:|']) expect(itemsOf(text, { force: true })).toEqual(itemsOf(text));
  });
});

describe('a device that was chosen from the list', () => {
  const put = (marked: string, name = 'zolder') => {
    const { text, found } = at(marked, { force: true });
    const { text: after, caret } = putSlot(text, found!, name);
    return `${after.slice(0, caret)}|${after.slice(caret)}`;
  };
  test('takes the place of what was typed, with braces unless it stands in a condition', () => {
    expect([put('Hallo |!'), put('{|'), put('{bui|} x'), put('{buiten|:number}'), put('{if |}{end}'), put('{if ho| > 5}{end}'), put('{if net > 0 and |')])
      .toEqual(['Hallo {zolder}|!', '{zolder}|', '{zolder}| x', '{zolder}|', '{if zolder |}{end}', '{if zolder |> 5}{end}', '{if net > 0 and zolder |']);
  });
});

test('a text that can be read stays so, wherever the caret is and whatever is taken', () => {
  const texts = [
    'Hoi {accu:number} en {time}.', '{if net > 0}a{else}b{end}', '{if net > 0}a{elif lamp.onoff}{day}{else}c{end}', '{if net and lamp}x{end}', '{if (net > 0 or not lamp) and accu > 5}x{end}', '{ if lamp.onoff = true }x{end}',
    '{if lamp.onoff}{if accu < 3}y{end}{else}z{end}', '{if day = "maandag"}x{end}', '{if net>0}x{end}',
  ];
  /** Whether a text can be read, or can once what comes next is filled in. */
  const ends = (text: string, caret: number, more_: number): boolean => {
    if (parseValueText(text).ok) return true;
    const next = more_ > 0 && text[caret - 1] === ' ' ? complete(text, caret, more.scope, nl) : null;
    return next?.items.some(({ insert, caret: to = insert.length }) => ends(text.slice(0, next.from) + insert + text.slice(next.to), next.from + to, more_ - 1)) ?? false;
  };
  for (const text of texts) for (let caret = 0; caret <= text.length; caret += 1) for (const force of [false, true]) {
    const found = complete(text, caret, more.scope, nl, force);
    for (const { insert, label, action, caret: to = insert.length } of found?.items ?? []) {
      if (!action) expect([text, caret, label, ends(text.slice(0, found!.from) + insert + text.slice(found!.to), found!.from + to, 2)]).toEqual([text, caret, label, true]);
    }
  }
});

test('never throws, whatever is typed and wherever the caret is', () => {
  const signs = ['{', '}', ':', '"', '<', '>', '=', '(', ')', '.', ' ', 'if ', 'else', 'end', 'and ', 'net', 'buiten', 'number', '1', '\n', '🔋'];
  let seed = 7;
  const next = (max: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % max; };
  const scope = scopeOf();
  for (let i = 0; i < 400; i += 1) {
    const text = Array.from({ length: next(14) }, () => signs[next(signs.length)]!).join('');
    for (let caret = 0; caret <= text.length; caret += 1) {
      const found = complete(text, caret, scope, nl, i % 2 === 0);
      if (!found) continue;
      expect(found.items.length).toBeGreaterThan(0);
      expect(found.from <= caret && caret <= found.to).toBe(true);
    }
  }
  const broken: ValueScope = { t: nl, now: NOW, names: () => [{ name: 'net', about: '', group: 'house' }], read: () => { throw new Error('no'); } };
  expect(rows('{|', { scope: broken })[0]).toEqual(['net}', '', '–']);
  for (const text of ['{net|', '{net:|', '{if net |', '{if net > |']) expect(() => at(text, { scope: broken })).not.toThrow();
});

describe('a condition that stands by itself', () => {
  const alone = (marked: string, force = false): { text: string; found: Completion | null } => {
    const caret = marked.indexOf('|');
    const text = marked.replace('|', '');
    return { text, found: completeCondition(text, caret, more.scope, nl, force) };
  };
  const words = (marked: string, force?: boolean): string[] => alone(marked, force).found?.items.map(({ label }) => label) ?? [];

  test('has what one in a text has, without what would close its braces', () => {
    expect(words('|')).toEqual(labels('{if |}', more));
    expect(words('hour > 9 |')).not.toContain('}');
    expect(words('hour > 9 |').length).toBeGreaterThan(0);
    for (const marked of ['|', 'ho|', 'hour |', 'hour > |', 'cv.thermostat_mode = |']) {
      for (const { insert, label } of alone(marked).found!.items) expect([marked, insert.includes('}'), label.endsWith('}')]).toEqual([marked, false, false]);
    }
  });

  test('takes the place of what is typed, in the text as it is', () => {
    const { text, found } = alone('hour > 9 and wee|');
    const item = found!.items.find(({ label }) => label === 'weekday')!;
    expect(text.slice(0, found!.from) + item.insert + text.slice(found!.to)).toMatch(/^hour > 9 and weekday/);
    expect(found!.from).toBe('hour > 9 and '.length);
    for (const text of ['', 'hour', 'hour > 9', 'a } b', '{', '"']) for (let caret = 0; caret <= text.length; caret += 1) {
      const here = completeCondition(text, caret, more.scope, nl, true);
      if (here) expect(0 <= here.from && here.from <= caret && caret <= here.to && here.to <= text.length).toBe(true);
    }
  });
});

test('a text about one device offers what that has, and no other device to choose', () => {
  const spec: DeviceTileSpec = { kind: 'sensor', id: 't', size: 'single', deviceId: 'meter', capabilityId: 'measure_power', showCapabilityTitle: false };
  const scope = createTemplateScope({ spec, device: meter, view: tileView(spec, meter, nl), place: 'plan', slots: {}, now: NOW, t: nl, snapshot: snapshot(DEVICES), net: null, getDevice: (id) => (id === 'meter' ? meter : undefined) });
  expect(rows('{|', { scope })).toEqual([
    ['value}', 'hoofdwaarde', '1,8 kW'], ['state}', 'de stand in woorden', ''], ['name}', 'de naam', 'Meter'], ['room}', 'de kamer', ''], ['measure_power}', 'measure_power', '1,8 kW'],
    ['time}', 'de tijd', '19:08'], ['date}', 'de datum', 'dinsdag 24 november'], ['day}', 'de dag', 'dinsdag'], ['measure_power.l1}', 'Vermogen fase 1', '210 W'], ['if …', 'Keuze invoegen', ''],
  ]);
  // yes or no is for a condition
  expect(labels('{if |', { scope })).toEqual(expect.arrayContaining(['active', 'alarm', 'warn', 'unavailable', 'measure_power', 'hour']));
  for (const text of ['|', '{|', '{if |', '{if measure|', '{me|', '{zolder|']) expect([text, labels(text, { scope, force: true })]).toEqual([text, expect.not.arrayContaining([PICK])]);
  expect(at('{zolder|', { scope }).found).toBeNull();
});
