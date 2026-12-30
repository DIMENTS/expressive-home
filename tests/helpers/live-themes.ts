import { LIVE_MOMENTS, type LiveTheme, type LiveValue } from '../../src/theme/live-file';

/** A base colour that follows the sky, and one that follows a lamp. */
export const BY_SKY: LiveValue = { source: 'sky', colours: { night: '#2b4c8c', morning: '#e08a4f' } };
export const BY_LAMP: LiveValue = { source: 'lamp', colours: {}, slot: 'lamp' };

/** The ground of the page that follows the sky as well. */
export const PAGE_BY_SKY: LiveTheme = { seed: BY_SKY, both: { 'page-bg': { source: 'sky', colours: { day: '#9fcbee' } } } };

const COLOUR = 'color-mix(in srgb, var(--c-on-secondary-container) 45%, var(--c-on-secondary-container))';
const NAMES = [
  'page-bg', 'page-fg', 'tile-bg', 'tile-fg', 'section-bg', 'section-fg', 'chip-bg', 'chip-fg', 'sheet-bg', 'sheet-fg', 'dialog-bg', 'field-bg',
  'field-fg', 'flow-bg', 'flow-fg', 'rest-bg', 'rest-fg', 'chart-line', 'chart-area', 'note-bg', 'note-fg', 'switch-on-bg', 'choice-bg', 'choice-fg',
];

/** A theme in which as much follows something as may: some fifteen of these are all that a house may keep. */
export const EVERYTHING_LIVE: LiveTheme = {
  both: Object.fromEntries(NAMES.map((name) => [name, { source: 'weather', colours: Object.fromEntries(LIVE_MOMENTS.weather.map((moment) => [moment, COLOUR])) }])),
};
