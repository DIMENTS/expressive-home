import { expect, test, vi } from 'vitest';
import { createLooksStore, emptyStoredLooks } from '../../src/storage/looks-store';
import { allowedTemplateCss, allowTemplateCss, createLocalTemplates, noteWrittenTemplate, writtenTemplate } from '../../src/storage/templates-store';
import { TEMPLATE_LIMITS, type TemplateOp } from '../../src/templates/types';

// A browser with its own key keeps the templates itself, by the rules of a house where everybody is at home; and beside
// them what only this device knows: what it kept through the door, and the CSS of somebody else that may be used here.

const [A, B] = ['a', 'b'].map((letter) => `tpl-${letter.repeat(16)}`) as [string, string];
const THEME = 't-darkdarkdarkdark';
const text = (name = 'Strak'): string => `<template name="${name}" for="any"><face size="small"><name/></face></template>`;
const [LIBRARY, CHOSEN] = ['dashboard.templates', 'dashboard.looks.templates'];

/** The storage of a browser; `room`: how many letters fit in all. */
function storageOf(room = Number.POSITIVE_INFINITY) {
  const values = new Map<string, string>();
  const box = { room, values, getItem: (key: string) => values.get(key) ?? null, removeItem: (key: string) => { values.delete(key); }, setItem(key: string, value: string) {
    const others = [...values].reduce((sum, [name, one]) => sum + (name === key ? 0 : name.length + one.length), 0);
    if (others + key.length + value.length > box.room) throw new DOMException('full', 'QuotaExceededError');
    values.set(key, value);
  } };
  return box;
}
/** The window of a tab: what another one changed. */
function windowOf() {
  const target = new EventTarget();
  return { target: target as unknown as Window, changed: (key: string | null) => { target.dispatchEvent(Object.assign(new Event('storage'), { key })); } };
}

test('the library and what the themes chose have a key each, and are there again on the next page', async () => {
  const storage = storageOf();
  const first = createLocalTemplates(storage);
  expect(storage.values.size).toBe(0);
  expect(await first.change([{ save: { id: A, text: text() } }, { kinds: { theme: THEME, kinds: { light: A } } }])).toEqual({ ok: true });
  expect(JSON.parse(storage.getItem(LIBRARY)!)).toEqual({ revision: 1, items: [{ id: A, text: text(), from: 'house', rev: 1 }] });
  expect(JSON.parse(storage.getItem(CHOSEN)!)).toEqual({ [THEME]: { kinds: { light: A }, items: [], files: [] } });
  expect([...storage.values.keys()].sort()).toEqual([CHOSEN, LIBRARY]);
  expect(createLocalTemplates(storage).list()).toEqual(first.list());
  await first.change([{ kinds: { theme: THEME, kinds: {} } }]);
  expect([...storage.values.keys()]).toEqual([LIBRARY]);
  for (const [library, chosen] of [['kapot', '{'], ['[]', '7']]) {
    storage.setItem(LIBRARY!, library!);
    storage.setItem(CHOSEN!, chosen!);
    expect(createLocalTemplates(storage).list()).toEqual({ revision: 0, items: [], themes: {} });
  }
});

test('a full browser takes no change, and has everything as it was', async () => {
  for (const chosen of [false, true]) {
    const storage = storageOf();
    const library = createLocalTemplates(storage);
    await library.change([{ save: { id: A, text: text() } }, ...(chosen ? [{ kinds: { theme: THEME, kinds: { fan: A } } } as TemplateOp] : [])]);
    const [before, kept] = [library.list(), Object.fromEntries(storage.values)];
    const heard = vi.fn();
    library.subscribe(heard);
    storage.room = [...storage.values].reduce((sum, [key, value]) => sum + key.length + value.length, 0) + 200;
    expect(await library.change([{ kinds: { theme: THEME, kinds: { light: A } } }, { save: { id: B, text: text().padEnd(300) } }])).toEqual({ ok: false, error: 'too-big' });
    expect(Object.fromEntries(storage.values)).toEqual(kept);
    expect([library.list(), heard.mock.calls.length]).toEqual([before, 0]);
    expect(createLocalTemplates(storage).list()).toEqual(before);
  }
});

test('another tab changes them: this one hears it, and never saves over it', async () => {
  const storage = storageOf();
  const here = windowOf();
  const mine = createLocalTemplates(storage, here.target);
  const other = createLocalTemplates(storage);
  const heard = vi.fn();
  mine.subscribe(heard);
  await other.change([{ save: { id: A, text: text() } }]);
  here.changed('dashboard.layout');
  expect([mine.list().items, heard.mock.calls.length]).toEqual([[], 0]);
  here.changed(LIBRARY!);
  here.changed(CHOSEN!);
  expect([mine.list(), heard.mock.calls.length]).toEqual([other.list(), 1]);
  // before that word is there
  await other.change([{ kinds: { theme: THEME, kinds: { light: A } } }]);
  await mine.change([{ save: { id: B, text: text('Rond') } }]);
  expect(mine.list()).toMatchObject({ revision: 3, items: [{ id: A }, { id: B }], themes: { [THEME]: { kinds: { light: A } } } });
  expect(createLocalTemplates(storage).list()).toEqual(mine.list());
  // everything of this address is emptied
  storage.values.clear();
  here.changed(null);
  expect(mine.list().items).toEqual([]);
  mine.stop!();
  await other.change([{ save: { id: A, text: text('Later') } }]);
  here.changed(LIBRARY!);
  expect(mine.list().items).toEqual([]);
});

test('what was thrown away in this tab comes back as it was, and in another tab it waits', async () => {
  const storage = storageOf();
  const [mine, other] = [createLocalTemplates(storage), createLocalTemplates(storage)];
  await mine.change([{ save: { id: A, text: text() } }]);
  const [entry] = mine.list().items;
  for (const [tab, back] of [[mine, entry], [other, { id: A, text: text(), from: 'other', rev: 5, waiting: true }]] as const) {
    await mine.change([{ remove: A }]);
    await tab.change([{ restore: { id: A, text: text() } }]);
    expect(tab.list().items).toEqual([back]);
  }
});

test('the rescue is kept, also in a browser without room, until they are put on again', async () => {
  const storage = storageOf();
  const library = createLocalTemplates(storage);
  await library.change([{ save: { id: A, text: text() } }]);
  library.pause();
  expect(createLocalTemplates(storage).list().paused).toBe(true);
  await library.change([{ resume: true }]);
  expect(createLocalTemplates(storage).list().paused).toBeUndefined();
  storage.room = 1;
  library.pause();
  expect(library.list().paused).toBe(true);
  storage.room = Number.POSITIVE_INFINITY;
  await library.change([{ save: { id: B, text: text() } }]);
  expect([library.list().paused, createLocalTemplates(storage).list().paused]).toEqual([true, true]);
  await library.change([{ resume: true }]);
  expect([library.list().paused, createLocalTemplates(storage).list().paused]).toEqual([undefined, undefined]);
});

test('the rescue also stops what another tab made just now', async () => {
  const storage = storageOf();
  const [mine, other] = [createLocalTemplates(storage), createLocalTemplates(storage)];
  await other.change([{ save: { id: A, text: text() } }]);
  mine.pause();
  expect(mine.list()).toMatchObject({ items: [{ id: A }], paused: true });
  expect(createLocalTemplates(storage).list()).toEqual(mine.list());
});

test('a theme that is thrown away leaves what another tab made just now', async () => {
  const storage = storageOf();
  const [mine, other] = [createLocalTemplates(storage), createLocalTemplates(storage)];
  await mine.change([{ kinds: { theme: THEME, kinds: { fan: false } } }]);
  await other.change([{ save: { id: A, text: text() } }]);
  mine.withoutTheme(THEME);
  expect(mine.list()).toMatchObject({ items: [{ id: A }], themes: {} });
  expect(createLocalTemplates(storage).list()).toEqual(mine.list());
});

test('a theme that is thrown away takes what it chose with it, and only what a theme that is not there chose makes room', async () => {
  const storage = storageOf();
  const theme = { format: 1, id: THEME, name: 'Donker', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.4.0' };
  createLooksStore(storage).save({ ...emptyStoredLooks(), own: { themes: [theme as never], boards: {} } });
  expect(createLooksStore(storage).load().own.themes).toHaveLength(1);
  const library = createLocalTemplates(storage);
  const gone = 't-gonegonegonegone';
  await library.change([{ save: { id: A, text: text() } }, { kinds: { theme: THEME, kinds: { light: A } } }, { kinds: { theme: gone, kinds: { light: A } } }]);
  const fill = (count: number): TemplateOp[] => Array.from({ length: count }, (_, at) => ({ save: { id: `tpl-${String(at).padStart(16, '0')}`, text: text().padEnd(16_000) } }));
  const used = (): number => new TextEncoder().encode(JSON.stringify([library.list().items.map((one) => one.text), library.list().themes])).length;
  await library.change(fill(32));
  expect(Object.keys(library.list().themes)).toEqual([THEME, gone]);
  const rest = TEMPLATE_LIMITS.totalBytes - used();
  expect(await library.change([{ save: { id: B, text: text().padEnd(rest + 20 - text().split('"').length) } }])).toEqual({ ok: true });
  expect(Object.keys(library.list().themes)).toEqual([THEME]);
  library.withoutTheme(THEME);
  expect([library.list().themes, storage.values.has(CHOSEN!), library.list().items.length]).toEqual([{}, false, 34]);
});

test('what this device kept through the door is noted by its whole text, and one with another text is not it', () => {
  const storage = storageOf();
  expect(writtenTemplate(storage, A, text())).toBe(false);
  expect(noteWrittenTemplate(storage, A, text(), true)).toBe(true);
  expect([writtenTemplate(storage, A, text()), writtenTemplate(storage, A, text('Rond')), writtenTemplate(storage, B, text())]).toEqual([true, false, false]);
  expect(JSON.parse(storage.getItem('dashboard.templates.written')!)).toEqual({ [A]: text() });
  noteWrittenTemplate(storage, A, text(), false);
  expect([writtenTemplate(storage, A, text()), storage.values.size]).toEqual([false, 0]);
  storage.room = 1;
  expect(noteWrittenTemplate(storage, A, text(), true)).toBe(false);
});

test('CSS of somebody else is allowed on this device per template and per text', () => {
  const storage = storageOf();
  const css = ':host { color: var(--color-primary); }';
  expect(allowedTemplateCss(storage, A, css)).toBe(false);
  expect(allowTemplateCss(storage, A, css, true)).toBe(true);
  expect([allowedTemplateCss(storage, A, css), allowedTemplateCss(storage, A, `${css} `), allowedTemplateCss(storage, B, css)]).toEqual([true, false, false]);
  allowTemplateCss(storage, B, css, true);
  // another text in the place of the one that was allowed is not allowed before somebody says so
  allowTemplateCss(storage, A, `${css} `, true);
  expect([allowedTemplateCss(storage, A, css), allowedTemplateCss(storage, A, `${css} `), allowedTemplateCss(storage, B, css)]).toEqual([false, true, true]);
  allowTemplateCss(storage, A, `${css} `, false);
  expect(allowedTemplateCss(storage, A, `${css} `)).toBe(false);
  expect(JSON.parse(storage.getItem('dashboard.templates.css')!)).toEqual({ [B]: css });
  for (const broken of ['kapot', '[]', `{"${A}":7}`]) {
    storage.setItem('dashboard.templates.css', broken);
    expect(allowedTemplateCss(storage, A, css)).toBe(false);
  }
});
