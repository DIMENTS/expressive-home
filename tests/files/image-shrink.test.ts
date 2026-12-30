import { afterEach, describe, expect, test, vi } from 'vitest';
import { averaged, browserDrawing, shrinkPhoto, type Points } from '../../src/files/image-shrink';
import { FILE_LIMITS } from '../../src/files/limits';
import { fakeDrawing, said, type Way } from '../helpers/fake-drawing';
import { bytesOf, cameraNote, exifSegment, gifOf, high, jpegOf, pngOf, webpLossy } from '../helpers/file-bytes';

const MB = FILE_LIMITS.photo;
const boxed = (...brands: string[]): Uint8Array => { const inside = bytesOf('ftyp', brands[0]!, [0, 0, 0, 0], ...brands.slice(1)); return bytesOf(high(inside.length + 4, 4), inside, new Uint8Array(20)); };
const heic = boxed('heic', 'mif1', 'heic');

const stops: (() => void)[] = [];
afterEach(() => { stops.splice(0).forEach((stop) => { stop(); }); vi.unstubAllGlobals(); });

/** Makes a photo anew that is so large, in a browser that can do this. */
async function shrink(way: Way, bytes: Uint8Array = jpegOf(way.width, way.height)) {
  const fake = fakeDrawing(way);
  stops.push(fake.stop);
  const steps: number[] = [];
  const out = await shrinkPhoto(bytes, fake.drawing, (done) => { steps.push(done); });
  return { ...fake, out, steps };
}
async function shrunk(way: Way, bytes?: Uint8Array) {
  const made = await shrink(way, bytes);
  if (!made.out.ok) throw new Error(made.out.why);
  return { ...made, out: made.out, whole: said(made.out.whole), small: said(made.out.small) };
}
/** What it was asked to make, in order: `webp 0.86 1920x1200`. */
const asked = ({ log }: { log: ReturnType<typeof fakeDrawing>['log'] }): string[] => log.asked.map(({ type, quality, width, height }) => `${type.slice(6)} ${quality} ${width}x${height}`);

describe('how large', () => {
  test('a large photo is drawn in steps of half, down to 1920, and then to 480', async () => {
    const { out, whole, small, log } = await shrunk({ width: 8000, height: 5000 });
    // and once more at half of it, to look for something fine in
    expect(log.drawn).toEqual(['8000x5000 > 4000x2500', '4000x2500 > 1920x1200', '1920x1200 > 960x600', '960x600 > 480x300', '1920x1200 > 960x600']);
    expect(out).toMatchObject({ width: 1920, height: 1200, flattened: false });
    expect([whole, small]).toEqual(['image/webp 1920x1200', 'image/webp 480x300']);
  });

  test.each([[8000, 5000], [5000, 8000], [6325, 6324], [40_000, 1000], [4799, 4799]])('no canvas is ever larger than Safari takes: %i by %i', async (width, height) => {
    const { log } = await shrunk({ width, height });
    for (const size of log.sizes) { const [wide, tall] = size.split('x').map(Number); expect(wide! * tall!).toBeLessThanOrEqual(FILE_LIMITS.canvas); }
  });

  test.each([
    [3000, 4000, '1440x1920', '360x480'], [1920, 1080, '1920x1080', '480x270'], [1000, 600, '1000x600', '480x288'], [300, 200, '300x200', '300x200'], [1, 1, '1x1', '1x1'],
    [30_000, 3, '1920x1', '480x1'],
  ])('%i by %i becomes %s, and small %s', async (width, height, large, little) => {
    const { out, whole, small } = await shrunk({ width, height });
    expect([whole, small]).toEqual([`image/webp ${large}`, `image/webp ${little}`]);
    expect(`${out.width}x${out.height}`).toBe(large);
  });
});

describe('what it becomes', () => {
  test('what came out counts, not what was asked: a browser that makes a PNG where a WebP was asked makes a JPEG', async () => {
    const made = await shrunk({ width: 1000, height: 500, webp: false });
    expect([made.whole, made.small]).toEqual(['image/jpeg 1000x500', 'image/jpeg 480x240']);
    // it is asked only once
    expect(asked(made)).toEqual(['webp 0.86 1000x500', 'jpeg 0.86 1000x500', 'jpeg 0.86 480x240']);
  });

  test('one that can be seen through stays that way: as a WebP, or as a PNG where that is what the browser makes', async () => {
    const png = pngOf(1000, 500);
    const webp = await shrunk({ width: 1000, height: 500, solid: 100 }, png);
    expect([webp.whole, webp.small, webp.out.flattened]).toEqual(['image/webp 1000x500', 'image/webp 480x240', false]);
    const safari = await shrunk({ width: 1000, height: 500, solid: 100, webp: false, bytes: ({ width }) => (width === 1000 ? MB : 1000) }, png);
    expect([safari.whole, safari.small, safari.out.flattened]).toEqual(['image/png 1000x500', 'image/png 480x240', false]);
    expect(safari.log.asked.some(({ white }) => white)).toBe(false);
  });

  test('a PNG that is solid everywhere is a photo like any other', async () => {
    expect((await shrunk({ width: 1000, height: 500, webp: false }, pngOf(1000, 500))).whole).toBe('image/jpeg 1000x500');
  });

  test('over 1 MB it is less sharp first, and only then smaller', async () => {
    const some = await shrunk({ width: 4000, height: 2500, bytes: ({ quality, width }) => (width === 480 ? 1000 : quality! > 0.7 ? MB + 1 : MB) });
    expect(asked(some)).toEqual(['webp 0.86 1920x1200', 'webp 0.75 1920x1200', 'webp 0.6 1920x1200', 'webp 0.86 480x300']);
    const much = await shrunk({ width: 4000, height: 2500, webp: false, bytes: ({ width }) => (width > 1280 ? MB + 1 : 1000) });
    expect(asked(much)).toEqual(['webp 0.86 1920x1200', 'jpeg 0.86 1920x1200', 'jpeg 0.75 1920x1200', 'jpeg 0.6 1920x1200', 'jpeg 0.6 1600x1000', 'jpeg 0.6 1280x800', 'jpeg 0.86 480x300']);
    expect(much.out).toMatchObject({ width: 1280, height: 800 });
    expect(much.whole).toBe('image/jpeg 1280x800');
  });

  test('a photo that is smaller than those steps is not made larger', async () => {
    const made = await shrink({ width: 1500, height: 1500, bytes: ({ width }) => (width > 1280 ? MB + 1 : 1000) });
    expect(asked(made)).toEqual(['webp 0.86 1500x1500', 'webp 0.75 1500x1500', 'webp 0.6 1500x1500', 'webp 0.6 1280x1280', 'webp 0.86 480x480']);
  });

  test('one that can be seen through and stays too large as a PNG gets white behind it, and says so', async () => {
    const made = await shrunk({ width: 4000, height: 2500, solid: 100, webp: false, bytes: ({ type }) => (type === 'image/png' ? MB + 1 : 1000) }, pngOf(4000, 2500));
    // a PNG is as sharp however it is asked
    expect(asked(made)).toEqual(['webp 0.86 1920x1200', 'png 0.6 1600x1000', 'png 0.6 1280x800', 'jpeg 0.86 1920x1200', 'jpeg 0.86 480x300']);
    expect(made.log.asked.filter(({ white }) => white).map(({ type }) => type)).toEqual(['image/jpeg', 'image/jpeg']);
    expect(made.out).toMatchObject({ width: 1920, height: 1200, flattened: true });
    // what is measured on it is measured with the white
    expect(made.out.pixels(96).data[3]).toBe(255);
  });

  test('the small version of one that can be seen through becomes smaller, not white', async () => {
    const made = await shrunk({ width: 1000, height: 500, solid: 100, webp: false, bytes: ({ width }) => (width > 320 && width < 1000 ? FILE_LIMITS.small + 1 : FILE_LIMITS.small) }, pngOf(1000, 500));
    expect([made.whole, made.small, made.out.flattened]).toEqual(['image/png 1000x500', 'image/png 320x160', false]);
  });

  test('neither version is ever kept over its limit', async () => {
    expect((await shrink({ width: 4000, height: 2500, bytes: () => MB + 1 })).out).toEqual({ ok: false, why: 'broken' });
    expect((await shrink({ width: 4000, height: 2500, bytes: ({ width }) => (width > 480 ? MB : FILE_LIMITS.small + 1) })).out).toEqual({ ok: false, why: 'broken' });
  });
});

describe('what is refused', () => {
  test.each<[string, Way, string | null]>([
    ['40 million points', { width: 8000, height: 5000 }, null],
    ['one row more', { width: 8000, height: 5001 }, 'pixels'],
    ['41 million', { width: 8200, height: 5000 }, 'pixels'],
    ['41 million in WebKit', { width: 8200, height: 5000, webkit: true }, 'pixels'],
    ['24 million in WebKit', { width: 6000, height: 4000, webkit: true }, null],
    ['25 million in WebKit', { width: 6250, height: 4000, webkit: true }, 'pixels-here'],
  ])('%s', async (_, way, why) => {
    const { out, log } = await shrink(way);
    expect(out.ok ? null : out.why).toBe(why);
    // what is too large is never opened
    expect(log.opened).toHaveLength(why ? 0 : 1);
  });

  test('a HEIC this browser does not open, and one that turns out to be too large once it is open', async () => {
    expect((await shrink({ width: 0, height: 0, fails: 'open' }, heic)).out).toEqual({ ok: false, why: 'heic' });
    const large = await shrink({ width: 8200, height: 5000 }, heic);
    expect(large.out).toEqual({ ok: false, why: 'pixels' });
    expect(large.free()).toBe(true);
    expect((await shrink({ width: 6250, height: 4000, webkit: true }, heic)).out).toEqual({ ok: false, why: 'pixels-here' });
    expect((await shrunk({ width: 4000, height: 3000 }, heic)).whole).toBe('image/webp 1920x1440');
  });

  test('no picture at all, one that is cut off, and one that opens as nothing', async () => {
    const none = await shrink({ width: 4, height: 3 }, bytesOf('just some words that go on'));
    expect(none.out).toEqual({ ok: false, why: 'broken' });
    expect(none.log.opened).toHaveLength(0);
    expect((await shrink({ width: 4, height: 3, fails: 'open' })).out).toEqual({ ok: false, why: 'broken' });
    expect((await shrink({ width: 0, height: 0 }, jpegOf(4, 3))).out).toEqual({ ok: false, why: 'broken' });
  });
});

describe('what it asks of the browser', () => {
  test('it opens once, with the kind the bytes say, whatever is measured on it afterwards', async () => {
    for (const [bytes, type] of [[jpegOf(400, 300), 'image/jpeg'], [webpLossy(400, 300), 'image/webp'], [gifOf(400, 300), 'image/gif'], [heic, 'image/heic'], [boxed('avif', 'mif1'), 'image/avif'], [boxed('mif1', 'avif'), 'image/avif']] as const) {
      const { out, log } = await shrunk({ width: 400, height: 300 }, bytes);
      out.pixels(96);
      out.pixels(128);
      expect(log.opened.map((blob) => blob.type)).toEqual([type]);
      expect(new Uint8Array(await log.opened[0]!.arrayBuffer())).toEqual(bytes);
    }
  });

  test('what is measured is as large as was asked, never larger than the photo, and takes no canvas', async () => {
    const { out, log } = await shrunk({ width: 1920, height: 1200, solid: 100 }, pngOf(1920, 1200));
    const sheets = log.sheets.length;
    const seen = [96, 128].map((side) => out.pixels(side));
    expect(seen.map(({ width, height, data }) => [width, height, data.length])).toEqual([[96, 60, 96 * 60 * 4], [128, 80, 128 * 80 * 4]]);
    expect([...seen[0]!.data.slice(0, 4)]).toEqual([100, 100, 100, 100]);
    expect(log.sheets).toHaveLength(sheets);
    expect((await shrunk({ width: 40, height: 20 })).out.pixels(96)).toMatchObject({ width: 40, height: 20 });
  });

  test('what something fine is looked for in is half as large as the photo at the most, and has the white behind it that came there', async () => {
    const sizes = [[8000, 5000], [3000, 4000], [1200, 800], [600, 400]] as const;
    const seen = await Promise.all(sizes.map(async ([width, height]) => { const { near } = (await shrunk({ width, height })).out; return [near.width, near.height, near.data.length / 4]; }));
    expect(seen).toEqual([[960, 600, 576_000], [720, 960, 691_200], [960, 640, 614_400], [600, 400, 240_000]]);
    const white = await shrunk({ width: 4000, height: 2500, solid: 100, webp: false, bytes: ({ type }) => (type === 'image/png' ? MB + 1 : 1000) }, pngOf(4000, 2500));
    expect([white.out.flattened, white.out.near.data[3]]).toEqual([true, 255]);
    expect((await shrunk({ width: 1000, height: 500, solid: 100 }, pngOf(1000, 500))).out.near.data[3]).toBe(100);
  });

  test.each<[string, Partial<Way>]>([
    ['when all went well', {}], ['when it does not open', { fails: 'open' }], ['when it cannot be drawn', { fails: 'draw' }], ['when there is nothing to draw with', { fails: 'pen' }],
    ['when it cannot be read', { fails: 'read' }], ['when no file comes out', { fails: 'file' }], ['when making a file fails', { fails: 'throw' }],
    ['when it is far too large', { bytes: () => MB + 1 }], ['when white came behind it', { solid: 9, webp: false, bytes: ({ type }) => (type === 'image/png' ? MB + 1 : 1000) }],
  ])('every picture and every canvas is let go %s', async (_, way) => {
    const { out, free } = await shrink({ width: 8000, height: 5000, ...way }, pngOf(8000, 5000));
    if (way.fails) expect(out).toEqual({ ok: false, why: 'broken' });
    expect(free()).toBe(true);
  });

  test('the rest of the page gets its turn between two things that take long, and hears how far it is', async () => {
    const { steps, log } = await shrunk({ width: 8000, height: 5000, webp: false });
    log.idle.forEach((turn, at) => { if (at > 0) expect(turn).toBeGreaterThan(log.idle[at - 1]!); });
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(new Set(steps).size).toBeGreaterThanOrEqual(4);
    expect([steps[0]! > 0, steps.at(-1)]).toEqual([true, 1]);
  });
});

describe('what is measured', () => {
  /** Points as a canvas gives them, each as it is said for its column and row. */
  const points = (width: number, height: number, at: (x: number, y: number) => readonly [number, number, number, number]): Points =>
    ({ width, height, data: Uint8ClampedArray.from(Array.from({ length: width * height }, (_, n) => at(n % width, Math.floor(n / width))).flat()) });
  const [dark, light] = [[16, 24, 32, 255], [255, 246, 220, 255]] as const;

  test('every point is the average of a block, so a bright streak counts for all the room it takes', () => {
    // 24 points high in a photo of 1920, which is 6 in the small version: it covers two fifths of one row and four of the next
    const small = averaged(points(480, 320, (_, y) => (y >= 107.5 && y < 113.5 ? light : dark)), 96);
    expect([small.width, small.height]).toEqual([96, 64]);
    const rows = Array.from({ length: 64 }, (_, y) => small.data[y * 96 * 4]!);
    expect(rows.flatMap((red, y) => (red === 16 ? [] : [[y, red]]))).toEqual([[21, 112], [22, 207]]);
  });

  test('a block that is no whole number of points takes a part of those at its edge', () => {
    expect([...averaged(points(3, 1, (x) => [x * 90, 0, 0, 255]), 2).data]).toEqual([30, 0, 0, 255, 150, 0, 0, 255]);
  });

  test('of what can be seen through, the colour of what is there counts', () => {
    expect([...averaged(points(4, 1, (x) => (x === 0 ? [200, 100, 50, 255] : x === 1 ? [0, 0, 0, 0] : [9, 9, 9, 0])), 2).data]).toEqual([200, 100, 50, 128, 0, 0, 0, 0]);
  });

  test('what is small enough stays as it is', () => {
    const small = points(5, 4, (x, y) => [x, y, x * y, 255]);
    expect(averaged(small, 96)).toEqual(small);
  });
});

describe('the browser itself', () => {
  test.each([['Apple Computer, Inc.', true], ['Google Inc.', false], ['', false]])('made by %j: webkit is %s', (vendor, webkit) => {
    vi.stubGlobal('navigator', { vendor });
    expect(browserDrawing().webkit).toBe(webkit);
  });

  test('a photo is opened upright, never by an address, and a canvas is as large as asked', async () => {
    const open = vi.fn(async () => 'opened');
    vi.stubGlobal('navigator', { vendor: '' });
    vi.stubGlobal('createImageBitmap', open);
    vi.stubGlobal('document', { createElement: (name: string) => ({ name }) });
    const blob = new Blob([exifSegment(cameraNote(6)) as BlobPart]);
    expect(await browserDrawing().open(blob)).toBe('opened');
    expect(open.mock.calls).toEqual([[blob, { imageOrientation: 'from-image' }]]);
    expect(browserDrawing().canvas(40, 30)).toEqual({ name: 'canvas', width: 40, height: 30 });
  });
});
