import { expect, test } from 'vitest';
import { countDropped, LAYOUT_FILE_FORMAT, layoutFileName, plansHere, readLayoutFile, writeLayoutFile } from '../../src/layout/file';
import { NO_ROOM } from '../../src/dashboard/types';
import { drawnTile } from '../../src/layout/board';
import { applyEdit } from '../../src/layout/edit';
import type { HomeySnapshot } from '../../src/homey/types';
import { freezeOverview } from '../../src/layout/freeze';
import { awayInTexts, reconcile } from '../../src/layout/reconcile';
import { withoutSlots } from '../../src/layout/slots';
import { defaultHubLayout, LIMITS, type HubLayout } from '../../src/layout/types';
import type { PlanRoomTap } from '../../src/plan/types';
import type { ThemeSettings } from '../../src/theme/types';
import { climate, dish } from '../dashboard/samples';
import { cap, device, snapshot } from '../helpers/build';
import { camper } from '../helpers/camper';
import { board, flowTile, heroSection, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';
import { EVERY_PHOTO, withEveryPhoto, withPlanPhotos } from '../helpers/photos';
import { aFloor, aPlanSection, aSpot } from '../helpers/plans';
import { withEveryTemplate } from '../helpers/templates';

const ID = '64a1b2c3d4e5f60718293a4b';
const theme: ThemeSettings = { seed: '#a6422a', mode: 'dark', density: 'compact' };
const sectionSeeds = { 'type:lights': '#3a5ba9', 'own:s-ab12cd34': '#a03b6c' };
const now = new Date(2026, 10, 23, 9, 5);
const layout = (): HubLayout => {
  const { dashboard, snapshot: hub } = camper();
  const frozen = freezeOverview(dashboard, hub);
  return hubLayout([overview(frozen.sections), board('d-ab12cd34', [ownSection('own:s-ab12cd34', [sensorTile('t-1', 'device-3')])], { name: 'Buiten', icon: 'deck' })], { known: frozen.known, names: frozen.names });
};
const write = (partial: Partial<Parameters<typeof writeLayoutFile>[0]> = {}) => writeLayoutFile({ homeyId: ID, theme, sectionSeeds, layout: layout(), ...partial }, now);

test('a written file reads back to the same dashboards, theme and colours', () => {
  expect(readLayoutFile(write())).toEqual({
    format: LAYOUT_FILE_FORMAT, version: 1, exportedAt: now.toISOString(), homeyId: ID, theme, sectionSeeds, dashboards: layout().dashboards,
  });
  expect(readLayoutFile(write({ layout: defaultHubLayout() }))!.dashboards).toEqual(defaultHubLayout().dashboards);
});

test('the six widgets after the calendar go into the file and come back with their settings', () => {
  const settings: Record<string, Record<string, string | number | boolean>> = {
    mood: { zone: 'z-1', ids: 'm-1,m-2', more: true },
    logic: { ids: 'v-2,v-1', edit: false },
    care: { below: 20, offline: true, devices: 'device-3' },
    people: { ids: 'u-1', sleep: false },
    timeline: { owners: 'homey:manager:flow', more: false },
    chart: { values: 'device-3/measure_temperature', period: 'lastHour', shape: 'stacked', taller: true },
  };
  const tiles = Object.entries(settings).map(([widget, values], index) => tileLayout({ kind: 'widget', id: `w-${index}`, size: 'wide', widget, settings: values }));
  const withSix = hubLayout([overview(null), board('d-ab12cd34', [ownSection('own:s-ab12cd34', tiles)])]);
  const read = readLayoutFile(write({ layout: withSix }))!;
  expect(read.dashboards[1]!.sections![0]!.tiles).toEqual(tiles);
});

test('the file holds no key and no connection', () => {
  const text = write();
  expect(Object.keys(JSON.parse(text)).sort()).toEqual(['dashboards', 'exportedAt', 'format', 'homeyId', 'sectionSeeds', 'theme', 'version']);
  for (const word of ['apiKey', 'connection', 'localAddress', '"known"', '"names"']) expect([word, text.includes(word)]).toEqual([word, false]);
});

test('the file name follows the local date', () => {
  expect(layoutFileName(now)).toBe('expressive-home-layout-2026-11-23.json');
  expect(layoutFileName(new Date(2027, 0, 5, 0, 0, 1))).toBe('expressive-home-layout-2027-01-05.json');
});

test('a file that is not ours gives null', () => {
  const ours = JSON.parse(write()) as Record<string, unknown>;
  for (const text of ['', 'geen json', '{', 'null', '[]', '5', '{"a":1}', JSON.stringify({ ...ours, format: 'iets-anders' }), JSON.stringify({ ...ours, version: 2 }), JSON.stringify({ ...ours, dashboards: 'x' })]) {
    expect([text.slice(0, 40), readLayoutFile(text)]).toEqual([text.slice(0, 40), null]);
  }
});

test('a file with rubbish keeps what is right', () => {
  const file = JSON.parse(write()) as Record<string, unknown> & { dashboards: { id: string; name: unknown; sections: { tiles: unknown[] }[] }[] };
  file.dashboards[1]!.name = '<img src=x onerror=alert(1)>';
  file.dashboards[1]!.sections[0]!.tiles.push({ id: 't-9', spec: { kind: 'bom' } }, ...Array.from({ length: 5000 }, (_, i) => sensorTile(`t-m${i}`, 'device-3')));
  const text = JSON.stringify({ ...file, homeyId: 5, exportedAt: 7, theme: { seed: 'groen', mode: 'dark', density: 'x' }, sectionSeeds: { 'type:lights': '#3a5ba9', x: '#000000', 'type:water': 'blauw' } })
    .replace('"sectionSeeds":{', '"sectionSeeds":{"__proto__":"#3a5ba9",');
  const read = readLayoutFile(text)!;
  expect(read).toMatchObject({ homeyId: '', exportedAt: '', theme: { seed: '#3b6939', mode: 'dark', density: 'comfortable' }, sectionSeeds: { 'type:lights': '#3a5ba9' } });
  expect(Object.keys(read.sectionSeeds)).toEqual(['type:lights']);
  // the name stays text; only the screen decides how text is shown
  expect(read.dashboards[1]!.name).toBe('<img src=x onerror=alert(1)>');
  expect(read.dashboards[1]!.sections![0]!.tiles).toHaveLength(LIMITS.tilesPerDashboard);
  expect(read.dashboards[0]).toEqual(layout().dashboards[0]);
});

test('countDropped counts the tiles of devices the hub does not know', () => {
  const dashboards = [
    overview([heroSection(), ownSection('own:a', [sensorTile('t-1', 's1'), sensorTile('t-2', 'gone'), flowTile('t-3', 'f1'), flowTile('t-4', 'f9')])]),
    board('d-1', [ownSection('own:b', [sensorTile('t-5', 'o1', 'measure_download', { source: 'value' }), sensorTile('t-6', 'o1', 'measure_gone', { source: 'value' })])]),
  ];
  expect(countDropped(dashboards, snapshot([climate, dish], { scopes: ['homey'], flows: [{ id: 'f1', name: 'Uit', kind: 'flow', startable: true }] }))).toBe(3);
  expect(countDropped(defaultHubLayout().dashboards, snapshot([]))).toBe(0);
  expect(countDropped(layout().dashboards, camper().snapshot)).toBe(0);
});

test('countDropped leaves out what the key may not read: that is not gone', () => {
  const dashboards = [overview([ownSection('own:a', [sensorTile('t-1', 's1'), sensorTile('t-2', 'gone'), flowTile('t-3', 'f1')])])];
  expect(countDropped(dashboards, snapshot([climate], { scopes: ['homey.device'] }))).toBe(1);
  expect(countDropped(dashboards, snapshot([], { scopes: ['homey.flow'] }))).toBe(1);
});

test('a file that was kept under the name the app had before is read too', () => {
  const read = readLayoutFile(JSON.stringify({ format: 'material-homey-indeling', version: 1, homeyId: '', dashboards: [], theme: {}, sectionSeeds: {} }));
  expect(read).toMatchObject({ format: 'expressive-home-layout', version: 1 });
  expect(readLayoutFile(JSON.stringify({ format: 'something-else', version: 1, dashboards: [] }))).toBeNull();
});

test('rooms as a pop-up, a collapsed section, a dashboard outside the bar and the tap of a pop-up go into the file and come back', () => {
  const dashboards = [
    overview([ownSection('own:a', [sensorTile('t-1', 'device-3', 'measure_temperature', { tap: { do: 'popup', boardId: 'd-1', sectionId: 'own:b' } })], { folded: true })]),
    board('d-1', [ownSection('own:b')], { inBar: false }),
  ];
  const read = readLayoutFile(write({ layout: hubLayout(dashboards, { roomsOpen: 'popup' }) }))!;
  expect([read.dashboards, read.roomsOpen]).toEqual([dashboards, 'popup']);
  expect(readLayoutFile(write())).not.toHaveProperty('roomsOpen');
});

test('the names of photos go into the file and come back, and nothing else of them', () => {
  const { dashboards, backdrop, roomPhotos, albums } = withEveryPhoto();
  const text = write({ layout: withEveryPhoto() });
  expect(readLayoutFile(text)).toEqual({ format: LAYOUT_FILE_FORMAT, version: 1, exportedAt: now.toISOString(), homeyId: ID, theme, sectionSeeds, dashboards, backdrop, roomPhotos, albums });
  // a name is all there is to find the photo by: no address and no contents
  expect(text.match(/asset:[a-z0-9-]+/g)!.sort()).toEqual([...EVERY_PHOTO].sort());
  for (const word of ['http', 'data:', 'base64', 'blob:']) expect([word, text.includes(word)]).toEqual([word, false]);
  for (const key of ['backdrop', 'roomPhotos', 'albums']) expect(readLayoutFile(write())).not.toHaveProperty(key);
});

test('the templates of tiles go into the file by their ids, and come back in another house without the devices it does not have', () => {
  const text = write({ layout: withEveryTemplate() });
  const read = readLayoutFile(text)!;
  expect(read.dashboards).toEqual(withEveryTemplate().dashboards);
  // only the id of a template: what is in it does not go along
  expect(text).not.toContain('<template');
  const sensors = ['d1', 'd2', 'd3', 'd6', 'out'].map((id) => device({ id, name: id, deviceClass: 'sensor', caps: [cap('measure_temperature', { value: 20 })] }));
  const house = snapshot(sensors, { scopes: ['homey'], flows: [{ id: 'f1', name: 'Uit', kind: 'flow', startable: true }] });
  const whole = hubLayout(read.dashboards);
  const here = withoutSlots(whole, awayInTexts(whole, house));
  const tiles = here.dashboards.flatMap((d) => d.sections!).flatMap((s) => s.tiles).filter((tile) => tile.template);
  expect(tiles.map((tile) => tile.template)).toEqual([
    { use: 'tpl-a1b2c3d4e5f60718', slots: { outside: { deviceId: 'out' } } }, { use: false }, { use: 'widget:ring' }, { use: 'tpl-start-round-button' }, { use: 'tpl-0000000000000042' },
  ]);
  // a tile stays one of this house, whether or not it has the template: only a device that is missing takes it away
  expect(tiles.map((tile) => drawnTile(tile, house)?.id)).toEqual(['t-1', 't-2', 't-3', 't-4', 't-6']);
  expect(countDropped(here.dashboards, house)).toBe(1);
});

const planned = (): HubLayout => hubLayout([
  overview(null), board('d-1', [aPlanSection()]), board('d-2', [ownSection('own:c')]), board('d-3', [aPlanSection('own:panel:d-3', { plan: { floors: [aFloor('f-1')] }, tiles: [sensorTile('q-1', 'd1', 'measure_temperature', { at: [aSpot({ floor: 'f-1' })] })] })], { arrangement: { kind: 'panel', hideHeader: true } }),
]);

test('a file has the floor plans, with every place on them and the names of the photos under them, and gives them back', () => {
  const read = readLayoutFile(write({ layout: planned() }))!;
  expect(read.dashboards).toEqual(planned().dashboards);
  expect(readLayoutFile(write({ layout: withPlanPhotos() }))!.dashboards).toEqual(withPlanPhotos().dashboards);
  expect(writeLayoutFile({ homeyId: ID, theme, sectionSeeds, layout: planned() }, now, { plans: true })).toBe(write({ layout: planned() }));
});

test('without floor plans their sections go along as any other, with every tile and nothing of the house', () => {
  const text = writeLayoutFile({ homeyId: ID, theme, sectionSeeds, layout: planned() }, now, { plans: false });
  const [, first, , panel] = readLayoutFile(text)!.dashboards;
  const { plan: _plan, ...section } = aPlanSection();
  expect(first!.sections).toEqual([{ ...section, tiles: section.tiles.map(({ at: _at, ...tile }) => tile) }]);
  expect(panel!.sections![0]!.tiles).toEqual([sensorTile('q-1', 'd1')]);
  for (const word of ['"plan"', '"at"', '"floors"', 'Garage', 'Zonnepanelen', 'asset:camper']) expect([word, text.includes(word)]).toEqual([word, false]);
  // a panel would keep the first of its tiles, so with more of them it is a dashboard as any other, with them all
  const whole = hubLayout([overview(null), board('d-4', [aPlanSection('own:panel:d-4')], { arrangement: { kind: 'panel', hideHeader: true, full: true } })]);
  const loose = readLayoutFile(writeLayoutFile({ homeyId: ID, theme, sectionSeeds, layout: whole }, now, { plans: false }))!.dashboards;
  expect(loose).toEqual([overview(null), board('d-4', [{ ...section, id: 'own:panel:d-4', name: 'own:panel:d-4', tiles: section.tiles.map(({ at: _at, ...tile }) => tile) }])]);
  expect([panel!.arrangement, whole.dashboards[1]!.arrangement?.kind]).toEqual([{ kind: 'panel', hideHeader: true }, 'panel']);
  // a layout without one is the same file either way
  expect(writeLayoutFile({ homeyId: ID, theme, sectionSeeds, layout: layout() }, now, { plans: false })).toBe(write());
});

test('in another house a floor plan loses the rooms, dashboards and contacts that are not there, and keeps its drawing', () => {
  const { dashboards } = readLayoutFile(write({ layout: planned() }))!;
  const house = { ...snapshot([device({ id: 'd1', name: 'd1', deviceClass: 'sensor', caps: [cap('measure_temperature', { value: 20 })] })], { scopes: ['homey'] }), zones: { 'z-2': { id: 'z-2', name: 'Keuken', parentId: null } } };
  const here = plansHere(dashboards, house);
  const [garage, awning, kitchen] = here[1]!.sections![0]!.plan!.floors[0]!.rooms;
  const [wasGarage, wasAwning, wasKitchen] = dashboards[1]!.sections![0]!.plan!.floors[0]!.rooms;
  const { zone: _zone, ...unlinked } = wasGarage!;
  expect(garage).toEqual(unlinked);
  expect([awning, kitchen]).toEqual([wasAwning, wasKitchen]);
  // what a contact stands on goes as the devices of tiles do
  const whole = hubLayout(here);
  const { gone } = reconcile(whole, house, 'nl');
  expect(gone.map(({ ref }) => ref)).toContain('contact');
  const left = applyEdit(whole, { type: 'forget-gone', refs: gone.map(({ ref }) => ref) });
  expect(left.dashboards[1]!.sections![0]!.plan!.floors[0]!.doors[0]).toEqual({ id: 'o-1', kind: 'door', x1: 300, y1: 100, x2: 300, y2: 160, hinge: 'start', side: -1 });
  expect(left.dashboards[1]!.sections![0]!.tiles.map(({ id }) => id)).toEqual(['p-3', 'p-6']);
});

test('a tap on a room that leads to a dashboard, a section or a room of another house goes; what a key may not see is not taken for gone', () => {
  const tapping = (tap: PlanRoomTap) => hubLayout([overview(null), board('d-1', [ownSection('own:a', [], { plan: { floors: [aFloor('f-1', { rooms: [{ id: 'r-1', name: 'Garage', shape: { x: 0, y: 0, w: 300, h: 400 }, tap }] })] } })]), board('d-2', [ownSection('own:c')])]).dashboards;
  const house: HomeySnapshot = { ...snapshot([], { scopes: ['homey'] }), zones: { 'z-1': { id: 'z-1', name: 'Garage', parentId: null } } };
  const after = (tap: PlanRoomTap, hub = house) => plansHere(tapping(tap), hub)[1]!.sections![0]!.plan!.floors[0]!.rooms[0]!.tap;
  for (const tap of [{ do: 'room' }, { do: 'nothing' }, { do: 'board', boardId: 'd-2' }, { do: 'board', boardId: 'overview' }, { do: 'popup', boardId: 'd-2' }, { do: 'popup', boardId: 'd-2', sectionId: 'own:c' }, { do: 'popup', boardId: 'overview', sectionId: 'type:lights' }, { do: 'popup', zoneId: 'z-1' }, { do: 'popup', zoneId: NO_ROOM }] satisfies PlanRoomTap[]) expect([tap, after(tap)]).toEqual([tap, tap]);
  for (const tap of [{ do: 'board', boardId: 'd-9' }, { do: 'popup', boardId: 'd-9' }, { do: 'popup', boardId: 'd-2', sectionId: 'own:z' }, { do: 'popup', zoneId: 'z-9' }] satisfies PlanRoomTap[]) expect([tap, after(tap)]).toEqual([tap, undefined]);
  const blind = { ...house, scopes: ['homey.device.readonly'], zones: {} };
  expect(after({ do: 'popup', zoneId: 'z-9' }, blind)).toEqual({ do: 'popup', zoneId: 'z-9' });
  // nothing that goes is nothing that changes
  const same = tapping({ do: 'board', boardId: 'd-2' });
  expect(plansHere(same, house)).toBe(same);
});
