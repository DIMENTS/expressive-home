import { describe, expect, test } from 'vitest';
import type { Capability, Device, HomeySnapshot, RawHomey } from '../../src/homey/types';
import { toSnapshot } from '../../src/homey/map';
import { houseNet } from '../../src/dashboard/hero';
import { createTranslate, type Translate } from '../../src/i18n';
import { houseRaw } from '../../src/mock/house';
import { checkComparisons, checkNames } from '../../src/value-text/errors';
import { fillText, truthOf } from '../../src/value-text/evaluate';
import { parseValueText } from '../../src/value-text/parse';
import { createScope, needsOf, slotMain, type ScopeFacts } from '../../src/value-text/scope';
import type { Slots, ValuePlace } from '../../src/value-text/types';
import { cap, device, snapshot } from '../helpers/build';

const nl = createTranslate('nl');
const en = createTranslate('en');
const NOW = new Date(2026, 10, 24, 19, 8);
const PLACES: ValuePlace[] = ['greeting', 'title', 'heroName', 'heroLine', 'note'];
const minutesAgo = (minutes: number): string => new Date(NOW.getTime() - minutes * 60_000).toISOString();

const yesNo = (id: string, value: boolean | null, partial: Partial<Capability> = {}) => cap(id, { type: 'boolean', value, ...partial });
const outside = device({ id: 'out', name: 'Buitensensor', deviceClass: 'sensor', zoneId: 'garden', caps: [
  cap('measure_temperature', { title: 'Temperatuur', units: '°C', decimals: 1, value: 11.4, lastUpdated: minutesAgo(12) }), cap('measure_humidity', { title: 'Vochtigheid', units: '%', value: 78 }),
  cap('measure_battery', { title: 'Batterij', units: '%', value: 90 }),
] });
const lamp = device({ id: 'lamp', name: 'Eettafel', deviceClass: 'light', zoneId: 'living', caps: [
  yesNo('onoff', true, { setable: true, lastUpdated: minutesAgo(90) }), cap('dim', { setable: true, min: 0, max: 1, value: 0.8, lastUpdated: minutesAgo(5) }),
] });
const water = device({ id: 'water', name: 'Watertank', caps: [cap('tank_capacity', { value: 90, units: 'L' }), cap('measure_content_volume', { value: 58, units: 'L', lastUpdated: minutesAgo(3) })] });
const accu = device({ id: 'accu', name: 'Accu', deviceClass: 'battery', caps: [cap('measure_power', { units: 'W', value: 620 }), cap('measure_voltage', { units: 'V', value: 13.5 }), cap('measure_current', { units: 'A', value: 46 }), cap('measure_battery', { units: '%', value: 76 })] });
const lock = device({ id: 'lock', name: 'Voordeur', deviceClass: 'lock', zoneId: 'nowhere', caps: [yesNo('locked', true, { setable: true, lastUpdated: minutesAgo(60) })] });
const meter = device({ id: 'meter', name: 'Meter', energy: { cumulative: true, homeBattery: false }, caps: [
  cap('measure_power', { units: 'W', value: 640 }), cap('measure_power.l1', { title: 'Vermogen fase 1', units: 'W', value: 210 }), cap('meter_power', { units: 'kWh', value: 8412 }),
] });
const panel = (value: number | null = 1840) => device({ id: 'panel', name: 'Zonnepaneel', deviceClass: 'solarpanel', caps: [cap('measure_power', { units: 'W', value })] });
const DEVICES = [outside, lamp, water, accu, lock, meter, panel()];
const ZONES = { garden: { id: 'garden', name: 'Tuin', parentId: null }, living: { id: 'living', name: ' ', parentId: null } };
const SLOTS: Slots = { buiten: { deviceId: 'out' }, lamp: { deviceId: 'lamp' }, tank: { deviceId: 'water' }, accu: { deviceId: 'accu' }, deur: { deviceId: 'lock' }, meter: { deviceId: 'meter' }, vocht: { deviceId: 'out', capabilityId: 'measure_humidity' }, weg: { deviceId: 'gone' } };

const factsOf = (t: Translate, partial: Partial<ScopeFacts> = {}, devices: Device[] = DEVICES): ScopeFacts => {
  const hub: HomeySnapshot = snapshot(devices, { zones: ZONES });
  return { place: 'note', slots: SLOTS, now: NOW, t, snapshot: hub, getDevice: (id) => (Object.hasOwn(hub.devices, id) ? hub.devices[id] : undefined), net: houseNet(hub), ...partial };
};
const readable = (text: string) => {
  const parsed = parseValueText(text);
  if (!parsed.ok) throw new Error(`${text} cannot be read`);
  return parsed;
};
const fill = (text: string, partial: Partial<ScopeFacts> = {}, devices?: Device[], t: Translate = nl) => fillText(readable(text), createScope(factsOf(t, partial, devices)));
const both = (text: string, partial?: Partial<ScopeFacts>, devices?: Device[]) => [fill(text, partial, devices), fill(text, partial, devices, en)];
const holds = (condition: string, partial: Partial<ScopeFacts> = {}, devices?: Device[]) => {
  const [node] = readable(`{if ${condition}}x{end}`).nodes;
  if (node?.type !== 'choice') throw new Error(condition);
  return truthOf(node.branches[0]!.when!, createScope(factsOf(nl, partial, devices)));
};
/** The outside sensor or another device, changed. */
const with_ = (id: string, change: Partial<Device>): Device[] => DEVICES.map((one) => (one.id === id ? { ...one, ...change } : one));

describe('the clock', () => {
  test.each<[string, string, string]>([
    ['time', '19:08', '19:08'], ['date', 'dinsdag 24 november', 'Tuesday 24 November'], ['day', 'dinsdag', 'Tuesday'], ['hour', '19', '19'], ['minute', '8', '8'], ['weekday', '2', '2'],
  ])('%s', (name, dutch, english) => {
    for (const place of PLACES) expect(both(`{${name}}`, { place })).toEqual([dutch, english]);
  });

  test('the greeting of the hour, only in a greeting', () => {
    expect(both('{greeting}', { place: 'greeting' })).toEqual(['Goedenavond', 'Good evening']);
    expect(both('{greeting}', { place: 'greeting', now: new Date(2026, 10, 24, 8, 0) })).toEqual(['Goedemorgen', 'Good morning']);
    for (const place of PLACES.slice(1)) expect(createScope(factsOf(nl, { place })).read('greeting')).toEqual({ kind: 'missing' });
  });

  test('can be compared, with Monday as the first day', () => {
    expect([holds('hour >= 19'), holds('hour < 19'), holds('minute = 8'), holds('weekday = 2'), holds('day = "dinsdag"')]).toEqual([true, false, true, true, true]);
    const on = (day: number) => fill('{weekday}', { now: new Date(2026, 10, day, 12) });
    expect([on(23), on(28), on(29)]).toEqual(['1', '6', '7']);
  });
});

describe('a device', () => {
  test('its main value and everything else it has', () => {
    expect(both('{buiten}')).toEqual(['11,4 °C', '11.4 °C']);
    expect(both('{buiten:number}°')).toEqual(['11,4°', '11.4°']);
    expect(both('{buiten.measure_humidity}')).toEqual(['78%', '78%']);
    expect(both('{buiten.name} in {buiten.room}')).toEqual(['Buitensensor in Tuin', 'Buitensensor in Tuin']);
    // a tile without words says its value
    expect(both('{buiten.state}')).toEqual(['11,4 °C', '11.4 °C']);
    expect(both('{lamp.state}')).toEqual(['Aan · 80%', 'On · 80%']);
    // a value with a dot in its own name
    expect(both('{meter.measure_power.l1}')).toEqual(['210 W', '210 W']);
  });

  test('its room when it is in none, or in one without a name', () => {
    expect(both('({accu.room})')).toEqual(['()', '()']);
    expect(both('({deur.room})')).toEqual(['()', '()']);
    expect(holds('accu.room')).toBe(false);
    expect(both('{lamp.room}')).toEqual(['Kamer zonder naam', 'Unnamed room']);
    expect(both('{buiten.room}', { snapshot: null })).toEqual(['–', '–']);
    expect(both('{buiten.name}', {}, with_('out', { name: '  ' }))).toEqual(['Naamloos apparaat', 'Unnamed device']);
  });

  test('how long ago it changed', () => {
    expect(both('{buiten:age}')).toEqual(['12 minuten', '12 minutes']);
    // a lamp at 80% changed when it was dimmed or switched, whichever came last
    expect([fill('{lamp:age}'), fill('{lamp.state:age}'), fill('{lamp.onoff:age}')]).toEqual(['5 minuten', '5 minuten', '1 uur en 30 minuten']);
    expect([fill('{tank:age}'), fill('{deur.state:age}'), fill('{buiten.name:age}'), fill('{buiten.measure_humidity:age}')]).toEqual(['3 minuten', '1 uur', '–', '–']);
  });

  test('is true when it is there and can be reached, whatever its value', () => {
    expect([holds('buiten'), holds('accu'), holds('deur')]).toEqual([true, true, true]);
    const frozen = with_('out', { capabilities: { ...outside.capabilities, measure_temperature: { ...outside.capabilities['measure_temperature']!, value: 0 } } });
    expect([holds('buiten', {}, frozen), holds('buiten.measure_temperature', {}, frozen)]).toEqual([true, false]);
    const silent = with_('out', { capabilities: { ...outside.capabilities, measure_temperature: { ...outside.capabilities['measure_temperature']!, value: null } } });
    expect([holds('buiten', {}, silent), holds('buiten > 5', {}, silent), fill('{buiten}', {}, silent)]).toEqual([true, null, '–']);
  });

  test('its main value can be compared, and its state is no when it is off', () => {
    expect([holds('buiten > 11'), holds('lamp > 50'), holds('tank < 60'), holds('accu >= 76'), holds('vocht = 78')]).toEqual([true, true, false, true, true]);
    expect([holds('lamp.state'), holds('deur.state'), holds('deur.locked')]).toEqual([true, false, true]);
    const off = with_('lamp', { capabilities: { ...lamp.capabilities, onoff: { ...lamp.capabilities['onoff']!, value: false } } });
    expect([holds('lamp.state', {}, off), holds('lamp', {}, off), holds('lamp.dim > 50', {}, off)]).toEqual([false, true, true]);
  });

  test('a value it does not have is missing', () => {
    const scope = createScope(factsOf(nl));
    for (const name of ['buiten.onoff', 'buiten.', 'buiten.level', 'buiten.constructor', 'buiten.__proto__']) expect([name, scope.read(name)]).toEqual([name, { kind: 'missing' }]);
  });

  test.each<[string, Partial<ScopeFacts>, Device[] | undefined]>([
    ['that cannot be reached', {}, with_('out', { available: false })], ['that is shown as if it cannot be', { away: 'buiten' }, undefined],
  ])('one %s keeps its name and its room, and nothing else', (_, partial, devices) => {
    expect(both('{buiten} {buiten.measure_humidity} {buiten.state}', partial, devices)).toEqual(['– – –', '– – –']);
    expect(both('{buiten.name}, {buiten.room}', partial, devices)).toEqual(['Buitensensor, Tuin', 'Buitensensor, Tuin']);
    expect([holds('buiten', partial, devices), holds('buiten > 5', partial, devices), holds('buiten.measure_humidity', partial, devices)]).toEqual([false, null, null]);
    expect(fill('{lamp}', partial, devices)).toBe('80%');
  });

  test('one that is gone has nothing left', () => {
    expect(fill('{weg} {weg.name} {weg.room} {weg.state} {weg.dim}')).toBe('– – – – –');
    expect([holds('weg'), holds('not weg'), holds('weg.dim > 5')]).toEqual([false, true, null]);
  });

  test('a name that has no device yet is certainly not there', () => {
    const scope = createScope(factsOf(nl, { slots: undefined }));
    expect([scope.read('buiten'), scope.read('buiten.name'), scope.read('buiten.measure_humidity')]).toEqual([{ kind: 'unknown', is: false }, { kind: 'unknown' }, { kind: 'unknown' }]);
    expect(fill('{buiten}{if buiten}ja{else}nee{end}', { slots: undefined })).toBe('–nee');
  });
});

describe('the main value of a device', () => {
  const main = (of: Device, capabilityId?: string, t: Translate = nl) => {
    const slots = { it: { deviceId: of.id, ...(capabilityId ? { capabilityId } : {}) } };
    return fill('{it}', { slots }, [of], t);
  };
  const changed = (of: Device, values: Record<string, Capability['value']>): Device =>
    ({ ...of, capabilities: Object.fromEntries(Object.entries(of.capabilities).map(([id, one]) => [id, id in values ? { ...one, value: values[id]! } : one])) });

  test('is the value that was chosen', () => {
    expect([main(outside, 'measure_humidity'), main(lamp, 'onoff'), main(accu, 'measure_power'), main(outside, 'measure_co2')]).toEqual(['78%', 'Aan', '620 W', '–']);
    expect(slotMain(outside, 'measure_co2', nl)).toEqual({ kind: 'unknown', is: true });
  });

  test('is otherwise what its tile is about', () => {
    expect([main(outside), main(lamp), main(water), main(meter)]).toEqual(['11,4 °C', '80%', '64%', '640 W']);
    expect([main(lock), main(lock, undefined, en), main(changed(lock, { locked: false }))]).toEqual(['Op slot', 'Locked', 'Van slot']);
  });

  test('of a home battery is its charge, wherever that stands', () => {
    expect(main(accu)).toBe('76%');
    expect(main(device({ id: 'b', caps: [cap('measure_power', { value: 5, units: 'W' }), cap('battery_soc', { value: 41, units: '%' })] }))).toBe('41%');
    // the battery inside a sensor is no such thing
    expect(main(outside)).toBe('11,4 °C');
  });

  test('of what is off or closed is that word, and not how bright it was', () => {
    expect([main(changed(lamp, { onoff: false })), main(changed(lamp, { onoff: false }), undefined, en)]).toEqual(['Uit', 'Off']);
    const blind = (value: number) => device({ id: 'c', deviceClass: 'blinds', caps: [cap('windowcoverings_set', { setable: true, min: 0, max: 1, value })] });
    expect([main(blind(0.6)), main(blind(0))]).toEqual(['60%', 'Dicht']);
    // without a brightness there is only the word
    expect(main(changed(lamp, { dim: null }))).toBe('Aan');
  });

  describe('of what is off or closed still counts as none', () => {
    const blind = (value: number | null, more: Capability[] = []) => device({ id: 'c', deviceClass: 'blinds', caps: [cap('windowcoverings_set', { setable: true, min: 0, max: 1, value }), ...more] });
    const fan = (on: boolean | null, speed: number | null, more: Capability[] = []) => device({ id: 'f', deviceClass: 'fan', caps: [yesNo('onoff', on, { setable: true }), cap('fan_speed', { setable: true, min: 0, max: 1, value: speed }), ...more] });
    const of = (one: Device) => ({ slots: { it: { deviceId: one.id } } });
    const that = (condition: string, one: Device) => holds(condition, of(one), [one]);

    test.each<[string, Device, boolean | null]>([
      ['a blind', blind(0), true], ['a lamp', changed(lamp, { onoff: false }), true], ['a lamp that does not say how bright it was', changed(lamp, { onoff: false, dim: null }), true], ['a fan', fan(false, 0.4), true],
      ['a fan that does not say how fast it was', fan(false, null), true], ['a fan with an alarm', fan(false, 0.4, [yesNo('alarm_generic', true)]), true], ['a blind with an alarm', blind(0, [yesNo('alarm_tamper', true)]), true],
      ['a blind that is open', blind(0.6), false], ['a lamp that is on', lamp, false],
      // what is not known claims nothing
      ['a blind that does not tell', blind(null), null], ['a lamp that does not say whether it is on', changed(lamp, { onoff: null }), null], ['a lamp that is on without saying how bright', changed(lamp, { dim: null }), null],
    ])('%s', (_, one, none) => {
      expect([that('it = 0', one), that('it < 20', one), that('it > 0', one), that('it != 0', one)]).toEqual([none, none, none === null ? null : !none, none === null ? null : !none]);
      expect(that('it', one)).toBe(true);
    });

    test('so that a text never says it is open or bright', () => {
      const say = (text: string, one: Device) => fill(text, of(one), [one]);
      expect([say('{if it = 0}Dicht{else}Open{end}', blind(0)), say('{if it < 50}Dicht of bijna{else}Ver open{end}', blind(0))]).toEqual(['Dicht', 'Dicht of bijna']);
      expect(say('{if it < 20}Bijna donker{else}Licht genoeg{end}', changed(lamp, { onoff: false }))).toBe('Bijna donker');
      expect([that('it = "Dicht"', blind(0)), that('it != "Dicht"', blind(0))]).toEqual([true, false]);
    });

    test('and is that number where a text asks for one', () => {
      expect(fill('{it} {it:number}% {it:0} {it:unit} {it:upper} {it:full}', of(blind(0)), [blind(0)])).toBe('Dicht 0% 0% % DICHT Dicht');
      expect(main(fan(false, 0.4, [yesNo('alarm_generic', true, { title: 'Storing' })]))).toBe('Storing · Uit');
    });
  });

  test('is not the volume, the battery or the progress of a device', () => {
    const hub = toSnapshot(houseRaw('nl') as RawHomey);
    const of = (id: string) => main(Object.values(hub.devices).find((one) => one.name === id)!);
    expect(['Televisie', 'Robotstofzuiger', 'Wasmachine', 'Grasmaaier', 'Ontvochtiger'].map(of)).toEqual(['Aan · volume 18%', 'In het dock · 100%', 'Bezig · nog 42 min', 'In het laadstation · 100%', 'Droogt · 62% · naar 50%']);
    // that of a car is its charge
    expect(['Auto', 'Thuisaccu', 'Ventilator', 'Stekker', 'Rookmelder', 'Slimme meter'].map((id) => (Object.values(hub.devices).some((one) => one.name === id) ? of(id) : null))).toEqual(['64%', '76%', '40%', null, 'Geen rook', '412 W']);
  });

  test('never fails, and is a dash when there is nothing to say', () => {
    expect([main(device({ id: 'x' })), main(device({ id: 'x', caps: [cap('measure_power')] })), main(device({ id: 'x', caps: [cap('tank_level')] }))]).toEqual(['–', '–', '–']);
    expect(slotMain({ ...lamp, available: false }, undefined, nl)).toEqual({ kind: 'unknown', is: false });
    const hub = toSnapshot(houseRaw('en') as RawHomey);
    for (const one of Object.values(hub.devices)) expect([one.name, slotMain(one, undefined, en).kind]).not.toEqual([one.name, 'missing']);
  });
});

describe('the state of a device as a condition', () => {
  const is = (one: Device) => holds('it.state', { slots: { it: { deviceId: one.id } } }, [one]);
  const of = (deviceClass: string, ...caps: Capability[]) => device({ id: 'x', deviceClass, caps });
  const only = (id: string, value: Capability['value'], partial: Partial<Capability> = {}) => of('sensor', cap(id, { type: 'boolean', value, ...partial }));
  const playing = (value: boolean | null) => yesNo('speaker_playing', value, { setable: true });
  const power = (value: boolean | null) => yesNo('onoff', value, { setable: true });

  test.each(['alarm_contact', 'alarm_smoke', 'alarm_water', 'alarm_motion', 'presence', 'alarm_generic'])('follows a sensor that says yes or no: %s', (id) => {
    expect([is(only(id, true)), is(only(id, false)), is(only(id, null))]).toEqual([true, false, null]);
  });

  test('never says that something is open, on or wrong while it is not', () => {
    const say = (one: Device) => fill('{if it.state}JA{else}NEE{end}', { slots: { it: { deviceId: 'x' } } }, [one]);
    expect(['alarm_contact', 'alarm_smoke', 'alarm_water', 'alarm_motion'].map((id) => say(only(id, false)))).toEqual(['NEE', 'NEE', 'NEE', 'NEE']);
    const hub = toSnapshot(houseRaw('nl') as RawHomey);
    const named = (name: string) => Object.values(hub.devices).find((one) => one.name === name)!;
    for (const name of ['Rookmelder', 'Lekmelder', 'Keukenradio', 'Koelkast', 'Voordeur', 'Garagedeur', 'Rolluik', 'Robotstofzuiger', 'Laadpaal']) expect([name, is(named(name))]).toEqual([name, false]);
    for (const name of ['Raam', 'Bewegingssensor', 'Muziek', 'Televisie', 'Thermostaat', 'Radiator', 'Wasmachine', 'Ontvochtiger', 'Ventilator', 'Slimme meter']) expect([name, is(named(name))]).toEqual([name, true]);
  });

  test('is no for a number that is nothing, a choice that is off and a player that waits', () => {
    expect([0, 3, null].map((value) => is(only('measure_temperature', value, { type: 'number' })))).toEqual([false, true, null]);
    expect(['off', 'eco', null].map((value) => is(only('program', value, { type: 'enum', options: [{ id: 'off', title: 'Uit' }, { id: 'eco', title: 'Zuinig' }] })))).toEqual([false, true, null]);
    const player = (...caps: Capability[]) => is(of('speaker', ...caps));
    expect([player(playing(true)), player(playing(false)), player(playing(false), power(true)), player(playing(null), power(true)), player(playing(true), power(false))]).toEqual([true, false, false, true, false]);
  });

  test('of what does not tell is not known, whatever its tile says then', () => {
    const range = { setable: true, min: 0, max: 1 };
    const silent = [
      of('speaker', playing(null)), of('speaker', cap('volume_set', { ...range, value: 0.2 })), of('socket', power(null)), of('light', power(null), cap('dim', { ...range, value: 0.5 })), of('lock', yesNo('locked', null)),
      of('blinds', cap('windowcoverings_set', range)), of('camera', cap('measure_battery', { value: 60 })), of('camera', yesNo('alarm_motion', null)), of('thermostat', power(null), cap('target_temperature', { setable: true, value: 21 })),
      of('fridge', cap('measure_temperature')), of('fridge', cap('measure_temperature', { value: 4 }), yesNo('alarm_contact', null)), of('dehumidifier', power(null)), of('button', cap('button', { type: 'boolean', getable: false, setable: true })), of('other'),
    ];
    for (const one of silent) expect([one.deviceClass, ...one.capabilityOrder, is(one)]).toEqual([one.deviceClass, ...one.capabilityOrder, null]);
    // cold without a door that tells, and drying without a switch that does
    expect([is(of('fridge', cap('measure_temperature', { value: 4 }))), is(of('dehumidifier', power(null), cap('target_humidity', { ...range, value: 0.5 }), cap('measure_humidity', { value: 62 })))]).toEqual([true, true]);
  });

  test('is that of the thing itself, not of an alarm it raises', () => {
    const door = (shut: boolean) => of('lock', yesNo('locked', shut, { setable: true }), yesNo('alarm_tamper', true, { title: 'Sabotage' }));
    expect([is(door(true)), is(door(false))]).toEqual([false, true]);
    expect(fill('{it.state}', { slots: { it: { deviceId: 'x' } } }, [door(true)])).toBe('Op slot · Sabotage');
  });
});

describe('the net power of the house', () => {
  const withPanel = (value: number | null) => [...DEVICES.slice(0, -1), panel(value)];
  test('is written as the big number writes it, everywhere', () => {
    for (const place of PLACES) expect(both('{net}', { place })).toEqual(['+1,2 kW', '+1.2 kW']);
    expect(both('{net}', {}, withPanel(340))).toEqual(['−300 W', '−300 W']);
    expect(both('{net:2}', {}, withPanel(1880))).toEqual(['+1,24 kW', '+1.24 kW']);
  });

  test('is nothing when it is shown as nothing', () => {
    expect(fill('{net}', {}, withPanel(640.3))).toBe('0 W');
    expect([holds('net > 0', {}, withPanel(640.3)), holds('net < 0', {}, withPanel(639.7)), holds('net', {}, withPanel(640.3))]).toEqual([false, false, false]);
    expect([holds('net > 0'), holds('net > 1000'), holds('net > 0', {}, withPanel(340))]).toEqual([true, true, false]);
  });

  test('is not known when the house does not measure it', () => {
    expect([fill('{net}', { net: null }), fill('{net}', {}, withPanel(null)), holds('net > 0', { net: null })]).toEqual(['–', '–', null]);
  });

  test('is not known while the panels or the meter cannot be reached, whatever they said last', () => {
    const text = '{if net > 0}Zon over: {net}{else}Geen zon over{end} | {zon}';
    const slots: Slots = { zon: { deviceId: 'panel' } };
    expect(fill(text, { slots })).toBe('Zon over: +1,2 kW | 1,8 kW');
    for (const id of ['panel', 'meter']) {
      const devices = with_(id, { available: false });
      expect([id, fill(text, { slots }, devices), fill('{net}', {}, devices)]).toEqual([id, `Geen zon over | ${id === 'panel' ? '–' : '1,8 kW'}`, '–']);
      expect([holds('net > 0', {}, devices), holds('not (net > 0)', {}, devices), holds('net', {}, devices)]).toEqual([null, null, null]);
    }
    // also where a text is only shown as if one of its devices is away
    expect(fill(text, { slots, away: 'zon' })).toBe('Geen zon over | –');
  });
});

describe('what only one place knows', () => {
  const counts = { on: 4, count: 1000, alarm: 0 };
  test('the title of a section counts', () => {
    expect(both('{on} van {count}, {alarm}', { place: 'title', counts })).toEqual(['4 van 1.000, 0', '4 van 1,000, 0']);
    expect([holds('alarm', { place: 'title', counts }), holds('on > 3', { place: 'title', counts })]).toEqual([false, true]);
    expect(fill('{on}', { place: 'title' })).toBe('–');
    for (const place of PLACES.filter((one) => one !== 'title')) for (const name of ['on', 'count', 'alarm']) expect(createScope(factsOf(nl, { place, counts })).read(name)).toEqual({ kind: 'missing' });
  });

  test('the big number has its value and its usual line', () => {
    const value = slotMain(accu, undefined, nl);
    const line = { kind: 'words', text: 'Nog ongeveer 2 uur' } as const;
    for (const place of ['heroName', 'heroLine'] as const) {
      expect(both('{value}: {line}', { place, value, line })).toEqual(['76%: Nog ongeveer 2 uur', '76%: Nog ongeveer 2 uur']);
      expect(fill('{value}: {line}.', { place, value })).toBe('76%: .');
      expect(fill('{value}', { place })).toBe('–');
      expect(holds('line', { place })).toBe(false);
    }
    for (const place of ['greeting', 'title', 'note'] as const) for (const name of ['value', 'line']) expect(createScope(factsOf(nl, { place, value, line })).read(name)).toEqual({ kind: 'missing' });
  });

  test('names that every object has, and words of the language itself, are missing', () => {
    for (const slots of [SLOTS, undefined]) {
      const scope = createScope(factsOf(nl, { slots }));
      for (const name of ['constructor', '__proto__', 'toString', 'constructor.name', '__proto__.name', 'Buiten', 'measure_temperature', 'name', 'level', 'active', '', '.name']) expect([name, scope.read(name)]).toEqual([name, { kind: 'missing' }]);
    }
  });
});

describe('a text on a floor plan, which is about the device it stands with', () => {
  const scope = createScope(factsOf(nl, { place: 'plan' }));

  test('knows nothing of the house, and no device can still be chosen for a name', () => {
    for (const name of ['net', 'greeting', 'on', 'zolder', 'zolder.measure_humidity', 'buiten', 'buiten.measure_humidity', 'measure_temperature']) expect([name, scope.read(name)]).toEqual([name, { kind: 'missing' }]);
    // everywhere else both are known
    for (const place of PLACES) expect([place, createScope(factsOf(nl, { place })).read('net').kind, createScope(factsOf(nl, { place })).read('zolder')]).toEqual([place, 'number', { kind: 'unknown', is: false }]);
  });

  test('knows the time', () => {
    expect([scope.names().map(({ name }) => name), scope.noDevices]).toEqual([['time', 'date', 'day', 'hour', 'minute', 'weekday'], true]);
    expect(fill('{day} {time}', { place: 'plan' })).toBe('dinsdag 19:08');
    expect(createScope(factsOf(nl)).noDevices).toBeUndefined();
  });
});

describe('the names a text can use', () => {
  const names = (place: ValuePlace, slots: Slots | undefined = {}, t: Translate = nl) => createScope(factsOf(t, { place, slots })).names();
  test('depend on the place', () => {
    const always = ['time', 'date', 'day', 'net', 'hour', 'minute', 'weekday'];
    expect(names('note').map(({ name }) => name)).toEqual(always);
    expect(names('greeting').map(({ name }) => name)).toEqual(['greeting', ...always]);
    expect(names('title').map(({ name }) => name)).toEqual(['on', 'count', 'alarm', ...always]);
    for (const place of ['heroName', 'heroLine'] as const) expect(names(place).map(({ name }) => name)).toEqual(['value', 'line', ...always]);
    expect(names('title').filter(({ onlyIf }) => onlyIf).map(({ name }) => name)).toEqual(['hour', 'minute', 'weekday']);
  });

  test('are explained, in both languages', () => {
    const about = (t: Translate) => Object.fromEntries(names('greeting', {}, t).map((one) => [one.name, one.about]));
    expect(about(nl)).toEqual({ greeting: 'de gewone begroeting', time: 'de tijd', date: 'de datum', day: 'de dag', net: 'zon min verbruik van het huis', hour: 'het uur, 0 tot 23', minute: 'de minuut', weekday: 'de dag als getal, maandag is 1' });
    expect(about(en)).toEqual({ greeting: 'the usual greeting', time: 'the time', date: 'the date', day: 'the day', net: 'solar minus use of the house', hour: 'the hour, 0 to 23', minute: 'the minute', weekday: 'the day as a number, Monday is 1' });
    expect(names('title', {}, en).slice(0, 3)).toEqual([{ name: 'on', about: 'how many are on', group: 'section' }, { name: 'count', about: 'how many there are', group: 'section' }, { name: 'alarm', about: 'how many have an alarm', group: 'section' }]);
    expect(names('heroLine').slice(0, 2)).toEqual([{ name: 'value', about: 'het grote getal', group: 'hero' }, { name: 'line', about: 'de gewone regel eronder', group: 'hero' }]);
  });

  test('include every device of the text, with all it has', () => {
    const ofSlots = (slots: Slots) => names('note', slots).filter(({ group }) => group === 'slot').map(({ name, about }) => [name, about]);
    expect(ofSlots({ buiten: { deviceId: 'out' } })).toEqual([
      ['buiten', 'Buitensensor'], ['buiten.measure_temperature', 'Temperatuur'], ['buiten.measure_humidity', 'Vochtigheid'], ['buiten.measure_battery', 'Batterij'],
      ['buiten.name', 'de naam'], ['buiten.room', 'de kamer'], ['buiten.state', 'de stand in woorden'],
    ]);
    // one that is gone keeps its name in the text
    expect(ofSlots({ weg: { deviceId: 'gone' } })).toEqual([['weg', 'Apparaat verdwenen'], ['weg.name', 'de naam'], ['weg.room', 'de kamer'], ['weg.state', 'de stand in woorden']]);
    const remote = device({ id: 'r', name: 'Knop', deviceClass: 'button', caps: [cap('button', { type: 'boolean', getable: false, setable: true }), cap('measure_battery', { value: 5 })] });
    expect(createScope(factsOf(nl, { slots: { knop: { deviceId: 'r' } } }, [remote])).names().map(({ name }) => name)).not.toContain('knop.button');
  });

  test('can all be read', () => {
    for (const place of PLACES) for (const t of [nl, en]) {
      const scope = createScope(factsOf(t, { place, slots: SLOTS }));
      for (const { name } of scope.names()) expect([name, scope.read(name).kind]).not.toEqual([name, 'missing']);
    }
  });

  test('are what a remark about a word that another screen has in its own language goes by', () => {
    const said = (condition: string, partial: Partial<ScopeFacts> = {}, devices?: Device[]) => {
      const text = `{if ${condition}}x{end}`;
      return [nl, en].map((t) => checkComparisons(readable(text), createScope(factsOf(t, partial, devices)), text, t).map((problem) => problem.text));
    };
    const only = (word: string, best: string) => [[`"${word}" klopt alleen op een scherm in deze taal. Vergelijk liever ${best}.`], [`"${word}" only holds on a screen in this language. Compare ${best} instead.`]];
    for (const name of ['deur', 'deur.state']) expect(said(`${name} = "Op slot"`)).toEqual(only('Op slot', 'deur.locked'));
    expect(said('day = "dinsdag"')).toEqual(only('dinsdag', 'weekday'));
    // whether it is on or off now makes no difference
    const off = with_('lamp', { capabilities: { ...lamp.capabilities, onoff: { ...lamp.capabilities['onoff']!, value: false } } });
    expect([said('lamp = "Uit"'), said('lamp = "Uit"', {}, off)]).toEqual([only('Uit', 'lamp.onoff'), only('Uit', 'lamp.onoff')]);
    expect(said('greeting = "Goedenavond"', { place: 'greeting' })[0]).toEqual(['"Goedenavond" klopt alleen op een scherm in deze taal.']);
    expect(said('line = "Nu van het dak"', { place: 'heroLine', line: { kind: 'words', text: 'Nu van het dak' } })[0]).toEqual(['"Nu van het dak" klopt alleen op een scherm in deze taal.']);
    // a name of the app for what has none is one of its words too
    expect([said('lamp.room = "Kamer zonder naam"')[0]?.length, said('buiten.room = "Tuin"'), said('buiten.name = "Buitensensor"'), said('time = "19:08"')]).toEqual([1, [[], []], [[], []], [[], []]]);
  });

  test('are what a remark about a wrong name goes by', () => {
    const said = (text: string, partial: Partial<ScopeFacts> = {}, devices?: Device[]) => checkNames(readable(text), createScope(factsOf(nl, partial, devices)), text, nl).map((problem) => problem.text);
    expect(said('{time} {net} {buiten} {buiten.name} {vocht:number} {meter.measure_power.l1} {if hour < 12 and buiten.state = "x"}x{end}')).toEqual([]);
    expect(said('{buiten.measure_temp}')).toEqual(['measure_temp heeft Buitensensor niet. Bedoelde je measure_temperature?']);
    expect(said('{lamp.kleur}')).toEqual(['kleur heeft Eettafel niet.']);
    expect(said('{measure_humidity}')).toEqual(['measure_humidity hoort bij een apparaat. Kies eerst een apparaat en schrijf dan {buiten.measure_humidity}.']);
    expect(said('{on} {hour}')).toEqual(['on kan alleen in de titel van een sectie.', 'hour kan alleen in een voorwaarde.']);
    expect(said('{gretting}, {begroeting}', { place: 'greeting' })).toEqual(['gretting is hier geen waarde. Bedoelde je greeting?', 'begroeting is hier geen waarde. Bedoelde je greeting?']);
    expect(said('{zolder} {zolder.name}')).toEqual(['Bij zolder is nog geen apparaat gekozen.', 'Bij zolder is nog geen apparaat gekozen.']);
    // what cannot be reached or is gone is no mistake of the text
    expect(said('{buiten} {buiten.measure_humidity} {weg} {weg.dim}', {}, with_('out', { available: false }))).toEqual([]);
    expect(said('{buiten.dim}', {}, with_('out', { available: false }))).toEqual(['dim heeft Buitensensor niet.']);
  });
});

describe('what a text follows', () => {
  const needs = (text: string) => needsOf(parseValueText(text), SLOTS);
  const nothing = { deviceIds: [], net: false, clock: false };
  test('nothing without values, or when it cannot be read', () => {
    expect([needs('Hallo {{time}}'), needs('{accu'), needs('{zolder}{constructor}'), needsOf(parseValueText('{buiten}'), undefined)]).toEqual([nothing, nothing, nothing, nothing]);
  });
  test('the devices it names, once, also in a choice that is not shown', () => {
    expect(needs('{buiten} {vocht} {buiten.name}{if lamp.dim > 5}{else}{accu:number}{end}')).toEqual({ ...nothing, deviceIds: ['out', 'lamp', 'accu'] });
  });
  test('the net power', () => {
    expect([needs('{net}'), needs('{if net > 0}zon{end}')]).toEqual([{ ...nothing, net: true }, { ...nothing, net: true }]);
  });
  test('the clock, for a time and for how long ago something changed', () => {
    for (const text of ['{time}', '{date}', '{day}', '{greeting}', '{if hour < 12}x{end}', '{if on or not (minute > 5)}x{end}', '{if weekday = 1}x{end}']) expect([text, needs(text)]).toEqual([text, { ...nothing, clock: true }]);
    expect(needs('{if on}{else}{if on}{lamp.onoff:age:upper}{end}{end}')).toEqual({ deviceIds: ['lamp'], net: false, clock: true });
  });
  test('its own device, for as long as it says something of it, and not the house', () => {
    const own = (text: string) => needsOf(parseValueText(text), undefined, 'out');
    for (const text of ['{value}', '{name}', '{measure_temperature:number}', '{measure_power.l1}', '{time}{if unavailable}weg{end}']) expect([text, own(text).deviceIds]).toEqual([text, ['out']]);
    expect(own('{state:age}')).toEqual({ deviceIds: ['out'], net: false, clock: true });
    expect([own('Kast'), own('{time}'), own('{net}'), own('{value')]).toEqual([nothing, { ...nothing, clock: true }, nothing, nothing]);
  });
});
