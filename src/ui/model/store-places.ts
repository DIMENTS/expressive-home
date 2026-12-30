import { roomTitleKey } from '../../dashboard/types';
import type { MessageKey, Translate } from '../../i18n/index';
import type { DashboardLayout, HubLayout, SectionLayout, TileLayout } from '../../layout/types';

/** Every tile with a store of a widget, in the order of the dashboards. */
export function storeTiles({ dashboards }: HubLayout, { id, widget }: { id: string; widget: string }): { board: DashboardLayout; section: SectionLayout; tile: TileLayout }[] {
  return dashboards.flatMap((board) => (board.sections ?? []).flatMap((section) => section.tiles
    .filter(({ spec }) => spec.kind === 'widget' && spec.widget === widget && spec.settings['store'] === id).map((tile) => ({ board, section, tile }))));
}

/** The name of a section: the owner's own, otherwise that of the app. */
export const sectionName = ({ name, kind, zone }: SectionLayout, t: Translate): string => name ?? t((zone === undefined ? `section.${kind}` : roomTitleKey(zone)) as MessageKey);

/** Names that tell them apart: behind those that are the same comes what more there is to say of each ('' is nothing), for as long as that is needed. */
export function apart<T>(items: readonly T[], nameOf: (item: T) => string, more: readonly ((item: T) => string)[]): string[] {
  const last = [...more, null];
  return last.reduce((names, say) => {
    const same = names.map((name) => name.toLowerCase());
    return names.map((name, at) => {
      if (same.indexOf(same[at]!) === same.lastIndexOf(same[at]!)) return name;
      const said = say ? say(items[at]!) : same.slice(0, at + 1).filter((each) => each === same[at]).length;
      return said === '' ? name : `${name} · ${said}`;
    });
  }, items.map(nameOf));
}
