import type { TapAction } from '../../src/dashboard/types';
import type { HubLayout, TileLayout } from '../../src/layout/types';
import { board, heroSection, hubLayout, overview, ownSection, sensorTile } from './layout';

/** A tile of a device whose tap opens a pop-up, or does what else is said. */
export const popupTile = (id: string, tap: TapAction = { do: 'popup', boardId: 'd-2', sectionId: 'own:c' }, partial: Partial<TileLayout> = {}): TileLayout =>
  sensorTile(id, `device-${id}`, 'measure_temperature', { ...partial, tap });

/** Everything of pop-ups a layout can hold: the three taps, a collapsed section, a dashboard outside the bar and how a room opens. */
export const withEveryPopup = (): HubLayout => hubLayout([
  overview([
    heroSection('hero:main'),
    ownSection('own:a', [popupTile('t-1'), popupTile('t-2', { do: 'popup', boardId: 'd-2' }), popupTile('t-3', { do: 'popup', zoneId: 'z-1' }), sensorTile('t-4', 'device-4')], { heading: false, folded: true }),
    ownSection('own:b', []),
  ]),
  board('d-2', [ownSection('own:c', [], { folded: true })], { name: 'Pop-ups', inBar: false }),
], { roomsOpen: 'popup' });
