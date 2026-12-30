import { expect, test } from 'vitest';
import { MOST_AROUND, cornersOf, leastHigh, placePicture, roomBeside, type Sides, type Size } from '../../../src/ui/model/camera-frame';

// Where the picture of a camera stands in a tile that own CSS draws: that gives it some room around it, and nothing else.

const all = (far: number): Sides => ({ top: far, right: far, bottom: far, left: far });
const HEIGHT = 200;
const placed = (around: Sides, lines: readonly (readonly [top: number, bottom: number])[] | null = null, least = 100) => placePicture({
  height: HEIGHT, around, lines: lines && lines.map(([top, bottom]) => ({ top, bottom })), least,
});

test('the picture has the whole tile, less what own CSS keeps free around it, and that is no more than so much on any side', () => {
  expect(MOST_AROUND).toBe(24);
  expect(placed(all(0))).toEqual({ sides: all(0), beside: false });
  expect(placed(all(10))).toEqual({ sides: all(10), beside: false });
  expect(placed({ top: 4, right: 80, bottom: 60, left: 24 })).toEqual({ sides: { top: 4, right: 24, bottom: 24, left: 24 }, beside: false });
  // nor does it come out of the tile
  expect(placed({ top: -30, right: -1, bottom: 0, left: 12 })).toEqual({ sides: { top: 0, right: 0, bottom: 0, left: 12 }, beside: false });
});

test('its name and its time stand under it or above it where own CSS puts them there, in as much room as they need besides', () => {
  expect(placed({ ...all(8), bottom: 54 }, [[154, 172], [174, 190]])).toEqual({ sides: { ...all(8), bottom: 54 }, beside: true });
  expect(placed({ ...all(8), top: 50 }, [[10, 28], [30, 46]])).toEqual({ sides: { ...all(8), top: 50 }, beside: true });
  // on one line, or one of them on either side
  expect(placed({ ...all(8), bottom: 40 }, [[166, 184], [168, 184]])).toEqual({ sides: { ...all(8), bottom: 40 }, beside: true });
  expect(placed({ ...all(8), top: 30, bottom: 30 }, [[6, 24], [176, 192]])).toEqual({ sides: { ...all(8), top: 30, bottom: 30 }, beside: true });
  // a browser rounds what it says of them
  expect(placed({ ...all(8), bottom: 54 }, [[145.6, 163], [174, 190]])).toMatchObject({ beside: true });
});

test('more room than they need goes to the picture', () => {
  expect(placed({ ...all(0), bottom: 90 }, [[150, 168], [170, 186]])).toEqual({ sides: { ...all(0), bottom: 24 + 34 }, beside: true });
  // and where it then comes over them they stand on it
  expect(placed({ ...all(0), bottom: 90 }, [[112, 130], [132, 148]])).toEqual({ sides: { ...all(0), bottom: 24 }, beside: false });
});

test('where they would lie over the picture, or it had too little left, they stand on it as they always do', () => {
  const on = { sides: all(8), beside: false };
  expect(placed(all(8), [[150, 168], [170, 186]])).toEqual(on);
  expect(placed(all(8), [[90, 108]])).toEqual(on);
  expect(placed({ ...all(8), bottom: 54 }, [[130, 160], [174, 190]])).toEqual({ sides: { ...all(8), bottom: 24 }, beside: false });
  expect(placed({ ...all(8), bottom: 54 }, [[154, 172], [174, 190]], 140)).toEqual({ sides: { ...all(8), bottom: 24 }, beside: false });
  // one that own CSS does not show
  expect(placed({ ...all(8), bottom: 54 }, null)).toEqual({ sides: { ...all(8), bottom: 24 }, beside: false });
  expect(placed({ ...all(8), bottom: 54 }, [])).toEqual({ sides: { ...all(8), bottom: 24 }, beside: false });
});

test('less than a point around it is only what a browser rounds, and no line of another colour along its edge', () => {
  expect(placed(all(0.4))).toEqual({ sides: all(0), beside: false });
  expect(placed(all(1)).sides).toEqual(all(1));
});

test('it stays half as high as the tile, and as high as what is touched on it needs', () => {
  expect(leastHigh({ height: 400, touch: 48, again: false })).toBe(200);
  // two buttons above each other in 160 points, with a name and a time of two lines under them
  expect(leastHigh({ height: 160, touch: 48, again: false })).toBeCloseTo(103.2);
  expect(leastHigh({ height: 160, touch: 48, again: true })).toBe(132);
});

test('its corners are as round as what it stands in, less the room between them, and never so round that something of the picture is gone', () => {
  const size = { width: 300, height: 200 };
  expect(cornersOf({ size, own: 28, theme: 28, room: 0 })).toBe(28);
  expect(cornersOf({ size, own: 28, theme: 28, room: 10 })).toBe(18);
  expect(cornersOf({ size, own: 8, theme: 28, room: 10 })).toBe(0);
  // a fifth of its lower side, or what the theme has where that is more
  expect(cornersOf({ size, own: 999, theme: 28, room: 0 })).toBe(40);
  expect(cornersOf({ size, own: 999, theme: 60, room: 0 })).toBe(60);
});

/** How much of the picture is seen, across and down, where it fills this much of its frame and what sticks out is cut off. */
function seenOf(picture: Size, frame: Size, { beside, over } = { beside: 0, over: 0 }): [across: number, down: number] {
  const [width, height] = [frame.width - 2 * beside, frame.height - 2 * over];
  const scale = Math.max(width / picture.width, height / picture.height);
  return [width / scale / picture.width, height / scale / picture.height];
}
const WIDE: Size = { width: 1920, height: 1080 };

test('in a frame that is lower than the tile the picture is smaller, so that nothing more of it is cut off than on any camera', () => {
  // as the tile: all of it on the tile, and all of it in the frame, in the middle of that
  const lower = { tile: { width: 320, height: 180 }, frame: { width: 300, height: 126 }, picture: WIDE };
  expect(roomBeside(lower)).toEqual({ beside: 38, over: 0 });
  expect(seenOf(WIDE, lower.frame)[1]).toBeCloseTo(0.747, 3);
  expect(seenOf(WIDE, lower.frame, roomBeside(lower))).toEqual([1, 1]);
  // a picture that is cut off at its sides on a small tile fills the frame with what there is more of it
  expect(roomBeside({ tile: { width: 160, height: 160 }, frame: { width: 140, height: 120 }, picture: WIDE })).toEqual({ beside: 0, over: 0 });
  // one that is higher than wide, in a frame that is too narrow for it
  expect(roomBeside({ tile: { width: 160, height: 320 }, frame: { width: 120, height: 310 }, picture: { width: 900, height: 1600 } })).toEqual({ beside: 0, over: expect.closeTo(35, 5) });
});

test('whatever its frame and its own size are, as much of the picture is seen as the tile shows of it when it fills that', () => {
  for (const tile of [{ width: 350, height: 197 }, { width: 170, height: 200 }, { width: 160, height: 330 }]) {
    for (const picture of [WIDE, { width: 640, height: 480 }, { width: 1080, height: 1920 }, { width: 500, height: 500 }]) {
      for (const [less, lower] of [[0, 0], [24, 24], [48, 90], [2, 60], [48, 0]] as const) {
        const frame = { width: tile.width - less, height: tile.height - lower };
        const room = roomBeside({ tile, frame, picture });
        const [across, down] = seenOf(picture, frame, room);
        const [all, high] = seenOf(picture, tile);
        // less than a point on either side is what a browser rounds
        expect([across >= all - 2 / frame.width, down >= high - 2 / frame.height, room.beside >= 0, room.over >= 0], JSON.stringify({ tile, frame, picture })).toEqual([true, true, true, true]);
        // and it is as large as it can be: no room on both sides, and above and under it as well
        expect(Math.min(room.beside, room.over)).toBe(0);
      }
    }
  }
});

test('as long as nobody knows how large the picture is, it is what the tile shows of it', () => {
  const [tile, frame] = [{ width: 320, height: 180 }, { width: 300, height: 126 }];
  expect(roomBeside({ tile, frame, picture: null })).toEqual({ beside: 38, over: 0 });
  // in a frame as large as the tile, or a line smaller, it fills that
  expect(roomBeside({ tile, frame: tile, picture: null })).toEqual({ beside: 0, over: 0 });
  expect(roomBeside({ tile, frame: { width: 318, height: 178 }, picture: WIDE })).toEqual({ beside: 0, over: 0 });
});
