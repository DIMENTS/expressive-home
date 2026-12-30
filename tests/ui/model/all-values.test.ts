import { expect, test } from 'vitest';
import { createTranslate, t } from '../../../src/i18n';
import { BUILT_IN, type ThemeFile, type ThemeValues } from '../../../src/theme/look';
import { coloursOf, contrastOf, over } from '../../../src/theme/legible';
import type { LiveTheme, LiveValue } from '../../../src/theme/live-file';
import { lightMapOf, veiledGrounds, type LightMap } from '../../../src/theme/photo-light';
import { styleOf } from '../../../src/theme/styles';
import { entryOf } from '../../../src/theme/values/catalogue';
import {
  canFix, changedCount, createSteps, dangerClear, fixPoor, followedAt, fractionOf, limitsFor, ownValue, placeFor, poorList, poorMoments, poorVeil, setValue, shownRows, valueAt, withFollowed, wordsOf,
  type Following,
} from '../../../src/ui/model/all-values';
import { coloursOn, veilUnder } from '../../../src/ui/model/backdrop-view';
import { cap, device } from '../../helpers/build';
import { darkForest, drawn, eveningLake, whiteBeach, withStreak, type Picture } from '../../helpers/light-photos';

const base: ThemeFile = { ...BUILT_IN[0]!, format: 2, id: 't-0000000000000009', values: {} };

test('the words of a listed value, and the technical name of the rest', () => {
  expect(wordsOf(entryOf('tile-on-bg')!, t)).toBe('Tegel aan: achtergrond');
  expect(wordsOf(entryOf('tile-on-bg')!, createTranslate('en'))).toBe('Tile on: background');
  expect(wordsOf(entryOf('tile-meta-gap') ?? entryOf('tile-more-size')!, t)).toBeNull();
});

test('the rows: the list by group, the rest only when asked, a search by words or name', () => {
  const tiles = shownRows({ group: 'tiles', query: '', rest: false, t });
  expect(tiles.every((entry) => entry.listed && entry.group === 'tiles')).toBe(true);
  expect(tiles.map((entry) => entry.name)).toContain('tile-on-bg');
  const all = shownRows({ group: 'tiles', query: '', rest: true, t });
  expect(all.length).toBeGreaterThan(tiles.length);
  const lastListed = all.map((entry) => entry.listed).lastIndexOf(true);
  expect(all.findIndex((entry) => !entry.listed)).toBeGreaterThan(lastListed);
  expect(shownRows({ group: null, query: 'tegel aan', rest: false, t }).map((entry) => entry.name)).toContain('tile-on-bg');
  expect(shownRows({ group: null, query: 'tile-on-bg', rest: false, t }).map((entry) => entry.name)).toEqual(['tile-on-bg']);
  expect(shownRows({ group: null, query: 'zzz', rest: true, t })).toEqual([]);
});

test('a value goes into the layer that is chosen, checked by its kind; nothing or a wrong value takes it out', () => {
  let values = setValue({}, 'both', 'tile-on-bg', '#7D4CFF');
  expect(values).toEqual({ both: { 'tile-on-bg': '#7d4cff' } });
  values = setValue(values, 'dark', 'tile-on-bg', '#111111');
  expect(ownValue(values, 'dark', 'tile-on-bg')).toBe('#111111');
  expect(ownValue(values, 'light', 'tile-on-bg')).toBeNull();
  expect(setValue(values, 'both', 'tile-on-bg', 'url(x)')).toBe(values);
  expect(setValue(values, 'both', 'tile-alert-bg', '#000000')).toBe(values);
  expect(setValue(values, 'dark', 'tile-on-bg', null)).toEqual({ both: { 'tile-on-bg': '#7d4cff' } });
});

test('a slider runs over the range of its kind and back', () => {
  const pad = entryOf('tile-outline-width')!.kind;
  expect(valueAt(pad, 0)).toBe('0px');
  expect(fractionOf(pad, valueAt(pad, 0.5)!)).toBeCloseTo(0.5, 1);
  const weight = entryOf('weight-strong')!.kind;
  expect(valueAt(weight, 1)).toBe('900');
  expect(valueAt(weight, 0.5)).toBe('500');
  expect(fractionOf(entryOf('tile-on-bg')!.kind, '#ffffff')).toBeNull();
});

test('undo and redo go step by step, and a new step after undo drops what could be redone', () => {
  const steps = createSteps<string>('a');
  steps.push('b');
  steps.push('c');
  expect(steps.undo()).toBe('b');
  expect(steps.undo()).toBe('a');
  expect(steps.undo()).toBeNull();
  expect(steps.redo()).toBe('b');
  steps.push('d');
  expect(steps.redo()).toBeNull();
  expect(steps.undo()).toBe('b');
  expect([steps.canUndo, steps.canRedo]).toEqual([true, true]);
});

test('what is hard to read is found in light and dark, and Kleur aanpassen makes it readable', () => {
  const file = { ...base, values: { dark: { 'tile-on-bg': '#ffffff' } } };
  const poor = poorList(file, '#3b6939');
  expect(poor).toContainEqual({ mode: 'dark', id: 'tile-on' });
  const fixed = { ...file, values: fixPoor(file, '#3b6939', poor) };
  expect(poorList(fixed, '#3b6939')).toEqual([]);
  expect(fixed.values.dark!['tile-on-fg']).toBe('#111111');
});

test('a colour for the blocks of templates that is hard to read is found too, and made readable', () => {
  const file: ThemeFile = { ...base, values: { light: { 'block-primary-fg': '#e0f0e0', 'block-on-tertiary-on-fill': '#ffffff', 'dial-track-off': '#e0e0e0' } } };
  const poor = poorList(file, '#3b6939');
  expect(poor).toEqual(['block-primary', 'block-on-tertiary-pill', 'dial-off'].map((id) => ({ mode: 'light', id })));
  const values = fixPoor(file, '#3b6939', poor);
  expect(values.light).toEqual({ 'block-primary-fg': '#111111', 'block-on-tertiary-on-fill': '#111111', 'dial-track-off': '#111111' });
  expect(poorList({ ...file, values }, '#3b6939')).toEqual([]);
});

test('a pill or an area in the colour of the text around it is made readable as well, with the letters that read best on it', () => {
  const cases: [Record<string, string>, string[]][] = [
    [{ 'block-surface-fill': 'currentColor' }, ['block-surface-pill']],
    [{ 'block-muted-fill': 'currentColor' }, ['block-muted-pill']],
    [{ 'block-auto-fill': 'color-mix(in srgb, currentColor 20%, transparent)', 'block-auto-on-fill': '#aaaaaa' }, ['block-auto-pill']],
    [{ 'chart-band-on': '#e0e0e0' }, ['chart-band']],
  ];
  for (const [light, ids] of cases) {
    const file: ThemeFile = { ...base, values: { light } };
    const poor = poorList(file, '#3b6939');
    expect([light, ids.filter((id) => poor.some((place) => place.id === id)), canFix(file, poor)]).toEqual([light, ids, true]);
    expect([light, poorList({ ...file, values: fixPoor(file, '#3b6939', poor) }, '#3b6939')]).toEqual([light, []]);
  }
});

test('a colour that a theme gives a block counts as its choice, also when it is the one that somebody else would have got', () => {
  const said = (file: Partial<ThemeFile>, seed: string) => poorList({ ...base, ...file }, seed).filter(({ id }) => id.startsWith('block-') || id.startsWith('dial-'));
  // yellow letters on white, which the empty base itself does not give a block
  for (const colour of ['var(--c-primary)', '#ffe066']) {
    expect([colour, said({ base: 'leeg', values: { light: { 'block-primary-fg': colour } } }, '#ffe066')]).toEqual([colour, [{ mode: 'light', id: 'block-primary' }]]);
  }
  expect(said({ base: 'leeg', values: {} }, '#ffe066')).toEqual([]);
  // dark letters on a dark tile, and the colour that a block has already
  const tile = { 'tile-bg': '#3b6939', 'tile-fg': '#ffffff', 'tile-state-fg': '#ffffff' };
  for (const colour of ['var(--c-on-surface)', 'var(--c-primary)']) {
    expect([colour, said({ values: { light: { ...tile, 'block-primary-fg': colour } } }, '#3b6939')]).toEqual([colour, [{ mode: 'light', id: 'block-primary' }]]);
  }
  expect(said({ values: { light: tile } }, '#3b6939')).toEqual([]);
  // what is said for the dark says nothing of the light
  expect(said({ values: { light: tile, dark: { 'block-primary-fg': 'var(--c-primary)' } } }, '#3b6939')).toEqual([]);
});

test('danger stands out no more where tiles let a photo in the red of an alarm through, by day or by night', () => {
  const photo = (values: Record<string, string>): ThemeFile => ({ ...base, values: { both: { 'section-bg': 'transparent', 'tile-bg': 'transparent', 'page-photo': 'asset:rood', 'page-veil': '0%', ...values } } });
  const clear = (file: ThemeFile, colours: string[]): boolean => dangerClear(file, '#3b6939', (name) => (name === 'rood' ? colours : []));
  expect([['#ffdad6'], ['#93000a'], ['#2050a0', '#ffdad6'], ['#2050a0']].map((colours) => clear(photo({}), colours))).toEqual([false, false, false, true]);
  expect(clear(photo({ 'page-veil': '90%' }), ['#ffdad6'])).toBe(true);
  expect(clear(photo({ 'page-photo': 'none' }), ['#ffdad6'])).toBe(true);
  expect(clear(photo({ 'tile-bg': '#ffffff', 'tile-frameless-bg': '#ffffff' }), ['#ffdad6'])).toBe(true);
  // in a section without a frame a tile has a background of its own
  expect(clear(photo({ 'tile-bg': '#ffffff' }), ['#ffdad6'])).toBe(false);
  // nobody said anything of the files
  expect(dangerClear(photo({}), '#3b6939')).toBe(true);
});

// ----- a photo behind the page -----

const lightOfPicture = (picture: Picture) => { const { pixels, width, height } = drawn(picture); return lightMapOf(pixels, width, height); };
const LIGHTS: Record<string, LightMap> = { 'asset:avondmeer': lightOfPicture(eveningLake), 'asset:strand': lightOfPicture(whiteBeach), 'asset:bos': lightOfPicture(darkForest), 'asset:streep': lightOfPicture(withStreak(darkForest)) };
const light = (ref: string): LightMap | null => LIGHTS[ref] ?? null;
const GREEN = '#3b6939';
const themed = (values: ThemeValues, more: Partial<ThemeFile> = {}): ThemeFile => ({ ...base, values, ...more });

test('a veil that is too weak over the photo is one place, however many texts lie on it and in whichever light', () => {
  const file = themed({ both: { 'page-photo': 'asset:avondmeer', 'page-veil': '10%' } });
  expect(poorList(file, GREEN, light)).toEqual([{ mode: 'light', id: 'page-veil' }]);
  // a dark photo asks for a strong veil by day, and for none by night
  expect(poorList(themed({ both: { 'page-photo': 'asset:bos', 'page-veil': '10%' } }), GREEN, light)).toEqual([{ mode: 'light', id: 'page-veil' }]);
  expect(poorList(themed({ both: { 'page-photo': 'asset:strand' }, light: { 'page-veil': '40%' }, dark: { 'page-veil': '60%' } }), GREEN, light)).toEqual([{ mode: 'dark', id: 'page-veil' }]);
  // from the measured one on it reads, also without the margin that is added to it by itself
  const least = veilUnder(LIGHTS['asset:avondmeer']!, coloursOn(styleOf(base), GREEN, 'light'), 'page')!;
  const chosen = (veil: number) => poorList(themed({ light: { 'page-photo': 'asset:avondmeer', 'page-veil': `${veil}%` } }), GREEN, light).length;
  expect([chosen(least - 1), chosen(least)]).toEqual([1, 0]);
});

test('a photo that is not known to be light or dark says nothing, nor does a theme without one', () => {
  const plain = themed({ dark: { 'tile-on-bg': '#ffffff' } });
  const before = poorList(plain, GREEN);
  expect(before.length).toBeGreaterThan(0);
  expect(poorList(plain, GREEN, light)).toEqual(before);
  const file = themed({ both: { 'page-photo': 'asset:avondmeer', 'page-veil': '0%' } });
  expect([poorList(file, GREEN), poorList(file, GREEN, () => null)]).toEqual([[], []]);
  expect(poorList(themed({ both: { 'page-veil': '0%' } }), GREEN, light)).toEqual([]);
});

test('what is hard to read without the photo as well keeps a line of its own, and Leesbaar maken mends each where it is', () => {
  const values: ThemeValues = { both: { 'page-photo': 'asset:avondmeer', 'page-veil': '10%' }, light: { 'page-veil': '20%' }, dark: { 'tile-on-bg': '#ffffff', 'page-veil': '5%' } };
  const poor = poorList(themed(values), GREEN, light);
  expect(poor).toEqual([...poorList(themed({ dark: { 'tile-on-bg': '#ffffff' } }), GREEN), { mode: 'light', id: 'page-veil' }]);
  // of the veil alone: its number goes from every layer, and no colour changes
  expect(fixPoor(themed(values), GREEN, [{ mode: 'light', id: 'page-veil' }])).toEqual({ both: { 'page-photo': 'asset:avondmeer' }, dark: { 'tile-on-bg': '#ffffff' } });
  const fixed = themed(fixPoor(themed(values), GREEN, poor));
  expect(poorList(fixed, GREEN, light)).toEqual([]);
  expect(fixed.values!.dark!['tile-on-fg']).toBe('#111111');
});

test('as long as nobody chose a veil every built-in theme can be read on every photo, by day and by night', () => {
  const found: string[] = [];
  for (const style of BUILT_IN) for (const ref of ['asset:bos', 'asset:strand', 'asset:streep', 'asset:avondmeer']) {
    const file: ThemeFile = { ...style, values: { ...style.values, both: { ...style.values?.both, 'page-photo': ref } } };
    for (const { mode, id } of poorList(file, GREEN, light)) found.push(`${style.id} ${mode} ${ref} ${id}`);
  }
  expect(found).toEqual([]);
});

test('Glass over a photo is judged as it is drawn there: own colours that do not read on its panes are said, and mended for those', () => {
  const glas = BUILT_IN.find(({ id }) => id === 'glas')!;
  // on a tile that is on without a photo, which is almost white, this grey reads well enough
  const grey = { light: { 'tile-on-fg': '#6f6f6f' } };
  expect(poorList({ ...glas, format: 2, values: grey }, GREEN, light)).toEqual([]);
  const file: ThemeFile = { ...glas, format: 2, values: { ...grey, both: { 'page-photo': 'asset:avondmeer' } } };
  const poor = poorList(file, GREEN, light);
  expect(poor).toEqual([{ mode: 'light', id: 'tile-on' }]);
  const mended = { ...file, values: fixPoor(file, GREEN, poor) };
  expect([mended.values.light, poorList(mended, GREEN, light)]).toEqual([{ 'tile-on-fg': '#111111' }, []]);
});

test('danger stands out in Glass over the red of an alarm, for as far as it does without a photo', () => {
  const glas = BUILT_IN.find(({ id }) => id === 'glas')!;
  const file: ThemeFile = { ...glas, format: 2, values: { both: { 'page-photo': 'asset:rood' } } };
  for (const colours of [['#ffdad6'], ['#93000a'], ['#ce8386', '#ea9d6c'], ['#ffffff']]) expect([colours, dangerClear(file, GREEN, () => colours)]).toEqual([colours, true]);
});

test('a photo that own CSS draws behind the page counts with the worst of the files it names; a theme that has one itself goes by that', () => {
  const css = (text: string, version = 2): Partial<ThemeFile> => ({ css: { version, text } });
  const beneath = (text: string, version?: number) => poorList(themed({}, css(text, version)), GREEN, light);
  expect(beneath('::part(page-backdrop) { background-image: url("asset:strand") }')).toEqual([{ mode: 'light', id: 'page-veil' }]);
  // by night the forest is dark enough by itself, but the beach is not
  const night = (text: string) => poorList(themed({ light: { 'page-photo': 'asset:strand' } }, css(text)), GREEN, light);
  expect(night('::part(page-backdrop) { background-image: url("asset:bos") }')).toEqual([]);
  expect(night('::part(page-backdrop)::before { content: ""; background-image: url("asset:bos") } @media (min-width: 600px) { ::part(page-backdrop) { background-image: url("asset:strand") } }')).toEqual([{ mode: 'dark', id: 'page-veil' }]);
  // elsewhere, in a remark, in the first version of own CSS, or as a mask it does not lie there
  for (const text of ['::part(section) { background-image: url("asset:strand") }', '/* ::part(page-backdrop) { background-image: url("asset:strand") } */', '::part(page-backdrop)::before { content: ""; mask-image: url("asset:strand"); background: #000 }']) expect(beneath(text)).toEqual([]);
  expect(beneath('::part(page-backdrop) { background-image: url("asset:strand") }', 1)).toEqual([]);
  // there is no veil of the theme to take away
  const own = themed({}, css('::part(page-backdrop) { background-image: url("asset:strand") }'));
  expect(fixPoor(own, GREEN, poorList(own, GREEN, light))).toEqual({});
  const both = themed({ both: { 'page-photo': 'asset:avondmeer' } }, css('::part(page-backdrop) { background-image: url("asset:strand") }'));
  expect(poorList(both, GREEN, light)).toEqual([]);
});

test('what is said of a veil: that it is too weak, or that no veil is enough; with other places it is one of so many', () => {
  const file = themed({ both: { 'page-photo': 'asset:avondmeer', 'page-veil': '10%' } });
  const veil = { mode: 'light' as const, id: 'page-veil' };
  expect(poorVeil(file, [veil], t)).toBe('De sluier over de foto is te zwak: tekst is slecht te lezen.');
  expect(poorVeil(themed({ both: { 'page-photo': 'asset:avondmeer' } }), [veil], t)).toBe('Ook met 90% is tekst op deze foto niet overal te lezen: de kleuren van dit thema liggen te dicht bij elkaar. Kies andere kleuren of een andere foto.');
  expect(poorVeil(file, [{ mode: 'dark', id: 'tile-on' }, veil], t)).toBeNull();
  expect(poorVeil(file, [], t)).toBeNull();
});

test('where a photo makes the name or the state on a tile that lets it through unreadable, the veil is called too weak or the photo unfit, so somebody hears of it', () => {
  const seeThrough = '::part(tile) { background: transparent }';
  const silent: string[] = [];
  let bad = 0;
  for (const style of BUILT_IN) for (const mode of ['light', 'dark'] as const) for (const ref of Object.keys(LIGHTS)) {
    const tokens = coloursOn(styleOf(style), GREEN, mode);
    const letters = ['--tile-fg', '--tile-state-fg'].map((name) => coloursOf(`var(${name})`, tokens)![0]!);
    const unreadable = (veil: number): boolean => veiledGrounds(LIGHTS[ref]!, tokens, '--page-bg', veil, 16).some((ground) => letters.some((own) => contrastOf(over(own, ground), ground) < 3));
    const veil = Array.from({ length: 91 }, (_, at) => 90 - at).find(unreadable);
    if (veil === undefined) continue;
    bad += 1;
    const said = (values: ThemeValues, text: string): boolean => poorList({ ...style, format: 2, values: { ...style.values, ...values }, css: { version: 2, text } }, GREEN, light).some(({ id }) => id === 'page-veil');
    if (!said({ [mode]: { ...style.values?.[mode], 'page-photo': ref, 'page-veil': `${veil}%` } }, seeThrough)) silent.push(`${style.id} ${mode} ${ref} ${veil}%`);
    if (!said({}, `${seeThrough} ::part(page-backdrop) { background-image: url("${ref}") }`)) silent.push(`${style.id} ${mode} ${ref} css`);
  }
  expect([bad > 10, silent]).toEqual([true, []]);
});

test('a photo that only own CSS draws has no veil: that is not what is said of it, and a number that was left of one mends nothing', () => {
  const css = { css: { version: 2, text: '::part(page-backdrop) { background-image: url("asset:strand") }' } };
  for (const values of [{}, { both: { 'page-veil': '10%' } }] satisfies ThemeValues[]) {
    const file = themed(values, css);
    const poor = poorList(file, GREEN, light);
    expect([poor, canFix(file, poor), fixPoor(file, GREEN, poor)]).toEqual([[{ mode: 'light', id: 'page-veil' }], false, values]);
    expect(poorVeil(file, poor, t)).toBe('De CSS zet een foto achter de pagina. Tekst kan daarop slecht te lezen zijn.');
    expect(poorVeil(file, poor, createTranslate('en'))).toBe('The CSS puts a photo behind the page. Text on it can be hard to read.');
  }
  // with a photo of its own by night, under a veil that is too weak, that is what can be mended; after it the one of the CSS is left
  const half = themed({ dark: { 'page-photo': 'asset:strand', 'page-veil': '10%' } }, css);
  const poor = poorList(half, GREEN, light);
  expect([poor, canFix(half, poor), poorVeil(half, poor, t)]).toEqual([[{ mode: 'dark', id: 'page-veil' }], true, 'De sluier over de foto is te zwak: tekst is slecht te lezen.']);
  const mended = themed(fixPoor(half, GREEN, poor), css);
  const left = poorList(mended, GREEN, light);
  expect([mended.values, left, canFix(mended, left)]).toEqual([{ dark: { 'page-photo': 'asset:strand' } }, [{ mode: 'light', id: 'page-veil' }], false]);
});

test('it can be mended as long as somebody chose the veil, or a colour can change', () => {
  const veil = { mode: 'light' as const, id: 'page-veil' };
  expect(canFix(themed({ both: { 'page-photo': 'asset:avondmeer' }, light: { 'page-veil': '10%' } }), [veil])).toBe(true);
  expect(canFix(themed({ both: { 'page-photo': 'asset:avondmeer' } }), [veil])).toBe(false);
  expect(canFix(themed({}), [{ mode: 'dark', id: 'tile-on' }, veil])).toBe(true);
  expect(canFix(themed({ both: { 'page-veil': '10%' } }), [])).toBe(false);
});

// ----- what follows the house -----

const SKY: LiveValue = { source: 'sky', colours: { night: '#0b1d45', day: '#9fcbee' } };
const byLamp = (slot: string): LiveValue => ({ source: 'lamp', colours: {}, slot });
const nothing: Following = { live: undefined, slots: {}, first: {} };

test('what a value follows in a layer: its own, or that of both as long as light or dark says nothing itself', () => {
  const live: LiveTheme = { both: { 'page-bg': SKY, 'tile-bg': SKY }, dark: { 'page-bg': byLamp('lamp') } };
  expect(followedAt(live, {}, 'both', 'page-bg')).toEqual({ value: SKY, at: 'both' });
  expect(followedAt(live, {}, 'light', 'page-bg')).toEqual({ value: SKY, at: 'both' });
  expect(followedAt(live, {}, 'dark', 'page-bg')).toEqual({ value: byLamp('lamp'), at: 'dark' });
  // a fixed value of light alone goes before what both follow
  expect(followedAt(live, { light: { 'tile-bg': '#ffffff' } }, 'light', 'tile-bg')).toBeNull();
  expect(followedAt(live, { light: { 'tile-bg': '#ffffff' } }, 'both', 'tile-bg')).toEqual({ value: SKY, at: 'both' });
  expect([followedAt(undefined, {}, 'both', 'page-bg'), followedAt(live, {}, 'both', 'constructor')]).toEqual([null, null]);
});

test('a value that follows is put in and taken out; what is not there changes nothing, and nothing left is nothing', () => {
  const seed: LiveTheme = { seed: SKY };
  const one = withFollowed({ ...nothing, live: seed }, 'both', 'page-bg', SKY);
  expect(one.live).toEqual({ seed: SKY, both: { 'page-bg': SKY } });
  expect(withFollowed(one, 'dark', 'page-bg', null)).toBe(one);
  expect(withFollowed(one, 'both', 'page-bg', null).live).toEqual(seed);
  expect(withFollowed(withFollowed(nothing, 'light', 'page-bg', SKY), 'light', 'page-bg', null).live).toBeUndefined();
  expect(nothing).toEqual({ live: undefined, slots: {}, first: {} });
});

test('a place that nothing asks for any more goes, unless the theme had it when it was opened', () => {
  const first = { rail: { deviceId: 'r' } };
  const slots = { ...first, mood: { deviceId: 'm' } };
  const now = withFollowed({ live: undefined, slots: first, first }, 'both', 'page-bg', byLamp('mood'), slots);
  expect(now.slots).toEqual(slots);
  const two = withFollowed(now, 'both', 'tile-bg', byLamp('mood'));
  expect(withFollowed(two, 'both', 'page-bg', null).slots).toEqual(slots);
  expect(withFollowed(now, 'both', 'page-bg', SKY).slots).toEqual(first);
});

test('the place for a device: the one it has, the one that waits for it, or a new one by its name', () => {
  const mood = device({ id: 'm', name: 'Sfeerlamp' });
  const has: Following = { ...nothing, slots: { ambient: { deviceId: 'm' } } };
  expect(placeFor(has, mood, 'other', [], 'device')).toEqual({ slot: 'ambient', slots: has.slots });
  expect(placeFor(nothing, mood, 'ambient', [], 'device')).toEqual({ slot: 'ambient', slots: { ambient: { deviceId: 'm' } } });
  expect(placeFor(nothing, mood, undefined, [], 'device')).toEqual({ slot: 'sfeerlamp', slots: { sfeerlamp: { deviceId: 'm' } } });
  // a place with another lamp stays that of the other lamp, and names that something else has are taken
  const other: Following = { ...nothing, slots: { sfeerlamp: { deviceId: 'x' } } };
  expect(placeFor(other, mood, 'sfeerlamp', [], 'device').slot).toBe('sfeerlamp2');
  expect(placeFor(nothing, mood, undefined, ['sfeerlamp'], 'device').slot).toBe('sfeerlamp2');
  expect(placeFor({ ...nothing, live: { both: { 'page-bg': byLamp('sfeerlamp') } } }, mood, undefined, [], 'device').slot).toBe('sfeerlamp2');
});

test('the limits a value begins with: its own range, in percent where the hub says 0 to 1, or a round number above what it is now', () => {
  expect(limitsFor(cap('target_temperature', { min: 5, max: 30, value: 20 }))).toEqual([5, 30]);
  expect(limitsFor(cap('dim', { min: 0, max: 1, value: 0.4 }))).toEqual([0, 100]);
  expect(limitsFor(cap('measure_humidity', { units: '%', value: 61 }))).toEqual([0, 100]);
  expect(limitsFor(cap('measure_temperature', { units: '°C', value: 11.4 }))).toEqual([0, 20]);
  expect(limitsFor(cap('measure_power', { units: 'W', value: -1800 }))).toEqual([-2000, 0]);
  expect(limitsFor(cap('measure_power', { units: 'W', value: null }))).toEqual([0, 1000]);
  expect(limitsFor(cap('measure_rain', { units: 'mm', value: 0 }))).toEqual([0, 10]);
  expect(limitsFor(cap('measure_x', { min: 3, max: 3, value: 40 }))).toEqual([0, 50]);
});

test('a moment that does not read is named at once: too dark or too light, in light or in dark, only where the value counts', () => {
  const poor = (live: LiveTheme, more: { values?: ThemeValues; bySun?: boolean; layer?: 'both' | 'light' | 'dark'; name?: string } = {}) =>
    poorMoments({ file: { ...base, values: more.values ?? {} }, live, layer: more.layer ?? 'both', name: more.name ?? 'page-bg', seed: GREEN, bySun: more.bySun ?? false });
  const both: LiveTheme = { both: { 'page-bg': SKY } };
  expect(poor(both)).toEqual([{ moment: 'night', mode: 'light', how: 'tooDark' }, { moment: 'day', mode: 'dark', how: 'tooLight' }]);
  expect(poor(both, { layer: 'light' })).toEqual([{ moment: 'night', mode: 'light', how: 'tooDark' }]);
  expect(poor({ light: { 'page-bg': SKY } }, { layer: 'light' })).toEqual([{ moment: 'night', mode: 'light', how: 'tooDark' }]);
  // light has a value of its own, so what both follow is only to be seen in dark
  expect(poor(both, { values: { light: { 'page-bg': '#ffffff' } } })).toEqual([{ moment: 'day', mode: 'dark', how: 'tooLight' }]);
  // light and dark go with the sun: the night is never light and the day never dark
  expect(poor(both, { bySun: true })).toEqual([]);
  expect(poor({ both: { 'page-bg': { source: 'weather', colours: { rain: '#101820' } } } }, { bySun: true })).toEqual([{ moment: 'rain', mode: 'light', how: 'tooDark' }]);
  expect(poor({}, {})).toEqual([]);
});

test('what goes by the same source changes together, so a dark tile with light text at night reads', () => {
  const fg = (night: string): LiveValue => ({ source: 'sky', colours: { night } });
  const poor = (live: LiveTheme, name: string) => poorMoments({ file: base, live, layer: 'light', name, seed: GREEN, bySun: false }).map(({ moment, how }) => `${moment} ${how}`);
  const night: LiveValue = { source: 'sky', colours: { night: '#0b1d45' } };
  const text = { 'tile-fg': fg('#ffffff'), 'tile-state-fg': fg('#ffffff') };
  const dark = { 'tile-bg': night };
  expect(poor({ light: dark }, 'tile-bg')).toEqual(['night tooDark']);
  expect(poor({ light: { ...dark, ...text } }, 'tile-bg')).toEqual([]);
  // the same text by another source does not change with it
  expect(poor({ light: { ...dark, 'tile-fg': { ...text['tile-fg'], source: 'season', colours: { winter: '#ffffff' } } } }, 'tile-bg')).toEqual(['night tooDark']);
  // the text alone is at fault: the ground under it is not blamed
  const wrong: LiveTheme = { light: { 'tile-bg': fg('#f4fbf2'), 'tile-fg': fg('#eeeeee') } };
  expect([poor(wrong, 'tile-bg'), poor(wrong, 'tile-fg')]).toEqual([[], ['night tooLight']]);
});

test('how many values changed counts each once, whether it is fixed or follows', () => {
  const file = (values: ThemeValues): ThemeFile => ({ ...base, values });
  expect(changedCount(file({ both: { 'page-bg': '#ffffff' } }), undefined)).toBe(1);
  expect(changedCount({ ...file({ both: { 'page-bg': '#ffffff' } }), seed: GREEN, css: { version: 2, text: 'mh-tile {}' } }, undefined)).toBe(2);
  expect(changedCount(file({ both: { 'page-bg': '#ffffff' } }), { seed: SKY, both: { 'page-bg': SKY, 'tile-bg': SKY }, dark: { 'page-bg': SKY } })).toBe(3);
});
