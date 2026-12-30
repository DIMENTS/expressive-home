import { describe, expect, test } from 'vitest';
import { createDocuments } from '../../src/home-server/documents';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import { createSharedTemplates } from '../../src/home-server/shared-templates';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import { KNOWN_KINDS } from '../../src/layout/keep-widgets';
import type { HubLayout, TileLayout } from '../../src/layout/types';
import { MAX_WIDGETS } from '../../src/widgets/widget-library';
import { placedStores, STORE_ID, storeRights } from '../../src/widgets/stores';
import { parseWidgetFile, type WidgetFile } from '../../src/widgets/widget-file';
import { HOMEY_ID } from '../helpers/fake-hub';
import { hubStores, storeId } from '../helpers/hub-stores';
import { board, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';
import { templateShelves } from '../helpers/template-shelves';

// The shared documents of the house without any way of transport: what the server at home and the door from outside
// both do with them, so both keep to the same rules.

function house() {
  const layouts = createSharedLayouts({ load: () => undefined, save: () => {} });
  const looks = createSharedLooks({ load: () => undefined, save: () => {} });
  const widgets = createSharedWidgets({ load: () => undefined, save: () => {} });
  return { layouts, looks, widgets, documents: createDocuments({ layouts, looks, widgets }) };
}

test('it tells the three documents and their revisions', () => {
  const { documents } = house();
  expect(documents.revisions()).toEqual({ layouts: 0, looks: 0, rescue: 0, widgets: 0 });
  expect(documents.layouts()).toMatchObject({ revision: 0 });
  expect(documents.looks()).toMatchObject({ revision: 0, themes: [] });
  expect(documents.widgets()).toMatchObject({ revision: 0 });
});

test('the revision of the files of the house is told where there are files, and only there', () => {
  const { layouts, looks, widgets } = house();
  let revision = 0;
  const documents = createDocuments({ layouts, looks, widgets, files: { revision: () => revision } });
  expect(documents.revisions()).toEqual({ layouts: 0, looks: 0, rescue: 0, widgets: 0, files: 0 });
  revision = 7;
  expect(documents.revisions()).toMatchObject({ files: 7 });
  expect(Object.keys(house().documents.revisions())).not.toContain('files');
});

test('only a device that may arrange saves a layout, from the revision it knows; a stale one gets the document of now', () => {
  const { documents } = house();
  expect(documents.putLayouts('use', { base: 0, layouts: {} })).toEqual({ error: 'role' });
  const first = documents.putLayouts('edit', { base: 0, layouts: {}, sectionSeeds: { 'type:lights': '#3b6939' } });
  expect(first).toMatchObject({ ok: true, doc: { revision: 1 } });
  expect(documents.putLayouts('edit', { base: 0, layouts: {} })).toMatchObject({ ok: false, doc: { revision: 1 } });
  expect(documents.putLayouts('edit', { layouts: {} })).toMatchObject({ ok: false });
});

test('changes of looks are checked, must fit, and need the right to arrange', () => {
  const { documents } = house();
  const ops = [{ house: { theme: 'rustig', seed: '#a6422a', mode: 'dark' } }];
  expect(documents.looksOps('use', ops)).toEqual({ error: 'role' });
  expect(documents.looksOps('edit', 'no list')).toEqual({ error: 'bad' });
  expect(documents.looksOps('edit', ops)).toMatchObject({ doc: { revision: 1, house: { seed: '#a6422a', mode: 'dark' } } });
  // themes just under the limit of one each: twenty together are more than all may be
  const strak = { format: 2, id: 't-bbbbbbbbbbbbbbbb', name: 'Strak', maker: '', base: 'leeg', seed: null, userSeed: true, knobs: {}, app: '1.2.0', values: { both: { 'tile-bg': '#ffffff' } } };
  const big = (n: number) => ({ ...strak, id: `t-${String(n).padStart(16, '0')}`, values: { both: Object.fromEntries(Array.from({ length: 300 }, (_, k) => [`x${k}`, 'a'.repeat(190)])) } });
  const many = Array.from({ length: 20 }, (_, n) => ({ save: big(n) }));
  expect(documents.looksOps('edit', many)).toEqual({ error: 'too-big' });
});

test('at home the page says where CSS comes from; from outside the house’s own CSS keeps that only while it does not change', () => {
  const { documents, looks } = house();
  const terminal = { format: 1, id: 't-00000000000000c1', name: 'Terminal', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.4.0' };
  const css = (text: string, from: 'house' | 'other') => ({ css: { id: terminal.id, text, from } });
  const kept = () => looks.get().cssFrom?.[terminal.id];
  documents.looksOps('edit', [{ save: terminal }, css('::part(tile) { border-radius: 0 }', 'house')]);
  expect(kept()).toBe('house');
  documents.looksOps('edit', [css('::part(tile) { color: #77ff77 }', 'other')]);
  expect(kept()).toBe('other');
  documents.looksOps('edit', [css('::part(tile) { color: #77ff77 }', 'house')]);
  expect(kept()).toBe('house');
  documents.looksOps('edit', [css('::part(tile) { color: #77ff77 }', 'other')], true);
  expect(kept()).toBe('house');
  documents.looksOps('edit', [css('::part(tile) { color: #111111 }', 'house')], true);
  expect(kept()).toBe('other');
});

test('changes of own widgets are checked and need the right to arrange', () => {
  const { documents } = house();
  expect(documents.widgetsOps('use', [{ remove: 'w-1' }])).toEqual({ error: 'role' });
  expect(documents.widgetsOps('edit', [{ nonsense: 1 }])).toEqual({ error: 'bad' });
  expect(documents.widgetsOps('edit', [{ remove: 'w-1' }])).toMatchObject({ doc: { revision: expect.any(Number) } });
});

describe('the templates of the house', () => {
  const ID = 'tpl-aaaaaaaaaaaaaaaa';
  const TEXT = '<template name="Strak" for="any"><face size="small"><name/></face></template>';
  const [DARK, SOFT] = [1, 2].map((n) => ({ format: 1, id: `t-000000000000000${n}`, name: `Thema ${n}`, maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.8.0' }));
  function withTemplates() {
    const { layouts, looks, widgets } = house();
    const shelves = templateShelves();
    const templates = createSharedTemplates({ ...shelves, themes: () => looks.get().themes.map(({ id }) => id) });
    return { looks, templates, documents: createDocuments({ layouts, looks, widgets, templates }) };
  }

  test('they are read, with their number, only where they are kept', () => {
    const none = house().documents;
    expect(none.templates()).toBeNull();
    expect(none.templatesOps('edit', [{ remove: ID }])).toEqual({ error: 'bad' });
    expect(Object.keys(none.revisions())).not.toContain('templates');
    const { documents } = withTemplates();
    expect(documents.templates()).toEqual({ revision: 0, items: [], themes: {} });
    documents.templatesOps('edit', [{ save: { id: ID, text: TEXT } }]);
    expect(documents.revisions()).toMatchObject({ templates: 1 });
  });

  test('whoever may arrange changes them, and the hub says itself who made what', () => {
    const { documents } = withTemplates();
    expect(documents.templatesOps('use', [{ save: { id: ID, text: TEXT } }])).toEqual({ error: 'role' });
    const kept = { id: ID, text: TEXT, from: 'house', rev: 1 };
    expect(documents.templatesOps('edit', [{ save: { id: ID, text: TEXT } }])).toEqual({ doc: { revision: 1, items: [kept], themes: {} } });
    // a page says nothing of whose it is, which number it has or whether it waits
    for (const more of [{ from: 'house' }, { rev: 9 }, { waiting: false }, { consent: 1 }, { pasted: false }]) {
      expect(documents.templatesOps('edit', [{ save: { id: ID, text: `${TEXT} `, ...more } }])).toEqual({ error: 'bad' });
    }
    expect(documents.templatesOps('edit', 'no list')).toEqual({ error: 'bad' });
    expect(documents.templatesOps('edit', [{ consent: { id: ID, rev: 0 } }])).toEqual({ error: 'bad' });
    expect(documents.templatesOps('edit', [{ save: { id: ID, text: TEXT.padEnd(17 * 1024) } }])).toEqual({ error: 'too-big' });
    expect(documents.templates()!.items).toEqual([kept]);
    const many = Array.from({ length: 50 }, (_, at) => ({ save: { id: `tpl-${String(at).padStart(16, '0')}`, text: TEXT } }));
    expect(documents.templatesOps('edit', many)).toEqual({ error: 'full' });
    expect(documents.templatesOps('edit', [{ save: { id: ID, text: TEXT } }, { revoke: ID }], true)).toEqual({ error: 'at-home' });
    expect(documents.templatesOps('edit', [{ save: { id: ID, text: `${TEXT} ` } }], true)).toMatchObject({ doc: { items: [{ from: 'other', waiting: true }] } });
  });

  test('a theme that is thrown away takes what it chose with it, also when an app of before threw it away; the templates stay', () => {
    const { documents, looks } = withTemplates();
    documents.looksOps('edit', [{ save: DARK }, { save: SOFT }]);
    documents.templatesOps('edit', [{ save: { id: ID, text: TEXT } }, ...[DARK, SOFT].map((theme) => ({ kinds: { theme: theme!.id, kinds: { light: ID } } }))]);
    // it is there again at the end: nothing went
    documents.looksOps('edit', [{ remove: DARK!.id }, { save: DARK }]);
    expect(Object.keys(documents.templates()!.themes)).toEqual([DARK!.id, SOFT!.id]);
    documents.looksOps('edit', [{ remove: DARK!.id }]);
    expect(documents.templates()).toMatchObject({ items: [{ id: ID }], themes: { [SOFT!.id]: {} } });
    expect(Object.keys(documents.templates()!.themes)).toEqual([SOFT!.id]);
    // an app of before threw it away and left what it chose
    looks.apply([{ remove: SOFT!.id }]);
    expect(Object.keys(documents.templates()!.themes)).toEqual([SOFT!.id]);
    documents.looksOps('edit', [{ remove: SOFT!.id }]);
    expect(documents.templates()!.themes).toEqual({});
    // where there are none a theme goes as before
    expect(house().documents.looksOps('edit', [{ remove: DARK!.id }])).toMatchObject({ doc: { themes: [] } });
  });
});

test('from outside no widget is chosen to draw a tile; one that was, stays there', () => {
  const { documents } = house();
  const tiles = (...uses: (string | false)[]) => ({
    [HOMEY_ID]: hubLayout([overview([ownSection('own:a', uses.map((use, at) => sensorTile(`t-${at}`, `d${at}`, 'measure_temperature', { template: use === false ? { use } : { use, slots: { more: { deviceId: 'd9' } } } })))])]),
  });
  const knows = [...KNOWN_KINDS];
  const put = (base: number, layouts: object, away: boolean) => documents.putLayouts('edit', { base, layouts, knows }, away);
  expect(put(0, tiles('tpl-aaaaaaaaaaaaaaaa', false), true)).toMatchObject({ ok: true });
  expect(put(1, tiles('tpl-aaaaaaaaaaaaaaaa', 'widget:ring'), true)).toEqual({ error: 'at-home' });
  expect(put(1, tiles('widget:ring', false), false)).toMatchObject({ ok: true });
  expect(put(2, tiles('widget:ring', 'tpl-aaaaaaaaaaaaaaaa'), true)).toMatchObject({ ok: true });
  // another widget, or the same on another tile, is a new choice
  expect(put(3, tiles('widget:meter', false), true)).toEqual({ error: 'at-home' });
  expect(put(3, tiles('widget:ring', 'widget:ring'), true)).toEqual({ error: 'at-home' });
  expect(put(3, tiles(false, false), true)).toMatchObject({ ok: true });
});

describe('a widget that comes in where there is storage of one with its id', () => {
  const HUB = HOMEY_ID;
  const [OLD, OTHER] = [storeId(1), storeId(2)];
  const OWN = 'own:notes';
  /** What a page of now says that it knows, so that nothing is put back for it. */
  const PAGE = { knows: [...KNOWN_KINDS] };
  const notes = (js: string, permissions: string[] = ['storage'], id = 'notes'): WidgetFile => {
    const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id, name: 'Notes', html: '', css: '', js, permissions });
    if (!parsed.ok) throw new Error(parsed.reason);
    return parsed.widget;
  };
  const tile = (id: string, store: string | null, widget = OWN): TileLayout => tileLayout({ kind: 'widget', id, size: 'wide', widget, settings: { colour: 'red', ...(store === null ? {} : { store }) } });
  const first = (): HubLayout => hubLayout([
    overview([ownSection('own:a', [tile('t-1', OLD), tile('t-2', OTHER), tile('t-list', storeId(3), 'list'), tile('t-none', null)])]),
    board('d-2', [ownSection('own:b', [tile('t-3', OLD)])]),
  ]);

  /** The hub as it starts: what comes in goes to the storage the way it does there. */
  async function hub() {
    let saved: unknown;
    const layouts = createSharedLayouts({ load: () => undefined, save: (doc) => { saved = doc; } });
    const looks = createSharedLooks({ load: () => undefined, save: () => {} });
    const widgets = createSharedWidgets({ load: () => undefined, save: () => {} });
    const { stores } = await hubStores([], {
      placed: () => placedStores(layouts.get().layouts[HUB]), rights: (widget) => storeRights(widget, widgets.get().widgets),
    });
    layouts.subscribe(() => stores.layoutsChanged());
    widgets.subscribe(() => stores.widgetsChanged());
    const documents = createDocuments({ layouts, looks, widgets, stores });
    const who = { device: 'phone', away: false };
    const put = (layout: HubLayout) => documents.putLayouts('edit', { ...PAGE, base: layouts.get().revision, layouts: { [HUB]: layout } });
    const read = (id: string, widget = OWN): unknown => {
      const answer = stores.read({ id, widget }, who);
      return 'error' in answer ? answer.error : Object.fromEntries(Object.entries(answer.entries).map(([key, { value }]) => [key, value]));
    };
    const ids = (): Record<string, unknown> => Object.fromEntries((layouts.get().layouts[HUB]?.dashboards ?? []).flatMap(({ sections }) => sections ?? []).flatMap(({ tiles }) => tiles)
      .map(({ id, spec }) => [id, spec.kind === 'widget' ? spec.settings['store'] : null]));
    return {
      layouts, widgets, stores, documents, put, read, ids, saved: () => saved,
      write: (id: string, key: string, value: string, widget = OWN) => stores.write({ id, widget }, [{ set: key, value }], who),
      ops: (...ops: unknown[]) => documents.widgetsOps('edit', ops),
      line: (id: string) => stores.infos().find((one) => one.id === id),
    };
  }
  /** The widget as it was made here, with something in its two stores, and a list. */
  async function used() {
    const h = await hub();
    h.put(first());
    h.ops({ add: notes('old()') });
    h.write(OLD, 'secret', 'one');
    h.write(OTHER, 'secret', 'two');
    h.write(storeId(3), 'row', 'milk', 'list');
    expect([h.read(OLD), h.read(OTHER)]).toEqual([{ secret: 'one' }, { secret: 'two' }]);
    return h;
  }

  test('without a word about it the storage goes along with the widget, as with a page of before', async () => {
    const h = await used();
    h.ops({ add: notes('newer()') });
    expect([h.ids()['t-1'], h.read(OLD), h.read(OTHER)]).toEqual([OLD, { secret: 'one' }, { secret: 'two' }]);
  });

  test('with new storage every tile of it gets another one, tiles that shared keep sharing, and nothing else changes', async () => {
    const h = await used();
    const before = h.layouts.get();
    expect(h.ops({ add: notes('newer()'), fresh: true })).toMatchObject({ doc: { widgets: [{ js: 'newer()' }] } });
    const ids = h.ids();
    expect(ids).toEqual({ 't-1': expect.stringMatching(STORE_ID), 't-2': expect.stringMatching(STORE_ID), 't-3': ids['t-1'], 't-list': storeId(3), 't-none': undefined });
    expect(new Set([ids['t-1'], ids['t-2'], OLD, OTHER]).size).toBe(4);
    expect(h.layouts.get().revision).toBe(before.revision + 1);
    const back = JSON.stringify(h.layouts.get().layouts).replaceAll(String(ids['t-1']), OLD).replaceAll(String(ids['t-2']), OTHER);
    expect(JSON.parse(back)).toEqual(before.layouts);
    expect(h.saved()).toMatchObject({ revision: before.revision + 1 });
    // of one that stands nowhere there is nothing to change
    h.ops({ add: notes('', ['storage'], 'elsewhere'), fresh: true });
    expect(h.layouts.get().revision).toBe(before.revision + 1);
    // the new one begins with nothing, and can write
    expect(h.read(String(ids['t-1']))).toEqual({});
    h.write(String(ids['t-1']), 'secret', 'new');
    expect([h.read(String(ids['t-1'])), h.read(storeId(3), 'list')]).toEqual([{ secret: 'new' }, { row: 'milk' }]);
  });

  test('at no moment can the new version read the old storage: whoever hears of the widget finds it closed', async () => {
    const h = await used();
    const heard: unknown[] = [];
    h.layouts.subscribe(() => heard.push(['layout', h.widgets.get().widgets[0]!.js]));
    h.stores.subscribe((id) => heard.push(['store', id === OLD || id === OTHER, h.widgets.get().widgets[0]!.js]));
    h.widgets.subscribe(() => heard.push(['widget', h.widgets.get().widgets[0]!.js, h.read(OLD), h.read(OTHER), h.line(OLD)?.closed, h.ids()['t-1'] === OLD]));
    h.ops({ add: notes('newer()'), fresh: true });
    expect(heard).toEqual([['layout', 'old()'], ['store', true, 'old()'], ['store', true, 'old()'], ['widget', 'newer()', 'none', 'none', true, false]]);
  });

  test('the old storage is not in use and closed; an older layout, or a page that saves one, does not give it back, and somebody who points at it does', async () => {
    const h = await used();
    h.ops({ add: notes('newer()'), fresh: true });
    expect(h.line(OLD)).toMatchObject({ boards: 0, closed: true });
    h.put(first());
    expect([h.ids()['t-1'], h.read(OLD), h.read(OTHER)]).toEqual([OLD, 'none', 'none']);
    expect(h.stores.manage({ open: OLD })).toBe('ok');
    expect([h.read(OLD), h.read(OTHER)]).toEqual([{ secret: 'one' }, 'none']);
  });

  test('also one that was taken away in the settings stays closed when it is put back', async () => {
    const h = await used();
    h.stores.manage({ remove: OLD });
    h.ops({ add: notes('newer()'), fresh: true });
    h.put(first());
    h.stores.manage({ restore: OLD });
    expect(h.read(OLD)).toBe('none');
  });

  test('a version without storage leaves it where it is, and a later one that asks for it again finds everything, with nothing changed from away', async () => {
    const h = await used();
    h.ops({ add: notes('away()', ['storage', 'storage-away']) });
    expect(h.stores.manage({ away: OLD, widget: OWN, on: true })).toBe('ok');
    h.ops({ add: notes('none()', []) });
    expect([h.read(OLD), h.line(OLD)?.bytes === 0, h.line(OLD)?.away]).toEqual(['none', false, false]);
    h.ops({ add: notes('again()', ['storage', 'storage-away']) });
    expect([h.read(OLD), h.line(OLD)?.away]).toEqual([{ secret: 'one' }, false]);
  });

  test('one that has no room in the house changes nothing of the storage', async () => {
    const h = await used();
    h.ops({ remove: 'notes' });
    for (let n = 0; n < MAX_WIDGETS; n += 1) h.ops({ add: notes('', [], `w-${n}`) });
    const before = h.layouts.get().revision;
    h.ops({ add: notes('newer()'), fresh: true });
    expect([h.layouts.get().revision, h.line(OLD)?.closed, h.widgets.get().widgets.some(({ id }) => id === 'notes')]).toEqual([before, undefined, false]);
  });

  /** The widget as it was made here, on its tiles, and nobody wrote in its storage: what was written still waits on a phone. */
  async function placed() {
    const h = await hub();
    h.put(first());
    h.ops({ add: notes('old()') });
    expect([h.line(OLD), h.read(OLD)]).toEqual([undefined, {}]);
    return h;
  }

  test('storage that nobody wrote in yet is known once its widget is taken out: whoever takes in another with its id is asked about it too', async () => {
    const h = await placed();
    h.ops({ remove: 'notes' });
    expect([h.line(OLD), h.line(OTHER), h.line(storeId(3))]).toMatchObject([{ widget: OWN, boards: 2, bytes: 0 }, { widget: OWN, boards: 1, bytes: 0 }, undefined]);
    h.ops({ add: notes('stranger()'), fresh: true });
    expect([h.line(OLD), h.line(OTHER)]).toMatchObject([{ closed: true }, { closed: true }]);
    // the phone is there again, and an older layout with it
    h.put(first());
    expect(h.write(OLD, 'secret', 'waited')).toEqual({ id: OLD, error: 'none' });
    expect([h.ids()['t-1'], h.read(OLD), h.read(OTHER)]).toEqual([OLD, 'none', 'none']);
  });

  test('and it goes on with that storage when somebody wants so', async () => {
    const h = await placed();
    h.ops({ remove: 'notes' });
    h.ops({ add: notes('newer()') });
    h.write(OLD, 'secret', 'waited');
    expect([h.ids()['t-1'], h.read(OLD)]).toEqual([OLD, { secret: 'waited' }]);
  });

  test('new storage closes what nobody wrote in yet as well, beside a storage that was written in', async () => {
    const h = await placed();
    h.write(OTHER, 'secret', 'two');
    h.ops({ add: notes('stranger()'), fresh: true });
    expect([h.line(OLD), h.line(OTHER)]).toMatchObject([{ closed: true, boards: 0 }, { closed: true, boards: 0 }]);
    h.put(first());
    expect(h.write(OLD, 'secret', 'waited')).toEqual({ id: OLD, error: 'none' });
    expect([h.read(OLD), h.read(OTHER)]).toEqual(['none', 'none']);
    expect(h.stores.manage({ open: OLD })).toBe('ok');
    h.write(OLD, 'secret', 'waited');
    expect(h.read(OLD)).toEqual({ secret: 'waited' });
  });

  test('storage that a list names as well stays that of the list, whatever comes of the own widget', async () => {
    const h = await hub();
    h.put(hubLayout([overview([ownSection('own:a', [tile('t-1', OLD), tile('t-list', OLD, 'list')])])]));
    h.ops({ add: notes('old()', []) });
    h.ops({ remove: 'notes' });
    h.ops({ add: notes('stranger()'), fresh: true });
    h.write(OLD, 'row', 'milk', 'list');
    expect([h.read(OLD, 'list'), h.line(OLD)?.widget]).toEqual([{ row: 'milk' }, 'list']);
  });

  test('who may not arrange changes nothing, and a hub that keeps nothing for widgets gives the tiles new storage all the same', async () => {
    const h = await used();
    expect(h.documents.widgetsOps('use', [{ add: notes('newer()'), fresh: true }])).toEqual({ error: 'role' });
    expect(h.documents.widgetsOps('edit', [{ add: notes('newer()'), fresh: 1 }])).toEqual({ error: 'bad' });
    expect([h.ids()['t-1'], h.read(OLD)]).toEqual([OLD, { secret: 'one' }]);
    const { layouts, looks, widgets, documents } = house();
    layouts.put(0, { ...PAGE, layouts: { [HUB]: first() } });
    documents.widgetsOps('edit', [{ add: notes('newer()'), fresh: true }]);
    expect([JSON.stringify(layouts.get()).includes(OLD), widgets.get().widgets.length, looks.get().revision]).toEqual([false, 1, 0]);
  });

  test('whatever comes after what, once new storage was chosen nothing of before is read until somebody points at it', async () => {
    const steps = {
      keep: { add: notes('other()') }, fresh: { add: notes('stranger()'), fresh: true }, plain: { add: notes('plain()', []) }, remove: { remove: 'notes' }, before: null,
    } as const;
    const names = Object.keys(steps) as (keyof typeof steps)[];
    const orders = names.flatMap((a) => names.flatMap((b) => names.flatMap((c) => names.map((d) => [a, b, c, d] as const))));
    for (const order of orders) {
      const h = await used();
      let begun = false;
      for (const [at, step] of order.entries()) {
        const op = steps[step];
        if (op) h.ops(op); else h.put(first());
        begun ||= step === 'fresh';
        if (begun) expect([order.slice(0, at + 1).join(', '), h.read(OLD), h.read(OTHER)]).toEqual([order.slice(0, at + 1).join(', '), 'none', 'none']);
      }
    }
  });
});
