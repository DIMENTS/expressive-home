import { expect, test } from 'vitest';
import { tilesFor } from '../../src/dashboard/classify';
import { freezeOverview } from '../../src/layout/freeze';
import { keepWidgets, KNOWN_KINDS } from '../../src/layout/keep-widgets';
import { generateDashboard } from '../../src/dashboard/generate';
import { normalizeHubLayout } from '../../src/storage/layout-normalize';
import { snapshot } from '../helpers/build';
import { cameras } from '../helpers/cameras';
import { board, hubLayout, overview, ownSection, tileLayout } from '../helpers/layout';

test('tilesFor and freezeOverview preserve camera wide size and 2-row height', () => {
  const cam = cameras.mains();
  const [spec] = tilesFor(cam);
  expect(spec).toEqual({
    kind: 'camera',
    id: `${cam.id}:camera`,
    deviceId: cam.id,
    size: 'wide',
    rows: 2,
  });

  const snap = snapshot([cam]);
  const generated = generateDashboard(snap, { grouping: 'type' });
  const frozen = freezeOverview(generated, snap);
  const frozenTile = frozen.sections.flatMap((s) => s.tiles).find((t) => t.spec.kind === 'camera');
  expect(frozenTile).toMatchObject({ size: 'wide', rows: 2 });
});

test('normalizeHubLayout preserves valid camera fields and strips invalid ones', () => {
  const raw = hubLayout([
    overview(null),
    board('d-cam', [
      ownSection('own:cam', [
        tileLayout(
          {
            kind: 'camera',
            id: 't-cam-1',
            deviceId: 'cam-driveway',
            size: 'wide',
            imageId: 'img-package',
            refreshMode: 'passive',
            fit: 'contain',
            quickActions: [
              { kind: 'device', deviceId: 'lock-front', capabilityId: 'locked' },
              { kind: 'flow', flowId: 'f-porch', flowKind: 'advanced' },
              { kind: 'device', deviceId: 'light-porch' },
              { kind: 'device', deviceId: 'dropped-fourth' },
            ],
          } as never,
          { size: 'wide', rows: 2 },
        ),
        tileLayout(
          {
            kind: 'camera',
            id: 't-cam-2',
            deviceId: 'cam-garden',
            size: 'wide',
            imageId: '',
            refreshMode: 'auto',
            fit: 'stretch',
            quickActions: [
              { kind: 'bad', deviceId: 'x' },
              { kind: 'flow', flowId: 'f-bad', flowKind: 'weird' },
            ],
          } as never,
        ),
      ]),
    ]),
  ]);

  const normalized = normalizeHubLayout(raw);
  const tiles = normalized?.dashboards[1]?.sections?.[0]?.tiles ?? [];
  expect(tiles[0]).toMatchObject({
    size: 'wide',
    rows: 2,
    spec: {
      kind: 'camera',
      id: 't-cam-1',
      deviceId: 'cam-driveway',
      size: 'wide',
      imageId: 'img-package',
      refreshMode: 'passive',
      fit: 'contain',
      quickActions: [
        { kind: 'device', deviceId: 'lock-front', capabilityId: 'locked' },
        { kind: 'flow', flowId: 'f-porch', flowKind: 'advanced' },
        { kind: 'device', deviceId: 'light-porch' },
      ],
    },
  });
  expect(tiles[1]?.spec).toEqual({
    kind: 'camera',
    id: 't-cam-2',
    deviceId: 'cam-garden',
    size: 'wide',
  });
});

test('keepWidgets keeps camera tiles when an older client does not know house:camera', () => {
  expect(KNOWN_KINDS).toContain('house:camera');
  const camTile = tileLayout({ kind: 'camera', id: 't-cam', deviceId: 'cam-driveway', size: 'wide' }, { rows: 2 });
  const current = { h1: hubLayout([overview(null), board('d-1', [ownSection('own:a', [camTile])])]) };
  const incoming = { h1: hubLayout([overview(null), board('d-1', [ownSection('own:a', [])])]) };

  const withoutKnows = keepWidgets(incoming, current, KNOWN_KINDS.filter((k) => k !== 'house:camera'));
  expect(withoutKnows['h1']?.dashboards[1]?.sections?.[0]?.tiles.map((t) => t.id)).toEqual(['t-cam']);

  const withKnows = keepWidgets(incoming, current, [...KNOWN_KINDS]);
  expect(withKnows['h1']?.dashboards[1]?.sections?.[0]?.tiles).toEqual([]);
});
