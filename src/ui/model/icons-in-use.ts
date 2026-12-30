import { generateDashboard } from '../../dashboard/generate';
import type { TileSpec } from '../../dashboard/types';
import type { HomeySnapshot } from '../../homey/types';
import type { MessageKey, Translate } from '../../i18n';
import { drawnTiles } from '../../layout/board';
import { canIconFile } from '../../layout/tiles';
import type { HubLayout } from '../../layout/types';
import type { Store } from '../../state/store';
import type { TemplateKind } from '../../templates/types';
import type { IconName } from '../icons/icons';
import { ICON_LIBRARY, isLibraryIcon } from '../icons/library';
import { iconFor } from './icon-for';
import { saysReal } from './tile-icon';

/** An icon that tiles show, what it is called, on how many of them it stands, and on how many of those a real state is said. */
export interface IconInUse { icon: IconName; name: string; count: number; real: number }

/** As many as a list to choose from can hold. */
export const MOST_ICONS = 60;

const upper = (text: string, locale: string): string => text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);

/** What an icon is called where it can be chosen; null for one that is not in that list. */
export function iconName(name: string, t: Translate): string | null {
  const found = ICON_LIBRARY.flatMap(({ icons }) => icons).find((icon) => icon.name === name);
  return found ? upper(found[t.language], t.locale) : null;
}

/** Which kind of tile has an icon that is not in that list, or a value of one. */
const KIND_WITH = new Map<string, TemplateKind>([
  ['battery_alert', 'sensor'], ['co2', 'sensor'], ['light_mode', 'sensor'], ['water_damage', 'sensor'], ['devices_other', 'multi'],
  ['settings_remote', 'button'], ['touch_app', 'button'], ['play_arrow', 'flow'], ['mode_heat', 'climate'], ['vertical_shades', 'cover'],
  ['shield_lock', 'guard'], ['range_hood', 'fan'], ['cleaning_services', 'vacuum'], ['dishwasher', 'appliance'], ['electric_car', 'car'],
  ['door_open', 'fridge'], ['oven_gen', 'cooking'], ['skillet_cooktop', 'cooking'], ['humidity_low', 'humidity'], ['humidity_high', 'humidity'],
]);

/** What an icon is called when no tile tells what it stands for: always in words, also for one that is not known here. */
export function iconWords(name: string, t: Translate): string {
  const kind = KIND_WITH.get(name);
  return iconName(name, t) ?? t(kind ? `css.kind.${kind}` : 'style.kindsUnknown');
}

/** What a tile is about, for an icon without words of its own. */
function aboutTile(spec: TileSpec, snapshot: HomeySnapshot, t: Translate): string {
  const id = spec.kind === 'sensor' || spec.kind === 'generic' ? spec.capabilityId : null;
  const title = id === null || spec.kind === 'flow' || spec.kind === 'widget' ? undefined : snapshot.devices[spec.deviceId]?.capabilities[id]?.title.trim();
  return title || t(`css.kind.${spec.kind}` as MessageKey);
}

/** Everything that is drawn on the dashboards now; one that nobody arranged fills itself. */
export const drawnSpecs = (layout: HubLayout, snapshot: HomeySnapshot, locale: string): TileSpec[] => layout.dashboards.flatMap(({ sections }) =>
  (sections ? sections.flatMap(({ tiles }) => drawnTiles(tiles, snapshot).map(({ spec }) => spec))
    : generateDashboard(snapshot, { grouping: layout.grouping ?? 'type', locale }).sections.flatMap(({ tiles }) => tiles)));

/**
 * The icons that tiles of this house show, the ones on most of them first. A tile with a photo or an icon of its own out of
 * the files shows another one than its usual, and a tank, a camera and a widget have none.
 */
export function iconsInUse(layout: HubLayout, store: Pick<Store, 'getSnapshot'>, t: Translate, most = MOST_ICONS): IconInUse[] {
  const snapshot = store.getSnapshot();
  if (!snapshot) return [];
  const found = new Map<IconName, IconInUse>();
  for (const spec of drawnSpecs(layout, snapshot, t.locale)) {
    if (!canIconFile(spec) || spec.photo !== undefined || spec.iconFile) continue;
    const device = spec.kind === 'flow' || spec.kind === 'widget' ? undefined : snapshot.devices[spec.deviceId];
    const icon = spec.icon && isLibraryIcon(spec.icon) ? spec.icon : iconFor(spec, device);
    const before = found.get(icon) ?? { icon, name: iconName(icon, t) ?? aboutTile(spec, snapshot, t), count: 0, real: 0 };
    found.set(icon, { ...before, count: before.count + 1, real: before.real + (saysReal(spec, device) ? 1 : 0) });
  }
  return [...found.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, t.locale)).slice(0, most);
}
