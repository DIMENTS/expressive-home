import { expect, test } from 'vitest';
import { houseKind, sectionFor, tilesFor } from '../../src/dashboard/classify';
import { HOUSE_KINDS } from '../../src/dashboard/types';
import type { Device } from '../../src/homey/types';
import { toSnapshot } from '../../src/homey/map';
import { houseRaw } from '../../src/mock/house';
import { cookers, fans, fridges, heating, hoods, humidifiers, mowers } from '../helpers/devices';

const kinds = (d: Device) => tilesFor(d).map((tile) => tile.kind);

test('the new kinds are kinds of a house', () => {
  expect(HOUSE_KINDS).toEqual(expect.arrayContaining(['mower', 'fridge', 'cooking', 'humidity']));
});

test.each<[Device, string, string]>([
  [mowers.full, 'mower', 'household'], [mowers.onoff, 'mower', 'household'], [mowers.other, 'mower', 'household'], [mowers.buttons, 'mower', 'household'],
  [fridges.plain, 'fridge', 'household'], [fridges.combi, 'fridge', 'household'], [fridges.freezer, 'fridge', 'household'], [fridges.noRange, 'fridge', 'household'],
  [cookers.oven, 'cooking', 'household'], [cookers.ovenOff, 'cooking', 'household'], [cookers.microwave, 'cooking', 'household'], [cookers.zones, 'cooking', 'household'], [cookers.plain, 'cooking', 'household'],
  [humidifiers.dry, 'humidity', 'climate'], [humidifiers.wet, 'humidity', 'climate'], [humidifiers.other, 'humidity', 'climate'],
  [hoods.full, 'fan', 'climate'], [hoods.light, 'fan', 'climate'],
])('%# each of these gets one tile of its kind, in its section', (d, kind, section) => {
  expect([d.name, tilesFor(d), sectionFor(d)]).toEqual([d.name, [{ kind, id: `${d.id}:${kind}`, deviceId: d.id, size: 'single' }], section]);
});

test('what says too little stays what it was', () => {
  // a fridge on a plug, a cooktop without a switch, a hood that only goes on and off
  expect([houseKind(fridges.plug), houseKind(cookers.mute), houseKind(hoods.plain)]).toEqual([null, null, null]);
  expect(kinds(hoods.plain)).toEqual(['switch']);
  // a kettle has no tile of its own; its switch is held, so it is no switch of one tap
  expect(houseKind(cookers.kettle)).toBeNull();
  expect(kinds(cookers.kettle)).not.toContain('switch');
  // an air conditioner with a humidity it aims at stays climate; a fan of before is a fan
  expect([houseKind(heating.airco), houseKind(fans.standing)]).toEqual(['climate', 'fan']);
});

test('the fridge of the example house is no longer in security', () => {
  const fridge = toSnapshot(houseRaw('nl')).devices['kitchen-fridge']!;
  expect([kinds(fridge), sectionFor(fridge)]).toEqual([['fridge'], 'household']);
});
