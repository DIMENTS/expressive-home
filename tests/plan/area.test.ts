import { describe, expect, it } from 'vitest';
import type { LampLight } from '../../src/controls/light-colour';
import { plainTilesFor, tilesFor } from '../../src/dashboard/classify';
import type { DeviceTileSpec, TileSpec } from '../../src/dashboard/types';
import type { Capability, Device } from '../../src/homey/types';
import { createTranslate } from '../../src/i18n';
import { areaAt, areaFills, areasOf, canFill, doorArea, fillsNow, sameOutline, type AreaSource } from '../../src/plan/area';
import type { PlanDoor, PlanOutline, PlanPoint } from '../../src/plan/types';
import { spotsOf } from '../../src/storage/layout-normalize';
import { tileView } from '../../src/ui/model/tile-view';
import { cap, device } from '../helpers/build';
import { flowTile, sensorTile } from '../helpers/layout';
import { aFloor, aPlan, aSpot } from '../helpers/plans';

const RECT: PlanOutline = { x: 100, y: 50, w: 200, h: 100 };
const CORNERS: PlanPoint[] = [[100, 50], [300, 50], [300, 150], [100, 150]];

describe('the same outline', () => {
  it('is a rectangle and its four corners, wherever they begin and whichever way round', () => {
    expect(sameOutline(RECT, { ...RECT })).toBe(true);
    for (let i = 0; i < 4; i += 1) {
      const points = [...CORNERS.slice(i), ...CORNERS.slice(0, i)];
      expect([i, sameOutline(RECT, { points }), sameOutline({ points: [...points].reverse() }, RECT)]).toEqual([i, true, true]);
    }
    const nook: PlanPoint[] = [[0, 0], [9, 0], [9, 9], [0, 0], [5, 5]];
    expect(sameOutline({ points: nook }, { points: [...nook.slice(3), ...nook.slice(0, 3)] })).toBe(true);
  });

  it('is not one that differs in a place, a corner or their order', () => {
    expect(sameOutline(RECT, { ...RECT, w: 201 })).toBe(false);
    expect(sameOutline(RECT, { points: CORNERS.slice(0, 3) })).toBe(false);
    expect(sameOutline(RECT, { points: [...CORNERS, [100, 100]] })).toBe(false);
    expect(sameOutline(RECT, { points: [CORNERS[0]!, CORNERS[2]!, CORNERS[1]!, CORNERS[3]!] })).toBe(false);
    // no numbers that run into each other
    expect(sameOutline({ points: [[1, 11], [5, 5], [9, 9]] }, { points: [[11, 1], [5, 5], [9, 9]] })).toBe(false);
  });

  it('is not one with other corners: rounded off is another shape', () => {
    expect(sameOutline(RECT, { ...RECT, round: 12 })).toBe(false);
    expect(sameOutline({ points: CORNERS }, { ...RECT, round: 12 })).toBe(false);
    expect(sameOutline({ ...RECT, round: 8 }, { ...RECT, round: 12 })).toBe(false);
    expect(sameOutline({ ...RECT, round: 12 }, { ...RECT, round: 12 })).toBe(true);
    expect(sameOutline(RECT, { ...RECT, round: 0 })).toBe(true);
  });
});

describe('the area of a door or a window', () => {
  const floor = aFloor('f', { w: 1000, h: 400 });
  const area = (x1: number, y1: number, x2: number, y2: number): PlanOutline => doorArea({ x1, y1, x2, y2 }, floor);

  it('is a rectangle around the opening', () => {
    expect(area(200, 100, 260, 100)).toEqual({ x: 200, y: 93, w: 60, h: 14 });
    expect(area(300, 260, 300, 200)).toEqual({ x: 293, y: 200, w: 14, h: 60 });
    // in a wall on a slant it has corners of its own
    expect(area(100, 100, 160, 180)).toEqual({ points: [[106, 96], [166, 176], [154, 184], [94, 104]] });
  });

  it('is on the floor, so that it is the same after it was stored', () => {
    for (const [x1, y1, x2, y2] of [[0, 100, 0, 160], [1000, 160, 1000, 100], [100, 0, 160, 0], [100, 400, 160, 400], [0, 60, 60, 0], [300, 200, 360, 200]] as const) {
      const own = area(x1, y1, x2, y2);
      expect(spotsOf([aSpot({ floor: 'f', look: 'area', area: own })], { floors: [floor] }, sensorTile('t', 'd').spec)![0]!.area).toEqual(own);
    }
    expect(area(0, 100, 0, 160)).toEqual({ x: 0, y: 100, w: 7, h: 60 });
  });
});

describe('what fills the areas of a floor', () => {
  const [HALL, ROOM]: PlanOutline[] = [{ x: 0, y: 0, w: 100, h: 100 }, { x: 100, y: 0, w: 200, h: 100 }];
  const lamp = (strength: number, warmth = 1, on = true): LampLight => ({ on, strength, colour: { kind: 'white', warmth } });
  const source = (pointId: string, partial: Partial<AreaSource> = {}): AreaSource => ({ pointId, area: ROOM!, light: null, on: false, pulse: false, away: false, alarm: false, ...partial });

  it('is a lamp that is on, in its own colour and strength', () => {
    const light: LampLight = { on: true, strength: 0.4, colour: { kind: 'colour', hue: 0.6, saturation: 1 } };
    expect(areaFills([source('a', { light, on: true })])).toEqual([{ key: expect.any(String), area: ROOM, look: 'light', light, pulse: false }]);
  });

  it('is not a lamp that is off, or that is on at 0 percent', () => {
    expect(areaFills([source('a', { light: lamp(0, 1, false) }), source('b', { light: lamp(0), on: true })])).toEqual([]);
  });

  it('is once for lamps with the same outline: as the strongest, and of two as strong as the first', () => {
    const corners: PlanOutline = { points: [[300, 0], [300, 100], [100, 100], [100, 0]] };
    const [weak, strong, other] = [lamp(0.3, 0.1), lamp(0.9, 0.2), lamp(0.9, 0.3)];
    const fills = areaFills([source('a', { light: weak }), source('b', { light: strong, area: corners }), source('c', { light: other }), source('d', { light: lamp(0.1), area: HALL! })]);
    expect(fills.map(({ area, light }) => [area, light])).toEqual([[ROOM, strong], [HALL, lamp(0.1)]]);
    // one that is off does not count, however it was left
    expect(areaFills([source('a', { light: weak }), source('b', { light: lamp(0.9, 1, false) })])[0]!.light).toBe(weak);
  });

  it('is something open or on that gives no light; what is shut or off gives nothing', () => {
    expect(areaFills([source('contact', { on: true })])).toEqual([{ key: expect.any(String), area: ROOM, look: 'on', light: null, pulse: false }]);
    expect(areaFills([source('contact')])).toEqual([]);
  });

  it('beats where there is movement, in the colour of the lamp when one is on there', () => {
    expect(areaFills([source('motion', { on: true, pulse: true })])).toMatchObject([{ look: 'on', pulse: true }]);
    expect(areaFills([source('motion', { on: true, pulse: true }), source('lamp', { light: lamp(0.5), on: true })])).toMatchObject([{ look: 'light', light: lamp(0.5), pulse: true }]);
  });

  it('says that something cannot be reached, unless something else is on there', () => {
    const away = source('a', { away: true });
    expect(areaFills([away])).toEqual([{ key: expect.any(String), area: ROOM, look: 'away', light: null, pulse: false }]);
    expect(areaFills([away, source('b')])).toMatchObject([{ look: 'away' }]);
    expect(areaFills([away, source('b', { on: true })])).toMatchObject([{ look: 'on' }]);
    expect(areaFills([away, source('b', { light: lamp(0.2) })])).toMatchObject([{ look: 'light' }]);
    // the last that was known of it is not how it is now
    expect(areaFills([source('a', { away: true, on: true, pulse: true, light: lamp(1) })])).toMatchObject([{ look: 'away', light: null, pulse: false }]);
  });

  it('is never anything with an alarm: that is for the layer of the alarms', () => {
    const alarm = source('smoke', { alarm: true, on: true, pulse: true, light: lamp(1) });
    expect(areaFills([alarm])).toEqual([]);
    expect(areaFills([{ ...alarm, away: true }])).toEqual([]);
    // what else is there shows as it would without it
    expect(areaFills([alarm, source('b', { light: lamp(0.2), on: true })])).toEqual([{ key: expect.any(String), area: ROOM, look: 'light', light: lamp(0.2), pulse: false }]);
  });

  it('has a key of its own for every outline, that stays the same whatever is on there', () => {
    const [one, two] = areaFills([source('a', { on: true }), source('b', { on: true, area: HALL! })]);
    expect(one!.key).not.toBe(two!.key);
    expect(areaFills([source('c', { light: lamp(0.5) })])[0]!.key).toBe(one!.key);
  });
});

describe('the area somebody most likely means', () => {
  const door = (id: string, x1: number, y1: number, x2: number, y2: number, kind: PlanDoor['kind'] = 'door'): PlanDoor => ({ id, kind, x1, y1, x2, y2, hinge: 'start', side: 1 });
  const floor = aFloor('f', {
    rooms: [{ id: 'r', name: 'Woonkamer', shape: { x: 0, y: 0, w: 500, h: 400 } }, { id: 'r-2', name: 'Keuken', shape: { x: 500, y: 0, w: 300, h: 400 } }],
    shapes: [{ id: 's', shape: { x: 0, y: 0, w: 1000, h: 400 }, line: 'wall' }, { id: 's-2', shape: { points: [[100, 100], [300, 100], [200, 300]] }, line: 'dash' }],
    doors: [door('o', 100, 0, 160, 0), door('o-2', 500, 200, 500, 260), door('o-3', 900, 400, 990, 400, 'window')],
  });

  it('is the smallest room or shape around the point', () => {
    expect(areaAt(floor, [50, 350], false)).toEqual(floor.rooms[0]!.shape);
    expect(areaAt(floor, [200, 150], false)).toEqual(floor.shapes[1]!.shape);
    expect(areaAt(floor, [900, 200], false)).toEqual(floor.shapes[0]!.shape);
    expect(areaAt(aFloor('f', { rooms: floor.rooms }), [900, 200], false)).toBeNull();
  });

  it('is the nearest door or window for a contact', () => {
    expect(areaAt(floor, [130, 40], true)).toEqual({ x: 100, y: 0, w: 60, h: 7 });
    expect(areaAt(floor, [480, 390], true)).toEqual({ x: 493, y: 200, w: 14, h: 60 });
    // near is near to any of it, not to its middle
    expect(areaAt(floor, [880, 380], true)).toEqual({ x: 900, y: 393, w: 90, h: 7 });
    expect(areaAt({ ...floor, doors: [] }, [130, 40], true)).toBeNull();
  });
});

describe('the areas there are to choose from', () => {
  it('are the rooms by their name, and the shapes, doors and windows by their number', () => {
    const [floor] = aPlan().floors;
    const nameless = { ...floor!, rooms: [...floor!.rooms, { id: 'r-4', name: '', shape: { x: 0, y: 0, w: 20, h: 20 } }], doors: [...floor!.doors, { ...floor!.doors[0]!, id: 'o-3' }] };
    const areas = areasOf(nameless, createTranslate('nl'));
    expect(areas.map(({ key, name }) => [key, name])).toEqual([
      ['r-1', 'Garage'], ['r-2', 'Luifel'], ['r-3', 'Keuken'], ['r-4', 'Kamer zonder naam'], ['s-1', 'Vorm 1'], ['s-2', 'Vorm 2'], ['o-1', 'Deur 1'], ['o-2', 'Raam 1'], ['o-3', 'Deur 2'],
    ]);
    expect(areas[0]!.area).toEqual(floor!.rooms[0]!.shape);
    expect(areas[7]!.area).toEqual(doorArea(floor!.doors[1]!, floor!));
    expect(areasOf(nameless, createTranslate('en')).slice(-3).map(({ name }) => name)).toEqual(['Door 1', 'Window 1', 'Door 2']);
  });
});

describe('whether there is anything to fill an area with', () => {
  const flag = (id: string, value: boolean | null = false, setable = false) => cap(id, { type: 'boolean', value, setable });
  const devices = {
    lamp: device({ deviceClass: 'light', caps: [flag('onoff', true, true), cap('dim', { setable: true, min: 0, max: 1, value: 1 })] }),
    plug: device({ deviceClass: 'socket', caps: [flag('onoff', true, true), cap('measure_power', { value: 4 })] }),
    curtain: device({ deviceClass: 'curtain', caps: [cap('windowcoverings_set', { setable: true, min: 0, max: 1, value: 0.5 })] }),
    contact: device({ deviceClass: 'sensor', caps: [flag('alarm_contact', true)] }),
    motion: device({ deviceClass: 'sensor', caps: [flag('alarm_motion', true)] }),
    lock: device({ deviceClass: 'lock', caps: [flag('locked', false, true)] }),
    speaker: device({ deviceClass: 'speaker', caps: [flag('speaker_playing', true, true)] }),
    radiator: device({ deviceClass: 'thermostat', caps: [cap('target_temperature', { setable: true, value: 21 }), cap('measure_temperature', { value: 18 })] }),
    openFridge: device({ deviceClass: 'fridge', caps: [cap('measure_temperature', { value: 5 }), flag('alarm_contact', true)] }),
    doorbell: device({ deviceClass: 'doorbell', images: [{ id: 'i', title: 'Beeld' }] as Device['images'], caps: [flag('alarm_motion', true)] }),
  };
  const specOf = (one: Device): DeviceTileSpec => tilesFor(one)[0] as DeviceTileSpec;
  const now = (spec: DeviceTileSpec, one: Device) => fillsNow(spec, one, tileView(spec, one, createTranslate('nl')).state);

  it('is so for everything that is on, open or busy at times, and then it is now', () => {
    for (const [name, one] of Object.entries(devices)) {
      const spec = specOf(one);
      expect([name, spec.kind, canFill(spec, one), now(spec, one)]).toEqual([name, spec.kind, true, true]);
      // not only while it is there: what was chosen can still be read
      expect([name, canFill(spec, undefined), fillsNow(spec, undefined, 'neutral')]).toEqual([name, true, false]);
      const off = device({ ...one, caps: Object.values(one.capabilities).map((value) => (value.type === 'boolean' ? { ...value, value: value.baseId === 'locked' } : { ...value, value: 0 })) });
      expect([name, now(spec, off)]).toEqual([name, false]);
    }
  });

  it('is not for what is only measured, pressed, or drawn', () => {
    const measured = device({ deviceClass: 'sensor', caps: [cap('measure_temperature', { value: 20 }), cap('measure_humidity', { value: 50 })] });
    const weather = device({ caps: [cap('measure_temperature', { value: 9 }), cap('measure_rain', { value: 0 }), cap('weather_state', { type: 'string', value: 'rain' })] });
    const tank: TileSpec = { kind: 'tank', id: 't', deviceId: 'a', size: 'single', levelCapabilityId: 'level', volumeCapabilityId: null, capacityCapabilityId: null };
    const none: [TileSpec, Device | undefined][] = [
      ...plainTilesFor(measured).map((spec): [TileSpec, Device] => [spec, measured]), ...plainTilesFor(weather).map((spec): [TileSpec, Device] => [spec, weather]),
      [{ kind: 'multi', id: 't', deviceId: weather.id, size: 'wide', capabilityIds: ['measure_temperature', 'measure_rain'] }, weather], [tank, undefined], [tank, measured],
      [{ kind: 'button', id: 't', deviceId: 'a', size: 'single', capabilityId: 'button' }, undefined], [{ kind: 'generic', id: 't', deviceId: 'a', size: 'single', capabilityId: null }, measured],
      [flowTile('t', 'f').spec, undefined], [{ kind: 'widget', id: 't', size: 'wide', widget: 'clock', settings: {} }, undefined],
    ];
    expect(none.length).toBeGreaterThan(8);
    for (const [spec, one] of none) expect([spec, canFill(spec, one), fillsNow(spec, one, 'on')]).toEqual([spec, false, false]);
  });

  it('is not for what does nothing but warn: an alarm never fills an area', () => {
    for (const id of ['alarm_smoke', 'alarm_water', 'alarm_battery', 'alarm_tamper']) {
      const one = device({ deviceClass: 'sensor', caps: [flag(id, true)] });
      expect([id, canFill({ kind: 'generic', id: 't', deviceId: one.id, size: 'single', capabilityId: id }, one)]).toEqual([id, false]);
    }
  });

  it('goes by the device where one of its kind does not always tell', () => {
    const shut = device({ deviceClass: 'fridge', caps: [cap('measure_temperature', { value: 5 })] });
    const still = device({ deviceClass: 'camera', images: [{ id: 'i', title: 'Beeld' }] as Device['images'] });
    const parked = device({ deviceClass: 'car', caps: [cap('measure_battery', { value: 50 })] });
    const washer = device({ deviceClass: 'washer', caps: [cap('measure_power', { value: 5 })] });
    for (const one of [shut, still, parked]) expect([specOf(one).kind, canFill(specOf(one), one)]).toEqual([specOf(one).kind, false]);
    expect(canFill({ kind: 'appliance', id: 't', deviceId: washer.id, size: 'single' }, washer)).toBe(false);
  });

  describe('of a kind that can only say so by some of its values', () => {
    const choice = (id: string, value: string) => cap(id, { type: 'enum', value, setable: true });
    const button = (id: string) => cap(id, { type: 'boolean', getable: false, setable: true });
    const level = (id: string, value = 0.5) => cap(id, { setable: true, min: 0, max: 1, value });
    const battery = cap('measure_battery', { value: 80 });
    /** What each kind cannot say it with, and what it can. */
    const kinds: Record<string, [deviceClass: string, silent: Capability[][], telling: Capability[][]]> = {
      media: ['tv', [[button('volume_up'), button('volume_down')], [level('volume_set')], [level('volume_set'), button('onoff')]], [[level('volume_set'), flag('onoff', true, true)], [flag('speaker_playing', true, true)]]],
      charger: ['evcharger', [[cap('measure_power', { value: 0 }), cap('meter_power', { value: 12 })], [button('evcharger_charging')]],
        [[choice('evcharger_charging_state', 'plugged_in_charging')], [flag('evcharger_charging', true, true)], [flag('onoff', true, true)]]],
      vacuum: ['vacuumcleaner', [[battery], [battery, button('onoff')], [battery, flag('docked', false)], [battery, flag('docked', true)]], [[choice('vacuumcleaner_state', 'cleaning')], [flag('onoff', true, true)]]],
      mower: ['lawnmower', [[battery], [battery, button('onoff')], [battery, flag('docked', false)]], [[choice('mower_state', 'mowing')], [flag('onoff', true, true)]]],
      humidity: ['humidifier', [[level('target_humidity'), cap('measure_humidity', { value: 40 })], [level('target_humidity'), button('onoff')]], [[level('target_humidity'), flag('onoff', true, true)]]],
      fan: ['hood', [[button('onoff'), flag('onoff.light', true, true)], [flag('oscillating', true, true)]], [[flag('onoff', true, true), flag('onoff.light', false, true)], [level('fan_speed')], [choice('fan_mode', 'auto')]]],
      cooking: ['oven', [[choice('oven_mode', 'grill')], [choice('oven_mode', 'grill'), button('onoff')]], [[flag('onoff', true, true)], [choice('operational_state', 'running')]]],
      cover: ['blinds', [[cap('windowcoverings_state', { type: 'enum', getable: false, setable: true })]], [[level('windowcoverings_set')], [flag('windowcoverings_closed', false, true)], [choice('windowcoverings_state', 'up')]]],
      climate: ['heater', [[cap('target_temperature', { setable: true, value: 21 }), button('onoff')]], [[cap('target_temperature', { setable: true, value: 21 })], [cap('target_temperature', { setable: true, value: 21 }), flag('onoff', true, true)]]],
      guard: ['garagedoor', [[button('garagedoor_closed')]], [[flag('garagedoor_closed', false, true)]]],
    };

    it('is not for a device without them, whose tile never says that it is on', () => {
      for (const [kind, [deviceClass, silent]] of Object.entries(kinds)) {
        for (const caps of silent) {
          const one = device({ deviceClass, caps });
          const spec = specOf(one);
          const { state } = tileView(spec, one, createTranslate('nl'));
          expect([caps.map(({ id }) => id), spec.kind, state === 'on', canFill(spec, one)]).toEqual([caps.map(({ id }) => id), kind, false, false]);
        }
      }
    });

    it('is so for a device with one of them, that is on now', () => {
      for (const [kind, [deviceClass, , telling]] of Object.entries(kinds)) {
        for (const caps of telling) {
          const one = device({ deviceClass, caps });
          const spec = specOf(one);
          expect([caps.map(({ id }) => id), spec.kind, canFill(spec, one), now(spec, one)]).toEqual([caps.map(({ id }) => id), kind, true, true]);
        }
      }
    });
  });

  it('goes by every value of a tile that has several, and by a plug that is only read', () => {
    const contact = device({ deviceClass: 'sensor', caps: [flag('alarm_contact.door', true), cap('measure_temperature', { value: 20 })] });
    const several: DeviceTileSpec = { kind: 'multi', id: 't', deviceId: contact.id, size: 'wide', capabilityIds: ['measure_temperature', 'alarm_contact.door'] };
    expect([canFill(several, contact), now(several, contact)]).toEqual([true, true]);
    const plug = device({ deviceClass: 'socket', caps: [flag('onoff', true)] });
    const read: DeviceTileSpec = { kind: 'generic', id: 't', deviceId: plug.id, size: 'single', capabilityId: 'onoff' };
    expect([canFill(read, plug), now(read, plug), now(read, { ...plug, available: false })]).toEqual([true, true, false]);
    // one that can only be told, and one that is no longer there
    const lamp: DeviceTileSpec = { kind: 'light', id: 't', deviceId: plug.id, size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' };
    const toggle: DeviceTileSpec = { kind: 'switch', id: 't', deviceId: plug.id, size: 'single', onoffCapabilityId: 'onoff', detailCapabilityId: null };
    for (const caps of [[cap('onoff', { type: 'boolean', getable: false, setable: true })], []]) {
      const mute = device({ deviceClass: 'socket', caps });
      expect([read, lamp, toggle].map((spec) => canFill(spec, mute))).toEqual([false, false, false]);
    }
  });
});
