import { expect, test } from 'vitest';
import { canPhoto, mapPhotos, photoRef, photosIn } from '../../src/layout/photos';
import { board, deepFreeze, heroSection, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';
import { album, backdrop, EVERY_PHOTO, PLAN_PHOTOS, roomPhoto, withEveryPhoto, withPlanPhotos } from '../helpers/photos';

test('a photo is named by "asset:" and a name of the library, and by nothing else', () => {
  expect(photoRef('asset:avondmeer')).toBe('asset:avondmeer');
  for (const raw of [undefined, null, 5, ['asset:avondmeer'], '', 'avondmeer', 'asset:', 'asset:Meer', 'https://example.org/a.jpg', 'data:image/png;base64,AA']) expect([raw, photoRef(raw)]).toEqual([raw, null]);
});

test('every place a photo stands is named, and a place without one is not', () => {
  const found = photosIn(withEveryPhoto());
  expect(found.map(({ file }) => file)).toEqual(EVERY_PHOTO);
  expect(found.map(({ place }) => place)).toEqual([
    { at: 'board', dashboardId: 'overview' },
    { at: 'board', dashboardId: 'd-1' },
    { at: 'section', dashboardId: 'd-1', sectionId: 'own:a' },
    { at: 'tile', dashboardId: 'd-1', tileId: 't-1' },
    { at: 'tile', dashboardId: 'd-1', tileId: 't-3' },
    { at: 'all' },
    { at: 'room', roomId: 'z-1' },
    { at: 'room', roomId: 'z-2' },
    { at: 'album', albumId: 'a-zomer' },
    { at: 'album', albumId: 'a-zomer' },
  ]);
  expect(photosIn(hubLayout([overview(null), board('d-1', [heroSection(), ownSection('own:a', [sensorTile('t-1', 'd1')])])]))).toEqual([]);
});

test('another name goes to every place with that photo, and to no other', () => {
  const layout = deepFreeze(withEveryPhoto());
  for (const from of EVERY_PHOTO) {
    const next = mapPhotos(layout, (file) => (file === from ? 'asset:nieuw' : file));
    expect([from, photosIn(next)]).toEqual([from, photosIn(layout).map(({ file, place }) => ({ file: file === from ? 'asset:nieuw' : file, place }))]);
  }
});

test('when nothing changes it is the same layout, and what does not change stays the same object', () => {
  const layout = deepFreeze(withEveryPhoto());
  expect(mapPhotos(layout, (file) => file)).toBe(layout);
  const next = mapPhotos(layout, (file) => (file === 'asset:kade' ? 'asset:haven' : file));
  expect(next.dashboards).toBe(layout.dashboards);
  expect(next.roomPhotos).toBe(layout.roomPhotos);
  expect(next.albums![1]).toBe(layout.albums![1]);
});

test('a photo that is taken away takes all of the backdrop along, and leaves the tile, the section and the album', () => {
  const layout = deepFreeze(withEveryPhoto());
  const bare = mapPhotos(layout, () => null);
  expect(bare).toEqual(hubLayout([
    overview(null),
    board('d-1', [
      heroSection('hero:d-1'),
      ownSection('own:a', [sensorTile('t-1', 'd1', 'measure_temperature', { icon: 'park' }), sensorTile('t-2', 'd2')]),
      ownSection('own:b', [sensorTile('t-3', 'd3')]),
    ]),
  ], { albums: [album('a-zomer', 'Zomer'), album('a-leeg', '')] }));
  expect(Object.keys(bare)).toEqual(['dashboards', 'known', 'names', 'albums']);
  expect(mapPhotos(layout, (file) => (file === 'asset:zee' ? null : file)).albums).toEqual([album('a-zomer', 'Zomer', 'kade'), album('a-leeg', '')]);
  expect(mapPhotos(layout, (file) => (file === 'asset:keuken' ? null : file)).roomPhotos).toEqual({ 'z-2': roomPhoto('zolder', { page: false }) });
});

test('what lies under a floor of a floor plan is named as well, by its floor and whether it is the one for the dark', () => {
  const found = photosIn(withPlanPhotos());
  expect(found.map(({ file }) => file)).toEqual(PLAN_PHOTOS);
  const floor = { at: 'plan', dashboardId: 'd-1', sectionId: 'own:plan' };
  expect(found.map(({ place }) => place).slice(1, 4)).toEqual([{ ...floor, floorId: 'f-in', dark: false }, { ...floor, floorId: 'f-in', dark: true }, { ...floor, floorId: 'f-cel', dark: false }]);
});

test('under a floor another name goes to that photo alone, and the rest of the plan stays the same object', () => {
  const layout = deepFreeze(withPlanPhotos());
  for (const from of PLAN_PHOTOS) expect([from, photosIn(mapPhotos(layout, (file) => (file === from ? 'asset:nieuw' : file))).map(({ file }) => file)]).toEqual([from, PLAN_PHOTOS.map((file) => (file === from ? 'asset:nieuw' : file))]);
  expect(mapPhotos(layout, (file) => file)).toBe(layout);
  const planIn = ({ dashboards }: typeof layout) => dashboards[1]!.sections![0]!.plan!;
  const next = planIn(mapPhotos(layout, (file) => (file === 'asset:kelder' ? 'asset:nieuw' : file)));
  expect(next.floors[0]).toBe(planIn(layout).floors[0]);
  expect(next.floors[2]).toEqual({ ...planIn(layout).floors[2], ground: { file: 'asset:nieuw', fit: 'contain', opacity: 1, dark: 'dim' } });
  expect(planIn(mapPhotos(layout, (file) => (file === 'asset:strand' ? null : file)))).toBe(planIn(layout));
});

test('a photo that is taken away from under a floor leaves the rooms; without the one for the dark, the other is there in the dark too', () => {
  const layout = deepFreeze(withPlanPhotos());
  const without = (gone: string) => mapPhotos(layout, (file) => (file === `asset:${gone}` ? null : file)).dashboards[1]!.sections![0]!.plan!.floors;
  const [first, , third] = layout.dashboards[1]!.sections![0]!.plan!.floors;
  const { ground: _ground, ...bare } = first!;
  expect(without('camper')[0]).toEqual(bare);
  expect(without('camper')[0]).not.toHaveProperty('ground');
  expect(without('camper-donker')[0]).toEqual({ ...bare, ground: { file: 'asset:camper', fit: 'cover', opacity: 0.6, dark: 'keep' } });
  expect(without('camper-donker')[0]!.ground).not.toHaveProperty('darkFile');
  expect(without('camper')[2]).toBe(third);
  expect(without('kelder')[2]).not.toHaveProperty('ground');
});

test('two photos of an album that get one name are there once', () => {
  const layout = hubLayout([overview(null)], { albums: [album('a-1', 'Zomer', 'zee', 'kade', 'duin')], backdrop: backdrop('kade') });
  const next = mapPhotos(layout, (file) => (file === 'asset:kade' ? 'asset:zee' : file));
  expect(next).toEqual(hubLayout([overview(null)], { albums: [album('a-1', 'Zomer', 'zee', 'duin')], backdrop: backdrop('zee') }));
});

test('a tile of a device can have a photo in the place of its icon; a tank, a camera, a flow and a widget cannot', () => {
  const common = { id: 't-1', deviceId: 'd', size: 'single' } as const;
  expect(canPhoto(sensorTile('t-1', 'd').spec)).toBe(true);
  expect(canPhoto({ ...common, kind: 'guard' })).toBe(true);
  expect(canPhoto({ ...common, kind: 'camera' })).toBe(false);
  expect(canPhoto({ ...common, kind: 'tank', levelCapabilityId: null, volumeCapabilityId: null, capacityCapabilityId: null })).toBe(false);
  expect(canPhoto(tileLayout({ kind: 'widget', id: 't-1', size: 'wide', widget: 'clock', settings: {} }).spec)).toBe(false);
  expect(canPhoto({ kind: 'flow', id: 't-1', flowId: 'f', flowKind: 'flow', size: 'single' })).toBe(false);
});
