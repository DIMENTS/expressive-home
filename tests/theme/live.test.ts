import { expect, test } from 'vitest';
import type { Capability } from '../../src/homey/types';
import { isValidSeed } from '../../src/theme/engine';
import { coloursOf, dangerStandsOut, legibility, pairOf, warnStandsOut } from '../../src/theme/legible';
import { colourWord, lampSeed, lampStand, liveStep, mixGround, mixOklab, seedBetween, type LampStand, type StepInput } from '../../src/theme/live';
import { SKY_FILLED, checkLiveValue } from '../../src/theme/live-file';
import { BUILT_IN, type ThemeFile } from '../../src/theme/look';
import { labOf } from '../../src/theme/oklab';
import { skyTurn, type SkyStand } from '../../src/theme/sky';
import { computeLook, styleOf, type LivePart } from '../../src/theme/styles';
import { cap, device } from '../helpers/build';

const leeg: ThemeFile = { ...BUILT_IN[0]!, format: 2, id: 't-leeg000000000000', base: 'leeg' };
const settings = (mode: 'light' | 'dark', seed = '#3b6939'): StepInput['settings'] => ({ seed, mode, density: 'comfortable' });
const chroma = (hex: string): number => Math.hypot(labOf(hex)[1], labOf(hex)[2]);
const apart = (a: string, b: string): number => Math.hypot(...labOf(a).map((v, i) => v - labOf(b)[i]!));

test('two colours mixed: the ends are the colours themselves, and halfway from blue to yellow is no grey', () => {
  expect([mixOklab('#0000FF', '#ffff00', 0), mixOklab('#0000ff', '#FFFF00', 1)]).toEqual(['#0000ff', '#ffff00']);
  const half = mixOklab('#0000ff', '#ffff00', 0.5);
  expect(isValidSeed(half)).toBe(true);
  // in the plain numbers of a screen the middle would be #808080
  expect(chroma(half)).toBeGreaterThan(0.05);
  // steps of the same size look the same size
  const steps = Array.from({ length: 10 }, (_, i) => mixOklab('#2b4c8c', '#e08a4f', i / 9));
  const sizes = steps.slice(1).map((step, i) => apart(step, steps[i]!));
  expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThan(0.006);
  // black, white and a colour with itself
  expect([mixOklab('#000000', '#000000', 0.3), mixOklab('#ffffff', '#ffffff', 0.7), mixOklab('#3b6939', '#3b6939', 0.5)]).toEqual(['#000000', '#ffffff', '#3b6939']);
});

const tokens = { '--c-surface-container': '#eceef1', '--c-primary': '#3b6939', '--page-bg': 'linear-gradient(180deg, #111111, #222222)' };

test('two grounds mixed: gradients colour by colour, and one colour counts as a gradient of that colour everywhere', () => {
  const [a, b] = ['linear-gradient(180deg, #0b1d45 0%, var(--c-surface-container) 100%)', 'linear-gradient(160deg, #f2b79a 0%, #ffffff 50%)'];
  expect(mixGround(a, b, 0.5, tokens)).toBe(`linear-gradient(170deg, ${mixOklab('#0b1d45', '#f2b79a', 0.5)} 0%, ${mixOklab('#eceef1', '#ffffff', 0.5)} 75%)`);
  expect([mixGround(a, b, 0, tokens), mixGround(a, b, 1, tokens)]).toEqual([a, b]);
  // the part that is the same in both stays as it is written, also when nobody knows its colour
  expect(mixGround(a, 'linear-gradient(180deg, #f2b79a 0%, var(--c-surface-container) 100%)', 0.4, {})).toBe(`linear-gradient(180deg, ${mixOklab('#0b1d45', '#f2b79a', 0.4)} 0%, var(--c-surface-container) 100%)`);
  expect(mixGround(a, 'linear-gradient(180deg, #f2b79a 0%, var(--c-surface-container) 100%)', 1 / 3, tokens)).toBe(`linear-gradient(180deg, ${mixOklab('#0b1d45', '#f2b79a', 1 / 3)} 0%, var(--c-surface-container) 100%)`);

  const mixed = 'color-mix(in srgb, #9fcbee 45%, var(--c-surface-container))';
  const plain = `#${[0x9fcbee, 0xeceef1].map((v) => [v >> 16, (v >> 8) & 255, v & 255]).reduce((x, y) => x.map((v, i) => v * 0.45 + y[i]! * 0.55)).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  expect(mixGround(mixed, a, 0.25, tokens)).toBe(`linear-gradient(180deg, ${mixOklab(plain, '#0b1d45', 0.25)} 0%, ${mixOklab(plain, '#eceef1', 0.25)} 100%)`);
  expect(mixGround(a, 'var(--c-primary)', 0.75, tokens)).toBe(`linear-gradient(180deg, ${mixOklab('#0b1d45', '#3b6939', 0.75)} 0%, ${mixOklab('#eceef1', '#3b6939', 0.75)} 100%)`);
  expect(mixGround('#0b1d45', 'var(--c-primary)', 0.5, tokens)).toBe(mixOklab('#0b1d45', '#3b6939', 0.5));
  // a mix in a mix is one colour as well
  const deep = 'color-mix(in srgb, color-mix(in srgb, var(--c-primary) 50%, #000000) 50%, #ffffff)';
  expect(mixGround(`linear-gradient(0deg, ${deep} 0%, #111111 100%)`, 'linear-gradient(0deg, #222222 0%, #111111 100%)', 0.5, tokens)).toBe(`linear-gradient(0deg, ${mixGround(deep, '#222222', 0.5, tokens)} 0%, #111111 100%)`);
  // places that are not written are where a browser puts them
  expect(mixGround('linear-gradient(0deg, #0b1d45, #0b1d45, #0b1d45, #0b1d45)', '#ffffff', 0.5, {})).toMatch(/^linear-gradient\(0deg, (#\w{6}) 0%, \1 33%, \1 67%, \1 100%\)$/);
  // a mix is itself a value that may be on the page
  for (const share of [0.1, 0.5, 0.9]) expect(checkLiveValue('page-bg', mixGround(mixed, b, share, tokens))).toBe(mixGround(mixed, b, share, tokens));
});

test('grounds that cannot be mixed change halfway: another number of colours, or a colour nobody knows', () => {
  const [two, three] = ['linear-gradient(0deg, #111111, #222222)', 'linear-gradient(0deg, #111111, #222222, #333333)'];
  expect([mixGround(two, three, 0.49, tokens), mixGround(two, three, 0.5, tokens)]).toEqual([two, three]);
  expect([mixGround('var(--nothing)', '#ffffff', 0.4, tokens), mixGround('var(--nothing)', '#ffffff', 0.6, tokens), mixGround('#ffffff', 'currentColor', 0.6, tokens)]).toEqual(['var(--nothing)', '#ffffff', 'currentColor']);
  expect(mixGround('var(--page-bg)', '#ffffff', 0.4, tokens)).toBe('var(--page-bg)');
});

test('a see-through colour mixes with how much there is of it', () => {
  expect(mixGround('transparent', '#3b6939', 0.5, {})).toBe('#3b693980');
  expect(mixGround('#3b693980', '#3b6939', 0.5, {})).toBe('#3b6939c0');
  expect(mixGround('transparent', '#3b693900', 0.5, {})).toBe('transparent');
});

const lamp = (values: Record<string, Capability['value']>, more: { available?: boolean } = {}) =>
  device({ deviceClass: 'light', ...more, caps: Object.entries(values).map(([id, value]) => cap(id, { value, type: typeof value === 'boolean' ? 'boolean' : typeof value === 'string' ? 'enum' : 'number' })) });

test('what a lamp gives: a colour, or that it is off, away or cannot', () => {
  const on = { onoff: true, light_hue: 0.08, light_saturation: 0.8, light_mode: 'color' };
  expect(lampStand(lamp(on))).toEqual({ hue: 30, strength: 2 });
  expect([lampStand(lamp({ ...on, onoff: false })), lampStand(lamp({ ...on, light_mode: 'temperature' })), lampStand(lamp({ ...on, light_saturation: 0.14 })), lampStand(lamp({ ...on, light_hue: null }))]).toEqual(['off', 'off', 'off', 'off']);
  expect(lampStand(lamp({ ...on, light_saturation: 0.15 }))).toEqual({ hue: 30, strength: 0 });
  expect([lampStand(undefined), lampStand(lamp(on, { available: false }))]).toEqual(['gone', 'gone']);
  // away counts before off, and a lamp without colour never has one
  expect(lampStand(lamp({ ...on, onoff: false }, { available: false }))).toBe('gone');
  expect([lampStand(lamp({ onoff: true, dim: 0.4 })), lampStand(lamp({ onoff: false }))]).toEqual(['plain', 'plain']);
  // a lamp that says less: without on and off it is off when it is dimmed to nothing, without saturation its colour is full
  expect([lampStand(lamp({ dim: 0, light_hue: 0.5, light_saturation: 1 })), lampStand(lamp({ dim: 0.2, light_hue: 0.5 })), lampStand(lamp({ onoff: true, light_hue: 0.5, light_saturation: null }))]).toEqual(['off', { hue: 180, strength: 2 }, { hue: 180, strength: 2 }]);
});

test('its hue goes in steps of 15 degrees, the last of which is the first again, and how full it is in three', () => {
  const hueOf = (degrees: number): number => (lampStand(lamp({ onoff: true, light_hue: degrees / 360, light_saturation: 1 })) as LampStand).hue;
  expect([0, 7, 8, 22, 23, 180, 352, 353, 359, 360].map(hueOf)).toEqual([0, 0, 15, 15, 30, 180, 345, 0, 0, 0]);
  const strengthOf = (light_saturation: number): number => (lampStand(lamp({ onoff: true, light_hue: 0, light_saturation })) as LampStand).strength;
  expect([0.15, 0.44, 0.45, 0.74, 0.75, 1].map(strengthOf)).toEqual([0, 0, 1, 1, 2, 2]);
});

test('every stand of a lamp is a base colour, the fuller ones with more colour, and has a word', () => {
  const words = Array.from({ length: 24 }, (_, i) => {
    const seeds = ([0, 1, 2] as const).map((strength) => lampSeed({ hue: i * 15, strength }));
    expect(seeds.every(isValidSeed), String(i * 15)).toBe(true);
    expect(chroma(seeds[0]!) < chroma(seeds[1]!) && chroma(seeds[1]!) < chroma(seeds[2]!), String(i * 15)).toBe(true);
    const said = seeds.map(colourWord);
    expect(new Set(said).size, String(i * 15)).toBe(1);
    return said[0];
  });
  expect(words).toEqual([
    'red', 'orange', 'orange', 'orange', 'yellow', 'green', 'green', 'green', 'green', 'green', 'green', 'turquoise',
    'turquoise', 'blue', 'blue', 'blue', 'blue', 'purple', 'purple', 'purple', 'pink', 'pink', 'pink', 'red',
  ]);
  expect(['#a6422a', '#3b6939', '#3a5ba9', '#6750a4', '#a03b6c'].map(colourWord)).toEqual(['orange', 'green', 'blue', 'purple', 'pink']);
});

const input = (file: ThemeFile, mode: 'light' | 'dark', live: LivePart, more: Partial<StepInput> = {}): StepInput => ({ style: styleOf(file), settings: settings(mode), dark: false, live, ...more });

test('a step that reads is the look with those colours, to the letter', () => {
  const live: LivePart = { seed: '#3a5ba9' };
  const step = liveStep(input(BUILT_IN[0]!, 'light', live))!;
  expect(step).toEqual({ tokens: computeLook(styleOf(BUILT_IN[0]!), settings('light'), false, live), seed: '#3a5ba9', live, pulled: 0 });
  // and nothing to follow is the fixed look
  expect(liveStep(input(BUILT_IN[0]!, 'light', {}))).toEqual({ tokens: computeLook(styleOf(BUILT_IN[0]!), settings('light'), false), seed: '#3b6939', live: {}, pulled: 0 });
});

test('a step that does not read is drawn towards the fixed colours, no further than it has to be', () => {
  const night: LivePart = { values: { 'page-bg': '#0b1d45' } };
  const step = liveStep(input(BUILT_IN[0]!, 'light', night))!;
  expect(step.pulled).toBeGreaterThan(0);
  expect(step.pulled).toBeLessThanOrEqual(8);
  expect(legibility(step.tokens).filter((pair) => !pair.ok)).toEqual([]);
  // it lies between the fixed colour and the one that was asked for
  const [fixed, asked, shown] = [computeLook(styleOf(BUILT_IN[0]!), settings('light'), false)['--c-surface-container']!, '#0b1d45', step.tokens['--page-bg']!];
  expect(shown).not.toBe(fixed);
  expect(apart(fixed, shown) + apart(shown, asked)).toBeCloseTo(apart(fixed, asked), 1);
  // a little more of it would not read
  const further = liveStep(input(BUILT_IN[0]!, 'light', { values: { 'page-bg': mixOklab(shown, asked, 0.06) } }))!;
  expect(further.pulled).toBeGreaterThan(0);
  // what is drawn back is what the step says it shows
  expect(step.live.values!['page-bg']).toBe(shown);
  expect(step.tokens).toEqual(computeLook(styleOf(BUILT_IN[0]!), settings('light'), false, step.live));
  // in the dark the same night reads as it is
  expect(liveStep(input(BUILT_IN[0]!, 'dark', night))!.pulled).toBe(0);
});

test('without a way back the fixed colours are what is shown, after eight tries at most', () => {
  let asked = 0;
  expect(liveStep(input(BUILT_IN[0]!, 'light', { seed: '#3a5ba9' }, { reads: () => { asked += 1; return false; } }))).toBeNull();
  expect(asked).toBeLessThanOrEqual(9);
});

test('danger and attention stand out in every step, and whoever asks can say more of what has to read', () => {
  // surfaces in the colour of an alarm, and of attention
  for (const mode of ['light', 'dark'] as const) {
    const fixed = computeLook(styleOf(BUILT_IN[0]!), settings(mode), false);
    for (const role of ['--c-error-container', '--c-warn-container']) {
      const step = liveStep(input(BUILT_IN[0]!, mode, { values: { 'tile-bg': fixed[role]! } }));
      expect(step === null || step.pulled > 0, `${mode} ${role}`).toBe(true);
      expect(dangerStandsOut(step?.tokens ?? fixed) && warnStandsOut(step?.tokens ?? fixed), `${mode} ${role}`).toBe(true);
    }
  }
  const lightEnough = (shown: Record<string, string>): boolean => labOf(shown['--page-bg']!.startsWith('#') ? shown['--page-bg']! : shown['--c-surface-container']!)[0] > 0.9;
  const free = liveStep(input(BUILT_IN[0]!, 'light', { values: { 'page-bg': '#9fcbee' } }))!;
  const held = liveStep(input(BUILT_IN[0]!, 'light', { values: { 'page-bg': '#9fcbee' } }, { reads: lightEnough }))!;
  expect([free.pulled, held.pulled > 0, lightEnough(held.tokens)]).toEqual([0, true, true]);
});

test('where an alarm looks too much like the rest already, a step only follows as long as an alarm stands out in it', () => {
  const fixed = computeLook(styleOf(BUILT_IN[0]!), settings('light', '#a6422a'), false);
  expect(dangerStandsOut(fixed)).toBe(false);
  const of = (seed: string) => liveStep(input(BUILT_IN[0]!, 'light', { seed }, { settings: settings('light', '#a6422a') }));
  expect(of('#2b4c8c')).toMatchObject({ seed: '#2b4c8c', pulled: 0 });
  for (const seed of ['#e08a4f', '#a6422a', '#c0392b']) {
    const step = of(seed);
    expect(step && dangerStandsOut(step.tokens), seed).toBe(true);
    // it is the colour that was asked for, with other grounds
    expect(step!.seed, seed).toBe(seed);
  }
});

test('a tile that is on never comes to look like an alarm by what the look follows, and with a lamp a flow does not either', () => {
  /** Whether an alarm stands out beside a tile with that background, as it has to beside one that is off. */
  const standsOut = (shown: Record<string, string>, tile: string): boolean => dangerStandsOut({ ...shown, '--tile-bg': shown[tile]! });
  const tiles = ['--tile-on-bg', '--flow-bg'];
  for (const file of [...BUILT_IN, leeg]) {
    const fixed = computeLook(styleOf(file), settings('light'), false);
    expect(tiles.filter((tile) => standsOut(fixed, tile)), file.base).toEqual(tiles);
    for (const hue of [315, 330, 345, 0, 15, 30]) for (const strength of [0, 1, 2] as const) {
      const step = liveStep(input(file, 'light', { seed: lampSeed({ hue, strength }) }, { lamp: true }));
      const where = `${file.base} ${hue} ${strength}`;
      // it is drawn back, but it still follows the lamp
      expect(step && step.seed !== '#3b6939', where).toBe(true);
      expect(tiles.filter((tile) => standsOut(step!.tokens, tile)), where).toEqual(tiles);
    }
    for (const { stand } of [...skyTurn({ at: 0, to: 'day' }), ...skyTurn({ at: 0, to: 'night' })]) {
      const step = liveStep(input(file, 'light', { seed: seedBetween(SKY_FILLED, stand) }))!;
      expect(standsOut(step.tokens, '--tile-on-bg'), `${file.base} ${stand.from} ${stand.to} ${stand.share}`).toBe(true);
    }
  }
  // a lamp in another colour is followed all the way
  expect(liveStep(input(BUILT_IN[0]!, 'light', { seed: lampSeed({ hue: 210, strength: 2 }) }, { lamp: true }))!.pulled).toBe(0);
  // where a tile that is on looks like an alarm in the fixed look, that holds nothing back
  expect(liveStep(input(leeg, 'light', { seed: lampSeed({ hue: 0, strength: 2 }) }, { lamp: true, settings: settings('light', '#a6422a') }))).not.toBeNull();
}, 60_000);

test.each([['light', '#ffdad6'], ['dark', '#93000a']] as const)('no kind of ordinary tile gets the red of an alarm of its own that follows something (%s)', (mode, red) => {
  for (const file of BUILT_IN) for (const tile of ['tile-bg', 'tile-on-bg', 'flow-bg', 'camera-bg', 'tile-frameless-bg']) {
    const alike = (tokens: Record<string, string>): boolean => !dangerStandsOut({ ...tokens, '--tile-bg': tokens[`--${tile}`]! });
    const fixed = computeLook(styleOf(file), settings(mode), false);
    expect([file.base, tile, alike(fixed)]).toEqual([file.base, tile, false]);
    const step = liveStep(input(file, mode, { values: { [tile]: red } }));
    expect([file.base, tile, step === null || !alike(step.tokens)]).toEqual([file.base, tile, true]);
    // another colour there is followed all the way, and a red that the theme has there itself holds nothing back
    expect([file.base, tile, liveStep(input(file, mode, { values: { [tile]: fixed[`--${tile}`]! } }))!.pulled]).toEqual([file.base, tile, 0]);
  }
  const own: ThemeFile = { ...BUILT_IN[0]!, format: 2, id: 't-red0000000000000', values: { both: { 'flow-bg': red } } };
  expect(liveStep(input(own, mode, { values: { 'flow-bg': red } }))!.pulled).toBe(0);
});

test.each([['light', '#ffdad6'], ['dark', '#93000a']] as const)('nor does a tile without a frame by the ground of its section, unless it has a ground of its own (%s)', (mode, red) => {
  const alike = (tokens: Record<string, string>): boolean => !dangerStandsOut({ ...tokens, '--tile-bg': tokens['--tile-frameless-bg']! });
  for (const file of BUILT_IN) {
    const step = liveStep(input(file, mode, { values: { 'section-bg': red } }));
    expect([file.base, step === null || !alike(step.tokens)]).toEqual([file.base, true]);
  }
  const themed = (values: Record<string, string>): ThemeFile => ({ ...BUILT_IN[0]!, format: 2, id: 't-red0000000000000', values: { both: values } });
  const { [mode]: ground } = { light: '#ffffff', dark: '#101010' };
  expect(liveStep(input(themed({ 'tile-frameless-bg': ground, 'section-fg': mode === 'light' ? '#000000' : '#ffffff', 'section-count-fg': mode === 'light' ? '#000000' : '#ffffff' }), mode, { values: { 'section-bg': red } }))?.pulled).toBe(0);
  // a red that the theme has there itself holds nothing back
  expect(liveStep(input(themed({ 'section-bg': red }), mode, { values: { 'section-bg': red } }))!.pulled).toBe(0);
});

test('a theme with a place that is hard to read of itself still follows, as long as that place gets no worse', () => {
  const pale: ThemeFile = { ...BUILT_IN[0]!, format: 2, id: 't-pale000000000000', values: { both: { 'header-eyebrow-fg': '#9a9a9a' } } };
  const poor = (shown: Record<string, string>): number => legibility(shown).find((pair) => pair.id === 'header')!.ratio;
  const fixed = computeLook(styleOf(pale), settings('light'), false);
  expect(legibility(fixed).find((pair) => pair.id === 'header')!.ok).toBe(false);
  expect(liveStep(input(pale, 'light', { values: { 'page-bg': '#ffffff' } }))!.pulled).toBe(0);
  const darker = liveStep(input(pale, 'light', { values: { 'page-bg': '#b0b0b0' } }));
  expect(darker === null || poor(darker.tokens) >= poor(fixed)).toBe(true);
});

test('a colour of a block or a dial that follows is held to what it reaches in the fixed look too, and takes nothing else of the look along', () => {
  // the green of a block does not read on this tile, and nobody chose it: only what follows makes it something of the theme
  const values = { 'tile-bg': '#3b6939', 'tile-fg': '#ffffff', 'tile-state-fg': '#ffffff' };
  const green: ThemeFile = { ...BUILT_IN[0]!, format: 2, id: 't-green00000000000', values: { both: values } };
  const asked: LivePart[] = [
    { values: { 'block-primary-fg': '#7fb069' } }, { seed: '#3a5ba9', values: { 'block-primary-fg': '#7fb069' } }, { values: { 'dial-track-off': '#8fb58f' } },
  ];
  for (const live of asked) expect([live, liveStep(input(green, 'light', live))?.pulled]).toEqual([live, 0]);
  // what a tile that is on takes over from one that is off counts as well, and what reads in the fixed look has to go on reading
  const pill = liveStep(input(BUILT_IN[0]!, 'light', { values: { 'block-secondary-fill': '#102010' } }))!;
  expect(pill.pulled).toBeGreaterThan(0);
  const places = ['block-secondary-pill', 'block-on-secondary-pill'].map((id) => pairOf(id)!);
  expect(legibility(pill.tokens, places).map(({ ok }) => ok)).toEqual([true, true]);
  // so does what the theme itself says of a block, also in the colour that a block has already, while something else follows
  for (const [light, reads] of [[{}, false], [{ 'block-primary-fg': 'var(--c-primary)' }, true]] as [Record<string, string>, boolean][]) {
    const step = liveStep(input({ ...green, values: { light } }, 'light', { values: { 'tile-bg': '#8fb58f' } }))!;
    expect([light, legibility(step.tokens, [pairOf('block-primary')!])[0]!.ok]).toEqual([light, reads]);
  }
});

test('the base colour of a moment of the sky: the colours of the two moments by their share, the fixed one where a moment has none', () => {
  const at = (from: SkyStand['from'], to: SkyStand['to'], share: number) => seedBetween(SKY_FILLED, { from, to, share });
  expect(at('night', 'night', 0)).toEqual([['#2b4c8c', 1]]);
  expect(at('day', 'day', 0)).toEqual([]);
  expect(at('night', 'morning', 4 / 9)).toEqual([['#2b4c8c', 5 / 9], ['#e08a4f', 4 / 9]]);
  expect(at('morning', 'day', 1 / 9)).toEqual([['#e08a4f', 8 / 9]]);
});

/** Every colour of a look, as hex. */
const coloursIn = (shown: Record<string, string>): Map<string, string[]> => new Map(Object.entries(shown).flatMap(([name, value]) => {
  const colours = coloursOf(value, shown);
  return colours ? [[name, colours.map((c) => `#${[c.r, c.g, c.b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`)]] : [];
}));

/** The background of the starter that follows the sky, as it is written in a theme. */
const GROUND: Record<string, string> = { night: '#0b1d45', morning: '#f2b79a', day: '#9fcbee', evening: '#e49b86' };
const ground = (stand: SkyStand): string => {
  const of = (moment: string): string => `linear-gradient(180deg, ${GROUND[moment]} 0%, var(--c-surface-container) 100%)`;
  return mixGround(of(stand.from), of(stand.to), stand.share, {});
};

for (const file of [...BUILT_IN, leeg]) {
  test(`a whole sunrise and sunset in the style ${file.base}: every step reads, and none of them is a jump`, () => {
    // the largest step of any colour: with the base colour alone, and with a background that goes from dark to light as well
    const largest = { plain: { size: 0, where: '' }, ground: { size: 0, where: '' } };
    for (const mode of ['light', 'dark'] as const) for (const to of ['day', 'night'] as const) for (const kind of ['plain', 'ground'] as const) {
      const start = to === 'day' ? 'night' : 'day';
      let before: Map<string, string[]> | null = null;
      for (const [i, stand] of [{ from: start, to: start, share: 0 } as SkyStand, ...skyTurn({ at: 0, to }).map((step) => step.stand)].entries()) {
        const where = `${kind}, ${mode} to ${to}, step ${i}`;
        const step = liveStep(input(file, mode, { seed: seedBetween(SKY_FILLED, stand), ...(kind === 'ground' ? { values: { 'page-bg': ground(stand) } } : {}) }));
        expect(step, where).not.toBeNull();
        const { tokens: shown } = step!;
        expect(legibility(shown).filter((pair) => !pair.ok), where).toEqual([]);
        expect(dangerStandsOut(shown) && warnStandsOut(shown), where).toBe(true);
        const now = coloursIn(shown);
        for (const [name, colours] of now) {
          const old = before?.get(name);
          if (old?.length === colours.length) colours.forEach((colour, n) => {
            if (colour === old[n]) return;
            // the empty base writes on its accent in black or white, or in its text colour instead of the accent: nothing lies between those
            if (file.base === 'leeg' && [colour, old[n]!].some((one) => ['#111111', '#ffffff', shown['--c-on-surface']].includes(one))) return;
            const size = apart(colour, old[n]!);
            if (size > largest[kind].size) largest[kind] = { size, where: `${name}, ${where}` };
          });
        }
        before = now;
      }
    }
    expect(largest.plain.size, largest.plain.where).toBeLessThan(0.08);
    // the page itself goes from nearly black to light here, and has to be drawn back for whoever is in the other of the two
    expect(largest.ground.size, largest.ground.where).toBeLessThan(0.17);
  }, 60_000);
}
