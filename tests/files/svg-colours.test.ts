import { afterEach, expect, test, vi } from 'vitest';
import { cleanSvg } from '../../src/files/svg-clean';
import { svgAddress } from '../../src/files/svg-clean';
import { svgColours, writtenColours } from '../../src/files/svg-colours';

afterEach(() => { vi.unstubAllGlobals(); });

const icon = (inside: string, attributes = ''): string => cleanSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"${attributes}>${inside}</svg>`)!;
const PATH = '<path d="M4 4h16v16H4z"/>';

type Point = [number, number, number, number];
/** What a browser drew: so many points of each. */
const drew = (...points: [number, Point][]): ImageData => {
  const all = points.flatMap(([count, point]) => Array.from({ length: count }, () => point));
  return { data: Uint8ClampedArray.from(all.flat()), width: all.length, height: 1 } as unknown as ImageData;
};
const nothing = drew([48 * 48, [0, 0, 0, 0]]);
const text = (address: string): string => decodeURIComponent(address.replace('data:image/svg+xml,', ''));

test.each<[string, ImageData, string[], string]>([
  ['a black icon', drew([600, [0, 0, 0, 0]], [400, [0, 0, 0, 255]], [40, [0, 0, 0, 90]]), ['#000000'], '#000000'],
  ['a red one with white', drew([100, [0, 0, 0, 0]], [300, [200, 20, 30, 255]], [100, [255, 255, 255, 255]]), ['#c8141e', '#ffffff'], '#d64f56'],
])('%s has the colours it is drawn in', async (_, points, colours, average) => {
  expect(await svgColours(icon(PATH), async () => points)).toEqual({ colours, average });
});

test('it is drawn 48 points wide and high, whatever size it has itself', async () => {
  const seen: [string, number][] = [];
  const draw = async (address: string, side: number): Promise<ImageData> => { seen.push([text(address), side]); return drew([1, [0, 0, 0, 255]]); };
  const small = '<rect width="4" height="5" stroke-width="2"/>';
  for (const size of ['', ' width="24" height="24"', ' height="300mm" stroke-width="3" width="100%"']) await svgColours(icon(small, size), draw);
  const start = '<svg width="48" height="48" xmlns="http://www.w3.org/2000/svg"';
  expect(seen).toEqual([
    [`${start} viewBox="0 0 24 24">${small}</svg>`, 48], [`${start} viewBox="0 0 24 24">${small}</svg>`, 48], [`${start} viewBox="0 0 24 24" stroke-width="3">${small}</svg>`, 48],
  ]);
});

test.each<[string, string, string[], string]>([
  ['the most used first', '<path fill="#C00" d="M0 0h9"/><path fill="#00cc00" d="M0 0h9"/><path stroke="#c00" d="M0 0h9"/>', ['#cc0000', '#00cc00'], '#884400'],
  ['every way to write one', '<path fill="hsl(240, 100%, 50%)" d="M0 0h9"/><path fill="rgb(255 0 0)" d="M0 0h9"/><path fill="yellow" d="M0 0h9"/>', ['#0000ff', '#ff0000', '#ffff00'], '#aa5555'],
  ['of a gradient', '<defs><linearGradient id="a"><stop stop-color="#ff0000"/><stop offset="0.5" stop-color="#0000ff"/><stop offset="1" stop-color="#ff0000"/></linearGradient></defs><path fill="url(#a)" d="M0 0h9"/>', ['#ff0000', '#0000ff'], '#aa0055'],
  ['the colour of the letters', '<g color="#00f"><path fill="currentColor" d="M0 0h9"/></g>', ['#0000ff'], '#0000ff'],
  ['one that is hardly there for as little as it is there', `${'<path fill="rgb(0 0 255 / 0.2)" d="M0 0h9"/>'.repeat(4)}<path fill="#ba1a1a" d="M0 0h9"/>`, ['#ba1a1a', '#0000ff'], '#670e80'],
  ['however that is written', `${'<path fill="blue" fill-opacity="0.2" d="M0 0h9"/><path stroke="blue" opacity="40%" stroke-opacity="0.5" d="M0 0h9"/>'.repeat(2)}<path fill="#ba1a1a" fill-opacity="7" d="M0 0h9"/>`, ['#ba1a1a', '#0000ff'], '#670e80'],
  ['but when all are, those', '<path fill="rgb(255 0 0 / 0.04)" d="M0 0h9"/>', ['#ff0000'], '#ff0000'],
  ['black, when that is all that is left', PATH, ['#000000'], '#000000'],
  ['and nothing is no colour', '<path fill="none" stroke="currentColor" d="M0 0h9"/>', ['#000000'], '#000000'],
])('one that the browser does not draw has the colours that stand in it: %s', async (_, inside, colours, average) => {
  expect(await svgColours(icon(inside), async () => { throw new Error('not drawn'); })).toEqual({ colours, average });
  // nothing to be seen is as good as not drawn
  expect(await svgColours(icon(inside), async () => nothing)).toEqual({ colours, average });
  // and where nobody even tries
  expect(writtenColours(icon(inside))).toEqual({ colours, average });
});

test('its address holds all of it, and nothing that ends it too early', () => {
  const svg = icon('<path fill="#c00" d="M0 0h9"/><path fill="url(#a) red" d="M0 0h9"/>');
  expect(svgAddress(svg)).toMatch(/^data:image\/svg\+xml,[\w%.~!*'()-]+$/);
  expect(text(svgAddress(svg))).toBe(svg);
});

test('a browser draws it on a canvas from its address, and lets go of the canvas', async () => {
  const sheets: { width: number; height: number }[] = [];
  const drawn: unknown[][] = [];
  let works = true;
  class FakeImage {
    src = '';
    async decode(): Promise<void> { if (!works) throw new Error('broken'); }
  }
  vi.stubGlobal('Image', FakeImage);
  vi.stubGlobal('document', {
    createElement: () => {
      const pen = { drawImage: (picture: FakeImage, ...where: number[]) => { drawn.push([text(picture.src), ...where]); }, getImageData: (...where: number[]) => { drawn.push(where); return drew([9, [0, 0, 255, 255]]); } };
      const sheet = { width: 0, height: 0, getContext: () => pen };
      sheets.push(sheet);
      return sheet;
    },
  });
  expect(await svgColours(icon(PATH))).toEqual({ colours: ['#0000ff'], average: '#0000ff' });
  expect(drawn).toEqual([[expect.stringContaining(PATH), 0, 0, 48, 48], [0, 0, 48, 48]]);
  expect(sheets).toMatchObject([{ width: 0, height: 0 }]);
  works = false;
  expect(await svgColours(icon('<path fill="#c00" d="M0 0h9"/>'))).toEqual({ colours: ['#cc0000'], average: '#cc0000' });
  expect(sheets.every(({ width, height }) => width === 0 && height === 0)).toBe(true);
});
