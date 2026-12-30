import { describe, expect, test } from 'vitest';
import { eachMix, mixed, nearest, ofTokens } from '../../src/old-browser/mixes';

const TOKENS: Record<string, string> = { '--c-primary': '#3b6939', '--c-surface': '#f7fbf1', '--shade': 'var(--c-primary)', '--state-hover': '8%', '--round': 'var(--round)' };
const lookup = (name: string): string => TOKENS[name] ?? '';

describe('a mix of colours that are known', () => {
  // what Chromium works out for the same
  test.each([
    ['color-mix(in srgb, #3b6939 24%, transparent)', 'rgba(59, 105, 57, 0.24)'],
    ['color-mix(in srgb, var(--shade) var(--state-hover), var(--c-surface))', 'rgba(232, 239, 226, 1)'],
    ['color-mix(in srgb, #ff0000, #0000ff)', 'rgba(128, 0, 128, 1)'],
    ['color-mix(in srgb, #ff0000, #0000ff 25%)', 'rgba(191, 0, 64, 1)'],
    ['color-mix(in srgb, #ff0000 20%, #0000ff 20%)', 'rgba(128, 0, 128, 0.4)'],
    ['color-mix(in srgb, color-mix(in srgb, #ff0000 50%, #0000ff) 50%, transparent)', 'rgba(128, 0, 128, 0.5)'],
    ['color-mix(in srgb, var(--gone, #000) 50%, #fff)', 'rgba(128, 128, 128, 1)'],
  ])('%s', (mix, colour) => expect(mixed(mix, lookup)).toBe(colour));

  test.each(['color-mix(in srgb, currentColor 8%, transparent)', 'color-mix(in srgb, var(--gone) 8%, transparent)', 'color-mix(in srgb, var(--round) 8%, transparent)', 'color-mix(in oklch, #fff, #000)'])('%s is not known here', (mix) => expect(mixed(mix, lookup)).toBeNull());
});

test.each([
  ['color-mix(in srgb, currentColor 72%, transparent)', 'currentColor'],
  ['color-mix(in srgb, currentColor 8%, transparent)', 'rgba(128, 128, 128, 0.08)'],
  ['color-mix(in srgb, currentColor var(--state-hover), transparent)', 'rgba(128, 128, 128, var(--state-hover))'],
  ['color-mix(in srgb, currentColor var(--state-hover), var(--_control, transparent))', 'var(--_control, transparent)'],
  ['color-mix(in srgb, var(--_bg) 60%, var(--c-surface))', 'var(--_bg)'],
  ['color-mix(in srgb, transparent, var(--_bg) 20%)', 'rgba(128, 128, 128, 0.2)'],
])('without its colours %s is %s', (mix, near) => expect(nearest(mix)).toBe(near));

test('a text can have more of them, and one that never closes is left alone', () => {
  expect(eachMix('0 0 1px color-mix(in srgb, a, b), color-mix(in srgb, var(--x), c) 2px', () => 'X')).toBe('0 0 1px X, X 2px');
  expect(eachMix('color-mix(in srgb, a', () => 'X')).toBe('color-mix(in srgb, a');
});

test('only a mix of tokens alone can be worked out for a whole theme', () => {
  expect(ofTokens('color-mix(in srgb, var(--c-primary) 8%, transparent)')).toBe(true);
  expect(ofTokens('color-mix(in srgb, currentColor 8%, var(--c-surface))')).toBe(false);
  expect(ofTokens('color-mix(in srgb, var(--_bg) 8%, transparent)')).toBe(false);
});
