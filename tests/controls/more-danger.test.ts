import { expect, test } from 'vitest';
import { isDangerous, isGuarded } from '../../src/controls/danger';
import { camperSnapshot } from '../helpers/fake-hub';
import { appliances, cookers, fridges, hoods, humidifiers, mowers } from '../helpers/devices';

test('what heats food is switched on only by holding or confirming, and off with one tap', () => {
  for (const d of [cookers.ovenOff, cookers.microwave, cookers.plain, cookers.kettle]) {
    expect([d.name, isGuarded(d, 'onoff'), isDangerous(d, 'onoff', true), isDangerous(d, 'onoff', false)]).toEqual([d.name, true, true, false]);
  }
  // a zone of a cooktop as well
  expect([isDangerous(cookers.zones, 'onoff.zone3', true), isDangerous(cookers.zones, 'onoff.zone1', false)]).toEqual([true, false]);
  // a mode or a button can switch it on: always asked; a target temperature never
  expect([isGuarded(cookers.oven, 'oven_mode'), isDangerous(cookers.oven, 'oven_mode', 'grill')]).toEqual([true, true]);
  expect(isGuarded(cookers.oven, 'target_temperature')).toBe(false);
});

test('a lawnmower is started only by holding or confirming; pausing and sending it home take one tap', () => {
  expect([isGuarded(mowers.full, 'mower_state'), isDangerous(mowers.full, 'mower_state', 'mowing')]).toEqual([true, true]);
  expect([isDangerous(mowers.full, 'mower_state', 'paused'), isDangerous(mowers.full, 'mower_state', 'docked')]).toEqual([false, false]);
  expect([isDangerous(mowers.onoff, 'onoff', true), isDangerous(mowers.onoff, 'onoff', false)]).toEqual([true, false]);
  // its own button may be "mow now"
  expect([isGuarded(mowers.onoff, 'button.park'), isDangerous(mowers.onoff, 'button.park', true)]).toEqual([true, true]);
});

test('fridges and white goods are as they were: off is held, on is one tap', () => {
  expect([isDangerous(fridges.combi, 'onoff', false), isDangerous(fridges.combi, 'onoff', true)]).toEqual([true, false]);
  expect([isDangerous(appliances.washer, 'onoff', false), isDangerous(appliances.washer, 'onoff', true)]).toEqual([true, false]);
  expect(isGuarded(fridges.combi, 'target_temperature.freezer')).toBe(false);
});

test('humidity and hoods are no danger', () => {
  expect([isGuarded(humidifiers.dry, 'onoff'), isGuarded(hoods.full, 'onoff'), isGuarded(hoods.full, 'onoff.light')]).toEqual([false, false, false]);
});

test('nothing of the camper is guarded, as before', () => {
  const devices = Object.values(camperSnapshot().devices);
  expect(devices.flatMap((d) => d.capabilityOrder.filter((id) => isGuarded(d, id)).map((id) => `${d.name}: ${id}`))).toEqual([]);
});
