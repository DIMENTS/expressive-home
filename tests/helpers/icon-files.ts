import type { HubLayout } from '../../src/layout/types';
import { board, flowTile, hubLayout, overview, ownSection, sensorTile } from './layout';

/**
 * Tiles with an icon of the library: beside an icon of the app, in its own colours, on a flow button and on a dashboard
 * that shows one tile; one name stands in three places. And one with a photo, which can have none.
 */
export const withEveryIconFile = (): HubLayout => hubLayout([
  overview([
    ownSection('own:a', [
      sensorTile('t-1', 'd1', 'measure_temperature', { icon: 'thermostat', iconFile: { file: 'asset:kachel' } }),
      sensorTile('t-2', 'd2', 'measure_temperature', { iconFile: { file: 'asset:plant', colours: true } }),
      { ...flowTile('t-3', 'f1'), iconFile: { file: 'asset:kachel', colours: true } },
      sensorTile('t-4', 'd4', 'measure_temperature', { photo: 'asset:hanglamp' }),
    ]),
    ownSection('own:b', [sensorTile('t-5', 'd5')]),
  ]),
  board('d-2', [ownSection('own:c', [sensorTile('t-6', 'd6', 'measure_temperature', { iconFile: { file: 'asset:kachel' } })])], { name: 'Kachel', arrangement: { kind: 'panel' } }),
]);
