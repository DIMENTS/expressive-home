import { expect, test } from 'vitest';
import { FULLY_IN_FRAMES, facesHeldHere, heldHere, type FullyInFrames } from '../../src/wall/fully-frames';
import type { WidgetFrom } from '../../src/widgets/widget-library';

const OUTCOMES: readonly FullyInFrames[] = ['unknown', 'yes', 'no'];
const FROM: readonly (WidgetFrom | null)[] = ['other', 'house', null];

test('only a widget from somebody else is held, only where Fully Kiosk is, and only until frames are known to be without it', () => {
  const held = [true, false].flatMap((fully) => FROM.flatMap((from) => OUTCOMES.filter((frames) => heldHere(fully, from, frames)).map((frames) => [fully, from, frames])));
  expect(held).toEqual([[true, 'other', 'unknown'], [true, 'other', 'yes']]);
});

test('without an outcome in the question, the one that is written down counts', () => {
  expect(OUTCOMES).toContain(FULLY_IN_FRAMES);
  expect(heldHere(true, 'other')).toBe(FULLY_IN_FRAMES !== 'no');
  expect([heldHere(true, 'house'), heldHere(true, null), heldHere(false, 'other')]).toEqual([false, false, false]);
});

test('no widget draws a tile where Fully Kiosk is until frames are known to be without it, wherever the widget is from', () => {
  expect([true, false].flatMap((fully) => OUTCOMES.filter((frames) => facesHeldHere(fully, frames)).map((frames) => [fully, frames]))).toEqual([[true, 'unknown'], [true, 'yes']]);
  expect([facesHeldHere(true), facesHeldHere(false)]).toEqual([FULLY_IN_FRAMES !== 'no', false]);
});
