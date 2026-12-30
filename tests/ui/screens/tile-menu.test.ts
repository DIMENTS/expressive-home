// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import '../../../src/ui/tiles/index';
import '../../../src/ui/screens/dashboard-screen';
import type { MhDashboard } from '../../../src/ui/screens/dashboard-screen';
import type { TileMenuDetail } from '../../../src/ui/tiles/tile-base';
import { boardFromLayout } from '../../../src/layout/board';
import type { DashboardLayout } from '../../../src/layout/types';
import { camper } from '../../helpers/camper';
import { deepAll } from '../../helpers/deep';
import { board, ownSection, sensorTile } from '../../helpers/layout';
import { mount, record, settle } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

const sensorOf = () => {
  const { devices } = camper().snapshot;
  return Object.values(devices).find((device) => device.capabilities['measure_temperature'])!;
};
/** A tile that opens its own window by a double tap, so it has a menu. */
const tiles = () => {
  const tile = sensorTile('t-1', sensorOf().id);
  return [{ ...tile, spec: { ...tile.spec, double: { do: 'open' } } } as typeof tile];
};
const PLACES: Record<string, DashboardLayout> = {
  'in columns': board('d-1', [ownSection('own:a', tiles())]),
  'of one tile': board('d-1', [ownSection('own:panel:d-1', tiles(), { name: null })], { arrangement: { kind: 'panel', hideHeader: true } }),
};

test.each(Object.entries(PLACES))('on a dashboard %s the menu of a tile goes on to the app, and while it is arranged it stays with the dashboard', async (_how, layout) => {
  const fake = camper();
  const element = await mount<MhDashboard>('mh-dashboard', {
    ctx: fake.ctx, board: boardFromLayout(layout, fake.snapshot, 'nl'), phase: 'ready', emptyReason: 'none', banner: 'none', density: 'comfortable', columns: 2,
  } as Partial<MhDashboard>);
  await settle(element);
  const heard = record<TileMenuDetail | { tileId: string }>(document, 'tile-menu');
  const settings = record<{ tileId: string }>(document, 'open-tile');
  deepAll(element, 'button.more').at(-1)!.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }));
  expect(heard.map((detail) => 'choose' in detail)).toEqual([true]);
  expect(settings).toEqual([]);
  element.editing = true;
  await settle(element);
  deepAll(element, '.tile').at(-1)!.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }));
  expect(heard).toHaveLength(1);
});
