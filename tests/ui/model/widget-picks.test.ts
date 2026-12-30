import { expect, test } from 'vitest';
import type { Device, Zone } from '../../../src/homey/types';
import { roomPicks } from '../../../src/ui/model/widget-picks';
import { device } from '../../helpers/build';

const zone = (id: string, parentId: string | null, order: number, icon?: string): Zone => ({ id, name: id, parentId, order, ...(icon ? { icon } : {}) });
const houseOf = (places: (string | null)[], zones: Zone[]) => ({
  devices: Object.fromEntries(places.map((zoneId, i): [string, Device] => [`d-${i}`, device({ id: `d-${i}`, zoneId })])),
  zones: Object.fromEntries(zones.map((one) => [one.id, one])),
});

test('the rooms stand in the order of the house, each with how many devices are in it and in the rooms inside it', () => {
  const house = houseOf(['kitchen', 'pantry', 'pantry', 'living', null, 'gone'], [zone('living', 'home', 2, 'livingRoom'), zone('pantry', 'kitchen', 9), zone('kitchen', 'home', 1), zone('home', null, 0)]);
  expect(roomPicks(house, 'nl-NL').map(({ id, title, inside, devices }) => [id, title, inside, devices])).toEqual([['home', 'home', true, 4], ['kitchen', 'kitchen', true, 3], ['pantry', 'pantry', false, 2], ['living', 'living', false, 1]]);
  expect(roomPicks(house, 'nl-NL')[3]!.icon).toBe('weekend');
});

test('rooms that point at each other or at themselves count every device once', () => {
  const house = houseOf(['one', 'two', 'self'], [zone('one', 'two', 0), zone('two', 'one', 1), zone('self', 'self', 2)]);
  expect(roomPicks(house, 'nl-NL').map(({ id, inside, devices }) => [id, inside, devices])).toEqual([['one', true, 2], ['two', true, 2], ['self', false, 1]]);
});
