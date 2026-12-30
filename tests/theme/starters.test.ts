import { expect, test } from 'vitest';
import { joinThemes, splitThemes } from '../../src/theme/full-themes';
import { dangerStandsOut, legibility, warnStandsOut } from '../../src/theme/legible';
import { liveStep, mixGround, seedBetween, type LiveStep } from '../../src/theme/live';
import { withThemeLive } from '../../src/theme/live-doc';
import { readLive } from '../../src/theme/live-file';
import { BUILT_IN } from '../../src/theme/look';
import { skyTurn, type SkyMoment, type SkyStand } from '../../src/theme/sky';
import { SKY_THEME } from '../../src/theme/starters';
import { computeLook, styleOf } from '../../src/theme/styles';
import { minimumApp, parseThemeFile } from '../../src/theme/theme-file';
import type { Mode } from '../../src/theme/types';
import { checkColour } from '../../src/theme/values/kinds';
import { olderTheme } from '../helpers/older-theme';

const { file, live } = SKY_THEME;
const MOMENTS: readonly SkyMoment[] = ['night', 'morning', 'day', 'evening'];
const whole = (moment: SkyMoment): SkyStand => ({ from: moment, to: moment, share: 0 });
const settings = (mode: Mode) => ({ seed: file.seed!, mode, density: 'comfortable' as const });
const style = styleOf(file);

/** The look of a moment, or of a step between two. */
function step(mode: Mode, stand: SkyStand): LiveStep | null {
  const seed = seedBetween(live.seed!, stand);
  const page = live[mode]!['page-bg']!.colours;
  const bare = computeLook(style, settings(mode), false, { seed });
  return liveStep({ style, settings: settings(mode), dark: false, live: { seed, values: { 'page-bg': mixGround(page[stand.from]!, page[stand.to]!, stand.share, bare) } } });
}

test('it is a plain theme that keeps its own colour, and nothing falls away of it when it is read', () => {
  expect(file).toMatchObject({ format: 2, id: 't-luchtstarter0001', base: 'rustig', seed: '#5aa9e6', userSeed: false, knobs: {}, maker: '' });
  expect(parseThemeFile(JSON.parse(JSON.stringify(file)))).toEqual({ ok: true, file, dropped: [] });
  const { shadows, full } = splitThemes([file]);
  expect(joinThemes(shadows, JSON.parse(JSON.stringify(full)))).toEqual([file]);
});

test('a page of an older version shows its fixed colours and gives it back as it was', () => {
  expect(olderTheme(file)).toEqual(file);
  expect(minimumApp(file)).toBe('1.2.0');
  expect(file.values).toEqual({
    light: { 'page-bg': 'color-mix(in srgb, #9fcbee 45%, var(--c-surface-container))' }, dark: { 'page-bg': 'color-mix(in srgb, #0b1d45 60%, var(--c-surface-container))' },
  });
  // one colour, not a gradient, which a theme file cannot say
  for (const layer of ['light', 'dark'] as const) expect(checkColour(file.values![layer]!['page-bg']!)).toBe(file.values![layer]!['page-bg']);
});

test('the base colour and the ground of the page follow the sky, and nothing else does', () => {
  expect(readLive(JSON.parse(JSON.stringify(live)))).toEqual(live);
  expect(withThemeLive(undefined, file.id, live)).toEqual({ themes: { [file.id]: live } });
  // in light and in dark, where its fixed colours are: a fixed one there goes before what is followed in both
  expect(Object.keys(live).sort()).toEqual(['dark', 'light', 'seed']);
  expect(live.dark).toEqual(live.light);
  expect([live.seed!.source, Object.keys(live.seed!.colours)]).toEqual(['sky', ['night', 'morning', 'evening']]);
  expect(Object.keys(live.light!)).toEqual(['page-bg']);
  expect(live.light!['page-bg']!.source).toBe('sky');
  expect(Object.keys(live.light!['page-bg']!.colours)).toEqual(MOMENTS);
  for (const colour of Object.values(live.light!['page-bg']!.colours)) expect(colour).toMatch(/^linear-gradient\(180deg, #[0-9a-f]{6} 0%, var\(--c-surface-container\) 100%\)$/);
});

test('it can be read as it is and at every step of the day, in light and in dark, and a plain tile never looks like an alarm', () => {
  for (const mode of ['light', 'dark'] as const) {
    const fixed = computeLook(style, settings(mode), false);
    const looks = [fixed, ...[...MOMENTS.map(whole), ...(['day', 'night'] as const).flatMap((to) => skyTurn({ at: 0, to }).map(({ stand }) => stand))].map((stand) => {
      const shown = step(mode, stand);
      expect([mode, stand, shown === null]).toEqual([mode, stand, false]);
      return shown!.tokens;
    })];
    for (const tokens of looks) {
      expect(legibility(tokens).filter(({ ok }) => !ok)).toEqual([]);
      for (const tile of ['--tile-bg', '--tile-on-bg']) expect(dangerStandsOut({ ...tokens, '--tile-bg': tokens[tile]! })).toBe(true);
      expect(warnStandsOut(tokens)).toBe(true);
    }
  }
});

test('each moment shows its colours whole where it belongs, by night in dark and otherwise in light; in the morning only the grounds keep clear of the red of an alarm', () => {
  for (const [mode, moment] of [['dark', 'night'], ['light', 'day'], ['light', 'evening']] as const) expect([moment, step(mode, whole(moment))!.pulled]).toEqual([moment, 0]);
  const { seed, live: shown, tokens } = step('light', whole('morning'))!;
  expect([seed, shown.values!['page-bg']]).toEqual(['#e08a4f', 'linear-gradient(180deg, #f2b79a 0%, var(--c-surface-container) 100%)']);
  expect(tokens['--c-primary']).toBe(computeLook(style, settings('light'), false, { seed: '#e08a4f' })['--c-primary']);
});

test('a tile that is on does not look like one that asks for attention, whatever the moment', () => {
  for (const [mode, moment] of [['light', 'morning'], ['light', 'day'], ['light', 'evening'], ['dark', 'night']] as const) {
    const { tokens } = step(mode, whole(moment))!;
    expect([moment, warnStandsOut({ ...tokens, '--tile-bg': tokens['--tile-on-bg']! })]).toEqual([moment, true]);
  }
});

test('it is never one of the styles that are built in', () => {
  expect(BUILT_IN.some(({ id }) => id === file.id)).toBe(false);
});
