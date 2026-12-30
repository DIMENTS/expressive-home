import type { TileTemplate } from '../templates/types';
import type { SlotBinding, Slots, ValueText } from '../value-text/types';
import { pagesOf } from './pages';
import { capRefs } from './refs';
import type { DashboardLayout, HeroChoice, HubLayout, SectionLayout, TileLayout } from './types';

// The devices that the texts and the templates of the tiles of a layout name, and those a theme or the whole house names.
// They stand apart from what a tile stands on: when such a device goes, only its place in the text or for the template
// goes, and the tile, text and section stay.

type Change = (slots: Slots) => Slots | undefined;

/** The same list when `change` changes nothing in it. */
export function each<T>(list: T[], change: (item: T) => T): T[] {
  const next = list.map(change);
  return next.every((item, index) => item === list[index]) ? list : next;
}

/** `item` with some of its fields changed, the ones that are undefined left out; the same object when they all are as they were. */
export function withFields<T extends object>(item: T, fields: Partial<T>): T {
  const changed = (Object.keys(fields) as (keyof T)[]).filter((key) => fields[key] !== item[key]);
  if (changed.length === 0) return item;
  const next = { ...item, ...fields };
  for (const key of changed) if (next[key] === undefined) delete next[key];
  return next;
}

/**
 * The layout after `change` of the devices of every text and template, of every theme and of the house, in that order;
 * undefined is none left. The one place that knows where they can stand; what does not change stays the same object.
 */
function mapSlots(layout: HubLayout, change: Change): HubLayout {
  const textOf = (text: ValueText | undefined): ValueText | undefined => text && withFields(text, { slots: text.slots && change(text.slots) });
  const heroOf = (hero: HeroChoice): HeroChoice => withFields(hero, { nameText: textOf(hero.nameText), lineText: textOf(hero.lineText) });
  const templateOf = (template: TileTemplate): TileTemplate => (template.use !== false && template.slots ? withFields(template, { slots: change(template.slots) }) : template);
  const tileOf = (tile: TileLayout): TileLayout => (tile.spec.kind === 'widget'
    ? withFields(tile, { spec: withFields(tile.spec, { values: textOf(tile.spec.values) }) })
    : withFields(tile, { template: tile.template && templateOf(tile.template) }));
  const sectionOf = (section: SectionLayout): SectionLayout =>
    withFields(section, { title: textOf(section.title), hero: section.hero && heroOf(section.hero), tiles: each(section.tiles, tileOf) });
  const dashboardOf = (dashboard: DashboardLayout): DashboardLayout =>
    withFields(dashboard, { greeting: textOf(dashboard.greeting), arrangement: pagesOf(dashboard) ? withFields(pagesOf(dashboard)!, { value: textOf(pagesOf(dashboard)!.value) }) : dashboard.arrangement, sections: dashboard.sections && each(dashboard.sections, sectionOf) });
  const themesOf = (themes: Record<string, Slots>): Record<string, Slots> | undefined => {
    const next = Object.entries(themes).map(([id, slots]) => [id, change(slots)] as const);
    if (next.every(([id, slots]) => slots === themes[id])) return themes;
    const left = next.filter((entry): entry is [string, Slots] => entry[1] !== undefined);
    return left.length > 0 ? Object.fromEntries(left) : undefined;
  };
  return withFields(layout, {
    dashboards: each(layout.dashboards, dashboardOf),
    themeSlots: layout.themeSlots && themesOf(layout.themeSlots),
    houseSlots: layout.houseSlots && change(layout.houseSlots),
  });
}

/** What one place stands on: its device and, when it is one value, that value. */
const bindingRefs = ({ deviceId, capabilityId }: SlotBinding): string[] => (capabilityId === undefined ? [deviceId] : capRefs({ deviceId, capabilityId }));

/** Every device, or one value of it, that a layout names in a text, for a template of a tile, for a theme or for the house. */
export function layoutBindings(layout: HubLayout): SlotBinding[] {
  const found: SlotBinding[] = [];
  mapSlots(layout, (slots) => { found.push(...Object.values(slots)); return slots; });
  return found;
}

/** What all of those stand on. */
export const layoutSlotRefs = (layout: HubLayout): string[] => [...new Set(layoutBindings(layout).flatMap(bindingRefs))];

/** The layout without the places of what is gone, a device or one value; the same object when none of them goes. */
export function withoutSlots(layout: HubLayout, gone: ReadonlySet<string>): HubLayout {
  return mapSlots(layout, (slots) => {
    const all = Object.entries(slots);
    const left = all.filter(([, binding]) => !bindingRefs(binding).some((ref) => gone.has(ref)));
    return left.length === all.length ? slots : left.length > 0 ? Object.fromEntries(left) : undefined;
  });
}

/**
 * The layout without the places of themes that were thrown away; the same object when none goes. `gone` are only themes
 * that were seen to go once the themes were loaded: whoever does not know gives none, and the places of a theme that is
 * not known here stay.
 */
export function withoutLostThemes(layout: HubLayout, gone: readonly string[]): HubLayout {
  const all = Object.entries(layout.themeSlots ?? {});
  const left = all.filter(([id]) => !gone.includes(id));
  return left.length === all.length ? layout : withFields(layout, { themeSlots: left.length > 0 ? Object.fromEntries(left) : undefined });
}
