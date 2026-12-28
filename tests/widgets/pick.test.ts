import { expect, test } from 'vitest';
import { PICK_ID_MAX, PICK_MAX, VALUES_MAX, pickableId, togglePick } from '../../src/widgets/settings';

test('a list with ticks holds at most eight, a chart at most four values', () => {
  expect([PICK_MAX, VALUES_MAX, PICK_ID_MAX]).toEqual([8, 4, 100]);
});

test('ticking adds at the end, so the order is the order of ticking; unticking takes it out', () => {
  expect(togglePick(null, 'v-3', PICK_MAX)).toBe('v-3');
  expect(togglePick('v-3', 'v-1', PICK_MAX)).toBe('v-3,v-1');
  expect(togglePick('v-3,v-1', 'v-3', PICK_MAX)).toBe('v-1');
  expect(togglePick('v-1', 'v-1', PICK_MAX)).toBe('');
  // a broken value counts as nothing chosen
  expect(togglePick(42, 'v-1', PICK_MAX)).toBe('v-1');
});

test('one more than allowed is refused, and so is an id that cannot be kept whole', () => {
  const eight = Array.from({ length: 8 }, (_, i) => `v-${i}`).join(',');
  expect(togglePick(eight, 'v-9', PICK_MAX)).toBeNull();
  expect(togglePick('a,b,c,d', 'e', VALUES_MAX)).toBeNull();
  // unticking is always allowed, also past the most
  expect(togglePick(eight, 'v-0', 4)).toBe('v-1,v-2,v-3,v-4,v-5,v-6,v-7');
  expect(pickableId('homey:app:com.example')).toBe(true);
  expect(pickableId('')).toBe(false);
  expect(pickableId('a,b')).toBe(false);
  expect(pickableId('x'.repeat(101))).toBe(false);
  expect(togglePick(null, 'x'.repeat(101), PICK_MAX)).toBeNull();
});

test('what would not fit in a setting is refused, so nothing is ever cut off', () => {
  const long = (i: number) => `${i}`.padEnd(70, 'x');
  const seven = Array.from({ length: 7 }, (_, i) => long(i)).join(',');
  expect(seven.length).toBe(496);
  expect(togglePick(seven, long(7), PICK_MAX)).toBeNull();
  expect(togglePick(seven, 'abc', PICK_MAX)).toBe(`${seven},abc`);
});
