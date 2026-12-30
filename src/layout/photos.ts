import { isDeviceTile, type TileSpec } from '../dashboard/types';
import { assetName } from '../files/resolve';
import type { PlanFloor, PlanGround } from '../plan/types';
import { each, withFields } from './slots';
import type { Album, DashboardLayout, HubLayout, SectionLayout, TileLayout } from './types';

// The photos a layout names. It holds only names of the library, never a photo itself, so a name can stand here that
// the library does not have (yet): then the place looks as it does without a photo.

/**
 * Where a photo stands: behind a dashboard, behind all of them, behind a section, under a floor of its floor plan (`dark`:
 * the one for the dark), in the place of an icon, of a room or in an album.
 */
export type PhotoPlace =
  | { at: 'board'; dashboardId: string } | { at: 'all' } | { at: 'section'; dashboardId: string; sectionId: string }
  | { at: 'plan'; dashboardId: string; sectionId: string; floorId: string; dark: boolean }
  | { at: 'tile'; dashboardId: string; tileId: string } | { at: 'room'; roomId: string } | { at: 'album'; albumId: string };

/** 'asset:avondmeer', or null when it is anything else, such as an address. */
export const photoRef = (raw: unknown): string | null => (typeof raw === 'string' && assetName(raw) !== null ? raw : null);

/** Whether a photo can stand in the place of the icon of a tile: a tank shows its level there and a camera its picture. */
export const canPhoto = (spec: TileSpec): boolean => isDeviceTile(spec) && spec.kind !== 'tank' && spec.kind !== 'camera';

/**
 * The layout after `change` of every photo in it; null takes it away, and a backdrop or a photo of a room with it, or all
 * that lies under a floor. Without the one for the dark, the other is there in the dark too. The one place that knows where
 * they can stand; what does not change stays the same object.
 */
function mapPlaces(layout: HubLayout, change: (file: string, place: PhotoPlace) => string | null): HubLayout {
  const ofPlace = <T extends { file: string }>(photo: T | undefined, place: PhotoPlace): T | undefined => {
    const file = photo && change(photo.file, place);
    return photo && file ? withFields(photo, { file } as Partial<T>) : undefined;
  };
  const dashboardOf = (dashboard: DashboardLayout): DashboardLayout => {
    const dashboardId = dashboard.id;
    const tileOf = (tile: TileLayout): TileLayout =>
      withFields(tile, { photo: (tile.photo && change(tile.photo, { at: 'tile', dashboardId, tileId: tile.id })) || undefined });
    const groundOf = (ground: PlanGround, sectionId: string, floorId: string): PlanGround | undefined => {
      const place = { at: 'plan', dashboardId, sectionId, floorId } as const;
      const file = change(ground.file, { ...place, dark: false });
      if (ground.darkFile === undefined) return file ? withFields(ground, { file }) : undefined;
      const darkFile = change(ground.darkFile, { ...place, dark: true });
      return file ? withFields(ground, darkFile ? { file, darkFile } : { file, dark: 'keep', darkFile: undefined }) : undefined;
    };
    const sectionOf = (section: SectionLayout): SectionLayout => {
      const floorOf = (floor: PlanFloor): PlanFloor => withFields(floor, { ground: floor.ground && groundOf(floor.ground, section.id, floor.id) });
      return withFields(section, {
        backdrop: ofPlace(section.backdrop, { at: 'section', dashboardId, sectionId: section.id }),
        plan: section.plan && withFields(section.plan, { floors: each(section.plan.floors, floorOf) }),
        tiles: each(section.tiles, tileOf),
      });
    };
    return withFields(dashboard, {
      backdrop: ofPlace(dashboard.backdrop, { at: 'board', dashboardId }),
      sections: dashboard.sections && each(dashboard.sections, sectionOf),
    });
  };
  const roomsOf = (photos: NonNullable<HubLayout['roomPhotos']>): HubLayout['roomPhotos'] => {
    const next = Object.entries(photos).map(([roomId, photo]) => [roomId, ofPlace(photo, { at: 'room', roomId })] as const);
    if (next.every(([roomId, photo]) => photo === photos[roomId])) return photos;
    const left = next.flatMap(([roomId, photo]) => (photo ? [[roomId, photo] as const] : []));
    return left.length > 0 ? Object.fromEntries(left) : undefined;
  };
  const albumOf = (album: Album): Album => {
    const photos = [...new Set(album.photos.map((file) => change(file, { at: 'album', albumId: album.id })).filter((file) => file !== null))];
    return photos.length === album.photos.length && photos.every((file, index) => file === album.photos[index]) ? album : { ...album, photos };
  };
  return withFields(layout, {
    dashboards: each(layout.dashboards, dashboardOf),
    backdrop: ofPlace(layout.backdrop, { at: 'all' }),
    roomPhotos: layout.roomPhotos && roomsOf(layout.roomPhotos),
    albums: layout.albums && each(layout.albums, albumOf),
  });
}

/** Every photo a layout names, with where it stands; one that stands in more places is there as often. */
export function photosIn(layout: HubLayout): { file: string; place: PhotoPlace }[] {
  const found: { file: string; place: PhotoPlace }[] = [];
  mapPlaces(layout, (file, place) => { found.push({ file, place }); return file; });
  return found;
}

/** The layout with other photos, by their names and where they stand; null takes one away. The same object when nothing changes. */
export const mapPhotos = (layout: HubLayout, change: (file: string, place: PhotoPlace) => string | null): HubLayout => mapPlaces(layout, change);
