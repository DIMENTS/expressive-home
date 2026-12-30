import { expect, test } from 'vitest';
import { BUILT_IN } from '../../src/theme/look';
import { betterText, coloursOf, dangerStandsOut, legibility } from '../../src/theme/legible';
import { computeLook, styleOf } from '../../src/theme/styles';

const settings = { seed: '#3b6939', mode: 'light' as const, density: 'comfortable' as const };

test('a colour with see-through in it is read, and lies over what is beneath', () => {
  expect(coloursOf('#ff000080', {})).toEqual([{ r: 1, g: 0, b: 0, a: 128 / 255 }]);
  const tokens = { ...computeLook(styleOf(BUILT_IN[0]!), settings, false), '--tile-bg': '#00000000', '--tile-fg': '#ffffff' };
  // a clear tile shows the section beneath, which is light: white text on it is unreadable
  expect(legibility(tokens).find((result) => result.id === 'tile')!.ok).toBe(false);
});

test('danger stands out from a plain tile in every built-in style, and not when a theme makes them alike', () => {
  for (const file of BUILT_IN) {
    for (const mode of ['light', 'dark'] as const) expect([file.id, mode, dangerStandsOut(computeLook(styleOf(file), { ...settings, mode }, false))]).toEqual([file.id, mode, true]);
  }
  const tokens = computeLook(styleOf(BUILT_IN[0]!), settings, false);
  expect(dangerStandsOut({ ...tokens, '--tile-bg': tokens['--c-error-container']! })).toBe(false);
});

test('danger stands out on a floor plan as well: no theme makes the floor, a room, the plate of a name, a value or an area that is on look like the label of an alarm', () => {
  const tokens = computeLook(styleOf(BUILT_IN[0]!), settings, false);
  const alarm = tokens['--c-error-container']!;
  for (const name of ['--plan-floor', '--plan-room', '--plan-plate', '--plan-pill-bg', '--plan-area-on']) {
    expect([name, dangerStandsOut({ ...tokens, [name]: alarm }), dangerStandsOut({ ...tokens, [name]: '#204060' })]).toEqual([name, false, true]);
  }
  // seen through, on what it lies on
  const white = { ...tokens, '--plan-floor': '#ffffff', '--plan-room': '#ffffff' };
  expect(dangerStandsOut(white)).toBe(true);
  for (const name of ['--plan-room', '--plan-plate', '--plan-pill-bg', '--plan-area-on']) expect([name, dangerStandsOut({ ...white, [name]: '#f0423233' })]).toEqual([name, false]);
  // an area takes the colour of what is open
  expect(['#ffa0aa', '#a0ffaa'].map((open) => dangerStandsOut({ ...tokens, '--plan-open': open }))).toEqual([false, true]);
  // on the page as well, in a section without a frame
  expect(dangerStandsOut({ ...tokens, '--page-bg': '#ffffff', '--plan-floor': '#f0423233' })).toBe(false);
  // a theme that says nothing of a floor plan is judged by its tiles, as it always was
  const before = { ...tokens, '--c-surface-container-highest': alarm, '--c-surface-container-low': alarm, '--c-primary': alarm };
  expect(dangerStandsOut(before)).toBe(true);
  expect(dangerStandsOut(Object.fromEntries(Object.entries(tokens).filter(([name]) => !name.startsWith('--plan-'))))).toBe(true);
});

test('a better text colour is black or white, whichever reads best on that place', () => {
  const tokens = computeLook(styleOf(BUILT_IN[0]!), settings, false);
  expect(betterText({ ...tokens, '--tile-on-bg': '#7d4cff' }, 'tile-on')).toBe('#ffffff');
  expect(betterText({ ...tokens, '--tile-on-bg': '#ffeb3b' }, 'tile-on')).toBe('#111111');
  expect(betterText(tokens, 'no-such-place')).toBeNull();
});
