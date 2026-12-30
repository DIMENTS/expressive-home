import { isDeviceTile, type PopupTarget, type TileSize, type TileSpec } from '../dashboard/types';
import { phoneSizesIn } from './phone';
import { isPages, pagesOf } from './pages';
import { canPhoto, mapPhotos } from './photos';
import { planRefs, tileRefs } from './refs';
import { each, layoutSlotRefs, withFields } from './slots';
import { ruleRefs, smartOf } from './smart';
import { canIconFile, fitCols, fitRows, fitSize } from './tiles';
import { OVERVIEW_ID, type DashboardLayout, type HeroChoice, type HubLayout, type SectionLayout, type TileLayout } from './types';

/**
 * What a page sends along when it saves: the kinds of tile it knows, beyond those every version knows, the width on a
 * phone, conditions, tap and limits, flexible layouts, texts with values, pop-ups, photos, what holding and a double tap
 * do, on which screens something is, templates of tiles, icons of the library on them, panels over the whole screen, and
 * floor plans: 'plan' is everything of one, also what is not drawn of it yet. The decimals chosen for values. And the pages of a
 * small panel.
 */
export const KNOWN_KINDS = [
  'widget', 'widget:weather', 'widget:energy', 'widget:calendar', 'widget:mood', 'widget:logic', 'widget:care', 'widget:people', 'widget:timeline', 'widget:chart', 'widget:list',
  'house:mower', 'house:fridge', 'house:cooking', 'house:humidity', 'house:camera', 'phone-size', 'smart', 'free-layout', 'value-text', 'popups', 'photo',
  'gestures',
  'screens',
  'templates',
  'icon-file',
  'panel-full',
  'plan',
  'places',
  'pages',
] as const;

/** Widgets that came after widgets themselves: a page knows them by name. */
const NAMED_LATER: readonly string[] = ['weather', 'energy', 'calendar', 'mood', 'logic', 'care', 'people', 'timeline', 'chart', 'list'];
/** Tiles of a house that came later: a page knows them by kind. */
const HOUSE_LATER: readonly string[] = ['mower', 'fridge', 'cooking', 'humidity', 'camera'];

/** What a page says it knows when it saves. */
export const knowsOf = (raw: unknown): readonly string[] => {
  const knows = typeof raw === 'object' && raw !== null ? (raw as { knows?: unknown }).knows : undefined;
  return Array.isArray(knows) ? knows.filter((kind): kind is string => typeof kind === 'string') : [];
};

/** Whether what a page saves comes from a page that knows widgets. */
export const knowsWidgets = (raw: unknown): boolean => knowsOf(raw).includes('widget');

/** Whether a page that says this could have left a widget out on purpose. */
const couldKnow = (tile: TileLayout, knows: readonly string[]): boolean => {
  if (HOUSE_LATER.includes(tile.spec.kind)) return knows.includes(`house:${tile.spec.kind}`);
  return tile.spec.kind !== 'widget' || (knows.includes('widget') && (!NAMED_LATER.includes(tile.spec.widget) || knows.includes(`widget:${tile.spec.widget}`)));
};

/** Whether anything of what a page saved could be a widget or a tile of a house it did not know. */
export const mayMissWidgets = (raw: unknown): boolean => KNOWN_KINDS.some((kind) => !knowsOf(raw).includes(kind));

/**
 * The layouts a page saved, with the widgets and tiles of a house it did not know put back where they were: such a page never showed them,
 * so leaving them out is no choice of anybody. A section or dashboard it removed takes its widgets along. What it moved, or
 * chose for a panel that was empty there, stays: a tile is never there twice, and a panel has only one.
 */
export function keepWidgets(incoming: Record<string, HubLayout>, current: Record<string, HubLayout>, knows: readonly string[] = []): Record<string, HubLayout> {
  return Object.fromEntries(Object.entries(incoming).map(([hubId, layout]) => {
    const before = current[hubId];
    if (!before) return [hubId, layout];
    const placed = new Set(sectionsOf(layout).flatMap((s) => s.tiles.map((tile) => tile.id)));
    const dashboards = layout.dashboards.map((dashboard) => {
      const was = before.dashboards.find((d) => d.id === dashboard.id);
      if (!dashboard.sections || !was?.sections) return dashboard;
      const sections = dashboard.sections.map((section) => {
        const old = was.sections!.find((s) => s.id === section.id);
        if (!old || (dashboard.arrangement?.kind === 'panel' && section.tiles.length > 0)) return section;
        const tiles: TileLayout[] = [...section.tiles];
        old.tiles.forEach((tile, index) => {
          if (!couldKnow(tile, knows) && !placed.has(tile.id)) tiles.splice(Math.min(index, tiles.length), 0, tile);
        });
        return tiles.length === section.tiles.length ? section : { ...section, tiles };
      });
      return { ...dashboard, sections };
    });
    return [hubId, { ...layout, dashboards }];
  }));
}

/** Whether what a page saves comes from a page that knows the width of a tile on a phone. */
export const knowsPhoneSizes = (raw: unknown): boolean => knowsOf(raw).includes('phone-size');

/**
 * The layouts a page that does not know the width on a phone saved, with the widths that were chosen there put back:
 * by tile id across the whole layout, since such a page may have moved a tile elsewhere. A size it changed is the
 * width on a phone too: the last choice counts. The automatic Overzicht keeps the widths beside it, also when such a
 * page set it back to automatic.
 */
export function keepPhoneSizes(incoming: Record<string, HubLayout>, current: Record<string, HubLayout>): Record<string, HubLayout> {
  return Object.fromEntries(Object.entries(incoming).map(([hubId, layout]) => {
    const before = current[hubId];
    if (!before) return [hubId, layout];
    const was = new Map(before.dashboards.flatMap((d) => (d.sections ?? []).flatMap((s) => s.tiles.map((tile): [string, TileLayout] => [tile.id, tile]))));
    const beside = Object.assign({}, ...before.dashboards.map((d) => d.phoneSizes ?? {})) as Record<string, TileSize>;
    const tileOf = (tile: TileLayout): TileLayout => {
      if (tile.phoneSize !== undefined) return tile;
      const old = was.get(tile.id);
      const phoneSize = old ? (old.size === tile.size ? old.phoneSize : tile.size) : Object.hasOwn(beside, tile.id) ? beside[tile.id] : undefined;
      return phoneSize === undefined ? tile : { ...tile, phoneSize: fitSize(tile.spec.kind, phoneSize) };
    };
    const dashboards = layout.dashboards.map((dashboard) => {
      if (dashboard.sections === null) {
        // set back to automatic: the widths its own tiles had stay beside it
        const previous = before.dashboards.find((d) => d.id === dashboard.id);
        const kept = previous?.sections ? phoneSizesIn(previous.sections) : previous?.phoneSizes;
        return dashboard.phoneSizes === undefined && kept ? { ...dashboard, phoneSizes: kept } : dashboard;
      }
      return { ...dashboard, sections: dashboard.sections.map((section) => ({ ...section, tiles: section.tiles.map(tileOf) })) };
    });
    return [hubId, { ...layout, dashboards }];
  }));
}

/** Whether what a page saves comes from a page that knows conditions, an own tap and limits. */
export const knowsSmart = (raw: unknown): boolean => knowsOf(raw).includes('smart');

const sectionsOf = (layout: HubLayout): SectionLayout[] => layout.dashboards.flatMap((d) => d.sections ?? []);
const byId = <T extends { id: string }>(items: readonly T[]): Map<string, T> => new Map(items.map((item): [string, T] => [item.id, item]));

/** The names of a layout with those of `refs` that a page forgot put back, as far as they were known. */
function namesWith(names: Record<string, string>, before: Record<string, string>, refs: Iterable<string>): Record<string, string> {
  const all = { ...names };
  for (const ref of refs) if (!Object.hasOwn(all, ref) && Object.hasOwn(before, ref)) all[ref] = before[ref]!;
  return all;
}

/**
 * The layouts a page that does not know conditions, an own tap and limits saved, with those put back: by the id of the
 * tile or section across the whole layout, since such a page may have moved a tile; the limits only of a value still on
 * the tile. The names of what the conditions look at come back too. What such a page removed stays removed.
 */
export function keepSmart(incoming: Record<string, HubLayout>, current: Record<string, HubLayout>): Record<string, HubLayout> {
  return Object.fromEntries(Object.entries(incoming).map(([hubId, layout]) => {
    const before = current[hubId];
    if (!before) return [hubId, layout];
    const tilesWere = new Map(sectionsOf(before).flatMap((s) => s.tiles.map((tile): [string, TileLayout] => [tile.id, tile])));
    const sectionsWere = new Map(sectionsOf(before).map((s): [string, SectionLayout] => [s.id, s]));
    const refs = new Set<string>();
    const tileOf = (tile: TileLayout): TileLayout => {
      const old = tilesWere.get(tile.id);
      if (!old) return tile;
      const { show, tap, limits } = smartOf(old, tile.spec);
      const kept = { ...tile, ...(tile.show || !show ? {} : { show }), ...(tile.tap || !tap ? {} : { tap }), ...(tile.limits || !limits ? {} : { limits }) };
      ruleRefs(kept.show).forEach((ref) => refs.add(ref));
      return kept;
    };
    const sectionOf = (section: SectionLayout): SectionLayout => {
      const tiles = section.tiles.map(tileOf);
      const show = section.kind === 'hero' || section.show ? undefined : sectionsWere.get(section.id)?.show;
      ruleRefs(show ?? section.show).forEach((ref) => refs.add(ref));
      return { ...section, tiles, ...(show ? { show } : {}) };
    };
    const dashboards = layout.dashboards.map((dashboard) => (dashboard.sections === null ? dashboard : { ...dashboard, sections: dashboard.sections.map(sectionOf) }));
    return [hubId, { ...layout, dashboards, names: namesWith(layout.names, before.names, refs) }];
  }));
}

/** Whether what a page saves comes from a page that knows flexible layouts and free tile sizes. */
export const knowsFreeLayout = (raw: unknown): boolean => knowsOf(raw).includes('free-layout');

/**
 * Whether a section that filled a panel is still the floor plan it was, after a page that does not know those: it draws one
 * of the tiles. Only other tiles are a choice for the whole of the panel. No tile is none: who empties a panel there takes the
 * section away, while a section stays without tiles when the device of the one it drew was gone and could be forgotten.
 */
const staysPlan = (section: SectionLayout, old: SectionLayout | undefined): boolean =>
  old?.plan !== undefined && (section.tiles.length === 0 || section.tiles.some(({ id }) => old.tiles.some((tile) => tile.id === id)));

/** Whether sections can fill a panel: one at most, with one tile at most, or with the floor plan that filled it `before`. */
const satisfiesPanel = (sections: SectionLayout[], before: readonly SectionLayout[] | null): boolean =>
  sections.length <= 1 && sections.every((s) => s.kind !== 'hero' && (s.tiles.length <= 1 || staysPlan(s, before?.find((old) => old.id === s.id))));

/**
 * The layouts a page that does not know flexible layouts saved, with dashboard arrangements, section display options
 * and tile column/row sizes restored where still valid. A panel arrangement is restored only if the incoming dashboard
 * still satisfies the panel invariant (`satisfiesPanel`) and is not automatic.
 */
export function keepFreeLayout(incoming: Record<string, HubLayout>, current: Record<string, HubLayout>): Record<string, HubLayout> {
  return Object.fromEntries(Object.entries(incoming).map(([hubId, layout]) => {
    const before = current[hubId];
    if (!before) return [hubId, layout];
    const tilesWere = new Map(sectionsOf(before).flatMap((s) => s.tiles.map((tile): [string, TileLayout] => [tile.id, tile])));
    const sectionsWere = new Map(sectionsOf(before).map((s): [string, SectionLayout] => [s.id, s]));
    const tileOf = (tile: TileLayout): TileLayout => {
      const old = tilesWere.get(tile.id);
      if (!old) return tile;
      const cols = tile.cols === undefined && old.cols !== undefined && (old.size === tile.size || tile.spec.kind === 'flow')
        ? fitCols(tile.spec.kind, old.cols, tile.size)
        : undefined;
      const rows = tile.rows === undefined && old.rows !== undefined
        ? fitRows(tile.spec.kind, old.rows)
        : undefined;
      return {
        ...tile,
        ...(cols === undefined ? {} : { cols }),
        ...(rows === undefined ? {} : { rows }),
      };
    };
    const sectionOf = (section: SectionLayout): SectionLayout => {
      const tiles = section.tiles.map(tileOf);
      const old = sectionsWere.get(section.id);
      const span = section.span === undefined && old?.span && old.span !== 1 ? old.span : undefined;
      const frame = section.kind !== 'hero' && section.frame === undefined && old?.frame === false ? false : undefined;
      const heading = section.kind !== 'hero' && section.heading === undefined && old?.heading === false ? false : undefined;
      return {
        ...section,
        tiles,
        ...(span === undefined ? {} : { span }),
        ...(frame === false ? { frame: false as const } : {}),
        ...(heading === false ? { heading: false as const } : {}),
      };
    };
    const dashboards = layout.dashboards.map((dashboard) => {
      if (dashboard.sections === null) return dashboard;
      const sections = dashboard.sections.map(sectionOf);
      const oldBoard = before.dashboards.find((d) => d.id === dashboard.id);
      let arrangement = dashboard.arrangement;
      if (arrangement === undefined && oldBoard?.arrangement !== undefined) {
        if (oldBoard.arrangement.kind === 'grid' || satisfiesPanel(sections, oldBoard.sections)) {
          arrangement = oldBoard.arrangement;
        }
      }
      return { ...dashboard, sections, ...(arrangement ? { arrangement } : {}) };
    });
    return [hubId, { ...layout, dashboards }];
  }));
}

const eachLayout = (layouts: Record<string, HubLayout>, change: (layout: HubLayout) => HubLayout): Record<string, HubLayout> =>
  Object.fromEntries(Object.entries(layouts).map(([hubId, layout]) => [hubId, change(layout)]));

/** A layout with its sections and dashboards changed; the same object when nothing in it is. */
const withSections = (layout: HubLayout, sectionOf: (section: SectionLayout) => SectionLayout, dashboardOf: (dashboard: DashboardLayout) => DashboardLayout = (d) => d): HubLayout =>
  withFields(layout, { dashboards: each(layout.dashboards, (d) => dashboardOf(withFields(d, { sections: d.sections && each(d.sections, sectionOf) }))) });

/** Whether what a page saves comes from a page that knows texts with values. */
export const knowsValueText = (raw: unknown): boolean => knowsOf(raw).includes('value-text');

/** A layout without any text with values, and without the devices that a theme or the house names; the same object when it has none. */
function plainOf(layout: HubLayout): HubLayout {
  const specOf = (spec: TileSpec): TileSpec => (spec.kind === 'widget' ? withFields(spec, { values: undefined }) : spec);
  const sectionOf = (section: SectionLayout): SectionLayout => withFields(section, {
    title: undefined, counter: undefined, hero: section.hero && withFields(section.hero, { nameText: undefined, lineText: undefined }),
    tiles: each(section.tiles, (tile) => withFields(tile, { spec: specOf(tile.spec) })),
  });
  return withFields(withSections(layout, sectionOf, (dashboard) => withFields(dashboard, { greeting: undefined })), { themeSlots: undefined, houseSlots: undefined });
}

/**
 * What a page that does not know texts with values saved, without those: it sends along what it was given, also after it
 * changed the plain text or after another page took them away. So nothing in them is a choice of anybody there.
 */
export const withoutValueText = (layouts: Record<string, HubLayout>): Record<string, HubLayout> => eachLayout(layouts, plainOf);

/**
 * The layouts a page that does not know texts with values saved, with those put back: by the id of the dashboard, section
 * or tile across the whole layout, since such a page may have moved a tile. A text with values stands in the place of a
 * plain one, which is what such a page shows: when it changed the plain one, that counts and the text with values goes. With
 * the title of a section goes that its count is not shown, for only the title said that count. The greeting stays also on the
 * automatic Overzicht, and so do the devices that a theme or the house names. The names of the devices in all of them come
 * back too. What such a page removed stays removed.
 */
export function keepValueText(incoming: Record<string, HubLayout>, current: Record<string, HubLayout>): Record<string, HubLayout> {
  return Object.fromEntries(Object.entries(incoming).map(([hubId, layout]) => {
    const before = current[hubId];
    if (!before) return [hubId, layout];
    const boardsWere = byId(before.dashboards);
    const sectionsWere = byId(sectionsOf(before));
    const tilesWere = byId(sectionsOf(before).flatMap((s) => s.tiles));
    const specOf = (spec: TileSpec, old: TileSpec | undefined): TileSpec => {
      if (spec.kind !== 'widget' || spec.values || old?.kind !== 'widget' || !old.values) return spec;
      return spec.widget === old.widget && spec.settings['text'] === old.settings['text'] ? { ...spec, values: old.values } : spec;
    };
    const tileOf = (tile: TileLayout): TileLayout => ({ ...tile, spec: specOf(tile.spec, tilesWere.get(tile.id)?.spec) });
    const heroOf = (hero: HeroChoice, old: HeroChoice): HeroChoice => ({
      ...hero,
      ...(!hero.nameText && old.nameText && hero.name === old.name ? { nameText: old.nameText } : {}),
      ...(!hero.lineText && old.lineText && JSON.stringify(hero.line) === JSON.stringify(old.line) ? { lineText: old.lineText } : {}),
    });
    const sectionOf = (section: SectionLayout): SectionLayout => {
      const old = sectionsWere.get(section.id);
      const tiles = section.tiles.map(tileOf);
      if (section.kind === 'hero') return { ...section, tiles, hero: section.hero && old?.hero ? heroOf(section.hero, old.hero) : section.hero };
      if (!old || section.name !== old.name) return { ...section, tiles };
      return {
        ...section,
        tiles,
        ...(!section.title && old.title ? { title: old.title } : {}),
        ...(old.counter === false ? { counter: false as const } : {}),
      };
    };
    const dashboardOf = (dashboard: DashboardLayout): DashboardLayout => {
      const greeting = dashboard.greeting ?? boardsWere.get(dashboard.id)?.greeting;
      return { ...dashboard, sections: dashboard.sections && dashboard.sections.map(sectionOf), ...(greeting ? { greeting } : {}) };
    };
    const themeSlots = layout.themeSlots ?? before.themeSlots;
    const houseSlots = layout.houseSlots ?? before.houseSlots;
    const next: HubLayout = { ...layout, dashboards: layout.dashboards.map(dashboardOf), ...(themeSlots ? { themeSlots } : {}), ...(houseSlots ? { houseSlots } : {}) };
    return [hubId, { ...next, names: namesWith(next.names, before.names, layoutSlotRefs(next)) }];
  }));
}

/** Whether what a page saves comes from a page that knows pop-ups. */
export const knowsPopups = (raw: unknown): boolean => knowsOf(raw).includes('popups');

/** A layout without anything of pop-ups; the same object when it has none. */
function flatOf(layout: HubLayout): HubLayout {
  const sectionOf = (section: SectionLayout): SectionLayout =>
    withFields(section, { folded: undefined, tiles: each(section.tiles, (tile) => (tile.tap?.do === 'popup' ? withFields(tile, { tap: undefined }) : tile)) });
  return withFields(withSections(layout, sectionOf, (dashboard) => withFields(dashboard, { inBar: undefined })), { roomsOpen: undefined });
}

/** What a page that does not know pop-ups saved, without those, as for texts with values. */
export const withoutPopups = (layouts: Record<string, HubLayout>): Record<string, HubLayout> => eachLayout(layouts, flatOf);

/**
 * The layouts a page that does not know pop-ups saved, with those put back: the tap that opens one on a tile without
 * another tap, by its id across the whole layout; which sections are collapsed; which dashboards are not in the bar, never
 * the Overzicht; and how a room opens. What such a page removed stays removed.
 */
export function keepPopups(incoming: Record<string, HubLayout>, current: Record<string, HubLayout>): Record<string, HubLayout> {
  return Object.fromEntries(Object.entries(incoming).map(([hubId, layout]) => {
    const before = current[hubId];
    if (!before) return [hubId, layout];
    const boardsWere = byId(before.dashboards);
    const sectionsWere = byId(sectionsOf(before));
    const tilesWere = byId(sectionsOf(before).flatMap((s) => s.tiles));
    const tileOf = (tile: TileLayout): TileLayout => {
      const tap = tilesWere.get(tile.id)?.tap;
      return !tile.tap && tap?.do === 'popup' && isDeviceTile(tile.spec) ? { ...tile, tap } : tile;
    };
    const sectionOf = (section: SectionLayout): SectionLayout => ({
      ...section,
      tiles: section.tiles.map(tileOf),
      ...(section.kind !== 'hero' && sectionsWere.get(section.id)?.folded ? { folded: true as const } : {}),
    });
    const dashboardOf = (dashboard: DashboardLayout): DashboardLayout => ({
      ...dashboard,
      sections: dashboard.sections && dashboard.sections.map(sectionOf),
      ...(dashboard.id !== OVERVIEW_ID && boardsWere.get(dashboard.id)?.inBar === false ? { inBar: false as const } : {}),
    });
    const roomsOpen = layout.roomsOpen ?? before.roomsOpen;
    return [hubId, { ...layout, dashboards: layout.dashboards.map(dashboardOf), ...(roomsOpen ? { roomsOpen } : {}) }];
  }));
}

/** Whether what a page saves comes from a page that knows photos. */
export const knowsPhotos = (raw: unknown): boolean => knowsOf(raw).includes('photo');

/** A layout without any photo or album; the same object when it has none. A floor plan is kept as a whole, with what lies under it. */
const bareOf = (layout: HubLayout): HubLayout => withFields(mapPhotos(layout, (file, place) => (place.at === 'plan' ? file : null)), { albums: undefined });

/** What a page that does not know photos saved, without those, as for texts with values. */
export const withoutPhotos = (layouts: Record<string, HubLayout>): Record<string, HubLayout> => eachLayout(layouts, bareOf);

/**
 * The layouts a page that does not know photos saved, with those put back: in the place of the icon of a tile, by its id
 * across the whole layout, as long as it has the same icon, since another one is a choice for that place; behind sections,
 * never a hero, and dashboards, also the automatic Overzicht; and those of the house, its rooms and albums. What such a
 * page removed stays removed.
 */
export function keepPhotos(incoming: Record<string, HubLayout>, current: Record<string, HubLayout>): Record<string, HubLayout> {
  return Object.fromEntries(Object.entries(incoming).map(([hubId, layout]) => {
    const before = current[hubId];
    if (!before) return [hubId, layout];
    const boardsWere = byId(before.dashboards);
    const sectionsWere = byId(sectionsOf(before));
    const tilesWere = byId(sectionsOf(before).flatMap((s) => s.tiles));
    const tileOf = (tile: TileLayout): TileLayout => {
      const old = tilesWere.get(tile.id);
      return !tile.photo && old?.photo && tile.icon === old.icon && canPhoto(tile.spec) ? { ...tile, photo: old.photo } : tile;
    };
    const sectionOf = (section: SectionLayout): SectionLayout => {
      const backdrop = section.kind === 'hero' ? undefined : section.backdrop ?? sectionsWere.get(section.id)?.backdrop;
      return { ...section, tiles: section.tiles.map(tileOf), ...(backdrop ? { backdrop } : {}) };
    };
    const dashboardOf = (dashboard: DashboardLayout): DashboardLayout => {
      const backdrop = dashboard.backdrop ?? boardsWere.get(dashboard.id)?.backdrop;
      return { ...dashboard, sections: dashboard.sections && dashboard.sections.map(sectionOf), ...(backdrop ? { backdrop } : {}) };
    };
    const { backdrop = before.backdrop, roomPhotos = before.roomPhotos, albums = before.albums } = layout;
    return [hubId, { ...layout, dashboards: layout.dashboards.map(dashboardOf), ...(backdrop ? { backdrop } : {}), ...(roomPhotos ? { roomPhotos } : {}), ...(albums ? { albums } : {}) }];
  }));
}

/** Whether what a page saves comes from a page that knows what holding and a double tap do. */
export const knowsGestures = (raw: unknown): boolean => knowsOf(raw).includes('gestures');

/** A layout without what holding and a double tap do; the same object when it has none. */
const stillOf = (layout: HubLayout): HubLayout =>
  withSections(layout, (section) => withFields(section, { tiles: each(section.tiles, (tile) => withFields(tile, { hold: undefined, double: undefined })) }));

/** What a page that does not know those saved, without them, as for texts with values. */
export const withoutGestures = (layouts: Record<string, HubLayout>): Record<string, HubLayout> => eachLayout(layouts, stillOf);

/**
 * The layouts a page that does not know what holding and a double tap do saved, with those put back: on a tile of a
 * device, by its id across the whole layout. What such a page removed stays removed.
 */
export function keepGestures(incoming: Record<string, HubLayout>, current: Record<string, HubLayout>): Record<string, HubLayout> {
  return Object.fromEntries(Object.entries(incoming).map(([hubId, layout]) => {
    const before = current[hubId];
    if (!before) return [hubId, layout];
    const tilesWere = byId(sectionsOf(before).flatMap((s) => s.tiles));
    const tileOf = (tile: TileLayout): TileLayout => {
      const old = isDeviceTile(tile.spec) ? tilesWere.get(tile.id) : undefined;
      const { hold = old?.hold, double = old?.double } = tile;
      return withFields(tile, { hold, double });
    };
    return [hubId, withSections(layout, (section) => withFields(section, { tiles: each(section.tiles, tileOf) }))];
  }));
}

/** Whether what a page saves comes from a page that knows on which screens something is. */
export const knowsScreens = (raw: unknown): boolean => knowsOf(raw).includes('screens');

/** A layout with everything in it on every screen; the same object when it is. */
const everywhereOf = (layout: HubLayout): HubLayout =>
  withSections(layout, (section) => withFields(section, { screens: undefined, tiles: each(section.tiles, (tile) => withFields(tile, { screens: undefined })) }));

/** What a page that does not know on which screens something is saved, without that, as for texts with values. */
export const withoutScreens = (layouts: Record<string, HubLayout>): Record<string, HubLayout> => eachLayout(layouts, everywhereOf);

/**
 * The layouts a page that does not know on which screens something is saved, with that put back: on tiles of every sort and
 * on sections, never a hero, by their id across the whole layout. What such a page removed stays removed.
 */
export function keepScreens(incoming: Record<string, HubLayout>, current: Record<string, HubLayout>): Record<string, HubLayout> {
  return Object.fromEntries(Object.entries(incoming).map(([hubId, layout]) => {
    const before = current[hubId];
    if (!before) return [hubId, layout];
    const sectionsWere = byId(sectionsOf(before));
    const tilesWere = byId(sectionsOf(before).flatMap((s) => s.tiles));
    const tileOf = (tile: TileLayout): TileLayout => withFields(tile, { screens: tile.screens ?? tilesWere.get(tile.id)?.screens });
    return [hubId, withSections(layout, (section) => withFields(section, {
      tiles: each(section.tiles, tileOf),
      ...(section.kind === 'hero' ? {} : { screens: section.screens ?? sectionsWere.get(section.id)?.screens }),
    }))];
  }));
}

/** Whether what a page saves comes from a page that knows templates of tiles. */
export const knowsTemplates = (raw: unknown): boolean => knowsOf(raw).includes('templates');

/** A layout with every tile as the theme draws it; the same object when it is. */
const themedOf = (layout: HubLayout): HubLayout =>
  withSections(layout, (section) => withFields(section, { tiles: each(section.tiles, (tile) => withFields(tile, { template: undefined })) }));

/** What a page that does not know templates saved, without them, as for texts with values. */
export const withoutTemplates = (layouts: Record<string, HubLayout>): Record<string, HubLayout> => eachLayout(layouts, themedOf);

/**
 * The layouts a page that does not know templates saved, with those put back whole: by the id of the tile across the whole
 * layout, as long as it is still the same kind of tile. The names of the devices for them come back too. What such a page
 * removed stays removed.
 */
export function keepTemplates(incoming: Record<string, HubLayout>, current: Record<string, HubLayout>): Record<string, HubLayout> {
  return Object.fromEntries(Object.entries(incoming).map(([hubId, layout]) => {
    const before = current[hubId];
    if (!before) return [hubId, layout];
    const tilesWere = byId(sectionsOf(before).flatMap((s) => s.tiles));
    const tileOf = (tile: TileLayout): TileLayout => {
      const old = tilesWere.get(tile.id);
      return withFields(tile, { template: tile.template ?? (old?.spec.kind === tile.spec.kind ? old.template : undefined) });
    };
    const next = withSections(layout, (section) => withFields(section, { tiles: each(section.tiles, tileOf) }));
    return [hubId, { ...next, names: namesWith(next.names, before.names, layoutSlotRefs(next)) }];
  }));
}

/** Whether what a page saves comes from a page that knows icons of the library on tiles. */
export const knowsIconFile = (raw: unknown): boolean => knowsOf(raw).includes('icon-file');

/** A layout without any icon of the library; the same object when it has none. */
const usualOf = (layout: HubLayout): HubLayout =>
  withSections(layout, (section) => withFields(section, { tiles: each(section.tiles, (tile) => withFields(tile, { iconFile: undefined })) }));

/** What a page that does not know those saved, without them, as for texts with values. */
export const withoutIconFiles = (layouts: Record<string, HubLayout>): Record<string, HubLayout> => eachLayout(layouts, usualOf);

/**
 * The layouts a page that does not know icons of the library saved, with those put back: by the id of the tile across the
 * whole layout, as long as it has the same icon and no photo, since those are a choice for that place. What such a page
 * removed stays removed.
 */
export function keepIconFiles(incoming: Record<string, HubLayout>, current: Record<string, HubLayout>): Record<string, HubLayout> {
  return Object.fromEntries(Object.entries(incoming).map(([hubId, layout]) => {
    const before = current[hubId];
    if (!before) return [hubId, layout];
    const tilesWere = byId(sectionsOf(before).flatMap((s) => s.tiles));
    const tileOf = (tile: TileLayout): TileLayout => {
      const old = tilesWere.get(tile.id);
      return !tile.iconFile && !tile.photo && old?.iconFile && tile.icon === old.icon && canIconFile(tile.spec) ? { ...tile, iconFile: old.iconFile } : tile;
    };
    return [hubId, withSections(layout, (section) => withFields(section, { tiles: each(section.tiles, tileOf) }))];
  }));
}

/** Whether what a page saves comes from a page that knows the decimals chosen for values. */
export const knowsPlaces = (raw: unknown): boolean => knowsOf(raw).includes('places');

/** A layout without those; the same object when it has none. */
const roundOf = (layout: HubLayout): HubLayout => withFields(layout, { places: undefined });

/** What a page that does not know those saved, without them, as for texts with values. */
export const withoutPlaces = (layouts: Record<string, HubLayout>): Record<string, HubLayout> => eachLayout(layouts, roundOf);

/** The layouts a page that does not know them saved, with those put back. */
export const keepPlaces = (incoming: Record<string, HubLayout>, current: Record<string, HubLayout>): Record<string, HubLayout> =>
  Object.fromEntries(Object.entries(incoming).map(([hubId, layout]) => [hubId, withFields(layout, { places: layout.places ?? current[hubId]?.places })]));

/** Whether what a page saves comes from a page that knows dashboards for a small panel. */
export const knowsPages = (raw: unknown): boolean => knowsOf(raw).includes('pages');

/** A layout with those as ordinary dashboards; the same object when it has none. */
const unpagedOf = (layout: HubLayout): HubLayout => withFields(layout, { dashboards: each(layout.dashboards, (d) => (isPages(d) ? withFields(d, { arrangement: undefined }) : d)) });

/** What a page that does not know those saved, without them, as for texts with values. */
export const withoutPages = (layouts: Record<string, HubLayout>): Record<string, HubLayout> => eachLayout(layouts, unpagedOf);

/**
 * The layouts a page that does not know them saved, with those dashboards for a small panel again, whatever that page made of
 * them, and with what stands beside the time. Every tile stays that it has there, also above what fits on a page, and what it
 * removed stays removed. The names of the devices come back too.
 */
export function keepPages(incoming: Record<string, HubLayout>, current: Record<string, HubLayout>): Record<string, HubLayout> {
  return Object.fromEntries(Object.entries(incoming).map(([hubId, layout]) => {
    const before = current[hubId];
    if (!before?.dashboards.some(isPages)) return [hubId, layout];
    const were = byId(before.dashboards);
    const next = withFields(layout, { dashboards: each(layout.dashboards, (dashboard) => {
      const pages = pagesOf(were.get(dashboard.id));
      return pages && dashboard.sections ? withFields(dashboard, { arrangement: pages, inBar: false }) : dashboard;
    }) });
    return [hubId, next === layout ? layout : { ...next, names: namesWith(next.names, before.names, layoutSlotRefs(next)) }];
  }));
}

/**
 * What there is of those in the layouts, and nothing else: which dashboards they are, what stands beside the time, and the
 * names of its devices. Null when there are none. `keepPages` puts it back. It is kept under a key of its own, for an
 * app that knows of the copy, but not of panels, writes its own layouts over what `keepLater` reads.
 */
export function panelsIn(layouts: Record<string, HubLayout>): Record<string, HubLayout> | null {
  const found = Object.entries(layouts).flatMap(([hubId, layout]): [string, HubLayout][] => {
    const dashboards = layout.dashboards.filter(isPages).map((d): DashboardLayout => ({ id: d.id, name: null, icon: null, sections: [], arrangement: d.arrangement!, inBar: false }));
    const bare: HubLayout = { dashboards, known: [], names: {} };
    return dashboards.length > 0 ? [[hubId, { ...bare, names: namesWith({}, layout.names, layoutSlotRefs(bare)) }]] : [];
  });
  return found.length > 0 ? Object.fromEntries(found) : null;
}

/** Whether what a page saves comes from a page that knows panels over the whole screen. */
export const knowsPanelFull = (raw: unknown): boolean => knowsOf(raw).includes('panel-full');

/** A layout without any panel over the whole screen; the same object when it has none. */
const besideOf = (layout: HubLayout): HubLayout => withSections(layout, (section) => section, (dashboard) =>
  (dashboard.arrangement?.kind === 'panel' ? withFields(dashboard, { arrangement: withFields(dashboard.arrangement, { full: undefined, corner: undefined }) }) : dashboard));

/** What a page that does not know those saved, without them, as for texts with values. */
export const withoutPanelFull = (layouts: Record<string, HubLayout>): Record<string, HubLayout> => eachLayout(layouts, besideOf);

/**
 * The layouts a page that does not know panels over the whole screen saved, with those put back: on a dashboard that is
 * still a panel, whatever is in it now. Whether its header is hidden is as such a page says. What it removed stays removed.
 */
export function keepPanelFull(incoming: Record<string, HubLayout>, current: Record<string, HubLayout>): Record<string, HubLayout> {
  return Object.fromEntries(Object.entries(incoming).map(([hubId, layout]) => {
    const before = current[hubId];
    if (!before) return [hubId, layout];
    const boardsWere = byId(before.dashboards);
    const dashboardOf = (dashboard: DashboardLayout): DashboardLayout => {
      const { arrangement } = dashboard;
      const old = boardsWere.get(dashboard.id)?.arrangement;
      if (arrangement?.kind !== 'panel' || arrangement.full || old?.kind !== 'panel' || !old.full) return dashboard;
      return { ...dashboard, arrangement: withFields(arrangement, { full: old.full, corner: old.corner }) };
    };
    return [hubId, withSections(layout, (section) => section, dashboardOf)];
  }));
}

/** Whether what a page saves comes from a page that knows floor plans. */
export const knowsPlans = (raw: unknown): boolean => knowsOf(raw).includes('plan');

/** A layout with every floor plan as an ordinary section, with all of its tiles; the same object when it has none. */
const unplannedOf = (layout: HubLayout): HubLayout =>
  withSections(layout, (section) => withFields(section, { plan: undefined, tiles: each(section.tiles, (tile) => withFields(tile, { at: undefined })) }));

/** What a page that does not know floor plans saved, without them, as for texts with values. */
export const withoutPlans = (layouts: Record<string, HubLayout>): Record<string, HubLayout> => eachLayout(layouts, unplannedOf);

/**
 * The layouts a page that does not know floor plans saved, with those put back whole: on the section they were of, by its id
 * across the whole layout, with the places of the tiles that are still in it. A tile it moved to another section has no place
 * there. What such a page removed stays removed. The names of the devices come back too.
 *
 * Of a panel such a page can have had the one tile it draws, the first it `knows`, and then it left out the others without
 * anybody choosing so: they come back, also when it made something else of the panel or forgot that one tile. `sent` are the
 * layouts as the page sent them: where it sent the plan along, as it was given it, it had every tile.
 */
export function keepPlans(
  incoming: Record<string, HubLayout>, current: Record<string, HubLayout>, knows: readonly string[] = KNOWN_KINDS, sent: Record<string, HubLayout> = incoming,
): Record<string, HubLayout> {
  return Object.fromEntries(Object.entries(incoming).map(([hubId, layout]) => {
    const before = current[hubId];
    if (!before) return [hubId, layout];
    const sectionsWere = byId(sectionsOf(before));
    const panels = new Set(before.dashboards.flatMap((d) => (d.arrangement?.kind === 'panel' ? (d.sections ?? []).map(({ id }) => id) : [])));
    const whole = new Set(sectionsOf(sent[hubId] ?? layout).flatMap(({ id, plan }) => (plan ? [id] : [])));
    const placed = new Set(sectionsOf(layout).flatMap((s) => s.tiles.map((tile) => tile.id)));
    const refs = new Set<string>();
    const sectionOf = (section: SectionLayout): SectionLayout => {
      const old = sectionsWere.get(section.id);
      const inPanel = panels.has(section.id);
      if (section.plan || !old?.plan || (inPanel && !staysPlan(section, old))) return section;
      const tilesWere = byId(old.tiles);
      const tiles = section.tiles.map((tile) => withFields(tile, { at: tilesWere.get(tile.id)?.at }));
      const drawable = old.tiles.filter((tile) => couldKnow(tile, knows));
      const left = drawable.filter(({ id }) => section.tiles.some((tile) => tile.id === id));
      if (inPanel && !whole.has(section.id) && left.length <= 1) {
        const forgotten = left.length === 0 ? drawable[0] : undefined;
        old.tiles.forEach((tile, index) => {
          if (placed.has(tile.id) || tile === forgotten) return;
          tiles.splice(Math.min(index, tiles.length), 0, tile);
          for (const ref of [...tileRefs(tile), ...ruleRefs(tile.show)]) refs.add(ref);
        });
      }
      for (const ref of planRefs(old.plan)) refs.add(ref);
      return { ...section, tiles, plan: old.plan };
    };
    const next = withSections(layout, sectionOf);
    if (next === layout) return [hubId, layout];
    return [hubId, { ...next, names: namesWith(next.names, before.names, [...refs, ...layoutSlotRefs(next)]) }];
  }));
}

// Where no newer hub stands between two versions, a copy is kept of what the older one does not know: by a page in a
// browser with its own key, for an older tab, and by the hub itself, for who goes back to an older version of it.

/**
 * The kinds of tile that a page without texts with values, pop-ups, lists, photos, own gestures, a choice of screens,
 * templates, icons of the library, panels over the whole screen, floor plans, chosen decimals and pages of a small panel knows.
 */
const TILES_BEFORE: readonly string[] = KNOWN_KINDS.filter((kind) => kind !== 'widget:list');

/** Everything put back that such a page does not know: first its tiles, then what stands on them and around them. */
export const keepLater = (incoming: Record<string, HubLayout>, current: Record<string, HubLayout>): Record<string, HubLayout> => {
  const parts = [keepValueText, keepPopups, keepPhotos, keepGestures, keepScreens, keepTemplates, keepIconFiles, keepPanelFull, keepPlaces, keepPages];
  return keepPlans(parts.reduce((layouts, keep) => keep(layouts, current), keepWidgets(incoming, current, TILES_BEFORE)), current, TILES_BEFORE);
};

/** Whether the layouts hold anything that such a page does not know. */
export const hasLater = (layouts: Record<string, HubLayout>): boolean => Object.values(layouts).some((layout) =>
  [plainOf, flatOf, bareOf, stillOf, everywhereOf, themedOf, usualOf, besideOf, unplannedOf, roundOf, unpagedOf].some((without) => without(layout) !== layout) || sectionsOf(layout).some((section) => section.tiles.some((tile) => !couldKnow(tile, TILES_BEFORE))));

// A page draws what the hub gives it unchecked. One that does not know pop-ups has no answer to a tap that opens one, and
// then does not draw the tile at all; a field it does not know it leaves alone, and the tile does what it does by itself.

/** A tile on its way from the hub to a page: the pop-up its tap opens stands in the place of the tap, in a field of its own. */
type SentTile = TileLayout & { popup?: PopupTarget };

/** `item` with one field under another name, where it stood. */
const renamed = <T extends object>(item: T, from: string, to: string, value: unknown): T =>
  Object.fromEntries(Object.entries(item).map(([key, own]) => (key === from ? [to, value] : [key, own]))) as T;

const withTiles = (layouts: Record<string, HubLayout>, tileOf: (tile: SentTile) => SentTile): Record<string, HubLayout> => {
  const next = eachLayout(layouts, (layout) => withSections(layout, (section) => withFields(section, { tiles: each(section.tiles, tileOf) })));
  return Object.keys(next).every((hubId) => next[hubId] === layouts[hubId]) ? layouts : next;
};

/** The layouts as the hub gives them to any page. */
export const toPages = (layouts: Record<string, HubLayout>): Record<string, HubLayout> => withTiles(layouts, (tile) => {
  if (tile.tap?.do !== 'popup') return tile;
  const { do: _do, ...target } = tile.tap;
  return renamed(tile, 'tap', 'popup', target);
});

/** The layouts that the hub gave, as this page uses them. */
export const fromHub = (layouts: Record<string, HubLayout>): Record<string, HubLayout> =>
  withTiles(layouts, (tile) => (tile.popup ? renamed(tile, 'popup', 'tap', { do: 'popup', ...tile.popup }) : tile));
