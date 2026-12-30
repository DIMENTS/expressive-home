import { expect, test } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import { NO_ROOM } from '../../../src/dashboard/types';
import { layoutNames } from '../../../src/ui/model/layout-names';
import { board, hubLayout, overview, ownSection, sensorTile } from '../../helpers/layout';

const t = createTranslate('nl');
const layout = hubLayout([
  overview([ownSection('type:lights', [sensorTile('t-1', 'd1')], { kind: 'lights', name: null })]),
  board('d-1', [
    ownSection('own:a', [sensorTile('t-1', 'd2', 'measure_temperature', { label: 'Eettafel' }), sensorTile('t-2', 'd3'), sensorTile('t-3', 'd1', 'measure_temperature', { label: ' ' })], { name: 'Zithoek' }),
    ownSection('own:b', [], { name: null, zone: NO_ROOM }),
  ], { name: 'Woonkamer' }),
], { names: { d1: 'Hanglamp', d2: 'Dimmer 4', d3: ' ' } });
const names = layoutNames(layout, { 'z-1': { name: 'Keuken' }, 'z-2': { name: '' } }, t);

test('a dashboard, a section and a tile are called what they are called on the page', () => {
  expect(['overview', 'd-1'].map((id) => names.board(id))).toEqual([t('nav.overview'), 'Woonkamer']);
  expect([names.section('type:lights', 'overview'), names.section('own:a', 'd-1'), names.section('own:b', 'd-1')]).toEqual([t('section.lights'), 'Zithoek', t('rooms.none')]);
  // the name somebody gave the tile, else that of its device: also when the device is away, or the hub did not answer yet
  expect([names.tile('t-1', 'd-1'), names.tile('t-3', 'd-1'), names.tile('t-1', 'overview')]).toEqual(['Eettafel', 'Hanglamp', 'Hanglamp']);
});

test('what has no name is still something', () => {
  expect([names.tile('t-2', 'd-1'), names.room('z-1'), names.room('z-2'), names.room('z-away')]).toEqual([t('tile.unnamed'), 'Keuken', t('rooms.unnamed'), null]);
  // the hub did not say which rooms there are, or it is a layout of another one
  expect(layoutNames(layout, null, t).room('z-1')).toBeUndefined();
  expect([names.board('d-9'), names.section('own:a', 'd-9'), names.tile('t-1', 'd-9')]).toEqual([t('board.defaultName'), t('section.own'), t('tile.unnamed')]);
});
