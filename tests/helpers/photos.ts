import type { Album, Backdrop, HubLayout, RoomPhoto } from '../../src/layout/types';
import { aFloor, aPlanSection } from './plans';
import { board, heroSection, hubLayout, overview, ownSection, sensorTile } from './layout';

/** A photo behind something, by its name: in the middle, on a phone too, and with a veil that is measured. */
export const backdrop = (name: string, { veil, ...partial }: Partial<Backdrop> = {}): Backdrop =>
  ({ file: `asset:${name}`, ...(veil === undefined ? {} : { veil }), focus: [50, 50], phone: true, ...partial });

export const roomPhoto = (name: string, partial: Partial<RoomPhoto> = {}): RoomPhoto => ({ file: `asset:${name}`, focus: [50, 50], ...partial });

export const album = (id: string, name: string, ...photos: string[]): Album => ({ id, name, photos: photos.map((photo) => `asset:${photo}`) });

/** A photo in every place a layout can have one, each with a name of its own; behind the overview that fills itself too. */
export const withEveryPhoto = (): HubLayout => hubLayout([
  { ...overview(null), backdrop: backdrop('avondmeer', { veil: 70, focus: [30, 65] }) },
  board('d-1', [
    heroSection('hero:d-1'),
    ownSection('own:a', [sensorTile('t-1', 'd1', 'measure_temperature', { icon: 'park', photo: 'asset:hanglamp' }), sensorTile('t-2', 'd2')], { backdrop: backdrop('tuin', { phone: false }) }),
    ownSection('own:b', [sensorTile('t-3', 'd3', 'measure_temperature', { photo: 'asset:eettafel' })]),
  ], { backdrop: backdrop('duinen', { veil: 0 }) }),
], {
  backdrop: backdrop('strand'),
  roomPhotos: { 'z-1': roomPhoto('keuken', { focus: [0, 100] }), 'z-2': roomPhoto('zolder', { page: false }) },
  albums: [album('a-zomer', 'Zomer', 'zee', 'kade'), album('a-leeg', '')],
});

/** The names in that layout, in the order of its places. */
export const EVERY_PHOTO = ['avondmeer', 'duinen', 'tuin', 'hanglamp', 'eettafel', 'strand', 'keuken', 'zolder', 'zee', 'kade'].map((name) => `asset:${name}`);

/** A layout where photos lie under the floors of a floor plan too: one for the light and one for the dark, one for both, and none. */
export const withPlanPhotos = (): HubLayout => {
  const section = aPlanSection('own:plan', { backdrop: backdrop('tuin') });
  section.plan!.floors.push(aFloor('f-cel', { name: 'Kelder', ground: { file: 'asset:kelder', fit: 'contain', opacity: 1, dark: 'dim' } }), aFloor('f-leeg', { name: 'Leeg' }));
  section.tiles[0]!.photo = 'asset:hanglamp';
  return hubLayout([overview(null), board('d-1', [section])], { backdrop: backdrop('strand') });
};

/** The names in that layout, in the order of its places. */
export const PLAN_PHOTOS = ['tuin', 'camper', 'camper-donker', 'kelder', 'hanglamp', 'strand'].map((name) => `asset:${name}`);
