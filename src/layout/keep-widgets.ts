import type { TileSize } from '../dashboard/types';
import { phoneSizesIn } from './phone';
import { fitSize } from './tiles';
import type { HubLayout, TileLayout } from './types';

/** What a page sends along when it saves: the kinds of tile it knows, beyond those every version knows, and the width on a phone. */
export const KNOWN_KINDS = ['widget', 'widget:weather', 'widget:energy', 'widget:calendar', 'house:mower', 'house:fridge', 'house:cooking', 'house:humidity', 'phone-size'] as const;

/** Widgets that came after widgets themselves: a page knows them by name. */
const NAMED_LATER: readonly string[] = ['weather', 'energy', 'calendar'];
/** Tiles of a house that came later: a page knows them by kind. */
const HOUSE_LATER: readonly string[] = ['mower', 'fridge', 'cooking', 'humidity'];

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
