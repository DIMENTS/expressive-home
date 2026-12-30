import { expect, test } from 'vitest';
import { belongsHere, screenKind, type ScreenFacts, type ScreenKind } from '../../src/smart/screens';

const screen = (facts: Partial<ScreenFacts> = {}): ScreenKind => screenKind({ wall: false, touched: true, side: 390, ...facts });

test('a screen that is touched with a short shorter side is a phone, a larger one a tablet', () => {
  expect(screen()).toBe('phone');
  expect([screen({ side: 599 }), screen({ side: 600 }), screen({ side: 1024 })]).toEqual(['phone', 'tablet', 'tablet']);
});

test('a phone that is turned stays a phone: only the shorter side counts', () => {
  const sides = [[390, 844], [844, 390]] as const;
  expect(sides.map(([width, height]) => screen({ side: Math.min(width, height) }))).toEqual(['phone', 'phone']);
});

test('without a finger it is a laptop, however small its screen', () => {
  expect([screen({ touched: false, side: 1080 }), screen({ touched: false, side: 390 })]).toEqual(['laptop', 'laptop']);
});

test('a wall tablet that is switched on is one, whatever it is made of and whatever was chosen', () => {
  expect([screen({ wall: true }), screen({ wall: true, side: 800 }), screen({ wall: true, touched: false })]).toEqual(['wall', 'wall', 'wall']);
  expect(screen({ wall: true, chosen: 'phone' })).toBe('wall');
});

test('what was chosen goes before what is guessed; nothing chosen is a guess', () => {
  expect([screen({ chosen: 'tablet' }), screen({ chosen: 'laptop' }), screen({ touched: false, side: 1080, chosen: 'phone' })]).toEqual(['tablet', 'laptop', 'phone']);
  expect([screen({ chosen: null }), screen({ side: 800, chosen: null })]).toEqual(['phone', 'tablet']);
});

test('something belongs on the screens it was chosen for; without a choice, or while nobody knows what screen this is, on every one', () => {
  expect([belongsHere(['phone', 'wall'], 'phone'), belongsHere(['phone', 'wall'], 'wall'), belongsHere(['phone', 'wall'], 'tablet'), belongsHere(['phone', 'wall'], 'laptop')]).toEqual([true, true, false, false]);
  expect([belongsHere(undefined, 'laptop'), belongsHere(['phone'], null), belongsHere(undefined, null)]).toEqual([true, true, true]);
});
