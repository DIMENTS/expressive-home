import { isDeviceTile, roomTitleKey } from '../../dashboard/types';
import type { LayoutNames } from '../../files/layout-uses';
import type { MessageKey, Translate } from '../../i18n';
import type { HubLayout, SectionLayout } from '../../layout/types';
import { boardTitle } from './board-names';

/** What the places of a kept layout are called, also of one that is not open. `rooms`: those of its hub; null where they are not known. */
export function layoutNames(layout: HubLayout, rooms: Readonly<Record<string, { name: string }>> | null, t: Translate): LayoutNames {
  const boardOf = (id: string) => layout.dashboards.find((dashboard) => dashboard.id === id);
  const sectionsOf = (dashboardId: string): readonly SectionLayout[] => boardOf(dashboardId)?.sections ?? [];
  return {
    board(id) {
      const board = boardOf(id);
      return board ? boardTitle(board, t) : t('board.defaultName');
    },
    section(id, dashboardId) {
      const section = sectionsOf(dashboardId).find((one) => one.id === id);
      if (!section) return t('section.own');
      return section.name ?? t((section.zone === undefined ? `section.${section.kind}` : roomTitleKey(section.zone)) as MessageKey);
    },
    tile(id, dashboardId) {
      const tile = sectionsOf(dashboardId).flatMap(({ tiles }) => tiles).find((one) => one.id === id);
      const device = tile && isDeviceTile(tile.spec) && Object.hasOwn(layout.names, tile.spec.deviceId) ? layout.names[tile.spec.deviceId]! : '';
      return tile?.label?.trim() || device.trim() || t('tile.unnamed');
    },
    room(id) {
      if (rooms === null) return undefined;
      return Object.hasOwn(rooms, id) ? rooms[id]!.name.trim() || t('rooms.unnamed') : null;
    },
  };
}
