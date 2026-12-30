import { detectImageMime } from '../controls/camera-image';
import { lightMapOf, lightText } from '../theme/photo-light';
import { imageHead } from './image-head';
import { breathe, browserDrawing, shrinkPhoto, type Drawing, type Shrunk } from './image-shrink';
import { FILE_LIMITS } from './limits';
import { COLOUR_SIDE, mainColoursInPieces } from './palette';
import { sniff } from './sniff';
import { readSvg, svgAddress } from './svg-clean';
import { svgColours } from './svg-colours';
import type { NewFile } from './types';
import { woff2Info } from './woff2-check';

// From a file that somebody chose, dropped or pasted, or that came with something else, to what can be kept. There is no
// other way in, so whatever is wrong with a file is found here and has one reason. Only in a browser.

/**
 * Why a file cannot be kept. `other`: none of the three kinds; `big`: over the limit of its kind; `font`: not packed for the
 * web; `font-broken`: the browser does not load it; `svg`: a drawing that cannot be read; `svg-empty`: one of which nothing is
 * left to draw; `pixels`: a photo with too many points, or `pixels-here`: too many for this browser; `heic`: one this browser
 * cannot read; `broken`: a photo, or a file, that cannot be read at all.
 */
export type FileProblem = 'other' | 'big' | 'font' | 'font-broken' | 'svg' | 'svg-empty' | 'pixels' | 'pixels-here' | 'heic' | 'broken';
export type PrepareStep = 'reading' | 'smaller' | 'checking';

/**
 * What was made of it. `turned`: it lay on its side; `first`: it moved, and only its first picture was kept; `flattened`: it
 * could be seen through, and now has white behind it. `preview`: an address of the small version or the icon itself, and
 * nothing for a font.
 */
export interface Prepared { file: NewFile; turned: boolean; first: boolean; flattened: boolean; preview: string }

/** What this needs of the browser. `colours`: of a drawing that was cleaned; `font`: rejects one that the browser does not load. */
export interface PrepareTools { drawing: Drawing; colours(svg: string): ReturnType<typeof svgColours>; font(bytes: Uint8Array): Promise<unknown> }

const browserTools = (): PrepareTools => ({
  drawing: browserDrawing(),
  colours: (svg) => svgColours(svg),
  // it is only loaded: nothing on the page can be written with it
  font: (bytes) => new FontFace('eh-check', bytes as BufferSource).load(),
});

/** The side a photo is measured at for how light it is in every place. */
const LIGHT_SIDE = 96;

/** A picture as an address, to show it without a request. */
const addressOf = (bytes: Uint8Array): string => `data:${detectImageMime(bytes)};base64,${btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))}`;

/** `limit`: how many bytes there may be, of a file that is too large. */
type Outcome = { ok: true; made: Prepared } | { ok: false; why: FileProblem; limit?: number };
const no = (why: FileProblem): Outcome => ({ ok: false, why });
const tooBig = (limit: number): Outcome => ({ ok: false, why: 'big', limit });

async function coloursOf(photo: Extract<Shrunk, { ok: true }>): Promise<Pick<NewFile, 'colours' | 'average'>> {
  await breathe();
  const work = mainColoursInPieces(photo.pixels(COLOUR_SIDE));
  for (;;) {
    await breathe();
    const next = work.next();
    if (next.done) return next.value;
  }
}

async function photoOf(bytes: Uint8Array, name: string, step: (step: PrepareStep, done: number) => void, drawing: Drawing): Promise<Outcome> {
  step('smaller', 0);
  const photo = await shrinkPhoto(bytes, drawing, (done) => { step('smaller', done); });
  if (!photo.ok) return no(photo.why);
  step('checking', 0);
  await breathe();
  const { whole, small, width, height, flattened } = photo;
  const { data, width: wide, height: high } = photo.pixels(LIGHT_SIDE);
  const light = lightText(lightMapOf(data, wide, high, photo.near));
  const file: NewFile = { name, kind: 'photo', whole, small, light, width, height, ...await coloursOf(photo) };
  const head = imageHead(bytes);
  // not every browser turns a WebP that says it lies on its side: then its sides are as long as they were
  const turned = head !== null && head.turned && (head.type !== 'image/webp' || (head.width - head.height) * (width - height) < 0);
  return { ok: true, made: { file, turned, first: head?.moves ?? false, flattened, preview: addressOf(small) } };
}

async function iconOf(bytes: Uint8Array, name: string, colours: PrepareTools['colours']): Promise<Outcome> {
  const read = readSvg(new TextDecoder().decode(bytes));
  if (!read.ok) return read.why === 'too-big' ? tooBig(FILE_LIMITS.icon) : no(read.why === 'empty' ? 'svg-empty' : 'svg');
  const file: NewFile = { name, kind: 'icon', whole: new TextEncoder().encode(read.svg), ...await colours(read.svg) };
  return { ok: true, made: { file, turned: false, first: false, flattened: false, preview: svgAddress(read.svg) } };
}

async function fontOf(bytes: Uint8Array, name: string, load: PrepareTools['font']): Promise<Outcome> {
  if (bytes.length > FILE_LIMITS.font) return tooBig(FILE_LIMITS.font);
  try {
    if (!woff2Info(bytes)) return no('font-broken');
    await load(bytes);
  } catch {
    return no('font-broken');
  }
  return { ok: true, made: { file: { name, kind: 'font', whole: bytes }, turned: false, first: false, flattened: false, preview: '' } };
}

/** `name`: what it is kept as. `step`: what it is doing, and how far that is, up to 1. What a file is, only its bytes say. */
export async function prepareFile(
  file: { name: string; size: number; bytes(): Promise<Uint8Array> }, name: string, step: (step: PrepareStep, done: number) => void = () => {}, tools: PrepareTools = browserTools(),
): Promise<Outcome> {
  if (file.size > FILE_LIMITS.input) return tooBig(FILE_LIMITS.input);
  step('reading', 0);
  let bytes: Uint8Array;
  try {
    bytes = await file.bytes();
  } catch {
    return no('broken');
  }
  const kind = sniff(bytes);
  if (kind === 'other' || kind === 'font') return no(kind);
  if (kind !== 'svg' && kind !== 'woff2') return photoOf(bytes, name, step, tools.drawing);
  step('checking', 0);
  await breathe();
  return kind === 'svg' ? iconOf(bytes, name, tools.colours) : fontOf(bytes, name, tools.font);
}
