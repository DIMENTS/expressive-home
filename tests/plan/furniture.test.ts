import { describe, expect, it } from 'vitest';
import { createTranslate } from '../../src/i18n';
import { boxOf, LEAST_ITEM, pullCorner, quarterTurn, startSize } from '../../src/plan/furniture';
import { startFrom } from '../../src/plan/starters';
import { ITEM_KINDS, type PlanItem, type PlanItemKind, type PlanPoint } from '../../src/plan/types';
import { aFloor } from '../helpers/plans';

/** Nothing in it can be changed. */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }
  return value;
}
const item = (kind: PlanItemKind, x: number, y: number, w: number, h: number, turn: PlanItem['turn'] = 0): PlanItem => frozen({ id: `i-${kind}-${x}-${y}`, kind, x, y, w, h, turn });
const sizeOn = (kind: PlanItemKind, w: number, h: number, items: PlanItem[] = []) => startSize(kind, frozen(aFloor('f', { w, h, items })));

describe('how large a new piece of furniture is', () => {
  it('is known of every kind, in tens', () => {
    const sizes = ITEM_KINDS.map((kind) => [kind, sizeOn(kind, 1000, 760)] as const);
    expect(Object.fromEntries(sizes)).toMatchObject({ bed: { w: 160, h: 200 }, sofa: { w: 200, h: 90 }, chair: { w: 40, h: 40 }, stairs: { w: 100, h: 240 } });
    for (const [kind, { w, h }] of sizes) expect([kind, w % 10, h % 10, w >= LEAST_ITEM, h >= LEAST_ITEM]).toEqual([kind, 0, 0, true, true]);
  });

  it('is half as large again on a narrow floor, which is that of something smaller than a house', () => {
    expect(sizeOn('bed', 1000, 400)).toEqual({ w: 240, h: 300 });
    expect(sizeOn('bed', 400, 1000)).toEqual({ w: 240, h: 300 });
    // to the nearest ten
    expect(sizeOn('sofa', 1000, 449)).toEqual({ w: 300, h: 140 });
    expect(sizeOn('sofa', 1000, 450)).toEqual({ w: 200, h: 90 });
  });

  it('goes by the furniture that is there already, on a narrow floor too', () => {
    const half = item('sofa', 100, 100, 100, 45);
    expect(sizeOn('bed', 1000, 760, [half])).toEqual({ w: 80, h: 100 });
    expect(sizeOn('bed', 1000, 400, [half])).toEqual({ w: 80, h: 100 });
    expect(sizeOn('bed', 1000, 760, [item('sofa', 100, 100, 45, 100, 90)])).toEqual({ w: 80, h: 100 });
    // one that is unlike the others does not tell how large the rest is
    expect(sizeOn('bed', 1000, 760, [half, item('table', 300, 100, 80, 45), item('counter', 0, 0, 900, 60)])).toEqual({ w: 80, h: 100 });
    // and of two it is in between
    expect(sizeOn('bed', 1000, 760, [half, item('chair', 300, 100, 40, 40)])).toEqual({ w: 120, h: 150 });
  });

  it('is no less than can be taken hold of, and no more than the floor has room for', () => {
    expect(sizeOn('chair', 1000, 760, [item('bed', 0, 0, 16, 20)])).toEqual({ w: LEAST_ITEM, h: LEAST_ITEM });
    expect(sizeOn('stairs', 1000, 100)).toEqual({ w: 40, h: 100 });
    expect(sizeOn('stairs', 1000, 104)).toEqual({ w: 40, h: 100 });
    expect(sizeOn('sofa', 107, 1000, [item('bed', 0, 0, 107, 900)])).toEqual({ w: 107, h: 50 });
  });

  it('is about as large as what stands in a house to begin with', () => {
    for (const id of ['flat', 'house'] as const) {
      let count = 0;
      for (const floor of startFrom(id, createTranslate('en'), () => `n-${(count += 1)}`)) {
        // those that come in one size; a bed for one person is not what a new one is
        const known = floor.items.filter(({ kind, w, h }) => ['bed', 'chair', 'fridge', 'toilet', 'shower'].includes(kind) && !(kind === 'bed' && Math.min(w, h) <= 100));
        for (const { kind, w, h } of known) {
          const size = startSize(kind, floor);
          expect([id, kind, Math.abs(Math.sqrt((size.w * size.h) / (w * h)) - 1) < 0.15]).toEqual([id, kind, true]);
        }
      }
    }
  });
});

describe('a quarter turn', () => {
  it('goes to the right around the middle, and takes the floor the other way', () => {
    const turned = quarterTurn(item('bed', 100, 100, 100, 200));
    expect(turned).toEqual({ ...item('bed', 100, 100, 100, 200), x: 50, y: 150, w: 200, h: 100, turn: 90 });
    expect(boxOf(turned)).toEqual({ x: 50, y: 150, w: 200, h: 100 });
  });

  it('is back where it was after four, in whole units, also when the middle is halfway a unit', () => {
    for (const start of [item('bed', 100, 100, 100, 200), item('hob', 31, 57, 61, 44), item('sofa', 0, 0, 201, 90, 90), item('table', 7, 9, 44, 61, 270)]) {
      const [middle, at] = [[start.x + start.w / 2, start.y + start.h / 2] as const, [start]];
      for (let i = 0; i < 4; i += 1) at.push(frozen(quarterTurn(at.at(-1)!)));
      expect(at[4]).toEqual(start);
      expect(at.map(({ turn }) => (turn - start.turn + 360) % 360)).toEqual([0, 90, 180, 270, 0]);
      expect(at[2]).toEqual({ ...start, turn: at[2]!.turn });
      for (const { x, y, w, h } of at) {
        expect([x, y, w, h].every(Number.isInteger)).toBe(true);
        expect(Math.max(Math.abs(x + w / 2 - middle[0]), Math.abs(y + h / 2 - middle[1]))).toBeLessThanOrEqual(0.5);
      }
    }
  });
});

describe('a corner that is pulled', () => {
  const bed = item('bed', 100, 100, 160, 200);
  const pulls: [corner: 0 | 1 | 2 | 3, to: PlanPoint, box: number[]][] = [
    [0, [80, 60], [80, 60, 180, 240]], [1, [300, 60], [100, 60, 200, 240]], [2, [300, 340], [100, 100, 200, 240]], [3, [120, 280], [120, 100, 140, 180]],
  ];

  it('leaves the one across from it where it is, also when the bed is turned', () => {
    for (const turn of [0, 90, 180, 270] as const) {
      for (const [corner, to, [x, y, w, h]] of pulls) expect(pullCorner(frozen({ ...bed, turn }), corner, frozen(to))).toEqual({ ...bed, turn, x, y, w, h });
    }
  });

  it('is never pulled past that one, and leaves something to take hold of', () => {
    expect(LEAST_ITEM).toBe(20);
    expect(boxOf(pullCorner(bed, 0, [900, 900]))).toEqual({ x: 240, y: 280, w: 20, h: 20 });
    expect(boxOf(pullCorner(bed, 1, [0, 290]))).toEqual({ x: 100, y: 280, w: 20, h: 20 });
    expect(boxOf(pullCorner(bed, 2, [0, 0]))).toEqual({ x: 100, y: 100, w: 20, h: 20 });
    expect(boxOf(pullCorner(bed, 3, [250, 110]))).toEqual({ x: 240, y: 100, w: 20, h: 20 });
  });

  it('comes in whole units', () => {
    expect(boxOf(pullCorner(bed, 2, [300.4, 339.6]))).toEqual({ x: 100, y: 100, w: 200, h: 240 });
    expect(boxOf(pullCorner(bed, 0, [80.4, 59.6]))).toEqual({ x: 80, y: 60, w: 180, h: 240 });
  });
});
