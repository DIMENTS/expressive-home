import { expect, test } from 'vitest';
import type { Focus } from '../../../src/layout/types';
import type { Area } from '../../../src/theme/photo-light';
import { cropOf, onPhoto, photoSize, shareOnPhoto } from '../../../src/ui/model/photo-math';

const WIDE = { width: 1920, height: 1280 };
const PHONE = { width: 400, height: 860 };
const MIDDLE: Focus = [50, 50];
const ALL: Area = { x: 0, y: 0, width: 1, height: 1 };
/** Numbers that are the same but for the last digits of a sum. */
const near = (area: Area | null) => area && Object.fromEntries(Object.entries(area).map(([name, value]) => [name, Math.round(value * 1e6) / 1e6]));
const holds = (area: Area, x: number, y: number): boolean =>
  x >= area.x - 1e-9 && x <= area.x + area.width + 1e-9 && y >= area.y - 1e-9 && y <= area.y + area.height + 1e-9;

// ----- what is seen of a photo that fills its frame -----

test('a wide photo on a phone: the whole height, and of the width what the focus says', () => {
  // as high as the phone it is 1290 wide, and 400 of that is seen
  const width = 400 / 1290;
  expect(near(cropOf(WIDE, PHONE, [80, 50]))).toEqual(near({ x: 0.8 * (1 - width), y: 0, width, height: 1 }));
  expect(near(cropOf(WIDE, PHONE, [0, 50]))).toEqual(near({ x: 0, y: 0, width, height: 1 }));
  expect(near(cropOf(WIDE, PHONE, [100, 50]))).toEqual(near({ x: 1 - width, y: 0, width, height: 1 }));
});

test('an upright photo in a wide frame: the whole width, and of the height what the focus says', () => {
  expect(near(cropOf({ width: 800, height: 1600 }, { width: 1200, height: 600 }, [10, 25]))).toEqual({ x: 0, y: 0.1875, width: 1, height: 0.25 });
});

test('a photo in the shape of its frame is seen whole, however large it is and wherever the focus is', () => {
  for (const focus of [[0, 0], [30, 70], [100, 100]] satisfies Focus[]) expect(near(cropOf(WIDE, { width: 300, height: 200 }, focus))).toEqual(ALL);
});

test('the point of the focus is always in view, and what is seen never sticks out of the photo', () => {
  expect(holds(cropOf(WIDE, PHONE, [80, 50]), 0.8, 0.5)).toBe(true);
  for (let at = 0; at <= 100; at += 1) {
    for (const [frame, focus] of [[PHONE, [at, 50]], [{ width: 1280, height: 200 }, [50, at]], [PHONE, [at, 100 - at]]] satisfies [typeof PHONE, Focus][]) {
      const seen = cropOf(WIDE, frame, focus);
      expect([focus, holds(seen, focus[0] / 100, focus[1] / 100)]).toEqual([focus, true]);
      expect([focus, holds(ALL, seen.x, seen.y) && holds(ALL, seen.x + seen.width, seen.y + seen.height)]).toEqual([focus, true]);
    }
  }
});

test('without a size, of the photo or of the frame, it is the whole photo', () => {
  for (const none of [{ width: 0, height: 0 }, { width: 0, height: 5 }, { width: 5, height: 0 }, { width: Number.NaN, height: 5 }]) {
    expect([none, cropOf(none, PHONE, MIDDLE), cropOf(WIDE, none, MIDDLE)]).toEqual([none, ALL, ALL]);
  }
});

// ----- where a part of the frame lies on the photo -----

test('of a photo that fills its frame, a part of the frame is that part of what is seen', () => {
  // the right half of the phone, the lowest tenth
  const seen = cropOf(WIDE, PHONE, [80, 50]);
  expect(near(onPhoto({ x: 0.5, y: 0.9, width: 0.5, height: 0.1 }, WIDE, PHONE, [80, 50], 'cover')))
    .toEqual(near({ x: seen.x + seen.width / 2, y: 0.9, width: seen.width / 2, height: 0.1 }));
  expect(near(onPhoto(ALL, WIDE, PHONE, [80, 50], 'cover'))).toEqual(near(seen));
});

test('a photo that is seen whole has room beside it, and nothing of the photo lies there', () => {
  const [upright, screen] = [{ width: 800, height: 1600 }, { width: 1600, height: 800 }];
  const on = (rect: Area, focus: Focus = MIDDLE) => near(onPhoto(rect, upright, screen, focus, 'contain'));
  // it is a quarter of the screen wide, from three eighths
  expect(on({ x: 0.375, y: 0, width: 0.25, height: 1 })).toEqual(ALL);
  expect(on({ x: 0.4375, y: 0.5, width: 0.125, height: 0.25 })).toEqual({ x: 0.25, y: 0.5, width: 0.5, height: 0.25 });
  expect([on({ x: 0, y: 0.8, width: 0.3, height: 0.2 }), on({ x: 0.7, y: 0, width: 0.3, height: 0.2 })]).toEqual([null, null]);
  // half beside it: only what lies on it
  expect(on({ x: 0.25, y: 0, width: 0.25, height: 0.5 })).toEqual({ x: 0, y: 0, width: 0.5, height: 0.5 });
  // to the side the focus says
  expect(on({ x: 0, y: 0.8, width: 0.25, height: 0.2 }, [0, 50])).toEqual({ x: 0, y: 0.8, width: 1, height: 0.2 });
});

test('a wide photo that is seen whole on an upright screen has its room above and below', () => {
  const [wide, screen] = [{ width: 1600, height: 800 }, { width: 800, height: 1600 }];
  expect(onPhoto({ x: 0, y: 0, width: 1, height: 0.3 }, wide, screen, MIDDLE, 'contain')).toBeNull();
  expect(near(onPhoto({ x: 0, y: 0.5, width: 0.5, height: 0.5 }, wide, screen, MIDDLE, 'contain'))).toEqual({ x: 0, y: 0.5, width: 0.5, height: 0.5 });
});

test('what sticks out of the frame is cut off at the photo, and what is outside it altogether is not on it', () => {
  const frame = { width: 300, height: 200 };
  expect(near(onPhoto({ x: -0.5, y: 0.75, width: 1, height: 1 }, WIDE, frame, MIDDLE, 'cover'))).toEqual({ x: 0, y: 0.75, width: 0.5, height: 0.25 });
  expect(onPhoto({ x: 1.5, y: 0, width: 1, height: 1 }, WIDE, frame, MIDDLE, 'cover')).toBeNull();
});

test('what may lie on the photo while nobody knows how large it is, lies on all of it', () => {
  for (const fit of ['cover', 'contain'] as const) expect(onPhoto({ x: 0, y: 0, width: 0.1, height: 0.1 }, { width: 0, height: 0 }, PHONE, MIDDLE, fit)).toEqual(ALL);
});

test('how much of a place lies on the photo: all of it, a part, or nothing beside it', () => {
  // half as wide as its frame, in the middle
  const [tall, frame] = [{ width: 400, height: 800 }, { width: 800, height: 800 }];
  const at = (x: number, width: number, y = 0, height = 0.25): number => Math.round(shareOnPhoto({ x, y, width, height }, tall, frame, MIDDLE, 'contain') * 1e6) / 1e6;
  expect([at(0.25, 0.5), at(0.3, 0.1), at(0, 0.5), at(0.7, 0.2), at(0, 0.2), at(0.3, 0.1, 0.9, 0.2)]).toEqual([1, 1, 0.5, 0.25, 0, 0.5]);
  // one that fills its frame lies everywhere in it, cut or not
  expect(shareOnPhoto({ x: 0, y: 0.8, width: 0.4, height: 0.2 }, tall, frame, MIDDLE, 'cover')).toBeCloseTo(1, 9);
});

test('while nobody knows how large it is, only a photo that fills its frame is surely everywhere in it', () => {
  const place = { x: 0, y: 0, width: 0.1, height: 0.1 };
  expect((['cover', 'contain'] as const).map((fit) => shareOnPhoto(place, { width: 0, height: 0 }, PHONE, MIDDLE, fit))).toEqual([1, 0]);
});

// ----- which version of a photo -----

test.each([
  [480, 1, 'small'], [481, 1, 'whole'], [240, 2, 'small'], [241, 2, 'whole'], [400, 1, 'small'], [400, 2, 'whole'], [160, 3, 'small'], [161, 3, 'whole'],
  // 480 points of a screen, which a sum makes a little more
  [480 / 1.1, 1.1, 'small'], [0, 1, 'small'],
] as const)('%s wide on a screen of %s points each: %s', (css, ratio, size) => {
  expect(photoSize(css, ratio, false)).toBe(size);
});

test('where only small ones are wanted, it is always the small one', () => {
  expect([photoSize(1920, 1, true), photoSize(481, 3, true), photoSize(100, 1, true)]).toEqual(['small', 'small', 'small']);
});
