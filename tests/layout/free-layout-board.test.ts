import { expect, test } from 'vitest';
import { boardFromLayout, drawnTile, shownBlocks } from '../../src/layout/board';
import { reconcile } from '../../src/layout/reconcile';
import { panelSectionId } from '../../src/layout/types';
import { climate, dimLamp } from '../dashboard/samples';
import { cap, device, snapshot } from '../helpers/build';
import { board, flowTile, heroSection, hubLayout, ownSection, sensorTile, tileLayout } from '../helpers/layout';

const flows = [{ id: 'f1', name: 'Avond', kind: 'flow' as const, startable: true }];
const hub = snapshot([climate, dimLamp], { flows, scopes: ['homey'] });

test('standard board keeps exact shape without arrangement, blocks or panel keys', () => {
  const view = boardFromLayout(board('d-1', [ownSection('own:a', [sensorTile('t-1', 's1')])]), hub, 'nl');
  expect(Object.keys(view).sort()).toEqual(['id', 'left', 'right']);
  const sec = view.left[0]!;
  expect(sec.type).toBe('section');
  if (sec.type === 'section') {
    expect(Object.hasOwn(sec.section, 'span')).toBe(false);
    expect(Object.hasOwn(sec.section, 'frame')).toBe(false);
    expect(Object.hasOwn(sec.section, 'heading')).toBe(false);
  }
});

test('drawnTile carries cols and rows for device, flow and widget tiles', () => {
  const sensor = drawnTile(sensorTile('t-1', 's1', 'measure_temperature', { size: 'wide', cols: 3, rows: 2 }), hub);
  expect(sensor).toMatchObject({ size: 'wide', cols: 3, rows: 2 });

  const flow = drawnTile({ ...flowTile('t-2', 'f1'), cols: 1 }, hub);
  expect(flow).toMatchObject({ kind: 'flow', size: 'single', cols: 1 });
  expect(Object.hasOwn(flow!, 'rows')).toBe(false);

  const widget = drawnTile(tileLayout({ kind: 'widget', id: 't-3', size: 'wide', widget: 'clock', settings: {} }, { cols: 4, rows: 3 }), hub);
  expect(widget).toMatchObject({ kind: 'widget', size: 'wide', cols: 4, rows: 3 });

  const plainFlow = drawnTile(flowTile('t-4', 'f1'), hub);
  expect(Object.hasOwn(plainFlow!, 'cols')).toBe(false);
});

test('grid board preserves stored block order and propagates span, frame and heading', () => {
  const view = boardFromLayout(board('d-grid', [
    ownSection('own:r', [sensorTile('t-1', 's1')], { column: 'right', span: 'full', frame: false, heading: false }),
    { ...heroSection('hero:d-grid'), span: 2 },
    ownSection('own:l', [], { column: 'left', span: 3 }),
  ], { arrangement: { kind: 'grid', columns: 4 } }), hub, 'nl');

  expect(view.arrangement).toEqual({ kind: 'grid', columns: 4 });
  expect(view.panel).toBeUndefined();
  expect(view.blocks?.map((b) => (b.type === 'hero' ? b.id : b.section.id))).toEqual(['own:r', 'hero:d-grid', 'own:l']);
  expect(view.blocks![0]).toMatchObject({ type: 'section', section: { id: 'own:r', span: 'full', frame: false, heading: false } });
  expect(view.blocks![1]).toMatchObject({ type: 'hero', id: 'hero:d-grid', span: 2 });
  expect(view.blocks![2]).toMatchObject({ type: 'section', section: { id: 'own:l', span: 3 } });

  // shownBlocks hides a null hero outside edit mode while keeping sections (even hidden ones) mounted
  expect(shownBlocks(view, false).map((b) => (b.type === 'hero' ? b.id : b.section.id))).toEqual(['own:r', 'own:l']);
  expect(shownBlocks(view, true).map((b) => (b.type === 'hero' ? b.id : b.section.id))).toEqual(['own:r', 'hero:d-grid', 'own:l']);
  expect(shownBlocks(view, false, (id) => id === 'own:r').map((b) => (b.type === 'hero' ? b.id : b.section.id))).toEqual(['own:r', 'own:l']);
});

test('panel board exposes hideHeader, sectionId, tile and missing state', () => {
  const filled = boardFromLayout(board('d-p', [
    ownSection(panelSectionId('d-p'), [sensorTile('t-1', 's1')]),
  ], { arrangement: { kind: 'panel', hideHeader: true } }), hub, 'nl');
  expect(filled.arrangement).toEqual({ kind: 'panel', hideHeader: true });
  expect(filled.panel).toMatchObject({ hideHeader: true, sectionId: panelSectionId('d-p'), missing: false });
  expect(filled.panel!.tile).toMatchObject({ id: 't-1', kind: 'sensor' });

  const missing = boardFromLayout(board('d-p', [
    ownSection(panelSectionId('d-p'), [sensorTile('t-1', 'gone-device')]),
  ], { arrangement: { kind: 'panel' } }), hub, 'nl');
  expect(missing.panel).toEqual({ hideHeader: false, sectionId: panelSectionId('d-p'), tile: null, missing: true });

  const empty = boardFromLayout(board('d-p', [], { arrangement: { kind: 'panel' } }), hub, 'nl');
  expect(empty.panel).toEqual({ hideHeader: false, sectionId: null, tile: null, missing: false });
});

test('reconcile keeps cols and rows fitted when a device changes kind', () => {
  const multiDev = device({
    id: 's1', name: 'Klimaat',
    caps: [
      cap('measure_co2', { title: 'CO2', value: 600 }),
      cap('measure_humidity', { title: 'Vocht', value: 50 }),
      cap('measure_pm25', { title: 'Fijnstof', value: 5 }),
    ],
  });
  const tile = sensorTile('t-1', 's1', 'measure_temperature', { size: 'single', rows: 2 });
  const layout = hubLayout([board('overview', [ownSection('own:a', [tile])])]);
  const res = reconcile(layout, snapshot([multiDev], { scopes: ['homey'] }), 'nl');
  const adapted = res.layout.dashboards[0]!.sections![0]!.tiles[0]!;
  expect(adapted.spec.kind).toBe('multi');
  expect(adapted.size).toBe('wide');
  expect(Object.hasOwn(adapted, 'cols')).toBe(false);
  expect(adapted.rows).toBe(2);
});
