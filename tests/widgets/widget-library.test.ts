import { expect, test } from 'vitest';
import { applyWidgetOps, emptyWidgetsDoc, keepLaterWidgets, laterWidgets, MAX_WIDGETS, normalizeWidgetsDoc, parseWidgetOps, widgetFrom, type WidgetsDoc } from '../../src/widgets/widget-library';
import { parseWidgetFile, type WidgetFile } from '../../src/widgets/widget-file';

const widget = (id: string, name = id, version: 1 | 2 = 1): WidgetFile => {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version, id, name, html: '', css: '', js: '', ...(version === 2 ? { permissions: [] } : {}) });
  if (!parsed.ok) throw new Error('bad');
  return parsed.widget;
};

test('adding a widget puts it in the list; one with the same id replaces it in its place', () => {
  const one = applyWidgetOps(emptyWidgetsDoc(), [{ add: widget('a') }, { add: widget('b') }]);
  expect(one.widgets.map((w) => w.id)).toEqual(['a', 'b']);
  const two = applyWidgetOps(one, [{ add: widget('a', 'Nieuw') }]);
  expect(two.widgets.map((w) => [w.id, w.name.en])).toEqual([['a', 'Nieuw'], ['b', 'b']]);
});

test('removing takes it out; an unknown id changes nothing', () => {
  const doc = applyWidgetOps(emptyWidgetsDoc(), [{ add: widget('a') }]);
  expect(applyWidgetOps(doc, [{ remove: 'a' }]).widgets).toEqual([]);
  expect(applyWidgetOps(doc, [{ remove: 'x' }])).toEqual(doc);
});

test('a house has at most twelve own widgets', () => {
  const ops = Array.from({ length: MAX_WIDGETS + 2 }, (_, i) => ({ add: widget(`w${i}`) }));
  expect(applyWidgetOps(emptyWidgetsDoc(), ops).widgets).toHaveLength(MAX_WIDGETS);
});

test('operations from outside are checked; a bad widget refuses the lot', () => {
  expect(parseWidgetOps([{ add: widget('a') }, { remove: 'b' }])).toEqual([{ add: widget('a') }, { remove: 'b' }]);
  expect(parseWidgetOps([{ add: { format: 'x' } }])).toBeNull();
  expect(parseWidgetOps([{ remove: 'Bad Id' }])).toBeNull();
  expect(parseWidgetOps('x')).toBeNull();
  expect(parseWidgetOps(new Array(40).fill({ remove: 'a' }))).toBeNull();
});

test('whether a widget begins with new storage is said with true, and with nothing else', () => {
  expect(parseWidgetOps([{ add: widget('a'), fresh: true }, { add: widget('b') }])).toEqual([{ add: widget('a'), fresh: true }, { add: widget('b') }]);
  for (const fresh of [false, null, 1, 'true', [], {}]) expect(parseWidgetOps([{ add: widget('a'), fresh }])).toBeNull();
  // what is done with its storage is not something of the list
  expect(applyWidgetOps(emptyWidgetsDoc(), [{ add: widget('a'), fresh: true }])).toEqual(applyWidgetOps(emptyWidgetsDoc(), [{ add: widget('a') }]));
});

test('a stored list is read back, what is broken falls away', () => {
  expect(normalizeWidgetsDoc({ revision: 3, widgets: [widget('a'), { format: 'x' }, widget('a')] })).toEqual({ revision: 3, widgets: [widget('a')] });
  expect(normalizeWidgetsDoc(null)).toEqual(emptyWidgetsDoc());
});

test('a widget that is added is marked as made by somebody else, until it is removed; one that was there before has no mark', () => {
  const before: WidgetsDoc = { revision: 4, widgets: [widget('old'), widget('older')] };
  const added = applyWidgetOps(before, [{ add: widget('new') }]);
  expect(added.from).toEqual({ new: 'other' });
  expect([widgetFrom(added, 'new'), widgetFrom(added, 'old'), widgetFrom(added, 'constructor')]).toEqual(['other', null, null]);
  // a new version of one that was there comes from somebody too
  expect(applyWidgetOps(added, [{ add: widget('old', 'Nieuw') }]).from).toEqual({ old: 'other', new: 'other' });
  expect(applyWidgetOps({ ...before, from: { old: 'house' } }, [{ add: widget('old', 'Nieuw') }]).from).toEqual({ old: 'other' });
  // without anything to say there is no such field
  expect(applyWidgetOps(added, [{ remove: 'new' }])).toEqual(before);
  expect(applyWidgetOps(added, [{ remove: 'new' }])).not.toHaveProperty('from');
  expect(applyWidgetOps(before, [{ remove: 'old' }])).not.toHaveProperty('from');
  // one there is no room for is not marked either
  const full = applyWidgetOps(emptyWidgetsDoc(), Array.from({ length: MAX_WIDGETS + 1 }, (_, i) => ({ add: widget(`w${i}`) })));
  expect(Object.keys(full.from!)).toHaveLength(MAX_WIDGETS);
});

test('a stored list keeps its marks; one of a widget that is not there, or that says something else, falls away', () => {
  const widgets = [widget('a'), widget('b'), widget('c')];
  expect(normalizeWidgetsDoc({ revision: 3, widgets, from: { b: 'other', a: 'house', gone: 'other', c: 'shop' } })).toEqual({ revision: 3, widgets, from: { a: 'house', b: 'other' } });
  for (const from of [undefined, null, 'house', ['house'], {}, { gone: 'house' }, { a: 1 }]) expect(normalizeWidgetsDoc({ revision: 3, widgets, from })).not.toHaveProperty('from');
});

test('a list without anything new is letter by letter as it was before', () => {
  const stored = JSON.stringify({ revision: 3, widgets: [widget('a'), widget('b')] });
  expect(JSON.stringify(normalizeWidgetsDoc(JSON.parse(stored)))).toBe(stored);
  expect(laterWidgets(normalizeWidgetsDoc(JSON.parse(stored)))).toBeNull();
  expect(laterWidgets(emptyWidgetsDoc())).toBeNull();
});

test('who adds a widget does not say where it is from', () => {
  const said = { ...widget('a'), from: 'house' };
  const ops = parseWidgetOps([{ add: said, from: 'house' }])!;
  expect(ops).toEqual([{ add: widget('a') }]);
  expect(applyWidgetOps(emptyWidgetsDoc(), ops).from).toEqual({ a: 'other' });
});

test('a widget that is added as made here gets that mark, for as long as every version of it is made here', () => {
  const made = applyWidgetOps(emptyWidgetsDoc(), [{ add: widget('mine'), made: true }, { add: widget('theirs') }]);
  expect(made.from).toEqual({ mine: 'house', theirs: 'other' });
  expect(applyWidgetOps(made, [{ add: widget('mine', 'Nieuw'), made: true }]).from).toEqual({ mine: 'house', theirs: 'other' });
  expect(applyWidgetOps(made, [{ add: widget('mine', 'Van een ander') }]).from).toEqual({ mine: 'other', theirs: 'other' });
  // made here from one of somebody else
  expect(applyWidgetOps(made, [{ add: widget('theirs', 'Nu van hier'), made: true }]).from).toEqual({ mine: 'house', theirs: 'house' });
  // one there is no room for is not marked
  const full = applyWidgetOps(emptyWidgetsDoc(), Array.from({ length: MAX_WIDGETS + 1 }, (_, i) => ({ add: widget(`w${i}`), made: true as const })));
  expect(Object.keys(full.from!)).toHaveLength(MAX_WIDGETS);
});

test('that a widget is made here is said with true beside it, and with nothing else or anywhere else', () => {
  expect(parseWidgetOps([{ add: widget('a'), made: true }, { add: widget('b') }])).toEqual([{ add: widget('a'), made: true }, { add: widget('b') }]);
  expect(parseWidgetOps([{ add: widget('a'), made: true, fresh: true }])).toEqual([{ add: widget('a'), fresh: true, made: true }]);
  for (const made of [false, null, 1, 'true', 'house', [], {}]) {
    expect(parseWidgetOps([{ add: widget('a'), made }])).toBeNull();
    expect(parseWidgetOps([{ add: widget('a'), fresh: true, made }])).toBeNull();
  }
  for (const version of [1, 2] as const) {
    const ops = parseWidgetOps([{ add: { ...widget('a', 'a', version), made: true, from: 'house' } }])!;
    expect(ops).toEqual([{ add: widget('a', 'a', version) }]);
    expect(applyWidgetOps(emptyWidgetsDoc(), ops).from).toEqual({ a: 'other' });
  }
});

/** A list as what knows no version 2 and no marks saves it again. */
const older = (doc: WidgetsDoc, widgets = doc.widgets): WidgetsDoc => ({ revision: doc.revision + 1, widgets: widgets.filter(({ version }) => version === 1) });

test('what an older app or page leaves out comes back from the copy, and nothing it took away or replaced', () => {
  const doc: WidgetsDoc = { revision: 7, widgets: [widget('plain'), widget('later', 'later', 2), widget('second'), widget('also', 'also', 2)], from: { later: 'other', second: 'other', also: 'other' } };
  const copy = JSON.parse(JSON.stringify(laterWidgets(doc)));
  expect(keepLaterWidgets(doc, copy)).toBe(doc);
  const back = keepLaterWidgets(older(doc), copy);
  expect(back).toEqual({ revision: 8, widgets: [widget('plain'), widget('second'), widget('later', 'later', 2), widget('also', 'also', 2)], from: { second: 'other', later: 'other', also: 'other' } });
  // taken away there
  expect(keepLaterWidgets(older(doc, [widget('plain')]), copy)).toMatchObject({ from: { later: 'other', also: 'other' }, widgets: [{ id: 'plain' }, { id: 'later' }, { id: 'also' }] });
  // replaced there by one with the same id
  expect(keepLaterWidgets(older(doc, [widget('plain'), widget('later', 'Van toen')]), copy).widgets).toEqual([widget('plain'), widget('later', 'Van toen'), widget('also', 'also', 2)]);
  // nothing to bring back, or nothing that can be read
  for (const wrong of [null, undefined, 'x', {}, { widgets: 5, from: 'x' }, { widgets: [{ format: 'x' }], from: { plain: 'shop', gone: 'other' } }]) expect(keepLaterWidgets(older(doc), wrong)).toEqual(older(doc));
});

test('what comes back does so also above twelve; nothing new is taken in until there is room again', () => {
  const doc: WidgetsDoc = { revision: 7, widgets: [widget('later', 'later', 2), widget('also', 'also', 2)] };
  const copy = JSON.parse(JSON.stringify(laterWidgets(doc)));
  // the older app shows ten and lets two more in
  const filled = { revision: 9, widgets: Array.from({ length: MAX_WIDGETS }, (_, i) => widget(`w${i}`)) };
  const back = keepLaterWidgets(filled, copy);
  expect(back.widgets.map(({ id }) => id)).toEqual([...filled.widgets.map(({ id }) => id), 'later', 'also']);
  // and it is read back whole, wherever it is sent or kept
  expect(normalizeWidgetsDoc(JSON.parse(JSON.stringify(back)))).toEqual(back);
  const count = (from: WidgetsDoc, ...ops: Parameters<typeof applyWidgetOps>[1]) => applyWidgetOps(from, ops).widgets.length;
  expect(applyWidgetOps(back, [{ add: widget('new') }])).toBe(back);
  expect(count(back, { remove: 'w0' }, { remove: 'w1' }, { add: widget('new') })).toBe(MAX_WIDGETS);
  expect(count(back, { remove: 'w0' }, { remove: 'w1' }, { remove: 'later' }, { add: widget('new') })).toBe(MAX_WIDGETS);
  // a new version of one that is there goes in its place
  expect(applyWidgetOps(back, [{ add: widget('w3', 'Nieuw') }]).widgets).toEqual(back.widgets.map((one) => (one.id === 'w3' ? widget('w3', 'Nieuw') : one)));
});

test('of a stored list twice as many are read as a house may have, whatever it says', () => {
  const widgets = Array.from({ length: MAX_WIDGETS * 3 }, (_, i) => widget(`w${i}`));
  expect(normalizeWidgetsDoc({ revision: 1, widgets }).widgets).toEqual(widgets.slice(0, MAX_WIDGETS * 2));
});

test('the mark "made here" never goes over to another widget that took its id on an older app', () => {
  for (const version of [1, 2] as const) {
    const doc: WidgetsDoc = { revision: 7, widgets: [widget('mine', 'Eigen', version)], from: { mine: 'house' } };
    const copy = JSON.parse(JSON.stringify(laterWidgets(doc)));
    expect(keepLaterWidgets(older(doc), copy).from).toEqual({ mine: 'house' });
    expect(keepLaterWidgets(older(doc, [widget('mine', 'Van een ander')]), copy)).toMatchObject({ widgets: [{ name: { en: 'Van een ander' } }], from: { mine: 'other' } });
  }
  // one of version 1 was taken away there, if it is not in the list
  const doc: WidgetsDoc = { revision: 7, widgets: [widget('mine')], from: { mine: 'house' } };
  expect(keepLaterWidgets(older(doc, []), laterWidgets(doc))).toEqual({ revision: 8, widgets: [] });
});
