import { describe, expect, test } from 'vitest';
import { layoutFileUses, type LayoutNames } from '../../src/files/layout-uses';
import { usesOf } from '../../src/files/uses';
import { createTranslate } from '../../src/i18n';
import type { HubLayout } from '../../src/layout/types';
import { fakeFiles } from '../helpers/files';
import { board, hubLayout, overview, ownSection, sensorTile } from '../helpers/layout';
import { aFloor } from '../helpers/plans';
import { album, backdrop, EVERY_PHOTO, PLAN_PHOTOS, roomPhoto, withEveryPhoto, withPlanPhotos } from '../helpers/photos';

const t = createTranslate('nl');
const BOARDS: Record<string, string> = { overview: 'Overzicht', 'd-1': 'Woonkamer', 'd-2': 'Boven' };
const SECTIONS: Record<string, string> = { 'd-1 own:a': 'Verlichting', 'd-2 own:a': 'Slapen', 'd-1 own:plan': 'Camper' };
const names: LayoutNames = {
  board: (id) => BOARDS[id]!,
  section: (id, dashboardId) => SECTIONS[`${dashboardId} ${id}`]!,
  tile: (id, dashboardId) => ({ 't-1': dashboardId === 'd-2' ? 'Bedlamp' : 'Hanglamp', 't-3': 'Eettafel' })[id] ?? 'Hanglamp',
  room: (id) => (id === 'z-far' ? undefined : ({ 'z-1': 'Keuken', 'z-2': 'Zolder' })[id] ?? null),
};
const found = (layout: HubLayout) => layoutFileUses(layout, names, t);
const said = (layout: HubLayout) => found(layout).map(({ ref, use }) => [ref, use.what, use.name]);

describe('what a layout names', () => {
  test('every photo, by its place and with what that place is called', () => {
    const uses = said(withEveryPhoto());
    expect(uses.map(([ref]) => ref)).toEqual(EVERY_PHOTO);
    expect(uses).toEqual([
      ['asset:avondmeer', 'board', 'achtergrond van Overzicht'], ['asset:duinen', 'board', 'achtergrond van Woonkamer'],
      ['asset:tuin', 'section', 'achtergrond van sectie Verlichting'], ['asset:hanglamp', 'tile', 'Hanglamp op Woonkamer'], ['asset:eettafel', 'tile', 'Eettafel op Woonkamer'],
      ['asset:strand', 'all', 'achtergrond van alle dashboards'], ['asset:keuken', 'room', 'kamer Keuken'], ['asset:zolder', 'room', 'kamer Zolder'],
      ['asset:zee', 'album', 'album Zomer'], ['asset:kade', 'album', 'album Zomer'],
    ]);
  });

  test('a photo under a floor of a floor plan, by day and in the dark', () => {
    const uses = said(withPlanPhotos());
    expect(uses.map(([ref]) => ref)).toEqual(PLAN_PHOTOS);
    expect(uses.filter(([, what]) => what === 'plan')).toEqual([
      ['asset:camper', 'plan', 'plattegrond Camper, ondergrond van Binnen'], ['asset:camper-donker', 'plan', 'plattegrond Camper, ondergrond van Binnen'],
      ['asset:kelder', 'plan', 'plattegrond Camper, ondergrond van Kelder'],
    ]);
  });

  test('a photo under a floor that has no name says which one it is, as the plan does', () => {
    const plan = { floors: [aFloor('f-1'), aFloor('f-2', { name: '', ground: { file: 'asset:vliering', fit: 'contain', opacity: 1, dark: 'dim' } })] };
    expect(said(hubLayout([overview(null), board('d-1', [ownSection('own:plan', [], { plan })])]))).toEqual([['asset:vliering', 'plan', 'plattegrond Camper, ondergrond van Verdieping 2']]);
  });

  test('an icon of the files on a tile, after the photos, and in the one colour of the tile as well as in its own', () => {
    const layout = hubLayout([
      overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'd1', 'measure_temperature', { iconFile: { file: 'asset:kachel' } }), sensorTile('t-3', 'd3', 'measure_temperature', { photo: 'asset:eettafel' })])]),
      board('d-2', [ownSection('own:a', [sensorTile('t-1', 'd2', 'measure_temperature', { iconFile: { file: 'asset:kachel', colours: true } })])]),
    ]);
    expect(found(layout).map(({ ref, use }) => [ref, use])).toEqual([
      ['asset:eettafel', { what: 'tile', id: 'd-1 t-3', name: 'Eettafel op Woonkamer', how: [] }],
      ['asset:kachel', { what: 'tile', id: 'd-1 t-1', part: 'icon', name: 'icoon van Hanglamp op Woonkamer', how: [] }],
      ['asset:kachel', { what: 'tile', id: 'd-2 t-1', part: 'icon', name: 'icoon van Bedlamp op Boven', how: [] }],
    ]);
    expect(usesOf(fakeFiles([{ name: 'stoof', kind: 'icon', aliases: ['kachel'] }]).view().files, found(layout)).byName.get('stoof')).toHaveLength(2);
  });

  test('a room that is gone is said to be, and one of which nobody knows that is not', () => {
    expect(said(hubLayout([overview(null)], { roomPhotos: { 'z-9': roomPhoto('zee'), 'z-far': roomPhoto('kade') } }))).toEqual([['asset:zee', 'room', t('roomPhoto.gone')], ['asset:kade', 'room', t('settings.roomPhotos')]]);
  });

  test('an album without a name is called as it is in the settings, and a layout without photos names none', () => {
    expect(said(hubLayout([overview(null)], { albums: [album('a-1', '', 'zee')] }))).toEqual([['asset:zee', 'album', 'album Nieuw album']]);
    expect(found(hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'd1')])])]))).toEqual([]);
  });
});

describe('beside the files', () => {
  test('one photo in more places has all of them, and what is called the same on another dashboard is another place', () => {
    const layout = hubLayout([
      overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'd1', 'measure_temperature', { photo: 'asset:zee' })], { backdrop: backdrop('zee') })], { backdrop: backdrop('zee') }),
      board('d-2', [ownSection('own:a', [sensorTile('t-1', 'd2', 'measure_temperature', { photo: 'asset:zee' })], { backdrop: backdrop('zee') })]),
    ], { roomPhotos: { 'z-1': roomPhoto('zee') }, albums: [album('a-1', 'Zomer', 'zee', 'kade')] });
    const { files } = fakeFiles([{ name: 'zee' }]).view();
    const { byName, missing } = usesOf(files, found(layout));
    expect(byName.get('zee')!.map(({ name }) => name)).toEqual([
      'achtergrond van Woonkamer', 'achtergrond van sectie Verlichting', 'Hanglamp op Woonkamer', 'achtergrond van sectie Slapen', 'Bedlamp op Boven', 'kamer Keuken', 'album Zomer',
    ]);
    expect(missing).toEqual(['kade']);
  });

  test('a photo that is only named by a name of before is in use, and that name is not one that can go', () => {
    const { files } = fakeFiles([{ name: 'avondmeer', aliases: ['meer', 'meer-oud'] }]).view();
    const { byName, idleAliases } = usesOf(files, found(hubLayout([overview(null)], { backdrop: backdrop('meer'), albums: [album('a-1', 'Zomer', 'avondmeer')] })));
    expect(byName.get('avondmeer')!.map(({ name }) => name)).toEqual(['achtergrond van alle dashboards', 'album Zomer']);
    expect(idleAliases.get('avondmeer')).toEqual(['meer-oud']);
  });
});
