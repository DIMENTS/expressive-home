import { describe, expect, test } from 'vitest';
import type { SpotsOf } from '../../src/plan/draw';
import { insideOf } from '../../src/plan/inside';
import { boxOfThing, changeOf, freePlace, moveThing, removeThing, roomBetween, settledNow, thingAt, type PlanNow, type PlanThing } from '../../src/plan/parts';
import { within } from '../../src/plan/geometry';
import type { PlanFloor, PlanPoint } from '../../src/plan/types';
import { deepFreeze } from '../helpers/layout';
import { aFloor, aPlan, aSpot } from '../helpers/plans';

// Everything that stands on a floor as one thing to choose: how much it takes, which one lies under a finger, moving it and
// taking it away.

const plain = (): PlanFloor => aFloor('f-in', {
  rooms: [{ id: 'r-1', name: 'Slaapkamer', shape: { x: 100, y: 100, w: 300, h: 200, round: 20 } }, { id: 'r-2', name: 'Hal', shape: { points: [[500, 100], [700, 100], [700, 300]] } }],
  shapes: [{ id: 's-1', shape: { x: 20, y: 20, w: 900, h: 360 }, line: 'wall', fill: true }],
  items: [{ id: 'i-1', kind: 'bed', x: 120, y: 120, w: 100, h: 80, turn: 90 }],
  doors: [{ id: 'o-1', kind: 'door', x1: 400, y1: 150, x2: 400, y2: 210, hinge: 'start', side: 1 }],
  texts: [{ id: 'x-1', x: 800, y: 340, text: 'Tuin' }],
});
const planned = (floor: PlanFloor = plain(), spots: SpotsOf = { a: [aSpot({ x: 160, y: 160 }), aSpot({ floor: 'f-up', x: 10, y: 10 })] }): PlanNow =>
  deepFreeze({ view: { floors: [floor, aFloor('f-up')] }, spots });
const POINT: PlanThing = { kind: 'point', id: 'a@0' };
const ROOM: PlanThing = { kind: 'room', id: 'r-1' };

describe('what a thing takes of its floor', () => {
  test('is the box around it, and of a point and a text only its place', () => {
    const now = planned();
    const boxes = ([POINT, ROOM, { kind: 'room', id: 'r-2' }, { kind: 'shape', id: 's-1' }, { kind: 'item', id: 'i-1' }, { kind: 'door', id: 'o-1' }, { kind: 'text', id: 'x-1' }] as PlanThing[])
      .map((thing) => { const box = boxOfThing(now, 'f-in', thing); return box && [box.x, box.y, box.w, box.h]; });
    expect(boxes).toEqual([[160, 160, 0, 0], [100, 100, 300, 200], [500, 100, 200, 200], [20, 20, 900, 360], [120, 120, 100, 80], [400, 150, 0, 60], [800, 340, 0, 0]]);
  });

  test('is nothing for what is not there, or stands on another floor', () => {
    const now = planned();
    for (const thing of [{ kind: 'point', id: 'a@1' }, { kind: 'point', id: 'a@2' }, { kind: 'point', id: 'b@0' }, { kind: 'point', id: 'a' }, { kind: 'room', id: 'i-1' }] as PlanThing[]) expect([thing.id, boxOfThing(now, 'f-in', thing)]).toEqual([thing.id, null]);
    expect(boxOfThing(now, 'f-up', { kind: 'point', id: 'a@1' })).toEqual({ x: 10, y: 10, w: 0, h: 0 });
    expect(boxOfThing(now, 'f-gone', ROOM)).toBeNull();
  });
});

describe('moving', () => {
  const at = (now: PlanNow, thing: PlanThing) => { const box = boxOfThing(now, 'f-in', thing); return box && [box.x, box.y, box.w, box.h]; };
  const moved = (thing: PlanThing, to: PlanPoint, now = planned()): PlanNow => { const next = moveThing(now, 'f-in', thing, to); if (typeof next === 'string') throw new Error(next); return next; };

  test('puts its top left corner there, in whole units, and leaves everything else as it was', () => {
    const now = planned();
    const point = moved(POINT, [201.4, 90], now);
    expect([at(point, POINT), point.view === now.view, point.spots['a']![1] === now.spots['a']![1]]).toEqual([[201, 90, 0, 0], true, true]);
    const room = moved(ROOM, [140, 80], now);
    expect([at(room, ROOM), room.spots === now.spots, room.view.floors[1] === now.view.floors[1]]).toEqual([[140, 80, 300, 200], true, true]);
    expect(room.view.floors[0]!.rooms[0]!.shape).toEqual({ x: 140, y: 80, w: 300, h: 200, round: 20 });
    expect(moved({ kind: 'room', id: 'r-2' }, [510, 120], now).view.floors[0]!.rooms[1]!.shape).toEqual({ points: [[510, 120], [710, 120], [710, 320]] });
    expect(at(moved({ kind: 'shape', id: 's-1' }, [30, 10], now), { kind: 'shape', id: 's-1' })).toEqual([30, 10, 900, 360]);
    expect(at(moved({ kind: 'item', id: 'i-1' }, [200, 200], now), { kind: 'item', id: 'i-1' })).toEqual([200, 200, 100, 80]);
    expect(at(moved({ kind: 'text', id: 'x-1' }, [10, 20], now), { kind: 'text', id: 'x-1' })).toEqual([10, 20, 0, 0]);
  });

  test('goes no further than the edges of the floor', () => {
    expect(at(moved(POINT, [-30, 900]), POINT)).toEqual([0, 400, 0, 0]);
    expect(at(moved(ROOM, [5000, -9]), ROOM)).toEqual([700, 0, 300, 200]);
    expect(at(moved({ kind: 'text', id: 'x-1' }, [5000, 5000]), { kind: 'text', id: 'x-1' })).toEqual([1000, 400, 0, 0]);
  });

  test('to where it stands already is the very same plan', () => {
    const now = planned();
    for (const [thing, to] of [[POINT, [160, 160]], [ROOM, [100, 100]], [{ kind: 'item', id: 'i-1' }, [120, 120]]] as [PlanThing, PlanPoint][]) expect(moveThing(now, 'f-in', thing, to)).toBe(now);
  });

  test('a door goes along its wall, and one that is in no wall says so', () => {
    const DOOR: PlanThing = { kind: 'door', id: 'o-1' };
    // aside there is no wall to go to
    expect(at(moved(DOOR, [440, 180]), DOOR)).toEqual([400, 180, 0, 60]);
    const loose = planned({ ...plain(), rooms: [], shapes: [] });
    expect(moveThing(loose, 'f-in', DOOR, [440, 180])).toBe('wall');
  });

  test('of what is gone changes nothing', () => {
    expect(moveThing(planned(), 'f-in', { kind: 'room', id: 'r-9' }, [0, 0])).toBe('gone');
    expect(moveThing(planned(), 'f-in', { kind: 'point', id: 'z@0' }, [0, 0])).toBe('gone');
  });
});

describe('taking away', () => {
  test('a point leaves its tile the other places it has, and a part of the drawing goes by itself', () => {
    const now = planned();
    expect(removeThing(now, 'f-in', POINT)).toEqual({ view: now.view, spots: { a: [now.spots['a']![1]] } });
    const next = removeThing(now, 'f-in', { kind: 'item', id: 'i-1' });
    expect([next.view.floors[0]!.items, next.view.floors[0]!.rooms === now.view.floors[0]!.rooms, next.spots === now.spots]).toEqual([[], true, true]);
    expect(removeThing(now, 'f-in', { kind: 'item', id: 'i-9' })).toBe(now);
  });
});

describe('what is stored of a change', () => {
  test('is only what is another one: the places of a tile, or the plan', () => {
    const now = planned();
    const point = moveThing(now, 'f-in', POINT, [200, 90]) as PlanNow;
    expect(changeOf(now, point)).toEqual({ at: { a: point.spots['a'] } });
    const bed = moveThing(now, 'f-in', { kind: 'item', id: 'i-1' }, [200, 200]) as PlanNow;
    expect(changeOf(now, bed)).toEqual({ plan: bed.view });
    expect(changeOf(now, now)).toBeNull();
    // there and back again
    expect(changeOf(now, moveThing(point, 'f-in', POINT, [160, 160]) as PlanNow)).toBeNull();
  });

  test('has what goes along with a room: the doors in its walls, and the shape that a device colours', () => {
    const now = planned(plain(), { a: [aSpot({ x: 160, y: 160, look: 'area', area: { x: 100, y: 100, w: 300, h: 200, round: 20 } })] });
    const next = settledNow(now, moveThing(now, 'f-in', ROOM, [140, 80]) as PlanNow);
    expect(next.view.floors[0]!.doors[0]).toMatchObject({ x1: 440, y1: 130, x2: 440, y2: 190 });
    expect(next.spots['a']![0]).toMatchObject({ x: 160, y: 160, area: { x: 140, y: 80 } });
    expect(changeOf(now, next)).toEqual({ plan: next.view, at: next.spots });
  });
});

describe('what lies under a finger', () => {
  const POINTS = [{ id: 'a@0', box: { x: 160, y: 160, w: 0, h: 0 } }, { id: 'b@0', box: { x: 560, y: 340, w: 120, h: 40 } }];
  const found = (at: PlanPoint, prefer: PlanThing | null = null, points = POINTS): string | null => { const thing = thingAt(plain(), points, at, 20, { prefer }); return thing && `${thing.kind} ${thing.id}`; };

  test('is the smallest of what lies there: a point on a bed in a room in a house', () => {
    expect([[160, 160], [178, 145], [200, 180], [300, 250], [450, 200], [5, 5]].map((at) => found(at as PlanPoint))).toEqual(['point a@0', 'point a@0', 'item i-1', 'room r-1', 'shape s-1', null]);
  });

  test('is a value over the whole of its pill, and a door and a text from close by', () => {
    expect([[565, 345], [670, 375], [705, 340], [388, 180], [412, 205], [812, 330]].map((at) => found(at as PlanPoint))).toEqual(['point b@0', 'point b@0', 'shape s-1', 'door o-1', 'door o-1', 'text x-1']);
  });

  test('is a shape on its line too, from either side of it, but not before what is smaller', () => {
    expect([[5, 200], [500, 395], [935, 30], [-5, 200], [945, 200]].map((at) => found(at as PlanPoint))).toEqual(['shape s-1', 'shape s-1', 'shape s-1', null, null]);
    const floor: PlanFloor = { ...plain(), shapes: [{ id: 's-1', shape: { points: [[420, 120], [480, 120], [480, 300]] }, line: 'dash' }], doors: [], items: [] };
    const at = ([x, y]: PlanPoint) => thingAt(floor, [], [x, y], 20);
    // beside its slanting side, further from that, and in a room that is larger than it, close by and further off
    expect([at([430, 200]), at([430, 240]), at([400, 120]), at([390, 120])]).toEqual([{ kind: 'shape', id: 's-1' }, null, { kind: 'shape', id: 's-1' }, { kind: 'room', id: 'r-1' }]);
  });

  test('is only what is within a slanting wall', () => {
    expect([found([690, 150]), found([520, 280])]).toEqual(['room r-2', 'shape s-1']);
  });

  test('is the nearest of two points, and of two in one place the one that is chosen', () => {
    const two = [{ id: 'a@0', box: { x: 160, y: 160, w: 0, h: 0 } }, { id: 'c@0', box: { x: 180, y: 160, w: 0, h: 0 } }, { id: 'd@0', box: { x: 180, y: 160, w: 0, h: 0 } }];
    expect([found([166, 160], null, two), found([174, 160], null, two), found([174, 160], { kind: 'point', id: 'd@0' }, two)]).toEqual(['point a@0', 'point c@0', 'point d@0']);
  });
});

describe('something new', () => {
  const FLOOR = { w: 1000, h: 400 };

  test('stands in the middle, or on the first free place beside it', () => {
    expect(freePlace([], [500, 200], 60, FLOOR)).toEqual([500, 200]);
    const taken: PlanPoint[] = [];
    for (let i = 0; i < 30; i += 1) taken.push(freePlace(taken, [500, 200], 60, FLOOR));
    expect(taken.slice(0, 3)).toEqual([[500, 200], [560, 200], [440, 200]]);
    for (const [i, [x, y]] of taken.entries()) {
      expect(x >= 0 && x <= 1000 && y >= 0 && y <= 400).toBe(true);
      for (const [across, down] of taken.slice(0, i)) expect(Math.max(Math.abs(x - across), Math.abs(y - down))).toBeGreaterThanOrEqual(60);
    }
    // where there is no room at all it still stands somewhere
    expect(freePlace([[20, 20]], [20, 20], 60, { w: 40, h: 40 })).toEqual([20, 20]);
  });

  test('a room goes from where the finger came down to where it is, and is never less than 40 by 40 or over the edge', () => {
    expect([
      roomBetween([100, 100], [300, 260], FLOOR), roomBetween([300, 260], [100, 100], FLOOR), roomBetween([100, 100], [110, 95], FLOOR), roomBetween([990, 390], [1000, 400], FLOOR),
    ].map(({ x, y, w, h }) => [x, y, w, h])).toEqual([[100, 100, 200, 160], [100, 100, 200, 160], [100, 60, 40, 40], [960, 360, 40, 40]]);
  });
});

describe('where the name of a room can be', () => {
  test('is the room itself when it is straight, and a part that lies wholly within it when it is not', () => {
    expect(insideOf({ x: 100, y: 100, w: 300, h: 200 })).toEqual({ x: 100, y: 100, w: 300, h: 200 });
    const round = insideOf({ x: 100, y: 100, w: 300, h: 200, round: 40 });
    expect([round.x > 100, round.x < 115, round.w < 300]).toEqual([true, true, true]);
    for (const room of [plain().rooms[1]!, ...aPlan().floors[0]!.rooms.filter(({ shape }) => 'points' in shape)]) {
      const { x, y, w, h } = insideOf(room.shape);
      expect(w > 0 && h > 0).toBe(true);
      for (const corner of [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] as PlanPoint[]) expect(within(room.shape, corner)).toBe(true);
    }
  });
});
