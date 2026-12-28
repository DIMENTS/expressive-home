import type { TileSize } from '../dashboard/types';
import { phoneSizesIn } from './phone';
import { ruleRefs, smartOf } from './smart';
import { fitCols, fitRows, fitSize } from './tiles';
import type { HubLayout, SectionLayout, TileLayout } from './types';

/**
 * What a page sends along when it saves: the kinds of tile it knows, beyond those every version knows, the width on a
 * phone, conditions, tap and limits, and flexible layouts.
 */
export const KNOWN_KINDS = [
  'widget', 'widget:weather', 'widget:energy', 'widget:calendar', 'widget:mood', 'widget:logic', 'widget:care', 'widget:people', 'widget:timeline', 'widget:chart',
  'house:mower', 'house:fridge', 'house:cooking', 'house:humidity', 'house:camera', 'phone-size', 'smart', 'free-layout',
] as const;

/** Widgets that came after widgets themselves: a page knows them by name. */
const NAMED_LATER: readonly string[] = ['weather', 'energy', 'calendar', 'mood', 'logic', 'care', 'people', 'timeline', 'chart'];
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
 * so leaving them out is no choice of anybody. A section or dashboard it removed takes its widgets along.
 */
export function keepWidgets(incoming: Record<string, HubLayout>, current: Record<string, HubLayout>, knows: readonly string[] = []): Record<string, HubLayout> {
  return Object.fromEntries(Object.entries(incoming).map(([hubId, layout]) => {
    const before = current[hubId];
    if (!before) return [hubId, layout];
    const dashboards = layout.dashboards.map((dashboard) => {
      const was = before.dashboards.find((d) => d.id === dashboard.id);
      if (!dashboard.sections || !was?.sections) return dashboard;
      const sections = dashboard.sections.map((section) => {
        const old = was.sections!.find((s) => s.id === section.id);
        if (!old) return section;
        const tiles: TileLayout[] = [...section.tiles];
        old.tiles.forEach((tile, index) => {
          if (!couldKnow(tile, knows) && !tiles.some((t) => t.id === tile.id)) tiles.splice(Math.min(index, tiles.length), 0, tile);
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
    const names = { ...layout.names };
    for (const ref of refs) if (!Object.hasOwn(names, ref) && Object.hasOwn(before.names, ref)) names[ref] = before.names[ref]!;
    return [hubId, { ...layout, dashboards, names }];
  }));
}

/** Whether what a page saves comes from a page that knows flexible layouts and free tile sizes. */
export const knowsFreeLayout = (raw: unknown): boolean => knowsOf(raw).includes('free-layout');

const satisfiesPanel = (sections: SectionLayout[]): boolean =>
  sections.length <= 1 && sections.every((s) => s.kind !== 'hero' && s.tiles.length <= 1);

/**
 * The layouts a page that does not know flexible layouts saved, with dashboard arrangements, section display options
 * and tile column/row sizes restored where still valid. A panel arrangement is restored only if the incoming dashboard
 * still satisfies the panel invariant (at most one non-hero section with at most one tile) and is not automatic.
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
        if (oldBoard.arrangement.kind === 'grid' || satisfiesPanel(sections)) {
          arrangement = oldBoard.arrangement;
        }
      }
      return { ...dashboard, sections, ...(arrangement ? { arrangement } : {}) };
    });
    return [hubId, { ...layout, dashboards }];
  }));
}
