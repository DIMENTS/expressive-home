import { describe, expect, it } from 'vitest';
import { createTranslate } from '../../src/i18n';
import { linksFor, withLinks, zoneFor } from '../../src/plan/links';
import type { PlanRoom, PlanView } from '../../src/plan/types';
import { NO_ROOM, roomsOf } from '../../src/rooms/rooms';
import { planOf } from '../../src/storage/layout-normalize';
import { device, snapshot } from '../helpers/build';
import { aFloor, aPlan } from '../helpers/plans';

const t = createTranslate('nl');

/** Nothing in it can be changed. */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }
  return value;
}
const zone = (id: string, name: string): { id: string; name: string } => ({ id, name });
const room = (id: string, name: string, partial: Partial<PlanRoom> = {}): PlanRoom => ({ id, name, shape: { x: 0, y: 0, w: 100, h: 100 }, ...partial });
const plan = (...floors: PlanRoom[][]): PlanView => frozen({ floors: floors.map((rooms, i) => aFloor(`f-${i}`, { rooms })) });

const HOUSE = frozen([zone('z-living', 'Woonkamer'), zone('z-bed', 'Slaapkamer Één'), zone('z-kids', 'Kinderkamer 1e verdieping'), zone(NO_ROOM, 'Zonder kamer')]);

describe('the room of the hub that has the name of a room on the plan', () => {
  it('is found whatever the capitals, spaces, dashes and accents', () => {
    for (const name of ['Woonkamer', 'woon kamer ', ' WOON-KAMER', 'Woon–kamer', 'wóónkamer', 'Woon\u00a0kamer']) expect([name, zoneFor(name, HOUSE)]).toEqual([name, 'z-living']);
    // an accent can be a letter of its own as well as a mark after one
    for (const name of ['slaapkamer een', 'Slaapkamer E\u0301e\u0301n']) expect([name, zoneFor(name, HOUSE)]).toEqual([name, 'z-bed']);
    expect(zoneFor('Kinderkamer, 1e verdieping', HOUSE)).toBe('z-kids');
  });

  it('is none when only a part of the name fits', () => {
    for (const name of ['Woon', 'Woonkamer 2', 'Kinderkamer 2e verdieping', 'Kelder']) expect([name, zoneFor(name, HOUSE)]).toEqual([name, null]);
  });

  it('is none without a letter or a number to go by, on either side', () => {
    for (const name of ['', '  ', '–']) expect([name, zoneFor(name, [...HOUSE, zone('z-nameless', ' '), zone('z-dash', '-')])]).toEqual([name, null]);
  });

  it('is none when two rooms of the hub are called that', () => {
    const twice = [...HOUSE, zone('z-other', 'woon-kamer')];
    expect(zoneFor('Woonkamer', twice)).toBeNull();
    expect(zoneFor('Slaapkamer één', twice)).toBe('z-bed');
  });

  it('is never that of what is in no room', () => {
    expect(zoneFor('Zonder kamer', HOUSE)).toBeNull();
    // a room of the hub that somebody called that is a room like any other
    expect(zoneFor('Zonder kamer', [...HOUSE, zone('z-real', 'Zonder kamer')])).toBe('z-real');
  });

  it('is looked for among the rooms as the rest of the dashboard names them', () => {
    const house = snapshot([device({ id: 'a', zoneId: 'z-1' }), device({ id: 'b', zoneId: 'z-2' }), device({ id: 'c', zoneId: null })], {
      zones: { 'z-1': { id: 'z-1', name: 'Keuken ', parentId: null }, 'z-2': { id: 'z-2', name: 'Hal', parentId: null } },
    });
    const rooms = roomsOf(house, t);
    expect(rooms.map(({ id }) => id)).toContain(NO_ROOM);
    expect([zoneFor('keuken', rooms), zoneFor('Hal', rooms), zoneFor(t('rooms.none'), rooms)]).toEqual(['z-1', 'z-2', null]);
  });
});

describe('the rooms that could be linked', () => {
  it('are those whose name fits, on every floor, in the order of the plan', () => {
    const view = plan([room('r-1', 'Kelder'), room('r-2', 'woonkamer')], [room('r-3', 'Slaapkamer een')]);
    expect(linksFor(view, HOUSE)).toEqual([{ floorId: 'f-0', roomId: 'r-2', zoneId: 'z-living' }, { floorId: 'f-1', roomId: 'r-3', zoneId: 'z-bed' }]);
    expect(linksFor(view, [])).toEqual([]);
  });

  it('are both of two rooms with the same name: one that is open to above is on two floors', () => {
    const view = plan([room('r-1', 'Woonkamer')], [room('r-2', 'Woon kamer')]);
    expect(linksFor(view, HOUSE).map(({ roomId, zoneId }) => [roomId, zoneId])).toEqual([['r-1', 'z-living'], ['r-2', 'z-living']]);
  });

  it('leave a room that has one already as it is, also when that is gone', () => {
    const view = plan([room('r-1', 'Woonkamer', { zone: 'z-bed' }), room('r-2', 'Woonkamer', { zone: 'z-gone' }), room('r-3', 'Woonkamer')]);
    expect(linksFor(view, HOUSE)).toEqual([{ floorId: 'f-0', roomId: 'r-3', zoneId: 'z-living' }]);
  });
});

describe('linking rooms', () => {
  const view = frozen(aPlan());

  it('changes nothing but the room of the hub', () => {
    const linked = withLinks(view, [{ floorId: 'f-in', roomId: 'r-2', zoneId: 'z-9' }]);
    expect(linked).toEqual({ ...view, floors: [{ ...view.floors[0]!, rooms: view.floors[0]!.rooms.map((one) => (one.id === 'r-2' ? { ...one, zone: 'z-9' } : one)) }, view.floors[1]!] });
    // what is not in it stays the very same
    expect(linked.floors[1]).toBe(view.floors[1]);
    expect(linked.floors[0]!.rooms[0]).toBe(view.floors[0]!.rooms[0]);
    expect(planOf(linked)).toEqual(linked);
  });

  it('gives another room, or none, to one that had one', () => {
    const linked = withLinks(view, [{ floorId: 'f-in', roomId: 'r-1', zoneId: 'z-9' }, { floorId: 'f-in', roomId: 'r-3', zoneId: null }]);
    expect(linked.floors[0]!.rooms.map(({ zone: to }) => to)).toEqual(['z-9', undefined, undefined]);
    expect(Object.keys(linked.floors[0]!.rooms[2]!)).not.toContain('zone');
  });

  it('gives the same plan back when there is nothing to change', () => {
    expect(withLinks(view, [])).toBe(view);
    expect(withLinks(view, [{ floorId: 'f-in', roomId: 'r-1', zoneId: 'z-1' }, { floorId: 'f-in', roomId: 'r-2', zoneId: null }])).toBe(view);
    // a room, or a floor, that is not there any more
    expect(withLinks(view, [{ floorId: 'f-in', roomId: 'r-9', zoneId: 'z-1' }, { floorId: 'f-up', roomId: 'r-1', zoneId: 'z-9' }, { floorId: 'f-9', roomId: 'r-1', zoneId: 'z-9' }])).toBe(view);
  });
});
