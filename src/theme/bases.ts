import { WARN_ROLES } from './engine';
import type { Knobs, ThemeBase } from './look';
import { rustigExpressive } from './rustig-expressive';

/** The knobs a built-in style starts with. */
export const BASE_KNOBS: Record<ThemeBase, Partial<Knobs>> = {
  rustig: {},
  leeg: {},
  uitbundig: { strength: 'vivid', roundness: 'very-round' },
  glas: { surfaces: 'see-through', background: 'gradient', strength: 'vivid' },
  helder: { contrast: 'highest', surfaces: 'outlined', weight: 800, roundness: 'slight' },
};

/** A tile that is on in the strong colour of the theme, with a light slider on it. */
const STRONG_TILES = {
  'tile-on-bg': 'var(--c-primary)', 'tile-on-fg': 'var(--c-on-primary)',
  'tile-icon-on-bg': 'var(--c-on-primary)', 'tile-icon-on-fg': 'var(--c-primary)',
  'tile-on-slider-fill': 'var(--c-on-primary)', 'tile-on-slider-track': 'color-mix(in srgb, var(--c-on-primary) 30%, transparent)',
};

/** What a built-in style sets of its own in layer 3, apart from its knobs. Only names that follow colour roles. */
export const BASE_COMPONENTS: Record<ThemeBase, Record<string, string>> = {
  rustig: {},
  leeg: {},
  uitbundig: {
    ...STRONG_TILES,
    'page-bg': 'color-mix(in srgb, var(--c-primary-container) 42%, var(--c-surface-container))',
    'section-hero-bg': 'var(--c-tertiary-container)', 'section-hero-fg': 'var(--c-on-tertiary-container)',
  },
  glas: {
    'tile-on-bg': 'color-mix(in srgb, var(--c-surface-bright) 92%, transparent)', 'tile-on-fg': 'var(--c-on-surface)',
    'tile-icon-on-bg': 'var(--c-primary)', 'tile-icon-on-fg': 'var(--c-on-primary)',
  },
  helder: {
    ...STRONG_TILES,
    'page-bg': 'var(--c-surface)', 'tile-bg': 'var(--c-surface)', 'tile-state-fg': 'var(--c-on-surface)',
    'section-hero-bg': 'var(--c-primary)', 'section-hero-fg': 'var(--c-on-primary)',
    'hero-wave-fg': 'var(--c-on-primary)', 'hero-wave-track': 'color-mix(in srgb, var(--c-on-primary) 30%, transparent)',
    'hero-chart-line': 'var(--c-on-primary)', 'hero-chart-line-2': 'color-mix(in srgb, var(--c-on-primary) 70%, transparent)',
    'hero-chart-area': 'color-mix(in srgb, var(--c-on-primary) 20%, transparent)', 'chart-tile-area': 'color-mix(in srgb, var(--tile-fg) 26%, transparent)',
  },
};

/** A pane of glass over a photo: this much of the lightest ground there is by day, or of the darkest by night. */
const pane = (percent: number): string => `color-mix(in srgb, var(--c-surface-container-lowest) ${percent}%, transparent)`;
/** A colour halfway to that of the letters: still that colour, and to be read on a pane that a photo shines through. */
const halfway = (role: string): string => `color-mix(in srgb, var(--c-${role}) 50%, var(--c-on-surface))`;

/**
 * What a built-in style draws in another way where a photo lies behind the page, or behind a section. In Glass a section has
 * no ground there: each tile is a pane of its own, and what would lie straight on the photo gets a small one. So a weak veil
 * is enough, and the photo is seen between the tiles and through them. Quiet letters on a tile are as clear as the others; a
 * card or a row with some of its own is as solid as those small grounds. Nothing of it blurs what lies beneath, which is much
 * work for an old tablet.
 */
export const OVER_PHOTO: Partial<Record<ThemeBase, Readonly<Record<string, string>>>> = {
  glas: {
    'page-bg': 'var(--c-surface)', 'section-bg': pane(60), 'section-hero-bg': pane(56), 'section-hero-fg': 'var(--c-on-surface)',
    'tile-bg': pane(50), 'tile-frameless-bg': pane(50), 'tile-unavailable-bg': pane(50),
    'tile-icon-bg': 'color-mix(in srgb, var(--c-on-surface) 14%, transparent)', 'tile-frameless-inner-bg': 'color-mix(in srgb, var(--c-on-surface) 14%, transparent)',
    'tile-cell-bg': 'color-mix(in srgb, var(--c-on-surface) 9%, transparent)', 'chart-tile-area': 'color-mix(in srgb, currentColor 10%, transparent)',
    // calm, so that an alarm is the only red there is, also with a colour out of a red sky
    'tile-on-bg': 'color-mix(in srgb, var(--c-secondary-container) 64%, transparent)', 'photo-on-edge': 'color-mix(in srgb, var(--c-secondary) 55%, transparent)', 'photo-on-edge-width': '1px',
    'tile-state-fg': 'var(--c-on-surface)', 'tile-icon-fg': 'var(--c-on-surface)', 'section-count-fg': 'var(--c-on-surface)', 'section-menu-trigger-fg': 'var(--c-on-surface)', 'add-slot-fg': 'var(--c-on-surface)',
    // the colours a template can draw with: halfway to those of the letters, and the quiet ones as clear as those
    'block-primary-fg': halfway('primary'), 'block-secondary-fg': halfway('secondary'), 'block-tertiary-fg': halfway('tertiary'),
    'block-muted-fg': 'var(--c-on-surface)', 'block-muted-on-fill': 'var(--c-on-surface)', 'block-on-auto-fill': 'var(--c-surface)', 'block-on-auto-on-fill': 'var(--c-on-surface)',
    // letters that a widget has on its own pane: the hint in a list, its button to take away what is ticked, and the times under a chart
    'list-hint-fg': 'var(--c-on-surface)', 'list-clear-fg': halfway('primary'), 'chart-label-fg': 'color-mix(in srgb, currentColor 84%, transparent)',
    'dial-track-off': 'var(--c-on-surface-variant)', 'dial-track-on': 'color-mix(in srgb, var(--tile-on-fg) 72%, transparent)',
    'chip-bg': pane(60), 'photo-text-bg': pane(60), 'nav-bar-bg': 'var(--c-surface)',
    'photo-edge': 'color-mix(in srgb, var(--c-on-surface) 20%, transparent)', 'photo-edge-width': '1px',
    'tile-outline': 'var(--photo-edge)', 'tile-outline-width': 'var(--photo-edge-width)', 'section-outline': 'var(--photo-edge)', 'section-outline-width': 'var(--photo-edge-width)',
    // an alarm has the same colours as everywhere: a line around it tells it from a pane that a pale or a red sky shines through
    'photo-alert-edge': 'var(--c-error)', 'photo-alert-edge-width': '3px',
    // the ring of the focus has one colour, and there is a photo that has it too: beside this it always stands out
    'photo-ring-bg': 'var(--c-surface)',
    // the buttons on a tile: the ground of that tile once more, whatever colour it has, a line around it, and one that is held fills so that its words still read
    'photo-control-ground': '100%', 'photo-control-fill': 'color-mix(in srgb, currentColor 13%, transparent)', 'photo-control-edge': 'color-mix(in srgb, currentColor 24%, transparent)',
    // what is out of reach fades, and with it its ground: less of both, on a ground that has only so much of its own colour and lets less of the photo through
    'photo-stale-opacity': '.75', 'photo-stale-part': '50%',
    // the slider of a lamp that is off, while the keyboard is on it
    'photo-slider-opacity': '1',
    // a widget that fills the screen has no tile around it, and is drawn to lie on one
    'photo-full-bg': 'var(--tile-bg)',
  },
};

/**
 * What is another way again there with more contrast than usual. The container of the second colour is then as light by night
 * as the letters, and by day as dark: what is on has a little of that colour itself in the ground of a pane instead.
 */
export const OVER_PHOTO_CONTRAST: Partial<Record<ThemeBase, Readonly<Record<string, string>>>> = {
  glas: { 'tile-on-bg': 'color-mix(in srgb, color-mix(in srgb, var(--c-secondary) 30%, var(--c-surface-container-lowest)) 64%, transparent)' },
};

/**
 * Names no theme may set: danger and faults read the same everywhere, layers stay in their order, a finger always has
 * room, holding takes as long, and the sizes code works out itself stay the ones it expects.
 */
export const PROTECTED_NAMES: readonly string[] = Object.freeze([
  '--tile-alert-bg', '--tile-alert-fg', '--tile-icon-alert-bg', '--tile-icon-alert-fg', '--tile-badge-fg',
  '--chip-alert-bg', '--chip-alert-fg', '--banner-bg', '--banner-fg', '--button-danger-fg', '--field-error',
  '--rest-alarm-bg', '--rest-alarm-fg', '--rest-night-alarm',
  ...Object.keys(rustigExpressive.system).filter((name) => name.startsWith('layer-')).map((name) => `--${name}`),
  '--target-min', '--hold-step', '--space-8', '--nav-bar-height', '--dimmer-height', '--dimmer-grow',
  '--hero-wave-length', '--hero-wave-amplitude', '--hero-wave-gap', '--hero-wave-height',
  '--banner-wave-width', '--banner-wave-height', '--banner-wave-length', '--banner-wave-amplitude',
  // the slow shift of the night screen against burn-in, and the ramps that show real light colours
  '--rest-night-shift-x', '--rest-night-shift-y', '--motion-drift', '--ramp-hue', '--ramp-temperature',
  // a warning on the rest screen never looks like an alarm
  '--rest-warn-bg', '--rest-warn-fg',
  // attention at a limit reads the same everywhere too
  '--tile-warn-bg', '--tile-warn-fg', '--tile-icon-warn-bg', '--tile-icon-warn-fg', '--tile-cell-warn-bg', '--tile-cell-warn-fg',
  '--tank-warn-fill', '--tank-warn-track', '--tank-alert-fill', '--tank-alert-track',
  // the real state on a tile that own CSS draws always reads; a theme only says how far in it starts
  '--font-family-safe', '--box-state-bg', '--box-state-fg', '--box-state-pad', '--box-state-gap', '--box-state-radius',
  '--box-state-size', '--box-state-small-size', '--box-state-line', '--box-state-weight', '--box-state-icon', '--box-state-bleed', '--box-state-face', '--box-state-value',
  '--box-warn-width', '--box-warn-color', '--box-veil-bg', '--box-outline-width', '--box-outline-color',
  // and what a control stands on over a widget that draws the tile
  '--box-control-bg', '--box-control-radius', '--box-control-spread',
  // and the bar with the name and the real state under what it draws
  '--box-bar-room', '--box-bar-gap', '--box-bar-line-width', '--box-bar-line',
  // a pop-up stays as large as its content was laid out for, with the same shade behind it as other windows, and its edge in the dark
  '--popup-max-width', '--popup-board-max-width', '--popup-sheet-max-height', '--popup-panel-height', '--popup-scrim', '--popup-edge', '--popup-edge-width',
  // the windows of files and albums, the measured veil over a photo and the photo frame: letters on a photo always read
  ...Object.keys({ ...rustigExpressive.system, ...rustigExpressive.components }).filter((name) => /^(files|photo|veil|frame|album)-/.test(name)).map((name) => `--${name}`),
  // the window that says what a style pack brings and what asks first, the colour of a value that follows the home, and the rounds of an icon that moves: never so fast that it flashes
  ...Object.keys({ ...rustigExpressive.system, ...rustigExpressive.components }).filter((name) => /^(pack|live|living)-/.test(name)).map((name) => `--${name}`),
  // what lies over a widget that fills the screen always stands out from it, and the workbench stays as its code was laid out for
  ...Object.keys(rustigExpressive.system).filter((name) => /^(corner|full-alarm|point-at|code|workbench)-/.test(name)).map((name) => `--${name}`),
  // on a floor plan the real state of a lock and the marks of an alarm look the same everywhere, and so do the lines of its editor
  '--plan-real-bg', '--plan-real-fg', '--plan-alarm-mark', '--plan-alarm-ring', '--plan-alarm-line', '--plan-guide',
  '--plan-pen-line', '--plan-pen-width', '--plan-corner-size', '--plan-corner-bg', '--plan-cross-size',
  // a device that is off keeps a darker photo, and a line of a list its room for a finger
  '--tile-picture-off', '--list-row-height', '--list-row-height-wall',
  // a tile with a menu of its own keeps the room for its button, and a living colour never jumps or flashes
  '--tile-more-room', '--motion-live',
  // the letters of what is touched, and the shape of an icon by its state: what somebody chooses for them is checked first
  '--font-family-control', '--shape-icon-off', '--shape-icon-on', '--shape-icon-still',
]);

/** How the names start that say what follows the house right now, such as the colour of a light: only the dashboard writes them. */
const LIVE_START = '--live-';
const PROTECTED = new Set(PROTECTED_NAMES);

/** Whether a name, with its leading dashes, is one that no theme and no own CSS may set. */
export const isProtectedName = (name: string): boolean => PROTECTED.has(name) || name.startsWith(LIVE_START);

const LAMP_START = `${LIVE_START}lamp-`;
const LAMP_REST = /^[a-z][a-z0-9-]*$/;

/** What the page calls the colour of the light in this place of a theme, for own CSS to read. */
export const liveLampName = (slot: string): string => `${LAMP_START}${slot.replaceAll('_', '-')}`;

/** Whether a name, with its leading dashes, can be the colour of a light in some place. */
export const isLiveLamp = (name: string): boolean => name.startsWith(LAMP_START) && LAMP_REST.test(name.slice(LAMP_START.length));

/** The colour roles that always stay the dashboard's. */
export const DASHBOARD_ROLES = new Set(['--c-error', '--c-on-error', '--c-error-container', '--c-on-error-container', ...WARN_ROLES.map((role) => `--c-${role}`)]);

