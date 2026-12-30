import type { FreePlace } from './free-places';

/**
 * What own CSS may set: per property what its value may be made of. The wide list is for the house's own CSS (and
 * someone else's once it is allowed); the narrow list for someone else's. Nothing that hides, moves, shrinks or lays
 * one thing over another is on either list: an alarm stays visible, in its place and as large as it is.
 * What does move and hide is on the lists of the inside, further down: from version 2 on, with the wide list only, and
 * only on a part that the dashboard says is free. A tile in alarm never is.
 */

export type Piece = 'colour' | 'length' | 'number' | 'percentage' | 'time' | 'angle' | 'keyword' | 'family' | 'gradient' | 'picture' | 'empty-string';

export interface Spec {
  pieces: readonly Piece[];
  keywords?: readonly string[];
  /** Bounds of a length, in px (an em counts 16 px). */
  length?: readonly [number, number];
  /** Bounds of a plain number. */
  number?: readonly [number, number];
  /** Bounds of a percentage. */
  percentage?: readonly [number, number];
  /** Bounds of a length in em, for sizes that follow the part (font-size). */
  em?: readonly [number, number];
  /** A list with commas (fonts, shadows, transitions). */
  list?: boolean;
  /** Validated as a shadow: offsets, blur and spread each within their bounds. */
  shadow?: 'box' | 'text';
  /** Keyframes names may appear (animation). */
  animation?: boolean;
  /** Names of properties may appear (transition). */
  transition?: boolean;
  /** Keyframes and names of properties of the inside of a free place too. */
  inside?: boolean;
  /** `steps()` may appear. */
  steps?: boolean;
  /** A `/` between position and size (the background shorthand). */
  slash?: boolean;
  /** The longest time, in ms. */
  maxTime?: number;
  /** One time per item: a duration, never a delay. */
  oneTime?: boolean;
  /** A plain number is a whole one. */
  integer?: boolean;
  /** Bounds of a share of the box (cqw, cqh, cqi, cqb). With it a size may also be one of the theme, or a sum (`reckon.ts`). */
  box?: readonly [number, number];
  /** Of the box only its width is known where this stands: no share of its height. */
  across?: boolean;
  /** However it is reckoned, a size is never under its bounds: also not when the box turns out small. */
  floor?: boolean;
  /** A picture that only cuts: it can lie on any part. */
  cuts?: boolean;
  /** Read by a reader of its own (`inside-values.ts`): rows and columns, named areas, lines of a grid, settings of a letter, turning, filters, shapes. */
  reader?: 'tracks' | 'areas' | 'lines' | 'axes' | 'features' | 'transform' | 'translate' | 'rotate' | 'scale' | 'filter' | 'clip';
  /** How many of what its reader reads: lines, settings. */
  most?: number;
  /** The longest text of the value, when it is not that of every other. */
  maxLength?: number;
}

const COLOUR: Spec = { pieces: ['colour'] };
const STYLE_WORDS = ['none', 'solid', 'dashed', 'dotted', 'double', 'groove', 'ridge', 'inset', 'outset'];
const BORDER_WIDTH: readonly [number, number] = [0, 16];
const BORDER: Spec = { pieces: ['colour', 'length', 'keyword'], keywords: [...STYLE_WORDS, 'thin', 'medium', 'thick'], length: BORDER_WIDTH };
const RADIUS: Spec = { pieces: ['length', 'percentage'], length: [0, 999], percentage: [0, 50] };
const SPACE: Spec = { pieces: ['length'], length: [0, 64] };
const BACKGROUND: Spec = {
  pieces: ['colour', 'gradient', 'picture', 'keyword', 'length', 'percentage'],
  keywords: ['none', 'no-repeat', 'repeat', 'repeat-x', 'repeat-y', 'round', 'space', 'cover', 'contain', 'center', 'top', 'bottom', 'left', 'right', 'auto', 'fixed', 'scroll', 'local'],
  length: [-2000, 2000], percentage: [-100, 200], slash: true,
};
const TIMING = ['linear', 'ease', 'ease-in', 'ease-out', 'ease-in-out', 'step-start', 'step-end'];
const SHADOW_BOX: Spec = { pieces: ['colour', 'length', 'keyword'], keywords: ['none', 'inset'], list: true, shadow: 'box' };
const SHADOW_TEXT: Spec = { pieces: ['colour', 'length', 'keyword'], keywords: ['none'], list: true, shadow: 'text' };

/** The properties whose motion own CSS may animate or move between: colour, background, shadow and border. */
export const MOVING: readonly string[] = Object.freeze([
  'color', 'background', 'background-color', 'background-image', 'background-position', 'box-shadow', 'text-shadow', 'border-color', 'outline-color',
  'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'text-decoration-color',
]);

/** A change of colour may take this long at most, and never wait: a tile that goes into alarm shows it at once. */
const TRANSITION_MS = 2000;

export const WIDE: Readonly<Record<string, Spec>> = Object.freeze({
  'color': COLOUR, 'background-color': COLOUR, 'caret-color': COLOUR, 'accent-color': COLOUR, 'text-decoration-color': COLOUR, 'outline-color': COLOUR,
  'background': BACKGROUND, 'background-image': BACKGROUND, 'background-size': BACKGROUND, 'background-position': BACKGROUND, 'background-repeat': BACKGROUND,
  'border': BORDER, 'border-top': BORDER, 'border-right': BORDER, 'border-bottom': BORDER, 'border-left': BORDER,
  'border-color': COLOUR, 'border-top-color': COLOUR, 'border-right-color': COLOUR, 'border-bottom-color': COLOUR, 'border-left-color': COLOUR,
  'border-style': { pieces: ['keyword'], keywords: STYLE_WORDS }, 'border-width': { pieces: ['length'], length: BORDER_WIDTH },
  'border-radius': RADIUS, 'border-top-left-radius': RADIUS, 'border-top-right-radius': RADIUS, 'border-bottom-left-radius': RADIUS, 'border-bottom-right-radius': RADIUS,
  'outline': { ...BORDER, length: [0, 8] }, 'outline-style': { pieces: ['keyword'], keywords: STYLE_WORDS }, 'outline-width': { pieces: ['length'], length: [0, 8] },
  'box-shadow': SHADOW_BOX, 'text-shadow': SHADOW_TEXT,
  'font-family': { pieces: ['family'], list: true },
  'font-weight': { pieces: ['number', 'keyword'], keywords: ['normal', 'bold', 'lighter', 'bolder'], number: [100, 900] },
  'font-style': { pieces: ['keyword'], keywords: ['normal', 'italic', 'oblique'] },
  'font-variant': { pieces: ['keyword'], keywords: ['normal', 'small-caps', 'all-small-caps', 'tabular-nums', 'proportional-nums', 'oldstyle-nums', 'lining-nums'] },
  'font-variant-numeric': { pieces: ['keyword'], keywords: ['normal', 'tabular-nums', 'proportional-nums', 'oldstyle-nums', 'lining-nums', 'slashed-zero'] },
  'font-size': { pieces: ['length', 'percentage'], em: [0.75, 2], percentage: [75, 200] },
  'letter-spacing': { pieces: ['length', 'keyword'], keywords: ['normal'], length: [-4, 16] },
  'word-spacing': { pieces: ['length', 'keyword'], keywords: ['normal'], length: [-4, 32] },
  'line-height': { pieces: ['number', 'keyword'], keywords: ['normal'], number: [0.8, 3] },
  'text-transform': { pieces: ['keyword'], keywords: ['none', 'uppercase', 'lowercase', 'capitalize'] },
  'text-decoration': { pieces: ['keyword', 'colour', 'length'], keywords: ['none', 'underline', 'overline', 'line-through', ...STYLE_WORDS, 'wavy'], length: [0, 8] },
  'text-decoration-line': { pieces: ['keyword'], keywords: ['none', 'underline', 'overline', 'line-through'] },
  'text-decoration-style': { pieces: ['keyword'], keywords: [...STYLE_WORDS, 'wavy'] },
  'text-align': { pieces: ['keyword'], keywords: ['left', 'right', 'center', 'start', 'end', 'justify'] },
  'padding': SPACE, 'padding-top': SPACE, 'padding-right': SPACE, 'padding-bottom': SPACE, 'padding-left': SPACE,
  'padding-inline': SPACE, 'padding-block': SPACE, 'gap': SPACE, 'row-gap': SPACE, 'column-gap': SPACE,
  'content': { pieces: ['empty-string'] },
  'animation': { pieces: ['time', 'number', 'keyword'], keywords: [...TIMING, 'infinite', 'normal', 'reverse', 'alternate', 'alternate-reverse', 'none', 'forwards', 'backwards', 'both', 'running', 'paused'], number: [0, 1000], animation: true, list: true },
  'animation-name': { pieces: ['keyword'], keywords: ['none'], animation: true, list: true },
  'animation-duration': { pieces: ['time'], list: true }, 'animation-delay': { pieces: ['time'], list: true },
  'animation-timing-function': { pieces: ['keyword'], keywords: TIMING, list: true },
  'animation-iteration-count': { pieces: ['number', 'keyword'], keywords: ['infinite'], number: [0, 1000], list: true },
  'animation-direction': { pieces: ['keyword'], keywords: ['normal', 'reverse', 'alternate', 'alternate-reverse'], list: true },
  'transition': { pieces: ['time', 'keyword'], keywords: [...TIMING], transition: true, list: true, maxTime: TRANSITION_MS, oneTime: true },
  'transition-property': { pieces: ['keyword'], keywords: [], transition: true, list: true },
  'transition-duration': { pieces: ['time'], list: true, maxTime: TRANSITION_MS, oneTime: true },
  'transition-timing-function': { pieces: ['keyword'], keywords: TIMING, list: true },
});

const NARROW_NAMES = [
  'color', 'background-color', 'background', 'background-image', 'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-color',
  'border-style', 'border-width', 'border-radius', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius',
  'font-family', 'font-weight', 'letter-spacing', 'text-transform', 'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'gap',
];

/** Someone else's CSS, until it is allowed: colours, borders, corners, letters and space. No pictures, shadows or motion. */
export const NARROW: Readonly<Record<string, Spec>> = Object.freeze(Object.fromEntries(NARROW_NAMES.map((name) => {
  const spec = WIDE[name]!;
  return [name, name.startsWith('background') ? { ...spec, pieces: spec.pieces.filter((piece) => piece !== 'picture') } : spec];
})));

/** Bounds of a shadow, in px: offsets, blur, spread. */
export const SHADOW_BOUNDS = { offset: 16, blur: 64, spread: 16 } as const;

// ----- inside a free place, from version 2 on -----

const words = (...keywords: string[]): Spec => ({ pieces: ['keyword'], keywords });
/** The largest size and offset, in px: well past any box, which cuts off what falls outside it. */
const MOST_PX = 2000;
const SIZE: Spec = { pieces: ['length', 'percentage', 'keyword'], keywords: ['auto', 'min-content', 'max-content', 'fit-content'], length: [0, MOST_PX], percentage: [0, 400], box: [0, 400] };
const MOST: Spec = { ...SIZE, keywords: [...SIZE.keywords!, 'none'] };
const OFFSET: Spec = { pieces: ['length', 'percentage', 'keyword'], keywords: ['auto'], length: [-MOST_PX, MOST_PX], percentage: [-200, 200], box: [-200, 200] };
const ALIGN = words('auto', 'normal', 'stretch', 'start', 'end', 'center', 'left', 'right', 'flex-start', 'flex-end', 'self-start', 'self-end', 'baseline', 'first', 'last', 'space-between', 'space-around', 'space-evenly', 'safe', 'unsafe');
const GROW: Spec = { pieces: ['number'], number: [0, 100] };
const TRACKS: Spec = { pieces: ['length', 'percentage', 'keyword'], keywords: ['auto', 'min-content', 'max-content'], length: [0, MOST_PX], percentage: [0, 400], box: [0, 400], reader: 'tracks' };
const TEMPLATE: Spec = { ...TRACKS, keywords: [...TRACKS.keywords!, 'none'] };
const lines = (most: number): Spec => ({ pieces: [], reader: 'lines', most });
const LETTER_SIZE: Spec = { pieces: ['length', 'percentage'], em: [0.5, 6], percentage: [50, 600], box: [0, 100] };
/** Of the wide list: with the bounds it has there, and following the box as well. */
const following = (...names: string[]): Record<string, Spec> => Object.fromEntries(names.map((name) => [name, { ...WIDE[name]!, box: [0, 50] }]));
const FILTER: Spec = { pieces: [], reader: 'filter' };
/** The most a part is turned, in degrees, slanted, in degrees, and scaled, all of one value together. */
export const TURN_BOUNDS = { turn: 360, skew: 45, scale: 4 } as const;
/** Bounds of a filter: a blur in px, and shares of what was. Each stands once in a value, and a shadow four times. */
export const FILTER_BOUNDS = { blur: [0, 40], brightness: [0.5, 1.5], contrast: [0.5, 1.5], saturate: [0, 1], grayscale: [0, 1], shadows: 4 } as const;
/** The points of a shape. */
export const SHAPE_POINTS: readonly [number, number] = [3, 64];

/** What a rule can ask about the box something is in, with `@container`: what is taken out here is refused, whatever the browser can do. */
export const CONTAINER_ASKS: readonly string[] = Object.freeze(['width', 'height']);
/** A share of the width of that box, and with them of its height: the same goes for these. */
export const ACROSS_UNITS: readonly string[] = Object.freeze(['cqw', 'cqi']);
export const BOX_UNITS: readonly string[] = Object.freeze([...ACROSS_UNITS, 'cqh', 'cqb']);
/** What lies behind an inside when glass is left out: plain, and the colour the letters of the place are made for. */
export const BEHIND: Readonly<Record<FreePlace, string>> = Object.freeze({
  tile: 'var(--_bg,var(--tile-bg))', section: 'var(--section-bg)', hero: 'var(--section-hero-bg)', page: 'var(--page-bg)', rest: 'var(--rest-bg)', popup: 'var(--c-surface-container-low)',
});

/** Glass, and the name it has on an iPad with iPadOS 16 or 17: written under both, whichever it was read from. */
export const GLASS = 'backdrop-filter';
export const GLASS_BEFORE = '-webkit-backdrop-filter';

/** For what stands straight in the box: the box knows its width, and only the outer layer knows its height as well. */
const across = (list: Readonly<Record<string, Spec>>): Readonly<Record<string, Spec>> => Object.freeze(Object.fromEntries(Object.entries(list).map(([name, spec]) => [name, spec.box ? { ...spec, across: true } : spec])));

const GRID: Readonly<Record<string, Spec>> = { 'grid-template-columns': TEMPLATE, 'grid-template-rows': TEMPLATE, 'grid-template-areas': { pieces: [], reader: 'areas', maxLength: 600 } };
/** What the outer layer of an inside may set of its own: the grid that what is in it stands on. */
export const OUTER: Readonly<Record<string, Spec>> = across(GRID);

/** What moves something to another place, for all that is inside. */
const PLACING: Readonly<Record<string, Spec>> = {
  'inset': OFFSET, 'inset-inline': OFFSET, 'inset-block': OFFSET, 'top': OFFSET, 'right': OFFSET, 'bottom': OFFSET, 'left': OFFSET,
  'margin': OFFSET, 'margin-inline': OFFSET, 'margin-block': OFFSET, 'margin-top': OFFSET, 'margin-right': OFFSET, 'margin-bottom': OFFSET, 'margin-left': OFFSET,
  'order': { pieces: ['number'], number: [-10, 10], integer: true }, 'grid-area': lines(4), 'align-self': ALIGN, 'justify-self': ALIGN,
};

/** What a part inside a free place may set beside the wide list. Where a property is on both, the wide list goes first. */
export const INSIDE: Readonly<Record<string, Spec>> = Object.freeze({
  'display': words('block', 'inline', 'inline-block', 'flex', 'inline-flex', 'grid', 'inline-grid', 'contents', 'none'),
  'flex': { ...SIZE, pieces: ['number', ...SIZE.pieces], keywords: [...SIZE.keywords!, 'none'], number: [0, 100] },
  'flex-grow': GROW, 'flex-shrink': GROW, 'flex-basis': { ...SIZE, keywords: [...SIZE.keywords!, 'content'] },
  'flex-direction': words('row', 'row-reverse', 'column', 'column-reverse'), 'flex-wrap': words('nowrap', 'wrap', 'wrap-reverse'),
  'flex-flow': words('row', 'row-reverse', 'column', 'column-reverse', 'nowrap', 'wrap', 'wrap-reverse'),
  ...GRID,
  'grid-auto-columns': TRACKS, 'grid-auto-rows': TRACKS, 'grid-auto-flow': words('row', 'column', 'dense'),
  'grid-row': lines(2), 'grid-column': lines(2), 'grid-row-start': lines(1), 'grid-row-end': lines(1), 'grid-column-start': lines(1), 'grid-column-end': lines(1),
  'align-items': ALIGN, 'align-content': ALIGN, 'justify-items': ALIGN, 'justify-content': ALIGN, 'place-items': ALIGN, 'place-content': ALIGN, 'place-self': ALIGN,
  ...PLACING,
  'position': words('static', 'relative', 'absolute'), 'z-index': { pieces: ['number', 'keyword'], keywords: ['auto'], number: [0, 10], integer: true },
  'width': SIZE, 'height': SIZE, 'min-width': SIZE, 'min-height': SIZE, 'max-width': MOST, 'max-height': MOST,
  'aspect-ratio': { pieces: ['number', 'keyword'], keywords: ['auto'], number: [0.01, MOST_PX], slash: true }, 'box-sizing': words('border-box', 'content-box'),
  'opacity': { pieces: ['number', 'percentage'], number: [0, 1], percentage: [0, 100] }, 'visibility': words('visible', 'hidden'),
  'background-image': WIDE['background-image']!,
  'font-size': LETTER_SIZE, 'line-height': { pieces: ['number', 'length', 'percentage', 'keyword'], keywords: ['normal'], number: [0.5, 6], length: [1, MOST_PX], percentage: [50, 600], box: [1, 100] },
  'white-space': words('normal', 'nowrap', 'pre', 'pre-wrap', 'pre-line', 'break-spaces'), 'text-overflow': words('clip', 'ellipsis'),
  'writing-mode': words('horizontal-tb', 'vertical-rl', 'vertical-lr'), 'text-orientation': words('mixed', 'upright', 'sideways'),
  'font-variation-settings': { pieces: [], reader: 'axes', most: 6 }, 'font-feature-settings': { pieces: [], reader: 'features', most: 8 },
  ...following('padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'padding-inline', 'padding-block', 'gap', 'row-gap', 'column-gap',
    'border-radius', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius'),
  'transform': { ...OFFSET, reader: 'transform' }, 'translate': { ...OFFSET, reader: 'translate' }, 'rotate': { pieces: [], reader: 'rotate' }, 'scale': { pieces: [], reader: 'scale' },
  'transform-origin': { ...OFFSET, keywords: ['left', 'right', 'top', 'bottom', 'center'] }, 'perspective': { pieces: ['length', 'keyword'], keywords: ['none'], length: [1, MOST_PX] }, 'backface-visibility': words('visible', 'hidden'),
  'filter': FILTER, [GLASS]: FILTER, [GLASS_BEFORE]: FILTER, 'isolation': words('auto', 'isolate'), 'mix-blend-mode': words('normal'),
  'clip-path': { ...OFFSET, reader: 'clip', maxLength: 1200 },
  'mask-image': { pieces: ['gradient', 'picture', 'keyword'], keywords: ['none'], list: true, cuts: true, maxLength: 1200 },
  'mask-size': { ...SIZE, keywords: ['auto', 'cover', 'contain'], list: true }, 'mask-position': { ...OFFSET, keywords: ['left', 'right', 'top', 'bottom', 'center'], list: true },
  'mask-repeat': { ...words('no-repeat', 'repeat', 'repeat-x', 'repeat-y', 'round', 'space'), list: true },
  ...Object.fromEntries(Object.entries(WIDE).filter(([name]) => /^(animation|transition)/.test(name)).map(([name, spec]) => [name, { ...spec, inside: true, steps: name === 'animation' || name === 'animation-timing-function' }])),
  'animation-play-state': words('paused'), 'animation-fill-mode': { ...words('none', 'forwards', 'backwards', 'both'), list: true },
});

/** What moves inside a free place: everything it may set but its motion itself. */
export const MOVING_INSIDE: readonly string[] = Object.freeze([...new Set([...MOVING, ...Object.keys(INSIDE).filter((name) => !/^(animation|transition)/.test(name) && name !== GLASS_BEFORE)])]);

/** The name and the state of a tile: the same, but never smaller than can be read. */
export const INSIDE_NAMED: Readonly<Record<string, Spec>> = Object.freeze({ ...INSIDE, 'font-size': { ...LETTER_SIZE, em: [0.75, 6], percentage: [75, 600], floor: true } });

/** An outer layer that is a background: it may hold a picture as well. */
export const OUTER_BACKDROP: Readonly<Record<string, Spec>> = Object.freeze({ ...OUTER, 'background-image': INSIDE['background-image']! });

const TOUCH: Spec = { ...SIZE, length: [48, MOST_PX], percentage: [1, 400], box: [1, 400] };
/** What is touched gets another place, and a size that a finger can hit; the dashboard measures what comes of it. */
export const PLACE: Readonly<Record<string, Spec>> = across({ ...PLACING, 'position': words('absolute'), 'width': TOUCH, 'height': TOUCH });
