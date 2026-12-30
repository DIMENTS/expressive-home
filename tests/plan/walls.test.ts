import { describe, expect, it } from 'vitest';
import { createTranslate } from '../../src/i18n';
import { STARTERS, startFrom } from '../../src/plan/starters';
import type { PlanDoor, PlanPoint, PlanRoom, PlanShape } from '../../src/plan/types';
import { cornersOf, DOOR_WIDTH, inWall, nearestWall, openingIn, openingsWith, slideOpening, wallsOf, widenOpening, type Opening, type Wall } from '../../src/plan/walls';

/** Nothing in it can be changed. */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }
  return value;
}
const room = (id: string, shape: PlanRoom['shape'], partial: Partial<PlanRoom> = {}): PlanRoom => ({ id, name: id, shape, ...partial });
const shape = (id: string, outline: PlanShape['shape'], line: PlanShape['line'] = 'wall'): PlanShape => ({ id, shape: outline, line });
const walls = (rooms: PlanRoom[], shapes: PlanShape[] = []): Wall[] => frozen(wallsOf(frozen({ rooms, shapes })));
const opening = (x1: number, y1: number, x2: number, y2: number): Opening => frozen({ x1, y1, x2, y2 });
const door = (id: string, at: Opening): PlanDoor => frozen({ id, kind: 'door', ...at, hinge: 'start', side: 1 });
const lengthOf = ({ x1, y1, x2, y2 }: Opening): number => Math.hypot(x2 - x1, y2 - y1);
/** How far a place is from the line of a wall. */
const offLine = ({ a, b }: Wall, x: number, y: number): number => Math.abs((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]);

const HALL = room('hall', { x: 100, y: 100, w: 400, h: 200 });
const NOOK: PlanPoint[] = [[0, 0], [200, 0], [300, 100], [200, 200], [0, 200]];
const [TOP, RIGHT, BOTTOM, LEFT] = walls([HALL]) as [Wall, Wall, Wall, Wall];

describe('the walls of a floor', () => {
  it('are the sides of its rooms, one after the other and back to the first corner', () => {
    expect(walls([HALL])).toEqual([
      { of: { kind: 'room', id: 'hall' }, side: 0, a: [100, 100], b: [500, 100] },
      { of: { kind: 'room', id: 'hall' }, side: 1, a: [500, 100], b: [500, 300] },
      { of: { kind: 'room', id: 'hall' }, side: 2, a: [500, 300], b: [100, 300] },
      { of: { kind: 'room', id: 'hall' }, side: 3, a: [100, 300], b: [100, 100] },
    ]);
    // corners that are rounded off count as if they were not
    expect(walls([room('hall', { x: 100, y: 100, w: 400, h: 200, round: 24 })])).toEqual(walls([HALL]));
    expect(walls([room('nook', { points: NOOK })]).map(({ a, b }) => [a, b])).toEqual(NOOK.map((point, i) => [point, NOOK[(i + 1) % 5]]));
  });

  it('are those of a shape as well when that is drawn as a wall, after the rooms', () => {
    const box = { x: 0, y: 0, w: 900, h: 400 };
    expect(walls([HALL], [shape('shell', box), shape('rug', box, 'thin'), shape('awning', box, 'dash')]).map(({ of }) => `${of.kind} ${of.id}`))
      .toEqual([...Array<string>(4).fill('room hall'), ...Array<string>(4).fill('shape shell')]);
    // what is outside has a dashed line around it and no wall
    expect(walls([room('awning', box, { dash: true })])).toEqual([]);
  });

  it('have no wall between two corners in one place, and the others keep their number', () => {
    const folded = walls([room('nook', { points: [[0, 0], [200, 0], [200, 0], [200, 200]] })]);
    expect(folded.map(({ side }) => side)).toEqual([0, 2, 3]);
  });

  it('are made of corners that can be changed without changing the shape', () => {
    const outline = frozen({ points: NOOK.map(([x, y]): PlanPoint => [x, y]) });
    const corners = cornersOf(outline);
    corners[0]![0] = 40;
    expect(outline.points[0]).toEqual([0, 0]);
    expect(cornersOf({ x: 10, y: 20, w: 30, h: 40 })).toEqual([[10, 20], [40, 20], [40, 60], [10, 60]]);
  });
});

describe('the wall somebody means', () => {
  it('is the nearest one within reach, with how far along it that is', () => {
    expect(nearestWall([260, 110], walls([HALL]), 24)).toEqual({ wall: TOP, along: 160 });
    expect(nearestWall([260, 290], walls([HALL]), 24)).toEqual({ wall: BOTTOM, along: 240 });
    expect(nearestWall([260, 76], walls([HALL]), 24)?.wall).toEqual(TOP);
    expect(nearestWall([260, 75], walls([HALL]), 24)).toBeNull();
    expect(nearestWall([260, 200], walls([HALL]), 24)).toBeNull();
    expect(nearestWall([260, 110], [], 24)).toBeNull();
  });

  it('goes on past a corner for as far as the reach is, and starts at that corner', () => {
    expect(nearestWall([512, 84], walls([HALL]), 20)).toEqual({ wall: TOP, along: 400 });
    // 16 across and 16 up is further than 20 from the corner
    expect(nearestWall([516, 84], walls([HALL]), 20)).toBeNull();
  });

  it('is the first one in the order of the drawing when two are as near', () => {
    const next = room('next', { x: 100, y: 300, w: 400, h: 100 });
    const at: PlanPoint = [150, 306];
    expect(nearestWall(at, walls([HALL, next]), 24)?.wall.of.id).toBe('hall');
    expect(nearestWall(at, walls([next, HALL]), 24)?.wall.of.id).toBe('next');
    expect(nearestWall([300, 304], walls([], [shape('a', { x: 0, y: 0, w: 600, h: 300 }), shape('b', { x: 0, y: 308, w: 600, h: 90 })]), 24)?.wall.of.id).toBe('a');
    // on a slant the two of them only differ by rounding, whichever way round they go
    const slant: PlanPoint[] = [[0, 0], [317, 113], [0, 300]];
    const back: PlanPoint[] = [[317, 113], [0, 0], [317, 0]];
    for (const x of [31, 77, 143, 201, 266]) {
      for (const y of [18, 40, 66]) {
        const both = [room('one', { points: slant }), room('two', { points: back })];
        const [one] = walls(both);
        if (offLine(one!, x, y) > 24) continue;
        expect(nearestWall([x, y], walls(both), 24)?.wall.of.id).toBe('one');
        expect(nearestWall([x, y], walls([...both].reverse()), 24)?.wall.of.id).toBe('two');
      }
    }
  });
});

describe('an opening in a wall', () => {
  it('comes where the wall was touched, from its first corner to its second', () => {
    expect(DOOR_WIDTH).toBe(90);
    expect(openingIn(TOP, 160, 90)).toEqual({ x1: 215, y1: 100, x2: 305, y2: 100 });
    expect(openingIn(BOTTOM, 160, 90)).toEqual({ x1: 385, y1: 300, x2: 295, y2: 300 });
    expect(openingIn(RIGHT, 100, 45)).toEqual({ x1: 500, y1: 178, x2: 500, y2: 223 });
  });

  it('moves up beside a corner until it fits', () => {
    expect(openingIn(TOP, 0, 90)).toEqual({ x1: 100, y1: 100, x2: 190, y2: 100 });
    expect(openingIn(TOP, 390, 90)).toEqual({ x1: 410, y1: 100, x2: 500, y2: 100 });
    expect(openingIn(LEFT, 200, 90)).toEqual({ x1: 100, y1: 190, x2: 100, y2: 100 });
  });

  it('is narrower in a wall that is a little too short, and there is none in one shorter than 30', () => {
    const short = (w: number): Wall => walls([room('niche', { x: 100, y: 0, w, h: 200 })])[0]!;
    expect(openingIn(short(60), 10, 90)).toEqual({ x1: 100, y1: 0, x2: 160, y2: 0 });
    expect(openingIn(short(30), 10, 90)).toEqual({ x1: 100, y1: 0, x2: 130, y2: 0 });
    expect(openingIn(short(29), 10, 90)).toBeNull();
    // and never narrower than that when asked for less
    expect(openingIn(short(60), 30, 4)).toEqual({ x1: 115, y1: 0, x2: 145, y2: 0 });
  });

  it('lies in whole units and at most one from the line in a slanting wall', () => {
    const slants: PlanPoint[][] = [[[0, 0], [317, 113], [0, 300]], [[600, 400], [20, 31], [700, 0]], [[3, 390], [90, 7], [500, 200]]];
    for (const points of slants) {
      for (const wall of walls([room('roof', { points })])) {
        for (let along = 0; along < 700; along += 13) {
          const { x1, y1, x2, y2 } = openingIn(wall, along, 90)!;
          expect([x1, y1, x2, y2].every(Number.isInteger)).toBe(true);
          expect(Math.max(offLine(wall, x1, y1), offLine(wall, x2, y2))).toBeLessThanOrEqual(1);
          expect(Math.abs(lengthOf({ x1, y1, x2, y2 }) - 90)).toBeLessThanOrEqual(1.5);
        }
      }
    }
  });
});

describe('whether an opening is in a wall', () => {
  it('is so while both of its ends are, or are as good as', () => {
    expect([opening(200, 100, 260, 100), opening(200, 96, 260, 96), opening(500, 160, 500, 100)].map((one) => inWall(one, walls([HALL])))).toEqual([true, true, true]);
    expect([opening(200, 90, 260, 90), opening(460, 100, 560, 100), opening(200, 100, 200, 160)].map((one) => inWall(one, walls([HALL])))).toEqual([false, false, false]);
    expect(inWall(opening(200, 100, 260, 100), [])).toBe(false);
  });
});

describe('moving an opening along its wall', () => {
  const all = walls([HALL]);

  it('goes from its first end to its second, whichever way the wall goes', () => {
    expect(slideOpening(opening(200, 100, 290, 100), all, 10)).toEqual(opening(210, 100, 300, 100));
    expect(slideOpening(opening(290, 100, 200, 100), all, 10)).toEqual(opening(280, 100, 190, 100));
    expect(slideOpening(opening(200, 300, 290, 300), all, -1)).toEqual(opening(199, 300, 289, 300));
  });

  it('stops at the corner', () => {
    expect(slideOpening(opening(200, 100, 290, 100), all, 1000)).toEqual(opening(410, 100, 500, 100));
    expect(slideOpening(opening(200, 100, 290, 100), all, -1000)).toEqual(opening(100, 100, 190, 100));
    const at = opening(410, 100, 500, 100);
    expect(slideOpening(at, all, 1)).toBe(at);
    expect(slideOpening(at, all, 0)).toBe(at);
  });

  it('goes on in a longer wall that lies over a shorter one', () => {
    const rooms = [room('bath', { x: 100, y: 0, w: 150, h: 100 }), HALL, room('stairs', { x: 250, y: 0, w: 250, h: 100 })];
    for (const some of [rooms, [...rooms].reverse()]) {
      expect(slideOpening(opening(120, 100, 210, 100), walls(some), 100)).toEqual(opening(220, 100, 310, 100));
      expect(slideOpening(opening(300, 100, 390, 100), walls(some), -120)).toEqual(opening(180, 100, 270, 100));
    }
    // and without a longer one it stops where its own ends
    expect(slideOpening(opening(120, 100, 210, 100), walls([rooms[0]!, rooms[2]!]), 100)).toEqual(opening(160, 100, 250, 100));
  });

  it('stays between two walls when it stands there', () => {
    const pair = walls([room('left', { x: 0, y: 0, w: 290, h: 300 }), room('right', { x: 300, y: 0, w: 200, h: 200 })]);
    expect(slideOpening(opening(295, 40, 295, 120), pair, 30)).toEqual(opening(295, 70, 295, 150));
    expect(widenOpening(opening(295, 40, 295, 120), pair, 100)).toEqual(opening(295, 30, 295, 130));
  });

  it('leaves one that is in no wall where it is', () => {
    for (const loose of [opening(200, 200, 290, 200), opening(200, 100, 200, 190), opening(200, 100, 290, 106), opening(200, 100, 290, 100)]) {
      const some = loose.y2 === 100 ? walls([]) : all;
      expect(slideOpening(loose, some, 10)).toBe(loose);
      expect(widenOpening(loose, some, 120)).toBe(loose);
    }
  });

  it('keeps its width on a slant, however many small steps it takes', () => {
    for (const points of [[[0, 0], [917, 313], [0, 390]], [[900, 400], [20, 31], [700, 0]], [[3, 990], [390, 7], [500, 200]]] as PlanPoint[][]) {
      const some = walls([room('roof', { points })]);
      for (const wall of some) {
        const start = openingIn(wall, 0, 90)!;
        let now: Opening = start;
        for (const by of [1, -1]) {
          for (let step = 0; step < 1000; step += 1) {
            const next = slideOpening(frozen(now), some, by);
            if (next === now) break;
            now = next;
            expect(Math.max(offLine(wall, now.x1, now.y1), offLine(wall, now.x2, now.y2))).toBeLessThanOrEqual(1);
            expect(Math.abs(lengthOf(now) - 90)).toBeLessThanOrEqual(2);
          }
          const [x, y] = by === 1 ? wall.b : wall.a;
          expect(Math.min(Math.hypot(now.x1 - x, now.y1 - y), Math.hypot(now.x2 - x, now.y2 - y))).toBeLessThanOrEqual(2);
        }
      }
    }
  });
});

describe('making an opening wider', () => {
  const all = walls([HALL]);

  it('keeps its middle, and the end it starts at', () => {
    expect(widenOpening(opening(200, 100, 290, 100), all, 120)).toEqual(opening(185, 100, 305, 100));
    expect(widenOpening(opening(290, 100, 200, 100), all, 60)).toEqual(opening(275, 100, 215, 100));
  });

  it('moves up beside a corner, is never wider than its wall, and never under 30', () => {
    expect(widenOpening(opening(110, 100, 200, 100), all, 160)).toEqual(opening(100, 100, 260, 100));
    expect(widenOpening(opening(500, 110, 500, 200), all, 900)).toEqual(opening(500, 100, 500, 300));
    expect(widenOpening(opening(200, 100, 290, 100), all, 0)).toEqual(opening(230, 100, 260, 100));
  });

  it('takes the wall it fits in best', () => {
    const rooms = [room('bath', { x: 100, y: 0, w: 100, h: 100 }), HALL];
    expect(widenOpening(opening(110, 100, 190, 100), walls(rooms), 180)).toEqual(opening(100, 100, 280, 100));
    expect(widenOpening(opening(110, 100, 190, 100), walls(rooms), 98)).toEqual(opening(101, 100, 199, 100));
    // both are wide enough, and only in one of them it can stay where it is
    const over = [room('bath', { x: 200, y: 0, w: 200, h: 100 }), HALL];
    expect(widenOpening(opening(200, 100, 290, 100), walls(over), 110)).toEqual(opening(190, 100, 300, 100));
  });
});

describe('doors in a wall that is changed', () => {
  const next = room('next', { x: 500, y: 100, w: 200, h: 200 });
  const inTop = door('top', opening(150, 100, 240, 100));
  const inBottom = door('bottom', opening(420, 300, 330, 300));
  const between = door('between', opening(500, 150, 500, 240));
  const doors = [inTop, inBottom, between];
  const change = (outline: PlanRoom['shape'], others: PlanRoom[] = [next]): PlanDoor[] => openingsWith(frozen(doors), walls([HALL, ...others]), walls([room('hall', outline), ...others]));

  it('go along with a room that is moved, all but one that is in the wall of another too', () => {
    const [top, bottom, still] = change({ x: 60, y: 120, w: 400, h: 200 });
    expect(top).toEqual({ ...inTop, x1: 110, y1: 120, x2: 200, y2: 120 });
    expect(bottom).toEqual({ ...inBottom, x1: 380, y1: 320, x2: 290, y2: 320 });
    expect(still).toBe(between);
    // without the other room that one goes along as well
    expect(change({ x: 60, y: 120, w: 400, h: 200 }, [])[2]).toEqual({ ...between, x1: 460, y1: 170, x2: 460, y2: 260 });
  });

  it('stay as far along the wall of a room that is made wider, as wide as they were', () => {
    // the middle of the first is 95 of 400 along
    expect(change({ x: 100, y: 100, w: 800, h: 200 }, [])[0]).toEqual({ ...inTop, x1: 245, y1: 100, x2: 335, y2: 100 });
    expect(change({ x: 100, y: 100, w: 800, h: 200 }, [])[1]).toEqual({ ...inBottom, x1: 695, y1: 300, x2: 605, y2: 300 });
    // narrower than a door is wide: the door fills it, and one that would be too narrow for a door leaves it where it was
    expect(change({ x: 100, y: 100, w: 60, h: 200 }, [])[0]).toEqual({ ...inTop, x1: 100, y1: 100, x2: 160, y2: 100 });
    expect(change({ x: 100, y: 100, w: 20, h: 200 }, [])[0]).toBe(inTop);
  });

  it('go along with a corner that is moved', () => {
    const before = walls([room('nook', { points: NOOK })]);
    const after = walls([room('nook', { points: [[0, 0], [200, 0], [400, 100], [200, 200], [0, 200]] })]);
    const [slanting, straight] = [door('slanting', openingIn(before[1]!, 70, 60)!), door('straight', openingIn(before[4]!, 100, 60)!)];
    const [moved, still] = openingsWith([slanting, straight], before, after);
    expect(offLine(after[1]!, moved!.x1, moved!.y1)).toBeLessThanOrEqual(1);
    expect(offLine(after[1]!, moved!.x2, moved!.y2)).toBeLessThanOrEqual(1);
    expect(Math.abs(lengthOf(moved!) - 60)).toBeLessThanOrEqual(1.5);
    expect(Math.hypot((moved!.x1 + moved!.x2) / 2 - 300, (moved!.y1 + moved!.y2) / 2 - 50)).toBeLessThanOrEqual(2);
    expect(still).toBe(straight);
  });

  it('go along when both rooms of their wall do', () => {
    const after = walls([room('hall', { x: 60, y: 100, w: 400, h: 200 }), room('next', { x: 460, y: 100, w: 200, h: 200 })]);
    expect(openingsWith([between], walls([HALL, next]), after)).toEqual([{ ...between, x1: 460, x2: 460 }]);
  });

  describe('with the wall of another room near by', () => {
    /** The hall with its right wall there. */
    const hallTo = (x: number): PlanRoom => room('hall', { x: x - 300, y: 100, w: 300, h: 200 });
    /** The door after that wall went from one place to the next, so many units at a time, each a change of its own. */
    const moved = (one: PlanDoor, places: number[], step: number): PlanDoor => {
      let [now, x] = [one, places[0]!];
      for (const to of places) {
        while (x !== to) {
          const further = x + Math.sign(to - x) * Math.min(step, Math.abs(to - x));
          [now, x] = [openingsWith([frozen(now)], walls([hallTo(x), next]), walls([hallTo(further), next]))[0]!, further];
        }
      }
      return now;
    };
    const standing = (x: number): PlanDoor => door('own', opening(x, 150, x, 240));

    it('go along with their own wall, the same bit by bit as in one go', () => {
      for (const step of [1, 2, 3, 10, 100]) {
        expect([step, moved(standing(480), [480, 499], step)]).toEqual([step, standing(499)]);
        // against that of the next room, and past the place where it is near, and back
        expect([step, moved(standing(480), [480, 500], step)]).toEqual([step, standing(500)]);
        expect([step, moved(standing(480), [480, 495, 435], step)]).toEqual([step, standing(435)]);
      }
    });

    it('stay in the middle between two walls while one of them is moved and put back', () => {
      const between = standing(495);
      for (const step of [1, 2, 4]) {
        expect([step, moved(between, [490, 494, 490], step)]).toEqual([step, between]);
        expect([step, moved(between, [490, 440, 490], step)]).toEqual([step, between]);
      }
    });

    it('stay in a slanting wall that both rooms have, though the corners of one of them are not exactly in it', () => {
      const left = (x: number): PlanRoom => room('left', { points: [[x, 100], [x + 200, 100], [x + 320, 260], [x, 260]] });
      const right = room('right', { points: [[600, 150], [600, 250], [412, 250], [338, 150]] });
      const before = walls([left(100), right]);
      const slanting = door('slanting', openingIn(before[1]!, 120, 60)!);
      expect([before[1]!, before[6]!].map((wall) => offLine(wall, slanting.x1, slanting.y1).toFixed(1))).toEqual(['0.0', '0.2']);
      expect(openingsWith([slanting], before, walls([left(60), right]))[0]).toBe(slanting);
    });
  });

  it('stay where they are after a corner more or less, and without their room', () => {
    const points = cornersOf(HALL.shape);
    const more = [points[0]!, [300, 60], ...points.slice(1)] as PlanPoint[];
    const changes: PlanRoom[][] = [[room('hall', { points: more })], [room('hall', { points: points.slice(1) })], [room('other', { x: 0, y: 0, w: 400, h: 200 })], []];
    for (const rooms of changes) openingsWith(doors, walls([HALL]), walls(rooms)).forEach((one, i) => expect(one).toBe(doors[i]));
    // a rectangle that becomes a shape with the same four corners is the same
    openingsWith(doors, walls([HALL]), walls([room('hall', { points })])).forEach((one, i) => expect(one).toBe(doors[i]));
  });

  it('stay in the outer wall of the house when a room beside it is moved', () => {
    const shell = shape('shell', { x: 100, y: 100, w: 800, h: 200 });
    expect(openingsWith([inTop], walls([HALL], [shell]), walls([room('hall', { x: 300, y: 100, w: 400, h: 200 })], [shell]))[0]).toBe(inTop);
  });
});

it('has every door and window that a plan starts with in a wall, so that it can be moved along it', () => {
  for (const { id } of STARTERS) {
    let count = 0;
    for (const floor of startFrom(id, createTranslate('en'), () => `n-${(count += 1)}`)) {
      const all = wallsOf(floor);
      for (const one of floor.doors) {
        const moved = [2, -2].map((by) => slideOpening(one, all, by)).filter((now) => now !== one);
        expect([id, floor.name, one, moved.length > 0]).toEqual([id, floor.name, one, true]);
        for (const { x1, y1, x2, y2 } of moved) expect([Math.abs(x1 - one.x1 + (y1 - one.y1)), lengthOf({ x1, y1, x2, y2 })]).toEqual([2, lengthOf(one)]);
      }
    }
  }
});
