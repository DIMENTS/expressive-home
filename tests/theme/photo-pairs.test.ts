import { expect, test } from 'vitest';
import { legibility, TEXT_PAIRS } from '../../src/theme/legible';
import { BUILT_IN, type ThemeFile } from '../../src/theme/look';
import { lightMapOf, veiledGrounds, weakestVeil, type LightMap } from '../../src/theme/photo-light';
import { layerOf, pairsOn, type Under } from '../../src/theme/photo-pairs';
import { rustigExpressive } from '../../src/theme/rustig-expressive';
import { computeLook, sectionLook, styleOf } from '../../src/theme/styles';
import { darkForest, drawn, eveningLake, whiteBeach, withStreak, type Picture } from '../helpers/light-photos';

const [RUSTIG, , GLAS] = BUILT_IN as readonly ThemeFile[];
const tokensOf = (file: ThemeFile, mode: 'light' | 'dark', seed: string = rustigExpressive.color.defaultSeed) => computeLook(styleOf(file), { seed, mode, density: 'comfortable' }, false);
const rustig = tokensOf(RUSTIG!, 'dark');
const ids = (tokens: Record<string, string>, under: Under = 'page'): string[] => pairsOn(under, tokens).map(({ id }) => id);
const mapOf = (picture: Picture): LightMap => { const { pixels, width, height } = drawn(picture); return lightMapOf(pixels, width, height); };
/** The weakest veil over a photo in that place. */
const veilOn = (map: LightMap, tokens: Record<string, string>, under: Under): number | null => weakestVeil(map, tokens, pairsOn(under, tokens), layerOf(under));
const PLACES: readonly Under[] = ['page', 'section', 'card', 'card-lit'];

test('what lies on the page counts, through a section and a tile too; what lies in a window or on the rest screen does not', () => {
  for (const id of ['page', 'header', 'rail', 'rail-active', 'chip', 'section', 'tile', 'tile-state', 'tile-icon', 'tile-on', 'hero']) expect(ids(rustig)).toContain(id);
  for (const id of ['sheet', 'button', 'snackbar', 'rest', 'window-chart', 'chart-tip']) expect(ids(rustig)).not.toContain(id);
  for (const { stack } of pairsOn('page', rustig)) expect(stack.at(-1)).toBe('--page-bg');
});

test('the title, the count and the menu of a section without a frame lie straight on the page', () => {
  const bare = pairsOn('page', rustig).filter(({ stack, fg }) => stack.length === 1 && fg.startsWith('--section-'));
  expect(bare.map(({ fg, min }) => [fg, min]).sort()).toEqual([['--section-count-fg', 4.5], ['--section-fg', 4.5], ['--section-menu-trigger-fg', 3]]);
});

test('the quiet text and the open dashboard in the rail lie straight on the page as well', () => {
  const straight = pairsOn('page', rustig).filter(({ stack }) => stack.length === 1).map(({ fg, min }) => `${fg} ${min}`);
  expect(straight).toEqual(expect.arrayContaining(['--c-on-surface-variant 4.5', '--rail-item-active-fg 4.5']));
});

test('whatever lies on a section lies straight on the page where the section has no frame, on the colours a tile has there', () => {
  const pairs = pairsOn('page', rustig);
  const onSection = TEXT_PAIRS.filter(({ stack }) => stack.includes('--section-bg'));
  const there = (id: string) => pairs.find((pair) => pair.id === `${id}-frameless`);
  expect(onSection.filter(({ id }) => !there(id))).toEqual([]);
  expect([there('tile')?.stack, there('tile-state')?.stack, there('tile-icon')?.stack]).toEqual([
    ['--tile-frameless-bg', '--page-bg'], ['--tile-frameless-bg', '--page-bg'], ['--tile-frameless-inner-bg', '--tile-frameless-bg', '--page-bg'],
  ]);
  // what has a colour of its own keeps it
  expect([there('tile-on')?.stack, there('flow')?.stack]).toEqual([['--tile-on-bg', '--page-bg'], ['--flow-bg', '--page-bg']]);
  for (const { id, fg, min, current } of onSection) expect(there(id)).toMatchObject({ fg, min, ...(current === undefined ? {} : { current }) });
  expect(new Set(pairs.map(({ id }) => id)).size).toBe(pairs.length);
});

test('a text that does not read without a photo either does not count, and the others stay', () => {
  const header = { ...rustig, '--header-eyebrow-fg': 'var(--page-bg)' };
  expect(ids(header)).toEqual(ids(rustig).filter((id) => id !== 'header'));
  // black on a white section reads; the same black straight on a dark page does not
  const framed = { ...rustig, '--section-bg': '#ffffff', '--section-fg': '#000000' };
  expect(ids(framed)).toContain('section');
  expect(ids(framed)).not.toContain('section-frameless');
  expect(ids(rustig)).toContain('section-frameless');
});

test('of every built-in style each of them counts, and reads without a photo', () => {
  for (const file of BUILT_IN) {
    for (const mode of ['light', 'dark'] as const) {
      const tokens = tokensOf(file, mode);
      expect([file.id, mode, ids(tokens)]).toEqual([file.id, mode, ids(rustig)]);
      expect(legibility(tokens, pairsOn('page', tokens)).filter(({ ok }) => !ok)).toEqual([]);
    }
  }
});

test('a page whose colour cannot be told has none', () => {
  expect(ids({ ...rustig, '--page-bg': 'url("data:image/png;base64,AAAA")' })).toEqual([]);
});

test('on a section counts all that lies on it, on the card of a room its name and what is said under it', () => {
  expect(ids(rustig, 'section')).toEqual(TEXT_PAIRS.filter(({ stack }) => stack.includes('--section-bg')).map(({ id }) => id));
  const on = (under: Under) => pairsOn(under, rustig).map(({ fg, stack, min }) => [fg, stack, min]);
  expect(on('card')).toEqual([['--section-fg', ['--section-bg', '--page-bg'], 4.5], ['--c-on-surface-variant', ['--section-bg', '--page-bg'], 4.5]]);
  expect(on('card-lit')).toEqual([['--tile-on-fg', ['--tile-on-bg', '--page-bg'], 4.5]]);
  expect(PLACES.map(layerOf)).toEqual(['--page-bg', '--section-bg', '--section-bg', '--tile-on-bg']);
  // each of them has the layer that the veil takes the place of
  for (const under of PLACES) for (const { stack } of pairsOn(under, rustig)) expect([under, stack.includes(layerOf(under))]).toEqual([under, true]);
});

test('light and dark ask for another veil in every place', () => {
  const lake = mapOf(eveningLake);
  const light = tokensOf(RUSTIG!, 'light');
  for (const under of ['page', 'section', 'card'] as const) expect([under, veilOn(lake, light, under)]).not.toEqual([under, veilOn(lake, rustig, under)]);
  expect(veilOn(mapOf(whiteBeach), light, 'card-lit')).toBeLessThan(veilOn(mapOf(whiteBeach), rustig, 'card-lit')!);
});

test('what lies straight on the page in a section without a frame asks for nothing more, but where a tile can be seen through', () => {
  const framed = (map: LightMap, tokens: Record<string, string>): number | null => weakestVeil(map, tokens, pairsOn('page', tokens).filter(({ id }) => !/^tile.*-frameless$/.test(id)), '--page-bg');
  const beach = mapOf(whiteBeach);
  for (const mode of ['light', 'dark'] as const) {
    const tokens = tokensOf(RUSTIG!, mode);
    for (const map of [beach, mapOf(eveningLake), mapOf(darkForest)]) expect(veilOn(map, tokens, 'page')).toBe(framed(map, tokens));
  }
  const glas = tokensOf(GLAS!, 'light');
  expect(veilOn(beach, glas, 'page')).toBeGreaterThan(framed(beach, glas)!);
});

test('through a tile that can be seen through the photo behind its section counts too', () => {
  const forest = mapOf(darkForest);
  const onTiles = (tokens: Record<string, string>): number | null => weakestVeil(forest, tokens, pairsOn('section', tokens).filter(({ stack }) => stack[0] === '--tile-bg'), '--section-bg');
  expect(onTiles(tokensOf(RUSTIG!, 'light'))).toBe(0);
  expect(onTiles(tokensOf(GLAS!, 'light'))).toBeGreaterThan(20);
});

test('a section with a colour of its own is measured with that colour', () => {
  const own = { ...rustig, ...sectionLook(styleOf(RUSTIG!), '#a6422a', 'dark'), '--section-bg': '#6b2a1c', '--section-fg': '#ffffff', '--section-count-fg': '#ffffff' };
  const lake = mapOf(eveningLake);
  const heading = (tokens: Record<string, string>): number | null => weakestVeil(lake, tokens, pairsOn('section', tokens).filter(({ id }) => id === 'section'), '--section-bg');
  expect(heading(own)).not.toBe(heading(rustig));
  const veil = heading(own)!;
  const reads = (percent: number): boolean => legibility(own, pairsOn('section', own).filter(({ id }) => id === 'section'), { token: '--section-bg', grounds: veiledGrounds(lake, own, '--section-bg', percent) }).every(({ ok }) => ok);
  expect([reads(veil - 1), reads(veil)]).toEqual([false, true]);
});

test('a card with a lamp on asks for another veil than one without', () => {
  for (const mode of ['light', 'dark'] as const) {
    const tokens = tokensOf(RUSTIG!, mode);
    const lake = mapOf(eveningLake);
    expect([mode, veilOn(lake, tokens, 'card-lit')]).not.toEqual([mode, veilOn(lake, tokens, 'card')]);
  }
});

test('with the veil that comes out every text reads on every spot, in each place, style, base colour, and in light and dark', () => {
  const photos = { lake: mapOf(eveningLake), beach: mapOf(whiteBeach), forest: mapOf(darkForest), streak: mapOf(withStreak(darkForest)) };
  for (const file of BUILT_IN) {
    for (const mode of ['light', 'dark'] as const) {
      for (const seed of ['#3b6939', '#a6422a']) {
        const tokens = tokensOf(file, mode, seed);
        for (const under of PLACES) {
          const pairs = pairsOn(under, tokens);
          for (const [name, map] of Object.entries(photos)) {
            const reads = (veil: number): boolean => legibility(tokens, pairs, { token: layerOf(under), grounds: veiledGrounds(map, tokens, layerOf(under), veil) }).every(({ ok }) => ok);
            const least = weakestVeil(map, tokens, pairs, layerOf(under));
            const what = [file.id, mode, seed, under, name, least];
            expect([...what, reads(least ?? 90)]).toEqual([...what, least !== null]);
            if (least) expect([...what, reads(least - 1)]).toEqual([...what, false]);
          }
        }
      }
    }
  }
});
