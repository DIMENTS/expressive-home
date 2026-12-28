import {
  Blend, DynamicScheme, Hct, SchemeMonochrome, SchemeNeutral, SchemeTonalSpot, SchemeVibrant, TonalPalette, Variant, argbFromHex, hexFromArgb,
} from '@material/material-color-utilities';
import { SHAPE_TOKENS } from './shapes';
import type { Mode, ModePreference, ThemeDefinition, ShownSettings } from './types';

export const COLOR_ROLES: string[] = [
  'primary', 'on-primary', 'primary-container', 'on-primary-container',
  'secondary', 'on-secondary', 'secondary-container', 'on-secondary-container',
  'tertiary', 'on-tertiary', 'tertiary-container', 'on-tertiary-container',
  'error', 'on-error', 'error-container', 'on-error-container',
  'surface', 'surface-dim', 'surface-bright',
  'surface-container-lowest', 'surface-container-low', 'surface-container',
  'surface-container-high', 'surface-container-highest',
  'on-surface', 'on-surface-variant', 'outline', 'outline-variant',
  'inverse-surface', 'inverse-on-surface', 'inverse-primary',
];

/** Roles the scheme also offers, outside the 31 that carry a surface or text colour. */
export const EXTRA_ROLES: string[] = ['scrim', 'shadow'];

const toCamelCase = (role: string): string => role.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

export function isValidSeed(text: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(text);
}

/** With the sun is decided by the page from the weather; what reaches here without it follows the system. */
export function resolveMode(preference: ModePreference, systemPrefersDark: boolean): Mode {
  if (preference === 'auto' || preference === 'sun') return systemPrefersDark ? 'dark' : 'light';
  return preference;
}

/** How much colour the roles get from the seed: from none to a lot. */
export type SchemeName = 'monochrome' | 'neutral' | 'tonalSpot' | 'vibrant';
const SCHEMES = { monochrome: SchemeMonochrome, neutral: SchemeNeutral, tonalSpot: SchemeTonalSpot, vibrant: SchemeVibrant } as const;

export function colorTokens(seed: string, mode: Mode, contrast: number, schemeName: SchemeName = 'tonalSpot'): Record<string, string> {
  const scheme = new SCHEMES[schemeName](Hct.fromInt(argbFromHex(seed)), mode === 'dark', contrast);
  const tokens: Record<string, string> = {};
  for (const role of [...COLOR_ROLES, ...EXTRA_ROLES]) {
    const argb = (scheme as unknown as Record<string, number>)[toCamelCase(role)]!;
    tokens[`--c-${role}`] = hexFromArgb(argb).toLowerCase();
  }
  return tokens;
}

/** The roles of attention, beside those of the scheme: an amber in every style. */
export const WARN_ROLES: readonly string[] = Object.freeze(['warn', 'on-warn', 'warn-container', 'on-warn-container']);
const WARN_AMBER = '#f4a300';
/** Towards red, harmonising would make attention look like danger; towards green, like a lime. */
const WARN_HUE = { min: 70, max: 95 } as const;

/**
 * Attention: an amber moved a little towards the seed, as the error roles are worked out, with the same contrast. Its
 * hue stays between 70° and 95°, so it never reads as the red of danger.
 */
export function warnRoles(seed: string, mode: Mode, contrast: number): Record<string, string> {
  const amber = Hct.fromInt(Blend.harmonize(argbFromHex(WARN_AMBER), argbFromHex(seed)));
  const hue = Math.min(WARN_HUE.max, Math.max(WARN_HUE.min, amber.hue));
  const scheme = new DynamicScheme({
    sourceColorHct: Hct.fromInt(argbFromHex(seed)), variant: Variant.TONAL_SPOT, contrastLevel: contrast, isDark: mode === 'dark',
    errorPalette: TonalPalette.fromHueAndChroma(hue, amber.chroma),
  });
  const colours = [scheme.error, scheme.onError, scheme.errorContainer, scheme.onErrorContainer];
  return Object.fromEntries(WARN_ROLES.map((role, index) => [`--c-${role}`, hexFromArgb(colours[index]!).toLowerCase()]));
}

const withDashes = (values: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(values).map(([name, value]) => [`--${name}`, value]));

/** Every CSS custom property of the theme: colour roles, the four shapes, then layer 2, density and layer 3. */
export function computeTokens(definition: ThemeDefinition, settings: ShownSettings, systemPrefersDark: boolean): Record<string, string> {
  const seed = isValidSeed(settings.seed) ? settings.seed : definition.color.defaultSeed;
  const mode = resolveMode(settings.mode, systemPrefersDark);
  return {
    ...colorTokens(seed, mode, definition.color.contrast),
    ...warnRoles(seed, mode, definition.color.contrast),
    ...SHAPE_TOKENS,
    ...withDashes(definition.system),
    ...withDashes(definition.density[settings.density]),
    ...withDashes(definition.components),
  };
}

/** The colour roles that always stay the dashboard's: danger, faults, no connection and attention read the same everywhere. */
const DASHBOARD_ROLES = new Set(['--c-error', '--c-on-error', '--c-error-container', '--c-on-error-container', ...WARN_ROLES.map((role) => `--c-${role}`)]);

/**
 * The colour roles of a seed (without the error roles, which stay the dashboard's) and layer 3 again, for one
 * section: a CSS variable resolves where it is declared, so layer 3 must be declared on the section to follow its roles.
 */
export function sectionTokens(definition: ThemeDefinition, seed: string, mode: Mode): Record<string, string> {
  const roles = Object.entries(colorTokens(seed, mode, definition.color.contrast)).filter(([name]) => !DASHBOARD_ROLES.has(name));
  return { ...Object.fromEntries(roles), ...withDashes(definition.components) };
}

export function applyTokens(target: { style: { setProperty(name: string, value: string): void } }, tokens: Record<string, string>): void {
  for (const [name, value] of Object.entries(tokens)) target.style.setProperty(name, value);
}

const READS = /var\(\s*(--[\w-]+)/g;

/**
 * The tokens that some styles read, and every token their values read in turn: all an element needs to show its own
 * look when nothing else inside it reads a token. A token that nothing reads changes nothing, but costs time to set.
 */
export function tokensRead(tokens: Record<string, string>, styles: string): Record<string, string> {
  const needed = new Set<string>();
  const waiting = [...styles.matchAll(READS)].map((match) => match[1]!);
  for (let name = waiting.pop(); name !== undefined; name = waiting.pop()) {
    if (needed.has(name) || !Object.hasOwn(tokens, name)) continue;
    needed.add(name);
    for (const match of tokens[name]!.matchAll(READS)) waiting.push(match[1]!);
  }
  return Object.fromEntries(Object.entries(tokens).filter(([name]) => needed.has(name)));
}
