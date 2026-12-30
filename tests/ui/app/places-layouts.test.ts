import { expect, test } from 'vitest';
import { toSnapshot } from '../../../src/homey/map';
import { writeLayoutFile } from '../../../src/layout/file';
import type { HubLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import { createStore } from '../../../src/state/store';
import { createLayouts } from '../../../src/ui/app/layouts';
import { hubLayout, overview } from '../../helpers/layout';

// The decimals somebody chose for a value: they stand on the value itself, so everything that shows it follows.

const HUB = '5f2a00000000000000000c81';
const THEME = { seed: '#3b6939', mode: 'light', density: 'comfortable' } as const;
function setup() {
  const store = createStore((flush) => flush());
  store.load(toSnapshot(houseRaw('nl')));
  const kept: Record<string, HubLayout> = {};
  const layouts = createLayouts({
    snapshot: () => store.getSnapshot(), givePlaces: (places) => store.setPlaces(places), locale: () => 'nl', appearance: () => ({ theme: THEME, sectionSeeds: {} }), setAppearance: () => {},
    stored: (id) => kept[id], store: (id, layout) => { kept[id] = layout; }, startBoard: () => null, publish: () => {},
  });
  layouts.use(HUB);
  const device = store.getDevices().find((one) => Object.values(one.capabilities).some((cap) => cap.type === 'number' && !cap.setable))!;
  const capabilityId = Object.values(device.capabilities).find((cap) => cap.type === 'number' && !cap.setable)!.id;
  return { store, layouts, kept, ref: { deviceId: device.id, capabilityId }, places: () => store.getDevice(device.id)!.capabilities[capabilityId]!.places };
}

test('a choice is on the value at once, is kept, and can be undone', () => {
  const s = setup();
  expect(s.places()).toBeUndefined();
  s.layouts.edit({ type: 'set-places', ref: s.ref, places: 3 });
  expect([s.places(), s.kept[HUB]!.places]).toEqual([3, { [`${s.ref.deviceId}/${s.ref.capabilityId}`]: 3 }]);
  s.layouts.edit({ type: 'set-places', ref: s.ref, places: 0 });
  s.layouts.undo();
  expect(s.places()).toBe(3);
  s.layouts.undo();
  expect([s.places(), 'places' in s.kept[HUB]!]).toEqual([undefined, false]);
});

test('a file brings its choices for what this hub has, beside those of here; another hub begins without any', () => {
  const s = setup();
  s.layouts.edit({ type: 'set-places', ref: s.ref, places: 1 });
  const other = Object.values(s.store.getSnapshot()!.devices).find(({ id }) => id !== s.ref.deviceId)!;
  const cap = other.capabilityOrder[0]!;
  const layout = { ...hubLayout([overview(null)]), places: { [`${other.id}/${cap}`]: 4, 'elsewhere/measure_price': 2 } };
  expect(s.layouts.importLayout(writeLayoutFile({ homeyId: HUB, theme: THEME, sectionSeeds: {}, layout }, new Date()))).toMatchObject({ ok: true });
  expect(s.kept[HUB]!.places).toEqual({ [`${s.ref.deviceId}/${s.ref.capabilityId}`]: 1, [`${other.id}/${cap}`]: 4 });
  s.layouts.use('5f2a00000000000000000c82');
  expect(s.places()).toBeUndefined();
});
