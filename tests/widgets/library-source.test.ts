import { expect, test } from 'vitest';
import { RequestError } from '../../src/served/link';
import { createLocalWidgets, createServedWidgets, WIDGETS_KEPT_KEY, WIDGETS_KEY } from '../../src/widgets/library-source';
import { parseWidgetFile, type WidgetFile } from '../../src/widgets/widget-file';
import { applyWidgetOps, MAX_WIDGETS, type WidgetsDoc } from '../../src/widgets/widget-library';

const widget = (id: string, version: 1 | 2 = 1): WidgetFile => {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version, id, name: id, html: '', css: '', js: '', ...(version === 2 ? { permissions: [] } : {}) });
  if (!parsed.ok) throw new Error('bad');
  return parsed.widget;
};
const settle = () => new Promise((done) => { setTimeout(done, 0); });

function hubBed() {
  const listeners: Record<string, ((value: never) => void)[]> = {};
  let hub: WidgetsDoc = { revision: 0, widgets: [] };
  let answer: 'ok' | 'use-only' | 'offline' = 'ok';
  const asked: string[] = [];
  const link = {
    on(type: string, listener: (value: never) => void) { (listeners[type] ??= []).push(listener); return () => {}; },
    async request(method: string, path: string, body?: unknown) {
      asked.push(`${method} ${path}`);
      if (answer === 'offline') throw new TypeError('offline');
      if (method === 'GET') return hub;
      if (answer === 'use-only') throw new RequestError(403, { error: 'use-only' });
      hub = { ...applyWidgetOps(hub, (body as { ops: [] }).ops), revision: hub.revision + 1 };
      return hub;
    },
  };
  const emit = (type: string, value: unknown) => { for (const listener of listeners[type] ?? []) listener(value as never); };
  return { link, emit, asked, setAnswer: (next: typeof answer) => { answer = next; }, setHub: (doc: WidgetsDoc) => { hub = doc; } };
}

test('on the hub: read when the stream opens with news, changed with operations, refused when the device may only use', async () => {
  const bed = hubBed();
  const library = createServedWidgets(bed.link as never);
  let told = 0;
  library.subscribe(() => { told += 1; });
  bed.setHub({ revision: 2, widgets: [widget('a')] });
  bed.emit('open', { widgets: 2 });
  await settle();
  expect(library.list().map((w) => w.id)).toEqual(['a']);
  expect(await library.change([{ add: widget('b') }])).toBe('ok');
  expect(library.list().map((w) => w.id)).toEqual(['a', 'b']);
  expect(told).toBe(2);
  bed.setAnswer('use-only');
  expect(await library.change([{ remove: 'a' }])).toBe('refused');
  bed.setAnswer('offline');
  expect(await library.change([{ remove: 'a' }])).toBe('unreachable');
});

test('on the hub: a list above twelve comes whole', async () => {
  const bed = hubBed();
  const library = createServedWidgets(bed.link as never);
  const widgets = [...Array.from({ length: MAX_WIDGETS }, (_, i) => widget(`w${i}`)), widget('later', 2)];
  bed.setHub({ revision: 2, widgets });
  bed.emit('open', { widgets: 2 });
  await settle();
  expect(library.list()).toEqual(widgets);
});

test('a hub that knows no widgets is never asked', async () => {
  const bed = hubBed();
  createServedWidgets(bed.link as never);
  bed.emit('open', { widgets: null });
  await settle();
  expect(bed.asked).toEqual([]);
});

test('in a browser with its own key: per hub, kept in the browser', async () => {
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } };
  let hub: string | null = 'hub-1';
  const library = createLocalWidgets(storage, () => hub);
  expect(await library.change([{ add: widget('a') }])).toBe('ok');
  expect(library.list().map((w) => w.id)).toEqual(['a']);
  hub = 'hub-2';
  expect(library.list()).toEqual([]);
  hub = 'hub-1';
  expect(createLocalWidgets(storage, () => 'hub-1').list().map((w) => w.id)).toEqual(['a']);
  expect(JSON.parse(data.get(WIDGETS_KEY)!)).toHaveProperty('hub-1');
  hub = null;
  expect(await library.change([{ add: widget('b') }])).toBe('refused');
});

test('in a browser with its own key a widget made here is marked as on the hub', async () => {
  const bed = browser();
  await bed.page().change([{ add: widget('mine', 2), made: true, fresh: true }, { add: widget('theirs', 2) }]);
  expect(['mine', 'theirs'].map((id) => bed.page().from(id))).toEqual(['house', 'other']);
  bed.olderPage();
  expect(['mine', 'theirs'].map((id) => bed.page().from(id))).toEqual(['house', 'other']);
  await bed.page().change([{ add: widget('mine') }]);
  expect(bed.page().from('mine')).toBe('other');
});

test('what another tab changed is told until it is over', () => {
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } };
  const target = new EventTarget() as unknown as Window;
  const over = new AbortController();
  const library = createLocalWidgets(storage, () => 'hub-1', target, over.signal);
  let told = 0;
  library.subscribe(() => { told += 1; });
  const elsewhere = () => { target.dispatchEvent(Object.assign(new Event('storage'), { key: WIDGETS_KEY })); };
  elsewhere();
  expect(told).toBe(1);
  over.abort();
  elsewhere();
  expect(told).toBe(1);
});

test('on the hub the marks come along with the list', async () => {
  const bed = hubBed();
  const library = createServedWidgets(bed.link as never);
  bed.setHub({ revision: 2, widgets: [widget('a'), widget('b')], from: { a: 'house' } });
  bed.emit('open', { widgets: 2 });
  await settle();
  await library.change([{ add: widget('c', 2) }]);
  expect(['a', 'b', 'c', 'gone', 'constructor'].map((id) => library.from(id))).toEqual(['house', null, 'other', null, null]);
});

/** One browser with several pages; `room`: how many letters fit in it. */
function browser(room = Infinity) {
  const data = new Map<string, string>();
  const refused: string[] = [];
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem(key: string, value: string) {
      const others = [...data].filter(([other]) => other !== key).reduce((sum, [, kept]) => sum + kept.length, 0);
      if (others + value.length > room) { refused.push(key); throw new Error('quota'); }
      data.set(key, value);
    },
    removeItem: (key: string) => { data.delete(key); },
  };
  const lists = (): Record<string, WidgetsDoc> => JSON.parse(data.get(WIDGETS_KEY) ?? '{}');
  return {
    data, refused, storage, lists, setRoom: (next: number) => { room = next; },
    page: (hub = 'hub-1') => createLocalWidgets(storage, () => hub),
    /** A page of before, which reads all, leaves out what it does not know and saves its own house again. */
    olderPage(change: (widgets: WidgetFile[]) => WidgetFile[] = (widgets) => widgets, hub = 'hub-1') {
      const { revision, widgets } = lists()[hub] ?? { revision: 0, widgets: [] };
      data.set(WIDGETS_KEY, JSON.stringify({ ...lists(), [hub]: { revision: revision + 1, widgets: change(widgets.filter(({ version }) => version === 1)) } }));
    },
  };
}
const ids = (library: { list(): WidgetFile[] }) => library.list().map(({ id }) => id);

test('a page of before saves the list without what it does not know, and that is still there', async () => {
  const bed = browser();
  await bed.page().change([{ add: widget('plain') }, { add: widget('second') }, { add: widget('later', 2) }]);
  bed.olderPage((widgets) => widgets.filter(({ id }) => id !== 'second'));
  expect(bed.lists()['hub-1']).toEqual({ revision: 2, widgets: [widget('plain')] });
  const library = bed.page();
  expect(ids(library)).toEqual(['plain', 'later']);
  expect(['plain', 'later', 'second'].map((id) => library.from(id))).toEqual(['other', 'other', null]);
  // and the next change here writes all of it down again
  await library.change([{ add: widget('new') }]);
  expect(bed.lists()['hub-1']).toEqual({ revision: 3, widgets: [widget('plain'), widget('later', 2), widget('new')], from: { plain: 'other', later: 'other', new: 'other' } });
});

test('a widget a page of before does not show stays, also when the list filled up there', async () => {
  const bed = browser();
  const plain = Array.from({ length: MAX_WIDGETS - 1 }, (_, i) => widget(`w${i}`));
  await bed.page().change([{ add: widget('later', 2) }, ...plain.map((add) => ({ add }))]);
  bed.olderPage((widgets) => [...widgets, widget('there')]);
  const library = bed.page();
  const all = [...plain.map(({ id }) => id), 'there', 'later'];
  expect(ids(library)).toEqual(all);
  await library.change([{ remove: 'w0' }]);
  expect([ids(library), ids(bed.page())]).toEqual([all.slice(1), all.slice(1)]);
  await library.change([{ add: widget('new') }]);
  expect(ids(bed.page())).toEqual(all.slice(1));
});

test('a widget that a page of before put in the list itself has no mark, also after a change here', async () => {
  const bed = browser();
  await bed.page().change([{ add: widget('later', 2) }]);
  bed.olderPage((widgets) => [...widgets, widget('there')]);
  const library = bed.page();
  expect(['there', 'later'].map((id) => library.from(id))).toEqual([null, 'other']);
  await library.change([{ add: widget('here') }]);
  expect(['there', 'later', 'here'].map((id) => library.from(id))).toEqual([null, 'other', 'other']);
});

test('what a page of now took away stays away, whatever a page of before saves', async () => {
  const bed = browser();
  await bed.page().change([{ add: widget('plain') }, { add: widget('later', 2) }]);
  await bed.page().change([{ remove: 'later' }]);
  bed.olderPage();
  expect(ids(bed.page())).toEqual(['plain']);
});

test('without anything new there is one key, and with the last of it the copy goes too', async () => {
  const bed = browser();
  bed.data.set(WIDGETS_KEY, JSON.stringify({ 'hub-1': { revision: 3, widgets: [widget('a'), widget('b')] } }));
  await bed.page().change([{ remove: 'b' }]);
  expect([...bed.data]).toEqual([[WIDGETS_KEY, JSON.stringify({ 'hub-1': { revision: 4, widgets: [widget('a')] } })]]);
  await bed.page().change([{ add: widget('later', 2) }]);
  expect([...bed.data.keys()].sort()).toEqual([WIDGETS_KEY, WIDGETS_KEPT_KEY]);
  await bed.page().change([{ remove: 'later' }]);
  expect([...bed.data.keys()]).toEqual([WIDGETS_KEY]);
});

test('each house has a copy of its own, for as long as its list is kept', async () => {
  const bed = browser();
  await bed.page('hub-1').change([{ add: widget('one', 2) }]);
  await bed.page('hub-2').change([{ add: widget('two', 2) }]);
  bed.olderPage(undefined, 'hub-1');
  bed.olderPage(undefined, 'hub-2');
  expect([ids(bed.page('hub-1')), ids(bed.page('hub-2')), ids(bed.page('hub-3'))]).toEqual([['one'], ['two'], []]);
  await bed.page('hub-2').change([{ remove: 'two' }]);
  expect(Object.keys(JSON.parse(bed.data.get(WIDGETS_KEPT_KEY)!))).toEqual(['hub-1']);
  for (const hub of ['a', 'b', 'c', 'd']) await bed.page(hub).change([{ add: widget('x', 2) }]);
  expect(Object.keys(JSON.parse(bed.data.get(WIDGETS_KEPT_KEY)!)).sort()).toEqual(['a', 'b', 'c', 'd']);
  // of a house that is not in the list any more nothing comes back
  bed.data.delete(WIDGETS_KEY);
  expect(ids(bed.page('a'))).toEqual([]);
});

test('a copy that cannot be read changes nothing', () => {
  const bed = browser();
  bed.data.set(WIDGETS_KEY, JSON.stringify({ 'hub-1': { revision: 3, widgets: [widget('a')] } }));
  for (const wrong of ['{', 'null', '[]', '5', '{"hub-1":"x"}', '{"hub-1":{"widgets":[{"format":"x"}]}}']) {
    bed.data.set(WIDGETS_KEPT_KEY, wrong);
    expect([wrong, ids(bed.page())]).toEqual([wrong, ['a']]);
  }
});

test('without room for the copy it goes, and the widgets themselves are saved', async () => {
  const list = JSON.stringify({ 'hub-1': { revision: 2, widgets: [widget('later', 2), widget('next', 2)], from: { later: 'other', next: 'other' } } });
  // the copy is refused itself, or it takes the room of the list
  for (const [room, first] of [[list.length + 10, WIDGETS_KEPT_KEY], [list.length * 2 - 30, WIDGETS_KEY]] as const) {
    const bed = browser();
    await bed.page().change([{ add: widget('later', 2) }]);
    bed.setRoom(room);
    expect(await bed.page().change([{ add: widget('next', 2) }])).toBe('ok');
    expect(bed.refused[0]).toBe(first);
    expect([...bed.data]).toEqual([[WIDGETS_KEY, list]]);
  }
});

test('an older copy never stays when there is no room for the new one', async () => {
  const bed = browser();
  const long = (id: string, version: 1 | 2, length: number): WidgetFile => ({ ...widget(id, version), js: 'x'.repeat(length) });
  await bed.page().change([{ add: long('big', 1, 5000) }, { add: widget('later', 2) }]);
  bed.setRoom([...bed.data.values()].join('').length);
  expect(await bed.page().change([{ remove: 'big' }, { remove: 'later' }, { add: long('next', 2, 500) }])).toBe('ok');
  expect(bed.refused).toEqual([WIDGETS_KEPT_KEY]);
  expect([...bed.data.keys()]).toEqual([WIDGETS_KEY]);
  bed.olderPage((widgets) => [...widgets, widget('plain')]);
  expect(ids(bed.page())).toEqual(['plain']);
});

test('a change there is no room for is refused, and what was there stays, the copy too', async () => {
  const bed = browser();
  await bed.page().change([{ add: widget('plain') }, { add: widget('later', 2) }]);
  bed.olderPage();
  const before = [...bed.data].sort();
  bed.setRoom([...bed.data.values()].join('').length + 20);
  const big = { ...widget('big'), js: 'x'.repeat(5000) };
  const library = bed.page();
  expect(await library.change([{ add: big }])).toBe('refused');
  expect([...bed.data].sort()).toEqual(before);
  expect(ids(library)).toEqual(['plain', 'later']);
});
