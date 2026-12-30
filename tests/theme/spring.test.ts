import { afterEach, describe, expect, test, vi } from 'vitest';
import { rustigExpressive } from '../../src/theme/rustig-expressive';
import { knowsLinear, springCurve } from '../../src/theme/spring';

const STOPS = Array.from({ length: 21 }, (_, i) => i * 5);
const EVERY = STOPS.flatMap((bounce) => STOPS.map((damping) => [bounce, damping] as const));

/** The points of a `linear()` curve: how far along, 0 to 1, and where the movement is then. */
function pointsOf(curve: string): { at: number; value: number }[] {
  const parts = /^linear\((.+)\)$/.exec(curve)![1]!.split(',').map((part) => part.trim().split(' '));
  return parts.map(([value, at], i) => ({ value: Number(value), at: at === undefined ? (i === 0 ? 0 : 1) : parseFloat(at) / 100 }));
}
const highest = (bounce: number, damping: number): number => Math.max(...pointsOf(springCurve(bounce, damping).curve).map((point) => point.value));
const each = (check: (bounce: number, damping: number) => boolean): string[] => EVERY.filter(([bounce, damping]) => !check(bounce, damping)).map(([bounce, damping]) => `bounce ${bounce}, damping ${damping}`);

describe('a spring of your own, at every place of its two sliders', () => {
  test('it starts at nothing and ends exactly where it has to be', () => {
    expect(each((bounce, damping) => {
      const points = pointsOf(springCurve(bounce, damping).curve);
      return points[0]!.value === 0 && points.at(-1)!.value === 1;
    })).toEqual([]);
  });
  test('it never goes more than a good third past its end', () => {
    expect(each((bounce, damping) => highest(bounce, damping) <= 1.35)).toEqual([]);
    expect(highest(100, 0)).toBeGreaterThan(1.3);
  });
  test('it takes between a fifth of a second and a second and a fifth, in whole milliseconds', () => {
    expect(each((bounce, damping) => { const { ms } = springCurve(bounce, damping); return Number.isInteger(ms) && ms >= 200 && ms <= 1200; })).toEqual([]);
  });
  test('without bounce, or fully damped, it does not go past its end at all', () => {
    expect(each((bounce, damping) => (bounce > 0 && damping < 100) || highest(bounce, damping) === 1)).toEqual([]);
  });
  test('more damping never goes further past the end, and more bounce never less', () => {
    expect(each((bounce, damping) => damping === 0 || highest(bounce, damping) <= highest(bounce, damping - 5))).toEqual([]);
    expect(each((bounce, damping) => bounce === 0 || highest(bounce, damping) >= highest(bounce - 5, damping))).toEqual([]);
  });
  test('its curve is short: at most forty numbers and two hundred signs, every value between minus a half and one and a half', () => {
    expect(each((bounce, damping) => {
      const { curve } = springCurve(bounce, damping);
      const points = pointsOf(curve);
      return /^linear\(\d*\.?\d+(,-?\d*\.?\d+ \d+%)+,1\)$/.test(curve) && curve.length <= 200 && curve.match(/\d*\.?\d+/g)!.length <= 40
        && points.every(({ value }) => value >= -0.5 && value <= 1.5) && points.every(({ at }, i) => i === 0 || at > points[i - 1]!.at);
    })).toEqual([]);
  });
  test('it swings: past its end, back through it, and then to rest', () => {
    const points = pointsOf(springCurve(100, 0).curve);
    const top = points.findIndex(({ value }) => value === Math.max(...points.map((point) => point.value)));
    const back = points.slice(top).findIndex(({ value }) => value < 0.95);
    expect(top).toBeGreaterThan(0);
    expect(back).toBeGreaterThan(0);
    expect(points.at(-2)!.value).toBeGreaterThan(0.98);
    expect(points.at(-2)!.value).toBeLessThan(1.02);
  });
  test('both sliders always do something', () => {
    const { curve, ms } = springCurve(50, 50);
    for (const other of [springCurve(55, 50), springCurve(50, 55)]) expect([other.curve, other.ms]).not.toEqual([curve, ms]);
    expect(springCurve(0, 60).ms).not.toBe(springCurve(0, 20).ms);
    expect(springCurve(60, 100).ms).not.toBe(springCurve(20, 100).ms);
  });
  test('a browser that does not know it gets one of the two curves that are there already', () => {
    const [springy, calm] = [rustigExpressive.system['easing-spatial']!, 'cubic-bezier(.34,.8,.34,1)'];
    expect(springy).toBe('cubic-bezier(.38,1.21,.22,1)');
    expect(rustigExpressive.system['motion-effects']).toContain(calm);
    expect(each((bounce, damping) => springCurve(bounce, damping).plain === (highest(bounce, damping) > 1.02 ? springy : calm))).toEqual([]);
  });
  test('a place beyond the ends of a slider counts as its end, and no number as nothing', () => {
    expect(springCurve(140, -20)).toEqual(springCurve(100, 0));
    expect(springCurve(Number.NaN, 30)).toEqual(springCurve(0, 30));
  });
});

describe('whether the browser knows such a curve', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  test('it is asked', () => {
    const supports = vi.fn((_name: string, value: string) => value.startsWith('linear('));
    vi.stubGlobal('CSS', { supports });
    expect(knowsLinear()).toBe(true);
    expect(supports.mock.calls[0]![0]).toBe('transition-timing-function');
    vi.stubGlobal('CSS', { supports: () => false });
    expect(knowsLinear()).toBe(false);
  });
  test('it does not where it cannot be asked', () => {
    vi.stubGlobal('CSS', {});
    expect(knowsLinear()).toBe(false);
    vi.stubGlobal('CSS', undefined);
    expect(knowsLinear()).toBe(false);
  });
});
