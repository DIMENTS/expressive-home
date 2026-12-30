import type { TileCols, TileRows, TileSpec } from '../../dashboard/types';
import { spanOf, type WidgetFile, type WidgetSpan } from '../../widgets/widget-file';
import { ownWidgetId } from '../../widgets/widget-ref';

/** The fewest and the most columns and rows a tile can have. */
export interface SizeBounds { cols: readonly [TileCols, TileCols]; rows: readonly [TileRows, TileRows] }

export interface ResizeSnapInput {
  startCols: TileCols;
  startRows: TileRows;
  dx: number;
  dy: number;
  colWidth: number;
  rowHeight: number;
  gap: number;
  /** The columns there is room for. */
  maxCols: 2 | 4;
  minCols: TileCols;
  /** The most columns the tile itself can have; without it as many as there is room for. */
  mostCols?: TileCols;
  minRows?: TileRows;
  maxRows?: TileRows;
  allowRows: boolean;
  /** The tile asks for these rows itself and nobody chose them: they stay while only the width changes. */
  ownRows?: boolean;
}

const within = <T extends number>(value: number, least: T, most: T): T => Math.min(most, Math.max(least, value)) as T;

/**
 * Snaps a live corner-resize drag delta to valid grid column and row spans.
 * Clamps columns to what the tile can have and there is room for, and rows to what it can have ([1, 3] unless said)
 * when row resizing is allowed. A size outside of that stays until the first step; from then on both hold.
 */
export function snapTileSize(input: ResizeSnapInput): { cols: TileCols; rows: TileRows } {
  const { startCols, startRows, minCols, maxCols, mostCols = 4, minRows = 1, maxRows = 3 } = input;
  const stepW = input.colWidth + input.gap;
  const stepH = input.rowHeight + input.gap;
  const deltaCols = stepW > 0 && Number.isFinite(input.dx) ? Math.round(input.dx / stepW) : 0;
  const deltaRows = input.allowRows && stepH > 0 && Number.isFinite(input.dy) ? Math.round(input.dy / stepH) : 0;
  if (deltaCols === 0 && deltaRows === 0) return { cols: startCols, rows: startRows };
  // a width that is left alone may be more than there is room for now: the tile has it again on a wider screen
  const highest = deltaCols === 0 ? mostCols : within(maxCols, minCols, mostCols);
  const keepRows = !input.allowRows || (input.ownRows === true && deltaRows === 0);
  return {
    cols: within(startCols + deltaCols, minCols, highest),
    rows: keepRows ? startRows : within(startRows + deltaRows, minRows, maxRows),
  };
}

/**
 * The sizes that the own widget on a tile says it can have. Nothing for any other tile, for a widget this house does not
 * have, and for a file of version 1: those can have any size.
 */
export function widgetSpan(spec: TileSpec, own: readonly WidgetFile[] | undefined): WidgetSpan | undefined {
  const id = spec.kind === 'widget' ? ownWidgetId(spec.widget) : null;
  const widget = id === null ? undefined : own?.find((file) => file.id === id);
  return widget?.version === 2 ? spanOf(widget) : undefined;
}
