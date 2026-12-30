import { expect, test } from 'vitest';
import { TEMPLATE_KINDS } from '../../src/templates/types';
import { KIND_STATES } from '../../src/theme/css/parts';
import { inflate } from '../../src/theme/inflate';
import { DRAWS_HERE, drawsKinds, fromWidgetCode, parseWidgetFile, toWidgetCode, toWidgetFileText, type ParsedWidget, type WidgetFile } from '../../src/widgets/widget-file';
import { normalizeWidgetsDoc, parseWidgetOps } from '../../src/widgets/widget-library';

type Raw = Record<string, unknown>;
const file = (over: Raw = {}): Raw => ({
  format: 'expressive-home-widget', version: 2, id: 'ring', name: 'Ring', widgetVersion: '1.0.0', permissions: [], sizes: { cols: [1, 2], rows: [1, 2] },
  html: '<i></i>', css: '', js: 'start();', ...over,
});
const drawing = (kinds: unknown, over: Raw = {}): Raw => file({ draws: { kinds }, ...over });
const read = (raw: unknown): WidgetFile => {
  const parsed = parseWidgetFile(raw, { draws: true });
  if (!parsed.ok) throw new Error(`${parsed.reason} ${parsed.field}`);
  return parsed.widget;
};
const wrong = (raw: unknown): [string, string | undefined] => {
  const parsed = parseWidgetFile(raw, { draws: true });
  return parsed.ok ? ['ok', undefined] : [parsed.reason, parsed.field];
};
const TOO_NEW: ParsedWidget = { ok: false, reason: 'too-new' };

test('a widget says which kinds of tile it draws', () => {
  const widget = read(drawing(['climate']));
  expect(widget).toMatchObject({ version: 2, draws: { kinds: ['climate'] } });
  expect(drawsKinds(widget)).toEqual(['climate']);
  // each once, in the order of the kinds, however they are written
  expect(drawsKinds(read(drawing(['flow', 'climate', 'light', 'climate'])))).toEqual(['light', 'climate', 'flow']);
  expect(drawsKinds(read(drawing([...TEMPLATE_KINDS].reverse())))).toEqual(TEMPLATE_KINDS);
  // what was read reads the same again, and nothing else comes along
  expect(read(JSON.parse(toWidgetFileText(widget)))).toEqual(widget);
  expect(read(file({ draws: { kinds: ['climate'], more: 1 } }))).toEqual(widget);
});

test('a widget that draws no tile has no word about it', () => {
  for (const version of [1, 2]) {
    const widget = read(file({ version }));
    expect(widget).not.toHaveProperty('draws');
    expect(drawsKinds(widget)).toEqual([]);
  }
});

test('it goes into a code and out of it', () => {
  const widget = read(drawing(['guard', 'climate']));
  const code = toWidgetCode(widget);
  const [start, packed] = code.split('.') as [string, string];
  expect(start).toBe('EW2');
  const bytes = inflate(Uint8Array.from(atob(packed.replace(/-/g, '+').replace(/_/g, '/')), (letter) => letter.charCodeAt(0)), 100_000)!;
  expect(read(JSON.parse(new TextDecoder().decode(bytes)))).toEqual(widget);
  expect(fromWidgetCode(code)).toEqual(DRAWS_HERE ? { ok: true, widget } : TOO_NEW);
});

test('a kind that only a later version can draw makes it one for that version', () => {
  for (const kinds of [['camera'], ['widget'], ['climate', 'camera'], ['clock'], ['constructor'], ['']]) expect(wrong(drawing(kinds)), String(kinds)).toEqual(['too-new', undefined]);
  // also when something else is wrong: that version may know it
  expect(wrong(drawing(['clock'], { settings: [{ id: 'x', type: 'text', title: 'X' }] }))).toEqual(['too-new', undefined]);
  expect(wrong(drawing(['climate'], { permissions: ['calendar'] }))).toEqual(['too-new', undefined]);
});

test('what cannot be is said with the field where it is', () => {
  for (const draws of [null, true, 'climate', ['climate'], 5]) expect(wrong(file({ draws })), JSON.stringify(draws)).toEqual(['bad-field', 'draws']);
  for (const kinds of [undefined, null, 'climate', {}, [], [5], ['climate', null]]) expect(wrong(drawing(kinds)), JSON.stringify(kinds)).toEqual(['bad-field', 'draws.kinds']);
  expect(wrong(file({ version: 1, draws: { kinds: ['climate'] } }))).toEqual(['bad-field', 'draws']);
});

test('it asks for nothing: its own device comes to it, and nobody chooses anything for it', () => {
  expect(wrong(drawing(['climate'], { permissions: ['devices'] }))).toEqual(['bad-field', 'permissions']);
  expect(wrong(drawing(['climate'], { settings: [{ id: 'title', type: 'text', title: 'Title' }] }))).toEqual(['bad-field', 'settings']);
  expect(wrong(drawing(['climate'], { sizes: { full: true } }))).toEqual(['bad-field', 'sizes.full']);
  expect(wrong(drawing(['climate'], { settings: [], sizes: { panel: true, full: false } }))).toEqual(['ok', undefined]);
});

test('this version lets a widget draw a tile, wherever it comes from; where none can it is one for a newer version', () => {
  const all = [drawing(['climate']), drawing(['camera']), drawing([]), file({ draws: true })];
  for (const raw of all) expect(parseWidgetFile(raw, { draws: false })).toEqual(TOO_NEW);
  expect(DRAWS_HERE).toBe(true);
  const [ring, ...wrongs] = all;
  const widget = read(ring);
  expect([parseWidgetFile(ring), fromWidgetCode(JSON.stringify(ring))]).toEqual([{ ok: true, widget }, { ok: true, widget }]);
  expect(parseWidgetOps([{ add: ring }])).toEqual([{ add: widget }]);
  expect(normalizeWidgetsDoc({ revision: 3, widgets: [ring, file({ id: 'plain' })] }).widgets.map(({ id }) => id)).toEqual(['ring', 'plain']);
  for (const raw of wrongs) {
    expect(parseWidgetFile(raw).ok).toBe(false);
    expect(parseWidgetOps([{ add: raw }])).toBeNull();
    expect(normalizeWidgetsDoc({ revision: 3, widgets: [raw, file({ id: 'plain' })] }).widgets.map(({ id }) => id)).toEqual(['plain']);
  }
});

test('a file that says nothing of it reads letter by letter the same', () => {
  for (const raw of [file(), file({ version: 1 }), file({ sizes: { full: true } }), file({ permissions: ['devices'] }), file({ permissions: 5 }), file({ version: 3 }), {}, null]) {
    expect(JSON.stringify(parseWidgetFile(raw, { draws: true }))).toBe(JSON.stringify(parseWidgetFile(raw)));
  }
  expect(Object.keys(read(file()))).toEqual(['format', 'version', 'id', 'name', 'description', 'icon', 'widgetVersion', 'permissions', 'sizes', 'settings', 'html', 'css', 'js', 'texts']);
});

test('the kinds are those a template can draw: every kind of tile but a camera and a widget', () => {
  expect([...TEMPLATE_KINDS].map((kind) => `kind-${kind}`).sort()).toEqual(KIND_STATES.filter((name) => name !== 'kind-camera' && name !== 'kind-widget').sort());
});

test('whoever reads a code can say that it may draw a tile, as with a file', () => {
  const widget = read(drawing(['climate']));
  for (const text of [toWidgetCode(widget), toWidgetFileText(widget)]) {
    expect(fromWidgetCode(text, { draws: true })).toEqual({ ok: true, widget });
    expect(fromWidgetCode(text, { draws: false })).toEqual(TOO_NEW);
  }
});
