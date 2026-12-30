import { expect, test, vi } from 'vitest';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import { TEMPLATE_KINDS } from '../../src/templates/types';
import { createLocalWidgets, createServedWidgets, WIDGETS_KEPT_KEY, WIDGETS_KEY } from '../../src/widgets/library-source';
import { parseWidgetFile, type WidgetFile } from '../../src/widgets/widget-file';
import { applyWidgetOps, emptyWidgetsDoc, keepLaterWidgets, laterWidgets, normalizeWidgetsDoc, parseWidgetOps, type WidgetOp, type WidgetsDoc } from '../../src/widgets/widget-library';

// Which widget draws a kind of tile, in the whole house. Here a widget that draws a tile is read everywhere, also where a
// list is read back.
vi.mock('../../src/widgets/widget-file', async (original) => {
  const real = await original<typeof import('../../src/widgets/widget-file')>();
  return { ...real, parseWidgetFile: (raw: unknown, how: { draws?: boolean } = {}) => real.parseWidgetFile(raw, { draws: true, ...how }) };
});

function widget(id: string, over: Record<string, unknown> = {}): WidgetFile {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id, name: id, html: '', css: '', js: '', permissions: [], ...over });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
}
const drawing = (id: string, ...kinds: string[]): WidgetFile => widget(id, { draws: { kinds } });
const plain = (id: string): WidgetFile => widget(id, { version: 1, permissions: undefined });
const face = (kind: string, id: string | null): WidgetOp => ({ face: { kind, widget: id } }) as WidgetOp;
const from = (...ops: WidgetOp[]): WidgetsDoc => applyWidgetOps(emptyWidgetsDoc(), ops);

const ring = drawing('ring', 'climate', 'humidity');
const lamp = drawing('lamp', 'light');

// ----- choosing -----

test('a widget is chosen for a kind of tile, and taken away again; without a choice there is no such field', () => {
  const none = from({ add: ring }, { add: lamp });
  expect(none).not.toHaveProperty('faces');
  const one = applyWidgetOps(none, [face('climate', 'ring')]);
  expect(one).toEqual({ ...none, faces: { climate: 'ring' } });
  expect(applyWidgetOps(one, [face('light', 'lamp')]).faces).toEqual({ climate: 'ring', light: 'lamp' });
  expect(applyWidgetOps(one, [face('climate', null)])).toEqual(none);
  expect(applyWidgetOps(one, [face('climate', null)])).not.toHaveProperty('faces');
  // another in its place
  const other = drawing('dial', 'climate');
  expect(applyWidgetOps(one, [{ add: other }, face('climate', 'dial')]).faces).toEqual({ climate: 'dial' });
  // however they were chosen, the list is written the same way
  const both = [face('climate', 'ring'), face('light', 'lamp')];
  expect(JSON.stringify(applyWidgetOps(none, both))).toBe(JSON.stringify(applyWidgetOps(none, [...both].reverse())));
});

test('a choice that cannot be, or that says what was there, changes nothing at all', () => {
  const doc = from({ add: ring }, { add: plain('gauge') }, face('climate', 'ring'));
  for (const op of [face('light', 'ring'), face('climate', 'gone'), face('climate', 'gauge'), face('camera', 'ring'), face('constructor', 'ring'), face('climate', 'constructor'), face('climate', 'ring'), face('humidity', null), face('light', null)]) {
    expect(applyWidgetOps(doc, [op]), JSON.stringify(op)).toBe(doc);
  }
});

test('an operation from outside has to be a kind of tile and an id, or null; anything else refuses the lot', () => {
  expect(parseWidgetOps([face('climate', 'ring'), face('light', null)])).toEqual([face('climate', 'ring'), face('light', null)]);
  for (const kind of TEMPLATE_KINDS) expect(parseWidgetOps([face(kind, 'a')])).toHaveLength(1);
  // which widgets there are is not known here
  expect(parseWidgetOps([face('light', 'gone')])).toHaveLength(1);
  const wrong = [
    face('camera', 'ring'), face('widget', 'ring'), face('any', 'ring'), face('constructor', 'ring'), face('climate', 'Bad Id'), face('climate', 'widget:ring'),
    { face: { kind: 'climate' } }, { face: { kind: 'climate', widget: false } }, { face: { kind: 'climate', widget: 5 } }, { face: { widget: 'ring' } }, { face: null }, { face: 'ring' }, { face: ['climate', 'ring'] },
  ];
  for (const op of wrong) expect(parseWidgetOps([face('light', null), op]), JSON.stringify(op)).toBeNull();
  // nothing else comes along with it
  expect(parseWidgetOps([{ face: { kind: 'climate', widget: 'ring', size: 2 } }])).toEqual([face('climate', 'ring')]);
});

// ----- what becomes of a choice -----

test('with the widget its choices go, also when it comes back at once', () => {
  const doc = from({ add: ring }, { add: lamp }, face('climate', 'ring'), face('humidity', 'ring'), face('light', 'lamp'));
  expect(applyWidgetOps(doc, [{ remove: 'ring' }]).faces).toEqual({ light: 'lamp' });
  expect(applyWidgetOps(doc, [{ remove: 'ring' }, { add: ring }]).faces).toEqual({ light: 'lamp' });
  expect(applyWidgetOps(doc, [{ remove: 'ring' }, { remove: 'lamp' }])).not.toHaveProperty('faces');
});

test('a new version keeps the choices for what it still draws, and is chosen for nothing more', () => {
  const doc = from({ add: ring }, face('climate', 'ring'), face('humidity', 'ring'));
  expect(applyWidgetOps(doc, [{ add: { ...ring, widgetVersion: '2' } }]).faces).toEqual({ climate: 'ring', humidity: 'ring' });
  expect(applyWidgetOps(doc, [{ add: drawing('ring', 'climate', 'sensor') }]).faces).toEqual({ climate: 'ring' });
  // what it lost for a moment it does not get back by itself
  expect(applyWidgetOps(doc, [{ add: drawing('ring', 'climate') }, { add: ring }]).faces).toEqual({ climate: 'ring' });
  expect(applyWidgetOps(doc, [{ add: widget('ring') }])).not.toHaveProperty('faces');
});

test('of a stored list a choice without a widget that draws it falls away', () => {
  const stored = { revision: 3, widgets: [ring, plain('gauge')], faces: { climate: 'ring', humidity: 'gauge', light: 'ring', sensor: 'gone', camera: 'ring', constructor: 'ring', cover: 5, fan: ['ring'] } };
  expect(normalizeWidgetsDoc(stored)).toEqual({ revision: 3, widgets: [ring, plain('gauge')], faces: { climate: 'ring' } });
  for (const faces of [null, 'climate', ['ring'], {}, { climate: null }]) expect(normalizeWidgetsDoc({ ...stored, faces })).toEqual({ revision: 3, widgets: stored.widgets });
});

// ----- an app or a page of before -----

/** The list as an app or a page of before saves it: without version 2, and without what it does not know. */
const older = (doc: WidgetsDoc, change: (widgets: WidgetFile[]) => WidgetFile[] = (widgets) => widgets): WidgetsDoc =>
  ({ revision: doc.revision + 1, widgets: change(doc.widgets.filter(({ version }) => version === 1)) });

test('what is left out there comes back with the widget, and only while the list says nothing of it itself', () => {
  const doc = from({ add: plain('gauge') }, { add: ring }, { add: lamp }, face('climate', 'ring'), face('light', 'lamp'));
  const copy = laterWidgets(doc);
  expect(copy).toMatchObject({ faces: { climate: 'ring', light: 'lamp' } });
  expect(keepLaterWidgets(doc, copy)).toBe(doc);
  expect(keepLaterWidgets(older(doc), copy)).toMatchObject({ widgets: doc.widgets, faces: doc.faces });
  // another took its place there: that one draws nothing
  expect(keepLaterWidgets(older(doc, (widgets) => [...widgets, plain('ring')]), copy).faces).toEqual({ light: 'lamp' });
  // a list with a choice of its own is one of this version
  const chosen = applyWidgetOps(doc, [face('light', null)]);
  expect(keepLaterWidgets(chosen, copy)).toBe(chosen);
  for (const wrong of [null, 'ring', { climate: 'gone', light: 'ring' }]) expect(keepLaterWidgets(older(doc), { ...copy, faces: wrong })).not.toHaveProperty('faces');
});

/** The settings of the hub, which outlive every app that runs on it. */
function hub() {
  const settings = new Map<string, unknown>();
  const read = (key: string): WidgetsDoc => structuredClone(settings.get(key)) as WidgetsDoc;
  return {
    read,
    start: () => createSharedWidgets({ load: () => read('list'), save: (doc) => { settings.set('list', doc); }, kept: { load: () => read('copy') ?? null, save: (doc) => { settings.set('copy', doc); } } }),
    older: () => { settings.set('list', older(read('list'))); },
  };
}

test('on the hub: over an app of before and back, and what was taken away here stays away', () => {
  const bed = hub();
  bed.start().apply([{ add: plain('gauge') }, { add: ring }, face('climate', 'ring'), face('humidity', 'ring')]);
  expect(bed.read('list')).toMatchObject({ faces: { climate: 'ring', humidity: 'ring' } });
  expect(bed.start().get().faces).toEqual({ climate: 'ring', humidity: 'ring' });
  bed.older();
  expect(bed.read('list')).not.toHaveProperty('faces');
  expect(bed.start().get().faces).toEqual({ climate: 'ring', humidity: 'ring' });
  // one of the two, and then the last: neither at the next start nor after an app of before
  for (const [kind, left] of [['humidity', { climate: 'ring' }], ['climate', undefined]] as const) {
    bed.start().apply([face(kind, null)]);
    expect(bed.start().get().faces).toEqual(left);
    bed.older();
    expect(bed.start().get().faces).toEqual(left);
  }
  expect(bed.start().get().widgets.map(({ id }) => id)).toEqual(['gauge', 'ring']);
});

test('on the hub a choice is a change that every page hears, and one that changes nothing is none', () => {
  const widgets = hub().start();
  const heard: number[] = [];
  widgets.subscribe((revision) => { heard.push(revision); });
  widgets.apply([{ add: ring }]);
  expect(widgets.apply([face('climate', 'ring')])).toMatchObject({ revision: 2, faces: { climate: 'ring' } });
  widgets.apply([face('climate', 'ring')]);
  widgets.apply([face('light', 'ring')]);
  expect(heard).toEqual([1, 2]);
});

function browser() {
  const data = new Map<string, string>();
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); }, removeItem: (key: string) => { data.delete(key); } };
  const target = new EventTarget() as unknown as Window;
  const list = (key: string): WidgetsDoc => JSON.parse(data.get(key) ?? '{}')['hub-1'];
  return {
    list, page: () => createLocalWidgets(storage, () => 'hub-1', target),
    older: () => { data.set(WIDGETS_KEY, JSON.stringify({ 'hub-1': older(list(WIDGETS_KEY)) })); },
    elsewhere: () => { target.dispatchEvent(Object.assign(new Event('storage'), { key: WIDGETS_KEY })); },
  };
}

test('in a browser with its own key: over a page of before and back, and what was taken away here stays away', async () => {
  const bed = browser();
  expect(bed.page().faces()).toEqual({});
  await bed.page().change([{ add: plain('gauge') }, { add: ring }, face('climate', 'ring')]);
  expect([bed.list(WIDGETS_KEY).faces, bed.list(WIDGETS_KEPT_KEY).faces, bed.page().faces()]).toEqual(Array(3).fill({ climate: 'ring' }));
  bed.older();
  expect([bed.list(WIDGETS_KEY).faces, bed.page().faces()]).toEqual([undefined, { climate: 'ring' }]);
  await bed.page().change([face('climate', null)]);
  expect(bed.page().faces()).toEqual({});
  bed.older();
  expect([bed.page().faces(), bed.page().list().map(({ id }) => id)]).toEqual([{}, ['gauge', 'ring']]);
});

test('in a browser with its own key only a choice is told too, also one of another tab', async () => {
  const bed = browser();
  const here = bed.page();
  const told: unknown[] = [];
  here.subscribe(() => { told.push(here.faces()); });
  await here.change([{ add: ring }]);
  await here.change([face('climate', 'ring')]);
  await bed.page().change([face('humidity', 'ring')]);
  bed.elsewhere();
  expect(told).toEqual([{}, { climate: 'ring' }, { climate: 'ring', humidity: 'ring' }]);
});

test('on a page of the hub: the choices come along with the list, and a change of only those is told', async () => {
  const widgets = createSharedWidgets({ load: () => undefined, save: () => {} });
  const listeners: Record<string, (value: object) => void> = {};
  const link = {
    on(type: string, listener: (value: object) => void) { listeners[type] = listener; return () => {}; },
    request: async (method: string, _: string, body?: unknown) => structuredClone(method === 'GET' ? widgets.get() : widgets.apply(parseWidgetOps((body as { ops: unknown }).ops)!)),
  };
  const library = createServedWidgets(link as never);
  expect(library.faces()).toEqual({});
  const told: unknown[] = [];
  library.subscribe(() => { told.push(library.faces()); });
  expect(await library.change([{ add: ring }])).toBe('ok');
  expect(await library.change([face('climate', 'ring')])).toBe('ok');
  // and one that another device made
  listeners['widgets']!({ revision: widgets.apply([face('humidity', 'ring'), face('climate', null)]).revision });
  await vi.waitFor(() => { expect(told).toEqual([{}, { climate: 'ring' }, { humidity: 'ring' }]); });
});
