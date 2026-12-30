import { expect, test } from 'vitest';
import type { Rgba } from '../../../src/theme/legible';
import { NAMED, bentBy, coloursIn, type Known } from '../../../src/theme/css/own-colours';
import { NAMED_COLOURS } from '../../../src/theme/css/pieces';

const known: Known = { valuesOf: (name) => ({ '--one': ['#102030'], '--two': ['#ffffff', 'rgb(0 0 0 / 50%)'], '--around': ['var(--around)'] })[name] ?? [], letters: [{ r: 1, g: 0, b: 0, a: 1 }] };
const shown = ({ r, g, b, a }: Rgba): string => `${[r, g, b].map((channel) => Math.round(channel * 255)).join(' ')}${a === 1 ? '' : ` / ${Math.round(a * 100) / 100}`}`;
const read = (value: string): string[] => coloursIn(value, known).map(shown);

test('every name own CSS may use has its colour', () => {
  expect(Object.keys(NAMED).sort()).toEqual([...NAMED_COLOURS].filter((name) => !['transparent', 'currentcolor'].includes(name)).sort());
  for (const digits of Object.values(NAMED)) expect(digits).toMatch(/^[0-9a-f]{6}$/);
});

test.each([
  ['#fff', '255 255 255'], ['#0f08', '0 255 0 / 0.53'], ['#102030', '16 32 48'], ['#10203080', '16 32 48 / 0.5'],
  ['rgb(255, 128, 0)', '255 128 0'], ['rgba(255 128 0 / 0.25)', '255 128 0 / 0.25'], ['rgb(100% 50% none / 20%)', '255 128 0 / 0.2'],
  ['hsl(120, 100%, 25%)', '0 128 0'], ['hsla(0.5turn 100% 50% / 50%)', '0 255 255 / 0.5'], ['hsl(-120 100% 50%)', '0 0 255'],
  ['hwb(0 50% 0%)', '255 128 128'], ['hwb(200 60% 60%)', '128 128 128'],
  // as a browser shows them
  ['lab(54.29 80.81 69.89)', '255 0 0'], ['lab(100% 0 0)', '255 255 255'], ['lch(54.29 106.84 40.86)', '255 0 0'], ['lab(0 0 0)', '0 0 0'],
  ['oklab(0.62796 0.22486 0.12585)', '255 0 0'], ['oklch(62.796% 0.25768 29.234)', '255 0 0'], ['oklch(0.51975 0.17686 142.495)', '0 128 0'], ['oklch(1 0 none)', '255 255 255'],
  ['tomato', '255 99 71'], ['transparent', '0 0 0 / 0'], ['currentColor', '255 0 0'],
  ['var(--one)', '16 32 48'], ['var(--none,var(--one))', '16 32 48'],
  ['color-mix(in srgb,#ff0000,#ffffff)', '255 128 128'], ['color-mix(in srgb,#ff0000 20%,#ffffff)', '255 204 204'], ['color-mix(in srgb,#ff0000,transparent 75%)', '255 0 0 / 0.25'],
  ['color-mix(in oklab,#ff0000,#ff0000 30%)', '255 0 0'], ['color-mix(in oklab,black,white)', '99 99 99'],
])('%s', (value, colour) => expect(read(value)).toEqual([colour]));

test('all that is in a value, however deep, and nothing that is no colour', () => {
  expect(read('linear-gradient(to right in oklch,#fff 0%,rgb(0 0 0 / 50%) 40px,var(--two))')).toEqual(['255 255 255', '0 0 0 / 0.5', '255 255 255', '0 0 0 / 0.5']);
  expect(read('blur(4px) drop-shadow(0 0 8px color-mix(in srgb,var(--two),red 0%))')).toEqual(['255 255 255', '0 0 0 / 0.5']);
  expect(read('url("data:image/svg+xml,red(#fff") center / cover,#000')).toEqual(['0 0 0']);
  for (const value of ['none', 'inset 0 0 0', 'var(--none)', 'var(--around)', 'rgb(1 2)', 'hsl(10q 1% 1%)', '']) expect(read(value), value).toEqual([]);
});

test('what a filter makes of a colour, as a browser shows it', () => {
  const colour: Rgba = { r: 200 / 255, g: 100 / 255, b: 50 / 255, a: 0.5 };
  for (const [filter, made] of [
    ['brightness(1.5)', '255 150 75 / 0.5'], ['brightness(50%)', '100 50 25 / 0.5'], ['contrast(1.5)', '236 86 11 / 0.5'], ['contrast(.5)', '164 114 89 / 0.5'],
    ['saturate(0)', '118 118 118 / 0.5'], ['grayscale(1)', '118 118 118 / 0.5'], ['grayscale(50%)', '159 109 84 / 0.5'],
    // one after the other, never past what a screen shows
    ['brightness(1.5) brightness(0.5)', '128 75 38 / 0.5'], ['blur(4px) drop-shadow(0 0 4px rgb(1 2 3)) brightness(0.5)', '100 50 25 / 0.5'],
  ] as const) expect([filter, shown(bentBy(filter)!(colour))]).toEqual([filter, made]);
  for (const filter of ['none', 'blur(4px)', 'drop-shadow(0 0 4px #ffffff)']) expect(bentBy(filter), filter).toBeNull();
});

test('of a great many only as many as asked are kept, and nothing is read twice', () => {
  const asked: string[] = [];
  const own: Known = {
    letters: [], valuesOf: (name) => { asked.push(name); return name === '--many' ? Array.from({ length: 40 }, (_, at) => `rgb(${at} 0 0)`) : ['var(--again)']; },
    few: (colours, most = 10) => colours.slice(0, most), read: new Map(),
  };
  expect(coloursIn('linear-gradient(var(--many),var(--many))', own)).toHaveLength(10);
  expect(coloursIn('color-mix(in srgb,var(--many),var(--many))', own)).toHaveLength(10);
  expect(coloursIn('var(--again)', own)).toEqual([]);
  expect(asked).toEqual(['--many', '--again']);
});

test('a great many are each mixed with the one there is beside them, for the one that matters need not be the nearest by itself', () => {
  const own = (): Known => ({
    letters: [], valuesOf: (name) => (name === '--many' ? Array.from({ length: 40 }, (_, at) => `rgb(${at * 5} 0 0)`) : []),
    few: (colours, most = 1000) => colours.slice(0, most), read: new Map(),
  });
  for (const mix of ['color-mix(in srgb,var(--many),#ffffff)', 'color-mix(in oklab,#ffffff,var(--many) 10%)']) expect([mix, coloursIn(mix, own()).length]).toEqual([mix, 40]);
  // where both sides have many it stays as much work
  expect(coloursIn('color-mix(in srgb,var(--many),var(--many))', own())).toHaveLength(144);
});
