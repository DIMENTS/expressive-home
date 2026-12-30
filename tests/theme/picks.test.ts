import { expect, test } from 'vitest';
import { NOTHING_FREE } from '../../src/theme/css/free-places';
import { joinThemes, splitThemes } from '../../src/theme/full-themes';
import type { ThemeFile } from '../../src/theme/look';
import { BUNDLED_LETTERS, ICON_SETS, NEW_LETTERS, NO_PICKS, isPickName, picksOf, withPicks, type PickChange, type Picks, type ShapePick } from '../../src/theme/picks';
import { SHAPE_NAMES } from '../../src/theme/shapes';
import { computeLook, styleOf } from '../../src/theme/styles';
import { minimumApp, parseThemeFile } from '../../src/theme/theme-file';
import { CATALOGUE } from '../../src/theme/values/catalogue';
import { ICONS } from '../../src/ui/icons/icons';
import { NO_CSS, PLAIN_BOX, boxOf } from '../../src/ui/own-css';
import { deepFreeze } from '../helpers/layout';
import { olderTheme } from '../helpers/older-theme';

const theme = (both?: Record<string, string>, more: Partial<ThemeFile> = {}): ThemeFile => deepFreeze({
  format: both ? 2 : 1, id: 't-0123456789abcdef', name: 'Avondlicht', maker: '', base: 'glas', seed: '#3a5ba9', userSeed: false, knobs: { letter: 'serif' }, app: '1.9.0',
  ...(both ? { values: { both } } : {}), ...more,
} satisfies ThemeFile);
const kept = (file: ThemeFile): Record<string, string> | undefined => file.values?.both;

/** Every choice there is, as it is asked for, as it is kept, and as it is read again. */
const CHOICES: readonly [change: PickChange, name: string, text: string, read: Partial<Picks>][] = [
  ...NEW_LETTERS.map((letter): [PickChange, string, string, Partial<Picks>] => [{ letter }, 'pick-letter', letter, { letter }]),
  ...BUNDLED_LETTERS.map((display): [PickChange, string, string, Partial<Picks>] => [{ display }, 'pick-display', display, { display }]),
  ...ICON_SETS.map((icons): [PickChange, string, string, Partial<Picks>] => [{ icons }, 'pick-icons', icons, { icons }]),
  ...SHAPE_NAMES.flatMap((shape): [PickChange, string, string, Partial<Picks>][] => [
    [{ tileShape: { shape } }, 'pick-tile-shape', shape, { tileShape: { shape } }],
    [{ iconOff: { shape } }, 'pick-icon-off', shape, { iconShape: { off: { shape }, on: null } }],
    [{ iconOn: { shape } }, 'pick-icon-on', shape, { iconShape: { off: null, on: { shape } } }],
  ]),
  [{ tileShape: { file: 'asset:wolk' } }, 'pick-tile-shape', 'asset:wolk', { tileShape: { file: 'asset:wolk' } }],
  [{ tileShape: { file: 'asset:wolk', room: [12, 0, 8, 25] } }, 'pick-tile-shape', 'asset:wolk 12 0 8 25', { tileShape: { file: 'asset:wolk', room: [12, 0, 8, 25] } }],
  [{ iconOff: { file: 'asset:ster-2' } }, 'pick-icon-off', 'asset:ster-2', { iconShape: { off: { file: 'asset:ster-2' }, on: null } }],
  [{ iconOn: { file: 'asset:ster-2' } }, 'pick-icon-on', 'asset:ster-2', { iconShape: { off: null, on: { file: 'asset:ster-2' } } }],
  [{ motion: 'calm' }, 'pick-motion', 'calm', { motion: 'calm' }],
  [{ motion: 'none' }, 'pick-motion', 'none', { motion: 'none' }],
  ...[[0, 0], [100, 100], [62, 35]].map(([bounce, damping]): [PickChange, string, string, Partial<Picks>] => [
    { motion: { bounce: bounce!, damping: damping! } }, 'pick-motion', `spring ${bounce} ${damping}`, { motion: { bounce: bounce!, damping: damping! } }]),
  [{ living: true }, 'pick-living', 'on', { living: true }],
  [{ iconFile: { icon: 'lock_open', ref: { file: 'asset:slotje', colours: false } } }, 'icon-file-lock-open', 'asset:slotje', { iconFiles: { lock_open: { file: 'asset:slotje', colours: false } } }],
  [{ iconFile: { icon: 'lightbulb', ref: { file: 'asset:lamp', colours: true } } }, 'icon-file-lightbulb', 'asset:lamp colours', { iconFiles: { lightbulb: { file: 'asset:lamp', colours: true } } }],
];

/** The same choice, taken back. */
const back = (change: PickChange): PickChange => (change.iconFile ? { iconFile: { icon: change.iconFile.icon, ref: null } } : Object.fromEntries(Object.keys(change).map((key) => [key, null])));

const ALL: PickChange[] = [
  { letter: 'mono', display: 'classic', icons: 'lucide', tileShape: { file: 'asset:wolk', room: [10, 11, 12, 13] }, iconOff: { shape: 'square' }, iconOn: { file: 'asset:ster-2' }, motion: { bounce: 80, damping: 20 }, living: true },
  { iconFile: { icon: 'lock_open', ref: { file: 'asset:slotje', colours: false } } }, { iconFile: { icon: 'lightbulb', ref: { file: 'asset:lamp', colours: true } } },
];
const withAll = (file: ThemeFile): ThemeFile => ALL.reduce<ThemeFile>(withPicks, file);

test('a theme that chose nothing has no choices, and one of an older version neither', () => {
  expect(picksOf(theme())).toEqual(NO_PICKS);
  expect(picksOf(theme({ 'tile-radius': '4px' }))).toEqual(NO_PICKS);
  expect(NO_PICKS).toEqual({ letter: null, display: null, icons: null, tileShape: null, iconShape: { off: null, on: null }, motion: null, living: false, iconFiles: {} });
});

test('every choice is kept as a value of the theme and read again as what it was; taking it back leaves nothing behind', () => {
  const plain = theme();
  for (const [change, name, text, read] of CHOICES) {
    const chosen = deepFreeze(withPicks(plain, change));
    expect([name, chosen.format, chosen.values]).toEqual([name, 2, { both: { [name]: text } }]);
    expect([name, text, picksOf(chosen)]).toEqual([name, text, { ...NO_PICKS, ...read }]);
    expect(parseThemeFile(JSON.parse(JSON.stringify(chosen)))).toEqual({ ok: true, file: chosen, dropped: [] });
    expect(withPicks(chosen, back(change))).toEqual(plain);
  }
});

test('one choice leaves the others, and the values of a theme, as they are', () => {
  const own = theme({ 'tile-radius': '4px' }, { values: { both: { 'tile-radius': '4px' }, dark: { 'page-bg': '#000000' } } });
  const all = withAll(own);
  expect(all.values?.dark).toEqual({ 'page-bg': '#000000' });
  expect(picksOf(all)).toEqual({
    letter: 'mono', display: 'classic', icons: 'lucide', tileShape: { file: 'asset:wolk', room: [10, 11, 12, 13] }, iconShape: { off: { shape: 'square' }, on: { file: 'asset:ster-2' } },
    motion: { bounce: 80, damping: 20 }, living: true, iconFiles: { lock_open: { file: 'asset:slotje', colours: false }, lightbulb: { file: 'asset:lamp', colours: true } },
  });
  const without = withPicks(all, { letter: null, icons: 'tabler' });
  expect(picksOf(without)).toEqual({ ...picksOf(all), letter: null, icons: 'tabler' });
  expect(kept(without)?.['tile-radius']).toBe('4px');
  expect([...ALL.map(back)].reduce<ThemeFile>(withPicks, all)).toEqual(own);
});

test('without its last value a theme is one of format 1 again, unless it is the empty base or has CSS', () => {
  const empty = theme(undefined, { format: 2, base: 'leeg' });
  expect(withPicks(withPicks(empty, { letter: 'mono' }), { letter: null })).toEqual(empty);
  const styled = theme(undefined, { format: 2, css: { version: 1, text: '::part(tile) { color: red }' } });
  expect(withPicks(withPicks(styled, { letter: 'mono' }), { letter: null })).toEqual(styled);
});

test('a change that changes nothing gives the same theme', () => {
  const plain = theme();
  expect(withPicks(plain, {})).toBe(plain);
  expect(withPicks(plain, { letter: null, iconFile: { icon: 'lock', ref: null } })).toBe(plain);
  const chosen = withPicks(plain, { letter: 'mono' });
  expect(withPicks(chosen, { letter: 'mono' })).toBe(chosen);
});

test('a spring is kept in whole steps from 0 to 100, and the room of a shape in whole percents', () => {
  expect(kept(withPicks(theme(), { motion: { bounce: 41.6, damping: 130 } }))).toEqual({ 'pick-motion': 'spring 42 100' });
  expect(kept(withPicks(theme(), { tileShape: { file: 'asset:wolk', room: [10.4, 0, 9.6, 3] } }))).toEqual({ 'pick-tile-shape': 'asset:wolk 10 0 10 3' });
});

test('what a choice cannot be is never kept', () => {
  const wrong = [
    { letter: 'comic' }, { letter: 'sans' }, { display: 'comic' }, { icons: 'material' }, { tileShape: { shape: 'cube' } }, { tileShape: { file: 'wolk' } }, { iconOn: { file: 'asset:a/b' } },
    { tileShape: { file: 'asset:wolk', room: [90, 0, 90, 0] } }, { motion: 'wild' }, { motion: { bounce: Number.NaN, damping: 5 } }, { iconFile: { icon: 'lock', ref: { file: 'https://x', colours: false } } },
    { iconFile: { icon: 'not an icon', ref: { file: 'asset:x', colours: false } } },
  ] as unknown as PickChange[];
  const plain = theme();
  for (const change of wrong) expect([change, withPicks(plain, change)]).toEqual([change, plain]);
  const chosen = withPicks(plain, { letter: 'mono' });
  expect(withPicks(chosen, { letter: 'comic' } as unknown as PickChange)).toBe(chosen);
});

test('what cannot be read does not count, and keeps nothing else from counting', () => {
  const good = { 'pick-letter': 'mono', 'pick-icon-on': 'heart', 'icon-file-lamp': 'asset:lamp' };
  const wrong: Record<string, string>[] = [
    { 'pick-letter': 'comic' }, { 'pick-letter': 'sans' }, { 'pick-letter': 'constructor' }, { 'pick-display': 'Mono' }, { 'pick-icons': 'feather' }, { 'pick-icons': 'material' },
    ...['cube', 'toString', 'asset:a/b', 'asset:', 'asset:Wolk', 'asset:wolk 1 2 3', 'asset:wolk 1 2 3 4 5', 'asset:wolk 90 0 90 0', 'asset:wolk 0 50 0 50', 'asset:wolk -1 0 0 0', 'asset:wolk 1.5 0 0 0', 'asset:wolk 1% 0 0 0', 'heart 1 2 3 4', 'url(x)']
      .map((text) => ({ 'pick-tile-shape': text })),
    ...['cube', 'asset:a/b', 'asset:wolk 1 2 3 4'].map((text) => ({ 'pick-icon-off': text })),
    ...['bouncy', 'spring', 'spring 200 5', 'spring 5 200', 'spring 5', 'spring 5 5 5', 'spring -1 5', 'spring 1.5 5', 'spring 05 5', 'calm none'].map((text) => ({ 'pick-motion': text })),
    ...['lamp', 'asset:a/b', 'asset:lamp colors', 'asset:lamp colours colours', 'colours'].map((text) => ({ 'icon-file-door': text })),
    ...['off', 'true', 'ON', 'yes', 'on on', ''].map((text) => ({ 'pick-living': text })),
    { 'icon-file-': 'asset:lamp' }, { 'pick-later': 'x' },
  ];
  const read = picksOf(theme(good));
  expect(read).toEqual({ ...NO_PICKS, letter: 'mono', iconShape: { off: null, on: { shape: 'heart' } }, iconFiles: { lamp: { file: 'asset:lamp', colours: false } } });
  for (const one of wrong) {
    expect([one, picksOf(theme(one))]).toEqual([one, NO_PICKS]);
    const { 'pick-letter': letter, ...rest } = one;
    expect([one, picksOf(theme({ ...good, ...one }))]).toEqual([one, letter === undefined ? read : { ...read, letter: null }]);
    expect(Object.keys(rest).length + (letter === undefined ? 0 : 1)).toBe(1);
  }
});

test('spaces around and between do not matter', () => {
  expect(picksOf(theme({ 'pick-motion': ' spring  10   20 ', 'pick-tile-shape': ' asset:wolk  1 2  3 4', 'pick-letter': 'mono ' })))
    .toEqual({ ...NO_PICKS, letter: 'mono', tileShape: { file: 'asset:wolk', room: [1, 2, 3, 4] }, motion: { bounce: 10, damping: 20 } });
});

test('a choice is for light and dark alike: in the layer of one of them it does nothing', () => {
  const both = { 'pick-letter': 'mono', 'pick-icon-off': 'heart', 'icon-file-lamp': 'asset:lamp' };
  for (const layer of ['light', 'dark'] as const) {
    const file = theme(undefined, { format: 2, values: { [layer]: both } });
    expect(picksOf(file)).toEqual(NO_PICKS);
    expect(withPicks(file, { letter: null })).toBe(file);
    expect(withPicks(file, { letter: 'classic' }).values).toEqual({ [layer]: both, both: { 'pick-letter': 'classic' } });
  }
});

test('icons that move are a choice that is there or not', () => {
  const on = withPicks(theme(), { living: true });
  expect([kept(on), on.format, minimumApp(on)]).toEqual([{ 'pick-living': 'on' }, 2, '1.9.0']);
  expect(NO_PICKS.living).toBe(false);
  // off is that nothing is kept of it
  for (const living of [false, null]) expect(withPicks(on, { living })).toEqual(theme());
  expect(withPicks(theme(), { living: false })).toEqual(theme());
  expect(withPicks(on, { living: true })).toBe(on);
});

test('icons that move change no value of the dashboard and leave every place to the dashboard itself', () => {
  const file = theme({ 'pick-living': 'on' });
  const shown = { seed: '#3a5ba9', density: 'comfortable', mode: 'light' } as const;
  expect(computeLook(styleOf(file), shown, false)).toEqual(computeLook(styleOf(theme()), shown, false));
  expect(boxOf(NO_CSS, new Map(), 'c', PLAIN_BOX, false, picksOf(file).tileShape).free).toEqual(NOTHING_FREE);
});

test('every icon of the dashboard can have a file of its own, and is told from every other', () => {
  const names = Object.keys(ICONS);
  const all = names.reduce<ThemeFile>((file, icon) => withPicks(file, { iconFile: { icon, ref: { file: 'asset:a', colours: false } } }), theme());
  const read = parseThemeFile(JSON.parse(JSON.stringify(all)));
  expect(read).toEqual({ ok: true, file: all, dropped: [] });
  expect(Object.keys(picksOf(all).iconFiles)).toEqual(names);
});

test('the names of choices are told from those of values', () => {
  for (const name of ['pick-letter', 'pick-display', 'pick-icons', 'pick-tile-shape', 'pick-icon-off', 'pick-icon-on', 'pick-motion', 'pick-living', 'pick-of-later', 'icon-file-lock-open']) expect([name, isPickName(name)]).toEqual([name, true]);
  for (const name of ['pick', 'pick-', 'icon-file', 'icon-file-', 'icon-s', 'font-family', 'font-display', 'tile-pick-x', 'toString']) expect([name, isPickName(name)]).toEqual([name, false]);
  expect(CATALOGUE.filter(({ name }) => isPickName(name))).toEqual([]);
  expect(CATALOGUE.filter(({ name }) => name.startsWith('pick-'))).not.toEqual([]);
});

test('a page or a hub of 1.8.1 keeps every choice, whatever it does with the theme', () => {
  const chosen = withAll(theme({ 'tile-radius': '4px', 'font-family': 'asset:retro-letter', 'font-display': 'asset:krul', 'easing-spatial': 'linear(0,1.2 40%,1)' }, { knobs: { letter: 'serif', roundness: 'square' } }));
  const picks = picksOf(chosen);
  expect(picks).not.toEqual(NO_PICKS);
  const uses: [string, (file: ThemeFile) => ThemeFile][] = [
    ['only read', (file) => file],
    ['another name', (file) => ({ ...file, name: 'Ochtendlicht' })],
    ['another colour and base', (file) => ({ ...file, seed: '#a6422a', userSeed: true, base: 'helder' })],
    ['a copy with other knobs', (file) => ({ ...file, id: 't-fedcba9876543210', name: 'Mijn thema', maker: '', knobs: { ...file.knobs, letter: 'system' }, app: '1.8.1' })],
  ];
  for (const [what, use] of uses) {
    const after = olderTheme(chosen, use);
    expect([what, picksOf(after)]).toEqual([what, picks]);
    expect([what, after]).toEqual([what, { ...use(chosen) }]);
    // and what it wrote is read again by this version
    const { shadows, full } = splitThemes([after]);
    expect([what, picksOf(joinThemes(shadows, full)[0]!)]).toEqual([what, picks]);
  }
  for (const [change, name, , read] of CHOICES) expect([name, picksOf(olderTheme(withPicks(theme(), change)))]).toEqual([name, { ...NO_PICKS, ...read }]);
});

test('a version of 1.8.1 does drop a choice that is not a value', () => {
  const later = { ...theme({ 'pick-letter': 'mono' }), knobs: { letter: 'mono' }, iconFiles: { lamp: 'asset:lamp' } } as unknown as ThemeFile;
  expect(olderTheme(later)).toEqual(theme({ 'pick-letter': 'mono' }, { knobs: {} }));
});

const SHAPE: ShapePick = { shape: 'heart' };
test('what is read of a theme can be given to another one', () => {
  const { iconShape, iconFiles: _files, ...rest } = picksOf(withPicks(withAll(theme()), { iconOn: SHAPE }));
  const copy = withPicks(theme(undefined, { base: 'rustig' }), { ...rest, iconOff: iconShape.off, iconOn: iconShape.on });
  expect(picksOf(copy)).toEqual({ ...rest, iconShape, iconFiles: {} });
});
