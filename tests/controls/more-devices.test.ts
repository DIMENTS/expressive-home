import { expect, test } from 'vitest';
import { cookingCommands, cookingOf, cookingState, ovenStep } from '../../src/controls/cooking';
import { fanOf, fanState } from '../../src/controls/fan';
import { fridgeOf, fridgeState, fridgeStep } from '../../src/controls/fridge';
import { humidityOf, humidityState, humidityStep, humidityValue } from '../../src/controls/humidity';
import { mowerCommands, mowerOf, mowerState } from '../../src/controls/mower';
import { cookers, fans, fridges, hoods, humidifiers, mowers } from '../helpers/devices';

test('a lawnmower says what it does, its battery and what is wrong; commands by its state, else by onoff', () => {
  expect(mowerState(mowerOf(mowers.full)!)).toEqual({ stand: 'docked', battery: 100, problem: null });
  expect(mowerCommands(mowerOf(mowers.full)!)).toEqual({ go: { capabilityId: 'mower_state', value: 'mowing' }, pause: { capabilityId: 'mower_state', value: 'paused' }, home: { capabilityId: 'mower_state', value: 'docked' } });
  // only onoff and docked: home is docked, onoff starts and pauses, there is no way home
  expect(mowerState(mowerOf(mowers.onoff)!).stand).toBe('docked');
  expect(mowerCommands(mowerOf(mowers.onoff)!)).toEqual({ go: { capabilityId: 'onoff', value: true }, pause: { capabilityId: 'onoff', value: false }, home: null });
  expect(mowerState(mowerOf(mowers.other)!).stand).toBe('mowing');
  expect(mowerState(mowerOf(mowers.stuck)!).problem?.baseId).toBe('alarm_stuck');
  // a state that can only be read gives no commands; its buttons are in the window
  expect(mowerCommands(mowerOf(mowers.buttons)!)).toEqual({ go: null, pause: null, home: null });
});

test('an oven: on, heating up below its target, the time left; off is off', () => {
  const oven = cookingOf(cookers.oven)!;
  expect(oven.kind).toBe('oven');
  expect(cookingState(oven)).toEqual({ on: true, zonesOn: 0, heating: true, target: 180, measure: 142, minutesLeft: 25, power: null });
  expect(cookingState(cookingOf(cookers.ovenOff)!)).toMatchObject({ on: false, heating: false, minutesLeft: null });
  expect(cookingState(cookingOf(cookers.microwave)!)).toMatchObject({ on: false, target: null });
});

test('an oven goes up and down in steps of at least 5 degrees, a fridge of at least 1, and only within the range the app gives', () => {
  expect(ovenStep(cookingOf(cookers.oven)!.target!)).toEqual({ step: 5, min: 30, max: 275 });
  expect(ovenStep(cookingOf(cookers.ovenOff)!.target!)).toBeNull();
  expect(fridgeStep(fridgeOf(fridges.plain)!.compartments[0]!.target!)).toEqual({ step: 1, min: 2, max: 8 });
  expect(fridgeStep(fridgeOf(fridges.noRange)!.compartments[0]!.target!)).toBeNull();
});

test('a cooktop with zones is on when one is, is switched off zone by zone, and is never switched on all at once', () => {
  const zones = cookingOf(cookers.zones)!;
  expect(zones.kind).toBe('cooktop');
  expect(cookingState(zones)).toMatchObject({ on: true, zonesOn: 2, power: 2100 });
  expect(cookingCommands(zones)).toEqual({ on: null, off: [{ capabilityId: 'onoff.zone1', value: false }, { capabilityId: 'onoff.zone2', value: false }] });
  expect(cookingCommands(cookingOf(cookers.plain)!)).toEqual({ on: { capabilityId: 'onoff', value: true }, off: [] });
  expect(cookingOf(cookers.mute)).toBeNull();
  expect(cookingOf(cookers.kettle)).toBeNull();
});

test('a fridge: a compartment per pair with the same suffix, named by it; the door; a plug without temperature is no fridge here', () => {
  expect(fridgeState(fridgeOf(fridges.plain)!)).toEqual({ compartments: [{ kind: 'fridge', title: 'target_temperature', measure: 4.2, target: 4 }], doorOpen: false });
  expect(fridgeState(fridgeOf(fridges.combi)!)).toEqual({
    compartments: [{ kind: 'fridge', title: 'target_temperature.fridge', measure: 6.1, target: 4 }, { kind: 'freezer', title: 'target_temperature.freezer', measure: -17.6, target: -18 }],
    doorOpen: true,
  });
  expect(fridgeState(fridgeOf(fridges.freezer)!).compartments).toEqual([{ kind: 'freezer', title: 'measure_temperature', measure: -19, target: null }]);
  expect(fridgeOf(fridges.plug)).toBeNull();
});

test('humidity in percent in the range of each value: a dehumidifier dries above its target, a humidifier wets below it', () => {
  expect(humidityState(humidityOf(humidifiers.dry)!)).toEqual({ on: true, measure: 58, target: 50, working: 'dry', problem: null });
  expect(humidityState(humidityOf(humidifiers.wet)!)).toMatchObject({ on: false, measure: 38, target: 45, working: null });
  expect(humidityState(humidityOf(humidifiers.wet)!).problem?.baseId).toBe('alarm_tank_empty');
  // without a class the sign decides
  expect(humidityState(humidityOf(humidifiers.other)!)).toMatchObject({ measure: 44, target: 45, working: null });
});

test('the target of humidity goes in steps of 5 points and back in the range of the app', () => {
  const dry = humidityOf(humidifiers.dry)!;
  expect(humidityStep(dry)).toBe(5);
  expect(humidityValue(dry.target!, 55)).toBe(0.55);
  const wet = humidityOf(humidifiers.wet)!;
  expect(humidityValue(wet.target!, 50)).toBe(50);
  expect(humidityValue(wet.target!, 90)).toBe(80);
});

test('a range hood is a fan with a light and a filter; one with only on and off stays a switch', () => {
  expect(fanState(fanOf(hoods.full)!)).toEqual({ on: true, speed: 0.5, oscillating: null, mode: null, light: true, filterDue: true });
  expect(fanOf(hoods.light)?.light?.id).toBe('onoff.light');
  expect(fanOf(hoods.plain)).toBeNull();
  // a fan of before is as it was
  expect(fanState(fanOf(fans.standing)!)).toEqual({ on: true, speed: 0.6, oscillating: true, mode: 'on', light: null, filterDue: false });
});

test('a lawnmower in its station is never low on battery; out in the garden it can be', async () => {
  const { hasLowBattery } = await import('../../src/recognition/recognize');
  const low = (d: typeof mowers.full, state: string) => ({ ...d, capabilities: { ...d.capabilities, mower_state: { ...d.capabilities['mower_state']!, value: state }, measure_battery: { ...d.capabilities['measure_battery']!, value: 8 } } });
  expect([hasLowBattery(low(mowers.full, 'docked')), hasLowBattery(low(mowers.full, 'mowing'))]).toEqual([false, true]);
});

test('an oven with a light of its own is not on because its light is: only a cooktop has zones', async () => {
  const { device, cap } = await import('../helpers/build');
  const oven = device({ id: 'lit', deviceClass: 'oven', caps: [cap('onoff', { type: 'boolean', setable: true, value: false }), cap('onoff.light', { type: 'boolean', setable: true, value: true })] });
  expect(cookingState(cookingOf(oven)!)).toMatchObject({ on: false, zonesOn: 0 });
  expect(cookingCommands(cookingOf(oven)!)).toEqual({ on: { capabilityId: 'onoff', value: true }, off: [] });
  // a cooktop's own lock is no zone either
  const hob = device({ id: 'hob', deviceClass: 'cooktop', caps: [cap('onoff.zone1', { type: 'boolean', setable: true, value: false }), cap('onoff.child_lock', { type: 'boolean', setable: true, value: true })] });
  expect(cookingState(cookingOf(hob)!)).toMatchObject({ on: false, zonesOn: 0 });
});
