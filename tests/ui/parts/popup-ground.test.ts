// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import { inPopup, poorHeads, poorRest, poorUnreachable } from '../../helpers/popup-ground';

/** Light letters on a dark page and dark sections, in light mode too. */
const DARK_PAGE: ThemeFile = {
  format: 2, id: 't-darkpage', name: 'Dark page', maker: '', base: 'rustig', seed: '#2f9e57', userSeed: false, knobs: {}, app: '',
  values: { both: {
    'page-bg': '#04110a', 'page-fg': '#9ff5bd', 'section-bg': '#04110a', 'section-fg': '#9ff5bd', 'section-count-fg': '#8fcf9f',
    'tile-bg': '#04110a', 'tile-fg': '#e2fbe9', 'tile-state-fg': '#8fcf9f', 'tile-on-bg': '#0b2a17', 'tile-on-fg': '#5ff28c', 'tile-on-slider-fill': '#5ff28c', 'tile-on-slider-track': '#1b4a2b',
    'section-hero-bg': '#04110a', 'section-hero-fg': '#5ff28c', 'hero-wave-fg': '#5ff28c', 'hero-chart-line': '#5ff28c',
  } },
};
const THEMES = [...BUILT_IN, DARK_PAGE];

test('what a section without a frame puts straight on the window can be read there', () => {
  expect(poorHeads(THEMES)).toEqual([]);
});

test('a tile that cannot be reached, through which its ground is seen, can be read in such a section too', () => {
  expect(poorUnreachable(THEMES)).toEqual([]);
});

test('sections with a frame, tiles and the hero read in a pop-up as well as on the page', () => {
  expect(inPopup.map((pair) => pair.id)).toEqual(expect.arrayContaining(['section', 'hero', 'tile', 'tile-on', 'tile-alert', 'flow']));
  expect(poorRest(THEMES)).toEqual([]);
});
