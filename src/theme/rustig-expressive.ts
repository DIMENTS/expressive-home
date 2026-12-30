import type { ThemeDefinition } from './types';

/**
 * The first theme. This object is the source of every visual value;
 * docs/design/tokens.css carries the same names and values, and a test keeps the two equal.
 */
export const rustigExpressive: ThemeDefinition = {
  id: 'rustig-expressive',
  name: 'Rustig Expressive',
  color: {
    variant: 'tonalSpot',
    contrast: 0,
    defaultSeed: '#3b6939',
    presets: [
      { id: 'forest', seed: '#3b6939' },
      { id: 'blue', seed: '#3a5ba9' },
      { id: 'purple', seed: '#6750a4' },
      { id: 'terracotta', seed: '#a6422a' },
      { id: 'raspberry', seed: '#a03b6c' },
    ],
  },
  system: {
    // shape scale
    'shape-xs': '4px', 'shape-sm': '8px', 'shape-md': '12px', 'shape-lg': '16px', 'shape-xl': '20px', 'shape-2xl': '28px', 'shape-full': '999px',
    // type scale: one family, three weights
    'font-family': '"Google Sans Flex Variable", "Google Sans Flex", system-ui, "Segoe UI", sans-serif',
    'weight-regular': '400', 'weight-medium': '500', 'weight-strong': '600',
    'type-hero-size': '104px', 'type-hero-line': '.92',
    'type-greeting-size': '44px', 'type-greeting-line': '1.05',
    'type-value-size': '32px', 'type-value-line': '1.1',
    'type-title-size': '22px', 'type-title-line': '1.25',
    'type-body-l-size': '16px', 'type-body-l-line': '1.45',
    'type-label-l-size': '15px', 'type-label-l-line': '1.25',
    'type-label-m-size': '14px', 'type-label-m-line': '1.3',
    'type-body-s-size': '13px', 'type-body-s-line': '1.35',
    'type-label-s-size': '12px', 'type-label-s-line': '1.3',
    'tracking-display': '-.02em',
    // spacing scale: the number is the size in pixels
    'space-2': '2px', 'space-4': '4px', 'space-6': '6px', 'space-8': '8px', 'space-10': '10px', 'space-12': '12px', 'space-14': '14px',
    'space-16': '16px', 'space-20': '20px', 'space-24': '24px', 'space-32': '32px', 'space-40': '40px',
    // motion: spatial may overshoot, effects never do
    'motion-spatial': '500ms cubic-bezier(.38,1.21,.22,1)', 'motion-effects': '200ms cubic-bezier(.34,.8,.34,1)', 'press-scale': '.97',
    'easing-spatial': 'cubic-bezier(.38,1.21,.22,1)', 'duration-spatial': '500ms',
    // continuous motion: one wavelength, one turn or one pulse
    'easing-pulse': 'ease-in-out',
    'motion-wave': '1.8s', 'motion-banner-wave': '1.2s', 'motion-loader': '2.4s', 'motion-pulse': '1.4s', 'motion-spin': '1.2s', 'motion-drift': '60s', 'motion-arrive': '1.6s',
    // the colours of a theme that follows the sky or a light: slowly from one to the next
    'motion-live': '1.2s cubic-bezier(.4,0,.2,1)',
    // icons that move while their device is on: one turn, one roll, one pulse or one fall, each well above a third of a second, and how faint a part gets
    'living-turn': '2.4s', 'living-roll': '1.8s', 'living-pulse': '1.6s', 'living-fall': '1.4s', 'living-dim': '.4',
    // interaction states
    'state-hover': '8%', 'state-pressed': '10%', 'state-dragged': '16%',
    'state-disabled-content': '.38', 'state-disabled-container': '12%', 'state-stale': '.62',
    'focus-width': '3px', 'focus-offset': '3px', 'focus-color': 'var(--c-primary)',
    'target-min': '48px',
    // icons
    'icon-xs': '16px', 'icon-s': '18px', 'icon-m': '20px', 'icon-l': '24px',
    // the two ramps show real light colours, so they are fixed values rather than theme colours
    'ramp-hue': 'linear-gradient(to right, hsl(0 85% 60%), hsl(60 85% 55%), hsl(120 70% 50%), hsl(180 75% 50%), hsl(240 85% 65%), hsl(300 80% 60%), hsl(360 85% 60%))',
    'ramp-temperature': 'linear-gradient(to right, #ffb46b, #ffe2c2, #f4f7ff, #cfe2ff)',
    // the swatch for a free colour shows every hue, so it is a fixed ramp too
    'ramp-swatch': 'conic-gradient(hsl(0 80% 60%), hsl(60 80% 55%), hsl(120 65% 50%), hsl(180 70% 50%), hsl(240 80% 65%), hsl(300 75% 60%), hsl(360 80% 60%))',
    // elevation: only overlays cast a shadow
    'shadow-overlay': '0 12px 40px color-mix(in srgb, var(--c-shadow) 22%, transparent)',
    'scrim': 'color-mix(in srgb, var(--c-scrim) 36%, transparent)',
    // stacking layers: what floats above what
    'layer-sheet-scrim': '60', 'layer-sheet': '61', 'layer-snackbar': '80', 'layer-dialog-scrim': '89', 'layer-dialog': '90', 'layer-menu': '30',
    'layer-edit-bar': '20', 'layer-drag': '70', 'layer-nav-bar': '35', 'layer-dimmer': '71', 'layer-rest': '100', 'layer-pointer': '40', 'layer-wall-message': '85', 'layer-wall-camera': '86',
    'layer-tile-resize': '3', 'layer-camera-fullscreen': '85',
    // the rest screen of a wall tablet: everything in units that follow the size of the screen (a number is so many units)
    'rest-unit': 'min(100vw / 1280, 100dvh / 800)', 'rest-unit-portrait': 'min(100vw / 800, 100dvh / 1280)', 'rest-pad-x': '64', 'rest-pad-top': '56', 'rest-pad-bottom': '48',
    'rest-gap': '16', 'rest-clock': '272', 'rest-clock-portrait': '254', 'rest-clock-line': '.84', 'rest-clock-inset': '-10',
    'rest-tracking': '-.045em', 'rest-date': '34', 'rest-temp': '52', 'rest-label': '21', 'rest-icon': '36',
    'rest-pill': '60', 'rest-pill-text': '23', 'rest-number': '148', 'rest-number-line': '.82', 'rest-unit-text': '64',
    'rest-line': '26', 'rest-line-width': '190', 'rest-stat': '40', 'rest-stat-width': '230', 'rest-wave-height': '44',
    'rest-wave-stroke': '14px', 'rest-night-clock': '200', 'rest-night-text': '26', 'rest-night-width': '600', 'rest-shift': '4px',
    'rest-night-shift-x': '12vw', 'rest-night-shift-y': '20dvh',
    // box: the letters on what is always the dashboard's own, the layers of a tile that own CSS may draw, and what lies behind the page
    'font-family-safe': 'var(--font-family)',
    // `initial` is no value at all: where one of these is read, the letter around it stays. For headings and large numbers, and for what is touched
    'font-display': 'initial', 'font-family-control': 'initial',
    // the shape of an icon that is off, of one that is on, and of one that is on where less motion is asked for
    'shape-icon-off': 'var(--shape-circle)', 'shape-icon-on': 'var(--shape-cookie)', 'shape-icon-still': 'var(--shape-circle)',
    // the size of the real state and the room beside it, worked out here for the whole page: as that of the state of a plain tile, and never too small to read
    'box-state-size': 'max(12px, var(--type-body-s-size))', 'box-state-small-size': 'max(12px, var(--type-label-s-size))', 'box-state-line': '1.35',
    'box-state-weight': 'var(--weight-medium)', 'box-state-icon': 'max(16px, var(--icon-xs))', 'box-state-bleed': '2px',
    'box-state-face': 'var(--tile-wide-face-basis)', 'box-state-value': 'var(--tile-value-small)',
    'layer-box-inside': '0', 'layer-box-hit': '1', 'layer-box-controls': '2', 'layer-box-top': '3',
    'layer-page-backdrop': '-1', 'layer-code-line': '-1',
    // pop-ups: over the bar, under the window of a device
    'layer-popup-scrim': '50', 'layer-popup': '51',
    // swiping: the tip lies over the bar
    'layer-swipe-tip': '36',

    // photos: the photo frame on the rest screen of a wall tablet (a number is so many units, as there); white letters on a shade that fades out of the corner, over a part of how far its letters reach but at least and at most so much; dark ones where the photo is light, and always where a light of at most so much is enough for them; a photo begins so far outside the text on it, and so far beside the text next to it
    'frame-bg': '#000000', 'frame-fg': '#ffffff', 'frame-fg-dark': '#1a1c19', 'frame-shade': '#000000', 'frame-glow': '#ffffff', 'frame-glow-most': '.2', 'frame-shade-fade': '.65', 'frame-shade-fade-least': '220', 'frame-shade-fade-most': '400', 'frame-shade-wide': '2', 'frame-inside': '24', 'frame-beside': '8',
    'frame-clock-scale': '.3', 'frame-number-scale': '.36', 'frame-text': '24', 'frame-name': '19', 'frame-attention-width': '440',
    'frame-crossfade': '1200ms linear', 'frame-letters-turn': '1200ms cubic-bezier(.85, 0, .15, 1)', 'frame-alarm-veil': '.88',

    // lists and stores: the menu of a line lies over the window it is in
    'layer-float-menu': '62',

    // a page of a small panel on the wall: its tiles, the strip above them and the dots below
    'page-tile-gap': '12px', 'page-tile-pad': '14px', 'page-tile-icon-box': '44px', 'page-slider-height': '24px', 'page-row-min': '112px', 'page-side': '12px',
    'page-time-size': '28px', 'page-time-line': '1', 'pages-side': '480px', 'page-dots-height': '24px', 'page-dot-size': '8px', 'page-dot-here': '20px', 'pages-mini-min': '320px', 'pages-mini-radius': '24px',

    // full screen: the corner button and what it says of an alarm lie over whatever a widget draws, so they are the same in light, in dark and with every theme, their letters and icons too; their ground and their ring are so far apart that one of them always stands out
    'corner-button-size': '56px', 'corner-button-gap': '16px', 'corner-button-bg': '#23261f', 'corner-button-fg': '#ffffff',
    'corner-button-ring': '#ffffff', 'corner-button-ring-width': '2px', 'corner-button-icon-size': '24px',
    'corner-menu-width': '280px', 'corner-menu-text-size': '16px', 'corner-menu-small-size': '14px', 'corner-menu-line': '1.4', 'corner-menu-unlisted': '.62',
    'corner-menu-title': '#a1d39a', 'corner-menu-current-bg': '#3b4b38', 'corner-menu-current-fg': '#d5e8ce', 'corner-menu-current-round': '12px',
    'full-alarm-bar-bg': '#93000a', 'full-alarm-bar-fg': '#ffdad6', 'full-alarm-ring': '#de3730', 'full-alarm-ring-width': '6px', 'full-alarm-dot': '#ff897d', 'full-alarm-dot-size': '16px',
    'full-alarm-text-size': '15px', 'full-alarm-small-size': '14px', 'full-alarm-line': '1.3', 'full-alarm-icon-size': '24px', 'full-alarm-sign-size': '40px',
    // pointing at a piece of a widget or of the dashboard: the line around it and the label beside it
    'point-at-outline': '2px dashed var(--c-tertiary)', 'point-at-bg': 'var(--c-tertiary)', 'point-at-fg': 'var(--c-on-tertiary)',
    // the workbench: the letters of code, larger where they are touched, or a tablet zooms in on them; the colours of code; and the code beside the trial
    'code-font-size': '14px', 'code-font-size-touch': '16px', 'code-line-height': '20px', 'code-line-height-touch': '24px',
    'code-bg': 'var(--c-surface-container-lowest)', 'code-fg': 'var(--c-on-surface)', 'code-number-fg': 'var(--c-on-surface-variant)',
    'code-word': 'var(--c-primary)', 'code-text': 'var(--c-tertiary)', 'code-comment': 'var(--c-on-surface-variant)', 'code-name': 'var(--c-secondary)',
    'code-mark-bg': 'var(--c-error-container)', 'code-line-bg': 'color-mix(in srgb, var(--c-primary) 10%, transparent)', 'code-wrong': 'var(--c-error)', 'workbench-split': 'minmax(0, 1fr) minmax(360px, 44%)',
  },
  density: {
    comfortable: {
      'density-tile-height': '112px', 'density-tile-pad': '14px', 'density-tile-gap': '10px',
      'density-section-gap': '16px', 'density-section-pad': '20px', 'density-title-gap': '16px',
      'density-icon-box': '40px', 'density-slider-height': '28px', 'density-flow-height': '56px',
      'density-greeting-size': '44px', 'density-hero-size': '104px', 'density-hero-title-size': '22px', 'density-section-title-size': '22px',
      'density-page-pad': '24px', 'density-stat-pad': '14px 16px',
    },
    compact: {
      'density-tile-height': '56px', 'density-tile-pad': '10px 12px', 'density-tile-gap': '8px',
      'density-section-gap': '12px', 'density-section-pad': '16px', 'density-title-gap': '12px',
      'density-icon-box': '36px', 'density-slider-height': '20px', 'density-flow-height': '48px',
      'density-greeting-size': '44px', 'density-hero-size': '104px', 'density-hero-title-size': '22px', 'density-section-title-size': '22px',
      'density-page-pad': '24px', 'density-stat-pad': '14px 16px',
    },
    // a window as narrow as a phone; the owner's choice between the other two does not count there
    phone: {
      'density-tile-height': '60px', 'density-tile-pad': '10px 12px', 'density-tile-gap': '8px',
      'density-section-gap': '12px', 'density-section-pad': '14px', 'density-title-gap': '10px',
      'density-icon-box': '36px', 'density-slider-height': '20px', 'density-flow-height': '48px',
      'density-greeting-size': '26px', 'density-hero-size': '56px', 'density-hero-title-size': '16px', 'density-section-title-size': '18px',
      'density-page-pad': '12px', 'density-stat-pad': '8px',
    },
  },
  components: {
    // page and navigation rail
    'page-bg': 'var(--c-surface-container)', 'page-fg': 'var(--c-on-surface)', 'page-max-width': '1560px', 'page-wide-max-width': '1800px', 'page-pad': 'var(--density-page-pad)',
    'rail-width': '96px', 'rail-item-fg': 'var(--c-on-surface-variant)', 'rail-item-active-fg': 'var(--c-on-surface)',
    'rail-indicator-width': '56px', 'rail-indicator-height': '32px', 'rail-indicator-radius': 'var(--shape-full)',
    'rail-indicator-bg': 'var(--c-secondary-container)', 'rail-indicator-fg': 'var(--c-on-secondary-container)',
    'rail-item-min-width': '80px', 'rail-item-height': '56px',
    // the bar at the bottom of a phone
    'nav-bar-height': '72px', 'nav-bar-bg': 'var(--c-surface-container-high)', 'nav-bar-item-min': '64px', 'nav-bar-item-max': '120px',
    // header and status chips
    'header-eyebrow-fg': 'var(--c-on-surface-variant)', 'header-title-size': 'var(--density-greeting-size)',
    'chip-height': '36px', 'chip-radius': 'var(--shape-full)', 'chip-bg': 'var(--c-surface)', 'chip-fg': 'var(--c-on-surface)',
    'chip-alert-bg': 'var(--c-error-container)', 'chip-alert-fg': 'var(--c-on-error-container)',
    // section
    'section-bg': 'var(--c-surface)', 'section-fg': 'var(--c-on-surface)', 'section-radius': 'var(--shape-2xl)',
    'section-pad': 'var(--density-section-pad)', 'section-gap': 'var(--density-section-gap)', 'section-title-gap': 'var(--density-title-gap)',
    'section-title-size': 'var(--density-section-title-size)',
    'section-count-fg': 'var(--c-on-surface-variant)',
    'section-hero-bg': 'var(--c-primary-container)', 'section-hero-fg': 'var(--c-on-primary-container)',
    'section-frameless-pad': '4px 0',
    // tile
    'tile-bg': 'var(--c-surface-container-high)', 'tile-fg': 'var(--c-on-surface)', 'tile-state-fg': 'var(--c-on-surface-variant)',
    'tile-on-bg': 'var(--c-primary-container)', 'tile-on-fg': 'var(--c-on-primary-container)',
    'tile-alert-bg': 'var(--c-error-container)', 'tile-alert-fg': 'var(--c-on-error-container)',
    'tile-warn-bg': 'var(--c-warn-container)', 'tile-warn-fg': 'var(--c-on-warn-container)',
    'tile-radius': 'var(--shape-xl)', 'tile-radius-pressed': '14px',
    'tile-height': 'var(--density-tile-height)', 'tile-pad': 'var(--density-tile-pad)', 'tile-gap': 'var(--density-tile-gap)',
    'tile-icon-box': 'var(--density-icon-box)', 'tile-icon-bg': 'var(--c-surface)', 'tile-icon-fg': 'var(--c-on-surface-variant)',
    'tile-icon-on-bg': 'var(--c-primary)', 'tile-icon-on-fg': 'var(--c-on-primary)',
    'tile-icon-alert-bg': 'var(--c-error)', 'tile-icon-alert-fg': 'var(--c-on-error)',
    'tile-icon-warn-bg': 'var(--c-warn)', 'tile-icon-warn-fg': 'var(--c-on-warn)',
    'tile-cell-bg': 'var(--c-surface)', 'tile-cell-radius': 'var(--shape-md)', 'tile-value-small': '20px',
    'tile-cell-warn-bg': 'var(--c-warn-container)', 'tile-cell-warn-fg': 'var(--c-on-warn-container)',
    'tile-badge-fg': 'var(--c-error)', 'tile-more-size': '36px',
    // beside the name, for the button of a tile that has a menu of its own
    'tile-more-room': '48px',
    'tile-unavailable-bg': 'color-mix(in srgb, var(--c-on-surface) 5%, transparent)', 'tile-unavailable-ring': '2px', 'tile-unavailable-opacity': '.6',
    'tile-wide-face-basis': '52%',
    'tile-frameless-bg': 'var(--section-bg)', 'tile-frameless-inner-bg': 'var(--page-bg)',
    // a line around sections and tiles (none in Rustig), and the slider on a tile that is on
    'section-outline': 'transparent', 'section-outline-width': '0px', 'tile-outline': 'transparent', 'tile-outline-width': '0px',
    'tile-on-slider-fill': 'var(--slider-fill)', 'tile-on-slider-track': 'var(--slider-track)',
    // slider
    'slider-height': 'var(--density-slider-height)', 'slider-radius': 'var(--shape-md)', 'slider-radius-inner': 'var(--shape-xs)',
    'slider-fill': 'var(--c-primary)', 'slider-track': 'color-mix(in srgb, var(--c-primary) 24%, transparent)',
    'slider-off-fill': 'var(--c-on-surface-variant)', 'slider-off-track': 'color-mix(in srgb, var(--c-on-surface-variant) 22%, transparent)',
    'slider-handle-width': '4px', 'slider-handle-width-dragging': '2px', 'slider-handle-overshoot': '5px', 'slider-gap': '7px',
    'slider-off-opacity': '.55', 'slider-ramp-handle-width': '8px', 'slider-ramp-ring': '3px', 'slider-grip-scale': '1.2',
    // the buttons on a tile and at the top of a window
    'control-height': '40px', 'control-bg': 'color-mix(in srgb, currentColor 10%, transparent)', 'control-hover': '16%', 'control-radius': 'var(--shape-full)', 'control-radius-pressed': 'var(--shape-md)',
    'control-gap': 'var(--space-4)', 'control-main-bg': 'var(--c-primary)', 'control-main-fg': 'var(--c-on-primary)', 'control-fill': 'color-mix(in srgb, currentColor 26%, transparent)',
    'control-step-width': '56px', 'control-value-size': '24px', 'control-large-height': '60px', 'control-large-radius': 'var(--shape-xl)', 'control-large-value-size': '64px', 'control-unit-size': '.6em', 'hold-step': '200ms', 'kiosk-step': '1000ms', 'kiosk-hold-fill': 'color-mix(in srgb, currentColor 26%, transparent)',
    'control-large-width': '76px', 'control-held-width': '168px', 'top-window-height': '190px', 'top-window-bg': 'linear-gradient(var(--c-tertiary-container), var(--c-surface-container-high))',
    'top-cloth-bg': 'var(--c-secondary-container)', 'top-cloth-line': 'color-mix(in srgb, var(--c-secondary-container), var(--c-secondary) 14%)', 'top-slat': '14px', 'top-roll': '12px', 'top-bunch': '30px', 'top-frame': 'color-mix(in srgb, var(--c-surface) 70%, transparent)',
    'top-art-height': '150px', 'top-art-bg': 'linear-gradient(135deg, var(--c-primary-container), var(--c-tertiary-container))', 'top-art-icon': '64px', 'top-icon-box': '88px', 'top-icon': '44px',
    // the cards of the rooms
    'room-card-min': '280px', 'room-card-height': '116px',
    // a lamp tile that is held and grows into a dimmer
    'dimmer-height': '236px', 'dimmer-grow': '4px', 'dimmer-radius': 'var(--shape-2xl)', 'dimmer-bg': 'color-mix(in srgb, var(--c-primary) 24%, var(--c-surface-container-low))',
    'dimmer-fg': 'var(--c-on-surface)', 'dimmer-fill': 'var(--c-primary)', 'dimmer-fill-fg': 'var(--c-on-primary)', 'dimmer-scrim': 'color-mix(in srgb, var(--c-scrim) 18%, transparent)',
    // hero
    'hero-number-size': 'var(--density-hero-size)', 'hero-narrow-number-size': '56px', 'hero-title-size': 'var(--density-hero-title-size)', 'hero-stat-pad': 'var(--density-stat-pad)',
    'hero-stat-bg': 'color-mix(in srgb, currentColor 8%, transparent)', 'hero-stat-radius': 'var(--shape-lg)', 'hero-stat-hover': '14%', 'hero-stat-word': '100px', 'hero-wave-height': '20px',
    'hero-wave-stroke': '6px', 'hero-wave-fg': 'var(--c-primary)', 'hero-wave-track': 'color-mix(in srgb, var(--c-primary) 24%, transparent)',
    'hero-wave-length': '28px', 'hero-wave-amplitude': '3.2px', 'hero-wave-gap': '12px', 'hero-wave-scale': '1',
    // chart in the hero
    'chart-height': '112px', 'chart-gap': 'var(--space-20)', 'chart-line': 'var(--c-primary)', 'chart-line-2': 'var(--c-tertiary)', 'chart-line-width': '3px',
    // more lines in one chart: each its own colour and kind of line, so they are told apart without colour too
    'chart-line-3': 'var(--c-on-surface-variant)', 'chart-line-4': 'var(--c-secondary)',
    'chart-line-dash-2': '8 5', 'chart-line-dash-3': '2 4', 'chart-line-dash-4': '12 4 2 4',
    'chart-area': 'color-mix(in srgb, var(--c-primary) 20%, transparent)', 'chart-baseline': 'color-mix(in srgb, currentColor 18%, transparent)',
    'chart-label-fg': 'color-mix(in srgb, currentColor 72%, transparent)', 'chart-now-size': '12px', 'chart-now-ring': '3px',
    // charts in the device window, on a wide tile and in the hero
    'chart-window-height': '150px', 'chart-cursor': 'color-mix(in srgb, currentColor 34%, transparent)', 'chart-cursor-width': '2px',
    'chart-tip-bg': 'var(--c-inverse-surface)', 'chart-tip-fg': 'var(--c-inverse-on-surface)', 'chart-tip-radius': 'var(--shape-full)',
    'chart-band-height': '12px', 'chart-band-on': 'var(--c-primary)', 'chart-band-track': 'color-mix(in srgb, currentColor 10%, transparent)',
    'chart-tile-share': '55%', 'chart-tile-area': 'color-mix(in srgb, currentColor 18%, transparent)',
    'hero-chart-line': 'var(--chart-line)', 'hero-chart-line-2': 'var(--chart-line-2)', 'hero-chart-area': 'var(--chart-area)', 'hero-chart-band': 'color-mix(in srgb, currentColor 55%, transparent)',
    // section menu and colour per section
    'section-menu-bg': 'var(--c-surface-container)', 'section-menu-fg': 'var(--c-on-surface)', 'section-menu-radius': 'var(--shape-lg)',
    'section-menu-width': '336px', 'section-menu-item-height': '48px', 'section-dot-size': '20px',
    'section-menu-divider': '1px', 'section-menu-trigger-fg': 'var(--c-on-surface-variant)',
    'section-title-icon-fg': 'currentColor', 'section-own-title-icon-fg': 'var(--c-primary)',
    // tank
    'tank-fill': 'var(--c-tertiary)', 'tank-track': 'color-mix(in srgb, var(--c-tertiary) 22%, transparent)',
    // the bar on an amber or red tank: in the colour of its text, which always reads there
    'tank-warn-fill': 'var(--tile-warn-fg)', 'tank-warn-track': 'color-mix(in srgb, var(--tile-warn-fg) 22%, transparent)',
    'tank-alert-fill': 'var(--tile-alert-fg)', 'tank-alert-track': 'color-mix(in srgb, var(--tile-alert-fg) 22%, transparent)',
    'tank-bar-height': '20px', 'tank-compact-fill': 'var(--c-tertiary-container)',
    // flow button
    'flow-height': 'var(--density-flow-height)', 'flow-radius': 'var(--shape-full)', 'flow-radius-pressed': 'var(--shape-lg)',
    'flow-bg': 'var(--c-secondary-container)', 'flow-fg': 'var(--c-on-secondary-container)', 'flow-press-scale': '.96',
    // buttons
    'button-height': '48px', 'button-radius': 'var(--shape-full)', 'button-radius-pressed': 'var(--shape-lg)',
    'button-filled-bg': 'var(--c-primary)', 'button-filled-fg': 'var(--c-on-primary)',
    'button-tonal-bg': 'var(--c-secondary-container)', 'button-tonal-fg': 'var(--c-on-secondary-container)',
    'button-text-fg': 'var(--c-primary)', 'button-danger-fg': 'var(--c-error)',
    'icon-button-size': '40px', 'button-small-height': '40px',
    // text field
    'field-height': '56px', 'field-radius': 'var(--shape-lg)', 'field-bg': 'var(--c-surface-container-high)', 'field-fg': 'var(--c-on-surface)',
    'field-label-fg': 'var(--c-on-surface-variant)', 'field-focus': 'var(--c-primary)', 'field-error': 'var(--c-error)',
    'field-outline-width': '2px',
    // switch and connected choice buttons
    'switch-width': '52px', 'switch-height': '32px', 'switch-off-bg': 'var(--c-surface-container-highest)', 'switch-off-outline': 'var(--c-outline)',
    'switch-off-thumb': 'var(--c-outline)', 'switch-on-bg': 'var(--c-primary)', 'switch-on-thumb': 'var(--c-on-primary)',
    'switch-outline-width': '2px', 'switch-thumb-off': '16px', 'switch-thumb-on': '24px', 'switch-thumb-pressed': '28px',
    'choice-height': '48px', 'choice-bg': 'var(--c-surface-container-high)', 'choice-fg': 'var(--c-on-surface-variant)',
    'choice-on-bg': 'var(--c-secondary-container)', 'choice-on-fg': 'var(--c-on-secondary-container)',
    'choice-radius': 'var(--shape-sm)', 'choice-radius-on': 'var(--shape-full)',
    'swatch-size': '34px', 'swatch-size-chosen': '46px',
    'radio-height': '48px',
    // the cards to choose a theme: a little dashboard in that theme's own values
    'look-card-bg': 'var(--c-surface-container-high)', 'look-card-fg': 'var(--c-on-surface)', 'look-card-note-fg': 'var(--c-on-surface-variant)',
    'look-card-radius': 'var(--shape-xl)', 'look-card-pad': 'var(--space-6)', 'look-card-ring': '3px', 'look-picker-min': '140px',
    'look-preview-height': '84px', 'look-preview-radius': 'var(--shape-lg)', 'look-preview-mark': '40%',
    'share-code-font': 'ui-monospace, "SF Mono", Consolas, monospace',
    // sheet (device window, theme, settings) and dialog
    'sheet-width': '420px', 'sheet-wide-width': '560px', 'sheet-margin': 'var(--space-16)', 'sheet-radius': 'var(--shape-2xl)', 'sheet-bg': 'var(--c-surface)', 'sheet-fg': 'var(--c-on-surface)',
    'sheet-row-bg': 'var(--c-surface-container-high)', 'sheet-row-radius': 'var(--shape-xl)', 'sheet-cell-radius': 'var(--shape-lg)',
    'sheet-phone-height': '88dvh', 'sheet-wide-phone-height': '55dvh', 'sheet-grab-width': '36px', 'sheet-grab-height': '4px', 'sheet-grab-fg': 'var(--c-outline-variant)',
    'sheet-icon-box': '44px', 'sheet-row-height': '56px', 'sheet-summary-height': '40px', 'sheet-slider-height': '28px',
    'dialog-bg': 'var(--c-surface-container-high)', 'dialog-radius': 'var(--shape-2xl)', 'dialog-width': '400px', 'dialog-enter-scale': '.94',
    // feedback
    'banner-bg': 'var(--c-error-container)', 'banner-fg': 'var(--c-on-error-container)', 'banner-radius': 'var(--shape-xl)',
    'banner-ok-bg': 'var(--c-primary-container)', 'banner-ok-fg': 'var(--c-on-primary-container)',
    'snackbar-bg': 'var(--c-inverse-surface)', 'snackbar-fg': 'var(--c-inverse-on-surface)', 'snackbar-action': 'var(--c-inverse-primary)',
    'snackbar-radius': 'var(--shape-lg)', 'snackbar-max-width': '560px',
    'wall-message-bg': 'var(--c-surface-container-high)', 'wall-message-fg': 'var(--c-on-surface)', 'wall-message-muted': 'var(--c-on-surface-variant)',
    'wall-message-icon-bg': 'var(--c-primary-container)', 'wall-message-icon-fg': 'var(--c-on-primary-container)', 'wall-message-icon-box': '44px',
    'wall-message-width': '560px', 'wall-message-rest-width': '720px', 'wall-message-radius': 'var(--shape-2xl)', 'wall-message-text-size': '26px', 'wall-message-text-line': '1.25', 'wall-message-lines': '4',
    'wall-camera-width': '1020px', 'wall-camera-picture-max-height': '62dvh', 'wall-camera-bar-height': '6px', 'wall-camera-bar-bg': 'var(--c-surface-container-highest)',
    'wall-camera-bar-fg': 'var(--c-primary)', 'wall-camera-night-brightness': '0.55', 'wall-camera-bar-motion': '1s linear',
    'banner-text-min': '260px', 'banner-wave-width': '96px', 'banner-wave-height': '12px', 'banner-wave-length': '24px', 'banner-wave-stroke': '4px', 'banner-wave-amplitude': '3px',
    'note-bg': 'var(--c-surface-container-high)', 'note-fg': 'var(--c-on-surface-variant)', 'note-radius': 'var(--shape-lg)',
    'skeleton-bg': 'var(--c-surface-container-high)', 'skeleton-text-height': '24px', 'skeleton-hero-height': '220px', 'skeleton-pulse-opacity': '.45',
    // connect screen
    'connect-max-width': '1040px', 'connect-art-size': '200px', 'connect-art-offset': '-56px', 'connect-art-bg': 'color-mix(in srgb, currentColor 9%, transparent)',
    'connect-title-width': '9em', 'connect-lead-width': '26em', 'connect-step-size': '36px', 'connect-right-min': '112px',
    // loading and empty
    'loader-small': '22px', 'loader-large': '56px',
    'empty-pad': '96px', 'empty-art-size': '120px', 'empty-icon-size': '48px', 'empty-text-width': '440px',
    // the edit mode: the bar at the top while editing
    'edit-bar-bg': 'var(--c-secondary-container)', 'edit-bar-fg': 'var(--c-on-secondary-container)', 'edit-bar-radius': 'var(--shape-xl)',
    'edit-bar-height': '64px',
    // tiles and sections while editing
    'edit-tile-ring': 'var(--c-outline-variant)', 'edit-ring-width': '2px', 'edit-handle-fg': 'var(--c-on-surface-variant)',
    'add-slot-border': 'var(--c-outline)', 'add-slot-fg': 'var(--c-on-surface-variant)', 'add-slot-border-width': '2px',
    'add-slot-height': 'var(--button-height)',
    'resize-handle-size': '16px', 'resize-handle-inset': '6px', 'resize-handle-stroke': '2px', 'resize-badge-pad': '2px 8px',
    // dragging
    'drag-lift-scale': '1.03', 'drag-shadow': 'var(--shadow-overlay)',
    'drop-bg': 'color-mix(in srgb, var(--c-primary) 12%, transparent)', 'drop-border': 'var(--c-primary)',
    // changes on the hub: new or gone devices
    'news-bg': 'var(--c-surface)', 'news-fg': 'var(--c-on-surface)', 'news-radius': 'var(--shape-xl)',
    'news-icon-bg': 'var(--c-primary)', 'news-icon-fg': 'var(--c-on-primary)', 'news-icon-box': '40px',
    'rail-badge-size': '8px', 'rail-badge-bg': 'var(--c-primary)',
    // the first start after pairing: the steps, the little dashboard that moves with the choices, practising
    'onboarding-stage-height': '440px', 'onboarding-stage-phone': '208px', 'onboarding-board-max': '480px', 'onboarding-panel-min': '600px',
    'onboarding-dot-size': '10px', 'onboarding-dot-current': '22px', 'onboarding-badge-size': '28px', 'onboarding-art-size': '112px', 'onboarding-art-icon': '56px',
    'onboarding-option-min': '150px', 'onboarding-pick-height': '56px', 'onboarding-check-size': '32px',
    'onboarding-check-bg': 'var(--c-primary)', 'onboarding-check-fg': 'var(--c-on-primary)', 'onboarding-todo-bg': 'var(--c-surface-container-highest)',
    'onboarding-shift': '24px', 'onboarding-rise': '20px', 'onboarding-arrive-scale': '.92', 'onboarding-stagger': '60ms',
    'mini-board-radius': 'var(--shape-xl)', 'mini-tile-height': '30px', 'mini-tile-compact': '22px', 'mini-hero-height': '84px',
    'mini-dot-size': '12px', 'mini-mark-height': '6px', 'mini-icon-box': '18px',
    // the card with what can be done next, and the pointer at Bewerken
    'next-bg': 'var(--section-bg)', 'next-fg': 'var(--section-fg)', 'next-radius': 'var(--shape-xl)', 'next-row-height': '56px', 'next-step-min': '200px',
    'next-icon-bg': 'var(--c-secondary-container)', 'next-icon-fg': 'var(--c-on-secondary-container)', 'next-icon-box': '40px',
    'next-done-bg': 'var(--c-primary)', 'next-done-fg': 'var(--c-on-primary)',
    'pointer-bg': 'var(--c-inverse-surface)', 'pointer-fg': 'var(--c-inverse-on-surface)', 'pointer-radius': 'var(--shape-lg)',
    'pointer-width': '260px', 'pointer-arrow': '8px', 'pointer-gap': '12px',
    // own labels in the header: declared, not used
    'chip-add-border': 'var(--c-outline)', 'chip-add-fg': 'var(--c-on-surface-variant)',
    // pickers: icons, values and the list of devices per room
    'icon-scroll-height': '260px', 'icon-pick-size': '48px', 'icon-pick-bg': 'var(--c-surface-container-high)', 'icon-pick-on-bg': 'var(--c-secondary-container)', 'icon-pick-on-fg': 'var(--c-on-secondary-container)',
    'pick-row-height': '56px', 'pick-icon-box': '36px', 'pick-badge-fg': 'var(--c-primary)',
    // the rest screen of a wall tablet
    'rest-bg': 'var(--c-surface)', 'rest-fg': 'var(--c-on-surface)', 'rest-fg-muted': 'var(--c-on-surface-variant)', 'rest-accent': 'var(--c-primary)',
    'rest-wave-track': 'var(--c-secondary-container)', 'rest-stale-wave': 'var(--c-outline)', 'rest-alarm-bg': 'var(--c-error-container)', 'rest-alarm-fg': 'var(--c-on-error-container)',
    'rest-warn-bg': 'var(--c-tertiary-container)', 'rest-warn-fg': 'var(--c-on-tertiary-container)', 'rest-night-bg': '#000000', 'rest-night-fg': '#3a3f38',
    'rest-night-alarm': '#96423b', 'rest-night-message-bg': '#0b0c0b', 'rest-night-message-fg': '#8a9086', 'rest-night-message-muted': '#5f655c',
    'rest-night-message-line': '#1e211d', 'rest-night-message-line-width': '1px', 'rest-night-message-icon-bg': '#1a1d19',
    // widgets: the clock, a note, a link to a dashboard, and a frame of an own widget
    'widget-clock-size': 'var(--density-greeting-size)', 'widget-clock-wide-size': 'calc(var(--density-greeting-size) * 1.45)', 'widget-note-accent-bg': 'var(--c-inverse-surface)', 'widget-note-accent-fg': 'var(--c-inverse-on-surface)', 'widget-note-accent-icon-bg': 'var(--c-inverse-primary)', 'widget-note-accent-icon-fg': 'var(--c-inverse-surface)', 'widget-note-lines': '6', 'widget-note-wide-lines': '4', 'widget-note-tall-lines': '8', 'widget-note-extra-lines': '14', 'widget-link-arrow-bg': 'var(--c-primary)', 'widget-link-arrow-fg': 'var(--c-on-primary)', 'widget-max-height': 'calc(var(--tile-height) * 4)', 'widget-missing-border': 'var(--c-outline)',
    'widget-gauge-width': '150px', 'widget-gauge-stroke': '14', 'widget-gauge-lift': '34px', 'widget-gauge-fill': 'var(--slider-fill)', 'widget-gauge-track': 'var(--slider-track)',
    // the weather
    'widget-weather-icon': 'var(--c-primary)', 'widget-weather-icon-size': '36px', 'widget-weather-small-icon-size': '22px', 'widget-weather-rule': 'var(--c-outline-variant)', 'widget-weather-rule-width': '1px',
    // the colours of calendars: three of the roles, and three with the hue of primary turned, so they follow every theme
    'calendar-1': 'var(--c-primary)', 'calendar-2': 'var(--c-tertiary)', 'calendar-3': 'var(--c-secondary)',
    'calendar-4': 'oklch(from var(--c-primary) l c calc(h + 60))', 'calendar-5': 'oklch(from var(--c-primary) l c calc(h + 180))', 'calendar-6': 'oklch(from var(--c-primary) l c calc(h + 300))',
    'widget-calendar-dot-size': '10px', 'widget-calendar-time-width': '58px', 'widget-calendar-range-width': '120px', 'widget-calendar-rule': 'var(--c-outline-variant)', 'widget-calendar-rule-width': '1px',
    'widget-calendar-now-bg': 'var(--tile-cell-bg)', 'widget-calendar-chip-bg': 'var(--tile-cell-bg)', 'widget-calendar-chip-height': '32px', 'widget-calendar-chip-icon-size': '18px',
    'widget-energy-icon': 'var(--c-primary)', 'widget-energy-icon-size': '36px', 'widget-energy-sun': 'var(--c-primary)', 'widget-energy-use': 'var(--c-tertiary)', 'widget-energy-axis': 'var(--c-outline-variant)', 'widget-energy-chart-height': '76px', 'widget-energy-device-bar': 'var(--c-tertiary)', 'widget-energy-device-bar-height': '8px', 'widget-energy-name-width': '120px', 'widget-energy-line-max': '60cqi',
    // moods as pills: like a flow button, in another colour so a mood does not pass for a flow
    'widget-mood-pill-bg': 'var(--c-tertiary-container)', 'widget-mood-pill-fg': 'var(--c-on-tertiary-container)', 'widget-mood-done-bg': 'var(--c-tertiary)', 'widget-mood-done-fg': 'var(--c-on-tertiary)',
    'widget-mood-pill-height': 'var(--target-min)', 'widget-mood-plus-border-width': '1px',
    // who is home, the timeline and a strip of a chart
    'widget-person-bg': 'var(--c-primary-container)', 'widget-person-fg': 'var(--c-on-primary-container)', 'widget-person-away-ring': 'var(--c-outline)',
    'widget-person-size': '32px', 'widget-person-badge-size': 'var(--icon-xs)', 'widget-person-ring-width': '1.5px',
    'widget-timeline-time-fg': 'var(--tile-state-fg)', 'widget-timeline-rule': 'var(--c-outline-variant)', 'widget-timeline-rule-width': '1px', 'widget-chart-strip-height': '36px',
    // camera tiles and detail preview
    'camera-bg': 'var(--c-surface-container-highest)', 'camera-fg': 'var(--c-on-surface)',
    'camera-scrim': 'linear-gradient(to top, color-mix(in srgb, var(--c-scrim) 82%, transparent), color-mix(in srgb, var(--c-scrim) 32%, transparent) 55%, transparent)',
    'camera-scrim-fg': '#ffffff', 'camera-radius': 'var(--tile-radius)',
    'camera-badge-bg': 'color-mix(in srgb, var(--c-scrim) 72%, transparent)', 'camera-badge-fg': '#ffffff',
    'camera-motion-outline': 'var(--c-primary)', 'camera-ratio': '16 / 9',
    'camera-outline-width': '2px', 'camera-badge-pad': '4px 10px', 'camera-min-height': '160px', 'camera-view-max-height': '60dvh',
    // box: the strip with the real state, attention, a device that does not answer, and the line around every box while writing CSS
    'box-state-inset': '0%', 'box-state-bg': 'var(--c-surface)', 'box-state-fg': 'var(--c-on-surface)',
    'box-state-pad': '2px 8px', 'box-state-gap': 'var(--space-4)', 'box-state-radius': 'var(--shape-full)',
    'box-warn-width': '2px', 'box-warn-color': 'var(--tile-icon-warn-bg)', 'box-veil-bg': 'color-mix(in srgb, var(--c-surface) 72%, transparent)',
    'box-outline-width': '1px', 'box-outline-color': 'var(--c-primary)',
    // box: the ground under a control that lies over a widget drawing the tile, and how far it reaches around it
    'box-control-bg': 'var(--tile-bg)', 'box-control-radius': 'var(--shape-md)', 'box-control-spread': 'var(--space-4)',
    // box: the bar with the name and the real state under what a widget draws, the least room over it for that, and its upper edge
    'box-bar-room': '56px', 'box-bar-gap': 'var(--space-8)', 'box-bar-line-width': '1px', 'box-bar-line': 'var(--c-outline-variant)',
    // value text: a greeting of one's own, the most lines of a title or a hero with values, the field that colours the values, its list to fill in from, and the wide window around it
    'header-greeting-lines': '2', 'header-greeting-line': '1.3', 'header-greeting-bleed': '.16em',
    'section-title-lines': '2', 'hero-title-lines': '2', 'hero-line-lines': '3',
    'field-value-bg': 'color-mix(in srgb, var(--c-primary) 14%, transparent)', 'field-value-radius': '4px',
    'field-list-width': '340px', 'field-list-row-height': '48px', 'field-list-radius': 'var(--shape-md)', 'field-list-bg': 'var(--c-surface-container)',
    'field-list-selected-bg': 'var(--c-secondary-container)', 'field-list-selected-fg': 'var(--c-on-secondary-container)',
    'dialog-wide-width': '672px',
    // pop-ups: a section, a whole dashboard or a room in a window
    'popup-max-width': '900px', 'popup-board-max-width': '1200px', 'popup-sheet-max-height': '90dvh', 'popup-panel-height': '60dvh',
    'popup-scrim': 'color-mix(in srgb, var(--c-scrim) 36%, transparent)',
    'popup-edge': 'var(--c-outline-variant)', 'popup-edge-width': '1px',
    // swiping: the name of the next dashboard
    'swipe-label-bg': 'var(--c-surface-container-highest)', 'swipe-label-fg': 'var(--c-primary)',

    // files: the photo behind the page with the veil over it, how strong that may be in percent, the window with the files of the house, and what they take
    'page-photo': 'none', 'page-veil': 'auto', 'photo-veil-margin': '4', 'photo-veil-max': '90',
    'veil-hatch': 'repeating-linear-gradient(135deg, var(--c-on-surface-variant) 0 2px, transparent 2px 8px)', 'veil-hatch-edge': 'repeating-linear-gradient(135deg, transparent 0 2px, color-mix(in srgb, var(--c-surface) 65%, transparent) 2px 3px, transparent 3px 8px)', 'veil-line': 'var(--c-on-surface)', 'veil-line-width': '2px',
    'files-card-min': '160px', 'files-thumb-height': '120px', 'files-row-thumb': '64px', 'files-photo-height': '220px',
    'files-badge-bg': 'color-mix(in srgb, var(--c-scrim) 68%, transparent)', 'files-badge-fg': '#ffffff',
    'files-bar-height': '12px', 'files-bar-track': 'var(--c-surface-container-highest)',
    'files-bar-photo': 'var(--c-primary)', 'files-bar-font': 'var(--c-tertiary)', 'files-bar-icon': 'var(--c-secondary)',
    'files-specimen-size': '44px', 'files-seed-height': '72px',
    'files-add-size': '64px', 'files-add-bg': 'var(--c-primary-container)', 'files-add-fg': 'var(--c-on-primary-container)',

    // photos: the photo that is chosen with the point that stays in view, an album, the photo of a device that is off, and how much stronger than measured the veil on the card of a room is
    'photo-preview-radius': 'var(--shape-lg)', 'photo-preview-height': '240px',
    'photo-focus-size': '48px', 'photo-focus-ring': '4px', 'photo-focus-fg': '#ffffff', 'photo-focus-edge': 'color-mix(in srgb, #000000 55%, transparent)',
    'album-thumb-size': '88px', 'album-thumb-radius': 'var(--shape-md)', 'tile-picture-off': '.72', 'photo-card-margin': '3',

    // over a photo behind the page: the small ground under a text that lies straight on it, the hairline around that and around the panes of glass, the one around what is on, the line around an alarm, and the one between something and the ring of the focus around it
    'photo-text-bg': 'transparent', 'photo-edge': 'transparent', 'photo-edge-width': '0px', 'photo-on-edge': 'transparent', 'photo-on-edge-width': '0px', 'photo-alert-edge': 'transparent', 'photo-alert-edge-width': '0px', 'photo-ring-bg': 'transparent',
    'photo-control-ground': 'initial', 'photo-control-fill': 'initial', 'photo-control-edge': 'transparent', 'photo-stale-opacity': 'initial', 'photo-stale-part': 'initial', 'photo-slider-opacity': 'initial', 'photo-full-bg': 'initial',

    // lists and stores: the lines of a list, one that is new or suggested, its mark, and the button that adds
    'list-row-height': '48px', 'list-row-height-wall': '56px', 'list-rule': 'var(--c-outline-variant)', 'list-rule-width': '1px',
    'list-fresh-row-bg': 'color-mix(in srgb, var(--c-primary) 12%, transparent)', 'list-fresh-bg': 'var(--c-primary-container)', 'list-fresh-fg': 'var(--c-on-primary-container)',
    'list-add-bg': 'var(--c-primary)', 'list-add-fg': 'var(--c-on-primary)', 'list-hint-fg': 'var(--field-label-fg)', 'list-clear-fg': 'var(--button-text-fg)',

    // the cards to choose fonts, icons, shapes and motion from: the line that shows a font, a shape, and the line a motion follows
    'style-card-min': '136px', 'style-sample-size': '22px', 'style-shape-size': '56px', 'style-graph-height': '44px', 'style-graph-stroke': '3px',

    // templates: the sizes of what stands on a tile, in steps; the dial, whose smallest leaves room for a finger beside its knob; and the track of a ring that is off and one that is on
    'block-text-s': 'var(--type-label-s-size)', 'block-text-m': 'var(--type-label-m-size)', 'block-text-l': 'var(--type-title-size)', 'block-text-xl': 'var(--type-value-size)',
    'block-gap-s': 'var(--space-4)', 'block-gap-m': 'var(--space-12)', 'block-gap-l': 'var(--space-20)',
    'block-icon-s': 'var(--icon-s)', 'block-icon-m': 'var(--icon-l)', 'block-icon-l': '32px', 'block-icon-xl': '48px',
    'dial-size-s': '56px', 'dial-size-m': '72px', 'dial-size-l': '84px', 'dial-size-xl': '132px',
    'dial-track': '6px', 'dial-knob': '14px', 'ring-stroke': '6px', 'dial-track-off': 'var(--c-outline)', 'dial-track-on': 'color-mix(in srgb, var(--tile-on-fg) 64%, transparent)',
    'block-bar-height': '8px', 'block-chip-height': '28px', 'block-chart-height': '36px', 'block-chart-line': '2px', 'block-chart-dot': '8px', 'block-image-radius': 'var(--shape-md)',
    // the colours a block can choose, each a pair that reads: letters and lines on the tile, and a pill with what stands on it; then the same on a tile that is on
    'block-auto-fg': 'currentColor', 'block-auto-fill': 'var(--c-surface)', 'block-auto-on-fill': 'var(--c-on-surface)',
    'block-primary-fg': 'var(--c-primary)', 'block-primary-fill': 'var(--c-primary)', 'block-primary-on-fill': 'var(--c-on-primary)',
    'block-secondary-fg': 'var(--c-secondary)', 'block-secondary-fill': 'var(--c-secondary-container)', 'block-secondary-on-fill': 'var(--c-on-secondary-container)',
    'block-tertiary-fg': 'var(--c-tertiary)', 'block-tertiary-fill': 'var(--c-tertiary-container)', 'block-tertiary-on-fill': 'var(--c-on-tertiary-container)',
    'block-surface-fg': 'var(--c-on-surface)', 'block-surface-fill': 'var(--c-surface)', 'block-surface-on-fill': 'var(--c-on-surface)',
    'block-muted-fg': 'var(--c-on-surface-variant)', 'block-muted-fill': 'var(--tile-cell-bg)', 'block-muted-on-fill': 'var(--c-on-surface-variant)',
    'block-on-auto-fg': 'var(--tile-on-fg)', 'block-on-auto-fill': 'color-mix(in srgb, var(--tile-on-fg) 12%, transparent)', 'block-on-auto-on-fill': 'var(--tile-on-fg)',
    'block-on-primary-fg': 'var(--tile-on-fg)', 'block-on-primary-fill': 'var(--tile-icon-on-bg)', 'block-on-primary-on-fill': 'var(--tile-icon-on-fg)',
    'block-on-secondary-fg': 'var(--tile-on-fg)', 'block-on-secondary-fill': 'var(--block-secondary-fill)', 'block-on-secondary-on-fill': 'var(--block-secondary-on-fill)',
    'block-on-tertiary-fg': 'var(--tile-on-fg)', 'block-on-tertiary-fill': 'var(--block-tertiary-fill)', 'block-on-tertiary-on-fill': 'var(--block-tertiary-on-fill)',
    'block-on-surface-fg': 'var(--tile-on-fg)', 'block-on-surface-fill': 'var(--block-surface-fill)', 'block-on-surface-on-fill': 'var(--block-surface-on-fill)',
    // no tile-cell-bg here: where a theme lets that be seen through, the strong colour of a tile that is on would take the letters with it
    'block-on-muted-fg': 'var(--tile-on-fg)', 'block-on-muted-fill': 'var(--c-surface)', 'block-on-muted-on-fill': 'var(--c-on-surface-variant)',

    // style packs: the picture of a dashboard with one, and the marks of what is always safe and of what asks first; and the colour of a moment that a value follows
    'pack-preview-height': '128px', 'pack-mark-ask-bg': 'var(--c-warn-container)', 'pack-mark-ask-fg': 'var(--c-on-warn-container)',
    'pack-mark-safe-bg': 'var(--c-secondary-container)', 'pack-mark-safe-fg': 'var(--c-on-secondary-container)', 'live-swatch-size': '28px',

    // floor plans: the floor, a room with its line, the outer wall and what stands in a room; how thick each line is, and one in dashes
    'plan-floor': 'var(--c-surface-container-low)', 'plan-room': 'var(--c-surface-container-highest)', 'plan-line': 'var(--c-outline-variant)', 'plan-wall': 'var(--c-outline)',
    'plan-item': 'color-mix(in srgb, var(--c-outline) 62%, transparent)',
    'plan-wall-width': '4.5px', 'plan-line-width': '3px', 'plan-item-width': '2.5px', 'plan-dash': '12px 8px', 'plan-radius': 'var(--shape-lg)',
    // the dot of a light with a ring around it while it is on, and inside that ring an edge in the colour of the room: of the two lines one always stands out on the glow; a device with an icon, and a strip of lights
    'plan-dot': '22px', 'plan-dot-small': '16px', 'plan-dot-large': '30px', 'plan-dot-ring': '3px', 'plan-dot-edge': '2px', 'plan-ring': 'var(--c-on-surface)',
    'plan-icon': '36px', 'plan-icon-small': '28px', 'plan-icon-large': '48px', 'plan-strip': '6px',
    // the letters on a plan, with the plate behind a name and the pill of a value, and how wide a pill can be also where half of the plan is less
    'plan-name-size': 'var(--type-body-s-size)', 'plan-room-name-size': 'var(--type-label-l-size)',
    'plan-plate': 'color-mix(in srgb, var(--plan-room) 88%, transparent)', 'plan-pill-bg': 'var(--c-surface-container-lowest)', 'plan-pill-line': 'var(--c-outline-variant)', 'plan-pill-width': '168px',
    // the glow of a light that is fully on, stronger where it is dark, for warm and for cool white; how much of the floor lies over a photo that is dimmed in the dark; a door or window that is open; motion that was just seen; and how high a plan may be outside a panel
    'plan-glow-radius': '160px', 'plan-glow-strength': '.7', 'plan-glow-strength-dark': '.85', 'plan-glow-warm': '#ffb74d', 'plan-glow-cool': '#cfe3ff', 'plan-ground-dim': '72%',
    'plan-open': 'var(--c-primary)', 'plan-pulse': '2.4s ease-out', 'plan-height': '64dvh', 'plan-height-phone': '70dvh',
    // the real state of a lock or a door, with an icon and letters as large as on a tile (`box-state-icon`, `box-state-size`) whatever the size of the point, the red mark of an alarm with its ring and the line to its label, and the lines that help while editing
    'plan-real-bg': 'var(--c-surface-container-lowest)', 'plan-real-fg': 'var(--c-on-surface)',
    'plan-alarm-mark': '16px', 'plan-alarm-ring': '3px', 'plan-alarm-line': '2px', 'plan-guide': 'var(--c-primary)',
    // the area of something that is on or open, how strong the weakest and the strongest light is in one, and the edge of one that cannot be reached
    'plan-area-on': 'color-mix(in srgb, var(--plan-open) 32%, transparent)', 'plan-area-least': '.16', 'plan-area-most': '.62', 'plan-area-away-width': '2px',
    // while drawing: the line of a shape that is not finished, a corner to take hold of and the cross where the next one comes
    'plan-pen-line': 'var(--c-primary)', 'plan-pen-width': '2px', 'plan-corner-size': '14px', 'plan-corner-bg': 'var(--c-surface)', 'plan-cross-size': '28px',
  },
};
