import { imageHead } from '../../src/files/image-head';
import type { Drawing } from '../../src/files/image-shrink';
import { jpegOf, pngOf, webpLossy } from './file-bytes';

// A browser that draws without drawing: it writes down what was drawn from what and how large, what was asked of it and what
// was let go. A file it makes has the head of what it is, and is as large as the test wants it.

type Type = 'image/webp' | 'image/png' | 'image/jpeg';
const MAKERS: Record<Type, (width: number, height: number) => Uint8Array> = { 'image/webp': webpLossy, 'image/png': pngOf, 'image/jpeg': jpegOf };
export interface Asked { type: string; quality: number | undefined; width: number; height: number; white: boolean }
export interface Way {
  width: number;
  height: number;
  /** How solid every point is, 0–255. */
  solid?: number;
  webkit?: boolean;
  /** Whether it can make a WebP; a browser that cannot makes a PNG of it without saying so. */
  webp?: boolean;
  /** How many bytes the file takes that was asked for. */
  bytes?(asked: Asked & { type: Type }): number;
  /** What goes wrong: the picture does not open, a canvas gives nothing to draw with, or no file comes out of it. */
  fails?: 'open' | 'draw' | 'pen' | 'read' | 'file' | 'throw';
}

interface Sheet { width: number; height: number; solid: number; white: boolean }

export function fakeDrawing(way: Way) {
  const log = { opened: [] as Blob[], sheets: [] as Sheet[], sizes: [] as string[], drawn: [] as string[], asked: [] as Asked[], turns: 0, idle: [] as number[], closed: 0 };
  // how often everything else on the page got its turn between two things that take long
  let going = true;
  const turn = (): void => { log.turns += 1; if (going) setImmediate(turn); };
  setImmediate(turn);
  const work = (): void => { log.idle.push(log.turns); };
  const fail = (what: Way['fails']): void => { if (way.fails === what) throw new Error(what); };
  const size = ({ width, height }: { width: number; height: number }): string => `${width}x${height}`;

  const drawing: Drawing = {
    webkit: way.webkit ?? false,
    async open(blob) {
      log.opened.push(blob);
      fail('open');
      const picture = { width: way.width, height: way.height, solid: way.solid ?? 255, close: () => { log.closed += 1; picture.width = 0; picture.height = 0; } };
      return picture as unknown as ImageBitmap;
    },
    canvas(width, height) {
      const sheet: Sheet = { width, height, solid: 0, white: false };
      log.sheets.push(sheet);
      log.sizes.push(size(sheet));
      const pen = {
        globalCompositeOperation: 'source-over', fillStyle: '#000000', imageSmoothingQuality: 'low',
        drawImage(from: Sheet, x: number, y: number, wide: number, high: number) {
          work();
          fail('draw');
          if (from.width === 0 || x !== 0 || y !== 0 || size({ width: wide, height: high }) !== size(sheet)) throw new Error('drawn from nothing, or not over all of it');
          log.drawn.push(`${size(from)} > ${size(sheet)}${pen.imageSmoothingQuality === 'high' ? '' : ' rough'}`);
          sheet.solid = from.solid;
          sheet.white ||= from.white;
        },
        fillRect(x: number, y: number, wide: number, high: number) {
          if (pen.globalCompositeOperation !== 'destination-over' || pen.fillStyle !== '#ffffff' || x || y || wide !== sheet.width || high !== sheet.height) throw new Error('no white behind all of it');
          sheet.solid = 255;
          sheet.white = true;
        },
        getImageData(_x: number, _y: number, wide: number, high: number) {
          fail('read');
          // every point at once: one at a time takes longer than all the rest of a photo
          const data = new Uint8ClampedArray(wide * high * 4);
          new Uint32Array(data.buffer).fill(new Uint32Array(Uint8Array.of(100, 100, 100, sheet.solid).buffer)[0]!);
          return { width: wide, height: high, data };
        },
      };
      return Object.assign(sheet, {
        getContext: () => (way.fails === 'pen' ? null : pen),
        toBlob(done: (blob: Blob | null) => void, type: Type, quality?: number) {
          work();
          fail('throw');
          const asked = { type, quality, width: sheet.width, height: sheet.height, white: sheet.white };
          log.asked.push(asked);
          const made = type === 'image/webp' && way.webp === false ? 'image/png' : type;
          const file = MAKERS[made](sheet.width, sheet.height);
          const more = new Uint8Array(Math.max(0, (way.bytes?.({ ...asked, type: made }) ?? 1000) - file.length));
          setTimeout(() => { done(way.fails === 'file' ? null : new Blob([file as BlobPart, more], { type: made })); });
        },
      }) as unknown as HTMLCanvasElement;
    },
  };
  return {
    drawing,
    log,
    stop(): void { going = false; },
    /** Whether nothing is held any more: every picture is closed and every canvas is empty. */
    free: (): boolean => log.closed >= (way.fails === 'open' ? 0 : log.opened.length) && log.sheets.every(({ width, height }) => width === 0 && height === 0),
  };
}

/** What a file made by it says of itself: `image/webp 1920x1200`. */
export function said(bytes: Uint8Array): string {
  const head = imageHead(bytes);
  return head ? `${head.type} ${head.width}x${head.height}` : 'no picture';
}
