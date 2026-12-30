import { expect, test, vi } from 'vitest';
import type { HomeySnapshot } from '../../../src/homey/types';
import { writeLayoutFile } from '../../../src/layout/file';
import type { HubLayout } from '../../../src/layout/types';
import { VALUE_TEXT_LIMITS, type Slots } from '../../../src/value-text/types';
import { createLayouts } from '../../../src/ui/app/layouts';
import { cap, device, snapshot } from '../../helpers/build';
import { board, deepFreeze, hubLayout, overview, ownSection, sensorTile } from '../../helpers/layout';
import { OWN_THEME } from '../../helpers/value-text';

// The devices chosen for themes and for the house, while a layout of another house is loaded or a theme goes.

const HUB = '5f2a00000000000000000c81';
const theme = { seed: '#3b6939', mode: 'light', density: 'comfortable' } as const;
const [mine, theirs, away] = [{ deviceId: 'lamp-here' }, { deviceId: 'lamp-too', capabilityId: 'light_hue' }, { deviceId: 'lamp-of-them', capabilityId: 'light_hue' }];
const sensor = (id: string) => device({ id, name: `Naam ${id}`, deviceClass: 'sensor', caps: [cap('measure_temperature', { value: 20 })] });
const house = (...ids: string[]): HomeySnapshot => snapshot(ids.map(sensor), { scopes: ['homey'] });

function setup(start: Partial<HubLayout> = {}, now = house('lamp-here', 'lamp-too', 'd1')) {
  let current = now;
  let lost: readonly string[] = [];
  const kept: Record<string, HubLayout> = { [HUB]: deepFreeze(hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'd1')])])], start)) };
  const layouts = createLayouts({
    snapshot: () => current, locale: () => 'nl', appearance: () => ({ theme, sectionSeeds: {} }), setAppearance: vi.fn(),
    stored: (id) => kept[id], store: (id, layout) => { kept[id] = structuredClone(layout); }, startBoard: () => null, lostThemes: () => lost, publish: vi.fn(),
  });
  layouts.use(HUB);
  const places = () => { const { themeSlots, houseSlots } = kept[HUB]!; return { themeSlots, houseSlots }; };
  const load = (layout: Partial<HubLayout>) =>
    layouts.importLayout(writeLayoutFile({ homeyId: 'f'.repeat(24), theme, sectionSeeds: {}, layout: hubLayout(layout.dashboards ?? [overview(null)], layout) }, new Date(0)));
  return {
    layouts, kept: () => kept[HUB]!, places, load,
    change: (next: HomeySnapshot) => { current = next; layouts.refresh(); },
    lose: (...ids: string[]) => { lost = ids; },
    /** What another device saved comes in. */
    adopt: (layout: HubLayout) => { kept[HUB] = layout; layouts.adopt(); },
    move: () => layouts.edit({ type: 'set-tile', dashboardId: 'd-1', tileId: 't-1', patch: { size: 'wide' } }),
  };
}

/** The same places for a theme and for the house. */
const at = (slots: Slots | undefined): Pick<HubLayout, 'themeSlots' | 'houseSlots'> => ({ themeSlots: slots && { glas: slots }, houseSlots: slots });

test('a file that names a lamp that is not in this house leaves the one that was chosen here', () => {
  const s = setup(at({ lamp: mine }));
  expect(s.load(at({ lamp: away }))).toMatchObject({ ok: true });
  expect(s.places()).toEqual(at({ lamp: mine }));
  // without one chosen here nothing is left of it
  const none = setup();
  none.load(at({ lamp: away }));
  expect(none.places()).toEqual(at(undefined));
});

test('a lamp of the file that is in this house wins, and undo is one step back', () => {
  const s = setup(at({ lamp: mine }));
  s.load(at({ lamp: theirs }));
  expect(s.places()).toEqual(at({ lamp: theirs }));
  s.layouts.undo();
  expect([s.places(), s.layouts.state().canUndo]).toEqual([at({ lamp: mine }), false]);
});

test('what only this house chose stays: a theme the file does not name, and a place beside those of the file', () => {
  const s = setup({ themeSlots: { helder: { lamp: mine }, glas: { sun: mine } }, houseSlots: { sun: mine } });
  s.load({ themeSlots: { glas: { lamp: theirs, wind: away }, [OWN_THEME]: { lamp: theirs, wind: away } }, houseSlots: { lamp: theirs, wind: away } });
  expect(s.places()).toEqual({
    themeSlots: { helder: { lamp: mine }, glas: { sun: mine, lamp: theirs }, [OWN_THEME]: { lamp: theirs } }, houseSlots: { sun: mine, lamp: theirs },
  });
});

test('with no room for the places of both, those of this house stay', () => {
  const full = Object.fromEntries(Array.from({ length: VALUE_TEXT_LIMITS.slots }, (_, i) => [`p${i}`, mine]));
  const s = setup(at(full));
  s.load(at({ p0: theirs, more: theirs }));
  expect(s.places()).toEqual(at({ ...full, p0: theirs }));
});

test('a place of this house whose device is not on the hub now stays, with the name it had', () => {
  const s = setup(at({ lamp: mine, gone: { deviceId: 'lamp-gone' } }), house('lamp-here', 'lamp-gone', 'd1'));
  s.change(house('lamp-here', 'd1'));
  // also when a tile of the file stands on it: only that tile goes
  expect(s.load({ ...at({ gone: { deviceId: 'lamp-gone' } }), dashboards: [overview([ownSection('own:a', [sensorTile('t-1', 'd1'), sensorTile('t-2', 'lamp-gone')])])] })).toMatchObject({ ok: true, dropped: 1 });
  expect(s.places()).toEqual(at({ lamp: mine, gone: { deviceId: 'lamp-gone' } }));
  expect(s.kept().dashboards[0]!.sections![0]!.tiles.map((tile) => tile.id)).toEqual(['t-1']);
  expect(s.kept().names).toEqual({ d1: 'Naam d1', 'lamp-here': 'Naam lamp-here', 'lamp-gone': 'Naam lamp-gone' });
});

test('the texts and the templates of the file still let go of the devices that are not here', () => {
  const slots = { lamp: away, here: theirs };
  const s = setup(at({ lamp: mine }));
  s.load({ ...at(slots), dashboards: [{ ...overview(null), greeting: { text: '{lamp} {here}', slots } }, board('d-2', [ownSection('own:b', [sensorTile('t-2', 'd1', 'measure_temperature', { template: { use: 'tpl-0000000000000042', slots } })])])] });
  const [first, second] = s.kept().dashboards;
  expect(first!.greeting).toEqual({ text: '{lamp} {here}', slots: { here: theirs } });
  expect(second!.sections![0]!.tiles[0]!.template).toEqual({ use: 'tpl-0000000000000042', slots: { here: theirs } });
  expect(s.places()).toEqual(at({ lamp: mine, here: theirs }));
});

test('when the key may not read the devices nobody knows which are here: the file wins', () => {
  const s = setup(at({ lamp: mine }), snapshot([], { scopes: ['homey.zone.readonly'] }));
  s.load(at({ lamp: away }));
  expect(s.places()).toEqual(at({ lamp: away }));
});

// ----- a theme that goes -----

const chosen = { themeSlots: { [OWN_THEME]: { lamp: mine }, glas: { lamp: theirs } } };

test('as long as the themes are not there, a tile that is moved leaves the places of every theme as they are', () => {
  const s = setup(chosen);
  const before = JSON.stringify(s.places());
  s.move();
  expect([s.kept().dashboards[1]!.sections![0]!.tiles[0]!.size, JSON.stringify(s.places())]).toEqual(['wide', before]);
});

test('places that come in before their new theme stay', () => {
  const s = setup();
  s.lose('t-ffffffffffffffff');
  s.adopt({ ...s.kept(), ...chosen });
  s.move();
  expect(s.places()).toEqual({ ...chosen, houseSlots: undefined });
});

test('the places of a theme that was thrown away go with the next step, and undoing that step puts everything back', () => {
  const s = setup(chosen);
  s.lose(OWN_THEME);
  // not at once, so that the theme can still be put back with everything it had
  s.change(house('lamp-here', 'lamp-too', 'd1', 'new'));
  s.layouts.edit({ type: 'set-tile', dashboardId: 'd-1', tileId: 'unknown', patch: { size: 'wide' } });
  expect([s.places().themeSlots, s.layouts.state().canUndo]).toEqual([chosen.themeSlots, false]);
  s.move();
  expect(s.places().themeSlots).toEqual({ glas: { lamp: theirs } });
  expect(s.layouts.state().layout.themeSlots).toEqual({ glas: { lamp: theirs } });
  expect(s.kept().names).not.toHaveProperty('lamp-here');
  s.layouts.undo();
  expect([s.places().themeSlots, s.kept().dashboards[1]!.sections![0]!.tiles[0]!.size]).toEqual([chosen.themeSlots, 'single']);
  // and the step after that takes them along again
  s.move();
  expect(s.places().themeSlots).toEqual({ glas: { lamp: theirs } });
});
