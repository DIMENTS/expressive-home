import type { HubLayout } from '../../src/layout/types';
import { board, flowTile, heroSection, hubLayout, overview, ownSection, sensorTile, tileLayout } from './layout';

/**
 * What holding and a double tap do on tiles of a device, each with something else, and what belongs on some screens only:
 * tiles of every sort and a section, also on a dashboard that shows one tile.
 */
export const withEveryGesture = (): HubLayout => hubLayout([
  overview([
    heroSection('hero:main'),
    ownSection('own:a', [
      sensorTile('t-1', 'd1', 'measure_temperature', { tap: { do: 'rooms' }, hold: { do: 'self' }, double: { do: 'popup', boardId: 'd-2', sectionId: 'own:c' }, screens: ['wall'] }),
      sensorTile('t-2', 'd2', 'measure_temperature', { hold: { do: 'open' } }),
      sensorTile('t-3', 'd3', 'measure_temperature', { double: { do: 'flow', flowId: 'f1', flowKind: 'flow' }, photo: 'asset:hanglamp' }),
      { ...flowTile('t-4', 'f1'), screens: ['phone', 'tablet'] },
    ], { screens: ['tablet', 'wall', 'laptop'], heading: false }),
    ownSection('own:b', [sensorTile('t-5', 'd5')]),
  ]),
  board('d-2', [ownSection('own:c', [tileLayout({ kind: 'widget', id: 't-6', size: 'single', widget: 'clock', settings: {} }, { screens: ['laptop'] })])], { name: 'Klok', arrangement: { kind: 'panel' } }),
]);
