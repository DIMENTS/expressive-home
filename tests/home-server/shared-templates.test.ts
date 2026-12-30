import { describe, expect, test, vi } from 'vitest';
import { createSharedTemplates } from '../../src/home-server/shared-templates';
import { DOOR_LIMITS } from '../../src/sync/protocol';
import { chooseTemplate } from '../../src/templates/choose';
import { works } from '../../src/templates/library';
import { createPreparer } from '../../src/templates/prepare';
import { TEMPLATE_LIMITS, type TemplateEntry, type TemplateOp, type ThemeTemplates } from '../../src/templates/types';
import { tileOf } from '../helpers/every-tile';
import { templateShelves } from '../helpers/template-shelves';

// The hub keeps the templates of the house under two keys of its own: the library, and per theme what it draws with it.
// Who made one, and whether it waits for a yes, the rules of the library say; here is what the hub does with them.

const A = 'tpl-aaaaaaaaaaaaaaaa';
const B = 'tpl-bbbbbbbbbbbbbbbb';
const DARK = 't-darkdarkdarkdark';
const SOFT = 't-softsoftsoftsoft';
const text = (name = 'Strak', inside = '<name/>'): string => `<template name="${name}" for="any"><face size="small">${inside}</face></template>`;
const entry = (id: string, more: Partial<TemplateEntry> = {}): TemplateEntry => ({ id, text: text(), from: 'house', rev: 3, ...more });
const line = (more: Partial<ThemeTemplates> = {}): ThemeTemplates => ({ kinds: {}, items: [], files: [], ...more });

/** A hub with these settings; `start` is the app on it, now and after every restart. */
function hub(library?: string, chosen?: string, there: string[] = [DARK, SOFT]) {
  const shelves = templateShelves(library, chosen);
  return { ...shelves, there, start: () => createSharedTemplates({ library: shelves.library, chosen: shelves.chosen, themes: () => there }) };
}
type App = ReturnType<ReturnType<typeof hub>['start']>;
/** What any screen that reads this library now draws a lamp with: by its kind in this theme, and by a choice for the tile itself. */
function drawn(app: App, id: string) {
  const { spec, device } = tileOf('light');
  return [spec, { ...spec, template: { use: id } }].map((tile) => {
    const got = chooseTemplate(tile, device ?? undefined, { doc: app.get(), theme: DARK, prepare: createPreparer(), getDevice: () => undefined, writtenHere: () => false, safe: false, contrast: false });
    return got.prepared ? got.by : got.why;
  });
}
/** Changes it, and gives what there is after that. */
function done(app: App, ops: TemplateOp[], away = false) {
  const result = app.apply(ops, { away });
  if (!result.ok) throw new Error(`refused: ${result.error}`);
  return app.get();
}
const of = (app: App, id: string): TemplateEntry | undefined => app.get().items.find((one) => one.id === id);

describe('what is kept', () => {
  test('a hub that never had any, or cannot read what it has, begins with none', () => {
    for (const [library, chosen] of [[], ['kapot', '7'], ['[]', '"x"'], ['{"items":3,"revision":"x"}', '{"t-x":1}']]) {
      expect(hub(library, chosen).start().get()).toEqual({ revision: 0, items: [], themes: {} });
    }
  });

  test('it is there again after a start, and a start writes nothing', () => {
    const bed = hub();
    const app = bed.start();
    done(app, [{ save: { id: A, text: text() } }, { kinds: { theme: DARK, kinds: { light: A, sensor: false } } }]);
    const kept = { revision: 1, items: [entry(A, { rev: 1 })], themes: { [DARK]: line({ kinds: { light: A, sensor: false } }) } };
    expect(app.get()).toEqual(kept);
    expect(bed.library.load()).toEqual({ revision: 1, items: kept.items });
    expect(bed.chosen.load()).toEqual(kept.themes);
    bed.writes.length = 0;
    expect(bed.start().get()).toEqual(kept);
    expect(bed.writes).toEqual([]);
  });

  test('what the themes chose is written first, and only when it changed', () => {
    const bed = hub();
    const app = bed.start();
    done(app, [{ save: { id: A, text: text() } }]);
    expect(bed.writes).toEqual(['library']);
    done(app, [{ kinds: { theme: DARK, kinds: { any: A } } }]);
    expect(bed.writes).toEqual(['library', 'chosen', 'library']);
  });

  test('when the second does not go the first is as it was, and nothing changed', () => {
    for (const chosen of [undefined, `{"${DARK}":{"kinds":{"fan":"${A}"},"items":[],"files":[]}, "later": 1}`]) {
      const bed = hub(JSON.stringify({ revision: 4, items: [entry(A)] }), chosen);
      const app = bed.start();
      const [doc, texts] = [app.get(), bed.texts()];
      const heard = vi.fn();
      app.subscribe(heard);
      bed.refuses.add('library');
      expect(app.apply([{ remove: A }, { kinds: { theme: SOFT, kinds: { light: A } } }], { away: false })).toEqual({ ok: false, error: 'too-big' });
      expect(app.get()).toBe(doc);
      expect(bed.texts()).toEqual(texts);
      expect(heard).not.toHaveBeenCalled();
      // what was not thrown away cannot come back either: it is a new text as any other
      bed.refuses.clear();
      expect(done(app, [{ restore: { id: A, text: text() } }])).toBe(doc);
    }
  });

  test('every change is heard once, with its number; what changes nothing is not', () => {
    const app = hub().start();
    const heard = vi.fn();
    const stop = app.subscribe(heard);
    done(app, [{ save: { id: A, text: text() } }, { save: { id: B, text: text('Rond') } }]);
    done(app, [{ save: { id: A, text: text() } }]);
    done(app, [{ remove: B }]);
    expect(app.apply([{ consent: { id: B, rev: 1 } }], { away: false })).toEqual({ ok: false, error: 'bad' });
    expect(heard.mock.calls).toEqual([[1], [2]]);
    stop();
    done(app, [{ remove: A }]);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  test('a full library is read at once through the door', () => {
    const long = text('Lang', `<text>${'"'.repeat(5_000)}</text>`);
    const app = hub(JSON.stringify({ revision: 9, items: Array.from({ length: 60 }, (_, at) => entry(`tpl-${String(at).padStart(16, '0')}`, { text: long, from: 'other', rev: 9, consent: 9 })) })).start();
    expect(app.get().items).toHaveLength(50);
    expect(new TextEncoder().encode(JSON.stringify(app.get())).length).toBeLessThanOrEqual(DOOR_LIMITS.templates);
    const largest = hub(JSON.stringify({ revision: 9, items: Array.from({ length: 50 }, (_, at) => entry(`tpl-${String(at).padStart(16, '0')}`, { text: text('Lang', `<text>${'x'.repeat(16_000)}</text>`) })) })).start();
    expect(largest.get().items.length).toBeGreaterThan(30);
    expect(new TextEncoder().encode(JSON.stringify(largest.get())).length).toBeGreaterThan(TEMPLATE_LIMITS.totalBytes * 0.9);
    expect(new TextEncoder().encode(JSON.stringify(largest.get())).length).toBeLessThanOrEqual(DOOR_LIMITS.templates);
  });
});

describe('themes', () => {
  const library = JSON.stringify({ revision: 12, items: [entry(A), entry(B, { from: 'other', consent: 3 })] });
  const chosen = JSON.stringify({ [DARK]: line({ kinds: { light: A }, items: [B] }), [SOFT]: line({ kinds: { any: B } }) });

  test('a start before the themes are there, or with themes that cannot be read, takes nothing away', () => {
    const bed = hub(library, chosen, []);
    const before = bed.texts();
    const app = bed.start();
    expect(app.get().themes).toEqual(JSON.parse(chosen));
    expect(bed.texts()).toEqual(before);
    // nor does a change of something else, and when the theme comes after all everything of it is there
    done(app, [{ save: { id: A, text: text('Anders') } }]);
    expect(bed.texts()['chosen']).toBe(chosen);
    bed.there.push(DARK);
    expect(bed.start().get().themes[DARK]).toEqual(line({ kinds: { light: A }, items: [B] }));
  });

  test('of a theme that was thrown away the line goes too, and its templates stay', () => {
    const bed = hub(library, chosen);
    const app = bed.start();
    const heard = vi.fn();
    app.subscribe(heard);
    app.withoutTheme(DARK);
    expect(app.get()).toMatchObject({ revision: 13, items: [{ id: A }, { id: B }] });
    expect(bed.chosen.load()).toEqual({ [SOFT]: line({ kinds: { any: B } }) });
    app.withoutTheme('t-0000000000000000');
    expect(heard.mock.calls).toEqual([[13]]);
    app.withoutTheme(SOFT);
    // without any choice there is no key
    expect(bed.values.has('chosen')).toBe(false);
  });

  test('what a theme that is not there chose makes room first', () => {
    const items = Array.from({ length: 31 }, (_, at) => entry(`tpl-${String(at).padStart(16, '0')}`, { text: text('Lang', `<text>${'x'.repeat(16_000)}</text>`) }));
    const room = TEMPLATE_LIMITS.totalBytes - 31 * (items[0]!.text.length + 20);
    const long = line({ items: Array.from({ length: Math.floor(room / 50) }, (_, at) => `tpl-${String(500 + at).padStart(16, '0')}`) });
    const bed = hub(JSON.stringify({ revision: 5, items }), JSON.stringify({ [DARK]: long }), [SOFT]);
    const app = bed.start();
    expect(app.get().themes[DARK]).toEqual(long);
    done(app, [{ save: { id: A, text: text('Rond', `<text>${'y'.repeat(16_000)}</text>`) } }, { kinds: { theme: SOFT, kinds: { light: A } } }]);
    expect(Object.keys(app.get().themes)).toEqual([SOFT]);
    expect(app.get().items).toHaveLength(32);
  });
});

describe('a yes', () => {
  test('at home what is saved is of the house, what is pasted waits for a yes, and the yes is for the text that was seen', () => {
    const app = hub().start();
    done(app, [{ save: { id: A, text: text() } }]);
    expect(of(app, A)).toEqual(entry(A, { rev: 1 }));
    done(app, [{ save: { id: B, text: text(), pasted: true } }]);
    expect(of(app, B)).toEqual(entry(B, { from: 'other', rev: 2, waiting: true }));
    done(app, [{ kinds: { theme: DARK, kinds: { light: B } } }]);
    // every screen has the plain tile until that yes
    expect(drawn(app, B)).toEqual(['waiting', 'waiting']);
    done(app, [{ save: { id: B, text: text('Rond'), pasted: true } }]);
    expect(app.apply([{ consent: { id: B, rev: 2 } }], { away: false })).toEqual({ ok: false, error: 'bad' });
    done(app, [{ consent: { id: B, rev: 4 } }]);
    expect(drawn(app, B)).toEqual(['theme', 'tile']);
  });

  test('a yes that was taken back does not come back with a text that was thrown away, also when only that remembered it', () => {
    const app = hub(JSON.stringify({ revision: 7, items: [entry(A, { from: 'other', consent: 3 })] })).start();
    done(app, [{ remove: A }]);
    done(app, [{ save: { id: A, text: text('Rond') } }], true);
    // it waits already: the library stays as it is, and still what was thrown away is another one
    const before = app.get();
    expect(done(app, [{ revoke: A }])).toBe(before);
    done(app, [{ remove: A }], true);
    done(app, [{ restore: { id: A, text: text() } }], true);
    expect(of(app, A)).toEqual(entry(A, { from: 'other', waiting: true }));
  });

  test('one of the last ten that were thrown away comes back with its yes', () => {
    const app = hub(JSON.stringify({ revision: 7, items: Array.from({ length: 11 }, (_, at) => entry(`tpl-${String(at).padStart(16, '0')}`, { from: 'other', consent: 3 })) })).start();
    const ids = app.get().items.map(({ id }) => id);
    for (const id of ids) done(app, [{ remove: id }]);
    for (const id of ids) done(app, [{ restore: { id, text: text() } }], true);
    expect(app.get().items.map(works)).toEqual(ids.map((_, at) => at > 0));
  });

  test('after a new start nobody knows whose a text was, so it waits, at home as well', () => {
    for (const away of [false, true]) {
      const bed = hub(JSON.stringify({ revision: 7, items: [entry(A, { from: 'other', consent: 3 })] }));
      done(bed.start(), [{ remove: A }]);
      const again = bed.start();
      done(again, [{ restore: { id: A, text: text() } }], away);
      expect(of(again, A)).toEqual(entry(A, { from: 'other', rev: 9, waiting: true }));
    }
  });
});

describe('the rescue', () => {
  const library = JSON.stringify({ revision: 12, items: [entry(A)] });
  const chosen = JSON.stringify({ [DARK]: line({ kinds: { light: A } }) });

  test('it stops all of them, per kind and per tile, until somebody at home puts them on again', () => {
    const bed = hub(library, chosen);
    const app = bed.start();
    const heard = vi.fn();
    app.subscribe(heard);
    expect(drawn(app, A)).toEqual(['theme', 'tile']);
    app.pause();
    app.pause();
    expect(drawn(app, A)).toEqual(['paused', 'paused']);
    expect(heard.mock.calls).toEqual([[13]]);
    expect(bed.start().get().paused).toBe(true);
    expect(app.apply([{ resume: true }], { away: true })).toEqual({ ok: false, error: 'at-home' });
    done(app, [{ resume: true }]);
    expect(drawn(app, A)).toEqual(['theme', 'tile']);
    expect(bed.library.load()).toEqual({ revision: 14, items: [entry(A)] });
  });

  test('one that was thrown away before it does not come back with its yes, so nothing is drawn without somebody at home', () => {
    const app = hub(library, chosen).start();
    done(app, [{ remove: A }]);
    app.pause();
    expect(done(app, [{ restore: { id: A, text: text() } }], true)).toMatchObject({ items: [{ id: A, from: 'other', waiting: true }] });
    expect(drawn(app, A)).toEqual(['waiting', 'waiting']);
    // one that is made after it works, as in a house that never had any
    done(app, [{ remove: A }, { save: { id: B, text: text() } }]);
    expect(works(of(app, B)!)).toBe(true);
  });

  test('settings that keep nothing now do not keep them going', () => {
    const bed = hub(library, chosen);
    const app = bed.start();
    bed.refuses.add('library');
    app.pause();
    expect(app.get().paused).toBe(true);
  });
});
