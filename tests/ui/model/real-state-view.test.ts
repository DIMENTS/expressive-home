import { describe, expect, test } from 'vitest';
import { realStateOf, realValueOf } from '../../../src/controls/real-state';
import { tilesFor } from '../../../src/dashboard/classify';
import { isDeviceTile, type DeviceTileSpec, type HouseKind } from '../../../src/dashboard/types';
import { toSnapshot } from '../../../src/homey/map';
import type { Capability, CapabilityValue, Device } from '../../../src/homey/types';
import { createTranslate } from '../../../src/i18n';
import { houseRaw } from '../../../src/mock/house';
import { ALARM_ACTIVITY, ALARM_DANGER } from '../../../src/recognition/table';
import { realStateView, type RealStateView } from '../../../src/ui/model/real-state-view';
import { tileView, type Busy } from '../../../src/ui/model/tile-view';
import { cap, device } from '../../helpers/build';
import { appliances, cars, chargers, cookers, fridges, guards, mowers } from '../../helpers/devices';

// The words and the icon of the state that the dashboard says itself.

const [nl, en] = [createTranslate('nl'), createTranslate('en')];
const flag = (id: string, value: boolean | null, partial: Partial<Capability> = {}): Capability => cap(id, { type: 'boolean', value, ...partial });
const one = (c: Capability, deviceClass = 'sensor'): Device => device({ id: 'one', name: 'Een', deviceClass, caps: [c] });
const withValue = (d: Device, id: string, value: CapabilityValue): Device => ({ ...d, capabilities: { ...d.capabilities, [id]: { ...d.capabilities[id]!, value } } });
const house = (kind: HouseKind, d: Device): DeviceTileSpec => ({ kind, id: 't', deviceId: d.id, size: 'single' });
const loose = (d: Device, capabilityId: string): DeviceTileSpec => ({ kind: 'generic', id: 't', deviceId: d.id, size: 'single', capabilityId });
const seen = (spec: DeviceTileSpec, d: Device, t = nl, busy: Busy = null): RealStateView => realStateView(realStateOf(spec, d)!, spec, d, tileView(spec, d, t, busy), t, busy);
const said = (spec: DeviceTileSpec, d: Device, busy: Busy = null): string[] => [nl, en].map((t) => seen(spec, d, t, busy).text);
/** What a sensor with only this value says, in both languages. */
const only = (c: Capability): string[] => said(loose(one(c), c.id), one(c));

describe('one value of a lock, a garage door or an alarm', () => {
  test('says it in the words of the dashboard, also when it can only be read and the hub has none', () => {
    const gate = one(flag('locked', true));
    // the tile itself has only yes and no for it
    expect(tileView(loose(gate, 'locked'), gate, nl).stateText).toBe('Ja');
    expect([only(flag('locked', true)), only(flag('locked', false)), only(flag('locked.kind', false))]).toEqual([['Op slot', 'Locked'], ['Van slot', 'Unlocked'], ['Van slot', 'Unlocked']]);
    expect([only(flag('garagedoor_closed', true)), only(flag('garagedoor_closed', false))]).toEqual([['Dicht', 'Closed'], ['Open', 'Open']]);
    const alarm = (value: string): Capability => cap('homealarm_state', { type: 'enum', value, options: [{ id: 'armed_night', title: 'Nachtstand' }] });
    expect(['armed', 'partially_armed', 'disarmed'].map((value) => only(alarm(value)))).toEqual([['Ingeschakeld', 'Armed'], ['Deels ingeschakeld', 'Partly armed'], ['Uit', 'Off']]);
    // what the app added itself keeps the name of the app
    expect(only(alarm('armed_night'))).toEqual(['Nachtstand', 'Nachtstand']);
  });

  test('a mode of a lock says what the hub calls it', () => {
    expect(only(cap('lock_mode', { type: 'enum', value: 'always_unlocked', options: [{ id: 'always_unlocked', title: 'Altijd open' }] }))).toEqual(['Altijd open', 'Altijd open']);
  });

  test('a garage door that is told as a cover', () => {
    const position = (value: number | null): string[] => { const d = one(cap('windowcoverings_set', { min: 0, max: 1, value }), 'garagedoor'); return said(loose(d, 'windowcoverings_set'), d); };
    expect([position(0), position(1), position(0.1), position(null)]).toEqual([['Dicht', 'Closed'], ['Open', 'Open'], ['Open', 'Open'], ['Onbekend', 'Unknown']]);
  });

  test('what it was told is said until it answers', () => {
    const d = one(flag('locked', true, { setable: true }));
    expect([said(loose(d, 'locked'), d, { capabilityId: 'locked', value: false }), said(loose(d, 'locked'), d, { capabilityId: 'something', value: false })]).toEqual([['Ontgrendelt…', 'Unlocking…'], ['Op slot', 'Locked']]);
  });
});

describe('an alarm', () => {
  test('a contact is open or shut', () => {
    expect([only(flag('alarm_contact', true)), only(flag('alarm_contact', false)), only(flag('alarm_contact.back', true))]).toEqual([['Open', 'Open'], ['Dicht', 'Closed'], ['Open', 'Open']]);
  });

  test('every other one has a word for both when the hub has none, never only yes or no', () => {
    const words = Object.fromEntries([...ALARM_DANGER, ...ALARM_ACTIVITY].filter((id) => id !== 'alarm_contact').map((id) => [id, [true, false].flatMap((value) => only(flag(id, value)))]));
    expect(words).toEqual({
      alarm_smoke: ['Rook', 'Smoke', 'Geen rook', 'No smoke'], alarm_co: ['CO gemeten', 'CO detected', 'Geen CO', 'No CO'], alarm_co2: ['Te veel CO₂', 'Too much CO₂', 'CO₂ in orde', 'CO₂ fine'],
      alarm_fire: ['Brand', 'Fire', 'Geen brand', 'No fire'], alarm_heat: ['Hitte', 'Heat', 'Geen hitte', 'No heat'], alarm_water: ['Water', 'Water', 'Droog', 'Dry'],
      alarm_burglar: ['Inbraak', 'Burglary', 'Geen inbraak', 'No burglary'],
      alarm_tamper: ['Sabotage', 'Tampering', 'Geen sabotage', 'No tampering'], alarm_generic: ['Alarm', 'Alarm', 'Geen alarm', 'No alarm'],
      alarm_battery: ['Batterij bijna leeg', 'Battery low', 'Batterij in orde', 'Battery fine'],
      alarm_motion: ['Beweging', 'Motion', 'Geen beweging', 'No motion'], alarm_vibration: ['Trilling', 'Vibration', 'Geen trilling', 'No vibration'],
      alarm_occupancy: ['Iemand aanwezig', 'Someone there', 'Niemand aanwezig', 'Nobody there'], alarm_presence: ['Iemand aanwezig', 'Someone there', 'Niemand aanwezig', 'Nobody there'],
      presence: ['Aanwezig', 'Present', 'Afwezig', 'Away'],
    });
  });

  test('the words of the hub go first', () => {
    const smoke = (value: boolean, titleFalse: string | null = 'Alles goed'): Capability => flag('alarm_smoke', value, { titleTrue: 'Rook gemeld', titleFalse });
    expect([only(smoke(true)), only(smoke(false)), only(smoke(false, '  '))]).toEqual([['Rook gemeld', 'Rook gemeld'], ['Alles goed', 'Alles goed'], ['Geen rook', 'No smoke']]);
  });

  test('a state a car or a charge point calls an alarm is none', () => {
    const id = 'alarm_generic.car_connected';
    expect([said(loose(chargers.full, id), chargers.full), said(loose(withValue(chargers.full, id, false), id), withValue(chargers.full, id, false))]).toEqual([['Ja', 'Yes'], ['Nee', 'No']]);
  });
});

test('what is not known says that, and never that it is shut', () => {
  for (const id of ['locked', 'garagedoor_closed', 'alarm_contact', 'alarm_motion', 'alarm_smoke']) expect([id, only(flag(id, null))]).toEqual([id, ['Onbekend', 'Unknown']]);
  expect([only(cap('homealarm_state', { type: 'enum', value: null })), only(cap('lock_mode', { type: 'enum', value: '' }))]).toEqual([['Onbekend', 'Unknown'], ['Onbekend', 'Unknown']]);
  const blind = withValue(guards.lock, 'locked', null);
  expect(said(house('guard', blind), blind)).toEqual(['Stand onbekend', 'Position unknown']);
  const car = withValue(cars.tesla, 'locked', null);
  expect(seen(house('car', car), car)).toMatchObject({ text: 'Onbekend', besides: '64% · 240 km' });
  const oven = withValue(cookers.microwave, 'onoff', null);
  expect(seen(house('cooking', oven), oven)).toMatchObject({ text: 'Onbekend', besides: '' });
});

test('a lock, a garage door and a house alarm say what their tile says', () => {
  for (const d of [guards.lock, guards.custom, guards.garage, guards.garageAsCover, guards.alarm, guards.alarmAsSensor]) {
    const view = tileView(house('guard', d), d, nl);
    expect([d.name, seen(house('guard', d), d)]).toEqual([d.name, expect.objectContaining({ text: view.stateText, besides: '' })]);
  }
  expect(said(house('guard', guards.lock), guards.lock, { capabilityId: 'locked', value: false })).toEqual(['Ontgrendelt…', 'Unlocking…']);
});

describe('something else that is guarded', () => {
  test.each<[string, HouseKind, Device, string, string]>([
    ['a charge point, without its power', 'charger', chargers.full, 'Laadt', '11 kW'], ['one that does not charge', 'charger', chargers.onoff, 'Laadt niet', ''],
    ['an oven that heats up', 'cooking', cookers.oven, 'Aan', 'Opwarmen · 142° → 180° · nog 25 min'],
    ['an oven that is warm', 'cooking', withValue(cookers.oven, 'measure_temperature', 180), 'Aan', '180° · nog 25 min'],
    ['an oven that is off', 'cooking', cookers.ovenOff, 'Uit', ''], ['a cooktop', 'cooking', cookers.zones, '2 zones aan', '2,1 kW'],
    ['a lawnmower', 'mower', mowers.full, 'In het laadstation', '100%'], ['a lawnmower that is stuck', 'mower', mowers.stuck, 'Zit vast', '40%'],
    ['a washing machine', 'appliance', appliances.washer, 'Bezig', 'nog 42 min'], ['a dishwasher on a plug', 'appliance', appliances.plug, 'Aan', '1,9 kW'],
  ])('%s', (_, kind, d, text, besides) => {
    expect(seen(house(kind, d), d)).toMatchObject({ text, besides });
  });

  test('a state that the dashboard has no word for is said as the hub calls it, and only without one it is unknown', () => {
    const told = (d: Device, id: string, value: string | null, title: string): Device =>
      ({ ...d, capabilities: { ...d.capabilities, [id]: cap(id, { type: 'enum', setable: true, value, options: [{ id: 'odd', title }] }) } });
    const cases: [HouseKind, string, Device, string, string][] = [
      ['appliance', 'operational_state', appliances.washer, 'Klaar', '60%'], ['mower', 'mower_state', device({ deviceClass: 'lawnmower', caps: [cap('mower_state'), cap('measure_battery', { value: 40 })] }), 'Zoekt station', '40%'],
      ['charger', 'evcharger_charging_state', device({ deviceClass: 'evcharger', caps: [cap('evcharger_charging_state'), flag('onoff', null, { setable: true })] }), 'Wacht op zon', ''],
      ['cooking', 'operational_state', device({ deviceClass: 'oven', caps: [cap('operational_state')] }), 'Voorverwarmen', ''],
    ];
    for (const [kind, id, d, title, besides] of cases) {
      const [odd, silent] = [told(d, id, 'odd', title), told(d, id, null, title)];
      expect([kind, seen(house(kind, odd), odd), seen(house(kind, silent), silent)]).toEqual([kind, expect.objectContaining({ text: title, besides }), expect.objectContaining({ text: 'Onbekend', besides })]);
      // its tile only says the rest, as it did
      expect([kind, tileView(house(kind, odd), odd, nl).stateText]).toEqual([kind, besides]);
    }
    // a switch that never tells is not believed: that is what it was told last
    const sent = (deviceClass: string): Device => one(flag('onoff', true, { getable: false, setable: true }), deviceClass);
    expect([said(house('charger', sent('evcharger')), sent('evcharger')), said(house('cooking', sent('oven')), sent('oven'))]).toEqual([['Onbekend', 'Unknown'], ['Onbekend', 'Unknown']]);
  });

  test('one value of it says that value, whatever its tile says', () => {
    expect([said(loose(fridges.plug, 'onoff'), fridges.plug), said(loose(chargers.full, 'evcharger_charging'), chargers.full)]).toEqual([['Aan', 'On'], ['Laadt', 'Charging']]);
    const trunk = realValueOf(cars.tesla, 'onoff.trunk')!;
    const spec = house('car', cars.tesla);
    expect(realStateView(trunk, spec, cars.tesla, tileView(spec, cars.tesla, nl), nl, null)).toMatchObject({ text: 'Uit', besides: '' });
    const windows = realValueOf(cars.tesla, 'windowcoverings_closed')!;
    expect(realStateView(windows, spec, cars.tesla, tileView(spec, cars.tesla, nl), nl, null).text).toBe('Dicht');
  });
});

test('a car says its lock, and besides it all the rest', () => {
  expect(seen(house('car', cars.tesla), cars.tesla)).toEqual({ icon: 'lock', text: 'Op slot', besides: '64% · 240 km' });
  expect(seen(house('car', cars.kia), cars.kia)).toEqual({ icon: 'lock_open', text: 'Van slot', besides: '81% · 312 km' });
  const charging = withValue(withValue(cars.tesla, 'ev_charging_state', 'plugged_in_charging'), 'locked', false);
  expect(seen(house('car', charging), charging)).toMatchObject({ text: 'Van slot', besides: 'Laadt · 64% · 240 km' });
  expect(said(house('car', cars.tesla), cars.tesla, { capabilityId: 'locked', value: false })).toEqual(['Ontgrendelt…', 'Unlocking…']);
});

test('a fridge says its door, and besides it its temperatures', () => {
  expect(seen(house('fridge', fridges.combi), fridges.combi)).toEqual({ icon: 'door_open', text: 'Deur open', besides: '6,1° · vriezer -17,6°' });
  expect(seen(house('fridge', fridges.plain), fridges.plain)).toMatchObject({ text: 'Deur dicht', besides: '4,2°' });
  const blind = withValue(fridges.plain, 'alarm_contact', null);
  expect(seen(house('fridge', blind), blind)).toMatchObject({ text: 'Onbekend', besides: '4,2°' });
  // its door by itself, also when it is told as a fault; another alarm of it is not its door
  const fault = device({ deviceClass: 'fridge', caps: [cap('measure_temperature', { value: 4 }), flag('alarm_door_fault', true), flag('alarm_tamper', false)] });
  expect(seen(loose(fault, 'alarm_door_fault'), fault)).toEqual({ icon: 'door_open', text: 'Open', besides: '' });
  const spec = house('fridge', fault);
  expect(realStateView(realValueOf(fault, 'alarm_tamper')!, spec, fault, tileView(spec, fault, nl), nl, null)).toEqual({ icon: 'shield', text: 'Geen sabotage', besides: '' });
});

describe('the icon', () => {
  const icon = (c: Capability, deviceClass = 'sensor'): string => { const d = one(c, deviceClass); return seen(loose(d, c.id), d).icon; };
  test('is that of the state, never one somebody chose', () => {
    expect([icon(flag('locked', true)), icon(flag('locked', false)), icon(flag('alarm_contact', true)), icon(flag('alarm_contact', false)), icon(flag('garagedoor_closed', true)), icon(flag('alarm_motion', true)), icon(flag('alarm_smoke', false))])
      .toEqual(['lock', 'lock_open', 'door_open', 'door_front', 'garage_home', 'sensors', 'detector_smoke']);
    expect(['armed', 'partially_armed', 'disarmed'].map((value) => icon(cap('homealarm_state', { type: 'enum', value })))).toEqual(['shield_lock', 'shield_lock', 'shield']);
    expect(['always_locked', 'always_unlocked'].map((value) => icon(cap('lock_mode', { type: 'enum', value })))).toEqual(['lock', 'lock_open']);
    const own = { ...house('guard', guards.custom), icon: 'lock' } as DeviceTileSpec;
    expect(seen(own, guards.custom).icon).toBe('lock_open');
    expect([seen(house('charger', chargers.full), chargers.full).icon, seen(house('mower', mowers.full), mowers.full).icon, seen(house('cooking', cookers.zones), cookers.zones).icon]).toEqual(['ev_station', 'grass', 'skillet_cooktop']);
  });

  test('nothing looks shut or locked that is not known to be', () => {
    const blind = withValue(guards.lock, 'locked', null);
    const drawn = [icon(flag('locked', null)), icon(flag('alarm_contact', null)), icon(cap('homealarm_state', { type: 'enum', value: null })), icon(flag('garagedoor_closed', null)),
      icon(cap('lock_mode', { type: 'enum', value: 'locked_until_unlock' })), seen(house('guard', blind), blind).icon];
    expect(new Set(drawn)).toEqual(new Set(['info']));
  });

  test('what only the app of a lock knows the meaning of looks neither open nor locked, whatever it says', () => {
    const position = (value: string): Device => one(cap('lock_position', { type: 'enum', setable: true, value, options: [{ id: 'open', title: 'Open' }, { id: 'locked', title: 'Dicht' }] }), 'lock');
    const bolt = one(cap('bolt_position', { setable: true, min: 0, max: 100, value: 0 }), 'lock');
    const cases: [Device, string][] = [
      ...['open', 'unlocked', 'locked'].map((value): [Device, string] => [withValue(guards.custom, 'lock_unlock_open', value), 'lock_unlock_open']),
      [position('open'), 'lock_position'], [position('locked'), 'lock_position'], [bolt, 'bolt_position'],
    ];
    for (const [d, id] of cases) {
      const real = realValueOf(d, id)!;
      // as a tile of its own, and as one value next to the tile of the whole device
      const [own, whole] = [loose(d, id), house('guard', d)];
      expect([id, d.capabilities[id]!.value, real.why, seen(own, d).icon, realStateView(real, whole, d, tileView(whole, d, nl), nl, null).icon]).toEqual([id, d.capabilities[id]!.value, 'guarded', 'info', 'info']);
      // its own tile has the words with it, and stays as it is
      expect(tileView(own, d, nl).icon).toBe('lock');
    }
    // what has an icon of its own keeps it
    const switched = one(flag('onoff', true, { setable: true }), 'lock');
    expect(seen(loose(switched, 'onoff'), switched).icon).toBe('toggle_on');
  });

  test('a lock that was told to open keeps the icon of where it is', () => {
    expect(seen(house('guard', guards.lock), guards.lock, nl, { capabilityId: 'locked', value: false }).icon).toBe('lock');
  });
});

test('a device that cannot be reached says that, not what it said last', () => {
  const away = { ...guards.lock, available: false };
  expect(seen(house('guard', away), away)).toEqual({ icon: 'link_off', text: 'Niet bereikbaar', besides: '' });
  const car = { ...cars.tesla, available: false, unavailableMessage: 'Buiten bereik' };
  expect(seen(house('car', car), car)).toEqual({ icon: 'link_off', text: 'Buiten bereik', besides: '' });
});

describe('every tile of the example house', () => {
  const tiles = (language: 'nl' | 'en') => Object.values(toSnapshot(houseRaw(language)).devices).flatMap((d) => tilesFor(d).filter(isDeviceTile).filter((spec) => realStateOf(spec, d) !== null).map((spec) => ({ spec, d })));
  test('says its state in a few words, and with the rest beside it what its tile says', () => {
    for (const [language, t] of [['nl', nl], ['en', en]] as const) {
      const shown = tiles(language);
      expect(shown.length).toBeGreaterThan(8);
      for (const { spec, d } of shown) {
        const { text, besides } = seen(spec, d, t);
        expect([d.name, text === '' || text.length > 24, ['Ja', 'Nee', 'Yes', 'No', '–'].includes(text)]).toEqual([d.name, false, false]);
        const { stateText } = tileView(spec, d, t);
        // a locked car and a shut fridge do not say so on their tile
        if (spec.kind !== 'car' && spec.kind !== 'fridge') expect([d.name, [text, besides].filter(Boolean).join(' · ')]).toEqual([d.name, stateText]);
      }
    }
  });
});
