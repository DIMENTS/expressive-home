import type { TileCols, TileRows } from '../../dashboard/types';

export interface ResizeSnapInput {
  startCols: TileCols;
  startRows: TileRows;
  dx: number;
  dy: number;
  colWidth: number;
  rowHeight: number;
  gap: number;
  maxCols: 2 | 4;
  minCols: 1 | 2;
  allowRows: boolean;
}

/**
 * Snaps a live corner-resize drag delta to valid grid column and row spans.
 * Clamps columns to [minCols, maxCols] and rows to [1, 3] when row resizing is allowed.
 */
export function snapTileSize(input: ResizeSnapInput): { cols: TileCols; rows: TileRows } {
  const stepW = input.colWidth + input.gap;
  const stepH = input.rowHeight + input.gap;
  const deltaCols = stepW > 0 && Number.isFinite(input.dx) ? Math.round(input.dx / stepW) : 0;
  const cols = (deltaCols === 0
    ? Math.max(input.minCols, input.startCols)
    : Math.min(input.maxCols, Math.max(input.minCols, input.startCols + deltaCols))) as TileCols;
  const deltaRows = input.allowRows && stepH > 0 && Number.isFinite(input.dy) ? Math.round(input.dy / stepH) : 0;
  const rows = (input.allowRows ? Math.min(3, Math.max(1, input.startRows + deltaRows)) : input.startRows) as TileRows;
  return { cols, rows };
}
