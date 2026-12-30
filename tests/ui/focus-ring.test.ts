// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import '../../src/ui/tiles/index';
import '../../src/ui/tiles/app-widget';
import '../../src/ui/tiles/own-widget';
import '../../src/ui/screens/dashboard-screen';
import '../../src/ui/screens/room-card';
import { DeviceTileElement, freeTileStyles } from '../../src/ui/tiles/tile-base';

const cssOf = (part: unknown): string =>
  [(part as { styles?: unknown }).styles].flat(Infinity as 1).map((sheet) => (sheet as { cssText?: string })?.cssText ?? '').join('\n').replace(/\/\*.*?\*\//gs, '').replace(/\s+/g, ' ');
const of = (tag: string): string => cssOf(customElements.get(tag));

const LINE = '0 0 0 var(--focus-offset) var(--photo-ring-bg)';
const inset = (name: string): string => `inset 0 0 0 var(--${name}-width) var(--${name})`;
const TILE = `${inset('tile-outline')}, ${LINE}`;
const EDITED = `inset 0 0 0 var(--edit-ring-width) var(--edit-tile-ring), ${LINE}`;

/** What can lie straight on a photo and take the focus: the line that then lies between it and the ring, beside the lines it has anyway. */
const RINGS: readonly (readonly [part: string, css: string, selector: string, shadow: string])[] = [
  ['a tile', cssOf(DeviceTileElement), '.tile:has(.face:focus-visible)', TILE],
  ['a tile with an alarm or a warning', cssOf(DeviceTileElement), ':host(:is([state="danger"], [state="warn"])) .tile:has(.face:focus-visible)', `${TILE} !important`],
  ['a tile while editing', cssOf(DeviceTileElement), ':host([editing]) .tile:has(.face:focus-visible)', EDITED],
  // the box of a tile in a shape has no lines of its own: those would go around the box and not around the shape
  ['a tile in a shape', cssOf({ styles: freeTileStyles }), ':host .tile.free.shaped:has(.face:focus-visible)', LINE],
  ['a tile in a shape with a warning', cssOf({ styles: freeTileStyles }), ':host([state="warn"]) .tile.free.shaped:has(.face:focus-visible)', `${LINE} !important`],
  ['a flow', of('mh-flow-tile'), 'button:not(.face):focus-visible', TILE],
  ['a flow with an inside of its own', of('mh-flow-tile'), '.free:has(> .face:focus-visible)', TILE],
  ['a flow while editing', of('mh-flow-tile'), ':host([editing]) :is(button:not(.face):focus-visible, .free:has(> .face:focus-visible))', EDITED],
  ['a widget with one button over it', of('mh-widget-tile'), 'button.open:focus-visible', LINE],
  ['a widget with a page of its own', of('mh-widget-tile'), '.own:focus-visible', TILE],
  ['a widget of an app on the Homey, while editing', of('mh-app-widget'), '.cover:focus-visible', LINE],
  ['a widget of the house, while editing', of('mh-own-widget'), '.cover:focus-visible', LINE],
  ['a chart', of('mh-chart-face'), 'button.open:focus-visible', LINE],
  ['a chip', of('mh-chip'), 'button.chip:focus-visible', `${inset('photo-edge')}, ${LINE}`],
  ['a button of the rail', of('mh-rail'), 'button:focus-visible', LINE],
  ['the button for a new dashboard, that has a small ground of its own over a photo', of('mh-rail'), ':host([over-photo]) .new:focus-visible', `${inset('photo-edge')}, ${LINE}`],
  ['the menu of a section', of('mh-section-menu'), '.trigger:focus-visible', LINE],
  ['the grip of a section', of('mh-section'), '.grip:focus-visible', LINE],
  ['the button that shows a plan as a list', of('mh-section'), '.as:focus-visible', LINE],
  ['a button to zoom in on a plan', of('mh-plan-section'), '.zooms button:focus-visible', LINE],
  ['the lock out of kiosk mode in the rail', of('mh-kiosk-lock'), ":host([bar='rail']) button:focus-visible", LINE],
  ['a place to add something', of('mh-section'), '.add-slot:focus-visible', LINE],
  ['the card of a room', of('mh-room-card'), '.card:has(.face:focus-visible)', `${inset('photo-edge')}, ${LINE}`],
  ['a button, such as the one back from a room', of('mh-button'), 'button:focus-visible', LINE],
  ['a switch', of('mh-switch'), '[role="switch"]:focus-visible', `inset 0 0 0 var(--switch-outline-width) var(--switch-off-outline), ${LINE}`],
  ['a switch that is on', of('mh-switch'), '[aria-checked="true"]:focus-visible', `inset 0 0 0 var(--switch-outline-width) var(--switch-on-bg), ${LINE}`],
];

test.each(RINGS)('%s keeps a line of its own between it and the ring of the focus, for a photo that can lie there', (_part, css, selector, shadow) => {
  const rules = css.split('}').map((rule) => rule.split('{')).filter(([own]) => own?.trim() === selector).map(([, body]) => body!.trim());
  expect(rules.some((body) => body.includes(`box-shadow: ${shadow};`))).toBe(true);
});

test('such a line comes after what the same thing has without the focus, that weighs as much', () => {
  const css = cssOf(DeviceTileElement);
  const at = (rule: string): number => css.indexOf(rule);
  expect(at(':host([state="on"]) .tile {')).toBeGreaterThan(-1);
  expect(at('.tile:has(.face:focus-visible) { outline:')).toBeGreaterThan(at(':host([state="on"]) .tile {'));
  const free = cssOf({ styles: freeTileStyles });
  for (const own of [':host .tile.free.shaped', ':host([state="warn"]) .tile.free.shaped']) expect([own, free.indexOf(`${own}:has(.face:focus-visible) {`) > free.indexOf(`${own} {`)]).toEqual([own, true]);
  const rail = of('mh-rail');
  expect(rail.indexOf(':host([over-photo]) .new:focus-visible {')).toBeGreaterThan(rail.indexOf(':host([over-photo]) :is(.boards, .new, .tools) {'));
  const card = of('mh-room-card');
  expect(card.indexOf('.card:has(.face:focus-visible) {')).toBeGreaterThan(card.indexOf(':host([lit]) .card {'));
});

test('where a dragged thing would land, and how far a section reaches while arranging, has a second line in the colour of the page beside it: over a photo one of the two always stands out', () => {
  const BESIDE = '0 0 0 var(--edit-ring-width) var(--photo-ring-bg)';
  const said = (css: string, selector: string): string => css.split('}').map((rule) => rule.split('{')).filter(([own]) => own?.trim() === selector).map(([, body]) => body!.trim()).join(' ');
  for (const tag of ['mh-section', 'mh-dashboard']) expect([tag, said(of(tag), '.placeholder')]).toEqual([tag, expect.stringContaining(`box-shadow: inset 0 0 0 var(--edit-ring-width) var(--drop-border), ${BESIDE};`)]);
  const section = of('mh-section'), framed = ':host([over-photo]:not([folded]):is([editing], [unfolded])) section:not(.pictured), :host([over-photo]:is([frameless][editing], [unfolded])) section.pictured';
  expect(said(section, framed)).toBe(`box-shadow: ${BESIDE};`);
  // it weighs as much as the rule that takes the frame away over a photo, and comes after it
  expect(section.indexOf(`${framed} {`)).toBeGreaterThan(section.indexOf(':host([over-photo]:not([folded])) section:not(.pictured) {'));
});

test('the slider of a lamp that is off fades, but over a photo not while the keyboard is on it: the ring would fade with it', () => {
  const slider = of('mh-slider');
  expect(slider).toContain(':host([dimmed]:not([disabled])) .slider:focus-visible { opacity: var(--photo-slider-opacity, var(--slider-off-opacity)); }');
});
