import { expect, test } from 'vitest';
import type { HomeySnapshot } from '../../src/homey/types';
import { applyEdit, type LayoutEdit } from '../../src/layout/edit';
import { reconcile, sameLayout } from '../../src/layout/reconcile';
import { layoutBindings, layoutSlotRefs, withoutLostThemes, withoutSlots } from '../../src/layout/slots';
import { valueRef, type HubLayout } from '../../src/layout/types';
import { LIMITS_LOOKS } from '../../src/theme/theme-file';
import { VALUE_TEXT_LIMITS, type SlotBinding, type Slots } from '../../src/value-text/types';
import { cap, device, snapshot } from '../helpers/build';
import { board, deepFreeze, heroSection, hubLayout, overview, ownSection, sensorTile } from '../helpers/layout';
import { BIG_NUMBER, ROUND_DIAL, withEveryTemplate } from '../helpers/templates';
import { EVERY_DEVICE, noteTile, OWN_THEME, ownHero, withEveryText } from '../helpers/value-text';

const out = { deviceId: 'out' };
const damp = { deviceId: 'out', capabilityId: 'measure_humidity' };
const hub = (...devices: Parameters<typeof snapshot>[0]): HomeySnapshot => snapshot(devices, { scopes: ['homey'] });
const sensor = (id: string, name = id) => device({ id, name, deviceClass: 'sensor', caps: [cap('measure_temperature', { value: 20 }), cap('measure_humidity', { value: 50, title: 'Vocht' })] });

test('what the places of a text stand on: the device and, when it is one value, that value', () => {
  const greeted = (slots?: Slots) => layoutSlotRefs(hubLayout([{ ...overview(null), greeting: { text: '{a} {b} {c}', ...(slots ? { slots } : {}) } }]));
  expect(greeted()).toEqual([]);
  expect(greeted({ a: out, b: damp, c: { deviceId: 'in', capabilityId: 'dim' } })).toEqual(['out', 'out/measure_humidity', 'in', 'in/dim']);
});

test('every place of a layout is found: texts, notes, themes and the house', () => {
  expect(layoutSlotRefs(withEveryText())).toEqual([
    'greets', 'hallo', 'names', 'lines', 'lines/measure_time', 'titles', 'notes', 'notes/measure_temperature', 'themes', 'themes-own', 'themes-own/measure_humidity', 'house', 'house/measure_power',
  ]);
  expect(layoutSlotRefs(hubLayout([overview(null), board('d-1', [heroSection(), ownSection('own:a', [noteTile('t-1', 'x')])])]))).toEqual([]);
});

test('without a device its places go everywhere, and only those', () => {
  const layout = deepFreeze(withEveryText());
  for (const id of EVERY_DEVICE) {
    const next = withoutSlots(layout, new Set([id]));
    expect([id, layoutSlotRefs(next)]).toEqual([id, layoutSlotRefs(layout).filter((ref) => ref !== id && !ref.startsWith(`${id}/`))]);
  }
  const bare = withoutSlots(layout, new Set(EVERY_DEVICE));
  const { greeting: _greeting, ...rest } = layout.dashboards[1]!;
  expect(bare).toEqual(hubLayout([
    { ...overview(null), greeting: { text: layout.dashboards[0]!.greeting!.text } },
    {
      ...rest, greeting: { text: 'Hallo {name1}' }, sections: [
        heroSection('hero:d-1', ownHero({ nameText: { text: 'Accu {cell}' }, lineText: { text: 'Nog {left}' } })),
        ownSection('own:a', [noteTile('t-note', 'Binnen is het warm', { text: 'Binnen is het {in}\nnu' }), sensorTile('t-1', 'd1')], { name: 'Licht', title: { text: 'Licht: {on} van {count}, {out}' }, counter: false }),
      ],
    },
  ]));
});

test('without one value only the places of that value go', () => {
  const layout = hubLayout([{ ...overview(null), greeting: { text: '{a} {b} {c}', slots: { a: out, b: damp, c: { deviceId: 'out', capabilityId: 'measure_temperature' } } } }]);
  expect(withoutSlots(layout, new Set([valueRef('out', 'measure_humidity')])).dashboards[0]!.greeting!.slots).toEqual({ a: out, c: { deviceId: 'out', capabilityId: 'measure_temperature' } });
});

test('when nothing goes it is the same layout, and what did not change stays the same object', () => {
  const layout = deepFreeze(withEveryText());
  expect(withoutSlots(layout, new Set())).toBe(layout);
  expect(withoutSlots(layout, new Set(['d1', 'elsewhere']))).toBe(layout);
  const next = withoutSlots(layout, new Set(['house']));
  expect([next.dashboards === layout.dashboards, next.themeSlots === layout.themeSlots, 'houseSlots' in next]).toEqual([true, true, false]);
  const themed = withoutSlots(layout, new Set(['themes']));
  expect(themed.themeSlots).toEqual({ [OWN_THEME]: { out: { deviceId: 'themes-own', capabilityId: 'measure_humidity' } } });
});

test('forgetting a gone device takes its places along, and leaves the tile, the text and the section', () => {
  const layout = deepFreeze({ ...withEveryText(), names: { notes: 'Binnen', titles: 'Buiten' } });
  const next = applyEdit(layout, { type: 'forget-gone', refs: ['notes', 'titles', 'house'] });
  const [, section] = next.dashboards[1]!.sections!;
  expect(section!.title).toEqual({ text: 'Licht: {on} van {count}, {out}' });
  expect(section!.tiles[0]).toEqual(noteTile('t-note', 'Binnen is het warm', { text: 'Binnen is het {in}\nnu' }));
  expect(section!.tiles).toHaveLength(2);
  expect([next.houseSlots, next.themeSlots, next.names]).toEqual([undefined, layout.themeSlots, {}]);
  // a tile that stands on it does go
  const both = hubLayout([overview([ownSection('own:a', [sensorTile('t-1', 'out')], { title: { text: '{o}', slots: { o: out } } })])]);
  expect(applyEdit(both, { type: 'forget-gone', refs: ['out'] }).dashboards[0]!.sections).toEqual([ownSection('own:a', [], { title: { text: '{o}' } })]);
});

test('the names of the devices in a text are kept and follow the hub, also when the device is gone', () => {
  const layout = deepFreeze({ ...withEveryText(), names: { titles: 'Weg', lines: 'Ook weg', 'lines/measure_time': 'Tijd' } });
  const here = EVERY_DEVICE.filter((id) => id !== 'titles' && id !== 'lines').concat('d1', 'accu');
  const result = reconcile(layout, hub(...here.map((id) => sensor(id, `Naam ${id}`))), 'nl');
  expect(result.layout.names).toEqual({
    ...Object.fromEntries(here.map((id) => [id, `Naam ${id}`])),
    titles: 'Weg', lines: 'Ook weg', 'lines/measure_time': 'Tijd', 'notes/measure_temperature': 'measure_temperature', 'themes-own/measure_humidity': 'Vocht',
  });
  // a device that is only in a text is no gone tile: it is not reported, and its place stays
  expect(result.gone).toEqual([]);
  expect(layoutSlotRefs(result.layout)).toEqual(layoutSlotRefs(layout));
});

test('a layout that differs only in the places of the house or a theme counts as changed', () => {
  const layout = withEveryText();
  expect(sameLayout(layout, withEveryText())).toBe(true);
  expect(sameLayout(layout, { ...layout, houseSlots: { sun: { deviceId: 'house' } } })).toBe(false);
  expect(sameLayout(layout, { ...layout, houseSlots: undefined })).toBe(false);
  expect(sameLayout(layout, { ...layout, themeSlots: { glas: { out: { deviceId: 'themes' } } } })).toBe(false);
});

// ----- the devices for a template of a tile -----

const tiles = (layout: HubLayout) => layout.dashboards[0]!.sections![0]!.tiles;

test('the devices for a template of a tile are found, and go without the tile or its template', () => {
  const layout = deepFreeze(withEveryTemplate());
  expect(layoutSlotRefs(layout)).toEqual(['out', 'meter', 'meter/measure_power']);
  expect(layoutBindings(layout)).toEqual([{ deviceId: 'out' }, { deviceId: 'meter', capabilityId: 'measure_power' }]);
  const less = withoutSlots(layout, new Set(['meter']));
  expect(tiles(less)).toEqual([{ ...tiles(layout)[0]!, template: { use: ROUND_DIAL, slots: { outside: { deviceId: 'out' } } } }, ...tiles(layout).slice(1)]);
  // what did not change stays the same object
  expect([less.dashboards[1] === layout.dashboards[1], tiles(less)[1] === tiles(layout)[1], withoutSlots(layout, new Set(['d1']))]).toEqual([true, true, layout]);
  // without any left the template stays
  expect(tiles(withoutSlots(layout, new Set(['meter', 'out'])))[0]!.template).toEqual({ use: ROUND_DIAL });
  expect(tiles(withoutSlots(layout, new Set(['meter/measure_power'])))[0]!.template).toEqual({ use: ROUND_DIAL, slots: { outside: { deviceId: 'out' } } });
});

test('forgetting a gone device of a template leaves the tile and its template; a tile that stands on the device goes', () => {
  const layout = deepFreeze(withEveryTemplate());
  const next = applyEdit(layout, { type: 'forget-gone', refs: ['out'] });
  expect(tiles(next)).toEqual([{ ...tiles(layout)[0]!, template: { use: ROUND_DIAL, slots: { power: { deviceId: 'meter', capabilityId: 'measure_power' } } } }, ...tiles(layout).slice(1)]);
  expect(next.names).toEqual({ d1: 'Een', meter: 'Meter', 'meter/measure_power': 'Vermogen' });
  expect(tiles(applyEdit(layout, { type: 'forget-gone', refs: ['d1'] })).map(({ id }) => id)).toEqual(['t-2', 't-3', 't-4']);
});

test('the name of a device for a template is kept and follows the hub, also when the device is gone', () => {
  const layout = deepFreeze(hubLayout([overview([ownSection('own:a', [
    sensorTile('t-1', 'd1', 'measure_temperature', { template: { use: BIG_NUMBER, slots: { a: { deviceId: 'gone' }, b: { deviceId: 'here', capabilityId: 'measure_humidity' } } } }),
  ])])], { names: { gone: 'Van toen', here: 'Oud' } }));
  const result = reconcile(layout, hub(sensor('d1', 'Een'), sensor('here', 'Nieuw')), 'nl');
  expect(result.layout.names).toEqual({ d1: 'Een', gone: 'Van toen', here: 'Nieuw', 'here/measure_humidity': 'Vocht' });
  // the tile is drawn as ever, so nothing of it is reported as gone
  expect([result.gone, result.layout.dashboards]).toEqual([[], layout.dashboards]);
});

// ----- choosing the devices for a theme and for the house -----

const lamp = { deviceId: 'lamp', capabilityId: 'light_hue' };
const power = { deviceId: 'solar', capabilityId: 'measure_power' };
/** Every place of a theme and of the house, chosen by its own edit. */
const setTheme = (layout: HubLayout, themeId: string, slots: Slots | null) => applyEdit(layout, { type: 'set-theme-slots', themeId, slots });
const setHouse = (layout: HubLayout, slots: Slots | null) => applyEdit(layout, { type: 'set-house-slots', slots });
const chosenBefore = () => deepFreeze(hubLayout([overview(null)], { themeSlots: { glas: { lamp }, [OWN_THEME]: { out } }, houseSlots: { lamp, solar: power } }));

test('the devices for a theme or for the house are chosen as a whole', () => {
  const none = deepFreeze(hubLayout([overview(null)]));
  expect(setTheme(none, 'glas', { lamp })).toEqual({ ...none, themeSlots: { glas: { lamp } } });
  expect(setHouse(none, { lamp })).toEqual({ ...none, houseSlots: { lamp } });
  const layout = chosenBefore();
  const themed = setTheme(layout, 'glas', { solar: power, wind: damp });
  expect(themed).toEqual({ ...layout, themeSlots: { glas: { solar: power, wind: damp }, [OWN_THEME]: { out } } });
  // the other theme, the house and the dashboards stay the same objects
  expect([themed.themeSlots![OWN_THEME] === layout.themeSlots![OWN_THEME], themed.houseSlots === layout.houseSlots, themed.dashboards === layout.dashboards]).toEqual([true, true, true]);
  expect(setTheme(layout, 'helder', { out })).toEqual({ ...layout, themeSlots: { ...layout.themeSlots, helder: { out } } });
  expect(setHouse(layout, { out })).toEqual({ ...layout, houseSlots: { out } });
});

test('null, or no places, takes those of a theme or of the house away; without any left there is no field for them', () => {
  const layout = chosenBefore();
  for (const slots of [null, {}]) {
    expect(setTheme(layout, 'glas', slots)).toEqual({ ...layout, themeSlots: { [OWN_THEME]: { out } } });
    const { themeSlots: _themes, ...withoutThemes } = layout;
    expect(setTheme(setTheme(layout, 'glas', slots), OWN_THEME, slots)).toEqual(withoutThemes);
    const { houseSlots: _house, ...withoutHouse } = layout;
    expect(setHouse(layout, slots)).toEqual(withoutHouse);
  }
});

test('taking the lamp of the house away leaves its other places, and the last one takes the field along', () => {
  const layout = chosenBefore();
  const { lamp: _lamp, ...others } = layout.houseSlots!;
  const less = setHouse(layout, others);
  expect([less.houseSlots, less.themeSlots === layout.themeSlots]).toEqual([{ solar: power }, true]);
  expect(Object.hasOwn(setHouse(less, {}), 'houseSlots')).toBe(false);
});

test('a name, a device, a theme or a number of places that cannot be kept changes nothing at all', () => {
  const layout = chosenBefore();
  const wrong: unknown[] = [
    { lamp, Wrong: out }, { lamp, name: out }, { lamp, measure_power: out }, JSON.parse('{"__proto__":{"deviceId":"out"}}'),
    { lamp: { deviceId: '' } }, { lamp: 'out' }, { lamp: null }, { lamp, solar: { deviceId: 'solar', capabilityId: 7 } }, [out], 'lamp',
    Object.fromEntries(Array.from({ length: VALUE_TEXT_LIMITS.slots + 1 }, (_, i) => [`p${i}`, out])),
  ];
  for (const slots of wrong as Slots[]) {
    expect([slots, setHouse(layout, slots) === layout]).toEqual([slots, true]);
    expect([slots, setTheme(layout, 'glas', slots) === layout]).toEqual([slots, true]);
  }
  for (const id of ['unknown', '', 'constructor', '__proto__', 't-short']) for (const slots of [{ out }, null]) expect([id, setTheme(layout, id, slots) === layout]).toEqual([id, true]);
  // the same again, and taking away what is not there, is no change
  expect(setHouse(layout, { ...layout.houseSlots })).toBe(layout);
  expect(setTheme(layout, 'glas', { lamp: { ...lamp } })).toBe(layout);
  // neither is another order of the places
  const turned = Object.fromEntries(Object.entries(layout.houseSlots!).reverse());
  expect(Object.keys(turned)).not.toEqual(Object.keys(layout.houseSlots!));
  expect(setHouse(layout, turned)).toBe(layout);
  const both = setTheme(layout, 'glas', { lamp, out });
  expect(setTheme(both, 'glas', { out, lamp })).toBe(both);
  expect(setTheme(layout, 'helder', null)).toBe(layout);
  const none = hubLayout([overview(null)]);
  expect([setHouse(none, null), setTheme(none, 'glas', {})].every((next) => next === none)).toBe(true);
  // what does not belong to a place is not kept
  expect(setHouse(layout, { lamp: { ...lamp, more: 1 } as SlotBinding }).houseSlots).toEqual({ lamp });
});

test('with as many themes as there can be, one more gets no places and the others keep theirs', () => {
  const themeSlots = Object.fromEntries(Array.from({ length: LIMITS_LOOKS.themes }, (_, i) => [`t-${String(i).padStart(16, '0')}`, { out }]));
  const layout = deepFreeze(hubLayout([overview(null)], { themeSlots }));
  expect(setTheme(layout, 'glas', { lamp })).toBe(layout);
  expect(Object.keys(setTheme(layout, 't-0000000000000003', { lamp }).themeSlots!)).toEqual(Object.keys(themeSlots));
});

test('choosing them does not make the overview an own one', () => {
  const edits: LayoutEdit[] = [{ type: 'set-theme-slots', themeId: 'glas', slots: { lamp } }, { type: 'set-house-slots', slots: { lamp } }];
  for (const edit of edits) expect(applyEdit(hubLayout([overview(null)]), edit).dashboards).toEqual([overview(null)]);
});

test('a lamp that is no longer on the hub takes only its own places along, and its name stays until then', () => {
  const layout = deepFreeze({ ...chosenBefore(), names: { lamp: 'Staande lamp', solar: 'Panelen' } });
  // the hub does not have the lamp any more: everything stays, with the name it had
  const away = reconcile(layout, hub(sensor('solar', 'Panelen'), sensor('out', 'Buiten')), 'nl');
  expect([away.gone, away.layout.themeSlots, away.layout.houseSlots]).toEqual([[], layout.themeSlots, layout.houseSlots]);
  expect(away.layout.names).toMatchObject({ lamp: 'Staande lamp', solar: 'Panelen', out: 'Buiten' });
  const next = applyEdit(away.layout, { type: 'forget-gone', refs: ['lamp'] });
  expect([next.themeSlots, next.houseSlots]).toEqual([{ [OWN_THEME]: { out } }, { solar: power }]);
  expect(Object.keys(next.names)).not.toContain('lamp');
  expect(next.names).toMatchObject({ solar: 'Panelen', out: 'Buiten' });
});

test('the places of a theme that was thrown away go; those of a theme that is only not known stay', () => {
  const layout = deepFreeze(withEveryText());
  // no themes loaded yet, or one that is still to come: nobody says that a theme is gone
  expect(withoutLostThemes(layout, [])).toBe(layout);
  expect(withoutLostThemes(layout, ['t-ffffffffffffffff'])).toBe(layout);
  expect(withoutLostThemes(hubLayout([overview(null)]), [OWN_THEME])).toEqual(hubLayout([overview(null)]));
  const { [OWN_THEME]: _gone, ...others } = layout.themeSlots!;
  const next = withoutLostThemes(layout, [OWN_THEME, 't-ffffffffffffffff']);
  expect(next).toEqual({ ...layout, themeSlots: others });
  expect([next.dashboards === layout.dashboards, next.houseSlots === layout.houseSlots]).toEqual([true, true]);
  expect(Object.hasOwn(withoutLostThemes(layout, Object.keys(layout.themeSlots!)), 'themeSlots')).toBe(false);
});
