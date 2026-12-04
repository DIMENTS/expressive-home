// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import type { Device } from '../../../src/homey/types';
import { LONG_PRESS_MS } from '../../../src/ui/parts/long-press';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import { cap, device } from '../../helpers/build';
import { guards } from '../../helpers/devices';
import { key, record } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

// A tile in "Tegels breder of smaller": one button that makes it wider or narrower, and nothing else.

afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

type Sized = { tileId: string; wide: boolean; lock: string | null; name: string };
async function sizing(spec: TileSpec, devices: Device[], partial: { alone?: boolean } = {}) {
  const fake = fakeContext(devices);
  const tile = createTile(spec, fake.ctx, 'phone') as TileElement & { sizing: boolean; alone: boolean };
  tile.editing = true;
  tile.sizing = true;
  tile.alone = partial.alone ?? false;
  document.body.append(tile);
  await tile.updateComplete;
  const root = tile.shadowRoot!;
  return { ...fake, tile, root, sized: record<Sized>(tile, 'tile-size'), menus: record(tile, 'tile-menu'), asked: record(tile, 'confirm-danger') };
}

const plug = device({ id: 'p', name: 'Badkamer', deviceClass: 'socket', caps: [cap('onoff', { type: 'boolean', setable: true, value: true })] });
const plugSpec = (phoneSize: 'single' | 'wide'): TileSpec => ({ kind: 'switch', id: 'p:switch', deviceId: 'p', size: 'single', phoneSize, onoffCapabilityId: 'onoff', detailCapabilityId: null });

test('a tap asks for the other width, and switches nothing; the screen reader hears what a tap does', async () => {
  const s = await sizing(plugSpec('single'), [plug]);
  const face = s.root.querySelector<HTMLElement>('.face')!;
  expect(face.getAttribute('aria-label')).toBe('Badkamer, enkel. Breed maken');
  s.root.querySelector<HTMLElement>('.tile')!.click();
  key(face, 'Enter');
  expect(s.sized).toEqual([{ tileId: 'p:switch', wide: false, lock: null, name: 'Badkamer' }, { tileId: 'p:switch', wide: false, lock: null, name: 'Badkamer' }]);
  expect([s.menus, s.actions.toggle.mock.calls]).toEqual([[], []]);
  // no grip: nothing is dragged here
  expect(s.root.querySelector('.grip')).toBeNull();
  const wide = await sizing(plugSpec('wide'), [plug]);
  expect(wide.root.querySelector('.face')!.getAttribute('aria-label')).toBe('Badkamer, breed. Enkel maken');
});

test('holding a lock does nothing; a tap only asks for the other width', async () => {
  vi.useFakeTimers();
  const s = await sizing({ kind: 'guard', id: 'g', deviceId: guards.lock.id, size: 'wide', phoneSize: 'wide' }, [structuredClone(guards.lock)]);
  const box = s.root.querySelector<HTMLElement>('.tile')!;
  box.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, button: 0, bubbles: true, composed: true }));
  vi.advanceTimersByTime(LONG_PRESS_MS * 3);
  box.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, button: 0, bubbles: true, composed: true }));
  expect([s.asked, s.actions.openDevice.mock.calls, s.actions.setCapability.mock.calls]).toEqual([[], [], []]);
  // its buttons cannot be reached: the tile is one button
  expect(s.root.querySelector('.controls')?.hasAttribute('inert') ?? true).toBe(true);
  box.click();
  expect(s.sized.map((d) => [d.wide, d.lock])).toEqual([[true, null]]);
});

test('what cannot change says why: three values, alone in a section, a flow, a widget with a second row', async () => {
  const meter = device({ id: 'm', name: 'Meter', caps: [cap('a', { value: 1 }), cap('b', { value: 2 }), cap('c', { value: 3 })] });
  const multi = await sizing({ kind: 'multi', id: 'm:multi', deviceId: 'm', size: 'wide', capabilityIds: ['a', 'b', 'c'] }, [meter]);
  multi.root.querySelector<HTMLElement>('.tile')!.click();
  expect(multi.sized.map((d) => d.lock)).toEqual(['multi']);
  expect(multi.root.querySelector('.face')!.getAttribute('aria-label')).toBe('Meter, breed');
  const alone = await sizing(plugSpec('single'), [plug], { alone: true });
  alone.root.querySelector<HTMLElement>('.tile')!.click();
  expect(alone.sized.map((d) => [d.wide, d.lock])).toEqual([[true, 'alone']]);
  const flow = await sizing({ kind: 'flow', id: 'f', flowId: 'f-1', flowKind: 'flow', size: 'single' }, []);
  flow.root.querySelector<HTMLElement>('button')!.click();
  expect(flow.sized.map((d) => [d.wide, d.lock])).toEqual([[false, 'flow']]);
  const weather = await sizing({ kind: 'widget', id: 'w', size: 'wide', phoneSize: 'single', widget: 'weather', settings: { days: true } }, []);
  weather.root.querySelector<HTMLElement>('button.face')!.click();
  expect(weather.sized.map((d) => [d.wide, d.lock])).toEqual([[true, 'rows']]);
});

test('a widget that hides itself stays hidden while sizing: it takes no place', async () => {
  const s = await sizing({ kind: 'widget', id: 'w', size: 'single', widget: 'board', settings: { board: 'gone' } }, []);
  expect(s.tile.hidden).toBe(true);
});
