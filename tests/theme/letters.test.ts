import { afterEach, describe, expect, test, vi } from 'vitest';
import { LETTER_STACKS, lettersOf, ownFamily } from '../../src/theme/letters';
import { BUILT_IN, KNOB_VALUES, type ThemeFile, type ThemeValues } from '../../src/theme/look';
import { BUNDLED_LETTERS, NEW_LETTERS, NO_PICKS, withPicks, type PickChange } from '../../src/theme/picks';
import { rustigExpressive } from '../../src/theme/rustig-expressive';
import { SHAPE_NAMES, shapeText } from '../../src/theme/shapes';
import { springCurve } from '../../src/theme/spring';
import { computeLook, sectionLook, styleOf } from '../../src/theme/styles';
import type { Mode } from '../../src/theme/types';
import plainLooks from './fixtures/plain-looks.json' with { type: 'json' };

afterEach(() => { vi.unstubAllGlobals(); });

const rustig: ThemeFile = { ...BUILT_IN[0]!, id: 't-0000000000000001' };
const leeg: ThemeFile = { ...rustig, format: 2, base: 'leeg' };
const withValues = (values: ThemeValues, base: ThemeFile = rustig): ThemeFile => ({ ...base, format: 2, values });
const withCss = (text: string, version = 2, base: ThemeFile = rustig): ThemeFile => ({ ...base, format: 2, css: { version, text } });
const lookOf = (file: ThemeFile, mode: Mode = 'light'): Record<string, string> => computeLook(styleOf(file), { seed: '#3b6939', mode, density: 'comfortable' }, false);
/** What a theme has otherwise than another one. */
const changed = (file: ThemeFile, from: ThemeFile = rustig, mode: Mode = 'light'): Record<string, string | undefined> => {
  const [now, before] = [lookOf(file, mode), lookOf(from, mode)];
  return Object.fromEntries([...new Set([...Object.keys(now), ...Object.keys(before)])].filter((name) => now[name] !== before[name]).map((name) => [name, now[name]]));
};

const GOOGLE = rustigExpressive.system['font-family']!;
const SYSTEM = LETTER_STACKS.system;
/** What is said of the letters where one of the house is used. */
const guarded = (letter: string): Record<string, string> => ({ '--font-family-safe': letter, '--font-family-control': letter });

test('a theme that chose nothing looks to the letter as it did, in every style and in the empty base, light and dark', () => {
  const looks = plainLooks as Record<string, Record<string, string>>;
  for (const file of [...BUILT_IN, leeg]) {
    for (const mode of ['light', 'dark'] as const) {
      const look = lookOf(file, mode);
      for (const [name, value] of Object.entries({ ...looks['every'], ...looks[`${file.base} ${mode}`] })) expect([file.base, mode, name, look[name]]).toEqual([file.base, mode, name, value]);
    }
    expect(styleOf(file).picks).toEqual(NO_PICKS);
  }
});

test('the letters that come with the app: each its own, with the letter of the dashboard behind it for the signs it lacks', () => {
  expect(Object.keys(LETTER_STACKS)).toEqual([...BUNDLED_LETTERS]);
  expect(LETTER_STACKS.sans).toBe(GOOGLE);
  for (const letter of NEW_LETTERS) expect(LETTER_STACKS[letter]).toMatch(/^"[A-Z][A-Za-z ]+ Variable", "Google Sans Flex Variable", /);
  expect(new Set(Object.values(LETTER_STACKS)).size).toBe(BUNDLED_LETTERS.length);
  for (const letter of KNOB_VALUES.letter) expect(lookOf({ ...rustig, knobs: { letter } })['--font-family']).toBe(LETTER_STACKS[letter]);
});

test('every choice changes the names that are its own, and no other', () => {
  for (const letter of NEW_LETTERS) expect(changed(withPicks(rustig, { letter }))).toEqual({ '--font-family': LETTER_STACKS[letter] });
  for (const display of BUNDLED_LETTERS) expect(changed(withPicks(rustig, { display }))).toEqual({ '--font-display': LETTER_STACKS[display] });
  for (const shape of SHAPE_NAMES) {
    expect([shape, changed(withPicks(rustig, { iconOff: { shape } }))]).toEqual([shape, { '--shape-icon-off': shapeText(shape) }]);
    expect([shape, changed(withPicks(rustig, { iconOn: { shape } }))]).toEqual([shape, { '--shape-icon-on': shapeText(shape), '--shape-icon-still': shapeText(shape) }]);
  }
  const drawnElsewhere: PickChange[] = [
    { icons: 'lucide' }, { tileShape: { shape: 'heart' } }, { tileShape: { file: 'asset:wolk', room: [1, 2, 3, 4] } }, { iconOff: { file: 'asset:ster' }, iconOn: { file: 'asset:ster' } },
    { iconFile: { icon: 'lock', ref: { file: 'asset:slotje', colours: true } } },
  ];
  for (const change of drawnElsewhere) expect([change, changed(withPicks(rustig, change))]).toEqual([change, {}]);
});

describe('movement', () => {
  const CALM = 'cubic-bezier(.34,.8,.34,1)';

  test('calm goes to its end and not past it', () => {
    expect(changed(withPicks(rustig, { motion: 'calm' }))).toEqual({ '--motion-spatial': `350ms ${CALM}`, '--easing-spatial': CALM, '--duration-spatial': '350ms' });
  });

  test('none stands still, but for what goes on and on', () => {
    expect(changed(withPicks(rustig, { motion: 'none' }))).toEqual({ '--motion-spatial': '0ms', '--motion-effects': '0ms', '--duration-spatial': '0ms' });
    for (const name of ['motion-wave', 'motion-loader', 'motion-drift', 'motion-spin']) expect(lookOf(withPicks(rustig, { motion: 'none' }))[`--${name}`]).toBe(rustigExpressive.system[name]);
  });

  test('a spring of one’s own is a curve of points where the browser knows those, and a plain one elsewhere', () => {
    const file = withPicks(rustig, { motion: { bounce: 80, damping: 20 } });
    const { ms, curve, plain } = springCurve(80, 20);
    expect(curve).not.toBe(plain);
    vi.stubGlobal('CSS', { supports: () => true });
    expect(changed(file)).toEqual({ '--motion-spatial': `${ms}ms ${curve}`, '--easing-spatial': curve, '--duration-spatial': `${ms}ms` });
    vi.stubGlobal('CSS', { supports: () => false });
    const { '--easing-spatial': easing = lookOf(rustig)['--easing-spatial'], ...rest } = changed(file);
    expect([rest, easing]).toEqual([{ '--motion-spatial': `${ms}ms ${plain}`, '--duration-spatial': `${ms}ms` }, plain]);
  });

  test('the empty base stands still until somebody chooses, and then moves as every theme does', () => {
    expect(changed(withPicks(leeg, { motion: 'none' }), leeg)).toEqual({});
    expect(changed(withPicks(leeg, { motion: 'calm' }), leeg)).toEqual({
      '--motion-spatial': `350ms ${CALM}`, '--easing-spatial': CALM, '--duration-spatial': '350ms', '--motion-effects': rustigExpressive.system['motion-effects'],
    });
  });
});

test('the letter that is chosen goes before the knob, and a value of its own before both', () => {
  const knob: ThemeFile = { ...rustig, knobs: { letter: 'serif' } };
  const chosen = withPicks(knob, { letter: 'mono', display: 'classic', motion: 'calm' });
  expect(lookOf(chosen)['--font-family']).toBe(LETTER_STACKS.mono);
  const own = { 'font-family': SYSTEM, 'font-display': LETTER_STACKS.serif, 'motion-spatial': '100ms ease' };
  const look = lookOf({ ...chosen, values: { both: { ...chosen.values!.both, ...own } } });
  for (const [name, value] of Object.entries(own)) expect(look[`--${name}`]).toBe(value);
  expect(look['--duration-spatial']).toBe('350ms');
});

test('on the empty base the choices work, and the knobs still do not', () => {
  const chosen = withPicks({ ...leeg, knobs: { letter: 'serif', roundness: 'very-round' } }, { letter: 'mono', iconOn: { shape: 'circle' } });
  expect(changed(chosen, leeg)).toEqual({ '--font-family': LETTER_STACKS.mono, '--shape-icon-on': shapeText('circle'), '--shape-icon-still': shapeText('circle') });
  const plain = lookOf(leeg);
  expect(['circle', 'cookie', 'clover', 'flower'].map((shape) => plain[`--shape-${shape}`])).toEqual(Array(4).fill('inset(0)'));
  expect([plain['--shape-icon-off'], plain['--shape-icon-on']]).toEqual(['var(--shape-circle)', 'var(--shape-cookie)']);
});

describe('a letter of the house', () => {
  const own = (name: string, behind: string): string => `"${ownFamily(name)}", ${behind}`;

  test('it stands under a name of its own, before the letter that the theme has without it; what is touched and what has to be read keeps that one', () => {
    expect(ownFamily('retro-letter')).toBe('own-retro-letter');
    const file = withValues({ both: { 'font-family': 'asset:retro-letter' } });
    expect(changed(file)).toEqual({ '--font-family': `"own-retro-letter", ${GOOGLE}`, ...guarded(GOOGLE) });
    expect(changed({ ...file, knobs: { letter: 'serif' } })).toEqual({ '--font-family': own('retro-letter', LETTER_STACKS.serif), ...guarded(LETTER_STACKS.serif) });
    expect(changed(withPicks({ ...file, knobs: { letter: 'serif' } }, { letter: 'mono' }))).toEqual({ '--font-family': own('retro-letter', LETTER_STACKS.mono), ...guarded(LETTER_STACKS.mono) });
    expect(changed(withValues(file.values!, leeg), leeg)).toEqual({ '--font-family': own('retro-letter', lookOf(leeg)['--font-family']!), ...guarded(lookOf(leeg)['--font-family']!) });
  });

  test('for headings alone too: the letter behind it is that of the headings, or else that of the text', () => {
    const file = withValues({ both: { 'font-display': 'asset:krul' } });
    expect(changed(file)).toEqual({ '--font-display': own('krul', GOOGLE), ...guarded(GOOGLE) });
    expect(changed(withPicks(file, { display: 'classic', letter: 'mono' }))).toEqual({ '--font-family': LETTER_STACKS.mono, '--font-display': own('krul', LETTER_STACKS.classic), ...guarded(LETTER_STACKS.mono) });
    expect(changed(withValues({ both: { 'font-display': 'asset:krul', 'font-family': SYSTEM } }))).toEqual({ '--font-family': SYSTEM, '--font-display': own('krul', SYSTEM), ...guarded(SYSTEM) });
    expect(changed(withValues({ both: { 'font-display': 'asset:krul', 'font-family': 'asset:retro-letter' } }))).toEqual({ '--font-family': own('retro-letter', GOOGLE), '--font-display': own('krul', GOOGLE), ...guarded(GOOGLE) });
  });

  test('light and dark can each have another one', () => {
    const file = withValues({ both: { 'font-family': 'asset:dag' }, dark: { 'font-family': 'asset:nacht' } });
    expect(lookOf(file)['--font-family']).toBe(own('dag', GOOGLE));
    expect(lookOf(file, 'dark')['--font-family']).toBe(own('nacht', GOOGLE));
    const night = withValues({ dark: { 'font-family': 'asset:nacht' } });
    expect(changed(night)).toEqual({});
    expect(changed(night, rustig, 'dark')).toEqual({ '--font-family': own('nacht', GOOGLE), ...guarded(GOOGLE) });
  });

  test('one that only CSS uses keeps the rest in the letter of the theme too', () => {
    const file = withCss('::part(hero-title) { font-family: "asset:retro-letter", serif }');
    expect(changed(file)).toEqual(guarded(GOOGLE));
    expect(changed({ ...file, knobs: { letter: 'serif' } }, { ...rustig, knobs: { letter: 'serif' } })).toEqual(guarded(LETTER_STACKS.serif));
    expect(changed(withCss('::part(hero-title) { font-family: "asset:retro-letter", serif }', 1))).toEqual({});
    expect(changed(withCss('::part(hero-title) { font-family: serif; background: url("asset:zon") }'))).toEqual({});
  });

  test('without one everything that is said of letters stays as it is', () => {
    for (const file of [rustig, leeg, withPicks(rustig, { letter: 'mono', display: 'classic' }), withValues({ both: { 'font-family': 'asset:No' } }), withValues({ both: { 'font-family': SYSTEM } })]) {
      const look = lookOf(file);
      expect([look['--font-family-safe'], look['--font-family-control']]).toEqual(['var(--font-family)', 'initial']);
    }
  });

  test('no look ever holds the name of a file, nor a letter of the house under any other name', () => {
    const file = withPicks(withValues({ both: { 'font-family': 'asset:dag', 'font-display': 'asset:krul' }, dark: { 'font-family': 'asset:nacht' } }), { tileShape: { file: 'asset:wolk' }, iconOff: { file: 'asset:ster' }, iconOn: { shape: 'heart' } });
    for (const mode of ['light', 'dark'] as const) {
      for (const look of [lookOf(file, mode), sectionLook(styleOf(file), '#a6422a', mode)]) expect(Object.entries(look).filter(([, value]) => value.includes('asset:'))).toEqual([]);
    }
  });
});

describe('which letters of the house a theme uses', () => {
  test('those of the text first, then of headings, then of its CSS, each once', () => {
    const css = '::part(hero-title) { font-family: "asset:kop", "asset:dag" } ::part(tile-name) { color: red; FONT-FAMILY : Georgia, \'asset:naam\', serif } /* font-family: "asset:oud" */';
    const file: ThemeFile = { ...withValues({ both: { 'font-family': 'asset:dag', 'font-display': 'asset:krul', 'page-photo': 'asset:meer' }, dark: { 'font-family': 'asset:nacht' } }), css: { version: 2, text: css } };
    expect(lettersOf(file)).toEqual(['dag', 'nacht', 'krul', 'kop', 'naam']);
  });

  test('only what is shown counts: not the one that light and dark both replace, nor what is no letter', () => {
    expect(lettersOf(withValues({ both: { 'font-family': 'asset:nooit' }, light: { 'font-family': 'asset:dag' }, dark: { 'font-family': SYSTEM } }))).toEqual(['dag']);
    expect(lettersOf(withValues({ both: { 'font-family': 'asset:a/b', 'font-display': '"asset:krul"', 'font-family-safe': 'asset:x', 'pick-tile-shape': 'asset:wolk' } }))).toEqual([]);
    for (const text of ['::part(page) { background: url("asset:zon") }', '::part(page) { --font-family: "asset:zon" }', '::part(tile) { content: "font-family: asset:zon" }', '::part(tile) { font-family: "asset:../x", asset:zon, "own-zon" }', '']) {
      expect([text, lettersOf(withCss(text))]).toEqual([text, []]);
    }
    expect(lettersOf(withCss('::part(tile) { font-family: "asset:zon" }', 1))).toEqual([]);
    expect(lettersOf(rustig)).toEqual([]);
    expect(lettersOf(withPicks(rustig, { letter: 'mono' }))).toEqual([]);
  });
});
