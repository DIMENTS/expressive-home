// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import '../../../src/ui/tiles/index';
import type { DeviceTileSpec } from '../../../src/dashboard/types';
import type { ShownDensity } from '../../../src/theme/types';
import type { PlanContext, StyleContext, UiContext, WidgetContext } from '../../../src/ui/app/context';
import { createTemplateRoom } from '../../../src/templates/room';
import type { TemplatesContext } from '../../../src/templates/source';
import { createTile } from '../../../src/ui/tiles/registry';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import { cap, device } from '../../helpers/build';
import { structure } from '../../helpers/structure';
import { fakeContext } from '../../helpers/ui-context';

afterEach(() => { document.body.replaceChildren(); });

const spec: DeviceTileSpec = { kind: 'light', id: 'l:light', deviceId: 'l', size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' };
const lamp = device({ id: 'l', name: 'Plafond', deviceClass: 'light', caps: [
  cap('onoff', { type: 'boolean', setable: true, value: true }), cap('dim', { setable: true, min: 0, max: 1, units: '%', value: 0.8 }),
] });

const templates: TemplatesContext = { version: 1, choose: () => ({ prepared: null, why: 'plain' }), sheet: () => null, room: createTemplateRoom() };
const style: StyleContext = { iconFiles: { lightbulb: { file: 'asset:lamp', colours: false } }, shape: { room: [5, 5, 5, 5], mask: null }, ownLetters: false };
const plans: PlanContext = { asList: () => false, setList: vi.fn() };
const widgets: WidgetContext = { boards: () => [], openBoard: vi.fn(), used: vi.fn() };

async function drawn(density: ShownDensity, more: Partial<UiContext>): Promise<string> {
  const tile = createTile(spec, { ...fakeContext([lamp]).ctx, ...more }, density) as TileElement;
  document.body.append(tile);
  await tile.updateComplete;
  return structure(tile);
}

test('a context without templates, a style, floor plans or somebody who hears of use is a whole one', () => {
  const ctx: UiContext = fakeContext([lamp]).ctx;
  expect([ctx.templates, ctx.style, ctx.plans, ctx.widgets?.used]).toEqual([undefined, undefined, undefined, undefined]);
});

test.each(['comfortable', 'compact', 'phone'] as const)('a lamp tile is drawn the same with them, where nothing was chosen in them (%s)', async (density) => {
  expect(await drawn(density, { templates, style, plans, widgets })).toBe(await drawn(density, {}));
});
