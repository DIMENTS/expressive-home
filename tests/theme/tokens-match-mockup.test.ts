import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { PROTECTED_NAMES } from '../../src/theme/bases';
import { computeTokens } from '../../src/theme/engine';
import { rustigExpressive } from '../../src/theme/rustig-expressive';

const css = readFileSync('docs/design/tokens.css', 'utf8');
const norm = (v: string) => v.replace(/\s+/g, ' ').trim().toLowerCase();

/** All custom-property declarations of the blocks whose selector list contains `selector`. */
function declarations(source: string, selector: string): Map<string, string> {
  const found = new Map<string, string>();
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const block of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = block[1]!.split(',').map((s) => s.trim());
    if (!selectors.includes(selector)) continue;
    for (const declaration of block[2]!.split(';')) {
      const colon = declaration.indexOf(':');
      if (colon < 0) continue;
      const name = declaration.slice(0, colon).trim();
      if (name.startsWith('--')) found.set(name, declaration.slice(colon + 1).trim());
    }
  }
  return found;
}

test.each([
  ['light and comfortable', ':root', { seed: '#3b6939', mode: 'light', density: 'comfortable' }],
  ['dark', ':root[data-mode="dark"]', { seed: '#3b6939', mode: 'dark', density: 'comfortable' }],
  ['compact', ':root[data-density="compact"]', { seed: '#3b6939', mode: 'light', density: 'compact' }],
  ['phone', ':root[data-density="phone"]', { seed: '#3b6939', mode: 'light', density: 'phone' }],
] as const)('every token the mockup declares comes out of the engine: %s', (_name, selector, settings) => {
  const tokens = computeTokens(rustigExpressive, settings, false);
  const declared = declarations(css, selector);
  expect(declared.size).toBeGreaterThan(8);
  for (const [name, value] of declared) expect([name, norm(tokens[name] ?? '')]).toEqual([name, norm(value)]);
});

test('every value the theme adds is declared in the mockup too, so the two never drift apart', () => {
  const declared = new Set([...declarations(css, ':root').keys(), ...declarations(css, ':root[data-density="compact"]').keys()]);
  const names = [
    ...Object.keys(rustigExpressive.system), ...Object.keys(rustigExpressive.density.comfortable), ...Object.keys(rustigExpressive.components),
  ].map((name) => `--${name}`);
  expect(names.filter((name) => !declared.has(name))).toEqual([]);
});

test('flexible layout tokens exist in the theme, stay protected where layered, and match tokens.css', () => {
  expect(rustigExpressive.system['layer-tile-resize']).toBe('3');
  expect(PROTECTED_NAMES).toContain('--layer-tile-resize');
  const expected: Record<string, string> = {
    'page-wide-max-width': '1800px',
    'hero-narrow-number-size': '56px',
    'section-frameless-pad': '4px 0',
    'tile-frameless-bg': 'var(--section-bg)',
    'tile-frameless-inner-bg': 'var(--page-bg)',
    'resize-handle-size': '16px',
    'resize-handle-inset': '6px',
    'resize-handle-stroke': '2px',
    'resize-badge-pad': '2px 8px',
    'widget-note-tall-lines': '8',
    'widget-note-extra-lines': '14',
  };
  for (const [name, value] of Object.entries(expected)) {
    expect(rustigExpressive.components[name], name).toBe(value);
  }
});

const full = (names: Iterable<string>): string[] => [...names].map((name) => `--${name}`);
const layer = (name: string): number => Number(rustigExpressive.system[`layer-${name}`] ?? Number.NaN);

test('the values of pop-ups are in the theme and in tokens.css, and no theme may set them', () => {
  const system = { 'layer-popup-scrim': '50', 'layer-popup': '51' };
  const components = {
    'popup-max-width': '900px', 'popup-board-max-width': '1200px', 'popup-sheet-max-height': '90dvh', 'popup-panel-height': '60dvh',
    'popup-scrim': 'color-mix(in srgb, var(--c-scrim) 36%, transparent)',
    'popup-edge': 'var(--c-outline-variant)', 'popup-edge-width': '1px',
  };
  expect(rustigExpressive.system).toMatchObject(system);
  expect(rustigExpressive.components).toMatchObject(components);
  const declared = declarations(css, ':root');
  for (const [name, value] of Object.entries({ ...system, ...components })) {
    expect([name, norm(declared.get(`--${name}`) ?? '')]).toEqual([name, norm(value)]);
    expect(PROTECTED_NAMES).toContain(`--${name}`);
  }
  // behind a pop-up it is as dark as behind every other window
  expect(components['popup-scrim']).toBe(rustigExpressive.system['scrim']);
});

test('a pop-up lies over the bar and under every other window, the swipe tip between the bar and a pop-up', () => {
  expect(layer('popup-scrim')).toBeGreaterThan(layer('nav-bar'));
  expect(layer('popup')).toBeGreaterThan(layer('popup-scrim'));
  expect(layer('popup')).toBeLessThan(layer('sheet-scrim'));
  expect(layer('swipe-tip')).toBeGreaterThan(layer('nav-bar'));
  expect(layer('swipe-tip')).toBeLessThan(layer('popup-scrim'));
  expect(rustigExpressive.system['layer-swipe-tip']).toBe('36');
});

test('the layers of a free tile are in order: what CSS draws, the tile that is tapped, the controls, the real state', () => {
  expect(['box-inside', 'box-hit', 'box-controls', 'box-top'].map(layer)).toEqual([0, 1, 2, 3]);
  // behind everything on the page
  expect(layer('page-backdrop')).toBe(-1);
});

test('the values of a free box: only the place of the real state may be set by a theme', () => {
  expect(rustigExpressive.system).toMatchObject({ 'font-family-safe': 'var(--font-family)' });
  const box = {
    'box-state-inset': '0%', 'box-state-bg': 'var(--c-surface)', 'box-state-fg': 'var(--c-on-surface)',
    'box-state-pad': '2px 8px', 'box-state-gap': 'var(--space-4)', 'box-state-radius': 'var(--shape-full)',
    'box-warn-width': '2px', 'box-warn-color': 'var(--tile-icon-warn-bg)', 'box-veil-bg': 'color-mix(in srgb, var(--c-surface) 72%, transparent)',
    'box-outline-width': '1px', 'box-outline-color': 'var(--c-primary)',
    'box-control-bg': 'var(--tile-bg)', 'box-control-radius': 'var(--shape-md)', 'box-control-spread': 'var(--space-4)',
    'box-bar-room': '56px', 'box-bar-gap': 'var(--space-8)', 'box-bar-line-width': '1px', 'box-bar-line': 'var(--c-outline-variant)',
  };
  expect(rustigExpressive.components).toMatchObject(box);
  expect(Object.keys(rustigExpressive.components).filter((name) => name.startsWith('box-')).sort()).toEqual(Object.keys(box).sort());
  const names = full(Object.keys(box));
  expect(names.filter((name) => !PROTECTED_NAMES.includes(name))).toEqual(['--box-state-inset']);
  expect(PROTECTED_NAMES).toContain('--font-family-safe');
});

test('what the size of the real state and the room for it are made of is worked out once, for the page: own CSS lower down cannot make it smaller', () => {
  const sizes = {
    'box-state-size': 'max(12px, var(--type-body-s-size))', 'box-state-small-size': 'max(12px, var(--type-label-s-size))', 'box-state-line': '1.35',
    'box-state-weight': 'var(--weight-medium)', 'box-state-face': 'var(--tile-wide-face-basis)', 'box-state-value': 'var(--tile-value-small)', 'box-state-icon': 'max(16px, var(--icon-xs))', 'box-state-bleed': '2px',
  };
  // among what is not declared again for a section with a colour of its own
  expect(rustigExpressive.system).toMatchObject(sizes);
  expect(full(Object.keys(sizes)).filter((name) => !PROTECTED_NAMES.includes(name))).toEqual([]);
});

test('the values of texts with values in them and of swiping', () => {
  expect(rustigExpressive.components).toMatchObject({
    'header-greeting-lines': '2', 'header-greeting-line': '1.3', 'header-greeting-bleed': '.16em', 'dialog-wide-width': '672px',
    'section-title-lines': '2', 'hero-title-lines': '2', 'hero-line-lines': '3',
    'field-value-bg': 'color-mix(in srgb, var(--c-primary) 14%, transparent)', 'field-value-radius': '4px',
    'field-list-width': '340px', 'field-list-row-height': '48px', 'field-list-radius': 'var(--shape-md)', 'field-list-bg': 'var(--c-surface-container)',
    'field-list-selected-bg': 'var(--c-secondary-container)', 'field-list-selected-fg': 'var(--c-on-secondary-container)',
    'swipe-label-bg': 'var(--c-surface-container-highest)', 'swipe-label-fg': 'var(--c-primary)',
  });
});

/** That these are in the theme and in tokens.css with just this text. */
function declaredAs(layer: Readonly<Record<string, string>>, values: Readonly<Record<string, string>>): void {
  expect(layer).toMatchObject(values);
  const declared = declarations(css, ':root');
  for (const [name, value] of Object.entries(values)) expect([name, norm(declared.get(`--${name}`) ?? '')]).toEqual([name, norm(value)]);
}
const settable = (names: Iterable<string>): string[] => full(names).filter((name) => !PROTECTED_NAMES.includes(name));

test('the photo behind the page and its veil are the only two of the values of files that a theme sets', () => {
  const values = {
    'page-photo': 'none', 'page-veil': 'auto',
    'photo-veil-margin': '4', 'photo-veil-max': '90',
    'veil-hatch': 'repeating-linear-gradient(135deg, var(--c-on-surface-variant) 0 2px, transparent 2px 8px)', 'veil-line': 'var(--c-on-surface)', 'veil-line-width': '2px',
    'veil-hatch-edge': 'repeating-linear-gradient(135deg, transparent 0 2px, color-mix(in srgb, var(--c-surface) 65%, transparent) 2px 3px, transparent 3px 8px)',
    'files-card-min': '160px', 'files-thumb-height': '120px', 'files-row-thumb': '64px', 'files-photo-height': '220px',
    'files-badge-bg': 'color-mix(in srgb, var(--c-scrim) 68%, transparent)', 'files-badge-fg': '#ffffff',
    'files-bar-height': '12px', 'files-bar-track': 'var(--c-surface-container-highest)',
    'files-bar-photo': 'var(--c-primary)', 'files-bar-font': 'var(--c-tertiary)', 'files-bar-icon': 'var(--c-secondary)',
    'files-specimen-size': '44px', 'files-seed-height': '72px',
    'files-add-size': '64px', 'files-add-bg': 'var(--c-primary-container)', 'files-add-fg': 'var(--c-on-primary-container)',
  };
  declaredAs(rustigExpressive.components, values);
  expect(settable(Object.keys(values))).toEqual(['--page-photo', '--page-veil']);
});

test('the values of photos on the dashboard and of the photo frame are the dashboard’s own', () => {
  const components = {
    'photo-preview-radius': 'var(--shape-lg)', 'photo-preview-height': '240px',
    'photo-focus-size': '48px', 'photo-focus-ring': '4px', 'photo-focus-fg': '#ffffff', 'photo-focus-edge': 'color-mix(in srgb, #000000 55%, transparent)',
    'album-thumb-size': '88px', 'album-thumb-radius': 'var(--shape-md)', 'tile-picture-off': '.72', 'photo-card-margin': '3',
  };
  const system = {
    'frame-bg': '#000000', 'frame-fg': '#ffffff', 'frame-shade': '#000000',
    'frame-fg-dark': '#1a1c19', 'frame-glow': '#ffffff', 'frame-glow-most': '.2',
    'frame-shade-fade': '.65', 'frame-shade-fade-least': '220', 'frame-shade-fade-most': '400', 'frame-shade-wide': '2', 'frame-inside': '24', 'frame-beside': '8', 'frame-clock-scale': '.3', 'frame-number-scale': '.36',
    'frame-text': '24', 'frame-name': '19', 'frame-attention-width': '440',
    'frame-crossfade': '1200ms linear', 'frame-letters-turn': '1200ms cubic-bezier(.85, 0, .15, 1)', 'frame-alarm-veil': '.88',
  };
  declaredAs(rustigExpressive.components, components);
  // the photo frame has the whole screen: nothing of it follows the colour of a section
  declaredAs(rustigExpressive.system, system);
  expect(settable([...Object.keys(components), ...Object.keys(system)])).toEqual([]);
});

test('a theme sets the lines, what is new and the button of a list; how high a line is stays as large as a finger', () => {
  const own = { 'list-row-height': '48px', 'list-row-height-wall': '56px' };
  const free = {
    'list-rule': 'var(--c-outline-variant)', 'list-rule-width': '1px', 'list-fresh-row-bg': 'color-mix(in srgb, var(--c-primary) 12%, transparent)',
    'list-fresh-bg': 'var(--c-primary-container)', 'list-fresh-fg': 'var(--c-on-primary-container)', 'list-add-bg': 'var(--c-primary)', 'list-add-fg': 'var(--c-on-primary)',
  };
  declaredAs(rustigExpressive.components, { ...own, ...free });
  expect(settable([...Object.keys(own), ...Object.keys(free)])).toEqual(full(Object.keys(free)));
});

test('a small menu lies over the window it is opened in and under a notice', () => {
  expect(layer('float-menu')).toBeGreaterThan(layer('sheet'));
  expect(layer('float-menu')).toBeLessThan(layer('snackbar'));
  declaredAs(rustigExpressive.system, { 'layer-float-menu': '62' });
  expect(PROTECTED_NAMES).toContain('--layer-float-menu');
});

test('a tile with a menu of its own keeps the room of a finger beside its name, and a living colour changes slowly: no theme sets either', () => {
  declaredAs(rustigExpressive.components, { 'tile-more-room': '48px' });
  declaredAs(rustigExpressive.system, { 'motion-live': '1.2s cubic-bezier(.4,0,.2,1)' });
  expect(rustigExpressive.components['tile-more-room']).toBe(rustigExpressive.system['target-min']);
  expect(settable(['tile-more-room', 'motion-live'])).toEqual([]);
});

test('fonts and shapes: nothing chosen draws what was drawn, and only the font of headings is for a theme to set', () => {
  const letters = { 'font-display': 'initial', 'font-family-control': 'initial' };
  const shapes = { 'shape-icon-off': 'var(--shape-circle)', 'shape-icon-on': 'var(--shape-cookie)', 'shape-icon-still': 'var(--shape-circle)' };
  const cards = { 'style-card-min': '136px', 'style-sample-size': '22px', 'style-shape-size': '56px', 'style-graph-height': '44px', 'style-graph-stroke': '3px' };
  // worked out once for the page: a section with a colour of its own does not declare them again
  declaredAs(rustigExpressive.system, { ...letters, ...shapes });
  declaredAs(rustigExpressive.components, cards);
  expect(settable([...Object.keys(letters), ...Object.keys(shapes), ...Object.keys(cards)])).toEqual(['--font-display', ...full(Object.keys(cards))]);
  // what is always the dashboard’s own keeps following the font of the text
  declaredAs(rustigExpressive.system, { 'font-family-safe': 'var(--font-family)' });
});

test('the sizes, the dial and the colours of the blocks of a template are declared once, and a theme may set them', () => {
  const sizes = {
    'block-text-s': 'var(--type-label-s-size)', 'block-text-m': 'var(--type-label-m-size)', 'block-text-l': 'var(--type-title-size)', 'block-text-xl': 'var(--type-value-size)',
    'block-gap-s': 'var(--space-4)', 'block-gap-m': 'var(--space-12)', 'block-gap-l': 'var(--space-20)',
    'block-icon-s': 'var(--icon-s)', 'block-icon-m': 'var(--icon-l)', 'block-icon-l': '32px', 'block-icon-xl': '48px',
    'dial-size-s': '56px', 'dial-size-m': '72px', 'dial-size-l': '84px', 'dial-size-xl': '132px',
    'dial-track': '6px', 'dial-knob': '14px', 'ring-stroke': '6px', 'dial-track-off': 'var(--c-outline)', 'dial-track-on': 'color-mix(in srgb, var(--tile-on-fg) 64%, transparent)',
    'block-bar-height': '8px', 'block-chip-height': '28px', 'block-chart-height': '36px', 'block-chart-line': '2px', 'block-chart-dot': '8px', 'block-image-radius': 'var(--shape-md)',
  };
  const colours = {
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
    'block-on-muted-fg': 'var(--tile-on-fg)', 'block-on-muted-fill': 'var(--c-surface)', 'block-on-muted-on-fill': 'var(--c-on-surface-variant)',
  };
  declaredAs(rustigExpressive.components, { ...sizes, ...colours });
  const names = Object.keys({ ...sizes, ...colours });
  expect(settable(names)).toEqual(full(names));
  expect(Object.keys(rustigExpressive.components).filter((name) => /^(block|dial|ring)-/.test(name))).toEqual(names);
});

test('the rounds of an icon that moves, the window of a style pack and the colour of a value that follows the home are the dashboard’s own', () => {
  const rounds = { 'living-turn': '2.4s', 'living-roll': '1.8s', 'living-pulse': '1.6s', 'living-fall': '1.4s' };
  const windows = {
    'pack-preview-height': '128px',
    'pack-mark-ask-bg': 'var(--c-warn-container)', 'pack-mark-ask-fg': 'var(--c-on-warn-container)',
    'pack-mark-safe-bg': 'var(--c-secondary-container)', 'pack-mark-safe-fg': 'var(--c-on-secondary-container)',
    'live-swatch-size': '28px',
  };
  // how faint a part may get: it is always still there
  const faint = { 'living-dim': '.4' };
  declaredAs(rustigExpressive.system, { ...rounds, ...faint });
  declaredAs(rustigExpressive.components, windows);
  expect(settable([...Object.keys(rounds), ...Object.keys(faint), ...Object.keys(windows)])).toEqual([]);
  // nothing that goes round and round may come near three times a second
  for (const [name, round] of Object.entries(rounds)) expect([name, Number.parseFloat(round) * 1000 > 3 * 334]).toEqual([name, true]);
});

test('the corner button and the alarm of a widget that fills the screen, pointing at a piece, and the workbench: worked out for the whole page, and no theme sets them', () => {
  const values = {
    'corner-button-size': '56px', 'corner-button-gap': '16px', 'corner-button-bg': '#23261f', 'corner-button-fg': '#ffffff',
    'corner-button-ring': '#ffffff', 'corner-button-ring-width': '2px', 'corner-button-icon-size': '24px',
    'corner-menu-width': '280px', 'corner-menu-text-size': '16px', 'corner-menu-small-size': '14px', 'corner-menu-line': '1.4', 'corner-menu-unlisted': '.62',
    'corner-menu-title': '#a1d39a', 'corner-menu-current-bg': '#3b4b38', 'corner-menu-current-fg': '#d5e8ce', 'corner-menu-current-round': '12px',
    'full-alarm-bar-bg': '#93000a', 'full-alarm-bar-fg': '#ffdad6', 'full-alarm-ring': '#de3730', 'full-alarm-ring-width': '6px',
    'full-alarm-dot': '#ff897d', 'full-alarm-dot-size': '16px',
    'full-alarm-text-size': '15px', 'full-alarm-small-size': '14px', 'full-alarm-line': '1.3', 'full-alarm-icon-size': '24px', 'full-alarm-sign-size': '40px',
    'point-at-outline': '2px dashed var(--c-tertiary)', 'point-at-bg': 'var(--c-tertiary)', 'point-at-fg': 'var(--c-on-tertiary)',
    'code-font-size': '14px', 'code-font-size-touch': '16px', 'code-line-height': '20px', 'code-line-height-touch': '24px',
    'code-bg': 'var(--c-surface-container-lowest)', 'code-fg': 'var(--c-on-surface)', 'code-number-fg': 'var(--c-on-surface-variant)',
    'code-word': 'var(--c-primary)', 'code-text': 'var(--c-tertiary)', 'code-comment': 'var(--c-on-surface-variant)', 'code-name': 'var(--c-secondary)',
    'code-mark-bg': 'var(--c-error-container)', 'code-line-bg': 'color-mix(in srgb, var(--c-primary) 10%, transparent)', 'code-wrong': 'var(--c-error)',
    'workbench-split': 'minmax(0, 1fr) minmax(360px, 44%)',
  };
  declaredAs(rustigExpressive.system, values);
  expect(Object.keys(rustigExpressive.system).filter((name) => /^(corner|full-alarm|point-at|code|workbench)-/.test(name))).toEqual(Object.keys(values));
  expect(settable(Object.keys(values))).toEqual([]);
  // the button is at least as large as a finger, and a tablet does not zoom in on letters of 16 or more
  expect(Number.parseFloat(values['corner-button-size'])).toBeGreaterThanOrEqual(Number.parseFloat(rustigExpressive.system['target-min']!));
  expect(Number.parseFloat(values['code-font-size-touch'])).toBeGreaterThanOrEqual(16);
});

test('a theme draws a floor plan as it likes; the real state, the marks of an alarm and the lines of the editor stay the dashboard’s', () => {
  const free = {
    'plan-floor': 'var(--c-surface-container-low)', 'plan-room': 'var(--c-surface-container-highest)', 'plan-line': 'var(--c-outline-variant)', 'plan-wall': 'var(--c-outline)',
    'plan-item': 'color-mix(in srgb, var(--c-outline) 62%, transparent)',
    'plan-wall-width': '4.5px', 'plan-line-width': '3px', 'plan-item-width': '2.5px', 'plan-dash': '12px 8px', 'plan-radius': 'var(--shape-lg)',
    'plan-dot': '22px', 'plan-dot-small': '16px', 'plan-dot-large': '30px', 'plan-dot-ring': '3px', 'plan-dot-edge': '2px', 'plan-ring': 'var(--c-on-surface)',
    'plan-icon': '36px', 'plan-icon-small': '28px', 'plan-icon-large': '48px', 'plan-strip': '6px',
    'plan-name-size': 'var(--type-body-s-size)', 'plan-room-name-size': 'var(--type-label-l-size)',
    'plan-plate': 'color-mix(in srgb, var(--plan-room) 88%, transparent)', 'plan-pill-bg': 'var(--c-surface-container-lowest)', 'plan-pill-line': 'var(--c-outline-variant)', 'plan-pill-width': '168px',
    'plan-glow-radius': '160px', 'plan-glow-strength': '.7', 'plan-glow-strength-dark': '.85', 'plan-glow-warm': '#ffb74d', 'plan-glow-cool': '#cfe3ff', 'plan-ground-dim': '72%',
    'plan-open': 'var(--c-primary)', 'plan-pulse': '2.4s ease-out', 'plan-height': '64dvh', 'plan-height-phone': '70dvh',
    'plan-area-on': 'color-mix(in srgb, var(--plan-open) 32%, transparent)', 'plan-area-least': '.16', 'plan-area-most': '.62', 'plan-area-away-width': '2px',
  };
  const own = {
    'plan-real-bg': 'var(--c-surface-container-lowest)', 'plan-real-fg': 'var(--c-on-surface)',
    'plan-alarm-mark': '16px', 'plan-alarm-ring': '3px', 'plan-alarm-line': '2px', 'plan-guide': 'var(--c-primary)',
    'plan-pen-line': 'var(--c-primary)', 'plan-pen-width': '2px', 'plan-corner-size': '14px', 'plan-corner-bg': 'var(--c-surface)', 'plan-cross-size': '28px',
  };
  declaredAs(rustigExpressive.components, { ...free, ...own });
  expect(Object.keys(rustigExpressive.components).filter((name) => name.startsWith('plan-')).sort()).toEqual(Object.keys({ ...free, ...own }).sort());
  expect(settable(Object.keys(free))).toEqual(full(Object.keys(free)));
  expect(settable(Object.keys(own))).toEqual([]);
});
