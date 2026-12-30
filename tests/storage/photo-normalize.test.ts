import { expect, test } from 'vitest';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { KNOWN_KINDS } from '../../src/layout/keep-widgets';
import { LIMITS, type Album, type HubLayout, type TileLayout } from '../../src/layout/types';
import { createDefaultConfig } from '../../src/storage/config';
import { hubChoices, mergeChoices, normalizeHubLayout } from '../../src/storage/layout-normalize';
import { createLocalConfigStore } from '../../src/storage/local-store';
import { board, flowTile, heroSection, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';
import { album, backdrop, roomPhoto, withEveryPhoto } from '../helpers/photos';

const ID = '5f2a00000000000000000c81';
const round = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const read = (layout: unknown): HubLayout => normalizeHubLayout(round(layout))!;
/** What cannot be the name of a photo. */
const NO_PHOTO = [undefined, null, 7, {}, '', 'avondmeer', 'asset:', 'asset:Avondmeer', 'asset:2-meren', `asset:${'a'.repeat(41)}`, 'asset:a/b', 'asset:meer\n', 'https://example.org/meer.jpg', 'data:image/png;base64,AAAA', 'url("asset:meer")'];
/** What the overview that fills itself keeps of a photo behind it. */
const behind = (raw: unknown) => read({ dashboards: [{ ...overview(null), backdrop: raw }] }).dashboards[0]!.backdrop;

test('a photo comes back as it was from every place', () => {
  expect(read(withEveryPhoto())).toEqual(withEveryPhoto());
  expect(read(read(withEveryPhoto()))).toEqual(withEveryPhoto());
});

test('every photo comes back through the storage of a browser and the hub', async () => {
  const map = new Map<string, string>();
  const storage = { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { map.set(key, value); }, removeItem: (key: string) => { map.delete(key); } };
  await createLocalConfigStore(storage).save({ ...createDefaultConfig(), layouts: { [ID]: withEveryPhoto() } });
  expect((await createLocalConfigStore(storage).load()).layouts[ID]).toEqual(withEveryPhoto());

  let kept: unknown;
  const hub = createSharedLayouts({ load: () => undefined, save: (doc) => { kept = round(doc); } });
  expect(hub.put(0, round({ layouts: { [ID]: withEveryPhoto() }, sectionSeeds: {}, knows: KNOWN_KINDS })).doc.layouts[ID]).toEqual(withEveryPhoto());
  expect(createSharedLayouts({ load: () => kept, save: () => {} }).get().layouts[ID]).toEqual(withEveryPhoto());
});

test('a photo is only ever a name of the library; without one nothing of it stays', () => {
  for (const file of NO_PHOTO) {
    const raw = { file, focus: [10, 20], phone: true, veil: 40 };
    const layout = read({
      dashboards: [{ ...overview(null), backdrop: raw }, { ...board('d-1', []), sections: [{ ...ownSection('own:a', [{ ...sensorTile('t-1', 'd1'), photo: file } as TileLayout]), backdrop: raw }] }],
      known: [], names: {}, backdrop: raw, roomPhotos: { 'z-1': raw }, albums: [{ id: 'a-1', name: 'Zomer', photos: [file, 'asset:zee'] }],
    });
    expect([file, layout]).toEqual([file, hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'd1')])])], { albums: [album('a-1', 'Zomer', 'zee')] })]);
  }
  for (const raw of [null, 'asset:meer', [], 5]) expect([raw, behind(raw)]).toEqual([raw, undefined]);
  expect(behind({ file: `asset:${'a'.repeat(40)}` })).toEqual(backdrop('a'.repeat(40)));
});

test('what stays in view is in whole percents of the photo, and in the middle when it is wrong', () => {
  const focus = (raw: unknown) => behind({ ...backdrop('meer'), focus: raw })!.focus;
  expect([[30, 65], [33.4, 66.6], [-3, 140], [-0.2, 100.4]].map(focus)).toEqual([[30, 65], [33, 67], [0, 100], [0, 100]]);
  for (const raw of [undefined, null, 'midden', [], [30], ['30', '65'], [null, 65], { x: 30, y: 65 }]) expect([raw, focus(raw)]).toEqual([raw, [50, 50]]);
  expect(read({ dashboards: [], roomPhotos: { 'z-1': { file: 'asset:meer', focus: [120, 'x'] } } }).roomPhotos).toEqual({ 'z-1': roomPhoto('meer') });
});

test('a veil is a whole number from 0 to 90; any other is one that is measured', () => {
  const veil = (raw: unknown) => { const kept = behind({ ...backdrop('meer'), veil: raw })!; return Object.hasOwn(kept, 'veil') ? kept.veil : 'measured'; };
  expect([0, 45, 90, 90.4, 66.6].map(veil)).toEqual([0, 45, 90, 90, 67]);
  for (const raw of [91, -1, '50', null, undefined, true, [50]]) expect([raw, veil(raw)]).toEqual([raw, 'measured']);
});

test('a photo is on a phone too, unless it was turned off there; that of a room is behind its page, unless that was turned off', () => {
  for (const raw of [undefined, null, 1, 'nee', true]) expect([raw, behind({ file: 'asset:meer', phone: raw })!.phone]).toEqual([raw, true]);
  expect(behind({ file: 'asset:meer', phone: false })!.phone).toBe(false);
  const room = (page: unknown) => read({ dashboards: [], roomPhotos: { 'z-1': { file: 'asset:meer', page } } }).roomPhotos!['z-1'];
  for (const raw of [undefined, null, 0, 'nee', true]) expect([raw, room(raw)]).toEqual([raw, roomPhoto('meer')]);
  expect(room(false)).toEqual(roomPhoto('meer', { page: false }));
});

test('there is never a photo behind a hero', () => {
  const layout = hubLayout([overview([{ ...heroSection(), backdrop: backdrop('meer') }, ownSection('own:a')])]);
  expect(read(layout)).toEqual(hubLayout([overview([heroSection(), ownSection('own:a')])]));
});

test('at most four sections of a dashboard have a photo: the ones after that lose theirs, on every dashboard by itself', () => {
  const sections = (from: string) => ['a', 'b', 'c', 'd', 'e', 'f'].map((id, index) => ownSection(`own:${from}${id}`, [sensorTile(`t-${from}${id}`, 'd1')], index === 1 ? {} : { backdrop: backdrop(`foto-${id}`) }));
  const layout = read(hubLayout([overview(sections('x')), board('d-1', sections('y'))]));
  for (const { sections: kept } of layout.dashboards) {
    expect(kept!.map((section) => section.backdrop?.file ?? null)).toEqual(['asset:foto-a', null, 'asset:foto-c', 'asset:foto-d', 'asset:foto-e', null]);
    expect(kept!.flatMap((section) => section.tiles)).toHaveLength(6);
  }
  expect(LIMITS.photoSections).toBe(4);
});

test('a photo in the place of an icon is for a tile of a device, not for a tank or a camera', () => {
  const tiles = [
    flowTile('t-flow', 'f1'),
    tileLayout({ kind: 'widget', id: 't-widget', size: 'wide', widget: 'clock', settings: {} }),
    tileLayout({ kind: 'camera', id: 't-camera', deviceId: 'd', size: 'wide' }),
    tileLayout({ kind: 'tank', id: 't-tank', deviceId: 'd', size: 'single', levelCapabilityId: null, volumeCapabilityId: null, capacityCapabilityId: null }),
    tileLayout({ kind: 'light', id: 't-light', deviceId: 'd', size: 'single', onoffCapabilityId: null, dimCapabilityId: 'dim' }),
    tileLayout({ kind: 'guard', id: 't-guard', deviceId: 'd', size: 'single' }),
    tileLayout({ kind: 'multi', id: 't-multi', deviceId: 'd', size: 'wide', capabilityIds: ['a', 'b'] }),
  ];
  const layout = read(hubLayout([overview([ownSection('own:a', tiles.map((tile) => ({ ...tile, photo: 'asset:lamp' })))])]));
  const kept = layout.dashboards[0]!.sections![0]!.tiles;
  expect(kept).toHaveLength(tiles.length);
  expect(kept.filter((tile) => tile.photo === 'asset:lamp').map((tile) => tile.id)).toEqual(['t-light', 't-guard', 't-multi']);
  expect(kept.filter((tile) => Object.hasOwn(tile, 'photo'))).toHaveLength(3);
});

test('an own icon stays beside the photo, for when there is no photo', () => {
  expect(read(withEveryPhoto()).dashboards[1]!.sections![1]!.tiles[0]).toMatchObject({ icon: 'park', photo: 'asset:hanglamp' });
});

test('there are twenty albums of a hundred photos, each photo once; an album can be empty and have no name', () => {
  const names = Array.from({ length: LIMITS.albumPhotos + 1 }, (_, i) => `foto-${i}`);
  const albums = Array.from({ length: LIMITS.albums + 1 }, (_, i) => album(`a-${i}`, `Album ${i}`));
  expect([LIMITS.albums, LIMITS.albumPhotos]).toEqual([20, 100]);
  expect(hubChoices({ albums }).albums).toEqual(albums.slice(0, 20));
  expect(hubChoices({ albums: [album('a-1', 'Veel', ...names)] }).albums).toEqual([album('a-1', 'Veel', ...names.slice(0, 100))]);
  expect(hubChoices({ albums: [album('a-1', 'Dubbel', 'zee', 'kade', 'zee')] }).albums).toEqual([album('a-1', 'Dubbel', 'zee', 'kade')]);
  expect(hubChoices({ albums: [{ id: 'a-1' }, { id: 'a-2', name: 7, photos: 'x' }, { id: 'a-3', name: `  ${'n'.repeat(70)}`, photos: [] }] }).albums)
    .toEqual([album('a-1', ''), album('a-2', ''), album('a-3', 'n'.repeat(LIMITS.nameLength))]);
});

test('an album has an id of its own; what is no album falls away', () => {
  const albums = [album('a-1', 'Eerste'), album('a-1', 'Nog een'), album('__proto__', 'x'), album('a 1', 'x'), album('', 'x'), album('a'.repeat(41), 'x'), null, 'a-2', { name: 'x', photos: [] }];
  expect(hubChoices({ albums }).albums).toEqual([album('a-1', 'Eerste')]);
  for (const raw of [null, {}, 'x', [], [null]]) expect([raw, hubChoices({ albums: raw })]).toEqual([raw, {}]);
});

test('a photo of a room is of a room: not of devices in none, and not under a name every object has', () => {
  const roomPhotos = JSON.parse(`{"__proto__":${JSON.stringify(roomPhoto('a'))},"constructor":${JSON.stringify(roomPhoto('b'))},"none":${JSON.stringify(roomPhoto('c'))},"z-1":${JSON.stringify(roomPhoto('d'))}}`) as unknown;
  expect(hubChoices({ roomPhotos })).toEqual({ roomPhotos: { 'z-1': roomPhoto('d') } });
  for (const raw of [null, [], 'x', {}, { none: roomPhoto('a') }]) expect([raw, hubChoices({ roomPhotos: raw })]).toEqual([raw, {}]);
});

// ----- two at the same time -----

const albumsTo = (count: number, ...more: string[]) => [...Array.from({ length: count }, (_, i) => `a-${i}`), ...more].map((id) => album(id, id));
const idsOf = (albums: Album[] | undefined) => albums?.map(({ id }) => id);

test('with no room for the album of both, the one that is there already stays and the one that comes to it does not', () => {
  const full = LIMITS.albums;
  const was = { albums: albumsTo(full - 1) };
  for (const wins of ['here', 'there'] as const) {
    // both make one
    expect(idsOf(mergeChoices({ albums: albumsTo(full - 1, 'a-theirs') }, was, { albums: albumsTo(full - 1, 'a-mine') }, wins).albums)).toEqual(idsOf(albumsTo(full - 1, 'a-theirs')));
    // of two that come to it the first still fits
    expect(idsOf(mergeChoices({ albums: albumsTo(full - 2, 'a-theirs') }, { albums: albumsTo(full - 2) }, { albums: albumsTo(full - 2, 'a-mine', 'a-more') }, wins).albums))
      .toEqual([...idsOf(albumsTo(full - 2))!, 'a-mine', 'a-theirs']);
    // one was taken away here and is put back, while another came in its place there
    const [gone, ...others] = albumsTo(full);
    expect(idsOf(mergeChoices({ albums: [...others, album('a-theirs', 'x')] }, { albums: others }, { albums: [gone!, ...others] }, wins).albums)).toEqual([...idsOf(others)!, 'a-theirs']);
    // and with room for both, both stay
    expect(idsOf(mergeChoices({ albums: albumsTo(3, 'a-theirs') }, { albums: albumsTo(3) }, { albums: albumsTo(3, 'a-mine') }, wins).albums)).toEqual(['a-0', 'a-1', 'a-2', 'a-mine', 'a-theirs']);
  }
});

test('the photo of a room that is there already stays too, when there are too many for both', () => {
  const many = (...more: string[]) => Object.fromEntries([...Array.from({ length: 199 }, (_, i) => `z-${i}`), ...more].map((id) => [id, roomPhoto('keuken')]));
  const merged = mergeChoices({ roomPhotos: many('z-theirs') }, { roomPhotos: many() }, { roomPhotos: many('z-mine') }, 'here').roomPhotos!;
  expect([Object.keys(merged).length, 'z-theirs' in merged, 'z-mine' in merged]).toEqual([200, true, false]);
});
