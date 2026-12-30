import { describe, expect, it } from 'vitest';
import { fitOf, toScreen, type Rect, type Size } from '../../src/plan/geometry';
import { insideOf, linesOn, wholeOf } from '../../src/plan/inside';
import { placeNames, type PlacedPoint } from '../../src/plan/place';
import { createTranslate } from '../../src/i18n';
import { startFrom } from '../../src/plan/starters';
import { aFloor } from '../helpers/plans';

const WHOLE = { zoom: 1, dx: 0, dy: 0 };
const GAP = 4;
const TOUCH = 48;
const floor = startFrom('van', createTranslate('nl'), (() => { let n = 0; return () => `id-${(n += 1)}`; })())[0]!;

/** Where the names of the rooms of a van are, that is seen so wide. A value is as wide as its pill. */
function named(wide: number, points: readonly [x: number, y: number, w?: number][]): Map<string, Rect> {
  const fit = fitOf(floor, { w: wide, h: 1000 }, false);
  const onScreen = ({ x, y, w, h }: Rect): Rect => ({ x: x * fit.unit, y: y * fit.unit, w: w * fit.unit, h: h * fit.unit });
  const sizeOf = (name: string): Size => ({ w: 12 + 9 * name.length, h: 20 });
  return placeNames({
    points: points.map(([x, y, w = TOUCH], i): PlacedPoint => {
      const at = toScreen([x, y], fit, WHOLE);
      return { id: `p-${i}`, at, touch: { x: at.x - w / 2, y: at.y - TOUCH / 2, w, h: TOUCH }, alarm: false, real: null, label: null };
    }),
    rooms: floor.rooms.map(({ id, name, shape }) => { const whole = wholeOf(shape, fit, WHOLE, GAP); return { id, inside: onScreen(insideOf(shape)), name: sizeOf(name), ...(whole ? { whole } : {}) }; }),
    lines: linesOn(floor).map(onScreen), alarms: [], area: { x: 0, y: 0, ...fit.box }, gap: GAP,
  });
}

describe('the names of the rooms of a van', () => {
  it.each([[900], [1100]])('are all there without anything in it, %d wide, and that of the first room begins in its corner', (wide) => {
    const names = named(wide, []);
    expect(floor.rooms.filter(({ id }) => !names.has(id)).map(({ name }) => name)).toEqual([]);
    const garage = floor.rooms[0]!;
    expect(names.get(garage.id)!.x).toBeCloseTo((insideOf(garage.shape).x * wide) / floor.w + GAP);
  });

  it.each([[900], [1100]])('are all there with lamps and values in every room, %d wide', (wide) => {
    const names = named(wide, [[70, 120], [226, 76], [226, 228], [405, 104], [466, 222], [700, 140], [70, 210], [450, 160, 78], [548, 110, 78], [750, 200, 96], [888, 153, 88]]);
    expect(floor.rooms.filter(({ id }) => !names.has(id)).map(({ name }) => name)).toEqual([]);
  });
});

describe('what a name keeps clear of', () => {
  it('is a line itself, not the whole rectangle around one that is not straight', () => {
    const lines = linesOn(aFloor('f', { rooms: [], items: [], shapes: [{ id: 's', line: 'wall', shape: { points: [[0, 0], [600, 0], [600, 300]] } }] }));
    expect(lines).toContainEqual({ x: 0, y: 0, w: 600, h: 0 });
    // what lies beside the slanted side is in none of them
    expect(lines.some(({ x, y, w, h }) => x < 100 && x + w > 50 && y < 280 && y + h > 200)).toBe(false);
    expect(lines.some(({ x, y, w, h }) => x < 310 && x + w > 290 && y < 160 && y + h > 140)).toBe(true);
  });
});
