import { expect, test } from 'vitest';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { keepFreeLayout, KNOWN_KINDS, knowsFreeLayout } from '../../src/layout/keep-widgets';
import { panelSectionId } from '../../src/layout/types';
import { board, flowTile, heroSection, hubLayout, overview, ownSection, sensorTile } from '../helpers/layout';

const ID = '5f2a00000000000000000c81';
const BEFORE_FREE = KNOWN_KINDS.filter((kind) => kind !== 'free-layout');

test('KNOWN_KINDS includes free-layout and knowsFreeLayout detects it', () => {
  expect(KNOWN_KINDS).toContain('free-layout');
  expect(knowsFreeLayout({ knows: [...KNOWN_KINDS] })).toBe(true);
  expect(knowsFreeLayout({ knows: BEFORE_FREE })).toBe(false);
  expect(knowsFreeLayout({})).toBe(false);
});

test('keepFreeLayout restores grid arrangement, section display and tile cols/rows for older pages', () => {
  const current = {
    [ID]: hubLayout([
      board('overview', [
        { ...heroSection('hero:main'), span: 2 },
        ownSection('own:a', [
          sensorTile('t-1', 'd1', 'measure_temperature', { size: 'wide', cols: 3, rows: 2 }),
          sensorTile('t-2', 'd2', 'measure_temperature', { size: 'wide', cols: 4, rows: 3 }),
          { ...flowTile('t-flow', 'f1'), cols: 1 },
        ], { span: 'full', frame: false, heading: false }),
        ownSection('own:b', []),
      ], { arrangement: { kind: 'grid', columns: 3 } }),
    ]),
  };

  // Older page moved t-1 to own:b without changing size, changed t-2 from wide to single, kept flow
  const incoming = {
    [ID]: hubLayout([
      overview([
        heroSection('hero:main'),
        ownSection('own:a', [
          sensorTile('t-2', 'd2', 'measure_temperature', { size: 'single' }),
          flowTile('t-flow', 'f1'),
        ]),
        ownSection('own:b', [
          sensorTile('t-1', 'd1', 'measure_temperature', { size: 'wide' }),
        ]),
      ]),
    ]),
  };

  const restored = keepFreeLayout(incoming, current)[ID]!;
  const ov = restored.dashboards[0]!;
  expect(ov.arrangement).toEqual({ kind: 'grid', columns: 3 });
  expect(ov.sections![0]!.span).toBe(2);
  expect(ov.sections![1]).toMatchObject({ span: 'full', frame: false, heading: false });
  // t-2 had its size changed to single -> cols NOT restored, rows IS restored
  const t2 = ov.sections![1]!.tiles[0]!;
  expect(Object.hasOwn(t2, 'cols')).toBe(false);
  expect(t2.rows).toBe(3);
  // flow keeps cols: 1
  expect(ov.sections![1]!.tiles[1]!.cols).toBe(1);
  // t-1 moved to own:b, kept size wide -> both cols and rows restored
  expect(ov.sections![2]!.tiles[0]).toMatchObject({ id: 't-1', cols: 3, rows: 2 });
});

test('keepFreeLayout restores panel only when panel invariant still holds and never on automatic overview', () => {
  const current = {
    [ID]: hubLayout([
      board('overview', [ownSection('own:a', [sensorTile('t-0', 'd0')])], { arrangement: { kind: 'grid', columns: 2 } }),
      board('d-panel-ok', [ownSection(panelSectionId('d-panel-ok'), [sensorTile('t-1', 'd1')])], { arrangement: { kind: 'panel', hideHeader: true } }),
      board('d-panel-broken', [ownSection(panelSectionId('d-panel-broken'), [sensorTile('t-2', 'd2')])], { arrangement: { kind: 'panel' } }),
      board('d-panel-hero', [ownSection(panelSectionId('d-panel-hero'), [sensorTile('t-3', 'd3')])], { arrangement: { kind: 'panel' } }),
    ]),
  };

  const incoming = {
    [ID]: hubLayout([
      // overview was reset to automatic -> arrangement must NOT be restored
      overview(null),
      // still valid panel (1 non-hero section, 1 tile) -> restored
      board('d-panel-ok', [ownSection(panelSectionId('d-panel-ok'), [sensorTile('t-1', 'd1')])]),
      // older page added a second tile -> panel invariant broken -> must NOT restore panel
      board('d-panel-broken', [ownSection(panelSectionId('d-panel-broken'), [sensorTile('t-2', 'd2'), sensorTile('t-extra', 'd9')])]),
      // older page added a hero -> panel invariant broken -> must NOT restore panel
      board('d-panel-hero', [heroSection('hero:d-panel-hero'), ownSection(panelSectionId('d-panel-hero'), [sensorTile('t-3', 'd3')])]),
    ]),
  };

  const restored = keepFreeLayout(incoming, current)[ID]!;
  expect(Object.hasOwn(restored.dashboards[0]!, 'arrangement')).toBe(false);
  expect(restored.dashboards[1]!.arrangement).toEqual({ kind: 'panel', hideHeader: true });
  expect(Object.hasOwn(restored.dashboards[2]!, 'arrangement')).toBe(false);
  expect(Object.hasOwn(restored.dashboards[3]!, 'arrangement')).toBe(false);
});

test('sharedLayouts.put preserves free layout fields for older pages and lets newer pages clear them', () => {
  let kept: unknown = undefined;
  const shared = createSharedLayouts({ load: () => kept, save: (doc) => { kept = structuredClone(doc); } });
  const rich = {
    [ID]: hubLayout([
      board('overview', [
        ownSection('own:a', [sensorTile('t-1', 'd1', 'measure_temperature', { size: 'wide', cols: 3, rows: 2 })], { span: 2, frame: false }),
      ], { arrangement: { kind: 'grid', columns: 3 } }),
    ]),
  };
  const stripped = {
    [ID]: hubLayout([
      overview([
        ownSection('own:a', [sensorTile('t-1', 'd1', 'measure_temperature', { size: 'wide' })]),
      ]),
    ]),
  };

  shared.put(0, { layouts: rich, sectionSeeds: {}, knows: [...KNOWN_KINDS] });
  const oldPut = shared.put(1, { layouts: stripped, sectionSeeds: {}, knows: BEFORE_FREE });
  expect(oldPut.ok).toBe(true);
  expect(oldPut.doc.revision).toBe(1);
  expect(oldPut.doc.layouts[ID]!.dashboards[0]!.arrangement).toEqual({ kind: 'grid', columns: 3 });
  expect(oldPut.doc.layouts[ID]!.dashboards[0]!.sections![0]).toMatchObject({ span: 2, frame: false });
  expect(oldPut.doc.layouts[ID]!.dashboards[0]!.sections![0]!.tiles[0]).toMatchObject({ cols: 3, rows: 2 });

  const newPut = shared.put(1, { layouts: stripped, sectionSeeds: {}, knows: [...KNOWN_KINDS] });
  expect(newPut.ok).toBe(true);
  expect(newPut.doc.revision).toBe(2);
  expect(Object.hasOwn(newPut.doc.layouts[ID]!.dashboards[0]!, 'arrangement')).toBe(false);
  expect(Object.hasOwn(newPut.doc.layouts[ID]!.dashboards[0]!.sections![0]!, 'span')).toBe(false);
  expect(Object.hasOwn(newPut.doc.layouts[ID]!.dashboards[0]!.sections![0]!.tiles[0]!, 'cols')).toBe(false);
});
