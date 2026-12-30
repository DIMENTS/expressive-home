import { expect, test } from 'vitest';
import { generateDashboard } from '../../src/dashboard/generate';
import { heroDeviceIds, pickHero } from '../../src/dashboard/hero';
import { boardFromDashboard, boardFromLayout, greetingOf, heroFromChoice, shownColumns, type Block, type BoardView } from '../../src/layout/board';
import { freezeOverview } from '../../src/layout/freeze';
import { defaultHubLayout, roomBoardId, ROOMS_ID, type BoardArrangement, type HeroChoice, type TileLayout } from '../../src/layout/types';
import { createTranslate, t } from '../../src/i18n';
import { heroView } from '../../src/ui/model/hero-view';
import { climate, dimLamp, dish, plainLamp, plug, tank } from '../dashboard/samples';
import { cap, device, snapshot } from '../helpers/build';
import { camper } from '../helpers/camper';
import { board, flowTile, heroSection, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';
import { backdrop } from '../helpers/photos';
import { noteTile } from '../helpers/value-text';

const ids = (blocks: Block[]) => blocks.map((b) => (b.type === 'hero' ? b.id : b.section.id));
const section = (view: BoardView, id: string) => {
  const block = [...view.left, ...view.right].find((b) => b.type === 'section' && b.section.id === id);
  if (block?.type !== 'section') throw new Error(`no section ${id}`);
  return block.section;
};
const hub = (...devices: Parameters<typeof snapshot>[0]) => snapshot(devices, { scopes: ['homey'] });
const ref = (deviceId: string, capabilityId: string) => ({ deviceId, capabilityId });

test('the automatic camper board has the hero and three sections left, the rest right', () => {
  const view = boardFromDashboard(camper().dashboard, 'overview');
  expect(view.id).toBe('overview');
  expect(ids(view.left)).toEqual(['hero:main', 'type:lights', 'type:switches']);
  expect(ids(view.right)).toEqual(['type:climate', 'type:water', 'type:security', 'type:other', 'type:flows']);
});

test('freezing the camper gives the same board as the automatic one', () => {
  const { dashboard, snapshot: camperHub } = camper();
  const frozen = boardFromLayout(overview(freezeOverview(dashboard, camperHub).sections), camperHub, 'nl');
  const plain = (view: BoardView) => JSON.parse(JSON.stringify(view, (key, value) => ((key === 'label' || key === 'icon' || key === 'name') && value === null ? undefined : value)));
  expect(plain(frozen)).toEqual(plain(boardFromDashboard(dashboard, 'overview')));
});

test('a board with one empty column puts everything in one column as in 1B', () => {
  const automatic = boardFromDashboard(generateDashboard(snapshot([dimLamp, plug]), { grouping: 'type' }), 'overview');
  expect([ids(automatic.left), ids(automatic.right)]).toEqual([['type:lights', 'type:switches'], []]);
  const own = boardFromLayout(board('d-1', [ownSection('own:a', [], { column: 'right' }), ownSection('own:b', [], { column: 'right' })]), hub(), 'nl');
  expect(shownColumns(own, false)).toEqual({ left: own.right, right: [] });
  // while editing both columns are there, so there is a place to drag to
  expect(shownColumns(own, true)).toEqual({ left: [], right: own.right });
});

test('a column of only hidden sections is empty: the right one moves left, and the hidden ones stay in it, hidden', () => {
  const own = boardFromLayout(board('d-1', [ownSection('own:a'), ownSection('own:b', [], { column: 'right' }), ownSection('own:c', [], { column: 'right' })]), hub(), 'nl');
  const hidden = (id: string): boolean => id === 'own:a';
  expect([ids(shownColumns(own, false, hidden).left), ids(shownColumns(own, false, hidden).right)]).toEqual([['own:b', 'own:c', 'own:a'], []]);
  expect([ids(shownColumns(own, false, (id) => id === 'own:b').left), ids(shownColumns(own, false, (id) => id === 'own:b').right)]).toEqual([['own:a'], ['own:b', 'own:c']]);
  // while editing everything stands where it is
  expect([ids(shownColumns(own, true, hidden).left), ids(shownColumns(own, true, hidden).right)]).toEqual([['own:a'], ['own:b', 'own:c']]);
});

test('a hero with nothing to show takes no place outside the edit mode', () => {
  const view = boardFromLayout(board('d-1', [heroSection('hero:d-1'), ownSection('own:a', [], { column: 'right' })]), hub(dimLamp), 'nl');
  expect(ids(shownColumns(view, false).left)).toEqual(['own:a']);
  expect(ids(shownColumns(view, true).left)).toEqual(['hero:d-1']);
});

test('an own board keeps its columns and order, the hero anywhere', () => {
  const { snapshot: camperHub } = camper();
  const view = boardFromLayout(overview([
    ownSection('own:b', [], { column: 'right' }), ownSection('own:a'), heroSection('hero:main', null, 'right'), ownSection('own:c'),
  ]), camperHub, 'nl');
  expect([ids(view.left), ids(view.right)]).toEqual([['own:a', 'own:c'], ['own:b', 'hero:main']]);
});

test('a tile of a gone device, flow or value is left out', () => {
  const flows = [{ id: 'f1', name: 'Uit', kind: 'flow', startable: true } as const];
  const view = boardFromLayout(board('d-1', [ownSection('own:a', [
    sensorTile('t-1', 's1'), sensorTile('t-2', 'gone'), flowTile('t-3', 'f1'), flowTile('t-4', 'f9'),
    sensorTile('t-5', 's1', 'measure_humidity', { source: 'value' }), sensorTile('t-6', 's1', 'measure_co2', { source: 'value' }),
  ])]), snapshot([climate], { flows: [...flows] }), 'nl');
  expect(section(view, 'own:a').tiles.map((tile) => tile.id)).toEqual(['t-1', 't-3', 't-5']);
});

test('a device tile follows its device, under the id and size of the layout', () => {
  const lamp = tileLayout({ kind: 'light', id: 'x', deviceId: 'l1', size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim.white' }, { id: 't-1', size: 'single' });
  const view = boardFromLayout(board('d-1', [ownSection('own:a', [lamp])]), hub(dimLamp), 'nl');
  expect(section(view, 'own:a').tiles[0]).toMatchObject({ kind: 'light', id: 't-1', size: 'single', dimCapabilityId: 'dim' });
});

test('an own name and icon reach the tile spec and the section', () => {
  const view = boardFromLayout(board('d-1', [ownSection('own:a', [sensorTile('t-1', 's1', 'measure_temperature', { label: 'Binnen', icon: 'cabin' })], { name: 'Buiten', icon: 'park' })]), hub(climate), 'nl');
  expect(section(view, 'own:a')).toMatchObject({ name: 'Buiten', icon: 'park', kind: 'own' });
  expect(section(view, 'own:a').tiles[0]).toMatchObject({ label: 'Binnen', icon: 'cabin' });
});

test('conditions, an own tap and limits reach the tile spec, and conditions the section', () => {
  const show = [{ value: ref('s1', 'measure_temperature'), above: 18 }];
  const flows = [{ id: 'f1', name: 'Uit', kind: 'flow', startable: true } as const];
  const view = boardFromLayout(board('d-1', [ownSection('own:a', [
    sensorTile('t-1', 's1', 'measure_temperature', { show, tap: { do: 'rooms' }, limits: { measure_temperature: { warn: { above: 25 } } } }),
    { ...flowTile('t-2', 'f1'), show },
    tileLayout({ kind: 'widget', id: 't-3', size: 'single', widget: 'clock', settings: {} }, { show }),
    sensorTile('t-4', 's1', 'measure_humidity'),
  ], { show })]), snapshot([climate], { flows: [...flows], scopes: ['homey'] }), 'nl');
  const [sensor, flow, widget, plain] = section(view, 'own:a').tiles;
  expect(sensor).toMatchObject({ show, tap: { do: 'rooms' }, limits: { measure_temperature: { warn: { above: 25 } } } });
  expect(flow).toMatchObject({ show });
  expect(widget).toMatchObject({ show });
  expect(['show', 'tap', 'limits'].filter((key) => Object.hasOwn(plain!, key))).toEqual([]);
  expect(section(view, 'own:a').show).toEqual(show);
});

test('what holding and a double tap do reach the tile spec of a device, and the screens every tile and its section', () => {
  const flows = [{ id: 'f1', name: 'Uit', kind: 'flow', startable: true } as const];
  const gestures = { hold: { do: 'self' }, double: { do: 'rooms' }, screens: ['wall'] } as const;
  const stored = board('d-1', [heroSection('hero:d-1'), ownSection('own:a', [
    sensorTile('t-1', 's1', 'measure_temperature', { ...gestures, screens: ['wall'] }),
    { ...flowTile('t-2', 'f1'), ...gestures, screens: ['phone'] },
    tileLayout({ kind: 'widget', id: 't-3', size: 'single', widget: 'clock', settings: {} }, { ...gestures, screens: ['laptop'] }),
    sensorTile('t-4', 's1', 'measure_humidity'),
  ], { screens: ['phone', 'wall'] }), ownSection('own:b')]);
  const view = boardFromLayout(stored, snapshot([climate], { flows: [...flows], scopes: ['homey'] }), 'nl');
  const [sensor, flow, widget, plain] = section(view, 'own:a').tiles;
  expect(sensor).toMatchObject(gestures);
  expect([flow!.screens, widget!.screens]).toEqual([['phone'], ['laptop']]);
  expect([flow, widget, plain].flatMap((tile) => ['hold', 'double'].filter((key) => Object.hasOwn(tile!, key)))).toEqual([]);
  expect(Object.hasOwn(plain!, 'screens')).toBe(false);
  expect(section(view, 'own:a').screens).toEqual(['phone', 'wall']);
  expect(Object.hasOwn(section(view, 'own:b'), 'screens')).toBe(false);
});

test('the template of a tile reaches the tile spec as it stands, of a device and of a flow button, and an unknown one leaves the tile', () => {
  const flows = [{ id: 'f1', name: 'Uit', kind: 'flow', startable: true } as const];
  const template = { use: 'tpl-0000000000000042', slots: { outside: { deviceId: 'gone' } } };
  const stored = board('d-1', [ownSection('own:a', [
    sensorTile('t-1', 's1', 'measure_temperature', { template }),
    sensorTile('t-2', 's1', 'measure_humidity', { template: { use: false } }),
    { ...flowTile('t-3', 'f1'), template: { use: 'widget:ring' } },
    sensorTile('t-4', 's1', 'measure_humidity'), flowTile('t-5', 'f1'),
  ])]);
  const tiles = section(boardFromLayout(stored, snapshot([climate], { flows: [...flows], scopes: ['homey'] }), 'nl'), 'own:a').tiles;
  expect(tiles.map((tile) => tile.template)).toEqual([template, { use: false }, { use: 'widget:ring' }, undefined, undefined]);
  expect(tiles.map((tile) => Object.hasOwn(tile, 'template'))).toEqual([true, true, true, false, false]);
  // besides that each is the tile it was
  const { template: _template, ...plain } = tiles[0]!;
  expect(plain).toEqual(section(boardFromLayout(board('d-1', [ownSection('own:a', [sensorTile('t-1', 's1')])]), hub(climate), 'nl'), 'own:a').tiles[0]);
});

test('an own section without a name is called "Nieuwe sectie"', () => {
  const view = boardFromLayout(board('d-1', [ownSection('own:a', [], { name: null })]), hub(), 'nl');
  expect(section(view, 'own:a')).toMatchObject({ name: null, titleKey: 'section.own' });
  expect(t('section.own')).toBe('Nieuwe sectie');
  expect(createTranslate('en')('section.own')).toBe('New section');
});

test('an automatic hero on an own board is the same as on the automatic overview', () => {
  const { snapshot: camperHub, dashboard } = camper();
  const view = boardFromLayout(board('d-1', [heroSection('hero:d-1')]), camperHub, 'nl');
  expect(view.left).toEqual([{ type: 'hero', id: 'hero:d-1', hero: dashboard.hero }]);
});

const water = device({ id: 'w', name: 'Schoon water', caps: [cap('tank_level', { title: 'Niveau', units: '%', value: 64 }), cap('measure_content_volume', { title: 'Inhoud', units: 'L', value: 58 })] });
const grey = device({ id: 'g', name: 'Grijs water', caps: [cap('tank_level', { title: 'Niveau', units: '%', value: 31 })] });
const pump = device({ id: 'p', name: 'Waterpomp', deviceClass: 'socket', caps: [cap('onoff', { title: 'Aan', type: 'boolean', setable: true, value: true })] });
const TANK_HERO: HeroChoice = { main: ref('w', 'tank_level'), line: ref('w', 'measure_content_volume'), stats: [ref('g', 'tank_level'), ref('p', 'onoff'), ref('w', 'measure_content_volume')], name: null };

test('an own hero shows the clean-water level with the wave and its own stats', () => {
  const camperHub = hub(water, grey, pump);
  const hero = heroFromChoice(TANK_HERO, camperHub, 'nl')!;
  expect(hero).toMatchObject({ kind: 'own', primary: ref('w', 'tank_level'), line: ref('w', 'measure_content_volume') });
  expect(heroDeviceIds(hero).sort()).toEqual(['g', 'p', 'w']);
  const view = heroView(hero, (id) => camperHub.devices[id], t);
  expect(view).toMatchObject({ title: 'Schoon water', icon: 'water_drop', number: { text: '64', unit: '%' }, line: '58 L', progress: 64, primaryDeviceId: 'w' });
  expect(view.stats).toEqual([
    { role: 'value', icon: 'water_drop', value: '31%', word: false, label: 'Grijs water', deviceId: 'g' },
    { role: 'value', icon: 'toggle_on', value: 'Aan', word: false, label: 'Waterpomp', deviceId: 'p' },
    { role: 'value', icon: 'water_drop', value: '58 L', word: false, label: 'Inhoud', deviceId: 'w' },
  ]);
});

test('an own name for the hero goes before the device of the big number', () => {
  const hero = heroFromChoice({ ...TANK_HERO, name: 'Water' }, hub(water, grey, pump), 'nl')!;
  expect(heroView(hero, (id) => hub(water, grey, pump).devices[id], t).title).toBe('Water');
});

test('a gone stat or line of an own hero is left out', () => {
  const hero = heroFromChoice({ ...TANK_HERO, line: ref('x', 'y') }, hub(water, pump), 'nl')!;
  expect(hero.line).toBeNull();
  expect(hero.stats).toEqual([{ role: 'value', ref: ref('p', 'onoff') }, { role: 'value', ref: ref('w', 'measure_content_volume') }]);
});

test('an own hero whose main value is gone falls back to the automatic hero', () => {
  const { snapshot: camperHub } = camper();
  expect(heroFromChoice(TANK_HERO, camperHub, 'nl')).toEqual(pickHero(camperHub, 'nl'));
  expect(heroFromChoice({ ...TANK_HERO, main: ref('w', 'gone') }, hub(water), 'nl')).toBeNull();
});

test('net charging in an own hero reads from the shore device on the camper', () => {
  const { snapshot: camperHub } = camper();
  const automatic = pickHero(camperHub, 'nl')!;
  const consumption = automatic.stats.find((s) => s.role === 'consumption');
  expect(consumption).toMatchObject({ ref: { deviceId: 'device-23' } });
  const hero = heroFromChoice({ main: automatic.primary, line: null, stats: [{ net: true }], name: null }, camperHub, 'nl')!;
  expect(hero.stats).toEqual([{ role: 'net' }]);
  expect(hero.net).toEqual({ solar: ref('device-22', 'measure_power'), consumption: ref('device-23', 'measure_power') });
  expect(heroDeviceIds(hero)).toEqual(expect.arrayContaining(['device-9', 'device-22', 'device-23']));
  // the same amount as the automatic hero shows
  const lookup = (id: string) => ({ ...camperHub.devices[id]!, capabilities: { ...camperHub.devices[id]!.capabilities, measure_power: { ...camperHub.devices[id]!.capabilities['measure_power']!, value: id === 'device-22' ? 412 : 186 } } });
  const net = (spec: typeof hero) => heroView(spec, lookup, t).stats.find((s) => s.role === 'net');
  expect(net(hero)).toEqual(net(automatic));
  expect(net(hero)).toMatchObject({ value: '+226 W', label: 'Netto laden' });
});

test('net charging is left out when the hub has no solar or no consumption', () => {
  const hero = heroFromChoice({ main: ref('w', 'tank_level'), line: null, stats: [{ net: true }], name: null }, hub(water), 'nl')!;
  expect([hero.net, hero.stats]).toEqual([null, []]);
});

test('a remaining time as the line reads as "Nog ongeveer"', () => {
  const { snapshot: camperHub } = camper();
  const automatic = pickHero(camperHub, 'nl')!;
  const hero = heroFromChoice({ main: automatic.primary, line: automatic.timeToGo, stats: [], name: null }, camperHub, 'nl')!;
  const battery = camperHub.devices['device-9']!;
  const lookup = (value: number | null) => (id: string) => (id === 'device-9' ? { ...battery, capabilities: { ...battery.capabilities, time_to_go: { ...battery.capabilities['time_to_go']!, value } } } : undefined);
  expect(heroView(hero, lookup(3124), t).line).toBe('Nog ongeveer 2 dagen en 4 uur');
  expect(heroView(hero, lookup(null), t).line).toBe('');
});

test('a hero with nothing to show is null', () => {
  const view = boardFromLayout(board('d-1', [heroSection('hero:d-1')]), hub(dimLamp, climate), 'nl');
  expect(view.left).toEqual([{ type: 'hero', id: 'hero:d-1', hero: null }]);
});

test('a non-percentage main value has no wave', () => {
  const shown = (choice: HeroChoice) => heroView(heroFromChoice(choice, hub(water, tank, dimLamp), 'nl')!, (id) => hub(water, tank, dimLamp).devices[id], t).progress;
  expect(shown({ ...TANK_HERO, main: ref('w', 'measure_content_volume') })).toBeNull();
  // a range of 0 to 1 is shown as a percentage, so it has the wave too
  const dim = device({ id: 'l', caps: [cap('dim', { min: 0, max: 1, value: 0.4 })] });
  expect(heroView(heroFromChoice({ ...TANK_HERO, main: ref('l', 'dim') }, hub(dim), 'nl')!, () => dim, t)).toMatchObject({ number: { text: '40', unit: '%' }, progress: 40 });
});

test('an automatic dashboard is not drawn from its layout', () => {
  expect(boardFromLayout(defaultHubLayout().dashboards[0]!, hub(dimLamp), 'nl')).toEqual({ id: 'overview', left: [], right: [] });
});

test('an own hero that begins with what stands there keeps the names of its boxes', () => {
  const { snapshot: camperHub } = camper();
  const automatic = pickHero(camperHub, 'nl')!;
  const stats = automatic.stats.map((stat) => (stat.role === 'net' ? { net: true as const } : stat.ref));
  const own = heroFromChoice({ main: automatic.primary, line: null, stats, name: null }, camperHub, 'nl')!;
  const lookup = (id: string) => camperHub.devices[id];
  const boxes = (spec: typeof own) => heroView(spec, lookup, t).stats.map(({ icon, value, label }) => ({ icon, value, label }));
  expect(boxes(own).map((b) => b.label)).toEqual(expect.arrayContaining(['Zon', 'Verbruik', 'Walstroom']));
  expect(boxes(own)).toEqual(boxes(automatic));
  // one without a value stays, with a dash (the owner chose it)
  const shore = automatic.stats.find((s) => s.role === 'shore') as { ref: { deviceId: string; capabilityId: string } };
  const without = (id: string) => {
    const device = camperHub.devices[id];
    const found = device?.capabilities[shore.ref.capabilityId];
    return device && found && id === shore.ref.deviceId ? { ...device, capabilities: { ...device.capabilities, [shore.ref.capabilityId]: { ...found, value: null } } } : device;
  };
  expect(heroView(own, without, t).stats.map((s) => s.label)).toContain('Walstroom');
  expect(heroView(automatic, without, t).stats.map((s) => s.label)).not.toContain('Walstroom');
});

test('two boxes of one device are told apart by the names of their values', () => {
  const dish = device({ id: 'd', name: 'Schotel', caps: [cap('measure_data_rate.down', { title: 'Download', units: 'Mbit/s', value: 51 }), cap('measure_data_rate.up', { title: 'Upload', units: 'Mbit/s', value: 6 })] });
  const own = heroFromChoice({ ...TANK_HERO, stats: [ref('d', 'measure_data_rate.down'), ref('d', 'measure_data_rate.up'), ref('p', 'onoff')] }, hub(water, pump, dish), 'nl')!;
  expect(heroView(own, (id) => hub(water, pump, dish).devices[id], t).stats.map((s) => s.label)).toEqual(['Download', 'Upload', 'Waterpomp']);
});

// ----- the width on a phone -----

const phoneSizes = (view: BoardView) => Object.fromEntries([...view.left, ...view.right].flatMap((b) => (b.type === 'section' ? b.section.tiles.map((tile) => [tile.id, tile.phoneSize]) : [])));
const lampTile = (deviceId: string, partial: Partial<TileLayout> = {}) => tileLayout({ kind: 'light', id: `${deviceId}:light`, deviceId, size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, partial);

test('a tile of an own dashboard is as wide on a phone as somebody chose there, or else as on a laptop, except a lamp', () => {
  const clock = tileLayout({ kind: 'widget', id: 'w-1', size: 'wide', widget: 'clock', settings: {} });
  const view = boardFromLayout(board('d-1', [ownSection('own:a', [
    lampTile('l1'),
    lampTile('l1', { id: 'chosen', phoneSize: 'wide' }),
    tileLayout({ kind: 'switch', id: 'p1:switch', deviceId: 'p1', size: 'wide', onoffCapabilityId: 'onoff', detailCapabilityId: null }),
    tileLayout({ kind: 'switch', id: 'narrow', deviceId: 'p1', size: 'wide', onoffCapabilityId: 'onoff', detailCapabilityId: null }, { phoneSize: 'single' }),
    sensorTile('s1:t', 's1'),
    clock,
    flowTile('f-1', 'flow-1'),
  ])]), snapshot([dimLamp, plug, climate], { flows: [{ id: 'flow-1', name: 'Nacht', kind: 'flow', startable: true }] }), 'nl');
  expect(phoneSizes(view)).toEqual({ 'l1:light': 'single', chosen: 'wide', 'p1:switch': 'wide', narrow: 'single', 's1:t': 'single', 'w-1': 'wide', 'f-1': 'single' });
});

test('a lamp that lost its dimmer and is drawn as a switch is still a lamp for its width on a phone', () => {
  const view = boardFromLayout(board('d-1', [ownSection('own:a', [lampTile('l2')])]), snapshot([plainLamp]), 'nl');
  const [tile] = section(view, 'own:a').tiles;
  expect([tile!.kind, tile!.size, tile!.phoneSize]).toEqual(['switch', 'wide', 'single']);
});

test('the Overzicht that fills itself takes the widths chosen on a phone beside it; a lamp is single otherwise', () => {
  const dashboard = generateDashboard(snapshot([dimLamp, plug, dish]), { grouping: 'type' });
  expect(phoneSizes(boardFromDashboard(dashboard, 'overview'))).toEqual({ 'l1:light': 'single', 'p1:switch': 'single', 'o1:multi': 'wide' });
  const chosen = boardFromDashboard(dashboard, 'overview', { 'l1:light': 'wide', 'p1:switch': 'wide', 'o1:multi': 'single' });
  // three values are always wide
  expect(phoneSizes(chosen)).toEqual({ 'l1:light': 'wide', 'p1:switch': 'wide', 'o1:multi': 'wide' });
});

test('a title with values, a counter that is off and the texts of a note go into the board', () => {
  const values = { text: 'Binnen {in}', slots: { in: { deviceId: 's1' } } };
  const title = { text: 'Klimaat {time}' };
  const view = boardFromLayout(board('d-1', [ownSection('own:a', [noteTile('t-1', 'Binnen', values)], { title, counter: false }), ownSection('own:b')]), hub(climate), 'nl');
  expect(section(view, 'own:a')).toMatchObject({ title, counter: false });
  expect(section(view, 'own:a').tiles[0]).toMatchObject({ kind: 'widget', values });
  for (const key of ['title', 'counter']) expect([key, key in section(view, 'own:b')]).toEqual([key, false]);
});

test('an own hero has its texts with values, when it has any', () => {
  const nameText = { text: 'Binnen {time}' };
  const lineText = { text: 'Vocht {line}' };
  const choice: HeroChoice = { main: ref('s1', 'measure_temperature'), line: null, stats: [], name: 'Binnen' };
  expect(heroFromChoice({ ...choice, nameText, lineText }, hub(climate), 'nl')).toMatchObject({ name: 'Binnen', nameText, lineText });
  const plain = heroFromChoice(choice, hub(climate), 'nl')!;
  for (const key of ['nameText', 'lineText']) expect([key, key in plain]).toEqual([key, false]);
});

test('a dashboard has its own greeting, otherwise that of the overview; so do the rooms and a room', () => {
  const overviews = { text: 'Overzicht {time}' };
  const own = { text: 'Buiten {time}' };
  const layout = hubLayout([{ ...overview(null), greeting: overviews }, board('d-1', [], { greeting: own }), board('d-2', [])]);
  expect(['overview', 'd-1', 'd-2', ROOMS_ID, roomBoardId('z-1')].map((id) => greetingOf(layout, id))).toEqual([overviews, own, overviews, overviews, overviews]);
  const without = hubLayout([overview(null), board('d-1', [], { greeting: own }), board('d-2', [])]);
  expect(['overview', 'd-1', 'd-2', ROOMS_ID].map((id) => greetingOf(without, id))).toEqual([null, own, null, null]);
});

test('a collapsed section says so on the board, and any other section says nothing of it', () => {
  const view = boardFromLayout(board('d-1', [ownSection('own:a', [], { folded: true }), ownSection('own:b')]), hub(climate), 'nl');
  expect(section(view, 'own:a').folded).toBe(true);
  expect('folded' in section(view, 'own:b')).toBe(false);
});

test('a photo behind a section and one in the place of an icon go into the board; without one nothing is said of it', () => {
  const photo = backdrop('tuin', { veil: 40, focus: [10, 90], phone: false });
  const view = boardFromLayout(board('d-1', [
    ownSection('own:a', [sensorTile('t-1', 's1', 'measure_temperature', { icon: 'park', photo: 'asset:hanglamp' }), sensorTile('t-2', 's1')], { backdrop: photo }),
    ownSection('own:b'),
  ]), hub(climate), 'nl');
  expect(section(view, 'own:a').backdrop).toEqual(photo);
  expect(section(view, 'own:a').tiles[0]).toMatchObject({ icon: 'park', photo: 'asset:hanglamp' });
  expect('photo' in section(view, 'own:a').tiles[1]!).toBe(false);
  expect('backdrop' in section(view, 'own:b')).toBe(false);
});

test('a panel says whether it takes the whole screen, and in which corner its button stands', () => {
  const lamp = hub(plainLamp);
  const panel = (arrangement: BoardArrangement) => boardFromLayout(board('d-p', [ownSection('own:p', [])], { arrangement }), lamp, 'nl').panel;
  expect(panel({ kind: 'panel', full: true, corner: 'tl' })).toEqual({ hideHeader: false, full: true, corner: 'tl', sectionId: 'own:p', tile: null, missing: false });
  expect(panel({ kind: 'panel', hideHeader: true, full: true })).toEqual({ hideHeader: true, full: true, corner: 'br', sectionId: 'own:p', tile: null, missing: false });
  // one that does not is what it always was
  expect(panel({ kind: 'panel' })).toEqual({ hideHeader: false, sectionId: 'own:p', tile: null, missing: false });
});
