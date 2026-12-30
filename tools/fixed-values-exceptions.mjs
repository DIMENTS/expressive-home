// The fixed values the check of tools/fixed-values.mjs lets through on purpose.
// Each one names its file, the declaration exactly as the check reports it, and why it is no design value.

const CIRCLE = 'A circle: 50% is the shape itself, not a size that could change with the theme.';
const FULL_TURN = 'A full turn of a spinning icon is geometry, not a design value.';
const VIEWPORT = 'The size of the screen is a boundary of the layout, not a design value.';

/** @type {{ file: string; declaration: string; reason: string }[]} */
export const EXCEPTIONS = [
  { file: 'src/ui/parts/swatch-group.ts', declaration: 'border-radius: 50%', reason: CIRCLE },
  { file: 'src/ui/parts/switch.ts', declaration: 'border-radius: 50%', reason: CIRCLE },
  { file: 'src/ui/tiles/tile-base.ts', declaration: 'border-radius: 50%', reason: CIRCLE },
  { file: 'src/ui/parts/menu.ts', declaration: 'border-radius: 50%', reason: CIRCLE },
  { file: 'src/ui/screens/rail.ts', declaration: 'border-radius: 50%', reason: CIRCLE },
  { file: 'src/ui/parts/chip.ts', declaration: 'transform: rotate(360deg)', reason: FULL_TURN },
  { file: 'src/ui/parts/loader.ts', declaration: 'transform: rotate(360deg)', reason: FULL_TURN },
  { file: 'src/ui/screens/connect-card.ts', declaration: 'transform: rotate(360deg)', reason: FULL_TURN },
  { file: 'src/ui/icons/living/styles.ts', declaration: 'transform: rotate(360deg)', reason: FULL_TURN },
  { file: 'src/ui/icons/living/styles.ts', declaration: 'transform: rotate(45deg)', reason: 'A sun of eight rays looks the same after an eighth of a turn: geometry, not a design value.' },
  { file: 'src/ui/panels/panel-styles.ts', declaration: 'transform: rotate(90deg)', reason: 'The arrow of an open group turns a quarter: geometry, not a design value.' },
  { file: 'src/ui/panels/device-list.ts', declaration: 'transform: rotate(90deg)', reason: 'The arrow of an open row turns a quarter: geometry, not a design value.' },
  { file: 'src/ui/panels/value-text-field.ts', declaration: 'transform: rotate(90deg)', reason: 'The arrow of an open group turns a quarter: geometry, not a design value.' },
  { file: 'src/ui/parts/fold-row.ts', declaration: 'transform: rotate(180deg)', reason: 'The arrow of an open row turns upside down: geometry, not a design value.' },
  { file: 'src/ui/screens/connect-card.ts', declaration: 'min-height: 100vh', reason: VIEWPORT },
  { file: 'src/ui/onboarding/onboarding.ts', declaration: 'transform: rotate(360deg)', reason: FULL_TURN },
  { file: 'src/ui/onboarding/onboarding.ts', declaration: 'min-height: 100vh', reason: VIEWPORT },
  { file: 'src/ui/screens/rail.ts', declaration: 'height: 100vh', reason: VIEWPORT },
  { file: 'src/ui/parts/dialog.ts', declaration: 'width: min(var(--dialog-width), calc(100vw - var(--space-32)))', reason: VIEWPORT },
  { file: 'src/ui/parts/dialog.ts', declaration: 'max-height: calc(100vh - var(--space-32))', reason: VIEWPORT },
  { file: 'src/ui/parts/sheet.ts', declaration: 'width: min(var(--sheet-width), calc(100vw - 2 * var(--sheet-margin)))', reason: VIEWPORT },
  { file: 'src/ui/parts/snackbar.ts', declaration: 'max-width: min(var(--snackbar-max-width), calc(100vw - var(--space-32)))', reason: VIEWPORT },
  { file: 'src/ui/parts/wall-message.ts', declaration: 'width: min(var(--wall-message-width), calc(100vw - var(--space-32)))', reason: VIEWPORT },
  { file: 'src/ui/parts/wall-camera.ts', declaration: 'width: min(var(--wall-camera-width), calc(100vw - var(--space-32)))', reason: VIEWPORT },
  { file: 'src/ui/parts/wall-camera.ts', declaration: 'max-height: calc(100dvh - var(--space-32))', reason: VIEWPORT },
  { file: 'src/ui/parts/menu.ts', declaration: 'max-width: calc(100vw - var(--space-32))', reason: VIEWPORT },
  { file: 'src/ui/screens/dashboard-screen.ts', declaration: 'min-height: 100dvh', reason: VIEWPORT },
  { file: 'src/ui/parts/outer-layer.ts', declaration: 'opacity: 1 !important', reason: 'Seen whole, whatever own CSS says of it: a lock, not a design value.' },
  { file: 'src/ui/parts/shared-styles.ts', declaration: 'font-family: var(--font-family-safe) !important', reason: 'A real state in the letters of the app, whatever own CSS says of it: a lock, not a design value.' },
  { file: 'src/ui/tiles/tile-base.ts', declaration: 'letter-spacing: normal !important', reason: 'A name in the letters of the dashboard, whatever own CSS says of it: a lock, not a design value.' },
  { file: 'src/ui/tiles/tile-base.ts', declaration: 'z-index: calc(var(--layer-box-inside) - 1)', reason: 'Behind the rest of the same inside: an order of two within one layer, not a layer of the page.' },
  { file: 'src/ui/tiles/widget-drawing.ts', declaration: 'z-index: calc(var(--layer-box-inside) - 1)', reason: 'Behind the rest of the same inside: an order of two within one layer, not a layer of the page.' },
  { file: 'src/ui/screens/hero.ts', declaration: 'z-index: calc(var(--layer-box-inside) - 1)', reason: 'Behind the rest of the same inside: an order of two within one layer, not a layer of the page.' },
  { file: 'src/ui/parts/plan-alarms.ts', declaration: 'rotate: calc(90deg * var(--_quarters))', reason: 'The arrow points to the edge it is at, in quarter turns: geometry, not a design value.' },
  { file: 'src/ui/parts/plan-alarms.ts', declaration: 'max-width: calc(100cqi * var(--_part))', reason: 'A part of the width of the plan itself: geometry, not a design value.' },
  { file: 'src/ui/parts/plan-drawing.ts', declaration: 'rotate: 90deg', reason: 'The photo under a plan on its side turns a quarter, as the drawing over it: geometry, not a design value.' },
  { file: 'src/ui/parts/corner-button.ts', declaration: 'border-radius: 50%', reason: CIRCLE },
  { file: 'src/ui/parts/corner-button.ts', declaration: 'width: min(var(--corner-menu-width), calc(100vw - 2 * var(--corner-button-gap)))', reason: VIEWPORT },
  { file: 'src/ui/parts/corner-button.ts', declaration: 'max-height: calc(100dvh - var(--corner-button-size) - 2 * var(--corner-button-gap) - var(--space-12) - env(safe-area-inset-top) - env(safe-area-inset-bottom))', reason: VIEWPORT },
  { file: 'src/ui/parts/corner-button.ts', declaration: 'z-index: calc(var(--layer-nav-bar) + 1)', reason: 'The open menu over the bar of an alarm: an order of two within one layer, not a layer of the page.' },
  { file: 'src/ui/panels/plan-editor.ts', declaration: 'max-height: calc(100dvh - var(--_top) - var(--space-16))', reason: VIEWPORT },
];
