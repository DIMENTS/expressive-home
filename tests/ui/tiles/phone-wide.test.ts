// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import type { Device } from '../../../src/homey/types';
import type { ShownDensity } from '../../../src/theme/types';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import { cap, device } from '../../helpers/build';
import { covers } from '../../helpers/devices';
import { record } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

// Wide tiles on a phone: who says so, and what a wide tile has there.

afterEach(() => { document.body.replaceChildren(); });

async function setup(spec: TileSpec, devices: Device[], density: ShownDensity = 'phone') {
  const fake = fakeContext(devices);
  const tile = createTile(spec, fake.ctx, density) as TileElement & { alone: boolean };
  document.body.append(tile);
  await tile.updateComplete;
  return { ...fake, tile, all: (selector: string) => [...tile.shadowRoot!.querySelectorAll(selector)] };
}

const lamp = device({ id: 'l', name: 'Plafond', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: true }), cap('dim', { setable: true, min: 0, max: 1, value: 0.8 })] });
const lampSpec = (phoneSize?: 'single' | 'wide'): TileSpec => ({ kind: 'light', id: 'l:light', deviceId: 'l', size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim', ...(phoneSize ? { phoneSize } : {}) });
const coverSpec = (phoneSize: 'single' | 'wide', size: 'single' | 'wide' = 'single'): TileSpec => ({ kind: 'cover', id: 'c', deviceId: covers.both.id, size, phoneSize });

test('on a phone a tile is as wide as its width there says; on a laptop as its size', async () => {
  const wide = await setup(coverSpec('wide'), [covers.both]);
  expect([wide.tile.wide, wide.tile.hasAttribute('wide')]).toEqual([true, true]);
  // with its buttons, below its name
  expect(wide.all('.controls')).toHaveLength(1);
  const narrow = await setup(coverSpec('single', 'wide'), [covers.both]);
  expect([narrow.tile.wide, narrow.all('.controls')]).toEqual([false, []]);
  const laptop = await setup(coverSpec('wide'), [covers.both], 'comfortable');
  expect(laptop.tile.wide).toBe(false);
});

test('a lamp that is wide on a phone has its slider there', async () => {
  const { tile, all } = await setup(lampSpec('wide'), [lamp]);
  expect([tile.wide, all('mh-slider').length]).toEqual([true, 1]);
});

test('alone in its section a tile is wide on a phone, a flow as well', async () => {
  const { tile } = await setup(lampSpec(), [lamp]);
  expect(tile.wide).toBe(false);
  tile.alone = true;
  await tile.updateComplete;
  expect(tile.wide).toBe(true);
  const flow = await setup({ kind: 'flow', id: 'f', flowId: 'f-1', flowKind: 'flow', size: 'single' }, []);
  flow.tile.alone = true;
  await flow.tile.updateComplete;
  expect(flow.tile.wide).toBe(true);
});

test('a tile tells its section when it becomes wider, narrower, hidden or shown', async () => {
  const { tile } = await setup(lampSpec(), [lamp]);
  const told = record(tile, 'tile-shape');
  tile.alone = true;
  await tile.updateComplete;
  tile.alone = true;
  await tile.updateComplete;
  expect(told).toHaveLength(1);
  const link = await setup({ kind: 'widget', id: 'w', size: 'single', widget: 'board', settings: { board: 'gone' } }, []);
  // a link to a dashboard that is gone hides itself; its section hears that
  expect(link.tile.hidden).toBe(true);
  const heard = record(link.tile, 'tile-shape');
  link.tile.editing = true;
  await link.tile.updateComplete;
  expect([link.tile.hidden, heard.length]).toEqual([false, 1]);
});

test('a widget that is wide on a phone shows its wide face there', async () => {
  const clock = (phoneSize: 'single' | 'wide'): TileSpec => ({ kind: 'widget', id: 'w', size: 'wide', phoneSize, widget: 'clock', settings: {} });
  const wide = await setup(clock('wide'), []);
  expect([wide.tile.wide, wide.all('.clock-wide').length]).toEqual([true, 1]);
  const single = await setup(clock('single'), []);
  expect([single.tile.wide, single.all('.clock-wide').length]).toEqual([false, 0]);
});
