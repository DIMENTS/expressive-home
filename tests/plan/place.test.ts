import { describe, expect, it, vi } from 'vitest';
import { bundlesOf, edgeLabels, placeAlarms, placeNames, slideLabels, type AlarmPlace, type Edge, type NameInput, type PlacedPoint } from '../../src/plan/place';
import { fitOf, toScreen, zoomTo, type Rect, type Size, type Spot2 } from '../../src/plan/geometry';

const counted = vi.hoisted(() => ({ steps: 0 }));
// every comparison of two rectangles goes through this one function
vi.mock('../../src/plan/geometry', async (original) => {
  const real = await original<typeof import('../../src/plan/geometry')>();
  return { ...real, overlap: (...sides: Parameters<typeof real.overlap>) => { counted.steps += 1; return real.overlap(...sides); } };
});

const TOUCH = 48;
const GAP = 4;
const MARK = 22;
const AREA: Rect = { x: 0, y: 0, w: 800, h: 400 };
const NAME: Size = { w: 80, h: 20 };
const LABEL: Size = { w: 140, h: 48 };

const around = ({ x, y }: Spot2, w: number, h = w): Rect => ({ x: x - w / 2, y: y - h / 2, w, h });
const point = (id: string, x: number, y: number, partial: Partial<PlacedPoint> = {}): PlacedPoint =>
  ({ id, at: { x, y }, touch: around({ x, y }, TOUCH), alarm: false, real: null, label: null, ...partial });
const mark = (id: string, x: number, y: number, label: Size = LABEL) => ({ id, at: { x, y }, label });
const meet = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (a: Rect, b: Rect): boolean => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
/** The same things in many another order, always the same ones. */
const shuffles = <T>(all: readonly T[]): T[][] => all.map((_, by) => all.map((_one, i) => all[(i * 5 + by) % all.length]!));

describe('points that stand too close to touch each', () => {
  it('are one, with the number of them in the middle', () => {
    expect(bundlesOf([point('a', 100, 100), point('b', 140, 120), point('c', 400, 100)], TOUCH)).toEqual([{ ids: ['a', 'b'], at: { x: 120, y: 110 } }]);
  });

  it('are one in a row of three, where the first and the last are far apart', () => {
    expect(bundlesOf([point('a', 100, 100), point('b', 140, 100), point('c', 180, 100)], TOUCH)).toEqual([{ ids: ['a', 'b', 'c'], at: { x: 140, y: 100 } }]);
  });

  it('are left alone when each has room enough', () => {
    expect(bundlesOf([point('a', 100, 100), point('b', 148, 100), point('c', 100, 148), point('d', 700, 100)], TOUCH)).toEqual([]);
    expect(bundlesOf([point('a', 100, 100)], TOUCH)).toEqual([]);
    expect(bundlesOf([], TOUCH)).toEqual([]);
  });

  it('never take an alarm in', () => {
    expect(bundlesOf([point('a', 100, 100), point('b', 110, 100, { alarm: true })], TOUCH)).toEqual([]);
    expect(bundlesOf([point('a', 100, 100), point('b', 110, 100, { alarm: true }), point('c', 120, 100)], TOUCH)).toEqual([{ ids: ['a', 'c'], at: { x: 110, y: 100 } }]);
  });

  it('take in what their number itself would come too close to', () => {
    // c is a whole touch away from both, and not from the middle of them
    const found = bundlesOf([point('a', 100, 100), point('b', 147, 147), point('c', 148, 99)], TOUCH);
    expect(found).toEqual([{ ids: ['c', 'a', 'b'], at: { x: 124, y: 123 } }]);
  });

  it('are the same whatever order they come in', () => {
    const points = [point('a', 100, 100), point('b', 130, 100), point('c', 160, 90), point('d', 400, 300), point('e', 400, 300), point('f', 300, 60), point('g', 180, 130), point('h', 420, 330), point('i', 60, 380)];
    const first = bundlesOf(points, TOUCH);
    expect(first.map(({ ids }) => ids)).toEqual([['c', 'a', 'b', 'g'], ['d', 'e', 'h']]);
    for (const other of shuffles(points)) expect(bundlesOf(other, TOUCH)).toEqual(first);
  });
});

describe('where the names stand', () => {
  const names = (partial: Partial<NameInput>): Map<string, Rect> => placeNames({ points: [], rooms: [], lines: [], alarms: [], area: AREA, gap: GAP, ...partial });
  const ROOM: Rect = { x: 100, y: 50, w: 300, h: 200 };
  const room = { id: 'r', inside: ROOM, name: NAME };
  const corners = {
    leftTop: { x: 104, y: 54, ...NAME }, rightTop: { x: 316, y: 54, ...NAME }, leftBottom: { x: 104, y: 226, ...NAME }, rightBottom: { x: 316, y: 226, ...NAME },
    middle: { x: 210, y: 140, ...NAME },
  };

  it('is in the first free corner of a room, in its middle after that, and then in the first other place that is free', () => {
    const { leftTop, rightTop, leftBottom, rightBottom, middle } = corners;
    const order = [leftTop, rightTop, leftBottom, rightBottom, middle];
    order.forEach((corner, i) => expect(names({ rooms: [room], lines: order.slice(0, i) }).get('r')).toEqual(corner));
    // beside what is in the corner, from the top down
    expect(names({ rooms: [room], lines: order }).get('r')).toEqual({ ...leftTop, x: 188 });
  });

  it('goes to any place of a room that is free before it is over furniture', () => {
    const { leftTop } = corners;
    // a bed over the whole of it but a way of 40 along the lower part, with something at both ends of that
    const lines = [{ x: 100, y: 50, w: 300, h: 130 }, { x: 100, y: 220, w: 300, h: 30 }, { x: 100, y: 180, w: 40, h: 40 }];
    expect(names({ rooms: [room], lines, points: [point('a', 390, 200)] }).get('r')).toEqual({ x: 144, y: 184, ...NAME });
    // all of it under furniture: in a corner over that, as long as nobody touches or reads something there
    const full = [ROOM];
    expect(names({ rooms: [room], lines: full }).get('r')).toEqual(leftTop);
    expect(names({ rooms: [room], lines: full, points: [point('a', 120, 70)] }).get('r')).toEqual(corners.rightTop);
    expect(names({ rooms: [room], lines: full, points: [point('a', 120, 70)], alarms: [{ x: 300, y: 40, ...LABEL }] }).get('r')).toEqual(corners.leftBottom);
    expect(names({ rooms: [room], lines: full, points: [point('a', 250, 150, { touch: ROOM })] }).has('r')).toBe(false);
  });

  it('looks in all of a room that is not straight, with every side of the name within it', () => {
    // a room with a point at the right: what is straight of it is taken
    const shape = { x: 100, y: 0, w: 200, h: 200 };
    const within = ({ x, y, w, h }: Rect): boolean => x >= 100 && x + w <= 200 + Math.min(y, 200 - y - h) && y >= 0 && y + h <= 200;
    const cabin = { id: 'r', inside: { x: 100, y: 60, w: 120, h: 80 }, name: NAME, whole: { box: shape, within } };
    const place = names({ rooms: [cabin], points: [point('v', 160, 100, { touch: { x: 100, y: 64, w: 120, h: 72 } })] }).get('r')!;
    expect(within(place)).toBe(true);
    expect(place.y + place.h).toBeLessThanOrEqual(60);
    // as long as there is room in the straight part it is there
    expect(names({ rooms: [cabin] }).get('r')).toEqual({ x: 104, y: 64, ...NAME });
  });

  it('gives way to points, values, furniture and lines alike', () => {
    const { leftTop, rightTop, leftBottom, rightBottom } = corners;
    // a value is as wide as its pill
    const value = point('v', 340, 70, { touch: around({ x: 340, y: 70 }, 120, TOUCH) });
    const wall: Rect = { x: 100, y: 240, w: 100, h: 3 };
    expect(names({ rooms: [room], points: [point('a', 120, 70)] }).get('r')).toEqual(rightTop);
    expect(names({ rooms: [room], points: [point('a', 120, 70), value] }).get('r')).toEqual(leftBottom);
    expect(names({ rooms: [room], points: [point('a', 120, 70), value], lines: [wall] }).get('r')).toEqual(rightBottom);
    expect(names({ rooms: [room], points: [point('a', 700, 70)] }).get('r')).toEqual(leftTop);
  });

  it('is not there in a room that is too small for it', () => {
    expect(names({ rooms: [{ ...room, inside: { x: 0, y: 0, w: 86, h: 200 } }] }).size).toBe(0);
    expect(names({ rooms: [{ ...room, inside: { x: 0, y: 0, w: 200, h: 24 } }] }).size).toBe(0);
    expect(names({ rooms: [{ ...room, inside: { x: 0, y: 0, w: 0, h: 0 } }] }).size).toBe(0);
  });

  it('is in what can be seen of a room', () => {
    expect(names({ rooms: [{ ...room, inside: { x: -500, y: -100, w: 700, h: 300 } }] }).get('r')).toEqual({ x: 4, y: 4, ...NAME });
    expect(names({ rooms: [{ ...room, inside: { x: -500, y: 0, w: 400, h: 300 } }] }).size).toBe(0);
  });

  it('is under its point, close to what is seen of it', () => {
    expect(names({ points: [point('a', 200, 100, { label: NAME })] }).get('a')).toEqual({ x: 160, y: 128, ...NAME });
    expect(names({ points: [point('a', 200, 100, { label: NAME, foot: 13 })] }).get('a')).toEqual({ x: 160, y: 117, ...NAME });
  });

  it('is never in the room beside that of its point: above it instead, or not there', () => {
    const [low, next]: Rect[] = [{ x: 100, y: 50, w: 300, h: 90 }, { x: 100, y: 144, w: 300, h: 200 }] as [Rect, Rect];
    const rooms = [{ id: 'low', inside: low, name: NAME }, { id: 'next', inside: next, name: NAME }];
    expect(names({ rooms, points: [point('a', 350, 110, { label: NAME, room: low })] }).get('a')).toEqual({ x: 310, y: 62, ...NAME });
    expect(names({ rooms, points: [point('a', 350, 110, { label: NAME, room: low }), point('b', 350, 50, { room: low })] }).has('a')).toBe(false);
    // over a wall with nothing behind it nobody takes it for something else
    expect(names({ rooms: rooms.slice(0, 1), points: [point('a', 350, 110, { label: NAME, room: low })] }).get('a')).toEqual({ x: 310, y: 138, ...NAME });
  });

  it('is over furniture and lines when it belongs to a point', () => {
    expect(names({ points: [point('a', 200, 100, { label: NAME })], lines: [{ x: 0, y: 0, w: 800, h: 400 }] }).has('a')).toBe(true);
  });

  it('is not there when it would touch another point, a value or an alarm', () => {
    const named = point('a', 200, 100, { label: NAME });
    expect(names({ points: [named, point('b', 240, 170)] }).has('a')).toBe(false);
    expect(names({ points: [named, point('b', 300, 140, { touch: around({ x: 300, y: 140 }, 130, TOUCH) })] }).has('a')).toBe(false);
    expect(names({ points: [named, point('b', 240, 170, { alarm: true })] }).has('a')).toBe(false);
    expect(names({ points: [named], alarms: [{ x: 230, y: 130, ...LABEL }] }).has('a')).toBe(false);
    expect(names({ points: [named, point('b', 240, 180)] }).has('a')).toBe(true);
  });

  it('is moved along the edge, and not there without room under the point', () => {
    expect(names({ points: [point('a', 10, 100, { label: NAME })] }).get('a')).toEqual({ x: 0, y: 128, ...NAME });
    expect(names({ points: [point('a', 795, 100, { label: NAME })] }).get('a')).toEqual({ x: 720, y: 128, ...NAME });
    expect(names({ points: [point('a', 200, 380, { label: NAME })] }).size).toBe(0);
    // out of sight
    expect(names({ points: [point('a', -30, 100, { label: NAME }), point('b', 830, 100, { label: NAME })] }).size).toBe(0);
  });

  it('never touches another name', () => {
    const points = [point('a', 200, 100, { label: NAME }), point('b', 262, 100, { label: NAME }), point('c', 330, 100, { label: NAME })];
    expect([...names({ points }).keys()]).toEqual(['a', 'c']);
    // that of a room can go to another corner, that of a point cannot
    const found = names({ rooms: [room], points: [point('a', 150, 26, { label: NAME })] });
    expect(found.get('a')).toEqual({ x: 110, y: 54, ...NAME });
    expect(found.get('r')).toEqual(corners.rightTop);
  });

  describe('with a real state', () => {
    const WORD: Size = { w: 60, h: 20 };
    const lock = point('lock', 200, 100, { real: WORD, label: NAME });

    it('has the word right under the point and its name under that', () => {
      const found = names({ points: [lock] });
      expect(found.get('real:lock')).toEqual({ x: 170, y: 128, ...WORD });
      expect(found.get('lock')).toEqual({ x: 160, y: 152, ...NAME });
    });

    it('lets every name give way before the word does', () => {
      const other = point('a', 262, 100, { label: NAME });
      const under = { id: 'r', inside: { x: 166, y: 124, w: 88, h: 28 }, name: NAME };
      const found = names({ points: [other, lock], rooms: [under] });
      expect([...found.keys()].sort()).toEqual(['lock', 'real:lock']);
    });

    it('has the word above it when there is no room under it, as for a door in the lowest wall', () => {
      const found = names({ points: [point('lock', 200, 390, { real: WORD, label: NAME })] });
      expect(found.get('real:lock')).toEqual({ x: 170, y: 342, ...WORD });
      expect(found.has('lock')).toBe(false);
    });

    it('never has a name without the word', () => {
      const small = point('lock', 200, 100, { real: { w: 200, h: 20 }, label: { w: 20, h: 20 } });
      const found = names({ points: [small, point('a', 290, 120), point('b', 290, 70)] });
      expect(found.size).toBe(0);
    });

    it('gives way to an alarm and to another point', () => {
      expect(names({ points: [lock], alarms: [{ x: 100, y: 120, w: 140, h: 48 }, { x: 100, y: 20, w: 140, h: 48 }] }).size).toBe(0);
      expect(names({ points: [lock, point('a', 200, 160), point('b', 200, 40)] }).size).toBe(0);
    });
  });

  describe('of a text of somebody\'s own, half as wide as the plan', () => {
    const TEXT: Size = { w: 400, h: 20 };
    const WORD: Size = { w: 60, h: 20 };

    it('gives way to the word of every real state, whichever comes first, and goes with that of its own point', () => {
      const warm = point('warm', 260, 100, { label: TEXT });
      const lock = point('lock', 400, 104, { real: WORD, label: TEXT });
      for (const points of [[warm, lock], [lock, warm]]) expect([...names({ points }).keys()].sort()).toEqual(['lock', 'real:lock']);
      // nor does the one of a lock push away the word of another
      const other = point('other', 520, 130, { real: WORD, label: TEXT });
      const found = names({ points: [lock, other] });
      expect([found.has('real:lock'), found.has('real:other')]).toEqual([true, true]);
      const closed = [point('a', 400, 164), point('b', 400, 44)];
      expect([...names({ points: [lock, ...closed] }).keys()]).toEqual([]);
    });

    it('is never under the label of an alarm, what is touched of something else, or another one', () => {
      const points = Array.from({ length: 24 }, (_, i) => point(`p${i}`, 60 + (i % 6) * 135, 40 + Math.floor(i / 6) * 90, { real: i % 5 === 0 ? WORD : null, label: { w: 60 + (i % 4) * 110, h: 20 } }));
      const alarms = [{ x: 200, y: 60, ...LABEL }, { x: 420, y: 240, ...LABEL }];
      for (const order of shuffles(points).slice(0, 6)) {
        const found = [...names({ points: order, alarms })];
        expect(found.filter(([id]) => !id.startsWith('real:')).length).toBeGreaterThan(5);
        for (const [id, rect] of found) {
          const others = [...alarms, ...points.filter((one) => one.id !== id.replace('real:', '')).map(({ touch }) => touch), ...found.filter(([one]) => one !== id).map(([, one]) => one)];
          expect([id, others.filter((other) => meet(rect, other)), inside(rect, AREA)]).toEqual([id, [], true]);
        }
      }
    });
  });

  it('is found in less than five hundred steps a name, with sixty points and twelve rooms', () => {
    const points = Array.from({ length: 60 }, (_, i) => point(`p${i}`, 40 + (i % 10) * 80, 30 + Math.floor(i / 10) * 65, { real: i % 5 === 0 ? { w: 50, h: 16 } : null, label: { w: 60, h: 16 } }));
    const rooms = Array.from({ length: 12 }, (_, i) => ({ id: `r${i}`, inside: { x: (i % 4) * 200, y: Math.floor(i / 4) * 133, w: 200, h: 133 }, name: { w: 70, h: 20 } }));
    const lines = Array.from({ length: 120 }, (_, i) => ({ x: (i % 20) * 40, y: Math.floor(i / 20) * 66, w: 30, h: 3 }));
    counted.steps = 0;
    names({ points, rooms, lines });
    expect(counted.steps).toBeGreaterThan(0);
    expect(counted.steps / (60 + 12 + 12)).toBeLessThan(500);
  });
});

describe('where the label of an alarm stands', () => {
  const place = (marks: ReturnType<typeof mark>[], touches: Rect[] = [], area = AREA): AlarmPlace[] => placeAlarms({ marks, touches, area, gap: GAP, mark: MARK });
  /** From the mark to the label. */
  const OFF = MARK / 2 + GAP;

  /** No label over a point, a mark or another label, and none half out of the drawing. */
  const expectClear = (places: AlarmPlace[], marks: ReturnType<typeof mark>[], touches: Rect[], area = AREA): void => {
    expect(places.map(({ id }) => id)).toEqual(marks.map(({ id }) => id));
    for (const { at, where, line, id } of places) {
      for (const touch of touches) expect(meet(at, touch)).toBe(false);
      for (const { at: spot } of marks) expect(meet(at, around(spot, MARK))).toBe(false);
      expect(places.filter((other) => meet(other.at, at))).toHaveLength(1);
      if (where === 'below') expect(at.y).toBeGreaterThanOrEqual(area.y + area.h);
      else expect(inside(at, area)).toBe(true);
      if (line) expect(line[0]).toEqual(marks.find((one) => one.id === id)!.at);
      if (where !== 'beside') expect(line).not.toBeNull();
    }
  };

  it('is at the right, at the left, above or under its mark: the first that touches nothing', () => {
    const at = { x: 400, y: 200 };
    const right = { x: 400 + OFF, y: 176, ...LABEL };
    const left = { x: 400 - OFF - 140, y: 176, ...LABEL };
    const above = { x: 330, y: 200 - OFF - 48, ...LABEL };
    const under = { x: 330, y: 200 + OFF, ...LABEL };
    const blocks = [around({ x: 500, y: 200 }, TOUCH), around({ x: 300, y: 200 }, TOUCH), around({ x: 400, y: 150 }, TOUCH)];
    [right, left, above, under].forEach((expected, i) => expect(place([mark('a', at.x, at.y)], blocks.slice(0, i))).toEqual([{ id: 'a', at: expected, line: null, where: 'beside' }]));
  });

  it('stays within the edge', () => {
    expect(place([mark('a', 790, 200)])[0]).toMatchObject({ at: { x: 790 - OFF - 140, y: 176 }, where: 'beside' });
    // moved up beside a mark in the lowest wall
    expect(place([mark('a', 300, 398)])[0]).toMatchObject({ at: { x: 300 + OFF, y: 352 }, where: 'beside' });
  });

  it('touches no label of another', () => {
    const marks = [mark('a', 300, 100), mark('b', 200, 140), mark('c', 520, 100)];
    const places = place(marks);
    expectClear(places, marks, []);
    expect(places.map(({ where, line }) => [where, line])).toEqual([['beside', null], ['beside', null], ['beside', null]]);
    expect(places.map(({ at }, i) => (at.x > marks[i]!.at.x ? 'right' : 'left'))).toEqual(['right', 'left', 'right']);
  });

  it('is at the nearest free place, with a line to its mark, when nothing beside it is free', () => {
    const touches = [[470, 200], [330, 200], [400, 150], [400, 250]].map(([x, y]) => around({ x: x!, y: y! }, TOUCH));
    const marks = [mark('a', 400, 200)];
    const [found] = place(marks, touches);
    expectClear([found!], marks, touches);
    expect(found!.where).toBe('free');
    const [, to] = found!.line!;
    // it ends within the label
    expect(meet({ ...to, w: 0.001, h: 0.001 }, found!.at)).toBe(true);
    expect(Math.hypot(to.x - 400, to.y - 200)).toBeLessThan(160);
  });

  describe('on a full plan', () => {
    const WIDE: Rect = { x: 0.3, y: 0, w: 1200, h: 700 };
    const LONG: Size = { w: 200, h: 48 };
    /** Always the same ones, spread over the whole plan. */
    const spread = (many: number, seed: number): Rect[] => Array.from({ length: many }, (_, i) => around({ x: 30 + ((i * 397 + seed * 131) % 1140), y: 30 + ((i * 211 + seed * 71) % 640) }, TOUCH));
    /** Nothing beside these marks is free. */
    const hemmed = (marks: ReturnType<typeof mark>[]): Rect[] => marks.flatMap(({ at: { x, y } }) => [[70, 0], [-70, 0], [0, 52], [0, -52]].map(([across, down]) => around({ x: x + across!, y: y + down! }, TOUCH)));

    /** The nearest of all places, by trying each of them. */
    function nearest(size: Size, { x, y }: Spot2, taken: Rect[], area: Rect): Rect | null {
      const found: { at: Rect; edge: number; middle: number }[] = [];
      const off = (from: number, long: number, to: number): number => Math.max(from - to, 0, to - from - long);
      for (let down = area.y; down + size.h <= area.y + area.h; down += 12) {
        for (let across = area.x; across + size.w <= area.x + area.w; across += 12) {
          const at = { x: across, y: down, ...size };
          if (taken.some((other) => meet(at, { x: other.x - GAP, y: other.y - GAP, w: other.w + 2 * GAP, h: other.h + 2 * GAP }))) continue;
          found.push({ at, edge: Math.hypot(off(across, size.w, x), off(down, size.h, y)), middle: Math.hypot(across + size.w / 2 - x, down + size.h / 2 - y) });
        }
      }
      return found.sort((a, b) => a.edge - b.edge || a.middle - b.middle)[0]?.at ?? null;
    }

    it('it is the very nearest place, wherever the mark is and whatever is in the way', () => {
      let free = 0;
      for (let seed = 0; seed < 24; seed += 1) {
        const one = mark('a', 40 + ((seed * 263) % 1100), 25 + ((seed * 157) % 650), LONG);
        const touches = [...hemmed([one]), ...spread(20 + seed * 2, seed)];
        const [found] = place([one], touches, WIDE);
        const expected = nearest(LONG, one.at, [...touches, around(one.at, MARK)], WIDE);
        expect(found!.where).toBe(expected ? 'free' : 'below');
        if (expected) [found!.at.x - expected.x, found!.at.y - expected.y].forEach((apart) => expect(apart).toBeCloseTo(0, 6));
        free += expected ? 1 : 0;
      }
      expect(free).toBeGreaterThan(12);
    });

    it('is found without looking at every place there is, also when there is none', () => {
      const close = [mark('a', 600, 350, LONG), mark('b', 630, 360, LONG)];
      const far = [mark('a', 200, 150, LONG), mark('b', 600, 500, LONG), mark('c', 1000, 200, LONG)];
      const everywhere = Array.from({ length: 60 }, (_, i) => around({ x: 60 + (i % 10) * 120, y: 58 + Math.floor(i / 10) * 116 }, 100));
      for (const [marks, touches] of [[close, [...hemmed(close), ...spread(52, 1)]], [far, [...hemmed(far), ...spread(48, 2)]], [far, everywhere]] as const) {
        const distances = vi.spyOn(Math, 'hypot');
        counted.steps = 0;
        const places = place([...marks], [...touches], WIDE);
        const [steps, asked] = [counted.steps, distances.mock.calls.length];
        distances.mockRestore();
        expect(places.every(({ where }) => where !== 'beside')).toBe(true);
        // for each alarm, of the four and a half thousand places in this plan
        expect(asked / marks.length).toBeLessThan(100);
        expect(steps / marks.length).toBeLessThan(30_000);
      }
    });
  });

  it('stands under that of an alarm close by, each with a line to its own mark', () => {
    for (const [x, y] of [[404, 220], [425, 200], [380, 190], [400, 200]] as const) {
      const marks = [mark('a', 400, 200), mark('b', x, y, { w: 120, h: 48 })];
      const places = place(marks);
      expectClear(places, marks, []);
      const [first, second] = [...places].sort((one, other) => one.at.y - other.at.y) as [AlarmPlace, AlarmPlace];
      expect(second.at.y).toBe(first.at.y + first.at.h + GAP);
      // in the order of the marks, so that the lines do not cross
      expect(first.line![0].y).toBeLessThanOrEqual(second.line![0].y);
      for (const { id, line } of places) expect(line![0]).toEqual(marks.find((one) => one.id === id)!.at);
    }
  });

  it('is in a row under the drawing when there is no place in it, in the order of the marks', () => {
    const area: Rect = { x: 0, y: 0, w: 330, h: 200 };
    const touches = Array.from({ length: 24 }, (_, i) => around({ x: 28 + (i % 6) * 55, y: 25 + Math.floor(i / 6) * 50 }, TOUCH));
    const short: Size = { w: 116, h: 48 };
    const marks = [mark('b', 240, 170, short), mark('a', 215, 198, short)];
    const places = place(marks, touches, area);
    expect(places.map(({ where }) => where)).toEqual(['below', 'below']);
    expectClear(places, marks, touches, area);
    const [b, a] = places as [AlarmPlace, AlarmPlace];
    // under the mark on the edge too
    expect(a.at.y).toBe(198 + OFF);
    expect(b.at.y).toBe(a.at.y);
    expect(b.at.x).toBeGreaterThanOrEqual(a.at.x + a.at.w + GAP);
    // each still under its own mark, within the width of the drawing
    expect(b.at.x + b.at.w).toBeLessThanOrEqual(330);
    expect(b.line![1].x).toBe(240);
    expect(a.line![1].x).toBe(Math.min(215, a.at.x + a.at.w - 24));
  });

  it('is under a point on the lowest wall too, and not under one that is out of sight', () => {
    const area: Rect = { x: 0, y: 0, w: 330, h: 60 };
    const touches = [{ x: 0, y: 0, w: 330, h: 60 }, around({ x: 200, y: 58 }, TOUCH), around({ x: 100, y: 300 }, TOUCH)];
    const marks = [mark('a', 150, 20)];
    const places = place(marks, touches, area);
    expectClear(places, marks, touches, area);
    expect(places[0]!.at.y).toBe(58 + 24 + GAP);
  });

  it('takes another row when one is not wide enough', () => {
    const area: Rect = { x: 0, y: 0, w: 330, h: 60 };
    const marks = [40, 100, 160, 220, 280].map((x, i) => mark(`m${i}`, x, 30, { w: 150, h: 48 }));
    const places = place(marks, [{ x: 0, y: 0, w: 330, h: 60 }], area);
    expectClear(places, marks, [], area);
    expect(places.map(({ at }) => at.y)).toEqual([64, 64, 116, 116, 168]);
    for (const { at } of places) expect(at.x >= 0 && at.x + at.w <= 330).toBe(true);
  });

  it('is never over a point, with ten alarms', () => {
    const touches = Array.from({ length: 24 }, (_, i) => around({ x: 60 + (i % 8) * 95, y: 60 + Math.floor(i / 8) * 130 }, TOUCH));
    const marks = Array.from({ length: 10 }, (_, i) => mark(`m${i}`, 30 + ((i * 173) % 740), 20 + ((i * 97) % 360)));
    for (const area of [AREA, { x: 0, y: 0, w: 800, h: 390 }]) expectClear(place(marks, touches, area), marks, touches, area);
    // all of them in one place, and not a place to be found for so many in one pile
    const together = Array.from({ length: 10 }, (_, i) => mark(`m${i}`, 420, 190 + (i % 3)));
    expectClear(place(together, touches), together, touches);
    expectClear(place(together), together, []);
  });

  it('is the same whatever order the alarms come in', () => {
    const marks = [mark('a', 300, 100), mark('b', 310, 120), mark('c', 420, 160), mark('d', 420, 160), mark('e', 50, 50), mark('f', 60, 390), mark('g', 700, 200)];
    const byId = (places: AlarmPlace[]) => Object.fromEntries(places.map((one) => [one.id, one]));
    const first = byId(place(marks));
    for (const other of shuffles(marks)) expect(byId(place(other))).toEqual(first);
  });

  it('is nothing without alarms, and still there on a drawing of no size', () => {
    expect(place([])).toEqual([]);
    const [found] = place([mark('a', 0, 0)], [], { x: 0, y: 0, w: 0, h: 0 });
    expect(found).toMatchObject({ where: 'below', at: { x: 0, y: OFF, ...LABEL } });
  });
});

describe('an alarm that is out of view', () => {
  const at = (id: string, x: number, y: number) => ({ id, at: { x, y } });

  it('is at the edge where it lies', () => {
    expect(edgeLabels([at('a', -900, 100)], AREA)).toEqual([{ edge: 'left', ids: ['a'], at: { x: 0, y: 100 } }]);
    expect(edgeLabels([at('a', 1500, 100)], AREA)).toEqual([{ edge: 'right', ids: ['a'], at: { x: 800, y: 100 } }]);
    expect(edgeLabels([at('a', 300, -40)], AREA)).toEqual([{ edge: 'top', ids: ['a'], at: { x: 300, y: 0 } }]);
    expect(edgeLabels([at('a', 300, 1400)], AREA)).toEqual([{ edge: 'bottom', ids: ['a'], at: { x: 300, y: 400 } }]);
  });

  it('is at the side where it stands on the floor, zoomed in four times', () => {
    const fit = fitOf({ w: 1000, h: 500 }, AREA, false);
    const close = zoomTo({ zoom: 1, dx: 0, dy: 0 }, 4, { x: 400, y: 200 }, fit);
    const marks = ([['west', 100, 250], ['east', 900, 250], ['north', 500, 40], ['south', 500, 480], ['here', 500, 250]] as const).map(([id, x, y]) => ({ id, at: toScreen([x, y], fit, close) }));
    expect(edgeLabels(marks, AREA).map(({ edge, ids }) => [edge, ...ids])).toEqual([['left', 'west'], ['right', 'east'], ['top', 'north'], ['bottom', 'south']]);
  });

  it('is one with another at the same edge, in the middle of them', () => {
    expect(edgeLabels([at('b', 1500, 300), at('a', 900, 100), at('c', -20, 390)], AREA)).toEqual([
      { edge: 'left', ids: ['c'], at: { x: 0, y: 390 } }, { edge: 'right', ids: ['a', 'b'], at: { x: 800, y: 200 } },
    ]);
  });

  it('is at the edge it is furthest beyond, in a corner', () => {
    expect(edgeLabels([at('a', 1000, 500)], AREA)).toEqual([{ edge: 'right', ids: ['a'], at: { x: 800, y: 400 } }]);
    expect(edgeLabels([at('a', 850, 700)], AREA)).toEqual([{ edge: 'bottom', ids: ['a'], at: { x: 800, y: 400 } }]);
    expect(edgeLabels([at('a', -10, -300)], AREA)).toEqual([{ edge: 'top', ids: ['a'], at: { x: 0, y: 0 } }]);
  });

  it('is not at an edge while it can be seen', () => {
    expect(edgeLabels([at('a', 400, 200), at('b', 800.001, 400.002), at('c', 0, 0)], AREA)).toEqual([]);
  });
});

describe('the label of alarms beyond an edge', () => {
  const chip = (edge: Edge, x: number, y: number) => {
    const { w, h } = LABEL;
    const at = { left: { x: 8, y: y - h / 2 }, right: { x: AREA.w - 8 - w, y: y - h / 2 }, top: { x: x - w / 2, y: 0 }, bottom: { x: x - w / 2, y: AREA.h - h } }[edge];
    return { edge, at: { x, y }, label: { ...at, w, h } };
  };
  const slide = (edges: ReturnType<typeof chip>[], touches: Rect[] = []) => {
    const places = slideLabels({ edges, touches, area: AREA, gap: GAP });
    return edges.map(({ edge, label }): Rect => ({ ...label, ...(edge === 'left' || edge === 'right' ? { y: places.get(edge)! - label.h / 2 } : { x: places.get(edge)! - label.w / 2 }) }));
  };
  const covered = (label: Rect, touches: readonly Rect[]): number => touches.reduce((sum, touch) =>
    sum + Math.max(0, Math.min(label.x + label.w, touch.x + touch.w) - Math.max(label.x, touch.x)) * Math.max(0, Math.min(label.y + label.h, touch.y + touch.h) - Math.max(label.y, touch.y)), 0);

  it('stays where its alarms are when nothing is there', () => {
    expect(slide([chip('right', 800, 200)], [around({ x: 300, y: 200 }, TOUCH)])).toEqual([chip('right', 800, 200).label]);
  });

  it('slides along its own edge to the nearest place where it covers no point', () => {
    // just above the lamp, which is nearer than below it
    expect(slide([chip('right', 800, 190)], [around({ x: 700, y: 200 }, TOUCH)])[0]).toMatchObject({ x: 652, y: 176 - GAP - 48 });
    expect(slide([chip('left', 0, 210)], [around({ x: 100, y: 200 }, TOUCH)])[0]).toMatchObject({ x: 8, y: 224 + GAP });
    expect(slide([chip('top', 410, 0)], [around({ x: 400, y: 30 }, TOUCH)])[0]).toMatchObject({ x: 424 + GAP, y: 0 });
    expect(slide([chip('bottom', 390, 400)], [around({ x: 400, y: 390 }, TOUCH)])[0]).toMatchObject({ x: 376 - GAP - 140, y: 352 });
    // past the second one too, for there is no room between them
    expect(slide([chip('right', 800, 190)], [around({ x: 700, y: 200 }, TOUCH), around({ x: 700, y: 120 }, TOUCH)])[0]).toMatchObject({ y: 224 + GAP });
  });

  it('stays within the area, and leaves the corners to one above or below', () => {
    expect(slide([chip('right', 800, 400)])[0]).toMatchObject({ y: 352 });
    expect(slide([chip('top', 0, 0)])[0]).toMatchObject({ x: GAP });
    const both = slide([chip('right', 800, 400), chip('bottom', 800, 400)]);
    expect(both.map(({ x, y }) => [x, y])).toEqual([[652, 352 - GAP - 48], [800 - GAP - 140, 352]]);
  });

  it('without a free place is where it covers least, and never over another label', () => {
    const column = [30, 90, 150, 210, 270, 330, 380].map((y) => around({ x: 700, y }, TOUCH));
    const [label] = slide([chip('right', 800, 200)], column);
    expect(inside(label!, AREA)).toBe(true);
    const least = Math.min(...Array.from({ length: 353 }, (_, y) => covered({ ...label!, y }, column)));
    expect(covered(label!, column)).toBeCloseTo(least, 5);
    expect(least).toBeGreaterThan(0);
    // small and full: four labels, each still there and beside the others
    const full = Array.from({ length: 160 }, (_, i) => around({ x: (i % 16) * 50 + 25, y: Math.floor(i / 16) * 40 + 20 }, TOUCH));
    const four = slide([chip('left', 0, 390), chip('right', 800, 10), chip('top', 20, 0), chip('bottom', 790, 400)], full);
    expect(four.every((one) => inside(one, AREA))).toBe(true);
    expect(four.some((one, i) => four.some((other, j) => i < j && meet(one, other)))).toBe(false);
  });

  it('is still there on a plan that is lower than a label', () => {
    const places = slideLabels({ edges: [chip('right', 800, 20)], touches: [], area: { ...AREA, h: 40 }, gap: GAP });
    expect(places.get('right')).toBe(20);
  });

  it('takes few steps, for it is looked for with every place of a plan', () => {
    const points = Array.from({ length: 100 }, (_, i) => around({ x: (i * 37) % 800, y: (i * 53) % 400 }, TOUCH));
    counted.steps = 0;
    slide([chip('left', 0, 200), chip('right', 800, 200), chip('top', 400, 0), chip('bottom', 400, 400)], points);
    expect(counted.steps).toBeLessThan(5000);
  });
});

describe('the words of a point by a wall', () => {
  const room: Rect = { x: 100, y: 0, w: 300, h: 400 };
  const word = (x: number, partial: Partial<PlacedPoint>) => [...placeNames({ points: [point('a', x, 200, partial)], rooms: [], lines: [], alarms: [], area: AREA, gap: GAP }).values()].map((rect) => rect.x);

  it('stay in its room, the real state and the name', () => {
    expect(word(380, { real: NAME, label: NAME, room })).toEqual([320, 320]);
    expect(word(110, { label: NAME, room })).toEqual([100]);
  });

  it('are in the middle when they are wider than the room', () => {
    expect(word(380, { label: { w: 320, h: 20 }, room })).toEqual([220]);
  });
});
