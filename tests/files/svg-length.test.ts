import { describe, expect, test } from 'vitest';
import { growthOf, inPixels, pathLine, shapeLine } from '../../src/files/svg-length';

const pathLength = (path: string): number => pathLine(path).length;

describe('how long the line of a path is', () => {
  test.each([
    ['nothing', '', 0], ['only a start', 'M5 5', 0], ['a line', 'M0 0L3 4', 5], ['from where it starts', 'M10 10L13 14', 5], ['more lines after one letter', 'M0 0L3 4 0 0,3 4', 15], ['a start that goes on is a line', 'M0 0 3 4', 5],
    ['a line from where it is', 'M100 100l3 4 3 4', 10], ['a start from where it is', 'M9 9l3 4m1 1 3 4', 10], ['along one side', 'M1 1H4V-3h-3v4', 14],
    ['closed', 'M0 0H3V4z', 12], ['after closing it goes on from the start', 'M1 1H4V5zl0 7', 19], ['closed twice', 'M0 0H3zz', 6],
    ['a curve is as long as the lines to what pulls it', 'M0 0C0 3 4 3 4 0', 10], ['from where it is', 'M9 9c0 3 4 3 4 0', 10],
    ['the curve after it is pulled the other way', 'M0 0C0 3 4 3 4 0S8 -3 8 0', 20], ['without a curve before it nothing pulls', 'M0 0S0 3 4 3', 7], ['with one of the other sort before it neither', 'M0 0Q0 3 4 3S4 7 9 7', 16],
    ['one that is pulled once', 'M0 0Q0 3 4 3', 7], ['and on', 'M0 0Q3 4 6 0T12 0', 20], ['and on, from where it is', 'M0 0q3 4 6 0t6 0t6 0', 30], ['without one before it that is a line', 'M0 0T3 4', 5],
    ['numbers without anything between them', 'M0 0l3-4-3+4.5.5.5', 5 + Math.hypot(3, 4.5) + Math.hypot(0.5, 0.5)], ['small and large ones', 'M0 0h1e1h.5e1h1E+1', 25], ['spaces and commas', ' M 0 , 0 h 3 , 4 ', 7],
  ])('%s', (_, path, length) => { expect(pathLength(path)).toBeCloseTo(length, 6); });

  test.each([
    ['half a circle', 'M0 0A5 5 0 0 1 10 0', 5 * Math.PI], ['a quarter', 'M0 0A5 5 0 0 1 5 5', 2.5 * Math.PI], ['the other three', 'M0 0A5 5 0 1 1 5 5', 7.5 * Math.PI], ['from where it is, twice', 'M9 9a5 5 0 0 1 5 5 5 5 0 0 1 5 5', 5 * Math.PI],
    ['signs without anything between them', 'M0 0a5 5 0 015 5 5 5 0 0110 0', 7.5 * Math.PI], ['too small, so it grows', 'M0 0A1 1 0 0 1 10 0', 5 * Math.PI], ['flat, so it is a line', 'M0 0A0 5 0 0 1 3 4', 5], ['to where it is', 'M0 0A5 5 0 1 1 0 0', 0],
    ['a hair of a large one', 'M0 0A1000 1000 0 0 1 3 4', 5], ['a turned one', 'M0 0A5 10 90 0 1 20 0', 10 * Math.PI],
  ])('an arc: %s', (_, path, length) => { expect(pathLength(path)).toBeCloseTo(length, 3); });

  test('an arc that is not round is never found shorter than it is', () => {
    // half of an ellipse of 5 by 10 is 24.2 long
    expect(pathLength('M0 0A5 10 0 0 1 10 0')).toBeGreaterThan(24.2);
    expect(pathLength('M0 0A5 10 0 0 1 10 0')).toBeLessThan(32);
  });

  test('what cannot be read ends it, as in a browser', () => {
    for (const path of ['M0 0h9L3', 'M0 0h9C1 1', 'M0 0h9M', 'M0 0h9A5 5 0 2 1 9 9', 'M0 0h9A5 5 0 0 1 9', 'M0 0h9 e', 'M0 0h9..L99 99', 'M0 0h9,']) expect([path, pathLength(path)]).toEqual([path, 9]);
    expect(pathLength('M0 0H3z9 9')).toBe(6);
  });

  test('of how many lines and curves it is', () => {
    expect(['M0 0', 'M0 0L3 4', 'M0 0 1 1 2 2', 'M0 0h1v1z', 'M0 0C1 1 2 2 3 3 4 4 5 5 6 6T1 1', 'M0 0h9L3', 'M0 0h1M9 9h1'].map((path) => pathLine(path).parts)).toEqual([0, 1, 2, 3, 3, 1, 2]);
    // also after what is beyond all numbers
    expect(pathLine('M0 0h1e999h-1e999h1h1')).toEqual({ length: Infinity, parts: 4 });
  });

  test('beyond all numbers it is as long as can be', () => {
    for (const path of ['M0 0H1e999', 'M0 0h1e999h-1e999', 'M0 0C1e999 0 1e999 0 1 1', 'M0 0a1e999 1 0 0 1 9 9']) expect([path, pathLength(path)]).toEqual([path, Infinity]);
  });
});

describe('how many times larger something becomes, at the most', () => {
  test.each([
    ['scale(2)', 2], ['scale(-2,3)', 3], ['scale( .5 , .25 )', 0.5], ['translate(9)', 1], ['translate(-12-3.5)', 1], ['rotate(30)', 1], ['rotate(30 4 4)', 1], ['matrix(0 2 -2 0 5 5)', 2], ['matrix(1,0,0,-1,0,9)', 1], ['matrix(3 0 0 .5 0 0)', 3],
    ['skewX(45)', 1.618], ['skewY (-45)', 1.618], ['matrix(1 0 1 1 0 0)', 1.618], ['scale(2) rotate(9),scale(3)translate(1)', 6], ['scale(1e2)', 100],
  ])('%s', (moves, growth) => { expect(growthOf(moves)).toBeCloseTo(growth, 3); });

  test('a browser leaves out all of it when one part is not as it should be', () => {
    for (const moves of ['', 'none', 'scale()', 'scale(1 2 3)', 'scale(1.)', 'scale(1,,2)', 'scale(,1)', 'scale(1,)', 'scale(1', 'matrix(1 0 0 1 0)', 'rotate(1 2)', 'skewX(1 2)', 'spin(4)', 'scale(.01) scale(1 2 3)', 'scale(2) nonsense', 'scale(1px)', 'scale(n)', 'scale(.01 n)', 'scale(.01 2 #)', 'toString(1)']) expect([moves, growthOf(moves)]).toEqual([moves, null]);
  });
});

test('how large something is, said in any way', () => {
  expect(['3', '3px', '1in', '2.54cm', '25.4mm', '72pt', '6pc', '1em', '1ex', '50%', '-2', '1e2', '.5'].map((value) => inPixels(value, 200))).toEqual([3, 3, 96, 96, 96, 96, 96, 16, 8, 100, -2, 100, 0.5].map((pixels) => expect.closeTo(pixels, 6)));
  expect(inPixels(undefined, 200)).toBe(0);
});

test('how long the line around every other shape is, at the most', () => {
  const of = (name: string, values: Record<string, string>): number => shapeLine(name, (key) => values[key], 200).length;
  expect(of('rect', { width: '3', height: '50%' })).toBe(206);
  // of a round one never less than it is
  for (const [name, values] of [['circle', { r: '10' }], ['ellipse', { rx: '10', ry: '10' }]] as const) expect([of(name, values) >= 20 * Math.PI, of(name, values) <= 80]).toEqual([true, true]);
  expect(of('ellipse', { rx: '0', ry: '10' })).toBe(40);
  expect(of('line', { x1: '1', y1: '1', x2: '4', y2: '5' })).toBe(5);
  expect(of('line', { x2: '50%' })).toBe(100);
  // a percent may also be of less than is known here, and then the ends are further apart
  expect([of('line', { x1: '50%', x2: '99' }), of('line', { x1: '9', x2: '1%' }), of('line', { y1: '50%', y2: '50%' })]).toEqual([199, 11, 200]);
  expect(of('polyline', { points: '0,0 3,4 0,0' })).toBe(10);
  expect(of('polyline', { points: '0 0 3-4' })).toBe(5);
  // closed, also when the last number stands alone
  for (const points of ['0 0 3 0 3 4', '0 0 3 0 3 4 9']) expect(of('polygon', { points })).toBeGreaterThanOrEqual(12);
  expect(of('path', { d: 'M0 0h9' })).toBe(9);
  expect(of('path', {})).toBe(0);
  expect(['rect', 'circle', 'ellipse', 'line'].map((name) => shapeLine(name, () => '1', 200).parts)).toEqual([4, 4, 4, 1]);
  expect(['polyline', 'polygon'].map((name) => shapeLine(name, () => '0 0 3 0 3 4', 200).parts)).toEqual([2, 4]);
  // one that goes on from beyond all numbers is as long as can be, whatever comes of the sum
  expect(of('line', { x1: '1e999', x2: '1e999' })).toBe(Infinity);
});
