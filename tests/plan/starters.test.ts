import { describe, expect, it } from 'vitest';
import { createTranslate } from '../../src/i18n';
import { en } from '../../src/i18n/en';
import { nl } from '../../src/i18n/nl';
import { bytesOf } from '../../src/plan/size';
import { STARTERS, startFrom, type StarterId } from '../../src/plan/starters';
import { ITEM_KINDS, PLAN_LIMITS, PLAN_SIDE, type PlanFloor, type PlanOutline, type PlanPoint } from '../../src/plan/types';
import { planOf } from '../../src/storage/layout-normalize';

const NL = createTranslate('nl');
const EN = createTranslate('en');
const counter = (): (() => string) => {
  let count = 0;
  return () => `n-${(count += 1)}`;
};
const begin = (id: StarterId, t = NL, newId = counter()): PlanFloor[] => startFrom(id, t, newId);
const IDS = STARTERS.map(({ id }) => id);
const everyFloor = (): PlanFloor[] => IDS.flatMap((id) => begin(id));
const partsOf = ({ rooms, shapes, items, doors, texts }: PlanFloor) => [...rooms, ...shapes, ...items, ...doors, ...texts];
const idsOf = (floors: readonly PlanFloor[]): string[] => floors.flatMap((floor) => [floor.id, ...partsOf(floor).map(({ id }) => id)]);
const cornersOf = (outline: PlanOutline): PlanPoint[] => ('points' in outline ? outline.points
  : [[outline.x, outline.y], [outline.x + outline.w, outline.y], [outline.x + outline.w, outline.y + outline.h], [outline.x, outline.y + outline.h]]);

/** Whether a place lies within the corners of a shape. */
function within([x, y]: PlanPoint, corners: readonly PlanPoint[]): boolean {
  let inside = false;
  corners.forEach(([ax, ay], i) => {
    const [bx, by] = corners.at(i - 1)!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  });
  return inside;
}

describe('the plans to begin with', () => {
  it('are a van, a caravan, a flat and a house with two floors, each with a name', () => {
    expect(STARTERS.map(({ id, floors }) => [id, floors])).toEqual([['van', 1], ['caravan', 1], ['flat', 1], ['house', 2]]);
    for (const { id, title, floors } of STARTERS) {
      expect(nl[title]).toBeTruthy();
      expect(en[title]).toBeTruthy();
      expect(begin(id)).toHaveLength(floors);
    }
  });

  it.each(IDS)('come through reading as they are: %s', (id) => {
    const floors = begin(id);
    expect(planOf({ floors })).toEqual({ floors });
    for (const floor of floors) expect(Math.max(floor.w, floor.h)).toBe(PLAN_SIDE);
  });

  it('have the rooms that belong in them, in the language of now', () => {
    const rooms = (id: StarterId, t = NL): string[][] => begin(id, t).map((floor) => floor.rooms.map(({ name }) => name));
    expect(rooms('van')).toEqual([['Garage', 'Slaapkamer', 'Badkamer', 'Keuken', 'Woonkamer', 'Cabine', 'Luifel']]);
    expect(rooms('caravan')).toEqual([['Slaapkamer', 'Badkamer', 'Keuken', 'Zithoek']]);
    expect(rooms('flat')).toEqual([['Woonkamer', 'Keuken', 'Hal', 'Badkamer', 'Slaapkamer', 'Balkon']]);
    expect(rooms('house')).toEqual([['Woonkamer', 'Keuken', 'Hal', 'Trap'], ['Overloop', 'Slaapkamer', 'Slaapkamer 2', 'Badkamer', 'Werkkamer']]);
    expect(rooms('van', EN)[0]!.slice(0, 2)).toEqual(['Garage', 'Bedroom']);
    expect(begin('house').map(({ name }) => name)).toEqual(['Beneden', 'Boven']);
    expect(begin('house', EN).map(({ name }) => name)).toEqual(['Downstairs', 'Upstairs']);
  });

  it('have a text for every name, in both languages', () => {
    for (const t of [NL, EN]) {
      for (const floor of IDS.flatMap((id) => begin(id, t))) {
        for (const name of [floor.name, ...floor.rooms.map((room) => room.name), ...floor.texts.map(({ text }) => text)]) expect(name).toMatch(/^[A-Z][^.]+$/);
      }
    }
  });

  it('show everything a plan can have between them', () => {
    const floors = everyFloor();
    expect(new Set(floors.flatMap(({ items }) => items.map(({ kind }) => kind)))).toEqual(new Set(ITEM_KINDS));
    expect(new Set(floors.flatMap(({ shapes }) => shapes.map(({ line }) => line)))).toEqual(new Set(['wall', 'thin', 'dash']));
    expect(new Set(floors.flatMap(({ doors }) => doors.map(({ kind }) => kind)))).toEqual(new Set(['door', 'window']));
    expect(floors.some(({ rooms }) => rooms.some(({ dash }) => dash))).toBe(true);
    for (const floor of floors) expect(floor.shapes.filter(({ line }) => line === 'wall')).toHaveLength(1);
  });

  it('have stairs in the house that lead to the other floor and back', () => {
    const [down, up] = begin('house') as [PlanFloor, PlanFloor];
    const leads = (floor: PlanFloor) => floor.items.filter(({ kind }) => kind === 'stairs').map(({ to }) => to);
    expect(leads(down)).toEqual([up.id]);
    expect(leads(up)).toEqual([down.id]);
  });

  it('get an id of their own every time, once over all the floors', () => {
    const newId = counter();
    const both = [...IDS, ...IDS].map((id) => begin(id, NL, newId));
    const ids = both.flatMap(idsOf);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^n-\d+$/);
    // and one is not changed by what is done to another
    both[0]![0]!.rooms[0]!.name = 'Anders';
    expect(begin('van')[0]!.rooms[0]!.name).toBe('Garage');
  });

  it('are light: no floor is more than 12 kB', () => {
    for (const floor of everyFloor()) expect(bytesOf(floor)).toBeLessThan(12 * 1024);
  });
});

describe('the drawing of a plan to begin with', () => {
  it('has its rooms within the outer wall, except what is outside', () => {
    for (const { rooms, shapes } of everyFloor()) {
      const wall = cornersOf(shapes.find(({ line }) => line === 'wall')!.shape);
      for (const { name, shape, dash } of rooms) expect(dash || cornersOf(shape).every((corner) => within(corner, wall)), name).toBe(true);
    }
  });

  it('has no room over another, and no furniture through the outer wall', () => {
    for (const { rooms, items, shapes } of everyFloor()) {
      const wall = cornersOf(shapes.find(({ line }) => line === 'wall')!.shape);
      for (const { kind, ...box } of items) expect(cornersOf(box).every((corner) => within(corner, wall)), kind).toBe(true);
      for (const one of rooms) {
        const others = rooms.filter((other) => other !== one).map(({ shape }) => cornersOf(shape));
        for (const corner of cornersOf(one.shape)) for (const other of others) expect(within(corner, other), one.name).toBe(false);
      }
    }
  });

  it('has a round corner of no more than twelve corners a bend', () => {
    for (const { rooms, shapes } of everyFloor()) {
      for (const { shape } of [...rooms, ...shapes]) if ('points' in shape) expect(shape.points.length).toBeLessThanOrEqual(PLAN_LIMITS.corners / 2);
    }
  });

  it('has every door and window straight, and a door that is open still on the floor', () => {
    for (const { doors, w, h } of everyFloor()) {
      for (const { x1, y1, x2, y2, hinge, side } of doors) {
        expect(x1 === x2 || y1 === y2).toBe(true);
        const [x, y] = hinge === 'start' ? [x1, y1] : [x2, y2];
        const [openX, openY] = [x - (y2 - y1) * side, y + (x2 - x1) * side];
        expect(openX >= 0 && openX <= w && openY >= 0 && openY <= h, JSON.stringify({ x1, y1 })).toBe(true);
      }
    }
  });
});
