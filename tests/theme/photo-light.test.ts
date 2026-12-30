import { expect, test } from 'vitest';
import { FILE_LIMITS } from '../../src/files/limits';
import { coloursOf, contrastOf, legibility, mix, over, type Pair, type Rgba } from '../../src/theme/legible';
import { BUILT_IN, type ThemeFile } from '../../src/theme/look';
import { cardVeil, glowFor, lightFrom, lightMapOf, lightnessOf, lightText, ratioUnder, shadeFor, shownVeil, veiledGrounds, weakestVeil, type LightMap } from '../../src/theme/photo-light';
import { layerOf, pairsOn, type Under } from '../../src/theme/photo-pairs';
import { rustigExpressive } from '../../src/theme/rustig-expressive';
import { computeLook, styleOf } from '../../src/theme/styles';
import { busyFor } from '../helpers/busy-for';
import { LIGHT_SKY, WIRE, closely, darkForest, drawn, eveningLake, lightWires, plain, whiteBeach, wires, withStreak, type Paint, type Picture } from '../helpers/light-photos';

type Tokens = Record<string, string>;
const PAGE = '--page-bg';
const ALL = { x: 0, y: 0, width: 1, height: 1 };
const [rustig, , glas] = BUILT_IN as readonly ThemeFile[];
const tokensOf = (file: ThemeFile, mode: 'light' | 'dark', seed: string = rustigExpressive.color.defaultSeed): Tokens =>
  computeLook(styleOf(file), { seed, mode, density: 'comfortable' }, false);
const mapOf = (picture: Picture, width?: number, height?: number): LightMap => {
  const small = drawn(picture, width, height);
  return lightMapOf(small.pixels, small.width, small.height);
};
/** With what is found in it when it is looked at closely, every so many points of the photo. */
const closeMapOf = (picture: Picture, width?: number, height?: number, step?: number): LightMap => {
  const small = drawn(picture, width, height, 96, step);
  return lightMapOf(small.pixels, small.width, small.height, closely(picture, width, height, step));
};
/** The colours of one cell, its lightest first. */
const cell = ({ cols, cells }: LightMap, col: number, row: number): number[][] => {
  const at = (row * cols + col) * 6;
  return [[...cells.slice(at, at + 3)], [...cells.slice(at + 3, at + 6)]];
};
/** A map of colours made up here: of each cell two. */
const madeOf = (cols: number, ...colours: string[]): LightMap =>
  ({ cols, rows: colours.length / 2 / cols, cells: Uint8Array.from(colours.flatMap((colour) => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16)))) });
/** The weakest veil for the page of a theme. */
const forPage = (map: LightMap, tokens: Tokens): number | null => weakestVeil(map, tokens, pairsOn('page', tokens), PAGE);
type Grounds = (map: LightMap, tokens: Tokens, layer: string, veil: number) => readonly Rgba[];
/** What a browser draws: the colour of the layer on that of the page, together as solid as the veil is strong, over each colour of the photo. */
const inBrowser: Grounds = ({ cells }, tokens, layer, veil) => {
  const pages = coloursOf(tokens[PAGE]!, tokens)!;
  const veils = layer === PAGE ? pages : pages.flatMap((page) => coloursOf(tokens[layer]!, tokens)!.map((own) => over(own, page)));
  const photo = Array.from({ length: cells.length / 3 }, (_, at): Rgba => ({ r: cells[at * 3]! / 255, g: cells[at * 3 + 1]! / 255, b: cells[at * 3 + 2]! / 255, a: 1 }));
  return veils.flatMap((own) => photo.map((colour) => over({ ...own, a: own.a * veil / 100 }, colour)));
};
/** Whether everything reads with this veil, on every colour of the photo. */
const reads = (map: LightMap, tokens: Tokens, pairs: readonly Pair[], layer: string, veil: number, grounds: Grounds = veiledGrounds): boolean =>
  legibility(tokens, pairs, { token: layer, grounds: grounds(map, tokens, layer, veil) }).every(({ ok }) => ok);
/** The weakest veil, tried out: from the full veil down, one by one, for as long as everything reads. */
function triedOut(map: LightMap, tokens: Tokens, pairs: readonly Pair[], layer: string, grounds?: Grounds): number | null {
  let veil = 100;
  while (veil >= 0 && reads(map, tokens, pairs, layer, veil, grounds)) veil -= 1;
  return veil + 1 > 90 ? null : veil + 1;
}

test('a photo of three by two gives 24 by 16 cells, an upright one 16 by 24, a panorama fewer rows, and none more than fits', () => {
  const sizeOf = (width: number, height: number): number[] => { const { cols, rows, cells } = mapOf(plain('#336699'), width, height); return [cols, rows, cells.length]; };
  expect(sizeOf(1920, 1280)).toEqual([24, 16, 2304]);
  expect(sizeOf(1280, 1920)).toEqual([16, 24, 2304]);
  expect(sizeOf(1920, 640)).toEqual([24, 8, 1152]);
  expect(sizeOf(640, 1920)).toEqual([8, 24, 1152]);
  // four by three and square: as many cells, a little larger
  expect(sizeOf(1920, 1440)).toEqual([24, 16, 2304]);
  expect(sizeOf(1920, 1920)).toEqual([24, 16, 2304]);
  expect(sizeOf(1920, 20)).toEqual([24, 1, 144]);
});

test('of each cell the lightest and the darkest point are kept, not the average', () => {
  const pixels = new Uint8ClampedArray(96 * 64 * 4).fill(128);
  for (let at = 3; at < pixels.length; at += 4) pixels[at] = 255;
  const put = (x: number, y: number, colour: number[]): void => pixels.set([...colour, 255], (y * 96 + x) * 4);
  put(7, 5, [250, 240, 230]);
  put(4, 6, [10, 20, 30]);
  put(95, 63, [255, 255, 255]);
  const map = lightMapOf(pixels, 96, 64);
  expect(cell(map, 1, 1)).toEqual([[250, 240, 230], [10, 20, 30]]);
  expect(cell(map, 0, 0)).toEqual([[128, 128, 128], [128, 128, 128]]);
  expect(cell(map, 23, 15)).toEqual([[255, 255, 255], [128, 128, 128]]);
  // as light as the eye sees it: green is lighter than blue
  put(0, 0, [0, 200, 0]);
  put(1, 0, [0, 0, 255]);
  expect(cell(lightMapOf(pixels, 96, 64), 0, 0)).toEqual([[0, 200, 0], [0, 0, 255]]);
});

test('every point is in the map, also where the cells are no whole points', () => {
  for (const [width, height] of [[96, 72], [96, 96], [72, 96], [96, 50], [31, 7], [3, 2], [1, 1]] as const) {
    for (const at of [0, Math.floor(width * height / 2), width * height - 1]) {
      const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
      pixels.set([0, 0, 0], at * 4);
      const { cells } = lightMapOf(pixels, width, height);
      expect([width, height, at, cells.includes(0)]).toEqual([width, height, at, true]);
    }
  }
});

test('where a photo is not drawn at all it is not dark: what lies beneath it shows', () => {
  const cut: Picture = (x) => (x < 0.5 ? [0, 0, 0, 0] : [240, 240, 235]);
  const whole = mapOf(plain('#f0f0eb'));
  expect(mapOf(cut).cells).toEqual(whole.cells);
  expect(mapOf((x, y) => cut(1 - x, y)).cells).toEqual(whole.cells);
  expect(mapOf(() => [0, 0, 0, 0]).cells).toHaveLength(2304);
});

test('a photo that can be seen through somewhere says so, and one that is solid does not', () => {
  const cut = (solid: number): Picture => (x, y) => (x > 0.9 && y < 0.1 ? [240, 240, 235, solid] : [240, 240, 235]);
  expect([0, 0.5, 1].map((solid) => mapOf(cut(solid)).seeThrough ?? false)).toEqual([true, true, false]);
  // what a browser leaves of a solid edge is nothing anybody sees through
  const pixels = new Uint8ClampedArray(96 * 64 * 4).fill(253);
  expect(lightMapOf(pixels, 96, 64).seeThrough).toBeUndefined();
});

test('that it can be seen through is kept with it, in a text of its own', () => {
  const [open, solid] = [mapOf((x) => (x < 0.5 ? [0, 0, 0, 0] : [240, 240, 235])), mapOf(plain('#f0f0eb'))];
  expect(lightFrom(lightText(open))).toEqual(open);
  expect([lightFrom(lightText(open))?.seeThrough, lightFrom(lightText(solid))?.seeThrough]).toEqual([true, undefined]);
  expect(lightText(open)).not.toBe(lightText(solid));
  expect(lightText(open).length).toBeLessThanOrEqual(FILE_LIMITS.light);
  // any other mark, and more than one of them, is no map
  const bytes = atob(lightText(solid));
  expect([1, 2, 0].map((mark) => lightFrom(btoa(bytes + String.fromCharCode(mark))) !== null)).toEqual([true, false, false]);
  expect(lightFrom(btoa(`${bytes}\u0001\u0001`))).toBeNull();
});

/** How well a text stands out on a colour of a photo, 0–255, with a layer of black or white so strong over it. */
const onLaid = (text: string, layer: number, [r, g, b]: Paint, strong: number): number =>
  contrastOf(coloursOf(text, {})![0]!, mix({ r: layer, g: layer, b: layer, a: 1 }, strong, { r: r / 255, g: g / 255, b: b / 255, a: 1 }, 1 - strong));
/** Black with a white light over the photo, and white with a black shade over it. */
const [onLit, onShaded] = [(paint: Paint, light: number) => onLaid('#000000', 1, paint, light), (paint: Paint, shade: number) => onLaid('#ffffff', 0, paint, shade)];
/** Of each quarter of a cell the lightest there is in it however fine, and of each the darkest. */
const finestOf = ({ finest }: LightMap): [lightest: number[], darkest: number[]] => [0, 1].map((part) => [...finest!].filter((_, at) => at % 2 === part)) as [number[], number[]];
const cellsWith = (greys: readonly number[], grey: number): number[] => greys.flatMap((own, at) => (own === grey ? [at] : []));

test('of a photo that is looked at closely the lightest and the darkest of each quarter of a cell are kept too, however fine they are', () => {
  // in the small drawing a wire of five points is an eighth of what it is among the sky
  const [far, close] = [mapOf(wires(5, 30), 1920, 1200), closeMapOf(wires(5, 30), 1920, 1200, 2)];
  expect(Math.min(...far.cells)).toBeGreaterThan(150);
  expect(close.finest).toHaveLength(close.cols * close.rows * 4 * 2);
  expect(finestOf(close).map((greys) => [...new Set(greys)])).toEqual([[239], [39]]);
  const [farLight, light] = [mapOf(lightWires(5, 30), 1920, 1200), closeMapOf(lightWires(5, 30), 1920, 1200, 2)];
  expect(Math.max(...farLight.cells)).toBeLessThan(130);
  expect(finestOf(light).map((greys) => [...new Set(greys)])).toEqual([[239], [39]]);
  // everything else is as it is without that
  const same = drawn(wires(5, 30), 1920, 1200, 96, 2);
  expect({ ...close, finest: undefined }).toEqual({ ...lightMapOf(same.pixels, same.width, same.height), finest: undefined });
  // each quarter has its own, also where they are no whole points
  const dot = (width: number, height: number, at: number, level: number): number[][] => {
    const data = new Uint8ClampedArray(width * height * 4).fill(100);
    for (let point = 3; point < data.length; point += 4) data[point] = 255;
    data.set([level, level, level], at * 4);
    return finestOf(lightMapOf(new Uint8ClampedArray(96 * 64 * 4).fill(255), 96, 64, { data, width, height })).map((greys) => cellsWith(greys, level));
  };
  for (const [width, height] of [[960, 640], [957, 641]] as const) {
    expect([dot(width, height, 0, 10), dot(width, height, 0, 240)]).toEqual([[[], [0]], [[0], []]]);
    expect([dot(width, height, width * height - 1, 10), dot(width, height, width * height - 1, 240)]).toEqual([[[], [1535]], [[1535], []]]);
  }
  // row by row, as the cells are: the second of the third row is that of the first cell of the second row
  const second = finestOf(closeMapOf((x, y) => (x > 1 / 48 && x < 2 / 48 && y > 2 / 32 && y < 3 / 32 ? [0, 0, 0] : [255, 255, 255])));
  expect(cellsWith(second[1], 0)).toEqual([2 * 48 + 1]);
  // where nothing is drawn nothing is light and nothing is dark
  expect(finestOf(closeMapOf((x) => (x < .5 ? [0, 0, 0, 0] : [240, 240, 240]))).map((greys) => [...new Set(greys)])).toEqual([[0, 240], [255, 240]]);
});

test('dark letters get the light that the thinnest dark lines under them ask', () => {
  for (const thick of [3, 5, 8, 12]) {
    const [far, close] = [mapOf(wires(thick), 1920, 1200), closeMapOf(wires(thick), 1920, 1200, 2)];
    const glow = glowFor(close, ALL, '#000000', 7);
    expect([thick, onLit(LIGHT_SKY, glow) >= 7, onLit(WIRE, glow) >= 7]).toEqual([thick, true, true]);
    expect([thick, onLit(WIRE, glow - .02) < 7]).toEqual([thick, true]);
    expect([thick, lightnessOf(close, ALL)]).toEqual([thick, lightnessOf({ ...close, finest: undefined }, ALL)]);
    expect(Math.abs(lightnessOf(close, ALL) - lightnessOf(far, ALL))).toBeLessThan(.1);
  }
  // only where they are
  const half = closeMapOf((x, y) => (x < .5 ? wires(5)(x, y) : LIGHT_SKY), 1920, 1200, 2);
  expect(glowFor(half, { x: .6, y: 0, width: .4, height: 1 }, '#000000', 7)).toBe(0);
  expect(glowFor(half, { x: .1, y: .5, width: .2, height: .1 }, '#000000', 7)).toBeGreaterThan(.4);
});

test('white letters get the shade that the thinnest light lines under them ask, and the slats of blinds', () => {
  for (const [thick, apart] of [[3, 60], [5, 60], [8, 60], [12, 60], [5, 10], [10, 20], [16, 24]] as const) {
    const close = closeMapOf(lightWires(thick, apart), 1920, 1200, 2);
    const shade = shadeFor(close, ALL, '#ffffff', 4.5);
    expect([thick, apart, onShaded(LIGHT_SKY, shade) >= 4.5, onShaded(WIRE, shade) >= 4.5]).toEqual([thick, apart, true, true]);
    expect([thick, apart, onShaded(LIGHT_SKY, shade - .02) < 4.5]).toEqual([thick, apart, true]);
  }
  // only where they are
  const half = closeMapOf((x, y) => (x < .5 ? lightWires(5)(x, y) : WIRE), 1920, 1200, 2);
  expect(shadeFor(half, { x: .6, y: 0, width: .4, height: 1 }, '#ffffff', 4.5)).toBe(0);
  expect(shadeFor(half, { x: .1, y: .5, width: .2, height: .1 }, '#ffffff', 4.5)).toBeGreaterThan(.4);
  // nor what lies beside a text in the cell where it ends: the edge of something light, three points of it
  const edge = closeMapOf((x) => (x * 1920 < 24 * 20 - 3 ? [38, 40, 44] : [232, 240, 247]), 1920, 1200, 1);
  expect([.228, .245].map((end) => shadeFor(edge, { ...ALL, width: end }, '#ffffff', 4.5) > .4)).toEqual([false, true]);
  // what is light asks no more than it did when everything of it could be seen from far as well, and what is not drawn asks nothing
  for (const picture of [whiteBeach, plain('#c86432')]) {
    const close = closeMapOf(picture);
    expect(shadeFor(close, ALL, '#ffffff', 4.5) - shadeFor({ ...close, finest: undefined }, ALL, '#ffffff', 4.5)).toBeLessThan(.02);
  }
  const cut = closeMapOf((x) => (x < .5 ? [0, 0, 0, 0] : [60, 60, 60]));
  expect([shadeFor(cut, { ...ALL, width: .4 }, '#ffffff', 4.5), glowFor(closeMapOf((x) => (x < .5 ? [0, 0, 0, 0] : [240, 240, 240])), { ...ALL, width: .4 }, '#000000', 7)]).toEqual([0, 0]);
});

test('no veil lets a thin line take a word away, and what a photo asks that has none stays what it was', () => {
  const least = (map: LightMap, tokens: Tokens, under: Under): number => weakestVeil(map, tokens, pairsOn(under, tokens), layerOf(under))!;
  /** What the text that is worst off has left on this colour under the veil that is drawn there. */
  const worst = (line: Paint, tokens: Tokens, under: Under, veil: number): number =>
    ratioUnder({ cols: 1, rows: 1, cells: Uint8Array.from([...line, ...line] as number[]) }, tokens, pairsOn(under, tokens), layerOf(under), veil);
  const LINES = [closeMapOf(wires(5), 1920, 1200, 2), closeMapOf(lightWires(5), 1920, 1200, 2)] as const;
  const PLAIN = [eveningLake, whiteBeach, darkForest, withStreak(eveningLake), plain('#668899')].map((picture) => closeMapOf(picture));
  for (const file of BUILT_IN) {
    for (const mode of ['light', 'dark'] as const) {
      const tokens = tokensOf(file, mode);
      for (const under of ['page', 'section', 'card', 'card-lit'] as const) {
        const at = [file.name, mode, under];
        for (const map of LINES) {
          const drawnVeil = under.startsWith('card') ? cardVeil(least(map, tokens, under)) : shownVeil(undefined, least(map, tokens, under));
          expect([...at, [LIGHT_SKY, WIRE].every((colour) => worst(colour, tokens, under, drawnVeil) >= 3)]).toEqual([...at, true]);
        }
        for (const map of PLAIN) expect([...at, least(map, tokens, under)]).toEqual([...at, least({ ...map, finest: undefined }, tokens, under)]);
      }
    }
  }
}, 20_000);

test('what is kept of the finest are greys: one that is never darker than its colour, whatever shade is laid over both, and one that is never lighter, whatever light', () => {
  const one = (paint: Paint): number[] => {
    const [lightest, darkest] = finestOf(lightMapOf(new Uint8ClampedArray(4).fill(255), 1, 1, { data: Uint8ClampedArray.from([...paint, 255]), width: 1, height: 1 }));
    return [lightest[0]!, darkest[0]!];
  };
  const steps = [0, 7, 51, 102, 153, 204, 255];
  for (const paint of steps.flatMap((r) => steps.flatMap((g) => steps.map((b): Paint => [r, g, b])))) {
    const [light, dark] = one(paint).map((grey): Paint => [grey, grey, grey]) as [Paint, Paint];
    for (const strong of [0, .2, .5, .8]) {
      expect([paint, onLit(dark, strong) <= onLit(paint, strong) + 1e-9]).toEqual([paint, true]);
      expect([paint, strong, onShaded(light, strong) <= onShaded(paint, strong) + 1e-9]).toEqual([paint, strong, true]);
    }
    // and no more than one step off
    if (light[0] > 0) expect([paint, onShaded([light[0] - 1, light[0] - 1, light[0] - 1], 0) > onShaded(paint, 0)]).toEqual([paint, true]);
  }
  for (const level of [0, 1, 128, 180, 254, 255]) expect(one([level, level, level])).toEqual([level, level]);
});

test('that is kept with it too, with or without that it can be seen through', () => {
  const [close, open] = [closeMapOf(eveningLake), closeMapOf((x) => (x < .5 ? [0, 0, 0, 0] : [240, 240, 235]))];
  for (const map of [close, open, closeMapOf(eveningLake, 1280, 1920), closeMapOf(whiteBeach, 1920, 500), lightMapOf(new Uint8ClampedArray(4).fill(9), 1, 1, { data: new Uint8ClampedArray(4).fill(9), width: 1, height: 1 })]) {
    expect(map.finest).toHaveLength(map.cols * map.rows * 4 * 2);
    expect(lightFrom(lightText(map))).toEqual(map);
    expect(lightText(map).length).toBeLessThanOrEqual(FILE_LIMITS.light);
  }
  expect([open.seeThrough, close.seeThrough]).toEqual([true, undefined]);
  // more there is not in any map
  expect(lightText(close)).toHaveLength(7172);
  // one that is cut off, or has more than its cells, is no map; nor is one with only one of the two for each place, or with both of each whole cell
  const bytes = atob(lightText(close));
  for (const wrong of [bytes.slice(0, -1), bytes.slice(0, 2 + 384 * 6 + 1), bytes.slice(0, 2 + 384 * 6 + 1 + 1536), bytes.slice(0, 2 + 384 * 6 + 1 + 768), `${bytes}a`]) expect(lightFrom(btoa(wrong))).toBeNull();
});

test('how light a part of a photo looks is the middle of what is kept of it', () => {
  const map = madeOf(4, '#ffffff', '#ffffff', '#ffffff', '#000000', '#000000', '#000000', '#00ff00', '#0000ff');
  const at = (x: number, width: number): number => lightnessOf(map, { x, y: 0, width, height: 1 });
  for (const [x, width, light] of [[0, 0.2, 1], [0.3, 0.1, 0.5], [0.5, 0.2, 0]] as const) expect(at(x, width)).toBeCloseTo(light, 9);
  expect(at(0, 0.7)).toBeCloseTo(0.5, 9);
  // green is lighter than blue
  expect(at(0.8, 0.2)).toBeCloseTo((0.7152 + 0.0722) / 2, 9);
  expect(lightnessOf(mapOf(plain('#808080')), ALL)).toBeCloseTo(128 / 255, 9);
});

test('as text and back a map is the same, and it fits where it is kept', () => {
  const sizes: [Picture, number?, number?][] = [[eveningLake], [eveningLake, 1280, 1920], [whiteBeach, 1920, 500], [plain('#000000'), 20, 20]];
  for (const own of sizes) for (const map of [mapOf(...own), closeMapOf(...own)]) expect(lightFrom(lightText(map))).toEqual(map);
  const [text, most] = [lightText(mapOf(eveningLake)), lightText(closeMapOf(eveningLake))];
  for (const one of [text, most]) expect(one).toMatch(/^[A-Za-z0-9+/]+=*$/);
  expect([text.length, most.length]).toEqual([3076, 7172]);
  expect(most.length).toBeLessThanOrEqual(FILE_LIMITS.light);
});

test('a text that is cut off, too long or no map at all gives none', () => {
  const text = lightText(mapOf(eveningLake));
  for (const wrong of [null, '', text.slice(0, -1), text.slice(0, -4), text.slice(0, 40), `${text}AAAA`, `${text}\n`, ` ${text}`, text + text, text.replace(/^.{4}/, 'é$&'), 'AAAA', btoa(String.fromCharCode(0, 0)), btoa(String.fromCharCode(24, 0)),
    // more cells than a map has
    btoa(String.fromCharCode(24, 17, ...new Uint8Array(24 * 17 * 6))), 'A'.repeat(100_000)]) expect(lightFrom(wrong)).toBeNull();
});

test('text on a photo reads from the weakest veil on, on each spot, in light and in dark, for every built-in style and base colour', () => {
  const photos = { lake: mapOf(eveningLake), beach: mapOf(whiteBeach), forest: mapOf(darkForest), streak: mapOf(withStreak(darkForest)) };
  for (const file of BUILT_IN) {
    for (const mode of ['light', 'dark'] as const) {
      for (const seed of ['#3b6939', '#a6422a']) {
        const tokens = tokensOf(file, mode, seed);
        const pairs = pairsOn('page', tokens);
        for (const [name, map] of Object.entries(photos)) {
          const least = weakestVeil(map, tokens, pairs, PAGE);
          // what the strongest veil leaves hard to read is said to be so
          const tried = least === null ? [90] : [least - 1, least, Math.round((least + 90) / 2), 90].filter((veil) => veil >= 0);
          expect([file.id, mode, seed, name, least, tried.map((veil) => reads(map, tokens, pairs, PAGE, veil))]).toEqual([file.id, mode, seed, name, least, tried.map((veil) => least !== null && veil >= least)]);
        }
      }
    }
  }
});

test('an evening lake in the dark asks for about two thirds, and light and dark ask for something else', () => {
  const lake = mapOf(eveningLake, 1920, 1200);
  const tokens = tokensOf(rustig!, 'dark');
  const greeting = weakestVeil(lake, tokens, pairsOn('page', tokens).filter(({ id }) => id === 'page'), PAGE)!;
  expect(greeting).toBeGreaterThanOrEqual(62);
  expect(greeting).toBeLessThanOrEqual(70);
  // the quieter texts of the rail and the header ask for a little more
  const dark = forPage(lake, tokens)!;
  expect(dark).toBeGreaterThan(greeting);
  expect(dark).toBeLessThanOrEqual(76);
  expect(forPage(lake, tokensOf(rustig!, 'light'))).not.toBe(dark);
});

test('a bright streak of 24 points on a dark photo of 1920 asks for a clearly stronger veil', () => {
  const tokens = tokensOf(rustig!, 'dark');
  const without = forPage(mapOf(darkForest), tokens)!;
  expect(without).toBeLessThan(20);
  for (const height of [1280, 1270, 1290]) expect([height, forPage(mapOf(withStreak(darkForest, 24, height), 1920, height), tokens)! > without + 40]).toEqual([height, true]);
});

test('a white beach in the dark and a dark forest in the light ask for a strong one, the other way round for next to none', () => {
  const [light, dark] = [tokensOf(rustig!, 'light'), tokensOf(rustig!, 'dark')];
  expect(forPage(mapOf(whiteBeach), dark)).toBeGreaterThan(65);
  expect(forPage(mapOf(darkForest), light)).toBeGreaterThan(65);
  expect(forPage(mapOf(plain('#ffffff')), light)).toBe(0);
  expect(forPage(mapOf(plain('#000000')), dark)).toBe(0);
});

test('through a section and a tile that can be seen through the photo counts too; behind a solid one it does not', () => {
  const beach = mapOf(whiteBeach);
  const onTile = (tokens: Tokens): number | null => weakestVeil(beach, tokens, pairsOn('page', tokens).filter(({ stack }) => stack[0] === '--tile-bg'), PAGE);
  expect(onTile(tokensOf(rustig!, 'dark'))).toBe(0);
  expect(onTile(tokensOf(glas!, 'dark'))).toBeGreaterThan(20);
});

test('light text on a photo that is lighter still reads without a veil and not halfway: that is no veil that reads', () => {
  const tokens = { [PAGE]: '#000000', '--fg': '#777777' };
  const pairs: Pair[] = [{ id: 'grey', fg: '--fg', stack: [PAGE], min: 3 }];
  const white = madeOf(1, '#ffffff', '#ffffff');
  const at = (veil: number): boolean => reads(white, tokens, pairs, PAGE, veil);
  expect([at(0), at(50)]).toEqual([true, false]);
  const least = weakestVeil(white, tokens, pairs, PAGE)!;
  expect(least).toBeGreaterThan(50);
  expect([at(least - 1), at(least), at(90)]).toEqual([false, true, true]);
  // how well a text stands out is only counted on the side it is on without a photo
  expect(ratioUnder(white, tokens, pairs, PAGE, 0)).toBe(1);
});

test('dark text can read with a weaker and a stronger veil and not in between: only the stronger one counts', () => {
  // green and a light pink are both light enough, what they give together is not
  const tokens = { [PAGE]: '#ffbeff', '--fg': '#3c3c3c' };
  const pairs: Pair[] = [{ id: 'dark', fg: '--fg', stack: [PAGE], min: 7 }];
  const green = madeOf(1, '#00ff00', '#00ff00');
  const tried = Array.from({ length: 101 }, (_, veil) => reads(green, tokens, pairs, PAGE, veil));
  expect(tried[0]).toBe(true);
  expect(tried.lastIndexOf(false)).toBeGreaterThan(0);
  expect(weakestVeil(green, tokens, pairs, PAGE)).toBe(tried.lastIndexOf(false) + 1);
});

test('the outcome is the one that trying every veil gives, for any colours: see-through layers and see-through text with them', () => {
  // the same numbers every time
  let seed = 11;
  const next = (below: number): number => { seed = (seed * 48271) % 2147483647; return seed % below; };
  const colour = (): string => `#${Array.from({ length: 3 }, () => next(256).toString(16).padStart(2, '0')).join('')}`;
  const thin = (): string => `color-mix(in srgb, ${colour()} ${10 + next(85)}%, transparent)`;
  const found = { none: 0, some: 0, never: 0 };
  for (let round = 0; round < 700; round += 1) {
    const gradient = `linear-gradient(90deg, ${colour()}, ${colour()} 40%, ${colour()})`;
    const dark = next(2) === 0;
    const tokens: Tokens = {
      [PAGE]: next(4) === 0 ? gradient : dark ? '#1d211b' : '#ecefe6', '--card': next(3) === 0 ? colour() : thin(), '--tile': thin(),
      '--fg': next(3) === 0 ? colour() : dark ? '#dfe5dc' : '#22281f', '--soft': `color-mix(in srgb, ${dark ? '#f2f6ef' : '#10140f'} ${60 + next(40)}%, transparent)`,
    };
    const all: Pair[] = [
      { id: 'a', fg: '--fg', stack: [PAGE], min: 4.5 }, { id: 'b', fg: '--fg', stack: ['--card', PAGE], min: 3 }, { id: 'c', fg: '--fg', stack: ['--tile', '--card', PAGE], min: 4.5 },
      { id: 'd', fg: '--soft', stack: [PAGE], min: 4.5 }, { id: 'e', fg: '--soft', stack: ['--tile', PAGE], min: 3, current: '--fg' },
    ];
    const good = new Set(legibility(tokens, all).filter(({ ok }) => ok).map(({ id }) => id));
    const pairs = all.filter(({ id }) => good.has(id));
    if (pairs.length === 0) continue;
    const map = madeOf(2, ...Array.from({ length: 8 }, colour));
    const least = weakestVeil(map, tokens, pairs, PAGE);
    expect([round, least]).toEqual([round, triedOut(map, tokens, pairs, PAGE)]);
    found[least === null ? 'never' : least === 0 ? 'none' : 'some'] += 1;
  }
  expect(Math.min(...Object.values(found))).toBeGreaterThan(10);
}, 60_000);

test('where the strongest veil is not enough, there is none', () => {
  const tokens = { [PAGE]: '#4a4a4a', '--fg': '#dddddd' };
  const pairs: Pair[] = [{ id: 'fg', fg: '--fg', stack: [PAGE], min: 6.4 }];
  expect(legibility(tokens, pairs)[0]!.ok).toBe(true);
  expect(weakestVeil(madeOf(1, '#ffffff', '#ffffff'), tokens, pairs, PAGE)).toBeNull();
  expect(weakestVeil(madeOf(1, '#000000', '#000000'), tokens, pairs, PAGE)).toBe(0);
});

test('a text made of the colour of the text around it is measured in that colour', () => {
  const tokens = { '--page-bg': '#101418', '--fg': '#ffffff', '--quiet': 'color-mix(in srgb, currentColor 72%, transparent)', '--said': 'color-mix(in srgb, #ffffff 72%, transparent)' };
  const veil = (fg: string, current?: string): number | null => weakestVeil(mapOf(eveningLake), tokens, [{ id: 'a', fg, stack: [PAGE], min: 4.5, ...(current ? { current } : {}) }], PAGE);
  expect(veil('--said')).toBeGreaterThan(veil('--fg')!);
  expect([veil('--quiet', '--fg'), veil('--quiet')]).toEqual([veil('--said'), null]);
});

test('a page or a text whose colour cannot be told, and a page nothing reads on, get the strongest veil', () => {
  const tokens = tokensOf(rustig!, 'dark');
  const map = mapOf(plain('#000000'));
  const picture = { ...tokens, [PAGE]: 'url("data:image/png;base64,AAAA")' };
  expect(forPage(map, picture)).toBeNull();
  expect(veiledGrounds(map, picture, PAGE, 50)).toEqual([]);
  expect(weakestVeil(map, { ...tokens, '--page-fg': 'url(x)' }, pairsOn('page', tokens), PAGE)).toBeNull();
  expect(weakestVeil(map, tokens, [], PAGE)).toBeNull();
  // a gradient without a colour is none
  const nothing = { ...tokens, [PAGE]: 'linear-gradient(90deg)' };
  expect([forPage(map, nothing), ratioUnder(map, nothing, pairsOn('page', tokens), PAGE, 50)]).toEqual([null, 1]);
  expect(ratioUnder(map, picture, pairsOn('page', tokens), PAGE, 50)).toBe(1);
  // the same grey on itself: nothing reads, so there is no text that stands out either
  const grey = { [PAGE]: '#808080', '--page-fg': '#808080' };
  expect(pairsOn('page', grey)).toEqual([]);
  expect([forPage(map, grey), ratioUnder(map, grey, pairsOn('page', grey), PAGE, 50)]).toEqual([null, 1]);
});

test('a layer that can be seen through veils with its colour on the page: at its full strength nothing of the photo is left', () => {
  const tokens = tokensOf(glas!, 'dark');
  const map = mapOf(whiteBeach);
  const covered = veiledGrounds(map, tokens, '--section-bg', 100);
  // one for each colour of the page under it
  expect(covered).toHaveLength(3);
  for (const { a } of covered) expect(a).toBe(1);
  const pairs = pairsOn('page', tokens).filter(({ stack }) => stack[0] === '--section-bg');
  expect(pairs.length).toBeGreaterThan(0);
  const least = weakestVeil(map, tokens, pairs, '--section-bg')!;
  expect(least).toBe(triedOut(map, tokens, pairs, '--section-bg'));
  expect(least).toBeGreaterThan(50);
  // a colour of its own veils as it is
  expect(veiledGrounds(map, tokensOf(rustig!, 'dark'), PAGE, 100)).toHaveLength(1);
});

test('a page that can be seen through lets the photo through its veil, and even the full veil does not cover it', () => {
  const black = madeOf(1, '#000000', '#000000');
  const drawnOver = (tokens: Tokens, layer: string, veil: number): number[] => veiledGrounds(black, tokens, layer, veil).map(({ r, a }) => { expect(a).toBeCloseTo(1); return Math.round(r * 1000) / 1000; });
  const half = { [PAGE]: 'color-mix(in srgb, #ffffff 50%, transparent)', '--section-bg': 'color-mix(in srgb, #ffffff 40%, transparent)' };
  expect([0, 50, 90, 100].map((veil) => drawnOver(half, PAGE, veil))).toEqual([[0], [0.25], [0.45], [0.5]]);
  expect([0, 50, 100].map((veil) => drawnOver(half, '--section-bg', veil))).toEqual([[0], [0.35], [0.7]]);
  expect(drawnOver({ [PAGE]: 'transparent' }, PAGE, 90)).toEqual([0]);
  expect(drawnOver({ ...half, [PAGE]: '#ffffff' }, '--section-bg', 90)).toEqual([0.9]);
});

test('the more a page can be seen through, the stronger its veil has to be, until none is enough', () => {
  const plainPage = tokensOf(rustig!, 'light');
  const map = mapOf(darkForest);
  const pairs = pairsOn('page', plainPage).filter(({ stack, min }) => stack.length === 1 && min === 4.5);
  const page = (solid: number): Tokens => ({ ...plainPage, '--solid': plainPage[PAGE]!, [PAGE]: `color-mix(in srgb, var(--solid) ${solid}%, transparent)` });
  const onPage = (tokens: Tokens): number | null => weakestVeil(map, tokens, pairs, PAGE);
  const solid = onPage(plainPage)!;
  const thinner = onPage(page(90))!;
  expect(thinner).toBeGreaterThan(solid + 4);
  expect(thinner).toBe(triedOut(map, page(90), pairs, PAGE, inBrowser));
  expect(ratioUnder(map, page(90), pairs, PAGE, thinner)).toBeGreaterThanOrEqual(4.5);
  expect(ratioUnder(map, page(90), pairs, PAGE, thinner - 1)).toBeLessThan(4.5);
  // without a photo each of these reads, and no theme is told that it does not
  for (const share of [80, 50, 0]) {
    const tokens = page(share);
    expect(legibility(tokens, pairs).every(({ ok }) => ok)).toBe(true);
    expect([share, onPage(tokens), ratioUnder(map, tokens, pairs, PAGE, 90) < 4.5]).toEqual([share, null, true]);
  }
  // 'transparent' as somebody writes it; on a light photo its texts read as they are
  const clear = { ...plainPage, [PAGE]: 'transparent' };
  expect([onPage(clear), weakestVeil(mapOf(plain('#ffffff')), clear, pairs, PAGE)]).toEqual([null, 0]);
});

test('a section on a page that can be seen through veils with both together, and is measured so', () => {
  const tokens = tokensOf(glas!, 'light');
  const map = mapOf(darkForest);
  const pairs = pairsOn('page', tokens).filter(({ stack }) => stack[0] === '--section-bg');
  const onSection = (page: string): number | null => {
    const own = { ...tokens, [PAGE]: page };
    const least = weakestVeil(map, own, pairs, '--section-bg');
    expect([page, least]).toEqual([page, triedOut(map, own, pairs, '--section-bg', inBrowser)]);
    return least;
  };
  expect(onSection('color-mix(in srgb, #eef2f6 85%, transparent)')).toBeGreaterThan(onSection('#eef2f6')!);
  // the colour of this section alone covers less than half
  expect(onSection('transparent')).toBeNull();
});

test('for any page that can be seen through the outcome is the one that trying every veil gives', () => {
  let seed = 23;
  const next = (below: number): number => { seed = (seed * 48271) % 2147483647; return seed % below; };
  const near = (from: number): string => `#${Array.from({ length: 3 }, () => (from + next(40)).toString(16).padStart(2, '0')).join('')}`;
  const found = { none: 0, some: 0, never: 0 };
  for (let round = 0; round < 300; round += 1) {
    const dark = next(2) === 0;
    const colour = (): string => `color-mix(in srgb, ${near(dark ? 0 : 215)} ${40 + next(61)}%, transparent)`;
    const tokens: Tokens = { [PAGE]: next(4) === 0 ? `linear-gradient(90deg, ${colour()}, ${colour()})` : colour(), '--card': colour(), '--fg': near(dark ? 215 : 0) };
    const all: Pair[] = [{ id: 'a', fg: '--fg', stack: [PAGE], min: 4.5 }, { id: 'b', fg: '--fg', stack: ['--card', PAGE], min: 4.5 }];
    const good = new Set(legibility(tokens, all).filter(({ ok }) => ok).map(({ id }) => id));
    const map = madeOf(2, ...Array.from({ length: 8 }, () => near(next(216))));
    for (const layer of [PAGE, '--card']) {
      const pairs = all.filter(({ id, stack }) => good.has(id) && stack.includes(layer));
      if (pairs.length === 0) continue;
      const least = weakestVeil(map, tokens, pairs, layer);
      expect([round, layer, least]).toEqual([round, layer, triedOut(map, tokens, pairs, layer, inBrowser)]);
      found[least === null ? 'never' : least === 0 ? 'none' : 'some'] += 1;
    }
  }
  expect(Math.min(...Object.values(found))).toBeGreaterThan(20);
}, 60_000);

test('how well a text stands out at its worst goes up with the veil, and is enough from the weakest one on', () => {
  const tokens = tokensOf(rustig!, 'dark');
  const map = mapOf(eveningLake);
  const pairs = pairsOn('page', tokens).filter(({ min }) => min === 4.5);
  const least = weakestVeil(map, tokens, pairs, PAGE)!;
  const at = (veil: number): number => ratioUnder(map, tokens, pairs, PAGE, veil);
  expect(at(least)).toBeGreaterThanOrEqual(4.5);
  expect(at(least - 1)).toBeLessThan(4.5);
  expect(at(80)).toBeGreaterThan(at(least));
  // only what the photo shows through to: here what lies straight on the page
  expect(at(100)).toBeCloseTo(Math.min(...legibility(tokens, pairs.filter(({ stack }) => stack.length === 1)).map(({ ratio }) => ratio)), 1);
  const solid = pairs.filter(({ id }) => id === 'tile');
  expect([solid.length, ratioUnder(map, tokens, solid, PAGE, 0)]).toEqual([1, 21]);
});

test('the colours that show through a veil are all of them, or only the lightest and the darkest', () => {
  const tokens = { [PAGE]: '#000000' };
  const map = madeOf(2, '#ffffff', '#808080', '#c0c0c0', '#404040', '#ffffff', '#202020', '#a0a0a0', '#606060');
  const greys = (grounds: readonly Rgba[]): number[] => grounds.map(({ r }) => Math.round(r * 255)).sort((a, b) => a - b);
  // the same colour twice is one
  expect(greys(veiledGrounds(map, tokens, PAGE, 0))).toEqual([32, 64, 96, 128, 160, 192, 255]);
  expect(greys(veiledGrounds(map, tokens, PAGE, 0, 4))).toEqual([32, 64, 192, 255]);
  expect(greys(veiledGrounds(map, tokens, PAGE, 50, 2))).toEqual([16, 128]);
  expect(veiledGrounds(mapOf(eveningLake), tokensOf(glas!, 'light'), PAGE, 40, 16)).toHaveLength(16);
});

test('the shade for white text on a photo is none on black, and on white just enough', () => {
  const white: Rgba = { r: 1, g: 1, b: 1, a: 1 };
  const on = (shade: number): number => contrastOf(white, mix({ r: 0, g: 0, b: 0, a: 1 }, shade * 100, white, 100 - shade * 100));
  expect(shadeFor(madeOf(1, '#000000', '#000000'), ALL, '#ffffff', 4.5)).toBe(0);
  const shade = shadeFor(madeOf(1, '#ffffff', '#ffffff'), ALL, '#ffffff', 4.5);
  expect(on(shade)).toBeGreaterThanOrEqual(4.5);
  expect(on(shade - 0.01)).toBeLessThan(4.5);
  // a text that no shade can help, or whose colour cannot be told: all of it
  expect(shadeFor(madeOf(1, '#ffffff', '#ffffff'), ALL, '#222222', 4.5)).toBe(1);
  expect(shadeFor(madeOf(1, '#ffffff', '#ffffff'), ALL, 'url(x)', 4.5)).toBe(1);
});

test('the shade looks at the cells the text touches, and at the lightest spot in them', () => {
  // black at the left, white at the right, and a white spot in the black
  const map = madeOf(4, '#000000', '#000000', '#000000', '#000000', '#ffffff', '#000000', '#ffffff', '#ffffff');
  const at = (x: number, width: number): number => shadeFor(map, { x, y: 0, width, height: 1 }, '#ffffff', 4.5);
  expect(at(0, 0.5)).toBe(0);
  expect(at(0, 0.51)).toBe(at(0.75, 0.25));
  expect(at(0.5, 0.1)).toBeGreaterThan(0.4);
  // a place of no size, on the edge or half beside the photo
  expect(at(0.2, 0)).toBe(0);
  expect(at(1, 0)).toBeGreaterThan(0.4);
  expect(at(0.9, 3)).toBeGreaterThan(0.4);
  expect(at(-1, 1.2)).toBe(0);
});

test('the light for dark text on a photo is none on white, and on black just enough', () => {
  const black: Rgba = { r: 0, g: 0, b: 0, a: 1 };
  const on = (glow: number): number => contrastOf(black, mix({ r: 1, g: 1, b: 1, a: 1 }, glow * 100, black, 100 - glow * 100));
  expect(glowFor(madeOf(1, '#ffffff', '#ffffff'), ALL, '#000000', 7)).toBe(0);
  const glow = glowFor(madeOf(1, '#000000', '#000000'), ALL, '#000000', 7);
  expect(on(glow)).toBeGreaterThanOrEqual(7);
  expect(on(glow - 0.01)).toBeLessThan(7);
  // a text that no light can help, or whose colour cannot be told: all of it
  expect(glowFor(madeOf(1, '#000000', '#000000'), ALL, '#dddddd', 4.5)).toBe(1);
  expect(glowFor(madeOf(1, '#ffffff', '#ffffff'), ALL, 'url(x)', 4.5)).toBe(1);
});

test('that light looks at the cells the text touches, and at the darkest spot in them', () => {
  // white at the left, black at the right, and a black spot in the white
  const map = madeOf(4, '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#000000', '#000000', '#000000');
  const at = (x: number, width: number): number => glowFor(map, { x, y: 0, width, height: 1 }, '#000000', 4.5);
  expect(at(0, 0.5)).toBe(0);
  expect(at(0, 0.51)).toBe(at(0.75, 0.25));
  expect(at(0.5, 0.1)).toBeGreaterThan(0.4);
});

test('what is drawn is what somebody chose, else a little more than measured, and the most where that is not known or not enough', () => {
  expect([62, 88, null, undefined].map((least) => shownVeil(undefined, least))).toEqual([66, 90, 90, 90]);
  for (const least of [62, 88, null, undefined]) expect([0, 12, 90].map((chosen) => shownVeil(chosen, least))).toEqual([0, 12, 90]);
});

test('on the card of a room nobody chooses it, and it stays a little closer to what was measured', () => {
  expect([0, 62, 87, 88, null, undefined].map(cardVeil)).toEqual([3, 65, 90, 90, 90, 90]);
});

test('making a map and measuring a photo stay under ten milliseconds each', () => {
  const quickest = (work: () => unknown): number => busyFor(work, 10, 12);
  const [wide, square] = [drawn(eveningLake), drawn(eveningLake, 1920, 1920)];
  for (const { pixels, width, height } of [wide, square]) expect(quickest(() => lightMapOf(pixels, width, height))).toBeLessThan(10);
  // looked at closely too, once for a photo and while somebody waits for it all the same: a few times as long
  const near = closely(plain('#8090a0'), 1920, 1920, 2);
  expect(busyFor(() => lightMapOf(square.pixels, square.width, square.height, near), 40, 12)).toBeLessThan(40);
  // a photo with every colour there is, where most of them have to be looked at
  let seed = 5;
  const noise = lightMapOf(Uint8ClampedArray.from({ length: 96 * 64 * 4 }, () => { seed = (seed * 48271) % 2147483647; return seed % 256; }), 96, 64);
  for (const map of [mapOf(eveningLake), mapOf(whiteBeach), mapOf(darkForest), noise]) {
    for (const file of [rustig!, glas!]) {
      for (const mode of ['light', 'dark'] as const) {
        const tokens = tokensOf(file, mode);
        const pairs = pairsOn('page', tokens);
        expect([file.id, mode, quickest(() => weakestVeil(map, tokens, pairs, PAGE)) < 10]).toEqual([file.id, mode, true]);
        expect([file.id, mode, quickest(() => ratioUnder(map, tokens, pairs, PAGE, 60)) < 10]).toEqual([file.id, mode, true]);
      }
    }
  }
});
