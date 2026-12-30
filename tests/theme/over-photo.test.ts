import { expect, test } from 'vitest';
import { BLOCK_PAIRS, coloursOf, contrastOf, dangerStandsOut, groundsOf, legibility, type Pair, type Rgba } from '../../src/theme/legible';
import { BUILT_IN, type ThemeFile } from '../../src/theme/look';
import { lightMapOf, ratioUnder, shownVeil, veiledGrounds, weakestVeil, type LightMap } from '../../src/theme/photo-light';
import { layerOf, pairsOn } from '../../src/theme/photo-pairs';
import { rustigExpressive } from '../../src/theme/rustig-expressive';
import { computeLook, overPhoto, overPhotoTokens, styleOf } from '../../src/theme/styles';
import { LIGHT_SKY, WIRE, closely, darkForest, drawn, eveningLake, plain, whiteBeach, wires, withStreak, type Paint, type Picture } from '../helpers/light-photos';

type Mode = 'light' | 'dark';
const MODES: readonly Mode[] = ['light', 'dark'];
const GLAS = BUILT_IN.find(({ id }) => id === 'glas')!;
const glas = (more: Partial<ThemeFile> = {}): ThemeFile => ({ ...GLAS, ...more });
const lightOf = (picture: Picture): LightMap => { const { pixels, width, height } = drawn(picture); return lightMapOf(pixels, width, height, closely(picture)); };
const PHOTOS: Record<string, LightMap> = {
  lake: lightOf(eveningLake), beach: lightOf(whiteBeach), streak: lightOf(withStreak(darkForest)), snow: lightOf(plain('#ffffff')), night: lightOf(plain('#000000')),
};
/** The colours to choose from, and four out of a photo of a lake in the evening. */
const SEEDS = [...rustigExpressive.color.presets.map(({ seed }) => seed), '#553d80', '#713f60', '#ce8386', '#ea9d6c'];
const CONTRASTS = ['normal', 'high', 'highest'] as const;
const tokensOf = (file: ThemeFile, seed: string, mode: Mode, over = true) => computeLook(over ? overPhoto(styleOf(file)) : styleOf(file), { seed, mode, density: 'comfortable' }, false);
/** The page with a photo on it, under the veil that is drawn when nobody chose one; worked out once. */
const known = new Map<string, readonly Rgba[]>();
const pageOver = (seed: string, mode: Mode, name: string, map: LightMap): readonly Rgba[] => {
  const key = `${seed} ${mode} ${name}`, tokens = tokensOf(glas(), seed, mode);
  if (!known.has(key)) known.set(key, veiledGrounds(map, tokens, '--page-bg', shownVeil(undefined, weakestVeil(map, tokens, pairsOn('page', tokens), '--page-bg'))));
  return known.get(key)!;
};
const apart = (a: Rgba, b: Rgba): number => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b) / Math.sqrt(3);

test('only Glass has something of its own over a photo; every other look stays the very same', () => {
  for (const file of BUILT_IN.filter(({ id }) => id !== 'glas')) {
    const style = styleOf(file);
    expect([file.id, overPhoto(style) === style, overPhotoTokens(style, 'dark')]).toEqual([file.id, true, {}]);
  }
  // nor one that draws its surfaces solid: that is no glass any more
  const solid = styleOf(glas({ knobs: { surfaces: 'solid' } }));
  expect(overPhoto(solid)).toBe(solid);
  const style = styleOf(glas());
  const over = overPhoto(style);
  expect([over === style, overPhoto(style) === over, overPhoto(over) === over]).toEqual([false, true, true]);
  // the look itself is as it was
  expect(style).toEqual(styleOf(glas()));
  expect(overPhotoTokens(style, 'dark')).toEqual({});
});

test('own CSS that takes the ground of a tile, a section or a small one away has no panes to count on: such a theme is drawn over a photo as it is without one', () => {
  const same = (text: string, version = 2): boolean => { const style = styleOf(glas({ format: 2, css: { version, text } })); return overPhoto(style) === style; };
  for (const text of [
    '::part(tile) { background: transparent }', '::part(tile on), ::part(tile-name) { color: red; background-color: rgba(0, 0, 0, .2); }', '::part(section) { --tile-bg: none; }',
    '::part(page) { --tile-bg: #ffe0b080; }', '::part(page panel) { color: red; --section-hero-bg: transparent }', '::part(page) { --tile-on-bg: rgb(0 0 0 / 40%) }',
    '@media (min-width: 600px) { ::part(hero) { background: color-mix(in srgb, var(--c-surface) 20%, transparent) } }', '::part(section-count){background:#0003}', '::part(chip) { background: rgb(0 0 0 / 40%) }',
  ]) expect([text, same(text)]).toEqual([text, true]);
  for (const text of [
    '::part(tile) { border-radius: 4px; color: #ffffff }', '::part(tile) { background: #102030 }', '::part(slider-track) { background: transparent }', '::part(tile-icon) { background: transparent }',
    '/* ::part(tile) { background: transparent } */ ::part(hero-title) { color: var(--c-primary) }', '::part(page-backdrop) { background: transparent }',
    '::part(page) { --tile-bg: #ffe0b0; --tile-on-bg: #ffb0d0 }', '::part(page) { background: transparent; --tile-cell-bg: transparent }',
  ]) expect([text, same(text)]).toEqual([text, false]);
});

test('on a photo Glass asks for less than half a veil, for every colour and by day and by night, on a very light one too', () => {
  for (const seed of SEEDS) for (const mode of MODES) for (const [name, map] of Object.entries(PHOTOS)) for (const under of ['page', 'section'] as const) {
    const tokens = tokensOf(glas(), seed, mode);
    const least = weakestVeil(map, tokens, pairsOn(under, tokens), layerOf(under));
    expect([seed, mode, name, under, least !== null && least <= 45]).toEqual([seed, mode, name, under, true]);
  }
});

test('what is thin in a photo counts as light or as dark as it is, wherever it lies and however often it comes back: the small photo shows it paler', () => {
  const CREAM: Paint = [255, 246, 220], HEDGE: Paint = [11, 18, 13];
  /** So many points of every so many in a photo of 1920 by 1280, from top to bottom or from left to right. */
  const bars = (colour: Paint, thick: number, every: number, picture: Picture, across = true): Picture => (x, y) => ((across ? y * 1280 : x * 1920) % every < thick ? colour : picture(x, y));
  const crossed = (picture: Picture, colour: Paint, at: number): Picture => (x, y) => (y >= at && y < at + 24 / 1280 ? colour : picture(x, y));
  const veil = (map: LightMap, mode: Mode, contrast: (typeof CONTRASTS)[number] = 'normal'): number => {
    const tokens = tokensOf(glas({ knobs: { ...GLAS.knobs, contrast } }), SEEDS[0]!, mode);
    return shownVeil(undefined, weakestVeil(map, tokens, pairsOn('page', tokens), '--page-bg'));
  };
  /** Whether letters and marks read on each colour there is in the photo, under the veil that was measured for it. */
  const reads = (picture: Picture, colours: readonly Paint[], mode: Mode): boolean[] => {
    const map = lightOf(picture), real: LightMap = { cols: colours.length, rows: 1, cells: Uint8Array.from(colours.flatMap((colour) => [...colour, ...colour] as number[])) };
    return CONTRASTS.flatMap((contrast) => {
      const tokens = tokensOf(glas({ knobs: { ...GLAS.knobs, contrast } }), SEEDS[0]!, mode);
      const pairs = pairsOn('page', tokens), shown = veil(map, mode, contrast);
      return [4.5, 3].map((least) => ratioUnder(real, tokens, pairs.filter(({ min }) => min === least), '--page-bg', shown) >= least);
    });
  };
  const dark = plain('#0b120d'), all = CONTRASTS.flatMap(() => [true, true]);
  for (const at of [0, 0.28, 0.3125, 1 / 3, 0.98]) {
    expect([at, reads(crossed(dark, CREAM, at), [CREAM, HEDGE], 'dark'), reads(crossed(plain('#eaf5fc'), HEDGE, at), [HEDGE, [234, 245, 252]], 'light')]).toEqual([at, all, all]);
  }
  // blinds with the sun behind them, a fence before a hedge, and wires in the sky: in no cell do they stand out from the one beside it
  const often: [string, Picture, readonly Paint[], Mode][] = [
    ['blinds', bars(CREAM, 12, 34, dark), [CREAM, HEDGE], 'dark'], ['blinds upright', bars(CREAM, 12, 34, dark, false), [CREAM, HEDGE], 'dark'], ['narrow blinds', bars(CREAM, 4, 24, dark), [CREAM, HEDGE], 'dark'],
    ['a fence', bars(CREAM, 32, 88, dark, false), [CREAM, HEDGE], 'dark'], ['a dark fence', bars(HEDGE, 12, 60, plain('#eaf5fc'), false), [HEDGE, [234, 245, 252]], 'light'], ['wires', wires(8), [LIGHT_SKY, WIRE], 'light'],
  ];
  for (const [name, picture, colours, mode] of often) expect([name, reads(picture, colours, mode)]).toEqual([name, all]);
  // as strong as for one streak of that colour, and the photo is still to be seen
  expect(Math.abs(veil(lightOf(often[0]![1]), 'dark') - veil(lightOf(crossed(dark, CREAM, 0.3)), 'dark'))).toBeLessThanOrEqual(1);
  // what is broad asks for nothing more: next to no veil for a light photo by day, and the lake stays to be seen
  expect(veil(PHOTOS.beach!, 'light')).toBeLessThan(15);
  expect(veil(PHOTOS.lake!, 'dark')).toBeLessThanOrEqual(42);
});

test('a look without such grounds goes by the small photo, as it did', () => {
  const tokens = tokensOf(BUILT_IN.find(({ id }) => id === 'rustig')!, SEEDS[0]!, 'dark');
  const { cells } = PHOTOS.streak!;
  const own = new Set(Array.from({ length: cells.length / 3 }, (_, at) => cells.slice(at * 3, at * 3 + 3).join()));
  const seenWith = (looks: Record<string, string>): Set<string> => new Set(veiledGrounds(PHOTOS.streak!, looks, '--page-bg', 0).map(({ r, g, b }) => [r, g, b].map((value) => Math.round(value * 255)).join()));
  expect(seenWith(tokens)).toEqual(own);
  // Glass goes by the finest there is in it, and by the small photo when nobody looked at it so closely
  const greys = seenWith(tokensOf(glas(), SEEDS[0]!, 'dark'));
  expect(greys).toEqual(new Set([...PHOTOS.streak!.finest!].map((grey) => [grey, grey, grey].join())));
  const { finest, ...small } = PHOTOS.streak!;
  expect(finest).toBeDefined();
  expect(veiledGrounds(small, tokensOf(glas(), SEEDS[0]!, 'dark'), '--page-bg', 0)).toHaveLength(own.size);
});

test('the two greys that are kept of each place never promise too much: whatever colour is there, everything reads on it under the veil that was measured', () => {
  const steps = [0, 128, 255];
  for (const paint of steps.flatMap((r) => steps.flatMap((g) => steps.map((b): Paint => [r, g, b])))) {
    const map = lightOf(() => paint), real: LightMap = { cols: 1, rows: 1, cells: Uint8Array.from([...paint, ...paint]) };
    for (const contrast of CONTRASTS) for (const mode of MODES) {
      const tokens = tokensOf(glas({ knobs: { ...GLAS.knobs, contrast } }), SEEDS[0]!, mode), pairs = pairsOn('page', tokens);
      const least = weakestVeil(map, tokens, pairs, '--page-bg');
      const weak = pairs.filter((pair) => ratioUnder(real, tokens, [pair], '--page-bg', shownVeil(undefined, least)) < pair.min).map(({ id }) => id);
      expect([paint, contrast, mode, weak, least !== null && least <= 45]).toEqual([paint, contrast, mode, [], true]);
    }
  }
});

test('where a photo shows nothing it asks for nothing: a cut out one gets the veil of what is drawn of it', () => {
  for (const paint of [[240, 240, 240], [20, 20, 20]] as const) for (const mode of MODES) {
    const tokens = tokensOf(glas(), SEEDS[0]!, mode);
    const [cut, whole] = [lightOf((x) => (x < 0.5 ? [0, 0, 0, 0] : paint)), lightOf(() => paint)].map((map) => weakestVeil(map, tokens, pairsOn('page', tokens), '--page-bg'));
    expect([paint, mode, cut]).toEqual([paint, mode, whole]);
  }
});

test('all that Glass says on its page has to read on a photo: nothing is left out because it does not read without one', () => {
  for (const seed of SEEDS) for (const mode of MODES) {
    const [before, after] = [false, true].map((over) => pairsOn('page', tokensOf(glas(), seed, mode, over)).map(({ id }) => id));
    expect([seed, mode, before!.filter((id) => !after!.includes(id))]).toEqual([seed, mode, []]);
  }
});

test('every colour that a template can draw with reads on a pane over every photo, under the veil that the page has', () => {
  // letters without a colour of their own are those of the tile
  const blocks = BLOCK_PAIRS.filter(({ id }) => id !== 'block-auto');
  const straightOn = blocks.map((pair) => ({ ...pair, stack: pair.stack.filter((name) => name !== '--section-bg') }));
  for (const contrast of CONTRASTS) for (const seed of SEEDS) for (const mode of MODES) {
    const tokens = tokensOf(glas({ knobs: { ...GLAS.knobs, contrast } }), seed, mode);
    for (const [name, map] of Object.entries(PHOTOS)) for (const under of ['page', 'section'] as const) {
      const veil = shownVeil(undefined, weakestVeil(map, tokens, pairsOn(under, tokens), layerOf(under)));
      // letters together and marks together: the one that reads least says it for all
      const reads = [4.5, 3].map((least) => ratioUnder(map, tokens, (under === 'page' ? straightOn : blocks).filter(({ min }) => min === least), layerOf(under), veil) >= least);
      expect([contrast, seed, mode, name, under, reads]).toEqual([contrast, seed, mode, name, under, [true, true]]);
    }
  }
});

test('what a widget draws on its tile reads over every photo too: what a list asks for and takes away, the times under a chart, and its signs and lines in the colours of the theme', () => {
  type Drawn = [fg: string, on?: string, current?: string];
  const letters: Drawn[] = [
    ['--list-hint-fg', '--tile-cell-bg'], ['--tile-fg', '--tile-cell-bg'], ['--tile-state-fg', '--tile-cell-bg'], ['--tile-fg', '--list-fresh-row-bg'], ['--tile-state-fg', '--list-fresh-row-bg'],
    ['--list-clear-fg'], ['--chart-label-fg', undefined, '--tile-fg'],
  ];
  const marks: Drawn[] = [
    '--slider-fill', '--slider-off-fill', '--chart-line', '--chart-line-2', '--chart-line-3', '--chart-line-4', '--tank-fill', '--tile-badge-fg',
    '--widget-gauge-fill', '--widget-weather-icon', '--widget-energy-icon', '--widget-energy-sun', '--widget-energy-use', '--widget-energy-device-bar',
  ].map((name) => [name]);
  /** On a tile in a section with a frame and in one without: over a photo those are the same panes. */
  const onTile = (drawn: readonly Drawn[], min: number, under: 'page' | 'section'): Pair[] => drawn.flatMap(([fg, on, current]) =>
    [['--tile-bg', '--section-bg', '--page-bg'], ['--tile-frameless-bg', '--page-bg']].map((stack, at) => ({ id: `${fg} ${on} ${at}`, fg, stack: [...(on ? [on] : []), ...stack], min, ...(current ? { current } : {}) })))
    .filter(({ stack }) => stack.includes(layerOf(under)));
  const onHero: Pair[] = [
    { id: 'times', fg: '--chart-label-fg', stack: ['--section-hero-bg', '--page-bg'], min: 4.5, current: '--section-hero-fg' },
    { id: 'second-line', fg: '--hero-chart-line-2', stack: ['--section-hero-bg', '--page-bg'], min: 3 },
  ];
  for (const contrast of CONTRASTS) for (const seed of SEEDS) for (const mode of MODES) {
    const tokens = tokensOf(glas({ knobs: { ...GLAS.knobs, contrast } }), seed, mode);
    for (const [name, map] of Object.entries(PHOTOS)) for (const under of ['page', 'section'] as const) {
      const veil = shownVeil(undefined, weakestVeil(map, tokens, pairsOn(under, tokens), layerOf(under)));
      const all = [...onTile(letters, 4.5, under), ...onTile(marks, 3, under), ...(under === 'page' ? onHero : [])];
      const weak = [4.5, 3].filter((least) => ratioUnder(map, tokens, all.filter(({ min }) => min === least), layerOf(under), veil) < least);
      expect([contrast, seed, mode, name, under, weak.length === 0 ? [] : all.filter((pair) => ratioUnder(map, tokens, [pair], layerOf(under), veil) < pair.min).map(({ id }) => id)]).toEqual([contrast, seed, mode, name, under, []]);
    }
  }
});

test('the hint in a list, its button and the times under a chart have a colour of their own over a photo alone, and only in Glass', () => {
  for (const file of BUILT_IN) for (const mode of MODES) {
    const [plainOne, over] = [false, true].map((is) => tokensOf(file, SEEDS[0]!, mode, is)) as [Record<string, string>, Record<string, string>];
    const colour = (tokens: Record<string, string>, name: string) => coloursOf(tokens[name]!, tokens, coloursOf('#102030', {})![0]);
    expect([file.id, colour(plainOne, '--list-hint-fg'), colour(plainOne, '--list-clear-fg')]).toEqual([file.id, colour(plainOne, '--field-label-fg'), colour(plainOne, '--button-text-fg')]);
    expect(plainOne['--chart-label-fg']).toBe('color-mix(in srgb, currentColor 72%, transparent)');
    // the fields and the buttons in a window are not on the photo
    for (const name of ['--field-label-fg', '--button-text-fg']) expect([file.id, over[name]]).toEqual([file.id, plainOne[name]]);
  }
});

test('a card, a row and a small ground are equally solid: what is measured for the quiet letters on one holds for all', () => {
  for (const mode of MODES) {
    const tokens = tokensOf(glas(), SEEDS[0]!, mode);
    expect([tokens['--section-bg'], tokens['--chip-bg']]).toEqual([tokens['--photo-text-bg'], tokens['--photo-text-bg']]);
    expect(pairsOn('page', tokens).find(({ id }) => id === 'quiet')?.stack).toEqual(['--photo-text-bg', '--page-bg']);
  }
});

test('a place to add something reads over every photo, also while the pointer is on it', () => {
  for (const contrast of CONTRASTS) for (const seed of SEEDS) for (const mode of MODES) {
    const tokens = tokensOf(glas({ knobs: { ...GLAS.knobs, contrast } }), seed, mode);
    const pointed = { ...tokens, '--pointed': `color-mix(in srgb, currentColor ${tokens['--state-hover']}, var(--photo-text-bg))` };
    for (const [name, map] of Object.entries(PHOTOS)) {
      const veil = shownVeil(undefined, weakestVeil(map, tokens, pairsOn('page', tokens), '--page-bg'));
      const least = ratioUnder(map, pointed, ['--photo-text-bg', '--pointed'].map((ground) => ({ id: ground, fg: '--add-slot-fg', stack: [ground, '--page-bg'], current: '--add-slot-fg', min: 4.5 })), '--page-bg', veil);
      expect([contrast, seed, mode, name, least >= 4.5]).toEqual([contrast, seed, mode, name, true]);
    }
  }
});

/** What the buttons on a tile stand on, and what fills one that is held, as the tile draws them (`--_control` in its styles). */
const drawnOn = (tokens: Record<string, string>, tile: string): Record<string, string> => {
  const of = (name: string, otherwise: string): string => ((tokens[name] ?? 'initial') === 'initial' ? otherwise : tokens[name]!);
  const ground = of('--photo-control-ground', '');
  return { ...tokens, '--ground': ground === '' ? 'var(--control-bg)' : `color-mix(in srgb, var(${tile}) ${ground}, transparent)`, '--held': of('--photo-control-fill', 'var(--control-fill)') };
};

test('the words on a button of a tile read over every photo, on a tile that is on too, and while it is held; with more contrast as well', () => {
  for (const contrast of CONTRASTS) for (const seed of SEEDS) for (const mode of MODES) {
    const tokens = tokensOf(glas({ knobs: { ...GLAS.knobs, contrast } }), seed, mode);
    for (const [name, map] of Object.entries(PHOTOS)) for (const under of ['page', 'section'] as const) {
      const veil = shownVeil(undefined, weakestVeil(map, tokens, pairsOn(under, tokens), layerOf(under)));
      const beneath = under === 'page' ? ['--page-bg'] : ['--section-bg', '--page-bg'];
      const weak = (['--tile-bg', '--tile-on-bg'] as const).flatMap((tile) => [['--ground'], ['--held', '--ground']].flatMap((layers) => {
        const fg = tile === '--tile-bg' ? '--tile-fg' : '--tile-on-fg';
        const ratio = ratioUnder(map, drawnOn(tokens, tile), [{ id: 'button', fg, stack: [...layers, tile, ...beneath], current: fg, min: 4.5 }], layerOf(under), veil);
        return ratio >= 4.5 ? [] : [`${tile} ${layers[0]} ${ratio.toFixed(2)}`];
      }));
      expect([contrast, seed, mode, name, under, weak]).toEqual([contrast, seed, mode, name, under, []]);
    }
    // the veil that is measured counts with them, also for a theme that has colours of its own for a tile
    const counted = (['page', 'section'] as const).map((under) => pairsOn(under, tokens).map(({ id }) => id).filter((id) => id.startsWith('held')));
    expect([contrast, seed, mode, counted]).toEqual([contrast, seed, mode, [['held-frameless', 'held-on-frameless'], ['held', 'held-on']]]);
  }
});

test('the buttons on a tile are what they were in every other look, and where own CSS gives the tiles a colour itself', () => {
  const own = (tokens: Record<string, string>) => ['--photo-control-ground', '--photo-control-fill'].map((name) => tokens[name]);
  for (const file of BUILT_IN) expect([file.id, own(tokensOf(file, SEEDS[0]!, 'dark', false))]).toEqual([file.id, ['initial', 'initial']]);
  expect(own(tokensOf(glas(), SEEDS[0]!, 'dark'))).toEqual(['100%', 'color-mix(in srgb, currentColor 13%, transparent)']);
  const css = (text: string) => own(tokensOf(glas({ format: 2, css: { version: 2, text } }), SEEDS[0]!, 'dark'));
  for (const text of ['::part(tile) { background: #ffd54f; color: #222222 }', '::part(tile on) { background-image: linear-gradient(#ffd54f, #ffb300) }', '::part(page), ::part(tile) { color: #ffffff }']) expect([text, css(text)]).toEqual([text, ['initial', 'initial']]);
  for (const text of ['::part(tile) { border-radius: 4px }', '::part(tile-name) { color: #ffffff }', '::part(page) { --tile-on-bg: #ffd54f; --tile-on-fg: #222222 }']) expect([text, css(text)[0]]).toEqual([text, '100%']);
});

test('what is out of reach fades less over a photo, on a ground that lets less of it through: a tile, a cell on it and the large card still read', () => {
  /** A thing that is so much of itself, over what lies beneath it. */
  const faded = (top: Rgba, under: Rgba, share: number): Rgba => ({ r: top.r * share + under.r * (1 - share), g: top.g * share + under.g * (1 - share), b: top.b * share + under.b * (1 - share), a: 1 });
  for (const contrast of CONTRASTS) for (const seed of SEEDS) for (const mode of MODES) {
    const tokens = tokensOf(glas({ knobs: { ...GLAS.knobs, contrast } }), seed, mode);
    const share = Number(tokens[tokens['--photo-stale-opacity'] === 'initial' ? '--state-stale' : '--photo-stale-opacity']);
    const part = tokens['--photo-stale-part'] ?? 'initial';
    const ground = (name: string): string => (part === 'initial' ? `var(${name})` : `color-mix(in srgb, var(${name}) ${part}, var(--c-surface-container-lowest))`);
    const drawn: Record<string, string> = { ...tokens, '--off': ground('--tile-bg'), '--on': ground('--tile-on-bg'), '--large': ground('--section-hero-bg') };
    for (const [name, map] of Object.entries(PHOTOS)) {
      const beneath = veiledGrounds(map, tokens, '--page-bg', shownVeil(undefined, weakestVeil(map, tokens, pairsOn('page', tokens), '--page-bg')), 40);
      const weak = ([['--tile-fg', ['--off']], ['--tile-state-fg', ['--off']], ['--tile-fg', ['--tile-cell-bg', '--off']], ['--tile-on-fg', ['--on']], ['--section-hero-fg', ['--large']]] as const).flatMap(([fg, stack]) => {
        const letters = coloursOf(tokens[fg]!, tokens)![0]!;
        const ratio = Math.min(...beneath.map((under) => contrastOf(faded(letters, under, share), faded(groundsOf(drawn, stack, under)![0]!, under, share))));
        return ratio >= 4.5 ? [] : [`${fg} ${stack[0]} ${ratio.toFixed(2)}`];
      });
      expect([contrast, seed, mode, name, weak]).toEqual([contrast, seed, mode, name, []]);
    }
  }
  // elsewhere it is what it was
  for (const file of BUILT_IN) expect([file.id, ...['--photo-stale-opacity', '--photo-stale-part'].map((name) => tokensOf(file, SEEDS[0]!, 'light', false)[name])]).toEqual([file.id, 'initial', 'initial']);
});

test('while the photo is on its way everything reads on the page as it is without one', () => {
  for (const seed of SEEDS) for (const mode of MODES) {
    const tokens = { ...tokensOf(glas(), seed, mode), '--page-bg': tokensOf(glas(), seed, mode, false)['--page-bg']! };
    expect([seed, mode, legibility(tokens, pairsOn('page', tokensOf(glas(), seed, mode))).filter(({ ok }) => !ok)]).toEqual([seed, mode, []]);
  }
});

test('an alarm is plainly another tile on every photo, also on one with the colour of an alarm in it', () => {
  const photos = { ...PHOTOS, red: lightOf(plain('#d03028')), blush: lightOf(plain('#f0b0a0')) };
  for (const seed of SEEDS) for (const mode of MODES) for (const [name, map] of Object.entries(photos)) {
    const tokens = tokensOf(glas(), seed, mode);
    const grounds = pageOver(seed, mode, name, map);
    const [edge] = coloursOf(tokens['--photo-alert-edge']!, tokens)!;
    const [alarm] = groundsOf(tokens, ['--tile-alert-bg'])!;
    expect([seed, mode, name, contrastOf(edge!, alarm!) >= 3]).toEqual([seed, mode, name, true]);
    // no tile that a photo shines through looks like it: by its colour, or by the line that only an alarm has
    const others = [['--tile-bg'], ['--tile-on-bg']].flatMap((tile) => groundsOf(tokens, tile, ...grounds)!);
    expect([seed, mode, name, others.filter((other) => apart(alarm!, other) < 0.1 && contrastOf(edge!, other) < 3)]).toEqual([seed, mode, name, []]);
    // the whole judgement, for the quietest colour and for the two that come closest to the red
    if (['#3b6939', '#a6422a', '#ce8386'].includes(seed)) expect([seed, mode, name, dangerStandsOut(tokens, grounds)]).toEqual([seed, mode, name, true]);
  }
});

test('a tile that is on is a calm pane, never the red of an alarm, also with a colour out of a red sky', () => {
  for (const seed of SEEDS) for (const [name, map] of Object.entries(PHOTOS)) {
    const tokens = tokensOf(glas(), seed, 'dark');
    const grounds = pageOver(seed, 'dark', name, map);
    const [alarm] = groundsOf(tokens, ['--tile-alert-bg'])!;
    expect([seed, name, groundsOf(tokens, ['--tile-on-bg'], ...grounds)!.every((on) => on.r - Math.max(on.g, on.b) < (alarm!.r - Math.max(alarm!.g, alarm!.b)) / 2)]).toEqual([seed, name, true]);
  }
});

test('a line around an alarm says nothing among tiles that are only the photo: there the colours have to do it', () => {
  const own = (alpha: string) => styleOf({ ...glas(), format: 2, values: { both: { 'section-bg': 'transparent', 'tile-bg': `#ffdad6${alpha}` } } });
  const tokens = (alpha: string) => computeLook(overPhoto(own(alpha)), { seed: SEEDS[0]!, mode: 'light', density: 'comfortable' }, false);
  const blush = coloursOf('#ffdad6', {})!;
  expect(['00', '1a', '80'].map((alpha) => dangerStandsOut(tokens(alpha), blush))).toEqual([false, false, true]);
});

test('what is put on the page over a photo is what differs, and what is made of that; what the theme says itself stays', () => {
  const style = overPhoto(styleOf(glas()));
  const own = overPhotoTokens(style, 'dark');
  expect(own['--tile-bg']).toBe(tokensOf(glas(), '#3b6939', 'dark')['--tile-bg']);
  // these are made of others, and are worked out where they are said
  expect([own['--next-bg'], own['--widget-timeline-time-fg']]).toEqual(['var(--section-bg)', 'var(--tile-state-fg)']);
  const [plainTokens, overTokens] = [false, true].map((over) => tokensOf(glas(), '#3b6939', 'dark', over)) as [Record<string, string>, Record<string, string>];
  for (const [name, value] of Object.entries(overTokens)) if (value !== plainTokens[name]) expect([name, own[name]]).toEqual([name, value]);
  for (const [name, value] of Object.entries(own)) expect([name, value]).toEqual([name, overTokens[name]]);
  const mine = overPhotoTokens(overPhoto(styleOf(glas({ format: 2, values: { both: { 'tile-bg': '#102030' }, light: { 'chip-bg': '#ffffff' } } }))), 'dark');
  expect([mine['--tile-bg'], mine['--chip-bg'] === own['--chip-bg']]).toEqual([undefined, true]);
});

test('the ring of the focus stands out beside a line in the colour of the page, whatever photo it lies on; no other look draws that line', () => {
  for (const contrast of CONTRASTS) for (const seed of SEEDS) for (const mode of MODES) {
    const tokens = tokensOf(glas({ knobs: { ...GLAS.knobs, contrast } }), seed, mode);
    const [[ring], [line]] = ['--focus-color', '--photo-ring-bg'].map((name) => coloursOf(tokens[name]!, tokens)!) as [Rgba[], Rgba[]];
    expect([contrast, seed, mode, line!.a, contrastOf(ring!, line!) >= 4.5]).toEqual([contrast, seed, mode, 1, true]);
  }
  for (const file of BUILT_IN) expect([file.id, tokensOf(file, SEEDS[0]!, 'light', false)['--photo-ring-bg']]).toEqual([file.id, 'transparent']);
});

test('on a tile the ring of the focus stands out by itself, on the slider of a lamp that is off too', () => {
  for (const contrast of CONTRASTS) for (const seed of SEEDS) for (const mode of MODES) {
    const tokens = tokensOf(glas({ knobs: { ...GLAS.knobs, contrast } }), seed, mode);
    const own = tokens['--photo-slider-opacity'] ?? 'initial', share = Number(own === 'initial' ? tokens['--slider-off-opacity'] : own);
    const ring = coloursOf(tokens['--focus-color']!, tokens)![0]!;
    for (const [name, map] of Object.entries(PHOTOS)) {
      const beneath = veiledGrounds(map, tokens, '--page-bg', shownVeil(undefined, weakestVeil(map, tokens, pairsOn('page', tokens), '--page-bg')), 40);
      const least = Math.min(...groundsOf(tokens, ['--tile-bg'], ...beneath)!.map((tile) => contrastOf({ r: ring.r * share + tile.r * (1 - share), g: ring.g * share + tile.g * (1 - share), b: ring.b * share + tile.b * (1 - share), a: 1 }, tile)));
      expect([contrast, seed, mode, name, least >= 3]).toEqual([contrast, seed, mode, name, true]);
    }
  }
  for (const file of BUILT_IN) expect([file.id, tokensOf(file, SEEDS[0]!, 'light', false)['--photo-slider-opacity']]).toEqual([file.id, 'initial']);
});

test('a widget that fills the screen keeps a pane under it over a photo, on which its letters and its marks read; elsewhere there is none', () => {
  for (const contrast of CONTRASTS) for (const seed of SEEDS) for (const mode of MODES) {
    const tokens = tokensOf(glas({ knobs: { ...GLAS.knobs, contrast } }), seed, mode);
    const all: Pair[] = [['--tile-fg', 4.5], ['--tile-state-fg', 4.5], ['--c-on-surface', 4.5], ['--slider-fill', 3], ['--chart-line', 3]].map(([fg, min]) => ({ id: `${fg}`, fg: `${fg}`, stack: ['--photo-full-bg', '--page-bg'], min: Number(min) }));
    for (const [name, map] of Object.entries(PHOTOS)) {
      const veil = shownVeil(undefined, weakestVeil(map, tokens, pairsOn('page', tokens), '--page-bg'));
      expect([contrast, seed, mode, name, all.filter((pair) => ratioUnder(map, tokens, [pair], '--page-bg', veil) < pair.min).map(({ id }) => id)]).toEqual([contrast, seed, mode, name, []]);
    }
  }
  for (const file of BUILT_IN) expect([file.id, tokensOf(file, SEEDS[0]!, 'light', false)['--photo-full-bg']]).toEqual([file.id, 'initial']);
});

test('with more contrast Glass reads on a photo as well, a tile that is on among it, and the photo is no less to be seen', () => {
  const [normal, ...more] = CONTRASTS.map((contrast) => glas({ knobs: { ...GLAS.knobs, contrast } }));
  for (const seed of SEEDS) for (const mode of MODES) {
    const wanted = pairsOn('page', tokensOf(normal!, seed, mode)).map(({ id }) => id);
    for (const file of more) {
      const tokens = tokensOf(file, seed, mode);
      const where = [file.knobs.contrast, seed, mode] as const;
      expect([...where, wanted.filter((id) => !pairsOn('page', tokens).some((pair) => pair.id === id))]).toEqual([...where, []]);
      for (const [name, map] of Object.entries(PHOTOS)) for (const under of ['page', 'section'] as const) {
        const least = weakestVeil(map, tokens, pairsOn(under, tokens), layerOf(under));
        expect([...where, name, under, least !== null && least <= 45]).toEqual([...where, name, under, true]);
      }
    }
  }
});

test('what own CSS says on the page stays as it says it, and so does what follows something at that moment', () => {
  const text = '::part(page) { --tile-bg: #ffe0b0; --tile-on-bg: #ffb0d0 } @media (min-width: 600px) { ::part(page), ::part(tile) { --chip-bg: #102030 } } ::part(hero) { --section-bg: #102030 } ::part(page-backdrop) { --photo-edge: red }';
  const all = overPhotoTokens(overPhoto(styleOf(glas())), 'light');
  const left = (own: Record<string, string>): string[] => Object.keys(all).filter((name) => !(name in own));
  // what is only made of it goes with it
  expect(left(overPhotoTokens(overPhoto(styleOf(glas({ format: 2, css: { version: 2, text } }))), 'light'))).toEqual(['--tile-bg', '--tile-on-bg', '--chip-bg', '--box-control-bg']);
  const moving = overPhotoTokens(overPhoto(styleOf(glas())), 'light', ['tile-on-bg', 'section-bg']);
  expect(left(moving)).toEqual(['--section-bg', '--tile-on-bg', '--next-bg']);
  expect([Object.entries(moving).filter(([name, value]) => value !== all[name])]).toEqual([[]]);
});

test('the hairline around a pane is to be seen on every photo, on snow by day among them', () => {
  for (const seed of SEEDS) for (const mode of MODES) for (const [name, map] of Object.entries(PHOTOS)) {
    const tokens = tokensOf(glas(), seed, mode);
    const panes = groundsOf(tokens, ['--tile-bg'], ...pageOver(seed, mode, name, map))!;
    const least = Math.min(...panes.map((pane) => contrastOf(groundsOf(tokens, ['--photo-edge'], pane)![0]!, pane)));
    expect([seed, mode, name, least >= 1.3]).toEqual([seed, mode, name, true]);
  }
});
