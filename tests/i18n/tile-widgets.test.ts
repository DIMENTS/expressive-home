import { expect, test } from 'vitest';
import { both, keysOf, without, wrongTexts } from '../helpers/texts';

/** Every text of a widget that draws a kind of tile, and of the gallery with widgets by others, by the start of its key. */
const TEXTS = keysOf({
  tileWidget: `
    heading fromTheme option name help badge keeps maker limitLaptop limitTablet limitPhone on offAgain follows
    size off hung missing kind safe held oldApp cannot`,
  ownWidgets: 'draws drawsWhere drawsOpen removeDraws removeDrawsOne',
  'ownWidgets.update': 'drawsLess guards guardsMore',
  'ownWidgets.wants': 'ownDevice ownDeviceHelp neverDraws',
  'ownWidgets.badge': 'ownDevice tile full draws',
  workbench: 'draws drawsWhy alarm noTile tileUnused',
  'workbench.api': 'tile tileNews',
  'workbench.group': 'tile',
  gallery: 'widgets widgetsLead',
  flagNote: 'at photo ticks ticksUnknown animates',
});

test('widgets that draw tiles, and the gallery with widgets: every text is there in both languages, with the same places to fill in', () => {
  expect(TEXTS).toHaveLength(53);
  expect(wrongTexts(TEXTS)).toEqual([]);
});

test('whatever keeps a widget from drawing a tile, somebody reads why, and what the tile looks like instead', () => {
  const why = ['tileWidget.size', 'tileWidget.off', 'tileWidget.missing', 'tileWidget.kind', 'tileWidget.safe', 'tileWidget.held', 'tileWidget.cannot', 'tileSettings.look.why.contrast'];
  expect(without(why)).toEqual([]);
  for (const language of [0, 1] as const) expect(new Set(why.map((key) => both(key)[language])).size).toBe(why.length);
  for (const key of ['tileWidget.size', 'tileWidget.off', 'tileWidget.missing', 'tileWidget.kind', 'tileWidget.safe', 'tileWidget.held']) {
    expect([key, ...both(key).map((text) => /thema\.$|the theme\.$/.test(text))]).toEqual([key, true, true]);
  }
});

test('that a drawing can look like an alarm, and where a real one shows, is said in so many words', () => {
  expect(both('tileWidget.maker')).toEqual([
    'Wat een widget tekent, komt van de maker, ook als het op een alarm lijkt. Een echt alarm staat altijd in de rode tegel en de melding van het dashboard zelf.',
    'What a widget draws comes from its maker, even when it looks like an alarm. A real alarm always shows in the dashboard’s own red tile and message.',
  ]);
});

test('what the texts point to is called as it is elsewhere', () => {
  // the window of a tile, by the words of its menu
  for (const language of [0, 1] as const) expect(both('ownWidgets.drawsWhere')[language]).toContain(both('edit.tile.settings')[language].replace('…', ''));
  for (const language of [0, 1] as const) expect(both('ownWidgets.drawsWhere')[language]).toContain(both('templates.title')[language]);
  // a widget that draws tiles makes the same promise as every other widget
  expect(both('ownWidgets.wants.neverDraws').map((text) => /(Het dashboard houdt internet tegen|The dashboard blocks the internet)/.test(text))).toEqual([true, true]);
});

test('one tile is not many', () => {
  for (const text of both('ownWidgets.removeDraws')) expect(text).toContain('{n}');
  for (const text of both('ownWidgets.removeDrawsOne')) expect(text).not.toMatch(/\{|\d/);
});
