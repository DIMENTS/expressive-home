import { expect, test } from 'vitest';
import { t } from '../../../src/i18n';
import { apart, sectionName, storeTiles } from '../../../src/ui/model/store-places';
import { board, hubLayout, ownSection } from '../../helpers/layout';
import { listTile, OTHER_STORE, STORE } from '../../helpers/lists';

test('every tile with a store of a widget, with its section and its dashboard', () => {
  const layout = hubLayout([
    board('home', null),
    board('d-1', [ownSection('s-1', [listTile('t-1'), listTile('t-2', OTHER_STORE)]), ownSection('s-2', [listTile('t-3')])]),
    board('d-2', [ownSection('s-3', [listTile('t-4')])]),
  ]);
  const of = (id: string, widget = 'list') => storeTiles(layout, { id, widget }).map(({ board: { id: on }, section, tile }) => [on, section.id, tile.id].join(' '));
  expect([of(STORE), of(OTHER_STORE), of(STORE, 'own:notes')]).toEqual([['d-1 s-1 t-1', 'd-1 s-2 t-3', 'd-2 s-3 t-4'], ['d-1 s-1 t-2'], []]);
});

test('a section without a name of its own has that of the app', () => {
  expect([sectionName(ownSection('s-1', [], { name: 'Hal' }), t), sectionName(ownSection('s-1', [], { name: null, kind: 'lights' }), t)]).toEqual(['Hal', t('section.lights')]);
});

test('names that are the same say more, only as much as that takes, and in the end their number', () => {
  const say = (items: { name: string; on?: string; at?: string }[]): string[] => apart(items, ({ name }) => name, [({ on = '' }) => on, ({ at = '' }) => at]);
  expect(say([{ name: 'Klussen', on: 'Hal', at: 'maart' }, { name: 'Tuin', on: 'Hal' }])).toEqual(['Klussen', 'Tuin']);
  expect(say([{ name: 'Klussen', on: 'Hal', at: 'maart' }, { name: 'klussen', on: 'Keuken', at: 'maart' }])).toEqual(['Klussen · Hal', 'klussen · Keuken']);
  expect(say([{ name: 'Klussen', on: 'Hal', at: 'maart' }, { name: 'Klussen', on: 'Hal', at: 'april' }, { name: 'Klussen' }])).toEqual(['Klussen · Hal · maart', 'Klussen · Hal · april', 'Klussen']);
  expect(say([{ name: 'Klussen' }, { name: 'Klussen' }])).toEqual(['Klussen · 1', 'Klussen · 2']);
});
