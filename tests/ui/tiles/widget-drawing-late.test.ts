// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import { tileOf } from '../../helpers/every-tile';
import { structure } from '../../helpers/structure';
import { drawsWidget, poolOf } from '../../helpers/tile-widgets';
import { fakeContext } from '../../helpers/ui-context';
import { until } from '../../helpers/until';

afterEach(() => { document.body.replaceChildren(); });

const defined = (): boolean => customElements.get('mh-tile-widget') !== undefined;
async function placed(faces: Record<string, string>): Promise<TileElement> {
  const { spec, device } = tileOf('climate');
  const { ctx } = fakeContext([device!]);
  const tile = createTile(spec, { ...ctx, widgets: { boards: () => [], openBoard: () => {}, own: () => [drawsWidget()], faces: () => faces, pool: poolOf() } }, 'comfortable') as TileElement;
  document.body.append(tile);
  await tile.updateComplete;
  return tile;
}

test('what a widget needs to draw a tile is only fetched once one was chosen, and until then it is the plain tile', async () => {
  const plain = await placed({});
  await new Promise((done) => { setTimeout(done, 20); });
  expect(defined()).toBe(false);
  const tile = await placed({ climate: 'ring' });
  expect(structure(tile)).toBe(structure(plain));
  await until('the frame of the widget is there', () => tile.shadowRoot!.querySelector('mh-tile-widget') !== null);
  expect(defined()).toBe(true);
  // from then on it is there at once
  const next = await placed({ climate: 'ring' });
  expect(next.shadowRoot!.querySelector('mh-tile-widget')).not.toBeNull();
});
