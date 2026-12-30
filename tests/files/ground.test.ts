import { afterEach, describe, expect, test, vi } from 'vitest';
import { darkCopy, darkCopyThere, photoOfDrawing, type GroundTools } from '../../src/files/ground';
import type { NewFile, SeenFile } from '../../src/files/types';
import { pngOf } from '../helpers/file-bytes';
import { fakeDrawing, said } from '../helpers/fake-drawing';
import { fakeFiles, filesContext } from '../helpers/files';

// A picture of the house made into what can lie under a plan. What a real browser draws, only a browser can show.

const stops: (() => void)[] = [];
afterEach(() => { stops.splice(0).forEach((stop) => { stop(); }); vi.unstubAllGlobals(); });

const PATH = '<path d="M4 4h16v16H4z"/>';
const svg = (size: string): string => `<svg xmlns="http://www.w3.org/2000/svg" ${size}>${PATH}</svg>`;

/** Files with these contents, and what is found by a name in them. */
function library(files: Partial<SeenFile>[], bytes: Record<string, string | Uint8Array> = {}) {
  const source = fakeFiles(files, Object.fromEntries(Object.entries(bytes).map(([name, is]) => [name, typeof is === 'string' ? new TextEncoder().encode(is) : is])));
  return { source, found: (name: string, kind: SeenFile['kind'] = 'photo') => filesContext(source).find(name, kind)! };
}
const drawingOf = (text: string | Uint8Array, name = 'camper-tekening') => library([{ name, kind: 'icon' }], { [name]: text }).found(name, 'icon');

/** Tools that write down what they were asked, and draw a picture of that size, or what the test wants. */
function toolsOf(draw?: GroundTools['draw']) {
  const asked: { type: string; text: string; size: string; change: string }[] = [];
  const tools: GroundTools = {
    async draw(source, { w, h }, change) {
      asked.push({ type: source.type, text: await source.text(), size: `${w}x${h}`, change });
      if (draw) return draw(source, { w, h }, change);
      const fake = fakeDrawing({ width: w, height: h });
      stops.push(fake.stop);
      tools.prepare = { drawing: fake.drawing, colours: async () => ({ colours: [], average: '' }), font: async () => {} };
      return new Blob([pngOf(w, h) as BlobPart], { type: 'image/png' });
    },
  };
  return { tools, asked };
}
const size = (file: NewFile | null) => file && [file.width, file.height];

describe('a drawing', () => {
  test('becomes a photo as large as one may be, with everything a photo has', async () => {
    const { tools, asked } = toolsOf();
    const file = (await photoOfDrawing(drawingOf(svg('width="200" height="80" viewBox="0 0 200 80"')), 'ondergrond', tools))!;
    expect(file).toMatchObject({ name: 'camper-tekening-ondergrond', kind: 'photo', width: 1920, height: 768 });
    expect([said(file.whole), said(file.small!), typeof file.light]).toEqual(['image/webp 1920x768', 'image/webp 480x192', 'string']);
    // with a size of its own, as not every browser draws one without
    expect(asked).toEqual([{ type: 'image/svg+xml', text: svg('width="1920" height="768" viewBox="0 0 200 80"'), size: '1920x768', change: 'none' }]);
  });

  test.each([
    ['viewBox="0 0 24 24"', [1920, 1920]],
    ['viewBox="-10 -10 400 100"', [1920, 480]],
    ['viewBox="0 0 80 200"', [768, 1920]],
    ['width="100%" height="50%" viewBox="0 0 300 100"', [1920, 640]],
    ['width="300" viewBox="0 0 200 100"', [1920, 960]],
    // the size it says it has goes before the place it draws in
    ['width="200px" height="80px" viewBox="0 0 24 24"', [1920, 768]],
    ['width="200" height="80"', [1920, 768]],
    // a line has a side of one point at least
    ['viewBox="0 0 90000 1"', [1920, 1]],
  ])('%s', async (own, sides) => {
    const { tools, asked } = toolsOf();
    expect(size(await photoOfDrawing(drawingOf(svg(own)), 'ondergrond', tools))).toEqual(sides);
    expect(asked[0]!.text).toMatch(new RegExp(`^<svg (?=[^>]*width="${sides[0]}")(?=[^>]*height="${sides[1]}")(?=[^>]*viewBox=")[^>]*>`));
    expect(asked[0]!.text.match(/ (?:width|height)="/g)).toHaveLength(2);
  });

  test('that is not one, or not there, becomes nothing and is not drawn', async () => {
    const { tools, asked } = toolsOf();
    expect(await photoOfDrawing(drawingOf('no drawing'), 'ondergrond', tools)).toBeNull();
    const { source, found } = library([{ name: 'plan', kind: 'icon' }]);
    source.bytes.mockResolvedValue(null);
    expect(await photoOfDrawing(found('plan', 'icon'), 'ondergrond', tools)).toBeNull();
    source.bytes.mockRejectedValue(new Error('away'));
    expect(await photoOfDrawing(found('plan', 'icon'), 'ondergrond', tools)).toBeNull();
    expect(asked).toEqual([]);
  });
});

describe('a photo for the dark', () => {
  const { source, found } = library([{ name: 'camper-tekening', width: 1600, height: 900 }], { 'camper-tekening': 'the whole photo' });

  test('is the same one turned around once, as large as it was', async () => {
    const { tools, asked } = toolsOf();
    const file = (await darkCopy(found('camper-tekening'), 'donker', tools))!;
    expect(file).toMatchObject({ name: 'camper-tekening-donker', kind: 'photo', width: 1600, height: 900 });
    expect(asked).toEqual([{ type: 'image/webp', text: 'the whole photo', size: '1600x900', change: 'invert' }]);
    expect(source.bytes).toHaveBeenLastCalledWith(found('camper-tekening').info.id, 'whole');
  });

  test('is made of one that is not kept yet too', async () => {
    const { tools, asked } = toolsOf();
    const whole = pngOf(1920, 768);
    expect(await darkCopy({ name: 'camper-ondergrond', kind: 'photo', whole, width: 1920, height: 768 }, 'donker', tools)).toMatchObject({ name: 'camper-ondergrond-donker', width: 1920, height: 768 });
    expect(asked).toEqual([{ type: 'image/png', text: await new Blob([whole as BlobPart]).text(), size: '1920x768', change: 'invert' }]);
  });

  test('is nothing when it cannot be drawn, or when what was drawn is no picture', async () => {
    const draws: GroundTools['draw'][] = [async () => { throw new Error('no canvas'); }, async () => new Blob([]), async () => new Blob([svg('viewBox="0 0 9 9"')])];
    for (const draw of draws) expect(await darkCopy(found('camper-tekening'), 'donker', toolsOf(draw).tools)).toBeNull();
    const unknown = library([{ name: 'oud', width: undefined, height: undefined }]);
    expect(await darkCopy(unknown.found('oud'), 'donker', toolsOf().tools)).toBeNull();
  });
});

describe('the name', () => {
  test('keeps its ending, however long that of the file is', async () => {
    const long = 'plattegrond-van-de-hele-camper-met-luife';
    expect(long).toHaveLength(40);
    const name = async (from: string) => (await photoOfDrawing(drawingOf(svg('viewBox="0 0 9 9"'), from), 'ondergrond', toolsOf().tools))!.name;
    expect(await name(long)).toBe('plattegrond-van-de-hele-campe-ondergrond');
    // no two dashes where it was cut
    expect(await name('plattegrond-van-de-hele-tent-nummer-twee')).toBe('plattegrond-van-de-hele-tent-ondergrond');
  });

  test('gets a number where it means something else, and none where it is the same copy again', async () => {
    const { source, found } = library([{ name: 'camper' }, { name: 'camper-donker' }]);
    const add = async () => source.add((await darkCopy(found('camper'), 'donker', toolsOf().tools))!);
    expect(await add()).toMatchObject({ file: { name: 'camper-donker-2', kind: 'photo' }, same: false });
    expect(await add()).toMatchObject({ file: { name: 'camper-donker-2' }, same: true });
    expect(source.view().files).toHaveLength(3);
  });
});

describe('a copy for the dark that is there already', () => {
  const photo: Partial<SeenFile> = { name: 'camper', width: 1920, height: 768, average: '#f0e4d2' };
  const copy: Partial<SeenFile> = { name: 'camper-donker', width: 1920, height: 768, average: '#0f1b2d' };
  const found = (files: Partial<SeenFile>[], of: Partial<SeenFile> = photo) => { const { source } = library([of, ...files]); return darkCopyThere(source.view().files[0]!, 'donker', source.view().files)?.name; };

  test('is known by its name, its size and its colour, as no two browsers make the same bytes of it', () => {
    expect(found([copy])).toBe('camper-donker');
    // a photo is never kept exactly as it was drawn
    expect(found([{ ...copy, average: '#121a2f' }])).toBe('camper-donker');
    expect(found([{ ...copy, name: 'nacht', aliases: ['camper-donker'] }])).toBe('nacht');
    // somebody's own photo had the name first
    expect(found([{ ...copy, average: '#402010' }, { ...copy, name: 'camper-donker-2' }])).toBe('camper-donker-2');
  });

  test('is not any other photo with that name, nor one that cannot be read', () => {
    expect(found([])).toBeUndefined();
    const others: Partial<SeenFile>[] = [{ average: '#0f1b40' }, { average: '#f0e4d2' }, { average: undefined }, { width: 1919 }, { height: 767 }, { name: 'nacht' }, { lost: 'missing' }, { kind: 'icon' }];
    for (const other of others) expect(found([{ ...copy, ...other }]), JSON.stringify(other)).toBeUndefined();
    expect(found([copy], { ...photo, average: undefined })).toBeUndefined();
    expect(found([{ ...copy, width: undefined, height: undefined }], { ...photo, width: undefined, height: undefined })).toBeUndefined();
  });
});

/** A page that draws without drawing, and lets a picture be read or not. */
function browser({ reads = true, pen = true, file = true } = {}) {
  const [log, sheets, addresses]: [string[], { width: number; height: number }[], string[]] = [[], [], []];
  const close = vi.fn();
  vi.stubGlobal('Image', class { src = ''; async decode() { addresses.push(this.src); if (!reads) throw new Error('broken'); } });
  vi.stubGlobal('createImageBitmap', async () => { if (!reads) throw new Error('broken'); return { close }; });
  vi.stubGlobal('document', { createElement: () => {
    const with_ = {
      globalCompositeOperation: 'source-over', fillStyle: '#000000',
      fillRect: (...where: number[]) => { log.push(`${with_.globalCompositeOperation} ${with_.fillStyle} ${where.join(' ')}`); },
      drawImage: (_from: unknown, ...where: number[]) => { log.push(`${with_.globalCompositeOperation} picture ${where.join(' ')}`); },
    };
    const sheet = { width: 0, height: 0, getContext: () => (pen ? with_ : null), toBlob: (done: (blob: Blob | null) => void, type: string) => { log.push(type); done(file ? new Blob(['drawn'], { type }) : null); } };
    sheets.push(sheet);
    return sheet;
  } });
  return { log, addresses, close, free: () => sheets.length > 0 && sheets.every(({ width, height }) => width === 0 && height === 0) };
}

describe('in the browser', () => {
  const { found } = library([{ name: 'camper', width: 1600, height: 900 }]);

  // what comes out of these canvases is no picture, so there is nothing to keep of it
  test('a drawing is drawn on white, from an address with all of it', async () => {
    const page = browser();
    await photoOfDrawing(drawingOf(svg('viewBox="0 0 200 80"')), 'ondergrond');
    expect(page.log).toEqual(['source-over #ffffff 0 0 1920 768', 'source-over picture 0 0 1920 768', 'image/png']);
    expect(page.addresses).toEqual([expect.stringMatching(/^data:image\/svg\+xml,%3Csvg/)]);
    expect(page.free()).toBe(true);
  });

  test('a photo is turned around on the canvas itself, after it is drawn', async () => {
    const page = browser();
    await darkCopy(found('camper'), 'donker');
    expect(page.log).toEqual(['source-over #ffffff 0 0 1600 900', 'source-over picture 0 0 1600 900', 'difference #ffffff 0 0 1600 900', 'image/png']);
    expect([page.free(), page.close.mock.calls.length]).toEqual([true, 1]);
  });

  test('nothing comes of a picture that does not load, or of a canvas that gives nothing, and nothing is held', async () => {
    for (const how of [{ reads: false }, { pen: false }, { file: false }]) {
      const page = browser(how);
      expect(await darkCopy(found('camper'), 'donker')).toBeNull();
      expect(await photoOfDrawing(drawingOf(svg('viewBox="0 0 9 9"')), 'ondergrond')).toBeNull();
      if (how.reads !== false) expect([page.free(), page.close.mock.calls.length]).toEqual([true, 1]);
    }
  });
});
