import { expect, test } from 'vitest';
import type { WidgetFields } from '../../src/dashboard/types';
import { heldByWidgets } from '../../src/files/held';
import { pickedValue } from '../../src/widgets/picked';
import { board, hubLayout, overview, ownSection, tileLayout } from '../helpers/layout';

const widget = (id: string, settings: WidgetFields['settings']) => tileLayout({ kind: 'widget', id, widget: 'own:frame', settings, size: 'single' });

test('own widgets hold the names of the files that were chosen for them, on every dashboard of every hub', () => {
  const one = hubLayout([
    overview(null),
    board('d-1', [ownSection('own:a', [widget('w-1', { photo: pickedValue('asset', 'asset:picture'), icon: pickedValue('asset', 'asset:sun') })]), ownSection('own:b')]),
  ]);
  const other = hubLayout([board('d-2', [ownSection('own:c', [widget('w-2', { photo: pickedValue('asset', 'asset:beach') })])])]);
  expect([...heldByWidgets([one, other])]).toEqual(['picture', 'sun', 'beach']);
  expect(heldByWidgets([]).size).toBe(0);
});

test('what was not chosen as a file holds nothing', () => {
  const settings = { text: 'asset:picture', board: pickedValue('board', 'asset:picture'), bad: pickedValue('asset', 'asset:../x'), bare: pickedValue('asset', 'picture'), on: true, much: 3 };
  expect(heldByWidgets([hubLayout([board('d-1', [ownSection('own:a', [widget('w-1', settings)])])])]).size).toBe(0);
});
