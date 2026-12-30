import type { HubLayout } from '../layout/types';
import { pickedWord } from '../widgets/picked';
import { assetName } from './resolve';

/**
 * The names of the files that were chosen for a widget, on every dashboard of these layouts, whether there is such a file or
 * not. As long as a widget has one, no other file may get it: a widget would show that one, and nobody chose it for that.
 */
export function heldByWidgets(layouts: Iterable<HubLayout>): Set<string> {
  const tiles = [...layouts].flatMap(({ dashboards }) => dashboards).flatMap(({ sections }) => sections ?? []).flatMap((section) => section.tiles);
  return new Set(tiles.flatMap(({ spec }) => (spec.kind === 'widget' ? Object.values(spec.settings).flatMap((value) => assetName(pickedWord('asset', value) ?? '') ?? []) : [])));
}
