import { expect, test } from 'vitest';
import { currentSpec, effectiveCols, effectiveRows, fitCols, fitRows, sizeForCols } from '../../src/layout/tiles';
import { panelSectionId } from '../../src/layout/types';
import { SECTION_ID } from '../../src/storage/config';
import { climate, dimLamp } from '../dashboard/samples';
import { sensorTile, tileLayout } from '../helpers/layout';

test('sizeForCols maps columns to legacy TileSize per tile kind', () => {
  expect(sizeForCols('sensor', 1)).toBe('single');
  expect(sizeForCols('sensor', 2)).toBe('wide');
  expect(sizeForCols('sensor', 3)).toBe('wide');
  expect(sizeForCols('sensor', 4)).toBe('wide');
  expect(sizeForCols('widget', 1)).toBe('single');
  expect(sizeForCols('widget', 3)).toBe('wide');
  expect(sizeForCols('multi', 1)).toBe('wide');
  expect(sizeForCols('multi', 2)).toBe('wide');
  expect(sizeForCols('multi', 4)).toBe('wide');
  expect(sizeForCols('flow', 1)).toBe('single');
  expect(sizeForCols('flow', 2)).toBe('single');
  expect(sizeForCols('flow', 3)).toBe('single');
  expect(sizeForCols('flow', 4)).toBe('single');
});

test('fitCols keeps only values that cannot be expressed by size alone, except all explicit widths on flow', () => {
  expect(fitCols('sensor', undefined, 'single')).toBeUndefined();
  expect(fitCols('sensor', 1, 'single')).toBeUndefined();
  expect(fitCols('sensor', 2, 'wide')).toBeUndefined();
  expect(fitCols('sensor', 3, 'wide')).toBe(3);
  expect(fitCols('sensor', 4, 'wide')).toBe(4);
  expect(fitCols('sensor', 3, 'single')).toBeUndefined();

  expect(fitCols('multi', undefined, 'wide')).toBeUndefined();
  expect(fitCols('multi', 1, 'wide')).toBeUndefined();
  expect(fitCols('multi', 2, 'wide')).toBeUndefined();
  expect(fitCols('multi', 3, 'wide')).toBe(3);
  expect(fitCols('multi', 4, 'wide')).toBe(4);

  expect(fitCols('flow', undefined, 'single')).toBeUndefined();
  expect(fitCols('flow', 1, 'single')).toBe(1);
  expect(fitCols('flow', 2, 'single')).toBe(2);
  expect(fitCols('flow', 3, 'single')).toBe(3);
  expect(fitCols('flow', 4, 'single')).toBe(4);
});

test('fitRows keeps 2 and 3 on non-flow tiles and omits 1 or any rows on flow', () => {
  expect(fitRows('sensor', undefined)).toBeUndefined();
  expect(fitRows('sensor', 1)).toBeUndefined();
  expect(fitRows('sensor', 2)).toBe(2);
  expect(fitRows('sensor', 3)).toBe(3);
  expect(fitRows('widget', 2)).toBe(2);
  expect(fitRows('multi', 3)).toBe(3);
  expect(fitRows('flow', 1)).toBeUndefined();
  expect(fitRows('flow', 2)).toBeUndefined();
  expect(fitRows('flow', 3)).toBeUndefined();
});

test('effectiveCols and effectiveRows resolve defaults and explicit sizes', () => {
  expect(effectiveCols('sensor', 'single')).toBe(1);
  expect(effectiveCols('sensor', 'wide')).toBe(2);
  expect(effectiveCols('sensor', 'wide', 3)).toBe(3);
  expect(effectiveCols('sensor', 'wide', 4)).toBe(4);
  expect(effectiveCols('multi', 'wide')).toBe(2);
  expect(effectiveCols('multi', 'wide', 3)).toBe(3);
  expect(effectiveCols('flow', 'single')).toBe(2);
  expect(effectiveCols('flow', 'single', 1)).toBe(1);
  expect(effectiveCols('flow', 'single', 4)).toBe(4);

  expect(effectiveRows(undefined)).toBe(1);
  expect(effectiveRows(1)).toBe(1);
  expect(effectiveRows(2)).toBe(2);
  expect(effectiveRows(3)).toBe(3);
});

test('currentSpec preserves cols and rows when set and omits them when absent', () => {
  const plain = currentSpec(sensorTile('t-1', 's1'), climate);
  expect(plain).not.toBeNull();
  expect(Object.hasOwn(plain!, 'cols')).toBe(false);
  expect(Object.hasOwn(plain!, 'rows')).toBe(false);

  const sized = currentSpec(sensorTile('t-2', 's1', 'measure_temperature', { size: 'wide', cols: 3, rows: 2 }), climate);
  expect(sized).toMatchObject({ size: 'wide', cols: 3, rows: 2 });

  const lamp = tileLayout({ kind: 'light', id: 't-3', deviceId: 'l1', size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, { cols: 4, rows: 3 });
  expect(currentSpec(lamp, dimLamp)).toMatchObject({ size: 'wide', cols: 4, rows: 3 });
});

test('panelSectionId matches the storage SECTION_ID pattern', () => {
  expect(panelSectionId('overview')).toBe('own:panel:overview');
  expect(panelSectionId('d-abc12345')).toBe('own:panel:d-abc12345');
  expect(SECTION_ID.test(panelSectionId('overview'))).toBe(true);
  expect(SECTION_ID.test(panelSectionId('d-abc12345'))).toBe(true);
});
