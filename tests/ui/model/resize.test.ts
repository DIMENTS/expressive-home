import { expect, test } from 'vitest';
import { snapTileSize } from '../../../src/ui/model/resize';

const base = { startCols: 1 as const, startRows: 1 as const, dx: 0, dy: 0, colWidth: 120, rowHeight: 112, gap: 10, maxCols: 4 as const, minCols: 1 as const, allowRows: true };

test('snapTileSize keeps starting size with small pointer movement', () => {
  expect(snapTileSize({ ...base, dx: 30, dy: 20 })).toEqual({ cols: 1, rows: 1 });
  expect(snapTileSize({ ...base, startCols: 2, startRows: 2, dx: -30, dy: -20 })).toEqual({ cols: 2, rows: 2 });
});

test('snapTileSize snaps to columns and rows using colWidth + gap and rowHeight + gap', () => {
  // stepW = 130, stepH = 122
  expect(snapTileSize({ ...base, dx: 130, dy: 0 })).toEqual({ cols: 2, rows: 1 });
  expect(snapTileSize({ ...base, dx: 260, dy: 122 })).toEqual({ cols: 3, rows: 2 });
  expect(snapTileSize({ ...base, dx: 390, dy: 244 })).toEqual({ cols: 4, rows: 3 });
  expect(snapTileSize({ ...base, startCols: 3, startRows: 3, dx: -130, dy: -244 })).toEqual({ cols: 2, rows: 1 });
});

test('snapTileSize clamps cols to [minCols, maxCols] and rows to [1, 3]', () => {
  expect(snapTileSize({ ...base, dx: 1000, dy: 1000 })).toEqual({ cols: 4, rows: 3 });
  expect(snapTileSize({ ...base, dx: 1000, maxCols: 2 })).toEqual({ cols: 2, rows: 1 });
  expect(snapTileSize({ ...base, startCols: 2, minCols: 2, dx: -500, dy: -500 })).toEqual({ cols: 2, rows: 1 });
  expect(snapTileSize({ ...base, startCols: 4, maxCols: 2, dx: 0, dy: 122 })).toEqual({ cols: 4, rows: 2 });
  expect(snapTileSize({ ...base, startCols: 4, maxCols: 2, dx: 130 })).toEqual({ cols: 2, rows: 1 });
});

test('snapTileSize keeps startRows when allowRows is false', () => {
  expect(snapTileSize({ ...base, startRows: 2, dx: 130, dy: 250, allowRows: false })).toEqual({ cols: 2, rows: 2 });
  expect(snapTileSize({ ...base, startRows: 1, dx: 260, dy: 250, allowRows: false })).toEqual({ cols: 3, rows: 1 });
});

test('snapTileSize guards against zero or negative step sizes', () => {
  expect(snapTileSize({ ...base, colWidth: 0, gap: 0, dx: 200, dy: 122 })).toEqual({ cols: 1, rows: 2 });
  expect(snapTileSize({ ...base, rowHeight: 0, gap: 0, dx: 130, dy: 200 })).toEqual({ cols: 2, rows: 1 });
  expect(snapTileSize({ ...base, colWidth: -10, rowHeight: -10, gap: 0, dx: 200, dy: 200 })).toEqual({ cols: 1, rows: 1 });
});
