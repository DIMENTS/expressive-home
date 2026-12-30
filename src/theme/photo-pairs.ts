import { legibility, TEXT_PAIRS, type Pair } from './legible';
import { bringsGrounds, TEXT_GROUND } from './photo-light';

/** What a photo can lie behind: the page, a section, or the card of a room without and with a lamp on. */
export type Under = 'page' | 'section' | 'card' | 'card-lit';

const [PAGE, SECTION, LIT] = ['--page-bg', '--section-bg', '--tile-on-bg'];
const LAYER: Readonly<Record<Under, string>> = { page: PAGE, section: SECTION, card: SECTION, 'card-lit': LIT };
/** The layer whose colour the veil over a photo has there: it lies on that of the page. */
export const layerOf = (under: Under): string => LAYER[under];

const onSection = TEXT_PAIRS.filter(({ stack }) => stack.includes(SECTION));

/** The colours a tile has in a section without a frame: that has no ground of its own, so they lie straight on the page. */
const FRAMELESS: Readonly<Record<string, string>> = { '--tile-bg': '--tile-frameless-bg', '--tile-icon-bg': '--tile-frameless-inner-bg' };
const frameless = (pair: Pair): Pair =>
  ({ ...pair, id: `${pair.id}-frameless`, stack: pair.stack.filter((name) => name !== SECTION).map((name) => FRAMELESS[name] ?? name) });

type Table = Readonly<Record<Under, readonly Pair[]>>;
/** What can lie on a photo, by what the photo lies behind. */
const ON: Table = {
  page: [
    ...TEXT_PAIRS.filter(({ stack }) => stack.at(-1) === PAGE),
    { id: 'quiet', fg: '--c-on-surface-variant', stack: [PAGE], min: 4.5 },
    { id: 'rail-open', fg: '--rail-item-active-fg', stack: [PAGE], min: 4.5 },
    { id: 'section-menu', fg: '--section-menu-trigger-fg', stack: [PAGE], min: 3 },
    ...onSection.map(frameless),
  ],
  section: onSection,
  card: [
    { id: 'card', fg: '--section-fg', stack: [SECTION, PAGE], min: 4.5 },
    { id: 'card-facts', fg: '--c-on-surface-variant', stack: [SECTION, PAGE], min: 4.5 },
  ],
  'card-lit': [{ id: 'card-lit', fg: '--tile-on-fg', stack: [LIT, PAGE], min: 4.5 }],
};

/** What lies straight on the photo, by its id: on the page, and on a section its name with the count beside it. */
const STRAIGHT: Readonly<Partial<Record<Under, ReadonlySet<string>>>> = {
  page: new Set(['page', 'header', 'rail', 'rail-active', 'quiet', 'rail-open', 'section-menu', 'section-frameless', 'section-count-frameless']),
  section: new Set(['section', 'section-count']),
};
/** What a widget draws in the colours of the theme: its lines, what it fills, and the signs that say something. */
const MARKS = [
  '--slider-fill', '--slider-off-fill', '--chart-line', '--chart-line-2', '--chart-line-3', '--chart-line-4', '--tank-fill', '--tile-badge-fg',
  '--widget-gauge-fill', '--widget-weather-icon', '--widget-energy-icon', '--widget-energy-sun', '--widget-energy-use', '--widget-energy-device-bar',
];
/**
 * What more counts where a tile is a pane that the photo shines through: letters on a cell and on a new line of a list, those
 * on a button, those a list and a chart have of their own, and those marks. On the solid tiles of the other looks a photo changes nothing about them.
 */
const ON_PANES: readonly Pair[] = [
  ...['--tile-fg', '--tile-state-fg', '--list-hint-fg'].map((fg) => ({ id: `cell ${fg}`, fg, stack: ['--tile-cell-bg', '--tile-bg', SECTION, PAGE], min: 4.5 })),
  ...['--tile-fg', '--tile-state-fg'].map((fg) => ({ id: `fresh ${fg}`, fg, stack: ['--list-fresh-row-bg', '--tile-bg', SECTION, PAGE], min: 4.5 })),
  // the words on a button that is held: it stands on the ground of its tile once more, under what fills
  { id: 'held', fg: '--tile-fg', stack: ['--photo-control-fill', '--tile-bg', '--tile-bg', SECTION, PAGE], current: '--tile-fg', min: 4.5 },
  { id: 'held-on', fg: '--tile-on-fg', stack: ['--photo-control-fill', '--tile-on-bg', '--tile-on-bg', SECTION, PAGE], current: '--tile-on-fg', min: 4.5 },
  { id: 'list-clear', fg: '--list-clear-fg', stack: ['--tile-bg', SECTION, PAGE], min: 4.5 },
  { id: 'chart-times', fg: '--chart-label-fg', stack: ['--tile-bg', SECTION, PAGE], current: '--tile-fg', min: 4.5 },
  ...MARKS.map((fg) => ({ id: `mark ${fg}`, fg, stack: ['--tile-bg', SECTION, PAGE], min: 3 })),
];
const ON_HERO: readonly Pair[] = [
  { id: 'hero-times', fg: '--chart-label-fg', stack: ['--section-hero-bg', PAGE], current: '--section-hero-fg', min: 4.5 },
  { id: 'hero-chart-2', fg: '--hero-chart-line-2', stack: ['--section-hero-bg', PAGE], min: 3 },
];
const MORE: Readonly<Partial<Record<Under, readonly Pair[]>>> = { page: [...ON_PANES.map(frameless), ...ON_HERO], section: ON_PANES };

/** The same where a look gives each of those a small ground of its own; what has one already, such as the mark of the open dashboard, keeps that on top of it. */
const GROUNDED = Object.fromEntries((Object.keys(ON) as Under[]).map((under) => {
  const straight = STRAIGHT[under];
  const beneath = under === 'section' ? 2 : 1;
  const own = ON[under].map((pair) => (straight?.has(pair.id) ? { ...pair, stack: [...pair.stack.slice(0, -beneath), TEXT_GROUND, ...pair.stack.slice(-beneath)] } : pair));
  return [under, [...own, ...MORE[under] ?? []]];
})) as unknown as Table;

/**
 * The texts and marks that a photo there has to leave readable: those that read without a photo. What a theme makes hard
 * to read by itself no veil can mend.
 */
export function pairsOn(under: Under, tokens: Record<string, string>): readonly Pair[] {
  const pairs = (bringsGrounds(tokens) ? GROUNDED : ON)[under];
  const reads = new Set(legibility(tokens, pairs).filter(({ ok }) => ok).map(({ id }) => id));
  return pairs.filter(({ id }) => reads.has(id));
}
