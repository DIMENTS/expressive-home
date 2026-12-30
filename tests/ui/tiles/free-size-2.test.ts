// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import '../../../src/ui/tiles/index';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import type { ShownDensity } from '../../../src/theme/types';
import { createTile } from '../../../src/ui/tiles/registry';
import type { TileResizeDetail, TileResizeMeasureDetail, TileSizeDetail } from '../../../src/ui/tiles/tile-base';
import type { MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import { parseWidgetFile, type WidgetFile } from '../../../src/widgets/widget-file';
import { inside, record } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

afterEach(() => { document.body.replaceChildren(); });

const read = (over: Record<string, unknown>): WidgetFile => {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', id: 'card', name: 'Card', html: '<p>Hi</p>', css: '', js: '', ...over });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
};
const later = (sizes: Record<string, unknown>): WidgetFile => read({ version: 2, permissions: [], sizes });

/** A tile with an own widget on a dashboard that is being arranged, in a grid of so many columns. */
async function placed(widget: WidgetFile, spec: Partial<WidgetTileSpec> = {}, opts: { room?: 2 | 4; density?: ShownDensity; sizing?: boolean } = {}) {
  const fake = fakeContext([]);
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, own: () => [widget] };
  const tile = createTile({ kind: 'widget', id: 'w-1', size: 'single', widget: 'own:card', settings: {}, ...spec }, fake.ctx, opts.density ?? 'comfortable') as MhWidgetTile;
  tile.editing = true;
  tile.sizing = opts.sizing ?? false;
  tile.style.setProperty('--tile-height', '112px');
  tile.style.setProperty('--tile-gap', '10px');
  tile.addEventListener('tile-resize-measure', (event) => {
    (event as CustomEvent<TileResizeMeasureDetail>).detail.reply({ colWidth: 120, rowHeight: 112, gap: 10, maxCols: opts.room ?? 4 });
  });
  document.body.append(tile);
  await tile.updateComplete;
  const resizes = record<TileResizeDetail>(tile, 'tile-resize');
  const at = (target: EventTarget, type: string, x: number, y: number): void => {
    target.dispatchEvent(new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientX: x, clientY: y, bubbles: true, composed: true, cancelable: true }));
  };
  return {
    tile, resizes,
    /** Drags the corner so many columns and rows further, and says what the badge showed on the way. */
    drag: async (cols: number, rows: number): Promise<string> => {
      at(inside(tile, '[data-resize]'), 'pointerdown', 500, 500);
      at(window, 'pointermove', 500 + cols * 130, 500 + rows * 122);
      await tile.updateComplete;
      const badge = inside(tile, '.resize-badge').textContent!;
      at(window, 'pointerup', 500 + cols * 130, 500 + rows * 122);
      await tile.updateComplete;
      return badge;
    },
    press: (key: string): TileResizeDetail | undefined => {
      const before = resizes.length;
      inside(tile, '[data-resize]').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      return resizes.slice(before)[0];
    },
    /** What the widget asks for of the height itself. */
    ask: async (px: number): Promise<void> => {
      inside(tile, '.tile').dispatchEvent(new CustomEvent('widget-height', { detail: { px }, bubbles: true, composed: true }));
      await tile.updateComplete;
    },
  };
}

const some = later({ cols: [2, 3], rows: [1, 2] });

test('a widget of version 2 never leaves its own sizes by a drag at the corner', async () => {
  const small = await placed(some, { size: 'wide' });
  expect(await small.drag(5, 5)).toBe('3 × 2');
  expect(small.resizes).toEqual([{ tileId: 'w-1', cols: 3, rows: 2 }]);
  expect(await small.drag(-5, -5)).toBe('2 × 1');
  expect(small.resizes).toHaveLength(1);

  const large = await placed(some, { size: 'wide', cols: 3, rows: 2 });
  expect(await large.drag(-5, -5)).toBe('2 × 1');
  expect(large.resizes).toEqual([{ tileId: 'w-1', cols: 2, rows: 1 }]);
});

test('nor by the arrow keys', async () => {
  const small = await placed(some, { size: 'wide' });
  expect([small.press('ArrowLeft'), small.press('ArrowUp')]).toEqual([undefined, undefined]);
  expect(small.press('ArrowRight')).toEqual({ tileId: 'w-1', cols: 3, rows: 1 });
  expect(small.press('ArrowDown')).toEqual({ tileId: 'w-1', cols: 2, rows: 2 });
  const large = await placed(some, { size: 'wide', cols: 3, rows: 2 });
  expect([large.press('ArrowRight'), large.press('ArrowDown')]).toEqual([undefined, undefined]);
  expect(large.press('ArrowLeft')).toEqual({ tileId: 'w-1', cols: 2, rows: 2 });
  expect(large.press('ArrowUp')).toEqual({ tileId: 'w-1', cols: 3, rows: 1 });
});

test('where the grid has room for two columns it stays at two; its own least width holds there too', async () => {
  const narrow = await placed(some, { size: 'wide' }, { room: 2 });
  expect(await narrow.drag(5, 0)).toBe('2 × 1');
  expect(narrow.press('ArrowRight')).toBeUndefined();
  expect(narrow.resizes).toEqual([]);

  const wide = await placed(later({ cols: [3, 4], rows: [1, 3] }), { size: 'wide', cols: 3 }, { room: 2 });
  expect(await wide.drag(5, 0)).toBe('3 × 1');
  expect([wide.press('ArrowRight'), wide.press('ArrowLeft')]).toEqual([undefined, undefined]);
  expect(wide.resizes).toEqual([]);
  expect(wide.press('ArrowDown')).toEqual({ tileId: 'w-1', cols: 3, rows: 2 });
});

test('a tile that a newer version made too large stays as it is; the first time it is dragged it comes within', async () => {
  const { tile, resizes, drag } = await placed(some, { size: 'wide', cols: 4, rows: 3 });
  expect([tile.dataset['cols'], tile.dataset['rows']]).toEqual(['4', '3']);
  // the corner is held, and let go before it went anywhere
  expect(await drag(0, 0)).toBe('4 × 3');
  expect(await drag(0.2, -0.2)).toBe('4 × 3');
  expect(resizes).toEqual([]);
  expect(await drag(-1, 0)).toBe('3 × 2');
  expect(resizes).toEqual([{ tileId: 'w-1', cols: 3, rows: 2 }]);

  const keys = await placed(some, { size: 'wide', cols: 4, rows: 3 });
  expect(keys.press('ArrowUp')).toEqual({ tileId: 'w-1', cols: 3, rows: 2 });
  // and one that became too small
  const narrow = await placed(later({ cols: [2, 4], rows: [2, 3] }));
  expect([narrow.tile.hasAttribute('data-cols'), narrow.tile.hasAttribute('data-rows'), narrow.tile.wide]).toEqual([false, false, false]);
  expect(narrow.press('ArrowRight')).toEqual({ tileId: 'w-1', cols: 2, rows: 2 });
});

test('a widget that asks for more height than it can be given keeps that height unchosen while its width changes', async () => {
  const { press, ask, drag, resizes } = await placed(some, { size: 'wide' });
  await ask(340);
  expect(press('ArrowRight')).toEqual({ tileId: 'w-1', cols: 3, rows: 3, keepRows: true });
  expect(await drag(1, 0)).toBe('3 × 3');
  expect(resizes.at(-1)).toEqual({ tileId: 'w-1', cols: 3, rows: 3, keepRows: true });
});

test('a widget of version 1, and one this house does not have, can still have any size', async () => {
  const known = await placed(read({ version: 1, sizes: ['single'] }));
  expect(await known.drag(5, 5)).toBe('4 × 3');
  expect(known.resizes).toEqual([{ tileId: 'w-1', cols: 4, rows: 3 }]);
  expect(known.press('ArrowRight')).toEqual({ tileId: 'w-1', cols: 2, rows: 1 });

  const missing = await placed(some, { widget: 'own:gone', size: 'wide', cols: 3 });
  expect(missing.press('ArrowRight')).toEqual({ tileId: 'w-1', cols: 4, rows: 1 });
});

test('on a phone the width of the widget stays a choice of its own: single or wide', async () => {
  const { tile } = await placed(later({ cols: [3, 4], rows: [1, 3] }), { size: 'wide', cols: 3, phoneSize: 'single' }, { density: 'phone', sizing: true });
  expect(tile.wide).toBe(false);
  expect(tile.shadowRoot!.querySelector('[data-resize]')).toBeNull();
  const asked = record<TileSizeDetail>(tile, 'tile-size');
  inside(tile, 'mh-own-widget').dispatchEvent(new CustomEvent('cover-tap', { bubbles: true, composed: true }));
  expect(asked).toMatchObject([{ tileId: 'w-1', wide: false, lock: null }]);
});

test('a tile with an own widget is called what the file calls it, unless it has a name of its own', async () => {
  const widget = read({ version: 2, permissions: [], name: { nl: 'Kamerkaart', en: 'Room card' } });
  const said = async (spec: Partial<WidgetTileSpec>): Promise<string> => inside((await placed(widget, spec)).tile, '[data-resize]').getAttribute('aria-label')!;
  expect(await said({})).toContain('Kamerkaart');
  expect(await said({ label: 'Beneden' })).toContain('Beneden');
});
