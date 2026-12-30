import { expect, test, vi } from 'vitest';
import { blobPolygon, SHAPE_NAMES, SHAPE_TOKENS, shapeRoom, shapeText, tileShapeText, wideRoom, type ShapeName } from '../../src/theme/shapes';

type Point = readonly [x: number, y: number];

/** The points of a polygon, in percent. */
const pointsOf = (text: string): Point[] => text.slice('polygon('.length, -1).split(',').map((point) => {
  const [x, y] = point.trim().split(' ').map(parseFloat);
  return [x!, y!];
});
const cross = (o: Point, a: Point, b: Point): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
/** Twice the area; above zero when the points go clockwise on the screen. */
const turned = (points: readonly Point[]): number => points.reduce((sum, a, i) => { const b = points[(i + 1) % points.length]!; return sum + a[0] * b[1] - b[0] * a[1]; }, 0);
/** Whether two sides that are not neighbours cross each other. */
function crosses(points: readonly Point[]): boolean {
  const n = points.length;
  for (let i = 0; i < n; i += 1) {
    const [a, b] = [points[i]!, points[(i + 1) % n]!];
    for (let j = i + 2; j < n; j += 1) {
      if (i === 0 && j === n - 1) continue;
      const [c, d] = [points[j]!, points[(j + 1) % n]!];
      if (cross(a, b, c) * cross(a, b, d) < -1e-6 && cross(c, d, a) * cross(c, d, b) < -1e-6) return true;
    }
  }
  return false;
}
/** Whether a point lies in a polygon or, within a hair, on its edge. */
function holds(points: readonly Point[], [x, y]: Point): boolean {
  let inside = false;
  for (let i = 0; i < points.length; i += 1) {
    const [a, b] = [points[i]!, points[(i + 1) % points.length]!];
    const along = Math.min(1, Math.max(0, ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1)));
    if (Math.hypot(a[0] + along * (b[0] - a[0]) - x, a[1] + along * (b[1] - a[1]) - y) < 1e-6) return true;
    if (a[1] > y !== b[1] > y && x < a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0])) inside = !inside;
  }
  return inside;
}
/** Whether a whole rectangle lies in a polygon: its four sides, looked at every quarter of a percent. */
function holdsAll(points: readonly Point[], left: number, top: number, right: number, bottom: number): boolean {
  if (left < 0 || top < 0 || right > 100 || bottom > 100) return false;
  for (let x = left; x <= right; x += 0.25) if (!holds(points, [x, top]) || !holds(points, [x, bottom])) return false;
  for (let y = top; y <= bottom; y += 0.25) if (!holds(points, [left, y]) || !holds(points, [right, y])) return false;
  return true;
}
/** What a tile is cut to, as points: fully rounded ends are a circle on a square tile. */
const tilePoints = (name: ShapeName): Point[] => pointsOf(shapeText(name === 'pill' ? 'circle' : name));

test('all shapes have the same number of points, so the browser can morph between them', () => {
  const count = (p: string) => p.split(',').length;
  expect(blobPolygon(0, 0)).toMatch(/^polygon\(/);
  expect(new Set([blobPolygon(0, 0), blobPolygon(12, 0.05), blobPolygon(4, 0.13), blobPolygon(8, 0.08)].map(count))).toEqual(new Set([96]));
});
test('the circle has every point at the same distance from the centre', () => {
  const points = blobPolygon(0, 0).slice('polygon('.length, -1).split(',');
  for (const point of points) {
    const [x, y] = point.trim().split(' ').map((v) => parseFloat(v) - 50);
    expect(Math.hypot(x!, y!)).toBeCloseTo(50, 1);
  }
});
test('the cookie reaches the edge at a bulge and dips by its amplitude between two bulges', () => {
  const points = blobPolygon(12, 0.05).slice('polygon('.length, -1).split(',');
  const distance = (point: string) => { const [x, y] = point.trim().split(' ').map((v) => parseFloat(v) - 50); return Math.hypot(x!, y!); };
  expect(distance(points[0]!)).toBeCloseTo(50, 1);
  // 96 points, 12 bulges: point 4 lies halfway between the first two bulges
  expect(distance(points[4]!)).toBeCloseTo(45, 1);
});

test('there are thirty-five shapes, each with a name and a look of its own', () => {
  expect(SHAPE_NAMES).toEqual([
    'circle', 'square', 'slanted', 'arch', 'semicircle', 'oval', 'pill', 'triangle', 'arrow', 'fan', 'diamond', 'clamshell', 'pentagon', 'gem',
    'sunny', 'very-sunny', 'cookie-4', 'cookie-6', 'cookie-7', 'cookie-9', 'cookie-12', 'clover-4', 'clover-8', 'burst', 'soft-burst', 'boom', 'soft-boom',
    'flower', 'puffy', 'puffy-diamond', 'ghostish', 'pixel-circle', 'pixel-triangle', 'bun', 'heart',
  ]);
  expect(SHAPE_NAMES).toHaveLength(35);
  expect(new Set(SHAPE_NAMES.map(shapeText)).size).toBe(35);
});
test('the circle, the cookie, the clover and the flower are the four the dashboard already had, to the letter', () => {
  expect(shapeText('circle')).toBe(blobPolygon(0, 0));
  expect(shapeText('cookie-12')).toBe(blobPolygon(12, 0.05));
  expect(shapeText('clover-4')).toBe(blobPolygon(4, 0.13));
  expect(shapeText('flower')).toBe(blobPolygon(8, 0.08));
  expect({ ...SHAPE_TOKENS }).toEqual({
    '--shape-circle': blobPolygon(0, 0), '--shape-cookie': blobPolygon(12, 0.05), '--shape-clover': blobPolygon(4, 0.13), '--shape-flower': blobPolygon(8, 0.08),
  });
  expect(Object.keys(SHAPE_TOKENS)).toEqual(['--shape-circle', '--shape-cookie', '--shape-clover', '--shape-flower']);
  expect(Object.isFrozen(SHAPE_TOKENS)).toBe(true);
});
test.each(SHAPE_NAMES)('%s has 96 points that begin at the middle of the right and go round clockwise', (name) => {
  const text = shapeText(name);
  expect(text).toMatch(/^polygon\((\d+\.\d\d% \d+\.\d\d%,?){96}\)$/);
  const points = pointsOf(text);
  expect(points).toHaveLength(96);
  for (const [x, y] of points) for (const at of [x, y]) { expect(at).toBeGreaterThanOrEqual(0); expect(at).toBeLessThanOrEqual(100); }
  expect(turned(points)).toBeGreaterThan(0);
  expect(crosses(points)).toBe(false);
  // Right, below, left and above the middle, a quarter of the points apart: two shapes lie the same way round.
  const [right, below, left, above] = [points[0]!, points[24]!, points[48]!, points[72]!];
  for (const [across, along, side] of [[right[1], right[0], 1], [below[0], below[1], 1], [left[1], left[0], -1], [above[0], above[1], -1]] as const) {
    expect(Math.abs(across - 50)).toBeLessThan(1);
    expect((along - 50) * side).toBeGreaterThan(20);
  }
});
test.each(SHAPE_NAMES)('%s reaches all four edges, so all shapes look equally large', (name) => {
  const points = pointsOf(shapeText(name));
  for (const axis of [0, 1] as const) {
    expect(Math.min(...points.map((point) => point[axis]))).toBeCloseTo(0, 1);
    expect(Math.max(...points.map((point) => point[axis]))).toBeCloseTo(100, 1);
  }
});
test.each(['pixel-circle', 'pixel-triangle'] as const)('%s keeps its steps square: every corner has a point of its own', (name) => {
  const points = pointsOf(shapeText(name));
  points.forEach(([x, y], i) => {
    const next = points[(i + 1) % points.length]!;
    expect(Math.min(Math.abs(next[0] - x), Math.abs(next[1] - y))).toBeLessThan(0.02);
  });
});
test('halfway from any shape to any other the outline never crosses itself', () => {
  const all = SHAPE_NAMES.map((name) => ({ name, points: pointsOf(shapeText(name)) }));
  const wrong: string[] = [];
  all.forEach((from, i) => {
    for (const to of all.slice(i + 1)) {
      const halfway = from.points.map((a, k): Point => [(a[0] + to.points[k]![0]) / 2, (a[1] + to.points[k]![1]) / 2]);
      if (turned(halfway) <= 0 || crosses(halfway)) wrong.push(`${from.name} to ${to.name}`);
    }
  });
  expect(wrong).toEqual([]);
});
test('a tile takes a shape as it is, but as a pill it gets fully rounded ends whatever its proportions', () => {
  for (const name of SHAPE_NAMES) expect(tileShapeText(name)).toBe(name === 'pill' ? 'inset(0 round 999px)' : shapeText(name));
});
test.each(SHAPE_NAMES)('the room in a tile cut to %s lies wholly within the shape and could not be a percent larger on any side', (name) => {
  const points = tilePoints(name);
  const room = shapeRoom(name);
  for (const side of room) expect(Number.isInteger(side)).toBe(true);
  const [left, top, right, bottom] = [room[0], room[1], 100 - room[2], 100 - room[3]];
  expect(right - left).toBeGreaterThanOrEqual(20);
  expect(bottom - top).toBeGreaterThanOrEqual(20);
  expect(holdsAll(points, left, top, right, bottom)).toBe(true);
  for (const [l, t, r, b] of [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]] as const) expect(holdsAll(points, left - l, top - t, right + r, bottom + b)).toBe(false);
});
test('the room in a circle is about fifteen percent from every side, and a pill leaves just as much', () => {
  expect(shapeRoom('circle')).toEqual([15, 15, 15, 15]);
  expect(shapeRoom('pill')).toEqual(shapeRoom('circle'));
});
test.each(SHAPE_NAMES)('where what stands in it has to be so high, the room in %s is as wide as it can be at that height', (name) => {
  const points = tilePoints(name);
  const room = wideRoom(name, 56);
  const [left, top, right, bottom] = [room[0], room[1], 100 - room[2], 100 - room[3]];
  expect(bottom - top).toBeGreaterThanOrEqual(56);
  expect(holdsAll(points, left, top, right, bottom)).toBe(true);
  for (const [l, r] of [[1, 0], [0, 1]] as const) expect(holdsAll(points, left - l, top, right + r, bottom)).toBe(false);
  const most = shapeRoom(name);
  if (100 - most[1] - most[3] >= 56) expect(right - left).toBeGreaterThanOrEqual(100 - most[0] - most[2]);
});
test('that room is higher where that takes nothing of its width, and the largest there is where nothing is so high', () => {
  expect(wideRoom('clover-4', 56)).toEqual([26, 22, 26, 22]);
  expect(wideRoom('clover-4', 30)[0]).toBeLessThan(shapeRoom('clover-4')[0]);
  expect(wideRoom('flower', 40)).toEqual(wideRoom('flower', 56));
  expect(wideRoom('triangle', 100)).toEqual(shapeRoom('triangle'));
  expect(wideRoom('clover-4', 56)).toBe(wideRoom('clover-4', 56));
});
test('no shape is worked out by loading the file, and each only once', async () => {
  vi.resetModules();
  const cos = vi.spyOn(Math, 'cos');
  try {
    const fresh = await import('../../src/theme/shapes');
    expect(cos).not.toHaveBeenCalled();
    const heart = fresh.shapeText('heart');
    const room = fresh.shapeRoom('heart');
    expect(cos).toHaveBeenCalled();
    cos.mockClear();
    expect(fresh.shapeText('heart')).toBe(heart);
    expect(fresh.shapeRoom('heart')).toBe(room);
    expect(cos).not.toHaveBeenCalled();
    void fresh.SHAPE_TOKENS['--shape-circle'];
    expect(cos).toHaveBeenCalled();
    cos.mockClear();
    void fresh.SHAPE_TOKENS['--shape-circle'];
    expect(cos).not.toHaveBeenCalled();
  } finally {
    cos.mockRestore();
  }
});
