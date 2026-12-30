import { afterEach, describe, expect, test, vi } from 'vitest';
import type { PrepareTools } from '../../../src/files/prepare';
import { redFlags } from '../../../src/widgets/flags';
import { parseWidgetFile } from '../../../src/widgets/widget-file';
import { pasteImage } from '../../../src/widgets/workbench/paste-image';
import { bytesOf, cameraNote, exifSegment, jpegOf, pngOf, woff2Of } from '../../helpers/file-bytes';
import { fakeDrawing, said, type Way } from '../../helpers/fake-drawing';

// A picture that is pasted in the code of a widget becomes a text there, and nothing of where it was taken comes along.

const stops: (() => void)[] = [];
afterEach(() => { stops.splice(0).forEach((stop) => { stop(); }); });

function toolsOf(way: Partial<Way> = {}) {
  const fake = fakeDrawing({ width: 1600, height: 1000, ...way });
  stops.push(fake.stop);
  return { drawing: fake.drawing, colours: vi.fn(async () => ({ colours: ['#c81e28'], average: '#aa1111' })), font: vi.fn(async () => {}), log: fake.log, free: fake.free };
}

/** What the clipboard holds: files, by their type, and texts. It can only be read while the paste goes on. */
function clipboard(files: [string, Uint8Array][], texts: Record<string, string> = {}): DataTransfer {
  let open = true;
  queueMicrotask(() => { open = false; });
  const during = <T>(value: T): T => { if (!open) throw new Error('the paste is over'); return value; };
  const items = [
    ...Object.keys(texts).map((type) => ({ kind: 'string', type, getAsFile: () => null })),
    ...files.map(([type, bytes]) => ({ kind: 'file', type, getAsFile: () => during(new File([bytes as BlobPart], 'image.png', { type })) })),
  ];
  return { getData: (type: string) => during(texts[type] ?? ''), get items() { return during(items); } } as unknown as DataTransfer;
}
const photo = (bytes = jpegOf(1600, 1000)): DataTransfer => clipboard([['image/png', bytes]]);
async function pasted(data: DataTransfer, tools: PrepareTools = toolsOf()): Promise<string> {
  const got = await pasteImage(data, tools);
  if (!got.ok) throw new Error(got.why);
  return got.address;
}
const bytesIn = (address: string): Uint8Array => new Uint8Array(Buffer.from(address.slice(address.indexOf(',') + 1), 'base64'));
/** How large a picture becomes that takes so many bytes a point at its sharpest. */
const heavy = (each: number): Way['bytes'] => ({ width, height, quality }) => Math.round(width * height * each * (quality ?? 1));
/** What stands out in a widget with this in it, in every part of it. */
function flagsOf(address: string): string[] {
  const read = parseWidgetFile({
    format: 'expressive-home-widget', version: 2, id: 'w', name: { nl: 'W' }, permissions: [], html: `<img src="${address}" alt="">`, css: `p { background: url(${address}) }`, js: `const photo = '${address}';`,
  });
  if (!read.ok) throw new Error(read.field);
  return redFlags(read.widget).map(({ flag }) => flag);
}

describe('a photo', () => {
  test('that is small enough as it is made anew comes in so', async () => {
    const tools = toolsOf({ width: 300, height: 200 });
    const address = await pasted(photo(jpegOf(300, 200)), tools);
    expect(address).toMatch(/^data:image\/webp;base64,[\w+/]+=*$/);
    expect(said(bytesIn(address))).toBe('image/webp 300x200');
    expect(tools.log.opened).toHaveLength(1);
  });

  test('is made smaller first, until it is at most 30 kB', async () => {
    const tools = toolsOf({ bytes: heavy(0.2) });
    const address = await pasted(photo(), tools);
    expect(said(bytesIn(address))).toBe('image/webp 400x250');
    expect(bytesIn(address).length).toBeLessThanOrEqual(30_000);
    expect(tools.log.asked.slice(-2).map(({ width, quality }) => [width, quality])).toEqual([[640, 0.75], [400, 0.75]]);
    // never much smaller in one go, as points would be skipped
    expect(tools.log.drawn.slice(-3)).toEqual(['1600x1000 > 800x500', '800x500 > 640x400', '640x400 > 400x250']);
    expect(tools.free()).toBe(true);
  });

  test('then less sharp, and no more than four times', async () => {
    const tools = toolsOf({ bytes: heavy(0.7) });
    expect(said(bytesIn(await pasted(photo(), tools)))).toBe('image/webp 320x200');
    expect(tools.log.asked.slice(-4).map(({ width, quality }) => [width, quality])).toEqual([[640, 0.75], [400, 0.75], [320, 0.75], [320, 0.5]]);
  });

  test('that does not fit then is too large, and nothing is held of it', async () => {
    const tools = toolsOf({ bytes: ({ width }) => (width > 480 ? 900_000 : 100_000) });
    expect(await pasteImage(photo(), tools)).toEqual({ ok: false, why: 'too-big' });
    expect(tools.log.asked.slice(-5).map(({ width }) => width)).toEqual([480, 640, 400, 320, 320]);
    expect(tools.free()).toBe(true);
  });

  test('is a JPEG in a browser that makes no WebP, with white behind what could be seen through', async () => {
    const tools = toolsOf({ webp: false, bytes: heavy(0.2) });
    expect(said(bytesIn(await pasted(photo(), tools)))).toBe('image/jpeg 400x250');
    const clear = toolsOf({ webp: false, solid: 100, width: 200, height: 100 });
    const address = await pasted(photo(pngOf(200, 100)), clear);
    expect(address).toMatch(/^data:image\/jpeg;base64,/);
    expect(clear.log.asked.at(-1)).toMatchObject({ type: 'image/jpeg', width: 200, white: true });
  });

  test('says nothing of where and with what it was taken', async () => {
    const taken = jpegOf(1600, 1000, { before: [exifSegment(cameraNote(6))] });
    expect(flagsOf(`data:image/jpeg;base64,${Buffer.from(taken).toString('base64')}`)).toContain('photo-data');
    expect(flagsOf(await pasted(photo(taken)))).toEqual([]);
  });

  test('that has too many points for a browser is too large; one that cannot be read is no picture', async () => {
    expect(await pasteImage(photo(jpegOf(9000, 9000)), toolsOf())).toEqual({ ok: false, why: 'too-big' });
    expect(await pasteImage(photo(), toolsOf({ fails: 'open' }))).toEqual({ ok: false, why: 'not-a-picture' });
    expect(await pasteImage(photo(new Uint8Array(20)), toolsOf())).toEqual({ ok: false, why: 'not-a-picture' });
  });

  test('of which the second time goes wrong is no error for the page', async () => {
    const tools = toolsOf({ bytes: heavy(0.2) });
    const { open } = tools.drawing;
    let times = 0;
    tools.drawing.open = async (blob) => { if ((times += 1) > 1) throw new Error('no memory'); return open(blob); };
    expect(await pasteImage(photo(), tools)).toEqual({ ok: false, why: 'not-a-picture' });
    expect(times).toBe(2);
  });
});

describe('a drawing', () => {
  const svg = (inside: string): DataTransfer => clipboard([['image/svg+xml', new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${inside}</svg>`)]]);

  test('is cleaned as every other, and stands in any part of the code without ending what is around it', async () => {
    const address = await pasted(svg(`<script>go()</script><metadata>me</metadata><g transform="translate(1 2)"><path d="M4 4h16v16H4z" onclick="go()"/></g>`));
    expect(address).toMatch(/^data:image\/svg\+xml,[^\s"'()<>#\\]+$/);
    const text = decodeURIComponent(address.slice(address.indexOf(',') + 1));
    expect(text).toMatch(/^<svg/);
    expect(text).toContain('M4 4h16v16H4z');
    expect(text).toContain('translate(');
    expect(text).not.toMatch(/script|metadata|onclick/);
    expect(flagsOf(address)).not.toContain('photo-data');
  });

  test('cannot be made smaller, so one that is too long is refused', async () => {
    const lines = (count: number): string => Array.from({ length: count }, (_, at) => `<path d="M0 ${at % 24}L${at % 23} 12L4 ${at % 7}"/>`).join('');
    expect(await pasteImage(svg(lines(1500)), toolsOf())).toEqual({ ok: false, why: 'too-big' });
    expect(await pasted(svg(lines(100)))).toMatch(/^data:image\/svg/);
    expect(await pasteImage(svg('<script>go()</script>'), toolsOf())).toEqual({ ok: false, why: 'not-a-picture' });
  });
});

describe('anything else', () => {
  test('a text is left to the field, also when it brings a picture of itself', async () => {
    const none = { ok: false, why: 'none' };
    const tools = toolsOf();
    expect(await pasteImage(null, tools)).toEqual(none);
    expect(await pasteImage(clipboard([]), tools)).toEqual(none);
    expect(await pasteImage(clipboard([], { 'text/plain': 'const a = 1;' }), tools)).toEqual(none);
    expect(await pasteImage(clipboard([['image/png', jpegOf(1600, 1000)]], { 'text/plain': 'a\tb', 'text/html': '<table></table>' }), tools)).toEqual(none);
    expect(tools.log.opened).toEqual([]);
  });

  test('a picture out of a page brings only its address beside it, and is a picture', async () => {
    expect(await pasted(clipboard([['image/png', jpegOf(1600, 1000)]], { 'text/html': '<img src="x">' }))).toMatch(/^data:image\/webp/);
  });

  test('a file of another kind is no picture, whatever it says that it is', async () => {
    const no = { ok: false, why: 'not-a-picture' };
    const tools = toolsOf();
    expect(await pasteImage(clipboard([['application/pdf', bytesOf('%PDF-1.7')]]), tools)).toEqual(no);
    expect(await pasteImage(clipboard([['image/png', bytesOf('%PDF-1.7')]]), tools)).toEqual(no);
    expect(await pasteImage(clipboard([['image/png', woff2Of([0, 1])]]), tools)).toEqual(no);
    // the picture among them is the one
    expect(await pasted(clipboard([['application/pdf', bytesOf('%PDF-1.7')], ['image/jpeg', jpegOf(1600, 1000)]]), tools)).toMatch(/^data:image\/webp/);
  });
});
