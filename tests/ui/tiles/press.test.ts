// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import '../../../src/ui/tiles/index';
import { guardedDevice } from '../../../src/smart/tap';
import { createTile } from '../../../src/ui/tiles/registry';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import { inside } from '../../helpers/mount';
import { doGesture, OWN_TABLE, PRESS_GESTURES, PRESS_TABLE, pressContext, type Asked, type PressCase, type PressGesture } from '../../helpers/press-table';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

/** What each gesture asks for, one after the other on the same tile. */
async function askedOf(one: PressCase, size: 'single' | 'wide'): Promise<{ state: string; asked: Record<PressGesture, Asked> }> {
  const tile = createTile({ ...one.spec, size }, pressContext(one), 'comfortable') as TileElement;
  document.body.append(tile);
  await tile.updateComplete;
  const asked = {} as Record<PressGesture, Asked>;
  for (const gesture of PRESS_GESTURES) asked[gesture] = await doGesture(tile, inside(tile, '.tile'), gesture);
  return { state: tile.state, asked };
}

describe.each(['single', 'wide'] as const)('what a press on a %s tile does', (size) => {
  test.each([...PRESS_TABLE, ...OWN_TABLE].map((one) => [one.name, one] as const))('%s', async (_name, one) => {
    const { state, asked } = await askedOf(one, size);
    expect(state === 'danger').toBe(one.red);
    expect(asked).toEqual(one.expected);
  });
});

test('a guarded device is never told anything by a press on its tile: its window opens, or a flow is asked for', () => {
  const guarded = [...PRESS_TABLE, ...OWN_TABLE].filter((one) => one.guarded);
  expect(new Set(guarded.map(({ device }) => device.name)).size).toBe(3);
  const [asked, started] = [new Set<string>(), new Set<PressGesture>()];
  for (const { device, expected } of guarded) {
    expect(guardedDevice(device)).toBe(true);
    for (const gesture of PRESS_GESTURES) for (const [what, of] of expected[gesture]) {
      asked.add(what);
      if (what === 'tile-flow' && (of as { held: boolean }).held) started.add(gesture);
    }
  }
  expect([...asked].sort()).toEqual(['board', 'openDevice', 'popup', 'tile-flow', 'tile-menu']);
  // and that flow starts without a question only after holding the tile as long as a guarded button
  expect([...started]).toEqual(['hold 0.8 s']);
  expect([...PRESS_TABLE, ...OWN_TABLE].filter((one) => !one.guarded).every(({ device }) => !guardedDevice(device))).toBe(true);
});
