import { expect, test } from 'vitest';
import { betterText, BLOCK_PAIRS, coloursOf, contrastOf, inkOn, legibility, pairOf, pairsFor, TEXT_PAIRS, type Pair } from '../../src/theme/legible';
import { BUILT_IN, type ThemeFile } from '../../src/theme/look';
import { rustigExpressive } from '../../src/theme/rustig-expressive';
import { computeLook, sectionLook, styleOf } from '../../src/theme/styles';

const rgb = (r: number, g: number, b: number, a = 1) => ({ r: r / 255, g: g / 255, b: b / 255, a });

test('black on white is 21, a colour on itself is 1', () => {
  expect(contrastOf(rgb(0, 0, 0), rgb(255, 255, 255))).toBeCloseTo(21, 5);
  expect(contrastOf(rgb(59, 105, 57), rgb(59, 105, 57))).toBe(1);
});

test('references, mixes, transparency and gradients are followed as a browser does', () => {
  const tokens = { '--a': '#ff0000', '--b': 'var(--a)', '--half': 'color-mix(in srgb, var(--a) 50%, transparent)', '--grey': 'color-mix(in srgb, #000000 50%, #ffffff)', '--g': 'linear-gradient(160deg, var(--a), #0000ff 55%, #00ff00)' };
  expect(coloursOf('var(--b)', tokens)).toEqual([rgb(255, 0, 0)]);
  expect(coloursOf('var(--half)', tokens)).toEqual([{ r: 1, g: 0, b: 0, a: 0.5 }]);
  expect(coloursOf('var(--grey)', tokens)![0]!.r).toBeCloseTo(0.5, 5);
  expect(coloursOf('var(--g)', tokens)).toHaveLength(3);
  expect(coloursOf('var(--missing)', tokens)).toBeNull();
  expect(coloursOf('url(x)', tokens)).toBeNull();
  expect(coloursOf('var(--loop)', { '--loop': 'var(--loop)' })).toBeNull();
});

test('a text that sinks into its background is caught, also through a see-through surface over a gradient', () => {
  const base = computeLook(styleOf(BUILT_IN[0]!), { seed: '#3b6939', mode: 'light', density: 'comfortable' }, false);
  const same = legibility({ ...base, '--tile-fg': 'var(--tile-bg)' }).find((r) => r.id === 'tile')!;
  expect(same).toEqual({ id: 'tile', ratio: 1, ok: false });
  // fine over the dark start of the gradient, not over its light end
  const gradient = { ...base, '--page-bg': 'linear-gradient(160deg, #000000, #ffffff)', '--section-bg': 'color-mix(in srgb, #000000 30%, transparent)', '--section-fg': '#ffffff' };
  expect(legibility(gradient).find((r) => r.id === 'section')!.ok).toBe(false);
  expect(legibility({ ...gradient, '--page-bg': '#000000' }).find((r) => r.id === 'section')!.ok).toBe(true);
  expect(legibility({ ...base, '--tile-fg': 'url(x)' }).find((r) => r.id === 'tile')).toEqual({ id: 'tile', ratio: 0, ok: false });
});

test('every built-in style is readable in light and dark, with every base colour and every colour per section', () => {
  const failures: string[] = [];
  for (const file of BUILT_IN) {
    for (const mode of ['light', 'dark'] as const) {
      for (const { seed } of rustigExpressive.color.presets) {
        const base = computeLook(styleOf(file), { seed, mode, density: 'comfortable' }, false);
        for (const own of [null, ...rustigExpressive.color.presets.map((preset) => preset.seed)]) {
          const tokens = own === null ? base : { ...base, ...sectionLook(styleOf(file), own, mode) };
          for (const result of legibility(tokens)) if (!result.ok) failures.push(`${file.base} ${mode} ${seed} ${own ?? '-'} ${result.id} ${result.ratio}`);
        }
      }
    }
  }
  expect(failures).toEqual([]);
});

test('the pairs cover every surface a theme can change', () => {
  const stacks = new Set(TEXT_PAIRS.flatMap((pair) => pair.stack));
  for (const name of ['--page-bg', '--section-bg', '--section-hero-bg', '--tile-bg', '--tile-on-bg', '--tile-icon-bg', '--chip-bg', '--sheet-bg']) expect(stacks).toContain(name);
});

test('the charts are measured too: the lines, the tip, on against its track, and the text of a tile on its area', () => {
  const ids = TEXT_PAIRS.map((pair) => pair.id);
  for (const id of ['hero-chart', 'window-chart', 'chart-tip', 'chart-band', 'tile-trend', 'tile-trend-state']) expect(ids).toContain(id);
  // an area in the colour of the text is measured with that colour
  const tokens = { '--page-bg': '#ffffff', '--section-bg': '#ffffff', '--tile-bg': '#ffffff', '--tile-fg': '#000000', '--area': 'color-mix(in srgb, currentColor 90%, transparent)' };
  const [dark] = legibility(tokens, [{ id: 'x', fg: '--tile-fg', stack: ['--area', '--tile-bg'], current: '--tile-fg', min: 4.5 }]);
  expect(dark!.ok).toBe(false);
});

test('the new widgets are measured too: a mood pill and its tick, a person, the time of a notification, and the third and fourth line of a chart', () => {
  const ids = TEXT_PAIRS.map((pair) => pair.id);
  for (const id of ['mood', 'mood-done', 'person', 'timeline-time', 'chart-line-3', 'chart-line-4']) expect(ids).toContain(id);
  // every line of a chart is measured where its colour is made for: in the window, as the first
  const window = TEXT_PAIRS.find((pair) => pair.id === 'window-chart')!.stack;
  for (const id of ['chart-line-3', 'chart-line-4']) expect([id, TEXT_PAIRS.find((pair) => pair.id === id)!.stack]).toEqual([id, window]);
});

const LEEG: ThemeFile = { ...BUILT_IN[0]!, format: 2, id: 't-0000000000000002', base: 'leeg' };
const ROLES = ['auto', 'primary', 'secondary', 'tertiary', 'surface', 'muted'];
const lookOf = (file: ThemeFile, mode: 'light' | 'dark' = 'light', both: Record<string, string> = {}) => computeLook(styleOf({ ...file, format: 2, values: { both } }), { seed: '#3b6939', mode, density: 'comfortable' }, false);
/** The places that are looked at for a look whose theme sets these values. */
const placesOf = (tokens: Record<string, string>, values: Record<string, string>) => legibility(tokens, pairsFor(tokens, Object.keys(values).map((name) => `--${name}`)));

test('what a block of a template can choose is a pair as well: letters and a pill for every role, and the track of a dial, on a tile that is off and one that is on', () => {
  expect(BLOCK_PAIRS.map(({ id }) => id)).toEqual([
    ...['block-', 'block-on-'].flatMap((start) => ROLES.flatMap((role) => [`${start}${role}`, `${start}${role}-pill`])), 'dial-off', 'dial-on',
  ]);
  for (const { id, min, stack } of BLOCK_PAIRS) {
    expect([id, min]).toEqual([id, id.startsWith('dial-') ? 3 : 4.5]);
    expect([id, stack.includes('--tile-on-bg'), stack.includes('--tile-bg')]).toEqual([id, id.includes('-on'), !id.includes('-on')]);
  }
  expect(new Set([...TEXT_PAIRS, ...BLOCK_PAIRS].map(({ id }) => id)).size).toBe(TEXT_PAIRS.length + BLOCK_PAIRS.length);
  for (const pair of [...TEXT_PAIRS, ...BLOCK_PAIRS]) expect(pairOf(pair.id)).toBe(pair);
  expect(pairOf('no-such-place')).toBeUndefined();
  for (const file of [...BUILT_IN, LEEG]) {
    for (const mode of ['light', 'dark'] as const) {
      expect([file.base, mode, legibility(lookOf(file, mode), BLOCK_PAIRS).filter(({ ok }) => !ok)]).toEqual([file.base, mode, []]);
    }
  }
});

test('a block without a colour of its own is as easy to read as the text of its tile, whose colour it has', () => {
  for (const file of BUILT_IN) {
    const tokens = { ...lookOf(file, 'dark'), '--block-on-auto-fg': 'currentColor' };
    const ratio = (id: string) => legibility(tokens, [pairOf(id)!])[0]!.ratio;
    expect([file.id, ratio('block-auto'), ratio('block-on-auto')]).toEqual([file.id, ratio('tile'), ratio('tile-on')]);
  }
  // letters that can be seen through lie on the tile, not on what they are made of
  const half = { '--page-bg': '#ffffff', '--section-bg': '#ffffff', '--tile-bg': '#000000', '--tile-fg': '#ffffff80', '--block-auto-fg': 'currentColor' };
  expect(legibility(half, [pairOf('block-auto')!])[0]!.ratio).toBe(legibility(half, [pairOf('tile')!])[0]!.ratio);
});

test('a theme that makes a colour of a block too light, or too much like its pill or the tile, is told so', () => {
  const rustig = BUILT_IN[0]!;
  const said: [Record<string, string>, string[]][] = [
    [{ 'block-primary-fg': '#d0e8d0' }, ['block-primary']],
    [{ 'block-auto-fg': '#e0e0e0' }, ['block-auto']],
    [{ 'block-surface-fg': 'transparent' }, ['block-surface']],
    // the letters of the tile around it are what this one has already
    [{ 'block-muted-fg': 'currentColor', 'block-on-muted-fg': 'currentColor' }, []],
    [{ 'block-on-primary-fg': '#d0e8d0' }, ['block-on-primary']],
    [{ 'block-primary-on-fill': '#2b5a2b' }, ['block-primary-pill']],
    [{ 'block-tertiary-on-fill': 'var(--c-tertiary-container)' }, ['block-tertiary-pill', 'block-on-tertiary-pill']],
    [{ 'block-primary-on-fill': 'var(--c-on-surface)' }, ['block-primary-pill']],
    // a tile that is on takes over the pill of one that is off
    [{ 'block-secondary-fill': 'var(--c-on-secondary-container)' }, ['block-secondary-pill', 'block-on-secondary-pill']],
    [{ 'dial-track-off': '#d0d8d0' }, ['dial-off']],
    [{ 'dial-track-on': '#b0d8b0' }, ['dial-on']],
    [{ 'block-primary-fg': '#1d5a2b', 'dial-track-off': '#1d5a2b' }, []],
  ];
  for (const [values, poor] of said) expect([values, placesOf(lookOf(rustig, 'light', values), values).filter(({ ok }) => !ok).map(({ id }) => id)]).toEqual([values, poor]);
});

test('a theme that says nothing of blocks is judged by its own texts, as it always was', () => {
  // the green of a block does not read on this tile, and its text does
  const values = { 'tile-bg': '#3b6939', 'tile-fg': '#ffffff', 'tile-state-fg': '#ffffff', 'tile-cell-bg': '#3b6939' };
  for (const file of [BUILT_IN[0]!, LEEG]) {
    const tokens = lookOf(file, 'light', values);
    expect([file.base, legibility(tokens, [pairOf('block-primary')!])[0]!.ok]).toEqual([file.base, false]);
    expect([file.base, placesOf(tokens, values).map(({ id }) => id)]).toEqual([file.base, TEXT_PAIRS.map(({ id }) => id)]);
  }
  // nor do letters of the empty base that take the colour of the text say anything, where its accent does not read
  const dark = { 'tile-bg': '#111111', 'tile-fg': '#ffffff' };
  const tokens = computeLook(styleOf({ ...LEEG, values: { both: dark } }), { seed: '#ffe066', mode: 'light', density: 'comfortable' }, false);
  expect(tokens['--block-primary-fg']).toBe('var(--c-on-surface)');
  expect(placesOf(tokens, dark)).toHaveLength(TEXT_PAIRS.length);
});

test('a theme that says something of a block is asked for just that, and for what takes it over, whatever it says', () => {
  const rustig = lookOf(BUILT_IN[0]!);
  const blocksOf = (...own: string[]) => pairsFor(rustig, own).slice(TEXT_PAIRS.length).map(({ id }) => id);
  expect(blocksOf('--block-primary-fg')).toEqual(['block-primary']);
  expect(blocksOf('--block-secondary-fill', '--tile-bg', '--dial-track-on')).toEqual(['block-secondary-pill', 'block-on-secondary-pill', 'dial-on']);
  // sizes of a block and of a dial are no colours, and nor are the colours of the tile a block lies on something of the block
  expect(blocksOf('--block-gap-s', '--dial-size-m', '--tile-bg', '--tile-fg', '--c-primary')).toEqual([]);
});

test('for a block that is hard to read there is a better colour as well', () => {
  const tokens = lookOf(BUILT_IN[0]!, 'light', { 'block-primary-fg': '#d0e8d0', 'block-secondary-fill': '#102010' });
  expect([betterText(tokens, 'block-primary'), betterText(tokens, 'block-secondary-pill')]).toEqual(['#111111', '#ffffff']);
});

test('a better colour is measured as every place is: on a pill, a track or an area in the colour of the text around it', () => {
  const tokens = lookOf(BUILT_IN[0]!, 'light', { 'block-surface-fill': 'currentColor', 'block-on-muted-fill': 'color-mix(in srgb, currentColor 20%, transparent)' });
  // dark letters around it make a dark pill
  expect([betterText(tokens, 'block-surface-pill'), betterText(tokens, 'block-on-muted-pill'), betterText(tokens, 'chart-band')]).toEqual(['#ffffff', '#111111', '#111111']);
  // the area of a chart goes along with the letters that become another colour
  expect([betterText(tokens, 'tile-trend'), betterText({ ...tokens, '--tile-bg': '#101010' }, 'tile-trend')]).toEqual(['#111111', '#ffffff']);
  // nobody can tell what reads on a colour that is none
  expect(betterText({ ...tokens, '--block-surface-fill': 'var(--nothing)' }, 'block-surface-pill')).toBeNull();
});

/** Of every built-in style with the first base colour, what each place reached before a photo could take the place of the page. */
const REACHED: Record<string, string> = {
  'rustig light': 'page 14.69, header 7.99, rail 7.99, rail-active 7.23, chip 16.29, section 16.29, section-count 8.87, hero 7.23, hero-wave 4.98, tile 13.91, tile-state 7.57, tile-icon 8.87, tile-on 7.23, tile-icon-on 6.43, tile-on-slider 4.98, tile-alert 7.24, tile-warn 7.21, tile-icon-warn 6.43, tile-cell-warn 7.21, flow 7.23, sheet 16.29, button 6.43, snackbar 11.56, banner 7.24, rest 16.29, hero-chart 4.98, window-chart 5.24, chart-tip 11.56, chart-band 4.31, tile-trend 9.69, tile-trend-state 5.28, mood 7.26, mood-done 6.49, person 7.23, timeline-time 7.57, chart-line-3 7.57, chart-line-4 5.25',
  'rustig dark': 'page 12.67, header 9.63, rail 9.63, rail-active 7.23, chip 14.43, section 14.43, section-count 10.97, hero 7.23, hero-wave 5.47, tile 11.17, tile-state 8.49, tile-icon 10.97, tile-on 7.23, tile-icon-on 7.66, tile-on-slider 5.47, tile-alert 7.24, tile-warn 7.21, tile-icon-warn 7.76, tile-cell-warn 7.21, flow 7.23, sheet 14.43, button 7.66, snackbar 10.15, banner 7.24, rest 14.43, hero-chart 5.47, window-chart 8.43, chart-tip 10.15, chart-band 6.44, tile-trend 6.77, tile-trend-state 5.14, mood 7.26, mood-done 7.78, person 7.23, timeline-time 8.49, chart-line-3 8.49, chart-line-4 8.49',
  'uitbundig light': 'page 13.75, header 7.5, rail 7.5, rail-active 7.23, chip 16.22, section 16.22, section-count 8.84, hero 7.2, hero-wave 5, tile 13.94, tile-state 7.6, tile-icon 8.84, tile-on 6.47, tile-icon-on 6.47, tile-on-slider 6.47, tile-alert 7.24, tile-warn 7.21, tile-icon-warn 6.43, tile-cell-warn 7.21, flow 7.23, sheet 16.22, button 6.47, snackbar 11.58, banner 7.24, rest 16.22, hero-chart 5, window-chart 5.28, chart-tip 11.58, chart-band 4.35, tile-trend 9.71, tile-trend-state 5.29, mood 7.2, mood-done 6.48, person 7.24, timeline-time 7.6, chart-line-3 7.6, chart-line-4 5.28',
  'uitbundig dark': 'page 10.33, header 7.85, rail 7.85, rail-active 7.23, chip 14.34, section 14.34, section-count 10.9, hero 7.2, hero-wave 5.45, tile 11.12, tile-state 8.45, tile-icon 10.9, tile-on 7.73, tile-icon-on 7.73, tile-on-slider 7.73, tile-alert 7.24, tile-warn 7.21, tile-icon-warn 7.76, tile-cell-warn 7.21, flow 7.23, sheet 14.34, button 7.73, snackbar 10.12, banner 7.24, rest 14.34, hero-chart 5.45, window-chart 8.43, chart-tip 10.12, chart-band 6.44, tile-trend 6.75, tile-trend-state 5.13, mood 7.2, mood-done 7.72, person 7.24, timeline-time 8.45, chart-line-3 8.45, chart-line-4 8.47',
  'glas light': 'page 13.2, header 7.19, rail 7.19, rail-active 7.23, chip 14.85, section 14.22, section-count 7.75, hero 7.15, hero-wave 4.95, tile 14.01, tile-state 7.64, tile-icon 8.48, tile-on 16.02, tile-icon-on 6.47, tile-on-slider 6.07, tile-alert 7.24, tile-warn 7.21, tile-icon-warn 6.43, tile-cell-warn 7.21, flow 7.23, sheet 16.22, button 6.47, snackbar 11.58, banner 7.24, rest 16.22, hero-chart 4.95, window-chart 5.28, chart-tip 11.58, chart-band 4.35, tile-trend 9.76, tile-trend-state 5.32, mood 7.2, mood-done 6.48, person 7.24, timeline-time 7.64, chart-line-3 7.6, chart-line-4 5.28',
  'glas dark': 'page 7.2, header 5.47, rail 5.47, rail-active 7.23, chip 11.91, section 10.36, section-count 7.87, hero 7.24, hero-wave 5.47, tile 10.69, tile-state 8.13, tile-icon 10.19, tile-on 9.07, tile-icon-on 7.73, tile-on-slider 6.87, tile-alert 7.24, tile-warn 7.21, tile-icon-warn 7.76, tile-cell-warn 7.21, flow 7.23, sheet 14.34, button 7.73, snackbar 10.12, banner 7.24, rest 14.34, hero-chart 5.47, window-chart 8.43, chart-tip 10.12, chart-band 6.44, tile-trend 6.52, tile-trend-state 4.95, mood 7.2, mood-done 7.72, person 7.24, timeline-time 8.13, chart-line-3 8.45, chart-line-4 8.47',
  'helder light': 'page 20.02, header 20.02, rail 20.02, rail-active 9.01, chip 20.02, section 20.02, section-count 20.02, hero 13.98, hero-wave 13.98, tile 20.02, tile-state 20.02, tile-icon 20.02, tile-on 13.98, tile-icon-on 13.98, tile-on-slider 13.98, tile-alert 8.98, tile-warn 9.01, tile-icon-warn 13.95, tile-cell-warn 9.01, flow 9.01, sheet 20.02, button 13.98, snackbar 13.09, banner 8.98, rest 20.02, hero-chart 13.98, window-chart 9.48, chart-tip 13.09, chart-band 7.62, tile-trend 10.66, tile-trend-state 10.66, mood 8.96, mood-done 13.91, person 8.94, timeline-time 20.02, chart-line-3 14.24, chart-line-4 9.45',
  'helder dark': 'page 18.6, header 18.6, rail 18.6, rail-active 11.12, chip 18.6, section 18.6, section-count 18.6, hero 18.43, hero-wave 18.43, tile 18.6, tile-state 18.6, tile-icon 18.6, tile-on 18.43, tile-icon-on 18.43, tile-on-slider 18.43, tile-alert 11.08, tile-warn 11.1, tile-icon-warn 18.36, tile-cell-warn 11.1, flow 11.12, sheet 18.6, button 18.43, snackbar 16.29, banner 11.08, rest 18.6, hero-chart 18.43, window-chart 9.76, chart-tip 16.29, chart-band 7.19, tile-trend 8.04, tile-trend-state 8.04, mood 11.11, mood-done 18.34, person 11.04, timeline-time 18.6, chart-line-3 11.12, chart-line-4 9.72',
};

test('without a photo every place of a built-in style reaches exactly what it did', () => {
  for (const [name, reached] of Object.entries(REACHED)) {
    const [id, mode] = name.split(' ') as [string, 'light' | 'dark'];
    const tokens = computeLook(styleOf(BUILT_IN.find((file) => file.id === id)!), { seed: rustigExpressive.color.defaultSeed, mode, density: 'comfortable' }, false);
    const now = new Map(legibility(tokens).map((result) => [result.id, `${result.id} ${result.ratio}`]));
    expect([name, reached.split(', ').map((place) => now.get(place.split(' ')[0]!)).join(', ')]).toEqual([name, reached]);
  }
});

test('colours that take the place of a layer are measured in every stack with that layer, and the worst counts', () => {
  for (const file of BUILT_IN) {
    const tokens = computeLook(styleOf(file), { seed: '#3b6939', mode: 'dark', density: 'comfortable' }, false);
    const on = (page: string) => legibility({ ...tokens, '--page-bg': page });
    const [dark, light] = [on('#203040'), on('#f0e0d0')];
    const both = legibility(tokens, TEXT_PAIRS, { token: '--page-bg', grounds: [rgb(0x20, 0x30, 0x40), rgb(0xf0, 0xe0, 0xd0)] });
    expect(both).toEqual(dark.map((place, at) => (place.ratio <= light[at]!.ratio ? place : light[at]!)));
  }
  const tokens = { '--page-bg': '#000000', '--section-bg': '#ffffff', '--fg': '#ffffff' };
  const section: Pair = { id: 'x', fg: '--fg', stack: ['--section-bg', '--page-bg'], min: 4.5 };
  // what lies above the layer stays, what lies beneath it no longer shows
  expect(legibility(tokens, [section], { token: '--section-bg', grounds: [rgb(0, 0, 0)] })).toEqual([{ id: 'x', ratio: 21, ok: true }]);
  expect(legibility(tokens, [section], { token: '--page-bg', grounds: [rgb(0, 0, 0)] })).toEqual([{ id: 'x', ratio: 1, ok: false }]);
  // a layer that no stack of the pair has changes nothing
  expect(legibility(tokens, [section], { token: '--tile-bg', grounds: [rgb(0, 0, 0)] })).toEqual(legibility(tokens, [section]));
});

test('no colours in the place of a layer: then it cannot be told, and that is unreadable', () => {
  const pair: Pair = { id: 'x', fg: '--fg', stack: ['--page-bg'], min: 4.5 };
  expect(legibility({ '--page-bg': '#000000', '--fg': '#ffffff' }, [pair], { token: '--page-bg', grounds: [] })).toEqual([{ id: 'x', ratio: 0, ok: false }]);
});

test('on every plain colour black or white reads, and that is the one it gives', () => {
  const plain = [0, 51, 102, 119, 128, 153, 204, 255].flatMap((r) => [0, 90, 118, 128, 200, 255].flatMap((g) => [0, 118, 128, 255].map((b) => rgb(r, g, b))));
  for (const ground of plain) {
    const colour = `#${[ground.r, ground.g, ground.b].map((part) => Math.round(part * 255).toString(16).padStart(2, '0')).join('')}`;
    const [ink, other] = inkOn(colour) === '#000000' ? [rgb(0, 0, 0), rgb(255, 255, 255)] : [rgb(255, 255, 255), rgb(0, 0, 0)];
    expect(contrastOf(ink, ground), colour).toBeGreaterThanOrEqual(4.5);
    expect(contrastOf(ink, ground), colour).toBeGreaterThanOrEqual(contrastOf(other, ground));
  }
});
