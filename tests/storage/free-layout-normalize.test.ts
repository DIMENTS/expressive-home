import { expect, test } from 'vitest';
import type { TileSpec } from '../../src/dashboard/types';
import { panelSectionId, type HubLayout } from '../../src/layout/types';
import { normalizeHubLayout } from '../../src/storage/layout-normalize';
import { board, flowTile, heroSection, hubLayout, ownSection, sensorTile, tileLayout } from '../helpers/layout';

const round = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const multiSpec: TileSpec = { kind: 'multi', id: 't-multi', deviceId: 'air', size: 'wide', capabilityIds: ['measure_co2', 'measure_humidity'] };
const widgetSpec: TileSpec = { kind: 'widget', id: 't-clock', size: 'wide', widget: 'clock', settings: {} };

test('valid free layout fields round-trip cleanly', () => {
  const layout: HubLayout = hubLayout([
    board('overview', [
      { ...heroSection('hero:main'), span: 2 },
      ownSection('own:a', [
        tileLayout({ kind: 'sensor', id: 't-1', deviceId: 'd1', size: 'wide', capabilityId: 'measure_temperature', showCapabilityTitle: false }, { cols: 3, rows: 2 }),
        tileLayout(multiSpec, { size: 'wide', cols: 4, rows: 3 }),
        { ...flowTile('t-flow', 'f1'), cols: 1 },
        tileLayout(widgetSpec, { size: 'wide', cols: 4, rows: 2 }),
      ], { span: 'full', frame: false, heading: false }),
    ], { arrangement: { kind: 'grid', columns: 4 } }),
    board('d-panel', [
      ownSection(panelSectionId('d-panel'), [sensorTile('t-p', 'd2')]),
    ], { arrangement: { kind: 'panel', hideHeader: true } }),
  ]);
  expect(normalizeHubLayout(round(layout))).toEqual(layout);
});

test('arrangement is stripped when sections is null or arrangement is invalid', () => {
  const autoWithArr = {
    dashboards: [{ id: 'overview', name: null, icon: null, sections: null, arrangement: { kind: 'grid', columns: 3 } }],
    known: [],
    names: {},
  };
  const normAuto = normalizeHubLayout(autoWithArr)!;
  expect(normAuto.dashboards[0]!.sections).toBeNull();
  expect(Object.hasOwn(normAuto.dashboards[0]!, 'arrangement')).toBe(false);

  const badArr = {
    dashboards: [
      { id: 'overview', name: null, icon: null, sections: [], arrangement: { kind: 'grid', columns: 5 } },
      { id: 'd-2', name: null, icon: null, sections: [], arrangement: { kind: 'canvas' } },
      { id: 'd-3', name: null, icon: null, sections: [], arrangement: { kind: 'panel', hideHeader: 'yes' } },
    ],
    known: [],
    names: {},
  };
  const normBad = normalizeHubLayout(badArr)!;
  expect(Object.hasOwn(normBad.dashboards[0]!, 'arrangement')).toBe(false);
  expect(Object.hasOwn(normBad.dashboards[1]!, 'arrangement')).toBe(false);
  expect(normBad.dashboards[2]!.arrangement).toEqual({ kind: 'panel' });
});

test('panel arrangement enforces at most 1 non-hero section and at most 1 tile', () => {
  const messy = {
    dashboards: [
      { id: 'overview', name: null, icon: null, sections: null },
      {
        id: 'd-panel',
        name: null,
        icon: null,
        arrangement: { kind: 'panel' },
        sections: [
          heroSection('hero:d-panel'),
          ownSection('own:a', [sensorTile('t-1', 'd1'), sensorTile('t-2', 'd2')]),
          ownSection('own:b', [sensorTile('t-3', 'd3')]),
        ],
      },
    ],
    known: [],
    names: {},
  };
  const norm = normalizeHubLayout(round(messy))!;
  const panelBoard = norm.dashboards[1]!;
  expect(panelBoard.arrangement).toEqual({ kind: 'panel' });
  expect(panelBoard.sections).toHaveLength(1);
  expect(panelBoard.sections![0]!.kind).toBe('own');
  expect(panelBoard.sections![0]!.id).toBe('own:a');
  expect(panelBoard.sections![0]!.tiles.map((t) => t.id)).toEqual(['t-1']);
});

test('section span, frame and heading are validated and hero strips frame and heading', () => {
  const raw = {
    dashboards: [{
      id: 'overview',
      name: null,
      icon: null,
      sections: [
        { ...heroSection('hero:main'), span: 3, frame: false, heading: false },
        { ...ownSection('own:a'), span: 1, frame: true, heading: true },
        { ...ownSection('own:b'), span: 9, frame: 'no', heading: false },
      ],
    }],
    known: [],
    names: {},
  };
  const [hero, a, b] = normalizeHubLayout(round(raw))!.dashboards[0]!.sections!;
  expect(hero!.span).toBe(3);
  expect(Object.hasOwn(hero!, 'frame')).toBe(false);
  expect(Object.hasOwn(hero!, 'heading')).toBe(false);

  expect(Object.hasOwn(a!, 'span')).toBe(false);
  expect(Object.hasOwn(a!, 'frame')).toBe(false);
  expect(Object.hasOwn(a!, 'heading')).toBe(false);

  expect(Object.hasOwn(b!, 'span')).toBe(false);
  expect(Object.hasOwn(b!, 'frame')).toBe(false);
  expect(b!.heading).toBe(false);
});

test('tile cols and rows are normalized and synced with size per tile kind', () => {
  const raw = {
    dashboards: [{
      id: 'overview',
      name: null,
      icon: null,
      sections: [
        ownSection('own:a', [
          { ...sensorTile('t-1', 'd1'), size: 'single', cols: 3, rows: 2 },
          { ...sensorTile('t-2', 'd1'), size: 'wide', cols: 1, rows: 1 },
          { ...sensorTile('t-3', 'd1'), size: 'wide', cols: 2, rows: 4 },
          { ...tileLayout(multiSpec), size: 'single', cols: 1, rows: 3 },
          { ...flowTile('t-flow', 'f1'), cols: 2, rows: 2 },
        ] as never),
      ],
    }],
    known: [],
    names: {},
  };
  const tiles = normalizeHubLayout(round(raw))!.dashboards[0]!.sections![0]!.tiles;
  expect(tiles[0]).toMatchObject({ id: 't-1', size: 'wide', cols: 3, rows: 2 });
  expect(tiles[1]!.size).toBe('single');
  expect(Object.hasOwn(tiles[1]!, 'cols')).toBe(false);
  expect(Object.hasOwn(tiles[1]!, 'rows')).toBe(false);
  expect(tiles[2]!.size).toBe('wide');
  expect(Object.hasOwn(tiles[2]!, 'cols')).toBe(false);
  expect(Object.hasOwn(tiles[2]!, 'rows')).toBe(false);
  expect(tiles[3]!.size).toBe('wide');
  expect(Object.hasOwn(tiles[3]!, 'cols')).toBe(false);
  expect(tiles[3]!.rows).toBe(3);
  expect(tiles[4]).toMatchObject({ id: 't-flow', size: 'single', cols: 2 });
  expect(Object.hasOwn(tiles[4]!, 'rows')).toBe(false);
});
