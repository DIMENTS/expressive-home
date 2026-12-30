import { expect, test } from 'vitest';
import type { ThemeFile } from '../../src/theme/look';
import { applyLookOps, parseLookOps, type LookOp } from '../../src/theme/look-ops';
import { LIMITS } from '../../src/layout/types';
import { emptyLooksDoc, normalizeBoards, type LooksDoc } from '../../src/theme/looks-doc';
import { LIMITS_LOOKS } from '../../src/theme/theme-file';
import { LIVE_LIMITS, readLive } from '../../src/theme/live-file';
import { liveBytes } from '../../src/theme/live-doc';
import { withinTotal } from '../../src/theme/looks-doc';
import { BY_LAMP, BY_SKY, EVERYTHING_LIVE, PAGE_BY_SKY } from '../helpers/live-themes';

const theme = (id: string, more: Partial<ThemeFile> = {}): ThemeFile => ({ format: 1, id, name: id, maker: '', base: 'glas', seed: null, userSeed: true, knobs: {}, app: '', ...more });
const A = 't-aaaaaaaaaaaaaaaa';
const B = 't-bbbbbbbbbbbbbbbb';
const C = 't-cccccccccccccccc';

test('operations from a device are checked: what is no operation stops all of them', () => {
  expect(parseLookOps([{ house: { theme: 'glas', seed: '#3A5BA9', mode: 'dark' } }, { save: theme(A) }, { remove: B }, { board: 'overview', theme: A }, { board: 'd-1', theme: null }])).toEqual([
    { house: { theme: 'glas', seed: '#3a5ba9', mode: 'dark' } }, { save: theme(A) }, { remove: B }, { board: 'overview', theme: A }, { board: 'd-1', theme: null },
  ]);
  for (const bad of [null, {}, 'x', [{}], [{ save: { format: 9 } }], [{ save: theme('rustig') }], [{ remove: 'rustig' }], [{ board: 'room:1', theme: 'glas' }], [{ board: 'd-1', theme: 'neon' }], [{ house: 'glas' }], [{ reset: true }], Array.from({ length: 21 }, () => ({ remove: A }))]) {
    expect(parseLookOps(bad)).toBeNull();
  }
});

test('the house, a theme, a dashboard: applied in order', () => {
  const doc = applyLookOps(emptyLooksDoc(), [{ save: theme(A) }, { house: { theme: A, seed: null, mode: 'auto' } }, { board: 'overview', theme: 'uitbundig' }]);
  expect(doc).toEqual({ revision: 0, house: { theme: A, seed: null, mode: 'auto' }, themes: [theme(A)], boards: { overview: 'uitbundig' }, rescue: 0 });
  expect(applyLookOps(doc, [{ save: theme(A, { name: 'Zee' }) }]).themes).toEqual([theme(A, { name: 'Zee' })]);
});

test('a theme that does not exist is never chosen; what else changes of the house does', () => {
  const doc = applyLookOps(emptyLooksDoc(), [{ house: { theme: B, seed: null, mode: 'dark' } }, { board: 'overview', theme: B }]);
  expect(doc).toEqual({ ...emptyLooksDoc(), house: { theme: 'rustig', seed: null, mode: 'dark' } });
});

test('a change of the house names only what changes: what another device or a flow changed meanwhile stays', () => {
  expect(parseLookOps([{ house: { mode: 'dark' } }, { house: { seed: '#3A5BA9' } }, { house: { seed: null, theme: 'glas' } }])).toEqual([
    { house: { mode: 'dark' } }, { house: { seed: '#3a5ba9' } }, { house: { seed: null, theme: 'glas' } },
  ]);
  for (const bad of [{}, { mode: 'night' }, { seed: 'red' }, { theme: 'neon' }, { theme: 'glas', colour: '#ffffff' }, { mode: undefined }]) {
    expect([bad, parseLookOps([{ house: bad }])]).toEqual([bad, null]);
  }
  const before = { ...emptyLooksDoc(), house: { theme: 'glas', seed: '#a6422a', mode: 'auto' as const } };
  expect(applyLookOps(before, [{ house: { mode: 'dark' } }]).house).toEqual({ theme: 'glas', seed: '#a6422a', mode: 'dark' });
  expect(applyLookOps(before, [{ house: { theme: 'uitbundig' } }, { house: { seed: null } }]).house).toEqual({ theme: 'uitbundig', seed: null, mode: 'auto' });
});

test('removing a theme that is in use: the house goes back to Rustig and the dashboards to the house', () => {
  const doc = applyLookOps(emptyLooksDoc(), [{ save: theme(A) }, { house: { theme: A, seed: '#a6422a', mode: 'dark' } }, { board: 'overview', theme: A }, { board: 'd-1', theme: 'glas' }]);
  expect(applyLookOps(doc, [{ remove: A }])).toEqual({ revision: 0, house: { theme: 'rustig', seed: '#a6422a', mode: 'dark' }, themes: [], boards: { 'd-1': 'glas' }, rescue: 0 });
});

test('no more themes than the limit; a theme that is there already is replaced', () => {
  let doc = emptyLooksDoc();
  for (let i = 0; i < LIMITS_LOOKS.themes + 3; i += 1) doc = applyLookOps(doc, [{ save: theme(`t-${String(i).padStart(16, '0')}`) }]);
  expect(doc.themes).toHaveLength(LIMITS_LOOKS.themes);
});

test('the original is never changed', () => {
  const doc = emptyLooksDoc();
  applyLookOps(doc, [{ save: theme(A) }, { house: { theme: A, seed: null, mode: 'dark' } }]);
  expect(doc).toEqual(emptyLooksDoc());
});

test('no more dashboards with a theme of their own than there can be dashboards: a new one takes the place of the oldest', () => {
  let doc = emptyLooksDoc();
  for (let i = 0; i < LIMITS.dashboards + 2; i += 1) doc = applyLookOps(doc, [{ board: `d-${i}`, theme: 'glas' }]);
  expect(Object.keys(doc.boards)).toEqual(Array.from({ length: LIMITS.dashboards }, (_, i) => `d-${i + 2}`));
  const changed = applyLookOps(doc, [{ board: 'd-5', theme: 'uitbundig' }]);
  expect([Object.keys(changed.boards).length, changed.boards['d-5'], changed.boards['d-2']]).toEqual([LIMITS.dashboards, 'uitbundig', 'glas']);
  const many = Object.fromEntries(Array.from({ length: LIMITS.dashboards + 10 }, (_, i) => [`d-${i}`, 'glas']));
  expect(Object.keys(normalizeBoards(many))).toEqual(Array.from({ length: LIMITS.dashboards }, (_, i) => `d-${i + 10}`));
});

// ----- where CSS comes from, of a page away from home -----

const ONE = '::part(tile) { border-radius: 0 }';
const TWO = '::part(tile) { color: #77ff77 }';
const css = (text: string | null, from: 'house' | 'other', id = A, version?: number): LookOp => ({ css: { id, text, from, ...(version === undefined ? {} : { version }) } });
const withCss = (from: 'house' | 'other', version?: number): LooksDoc => applyLookOps(emptyLooksDoc(), [{ save: theme(A) }, css(ONE, from, A, version)]);
const plain = (): LooksDoc => emptyLooksDoc();
const unmarked = (version?: number): LooksDoc => { const { cssFrom: _gone, ...doc } = withCss('house', version); return doc; };

test.each<[string, LooksDoc, LookOp[], { away: string | undefined; home: string | undefined }]>([
  ['new CSS', plain(), [{ save: theme(A) }, css(ONE, 'house')], { away: 'other', home: 'house' }],
  ['the same CSS', withCss('house'), [css(ONE, 'house')], { away: 'house', home: 'house' }],
  ['the same CSS, said to be someone else’s', withCss('house'), [css(ONE, 'other')], { away: 'house', home: 'other' }],
  ['another CSS', withCss('house'), [css(TWO, 'house')], { away: 'other', home: 'house' }],
  ['another CSS and back', withCss('house'), [css(TWO, 'house'), css(ONE, 'house')], { away: 'other', home: 'house' }],
  ['taken away and back', withCss('house'), [css(null, 'house'), css(ONE, 'house')], { away: 'other', home: 'house' }],
  ['removed, saved and set again', withCss('house'), [{ remove: A }, { save: theme(A) }, css(ONE, 'house')], { away: 'other', home: 'house' }],
  ['the same CSS of someone else', withCss('other'), [css(ONE, 'house')], { away: 'other', home: 'house' }],
  ['the same CSS that nobody said the origin of', unmarked(), [css(ONE, 'house')], { away: 'other', home: 'house' }],
  ['the house’s CSS under another theme', withCss('house'), [{ save: theme(B) }, css(ONE, 'house', B), { remove: A }], { away: 'house', home: 'house' }],
  ['the same CSS with the same number', withCss('house', 2), [css(ONE, 'house', A, 2)], { away: 'house', home: 'house' }],
  ['the same CSS without a number', withCss('house', 2), [css(ONE, 'house')], { away: 'house', home: 'house' }],
  ['the same CSS with a higher number', withCss('house'), [css(ONE, 'house', A, 2)], { away: 'other', home: 'house' }],
  ['the same CSS with a lower number', withCss('house', 2), [css(ONE, 'house', A, 1)], { away: 'other', home: 'house' }],
  ['the same CSS with another number and back', withCss('house', 2), [css(ONE, 'house', A, 1), css(ONE, 'house', A, 2)], { away: 'other', home: 'house' }],
  ['CSS taken away', withCss('house'), [css(null, 'house')], { away: undefined, home: undefined }],
])('where CSS comes from: away from home only CSS that a theme of the house has exactly so is the house’s; at home the page says it: %s', (_what, before, ops, { away, home }) => {
  const from = (doc: LooksDoc) => Object.values(doc.cssFrom ?? {})[0];
  expect(from(applyLookOps(before, ops, { away: true }))).toBe(away);
  expect(from(applyLookOps(before, ops))).toBe(home);
  // nothing else of the document differs
  expect({ ...applyLookOps(before, ops, { away: true }), cssFrom: null }).toEqual({ ...applyLookOps(before, ops), cssFrom: null });
});

test.each<[string, LooksDoc, LookOp[], 'house' | 'other']>([
  ['exactly the same', withCss('house', 2), [css(ONE, 'house', B, 2)], 'house'],
  ['exactly the same, sent as someone else’s', withCss('house', 2), [css(ONE, 'other', B, 2)], 'house'],
  ['one letter more', withCss('house', 2), [css(`${ONE} `, 'house', B, 2)], 'other'],
  ['the same text with another number', withCss('house', 2), [css(ONE, 'house', B, 1)], 'other'],
  ['the same text without a number, which is the first', withCss('house', 2), [css(ONE, 'house', B)], 'other'],
  ['of a theme with CSS of someone else', withCss('other', 2), [css(ONE, 'house', B, 2)], 'other'],
  ['of a theme nobody said the origin of', unmarked(2), [css(ONE, 'house', B, 2)], 'other'],
  ['of what a theme had before it changed in the same request', withCss('house', 2), [css(TWO, 'house', A, 2), css(ONE, 'house', B, 2)], 'other'],
  ['of a theme that was removed in the same request', withCss('house', 2), [{ remove: A }, css(ONE, 'house', B, 2)], 'other'],
  ['of what came in just before it', withCss('house', 2), [css(TWO, 'house', A, 2), css(TWO, 'house', B, 2)], 'other'],
])('a copy of a theme made away from home has the house’s CSS only when a theme of the house has exactly that CSS and number: %s', (_what, before, ops, from) => {
  const after = applyLookOps(before, [{ save: theme(B) }, ...ops], { away: true });
  expect(after.cssFrom?.[B]).toBe(from);
});

test('a copy with other values made away from home does not change where the CSS of the first theme comes from', () => {
  const after = applyLookOps(withCss('house', 2), [{ save: theme(B, { name: 'Zee', base: 'helder' }) }, css(ONE, 'house', B, 2)], { away: true });
  expect(after.cssFrom).toEqual({ [A]: 'house', [B]: 'house' });
  // the theme it was copied from changes later: the copy keeps what it was given
  expect(applyLookOps(after, [css(TWO, 'house', A, 2)], { away: true }).cssFrom).toEqual({ [A]: 'other', [B]: 'house' });
});

// ----- the number of the version of CSS -----

const cssOf = (doc: LooksDoc, id = A) => doc.themes.find((file) => file.id === id)?.css;

test('CSS is kept with the number it is sent with', () => {
  expect(parseLookOps([css(ONE, 'house', A, 2)])).toEqual([{ css: { id: A, text: ONE, from: 'house', version: 2 } }]);
  expect(cssOf(withCss('house', 2))).toEqual({ version: 2, text: ONE });
  // back to the first, by a page that says so
  expect(cssOf(applyLookOps(withCss('house', 2), [css(TWO, 'house', A, 1)]))).toEqual({ version: 1, text: TWO });
  // taken away, with or without a number
  expect(cssOf(applyLookOps(withCss('house', 2), [css(null, 'house')]))).toBeUndefined();
  expect(cssOf(applyLookOps(withCss('house', 2), [css(null, 'house', A, 2)]))).toBeUndefined();
});

test('CSS sent without a number, as a page of before sends it, keeps the number the theme has; the first when it has none', () => {
  expect(parseLookOps([css(ONE, 'house')])).toEqual([{ css: { id: A, text: ONE, from: 'house' } }]);
  expect(cssOf(withCss('house'))).toEqual({ version: 1, text: ONE });
  expect(cssOf(applyLookOps(withCss('house', 2), [css(TWO, 'house')]))).toEqual({ version: 2, text: TWO });
  expect(cssOf(applyLookOps(withCss('house', 2), [css(null, 'house'), css(TWO, 'house')]))).toEqual({ version: 1, text: TWO });
});

test('a copy that a page of before saves keeps the number of what it is a copy of', () => {
  // such a page sends the number only in what it saves
  const copied = (doc: LooksDoc, version: number, text = ONE, options = {}): LooksDoc => {
    const ops = parseLookOps([{ save: theme(B, { format: 2, css: { version, text } }) }, css(text, 'house', B)]);
    return applyLookOps(doc, ops!, options);
  };
  expect(cssOf(copied(withCss('house', 2), 2), B)).toEqual({ version: 2, text: ONE });
  // changed and changed back, there it is the first of its own accord; the house knows better
  expect(cssOf(copied(withCss('house', 2), 1), B)).toEqual({ version: 2, text: ONE });
  // also once what it was a copy of is gone
  expect(cssOf(copied(emptyLooksDoc(), 2), B)).toEqual({ version: 2, text: ONE });
  // a copy of the first stays the first, also where another theme has the same CSS in a later one
  expect(cssOf(copied(withCss('house', 1), 1), B)).toEqual({ version: 1, text: ONE });
  const both = applyLookOps(withCss('house', 2), [{ save: theme(C) }, css(ONE, 'house', C, 1)]);
  expect(cssOf(copied(both, 1), B)).toEqual({ version: 1, text: ONE });
  // another text says nothing of this one
  expect(cssOf(copied(withCss('house', 2), 1, TWO), B)).toEqual({ version: 1, text: TWO });
  expect(cssOf(applyLookOps(emptyLooksDoc(), [{ save: theme(B, { format: 2, css: { version: 2, text: ONE } }) }, css(TWO, 'house', B)]), B)).toEqual({ version: 1, text: TWO });
  // nor does what is saved of another theme
  expect(cssOf(applyLookOps(emptyLooksDoc(), [{ save: theme(A, { format: 2, css: { version: 2, text: ONE } }) }, { save: theme(B) }, css(ONE, 'house', B)]), B)).toEqual({ version: 1, text: ONE });
  // a number of its own goes first
  expect(cssOf(applyLookOps(withCss('house', 2), [{ save: theme(B, { format: 2, css: { version: 2, text: ONE } }) }, css(ONE, 'house', B, 1)]), B)).toEqual({ version: 1, text: ONE });
  // from away it is of the house as far as it is exactly what the house has
  expect(copied(withCss('house', 2), 2, ONE, { away: true }).cssFrom).toEqual({ [A]: 'house', [B]: 'house' });
  expect(copied(withCss('house', 1), 2, ONE, { away: true }).cssFrom).toEqual({ [A]: 'house', [B]: 'other' });
});

test('the number of CSS is a whole number from 1 to 99: with anything else nothing is taken', () => {
  for (const version of [1, 2, 99]) expect(parseLookOps([css(ONE, 'house', A, version)])).toHaveLength(1);
  for (const version of [0, -1, 1.5, 100, '2', null, undefined, Number.NaN]) {
    expect([version, parseLookOps([{ css: { id: A, text: ONE, from: 'house', version } }])]).toEqual([version, null]);
  }
});

test('what a theme or the house follows is checked: what is wrong falls away, and with nothing left it is no operation', () => {
  expect(parseLookOps([{ liveTheme: { id: A, live: PAGE_BY_SKY } }, { liveTheme: { id: A, live: null } }, { liveHouse: { seed: BY_LAMP, south: true } }, { liveHouse: { south: true } }, { liveHouse: null }])).toEqual([
    { liveTheme: { id: A, live: PAGE_BY_SKY } }, { liveTheme: { id: A, live: null } }, { liveHouse: { seed: BY_LAMP, south: true } }, { liveHouse: { south: true } }, { liveHouse: null },
  ]);
  // the red of an alarm never follows anything, and neither does a size
  const wrong = { ...PAGE_BY_SKY, both: { ...PAGE_BY_SKY.both, 'c-error': BY_SKY, 'tile-radius': BY_SKY }, more: 1 };
  expect(parseLookOps([{ liveTheme: { id: A, live: wrong } }])).toEqual([{ liveTheme: { id: A, live: PAGE_BY_SKY } }]);
  for (const bad of [
    { liveTheme: { id: 'glas', live: PAGE_BY_SKY } }, { liveTheme: { id: A } }, { liveTheme: { id: A, live: {} } }, { liveTheme: { id: A, live: 'sky' } }, { liveTheme: { id: A, live: { seed: { source: 'moon', colours: {} } } } },
    { liveTheme: { id: A, live: null, more: 1 } }, { liveTheme: null }, { liveTheme: PAGE_BY_SKY },
    { liveHouse: {} }, { liveHouse: 'sky' }, { liveHouse: { seed: 'sky' } }, { liveHouse: { seed: { source: 'moon', colours: {} }, south: true } }, { liveHouse: { seed: BY_SKY, south: 'yes' } }, { liveHouse: { south: null } }, { liveHouse: { seed: BY_SKY, more: 1 } },
    { liveHouse: null, liveTheme: { id: A, live: null } },
  ]) expect([bad, parseLookOps([bad])]).toEqual([bad, null]);
});

test('a change of what the house follows names the colour, the half of the world or both, and says when it is over', () => {
  for (const liveHouse of [{ seed: null }, { south: false }, { seed: null, south: false }, { seed: BY_SKY, south: false }, { seed: null, south: true }]) expect(parseLookOps([{ liveHouse }])).toEqual([{ liveHouse }]);
});

test('what a theme follows is kept beside the theme, also when both come at once; of a theme that is not there nothing is', () => {
  const doc = applyLookOps(emptyLooksDoc(), [{ save: theme(A) }, { liveTheme: { id: A, live: PAGE_BY_SKY } }, { house: { theme: A } }, { liveTheme: { id: B, live: PAGE_BY_SKY } }]);
  expect(doc).toEqual({ ...emptyLooksDoc(), house: { theme: A, seed: null, mode: 'auto' }, themes: [theme(A)], live: { themes: { [A]: PAGE_BY_SKY } } });
  // before the theme is there it follows nothing
  expect(applyLookOps(emptyLooksDoc(), [{ liveTheme: { id: A, live: PAGE_BY_SKY } }, { save: theme(A) }])).not.toHaveProperty('live');
  // the whole of it is replaced, and with null it follows nothing any more
  expect(applyLookOps(doc, [{ liveTheme: { id: A, live: { seed: BY_LAMP } } }]).live).toEqual({ themes: { [A]: { seed: BY_LAMP } } });
  expect(applyLookOps(doc, [{ liveTheme: { id: A, live: null } }])).toEqual({ ...emptyLooksDoc(), house: { theme: A, seed: null, mode: 'auto' }, themes: [theme(A)] });
  expect(applyLookOps(doc, [{ liveTheme: { id: A, live: null } }])).not.toHaveProperty('live');
});

test('of what the house follows only what a change names is another, and the themes are left alone', () => {
  const doc = applyLookOps(emptyLooksDoc(), [{ save: theme(A) }, { liveTheme: { id: A, live: PAGE_BY_SKY } }, { liveHouse: { seed: BY_SKY, south: true } }]);
  expect(doc.live).toEqual({ house: { seed: BY_SKY, south: true }, themes: { [A]: PAGE_BY_SKY } });
  expect(applyLookOps(doc, [{ liveHouse: { seed: BY_LAMP } }]).live).toEqual({ house: { seed: BY_LAMP, south: true }, themes: { [A]: PAGE_BY_SKY } });
  expect(applyLookOps(doc, [{ liveHouse: { seed: null } }]).live).toEqual({ house: { south: true }, themes: { [A]: PAGE_BY_SKY } });
  expect(applyLookOps(doc, [{ liveHouse: { south: false } }]).live).toEqual({ house: { seed: BY_SKY }, themes: { [A]: PAGE_BY_SKY } });
  expect(applyLookOps(doc, [{ liveHouse: { seed: null } }, { liveHouse: { south: false } }]).live).toEqual({ themes: { [A]: PAGE_BY_SKY } });
  expect(applyLookOps(emptyLooksDoc(), [{ liveHouse: { seed: null, south: false } }])).toEqual(emptyLooksDoc());
  // the same whichever of two devices was first
  for (const ops of [[{ liveHouse: { south: true } }, { liveHouse: { seed: BY_SKY } }], [{ liveHouse: { seed: BY_SKY } }, { liveHouse: { south: true } }]]) expect(JSON.stringify(applyLookOps(emptyLooksDoc(), ops).live)).toBe(JSON.stringify({ house: { seed: BY_SKY, south: true } }));
  expect(applyLookOps(doc, [{ liveHouse: null }]).live).toEqual({ themes: { [A]: PAGE_BY_SKY } });
  expect(applyLookOps(doc, [{ liveHouse: null }, { liveTheme: { id: A, live: null } }])).not.toHaveProperty('live');
});

test('a save, as a page of before sends it, leaves what the theme follows; removing the theme takes it along', () => {
  const doc = applyLookOps(emptyLooksDoc(), [{ save: theme(A) }, { save: theme(B) }, { liveTheme: { id: A, live: PAGE_BY_SKY } }, { liveTheme: { id: B, live: { seed: BY_LAMP } } }]);
  const saved = applyLookOps(doc, [{ save: theme(A, { name: 'Zee', seed: '#a6422a' }) }]);
  expect([saved.themes[0]!.name, saved.live]).toEqual(['Zee', doc.live]);
  expect(applyLookOps(doc, [{ remove: A }]).live).toEqual({ themes: { [B]: { seed: BY_LAMP } } });
  expect(applyLookOps(doc, [{ remove: A }, { remove: B }])).not.toHaveProperty('live');
  // what was there before stays as it was
  expect(doc.live).toEqual({ themes: { [A]: PAGE_BY_SKY, [B]: { seed: BY_LAMP } } });
});

test('the line of a theme that an app of before threw away can still be taken out', () => {
  const doc: LooksDoc = { ...emptyLooksDoc(), themes: [theme(A)], live: { themes: { [A]: PAGE_BY_SKY, [B]: { seed: BY_LAMP } } } };
  expect(applyLookOps(doc, [{ house: { mode: 'dark' } }]).live).toEqual(doc.live);
  expect(applyLookOps(doc, [{ remove: B }]).live).toEqual({ themes: { [A]: PAGE_BY_SKY } });
});

test('all that follows something keeps within its own limit; the lines of themes that are gone make room first', () => {
  const id = (i: number): string => `t-${String(i).padStart(16, '0')}`;
  const live = (count: number, from = 0) => ({ themes: Object.fromEntries(Array.from({ length: count }, (_, i) => [id(i + from), EVERYTHING_LIVE])) });
  expect(readLive(EVERYTHING_LIVE)).toEqual(EVERYTHING_LIVE);
  let most = 1;
  while (liveBytes(live(most + 1)) <= LIVE_LIMITS.docBytes) most += 1;
  const themes = Array.from({ length: most + 1 }, (_, i) => theme(id(i)));
  const doc: LooksDoc = { ...emptyLooksDoc(), themes, live: live(most) };
  const oneMore = applyLookOps(doc, [{ liveTheme: { id: id(most), live: EVERYTHING_LIVE } }]);
  expect([withinTotal(doc, doc), withinTotal(doc, oneMore)]).toEqual([true, false]);
  // one that makes it smaller always fits, also when it was too large
  expect(withinTotal(oneMore, applyLookOps(oneMore, [{ liveTheme: { id: id(0), live: { seed: BY_SKY } } }]))).toBe(true);
  // of the themes that are gone only what it takes makes room
  const some: LooksDoc = { ...doc, themes: themes.slice(2) };
  const roomy = applyLookOps(some, [{ liveTheme: { id: id(most), live: EVERYTHING_LIVE } }]);
  expect(withinTotal(some, roomy)).toBe(true);
  expect(Object.keys(roomy.live!.themes!).length).toBe(most);
  expect(some.themes.filter((file) => !(file.id in roomy.live!.themes!))).toEqual([]);
  // nothing goes for a change that has nothing to do with it
  const over: LooksDoc = { ...some, live: live(most + 1) };
  expect(applyLookOps(over, [{ house: { mode: 'dark' } }]).live).toEqual(over.live);
});
