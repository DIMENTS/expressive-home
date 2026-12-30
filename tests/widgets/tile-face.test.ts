import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { TileSpec } from '../../src/dashboard/types';
import { TEMPLATE_KINDS } from '../../src/templates/types';
import { faceOf, widgetOfUse, type FaceAnswer, type FaceQuestion } from '../../src/widgets/tile-face';
import { parseWidgetFile, type WidgetFile } from '../../src/widgets/widget-file';

function widget(id: string, over: Record<string, unknown> = {}): WidgetFile {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id, name: id, html: '', css: '', js: '', permissions: [], ...over }, { draws: true });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
}
const ring = widget('ring', { draws: { kinds: ['climate'] }, sizes: { cols: [1, 2], rows: [2, 3], panel: false } });
const dial = widget('dial', { draws: { kinds: ['climate', 'light'] }, sizes: { cols: [1, 4], rows: [1, 3], panel: true } });
const HOUSE = { climate: 'ring' } as const;
const TEMPLATE = { use: 'tpl-aaaaaaaaaaaaaaaa' };
const RING = { use: 'widget:ring' };

/** A thermostat of two by two on a page, with nothing in the way. */
const ask = (over: Partial<FaceQuestion> = {}): FaceAnswer => faceOf({
  kind: 'climate', own: undefined, faces: {}, widgets: [dial, ring, widget('gauge')], size: { cols: 2, rows: 2 }, panel: false,
  can: true, safe: false, contrast: false, held: false, off: () => false, ...over,
});
const drawn = (asked: 'tile' | 'house', by = ring): FaceAnswer => ({ by: 'widget', widget: by, asked });
const theme = (why: string, asked: 'tile' | 'house' = 'tile', id = 'ring') => ({ by: 'theme', asked, id, why });

const CASES: [string, Partial<FaceQuestion>, unknown][] = [
  ['nothing was chosen anywhere', {}, { by: 'theme' }],
  ['the house has one for another kind', { faces: { light: 'dial' } }, { by: 'theme' }],
  ['the house has one for this kind', { faces: HOUSE }, drawn('house')],
  ['the plain tile was chosen for the tile', { own: { use: false }, faces: HOUSE }, { by: 'own' }],
  ['a template was chosen for the tile', { own: TEMPLATE, faces: HOUSE }, { by: 'own' }],
  ['the same, where no widget could draw', { own: TEMPLATE, faces: HOUSE, can: false, safe: true }, { by: 'own' }],
  ['a widget was chosen for the tile', { own: RING }, drawn('tile')],
  ['the tile goes before the house', { own: { use: 'widget:dial' }, faces: HOUSE }, drawn('tile', dial)],
  ['the one of the tile is gone: as the theme has it, not as the house', { own: { use: 'widget:gone' }, faces: HOUSE }, theme('missing', 'tile', 'gone')],
  ['the one of the house is gone', { faces: { climate: 'gone' } }, theme('missing', 'house', 'gone')],
  ['a widget for another kind', { kind: 'light', own: RING, faces: { light: 'dial' } }, theme('kind')],
  ['a widget that draws no tile at all', { own: { use: 'widget:gauge' } }, theme('kind', 'tile', 'gauge')],
  ['a tile that is too wide', { own: RING, size: { cols: 3, rows: 2 } }, theme('size')],
  ['a tile that is too low', { own: RING, size: { cols: 2, rows: 1 } }, theme('size')],
  ['a tile that is as large as it can be', { own: RING, size: { cols: 2, rows: 3 } }, drawn('tile')],
  ['a tile of the house that is too wide', { faces: HOUSE, size: { cols: 4, rows: 3 } }, theme('size', 'house')],
  ['a panel, where this one cannot be', { own: RING, panel: true }, theme('size')],
  ['a panel, where that one can be', { own: { use: 'widget:dial' }, panel: true }, drawn('tile', dial)],
  ['the safe page', { own: RING, safe: true }, theme('safe')],
  ['high contrast on this device', { faces: HOUSE, contrast: true }, theme('contrast', 'house')],
  ['a device where widgets draw no tiles', { own: RING, held: true }, theme('held')],
  ['one that got stuck twice', { own: RING, off: (id) => id === 'ring' }, theme('off')],
  ['another that got stuck twice', { own: RING, off: (id) => id === 'dial' }, drawn('tile')],
  ['a tile that has to say itself how something is', { own: RING, can: false }, theme('cannot')],
  ['such a tile where nothing was chosen', { can: false }, { by: 'theme' }],
];

test.each(CASES)('%s', (_, over, wanted) => {
  expect(ask(over)).toEqual(wanted);
});

test('a camera and a widget draw themselves, whatever was chosen', () => {
  const faces = { camera: 'ring', widget: 'ring' } as FaceQuestion['faces'];
  for (const kind of ['camera', 'widget'] as const) {
    for (const own of [undefined, RING, TEMPLATE, { use: false } as const]) expect(ask({ kind, own, faces })).toEqual({ by: 'theme' });
  }
});

test('every other kind can have one', () => {
  for (const kind of TEMPLATE_KINDS) {
    const all = widget('all', { draws: { kinds: [...TEMPLATE_KINDS] } });
    expect(ask({ kind: kind as TileSpec['kind'], widgets: [all], faces: { [kind]: 'all' } }), kind).toEqual(drawn('house', all));
  }
});

test('what holds for the whole page is said before what is wrong with the widget', () => {
  // on the safe page nothing is known of the widgets, so one that is there would seem to be gone
  expect(ask({ own: RING, safe: true, widgets: [] })).toEqual(theme('safe'));
  expect(ask({ own: RING, contrast: true, widgets: [] })).toEqual(theme('contrast'));
  expect(ask({ own: RING, held: true, size: { cols: 4, rows: 1 } })).toEqual(theme('held'));
  // and what will never be goes before all
  expect(ask({ own: RING, can: false, safe: true, contrast: true, held: true })).toEqual(theme('cannot'));
  // whether one got stuck is only asked of one that could be there
  expect(ask({ own: { use: 'widget:gone' }, off: () => true })).toEqual(theme('missing', 'tile', 'gone'));
});

test('the widget that a tile names in the place of a template', () => {
  expect([widgetOfUse('widget:ring'), widgetOfUse('tpl-aaaaaaaaaaaaaaaa'), widgetOfUse('ring'), widgetOfUse('awidget:ring')]).toEqual(['ring', null, null, null]);
});

test('it needs nothing but the file of a widget and how a tile names one', () => {
  const source = readFileSync('src/widgets/tile-face.ts', 'utf8');
  expect([...source.matchAll(/^import (?!type ).*$/gm)].map(([line]) => line)).toEqual([
    "import { WIDGET_USE } from '../templates/ids';", "import { drawsKinds, spanOf, type WidgetFile } from './widget-file';",
  ]);
});
