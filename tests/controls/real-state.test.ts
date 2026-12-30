import { describe, expect, test } from 'vitest';
import { isGuarded } from '../../src/controls/danger';
import { mayBeFree, readsRealState, realStateOf, realValueOf, type RealState, type RealWhy } from '../../src/controls/real-state';
import { tilesFor } from '../../src/dashboard/classify';
import { isDeviceTile, type DeviceTileSpec, type HouseKind, type TileSpec } from '../../src/dashboard/types';
import type { Capability, Device } from '../../src/homey/types';
import { ALARM_ACTIVITY, ALARM_DANGER } from '../../src/recognition/table';
import { REAL_KINDS } from '../../src/templates/fixed-texts';
import { cap, device } from '../helpers/build';
import { cameras } from '../helpers/cameras';
import { appliances, cars, chargers, cookers, covers, fans, fridges, guards, heating, humidifiers, media, mowers, vacuums } from '../helpers/devices';
import { everyTile } from '../helpers/every-tile';
import { camperSnapshot } from '../helpers/fake-hub';

// Which state the dashboard says itself, whatever is drawn inside a tile: an open door never looks shut.

const flag = (id: string, value: boolean | null = false, partial: Partial<Capability> = {}): Capability => cap(id, { type: 'boolean', value, ...partial });
const choice = (id: string, value: string | null, partial: Partial<Capability> = {}): Capability => cap(id, { type: 'enum', value, ...partial });
const house = (kind: HouseKind, d: Device): DeviceTileSpec => ({ kind, id: 't', deviceId: d.id, size: 'single' });
const value = (d: Device, capabilityId: string | null): DeviceTileSpec => ({ kind: 'generic', id: 't', deviceId: d.id, size: 'single', capabilityId });
const sensor = (d: Device, capabilityId: string): DeviceTileSpec => ({ kind: 'sensor', id: 't', deviceId: d.id, size: 'single', capabilityId, showCapabilityTitle: false });
const cells = (d: Device, ...capabilityIds: string[]): DeviceTileSpec => ({ kind: 'multi', id: 't', deviceId: d.id, size: 'wide', capabilityIds });
const onOff = (d: Device, onoffCapabilityId = 'onoff'): DeviceTileSpec => ({ kind: 'switch', id: 't', deviceId: d.id, size: 'single', onoffCapabilityId, detailCapabilityId: null });

type Found = [capabilityId: string, why: RealWhy] | null;
const found = (real: RealState | null): Found => (real ? [real.capabilityId, real.why] : null);

/** What of one value: a sensor with only that. */
const one = (c: Capability, deviceClass = 'sensor'): Device => device({ id: 'one', deviceClass, caps: [c] });

describe('a tile that has a state to say itself', () => {
  test.each<[string, DeviceTileSpec, Device, Found]>([
    ['a lock', house('guard', guards.lock), guards.lock, ['locked', 'guard']],
    ['a lock with a name of its own', house('guard', guards.custom), guards.custom, ['locked.custom', 'guard']],
    ['a lock that can only be read', house('guard', guards.readOnly), guards.readOnly, ['locked', 'guard']],
    ['a garage door', house('guard', guards.garage), guards.garage, ['garagedoor_closed', 'guard']],
    ['a garage door that is told as a cover', house('guard', guards.garageAsCover), guards.garageAsCover, ['windowcoverings_set', 'guard']],
    ['a house alarm', house('guard', guards.alarm), guards.alarm, ['homealarm_state', 'guard']],
    ['a charge point', house('charger', chargers.full), chargers.full, ['evcharger_charging_state', 'guarded']],
    ['a charge point with only a switch', house('charger', chargers.onoff), chargers.onoff, ['onoff', 'guarded']],
    ['an oven', house('cooking', cookers.oven), cookers.oven, ['onoff', 'guarded']],
    ['a cooktop with zones', house('cooking', cookers.zones), cookers.zones, ['onoff.zone1', 'guarded']],
    ['a lawnmower', house('mower', mowers.full), mowers.full, ['mower_state', 'guarded']],
    ['a lawnmower with only a switch', house('mower', mowers.onoff), mowers.onoff, ['onoff', 'guarded']],
    ['a lawnmower that only its own buttons start', house('mower', mowers.buttons), mowers.buttons, ['mower_state', 'guarded']],
    ['a washing machine', house('appliance', appliances.washer), appliances.washer, ['operational_state', 'guarded']],
    ['a dryer that only its own buttons start', house('appliance', appliances.dryer), appliances.dryer, ['operational_state', 'guarded']],
    ['a dishwasher on a plug', house('appliance', appliances.plug), appliances.plug, ['onoff', 'guarded']],
    ['a car with a lock', house('car', cars.tesla), cars.tesla, ['locked', 'car-lock']],
    ['a fridge with a door', house('fridge', fridges.combi), fridges.combi, ['alarm_contact', 'alarm']],
  ])('%s', (_, spec, d, expected) => {
    const real = realStateOf(spec, d);
    expect(found(real)).toEqual(expected);
    expect(real!.baseId).toBe(d.capabilities[real!.capabilityId]!.baseId);
    expect(mayBeFree(spec, d)).toBe(true);
  });

  test('a fridge that tells its open door as a fault of the door', () => {
    const d = device({ deviceClass: 'fridge', caps: [cap('measure_temperature', { value: 4 }), flag('alarm_door_fault', true)] });
    expect(found(realStateOf(house('fridge', d), d))).toEqual(['alarm_door_fault', 'alarm']);
    // of anything else it is no door that stands open
    expect(realValueOf(one(flag('alarm_door_fault', true)), 'alarm_door_fault')).toBeNull();
  });

  test('an oven whose switch never tells says it by what does tell', () => {
    const d = device({ deviceClass: 'oven', caps: [flag('onoff', null, { getable: false, setable: true }), choice('operational_state', 'running')] });
    expect(found(realStateOf(house('cooking', d), d))).toEqual(['operational_state', 'guarded']);
  });

  test('a cooker of which only the mode is known still says that its state is not', () => {
    const d = device({ deviceClass: 'oven', caps: [choice('oven_mode', 'grill', { setable: true })] });
    expect(found(realStateOf(house('cooking', d), d))).toEqual(['oven_mode', 'guarded']);
  });
});

describe('one value of a device', () => {
  test.each(['locked', 'lock_mode', 'garagedoor_closed', 'homealarm_state', 'locked.kind'])('%s, also when it can only be read', (id) => {
    for (const setable of [false, true]) {
      const d = one(id === 'lock_mode' || id === 'homealarm_state' ? choice(id, null, { setable }) : flag(id, false, { setable }));
      // the name of the value decides: what cannot be set is not guarded
      expect(isGuarded(d, id)).toBe(setable);
      expect([found(realStateOf(value(d, id), d)), found(realValueOf(d, id)), mayBeFree(value(d, id), d)]).toEqual([[id, 'value'], [id, 'value'], true]);
    }
  });

  test('how far a garage door is that is told as a cover, and of a curtain nothing', () => {
    const readOnly = device({ deviceClass: 'garagedoor', caps: [choice('windowcoverings_state', 'down'), cap('windowcoverings_set', { value: 0 }), flag('windowcoverings_closed', true)] });
    expect(readOnly.capabilityOrder.map((id) => found(realValueOf(readOnly, id)))).toEqual(readOnly.capabilityOrder.map((id) => [id, 'value']));
    expect(covers.both.capabilityOrder.map((id) => realValueOf(covers.both, id))).toEqual([null, null, null]);
  });

  test('every alarm that is danger or activity', () => {
    for (const id of [...ALARM_DANGER, ...ALARM_ACTIVITY, 'alarm_contact.back']) {
      const d = one(flag(id));
      expect([id, found(realStateOf(value(d, id), d)), found(realValueOf(d, id))]).toEqual([id, [id, 'alarm'], [id, 'alarm']]);
    }
    expect(['alarm_contact', 'alarm_motion', 'alarm_smoke', 'alarm_water', 'alarm_tamper'].filter((id) => ![...ALARM_DANGER, ...ALARM_ACTIVITY].includes(id))).toEqual([]);
  });

  test('an alarm on a lock is an alarm, though everything of a lock is guarded', () => {
    expect([isGuarded(guards.lock, 'alarm_contact'), found(realValueOf(one(flag('alarm_contact', false, { setable: true }), 'lock'), 'alarm_contact'))]).toEqual([false, ['alarm_contact', 'alarm']]);
  });

  test.each<[string, Device, string]>([
    ['the switch of a fridge', fridges.plug, 'onoff'], ['the switch of a kettle', cookers.kettle, 'onoff'], ['the charging of a charge point', chargers.full, 'evcharger_charging'],
    ['the trunk of a car', cars.tesla, 'onoff.trunk'], ['the windows of a car', cars.tesla, 'windowcoverings_closed'],
  ])('%s is guarded', (_, d, id) => {
    expect([found(realStateOf(value(d, id), d)), found(realStateOf(onOff(d, id), d))]).toEqual([[id, 'guarded'], [id, 'guarded']]);
  });

  test.each<[string, Device, string]>([
    ['a button of a lawnmower', mowers.buttons, 'button.start'], ['the latch of a lock', guards.withLatch, 'open'],
  ])('%s is guarded, but has no state', (_, d, id) => {
    expect([isGuarded(d, id), realValueOf(d, id)]).toEqual([true, null]);
  });

  test('a switch that never tells is not known, which is a state to say', () => {
    const d = device({ deviceClass: 'kettle', caps: [flag('onoff', null, { getable: false, setable: true })] });
    expect(found(realValueOf(d, 'onoff'))).toEqual(['onoff', 'guarded']);
  });

  test('what is no state of a door, an alarm or something guarded', () => {
    expect([
      realValueOf(heating.zone, 'measure_temperature'), realValueOf(heating.zone, 'target_temperature'), realValueOf(cookers.oven, 'target_temperature'), realValueOf(cars.tesla, 'measure_battery'),
      realValueOf(vacuums.full, 'alarm_stuck'), realValueOf(guards.lock, 'gone'), realValueOf(guards.lock, 'constructor'),
    ]).toEqual(Array.from({ length: 7 }, () => null));
  });
});

describe('a tile without such a state', () => {
  const lamp = device({ deviceClass: 'light', caps: [flag('onoff', true, { setable: true }), cap('dim', { setable: true, value: 0.4 })] });
  const tank = device({ caps: [cap('tank_level', { value: 40 })] });
  const press = device({ caps: [flag('button', null, { getable: false, setable: true })] });
  test.each<[string, DeviceTileSpec, Device]>([
    ['a lamp', { kind: 'light', id: 't', deviceId: lamp.id, size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, lamp],
    ['a lamp without a switch', { kind: 'light', id: 't', deviceId: lamp.id, size: 'wide', onoffCapabilityId: null, dimCapabilityId: 'dim' }, lamp],
    ['a switch of a lamp', onOff(lamp), lamp],
    ['a temperature', sensor(heating.zone, 'measure_temperature'), heating.zone],
    ['heating', house('climate', heating.ownMode), heating.ownMode],
    ['heating with a child lock, which it does not show', house('climate', heating.childLock), heating.childLock],
    ['a cover', house('cover', covers.both), covers.both],
    ['music', house('media', media.full), media.full],
    ['a fan', house('fan', fans.standing), fans.standing],
    ['a vacuum cleaner', house('vacuum', vacuums.full), vacuums.full],
    ['a dehumidifier', house('humidity', humidifiers.dry), humidifiers.dry],
    ['a tank', { kind: 'tank', id: 't', deviceId: tank.id, size: 'single', levelCapabilityId: 'tank_level', volumeCapabilityId: null, capacityCapabilityId: null }, tank],
    ['a button', { kind: 'button', id: 't', deviceId: press.id, size: 'single', capabilityId: 'button' }, press],
    ['a car without a lock', house('car', cars.other), cars.other],
    ['a fridge without a door', house('fridge', fridges.freezer), fridges.freezer],
    ['a charge point that can only be read', house('charger', chargers.other), chargers.other],
    ['a dishwasher that can only be read', house('appliance', appliances.running), appliances.running],
    ['a tile of nothing', value(tank, null), tank],
  ])('%s', (_, spec, d) => {
    expect([realStateOf(spec, d), mayBeFree(spec, d)]).toEqual([null, true]);
  });

  test('of the camper only who is there says one', () => {
    const devices = Object.values(camperSnapshot().devices);
    const said = devices.flatMap((d) => tilesFor(d).filter(isDeviceTile).flatMap((spec) => realStateOf(spec, d) ?? []));
    expect(said.map(found)).toEqual([['presence', 'alarm'], ['presence', 'alarm']]);
  });
});

describe('what stays as it is drawn now', () => {
  const plain = device({ caps: [cap('measure_power', { value: 1 }), cap('measure_voltage', { value: 2 }), cap('measure_current', { value: 3 })] });
  const with_ = (...extra: Capability[]): Device => device({ caps: [...extra, ...Object.values(plain.capabilities)] });
  const three = (d: Device): DeviceTileSpec => cells(d, 'measure_power', 'measure_voltage', 'measure_current');

  test('several values of which one is such a state, in a cell or as the line under the name', () => {
    expect(mayBeFree(three(plain), plain)).toBe(true);
    const shown = with_(flag('locked', true));
    expect([mayBeFree(cells(shown, 'measure_power', 'locked', 'measure_current'), shown), mayBeFree(three(shown), shown)]).toEqual([false, true]);
    const armed = with_(choice('homealarm_state', 'armed'));
    expect([mayBeFree(three(armed), armed), realStateOf(three(armed), armed)]).toEqual([false, null]);
    // the first choice or text that can be read is that line; one behind it is not shown
    const second = with_(choice('system_state', 'ok'), choice('homealarm_state', 'armed'));
    expect(mayBeFree(three(second), second)).toBe(true);
  });

  test('widgets, and a camera whose device is none; a flow button has nothing to say of itself, so that can be drawn freely', () => {
    const specs: TileSpec[] = [
      { kind: 'flow', id: 't', flowId: 'f', flowKind: 'flow', size: 'single' }, { kind: 'widget', id: 't', size: 'single', widget: 'clock', settings: {} },
      { kind: 'camera', id: 't', deviceId: plain.id, size: 'wide' },
    ];
    expect(specs.map((spec) => mayBeFree(spec, plain))).toEqual([true, false, false]);
    expect(mayBeFree(specs[0]!, undefined)).toBe(true);
  });

  test('a device that is gone, and a lock that became something else', () => {
    expect([mayBeFree(house('guard', guards.lock), undefined), mayBeFree(sensor(plain, 'measure_power'), undefined)]).toEqual([false, false]);
    expect([realStateOf(house('guard', plain), plain), mayBeFree(house('guard', plain), plain)]).toEqual([null, false]);
  });
});

test('a camera may: what it says of itself lies over whatever is drawn around its picture', () => {
  const own = cameras.mains();
  const spec = (deviceId: string): TileSpec => ({ kind: 'camera', id: 't', deviceId, size: 'wide' });
  for (const one of [own, cameras.battery(), cameras.doorbellDual(), { ...own, images: [] }]) expect([one.name, mayBeFree(spec(one.id), one)]).toEqual([one.name, true]);
  expect([mayBeFree(spec(own.id), undefined), realStateOf(spec(own.id) as DeviceTileSpec, own)]).toEqual([false, null]);
});

describe('what inside would say the same', () => {
  const says = (spec: DeviceTileSpec, d: Device, ids: string[]): boolean[] => ids.map((id) => readsRealState(realStateOf(spec, d)!, id));
  test('the value itself, and what tells the same state in another way', () => {
    expect(says(house('guard', guards.lock), guards.lock, ['locked', 'alarm_contact', 'alarm_battery'])).toEqual([true, false, false]);
    expect(says(house('guard', guards.garageBusy), guards.garageBusy, ['garagedoor_closed', 'windowcoverings_set', 'onoff.light', 'locked.remote'])).toEqual([true, true, false, false]);
    expect(says(house('charger', chargers.full), chargers.full, ['evcharger_charging_state', 'evcharger_charging', 'measure_power', 'meter_power.session', 'target_power'])).toEqual([true, true, false, false, false]);
    expect(says(house('car', cars.tesla), cars.tesla, ['locked', 'measure_battery', 'measure_distance.range', 'ev_charging_state'])).toEqual([true, false, false, false]);
    expect(says(house('appliance', appliances.washer), appliances.washer, ['operational_state', 'onoff', 'remaining_time', 'progress'])).toEqual([true, true, false, false]);
    expect(says(house('mower', mowers.onoff), mowers.onoff, ['onoff', 'docked', 'measure_battery'])).toEqual([true, true, false]);
    // each zone is something of its own
    expect(says(house('cooking', cookers.zones), cookers.zones, ['onoff.zone1', 'onoff.zone2', 'measure_power'])).toEqual([true, false, false]);
    expect(says(value(guards.custom, 'locked.custom'), guards.custom, ['locked.custom', 'locked'])).toEqual([true, false]);
  });
});

test('the kinds of tiles that can have a state of their own are those, whatever device is on them', () => {
  const devices = [appliances, cars, chargers, cookers, covers, fans, fridges, guards, heating, humidifiers, media, mowers, vacuums].flatMap((of) => Object.values(of) as Device[]);
  const all = devices.flatMap((d) => [
    ...tilesFor(d).filter(isDeviceTile).map((spec): [DeviceTileSpec, Device] => [spec, d]),
    ...everyTile().flatMap(({ spec }) => (isDeviceTile(spec) ? [[{ ...spec, deviceId: d.id }, d] as [DeviceTileSpec, Device]] : [])),
    ...d.capabilityOrder.flatMap((capabilityId) => (['generic', 'sensor', 'button'] as const).map((kind) => [{ kind, id: 't', deviceId: d.id, size: 'single', capabilityId } as DeviceTileSpec, d] as [DeviceTileSpec, Device])),
  ]);
  const said = new Set(all.filter(([spec, d]) => mayBeFree(spec, d) && realStateOf(spec, d) !== null && !(spec.kind === 'light' && d.deviceClass !== 'light')).map(([{ kind }]) => kind));
  expect([...said].sort()).toEqual([...REAL_KINDS].sort());
});
