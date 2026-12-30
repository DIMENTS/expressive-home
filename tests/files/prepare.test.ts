import { afterEach, describe, expect, test, vi } from 'vitest';
import { checkFile } from '../../src/files/check';
import { FILE_LIMITS } from '../../src/files/limits';
import { prepareFile, type PrepareTools } from '../../src/files/prepare';
import { cleanSvg } from '../../src/files/svg-clean';
import { svgAddress } from '../../src/files/svg-clean';
import { lightFrom } from '../../src/theme/photo-light';
import { bytesOf, cameraNote, chunk, exifSegment, gifOf, gifPicture, high, jpegOf, piece, pngOf, webpWide, woff2Of } from '../helpers/file-bytes';
import { fakeDrawing, said, type Way } from '../helpers/fake-drawing';

const stops: (() => void)[] = [];
afterEach(() => { stops.splice(0).forEach((stop) => { stop(); }); vi.unstubAllGlobals(); });

const letters = (text: string): Uint8Array => new TextEncoder().encode(text);
const svg = (inside: string, viewBox = 'viewBox="0 0 24 24"'): Uint8Array => letters(`<svg xmlns="http://www.w3.org/2000/svg" ${viewBox}>${inside}</svg>`);
const PATH = '<path d="M4 4h16v16H4z"/>';
const heic = (() => { const inside = bytesOf('ftyp', 'heic', [0, 0, 0, 0], 'mif1', 'heic'); return bytesOf(high(inside.length + 4, 4), inside, new Uint8Array(20)); })();
/** A camera wrote in it that it has to be turned a quarter. */
const lying = webpWide(1600, 1000, 8, [piece('EXIF', cameraNote(6))]);
/** Filled up with nothing until it is so large. */
const long = (bytes: Uint8Array, length: number): Uint8Array => { const all = new Uint8Array(length); all.set(bytes); return all; };

function toolsOf(way: Partial<Way> = {}, font: PrepareTools['font'] = async () => {}) {
  const fake = fakeDrawing({ width: 1600, height: 1000, ...way });
  stops.push(fake.stop);
  return { drawing: fake.drawing, colours: vi.fn(async () => ({ colours: ['#c81e28'], average: '#aa1111' })), font: vi.fn(font), log: fake.log };
}

/** Makes something to keep of these bytes, and gives what it said of it on the way. */
async function prepared(bytes: Uint8Array, tools: PrepareTools = toolsOf()) {
  const read = vi.fn(async () => bytes);
  const steps: [string, number][] = [];
  const out = await prepareFile({ name: 'IMG_2041.JPG', size: bytes.length, bytes: read }, 'avondmeer', (...step) => { steps.push(step); }, tools);
  return { out, steps, read };
}
async function made(bytes: Uint8Array, tools?: PrepareTools) {
  const { out, steps } = await prepared(bytes, tools);
  if (!out.ok) throw new Error(out.why);
  return { ...out.made, steps };
}

describe('something to keep', () => {
  test('of a photo: both versions, its light, its size and its colours', async () => {
    const { file, preview, ...how } = await made(jpegOf(1600, 1000), toolsOf());
    const { whole, small, light, ...rest } = file;
    expect(rest).toEqual({ name: 'avondmeer', kind: 'photo', width: 1600, height: 1000, colours: ['#646464'], average: '#646464' });
    expect([said(whole), said(small!)]).toEqual(['image/webp 1600x1000', 'image/webp 480x300']);
    const map = lightFrom(light!)!;
    expect(map).toMatchObject({ cols: 24, rows: 15 });
    // also of what is so fine that the small one has nothing of it
    expect([map.finest!.length, new Set(map.finest)]).toEqual([360 * 4 * 2, new Set([100])]);
    expect(how).toMatchObject({ turned: false, first: false, flattened: false });
    expect(preview.slice(0, 23)).toBe('data:image/webp;base64,');
    expect(new Uint8Array(Buffer.from(preview.slice(23), 'base64'))).toEqual(small);
  });

  test('a photo in a browser that makes no WebP is shown as what it became', async () => {
    expect((await made(jpegOf(1600, 1000), toolsOf({ webp: false }))).preview).toMatch(/^data:image\/jpeg;base64,/);
  });

  test('of an icon: only what was left of it after cleaning, with its colours', async () => {
    const tools = toolsOf();
    const { file, preview, ...how } = await made(svg(`<script>go()</script>${PATH}`), tools);
    const clean = cleanSvg(new TextDecoder().decode(svg(PATH)))!;
    expect(file).toEqual({ name: 'avondmeer', kind: 'icon', whole: letters(clean), colours: ['#c81e28'], average: '#aa1111' });
    expect(tools.colours).toHaveBeenCalledExactlyOnceWith(clean);
    expect(preview).toBe(svgAddress(clean));
    expect(how).toMatchObject({ turned: false, first: false, flattened: false });
    // what an editor for Windows puts in front of it is no part of it
    expect((await made(letters(`\ufeff${new TextDecoder().decode(svg(PATH))}`))).file.whole).toEqual(letters(clean));
  });

  test('of a font: its bytes as they are, after the browser loaded it', async () => {
    const [bytes, tools] = [woff2Of([0, 1, 10]), toolsOf()];
    const { file, preview, ...how } = await made(bytes, tools);
    expect(file).toEqual({ name: 'avondmeer', kind: 'font', whole: bytes });
    expect(tools.font).toHaveBeenCalledExactlyOnceWith(bytes);
    expect(preview).toBe('');
    expect(how).toMatchObject({ turned: false, first: false, flattened: false });
  });

  test.each<[string, Uint8Array, Partial<Way>, object]>([
    ['one that lay on its side', jpegOf(1600, 1000, { before: [exifSegment(cameraNote(6))] }), {}, { turned: true, first: false, flattened: false }],
    ['a WebP that says so and that the browser leaves on its side', lying, {}, { turned: false }],
    ['a WebP that the browser does turn', lying, { width: 1000, height: 1600 }, { turned: true }],
    ['a large one that it does not, and of which hardly any side is the longest', webpWide(6000, 5999, 8, [piece('EXIF', cameraNote(6))]), { width: 6000, height: 5999 }, { turned: false }],
    ['a GIF that moves', gifOf(1600, 1000, [gifPicture(1600, 1000), gifPicture(1600, 1000)]), {}, { turned: false, first: true, flattened: false }],
    ['a GIF that does not', gifOf(1600, 1000), {}, { turned: false, first: false, flattened: false }],
    ['a PNG that moves', pngOf(1600, 1000, [chunk('acTL', [0, 0, 0, 2, 0, 0, 0, 0])]), {}, { first: true }],
    ['a WebP that moves', webpWide(1600, 1000, 2), {}, { first: true }],
    ['one that got white behind it', pngOf(1600, 1000), { solid: 9, webp: false, bytes: ({ type }) => (type === 'image/png' ? FILE_LIMITS.photo + 1 : 1000) }, { flattened: true, first: false }],
    ['a HEIC', heic, {}, { turned: false, first: false, flattened: false }],
  ])('it says what was done to %s', async (_, bytes, way, how) => { expect(await made(bytes, toolsOf(way))).toMatchObject(how); });
});

describe('what cannot be kept', () => {
  const none = async (): Promise<void> => { throw new Error('no font'); };
  const { input, icon, font } = FILE_LIMITS;
  test.each<[string, Uint8Array, string, Partial<Way>?, PrepareTools['font']?]>([
    ['nothing', new Uint8Array(), 'other'],
    ['words', letters('just some words that go on'), 'other'],
    ['a page', letters('<!doctype html><html><svg/></html>'), 'other'],
    ['a font that is not packed for the web', bytesOf('OTTO', new Uint8Array(40)), 'font'],
    ['a font that is cut off', woff2Of([0, 1]).slice(0, -4), 'font-broken'],
    ['a font the browser does not load', woff2Of([0, 1]), 'font-broken', {}, none],
    ['a font that goes wrong at once', woff2Of([0, 1]), 'font-broken', {}, () => { throw new Error('no font'); }],
    ['a drawing with words of its own', letters(`<!DOCTYPE svg [<!ENTITY a "b">]><svg viewBox="0 0 1 1">${PATH}</svg>`), 'svg'],
    ['a drawing that is broken', letters('<svg viewBox="0 0 24 24"><path'), 'svg'],
    ['a drawing without a size', svg(PATH, ''), 'svg'],
    ['a drawing with too much in it', svg(PATH.repeat(2001)), 'svg'],
    ['a drawing of which nothing is left', svg('<script>go()</script><text>hello</text>'), 'svg-empty'],
    ['a photo of 41 million points', jpegOf(8200, 5000), 'pixels'],
    ['a photo of 25 million points in WebKit', jpegOf(6250, 4000), 'pixels-here', { webkit: true }],
    ['a HEIC that this browser cannot read', heic, 'heic', { fails: 'open' }],
    ['a photo that is cut off in its head', jpegOf(1600, 1000).slice(0, 60), 'broken'],
    ['a photo that is cut off after it', jpegOf(1600, 1000).slice(0, -6), 'broken', { fails: 'open' }],
    ['a photo that cannot be drawn', jpegOf(1600, 1000), 'broken', { fails: 'draw' }],
  ])('%s says why', async (_, bytes, why, way, load) => { expect((await prepared(bytes, toolsOf(way, load))).out).toEqual({ ok: false, why }); });

  test.each<[string, Uint8Array, number]>([
    ['a font', long(woff2Of([0, 1]), font + 1), font],
    ['a drawing', svg(`${PATH}<!--${' '.repeat(icon)}-->`), icon],
    ['a photo', long(jpegOf(1600, 1000), input + 1), input],
  ])('%s that is too large says how large it may be', async (_, bytes, limit) => { expect((await prepared(bytes)).out).toEqual({ ok: false, why: 'big', limit }); });

  test('of more than 25 MB nothing is read, and of exactly that much it is', async () => {
    const tools = toolsOf();
    const more = await prepared(long(jpegOf(1600, 1000), input + 1), tools);
    expect(more.read).not.toHaveBeenCalled();
    expect(more.steps).toEqual([]);
    expect(tools.log.opened).toHaveLength(0);
    expect((await prepared(long(jpegOf(1600, 1000), input), tools)).out.ok).toBe(true);
  });

  test('a file that went away before it was read', async () => {
    const out = await prepareFile({ name: 'a.jpg', size: 9, bytes: async () => { throw new Error('gone'); } }, 'a', undefined, toolsOf());
    expect(out).toEqual({ ok: false, why: 'broken' });
  });
});

/** A browser whose files hold nothing but what belongs in them. */
const neat = (way: Partial<Way> = {}): PrepareTools => toolsOf({ bytes: () => 0, ...way });
test.each<[string, Uint8Array, object, Partial<Way>?]>([
  ['a photo', jpegOf(1600, 1000), { type: 'image/webp', width: 1600, height: 1000 }],
  ['a large one', jpegOf(6000, 4000), { type: 'image/webp', width: 1920, height: 1280 }, { width: 6000, height: 4000 }],
  ['one smaller than its small version may be', pngOf(3, 2), { type: 'image/webp', width: 3, height: 2 }, { width: 3, height: 2 }],
  ['one of a browser that makes no WebP', jpegOf(1600, 1000), { type: 'image/jpeg', width: 1600, height: 1000 }, { webp: false }],
  ['one to see through of such a browser', pngOf(1600, 1000), { type: 'image/png', width: 1600, height: 1000 }, { webp: false, solid: 9 }],
  ['one that got white behind it', pngOf(1600, 1000), { type: 'image/jpeg', width: 1600, height: 1000 }, { webp: false, solid: 9, bytes: ({ type }) => (type === 'image/png' ? FILE_LIMITS.photo + 1 : 0) }],
  ['one that lay on its side', jpegOf(1600, 1000, { before: [exifSegment(cameraNote(6))] }), { type: 'image/webp', width: 1000, height: 1600 }, { width: 1000, height: 1600 }],
  ['one that moved', gifOf(1600, 1000, [gifPicture(1600, 1000), gifPicture(1600, 1000)]), { type: 'image/webp', width: 1600, height: 1000 }],
  ['a HEIC', heic, { type: 'image/webp', width: 1600, height: 1000 }],
  ['an icon', svg(`<script>go()</script>${PATH}`), { type: 'image/svg+xml' }],
  ['a font', woff2Of([0, 1, 10]), { type: 'font/woff2' }],
  ['a font of any weight', woff2Of([0, 1, 47]), { type: 'font/woff2', variable: true }],
])('whoever looks at it once more takes %s exactly as it was made', async (_, bytes, is, way) => {
  const { file } = await made(bytes, neat(way));
  expect(checkFile(file)).toEqual({ ...is, whole: file.whole, ...(file.small ? { small: file.small } : {}) });
});

describe('how far it is', () => {
  test('a photo is read, made smaller and checked, in that order', async () => {
    const { steps } = await made(jpegOf(1600, 1000));
    expect([...new Set(steps.map(([step]) => step))]).toEqual(['reading', 'smaller', 'checking']);
    const smaller = steps.filter(([step]) => step === 'smaller').map(([, done]) => done);
    expect(smaller).toEqual([...smaller].sort((a, b) => a - b));
    expect([smaller[0], smaller.at(-1)]).toEqual([0, 1]);
  });

  test('the rest of the page gets its turn before everything that is measured of a photo, and between the pieces of its colours', async () => {
    const turns = vi.spyOn(globalThis, 'setTimeout');
    const steps: [string, number][] = [];
    await prepareFile({ name: 'a', size: 10, bytes: async () => jpegOf(1600, 1000) }, 'a', (step) => { steps.push([step, turns.mock.calls.length]); }, toolsOf());
    // its light, its points for the colours, and the four pieces of those
    expect(turns.mock.calls.length - steps.find(([step]) => step === 'checking')![1]).toBe(6);
    turns.mockRestore();
  });

  test('there is nothing to make smaller of a font or an icon', async () => {
    for (const bytes of [woff2Of([0]), svg(PATH)]) expect((await made(bytes)).steps).toEqual([['reading', 0], ['checking', 0]]);
  });
});

test('in a browser a font is only tried, and never comes on the page', async () => {
  const tried: unknown[][] = [];
  let works = true;
  vi.stubGlobal('navigator', { vendor: '' });
  vi.stubGlobal('document', { fonts: { add: () => { throw new Error('on the page'); } } });
  vi.stubGlobal('FontFace', class { constructor(...given: unknown[]) { tried.push(given); } async load(): Promise<void> { if (!works) throw new Error('no font'); } });
  const bytes = woff2Of([0, 1]);
  const file = { name: 'a.woff2', size: bytes.length, bytes: async () => bytes };
  expect(await prepareFile(file, 'a')).toMatchObject({ ok: true, made: { file: { name: 'a', kind: 'font' } } });
  expect(tried).toEqual([['eh-check', bytes]]);
  works = false;
  expect(await prepareFile(file, 'a')).toEqual({ ok: false, why: 'font-broken' });
});
