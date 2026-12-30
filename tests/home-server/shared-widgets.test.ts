import { expect, test } from 'vitest';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import { parseWidgetFile, type WidgetFile } from '../../src/widgets/widget-file';
import { MAX_WIDGETS, type WidgetsDoc } from '../../src/widgets/widget-library';

// The hub keeps beside the list a copy of what an app of before does not know: such an app reads the same list, leaves out
// a widget of version 2 and every mark, and saves that again at its first change.

const widget = (id: string, version: 1 | 2 = 1, name = id): WidgetFile => {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version, id, name, html: '', css: '', js: '', ...(version === 2 ? { permissions: [] } : {}) });
  if (!parsed.ok) throw new Error('bad');
  return parsed.widget;
};

/** The settings of the hub, which outlive every app that runs on it. */
function hub(list?: unknown) {
  const settings = new Map<string, string>(list === undefined ? [] : [['list', JSON.stringify(list)]]);
  const writes: string[] = [];
  const read = (key: string): unknown => (settings.has(key) ? JSON.parse(settings.get(key)!) : undefined);
  const write = (key: string, value: unknown): void => {
    writes.push(value === null ? `${key} gone` : key);
    if (value === null) settings.delete(key);
    else settings.set(key, JSON.stringify(value));
  };
  return {
    settings, writes, read,
    /** The app of now. */
    start: () => createSharedWidgets({ load: () => read('list'), save: (doc) => write('list', doc), kept: { load: () => read('copy'), save: (doc) => write('copy', doc) } }),
    /** An app of before, at a change of its own. */
    older(change: (widgets: WidgetFile[]) => WidgetFile[] = (widgets) => widgets) {
      const { revision, widgets } = read('list') as WidgetsDoc;
      settings.set('list', JSON.stringify({ revision: revision + 1, widgets: change(widgets.filter(({ version }) => version === 1)) }));
    },
  };
}
const ids = (doc: WidgetsDoc): string[] => doc.widgets.map(({ id }) => id);

test('what an app of before left out is back at the next start, with a higher number, saved once', () => {
  const bed = hub();
  bed.start().apply([{ add: widget('plain') }, { add: widget('later', 2) }]);
  bed.older();
  const before = (bed.read('list') as WidgetsDoc).revision;
  expect(ids(bed.read('list') as WidgetsDoc)).toEqual(['plain']);
  bed.writes.length = 0;
  const doc = bed.start().get();
  expect(doc).toEqual({ revision: before + 1, widgets: [widget('plain'), widget('later', 2)], from: { plain: 'other', later: 'other' } });
  expect(bed.writes).toEqual(['copy', 'list']);
  expect(bed.read('list')).toEqual(doc);
  // and at the start after it nothing is new
  expect(bed.start().get()).toEqual(doc);
  expect(bed.writes).toEqual(['copy', 'list']);
});

test('what was taken away or replaced on the app of before stays so', () => {
  const bed = hub();
  bed.start().apply([{ add: widget('plain') }, { add: widget('other') }, { add: widget('later', 2) }]);
  bed.older((widgets) => [...widgets.filter(({ id }) => id !== 'plain'), widget('later', 1, 'Van toen')]);
  const doc = bed.start().get();
  expect(doc.widgets).toEqual([widget('other'), widget('later', 1, 'Van toen')]);
  expect(doc.from).toEqual({ other: 'other', later: 'other' });
});

test('a widget the app of before did not show comes back also when the list filled up there, and stays until it is taken away', () => {
  const bed = hub();
  bed.start().apply([{ add: widget('later', 2) }, ...Array.from({ length: MAX_WIDGETS - 1 }, (_, i) => ({ add: widget(`w${i}`) }))]);
  // that app shows eleven, so there one more goes in
  bed.older((widgets) => [...widgets, widget('there')]);
  const all = [...Array.from({ length: MAX_WIDGETS - 1 }, (_, i) => `w${i}`), 'there', 'later'];
  const now = bed.start();
  expect(ids(now.get())).toEqual(all);
  expect(ids(bed.start().get())).toEqual(all);
  now.apply([{ remove: 'w0' }]);
  bed.older();
  expect(ids(bed.start().get())).toEqual(all.slice(1));
  bed.start().apply([{ remove: 'later' }]);
  bed.older();
  expect(ids(bed.start().get())).toEqual(all.slice(1, -1));
});

test('a widget that was put in on the app of before itself has no mark, as one that was there all along; what is sent to the app of now has', () => {
  const bed = hub({ revision: 3, widgets: [widget('old')] });
  bed.start().apply([{ add: widget('later', 2) }]);
  bed.older((widgets) => [...widgets, widget('there')]);
  expect(bed.start().get().from).toEqual({ later: 'other' });
  bed.start().apply([{ add: widget('sent') }]);
  expect(bed.start().get().from).toEqual({ later: 'other', sent: 'other' });
});

test('that a widget is made here is kept, also over an app of before', () => {
  const bed = hub();
  bed.start().apply([{ add: widget('mine', 2), made: true }, { add: widget('plain'), made: true }, { add: widget('theirs', 2) }]);
  const from = { mine: 'house', plain: 'house', theirs: 'other' };
  expect(bed.read('list')).toMatchObject({ from });
  expect(bed.read('copy')).toMatchObject({ from });
  expect(bed.start().get().from).toEqual(from);
  bed.older();
  expect(bed.read('list')).not.toHaveProperty('from');
  expect(bed.start().get().from).toEqual(from);
});

test('what a page of now took away does not come back', () => {
  const bed = hub();
  const now = bed.start();
  now.apply([{ add: widget('plain') }, { add: widget('later', 2) }, { add: widget('last', 2) }]);
  now.apply([{ remove: 'later' }]);
  bed.older();
  expect(ids(bed.start().get())).toEqual(['plain', 'last']);
  bed.start().apply([{ remove: 'last' }]);
  bed.older();
  expect(ids(bed.start().get())).toEqual(['plain']);
});

test('without anything new no copy is written, and an old one goes', () => {
  const bed = hub({ revision: 3, widgets: [widget('a'), widget('b')] });
  const now = bed.start();
  expect(bed.writes).toEqual([]);
  now.apply([{ remove: 'b' }]);
  expect(bed.writes).toEqual(['list']);
  now.apply([{ add: widget('later', 2) }]);
  now.apply([{ remove: 'later' }]);
  now.apply([{ remove: 'a' }]);
  expect(bed.writes).toEqual(['list', 'copy', 'list', 'copy gone', 'list', 'list']);
  expect([...bed.settings.keys()]).toEqual(['list']);
  // also one that was there when the app started
  bed.start().apply([{ add: widget('later', 2) }]);
  bed.writes.length = 0;
  bed.start().apply([{ remove: 'later' }]);
  expect(bed.writes).toEqual(['copy gone', 'list']);
});

test('where no copy can be kept everything is as before', () => {
  const saved: WidgetsDoc[] = [];
  const widgets = createSharedWidgets({ load: () => ({ revision: 3, widgets: [widget('a')] }), save: (doc) => { saved.push(doc); } });
  expect(saved).toEqual([]);
  const heard: number[] = [];
  widgets.subscribe((revision) => { heard.push(revision); });
  widgets.apply([{ add: widget('later', 2) }]);
  expect(saved).toEqual([{ revision: 4, widgets: [widget('a'), widget('later', 2)], from: { later: 'other' } }]);
  expect(heard).toEqual([4]);
});
