import { imageHead } from './image-head';
import { FILE_LIMITS } from './limits';
import { sniff } from './sniff';

// A photo of anybody made anew: upright, no larger than it is ever shown, and without the place, the camera and the time that
// came with it, because nothing but its points is taken over. Only in a browser. A phone holds little at a time, so what was
// drawn is let go as soon as it is not needed, and the page gets its turn after everything that takes long.

/** What this needs of the browser. `open`: the picture, upright; rejects one that it cannot read. `webkit`: it holds less than others. */
export interface Drawing { open(blob: Blob): Promise<ImageBitmap>; canvas(width: number, height: number): HTMLCanvasElement; webkit: boolean }

/** Points as a canvas gives them. */
export type Points = Pick<ImageData, 'data' | 'width' | 'height'>;

/**
 * `whole` and `small`: the two versions as files, `width` and `height`: of the whole one. `flattened`: it could be seen through
 * and now has white behind it. `pixels`: the photo with its longest side at most so long, to measure something on; it is not
 * opened again for it. `near`: as large as is needed to find a line of a few points in it. Why not: too many points for
 * anyone or only for this browser, a HEIC this browser cannot read, or nothing that can be read at all.
 */
export type Shrunk = { ok: true; whole: Uint8Array; small: Uint8Array; width: number; height: number; flattened: boolean; near: Points; pixels(side: number): Points }
  | { ok: false; why: 'pixels' | 'pixels-here' | 'heic' | 'broken' };

interface Size { width: number; height: number }
type Made = 'image/webp' | 'image/png' | 'image/jpeg';
interface Version { most: number; sides: readonly number[] }

/** How sharp it is made. The next one is tried when the file is too large. */
const SHARP = [0.86, 0.75, 0.6] as const;
const LEAST_SHARP = SHARP[2];
/** How large each version may be, and the sides that are tried when it is too large however it is made. */
const WHOLE: Version = { most: FILE_LIMITS.photo, sides: [1600, 1280] };
const SMALL: Version = { most: FILE_LIMITS.small, sides: [400, 320, 240, 160] };
/** Half of a photo at its largest: a line of three points in that is still as dark in it as it was, and the grain of a camera is not. */
const NEAR_SIDE = FILE_LIMITS.photoSide / 2;
/** Where half of a picture would be less than so many times too large, it is drawn as large as it has to be at once. */
const NEARLY = 1.25;
/** From here on a point counts as solid: making a picture smaller can take a little off. */
const SOLID = 250;

const longest = ({ width, height }: Size): number => Math.max(width, height);
const sized = (of: Size, side: number): Size => {
  const scale = Math.min(1, side / longest(of));
  return { width: Math.max(1, Math.round(of.width * scale)), height: Math.max(1, Math.round(of.height * scale)) };
};

/** The sizes a picture is drawn in, one after another, until it is small enough. Much smaller in one go, a browser skips points. */
function stepsTo(of: Size, side: number): Size[] {
  const goal = sized(of, side);
  const steps: Size[] = [];
  for (let half = longest(of) / 2; half >= longest(goal) * NEARLY; half /= 2) steps.push(sized(of, half));
  return [...steps, goal];
}

/**
 * The points of a smaller picture, each the average of the block it stands for. A canvas does something like it, but every
 * browser in its own way, and a streak of light that gets lost there is not measured.
 */
export function averaged(from: Points, side: number): Points {
  const { width, height } = sized(from, side);
  const data = new Uint8ClampedArray(width * height * 4);
  const [wide, high] = [from.width / width, from.height / height];
  for (let point = 0; point < width * height; point += 1) {
    const [left, top] = [(point % width) * wide, Math.floor(point / width) * high];
    let [red, green, blue, solid] = [0, 0, 0, 0];
    for (let y = Math.floor(top); y < Math.min(from.height, top + high); y += 1) {
      const down = Math.min(y + 1, top + high) - Math.max(y, top);
      for (let x = Math.floor(left); x < Math.min(from.width, left + wide); x += 1) {
        const at = (y * from.width + x) * 4;
        // how much of this point lies in the block, and how much of it there is to see
        const part = down * (Math.min(x + 1, left + wide) - Math.max(x, left)) * from.data[at + 3]!;
        red += from.data[at]! * part;
        green += from.data[at + 1]! * part;
        blue += from.data[at + 2]! * part;
        solid += part;
      }
    }
    if (solid > 0) data.set([red / solid, green / solid, blue / solid, solid / (wide * high)], point * 4);
  }
  return { data, width, height };
}

/** A pause in which the rest of the page gets its turn. */
export const breathe = (): Promise<void> => new Promise((done) => { setTimeout(done); });

function penOf(sheet: HTMLCanvasElement): CanvasRenderingContext2D {
  const pen = sheet.getContext('2d');
  if (!pen) throw new Error('nothing to draw with');
  return pen;
}

/** Canvases that are all let go at the end, whatever happened. */
function createSheets(drawing: Drawing) {
  const held = new Set<HTMLCanvasElement>();
  /** Some browsers keep the memory of a canvas until it has no size any more. */
  const free = (sheet: HTMLCanvasElement): void => {
    sheet.width = 0;
    sheet.height = 0;
    held.delete(sheet);
  };
  return {
    free,
    freeAll(): void { for (const sheet of [...held]) free(sheet); },
    draw(from: ImageBitmap | HTMLCanvasElement, size: Size): HTMLCanvasElement {
      const sheet = drawing.canvas(size.width, size.height);
      held.add(sheet);
      const pen = penOf(sheet);
      pen.imageSmoothingQuality = 'high';
      pen.drawImage(from, 0, 0, size.width, size.height);
      return sheet;
    },
  };
}

const pointsOf = (sheet: HTMLCanvasElement): ImageData => penOf(sheet).getImageData(0, 0, sheet.width, sheet.height);

function whiteBehind(sheet: HTMLCanvasElement): void {
  const pen = penOf(sheet);
  pen.globalCompositeOperation = 'destination-over';
  pen.fillStyle = '#ffffff';
  pen.fillRect(0, 0, sheet.width, sheet.height);
}

function seenThrough({ data }: Points): boolean {
  for (let at = 3; at < data.length; at += 4) if (data[at]! < SOLID) return true;
  return false;
}

/** Which of the two kinds of photo that come in the same box it is, by its brands: a browser can read the one and not the other. */
const boxType = (bytes: Uint8Array): string => (/avi[fs]/.test(String.fromCharCode(...bytes.subarray(8, 64))) ? 'image/avif' : 'image/heic');

const fileOf = (sheet: HTMLCanvasElement, type: Made, sharp: number): Promise<Blob> => new Promise((done, fail) => {
  sheet.toBlob((blob) => { if (blob) done(blob); else fail(new Error('no file came out')); }, type, sharp);
});

/** `step`: how far it is, up to 1. */
export async function shrinkPhoto(bytes: Uint8Array, drawing: Drawing, step: (done: number) => void): Promise<Shrunk> {
  const refused = (why: Extract<Shrunk, { ok: false }>['why']): Shrunk => ({ ok: false, why });
  const tooMany = ({ width, height }: Size): 'pixels' | 'pixels-here' | null =>
    (width * height > FILE_LIMITS.pixels ? 'pixels' : drawing.webkit && width * height > FILE_LIMITS.pixelsWebkit ? 'pixels-here' : null);

  const head = imageHead(bytes);
  const heic = !head && sniff(bytes) === 'heic';
  if (!head && !heic) return refused('broken');
  const before = head && tooMany(head);
  if (before) return refused(before);

  const sheets = createSheets(drawing);
  /** Down to that side, with a pause after each step. What it is drawn from is still there afterwards. */
  const drawnTo = async (from: ImageBitmap | HTMLCanvasElement, side: number): Promise<HTMLCanvasElement> => {
    let last: HTMLCanvasElement | null = null;
    for (const size of stepsTo(from, side)) {
      const next = sheets.draw(last ?? from, size);
      if (last) sheets.free(last);
      last = next;
      await breathe();
    }
    return last!;
  };

  let photo: ImageBitmap | null = null;
  try {
    try {
      photo = await drawing.open(new Blob([bytes as BlobPart], { type: head?.type ?? boxType(bytes) }));
    } catch {
      return refused(heic ? 'heic' : 'broken');
    }
    // the size of a HEIC is only known now
    const now = tooMany(photo);
    if (now) return refused(now);
    if (longest(photo) === 0) return refused('broken');
    step(0.25);

    const whole = await drawnTo(photo, FILE_LIMITS.photoSide);
    photo.close();
    const small = await drawnTo(whole, FILE_LIMITS.smallSide);
    let points = pointsOf(small);
    const clear = head?.type !== 'image/jpeg' && seenThrough(points);
    step(0.5);

    let type: Made = 'image/webp';
    /** What a browser cannot make it makes a PNG of without saying so: that is kept only when there is something to see through. */
    const made = async (sheet: HTMLCanvasElement, sharp: number): Promise<Blob> => {
      const blob = await fileOf(sheet, type, sharp);
      if (type !== 'image/webp' || blob.type === type) return blob;
      type = clear ? 'image/png' : 'image/jpeg';
      return clear ? blob : fileOf(sheet, type, sharp);
    };
    /** Less sharp first, then smaller; null when it is too large all the same. */
    const within = async (sheet: HTMLCanvasElement, { most, sides }: Version): Promise<(Size & { blob: Blob }) | null> => {
      const { width, height } = sheet;
      for (const sharp of SHARP) {
        const blob = await made(sheet, sharp);
        if (blob.size <= most) return { blob, width, height };
        // which is as sharp however it is made
        if (type === 'image/png') break;
      }
      for (const side of sides.filter((one) => one < longest(sheet))) {
        const less = await drawnTo(sheet, side);
        const blob = await made(less, LEAST_SHARP);
        const size = { width: less.width, height: less.height };
        sheets.free(less);
        if (blob.size <= most) return { blob, ...size };
      }
      return null;
    };

    let kept = await within(whole, WHOLE);
    const flattened = !kept && clear;
    if (flattened) {
      for (const sheet of [whole, small]) whiteBehind(sheet);
      points = pointsOf(small);
      type = 'image/jpeg';
      kept = await within(whole, WHOLE);
    }
    const half = await drawnTo(whole, NEAR_SIDE);
    const near = pointsOf(half);
    for (const sheet of [half, whole]) sheets.free(sheet);
    step(0.75);
    const little = kept && await within(small, SMALL);
    if (!kept || !little) return refused('broken');
    const [large, tiny] = await Promise.all([kept.blob, little.blob].map(async (blob) => new Uint8Array(await blob.arrayBuffer())));
    step(1);
    return { ok: true, whole: large!, small: tiny!, width: kept.width, height: kept.height, flattened, near, pixels: (side) => averaged(points, side) };
  } catch {
    // too little memory, a canvas that is not given, a file that does not come
    return refused('broken');
  } finally {
    photo?.close();
    sheets.freeAll();
  }
}

/** The browser this runs in. Every browser on an iPhone or iPad is WebKit, whatever it calls itself, and says who made it. */
export const browserDrawing = (): Drawing => ({
  // never by an address of the page: which pictures may come from one is kept strict
  open: (blob) => createImageBitmap(blob, { imageOrientation: 'from-image' }),
  canvas: (width, height) => Object.assign(document.createElement('canvas'), { width, height }),
  webkit: navigator.vendor.startsWith('Apple'),
});
