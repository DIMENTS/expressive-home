import { EXTRA_ROLES, COLOR_ROLES, colorTokens, asStrong, besideRed, isNearAmber, isValidSeed, resolveMode, warnRoles, type SchemeName } from './engine';
import { CONTRASTS, SCHEMES, knobComponents, knobSystem, pickSystem } from './knobs';
import { BASE_COMPONENTS, BASE_KNOBS, DASHBOARD_ROLES, OVER_PHOTO, OVER_PHOTO_CONTRAST } from './bases';
import { onPanes } from './css/panes';
import { lettersInCss, withOwnLetters } from './letters';
import { RUSTIG_KNOBS, type Knobs, type ThemeBase, type ThemeFile, type ThemeValues } from './look';
import { LEEG_COMPONENTS, LEEG_SYSTEM, chosenAccent, leegColours, leegContainer } from './leeg';
import { coloursOf, contrastOf, over, type Rgba } from './legible';
import { checkLiveValue } from './live-file';
import { blend, faded, mixOklab } from './oklab';
import { ownLayers, type OwnLayers } from './own-values';
import { picksOf, type Picks } from './picks';

export { PROTECTED_NAMES } from './bases';
import { rustigExpressive } from './rustig-expressive';
import { SHAPE_TOKENS } from './shapes';
import type { Mode, ShownSettings } from './types';

/** A theme worked out: its colour calculation, its knobs and choices, and what those set in layers 2 and 3 on top of Rustig. */
export interface Style {
  base: ThemeBase;
  knobs: Knobs;
  picks: Picks;
  /** Its CSS uses a letter of the house. */
  ownLetterInCss: boolean;
  /** Its CSS lets the ground of a tile or a text be seen through. */
  clearsPanes?: true;
  /** Its CSS gives the tiles a ground or letters of its own. */
  coloursTiles?: true;
  /** The values that its CSS says itself on the page, as CSS custom properties. */
  saidOnPage?: readonly string[];
  scheme: SchemeName;
  contrast: number;
  system: Record<string, string>;
  components: Record<string, string>;
  /** What the theme sets itself, over all of the above. */
  values?: ThemeValues;
}

type Roles = Readonly<Record<string, string>>;
const ROLES_KEPT = 36;
const kept = new Map<string, Roles>();

/** The last outcomes of what is most of the work of a look: one that follows something asks for the same few colours over and over, and so does one that is drawn in another way over a photo. */
function keptRoles(key: string, work: () => Roles): Roles {
  const roles = kept.get(key) ?? Object.freeze(work());
  kept.delete(key);
  kept.set(key, roles);
  if (kept.size > ROLES_KEPT) kept.delete(kept.keys().next().value!);
  return roles;
}
const rolesOf = (seed: string, mode: Mode, contrast: number, scheme: SchemeName = 'tonalSpot'): Roles =>
  keptRoles(`${seed} ${mode} ${contrast} ${scheme}`, () => colorTokens(seed, mode, contrast, scheme));
const attentionRoles = (seed: string, mode: Mode, contrast: number): Roles =>
  keptRoles(`${seed} ${mode} ${contrast} attention`, () => warnRoles(seed, mode, contrast));

/** Danger is red in every style: the error roles of Rustig's calculation; only a higher contrast makes them stronger. */
export function dangerRoles(seed: string, mode: Mode, contrast: number): Record<string, string> {
  return Object.fromEntries(Object.entries(rolesOf(seed, mode, contrast)).filter(([name]) => DASHBOARD_ROLES.has(name)));
}

/** What its own CSS means for how a theme is drawn over a photo. */
function cssOf({ css }: ThemeFile): Pick<Style, 'clearsPanes' | 'coloursTiles' | 'saidOnPage'> {
  if (!css) return {};
  const { clears, tiles, onPage } = onPanes(css);
  return { ...(clears ? { clearsPanes: true } : {}), ...(tiles ? { coloursTiles: true } : {}), ...(onPage.length > 0 ? { saidOnPage: onPage } : {}) };
}

/** A theme as a style: the knobs of its base, then its own, then its choices. */
export function styleOf(file: ThemeFile): Style {
  const picks = picksOf(file);
  const chosen = { picks, ownLetterInCss: lettersInCss(file).length > 0, ...cssOf(file), ...(file.values === undefined ? {} : { values: file.values }) };
  if (file.base === 'leeg') {
    // the knobs are about Material; the empty base has none of it. A choice is made for the theme itself, so that does count
    return {
      base: 'leeg', knobs: { ...RUSTIG_KNOBS }, scheme: SCHEMES.normal, contrast: CONTRASTS.normal, system: { ...LEEG_SYSTEM, ...pickSystem(picks) }, components: { ...LEEG_COMPONENTS },
      ...chosen,
    };
  }
  const knobs: Knobs = { ...RUSTIG_KNOBS, ...BASE_KNOBS[file.base], ...file.knobs };
  return {
    base: file.base,
    knobs,
    scheme: SCHEMES[knobs.strength],
    contrast: CONTRASTS[knobs.contrast],
    system: { ...knobSystem(knobs), ...pickSystem(picks) },
    components: { ...BASE_COMPONENTS[file.base], ...knobComponents(knobs) },
    ...chosen,
  };
}

/** What is laid on a tile over a photo in the colour that the theme has for it. */
const ON_TILE_COLOURS = ['photo-control-ground', 'photo-control-fill', 'photo-stale-part'] as const;
const sameAsAlways = (names: readonly (keyof typeof rustigExpressive.components)[]): Record<string, string> => Object.fromEntries(names.map((name) => [name, rustigExpressive.components[name]!]));

const overPhotos = new WeakMap<Style, Style>();

/** Whether a style is one that `overPhoto` made: drawn in another way than without a photo. */
export const isOverPhoto = (style: Style): boolean => overPhotos.get(style) === style;

/** A style as it is drawn where a photo lies behind the page or a section: the very same one where that makes no difference. */
export function overPhoto(style: Style): Style {
  const more = OVER_PHOTO[style.base];
  // with solid surfaces it is no glass any more, and where own CSS takes the panes away nothing can be read on a weak veil
  if (!more || style.knobs.surfaces !== 'see-through' || style.clearsPanes) return style;
  const known = overPhotos.get(style);
  if (known) return known;
  const over: Style = { ...style, components: {
    ...style.components, ...more, ...(style.contrast > 0 ? OVER_PHOTO_CONTRAST[style.base] : {}), ...(style.coloursTiles ? sameAsAlways(ON_TILE_COLOURS) : {}),
  } };
  overPhotos.set(style, over);
  overPhotos.set(over, over);
  return over;
}

/**
 * What an element that a photo lies behind has to say again of a style (`overPhoto`), as CSS custom properties: what is drawn
 * in another way there, and every value made of that, for a variable resolves where it is declared. What the theme says itself,
 * as a value or in its CSS, is on the page already, and so is what follows something (`moving`: those names, without dashes).
 * Nothing for a style that is drawn the same everywhere.
 */
export function overPhotoTokens(style: Style, mode: Mode, moving: readonly string[] = []): Record<string, string> {
  if (!isOverPhoto(style)) return {};
  const own = ownLayers(style.values, mode).components;
  const all: Record<string, string> = { ...withDashes({ ...rustigExpressive.components, ...style.components }), ...own };
  const there = new Set([...Object.keys(own), ...(style.saidOnPage ?? []), ...moving.map((name) => `--${name}`)]);
  const said = new Set(Object.keys(OVER_PHOTO[style.base]!).map((name) => `--${name}`).filter((name) => !there.has(name)));
  const madeOf = (value: string): boolean => [...value.matchAll(/var\((--[a-z0-9-]+)/g)].some(([, name]) => said.has(name!));
  for (let before = -1; before < said.size;) {
    before = said.size;
    for (const [name, value] of Object.entries(all)) if (!there.has(name) && madeOf(value)) said.add(name);
  }
  return Object.fromEntries([...said].map((name) => [name, all[name]!]));
}

/** Base colours by their share; what is left up to 1 is the look's own base colour. */
export type SeedShares = readonly (readonly [seed: string, share: number])[];

/**
 * What follows something at this moment: base colours, and values by their name without dashes. `clear`: how far the
 * grounds in those base colours keep clear of an alarm and a warning, from 0 to `CLEAREST`. Up to 1 the grounds of what is
 * on go to the nearest hue beside the red of an alarm, and the surfaces lose a third of their colour; from there on all of
 * them go to grey. What is strong or a letter keeps its colour; the empty base, which has the base colour itself for those,
 * takes it as light as it reads best.
 */
export interface LivePart { seed?: string | SeedShares; values?: Record<string, string>; clear?: number }
export const CLEAREST = 2;

/** Between the red of an alarm and the amber of attention lies little: a peach or a yellow a shade deeper than both is clear of them sooner than a paler one, and stays fuller. */
const DEEPER = 0.85;
/** The light grounds made of a base colour, on their way to clear: `beside` is what the same ground has in the hue beside red. */
function clearing(seed: string, clear: number, mode: Mode): (own: string, beside: string) => string {
  const lightness = mode === 'light' && isNearAmber(seed) ? DEEPER : 1;
  return (own, beside) => faded(mixOklab(own, beside, Math.min(1, clear)), clear - 1, lightness);
}
/** How much of their colour the surfaces lose. */
const paler = (clear: number): number => (clear <= 1 ? clear / 3 : 1 - ((CLEAREST - clear) * 2) / 3);
const ON_GROUNDS = ['--c-primary-container', '--c-secondary-container', '--c-tertiary-container'];
const SURFACES = COLOR_ROLES.filter((role) => role.startsWith('surface')).map((role) => `--c-${role}`);

/** The base colours of a live part that are colours, each with its share. */
export const seedShares = ({ seed }: LivePart): SeedShares =>
  (typeof seed === 'string' ? [[seed, 1] as const] : seed ?? []).filter(([colour, share]) => isValidSeed(colour) && share > 0);

/** The live values that may be there, as CSS custom properties. */
const liveLayer = (values: Record<string, string> = {}): Record<string, string> =>
  Object.fromEntries(Object.entries(values).flatMap(([name, value]) => {
    const checked = checkLiveValue(name, value);
    return checked === null ? [] : [[`--${name}`, checked]];
  }));

const withDashes = (values: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(values).map(([name, value]) => [`--${name}`, value]));

/** What a style is in one mode and density before any colour is chosen: most of a look, and the same however often a colour changes. */
interface Still {
  own: OwnLayers;
  /** Everything from the shapes to layer 3, but not what the theme sets of layer 3 itself. */
  tokens: Readonly<Record<string, string>>;
}
const stills = new WeakMap<Style, Map<string, Still>>();
function stillOf(style: Style, mode: Mode, density: ShownSettings['density']): Still {
  const known = stills.get(style) ?? new Map<string, Still>();
  stills.set(style, known);
  const key = `${mode} ${density}`;
  const before = known.get(key);
  if (before) return before;
  const own = ownLayers(style.values, mode);
  const still: Still = { own, tokens: Object.freeze({
    ...SHAPE_TOKENS,
    ...withDashes({ ...rustigExpressive.system, ...style.system }),
    ...own.system,
    ...withDashes(rustigExpressive.density[density]),
    ...own.density,
    ...withDashes({ ...rustigExpressive.components, ...style.components }),
  }) };
  known.set(key, still);
  return still;
}

/**
 * Every CSS custom property of a style: colour roles, the four shapes, then layer 2, density and layer 3. What follows
 * something comes over it: a base colour goes into the colour roles alone, role by role, so that a small step between two
 * colours is a small step on the page; danger and attention keep the fixed one. Last of all a letter of the house gets the
 * name it has on the page.
 */
export function computeLook(style: Style, settings: ShownSettings, systemPrefersDark: boolean, live: LivePart = {}): Record<string, string> {
  const seed = isValidSeed(settings.seed) ? settings.seed : rustigExpressive.color.defaultSeed;
  const mode = resolveMode(settings.mode, systemPrefersDark);
  const { own, tokens: still } = stillOf(style, mode, settings.density);
  const seeds = seedShares(live);
  const parts = <T>(fixed: T, of: (colour: string) => T): (readonly [T, number])[] =>
    [[fixed, 1 - seeds.reduce((sum, [, share]) => sum + share, 0)], ...seeds.map(([colour, share]) => [of(colour), share] as const)];
  const accent = style.base === 'leeg' ? leegColours(mode, chosenAccent(seed)) : null;
  const clear = Math.min(CLEAREST, Math.max(0, live.clear ?? 0));
  const ground = (colour: string): string => clearing(colour, clear, mode)(leegContainer(mode, colour), leegContainer(mode, besideRed(colour)));
  const leeg = accent && seeds.length > 0
    ? leegColours(
      mode, blend(parts(accent.roles['--c-primary']!, (colour) => mixOklab(colour, asStrong(colour, mode), Math.min(1, clear)))),
      clear > 0 ? blend(parts(accent.roles['--c-primary-container']!, ground)) : undefined,
    ) : accent;
  const colours = (colour: string): Roles => rolesOf(colour, mode, style.contrast, style.scheme);
  const clearColours = (colour: string): Roles => {
    const own = colours(colour);
    if (clear === 0) return own;
    const [beside, clearGround] = [colours(besideRed(colour)), clearing(colour, clear, mode)];
    return {
      ...own,
      ...Object.fromEntries(ON_GROUNDS.map((name) => [name, clearGround(own[name]!, beside[name]!)])),
      ...Object.fromEntries(SURFACES.map((name) => [name, faded(own[name]!, paler(clear))])),
    };
  };
  const tokens = readableBox({
    ...(leeg ? leeg.roles : seeds.length > 0 ? blendRoles(parts(colours(seed), clearColours)) : colours(seed)),
    ...own.roles,
    ...dangerRoles(seed, mode, style.contrast),
    ...attentionRoles(seed, mode, style.contrast),
    ...still,
    ...leeg?.marks,
    ...own.components,
    ...liveLayer(live.values),
  });
  return withOwnLetters(tokens, style.system, style.ownLetterInCss);
}

/** The colour roles of several base colours as one, each by its share. */
function blendRoles(parts: readonly (readonly [roles: Readonly<Record<string, string>>, share: number])[]): Record<string, string> {
  return Object.fromEntries(Object.keys(parts[0]![0]).map((name) => [name, blend(parts.map(([roles, share]) => [roles[name]!, share]))]));
}

const PAPER: Rgba = { r: 1, g: 1, b: 1, a: 1 };
/** Dark, light, and black for the few greys that neither of the two stands out on. */
const STRIP_TEXT = ['#111111', '#ffffff', '#000000'] as const;

/** Where the dashboard says the real state itself, as text on ground: on a tile that own CSS draws, and on a floor plan. */
const REAL_STATES = [['--box-state-fg', '--box-state-bg'], ['--plan-real-fg', '--plan-real-bg']] as const;

/**
 * The real state can always be read: what a theme makes too much like its ground becomes dark or light instead. The rest
 * of the tokens stays as it is.
 */
export function readableBox(tokens: Record<string, string>): Record<string, string> {
  const better = REAL_STATES.flatMap(([fg, bg]) => {
    const grounds = coloursOf(tokens[bg] ?? '', tokens)?.map((colour) => over(colour, PAPER));
    if (!grounds) return [];
    const worst = (text: string): number => Math.min(...grounds.flatMap((ground) => (coloursOf(text, tokens) ?? [ground]).map((colour) => contrastOf(over(colour, ground), ground))));
    return worst(tokens[fg] ?? '') >= 4.5 ? [] : [[fg, STRIP_TEXT.reduce((a, b) => (worst(a) >= 4.5 || worst(a) >= worst(b) ? a : b))]];
  });
  return better.length === 0 ? tokens : { ...tokens, ...Object.fromEntries(better) };
}

/**
 * The colour roles of a seed in this style (without the error roles) and layer 3 again, for one section: a CSS
 * variable resolves where it is declared, so layer 3 must be declared on the section to follow its roles.
 */
export function sectionLook(style: Style, seed: string, mode: Mode): Record<string, string> {
  if (style.base === 'leeg') {
    const leeg = leegColours(mode, seed);
    return readableBox({ ...leeg.roles, ...withDashes({ ...rustigExpressive.components, ...style.components }), ...leeg.marks, ...ownLayers(style.values, mode).components });
  }
  const roles = Object.entries(rolesOf(seed, mode, style.contrast, style.scheme)).filter(([name]) => !DASHBOARD_ROLES.has(name));
  // the section's own colour wins over the theme's roles; what the theme sets of the parts stays
  return readableBox({ ...Object.fromEntries(roles), ...withDashes({ ...rustigExpressive.components, ...style.components }), ...ownLayers(style.values, mode).components });
}

/** The names a section palette sets; the same for every style and seed. */
export const SECTION_NAMES: readonly string[] = Object.freeze([
  ...[...COLOR_ROLES, ...EXTRA_ROLES].map((role) => `--c-${role}`).filter((name) => !DASHBOARD_ROLES.has(name)),
  ...Object.keys(rustigExpressive.components).map((name) => `--${name}`),
]);
