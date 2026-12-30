import { expect, test } from 'vitest';
import { createTranslate, t } from '../../../src/i18n';
import { boardIconOf, boardTitle } from '../../../src/ui/model/board-names';
import { board, overview } from '../../helpers/layout';

test('a dashboard has the name the owner gave it, otherwise the one of the app in its language', () => {
  const en = createTranslate('en');
  expect(boardTitle(board('d-1', [], { name: 'Buiten' }), t)).toBe('Buiten');
  expect([boardTitle(overview(null), t), boardTitle(overview(null), en)]).toEqual([t('nav.overview'), en('nav.overview')]);
  expect([boardTitle(board('d-1', []), t), boardTitle(board('d-1', []), en)]).toEqual([t('board.defaultName'), en('board.defaultName')]);
  expect(boardTitle({ ...overview(null), name: 'Thuis' }, t)).toBe('Thuis');
});

test('a dashboard has its own icon when the app has that one', () => {
  expect(boardIconOf(board('d-1', [], { icon: 'yard' }))).toBe('yard');
  expect(boardIconOf(board('d-1', []))).toBe('dashboard');
  expect(boardIconOf(board('d-1', [], { icon: 'no_such_icon' }))).toBe('dashboard');
});
