import type { Translate } from '../i18n';
import { photosIn, type PhotoPlace } from '../layout/photos';
import type { HubLayout } from '../layout/types';
import type { FileUse, FoundUse } from './uses';

/** What the places of a layout are called for whoever reads of them. A section or a tile is only known within its dashboard. */
export interface LayoutNames {
  board(id: string): string;
  section(id: string, dashboardId: string): string;
  tile(id: string, dashboardId: string): string;
  /** Null: there is no such room any more; undefined: that is not known here. */
  room(id: string): string | null | undefined;
}

/** Every icon of the files that a tile of a layout has, with where it stands; one on more tiles is there as often. */
export const iconFilesIn = (layout: HubLayout): { file: string; dashboardId: string; tileId: string }[] => layout.dashboards.flatMap(({ id: dashboardId, sections }) =>
  (sections ?? []).flatMap(({ tiles }) => tiles).flatMap(({ id: tileId, iconFile }) => (iconFile ? [{ file: iconFile.file, dashboardId, tileId }] : [])));

/** Every photo a layout names and every icon on a tile, with where: the name of the use is the whole of it, such as "album Zomer". */
export function layoutFileUses(layout: HubLayout, names: LayoutNames, t: Translate): FoundUse[] {
  const floorOf = ({ dashboardId, sectionId, floorId }: Extract<PhotoPlace, { at: 'plan' }>): string => {
    const floors = layout.dashboards.find(({ id }) => id === dashboardId)?.sections?.find(({ id }) => id === sectionId)?.plan?.floors ?? [];
    const at = floors.findIndex(({ id }) => id === floorId);
    return floors[at]?.name || t('plan.floor.new', { n: at + 1 });
  };
  const place = (at: PhotoPlace): Pick<FileUse, 'what' | 'id' | 'name'> => {
    switch (at.at) {
      case 'board': return { what: 'board', id: at.dashboardId, name: t('files.use.board', { name: names.board(at.dashboardId) }) };
      case 'all': return { what: 'all', id: '', name: t('files.use.all') };
      case 'section': return { what: 'section', id: `${at.dashboardId} ${at.sectionId}`, name: t('files.use.section', { name: names.section(at.sectionId, at.dashboardId) }) };
      case 'plan': return {
        what: 'plan', id: `${at.dashboardId} ${at.sectionId} ${at.floorId}`, name: t('plan.use.ground', { section: names.section(at.sectionId, at.dashboardId), floor: floorOf(at) }),
      };
      case 'tile': return { what: 'tile', id: `${at.dashboardId} ${at.tileId}`, name: t('files.use.tile', { name: names.tile(at.tileId, at.dashboardId), board: names.board(at.dashboardId) }) };
      case 'room': {
        const name = names.room(at.roomId);
        return { what: 'room', id: at.roomId, name: name === null ? t('roomPhoto.gone') : name === undefined ? t('settings.roomPhotos') : t('files.use.room', { name }) };
      }
      case 'album': return { what: 'album', id: at.albumId, name: t('files.use.album', { name: layout.albums?.find(({ id }) => id === at.albumId)?.name || t('album.new') }) };
    }
  };
  const icons = iconFilesIn(layout).map(({ file, dashboardId, tileId }): FoundUse => ({
    ref: file, use: { what: 'tile', id: `${dashboardId} ${tileId}`, part: 'icon', name: t('files.use.tileIcon', { name: names.tile(tileId, dashboardId), board: names.board(dashboardId) }), how: [] },
  }));
  return [...photosIn(layout).map(({ file, place: at }): FoundUse => ({ ref: file, use: { ...place(at), how: [] } })), ...icons];
}
