import { expect, test, vi } from 'vitest';
import { toSnapshot } from '../../../src/homey/map';
import type { HubLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import { arrangeOverview } from '../../../src/onboarding/arrange';
import { normalizeHubLayout } from '../../../src/storage/layout-normalize';
import { createLayouts } from '../../../src/ui/app/layouts';

// The widths on a phone and the automatic Overzicht.

const HUB = '5f2a00000000000000000c81';
function setup() {
  const kept: Record<string, HubLayout> = {};
  const layouts = createLayouts({
    snapshot: () => toSnapshot(houseRaw('nl')), locale: () => 'nl', appearance: () => ({ theme: { seed: '#3b6939', mode: 'light', density: 'comfortable' }, sectionSeeds: {} }), setAppearance: vi.fn(),
    stored: (id) => kept[id], store: (id, layout) => { kept[id] = layout; }, startBoard: () => null, publish: vi.fn(),
  });
  layouts.use(HUB);
  const tiles = () => [...layouts.state().board!.left, ...layouts.state().board!.right].flatMap((b) => (b.type === 'section' ? b.section.tiles : []));
  return { layouts, kept, tiles };
}

test('a width on a phone leaves the overview automatic; the first edit takes it into the tiles, and back to automatic keeps it', () => {
  const s = setup();
  const lamp = s.tiles().find((tile) => tile.kind === 'light')!;
  s.layouts.edit({ type: 'set-phone-size', dashboardId: 'overview', tileId: lamp.id, size: 'wide' });
  const overview = () => s.kept[HUB]!.dashboards.find((d) => d.id === 'overview')!;
  expect(overview().sections).toBeNull();
  expect(overview().phoneSizes).toEqual({ [lamp.id]: 'wide' });
  s.layouts.edit({ type: 'set-dashboard', dashboardId: 'overview', name: 'Thuis', icon: null });
  expect(overview().sections).toBeNull();
  const other = s.tiles().find((tile) => tile.kind === 'sensor')!;
  s.layouts.edit({ type: 'set-tile', dashboardId: 'overview', tileId: other.id, patch: { label: 'Binnen' } });
  expect(overview().sections).not.toBeNull();
  expect(overview()).not.toHaveProperty('phoneSizes');
  const stored = overview().sections!.flatMap((section) => section.tiles);
  expect(stored.find((tile) => tile.id === lamp.id)!.phoneSize).toBe('wide');
  expect(stored.filter((tile) => tile.phoneSize !== undefined)).toHaveLength(1);
  s.layouts.resetOverview();
  expect(overview().sections).toBeNull();
  expect(overview().phoneSizes).toEqual({ [lamp.id]: 'wide' });
});

test('the size a tile already has, chosen again on the automatic overview, changes nothing: no own layout, no step to undo', () => {
  const s = setup();
  const lamp = s.tiles().find((tile) => tile.kind === 'light' && tile.size === 'wide')!;
  expect(lamp.phoneSize).toBe('single');
  s.layouts.edit({ type: 'set-tile', dashboardId: 'overview', tileId: lamp.id, patch: { size: 'wide' } });
  expect(s.kept[HUB]?.dashboards.find((d) => d.id === 'overview')?.sections ?? null).toBeNull();
  expect(s.layouts.state().canUndo).toBe(false);
  expect(s.tiles().find((tile) => tile.id === lamp.id)!.phoneSize).toBe('single');
});

test('the overview that fills itself is drawn with the widths chosen on a phone', () => {
  const s = setup();
  const lamp = s.tiles().find((tile) => tile.kind === 'light')!;
  expect(lamp.phoneSize).toBe('single');
  s.layouts.edit({ type: 'set-phone-size', dashboardId: 'overview', tileId: lamp.id, size: 'wide' });
  expect(s.tiles().find((tile) => tile.id === lamp.id)!.phoneSize).toBe('wide');
});

test('the arrangement of a first start on another device takes the widths chosen on a phone into its tiles', () => {
  const s = setup();
  const lamp = s.tiles().find((tile) => tile.kind === 'light')!;
  s.layouts.edit({ type: 'set-phone-size', dashboardId: 'overview', tileId: lamp.id, size: 'wide' });
  let n = 0;
  const arranged = arrangeOverview(toSnapshot(houseRaw('nl')), { grouping: 'type', first: [], extras: ['weather'] }, { locale: 'nl', today: 'Vandaag', newId: (prefix) => `${prefix}-${(n += 1)}` })!;
  expect(s.layouts.arrangeOverview(arranged)).toBe(true);
  const overview = s.kept[HUB]!.dashboards.find((d) => d.id === 'overview')!;
  expect(overview.sections!.flatMap((section) => section.tiles).find((tile) => tile.id === lamp.id)!.phoneSize).toBe('wide');
  expect(overview).not.toHaveProperty('phoneSizes');
  // as it is read again, and drawn
  const read = normalizeHubLayout(JSON.parse(JSON.stringify(s.kept[HUB])))!.dashboards.find((d) => d.id === 'overview')!;
  expect(read.sections!.flatMap((section) => section.tiles).find((tile) => tile.id === lamp.id)!.phoneSize).toBe('wide');
  expect(s.tiles().find((tile) => tile.id === lamp.id)!.phoneSize).toBe('wide');
});

test('a width of a tile that is gone does not stay beside the automatic overview', () => {
  const raw = houseRaw('nl');
  let snapshot = toSnapshot(raw);
  const kept: Record<string, HubLayout> = {};
  const layouts = createLayouts({
    snapshot: () => snapshot, locale: () => 'nl', appearance: () => ({ theme: { seed: '#3b6939', mode: 'light', density: 'comfortable' }, sectionSeeds: {} }), setAppearance: vi.fn(),
    stored: (id) => kept[id], store: (id, layout) => { kept[id] = layout; }, startBoard: () => null, publish: vi.fn(),
  });
  layouts.use(HUB);
  const tiles = () => [...layouts.state().board!.left, ...layouts.state().board!.right].flatMap((b) => (b.type === 'section' ? b.section.tiles : []));
  const lights = tiles().flatMap((tile) => (tile.kind === 'light' ? [tile] : []));
  const lamp = lights[0]!;
  const other = lights[1]!;
  layouts.edit({ type: 'set-phone-size', dashboardId: 'overview', tileId: lamp.id, size: 'wide' });
  // the lamp is taken off the Homey
  snapshot = toSnapshot({ ...raw, devices: Object.fromEntries(Object.entries(raw.devices).filter(([id]) => id !== lamp.deviceId)) });
  layouts.refresh();
  layouts.edit({ type: 'set-phone-size', dashboardId: 'overview', tileId: other.id, size: 'wide' });
  expect(kept[HUB]!.dashboards.find((d) => d.id === 'overview')!.phoneSizes).toEqual({ [other.id]: 'wide' });
});
