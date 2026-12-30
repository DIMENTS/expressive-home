import type { LiveTheme, LiveValue } from './live-file';
import type { ThemeFile } from './look';

// Themes that are there to be chosen in one tap, each with what follows something in it. Choosing one keeps it as a theme
// of the house, under an id that is always the same: two devices that choose it at once get one theme between them.

const SURFACE = 'var(--c-surface-container)';
/** A sky: its colour at the top of the page, and the plain ground at the bottom. */
const sky = (colour: string): string => `linear-gradient(180deg, ${colour} 0%, ${SURFACE} 100%)`;
/** The same as one colour, for a theme cannot say a gradient by itself. */
const plain = (colour: string, share: number): string => `color-mix(in srgb, ${colour} ${share}%, ${SURFACE})`;

const NIGHT = '#0b1d45';
const MORNING = '#f2b79a';
const DAY = '#9fcbee';
const EVENING = '#e9a792';
const PAGE: LiveValue = { source: 'sky', colours: { night: sky(NIGHT), morning: sky(MORNING), day: sky(DAY), evening: sky(EVENING) } };

/**
 * A sky-blue theme whose base colour and page follow the sky. Without a sky it shows its fixed colours: day in light, night
 * in dark. It has no name yet: that is given when it is chosen, in the language of that moment. The warm colours are as
 * near to the red of an alarm and the amber of attention as they can be and still be shown whole.
 */
export const SKY_THEME: Readonly<{ file: ThemeFile; live: LiveTheme }> = {
  file: {
    format: 2, id: 't-luchtstarter0001', name: '', maker: '', base: 'rustig', seed: '#5aa9e6', userSeed: false, knobs: {}, app: '',
    values: { light: { 'page-bg': plain(DAY, 45) }, dark: { 'page-bg': plain(NIGHT, 60) } },
  },
  live: {
    // by day the base colour itself
    seed: { source: 'sky', colours: { night: '#2b4c8c', morning: '#e08a4f', evening: '#cc66a6' } },
    // in each of light and dark, for a fixed value there goes before what follows something in both
    light: { 'page-bg': PAGE }, dark: { 'page-bg': PAGE },
  },
};
