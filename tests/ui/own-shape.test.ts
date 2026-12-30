import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanSvg } from '../../src/files/svg-clean';
import { ownShapeAddress, readRoom, roomOf } from '../../src/ui/own-shape';

/** How solid every point of a drawing is, 0 to 255, from what is filled at a place in percent. */
const drawn = (side: number, filled: (x: number, y: number) => boolean, solid = 255): Uint8ClampedArray =>
  Uint8ClampedArray.from({ length: side * side }, (_, at) => (filled((((at % side) + 0.5) / side) * 100, ((Math.floor(at / side) + 0.5) / side) * 100) ? solid : 0));
const within = (left: number, top: number, right: number, bottom: number) => (x: number, y: number): boolean => x > left && x < right && y > top && y < bottom;

describe('the room for text in a drawing of your own', () => {
  test('all of it when all of it is filled', () => {
    expect(roomOf(drawn(64, () => true), 64, 64)).toEqual([0, 0, 0, 0]);
    expect(roomOf(new Uint8ClampedArray(64 * 32).fill(255), 64, 32)).toEqual([0, 0, 0, 0]);
  });
  test('the largest rectangle that is filled all over, in whole percents, never a hair beyond it', () => {
    const circle = drawn(64, (x, y) => Math.hypot(x - 50, y - 50) < 50);
    const room = roomOf(circle, 64, 64)!;
    expect(room.every(Number.isInteger)).toBe(true);
    // its corners reach the edge of the circle, but for the width of a point
    for (const x of [room[0], 100 - room[2]]) for (const y of [room[1], 100 - room[3]]) {
      expect(Math.hypot(x - 50, y - 50)).toBeLessThan(50 + 100 / 64);
      expect(Math.hypot(x - 50, y - 50)).toBeGreaterThan(50 - 2 * (100 / 64));
    }
    // 10 of 64 points is 15.6 percent, and whatever is only partly filled does not count
    expect(roomOf(drawn(64, within(15.6, 15.6, 84.4, 84.4)), 64, 64)).toEqual([16, 16, 16, 16]);
  });
  test('each side for itself', () => {
    expect(roomOf(drawn(100, within(5, 10, 80, 70)), 100, 100)).toEqual([5, 10, 20, 30]);
  });
  test('nothing when it is less than two fifths wide or high, and exactly that is enough', () => {
    expect(roomOf(drawn(100, within(0, 30, 100, 69)), 100, 100)).toBeNull();
    expect(roomOf(drawn(100, within(30, 0, 69, 100)), 100, 100)).toBeNull();
    expect(roomOf(drawn(100, within(0, 30, 100, 70)), 100, 100)).toEqual([0, 30, 0, 30]);
    expect(roomOf(drawn(100, within(30, 0, 70, 100)), 100, 100)).toEqual([30, 0, 30, 0]);
  });
  test('a smaller part that is large enough goes before a larger one that is too narrow', () => {
    // a beam of 100 by 39 and, hanging on it, a block of 42 by 80
    expect(roomOf(drawn(100, (x, y) => y < 39 || (x < 42 && y < 80)), 100, 100)).toEqual([0, 0, 58, 20]);
  });
  test('a hole in the middle leaves a part beside it, or nothing', () => {
    expect(roomOf(drawn(100, (x, y) => !within(45, 45, 55, 55)(x, y)), 100, 100)).toEqual([0, 0, 0, 55]);
    expect(roomOf(drawn(100, (x, y) => !within(35, 35, 65, 65)(x, y)), 100, 100)).toBeNull();
  });
  test('an empty drawing has none, and neither has one that is seen through', () => {
    expect(roomOf(new Uint8ClampedArray(64 * 64), 64, 64)).toBeNull();
    expect(roomOf(drawn(64, () => true, 200), 64, 64)).toBeNull();
    expect(roomOf(new Uint8ClampedArray(), 0, 0)).toBeNull();
  });
});

describe('reading it from a picture', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  /** A browser that draws what the test wants, and writes down how. */
  function browser(solid: Uint8ClampedArray | null) {
    const asked: unknown[] = [];
    const sheets: { width: number; height: number }[] = [];
    class FakeImage {
      src = '';
      async decode(): Promise<void> { if (!solid) throw new Error('broken'); }
    }
    vi.stubGlobal('Image', FakeImage);
    vi.stubGlobal('document', {
      createElement: () => {
        const pen = {
          drawImage: (picture: FakeImage, ...where: number[]) => { asked.push([picture.src, ...where]); },
          getImageData: (_x: number, _y: number, width: number, height: number) => ({ width, height, data: Uint8ClampedArray.from([...solid!].flatMap((own) => [0, 0, 0, own])) }),
        };
        const sheet = { width: 0, height: 0, getContext: () => pen };
        sheets.push(sheet);
        return sheet;
      },
    });
    return { asked, sheets };
  }
  test('it is drawn 64 by 64 from its address, and the canvas is let go', async () => {
    const { asked, sheets } = browser(drawn(64, within(25, 0, 100, 75)));
    expect(await readRoom('data:image/svg+xml,shape')).toEqual([25, 0, 0, 25]);
    expect(asked).toEqual([['data:image/svg+xml,shape', 0, 0, 64, 64]]);
    expect(sheets).toMatchObject([{ width: 0, height: 0 }]);
  });
  test('there is none when the picture cannot be drawn', async () => {
    browser(null);
    expect(await readRoom('data:image/svg+xml,broken')).toBeNull();
    vi.stubGlobal('Image', undefined);
    expect(await readRoom('data:image/svg+xml,shape')).toBeNull();
    // unless somebody knows what it is, as a theme that was made in another browser; that never goes before what is seen
    expect(await readRoom('data:image/svg+xml,shape', [1, 2, 3, 4])).toEqual([1, 2, 3, 4]);
    browser(drawn(64, () => false));
    expect(await readRoom('data:image/svg+xml,shape', [1, 2, 3, 4])).toBeNull();
  });
});

describe('the address of a drawing as a shape', () => {
  const text = (address: string): string => decodeURIComponent(address.replace('data:image/svg+xml,', ''));
  test('it stretches with the tile, whatever the drawing says itself', () => {
    const inside = '<rect width="24" height="12" stroke-width="2"/>';
    for (const own of ['', ' width="24" height="12"', ' preserveAspectRatio="xMidYMid meet"', ' height="12" preserveAspectRatio="xMinYMax slice"']) {
      const svg = cleanSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 12"${own}>${inside}</svg>`)!;
      expect(text(ownShapeAddress(svg))).toBe(`<svg width="64" height="64" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 12">${inside}</svg>`);
    }
  });
});
