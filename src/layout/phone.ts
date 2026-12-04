import type { TileSize } from '../dashboard/types';
import { fitSize } from './tiles';
import type { SectionLayout } from './types';

/** The sections of a frozen Overzicht, with the widths that were chosen on a phone beside it. */
export function withPhoneSizes(sections: SectionLayout[], phoneSizes: Record<string, TileSize> | undefined): SectionLayout[] {
  if (!phoneSizes) return sections;
  return sections.map((section) => ({
    ...section,
    tiles: section.tiles.map((tile) => (Object.hasOwn(phoneSizes, tile.id) ? { ...tile, phoneSize: fitSize(tile.spec.kind, phoneSizes[tile.id]!) } : tile)),
  }));
}

/** The widths chosen on a phone in these sections, by tile id; undefined when there are none. */
export function phoneSizesIn(sections: readonly SectionLayout[]): Record<string, TileSize> | undefined {
  const entries = sections.flatMap((section) => section.tiles.flatMap((tile): [string, TileSize][] => (tile.phoneSize === undefined ? [] : [[tile.id, tile.phoneSize]])));
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}
