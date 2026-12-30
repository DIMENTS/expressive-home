// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import '../../src/ui/tiles/index';
import '../../src/ui/screens/hero';
import '../../src/ui/screens/section';
import '../../src/ui/screens/rail';
import { DeviceTileElement } from '../../src/ui/tiles/tile-base';

const cssOf = (part: unknown): string =>
  [(part as { styles?: unknown }).styles].flat(Infinity as 1).map((sheet) => (sheet as { cssText?: string })?.cssText ?? '').join('\n').replace(/\/\*.*?\*\//gs, '').replace(/\s+/g, ' ');
const of = (tag: string): string => cssOf(customElements.get(tag));
const said = (css: string, selector: string): string => css.split('}').map((rule) => rule.split('{')).filter(([own]) => own?.trim() === selector).map(([, body]) => body!.trim()).join(' ');

/** Over a photo there is a value for it; elsewhere that is none, and it is what the theme says. */
const FADED = 'opacity: var(--photo-stale-opacity, var(--state-stale));';
const ground = (name: string): string => `color-mix(in srgb, var(--${name}) var(--photo-stale-part), var(--c-surface-container-lowest))`;

test('over a photo what is out of reach fades less than elsewhere, wherever it says so on the page', () => {
  for (const [css, selector] of [
    [cssOf(DeviceTileElement), ':host([stale]) .tile'], [cssOf(DeviceTileElement), ':host([concealed])'], [of('mh-flow-tile'), ':host([stale]) :is(button:not(.face), .free)'], [of('mh-hero'), ':host([stale]) section'],
    [of('mh-section'), '.head[data-concealed] > :not(.grip)'], [of('mh-section'), '.head[data-heading-hidden] h2, .head[data-heading-hidden] > mh-icon'], [of('mh-rail'), 'button.unlisted > *'],
  ] as const) expect([selector, said(css, selector).includes(FADED)]).toEqual([selector, true]);
});

test('and the ground of a tile and of the large card then lets less of the photo through; without a photo that is no value, and they have their own', () => {
  const tile = cssOf(DeviceTileElement);
  expect(said(tile, ':host([stale]) .tile')).toContain(`--_stale-bg: ${ground('tile-bg')}; --_stale-on-bg: ${ground('tile-on-bg')};`);
  expect(said(tile, '.tile')).toContain('--_bg: var(--_stale-bg, var(--tile-bg));');
  expect(said(tile, ':host([state="on"]) .tile')).toContain('--_bg: var(--_stale-on-bg, var(--tile-on-bg));');
  const hero = of('mh-hero');
  expect(said(hero, ':host([stale]) section')).toContain(`--_stale-bg: ${ground('section-hero-bg')};`);
  expect(said(hero, 'section')).toContain('background: var(--_stale-bg, var(--section-hero-bg));');
});
