import { expect, test } from 'vitest';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import { fadeOf, focusBeside, restUnit, roomForText } from '../../../src/ui/model/frame-layout';
import { onPhoto } from '../../../src/ui/model/photo-math';

const { system } = rustigExpressive;
const [WALL, OLD, UPRIGHT] = [{ width: 1280, height: 800 }, { width: 1024, height: 600 }, { width: 800, height: 1280 }];
const [PHONE, NARROW, SLIM, ALMOST] = [{ width: 1500, height: 2000 }, { width: 1000, height: 1500 }, { width: 1080, height: 1920 }, { width: 1900, height: 2000 }];
const size = (name: string): number => Number(system[name]);

test('a unit of the rest screen is as large as the style sheet makes it', () => {
  expect(system['rest-unit']).toBe('min(100vw / 1280, 100dvh / 800)');
  expect(system['rest-unit-portrait']).toBe('min(100vw / 800, 100dvh / 1280)');
  expect([WALL, OLD, UPRIGHT, { width: 600, height: 1024 }, { width: 1024, height: 768 }].map(restUnit)).toEqual([1, .75, 1, .75, .8]);
});

/** From where to where a photo of two lies on the screen, sideways, and over the height. */
function lies(photo: { width: number; height: number }, screen: { width: number; height: number }, last: boolean): { left: number; right: number; top: number; bottom: number } {
  const upright = screen.height >= screen.width;
  const half = upright ? { width: screen.width, height: screen.height / 2 } : { width: screen.width / 2, height: screen.height };
  const focus = focusBeside(photo, screen, last);
  const [from, to] = [{ x: 0, y: 0 }, { x: 1, y: 1 }].map(({ x, y }) => {
    // the point of the half where this corner of the photo is
    const whole = onPhoto({ x: 0, y: 0, width: 1, height: 1 }, photo, half, focus, 'contain')!;
    expect(whole).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    const scale = Math.min(half.width / photo.width, half.height / photo.height);
    const [wide, high] = [photo.width * scale, photo.height * scale];
    return { x: (half.width - wide) * (focus[0] / 100) + x * wide, y: (half.height - high) * (focus[1] / 100) + y * high };
  }) as [{ x: number; y: number }, { x: number; y: number }];
  const [across, down] = last ? (upright ? [0, half.height] : [half.width, 0]) : [0, 0];
  return { left: from.x + across, right: to.x + across, top: from.y + down, bottom: to.y + down };
}

test('of two photos beside each other each stands so far to its side that the text in the corner lies on it', () => {
  for (const screen of [WALL, OLD]) {
    const text = size('rest-pad-x') * restUnit(screen);
    for (const photo of [PHONE, NARROW, SLIM]) {
      const [first, second] = [lies(photo, screen, false), lies(photo, screen, true)];
      // with the few points that everything moves, and some of the photo before the first letter
      expect([screen.width, photo.width, first.left <= text - 12, second.right >= screen.width - text + 12]).toEqual([screen.width, photo.width, true, true]);
      // as far from the one side as from the other
      expect(first.left).toBeCloseTo(screen.width - second.right, 6);
      expect(first.right).toBeLessThanOrEqual(second.left);
    }
  }
  // there is little beside a photo of a phone: it stands in the middle of its half, as it would without any text
  expect(focusBeside(PHONE, WALL, false)).toEqual([50, 50]);
});

test('above each other on an upright screen it goes up or down', () => {
  const photo = { width: 1920, height: 1080 };
  const [first, second] = [lies(photo, UPRIGHT, false), lies(photo, UPRIGHT, true)];
  expect(first.top).toBeLessThanOrEqual(size('rest-pad-top') - 12);
  expect(second.bottom).toBeGreaterThanOrEqual(UPRIGHT.height - size('rest-pad-bottom') + 12);
  expect([first.left, second.left]).toEqual([0, 0]);
});

test('of a photo whose size is not known nothing is said: it stands in the middle', () => {
  expect(focusBeside({ width: 0, height: 0 }, WALL, true)).toEqual([50, 50]);
});

test('the text beside one upright photo gets what is black there, and on the first of two what there is of that photo', () => {
  const room = (photos: { width: number; height: number }[], screen = WALL) => roomForText(photos, screen);
  const pad = size('rest-pad-x');
  // 600 of 1280 is photo: 340 beside it
  const beside = room([PHONE])!;
  expect(beside).toBeLessThan(340 - pad);
  expect(beside).toBeGreaterThan(340 - pad - 20);
  // so much smaller as the screen is
  expect(room([PHONE], OLD)!).toBeLessThan((1024 - 450) / 2 - pad * .75);
  expect(room([PHONE], OLD)!).toBeGreaterThan((1024 - 450) / 2 - pad * .75 - 20);
  // nearly as wide as it is high there is next to none
  expect(room([ALMOST])!).toBeLessThan(200);
  // a slim one of two ends before its half does
  const two = room([SLIM, SLIM])!;
  expect(two).toBeLessThan(lies(SLIM, WALL, false).right - pad);
  expect(two).toBeGreaterThan(lies(SLIM, WALL, false).right - pad - 20);
  // the other one counts at its own side
  expect(room([PHONE, SLIM])).toBe(two);
});

test('nothing holds the text on a photo that fills the screen, on an upright screen, or of an unknown size', () => {
  expect([roomForText([{ width: 1920, height: 1200 }], WALL), roomForText([{ width: 1920, height: 1080 }], UPRIGHT), roomForText([{ width: 0, height: 0 }], WALL)]).toEqual([null, null, null]);
});

test('a shade goes on for as long as what stands on it is large, and never ends abruptly', () => {
  const [least, most] = [size('frame-shade-fade-least'), size('frame-shade-fade-most')];
  expect(fadeOf(40, 1)).toBe(least);
  expect(fadeOf(5000, 1)).toBe(most);
  expect(fadeOf(430, 1)).toBeCloseTo(430 * size('frame-shade-fade'), 6);
  expect(fadeOf(430, 1)).toBeLessThan(300);
  // as many units on a small screen as on a large one
  expect(fadeOf(430 * .75, .75)).toBeCloseTo(fadeOf(430, 1) * .75, 6);
  expect(least).toBeGreaterThanOrEqual(200);
});
