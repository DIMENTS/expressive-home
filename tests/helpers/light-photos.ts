// Photos made out of code, as a canvas draws them small: what the light of a photo is measured on.

/** Red, green and blue, 0–255, and how solid it is, 0–1; solid when nothing is said of it. */
export type Paint = readonly [number, number, number, number?];
/** What a photo shows at a point, both from 0 to 1. */
export type Picture = (x: number, y: number) => Paint;
export interface Drawn { pixels: Uint8ClampedArray; width: number; height: number }

const hex = (colour: string): Paint => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16)) as unknown as Paint;
const between = (a: Paint, b: Paint, part: number): Paint => [0, 1, 2].map((k) => a[k]! + (b[k]! - a[k]!) * part) as unknown as Paint;

/** The colour of a gradient, given as places from 0 to 1 with their colours. */
function along(stops: readonly (readonly [number, string])[], at: number): Paint {
  const next = stops.findIndex(([place]) => place >= at);
  if (next <= 0) return hex(stops.at(next)![1]);
  const [[from, a], [to, b]] = [stops[next - 1]!, stops[next]!];
  return between(hex(a), hex(b), (at - from) / (to - from));
}

/** One colour everywhere. */
export const plain = (colour: string): Picture => () => hex(colour);

/** A picture with a bright streak across it, so many points of the photo high, a third from the top. */
export const withStreak = (picture: Picture, points = 24, height = 1280, colour = '#fff6dc'): Picture =>
  (x, y) => (y * height >= height / 3 && y * height < height / 3 + points ? hex(colour) : picture(x, y));

const SKY = [[0, '#182447'], [0.38, '#4a3f6e'], [0.72, '#c9706a'], [0.9, '#efa36a'], [1, '#f7cf8c']] as const;
const WATER = [[0, '#d99a78'], [0.12, '#a26a74'], [0.5, '#3d3456'], [1, '#1c1a30']] as const;
/** How much of the sun lies over the sky, by how far away it is. */
const sunAt = (far: number): number => (far < 0.05 ? 0.85 : far < 0.3 ? 0.85 - (far - 0.05) * 2.4 : Math.max(0, 0.25 - (far - 0.3) * 0.36));
/** A row of hills: how high it comes at a place, for a photo of 1600 by 1000. */
const hills = (base: number, height: number, often: number, start: number) => (x: number): number =>
  (base - height * (0.55 * Math.sin(x * 1600 * often + start) + 0.3 * Math.sin(x * 1600 * often * 2.3 + start * 1.7) + 0.15 * Math.sin(x * 1600 * often * 5.1 + start * 0.3))) / 1000;
const HILLS = [[hills(604, 24, 0.011, 0.7), '#3a2d4c'], [hills(594, 46, 0.006, 3.4), '#553f63'], [hills(570, 70, 0.004, 1.2), '#7a5a7c']] as const;
/** A lake in the evening, 1600 by 1000: a dark sky that glows at the horizon, a sun low behind the hills, and a dark shore. */
export const eveningLake: Picture = (x, y) => {
  if (y > 0.74 && x < 0.42 * Math.sqrt((y - 0.74) / 0.26)) return hex('#16131f');
  if (y > 0.604) return along(WATER, (y - 0.604) / 0.396);
  const hill = HILLS.find(([top]) => y > top(x));
  if (hill) return hex(hill[1]);
  return between(along(SKY, y / 0.6), hex('#ffd696'), sunAt(Math.hypot((x - 0.66) * 1600, (y - 0.58) * 1000) / 672));
};

/** A white beach at noon: a light sky, a strip of sea, and sand. */
export const whiteBeach: Picture = (_x, y) => (y < 0.45 ? along([[0, '#9cc9ee'], [1, '#eaf5fc']], y / 0.45) : y < 0.55 ? hex('#6fb4c4') : along([[0, '#fbf6ea'], [1, '#f1e6cf']], (y - 0.55) / 0.45));

/** A dark forest with a little light in it. */
export const darkForest: Picture = (x, y) => (Math.sin(x * 40) + Math.sin(y * 23) > 1.6 ? hex('#31402c') : along([[0, '#0b120d'], [1, '#182319']], y));

const LONGEST = 96;
const STEP = 4;
/**
 * A photo so many points wide and high, drawn with its longest side 96, or as long as is said: every point is the average of
 * a block of it. `step`: of how many points of the photo, across and down, one is looked at.
 */
export function drawn(picture: Picture, width = 1920, height = 1280, longest = LONGEST, step = STEP): Drawn {
  const scale = Math.max(width, height) / longest;
  const [cols, rows] = [Math.max(1, Math.round(width / scale)), Math.max(1, Math.round(height / scale))];
  const pixels = new Uint8ClampedArray(cols * rows * 4);
  for (let at = 0; at < cols * rows; at += 1) {
    const [left, top] = [at % cols, Math.floor(at / cols)];
    const sum = [0, 0, 0, 0];
    let count = 0;
    for (let y = top * scale + step / 2; y < (top + 1) * scale; y += step) {
      for (let x = left * scale + step / 2; x < (left + 1) * scale; x += step) {
        const [r, g, b, a = 1] = picture(x / width, y / height);
        [r * a, g * a, b * a, a].forEach((value, k) => { sum[k]! += value; });
        count += 1;
      }
    }
    // a point that nothing was drawn on is black in a canvas
    if (sum[3]! > 0) pixels.set([sum[0]! / sum[3]!, sum[1]! / sum[3]!, sum[2]! / sum[3]!, (sum[3]! / count) * 255], at * 4);
  }
  return { pixels, width: cols, height: rows };
}

/** The same photo drawn so large that everything small in it is still there: what the finest that is light or dark is looked for in. With a smaller step it has thinner lines too. */
export function closely(picture: Picture, width = 1920, height = 1280, step = STEP): { data: Uint8ClampedArray; width: number; height: number } {
  const { pixels: data, ...size } = drawn(picture, width, height, Math.max(width, height) / step, step);
  return { data, ...size };
}

export const [LIGHT_SKY, WIRE]: readonly [Paint, Paint] = [[232, 240, 247], [38, 40, 44]];
/** Lines through a sky that slope a little, so many points thick each and 60 from each other, or as many as is said, in a photo of 1920 by 1200: dark wires, and in the sky of a night light ones. */
export const wires = (thick: number, apart = 60, [sky, line] = [LIGHT_SKY, WIRE]): Picture => (x, y) => ((y * 1200 + x * 90) % apart < thick ? line : sky);
/** Light ones on dark. As many points thick as there are between them they are the slats of blinds. */
export const lightWires = (thick: number, apart = 60): Picture => wires(thick, apart, [WIRE, LIGHT_SKY]);
