import { describe, expect, test } from 'vitest';
import { applyTemplateOps, freeTemplateName, isSameName, normalizeTemplates, parseTemplateOps, withoutTheme, works, type AppliedTemplates } from '../../src/templates/library';
import { readTemplate } from '../../src/templates/check';
import { TEMPLATE_LIMITS, type TemplateEntry, type TemplateOp, type TemplatesDoc, type ThemeTemplates } from '../../src/templates/types';

const A = 'tpl-aaaaaaaaaaaaaaaa';
const B = 'tpl-bbbbbbbbbbbbbbbb';
const C = 'tpl-cccccccccccccccc';
const DARK = 't-darkdarkdarkdark';
const SOFT = 't-softsoftsoftsoft';
const numbered = (at: number): string => `tpl-${String(at).padStart(16, '0')}`;
const text = (name = 'Strak', inside = '<name/>'): string => `<template name="${name}" for="any"><face size="small">${inside}</face></template>`;
/** A text of so many bytes. */
const long = (bytes: number): string => text('Lang', `<text>${'x'.repeat(bytes - text('Lang', '<text></text>').length)}</text>`);

const entry = (id: string, more: Partial<TemplateEntry> = {}): TemplateEntry => ({ id, text: text(), from: 'house', rev: 3, ...more });
/** So many texts of the most there may be, with room for one more of `ROOM`; a line as `LONG_LINE` does not fit beside it. */
const almostAll = (): TemplateEntry[] => Array.from({ length: 31 }, (_, at) => entry(numbered(at), { text: long(TEMPLATE_LIMITS.textBytes) }));
const ROOM = TEMPLATE_LIMITS.totalBytes - 31 * (TEMPLATE_LIMITS.textBytes + 60);
const line = (more: Partial<ThemeTemplates> = {}): ThemeTemplates => ({ kinds: {}, items: [], files: [], ...more });
const LONG_LINE = line({ items: Array.from({ length: 100 }, (_, at) => numbered(100 + at)) });
const doc = (items: readonly TemplateEntry[] = [], themes: Record<string, ThemeTemplates> = {}, more: Partial<TemplatesDoc> = {}): TemplatesDoc => ({ revision: 7, items, themes, ...more });

const apply = (on: TemplatesDoc, ops: readonly TemplateOp[], how: Partial<Parameters<typeof applyTemplateOps>[2]> = {}): AppliedTemplates => applyTemplateOps(on, ops, { away: false, undone: [], ...how });
function done(on: TemplatesDoc, ops: readonly TemplateOp[], how: Partial<Parameters<typeof applyTemplateOps>[2]> = {}): Extract<AppliedTemplates, { ok: true }> {
  const result = apply(on, ops, how);
  if (!result.ok) throw new Error(`refused: ${result.error}`);
  return result;
}
const refused = (result: AppliedTemplates): string | null => (result.ok ? null : result.error);
const AWAY = { away: true };

describe('reading what was kept', () => {
  test('nothing, and what is broken, is an empty library', () => {
    for (const raw of [undefined, null, 3, 'x', [], {}, { items: {}, themes: [] }, { revision: -1 }, { revision: 'x', items: [null, 3, {}] }]) {
      expect(normalizeTemplates(raw), JSON.stringify(raw)).toEqual({ revision: 0, items: [], themes: {} });
    }
  });

  test('what is good stays as it is', () => {
    const good = doc([
      entry(A), entry(B, { from: 'other', waiting: true }), entry(C, { from: 'other', consent: 3 }), entry('tpl-start-dimmer', { waiting: true }),
    ], { [DARK]: line({ kinds: { light: A, guard: false, any: 'tpl-start-plain' }, items: [B, C], files: ['foto'] }) }, { paused: true });
    expect(normalizeTemplates(JSON.parse(JSON.stringify(good)))).toEqual(good);
  });

  test('of what is strange only that falls away', () => {
    const raw = {
      revision: 7, paused: 'yes', extra: 1,
      items: [
        { ...entry(A), extra: 1 }, entry(A, { text: text('Tweede') }), { ...entry('widget:ring') }, { ...entry(B), text: 4 }, { ...entry(B), text: '<div/>' },
        { ...entry(C), text: long(TEMPLATE_LIMITS.textBytes + 1) }, entry(B),
      ],
      themes: {
        rustig: line({ kinds: { light: A } }), nonsense: line({ kinds: { light: A } }), [SOFT]: line(), __proto__: line(),
        [DARK]: { kinds: { light: A, camera: A, sensor: 4, guard: false, fan: 'widget:ring', any: 'x' }, items: [B, B, 4, 'x'], files: ['foto', 'foto', 'A b', 2], extra: 1 },
      },
    };
    expect(normalizeTemplates(raw)).toEqual(doc([entry(A), entry(B)], { [DARK]: line({ kinds: { light: A, guard: false }, items: [B], files: ['foto'] }) }));
  });

  test('a yes that does not belong to the text is none, and who is not known is somebody else', () => {
    const read = normalizeTemplates(doc([entry(A, { from: 'other', consent: 2 }), entry(B, { from: 'other' }), { ...entry(C), from: 'me' as never }, entry(numbered(1), { from: 'other', consent: 3, waiting: true })]));
    expect(read.items).toEqual([A, B, C, numbered(1)].map((id) => entry(id, { from: 'other', waiting: true })));
  });

  test('the next number is never one that a text already had', () => {
    expect(normalizeTemplates({ revision: 2, items: [entry(A, { rev: 9 })] }).revision).toBe(9);
    // without a number of its own a text has that of the library
    expect(normalizeTemplates({ revision: 5, items: [{ ...entry(A), rev: 'x' }] }).items).toEqual([entry(A, { rev: 5 })]);
    expect(normalizeTemplates({ revision: 5, items: [{ ...entry(A, { from: 'other', consent: 5 }), rev: 'x' }] }).items).toEqual([entry(A, { rev: 5, from: 'other', waiting: true })]);
  });

  test('of too many the first stay, and of too much what fits', () => {
    const many = Array.from({ length: 60 }, (_, at) => entry(numbered(at)));
    expect(normalizeTemplates(doc(many)).items).toEqual(many.slice(0, TEMPLATE_LIMITS.templates));
    const big = Array.from({ length: 40 }, (_, at) => entry(numbered(at), { text: long(TEMPLATE_LIMITS.textBytes) }));
    const { items } = normalizeTemplates(doc(big));
    expect(items).toEqual(big.slice(0, items.length));
    expect(items.length).toBe(31);
  });

  test('lines alone are never more than there may be', () => {
    const lines = Object.fromEntries(Array.from({ length: 300 }, (_, at) => [`t-${String(at).padStart(16, '0')}`, LONG_LINE]));
    const { themes } = normalizeTemplates(doc([], lines));
    expect(Object.keys(themes).length).toBeGreaterThan(200);
    expect(JSON.stringify(themes).length).toBeLessThanOrEqual(TEMPLATE_LIMITS.totalBytes);
  });

  test('a theme that is not there keeps its line, until there is no room for it', () => {
    const themes = { [DARK]: line({ kinds: { light: A } }), [SOFT]: line({ kinds: { light: A } }) };
    expect(normalizeTemplates(doc([entry(A)], themes), []).themes).toEqual(themes);
    // the line of a theme that is not there goes before any text, and any text before that of one that is
    const full = doc([...almostAll(), entry(A, { text: long(ROOM) })], { [DARK]: LONG_LINE, [SOFT]: line({ kinds: { light: A } }) });
    expect(normalizeTemplates(full, [SOFT])).toEqual({ ...full, themes: { [SOFT]: full.themes[SOFT] } });
    expect(normalizeTemplates(full, [DARK, SOFT])).toEqual({ ...full, items: almostAll() });
  });
});

describe('what is asked', () => {
  const good: TemplateOp[] = [
    { save: { id: A, text: text() } }, { save: { id: A, text: text(), pasted: true } }, { remove: A }, { restore: { id: A, text: text() } }, { consent: { id: A, rev: 3 } }, { revoke: A }, { resume: true },
    { kinds: { theme: DARK, kinds: { light: A, any: false, flow: 'tpl-start-plain' } } }, { dropPackage: DARK },
  ];

  test('every change there is', () => {
    expect(parseTemplateOps(JSON.parse(JSON.stringify(good)))).toEqual(good);
    // how a text is, is for the library to say
    const strange = [{ save: { id: A, text: '' } }, { save: { id: A, text: long(TEMPLATE_LIMITS.textBytes + 1) } }];
    expect(parseTemplateOps(strange)).toEqual(strange);
    expect(parseTemplateOps([{ kinds: { theme: DARK, kinds: { light: 'widget:ring', fan: A } } }])).toEqual([{ kinds: { theme: DARK, kinds: { fan: A } } }]);
  });

  test.each<[string, unknown]>([
    ['no list', { remove: A }], ['nothing', []], ['more than any change needs', Array.from({ length: 101 }, () => ({ remove: A }))],
    ['an unknown change', [{ pause: true }]], ['two in one', [{ remove: A, revoke: A }]], ['none', [{}]], ['no record', [null]],
    ['one of them wrong', [...good, { remove: 'x' }]],
    ['an id that is none', [{ save: { id: 'x', text: text() } }]], ['the id of a widget', [{ save: { id: 'widget:ring', text: text() } }]], ['no text', [{ save: { id: A } }]], ['a number for a text', [{ save: { id: A, text: 3 } }]],
    ['less strict than it is', [{ save: { id: A, text: text(), pasted: false } }]], ['pasted in another way', [{ save: { id: A, text: text(), pasted: 1 } }]],
    ['where it says it is from', [{ save: { id: A, text: text(), from: 'house' } }]], ['its own number', [{ save: { id: A, text: text(), rev: 3 } }]], ['its own yes', [{ save: { id: A, text: text(), consent: 3 } }]],
    ['that it does not wait', [{ save: { id: A, text: text(), waiting: false } }]], ['a restore with more', [{ restore: { id: A, text: text(), pasted: true } }]],
    ['a yes without a number', [{ consent: { id: A } }]], ['a yes to half a number', [{ consent: { id: A, rev: 1.5 } }]], ['a yes to a word', [{ consent: { id: A, rev: '3' } }]],
    ['no resume', [{ resume: false }]], ['a built-in style', [{ kinds: { theme: 'rustig', kinds: {} } }]], ['an unknown kind', [{ kinds: { theme: DARK, kinds: { camera: A } } }]],
    ['a choice that is none', [{ kinds: { theme: DARK, kinds: { light: true } } }]], ['a package of no theme', [{ dropPackage: 'rustig' }]],
  ])('not %s', (_, raw) => {
    expect(parseTemplateOps(raw)).toBeNull();
  });
});

describe('saving', () => {
  test('at home it is of the house and works', () => {
    const { doc: next } = done(doc([entry(A)]), [{ save: { id: B, text: text('Rond') } }]);
    expect(next).toEqual(doc([entry(A), entry(B, { text: text('Rond'), rev: 8 })], {}, { revision: 8 }));
  });

  test('a new text at home takes its place, and what somebody else made is of the house then', () => {
    for (const was of [entry(A, { from: 'other', waiting: true }), entry(A, { from: 'other', consent: 3 }), entry(A, { waiting: true })]) {
      expect(done(doc([was, entry(B)]), [{ save: { id: A, text: text('Rond') } }]).doc.items).toEqual([entry(A, { text: text('Rond'), rev: 8 }), entry(B)]);
    }
  });

  test('the same text again changes nothing, whoever sends it', () => {
    for (const was of [entry(A), entry(A, { from: 'other', waiting: true }), entry(A, { from: 'other', consent: 3 })]) {
      const before = doc([was]);
      for (const how of [{}, AWAY]) expect(done(before, [{ save: { id: A, text: text() } }], how).doc).toBe(before);
      expect(done(before, [{ save: { id: A, text: text(), pasted: true } }]).doc).toBe(before);
    }
  });

  test.each<[string, Partial<Parameters<typeof applyTemplateOps>[2]>, true | undefined]>([['from away', AWAY, undefined], ['pasted at home', {}, true], ['pasted away', AWAY, true]])('%s it is of somebody else and waits, also over one of the house', (_, how, pasted) => {
    const save: TemplateOp = { save: { id: A, text: text('Rond'), ...(pasted ? { pasted } : {}) } };
    const waits = entry(A, { text: text('Rond'), from: 'other', rev: 8, waiting: true });
    expect(done(doc(), [save], how).doc.items).toEqual([waits]);
    expect(done(doc([entry(A)]), [save], how).doc.items).toEqual([waits]);
    expect(done(doc([entry(A, { from: 'other', consent: 3 })]), [save], how).doc.items).toEqual([waits]);
  });

  test('a template with an error in it is kept', () => {
    const wrong = text('Fout', '<nonsense/>');
    expect(readTemplate(wrong).template).toBeNull();
    expect(done(doc(), [{ save: { id: A, text: wrong } }]).doc.items[0]!.text).toBe(wrong);
  });

  test.each<[string, string, string]>([
    ['what is no template', '<div>x</div>', 'bad'], ['nothing', '', 'bad'], ['words', 'een template', 'bad'], ['what only looks like one', '<templates></templates>', 'bad'],
    ['one byte too many', long(TEMPLATE_LIMITS.textBytes + 1), 'too-big'], ['letters of more than one byte', long(TEMPLATE_LIMITS.textBytes).replace('x', 'é'), 'too-big'],
  ])('not %s', (_, given, why) => {
    for (const how of [{}, AWAY]) expect(refused(apply(doc(), [{ save: { id: A, text: given } }], how))).toBe(why);
    expect(refused(apply(doc(), [{ restore: { id: A, text: given } }]))).toBe(why);
  });

  test('one that begins with a comment, which is right while it is written too', () => {
    for (const begin of ['<!-- Van mij -->\n', ' <!-- een -->\n<!-- <template> --> ', '<!---->', '\ufeff<!-- a -- b -->']) {
      const own = `${begin}${text()}`;
      expect(readTemplate(own).problems, begin).toEqual([]);
      for (const how of [{}, AWAY]) expect(done(doc(), [{ save: { id: A, text: own } }], how).doc.items[0]!.text, begin).toBe(own);
      expect(normalizeTemplates(doc([entry(A, { text: own })])).items, begin).toEqual([entry(A, { text: own })]);
    }
    for (const none of ['<!-- Van mij -->', `<!-- niet dicht ${text()}`, `<!-- Van mij --> hoi ${text()}`, '<!-- a --><templates/>']) {
      expect(refused(apply(doc(), [{ save: { id: A, text: none } }])), none).toBe('bad');
      expect(normalizeTemplates(doc([entry(A, { text: none })])).items, none).toEqual([]);
    }
  });

  test('a text of just as much as there may be is good, and so is space before it', () => {
    expect(refused(apply(doc(), [{ save: { id: A, text: long(TEMPLATE_LIMITS.textBytes) } }]))).toBeNull();
    expect(refused(apply(doc(), [{ save: { id: A, text: `\n  ${text()}` } }]))).toBeNull();
  });

  test('the fifty-first is refused, another text for one of the fifty is not', () => {
    const full = doc(Array.from({ length: TEMPLATE_LIMITS.templates }, (_, at) => entry(numbered(at))));
    expect(refused(apply(full, [{ save: { id: A, text: text() } }]))).toBe('full');
    expect(refused(apply(full, [{ restore: { id: A, text: text() } }], { undone: [entry(A)] }))).toBe('full');
    expect(refused(apply(full, [{ save: { id: numbered(4), text: text('Rond') } }]))).toBeNull();
    expect(refused(apply(full, [{ remove: numbered(4) }, { save: { id: A, text: text() } }]))).toBeNull();
  });

  test('all of them together have a limit', () => {
    const almost = doc(almostAll());
    expect(refused(apply(almost, [{ save: { id: A, text: long(TEMPLATE_LIMITS.textBytes) } }]))).toBe('too-big');
    expect(refused(apply(almost, [{ save: { id: A, text: text() } }]))).toBeNull();
    // however full it is, a yes can be taken back
    const { doc: next } = done(almost, [{ save: { id: A, text: long(12_000) } }]);
    expect(refused(apply(next, next.items.map(({ id }) => ({ revoke: id }))))).toBeNull();
  });

  test('a theme that is not there makes room for a text, and only then', () => {
    const themes = { [DARK]: LONG_LINE, [SOFT]: line({ kinds: { light: A } }) };
    const almost = doc(almostAll(), themes);
    const save: TemplateOp = { save: { id: A, text: long(ROOM) } };
    expect(refused(apply(almost, [save], { themes: [DARK, SOFT] }))).toBe('too-big');
    expect(refused(apply(almost, [save]))).toBe('too-big');
    expect(Object.keys(done(almost, [save], { themes: [SOFT] }).doc.themes)).toEqual([SOFT]);
    expect(done(almost, [{ save: { id: A, text: text() } }], { themes: [] }).doc.themes).toEqual(themes);
    // what is chosen now is for a theme that comes right after it
    const { doc: next } = done(almost, [save, { kinds: { theme: SOFT, kinds: { fan: A } } }], { themes: [] });
    expect(next.themes).toEqual({ [SOFT]: line({ kinds: { fan: A } }) });
  });
});

describe('a yes', () => {
  const waits = doc([entry(A, { from: 'other', waiting: true })]);

  test('is for the text that was seen', () => {
    const { doc: next } = done(waits, [{ consent: { id: A, rev: 3 } }]);
    expect(next).toEqual(doc([entry(A, { from: 'other', consent: 3 })], {}, { revision: 8 }));
    expect(works(next.items[0]!)).toBe(true);
    expect(refused(apply(waits, [{ consent: { id: A, rev: 2 } }]))).toBe('bad');
    expect(refused(apply(waits, [{ consent: { id: B, rev: 3 } }]))).toBe('bad');
    // given twice it is given
    expect(done(next, [{ consent: { id: A, rev: 3 } }]).doc).toBe(next);
  });

  test('one of the house that never waited needs none', () => {
    const own = doc([entry(A)]);
    expect(done(own, [{ consent: { id: A, rev: 3 } }]).doc).toBe(own);
  });

  test('ends with another text from away', () => {
    const { doc: allowed } = done(waits, [{ consent: { id: A, rev: 3 } }]);
    const { doc: next } = done(allowed, [{ save: { id: A, text: text('Anders') } }], AWAY);
    expect(next.items).toEqual([entry(A, { text: text('Anders'), from: 'other', rev: 9, waiting: true })]);
    expect(refused(apply(next, [{ consent: { id: A, rev: 3 } }]))).toBe('bad');
    // back to the text that was allowed is another change
    expect(done(next, [{ save: { id: A, text: text() } }], AWAY).doc.items[0]).toMatchObject({ rev: 10, waiting: true });
  });

  test('can be taken back, also of one of the house', () => {
    for (const was of [entry(A, { from: 'other', consent: 3 }), entry(A, { consent: 3 }), entry(A)]) {
      const { consent: _yes, ...rest } = was;
      const { doc: next } = done(doc([was]), [{ revoke: A }]);
      expect(next.items).toEqual([{ ...rest, waiting: true }]);
      expect(works(next.items[0]!)).toBe(false);
      expect(done(next, [{ revoke: A }]).doc).toBe(next);
      expect(works(done(next, [{ consent: { id: A, rev: 3 } }]).doc.items[0]!)).toBe(true);
    }
    expect(refused(apply(doc(), [{ revoke: A }]))).toBe('bad');
  });

  test('that was taken back does not come back with what was thrown away before', () => {
    // allowed, thrown away, written again, allowed and then no longer
    const undone = [entry(A, { from: 'other', consent: 3 }), entry(B, { from: 'other', consent: 3 })];
    const taken = done(doc([entry(A, { from: 'other', rev: 6, consent: 6 })]), [{ revoke: A }], { undone });
    expect(taken.undone).toEqual([entry(A, { from: 'other', waiting: true }), undone[1]]);
    const back = done(taken.doc, [{ save: { id: A, text: text('Anders') } }, { remove: A }, { restore: { id: A, text: text() } }], { ...AWAY, undone: taken.undone });
    expect(back.doc.items).toEqual([entry(A, { from: 'other', waiting: true })]);
    // also of one of the house, and of what goes in the same change
    const { doc: last } = done(doc([entry(A)]), [{ remove: A }, { save: { id: A, text: text('Anders') } }, { revoke: A }, { remove: A }, { restore: { id: A, text: text() } }]);
    expect(last.items).toEqual([entry(A, { waiting: true })]);
    // when it waited already there is nothing new to keep, but what was thrown away waits too
    const waiting = doc([entry(A, { from: 'other', rev: 6, waiting: true })]);
    const again = done(waiting, [{ revoke: A }], { undone });
    expect(again.doc).toBe(waiting);
    expect(works(again.undone[0]!)).toBe(false);
  });

  test('is never for a text that nobody saw, however much goes in one change', () => {
    const [bad, good] = [text('Slecht'), text('Goed')];
    const first = done(doc(), [{ save: { id: A, text: bad } }, { remove: A }, { save: { id: A, text: good } }], AWAY);
    const seen = first.doc.items[0]!;
    expect(seen).toEqual(entry(A, { text: good, from: 'other', rev: 8, waiting: true }));
    const second = done(first.doc, [{ remove: A }, { restore: { id: A, text: bad } }], { ...AWAY, undone: first.undone });
    expect(refused(apply(second.doc, [{ consent: { id: A, rev: seen.rev } }], { undone: second.undone }))).toBe('bad');

    // nor when the first of the two left nothing in the library
    const none = done(doc(), [{ save: { id: A, text: bad } }, { remove: A }], AWAY);
    const shown = done(none.doc, [{ save: { id: A, text: good } }], { ...AWAY, undone: none.undone });
    const swapped = done(shown.doc, [{ remove: A }, { restore: { id: A, text: bad } }], { ...AWAY, undone: shown.undone });
    expect(refused(apply(swapped.doc, [{ consent: { id: A, rev: shown.doc.items[0]!.rev } }], { undone: swapped.undone }))).toBe('bad');
    // what was there before is still remembered, also when it went and came in one change
    expect(done(doc([entry(A)]), [{ save: { id: B, text: good } }, { remove: B }, { remove: A }]).undone).toEqual([entry(A)]);
    // and within that change it comes back as it was, a text that was pasted as one that waits
    expect(done(doc(), [{ save: { id: A, text: bad, pasted: true } }, { remove: A }, { restore: { id: A, text: bad } }]).doc.items).toEqual([entry(A, { text: bad, from: 'other', rev: 8, waiting: true })]);
  });

  test('is only given and taken at home, and so is drawing them again', () => {
    const paused = doc([entry(A, { from: 'other', waiting: true })], {}, { paused: true });
    expect(done(paused, [{ resume: true }]).doc).toEqual({ ...waits, revision: 8 });
    expect(done(waits, [{ resume: true }]).doc).toBe(waits);
    for (const op of [{ consent: { id: A, rev: 3 } }, { revoke: A }, { resume: true }] as const) {
      expect(refused(apply(paused, [op], AWAY))).toBe('at-home');
      expect(refused(apply(paused, [{ remove: A }, op], AWAY))).toBe('at-home');
    }
  });

  test('what works in the whole house', () => {
    expect(works(entry(A))).toBe(true);
    expect(works(entry(A, { waiting: true }))).toBe(false);
    expect(works(entry(A, { from: 'other', consent: 3 }))).toBe(true);
    for (const more of [{}, { consent: 2 }, { waiting: true }, { waiting: true, consent: 3 }] as const) expect(works(entry(A, { from: 'other', ...more }))).toBe(false);
  });
});

describe('thrown away and back', () => {
  test('it comes back as it was, with the yes it had', () => {
    for (const was of [entry(A), entry(A, { from: 'other', consent: 3 }), entry(A, { from: 'other', waiting: true })]) {
      const gone = done(doc([was, entry(B)]), [{ remove: A }]);
      expect(gone.doc).toEqual(doc([entry(B)], {}, { revision: 8 }));
      expect(gone.undone).toEqual([was]);
      for (const how of [{}, AWAY]) {
        const back = done(gone.doc, [{ restore: { id: A, text: was.text } }], { ...how, undone: gone.undone });
        expect(back.doc).toEqual(doc([entry(B), was], {}, { revision: 9 }));
        expect(back.undone).toEqual([]);
      }
    }
    // also in one go
    expect(done(doc([entry(A, { from: 'other', consent: 3 })]), [{ remove: A }, { restore: { id: A, text: text() } }]).doc.items).toEqual([entry(A, { from: 'other', consent: 3 })]);
  });

  test('another text, or one nobody remembers, is a new one', () => {
    const undone = [entry(A, { from: 'other', consent: 3 })];
    const other: TemplateOp = { restore: { id: A, text: text('Anders') } };
    expect(done(doc(), [other], { undone }).doc.items).toEqual([entry(A, { text: text('Anders'), rev: 8 })]);
    expect(done(doc(), [other], { undone, away: true }).doc.items).toEqual([entry(A, { text: text('Anders'), from: 'other', rev: 8, waiting: true })]);
    expect(done(doc(), [{ restore: { id: A, text: text() } }], AWAY).doc.items).toEqual([entry(A, { from: 'other', rev: 8, waiting: true })]);
    expect(done(doc(), [{ restore: { id: B, text: text() } }], { undone, away: true }).doc.items[0]).toMatchObject({ id: B, waiting: true });
  });

  test('where not everything that went is remembered, what comes back out of nowhere is of somebody else', () => {
    const forgets = { forgets: true };
    const back: TemplateOp = { restore: { id: A, text: text() } };
    for (const how of [forgets, { ...forgets, undone: [entry(A, { text: text('Anders') })] }]) {
      expect(done(doc(), [back], how).doc.items).toEqual([entry(A, { from: 'other', rev: 8, waiting: true })]);
    }
    for (const was of [entry(A), entry(A, { from: 'other', consent: 3 })]) expect(done(doc(), [back], { ...forgets, undone: [was] }).doc.items).toEqual([was]);
    // over another text only what is known to be of the house is of the house
    const next = doc([entry(A, { text: text('Nieuw'), rev: 6 })]);
    expect(done(next, [back], { ...forgets, undone: [entry(A)] }).doc.items).toEqual([entry(A, { rev: 8 })]);
    expect(done(next, [back], { ...forgets, undone: [entry(A, { from: 'other', consent: 3 })] }).doc.items).toEqual([entry(A, { from: 'other', rev: 8, waiting: true })]);
    // the text that is there stays as it is
    const same = doc([entry(A)]);
    expect(done(same, [back], forgets).doc).toBe(same);
    expect(done(doc(), [{ save: { id: A, text: text() } }], forgets).doc.items).toEqual([entry(A, { rev: 8 })]);
  });

  test('what took its place meanwhile is not thrown over with an old yes', () => {
    const undone = [entry(A, { from: 'other', consent: 3 })];
    const next = doc([entry(A, { text: text('Nieuw'), rev: 6 })]);
    expect(done(next, [{ restore: { id: A, text: text() } }], { undone, away: true }).doc.items).toEqual([entry(A, { from: 'other', rev: 8, waiting: true })]);
    const same = doc([entry(A, { rev: 6 })]);
    expect(done(same, [{ restore: { id: A, text: text() } }], { undone }).doc).toBe(same);
  });

  test('what is not there is not thrown away', () => {
    const before = doc([entry(A)]);
    expect(done(before, [{ remove: B }])).toEqual({ ok: true, doc: before, undone: [] });
  });

  test('the last ten are remembered, the newest of an id first', () => {
    const many = doc(Array.from({ length: 12 }, (_, at) => entry(numbered(at))));
    let { doc: next, undone } = done(many, []);
    for (const { id } of many.items) ({ doc: next, undone } = done(next, [{ remove: id }], { undone }));
    expect(undone.map(({ id }) => id)).toEqual(many.items.slice(2).map(({ id }) => id));
    const twice = [entry(A, { from: 'other', waiting: true }), entry(A, { from: 'other', rev: 5, consent: 5 })];
    expect(done(doc(), [{ restore: { id: A, text: text() } }], { undone: twice }).doc.items).toEqual([twice[1]]);
  });

  test('a choice for it stays, for it may come back', () => {
    const themes = { [DARK]: line({ kinds: { light: A }, items: [A] }) };
    expect(done(doc([entry(A)], themes), [{ remove: A }]).doc.themes).toEqual(themes);
  });
});

describe('per theme', () => {
  const themes = { [DARK]: line({ kinds: { light: A }, items: [A, B], files: ['foto'] }) };

  test('a choice per kind replaces that of before, with what came along left alone', () => {
    const kinds = { light: false, sensor: B, any: 'tpl-start-plain' } as const;
    expect(done(doc([], themes), [{ kinds: { theme: DARK, kinds } }]).doc).toEqual(doc([], { [DARK]: { ...themes[DARK]!, kinds } }, { revision: 8 }));
    expect(done(doc([], themes), [{ kinds: { theme: SOFT, kinds } }], AWAY).doc.themes).toEqual({ ...themes, [SOFT]: line({ kinds }) });
    const same = doc([], themes);
    expect(done(same, [{ kinds: { theme: DARK, kinds: { light: A } } }]).doc).toBe(same);
  });

  test('a widget is never chosen per kind here', () => {
    expect(done(doc(), [{ kinds: { theme: DARK, kinds: { light: 'widget:ring', fan: A } } }]).doc.themes).toEqual({ [DARK]: line({ kinds: { fan: A } }) });
  });

  test('a theme with nothing to say has no line', () => {
    const chosen = doc([], { [SOFT]: line({ kinds: { fan: A } }) });
    expect(done(chosen, [{ kinds: { theme: SOFT, kinds: {} } }]).doc.themes).toEqual({});
    expect(done(doc([], themes), [{ kinds: { theme: DARK, kinds: {} } }]).doc.themes).toEqual({ [DARK]: { ...themes[DARK]!, kinds: {} } });
    const none = doc();
    expect(done(none, [{ kinds: { theme: SOFT, kinds: {} } }]).doc).toBe(none);
  });

  test('a package goes with its choices, but for what another theme has or draws with', () => {
    const items = [entry(A), entry(B, { from: 'other', consent: 3 }), entry(C), entry(numbered(1)), entry(numbered(2))];
    const both = { [DARK]: line({ kinds: { light: A }, items: [A, B, C, numbered(9)], files: ['foto'] }), [SOFT]: line({ kinds: { fan: C }, items: [A, numbered(1)] }) };
    const gone = done(doc(items, both), [{ dropPackage: DARK }]);
    expect(gone.doc).toEqual(doc([items[0]!, items[2]!, items[3]!, items[4]!], { [SOFT]: both[SOFT]! }, { revision: 8 }));
    expect(gone.undone).toEqual([items[1]]);
    const before = doc(items, both);
    expect(done(before, [{ dropPackage: 't-0000000000000000' }]).doc).toBe(before);
  });

  test('all of a large package is remembered, until something else is thrown away', () => {
    const items = Array.from({ length: 14 }, (_, at) => entry(numbered(at), { from: 'other', consent: 3 }));
    const gone = done(doc([...items, entry(A)], { [DARK]: line({ items: items.map(({ id }) => id) }) }), [{ dropPackage: DARK }], { undone: [entry(B)] });
    expect(gone.undone).toEqual(items);
    expect(done(gone.doc, [{ kinds: { theme: SOFT, kinds: { fan: A } } }], { undone: gone.undone }).undone).toEqual(items);
    const back = done(gone.doc, items.map(({ id, text: was }) => ({ restore: { id, text: was } })), { undone: gone.undone });
    expect(back.doc.items).toEqual([entry(A), ...items]);
    expect(done(gone.doc, [{ remove: A }], { undone: gone.undone }).undone).toEqual([...items.slice(-9), entry(A)]);
  });

  test('of a theme that is thrown away the line goes, and its templates stay', () => {
    const before = doc([entry(A), entry(B)], { ...themes, [SOFT]: line({ kinds: { fan: A } }) });
    expect(withoutTheme(before, DARK)).toEqual(doc(before.items, { [SOFT]: line({ kinds: { fan: A } }) }, { revision: 8 }));
    expect(withoutTheme(before, 't-0000000000000000')).toBe(before);
  });
});

test('one change that is wrong undoes them all', () => {
  const before = doc([entry(A), entry(B, { from: 'other', waiting: true })], { [DARK]: line({ kinds: { light: A } }) });
  const kept = structuredClone(before);
  const good: TemplateOp[] = [{ save: { id: C, text: text('Rond') } }, { remove: A }, { consent: { id: B, rev: 3 } }, { kinds: { theme: DARK, kinds: {} } }];
  expect(apply(before, [...good, { consent: { id: B, rev: 2 } }])).toEqual({ ok: false, error: 'bad' });
  expect(before).toEqual(kept);
  // together they are one change of the library
  expect(done(before, good).doc).toEqual(doc([entry(B, { from: 'other', consent: 3 }), entry(C, { text: text('Rond'), rev: 8 })], {}, { revision: 8 }));
  expect(before).toEqual(kept);
});

test('whatever is sent, a number is of one text, and from away no text works that nobody at home has seen work', () => {
  // a sequence that is another one every step and the same one every run
  let seed = 41;
  const pick = <T>(of: readonly T[]): T => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return of[Math.floor((seed / 2_147_483_648) * of.length)]!;
  };
  const ids = [A, B, C];
  const texts = ['Een', 'Twee', 'Drie'].map((name) => text(name));
  /** What somebody at home made or allowed, and did not take back. */
  const allowed = new Set<string>();
  /** Which text a number of a template was shown with. */
  const shown = new Map<string, string>();
  let now = doc([entry(A, { text: texts[0]! }), entry(B, { text: texts[1]!, from: 'other', waiting: true })], { [DARK]: line({ items: [A, C] }) });
  let undone: readonly TemplateEntry[] = [];
  let revision = now.revision;
  let [given, late] = [0, 0];
  const said = ({ id, text: words }: TemplateEntry): string => `${id} ${words}`;
  const look = (): void => {
    for (const one of [...now.items, ...undone]) {
      const key = `${one.id} ${one.rev}`;
      expect(shown.get(key) ?? one.text, key).toBe(one.text);
      shown.set(key, one.text);
    }
  };
  look();
  for (const one of now.items.filter(works)) allowed.add(said(one));
  const some = (): TemplateOp => {
    const [id, words] = [pick(ids), pick(texts)];
    const [seenAs] = pick([...shown.keys()]).split(' ').slice(1);
    const rev = pick([now.items.find((one) => one.id === id)?.rev ?? 0, Number(seenAs)]);
    return pick<TemplateOp>([
      { save: { id, text: words } }, { save: { id, text: words, pasted: true } }, { restore: { id, text: words } }, { restore: { id, text: words } }, { remove: id }, { dropPackage: DARK }, { kinds: { theme: DARK, kinds: { light: id } } },
      { consent: { id, rev } }, { consent: { id, rev } }, { revoke: id },
    ]);
  };
  for (let step = 0; step < 6_000; step += 1) {
    const away = pick([true, true, true, false]);
    const ops = Array.from({ length: pick([1, 1, 2, 3, 4]) }, some);
    const before = now;
    const result = applyTemplateOps(now, ops, { away, undone });
    if (!result.ok) continue;
    ({ doc: now, undone } = result);
    expect(now.revision).toBeGreaterThanOrEqual(revision);
    revision = now.revision;
    expect(normalizeTemplates(now)).toEqual(now);
    look();
    const [only] = ops;
    if (ops.length === 1 && 'consent' in only!) {
      const { id, rev } = only.consent;
      expect(now.items.find((one) => one.id === id)!.text).toBe(shown.get(`${id} ${rev}`));
      given += 1;
      if (before.revision > rev) late += 1;
    }
    if (ops.length === 1 && 'revoke' in only!) {
      expect([...now.items, ...undone].filter((one) => one.id === only.revoke && works(one))).toEqual([]);
      for (const words of texts) allowed.delete(`${only.revoke} ${words}`);
    }
    // what was thrown away can come back from away, so it counts as much
    for (const one of [...now.items, ...undone].filter(works)) {
      if (away) expect(allowed.has(said(one)), `${JSON.stringify(ops)} ${said(one)}`).toBe(true);
      else allowed.add(said(one));
    }
  }
  expect([given > 50, late > 20]).toEqual([true, true]);
});

test('a name that is free', () => {
  expect(freeTemplateName('Strak', [])).toBe('Strak');
  expect(freeTemplateName('Strak', ['Strak 2'])).toBe('Strak');
  expect(freeTemplateName('Strak', ['Strak'])).toBe('Strak 2');
  expect(freeTemplateName('Strak', ['Strak', 'Strak 2'])).toBe('Strak 3');
  const longest = 'n'.repeat(TEMPLATE_LIMITS.name);
  expect(freeTemplateName(longest, [longest])).toBe(`${'n'.repeat(TEMPLATE_LIMITS.name - 2)} 2`);
  expect(freeTemplateName(`${longest}n`, [])).toBe(longest);
  // a sign of two parts is not cut in half, and no space is left before the number
  expect([...freeTemplateName('😀'.repeat(60), ['😀'.repeat(60)])]).toHaveLength(60);
  expect(freeTemplateName('Rond en groot', ['Rond en gr'], 10)).toBe('Rond en 2');
  expect(freeTemplateName('Rond', ['Rond'], 5)).toBe('Ron 2');
});

test('capitals and space around it do not make another name', () => {
  expect(freeTemplateName('strak', ['Strak'])).toBe('strak 2');
  expect(freeTemplateName('Strak', ['strak', ' STRAK 2 '])).toBe('Strak 3');
  expect([isSameName('Één', ' één'), isSameName('Strak', 'Strak 2')]).toEqual([true, false]);
});
