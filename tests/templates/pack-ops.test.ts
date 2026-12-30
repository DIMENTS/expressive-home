import { describe, expect, test } from 'vitest';
import { FILE_LIMITS } from '../../src/files/limits';
import { DOOR_LIMITS } from '../../src/sync/protocol';
import { createKeptTemplates } from '../../src/templates/kept';
import { applyTemplateOps, arrivedTemplates, normalizeTemplates, packageOf, parseTemplateOps, works, type AppliedTemplates } from '../../src/templates/library';
import { TEMPLATE_LIMITS, type TemplateEntry, type TemplateOp, type TemplatesDoc, type ThemeTemplates } from '../../src/templates/types';
import { templateShelves } from '../helpers/template-shelves';

// What came along with a theme of somebody else: kept as one, and gone as one. Nothing of it is seen on a screen of the
// house before somebody at home allowed that very text, whatever order things happen in.

const [A, B, C, D] = ['a', 'b', 'c', 'd'].map((letter) => `tpl-${letter.repeat(16)}`) as [string, string, string, string];
const DARK = 't-darkdarkdarkdark';
const SOFT = 't-softsoftsoftsoft';
const [LOOK, NEXT] = ['0a1b2c3d', '4e5f6a7b'];
const numbered = (at: number): string => `tpl-${String(at).padStart(16, '0')}`;
const text = (name = 'Strak', inside = '<name/>'): string => `<template name="${name}" for="any"><face size="small">${inside}</face></template>`;
const long = (bytes: number): string => text('Lang', `<text>${'x'.repeat(bytes - text('Lang', '<text></text>').length)}</text>`);
const entry = (id: string, more: Partial<TemplateEntry> = {}): TemplateEntry => ({ id, text: text(), from: 'house', rev: 3, ...more });
const line = (more: Partial<ThemeTemplates> = {}): ThemeTemplates => ({ kinds: {}, items: [], files: [], ...more });
const doc = (items: readonly TemplateEntry[] = [], themes: Record<string, ThemeTemplates> = {}, more: Partial<TemplatesDoc> = {}): TemplatesDoc => ({ revision: 7, items, themes, ...more });

type TakeIn = Extract<TemplateOp, { takeIn: unknown }>['takeIn'];
const PACK = { theme: DARK, items: [{ id: A, text: text('Ring') }, { id: B, text: text('Knop') }], kinds: { light: A, guard: false as const, any: B }, files: ['foto', 'maan'] };
const takeIn = (more: Partial<TakeIn> = {}): TemplateOp => ({ takeIn: { ...PACK, allow: true, ...more } });
const restore = (more: Partial<typeof PACK> = {}): TemplateOp => ({ restorePackage: { ...PACK, ...more } });
const AWAY = { away: true };

type How = Partial<Parameters<typeof applyTemplateOps>[2]>;
const apply = (on: TemplatesDoc, ops: readonly TemplateOp[], how: How = {}): AppliedTemplates => applyTemplateOps(on, ops, { away: false, undone: [], ...how });
function done(on: TemplatesDoc, ops: readonly TemplateOp[], how: How = {}): Extract<AppliedTemplates, { ok: true }> {
  const result = apply(on, ops, how);
  if (!result.ok) throw new Error(`refused: ${result.error}`);
  return result;
}
const refused = (result: AppliedTemplates): string | null => (result.ok ? null : result.error);

describe('taking in', () => {
  test('all of it in one change, of somebody else, with the yes to each of these very texts', () => {
    const before = doc([entry(C)], { [SOFT]: line({ kinds: { fan: C } }) });
    const { doc: after } = done(before, [takeIn()]);
    expect(after).toEqual({
      revision: 8,
      items: [entry(C), ...PACK.items.map((item) => ({ ...item, from: 'other', rev: 8, consent: 8 }))],
      themes: { [SOFT]: line({ kinds: { fan: C } }), [DARK]: { kinds: PACK.kinds, items: [A, B], files: ['foto', 'maan'] } },
    });
    expect(after.items.every(works)).toBe(true);
    // what was kept of it reads the same
    expect(normalizeTemplates(JSON.parse(JSON.stringify(after)))).toEqual(after);
  });

  test('without a yes, and from away with whatever word, all of it waits', () => {
    const waiting = PACK.items.map((item) => ({ ...item, from: 'other', rev: 8, waiting: true }));
    for (const [op, how] of [[takeIn({ allow: false }), {}], [takeIn(), AWAY], [takeIn({ allow: false }), AWAY]] as [TemplateOp, How][]) {
      const { doc: after } = done(doc(), [op], how);
      expect(after.items).toEqual(waiting);
      expect(after.themes[DARK]!.kinds).toEqual(PACK.kinds);
    }
  });

  test('of the same again nothing changes, and a yes comes to what waited', () => {
    const once = done(doc(), [takeIn()]).doc;
    for (const how of [{}, AWAY]) for (const allow of [true, false]) expect(done(once, [takeIn({ allow })], how).doc).toBe(once);
    const waits = done(doc(), [takeIn({ allow: false })]).doc;
    expect(done(waits, [takeIn()], AWAY).doc).toBe(waits);
    const allowed = done(waits, [takeIn()]).doc;
    expect(allowed.items.map(works)).toEqual([true, true]);
  });

  test('one of the app to start from comes in as any other, and without it there is none', () => {
    const start = { id: 'tpl-start-thermostat', text: text('Thermostaat') };
    const { doc: after } = done(doc(), [takeIn({ items: [start], kinds: { climate: start.id } })]);
    expect(after.items).toEqual([{ ...start, from: 'other', rev: 8, consent: 8 }]);
    expect(done(doc(), [takeIn({ items: [], kinds: { climate: start.id } })]).doc).toMatchObject({ items: [], themes: { [DARK]: { kinds: { climate: start.id } } } });
  });

  test('the very text that somebody else sent before is that one: a yes here is one to it as well, and it goes with the last that has it', () => {
    const start = { id: 'tpl-start-ring', text: text('Ring') };
    const waits = done(doc(), [takeIn({ theme: SOFT, items: [start], kinds: { climate: start.id } as never, files: [], allow: false })]).doc;
    const op = takeIn({ items: [...PACK.items, start], kinds: { climate: start.id } as never });
    const both = done(waits, [op]).doc;
    expect(both.items.map((one) => [one.id, works(one)])).toEqual([[start.id, true], [A, true], [B, true]]);
    expect(both.themes[DARK]!.items).toEqual([A, B, start.id]);
    expect(done(waits, [op], AWAY).doc.items.some(works)).toBe(false);
    const one = done(both, [{ dropPackage: SOFT }]).doc;
    expect([one.items.length, done(one, [{ dropPackage: DARK }]).doc.items]).toEqual([3, []]);
    // the yes to it only counts with the theme it was said to: one that never comes leaves none behind
    const staged = done(waits, [takeIn({ items: [start], look: LOOK })], { lookOf: () => null });
    expect([staged.doc.items.some(works), Object.keys(staged.coming!)]).toEqual([false, [DARK]]);
    expect(done(staged.doc, [{ dropPackage: DARK }], { ...staged, lookOf: () => null }).doc.items).toEqual(waits.items);
    const arrived = arrivedTemplates(staged.doc, staged.coming!, () => LOOK);
    expect(arrived.doc.items.map(works)).toEqual([true]);
  });

  test('one that is wrong, one too many or one byte too much: nothing changes', () => {
    const before = doc([entry(C)]);
    const wrong: [string, TemplateOp, TemplatesDoc, string][] = [
      ['a text that is none', takeIn({ items: [...PACK.items, { id: C, text: '<div/>' }] }), doc(), 'bad'],
      ['a text that is too long', takeIn({ items: [PACK.items[0]!, { id: B, text: long(TEMPLATE_LIMITS.textBytes + 1) }] }), doc(), 'too-big'],
      ['one twice', takeIn({ items: [PACK.items[0]!, PACK.items[0]!] }), doc(), 'bad'],
      ['one more than there may be', takeIn(), doc(Array.from({ length: 49 }, (_, at) => entry(numbered(at)))), 'full'],
      ['more than there is room for', takeIn({ items: [{ id: A, text: long(16_000) }] }), doc(Array.from({ length: 32 }, (_, at) => entry(numbered(at), { text: long(16_000) }))), 'too-big'],
      ['one that is of the house', takeIn({ items: [{ id: C, text: text('Ring') }] }), before, 'bad'],
      ['one that is of the house, as it is', takeIn({ items: [{ id: C, text: text() }] }), before, 'bad'],
      ['one of somebody else that did not come with this', takeIn({ items: [{ id: C, text: text('Ring') }] }), doc([entry(C, { from: 'other', consent: 3 })]), 'bad'],
    ];
    for (const [what, op, on, error] of wrong) expect([what, refused(apply(on, [op]))]).toEqual([what, error]);
    expect(done(doc(Array.from({ length: 48 }, (_, at) => entry(numbered(at)))), [takeIn()]).doc.items).toHaveLength(50);
  });

  test('read from a request only as what it is', () => {
    const good = [takeIn(), takeIn({ look: LOOK }), takeIn({ items: [], kinds: {}, files: [], allow: false }), restore(), restore({ items: [] })];
    for (const op of good) expect(parseTemplateOps(JSON.parse(JSON.stringify([op])))).toEqual([op]);
    // a choice of a widget is never one of a theme
    expect(parseTemplateOps([{ takeIn: { ...PACK, allow: true, kinds: { light: 'widget:ring', any: A } } }])).toEqual([takeIn({ kinds: { any: A } as never })]);
    const { theme: _none, ...nameless } = PACK;
    const bad: unknown[] = [
      { takeIn: PACK }, { takeIn: { ...PACK, allow: 1 } }, { takeIn: { ...PACK, allow: true, from: 'house' } }, { takeIn: { ...nameless, allow: true } }, { takeIn: { ...PACK, allow: true, theme: 'rustig' } },
      { takeIn: { ...PACK, allow: true, items: [{ ...PACK.items[0], from: 'house' }] } }, { takeIn: { ...PACK, allow: true, items: [{ id: 'x', text: text() }] } }, { takeIn: { ...PACK, allow: true, items: {} } },
      { takeIn: { ...PACK, allow: true, items: [{ id: A, text: 3 }] } }, { takeIn: { ...PACK, allow: true, kinds: { light: true } } }, { takeIn: { ...PACK, allow: true, files: ['A b'] } }, { takeIn: { ...PACK, allow: true, files: 'foto' } },
      { takeIn: { ...PACK, allow: true, look: 'x' } }, { takeIn: { ...PACK, allow: true, look: null } }, { restorePackage: { ...PACK, allow: true } }, { restorePackage: { ...PACK, look: LOOK } }, { restorePackage: DARK }, { takeIn: null },
    ];
    for (const op of bad) expect([op, parseTemplateOps([op])]).toEqual([op, null]);
  });

  test('a whole package fits in a request through the door', () => {
    const items = Array.from({ length: 20 }, (_, at) => ({ id: numbered(at), text: long(TEMPLATE_LIMITS.textBytes) }));
    expect(new TextEncoder().encode(JSON.stringify([takeIn({ items })])).length).toBeLessThan(DOOR_LIMITS.templates / 1.5);
    expect(done(doc(), parseTemplateOps([takeIn({ items })])!).doc.items).toHaveLength(20);
  });
});

describe('throwing away', () => {
  const both = (): TemplatesDoc => done(doc([entry(C)], { [SOFT]: line({ kinds: { any: B } }) }), [takeIn({ items: [...PACK.items, { id: D, text: text('Lamp') }] })]).doc;

  test('the choices go, and only the templates that no other theme and no tile has', () => {
    const gone = done(both(), [{ dropPackage: DARK }], { used: () => new Set([D]) });
    expect(gone.doc.items.map(({ id }) => id)).toEqual([C, B, D]);
    expect(gone.doc.themes).toEqual({ [SOFT]: line({ kinds: { any: B } }) });
    // as it is said before somebody is asked
    expect(packageOf(both(), DARK, new Map([[D, 2], [A, 0]]))).toEqual({ items: [both().items.find(({ id }) => id === A)], kinds: PACK.kinds, files: ['foto', 'maan'] });
    expect(packageOf(both(), 't-0000000000000000', new Map())).toEqual({ items: [], kinds: {}, files: [] });
  });

  test('exactly that comes back as it was, with its yes, also of twenty templates', () => {
    const items = Array.from({ length: 20 }, (_, at) => ({ id: numbered(at), text: text(`Nummer ${at}`) }));
    const pack = { items, kinds: { light: numbered(3) } as never };
    const before = done(doc([entry(C)]), [takeIn(pack)]).doc;
    const gone = done(before, [{ dropPackage: DARK }]);
    expect(gone.doc).toEqual(doc([entry(C)], {}, { revision: 9 }));
    const back = done(gone.doc, [restore(pack)], gone);
    expect(back.doc).toEqual({ ...before, revision: 10 });
    expect(back.doc.items.filter(works)).toHaveLength(21);
    // in whatever order it is asked for
    expect(done(gone.doc, [restore({ ...pack, items: [...items].reverse(), files: ['maan', 'foto'] })], gone).doc).toEqual(back.doc);
  });

  test('one that the house wrote anew itself stays, and only what came along goes; that comes back beside it', () => {
    const before = done(done(doc(), [takeIn()]).doc, [{ save: { id: A, text: text('Van ons') } }]).doc;
    const own = before.items[0]!;
    expect([own.id, own.from]).toEqual([A, 'house']);
    expect(packageOf(before, DARK, new Map())).toEqual({ items: [before.items[1]], kinds: PACK.kinds, files: PACK.files });
    const gone = done(before, [{ dropPackage: DARK }]);
    expect(gone.doc).toEqual(doc([own], {}, { revision: 10 }));
    // asked for as what went, or as all that there was
    for (const items of [[PACK.items[1]!], [{ id: A, text: own.text }, PACK.items[1]!]]) {
      const back = done(gone.doc, [restore({ items })], gone).doc;
      expect([back.items, back.themes]).toEqual([before.items, before.themes]);
    }
    // nor does it go when a version that did not work out is taken back
    const other = done(before, [takeIn({ items: [{ id: C, text: text('Nieuw') }] })]);
    expect(done(other.doc, [restore({ items: [PACK.items[1]!] })], other).doc.items).toContainEqual(own);
  });

  test('what waited comes back waiting, and what a tile kept is there once', () => {
    const waits = done(doc(), [takeIn({ allow: false })]).doc;
    const gone = done(waits, [{ dropPackage: DARK }], { used: () => new Set([B]) });
    const back = done(gone.doc, [restore({ items: [PACK.items[0]!] })], gone).doc;
    expect([...back.items].sort((one, other) => (one.id < other.id ? -1 : 1))).toEqual(waits.items);
    expect(back.themes).toEqual(waits.themes);
  });

  test('with one sign different, or when nobody remembers, it comes back without a yes; from away never with one', () => {
    const before = done(doc(), [takeIn()]).doc;
    const gone = done(before, [{ dropPackage: DARK }]);
    const other = { items: [PACK.items[0]!, { id: B, text: `${PACK.items[1]!.text} ` }] };
    const cases: [string, TemplateOp, How][] = [
      ['one sign', restore(other), gone], ['a kind', restore({ kinds: { ...PACK.kinds, any: A } }), gone], ['a file', restore({ files: ['foto'] }), gone],
      ['one left out', restore({ items: [PACK.items[0]!] }), gone], ['one more', restore({ items: [...PACK.items, { id: C, text: text() }] }), gone],
      ['forgotten', restore(), {}], ['from away', restore(), { ...gone, ...AWAY }], ['of another theme', restore({ theme: SOFT }), gone],
    ];
    for (const [what, op, how] of cases) {
      const { doc: after } = done(gone.doc, [op], how);
      expect([what, after.items.length > 0, after.items.some(works)]).toEqual([what, true, false]);
      const said = (op as { restorePackage: typeof PACK }).restorePackage;
      expect([what, after.themes[said.theme]]).toEqual([what, { kinds: said.kinds, items: said.items.map(({ id }) => id), files: said.files }]);
    }
  });

  test('only the last one is remembered, and a yes that was taken back does not come with it', () => {
    const two = done(done(doc(), [takeIn()]).doc, [takeIn({ theme: SOFT, items: [{ id: C, text: text('Los') }], kinds: { fan: C } as never, files: [] })]).doc;
    const first = done(two, [{ dropPackage: DARK }]);
    const second = done(first.doc, [{ dropPackage: SOFT }], first);
    expect(done(second.doc, [restore()], second).doc.items.some(works)).toBe(false);
    // of a theme that brought nothing nothing is remembered in its place
    const none = done(first.doc, [{ dropPackage: 't-0000000000000000' }, { kinds: { theme: SOFT, kinds: {} } }], first);
    expect(done(none.doc, [restore()], none).doc.items.filter(works)).toHaveLength(3);
    const again = done(first.doc, [{ save: { id: A, text: PACK.items[0]!.text, pasted: true } }, { revoke: A }, { remove: A }], first);
    expect(done(again.doc, [restore()], again).doc.items.map((one) => [one.id, works(one)])).toEqual([[C, true], [A, false], [B, true]]);
  });

  test('a text that nobody ever saw takes no number along', () => {
    const quick = done(doc(), [takeIn(), { dropPackage: DARK }, { save: { id: A, text: text('Anders'), pasted: true } }]);
    expect(quick.doc.items).toEqual([entry(A, { text: text('Anders'), from: 'other', rev: 8, waiting: true })]);
    const back = done(done(quick.doc, [{ remove: A }]).doc, [restore()], quick);
    expect(back.doc.items.every(({ rev }) => rev > 8)).toBe(true);
    expect(back.doc.items.some(works)).toBe(false);
  });

  test('with many versions behind it, each with its own files, it still goes and comes back', () => {
    const names = (start: string, count: number): string[] => Array.from({ length: count }, (_, at) => `${start}-${at}`);
    let now = doc();
    for (const start of ['een', 'twee']) now = done(now, [takeIn({ files: names(start, 110) })]).doc;
    const { files } = now.themes[DARK]!;
    expect(files).toEqual([...names('twee', 110), ...names('een', 110)]);
    const gone = done(now, [{ dropPackage: DARK }]);
    const ops = parseTemplateOps(JSON.parse(JSON.stringify([restore({ files: [...files] })])));
    expect(done(gone.doc, ops!, gone).doc).toEqual({ ...now, revision: gone.doc.revision + 1 });
    // never more names than a house can have files, the newest first, so that it can always come back
    for (const start of ['drie', 'vier']) now = done(now, parseTemplateOps([takeIn({ files: names(start, 200) })])!).doc;
    const all = now.themes[DARK]!.files;
    expect([all.length, all[0], all.at(-1)]).toEqual([FILE_LIMITS.files, 'vier-0', 'twee-99']);
    expect(parseTemplateOps([restore({ files: [...all] })])).not.toBeNull();
    expect(parseTemplateOps([restore({ files: [...all, 'nog-een'] })])).toBeNull();
    // a package itself brings no more than one may have
    expect(parseTemplateOps([takeIn({ files: names('vijf', 201) })])).toBeNull();
  });

  test('never over one of the house, or one that is not of this package', () => {
    const gone = done(done(doc(), [takeIn()]).doc, [{ dropPackage: DARK }]);
    for (const there of [entry(A, { text: text('Eigen') }), entry(A, { text: text('Eigen'), from: 'other', rev: 3, consent: 3 })]) {
      for (const how of [gone, {}]) expect(refused(apply({ ...gone.doc, items: [there] }, [restore()], how))).toBe('bad');
    }
    // the very same one that somebody brought back alone stays as it is
    const alone = done(gone.doc, [{ save: { id: A, text: PACK.items[0]!.text } }], gone);
    expect(done(alone.doc, [restore()], alone).doc.items[0]).toEqual(alone.doc.items[0]);
  });
});

describe('a next version of what is there', () => {
  const next: Partial<TakeIn> = { items: [{ id: A, text: text('Ring', '<value/>') }, { id: C, text: text('Nieuw') }], kinds: { light: C } as never, files: ['zon'], look: NEXT };
  const there = (look: string | null): How => ({ lookOf: () => look });

  test('waits for the theme it goes with: until then the house has the one before', () => {
    const before = done(doc(), [takeIn({ look: LOOK })], there(null)).doc;
    const staged = done(before, [takeIn(next)], there(LOOK));
    expect(staged.doc.items).toEqual(before.items);
    expect(staged.doc.themes[DARK]).toEqual({ kinds: PACK.kinds, items: [A, B], files: ['zon', 'foto', 'maan'] });
    expect(Object.keys(staged.coming ?? {})).toEqual([DARK]);
    // something else that happens meanwhile leaves it
    const later = done(staged.doc, [{ save: { id: D, text: text() } }], { ...staged, ...there(LOOK) });
    expect([later.doc.items.map(({ id }) => id), later.coming]).toEqual([[A, B, D], staged.coming]);
  });

  test('without the theme that it was, or with this one, there is nothing to wait for', () => {
    const before = done(doc(), [takeIn({ look: LOOK })], there(null)).doc;
    const now = done(before, [takeIn(next)], there(NEXT));
    expect(now.coming).toBeUndefined();
    expect(now.doc.items).toEqual([
      { ...next.items![0]!, from: 'other', rev: 9, consent: 9 }, before.items[1], { ...next.items![1]!, from: 'other', rev: 9, consent: 9 },
    ]);
    // what it no longer has stays of it, so that it goes with it
    expect(now.doc.themes[DARK]).toEqual({ kinds: { light: C }, items: [A, C, B], files: ['zon', 'foto', 'maan'] });
    expect(done(now.doc, [{ dropPackage: DARK }]).doc.items).toEqual([]);
    // the first time there is nothing to keep
    expect(done(doc(), [takeIn(next)], there(null)).doc.items).toHaveLength(2);
  });

  test('for a theme that is there by itself all of it waits as well: that is not drawn with these', () => {
    const staged = done(doc([entry(D)]), [takeIn(next)], there(LOOK));
    expect(staged.doc).toMatchObject({ items: [{ id: D }], themes: { [DARK]: { kinds: {}, items: [], files: ['zon'] } } });
    const gone = done(staged.doc, [{ dropPackage: DARK }], { ...staged, ...there(LOOK) });
    expect([gone.doc, gone.coming]).toEqual([doc([entry(D)], {}, { revision: 9 }), undefined]);
  });

  test('a yes that came with a version that goes again goes with it', () => {
    const waits = done(doc(), [takeIn({ allow: false })]).doc;
    const other = done(waits, [takeIn({ items: [...PACK.items, { id: C, text: text('Nieuw') }] })]);
    expect(other.doc.items.map(works)).toEqual([true, true, true]);
    expect(done(other.doc, [restore()], other).doc).toEqual({ ...waits, revision: 10 });
    // from away nothing of a yes goes either: it is of whoever is at home
    const kept = done(done(doc(), [takeIn()]).doc, [takeIn({ items: [{ id: C, text: text('Nieuw') }] })]);
    expect(done(kept.doc, [restore()], { ...kept, ...AWAY }).doc.items.map((one) => [one.id, works(one)])).toEqual([[A, true], [B, true]]);
  });

  test('gone again it is as before: what waited is forgotten, and what counted already comes back with its yes', () => {
    const before = done(doc(), [takeIn({ look: LOOK })], there(null)).doc;
    const was = { items: PACK.items };
    for (const look of [LOOK, NEXT]) {
      const after = done(before, [takeIn(next)], there(look));
      const back = done(after.doc, [restore(was)], { ...after, ...there(look) });
      expect(back.doc).toEqual({ ...before, revision: back.doc.revision });
      expect(back.coming).toBeUndefined();
    }
    // nobody remembers, so what changed waits; what stayed the same keeps its yes
    const forgot = done(done(before, [takeIn(next)], there(NEXT)).doc, [restore(was)], there(NEXT)).doc;
    expect(forgot.items.map((one) => [one.id, one.text, works(one)])).toEqual([[A, PACK.items[0]!.text, false], [B, PACK.items[1]!.text, true]]);
    expect(forgot.themes).toEqual(before.themes);
  });

  test('all of it together has to fit when it comes, and one that nobody finished makes room', () => {
    const many = Array.from({ length: 47 }, (_, at) => entry(numbered(at)));
    const before = done(doc(many), [takeIn({ look: LOOK })], there(null)).doc;
    expect(refused(apply(before, [takeIn({ ...next, items: [...next.items!, { id: D, text: text() }] })], there(LOOK)))).toBe('full');
    const staged = done(before, [takeIn(next)], there(LOOK));
    const other = done(staged.doc, [{ save: { id: D, text: text() } }], { ...staged, ...there(LOOK) });
    expect([other.doc.items.length, other.coming]).toEqual([50, undefined]);
  });
});

describe('where they are kept', () => {
  /** A place that keeps templates, with the marks of the themes there are; `start` is the same place after a restart. */
  function bed(used: string[] = []) {
    const shelves = templateShelves();
    const looks = new Map<string, string>();
    const start = () => createKeptTemplates({ library: shelves.library, chosen: shelves.chosen, themes: () => [...looks.keys()], lookOf: (theme) => looks.get(theme) ?? null, used: () => new Set(used) });
    return { ...shelves, looks, start };
  }
  const next: Partial<TakeIn> = { items: [{ id: A, text: text('Ring', '<value/>') }, { id: C, text: text('Nieuw') }], kinds: { light: C } as never, files: ['zon'], look: NEXT };

  test('a restart between the templates and the theme loses nothing, and when the theme comes it is whole', () => {
    const { start, looks } = bed();
    expect(start().apply([takeIn({ look: LOOK })], { away: false })).toEqual({ ok: true });
    expect(start().get().items.filter(works)).toHaveLength(2);
    looks.set(DARK, LOOK);
    const app = start();
    app.apply([takeIn(next)], { away: false });
    // before its theme: the one before, whatever starts again
    for (const one of [app, start()]) expect(one.get()).toMatchObject({ items: [PACK.items[0], PACK.items[1]], themes: { [DARK]: { kinds: PACK.kinds } } });
    const again = start();
    const heard: number[] = [];
    again.subscribe((revision) => heard.push(revision));
    again.looksChanged();
    looks.set(DARK, 'ffffffff');
    again.looksChanged();
    expect(heard).toEqual([]);
    looks.set(DARK, NEXT);
    // also when it stopped before it saw that
    const late = start();
    again.looksChanged();
    expect(heard).toHaveLength(1);
    for (const one of [again, late, start()]) {
      expect(one.get().themes[DARK]).toEqual({ kinds: { light: C }, items: [A, C, B], files: ['zon', 'foto', 'maan'] });
      expect(one.get().items.map(({ id }) => id)).toEqual([A, B, C]);
      expect(one.get().items.filter(works)).toHaveLength(3);
    }
  });

  test('what waits for its theme shows nowhere, and keeps no yes that was taken back', () => {
    const { start, looks } = bed();
    looks.set(DARK, LOOK);
    const app = start();
    app.apply([takeIn({ look: LOOK })], { away: false });
    app.apply([takeIn(next)], { away: false });
    expect(JSON.stringify(app.get())).not.toContain('Nieuw');
    app.apply([{ revoke: A }], { away: false });
    looks.set(DARK, NEXT);
    app.looksChanged();
    expect(app.get().items.map((one) => [one.id, works(one)])).toEqual([[A, false], [B, true], [C, false]]);
  });

  test('one that somebody at home wrote since is not overwritten, and its number is a new one', () => {
    const { start, looks } = bed();
    looks.set(DARK, LOOK);
    const app = start();
    app.apply([takeIn({ look: LOOK })], { away: false });
    app.apply([takeIn(next), { save: { id: A, text: text('Van ons') } }], { away: false });
    looks.set(DARK, NEXT);
    app.looksChanged();
    const { items, revision } = app.get();
    expect(items.find(({ id }) => id === A)).toMatchObject({ text: text('Van ons'), from: 'house' });
    expect(items.find(({ id }) => id === C)).toMatchObject({ rev: revision, consent: revision });
  });

  test('the rescue stops these too, also what still waits for its theme; stopping one and putting all on again is as with any other', () => {
    const { start, looks } = bed();
    looks.set(DARK, LOOK);
    const app = start();
    app.apply([takeIn({ look: LOOK })], { away: false });
    app.apply([takeIn(next)], { away: false });
    app.pause();
    looks.set(DARK, NEXT);
    app.looksChanged();
    expect([app.get().paused, app.get().items.length]).toEqual([true, 3]);
    app.apply([{ revoke: C }], { away: false });
    app.apply([{ resume: true }], { away: false });
    expect(app.get().paused).toBeUndefined();
    expect(app.get().items.map((one) => [one.id, works(one)])).toEqual([[A, true], [B, true], [C, false]]);

    // where nothing was drawn yet nothing that comes later works by a yes of before
    const empty = bed();
    empty.looks.set(DARK, LOOK);
    const other = empty.start();
    other.apply([takeIn({ items: [], look: LOOK })], { away: false });
    other.apply([takeIn(next)], { away: false });
    other.pause();
    empty.looks.set(DARK, NEXT);
    empty.start().looksChanged();
    other.looksChanged();
    for (const one of [other, empty.start()]) expect([one.get().items.length, one.get().items.some(works)]).toEqual([2, false]);
    // nor what was thrown away before it
    const gone = bed().start();
    gone.apply([takeIn()], { away: false });
    gone.apply([{ dropPackage: DARK }], { away: false });
    gone.pause();
    gone.apply([restore()], { away: false });
    expect([gone.get().items.length, gone.get().items.some(works)]).toEqual([2, false]);
  });

  test('a theme that is thrown away takes along what came with it, but for what a tile or another theme has; that can come back', () => {
    const { start, looks, texts } = bed([B]);
    looks.set(DARK, LOOK);
    const app = start();
    app.apply([takeIn({ look: LOOK }), { save: { id: D, text: text() } }, { kinds: { theme: SOFT, kinds: { fan: D } } }], { away: false });
    const before = app.get();
    app.withoutTheme(DARK);
    expect(app.get()).toMatchObject({ items: [{ id: B }, { id: D }], themes: { [SOFT]: { kinds: { fan: D } } } });
    app.withoutTheme(SOFT);
    expect([app.get().items.length, Object.keys(texts())]).toEqual([2, ['library']]);
    app.apply([restore({ items: [PACK.items[0]!] })], { away: false });
    expect(app.get().items).toEqual(expect.arrayContaining([...before.items]));
    expect(app.get().themes).toEqual({ [DARK]: before.themes[DARK] });
  });

  test('a theme that is thrown away, also by a page that knows no templates, leaves what the house wrote anew itself', () => {
    const { start, looks } = bed();
    looks.set(DARK, LOOK);
    const app = start();
    app.apply([takeIn({ look: LOOK })], { away: false });
    app.apply([{ save: { id: A, text: text('Van ons') } }], { away: false });
    app.withoutTheme(DARK);
    for (const one of [app, start()]) expect(one.get()).toMatchObject({ items: [{ id: A, text: text('Van ons'), from: 'house' }], themes: {} });
  });

  test('a next version that never got its theme goes with the package, and with its yes', () => {
    const { start, looks, values } = bed();
    looks.set(DARK, LOOK);
    const app = start();
    app.apply([takeIn({ look: LOOK })], { away: false });
    app.apply([takeIn(next)], { away: false });
    app.apply([{ dropPackage: DARK }], { away: false });
    expect(values.get('library')).not.toContain('Nieuw');
    looks.set(DARK, NEXT);
    app.looksChanged();
    expect(app.get()).toMatchObject({ items: [], themes: {} });
  });

  test('a place without room changes nothing, and tries again when it comes to it', () => {
    const { start, looks, refuses, texts } = bed();
    looks.set(DARK, LOOK);
    const app = start();
    app.apply([takeIn({ look: LOOK })], { away: false });
    const before = [texts(), app.get()];
    refuses.add('library');
    expect(app.apply([takeIn(next)], { away: false })).toEqual({ ok: false, error: 'too-big' });
    expect([texts(), app.get()]).toEqual(before);
    refuses.delete('library');
    app.apply([takeIn(next)], { away: false });
    refuses.add('library');
    looks.set(DARK, NEXT);
    app.looksChanged();
    expect(app.get().items).toHaveLength(2);
    refuses.delete('library');
    app.looksChanged();
    expect(app.get().items).toHaveLength(3);
  });

  test('what was written strangely of one that waits is nothing', () => {
    const { start, values, looks } = bed();
    looks.set(DARK, NEXT);
    const good = { look: NEXT, items: [{ id: C, text: text() }], kinds: { light: C }, files: ['zon'], had: ['foto'], allow: true };
    for (const coming of [3, [], { [DARK]: null }, { rustig: good }, { [DARK]: { ...good, look: 3 } }, { [DARK]: { ...good, items: [{ id: C, text: '<div/>' }] } }, { [DARK]: { ...good, items: 'x' } }]) {
      values.set('library', JSON.stringify({ revision: 3, items: [], coming }));
      values.set('chosen', JSON.stringify({ [DARK]: line({ files: ['foto'] }) }));
      expect([coming, start().get().items]).toEqual([coming, []]);
    }
  });
});
