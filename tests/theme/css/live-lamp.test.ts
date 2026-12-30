import { Hct, argbFromHex } from '@material/material-color-utilities';
import { expect, test } from 'vitest';
import { isLiveLamp, isProtectedName, liveLampName } from '../../../src/theme/bases';
import { cssFakesAlarm } from '../../../src/theme/css/fake-alarm';
import { sanitizeCss } from '../../../src/theme/css/sanitize';
import { coloursOf, type Rgba } from '../../../src/theme/legible';
import { inLampColour, lampOnPage, lampSeed, lampsOnPage, type LampStand } from '../../../src/theme/live';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import { computeLook, styleOf } from '../../../src/theme/styles';
import { parseThemeFile } from '../../../src/theme/theme-file';

// The colour of a light in own CSS: a name that only the dashboard writes and that never comes to look like an alarm.

const LEEG: ThemeFile = { ...BUILT_IN[0]!, format: 2, id: 't-leeg000000000000', base: 'leeg' };
const looks = [...BUILT_IN, LEEG].flatMap((file) => (['light', 'dark'] as const).map((mode) => {
  const tokens = computeLook(styleOf(file), { seed: '#3b6939', mode, density: 'comfortable' }, false);
  return { name: `${file.base} ${mode}`, tokens };
}));
const { tokens } = looks[0]!;
const hues = Array.from({ length: 24 }, (_, i) => i * 15);
const stands = hues.flatMap((hue) => ([0, 1, 2] as const).map((strength): LampStand => ({ hue, strength })));

const one = (value: string, of: Record<string, string> = tokens): Rgba => coloursOf(value, of)![0]!;
const apart = (a: Rgba, b: Rgba): number => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b) / Math.sqrt(3);
const hct = (hex: string): Hct => Hct.fromInt(argbFromHex(hex));
const clean = (css: string, version: number, list: 'wide' | 'narrow' = 'wide'): { css: string; kinds: string[] } => {
  const { dashboard, messages } = sanitizeCss(css, { list, keyframes: 't1', version });
  return { css: dashboard, kinds: messages.map(({ kind }) => kind) };
};

test('the name of a light on the page has dashes, as names in CSS do', () => {
  expect([liveLampName('sfeerlamp'), liveLampName('lamp_bij_de_bank')]).toEqual(['--live-lamp-sfeerlamp', '--live-lamp-lamp-bij-de-bank']);
  for (const name of ['--live-lamp-sfeerlamp', '--live-lamp-lamp-2']) expect([name, isLiveLamp(name), isProtectedName(name)]).toEqual([name, true, true]);
  // an ordinary size of the dashboard, and names that say nothing
  for (const name of ['--live-swatch-size', '--live-lamp-', '--live-lamp', '--tile-bg', '--live-lamp-Ui', '--live-lamp-2']) expect([name, isLiveLamp(name)]).toEqual([name, false]);
});

test('no theme and no own CSS can set a name that begins like it', () => {
  for (const name of ['live-lamp-sfeerlamp', 'live-swatch-size', 'live-anything']) {
    const read = parseThemeFile({ ...LEEG, values: { both: { [name]: '#ff0000', 'tile-bg': '#fafafa' } } });
    // a file keeps a name it does not know, and the look never has it
    const look = read.ok ? computeLook(styleOf(read.file), { seed: '#3b6939', mode: 'light', density: 'comfortable' }, false) : {};
    expect([look['--tile-bg'], look[`--${name}`]]).toEqual(['#fafafa', tokens[`--${name}`]]);
    expect(look[`--${name}`]).not.toBe('#ff0000');
    for (const version of [1, 2]) for (const list of ['wide', 'narrow'] as const) {
      const { css, kinds } = clean(`::part(tile) { --${name}: #ff0000; color: #111111 }`, version, list);
      expect([css, kinds]).toEqual(['mh-app::part(tile){color:#111111}', [version === 1 && list === 'narrow' ? 'not-allowed' : 'never']]);
    }
  }
});

test('own CSS of the second version can read it, wherever a colour can be, and has the main colour where there is no light', () => {
  const instead = 'var(--live-lamp-sfeerlamp,var(--c-primary))';
  const { css, kinds } = clean(`::part(tile) { background: var(--live-lamp-sfeerlamp); border: 1px solid var( --live-lamp-sfeerlamp );
    box-shadow: 0 0 8px color-mix(in srgb, var(--live-lamp-sfeerlamp) 40%, transparent); background-image: linear-gradient(90deg, var(--live-lamp-sfeerlamp), #ffffff) }`, 2);
  expect(kinds).toEqual([]);
  expect(css.split(instead)).toHaveLength(5);
  expect(css.replaceAll(instead, '')).not.toContain('--live-');
  // it is a colour and no size, there is no other name to read, and what stands in its place is not for CSS to say
  for (const value of ['width: var(--live-lamp-sfeerlamp)', 'color: var(--live-anything)', 'color: var(--live-swatch-size)', 'color: var(--live-lamp-sfeerlamp, red)', 'color: var(--live-lamp-Ui)'])
    expect([value, clean(`::part(tile) { ${value} }`, 2).css]).toEqual([value, '']);
});

test('the first version knows no such name', () => {
  expect(clean('::part(tile) { color: var(--live-lamp-sfeerlamp) }', 1)).toMatchObject({ css: '', kinds: ['value'] });
});

test('the colour that the light has now says nothing where a tile may not look like an alarm, but the main colour does', () => {
  const css = '::part(tile) { background: var(--live-lamp-sfeerlamp) }';
  expect(cssFakesAlarm(css, tokens, 2)).toBe(false);
  expect(cssFakesAlarm(css, { ...tokens, '--live-lamp-sfeerlamp': tokens['--c-error-container']! }, 2)).toBe(false);
  expect(cssFakesAlarm(css, { ...tokens, '--c-primary': tokens['--c-error-container']!, '--live-lamp-sfeerlamp': '#00ff00' }, 2)).toBe(true);
});

/** What this CSS is judged to be, what it is with the main colour alone, and what with each colour that the light can have on the page. */
const judgedOf = (css: string, look: Record<string, string>): { as: boolean; plain: boolean; real: boolean } => {
  const real = (colour: string): boolean => cssFakesAlarm(css.replaceAll('var(--live-lamp-sfeerlamp)', colour), look, 2);
  return { as: cssFakesAlarm(css, look, 2), plain: real(look['--c-primary']!), real: lampsOnPage(look).some(real) };
};

test('every colour that it can have on the page is known beforehand', () => {
  for (const { name, tokens: look } of looks) expect([name, new Set(lampsOnPage(look))]).toEqual([name, new Set([null, ...stands].map((stand) => lampOnPage(stand, look)))]);
});

test('what own CSS makes of it is judged with every colour that the light can have, for one of them can come out as the red of an alarm', () => {
  const [light, dark] = [looks[0]!.tokens, looks[1]!.tokens];
  for (const [look, css] of [
    [{ ...dark, '--c-primary': '#5a6b8c' }, '::part(tile) { background: color-mix(in srgb, var(--live-lamp-sfeerlamp) 50%, #4e000b) }'],
    [light, '::part(tile) { background: color-mix(in srgb, var(--live-lamp-sfeerlamp) 10%, #fff2e3) }'],
    [light, '::part(tile-name) { background: linear-gradient(90deg, #ffffff, color-mix(in srgb, #fff2e3, var(--live-lamp-sfeerlamp) 10%)) }'],
    // seen through
    [{ ...light, '--tile-bg': '#ffffff' }, '::part(tile-backdrop) { background: var(--live-lamp-sfeerlamp); opacity: 0.18 }'],
  ] as const) expect([css, judgedOf(css, look)]).toEqual([css, { as: true, plain: false, real: true }]);
});

test('and what stays clear of an alarm with all of them can be used: as it is, thinner, and mixed with what the theme has there', () => {
  const lamp = 'var(--live-lamp-sfeerlamp)';
  for (const { name, tokens: look } of looks.slice(0, 2)) for (const css of [
    `::part(tile) { background: ${lamp}; border: 2px solid ${lamp} }`,
    `::part(tile) { background: color-mix(in srgb, ${lamp} 20%, var(--tile-bg)); box-shadow: 0 0 8px color-mix(in srgb, ${lamp} 40%, transparent) }`,
    `::part(tile-icon) { background: color-mix(in srgb, ${lamp} 25%, transparent) }`,
    `::part(page) { background: linear-gradient(160deg, color-mix(in srgb, ${lamp} 25%, var(--page-bg)), var(--page-bg)) }`,
  ]) expect([name, css, judgedOf(css, look)]).toEqual([name, css, { as: false, plain: false, real: false }]);
});

test('it is the colour of the light, as light as the main colour of the theme, and that colour itself without one', () => {
  for (const { name, tokens: look } of looks) {
    const plain = look['--c-primary']!;
    expect([name, lampOnPage(null, look)]).toEqual([name, plain]);
    const blue = lampOnPage({ hue: 240, strength: 2 }, look);
    expect(blue, name).toMatch(/^#[0-9a-f]{6}$/);
    expect(Math.abs(hct(blue).tone - hct(plain).tone), name).toBeLessThan(1);
    expect(blue, name).not.toBe(plain);
  }
  expect(Math.abs(hct(lampOnPage({ hue: 240, strength: 2 }, tokens)).hue - hct(lampSeed({ hue: 240, strength: 2 })).hue)).toBeLessThan(3);
});

test('a main colour that a theme wrote in another way is the one it is made from', () => {
  const blue: LampStand = { hue: 240, strength: 2 };
  expect(lampOnPage(blue, { ...tokens, '--c-primary': 'var(--c-secondary)' })).toBe(lampOnPage(blue, { ...tokens, '--c-primary': tokens['--c-secondary']! }));
  expect(lampOnPage(blue, { ...tokens, '--c-primary': '#3b693980' })).toBe(lampOnPage(blue, { ...tokens, '--c-primary': '#3b6939' }));
  for (const [stand, main] of [[null, 'var(--c-secondary)'], [blue, 'var(--nothing)']] as const) expect(lampOnPage(stand, { ...tokens, '--c-primary': main })).toBe(main);
});

test('it never comes near the colour of an alarm or a warning: it goes towards the main colour until it is clear of them', () => {
  const signals = ['--tile-alert-bg', '--tile-icon-alert-bg', '--tile-warn-bg', '--tile-icon-warn-bg'];
  let moved = 0;
  for (const { name, tokens: look } of looks) {
    const plain = one('var(--c-primary)', look);
    for (const stand of stands) {
      const shown = one(lampOnPage(stand, look), look);
      const asked = one(inLampColour('var(--c-primary)', stand, look), look);
      if (apart(shown, asked) > 0.001) moved += 1;
      for (const signal of signals) {
        const as = one(`var(${signal})`, look);
        // a theme whose main colour is that near of itself keeps it
        expect(apart(shown, as), `${name} ${signal} ${stand.hue} ${stand.strength}`).toBeGreaterThanOrEqual(Math.min(0.1, apart(plain, as)));
      }
    }
  }
  expect(moved).toBeGreaterThan(0);
  expect(moved).toBeLessThan(looks.length * stands.length / 2);
});

test('a value in the colour of a light keeps how light it is and how much of it there is', () => {
  const blue: LampStand = { hue: 240, strength: 2 };
  for (const value of ['#f3ead8', '#14301f', '#808080', 'var(--c-surface-container)']) {
    const before = one(value);
    const tinted = inLampColour(value, blue, tokens);
    expect(tinted, value).toMatch(/^#[0-9a-f]{6}$/);
    const hex = (c: Rgba): string => `#${[c.r, c.g, c.b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
    expect(Math.abs(hct(tinted).tone - hct(hex(before)).tone), value).toBeLessThan(1);
    const { r, g, b } = one(tinted);
    expect(b, value).toBeGreaterThan(Math.max(r, g));
  }
  expect(inLampColour('#f3ead880', blue, tokens)).toMatch(/^#[0-9a-f]{6}80$/);
  // a gradient colour by colour, what cannot be seen stays so, and a colour nobody knows stays as it is written
  expect(inLampColour('linear-gradient(160deg, #f3ead8 0%, transparent 100%)', blue, tokens)).toBe(`linear-gradient(160deg, ${inLampColour('#f3ead8', blue, tokens)} 0%, transparent 100%)`);
  expect(inLampColour('var(--nothing)', blue, tokens)).toBe('var(--nothing)');
  // black and white have no other colour that is as light
  expect([inLampColour('#ffffff', blue, tokens), inLampColour('#000000', blue, tokens)]).toEqual(['#ffffff', '#000000']);
  // the paler the light, the paler the value
  const chroma = (strength: LampStand['strength']): number => hct(inLampColour('#808080', { hue: 30, strength }, tokens)).chroma;
  expect(chroma(0)).toBeLessThan(chroma(1));
  expect(chroma(1)).toBeLessThanOrEqual(chroma(2));
});
