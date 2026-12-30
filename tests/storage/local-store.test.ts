import { expect, test } from 'vitest';
import { DEFAULT_CONFIG, type AppConfig } from '../../src/storage/config';
import { createLocalConfigStore, KEPT_KEY, STORAGE_KEY } from '../../src/storage/local-store';
import { hasLater } from '../../src/layout/keep-widgets';
import { LIMITS, type HubLayout } from '../../src/layout/types';
import { defaultWall } from '../../src/wall/settings';
import { withEveryGesture } from '../helpers/gestures';
import { board, heroSection, hubLayout, overview, ownSection, sensorTile, tileIds } from '../helpers/layout';
import { listTile } from '../helpers/lists';
import { asOlderPage } from '../helpers/older-page';
import { album, backdrop, roomPhoto, withEveryPhoto } from '../helpers/photos';
import { popupTile } from '../helpers/popups';
import { withEveryTemplate } from '../helpers/templates';
import { withEveryIconFile } from '../helpers/icon-files';
import { noteTile, ownHero } from '../helpers/value-text';

const ID = '64a1b2c3d4e5f60718293a4b';

function memory(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(STORAGE_KEY, initial);
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
  };
}

test('nothing stored gives the defaults', async () => {
  expect(await createLocalConfigStore(memory()).load()).toEqual(DEFAULT_CONFIG);
});

test('save and load round-trip', async () => {
  const storage = memory();
  const store = createLocalConfigStore(storage);
  const config: AppConfig = { ...DEFAULT_CONFIG, connection: { homeyId: ID, localAddress: '192.168.1.50', apiKey: 'k' }, sectionSeeds: { 'type:lights': '#a6422a' }, language: 'en' };
  await store.save(config);
  expect(await createLocalConfigStore(storage).load()).toEqual(config);
});

test.each([['not json'], ['null'], ['[]'], ['{"version":99,"theme":{"seed":"#000000"}}']])('broken or newer data %s gives the defaults', async (stored) => {
  expect(await createLocalConfigStore(memory(stored)).load()).toEqual(DEFAULT_CONFIG);
});

test('partial data is completed and bad fields are replaced', async () => {
  const stored = JSON.stringify({ version: 1, connection: { apiKey: 'k' }, theme: { seed: 'groen', density: 'compact' } });
  expect(await createLocalConfigStore(memory(stored)).load()).toEqual({
    ...DEFAULT_CONFIG, connection: { homeyId: null, localAddress: null, apiKey: 'k' }, theme: { seed: '#3b6939', mode: 'auto', density: 'compact' },
  });
});

test('clearing the connection keeps the theme', async () => {
  const storage = memory();
  const store = createLocalConfigStore(storage);
  await store.save({ ...DEFAULT_CONFIG, connection: { homeyId: ID, localAddress: null, apiKey: 'k' }, theme: { seed: '#a6422a', mode: 'dark', density: 'compact' } });
  const cleared = await store.clearConnection();
  expect(cleared.connection).toEqual({ homeyId: null, localAddress: null, apiKey: null });
  expect(cleared.theme).toEqual({ seed: '#a6422a', mode: 'dark', density: 'compact' });
  expect(storage.data.get(STORAGE_KEY)).not.toContain('"k"');
});

test('a storage that throws does not break loading', async () => {
  const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => {} };
  expect(await createLocalConfigStore(broken).load()).toEqual(DEFAULT_CONFIG);
});

test('save rejects with the storage error', async () => {
  const broken = { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => {} };
  await expect(createLocalConfigStore(broken).save(DEFAULT_CONFIG)).rejects.toThrow('quota');
});

test('invalid section seeds, kinds and language are dropped', async () => {
  const stored = JSON.stringify({ version: 1, sectionSeeds: { lights: '#a6422a', climate: 'red', bogus: '#000000' }, language: 'fr', connection: { homeyId: '', localAddress: 5 } });
  const loaded = await createLocalConfigStore(memory(stored)).load();
  expect(loaded.sectionSeeds).toEqual({ 'type:lights': '#a6422a' });
  expect(loaded.language).toBeNull();
  expect(loaded.connection).toEqual({ homeyId: null, localAddress: null, apiKey: null });
});

test('a stored id or address of the wrong shape loads as null and the key is kept', async () => {
  const badId = JSON.stringify({ version: 1, connection: { homeyId: 'evil.example/x', localAddress: '192.168.1.50', apiKey: 'k' } });
  expect((await createLocalConfigStore(memory(badId)).load()).connection).toEqual({ homeyId: null, localAddress: '192.168.1.50', apiKey: 'k' });
  const badAddress = JSON.stringify({ version: 1, connection: { homeyId: ID, localAddress: 'evil.example', apiKey: 'k' } });
  expect((await createLocalConfigStore(memory(badAddress)).load()).connection).toEqual({ homeyId: ID, localAddress: null, apiKey: 'k' });
});

test('load returns a fresh object and defaults are protected', async () => {
  const store = createLocalConfigStore(memory());
  const first = await store.load();
  first.theme.seed = '#000000';
  first.sectionSeeds['type:lights'] = '#000000';
  expect(DEFAULT_CONFIG.theme.seed).toBe('#3b6939');
  expect(DEFAULT_CONFIG.sectionSeeds).toEqual({});
  expect((await store.load()).theme.seed).toBe('#3b6939');
});

test('version 1 section colours move to section ids', async () => {
  const storage = memory(JSON.stringify({ version: 1, sectionSeeds: { lights: '#112233', nonsense: '#112233' } }));
  const store = createLocalConfigStore(storage);
  expect(await store.load()).toMatchObject({ version: 3, sectionSeeds: { 'type:lights': '#112233' } });
  expect(Object.keys((await store.load()).sectionSeeds)).toEqual(['type:lights']);
});
test('section colours are kept by id and bad keys are dropped', async () => {
  const storage = memory('{"version":2,"sectionSeeds":{"type:lights":"#112233","zone:abc:lights":"#445566","x":"#112233","__proto__":"#112233","type:water":"red"}}');
  expect((await createLocalConfigStore(storage).load()).sectionSeeds).toEqual({ 'type:lights': '#112233', 'zone:abc:lights': '#445566' });
});
test('a colour for every section there can be is kept, and not without end', async () => {
  const kept = async (count: number) => {
    const many = Object.fromEntries(Array.from({ length: count }, (_, i) => [`zone:z${i}:lights`, '#112233']));
    return Object.keys((await createLocalConfigStore(memory(JSON.stringify({ version: 2, sectionSeeds: many }))).load()).sectionSeeds).length;
  };
  expect(await kept(LIMITS.dashboards * LIMITS.sectionsPerDashboard)).toBe(800);
  expect(await kept(5000)).toBe(800);
});
test('saving always writes version 3', async () => {
  const storage = memory(JSON.stringify({ version: 1, sectionSeeds: { lights: '#112233' } }));
  const store = createLocalConfigStore(storage);
  await store.save(await store.load());
  expect(JSON.parse(storage.data.get(STORAGE_KEY) ?? '{}')).toMatchObject({ version: 3, sectionSeeds: { 'type:lights': '#112233' } });
});

test('a stored seed for hero:main loads; a seed under a strange id does not', async () => {
  const stored = JSON.stringify({ version: 2, sectionSeeds: { 'hero:main': '#a6422a', 'hero main': '#3a5ba9', '<script>': '#3a5ba9' } });
  expect((await createLocalConfigStore(memory(stored)).load()).sectionSeeds).toEqual({ 'hero:main': '#a6422a' });
});

test('version 1 and 2 still load, without a layout', async () => {
  for (const version of [1, 2]) {
    const stored = JSON.stringify({ version, connection: { homeyId: ID, localAddress: null, apiKey: 'k' }, theme: { seed: '#a6422a', mode: 'dark', density: 'compact' }, language: 'en', layouts: { [ID]: hubLayout([overview([])]) } });
    expect(await createLocalConfigStore(memory(stored)).load()).toEqual({
      ...DEFAULT_CONFIG, connection: { homeyId: ID, localAddress: null, apiKey: 'k' }, theme: { seed: '#a6422a', mode: 'dark', density: 'compact' }, language: 'en',
    });
  }
});

const layout = () => hubLayout([overview([ownSection('own:s-a', [sensorTile('t-1', 'd1')])]), board('d-buiten', [], { name: 'Buiten' })], { known: ['d1'], names: { d1: 'Sensor' } });

test('a layout is saved and loaded under its Homey id', async () => {
  const storage = memory();
  await createLocalConfigStore(storage).save({ ...DEFAULT_CONFIG, layouts: { [ID]: layout() } });
  expect((await createLocalConfigStore(storage).load()).layouts).toEqual({ [ID]: layout() });
});

test('a layout under a key that is no Homey id is not loaded', async () => {
  const stored = JSON.stringify({ ...DEFAULT_CONFIG, layouts: { 'mock-homey': layout(), '../x': layout(), [ID]: layout() } });
  expect(Object.keys((await createLocalConfigStore(memory(stored)).load()).layouts)).toEqual([ID]);
});

test('a broken layout costs only itself', async () => {
  const stored = JSON.stringify({ ...DEFAULT_CONFIG, language: 'en', layouts: { [ID]: 'broken' } });
  expect(await createLocalConfigStore(memory(stored)).load()).toEqual({ ...DEFAULT_CONFIG, language: 'en' });
});

test('clearConnection keeps the layouts', async () => {
  const store = createLocalConfigStore(memory());
  await store.save({ ...DEFAULT_CONFIG, connection: { homeyId: ID, localAddress: null, apiKey: 'k' }, layouts: { [ID]: layout() } });
  const cleared = await store.clearConnection();
  expect(cleared.connection.apiKey).toBeNull();
  expect(cleared.layouts).toEqual({ [ID]: layout() });
});

test('the colours of own sections and heroes load by their id', async () => {
  const seeds = { 'own:s-ab12cd34': '#a6422a', 'hero:d-ab12cd34': '#3a5ba9' };
  expect((await createLocalConfigStore(memory(JSON.stringify({ version: 3, sectionSeeds: seeds }))).load()).sectionSeeds).toEqual(seeds);
});

test('the dashboard to start with is kept; what cannot be one is none', async () => {
  const storage = memory();
  const store = createLocalConfigStore(storage);
  await store.save({ ...DEFAULT_CONFIG, startBoard: 'd-1a2b' });
  expect((await store.load()).startBoard).toBe('d-1a2b');
  for (const wrong of [5, null, '', 'x'.repeat(61), '<b>', {}, undefined]) {
    storage.data.set(STORAGE_KEY, JSON.stringify({ ...DEFAULT_CONFIG, startBoard: wrong }));
    expect([wrong, (await store.load()).startBoard]).toEqual([wrong, null]);
  }
  expect(DEFAULT_CONFIG.startBoard).toBeNull();
});

test('what is set up for a wall tablet is kept, without a new version; what is wrong is the default', async () => {
  const storage = memory();
  const store = createLocalConfigStore(storage);
  const wall = { ...defaultWall(), on: true, after: 5 as const, hubs: { [ID]: { inside: { deviceId: 'd', capabilityId: 'measure_temperature' }, outside: null, tanks: { t: 'low' as const } } } };
  await store.save({ ...DEFAULT_CONFIG, wall });
  expect((await store.load()).wall).toEqual(wall);
  expect(JSON.parse(storage.data.get(STORAGE_KEY)!).version).toBe(3);
  storage.data.set(STORAGE_KEY, JSON.stringify({ ...DEFAULT_CONFIG, wall: { ...wall, after: 3 } }));
  expect((await store.load()).wall).toEqual({ ...wall, after: 2 });
  storage.data.set(STORAGE_KEY, JSON.stringify({ version: 2, theme: DEFAULT_CONFIG.theme }));
  expect((await store.load()).wall).toEqual(defaultWall());
});

test('what is of this device can be had at once, without waiting', async () => {
  const storage = memory();
  const store = createLocalConfigStore(storage);
  expect(store.peek!()).toEqual({ theme: DEFAULT_CONFIG.theme, language: null, startBoard: null, wall: defaultWall() });
  const mine = { theme: { seed: '#a6422a', mode: 'dark' as const, density: 'compact' as const }, language: 'en' as const, startBoard: 'd-1', wall: { ...defaultWall(), on: true } };
  await store.save({ ...DEFAULT_CONFIG, ...mine });
  expect(store.peek!()).toEqual(mine);
  expect(createLocalConfigStore(memory('not json')).peek!().wall).toEqual(defaultWall());
  const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => {}, removeItem: () => {} };
  expect(createLocalConfigStore(broken).peek!().wall).toEqual(defaultWall());
});

// ----- a page of before in the same browser -----

const slots = { out: { deviceId: 'd-out' } };
const later = (): HubLayout => hubLayout([
  { ...overview([
    ownSection('own:s-a', [popupTile('t-1'), sensorTile('t-2', 'd2'), noteTile('t-3', 'Binnen', { text: 'Binnen {out}', slots })], { name: 'Klimaat', heading: false, folded: true, title: { text: 'Klimaat {out}', slots }, counter: false }),
    ownSection('own:s-b', []),
  ]), greeting: { text: 'Hallo {out}', slots } },
  board('d-buiten', [], { name: 'Buiten', inBar: false }),
], { known: ['d-t-1', 'd2'], names: { d2: 'Twee', 'd-out': 'Buiten' }, roomsOpen: 'popup', houseSlots: slots });

/** What a page of before writes: the whole key, without what it does not know, after `change`. */
function writtenBefore(storage: ReturnType<typeof memory>, change: (layout: HubLayout) => void = () => {}): void {
  const config = JSON.parse(storage.data.get(STORAGE_KEY)!) as AppConfig;
  const layout = asOlderPage(config.layouts[ID]!);
  change(layout);
  storage.setItem(STORAGE_KEY, JSON.stringify({ ...config, layouts: { [ID]: layout } }));
}
const keeping = async (layout = later()) => {
  const storage = memory();
  await createLocalConfigStore(storage).save({ ...DEFAULT_CONFIG, layouts: { [ID]: layout } });
  return { storage, load: async () => (await createLocalConfigStore(storage).load()).layouts[ID]! };
};
const sectionsOf = (layout: HubLayout) => layout.dashboards[0]!.sections!;

test('a page of before that moves a tile in this browser loses no text with values and no pop-up', async () => {
  const { storage, load } = await keeping();
  expect(await load()).toEqual(later());
  writtenBefore(storage, (layout) => { sectionsOf(layout)[1]!.tiles.push(sectionsOf(layout)[0]!.tiles.shift()!); });
  expect(storage.data.get(STORAGE_KEY)).not.toMatch(/greeting|popup|folded|inBar|roomsOpen|houseSlots/);
  const moved = later();
  sectionsOf(moved)[1]!.tiles.push(sectionsOf(moved)[0]!.tiles.shift()!);
  expect(await load()).toEqual(moved);
  // in the order it had, so that what another tab shows already is seen to be the same
  expect(JSON.stringify((await load()).dashboards)).toBe(JSON.stringify(moved.dashboards));
});

test('what a page of before changed or took away in this browser counts, as on the hub', async () => {
  const { storage, load } = await keeping();
  writtenBefore(storage, (layout) => {
    const [section] = sectionsOf(layout);
    section!.name = 'Weer';
    section!.tiles.shift();
    section!.tiles[0]!.tap = { do: 'nothing' };
    layout.dashboards.pop();
  });
  const expected = later();
  // the count beside the title comes back with a plain name
  const { title: _title, counter: _counter, ...rest } = sectionsOf(expected)[0]!;
  const [, second, note] = rest.tiles;
  expected.dashboards = [{ ...expected.dashboards[0]!, sections: [{ ...rest, name: 'Weer', tiles: [{ ...second!, tap: { do: 'nothing' } }, note!] }, sectionsOf(expected)[1]!] }];
  expect(await load()).toEqual(expected);
});

test('what a page of now takes away stays away, also after a page of before', async () => {
  const { storage, load } = await keeping();
  const { greeting: _greeting, ...first } = later().dashboards[0]!;
  const without = { ...later(), dashboards: [first, later().dashboards[1]!] };
  await createLocalConfigStore(storage).save({ ...DEFAULT_CONFIG, layouts: { [ID]: without } });
  writtenBefore(storage);
  expect(await load()).toEqual(without);
  // and with the last of it the copy goes too
  await createLocalConfigStore(storage).save({ ...DEFAULT_CONFIG, layouts: { [ID]: layout() } });
  expect([...storage.data.keys()]).toEqual([STORAGE_KEY]);
  expect(await load()).toEqual(layout());
});

test('a layout without texts with values or pop-ups is one key, letter by letter as before', async () => {
  const config: AppConfig = { ...DEFAULT_CONFIG, layouts: { [ID]: layout() } };
  const { storage } = await keeping(layout());
  expect([...storage.data]).toEqual([[STORAGE_KEY, JSON.stringify(config)]]);
});

test('a copy that is of nothing here, or that cannot be read, changes nothing', async () => {
  const { storage, load } = await keeping(layout());
  for (const wrong of ['not json', 'null', '[]', '5', JSON.stringify({ [ID]: 'x', 'mock-homey': later() }), JSON.stringify({ ['f'.repeat(24)]: later() })]) {
    storage.data.set(KEPT_KEY, wrong);
    expect([wrong, await load()]).toEqual([wrong, layout()]);
  }
  storage.data.clear();
  storage.data.set(KEPT_KEY, JSON.stringify({ [ID]: later() }));
  expect(await createLocalConfigStore(storage).load()).toEqual(DEFAULT_CONFIG);
});

test('without room for the copy it goes, and the dashboards themselves are saved', async () => {
  const text = (layout: HubLayout): string => JSON.stringify({ ...DEFAULT_CONFIG, layouts: { [ID]: layout } });
  const renamed = (): HubLayout => ({ ...later(), dashboards: [later().dashboards[0]!, { ...later().dashboards[1]!, name: 'Een langere naam' }] });
  // the copy is what comes too much: refused itself, or taking the room of the dashboards
  const both = text(renamed()).length + JSON.stringify({ [ID]: renamed() }).length;
  for (const room of [text(renamed()).length + 10, both - 5]) {
    const { storage } = await keeping();
    const refused: string[] = [];
    const full = {
      ...storage,
      setItem: (key: string, value: string) => {
        const others = [...storage.data].filter(([other]) => other !== key).reduce((sum, [, kept]) => sum + kept.length, 0);
        if (others + value.length > room) { refused.push(key); throw new Error('quota'); }
        storage.setItem(key, value);
      },
    };
    await createLocalConfigStore(full).save({ ...DEFAULT_CONFIG, layouts: { [ID]: renamed() } });
    expect([refused, [...storage.data]]).toEqual([[room === both - 5 ? STORAGE_KEY : KEPT_KEY], [[STORAGE_KEY, text(renamed())]]]);
  }
  // with room for both they are both there
  expect([...(await keeping()).storage.data.keys()].sort()).toEqual([STORAGE_KEY, KEPT_KEY]);
});

test('each text with values and each pop-up is worth a copy, anything else is not', () => {
  const at = (partial: Partial<HubLayout>, section: Partial<ReturnType<typeof ownSection>> = {}, dashboard = {}) =>
    hasLater({ [ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [], section)], dashboard)], partial) });
  expect(hasLater({})).toBe(false);
  expect(at({ grouping: 'zone', rooms: false }, { span: 2, frame: false, heading: false, tiles: [popupTile('t-1', { do: 'rooms' }), noteTile('t-2', 'Hoi')] }, { chart: 'solar', arrangement: { kind: 'grid', columns: 2 } })).toBe(false);
  const text = { text: '{time}' };
  for (const [name, found] of Object.entries({
    greeting: at({}, {}, { greeting: text }), inBar: at({}, {}, { inBar: false }), automatic: hasLater({ [ID]: hubLayout([{ ...overview(null), greeting: text }]) }),
    title: at({}, { title: text }), counter: at({}, { counter: false }), folded: at({}, { folded: true }),
    tap: at({}, { tiles: [popupTile('t-1')] }), note: at({}, { tiles: [noteTile('t-1', 'x', text)] }),
    heroName: hasLater({ [ID]: hubLayout([overview([heroSection('hero:main', ownHero({ nameText: text }))])]) }),
    heroLine: hasLater({ [ID]: hubLayout([overview([heroSection('hero:main', ownHero({ lineText: text }))])]) }),
    themeSlots: at({ themeSlots: { glas: slots } }), houseSlots: at({ houseSlots: slots }), roomsOpen: at({ roomsOpen: 'popup' }),
  })) expect([name, found]).toEqual([name, true]);
});

test('a page of before that moves a tile in this browser loses no list: it stands in its place, with its store, its name, its size and its conditions', async () => {
  const show = [{ value: { deviceId: 'd2', capabilityId: 'alarm_contact' }, is: true }];
  const lists = (): HubLayout => hubLayout([
    overview([ownSection('own:s-a', [sensorTile('t-1', 'd1'), listTile('t-list', undefined, undefined, { cols: 3, rows: 2, show }), sensorTile('t-2', 'd2')]), ownSection('own:s-b', [])]),
    board('d-1', [ownSection('own:s-c', [listTile('t-same')])]),
  ]);
  const { storage, load } = await keeping(lists());
  expect(await load()).toEqual(lists());
  writtenBefore(storage, (layout) => { sectionsOf(layout)[1]!.tiles.push(sectionsOf(layout)[0]!.tiles.pop()!); });
  expect(storage.data.get(STORAGE_KEY)).not.toMatch(/"list"/);
  const moved = lists();
  sectionsOf(moved)[1]!.tiles.push(sectionsOf(moved)[0]!.tiles.pop()!);
  expect(await load()).toEqual(moved);
  // one that a page of now took away stays away, and a section that the page of before took away takes its list along
  const one = lists();
  one.dashboards.pop();
  await createLocalConfigStore(storage).save({ ...DEFAULT_CONFIG, layouts: { [ID]: one } });
  writtenBefore(storage);
  expect(await load()).toEqual(one);
  writtenBefore(storage, (layout) => { sectionsOf(layout).shift(); });
  expect((await load()).dashboards.map((d) => d.sections!.map((s) => s.id))).toEqual([['own:s-b']]);
  expect(tileIds(await load(), 'overview', 'own:s-b')).toEqual([]);
});

test('a list is worth a copy, also without anything else that is new; another widget is not', async () => {
  const layout = (tile: ReturnType<typeof listTile>): HubLayout => hubLayout([overview(null), board('d-1', [ownSection('own:a', [tile])])]);
  expect([hasLater({ [ID]: layout(listTile('t-1')) }), hasLater({ [ID]: layout(noteTile('t-1', 'Hoi')) })]).toEqual([true, false]);
  const { storage } = await keeping(layout(listTile('t-1')));
  expect([...storage.data.keys()].sort()).toEqual([STORAGE_KEY, KEPT_KEY]);
  await createLocalConfigStore(storage).save({ ...DEFAULT_CONFIG, layouts: { [ID]: layout(noteTile('t-1', 'Hoi')) } });
  expect([...storage.data.keys()]).toEqual([STORAGE_KEY]);
});

test('a page of before in this browser loses no photo and no album; another icon it chose, and a section it took away, count', async () => {
  const { storage, load } = await keeping(withEveryPhoto());
  expect(await load()).toEqual(withEveryPhoto());
  const own = (layout: HubLayout) => layout.dashboards[1]!.sections!;
  writtenBefore(storage, (layout) => { own(layout)[2]!.tiles.push(own(layout)[1]!.tiles.pop()!); });
  expect(storage.data.get(STORAGE_KEY)).not.toMatch(/asset:|albums|roomPhotos/);
  const moved = withEveryPhoto();
  own(moved)[2]!.tiles.push(own(moved)[1]!.tiles.pop()!);
  expect(await load()).toEqual(moved);
  expect(JSON.stringify((await load()).dashboards)).toBe(JSON.stringify(moved.dashboards));
  writtenBefore(storage, (layout) => { own(layout)[1]!.tiles[0]!.icon = 'bolt'; own(layout).pop(); });
  const { photo: _photo, ...tile } = own(withEveryPhoto())[1]!.tiles[0]!;
  expect(own(await load())).toEqual([own(moved)[0]!, { ...own(moved)[1]!, tiles: [{ ...tile, icon: 'bolt' }] }]);
  // what a page of now takes away stays away, and with the last photo the copy goes too
  const fewer = { ...withEveryPhoto(), albums: [album('a-leeg', '')], roomPhotos: { 'z-2': roomPhoto('zolder', { page: false }) } };
  await createLocalConfigStore(storage).save({ ...DEFAULT_CONFIG, layouts: { [ID]: fewer } });
  writtenBefore(storage);
  expect(await load()).toEqual(fewer);
  await createLocalConfigStore(storage).save({ ...DEFAULT_CONFIG, layouts: { [ID]: asOlderPage(fewer) } });
  expect([...storage.data.keys()]).toEqual([STORAGE_KEY]);
});

test('a photo in any place, and an album without photos, is worth a copy', () => {
  const at = (partial: Partial<HubLayout>, section: Partial<ReturnType<typeof ownSection>> = {}, dashboard = {}) =>
    hasLater({ [ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [], section)], dashboard)], partial) });
  expect({
    board: at({}, {}, { backdrop: backdrop('zee') }), automatic: hasLater({ [ID]: hubLayout([{ ...overview(null), backdrop: backdrop('zee') }]) }), section: at({}, { backdrop: backdrop('zee') }),
    tile: at({}, { tiles: [sensorTile('t-1', 'd1', 'measure_temperature', { photo: 'asset:zee' })] }), all: at({ backdrop: backdrop('zee') }), room: at({ roomPhotos: { 'z-1': roomPhoto('zee') } }), album: at({ albums: [album('a-1', '')] }),
  }).toEqual({ board: true, automatic: true, section: true, tile: true, all: true, room: true, album: true });
});

test('a page of before in this browser loses no hold, no double tap and no choice of screens: they are back at the next page of now', async () => {
  const { storage, load } = await keeping(withEveryGesture());
  expect(await load()).toEqual(withEveryGesture());
  const parts = (layout: HubLayout) => layout.dashboards[0]!.sections!;
  writtenBefore(storage, (layout) => { parts(layout)[2]!.tiles.push(parts(layout)[1]!.tiles.shift()!); });
  expect(storage.data.get(STORAGE_KEY)).not.toMatch(/"(hold|double|screens)"/);
  const moved = withEveryGesture();
  parts(moved)[2]!.tiles.push(parts(moved)[1]!.tiles.shift()!);
  expect(await load()).toEqual(moved);
  expect(JSON.stringify((await load()).dashboards)).toBe(JSON.stringify(moved.dashboards));
  // a tile it took away leaves nothing, and what a page of now takes away stays away
  writtenBefore(storage, (layout) => { parts(layout)[2]!.tiles.pop(); });
  expect(JSON.stringify(await load())).not.toContain('t-1');
  const fewer = structuredClone(moved);
  delete parts(fewer)[1]!.screens;
  delete parts(fewer)[2]!.tiles[1]!.hold;
  await createLocalConfigStore(storage).save({ ...DEFAULT_CONFIG, layouts: { [ID]: fewer } });
  writtenBefore(storage);
  expect(await load()).toEqual(fewer);
  await createLocalConfigStore(storage).save({ ...DEFAULT_CONFIG, layouts: { [ID]: asOlderPage(fewer) } });
  expect([...storage.data.keys()]).toEqual([STORAGE_KEY]);
});

test('a page of before in this browser loses no template of a tile, nor the names of its devices; a tile it took away or made another kind of has none', async () => {
  const { storage, load } = await keeping(withEveryTemplate());
  expect(await load()).toEqual(withEveryTemplate());
  const parts = (layout: HubLayout) => layout.dashboards[0]!.sections!;
  writtenBefore(storage, (layout) => { parts(layout)[1]!.tiles.push(parts(layout)[0]!.tiles.shift()!); });
  expect(storage.data.get(STORAGE_KEY)).not.toMatch(/"template"|Vermogen/);
  const moved = withEveryTemplate();
  parts(moved)[1]!.tiles.push(parts(moved)[0]!.tiles.shift()!);
  expect(await load()).toEqual(moved);
  expect(JSON.stringify((await load()).dashboards)).toBe(JSON.stringify(moved.dashboards));
  writtenBefore(storage, (layout) => { parts(layout)[0]!.tiles.shift(); parts(layout)[0]!.tiles[0] = sensorTile('t-3', 'd3'); });
  expect(parts(await load())[0]!.tiles).toEqual([sensorTile('t-3', 'd3'), parts(moved)[0]!.tiles[2]]);
  // what a page of now takes away stays away, and with the last template the copy goes too
  const fewer = withEveryTemplate();
  delete parts(fewer)[0]!.tiles[0]!.template;
  await createLocalConfigStore(storage).save({ ...DEFAULT_CONFIG, layouts: { [ID]: fewer } });
  writtenBefore(storage);
  expect((await load()).dashboards).toEqual(fewer.dashboards);
  await createLocalConfigStore(storage).save({ ...DEFAULT_CONFIG, layouts: { [ID]: asOlderPage(fewer) } });
  expect([...storage.data.keys()]).toEqual([STORAGE_KEY]);
});

test('a page of before in this browser loses no icon of the library; another icon it chose, and a tile it took away, count', async () => {
  const { storage, load } = await keeping(withEveryIconFile());
  expect(await load()).toEqual(withEveryIconFile());
  const own = (layout: HubLayout) => layout.dashboards[0]!.sections![0]!;
  writtenBefore(storage, (layout) => { own(layout).tiles.reverse(); });
  expect(storage.data.get(STORAGE_KEY)).not.toMatch(/iconFile|asset:/);
  const turned = withEveryIconFile();
  own(turned).tiles.reverse();
  expect(await load()).toEqual(turned);
  expect(JSON.stringify((await load()).dashboards)).toBe(JSON.stringify(turned.dashboards));
  writtenBefore(storage, (layout) => { own(layout).tiles.shift(); own(layout).tiles[2]!.icon = 'bolt'; });
  expect(own(await load()).tiles).toEqual([own(turned).tiles[1], own(turned).tiles[2], sensorTile('t-1', 'd1', 'measure_temperature', { icon: 'bolt' })]);
  // what a page of now takes away stays away, and with the last one the copy goes too
  const fewer = withEveryIconFile();
  delete own(fewer).tiles[0]!.iconFile;
  await createLocalConfigStore(storage).save({ ...DEFAULT_CONFIG, layouts: { [ID]: fewer } });
  writtenBefore(storage);
  expect(await load()).toEqual(fewer);
  await createLocalConfigStore(storage).save({ ...DEFAULT_CONFIG, layouts: { [ID]: asOlderPage(fewer) } });
  expect([...storage.data.keys()]).toEqual([STORAGE_KEY]);
});
