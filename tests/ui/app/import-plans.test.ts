import { expect, test, vi } from 'vitest';
import type { HomeySnapshot } from '../../../src/homey/types';
import { writeLayoutFile } from '../../../src/layout/file';
import type { HubLayout } from '../../../src/layout/types';
import { createLayouts } from '../../../src/ui/app/layouts';
import { cap, device, snapshot } from '../../helpers/build';
import { board, deepFreeze, hubLayout, overview, ownSection } from '../../helpers/layout';
import { aPlanSection } from '../../helpers/plans';

// A layout with a floor plan of another house that is loaded here.

const HUB = '5f2a00000000000000000c81';
const theme = { seed: '#3b6939', mode: 'light', density: 'comfortable' } as const;
const sensor = (id: string, capability: string) => device({ id, name: `Naam ${id}`, deviceClass: 'sensor', caps: [cap(capability, { value: 20 })] });

test('a floor plan of another house comes along whole, without the devices, contacts, rooms and dashboards that are not here', () => {
  const house: HomeySnapshot = { ...snapshot([sensor('d1', 'measure_temperature')], { scopes: ['homey'] }), zones: { 'z-2': { id: 'z-2', name: 'Keuken', parentId: null } } };
  const kept: Record<string, HubLayout> = { [HUB]: deepFreeze(hubLayout([overview(null), board('d-9', [ownSection('own:z')])])) };
  const layouts = createLayouts({
    snapshot: () => house, locale: () => 'nl', appearance: () => ({ theme, sectionSeeds: {} }), setAppearance: vi.fn(),
    stored: (id) => kept[id], store: (id, layout) => { kept[id] = structuredClone(layout); }, startBoard: () => null, lostThemes: () => [], publish: vi.fn(),
  });
  layouts.use(HUB);
  const theirs = hubLayout([overview(null), board('d-1', [aPlanSection()])]);
  expect(layouts.importLayout(writeLayoutFile({ homeyId: 'f'.repeat(24), theme, sectionSeeds: {}, layout: theirs }, new Date(0)))).toMatchObject({ ok: true, otherHub: true });
  const section = kept[HUB]!.dashboards[1]!.sections![0]!;
  const was = aPlanSection();
  // the tap of the first room led to a dashboard that is not in the file
  const { zone: _zone, tap: _tap, ...garage } = was.plan!.floors[0]!.rooms[0]!;
  const { contact: _contact, ...door } = was.plan!.floors[0]!.doors[0]!;
  const [first, second] = was.plan!.floors;
  expect(section.plan).toEqual({ ...was.plan, floors: [{ ...first, rooms: [garage, ...first!.rooms.slice(1)], doors: [door, first!.doors[1]] }, second] });
  expect(section.tiles).toEqual(was.tiles.filter(({ id }) => id === 'p-3' || id === 'p-6'));
  expect(layouts.state().gone).toEqual([]);
});
