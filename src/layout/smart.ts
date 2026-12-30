import { isDeviceTile, TANK_LEVEL, type CapRef, type Limits, type ShowRule, type Smart, type TileSpec } from '../dashboard/types';
import type { ScreenKind } from '../smart/screens';
import { capRefs } from './refs';
import type { SectionLayout, TileLayout } from './types';

/** The values of a tile that can have limits: its number, the level of a tank, the values of a multi-value tile. */
export function limitKeys(spec: TileSpec): string[] {
  switch (spec.kind) {
    case 'sensor': return [spec.capabilityId];
    case 'tank': return [TANK_LEVEL];
    case 'multi': return spec.capabilityIds;
    default: return [];
  }
}

/** The limits of the values still on the tile; undefined when none is left. */
export function fitLimits(spec: TileSpec, limits: Limits | undefined): Limits | undefined {
  if (!limits) return undefined;
  const entries = limitKeys(spec).flatMap((key): [string, Limits[string]][] => (Object.hasOwn(limits, key) ? [[key, limits[key]!]] : []));
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/** Whether a tile can follow what it shows itself, and have a tap of its own: a tile of a device. */
export const canSelf = (spec: TileSpec): boolean => isDeviceTile(spec);

export const isSelfRule = (rule: ShowRule): rule is Extract<ShowRule, { self: unknown }> => 'self' in rule;

/** The value a condition looks at, or null for one on the tile itself. */
export const ruleValue = (rule: ShowRule): CapRef | null => ('value' in rule ? rule.value : null);

/** What the conditions look at: per value its device and the value, as the names of a layout know them. */
export const ruleRefs = (rules: readonly ShowRule[] | undefined): string[] =>
  [...new Set((rules ?? []).flatMap((rule) => { const value = ruleValue(rule); return value ? capRefs(value) : []; }))];

/** The kinds of screen, in the order they are kept in. */
export const SCREEN_KINDS: readonly ScreenKind[] = ['phone', 'tablet', 'wall', 'laptop'];

/** The screens that something is on, once each and in one order; undefined for none that can be, and for all of them: that is every screen. */
export function screensOf(raw: unknown): ScreenKind[] | undefined {
  const screens = Array.isArray(raw) ? SCREEN_KINDS.filter((kind) => raw.includes(kind)) : [];
  return screens.length > 0 && screens.length < SCREEN_KINDS.length ? screens : undefined;
}

/** What a stored tile says of when and where it shows, its gestures and its limits, for the spec it is drawn as; only what is there. */
export function smartOf(tile: Pick<TileLayout, 'show' | 'tap' | 'limits' | 'hold' | 'double' | 'screens'>, spec: TileSpec): Smart {
  const limits = fitLimits(spec, tile.limits);
  return {
    ...(tile.show ? { show: tile.show } : {}),
    ...(tile.tap && isDeviceTile(spec) ? { tap: tile.tap } : {}),
    ...(limits ? { limits } : {}),
    ...(tile.hold && isDeviceTile(spec) ? { hold: tile.hold } : {}),
    ...(tile.double && isDeviceTile(spec) ? { double: tile.double } : {}),
    ...(tile.screens ? { screens: tile.screens } : {}),
  };
}

/** The conditions and the screens of a stored section, when it has any. */
export const sectionShow = (section: SectionLayout): Pick<Smart, 'show' | 'screens'> =>
  ({ ...(section.show ? { show: section.show } : {}), ...(section.screens ? { screens: section.screens } : {}) });
