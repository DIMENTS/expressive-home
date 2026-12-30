// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import type { Device } from '../../../src/homey/types';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import type { BoxContext, UiContext } from '../../../src/ui/app/context';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import { everyTile, tileOf } from '../../helpers/every-tile';
import { stillKept } from '../../helpers/let-go';
import { turn } from '../../helpers/turn';
import { fakeContext } from '../../helpers/ui-context';

// A dashboard on a wall stays open for weeks, and tiles come and go on it all that time: with a screen, a section that is
// collapsed, a condition that turns. One that left the page may not be kept by anything that stays.

/** What the page holds for as long as it is open: who hears of its letters, and who watches its elements until they say to stop. */
const letters = new Set<unknown>();
const elements = new Set<object>();
/** Who watches a size: a browser lets go of those by itself, with what they watch. */
let sizes = 0;
beforeEach(() => {
  Object.defineProperty(document, 'fonts', { configurable: true, value: {
    addEventListener: (_: string, listener: unknown) => { letters.add(listener); }, removeEventListener: (_: string, listener: unknown) => { letters.delete(listener); },
  } });
  vi.stubGlobal('MutationObserver', class { observe(): void { elements.add(this); } disconnect(): void { elements.delete(this); } takeRecords(): [] { return []; } constructor(readonly told: MutationCallback) {} });
  vi.stubGlobal('ResizeObserver', class {
    private busy = false;
    observe(): void { if (!this.busy) sizes += 1; this.busy = true; }
    unobserve(): void {}
    disconnect(): void { if (this.busy) sizes -= 1; this.busy = false; }
  });
});
afterEach(() => { document.body.replaceChildren(); Reflect.deleteProperty(document, 'fonts'); letters.clear(); elements.clear(); sizes = 0; vi.unstubAllGlobals(); });

const OWN: Record<string, BoxContext | undefined> = {
  'without own CSS': undefined,
  'own CSS around the tile': { ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, boxes: true, free: NOTHING_FREE },
  'own CSS that draws its inside': { ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, boxes: true, report: () => {}, free: { ...NOTHING_FREE, tile: 'all' } },
};

/** How a tile can leave the page. */
const LEAVES: Record<string, (tile: TileElement) => Promise<void> | void> = {
  'at rest': (tile) => tile.remove(),
  // a value of its device comes in the same moment in which it goes: it is drawn once more after it left
  'while it is about to be drawn': (tile) => { tile.requestUpdate(); tile.remove(); },
  'and is drawn once more': async (tile) => { tile.remove(); tile.requestUpdate(); await tile.updateComplete; },
  'while it is arranged': async (tile) => { tile.editing = true; await tile.updateComplete; tile.requestUpdate(); tile.remove(); },
  'while it is held': (tile) => {
    tile.shadowRoot!.querySelector('[role="button"], button')?.dispatchEvent(new PointerEvent('pointerdown', { clientX: 1, clientY: 1, pointerId: 1, isPrimary: true, button: 0, bubbles: true, composed: true }));
    tile.remove();
  },
  'before it was drawn': (tile) => tile.remove(),
};

/** Every kind, and those that watch more than most: past a limit, in alarm, with a page of an app in it. */
const TILES: { name: string; device: Device | null; spec: TileSpec }[] = [
  ...everyTile().map(({ kind, ...own }) => ({ name: kind, ...own })),
  { name: 'past a limit', ...tileOf('sensor', { id: 't-limit', limits: { measure_temperature: { warn: { above: 5 } } } } as Partial<TileSpec>) },
  { name: 'in alarm', ...tileOf('sensor', { id: 't-alarm', limits: { measure_temperature: { alarm: { above: 5 } } } } as Partial<TileSpec>) },
  { name: 'widget of an app', device: null, spec: { kind: 'widget', id: 't-app', size: 'wide', widget: 'app:com.example/channels', settings: {} } as TileSpec },
];

/** Puts a tile on the page and takes it off. By itself, so that nothing in the test goes on holding it. */
async function left(tile: TileElement, leaves: string): Promise<WeakRef<object>> {
  document.body.append(tile);
  if (leaves !== 'before it was drawn') await tile.updateComplete;
  await LEAVES[leaves]!(tile);
  return new WeakRef(tile);
}

/** Every tile on one house, that stays, and who listens to its cameras and its apps. */
function house(own: string): { ctx: UiContext; listening: Set<unknown> } {
  const { ctx, smart } = fakeContext(TILES.flatMap(({ device: one }) => (one ? [one] : [])), {}, [{ id: 'flow', name: 'Alles uit', kind: 'flow', startable: true }]);
  smart.watch({ tiles: TILES.map(({ spec }) => ({ spec, sectionId: 'own:a' })), sections: [] });
  const listening = new Set<unknown>();
  const listen = (listener: unknown) => { listening.add(listener); return () => { listening.delete(listener); }; };
  ctx.camera = { mode: 'served', allowed: () => true, onAllowed: listen, paused: () => false, still: () => false, onStill: listen };
  ctx.widgets = { boards: () => [], openBoard: () => {}, appApi: async () => null, onAppPage: listen, live: (_, listener) => ({ changed: () => {}, stop: listen(listener) }) };
  if (OWN[own]) ctx.box = OWN[own];
  return { ctx, listening };
}

test.each(Object.keys(OWN).flatMap((own) => Object.keys(LEAVES).map((leaves) => [own, leaves] as const)))('%s: a tile that leaves the page %s is let go of', async (own, leaves) => {
  const { ctx, listening } = house(own);
  const gone: (readonly [string, WeakRef<object>])[] = [];
  for (const { name, spec } of TILES) {
    for (const size of spec.kind === 'multi' ? ['wide'] : ['single', 'wide']) {
      gone.push([name, await left(createTile({ ...spec, size } as TileSpec, ctx, 'comfortable') as TileElement, leaves)]);
      await turn();
    }
  }
  expect(await stillKept(gone)).toEqual({});
  expect(listening.size).toBe(0);
});

test.each(Object.keys(OWN))('%s: a tile that was drawn while it was away watches the same again when it is back, and nothing meanwhile', async (own) => {
  const { ctx, listening } = house(own);
  const watched = (): Record<string, number> => ({ letters: letters.size, elements: elements.size, sizes, house: listening.size });
  const none = watched();
  let most = 0;
  for (const { name, spec } of TILES) {
    const tile = createTile({ ...spec, size: spec.kind === 'multi' ? 'wide' : 'single' } as TileSpec, ctx, 'comfortable') as TileElement;
    document.body.append(tile);
    await tile.updateComplete;
    await turn();
    const before = watched();
    most = Math.max(most, before['letters']!);
    tile.remove();
    tile.requestUpdate();
    await tile.updateComplete;
    await turn();
    expect(watched(), `${name}, away`).toEqual(none);
    document.body.append(tile);
    await tile.updateComplete;
    await turn();
    expect(watched(), `${name}, back`).toEqual(before);
    tile.remove();
  }
  // the one past a limit does watch them
  expect(most).toBeGreaterThan(0);
});
