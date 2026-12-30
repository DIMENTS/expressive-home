import { expect, test } from 'vitest';
import type { TileSpec } from '../../src/dashboard/types';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { boardFromLayout } from '../../src/layout/board';
import { applyEdit, type LayoutEdit, type TilePatch } from '../../src/layout/edit';
import { fromHub, hasLater, keepIconFiles, keepLater, KNOWN_KINDS, knowsIconFile, withoutIconFiles } from '../../src/layout/keep-widgets';
import { canIconFile } from '../../src/layout/tiles';
import type { HubLayout, SectionLayout, TileLayout } from '../../src/layout/types';
import { normalizeHubLayout } from '../../src/storage/layout-normalize';
import { cap, device, snapshot } from '../helpers/build';
import { withEveryIconFile } from '../helpers/icon-files';
import { board, deepFreeze, flowTile, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';
import { asOlderPage } from '../helpers/older-page';
import { withEveryPhoto } from '../helpers/photos';

const ID = '5f2a00000000000000000c81';
const round = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const current = (): HubLayout => deepFreeze(withEveryIconFile());
const section = (layout: HubLayout, id: string): SectionLayout => layout.dashboards.flatMap((d) => d.sections ?? []).find((s) => s.id === id)!;
const tilesOf = (layout: HubLayout): TileLayout[] => layout.dashboards.flatMap((d) => d.sections ?? []).flatMap((s) => s.tiles);
const tile = (layout: HubLayout, id: string): TileLayout => tilesOf(layout).find((t) => t.id === id)!;
const tank = (id: string): TileLayout => tileLayout({ kind: 'tank', id, deviceId: 'd', size: 'single', levelCapabilityId: null, volumeCapabilityId: null, capacityCapabilityId: null });
const camera = (id: string): TileLayout => tileLayout({ kind: 'camera', id, deviceId: 'd', size: 'wide' });
const clock = (id: string): TileLayout => tileLayout({ kind: 'widget', id, size: 'single', widget: 'clock', settings: {} });

// ----- reading -----

/** The tile as it is kept of a stored one with this in it. */
const read = (extra: Record<string, unknown>, stored = sensorTile('t-1', 'd1')): TileLayout =>
  tile(normalizeHubLayout(round(hubLayout([overview([ownSection('own:a', [{ ...stored, ...extra } as TileLayout])])])))!, stored.id);

test('the icon of the library on a tile comes back as it was, in one colour or in its own', () => {
  expect(normalizeHubLayout(round(current()))).toEqual(withEveryIconFile());
  for (const colours of [undefined, false, 1, 'true', null, {}]) expect([colours, read({ iconFile: { file: 'asset:kachel', colours, size: 5 } })]).toEqual([colours, sensorTile('t-1', 'd1', 'measure_temperature', { iconFile: { file: 'asset:kachel' } })]);
  expect(read({ iconFile: { file: 'asset:kachel', colours: true } }).iconFile).toEqual({ file: 'asset:kachel', colours: true });
  // it stands beside the icon of the app, for when the file is not there
  expect(read({ icon: 'bolt', iconFile: { file: 'asset:kachel' } })).toMatchObject({ icon: 'bolt', iconFile: { file: 'asset:kachel' } });
});

test('it is only ever a name of the library; without one nothing of it stays', () => {
  for (const file of [undefined, null, 7, {}, '', 'kachel', 'asset:', 'asset:Kachel', 'asset:2-ramen', `asset:${'a'.repeat(41)}`, 'asset:a/b', 'asset:kachel\n', 'https://example.org/a.svg', 'data:image/svg+xml;base64,AAAA', 'url("asset:kachel")']) {
    expect([file, read({ iconFile: { file, colours: true } })]).toEqual([file, sensorTile('t-1', 'd1')]);
  }
  for (const iconFile of [null, 'asset:kachel', [], 5, {}]) expect([iconFile, read({ iconFile })]).toEqual([iconFile, sensorTile('t-1', 'd1')]);
});

test('a tank, a camera and a widget have none, every other tile can; with a photo beside it the photo counts', () => {
  const iconFile = { file: 'asset:kachel' };
  for (const stored of [tank('t-1'), camera('t-1'), clock('t-1')]) {
    expect([stored.spec.kind, canIconFile(stored.spec)]).toEqual([stored.spec.kind, false]);
    expect(read({ iconFile }, stored)).toEqual(stored);
  }
  const others: TileSpec[] = [flowTile('t-1', 'f1').spec, { kind: 'guard', id: 't-1', deviceId: 'd', size: 'single' }, { kind: 'light', id: 't-1', deviceId: 'd', size: 'single', onoffCapabilityId: null, dimCapabilityId: 'dim' }];
  for (const spec of others) expect([canIconFile(spec), read({ iconFile }, tileLayout(spec)).iconFile]).toEqual([true, iconFile]);
  expect(read({ iconFile, photo: 'asset:hanglamp' })).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { photo: 'asset:hanglamp' }));
  // a photo that cannot be one is none
  expect(read({ iconFile, photo: 'hanglamp' })).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { iconFile }));
  expect(read({ iconFile, photo: 'asset:hanglamp' }, flowTile('t-1', 'f1'))).toEqual({ ...flowTile('t-1', 'f1'), iconFile });
});

test('a layout without one is read and written letter by letter as it was, and one with it has it in one place', () => {
  const text = JSON.stringify(withEveryPhoto());
  expect(JSON.stringify(normalizeHubLayout(JSON.parse(text)))).toBe(text);
  expect(text).not.toContain('iconFile');
  expect(Object.keys(read({ template: { use: false }, iconFile: { file: 'asset:kachel' }, screens: ['wall'] }))).toEqual(['id', 'spec', 'size', 'label', 'icon', 'source', 'screens', 'iconFile', 'template']);
});

test('it reaches the tile as it is drawn, as long as that is one that can have it', () => {
  const sensor = (id: string) => device({ id, name: id, deviceClass: 'sensor', caps: [cap('measure_temperature', { value: 20 })] });
  const water = device({ id: 'd2', name: 'Water', caps: [cap('tank_level', { title: 'Niveau', units: '%', value: 64 })] });
  const house = snapshot([sensor('d1'), water, sensor('d4'), sensor('d5')], { scopes: ['homey'], flows: [{ id: 'f1', name: 'Uit', kind: 'flow', startable: true }] });
  const view = boardFromLayout(current().dashboards[0]!, house, 'nl');
  const drawn = view.left.flatMap((block) => (block.type === 'section' ? block.section.tiles : []));
  expect(drawn.map((spec) => [spec.id, spec.kind, spec.iconFile])).toEqual([
    ['t-1', 'sensor', { file: 'asset:kachel' }], ['t-2', 'tank', undefined], ['t-3', 'flow', { file: 'asset:kachel', colours: true }], ['t-4', 'sensor', undefined], ['t-5', 'sensor', undefined],
  ]);
  expect(drawn.filter((spec) => Object.hasOwn(spec, 'iconFile')).map(({ id }) => id)).toEqual(['t-1', 't-3']);
});

// ----- choosing -----

const patch = (tileId: string, change: TilePatch, layout = current()): HubLayout => applyEdit(layout, { type: 'set-tile', dashboardId: 'overview', tileId, patch: change });

test('an icon of the library, a photo and an icon of the app are one choice for one place', () => {
  const file = { file: 'asset:lamp', colours: true } as const;
  // it takes a photo away and leaves the icon of the app, and a photo takes it away
  expect(tile(patch('t-4', { iconFile: file }), 't-4')).toEqual(sensorTile('t-4', 'd4', 'measure_temperature', { iconFile: file }));
  expect(tile(patch('t-1', { photo: 'asset:hanglamp' }), 't-1')).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { icon: 'thermostat', photo: 'asset:hanglamp' }));
  expect(tile(patch('t-1', { iconFile: file }), 't-1')).toMatchObject({ icon: 'thermostat', iconFile: file });
  // another icon of the app takes it away, and so does the usual one
  expect(tile(patch('t-1', { icon: 'cabin' }), 't-1')).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { icon: 'cabin' }));
  expect(tile(patch('t-1', { icon: null }), 't-1')).toEqual(sensorTile('t-1', 'd1'));
  expect(tile(patch('t-1', { iconFile: null }), 't-1')).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { icon: 'thermostat' }));
  // more than one at once: what goes before the others when it is drawn
  expect(tile(patch('t-1', { icon: 'cabin', iconFile: file }), 't-1')).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { icon: 'cabin', iconFile: file }));
  expect(tile(patch('t-1', { photo: 'asset:hanglamp', iconFile: file }), 't-1')).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { icon: 'thermostat', photo: 'asset:hanglamp' }));
  expect(tile(patch('t-4', { photo: null, iconFile: file }), 't-4')).toEqual(sensorTile('t-4', 'd4', 'measure_temperature', { iconFile: file }));
  // and a tile that comes with both keeps the photo
  const panel = deepFreeze(hubLayout([overview(null), board('d-1', [], { arrangement: { kind: 'panel' } })]));
  const both = sensorTile('t-9', 'd1', 'measure_temperature', { photo: 'asset:hanglamp', iconFile: file });
  expect(tile(applyEdit(panel, { type: 'set-panel-tile', dashboardId: 'd-1', tile: both }), 't-9')).toEqual(sensorTile('t-9', 'd1', 'measure_temperature', { photo: 'asset:hanglamp' }));
  // taking away what is not there leaves what is
  expect([patch('t-1', { photo: null }), patch('t-4', { iconFile: null })]).toEqual([current(), current()]);
});

test('one choice is one edit: the same again is none, and another change of the tile leaves it', () => {
  const layout = current();
  expect(patch('t-1', { iconFile: { file: 'asset:kachel' } }, layout)).toBe(layout);
  expect(tile(patch('t-2', { iconFile: { file: 'asset:plant' } }), 't-2').iconFile).toEqual({ file: 'asset:plant' });
  for (const change of [{ label: 'Kachel' }, { cols: 3 }, { size: 'wide' }, { tap: { do: 'rooms' } }, { template: { use: false } }] as TilePatch[]) expect([change, tile(patch('t-1', change), 't-1').iconFile]).toEqual([change, { file: 'asset:kachel' }]);
  const moved = applyEdit(layout, { type: 'move-tile', dashboardId: 'overview', tileId: 't-1', toSectionId: 'own:b', index: 0 });
  expect(section(moved, 'own:b').tiles[0]).toEqual(tile(layout, 't-1'));
});

test('one that cannot be kept, or on a tile that cannot have it, leaves what there is', () => {
  const layout = current();
  for (const file of ['kachel', 'https://example.org/a.svg', 'asset:Kachel', '']) for (const tileId of ['t-1', 't-4']) expect([file, tileId, patch(tileId, { iconFile: { file } }, layout) === layout]).toEqual([file, tileId, true]);
  expect(patch('t-1', { photo: 'hanglamp' }, layout)).toBe(layout);
  // a flow button has no photo, so choosing one there leaves its icon
  expect(patch('t-3', { photo: 'asset:hanglamp' }, layout)).toBe(layout);
  const others = deepFreeze(hubLayout([overview([ownSection('own:a', [tank('t-1'), camera('t-2'), clock('t-3')])])]));
  for (const tileId of ['t-1', 't-2', 't-3']) expect([tileId, patch(tileId, { iconFile: { file: 'asset:kachel' } }, others) === others]).toEqual([tileId, true]);
  expect(tile(patch('t-1', { spec: tank('t-1').spec }), 't-1')).not.toHaveProperty('iconFile');
});

test('another name goes to every tile with that icon in one edit, also on a dashboard that shows one tile; a photo with that name keeps its own', () => {
  const layout = current();
  const rename = (from: string, to: string): LayoutEdit => ({ type: 'rename-icon-file', from, to });
  const next = applyEdit(layout, rename('asset:kachel', 'asset:houtkachel'));
  expect(tilesOf(next).flatMap(({ id, iconFile }) => (iconFile ? [[id, iconFile]] : []))).toEqual([
    ['t-1', { file: 'asset:houtkachel' }], ['t-2', { file: 'asset:plant', colours: true }], ['t-3', { file: 'asset:houtkachel', colours: true }], ['t-6', { file: 'asset:houtkachel' }],
  ]);
  // back again is the layout it was, and what has another icon stays the same object
  expect(applyEdit(next, rename('asset:houtkachel', 'asset:kachel'))).toEqual(layout);
  expect([tile(next, 't-2') === tile(layout, 't-2'), section(next, 'own:b') === section(layout, 'own:b')]).toEqual([true, true]);
  for (const [from, to] of [['asset:nergens', 'asset:kachel'], ['asset:kachel', 'asset:kachel'], ['asset:kachel', 'Houtkachel'], ['kachel', 'asset:houtkachel'], ['asset:hanglamp', 'asset:lamp']] as const) expect([from, to, applyEdit(layout, rename(from, to)) === layout]).toEqual([from, to, true]);
  expect(applyEdit(layout, { type: 'rename-photo', from: 'asset:kachel', to: 'asset:houtkachel' })).toBe(layout);
});

// ----- a page of before -----

const BEFORE = KNOWN_KINDS.filter((kind) => kind !== 'icon-file');
/** What the hub keeps when a page that does not know them saves the layout after `change`. */
const saved = (change: (layout: HubLayout) => void, was = current()): HubLayout => {
  const layout = structuredClone(withoutIconFiles({ [ID]: was })[ID]!);
  change(layout);
  return keepIconFiles({ [ID]: deepFreeze(layout) }, { [ID]: was })[ID]!;
};

test('a page says it knows them, after what came before them', () => {
  expect(KNOWN_KINDS.slice(KNOWN_KINDS.indexOf('templates')).slice(0, 2)).toEqual(['templates', 'icon-file']);
  expect([knowsIconFile({ knows: [...KNOWN_KINDS] }), knowsIconFile({ knows: BEFORE }), knowsIconFile({}), knowsIconFile(null)]).toEqual([true, false, false, false]);
});

test('a page of before has none of them, and keeps every one, with the tile in another section too', () => {
  expect(JSON.stringify(withoutIconFiles({ [ID]: current() }))).not.toMatch(/iconFile|kachel"/);
  expect(tile(withoutIconFiles({ [ID]: current() })[ID]!, 't-1')).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { icon: 'thermostat' }));
  expect(saved(() => {})).toEqual(current());
  const moved = saved((layout) => { section(layout, 'own:b').tiles.unshift(...section(layout, 'own:a').tiles.splice(0, 2)); });
  const expected = withEveryIconFile();
  section(expected, 'own:b').tiles.unshift(...section(expected, 'own:a').tiles.splice(0, 2));
  expect(moved).toEqual(expected);
});

test('another icon that such a page chose counts, another name, size or value does not take the icon away', () => {
  const kept = saved((layout) => {
    tile(layout, 't-1').icon = 'bolt';
    tile(layout, 't-3').icon = 'park';
    Object.assign(tile(layout, 't-2'), { label: 'Plant', size: 'wide', spec: { ...tile(layout, 't-2').spec, capabilityId: 'measure_humidity' } });
  });
  expect(tile(kept, 't-1')).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { icon: 'bolt' }));
  expect(tile(kept, 't-3')).toEqual({ ...flowTile('t-3', 'f1'), icon: 'park' });
  expect(tile(kept, 't-2')).toMatchObject({ label: 'Plant', size: 'wide', iconFile: { file: 'asset:plant', colours: true } });
  // no icon of its own any more is another icon too, and so is a photo
  expect(tile(saved((layout) => { tile(layout, 't-1').icon = null; }), 't-1')).toEqual(sensorTile('t-1', 'd1'));
  expect(tile(saved((layout) => { tile(layout, 't-2').photo = 'asset:hanglamp'; }), 't-2')).toEqual(sensorTile('t-2', 'd2', 'measure_temperature', { photo: 'asset:hanglamp' }));
  // and on a tile that shows something else there, none comes
  expect(section(saved((layout) => { section(layout, 'own:a').tiles[1] = tank('t-2'); }), 'own:a').tiles[1]).toEqual(tank('t-2'));
});

test('a tile that such a page took away does not come back, and its icon neither', () => {
  const kept = saved((layout) => { section(layout, 'own:a').tiles = []; layout.dashboards.pop(); });
  expect(kept).toEqual(hubLayout([overview([ownSection('own:a'), ownSection('own:b', [sensorTile('t-5', 'd5')])])]));
});

test('a house the hub did not know, and one without them, come in as they are', () => {
  const plain = deepFreeze(hubLayout([overview([ownSection('own:a', [sensorTile('t-1', 'd1'), flowTile('t-2', 'f1')])]), board('d-2', []), board('d-3', null)]));
  expect(keepIconFiles({ [ID]: plain }, {})).toEqual({ [ID]: plain });
  expect(JSON.stringify(keepIconFiles({ [ID]: plain }, { [ID]: plain }))).toBe(JSON.stringify({ [ID]: plain }));
  expect(withoutIconFiles({ [ID]: plain })[ID]).toBe(plain);
});

test('one of them alone is worth a copy beside the layouts, and comes back from it', () => {
  const at = (partial: Partial<TileLayout>): boolean => hasLater({ [ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'd1', 'measure_temperature', partial)])])]) });
  expect([at({}), at({ icon: 'bolt' }), at({ iconFile: { file: 'asset:kachel' } })]).toEqual([false, false, true]);
  expect(keepLater({ [ID]: asOlderPage(current()) }, { [ID]: current() })).toEqual({ [ID]: current() });
});

test('through the hub: a page of before keeps them, a page of now that leaves one out really takes it away', () => {
  const hub = createSharedLayouts({ load: () => undefined, save: () => {} });
  const put = (layout: HubLayout, knows: readonly string[]) => {
    const { doc } = hub.put(hub.get().revision, structuredClone({ layouts: { [ID]: layout }, sectionSeeds: {}, knows }));
    return { revision: doc.revision, layout: fromHub(doc.layouts)[ID]! };
  };
  put(withEveryIconFile(), KNOWN_KINDS);
  // left out or sent along unread: nothing changes, so there is no new version
  expect([put(withoutIconFiles({ [ID]: current() })[ID]!, BEFORE), put(current(), BEFORE), put(asOlderPage(current()), ['widget'])]).toEqual([1, 1, 1].map((revision) => ({ revision, layout: current() })));
  const fewer = withEveryIconFile();
  delete tile(fewer, 't-1').iconFile;
  expect(put(fewer, KNOWN_KINDS)).toEqual({ revision: 2, layout: fewer });
  // a page of before that still has the old one brings nothing back
  expect(put(current(), BEFORE)).toEqual({ revision: 2, layout: fewer });
});
