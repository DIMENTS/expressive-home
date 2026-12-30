import { describe, expect, test } from 'vitest';
import { mainColours, mainColoursInPieces, seedsOf } from '../../src/files/palette';
import { busyFor } from '../helpers/busy-for';
import { darkForest, drawn, eveningLake, whiteBeach, type Paint, type Picture } from '../helpers/light-photos';

const SIDE = 128;
const RED: Paint = [200, 30, 40];
const GREEN: Paint = [40, 160, 70];
const BLUE: Paint = [30, 70, 190];
const YELLOW: Paint = [240, 200, 30];
const ALARM: Paint = [186, 26, 26];

/** So many points wide and high, each as the picture says it is there. */
const points = (picture: Picture, width = SIDE, height = SIDE): ImageData => ({
  width, height,
  data: Uint8ClampedArray.from(Array.from({ length: width * height }, (_, at) => { const [r, g, b, a = 1] = picture((at % width) / width, Math.floor(at / width) / height); return [r, g, b, a * 255]; }).flat()),
}) as ImageData;
/** The same as grain in a photo: a little more or less of every colour, the same every time. */
const grain = (picture: Picture, much: number): Picture => {
  let last = 1;
  const next = (): number => { last = (last * 16_807) % 2_147_483_647; return (last / 2_147_483_647 - 0.5) * much; };
  return (x, y) => { const [r, g, b, a = 1] = picture(x, y); return [r + next(), g + next(), b + next(), a]; };
};
const hueOf = (colour: string): 'red' | 'green' | 'blue' | 'grey' => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16)) as [number, number, number];
  if (Math.max(r, g, b) - Math.min(r, g, b) < 30) return 'grey';
  return r > g && r > b ? 'red' : g > b ? 'green' : 'blue';
};

const flat: Picture = (x) => (x < 0.4 ? BLUE : x < 0.7 ? RED : x < 0.9 ? YELLOW : GREEN);

describe('what is to be seen the most', () => {
  test('four areas give those four colours, the largest first, and the average of all of it', () => {
    expect(mainColours(points(flat, 100, 10))).toEqual({ colours: ['#1e46be', '#c81e28', '#f0c81e', '#28a046'], average: '#7c5d65' });
  });

  test('of more than four it is the four that take the most room', () => {
    const more: Picture = (x) => (x < 0.05 ? [255, 255, 255] : flat((x - 0.05) / 0.95, 0));
    expect(mainColours(points(more, 100, 10)).colours).toEqual(['#1e46be', '#c81e28', '#f0c81e', '#28a046']);
  });

  test('a red photo with a green corner has red in it, first, whatever suits a theme better', () => {
    expect(mainColours(points((x, y) => (x > 0.8 && y > 0.8 ? GREEN : RED))).colours).toEqual(['#c81e28', '#28a046']);
    // as in a real photo: no two points of the red are alike, while the corner is one colour
    const rose: Picture = (x, y) => (x > 0.75 && y > 0.75 ? GREEN : [120 + 130 * x, 20 + 60 * y * x, 30 + 50 * (1 - y)]);
    expect(hueOf(mainColours(points(grain(rose, 30))).colours[0]!)).toBe('red');
  });

  test('shades that look the same count as one colour', () => {
    const { colours } = mainColours(points(grain((x) => (x < 0.9 ? RED : BLUE), 24)));
    expect(colours.map(hueOf)).toEqual(['red', 'blue']);
  });
});

describe('what suits a theme', () => {
  test('at most four, each of another colour, and the ones with colour before the grey', () => {
    expect(seedsOf(points(flat)).sort()).toEqual(['#1e46be', '#28a046', '#c81e28', '#f0c81e']);
    const seeds = seedsOf(points((x) => (x < 0.8 ? [128, 128, 128] : BLUE)));
    expect(seeds).toEqual(['#1e46be']);
  });

  test('a grey photo has none, and not a blue that is not in it', () => {
    const grey: Picture = (x) => [255 * x, 255 * x, 255 * x];
    expect(seedsOf(points(grey))).toEqual([]);
    expect(mainColours(points(grey)).colours.map(hueOf)).toEqual(['grey', 'grey', 'grey', 'grey']);
  });
});

describe('of any picture', () => {
  test('what can be seen through does not count', () => {
    const half: Picture = (x) => (x < 0.7 ? [0, 0, 0, 0] : x < 0.9 ? RED : GREEN);
    expect(mainColours(points(half, 100, 10))).toEqual({ colours: ['#c81e28', '#28a046'], average: '#934932' });
    expect(seedsOf(points(half)).sort()).toEqual(['#28a046', '#c81e28']);
    // glass has a colour: only what is hardly there at all has none
    expect(mainColours(points((x) => (x < 0.5 ? [200, 30, 40, 0.4] : [40, 160, 70, 0.05]))).colours).toEqual(['#c81e28']);
  });

  test('a point counts for as much as it is solid: a red sign on what is hardly there is a red one', () => {
    const faint: Picture = (x, y) => (x < 0.17 ? ALARM : ([[0, 0, 255, 0.11], [0, 200, 0, 0.11], [255, 255, 0, 0.11], [255, 0, 255, 0.11]] as const)[Math.floor(y * 4)]!);
    const { colours, average } = mainColours(points(faint, 100, 100));
    expect(colours).toHaveLength(4);
    expect(colours[0]).toBe('#ba1a1a');
    expect(hueOf(average)).toBe('red');
    expect(seedsOf(points(faint, 100, 100))[0]).toBe('#ba1a1a');
    expect(mainColours(points((x) => (x < 0.17 ? ALARM : [255, 255, 255, 0.12]), 100, 10))).toEqual({ colours: ['#ba1a1a', '#ffffff'], average: '#d46f6f' });
    // among points that are all as solid it is the room they take, however little that is
    const as = (solid: number): Picture => (x, y) => { const [r, g, b] = flat(x, y); return [r, g, b, solid]; };
    expect(mainColours(points(as(0.4), 100, 10))).toEqual(mainColours(points(flat, 100, 10)));
    expect(seedsOf(points(as(0.4)))).toEqual(seedsOf(points(flat)));
  });

  test('of nothing there is nothing', () => {
    const nothing = points(() => [255, 0, 0, 0]);
    expect(mainColours(nothing)).toEqual({ colours: [], average: '#000000' });
    expect(seedsOf(nothing)).toEqual([]);
  });

  const photos: [string, Picture][] = [['a lake in the evening', eveningLake], ['a white beach', whiteBeach], ['a dark forest', darkForest], ['nothing but noise', grain(() => [128, 128, 128], 255)]];
  test.each(photos)('the same points give the same every time, and only plain colours: %s', (_, picture) => {
    const photo = points(grain(picture, 20));
    const [first, seeds] = [mainColours(photo), seedsOf(photo)];
    for (let again = 0; again < 5; again += 1) expect([mainColours(photo), seedsOf(photo)]).toEqual([first, seeds]);
    for (const colour of [...first.colours, first.average, ...seeds]) expect(colour).toMatch(/^#[0-9a-f]{6}$/);
    expect(first.colours.length).toBeGreaterThan(0);
    expect(new Set(first.colours).size).toBe(first.colours.length);
  });

  test.each(photos)('in pieces, with room for something else in between, the colours are the same: %s', (_, picture) => {
    const photo = points(picture);
    const work = mainColoursInPieces(photo);
    let [pieces, next] = [1, work.next()];
    for (; !next.done; next = work.next()) pieces += 1;
    expect(next.value).toEqual(mainColours(photo));
    expect(pieces).toBeGreaterThanOrEqual(4);
  });

  test('the points of a canvas are left as they are', () => {
    const { pixels, width, height } = drawn(eveningLake, 1600, 1000);
    const before = pixels.slice();
    mainColours({ data: pixels, width, height } as unknown as ImageData);
    expect(pixels).toEqual(before);
  });

  test.each(photos)('128 points wide and high are done within 60 ms: %s', (_, picture) => {
    const photo = points(grain(picture, 40));
    expect(busyFor(() => mainColours(photo), 60)).toBeLessThan(60);
    expect(busyFor(() => seedsOf(photo), 60)).toBeLessThan(60);
  });
});
