import { expect, test } from 'vitest';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { board, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';

const ID = '5f2a00000000000000000c81';
const layouts = (name: string) => ({ [ID]: hubLayout([overview([ownSection('own:a', [sensorTile('t-1', 'device-13')])]), board('d-1', [], { name })]) });

function setup(stored: unknown = undefined) {
  let kept: unknown = stored;
  const shared = createSharedLayouts({ load: () => kept, save: (doc) => { kept = structuredClone(doc); } });
  return { shared, kept: () => kept, again: () => createSharedLayouts({ load: () => kept, save: () => {} }) };
}

test('it starts empty, and keeps what is put', () => {
  const s = setup();
  expect(s.shared.get()).toEqual({ revision: 0, layouts: {}, sectionSeeds: {} });
  const put = s.shared.put(0, { layouts: layouts('Buiten'), sectionSeeds: { 'type:lights': '#a6422a' } });
  expect(put).toMatchObject({ ok: true, doc: { revision: 1, layouts: layouts('Buiten'), sectionSeeds: { 'type:lights': '#a6422a' } } });
  expect(s.again().get()).toEqual(s.shared.get());
});

test('what is based on an older revision is refused, with what there is now', () => {
  const s = setup();
  s.shared.put(0, { layouts: layouts('Buiten'), sectionSeeds: {} });
  const late = s.shared.put(0, { layouts: layouts('Energie'), sectionSeeds: {} });
  expect(late).toMatchObject({ ok: false, doc: { revision: 1, layouts: layouts('Buiten') } });
  expect(s.shared.put(1, { layouts: layouts('Energie'), sectionSeeds: {} })).toMatchObject({ ok: true, doc: { revision: 2 } });
});

test('whoever listens hears of a new revision; the same again is none', () => {
  const s = setup();
  const heard: number[] = [];
  const stop = s.shared.subscribe((revision) => heard.push(revision));
  s.shared.put(0, { layouts: layouts('Buiten'), sectionSeeds: {} });
  expect(s.shared.put(1, { layouts: layouts('Buiten'), sectionSeeds: {} })).toMatchObject({ ok: true, doc: { revision: 1 } });
  stop();
  s.shared.put(1, { layouts: layouts('Energie'), sectionSeeds: {} });
  expect(heard).toEqual([1]);
});

test('what is put or was kept goes through the same checks as the storage of a browser', () => {
  const s = setup({ revision: 'x', layouts: { [ID]: { dashboards: [{ id: 'overview', sections: 'x' }] }, nonsense: 5 }, sectionSeeds: { __proto__: '#000000', 'type:water': 'blauw' } });
  expect(s.shared.get()).toMatchObject({ revision: 0, sectionSeeds: {} });
  expect(Object.keys(s.shared.get().layouts)).toEqual([ID]);
  const put = s.shared.put(0, { layouts: { [ID]: { dashboards: [{ id: 'overview', name: null, icon: null, sections: [{ id: 'own:a', kind: 'bom' }, { id: 'own:b', kind: 'own', column: 'left', name: '<b>x</b>', icon: null, tiles: [] }] }] } }, sectionSeeds: { 'type:lights': '#a6422a', x: '#000000' } });
  expect(put.doc.sectionSeeds).toEqual({ 'type:lights': '#a6422a' });
  expect(put.doc.layouts[ID]!.dashboards[0]!.sections!.map((x) => x.id)).toEqual(['own:b']);
  expect(s.shared.put(1, 'rubbish').doc.layouts).toEqual({});
});

// ----- a page that does not know widgets -----

const widgetTile = (id: string) => tileLayout({ kind: 'widget', id, size: 'single', widget: 'clock', settings: {} });
const withWidgets = () => ({ [ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'device-13'), widgetTile('w-1'), sensorTile('t-2', 'device-14'), widgetTile('w-2')])])]) });
const withoutWidgets = (name = 'Oud') => ({ [ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-2', 'device-14'), sensorTile('t-1', 'device-13')])], { name })]) });
const tilesOn = (doc: { layouts: Record<string, { dashboards: { sections: { tiles: { id: string }[] }[] | null }[] }> }) =>
  doc.layouts[ID]!.dashboards[1]!.sections![0]!.tiles.map((tile) => tile.id);

test('a page that does not say it knows widgets cannot drop them: they stay where they were', () => {
  const s = setup();
  s.shared.put(0, { layouts: withWidgets(), sectionSeeds: {}, knows: ['widget'] });
  const old = s.shared.put(1, { layouts: withoutWidgets(), sectionSeeds: {} });
  expect(old.ok).toBe(true);
  expect(tilesOn(old.doc)).toEqual(['t-2', 'w-1', 't-1', 'w-2']);
  expect(old.doc.layouts[ID]!.dashboards[1]!.name).toBe('Oud');
});

test('a page that knows widgets may remove them', () => {
  const s = setup();
  s.shared.put(0, { layouts: withWidgets(), sectionSeeds: {}, knows: ['widget'] });
  const removed = s.shared.put(1, { layouts: withoutWidgets(), sectionSeeds: {}, knows: ['widget'] });
  expect(tilesOn(removed.doc)).toEqual(['t-2', 't-1']);
});

test('a widget of a section that an old page removed goes with it', () => {
  const s = setup();
  s.shared.put(0, { layouts: withWidgets(), sectionSeeds: {}, knows: ['widget'] });
  const gone = s.shared.put(1, { layouts: { [ID]: hubLayout([overview(null), board('d-1', [])]) }, sectionSeeds: {} });
  expect(gone.doc.layouts[ID]!.dashboards[1]!.sections).toEqual([]);
});

test('a page that knows widgets but not the weather or the energy cannot drop those; one that knows them can', () => {
  const s = setup();
  const named = (id: string, widget: string) => tileLayout({ kind: 'widget', id, size: 'wide', widget, settings: {} });
  const all = () => ({ [ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'device-13'), named('w-1', 'weather'), named('w-2', 'clock'), named('w-3', 'energy')])])]) });
  const none = () => ({ [ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'device-13')])])]) });
  s.shared.put(0, { layouts: all(), sectionSeeds: {}, knows: ['widget', 'widget:weather', 'widget:energy'] });
  const older = s.shared.put(1, { layouts: none(), sectionSeeds: {}, knows: ['widget'] });
  expect(tilesOn(older.doc)).toEqual(['t-1', 'w-1', 'w-3']);
  const newer = s.shared.put(2, { layouts: none(), sectionSeeds: {}, knows: ['widget', 'widget:weather', 'widget:energy'] });
  expect(tilesOn(newer.doc)).toEqual(['t-1']);
});

test('a page of this version says it knows the weather, the energy, the calendar, the six widgets after it, the new tiles of a house, the width on a phone, smart tiles, flexible layouts and cameras', async () => {
  const { KNOWN_KINDS } = await import('../../src/layout/keep-widgets');
  expect(KNOWN_KINDS).toEqual(['widget', 'widget:weather', 'widget:energy', 'widget:calendar', 'widget:mood', 'widget:logic', 'widget:care', 'widget:people', 'widget:timeline', 'widget:chart',
    'house:mower', 'house:fridge', 'house:cooking', 'house:humidity', 'house:camera', 'phone-size', 'smart', 'free-layout']);
});

test('a page that does not know moods, Logic, maintenance, who is home, the timeline or the chart cannot drop them; one that knows them can', () => {
  const s = setup();
  const six = ['mood', 'logic', 'care', 'people', 'timeline', 'chart'];
  const widget = (name: string) => tileLayout({ kind: 'widget', id: `w-${name}`, size: 'wide', widget: name, settings: { ids: 'a,b' } });
  const all = () => ({ [ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'device-13'), ...six.map(widget)])])]) });
  const none = () => ({ [ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'device-13')])])]) });
  const before = ['widget', 'widget:weather', 'widget:energy', 'widget:calendar', 'house:mower', 'house:fridge', 'house:cooking', 'house:humidity', 'phone-size', 'smart'];
  const now = [...before, ...six.map((name) => `widget:${name}`)];
  s.shared.put(0, { layouts: all(), sectionSeeds: {}, knows: now });
  // a page of the version with the smart tiles: it never showed these six, so it cannot have taken them away
  const older = s.shared.put(1, { layouts: none(), sectionSeeds: {}, knows: before });
  expect(tilesOn(older.doc)).toEqual(['t-1', ...six.map((name) => `w-${name}`)]);
  expect(older.doc.layouts[ID]!.dashboards[1]!.sections![0]!.tiles[1]!.spec).toMatchObject({ widget: 'mood', settings: { ids: 'a,b' } });
  // nothing changed, so the revision stays
  expect(older.doc.revision).toBe(1);
  // a page that knows only some of them may drop just those
  const some = s.shared.put(1, { layouts: none(), sectionSeeds: {}, knows: [...before, 'widget:mood', 'widget:chart'] });
  expect(some.ok).toBe(true);
  expect(tilesOn(some.doc)).toEqual(['t-1', 'w-logic', 'w-care', 'w-people', 'w-timeline']);
  const newer = s.shared.put(2, { layouts: none(), sectionSeeds: {}, knows: now });
  expect(tilesOn(newer.doc)).toEqual(['t-1']);
});

test('a page that does not know conditions, an own tap and limits keeps them, also of a tile it moved; what it removed stays removed', () => {
  const ref = (deviceId: string, capabilityId: string) => ({ deviceId, capabilityId });
  const window = [{ value: ref('raam', 'alarm_contact'), is: true }];
  const power = { measure_power: { warn: { above: 2000 } } };
  const now = ['widget', 'widget:weather', 'widget:energy', 'widget:calendar', 'house:mower', 'house:fridge', 'house:cooking', 'house:humidity', 'phone-size', 'smart'];
  const before = ['widget', 'widget:weather', 'widget:energy', 'widget:calendar', 'house:mower', 'house:fridge', 'house:cooking', 'house:humidity', 'phone-size'];
  const names = { 'device-13': 'Meter', raam: 'Raam', 'raam/alarm_contact': 'Contact' };
  const stored = { [ID]: hubLayout([overview(null), board('d-1', [
    ownSection('own:a', [
      sensorTile('t-1', 'device-13', 'measure_power', { show: window, tap: { do: 'rooms' }, limits: power }),
      sensorTile('t-2', 'device-13', 'measure_power', { show: window, limits: power }),
      sensorTile('t-3', 'device-13', 'measure_power', { show: window }),
    ], { show: window }),
    ownSection('own:b', []),
  ])], { known: ['device-13', 'raam'], names }) };
  const s = setup();
  s.shared.put(0, { layouts: stored, sectionSeeds: {}, knows: now });
  // an old wall tablet: it moved t-1, showed another value on t-2, removed t-3 and forgot the names of the condition
  const old = { [ID]: hubLayout([overview(null), board('d-1', [
    ownSection('own:a', [sensorTile('t-2', 'device-13', 'measure_temperature')]),
    ownSection('own:b', [sensorTile('t-1', 'device-13', 'measure_power')]),
  ])], { known: ['device-13', 'raam'], names: { 'device-13': 'Meter', raam: 'Raam' } }) };
  const put = s.shared.put(1, { layouts: old, sectionSeeds: {}, knows: before });
  const [a, b] = put.doc.layouts[ID]!.dashboards[1]!.sections!;
  expect(a!.show).toEqual(window);
  expect(a!.tiles).toEqual([sensorTile('t-2', 'device-13', 'measure_temperature', { show: window })]);
  expect(b!.tiles).toEqual([sensorTile('t-1', 'device-13', 'measure_power', { show: window, tap: { do: 'rooms' }, limits: power })]);
  expect(put.doc.layouts[ID]!.names).toEqual(names);
  // the same again changes nothing
  expect(s.shared.put(2, { layouts: old, sectionSeeds: {}, knows: before }).doc.revision).toBe(2);
  // a page of now may take them away
  const taken = s.shared.put(2, { layouts: old, sectionSeeds: {}, knows: now });
  expect(JSON.stringify(taken.doc.layouts)).not.toMatch(/"show"|"tap"|"limits"/);
});

test('a page that does not know the new tiles of a house, or the calendar, cannot drop them; one that knows them can', () => {
  const s = setup();
  const house = (id: string, kind: string) => tileLayout({ kind, id, deviceId: `d-${id}`, size: 'single' } as never);
  const calendar = tileLayout({ kind: 'widget', id: 'w-1', size: 'wide', widget: 'calendar', settings: {} });
  const all = () => ({ [ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'device-13'), house('m-1', 'mower'), calendar, house('o-1', 'cooking'), house('v-1', 'vacuum')])])]) });
  const none = () => ({ [ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'device-13')])])]) });
  const now = ['widget', 'widget:weather', 'widget:energy', 'widget:calendar', 'house:mower', 'house:fridge', 'house:cooking', 'house:humidity'];
  s.shared.put(0, { layouts: all(), sectionSeeds: {}, knows: now });
  // a page of before knew the vacuum cleaner: that one it may drop
  const older = s.shared.put(1, { layouts: none(), sectionSeeds: {}, knows: ['widget', 'widget:weather', 'widget:energy'] });
  expect(tilesOn(older.doc)).toEqual(['t-1', 'm-1', 'w-1', 'o-1']);
  const newer = s.shared.put(2, { layouts: none(), sectionSeeds: {}, knows: now });
  expect(tilesOn(newer.doc)).toEqual(['t-1']);
});

test('a page that does not know the width on a phone and sets the Overzicht back to automatic keeps the widths beside it', () => {
  const lamp = (id: string, partial = {}) => tileLayout({ kind: 'light', id, deviceId: 'd-' + id, size: 'wide', onoffCapabilityId: null, dimCapabilityId: 'dim' }, partial);
  const knows = ['widget', 'widget:weather', 'widget:energy', 'widget:calendar', 'house:mower', 'house:fridge', 'house:cooking', 'house:humidity'];
  const s = setup();
  s.shared.put(0, { layouts: { [ID]: hubLayout([board('overview', [ownSection('own:a', [lamp('d1:light', { phoneSize: 'wide' }), lamp('d2:light')])])]) }, sectionSeeds: {}, knows: [...knows, 'phone-size'] });
  const put = s.shared.put(1, { layouts: { [ID]: hubLayout([overview(null)]) }, sectionSeeds: {}, knows });
  expect(put.doc.layouts[ID]!.dashboards[0]).toMatchObject({ sections: null, phoneSizes: { 'd1:light': 'wide' } });
});

test('a page that does not know the width on a phone keeps it, also of a tile it moved; a size it changed is the width on a phone too', () => {
  const lamp = (id: string, partial = {}) => tileLayout({ kind: 'light', id, deviceId: 'd-' + id, size: 'wide', onoffCapabilityId: null, dimCapabilityId: 'dim' }, partial);
  const stored = { [ID]: hubLayout([
    board('overview', null, { phoneSizes: { 'd1:light': 'wide' } }),
    board('d-1', [ownSection('own:a', [lamp('t-1', { phoneSize: 'wide' }), sensorTile('t-2', 'device-13', 'measure_power', { size: 'wide', phoneSize: 'wide' }), lamp('t-3')]), ownSection('own:b', [])]),
  ]) };
  const s = setup();
  s.shared.put(0, { layouts: stored, sectionSeeds: {}, knows: ['widget', 'widget:weather', 'widget:energy', 'widget:calendar', 'house:mower', 'house:fridge', 'house:cooking', 'house:humidity', 'phone-size'] });
  // an old wall tablet: no phone widths at all; it moved t-1, made t-2 single and t-3 single, and left the rest
  const old = { [ID]: hubLayout([
    overview(null),
    board('d-1', [ownSection('own:a', [sensorTile('t-2', 'device-13', 'measure_power', { size: 'single' }), lamp('t-3', { size: 'single' })]), ownSection('own:b', [lamp('t-1')])]),
  ]) };
  const put = s.shared.put(1, { layouts: old, sectionSeeds: {}, knows: ['widget', 'widget:weather', 'widget:energy', 'widget:calendar', 'house:mower', 'house:fridge', 'house:cooking', 'house:humidity'] });
  const tiles = put.doc.layouts[ID]!.dashboards[1]!.sections!.flatMap((section) => section.tiles);
  expect(tiles.map((tile) => [tile.id, tile.phoneSize])).toEqual([['t-2', 'single'], ['t-3', 'single'], ['t-1', 'wide']]);
  expect(put.doc.layouts[ID]!.dashboards[0]!.phoneSizes).toEqual({ 'd1:light': 'wide' });
  // a page of now may take them away
  const now = s.shared.put(2, { layouts: old, sectionSeeds: {}, knows: ['widget', 'widget:weather', 'widget:energy', 'widget:calendar', 'house:mower', 'house:fridge', 'house:cooking', 'house:humidity', 'phone-size'] });
  expect(now.doc.layouts[ID]!.dashboards[1]!.sections!.flatMap((section) => section.tiles).some((tile) => tile.phoneSize !== undefined)).toBe(false);
  expect(now.doc.layouts[ID]!.dashboards[0]).not.toHaveProperty('phoneSizes');
});
