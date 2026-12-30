import { describe, expect, it } from 'vitest';
import { nextPoint, readingOrder, type KeyPoint } from '../../src/plan/keys';
import { fitOf, toScreen, type Size } from '../../src/plan/geometry';

const LINE = 24;
const at = (id: string, x: number, y: number): KeyPoint => ({ id, x, y });
const next = (points: readonly KeyPoint[], from: string, key: Parameters<typeof nextPoint>[2]) => nextPoint(points, from, key, LINE);

describe('the order of reading', () => {
  it('is top to bottom, and left to right in what stands about as high', () => {
    expect(readingOrder([at('d', 40, 200), at('c', 300, 90), at('b', 200, 100), at('a', 10, 110)], LINE)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('measures how high from the first of a line, so that a slope is not one line', () => {
    const slope = [at('a', 300, 0), at('b', 200, 20), at('c', 100, 40), at('d', 0, 60)];
    expect(readingOrder(slope, LINE)).toEqual(['b', 'a', 'd', 'c']);
  });

  it('is always the same, also for two points in one place', () => {
    const points = [at('b', 10, 10), at('a', 10, 10), at('c', 5, 34)];
    expect(readingOrder(points, LINE)).toEqual(['a', 'b', 'c']);
    expect(readingOrder([...points].reverse(), LINE)).toEqual(['a', 'b', 'c']);
    expect(readingOrder([], LINE)).toEqual([]);
  });
});

describe('the arrows', () => {
  it('go to the nearest point that way, where aside counts for more than straight on', () => {
    const points = [at('from', 100, 100), at('straight', 260, 100), at('aside', 200, 190), at('left', 40, 110), at('above', 90, 20), at('below', 110, 300)];
    expect(next(points, 'from', 'ArrowRight')).toBe('straight');
    expect(next(points, 'from', 'ArrowLeft')).toBe('left');
    expect(next(points, 'from', 'ArrowUp')).toBe('above');
    expect(next(points, 'from', 'ArrowDown')).toBe('below');
  });

  it('take a point for the way in which it lies the most', () => {
    // it is a little to the right, and far below
    const points = [at('from', 100, 100), at('low', 130, 160), at('right', 400, 120)];
    expect(next(points, 'from', 'ArrowRight')).toBe('right');
    expect(next(points, 'from', 'ArrowDown')).toBe('low');
  });

  it('do nothing without a point that way', () => {
    const points = [at('a', 100, 100), at('b', 200, 100)];
    expect(next(points, 'b', 'ArrowRight')).toBeNull();
    expect(next(points, 'a', 'ArrowUp')).toBeNull();
    expect(next(points, 'gone', 'ArrowRight')).toBeNull();
    expect(next([], 'a', 'ArrowRight')).toBeNull();
  });

  it('go by what is seen, also after a quarter turn', () => {
    const van: Size = { w: 1000, h: 400 };
    const place = (turned: boolean) => {
      const fit = fitOf(van, turned ? { w: 300, h: 640 } : { w: 800, h: 600 }, turned);
      return ([['garage', 60, 200], ['bed', 300, 200], ['stove', 300, 380]] as const).map(([id, x, y]) => ({ id, ...toScreen([x, y], fit, { zoom: 1, dx: 0, dy: 0 }) }));
    };
    expect(next(place(false), 'garage', 'ArrowRight')).toBe('bed');
    expect(next(place(false), 'bed', 'ArrowDown')).toBe('stove');
    expect(next(place(true), 'garage', 'ArrowDown')).toBe('bed');
    expect(next(place(true), 'bed', 'ArrowLeft')).toBe('stove');
    expect(next(place(true), 'garage', 'ArrowRight')).toBeNull();
  });

  it('reach both of two points in one place, and get past them', () => {
    const points = [at('left', 0, 100), at('b', 100, 100), at('a', 100, 100), at('right', 200, 100)];
    const way = (from: string, key: 'ArrowRight' | 'ArrowLeft'): string[] => {
      const steps = [from];
      for (let to = next(points, from, key); to !== null; to = next(points, to, key)) steps.push(to);
      return steps;
    };
    expect(way('left', 'ArrowRight')).toEqual(['left', 'a', 'b', 'right']);
    expect(way('right', 'ArrowLeft')).toEqual(['right', 'b', 'a', 'left']);
  });
});

describe('Home and End', () => {
  it('go to the first and the last in the order of reading', () => {
    const points = [at('c', 10, 300), at('b', 200, 10), at('a', 10, 20)];
    for (const from of ['a', 'b', 'c', 'gone']) {
      expect(next(points, from, 'Home')).toBe('a');
      expect(next(points, from, 'End')).toBe('c');
    }
    expect(next([], 'a', 'Home')).toBeNull();
    expect(next([], 'a', 'End')).toBeNull();
  });
});

describe('every point', () => {
  /** Whatever can be reached from the first point with the keys. */
  function reached(points: readonly KeyPoint[]): Set<string> {
    const seen = new Set<string>();
    for (const queue = [next(points, '', 'Home')!, next(points, '', 'End')!]; queue.length > 0;) {
      const from = queue.pop()!;
      if (seen.has(from)) continue;
      seen.add(from);
      for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'] as const) {
        const to = next(points, from, key);
        if (to !== null) queue.push(to);
      }
    }
    return seen;
  }

  it('can be reached with the keys, however they stand', () => {
    let seed = 11;
    const random = (most: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.round((seed / 2147483648) * most);
    };
    for (let house = 0; house < 120; house += 1) {
      const points = Array.from({ length: 4 + random(36) }, (_, i) => at(`p${i}`, random(1000), random(500)));
      expect(reached(points).size).toBe(points.length);
    }
  });
});
