import { describe, expect, test } from 'vitest';
import { tilesFor } from '../../../src/dashboard/classify';
import type { DeviceTileSpec, HeroSpec } from '../../../src/dashboard/types';
import type { Device } from '../../../src/homey/types';
import { heroReadsReal, textReadsReal } from '../../../src/ui/model/reads-real';
import type { SlotBinding } from '../../../src/value-text/types';
import { cap, device } from '../../helpers/build';
import { cars, chargers, guards } from '../../helpers/devices';

// Whether a text or the hero says something that the dashboard says itself, so that own CSS never draws it there.

const yes = (id: string, value: boolean | null = false) => cap(id, { type: 'boolean', value });
const temperature = cap('measure_temperature', { units: '°C', value: 20 });
const status = cap('stand', { type: 'string', value: 'Rustig' });
const HOUSE: Record<string, Device> = {
  lock: guards.lock, garage: guards.garage, alarm: guards.alarm, car: cars.tesla, charger: chargers.full,
  lamp: device({ id: 'lamp', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: true }), cap('dim', { setable: true, min: 0, max: 1, value: 0.5 })] }),
  smoke: device({ id: 'smoke', deviceClass: 'sensor', caps: [yes('alarm_smoke')] }),
  yard: device({ id: 'yard', deviceClass: 'sensor', caps: [temperature] }),
  hall: device({ id: 'hall', deviceClass: 'sensor', caps: [temperature, cap('measure_humidity', { value: 50 }), cap('measure_luminance', { value: 5 }), yes('alarm_motion', true)] }),
  hatch: device({ id: 'hatch', deviceClass: 'other', caps: [cap('lock_mode', { type: 'enum', value: 'locked', options: [{ id: 'locked', title: 'Dicht' }] }), temperature, cap('measure_humidity', { value: 50 }), cap('measure_luminance', { value: 5 })] }),
  weather: device({ id: 'weather', deviceClass: 'other', caps: [status, temperature, cap('measure_humidity', { value: 50 }), cap('measure_luminance', { value: 5 })] }),
  camera: device({ id: 'camera', deviceClass: 'camera', caps: [yes('alarm_motion', true)] }),
};
const getDevice = (id: string): Device | undefined => HOUSE[id];
const says = (text: string, slot: SlotBinding = { deviceId: 'lock' }): boolean => textReadsReal({ text, slots: { it: slot } }, getDevice);

describe('a text', () => {
  test('of what is locked, open or raised, by the value that was chosen or by the name of it', () => {
    for (const [deviceId, capabilityId] of [['lock', 'locked'], ['garage', 'garagedoor_closed'], ['alarm', 'homealarm_state'], ['smoke', 'alarm_smoke'], ['hall', 'alarm_motion'], ['car', 'locked']] as const) {
      expect(says('Nu {it}', { deviceId, capabilityId }), deviceId).toBe(true);
      expect(says(`Nu {it.${capabilityId}}`, { deviceId }), deviceId).toBe(true);
    }
    for (const [deviceId, capabilityId] of [['yard', 'measure_temperature'], ['hall', 'measure_humidity'], ['lamp', 'onoff']] as const) {
      expect(says('Nu {it}', { deviceId, capabilityId }), deviceId).toBe(false);
      expect(says(`Nu {it.${capabilityId}}`, { deviceId }), deviceId).toBe(false);
    }
  });

  test('of a device by itself: what its tile says', () => {
    for (const [deviceId, real] of [['lock', true], ['garage', true], ['alarm', true], ['car', true], ['charger', true], ['smoke', true], ['camera', true], ['lamp', false], ['yard', false], ['weather', false]] as const) {
      expect(says('{it}', { deviceId }), deviceId).toBe(real);
      expect(says('{it.state}', { deviceId }), `${deviceId} state`).toBe(real);
    }
  });

  test('of a device with several values: only the one that is said', () => {
    // the first of its values, or the line under its name on the tile
    expect([says('{it}', { deviceId: 'hatch' }), says('{it.state}', { deviceId: 'hatch' })]).toEqual([false, true]);
    // with something that is raised its tile is of that alone
    expect([says('{it}', { deviceId: 'hall' }), says('{it.state}', { deviceId: 'hall' })]).toEqual([true, true]);
  });

  test('that only asks for it in a condition, or in a choice that is not shown now', () => {
    expect(says('{if it.locked}Dicht{else}Open{end}')).toBe(true);
    expect(says('{if it}Alles goed{end}')).toBe(true);
    expect(says('{if not hour > 24}Dag{else}{it}{end}')).toBe(true);
    expect(says('{if it.locked = true and hour > 6}Dicht{end}')).toBe(true);
  });

  test('that says how many are in alarm, or asks whether any is', () => {
    expect(textReadsReal({ text: '{alarm} alarm' }, getDevice)).toBe(true);
    expect(textReadsReal({ text: '{if alarm}ALARM{else}Alles rustig{end}' }, getDevice)).toBe(true);
    expect(textReadsReal({ text: '{if alarm > 0 and hour > 6}ALARM{end}' }, getDevice)).toBe(true);
    // how many are on or there are is no such state, and neither is a word in the text itself
    expect([textReadsReal({ text: '{on} van {count}' }, getDevice), textReadsReal({ text: 'Een alarm om {time}' }, getDevice)]).toEqual([false, false]);
  });

  test('that says how many are on: only where that is what is open, unlocked or raised', () => {
    const counted = (...ids: string[]) => ids.map((id) => tilesFor(getDevice(id)!)[0] as DeviceTileSpec);
    const on = (text: string, ...ids: string[]): boolean => textReadsReal({ text }, getDevice, counted(...ids));
    for (const id of ['lock', 'garage', 'smoke']) {
      expect(on('{if on}{on} open{else}Alles dicht{end}', id), id).toBe(true);
      expect(on('{on} aan', 'lamp', id), id).toBe(true);
    }
    expect([on('{on} van {count}', 'lamp', 'yard'), on('{on} aan')]).toEqual([false, false]);
    // how many there are says nothing of how they are
    expect(on('{count} sloten', 'lock')).toBe(false);
    // of one that is gone nothing is said
    expect(textReadsReal({ text: '{on} open' }, () => undefined, counted('lock'))).toBe(false);
  });

  test('that says something else of it, or nothing', () => {
    expect(says('{it.name} in {it.room}')).toBe(false);
    expect(says('Om {time}: {value}')).toBe(false);
    expect(says('Voordeur')).toBe(false);
    // the usual name stands where a text cannot be read
    expect(says('{it')).toBe(false);
    expect([textReadsReal(undefined, getDevice), textReadsReal(null, getDevice)]).toEqual([false, false]);
    // no name of the text, and a device that is gone
    expect([textReadsReal({ text: '{it}' }, getDevice), says('{it}', { deviceId: 'gone' }), says('{constructor.locked}')]).toEqual([false, false, false]);
  });
});

describe('a hero', () => {
  const at = (deviceId: string, capabilityId: string) => ({ deviceId, capabilityId });
  const hero = (partial: Partial<HeroSpec> = {}): HeroSpec => ({ kind: 'own', deviceIds: ['yard'], primary: at('yard', 'measure_temperature'), timeToGo: null, stats: [], name: null, line: at('lamp', 'dim'), ...partial });
  const reads = (partial: Partial<HeroSpec>, withStats?: boolean): boolean => heroReadsReal(hero(partial), getDevice, withStats);
  const lock = { it: { deviceId: 'lock' } };

  test('of which nothing is a state of a lock, a door or an alarm', () => {
    expect([reads({}), reads({}, true)]).toEqual([false, false]);
    expect(reads({ nameText: { text: 'Buiten {it}', slots: { it: { deviceId: 'yard' } } }, lineText: { text: '{line}' } })).toBe(false);
    expect(reads({ primary: at('gone', 'locked') })).toBe(false);
  });

  test('with one as its big number, as its line, or in a text of its name or its line', () => {
    expect(reads({ primary: at('lock', 'locked') })).toBe(true);
    expect(reads({ line: at('smoke', 'alarm_smoke') })).toBe(true);
    expect(reads({ nameText: { text: 'Voordeur {it}', slots: lock } })).toBe(true);
    expect(reads({ lineText: { text: '{if it.locked}Dicht{end}', slots: lock } })).toBe(true);
  });

  test('with one as a line that a text took the place of: only when that asks for it, or cannot be read', () => {
    const line = at('lock', 'locked');
    expect(reads({ line, lineText: { text: 'Nu {value}' } })).toBe(false);
    expect(reads({ line, lineText: { text: 'Nu {line}' } })).toBe(true);
    expect(reads({ line, lineText: { text: 'Nu {value}' }, nameText: { text: '{if line}Dicht{end}' } })).toBe(true);
    expect(reads({ line, lineText: { text: '{if' } })).toBe(true);
  });

  test('with one in a box: only where the boxes are drawn with the rest of it', () => {
    const stats: HeroSpec['stats'] = [{ role: 'net' }, { role: 'value', ref: at('lock', 'locked') }];
    expect([reads({ stats }), reads({ stats }, true), reads({ stats: [{ role: 'net' }, { role: 'solar', ref: at('yard', 'measure_temperature') }] }, true)]).toEqual([false, true, false]);
  });
});
