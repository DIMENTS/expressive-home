import { expect, test } from 'vitest';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { fromHub, KNOWN_KINDS, withoutGestures, withoutIconFiles, withoutScreens } from '../../src/layout/keep-widgets';
import type { HubLayout, PanelCorner } from '../../src/layout/types';
import { withEveryGesture } from '../helpers/gestures';
import { withEveryIconFile } from '../helpers/icon-files';
import { board, hubLayout, overview, ownSection, sensorTile, tileIds, tileLayout } from '../helpers/layout';
import { listTile } from '../helpers/lists';
import { asOlderPage } from '../helpers/older-page';
import { album, backdrop, roomPhoto } from '../helpers/photos';
import { withEveryPopup } from '../helpers/popups';
import { BIG_NUMBER, ROUND_DIAL, withEveryTemplate } from '../helpers/templates';
import { withEveryText } from '../helpers/value-text';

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

test('a page of this version says it knows the weather, the energy, the calendar, the six widgets after it, a list, the new tiles of a house, the width on a phone, smart tiles, flexible layouts, cameras, texts with values, pop-ups, photos, own gestures, a choice of screens, templates and icons of the library', () => {
  expect(KNOWN_KINDS).toEqual(['widget', 'widget:weather', 'widget:energy', 'widget:calendar', 'widget:mood', 'widget:logic', 'widget:care', 'widget:people', 'widget:timeline', 'widget:chart', 'widget:list',
    'house:mower', 'house:fridge', 'house:cooking', 'house:humidity', 'house:camera', 'phone-size', 'smart', 'free-layout', 'value-text', 'popups', 'photo',
    'gestures', 'screens', 'templates', 'icon-file', 'panel-full', 'plan', 'places', 'pages']);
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

test('a page that does not know pop-ups keeps the tap, the collapsed section, the dashboard outside the bar and how a room opens; one that knows them can take them away', () => {
  const now = ['widget', 'widget:weather', 'widget:energy', 'widget:calendar', 'widget:mood', 'widget:logic', 'widget:care', 'widget:people', 'widget:timeline', 'widget:chart',
    'house:mower', 'house:fridge', 'house:cooking', 'house:humidity', 'house:camera', 'phone-size', 'smart', 'free-layout', 'value-text', 'popups'];
  const before = now.filter((kind) => kind !== 'value-text' && kind !== 'popups');
  const s = setup();
  /** What a page of now reads of what the hub answers. */
  const put = (base: number, layout: HubLayout, knows: string[]) => {
    const { doc } = s.shared.put(base, { layouts: { [ID]: layout }, sectionSeeds: {}, knows });
    return { ...doc, layouts: fromHub(doc.layouts) };
  };
  put(0, withEveryPopup(), now);
  // the same again without what it does not know changes nothing, so the revision stays
  expect(put(1, asOlderPage(withEveryPopup()), before)).toMatchObject({ revision: 1, layouts: { [ID]: withEveryPopup() } });
  // it moves a tile and gives the other dashboard a name
  const older = asOlderPage(withEveryPopup());
  const [, a, b] = older.dashboards[0]!.sections!;
  b!.tiles.push(a!.tiles.shift()!);
  older.dashboards[1]!.name = 'Los';
  const expected = withEveryPopup();
  expected.dashboards[0]!.sections![2]!.tiles.push(expected.dashboards[0]!.sections![1]!.tiles.shift()!);
  expected.dashboards[1]!.name = 'Los';
  expect(put(1, older, before)).toMatchObject({ revision: 2, layouts: { [ID]: expected } });
  // a page of now may take them away
  expect(put(2, older, now).layouts[ID]).toEqual(older);
});

test('a page of before that saves what it had makes no new version, whatever it does not know', () => {
  // everything at once: two kinds that such a page misses, on the same sections and dashboards
  const all = withEveryText();
  const [, section] = all.dashboards[1]!.sections!;
  Object.assign(section!, { span: 2, folded: true });
  Object.assign(section!.tiles[1]!, { tap: { do: 'popup', zoneId: 'z-1' }, limits: { measure_temperature: { warn: { above: 25 } } } });
  Object.assign(all.dashboards[1]!, { inBar: false });
  Object.assign(all, { roomsOpen: 'popup' });
  const s = setup();
  const stored = s.shared.put(0, { layouts: { [ID]: all }, sectionSeeds: {}, knows: ['widget', 'phone-size', 'smart', 'free-layout', 'value-text', 'popups'] });
  expect(fromHub(stored.doc.layouts)[ID]).toEqual(all);
  const again = s.shared.put(1, { layouts: { [ID]: asOlderPage(all) }, sectionSeeds: {}, knows: ['widget', 'phone-size', 'smart', 'free-layout'] });
  expect(fromHub(again.doc.layouts)[ID]).toEqual(all);
  expect(again.doc.revision).toBe(1);
});

test('a page of before that moves a tile keeps what holding and a double tap do and on which screens it belongs; a tile it took away leaves nothing', () => {
  const now = [...KNOWN_KINDS];
  const before = now.filter((kind) => kind !== 'gestures' && kind !== 'screens');
  const s = setup();
  const put = (base: number, layout: HubLayout, knows: string[]) => {
    const { doc } = s.shared.put(base, { layouts: { [ID]: layout }, sectionSeeds: {}, knows });
    return { ...doc, layouts: fromHub(doc.layouts) };
  };
  put(0, withEveryGesture(), now);
  const older = withoutScreens(withoutGestures({ [ID]: withEveryGesture() }))[ID]!;
  expect(put(1, older, before)).toMatchObject({ revision: 1, layouts: { [ID]: withEveryGesture() } });
  const change = (layout: HubLayout): HubLayout => {
    const next = structuredClone(layout);
    const [, a, b] = next.dashboards[0]!.sections!;
    b!.tiles.push(a!.tiles.shift()!);
    a!.tiles.shift();
    return next;
  };
  const kept = put(1, change(older), before);
  expect(kept).toMatchObject({ revision: 2, layouts: { [ID]: change(withEveryGesture()) } });
  expect(JSON.stringify(kept)).not.toContain('t-2');
  // a page of now that leaves a hold out takes it away
  const without = change(withEveryGesture());
  delete without.dashboards[0]!.sections![2]!.tiles.find((tile) => tile.id === 't-1')!.hold;
  expect(put(2, without, now).layouts[ID]).toEqual(without);
});

test('two pages at the same time: a page of before that changes something else leaves every template, also one that was chosen meanwhile', () => {
  const now = [...KNOWN_KINDS];
  const before = now.filter((kind) => kind !== 'templates');
  const s = setup();
  const put = (base: number, layout: HubLayout, knows: string[]) => {
    const { ok, doc } = s.shared.put(base, { layouts: { [ID]: layout }, sectionSeeds: {}, knows });
    return { ok, revision: doc.revision, layout: fromHub(doc.layouts)[ID]! };
  };
  put(0, withEveryTemplate(), now);
  // both of them have the first version; the page of now is first, with another template and without one
  const chosen = withEveryTemplate();
  const [first, second] = chosen.dashboards[0]!.sections![0]!.tiles;
  first!.template = { use: BIG_NUMBER, slots: { inside: { deviceId: 'in' } } };
  delete second!.template;
  chosen.names['in'] = 'Binnen';
  expect(put(1, chosen, now)).toEqual({ ok: true, revision: 2, layout: chosen });
  const change = (layout: HubLayout): HubLayout => {
    const next = structuredClone(layout);
    next.dashboards[0]!.sections![0]!.tiles[1]!.label = 'Slaapkamer';
    return next;
  };
  // the page of before comes too late, and does its change again on what there is now
  const late = put(1, change(asOlderPage(withEveryTemplate())), before);
  expect(late).toEqual({ ok: false, revision: 2, layout: chosen });
  expect(put(2, change(asOlderPage(late.layout)), before)).toEqual({ ok: true, revision: 3, layout: change(chosen) });
  // a tile it throws away takes its template along, and one it makes another kind of too
  const next = change(asOlderPage(chosen));
  next.dashboards[0]!.sections![0]!.tiles.splice(0, 2);
  next.dashboards[0]!.sections![0]!.tiles[0] = sensorTile('t-3', 'd3');
  const { layout } = put(3, next, before);
  expect(layout.dashboards[0]!.sections![0]!.tiles).toEqual([sensorTile('t-3', 'd3'), chosen.dashboards[0]!.sections![0]!.tiles[3]]);
  // and what a page of now leaves out is gone
  const without = structuredClone(layout);
  delete without.dashboards[0]!.sections![0]!.tiles[1]!.template;
  expect(put(4, without, now).layout).toEqual(without);
});

test('a page of before keeps the icon of the library on a tile, unless it chose another icon or took the tile away', () => {
  const now = [...KNOWN_KINDS];
  const before = now.filter((kind) => kind !== 'icon-file');
  const s = setup();
  const put = (base: number, layout: HubLayout, knows: string[]) => {
    const { doc } = s.shared.put(base, { layouts: { [ID]: layout }, sectionSeeds: {}, knows });
    return { ...doc, layouts: fromHub(doc.layouts) };
  };
  put(0, withEveryIconFile(), now);
  expect(put(1, asOlderPage(withEveryIconFile()), ['widget'])).toMatchObject({ revision: 1, layouts: { [ID]: withEveryIconFile() } });
  const older = withoutIconFiles({ [ID]: withEveryIconFile() })[ID]!;
  const change = (layout: HubLayout): HubLayout => {
    const next = structuredClone(layout);
    const { tiles } = next.dashboards[0]!.sections![0]!;
    Object.assign(tiles[0]!, { icon: 'bolt' });
    tiles.splice(1, 1);
    next.dashboards[1]!.name = 'Warm';
    return next;
  };
  const expected = change(withEveryIconFile());
  delete expected.dashboards[0]!.sections![0]!.tiles[0]!.iconFile;
  expect(put(1, change(older), before)).toMatchObject({ revision: 2, layouts: { [ID]: expected } });
  expect(JSON.stringify(s.shared.get())).not.toContain('asset:plant');
  // and what is stored is what comes back at the next start
  expect(fromHub(s.again().get().layouts)).toEqual({ [ID]: expected });
});

/** A panel over the whole screen, with the button in the corner that is said, or in the usual one. */
const fullPanel = (corner?: PanelCorner, hideHeader = false): HubLayout => hubLayout([overview(null), board('d-p', [ownSection('own:panel:d-p', [sensorTile('t-1', 'd1')])], {
  arrangement: { kind: 'panel', ...(hideHeader ? { hideHeader } : {}), full: true, ...(corner ? { corner } : {}) },
})]);

test('a page of before keeps that a panel takes the whole screen, a page of now can take that away', () => {
  const now = [...KNOWN_KINDS];
  const before = now.filter((kind) => kind !== 'panel-full');
  const s = setup();
  const put = (base: number, layout: HubLayout, knows: string[]) => {
    const { doc } = s.shared.put(base, structuredClone({ layouts: { [ID]: layout }, sectionSeeds: {}, knows }));
    return { revision: doc.revision, layout: fromHub(doc.layouts)[ID]! };
  };
  put(0, fullPanel('tl', true), now);
  // left out or sent along unread: nothing changes, so there is no new version; also from a page that knows no panel at all
  for (const [layout, knows] of [[asOlderPage(fullPanel('tl', true)), before], [fullPanel('tl', true), before], [asOlderPage(fullPanel('tl', true)), ['widget']]] as const) {
    expect(put(1, layout, [...knows])).toEqual({ revision: 1, layout: fullPanel('tl', true) });
  }
  // what such a page sends along of before a change by another page says nothing
  put(1, fullPanel('bl', true), now);
  expect(put(2, fullPanel('tl', true), before)).toEqual({ revision: 2, layout: fullPanel('bl', true) });
  // the header is one it knows
  expect(put(2, asOlderPage(fullPanel('bl')), before)).toEqual({ revision: 3, layout: fullPanel('bl') });
  expect(put(3, fullPanel(), now)).toEqual({ revision: 4, layout: fullPanel() });
  expect(put(4, asOlderPage(fullPanel()), now)).toEqual({ revision: 5, layout: asOlderPage(fullPanel()) });
  expect(put(5, asOlderPage(fullPanel()), before)).toEqual({ revision: 5, layout: asOlderPage(fullPanel()) });
});

// ----- back to an app of before, and later on again -----

// The hub keeps beside the layouts a copy of them while they hold what an app of before does not know: such an app reads
// the same layouts, leaves those things out, and saves that again at its first change.

/** A layout with lists, photos, albums, pop-ups, texts with values, own gestures, a choice of screens, templates and icons of the library, all at once. */
function withEverything(): HubLayout {
  const all = withEveryText();
  const [first, second] = all.dashboards;
  const own = second!.sections![1]!;
  Object.assign(first!, { backdrop: backdrop('avondmeer') });
  Object.assign(second!, { inBar: false, backdrop: backdrop('duinen') });
  Object.assign(own, { folded: true, backdrop: backdrop('tuin') });
  Object.assign(own, { screens: ['phone', 'wall'] });
  own.tiles.splice(1, 1, listTile('t-list', undefined, undefined, { rows: 3 }), sensorTile('t-1', 'd1', 'measure_temperature', { tap: { do: 'popup', zoneId: 'z-1' }, photo: 'asset:hanglamp', template: { use: ROUND_DIAL, slots: { outside: { deviceId: 'out' } } } }), sensorTile('t-2', 'd2', 'measure_temperature', { hold: { do: 'self' }, double: { do: 'rooms' }, screens: ['wall'], template: { use: false } }), sensorTile('t-3', 'd3', 'measure_temperature', { icon: 'park', iconFile: { file: 'asset:kachel', colours: true } }));
  second!.sections!.push(ownSection('own:b', [listTile('t-same')]));
  return { ...all, names: { d1: 'Een', greets: 'Buiten', out: 'Tuin' }, roomsOpen: 'popup', backdrop: backdrop('strand'), roomPhotos: { 'z-1': roomPhoto('keuken') }, albums: [album('a-1', 'Zomer', 'zee')] };
}

/** The settings of the hub, which outlive every app that runs on it. */
function hub(stored?: unknown) {
  const settings = new Map<string, string>(stored === undefined ? [] : [['layouts', JSON.stringify(stored)]]);
  const writes: string[] = [];
  const read = (key: string): unknown => (settings.has(key) ? JSON.parse(settings.get(key)!) : undefined);
  const write = (key: string, value: unknown): void => {
    writes.push(value === null ? `${key} gone` : key);
    if (value === null) settings.delete(key);
    else settings.set(key, JSON.stringify(value));
  };
  /** The app of now. */
  const start = () => createSharedLayouts({ load: () => read('layouts'), save: (doc) => write('layouts', doc), kept: { load: () => read('copy'), save: (doc) => write('copy', doc) } });
  return {
    settings, writes, start,
    stored: () => read('layouts') as { revision: number; layouts: Record<string, HubLayout> },
    /** A page of now saves this layout on the app of now. */
    save(layout: HubLayout): void {
      const shared = start();
      shared.put(shared.get().revision, structuredClone({ layouts: { [ID]: layout }, sectionSeeds: { 'type:lights': '#a6422a' }, knows: KNOWN_KINDS }));
    },
    now: (): HubLayout => fromHub(start().get().layouts)[ID]!,
    /** An app of before, at a change of its own. */
    older(change: (layout: HubLayout) => void = () => {}): void {
      const doc = read('layouts') as { revision: number; layouts: Record<string, HubLayout> };
      const layout = asOlderPage(doc.layouts[ID]!);
      change(layout);
      settings.set('layouts', JSON.stringify({ ...doc, revision: doc.revision + 1, layouts: { [ID]: layout } }));
    },
  };
}

test('what an app of before left out of the layouts is back at the next start, with a higher number, saved once', () => {
  const bed = hub();
  bed.save(withEverything());
  expect(bed.now()).toEqual(withEverything());
  bed.older();
  const before = bed.stored();
  expect(JSON.stringify(before)).not.toMatch(/asset:|"list"|popup|greeting|houseSlots|"hold"|"double"|"screens"|"template"|"iconFile"/);
  bed.writes.length = 0;
  const shared = bed.start();
  expect(shared.get()).toMatchObject({ revision: before.revision + 1, sectionSeeds: { 'type:lights': '#a6422a' } });
  expect(fromHub(shared.get().layouts)).toEqual({ [ID]: withEverything() });
  expect(bed.writes).toEqual(['copy', 'layouts']);
  expect(bed.stored()).toEqual({ revision: before.revision + 1, layouts: { [ID]: withEverything() }, sectionSeeds: { 'type:lights': '#a6422a' } });
  // and at the start after it nothing is new
  expect([bed.start().get().revision, bed.now(), bed.writes]).toEqual([before.revision + 1, withEverything(), ['copy', 'layouts']]);
});

test('a panel takes the whole screen again after an app of before, as long as it still is a panel', () => {
  const bed = hub();
  bed.save(fullPanel('tl', true));
  bed.older();
  expect(JSON.stringify(bed.stored())).not.toMatch(/"full"|"corner"/);
  expect(bed.now()).toEqual(fullPanel('tl', true));
  bed.older((layout) => { layout.dashboards[1]!.arrangement = { kind: 'panel' }; });
  expect(bed.now()).toEqual(fullPanel('tl'));
  bed.older((layout) => { layout.dashboards[1]!.arrangement = { kind: 'grid', columns: 2 }; });
  expect(bed.now()).toEqual({ ...fullPanel(), dashboards: [overview(null), { ...fullPanel().dashboards[1]!, arrangement: { kind: 'grid', columns: 2 } }] });
});

test('what was taken away, moved or chosen on the app of before stays so', () => {
  const bed = hub();
  bed.save(withEverything());
  bed.older((layout) => {
    const [, own, other] = layout.dashboards[1]!.sections!;
    // the note goes, one tile moves to the other section, and the photo makes room for an icon
    own!.tiles.shift();
    other!.tiles.push(own!.tiles.pop()!, own!.tiles.pop()!);
    own!.tiles[0]!.icon = 'bolt';
    own!.name = 'Lampen';
    layout.dashboards.push(board('d-new', [], { name: 'Van toen' }));
  });
  const now = bed.now();
  expect([tileIds(now, 'd-1', 'own:a'), tileIds(now, 'd-1', 'own:b')]).toEqual([['t-1', 't-list'], ['t-same', 't-3', 't-2']]);
  const own = now.dashboards[1]!.sections![1]!;
  expect(own.tiles[0]).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { icon: 'bolt', tap: { do: 'popup', zoneId: 'z-1' }, template: { use: ROUND_DIAL, slots: { outside: { deviceId: 'out' } } } }));
  expect(own).toMatchObject({ name: 'Lampen', folded: true, backdrop: backdrop('tuin'), screens: ['phone', 'wall'] });
  // the tiles that moved to the other section took their gestures, their icon and their plain look along
  expect(now.dashboards[1]!.sections![2]!.tiles[1]).toEqual(sensorTile('t-3', 'd3', 'measure_temperature', { icon: 'park', iconFile: { file: 'asset:kachel', colours: true } }));
  expect(now.dashboards[1]!.sections![2]!.tiles[2]).toEqual(sensorTile('t-2', 'd2', 'measure_temperature', { hold: { do: 'self' }, double: { do: 'rooms' }, screens: ['wall'], template: { use: false } }));
  expect(own).not.toHaveProperty('title');
  expect(now.dashboards[2]).toEqual(board('d-new', [], { name: 'Van toen' }));
  // a whole section and dashboard take what they had along, also at the next start
  bed.older((layout) => { layout.dashboards[1]!.sections!.pop(); layout.dashboards.pop(); });
  expect(bed.now().dashboards.map((d) => [d.id, (d.sections ?? []).map((s) => s.id)])).toEqual([['overview', []], ['d-1', ['hero:d-1', 'own:a']]]);
});

test('what a page of now took away does not come back after an app of before', () => {
  const bed = hub();
  bed.save(withEverything());
  const { albums: _albums, houseSlots: _slots, ...fewer } = withEverything();
  fewer.dashboards[1]!.sections!.pop();
  delete fewer.dashboards[1]!.sections![1]!.tiles.find((tile) => tile.id === 't-1')!.photo;
  bed.save(fewer);
  bed.older();
  expect(bed.now()).toEqual(fewer);
  // and once nothing new is left there is no copy to bring anything back
  bed.save(asOlderPage(fewer));
  expect([...bed.settings.keys()]).toEqual(['layouts']);
  bed.older();
  expect(bed.now()).toEqual(asOlderPage(fewer));
});

test('a layout without anything new writes no copy, and an old copy goes', () => {
  const plain = (name: string): HubLayout => layouts(name)[ID]!;
  const bed = hub({ revision: 4, layouts: layouts('Buiten'), sectionSeeds: {} });
  expect([bed.now(), bed.writes]).toEqual([plain('Buiten'), []]);
  bed.save(plain('Tuin'));
  expect(bed.writes).toEqual(['layouts']);
  bed.save(withEverything());
  bed.save(plain('Tuin'));
  bed.save(plain('Buiten'));
  expect(bed.writes).toEqual(['layouts', 'copy', 'layouts', 'copy gone', 'layouts', 'layouts']);
  expect([...bed.settings.keys()]).toEqual(['layouts']);
});

test('a copy that cannot be read, or is of another house, changes nothing', () => {
  const doc = { revision: 4, layouts: layouts('Buiten'), sectionSeeds: {} };
  for (const wrong of ['x', 5, null, [], {}, { [ID]: 'x' }, { ['a'.repeat(24)]: withEverything() }]) {
    const saved: unknown[] = [];
    const shared = createSharedLayouts({ load: () => doc, save: (next) => { saved.push(next); }, kept: { load: () => wrong, save: (next) => { saved.push(next); } } });
    expect([wrong, shared.get(), saved]).toEqual([wrong, doc, []]);
  }
});

test('where no copy can be kept everything is as before', () => {
  const saved: unknown[] = [];
  const shared = createSharedLayouts({ load: () => ({ revision: 4, layouts: layouts('Buiten'), sectionSeeds: {} }), save: (doc) => { saved.push(structuredClone(doc)); } });
  expect(saved).toEqual([]);
  shared.put(4, structuredClone({ layouts: { [ID]: withEverything() }, sectionSeeds: {}, knows: KNOWN_KINDS }));
  expect(saved).toEqual([{ revision: 5, layouts: { [ID]: withEverything() }, sectionSeeds: {} }]);
});
