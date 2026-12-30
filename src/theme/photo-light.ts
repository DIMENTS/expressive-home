import { coloursOf, groundsOf, luminance, over as laidOver, type Pair, type Rgba } from './legible';
import { rustigExpressive } from './rustig-expressive';

/** A part of a photo, each number from 0 to 1. */
export interface Area { x: number; y: number; width: number; height: number }
/**
 * How light a photo is in every place. `cells`: row by row, of each cell six bytes: its lightest spot, then its darkest.
 * `finest`: also row by row, of each quarter of a cell two greys: its lightest and its darkest however small; none when nobody
 * looked at the photo so closely.
 * `seeThrough`: somewhere what lies beneath the photo shows, and that is not in the cells.
 */
export interface LightMap { cols: number; rows: number; cells: Uint8Array; finest?: Uint8Array; seeThrough?: true }

/** The most cells along the longest side and along the other, how many points wide a cell is, and what one takes. */
const [LONG, SHORT, POINTS, BYTES] = [24, 16, 4, 6];
/** Of the finest: in how many places each way a cell is divided, so that what lies beside a text does not count, and what one takes. */
const [FINER, FINE] = [2, 2];
/** What a text has behind its cells when the photo can be seen through, when the finest comes after that, or, added up, for both. */
const [SEE_THROUGH, FINEST] = [1, 2];
/** With its size in front, all of that behind it, and three bytes in four letters. */
const MOST_TEXT = Math.ceil((3 + LONG * SHORT * (BYTES + FINER ** 2 * FINE)) / 3) * 4;
/** From here on a point counts as solid: making a picture smaller can take a little off. */
const SOLID = 250;
/** White, in what `finestOf` counts in. */
const WHOLE = 255 * 10_000;

const numberOf = (name: 'photo-veil-margin' | 'photo-card-margin' | 'photo-veil-max'): number => Number(rustigExpressive.components[name]);
const [MARGIN, CARD_MARGIN] = [numberOf('photo-veil-margin'), numberOf('photo-card-margin')];
/** The strongest veil there is, in percent: under a stronger one the photo is no longer to be seen. */
export const STRONGEST = numberOf('photo-veil-max');

const PAGE = '--page-bg';
/** The small ground that a look can put under each text that lies straight on a photo (`overPhoto`). */
export const TEXT_GROUND = '--photo-text-bg';
/** Whether it does: then a weak veil is enough, and a thin line shines through it. */
export const bringsGrounds = (tokens: Record<string, string>): boolean => (tokens[TEXT_GROUND] ?? 'transparent') !== 'transparent';
/** Black on white. */
const MOST_CONTRAST = 21;
const BLACK: Rgba = { r: 0, g: 0, b: 0, a: 1 };
const WHITE: Rgba = { r: 1, g: 1, b: 1, a: 1 };
const NOTHING: Rgba = { ...BLACK, a: 0 };

/** How light each value of red, of green and of blue makes a colour: together they are its luminance. */
const [RED, GREEN, BLUE] = (['r', 'g', 'b'] as const).map((channel) => Float64Array.from({ length: 256 }, (_, value) => luminance({ ...BLACK, [channel]: value / 255 }))) as [Float64Array, Float64Array, Float64Array];
/** How light each grey is. */
const GREY = RED.map((red, value) => red + GREEN[value]! + BLUE[value]!);

/** Points as a canvas gives them. */
interface Points { data: Uint8ClampedArray; width: number; height: number }
/** Goes by where the points of one cell stand in a photo that is so many points wide and high. */
function eachPoint(cell: number, cols: number, rows: number, { width, height }: Omit<Points, 'data'>, seen: (at: number) => void): void {
  const [col, row] = [cell % cols, Math.floor(cell / cols)];
  for (let y = Math.floor((row * height) / rows); y < ((row + 1) * height) / rows; y += 1) {
    for (let x = Math.floor((col * width) / cols); x < ((col + 1) * width) / cols; x += 1) seen((y * width + x) * 4);
  }
}

/**
 * The light map of a photo drawn with its longest side 96 (`pixels` as a canvas gives them). A cell keeps its lightest and
 * its darkest point and not the average, so a lamp or a bright streak stays on the map however small it is. `near`: the same
 * photo drawn much larger, for what is so fine that hardly anything of it is left in the small one, as a wire in the sky or
 * the slats of blinds.
 */
export function lightMapOf(pixels: Uint8ClampedArray, width: number, height: number, near?: Points): LightMap {
  const wide = width >= height;
  const cols = Math.min(wide ? LONG : SHORT, Math.ceil(width / POINTS));
  const rows = Math.min(wide ? SHORT : LONG, Math.ceil(height / POINTS));
  const cells = new Uint8Array(cols * rows * BYTES);
  const empty: number[] = [];
  let filled = 0;
  let solid = true;
  for (let cell = 0; cell < cols * rows; cell += 1) {
    let [lightest, darkest, most, least] = [-1, -1, -1, 2];
    eachPoint(cell, cols, rows, { width, height }, (at) => {
      if (pixels[at + 3]! < SOLID) solid = false;
      // where the photo shows nothing, what lies beneath it does
      if (pixels[at + 3] === 0) return;
      const light = RED[pixels[at]!]! + GREEN[pixels[at + 1]!]! + BLUE[pixels[at + 2]!]!;
      if (light > most) { most = light; lightest = at; }
      if (light < least) { least = light; darkest = at; }
    });
    if (lightest < 0) { empty.push(cell); continue; }
    filled = cell;
    cells.set(pixels.subarray(lightest, lightest + 3), cell * BYTES);
    cells.set(pixels.subarray(darkest, darkest + 3), cell * BYTES + 3);
  }
  for (const cell of empty) cells.copyWithin(cell * BYTES, filled * BYTES, (filled + 1) * BYTES);
  return { cols, rows, cells, ...(near ? { finest: finestOf(near, cols * FINER, rows * FINER) } : {}), ...(solid ? {} : { seeThrough: true }) };
}

/**
 * Of each of so many places its lightest and its darkest point, each as one grey. The lightest: the first grey that is as
 * light. The darkest: the average of its red, green and blue, each for as much as it is seen. No colour there is lighter than
 * the one, also with black over both, or darker than the other, also with white over both: so one byte never promises too much.
 */
function finestOf(photo: Points, cols: number, rows: number): Uint8Array {
  const { data } = photo;
  const finest = new Uint8Array(cols * rows * FINE);
  for (let cell = 0; cell < cols * rows; cell += 1) {
    let [most, least] = [0, WHOLE];
    eachPoint(cell, cols, rows, photo, (at) => {
      if (data[at + 3] === 0) return;
      const light = RED[data[at]!]! + GREEN[data[at + 1]!]! + BLUE[data[at + 2]!]!;
      const average = 2126 * data[at]! + 7152 * data[at + 1]! + 722 * data[at + 2]!;
      if (light > most) most = light;
      if (average < least) least = average;
    });
    finest.set([GREY.findIndex((light) => light >= most), Math.floor(least / 10_000)], cell * FINE);
  }
  return finest;
}

/** A light map as it is kept with its photo: its size and its cells in base64, and behind them what else there is of it. */
export function lightText({ cols, rows, cells, finest, seeThrough }: LightMap): string {
  const more = (seeThrough ? SEE_THROUGH : 0) + (finest ? FINEST : 0);
  return btoa(String.fromCharCode(cols, rows, ...cells, ...(more > 0 ? [more] : []), ...(finest ?? [])));
}

/** The light map a text holds; null when it holds none, or is not exactly what `lightText` writes. */
export function lightFrom(text: string | null): LightMap | null {
  if (text === null || text.length > MOST_TEXT) return null;
  try {
    const [cols = 0, rows = 0, ...rest] = Array.from(atob(text), (letter) => letter.charCodeAt(0));
    const cells = rest.slice(0, cols * rows * BYTES);
    const [more = 0, ...finest] = rest.slice(cells.length);
    const map: LightMap = { cols, rows, cells: Uint8Array.from(cells), ...(more & FINEST ? { finest: Uint8Array.from(finest) } : {}), ...(more & SEE_THROUGH ? { seeThrough: true } : {}) };
    const count = cols * rows;
    const all = cells.length === count * BYTES && (map.finest === undefined || map.finest.length === count * FINER ** 2 * FINE);
    return count > 0 && count <= LONG * SHORT && all && lightText(map) === text ? map : null;
  } catch {
    return null;
  }
}

type Cells = readonly [left: number, top: number, right: number, bottom: number];
/** Goes by the colours of the cells from one column and row up to another. */
function each({ cols, cells }: LightMap, [left, top, right, bottom]: Cells, seen: (red: number, green: number, blue: number) => void): void {
  for (let row = top; row < bottom; row += 1) {
    for (let at = (row * cols + left) * BYTES; at < (row * cols + right) * BYTES; at += 3) seen(cells[at]!, cells[at + 1]!, cells[at + 2]!);
  }
}

/** Those colours, each once. */
function coloursIn(map: LightMap, part: Cells): Rgba[] {
  const found = new Map<number, Rgba>();
  each(map, part, (r, g, b) => { found.set(r * 65536 + g * 256 + b, { r: r / 255, g: g / 255, b: b / 255, a: 1 }); });
  return [...found.values()];
}

/** A grey of the finest there is as a colour. */
const greyOf = (value: number): Rgba => ({ r: value / 255, g: value / 255, b: value / 255, a: 1 });
/** Those greys of a whole photo, each once. Where nothing is drawn the lightest is darker than the darkest: neither is a grey of it. */
function greysOf(finest: Uint8Array): Rgba[] {
  const found = new Set<number>();
  for (let at = 0; at < finest.length; at += FINE) if (finest[at]! >= finest[at + 1]!) found.add(finest[at]!).add(finest[at + 1]!);
  return [...found].map(greyOf);
}
/** The colours of a whole photo as a look goes by them: one under whose weak veil a thin line shines through by the finest there is, when that is known. */
const allOf = (map: LightMap, tokens: Record<string, string>): Rgba[] =>
  map.finest && bringsGrounds(tokens) ? greysOf(map.finest) : coloursIn(map, [0, 0, map.cols, map.rows]);

/** The cells that a part of the photo touches. */
function cellsUnder({ cols, rows }: Pick<LightMap, 'cols' | 'rows'>, { x, y, width, height }: Area): Cells {
  const from = (start: number, count: number): number => Math.min(count - 1, Math.max(0, Math.floor(start * count)));
  const to = (end: number, first: number, count: number): number => Math.max(first + 1, Math.ceil(end * count));
  const [left, top] = [from(x, cols), from(y, rows)];
  return [left, top, to(x + width, left, cols), to(y + height, top, rows)];
}

/** How light a part of the photo looks, 0–1: the middle of the lightest and the darkest spots of the cells it touches. */
export function lightnessOf(map: LightMap, area: Area): number {
  let [sum, count] = [0, 0];
  each(map, cellsUnder(map, area), (r, g, b) => {
    sum += (r * 0.2126 + g * 0.7152 + b * 0.0722) / 255;
    count += 1;
  });
  return sum / count;
}

/**
 * Of these colours the ones that no other is at least as light as in every channel, or as dark. Whatever is drawn over
 * them all, one of these comes out as the lightest, or the darkest: the others need no look.
 */
function outermost(colours: readonly Rgba[], lightest: boolean): Rgba[] {
  const sign = lightest ? 1 : -1;
  const size = ({ r, g, b }: Rgba): number => sign * (r + g + b);
  const out: Rgba[] = [];
  for (const own of [...colours].sort((a, b) => size(b) - size(a))) {
    if (!out.some(({ r, g, b }) => sign * (r - own.r) >= 0 && sign * (g - own.g) >= 0 && sign * (b - own.b) >= 0)) out.push(own);
  }
  return out;
}

/**
 * The colours of a veil made of a layer. One that can be seen through lies on the page first: else it never covers enough.
 * What can still be seen through then is so in the veil too: it is drawn with these colours, and covers that much less.
 */
const veilOf = (tokens: Record<string, string>, over: string): Rgba[] | null => groundsOf(tokens, over === PAGE ? [PAGE] : [over, PAGE], NOTHING);
const veiled = (photo: Rgba, veil: Rgba, percent: number): Rgba => laidOver({ ...veil, a: veil.a * (percent / 100) }, photo);
/** What lies there without a photo: the colour of the veil on a white page. */
const bare = (veil: Rgba): Rgba => laidOver(veil, WHITE);

/** A text on a photo: the layers between them from the bottom up, the colour of the veil, and on which side of it the text is. */
interface Reader { text: Rgba; between: readonly Rgba[]; veil: Rgba; lighter: boolean; min: number }

/** Every text on every colour that its layers and the veil can have, each once with the most it asks; null when one of them cannot be told. */
function readersOf(tokens: Record<string, string>, pairs: readonly Pair[], over: string): Reader[] | null {
  const veils = veilOf(tokens, over);
  if (!veils?.length) return null;
  const readers = new Map<string, Reader>();
  for (const { fg, stack, min, current } of pairs) {
    if (!stack.includes(over)) continue;
    // the colour of the text around it, for a text or a layer that is made of that
    const own = current === undefined ? null : coloursOf(tokens[current] ?? '', tokens)?.[0] ?? null;
    const texts = coloursOf(tokens[fg] ?? '', tokens, own);
    if (!texts) return null;
    let layers: Rgba[][] = [[]];
    for (const name of stack.slice(0, stack.indexOf(over)).reverse()) {
      const colours = coloursOf(tokens[name] ?? '', tokens, own);
      if (!colours) return null;
      layers = layers.flatMap((below) => colours.map((colour) => [...below, colour]));
    }
    for (const text of texts) {
      for (const between of layers) {
        for (const veil of veils) {
          const ground = between.reduce((below, layer) => laidOver(layer, below), bare(veil));
          const key = [text, veil, ...between].map(({ r, g, b, a }) => `${r} ${g} ${b} ${a}`).join();
          readers.set(key, { text, between, veil, lighter: luminance(laidOver(text, ground)) > luminance(ground), min: Math.max(min, readers.get(key)?.min ?? 0) });
        }
      }
    }
  }
  return [...readers.values()];
}
/** Whether the photo can be seen behind the text: not where a layer between them covers it. */
const onPhoto = ({ between }: Reader): boolean => between.every(({ a }) => a < 1);

/**
 * How well a text stands out over one colour of the photo, on the side it is on without a photo: under 1 where the photo
 * lies on the other side. There it may read as well, but on the way from one to the other it does not.
 */
function standsOut({ text, between, veil, lighter }: Reader, photo: Rgba, percent: number): number {
  const ground = between.reduce((below, layer) => laidOver(layer, below), veiled(photo, veil, percent));
  const [letter, beneath] = [luminance(laidOver(text, ground)) + 0.05, luminance(ground) + 0.05];
  return lighter ? letter / beneath : beneath / letter;
}

/** What a text has to stand out at least on the finest there is, where a look goes by the small photo: then a thin line takes no word away. */
const ON_FINEST = 3;

/** The colours of the photo that can be the worst behind a text. One that can be seen through changes with its ground: then all of them. */
function coloursBehind(photo: readonly Rgba[]): (reader: Reader) => readonly Rgba[] {
  const [light, dark] = [outermost(photo, true), outermost(photo, false)];
  return ({ text, lighter }) => (text.a < 1 ? photo : lighter ? light : dark);
}

/** From this veil on, where a value that first falls and then rises is at its lowest. */
function lowestFrom(from: number, valueAt: (percent: number) => number): number {
  if (valueAt(from) <= valueAt(from + 1)) return from;
  let [low, high] = [from + 1, 100];
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (valueAt(middle) <= valueAt(middle + 1)) high = middle;
    else low = middle + 1;
  }
  return low;
}

/**
 * The weakest veil, 0–90, from which every pair reads and the finest there is in the photo takes no word away; null when even
 * 90 is not enough. `over`: the layer whose colour the veil has. From there on they read with every stronger one too,
 * whatever a weaker one does. Null as well when a colour cannot be told or there is nothing to read: the photo is then best
 * covered as much as can be.
 */
export function weakestVeil(map: LightMap, tokens: Record<string, string>, pairs: readonly Pair[], over: string): number | null {
  const readers = readersOf(tokens, pairs, over);
  if (!readers?.length) return null;
  const seen = [{ behind: coloursBehind(allOf(map, tokens)), most: Infinity }];
  // what is thin is pale on the small photo, and under a weak veil it is not pale at all
  if (map.finest && !bringsGrounds(tokens)) seen.push({ behind: coloursBehind(greysOf(map.finest)), most: ON_FINEST });
  let least = 0;
  for (const reader of readers) {
    if (standsOut(reader, bare(reader.veil), 0) < reader.min) return null;
    if (!onPhoto(reader)) continue;
    for (const { behind, most } of seen) {
      const min = Math.min(reader.min, most);
      for (const colour of behind(reader)) {
        // what two colours give together is never lighter than both, but it can be darker: once a light text reads it keeps
        // reading, and a dark one may stop for a while
        let percent = reader.lighter ? least : lowestFrom(least, (at) => standsOut(reader, colour, at));
        if (standsOut(reader, colour, percent) >= min) continue;
        while (percent <= STRONGEST && standsOut(reader, colour, percent) < min) percent += 1;
        if (percent > STRONGEST) return null;
        least = percent;
      }
    }
  }
  return least;
}

const above = (least: number | null | undefined, margin: number): number => Math.min(STRONGEST, (least ?? STRONGEST) + margin);
/** What is drawn: the number somebody chose, else the measured one plus the margin; the most where nothing was measured or 90 is not enough. */
export const shownVeil = (chosen: number | undefined, least: number | null | undefined): number => chosen ?? above(least, MARGIN);
/** What is drawn on the card of a room, where nobody chooses it. */
export const cardVeil = (least: number | null | undefined): number => above(least, CARD_MARGIN);

/**
 * How well the text that stands out least does so with this veil, at the worst spot of the photo, of those it shows
 * through to; 1 where it cannot be read at all, its colours cannot be told, or there is nothing to read. Marks may stand
 * out less than text: give only the pairs the number is about.
 */
export function ratioUnder(map: LightMap, tokens: Record<string, string>, pairs: readonly Pair[], over: string, veil: number): number {
  const readers = readersOf(tokens, pairs, over);
  if (!readers?.length) return 1;
  const behind = coloursBehind(allOf(map, tokens));
  const worst = readers.filter(onPhoto).reduce((least, reader) => behind(reader).reduce((so, colour) => Math.min(so, standsOut(reader, colour, veil)), least), MOST_CONTRAST);
  return Math.max(1, worst);
}

/** The lightest there is in a part of the photo however small, or the darkest, if that is known. */
function finestIn({ cols, rows, finest }: LightMap, area: Area, lightest: boolean): Rgba[] {
  if (!finest) return [];
  const fine = { cols: cols * FINER, rows: rows * FINER };
  const [left, top, right, bottom] = cellsUnder(fine, area);
  const greys: number[] = [];
  for (let row = top; row < bottom; row += 1) for (let col = left; col < right; col += 1) greys.push(finest[(row * fine.cols + col) * FINE + (lightest ? 0 : 1)]!);
  return [greyOf(lightest ? Math.max(...greys) : Math.min(...greys))];
}

/**
 * How strong a layer of this colour, 0–1, has to be behind a text for it to read on a part of a photo, on what is finest there
 * too; all of it when nothing else helps.
 */
function behindText(map: LightMap, area: Area, text: string, min: number, veil: Rgba, lighter: boolean): number {
  const own = coloursOf(text, {})?.[0];
  if (!own) return 1;
  const reader: Reader = { text: own, between: [], veil, lighter, min };
  const colours = outermost([...coloursIn(map, cellsUnder(map, area)), ...finestIn(map, area, lighter)], lighter);
  let percent = 0;
  while (percent < 100 && colours.some((colour) => standsOut(reader, colour, percent) < min)) percent += 1;
  return percent / 100;
}

/** How strong a black shade, 0–1, has to be for this light text to read on a part of the photo. */
export const shadeFor = (map: LightMap, area: Area, text: string, min: number): number => behindText(map, area, text, min, BLACK, true);
/** How strong a white light, 0–1, has to be for this dark text to do so. */
export const glowFor = (map: LightMap, area: Area, text: string, min: number): number => behindText(map, area, text, min, WHITE, false);

/**
 * Every colour the photo can show through its veil, each once; none when the colour of that layer cannot be told. `most`:
 * only so many, the lightest and the darkest: behind a text that is lighter or darker than the photo the worst is one of those.
 */
export function veiledGrounds(map: LightMap, tokens: Record<string, string>, over: string, veil: number, most = Infinity): readonly Rgba[] {
  const photo = allOf(map, tokens);
  const grounds = new Map((veilOf(tokens, over) ?? []).flatMap((own) => photo.map((colour) => veiled(colour, own, veil))).map((ground) => [Object.values(ground).join(), ground]));
  const all = [...grounds.values()];
  if (all.length <= most) return all;
  const sorted = all.sort((a, b) => luminance(b) - luminance(a));
  const lightest = Math.floor(most / 2);
  return [...sorted.slice(0, lightest), ...sorted.slice(sorted.length - (most - lightest))];
}
