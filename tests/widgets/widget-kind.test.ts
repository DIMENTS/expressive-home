import { expect, test } from 'vitest';
import { createTranslate } from '../../src/i18n';
import { TEMPLATE_KINDS } from '../../src/templates/types';
import { parseWidgetFile, type WidgetFile } from '../../src/widgets/widget-file';
import { sortBadges, sortsOf, widgetMinimumApp } from '../../src/widgets/widget-kind';

const nl = createTranslate('nl');
const en = createTranslate('en');
function widget(over: Record<string, unknown> = {}): WidgetFile {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id: 'x', name: 'X', html: '', css: '', js: '', permissions: [], ...over }, { draws: true });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
}
const drawing = (...kinds: string[]): WidgetFile => widget({ draws: { kinds } });

test('a widget is a tile, a whole dashboard, both, or it draws a kind of tile', () => {
  const sorts: [string, WidgetFile, string[]][] = [
    ['version 1', widget({ version: 1, sizes: ['wide'] }), ['tile']],
    ['version 2', widget(), ['tile']],
    ['one that is always as wide as a page', widget({ sizes: { cols: [4, 4] } }), ['tile']],
    ['one that can fill the page', widget({ sizes: { cols: [2, 4], full: true } }), ['tile', 'full']],
    ['one that can be three columns or fill the page', widget({ sizes: { cols: [3, 3], full: true } }), ['tile', 'full']],
    ['one that is never smaller than four columns and can fill the page', widget({ sizes: { cols: [4, 4], full: true } }), ['full']],
    ['one that draws a tile', drawing('climate'), ['draws']],
  ];
  for (const [name, one, wanted] of sorts) expect(sortsOf(one), name).toEqual(wanted);
});

test('a card says it in a word or two, with the kinds it draws', () => {
  expect(sortBadges(widget(), nl)).toEqual(['tegel']);
  expect(sortBadges(widget({ sizes: { full: true } }), nl)).toEqual(['tegel', 'heel dashboard']);
  expect(sortBadges(widget({ sizes: { full: true } }), en)).toEqual(['tile', 'whole dashboard']);
  expect(sortBadges(drawing('climate'), nl)).toEqual(['soort tegel: klimaat']);
  expect(sortBadges(drawing('climate', 'light', 'media'), nl)).toEqual(['soort tegel: lamp, klimaat, muziek en tv']);
  // a word that is written with capitals keeps them
  expect(sortBadges(drawing('media'), en)).toEqual(['kind of tile: music and TV']);
  expect(sortBadges(drawing('climate', 'light', 'media', 'cover'), nl)).toEqual(['soort tegel: lamp, klimaat, zonwering +1']);
  expect(sortBadges(drawing(...TEMPLATE_KINDS), nl)).toEqual([`soort tegel: lamp, schakelaar, knop +${TEMPLATE_KINDS.length - 3}`]);
});

test('the version of the app a widget needs goes by that of its file', () => {
  expect([widget({ version: 1 }), widget(), drawing('climate')].map(widgetMinimumApp)).toEqual(['1.1.0', '1.9.0', '1.9.0']);
});
