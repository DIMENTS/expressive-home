import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createFileLookup } from '../../src/files/resolve';
import * as sanitize from '../../src/theme/css/sanitize';
import { NOTHING_FREE } from '../../src/theme/css/free-places';
import { KIND_STATES } from '../../src/theme/css/parts';
import { textHash } from '../../src/theme/css/text-hash';
import type { ThemeFile } from '../../src/theme/look';
import { NO_CSS, PLAIN_BOX, boxOf, coloursKey, ownCss, reachesBars } from '../../src/ui/own-css';
import { styleOf } from '../../src/theme/styles';
import { fakeFiles } from '../helpers/files';

vi.mock('../../src/theme/css/sanitize', { spy: true });

const theme = (id: string, text: string, version = 1): ThemeFile => ({ format: 2, id, name: id, maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.4.0', css: { version, text } });
const house = theme('t-0000000000000001', '::part(tile) { box-shadow: 0 0 4px #3f3; color: #fff } ::part(rest-clock) { color: #3f3 }');
const board = theme('t-0000000000000002', '::part(section) { color: #ff0 } ::part(rest) { color: #f00 }');
const base = { shown: house, resting: house, cssFrom: { [house.id]: 'house' as const, [board.id]: 'other' as const }, allowed: () => false, role: 'edit' as const, off: false };

test('the house’s own CSS uses the wide list, on the dashboard and on the rest screen', () => {
  const out = ownCss(base);
  expect(out.dashboard).toContain('box-shadow:0 0 4px #3f3');
  expect(out.rest).toBe('mh-app::part(rest-clock){color:#3f3}');
});

test('a dashboard theme sets the dashboard, never the rest screen, which follows the device and the house', () => {
  const out = ownCss({ ...base, shown: board });
  expect(out.dashboard).toBe('mh-app::part(section){color:#ff0}');
  expect(out.rest).toBe('mh-app::part(rest-clock){color:#3f3}');
});

test('someone else’s CSS uses the narrow list until this device allowed exactly that text, and only a device that may edit can', () => {
  const other = { ...base, cssFrom: { [house.id]: 'other' as const } };
  expect(ownCss(other).dashboard).toBe('mh-app::part(tile){color:#fff}');
  expect(ownCss({ ...other, allowed: (id, text) => id === house.id && text === house.css!.text }).dashboard).toContain('box-shadow');
  expect(ownCss({ ...other, role: 'use', allowed: () => true }).dashboard).toBe('mh-app::part(tile){color:#fff}');
  expect(ownCss({ ...other, role: 'own', allowed: () => true }).dashboard).toContain('box-shadow');
});

test('no CSS when it is off (#veilig, Helder), and none for a theme without CSS', () => {
  expect(ownCss({ ...base, off: true })).toEqual(NO_CSS);
  expect(ownCss({ ...base, shown: { ...house, css: undefined }, resting: { ...house, css: undefined } })).toEqual(NO_CSS);
});

test('keyframes of two themes never meet', () => {
  const moving = (id: string) => theme(id, '@keyframes glow { to { color: #fff } } ::part(tile) { animation: glow 1s }');
  const a = ownCss({ ...base, shown: moving('t-00000000000000aa'), cssFrom: { 't-00000000000000aa': 'house' } }).dashboard;
  const b = ownCss({ ...base, shown: moving('t-00000000000000bb'), cssFrom: { 't-00000000000000bb': 'house' } }).dashboard;
  expect(a.match(/@keyframes (\S+)\{/)![1]).not.toBe(b.match(/@keyframes (\S+)\{/)![1]);
});

test('the same text in two versions is read once for each, and never shares what was read', () => {
  const id = 't-00000000000000cc';
  const read = vi.mocked(sanitize.sanitizeCss);
  read.mockClear();
  const show = (version: number) => {
    const file = theme(id, '::part(tile) { color: #abcdef }', version);
    return ownCss({ ...base, shown: file, resting: file, cssFrom: { [id]: 'house' } });
  };
  for (const version of [1, 2, 1, 2]) show(version);
  expect(read.mock.calls.map(([, options]) => options.version)).toEqual([1, 2]);
});

test('what this device allowed is asked for the text and the version of the theme', () => {
  const other = { ...base, shown: theme(house.id, house.css!.text, 2), cssFrom: { [house.id]: 'other' as const } };
  const allowed = vi.fn((_id: string, _text: string, version: number) => version === 1);
  expect(ownCss({ ...other, allowed }).dashboard).toBe('mh-app::part(tile){color:#fff}');
  expect(allowed.mock.calls[0]).toEqual([house.id, house.css!.text, 2]);
  expect(ownCss({ ...other, allowed: (_id, _text, version) => version === 2 }).dashboard).toContain('box-shadow');
});

// ----- the inside of a free place, from version 2 on -----

const glass = theme('t-0000000000000003', '::part(tile-backdrop kind-light) { backdrop-filter: blur(8px) } ::part(section-title) { scale: 2 } ::part(rest-clock) { filter: blur(1px) }', 2);
const turned = theme('t-0000000000000004', '::part(tile-icon) { rotate: 3deg } ::part(rest-clock) { rotate: 3deg; backdrop-filter: blur(2px) }', 2);
const later = { ...base, shown: glass, resting: turned, cssFrom: { [glass.id]: 'house' as const, [turned.id]: 'house' as const } };

test('what is free, its effects and what takes their place: of the dashboard from the theme it shows, of the rest screen from the device and the house', () => {
  const out = ownCss(later);
  expect(out.free).toEqual({ tile: ['light'], section: true, hero: false, page: false, rest: true, popup: false });
  expect(out.effects.dashboard).toBe('mh-app::part(tile-backdrop kind-light free){-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}');
  expect(out.effects.rest).toBe('mh-app::part(rest-clock free){-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px)}');
  expect(out.plain.dashboard).toBe('mh-app::part(tile-backdrop kind-light free){background:var(--_bg,var(--tile-bg))}');
  expect(out.plain.rest).toBe('mh-app::part(rest-clock free){background:var(--rest-bg)}');
  // the rest screen of the theme that is shown says nothing, nor the dashboard of the one that is at rest
  expect(ownCss({ ...later, resting: house }).free.rest).toBe(false);
  expect(ownCss({ ...later, shown: house, resting: glass }).free).toEqual({ ...NOTHING_FREE, rest: true });
});

test('no place is free where own CSS is off, for the CSS of someone else that was not allowed, and on a device that only uses', () => {
  expect(ownCss({ ...later, off: true })).toEqual(NO_CSS);
  const other = { ...later, resting: glass, cssFrom: { [glass.id]: 'other' as const } };
  const nothing = { free: NOTHING_FREE, effects: NO_CSS.effects, plain: NO_CSS.plain, heavy: false };
  expect(ownCss(other)).toMatchObject(nothing);
  expect(ownCss({ ...other, role: 'use', allowed: () => true })).toMatchObject(nothing);
  expect(ownCss({ ...other, allowed: () => true }).free).toMatchObject({ tile: ['light'], section: true, rest: true });
});

test('the version is that of the theme that is shown, and without its CSS there is none and no key', () => {
  expect(ownCss(base).version).toBe(1);
  expect(ownCss(later).version).toBe(2);
  expect(ownCss({ ...later, shown: { ...glass, css: undefined } })).toMatchObject({ version: 0, key: '', house: false, heavy: false, free: { ...NOTHING_FREE, rest: true } });
  expect(NO_CSS).toMatchObject({ dashboard: '', rest: '', version: 0, key: '', house: false, heavy: false });
});

test('the key stays with the same CSS and is another one for another theme, text, version, or right to use it', () => {
  const key = (file: ThemeFile, more: Partial<Parameters<typeof ownCss>[0]> = {}) => ownCss({ ...later, shown: file, cssFrom: { [glass.id]: 'house', [house.id]: 'house' }, ...more }).key;
  const keys = [
    key(glass), key({ ...glass, id: house.id }), key({ ...glass, css: { version: 2, text: `${glass.css!.text} ` } }), key({ ...glass, css: { version: 3, text: glass.css!.text } }),
    // of someone else: before it was allowed, and after
    key(glass, { cssFrom: {} }), key(glass, { cssFrom: {}, allowed: () => true }),
  ];
  expect(new Set(keys).size).toBe(keys.length);
  for (const own of keys) expect(own).toMatch(/^[a-z0-9]{4,16}$/);
  expect(key({ ...glass, name: 'Other', knobs: {} })).toBe(keys[0]);
  // the theme of the rest screen is not measured
  expect(key(glass, { resting: house })).toBe(keys[0]);
});

test('the colours have a short name: the same for the same look, and another one for another value, knob, base colour, or light and dark', () => {
  const look = (more: Partial<ThemeFile> = {}) => styleOf({ ...glass, ...more });
  const names = [
    coloursKey(look(), '#3b6939', 'light'), coloursKey(look(), '#3b6939', 'dark'), coloursKey(look(), '#a6422a', 'light'), coloursKey(look({ base: 'glas' }), '#3b6939', 'light'),
    coloursKey(look({ knobs: { contrast: 'high' } }), '#3b6939', 'light'), coloursKey(look({ values: { both: { 'tile-fg': '#111111' } } }), '#3b6939', 'light'), coloursKey(look({ values: { dark: { 'tile-fg': '#111111' } } }), '#3b6939', 'light'),
  ];
  expect(new Set(names).size).toBe(names.length);
  for (const name of names) expect(name).toMatch(/^[a-z0-9]{4,16}$/);
  // what the theme is called and its CSS say nothing of its colours
  expect(coloursKey(look({ name: 'Other', css: undefined }), '#3b6939', 'light')).toBe(names[0]);
});

test('photos behind the texts are part of the colours; without one the name is that of before, so what a device measured still holds', () => {
  const style = styleOf(glass);
  const before = textHash(`${textHash(JSON.stringify(style))} #3b6939 dark`);
  expect([coloursKey(style, '#3b6939', 'dark'), coloursKey(style, '#3b6939', 'dark', '')]).toEqual([before, before]);
  const names = [before, coloursKey(style, '#3b6939', 'dark', 'a1 40'), coloursKey(style, '#3b6939', 'dark', 'a1 44')];
  expect(new Set(names).size).toBe(3);
  for (const name of names) expect(name).toMatch(/^[a-z0-9]{4,16}$/);
});

test('CSS of the house is its own; someone else’s stays that once it was allowed, but not where it was written on this page', () => {
  expect(ownCss(later).house).toBe(true);
  const other = { ...later, cssFrom: {}, allowed: () => true };
  expect(ownCss(other).house).toBe(false);
  expect(ownCss({ ...other, written: (id, text) => id === glass.id && text === glass.css!.text }).house).toBe(true);
  // written here says whose it is, and allows nothing
  expect(ownCss({ ...other, allowed: () => false, written: () => true }).free).toMatchObject({ tile: [], section: false });
});

test('only filters, glass and what keeps moving on the dashboard are worth measuring', () => {
  const heavy = (text: string, version = 2) => { const file = theme(glass.id, text, version); return ownCss({ ...later, shown: file, resting: file }).heavy; };
  expect(heavy('::part(tile-icon) { rotate: 3deg }')).toBe(false);
  expect(heavy('::part(tile-icon) { filter: blur(1px) }')).toBe(true);
  expect(heavy('::part(tile-backdrop) { backdrop-filter: blur(1px) }')).toBe(true);
  expect(heavy('@keyframes turn { to { rotate: 1turn } } ::part(tile-icon) { animation: turn 4s infinite }')).toBe(true);
  expect(heavy('@keyframes turn { to { rotate: 1turn } } ::part(tile-icon) { animation: turn 1s }')).toBe(false);
  expect(heavy('::part(rest-clock) { filter: blur(1px) }')).toBe(false);
  // in version 1 all of it stays in the one sheet, as before
  expect(heavy('@keyframes glow { to { color: #fff } } ::part(tile) { animation: glow 4s infinite }', 1)).toBe(false);
});

// ----- a device that draws sparingly -----

const glows = '@keyframes glow { to { color: #fff } } ::part(tile) { animation: glow 4s infinite; box-shadow: 0 0 4px #3f3 } ::part(rest-clock) { animation: glow 4s infinite; color: #3f3 }';

test('CSS of version 1 is read without what moves by itself, on the dashboard and on the rest screen, and with nothing else gone', () => {
  const file = theme(house.id, glows);
  const input = { ...base, shown: file, resting: file };
  const [plain, calm] = [ownCss(input), ownCss({ ...input, calm: true })];
  expect([plain.dashboard, plain.rest].map((sheet) => sheet.includes('animation'))).toEqual([true, true]);
  expect([calm.dashboard, calm.rest]).toEqual(['mh-app::part(tile){box-shadow:0 0 4px #3f3}', 'mh-app::part(rest-clock){color:#3f3}']);
  // it is the same CSS, so what this device measured of it still counts
  expect({ ...calm, dashboard: '', rest: '' }).toEqual({ ...plain, dashboard: '', rest: '' });
  expect(ownCss({ ...input, calm: false })).toEqual(plain);
  expect(ownCss(input)).toEqual(plain);
});

test('CSS of version 2 is read once for both: what is left out there has a sheet of its own', () => {
  const read = vi.mocked(sanitize.sanitizeCss);
  const plain = ownCss(later);
  read.mockClear();
  expect(ownCss({ ...later, calm: true })).toEqual(plain);
  expect(read).not.toHaveBeenCalled();
});

test('the tiles hear that the device draws sparingly, and measure anew where that changes what they draw', () => {
  const css = ownCss(later);
  const none = new Map();
  const before = boxOf(css, none, 'c', PLAIN_BOX, false);
  expect(before).toMatchObject({ calm: false, cssKey: css.key });
  const calm = boxOf(css, none, 'c', before, true);
  expect(calm).toEqual({ ...before, calm: true, cssKey: calm.cssKey });
  expect(calm.cssKey).not.toBe(before.cssKey);
  expect(calm.cssKey).not.toContain(' ');
  expect(boxOf(css, none, 'c', calm, true)).toBe(calm);
  // back again it is what it was: what was found then holds again
  expect(boxOf(css, none, 'c', calm, false)).toEqual(before);
  // without effects on the dashboard it draws the same, so nothing has to be measured
  const still = ownCss({ ...later, shown: turned, resting: glass });
  expect([boxOf(still, none, 'c', PLAIN_BOX, false).cssKey, boxOf(still, none, 'c', PLAIN_BOX, true).cssKey]).toEqual([still.key, still.key]);
  // and without own CSS they hear only that
  expect(boxOf(NO_CSS, none, '', PLAIN_BOX, true)).toEqual({ ...PLAIN_BOX, calm: true });
  expect(boxOf(NO_CSS, none, '', PLAIN_BOX, false)).toBe(PLAIN_BOX);
});

test('a shape for tiles makes every kind of tile one that is drawn from the inside, and says so in the key, also without own CSS', () => {
  const none = new Map();
  const cookie = { shape: 'cookie-12' as const };
  const own = { file: 'asset:zon', room: [20, 20, 20, 20] as const };
  const shaped = boxOf(NO_CSS, none, 'c', PLAIN_BOX, false, cookie);
  expect(shaped).toEqual({ ...PLAIN_BOX, free: { ...NOTHING_FREE, tile: 'all' }, cssKey: shaped.cssKey });
  expect(boxOf(NO_CSS, none, 'c', shaped, false, { ...cookie })).toBe(shaped);
  // another shape lays a tile out in another way, and so does a drawing with other room in it
  const keyOf = (shape: Parameters<typeof boxOf>[5], css = NO_CSS, calm = false): string => boxOf(css, none, 'c', PLAIN_BOX, calm, shape).cssKey;
  const keys = [cookie, { shape: 'pill' as const }, own, { ...own, room: [30, 20, 20, 20] as const }].map((shape) => keyOf(shape));
  expect([new Set(keys).size, ...keys.filter((key) => key === '' || key.includes(' '))]).toEqual([4]);
  // with own CSS both count, of a version that draws no inside itself as well: its letters can need more room
  const [first, second] = [ownCss(base), ownCss(later)];
  expect(new Set([keyOf(cookie), keyOf(cookie, first), keyOf(cookie, second), keyOf(cookie, second, true), keyOf(null, second), keyOf(null, second, true)]).size).toBe(6);
  // drawn sparingly it keeps its shape
  expect(boxOf(NO_CSS, none, 'c', PLAIN_BOX, true, cookie)).toEqual({ ...shaped, calm: true });
  // and without a shape it is what it was
  for (const css of [NO_CSS, first, second]) expect(boxOf(css, none, 'c', PLAIN_BOX, false, null)).toEqual(boxOf(css, none, 'c', PLAIN_BOX, false));
  expect(boxOf(NO_CSS, none, '', PLAIN_BOX, false, null)).toBe(PLAIN_BOX);
});

test('a shape beside own CSS draws every kind anew but a camera, unless that CSS draws one itself: nothing is cut off its picture', () => {
  const freed = (text: string, version = 2) => boxOf(ownCss({ ...later, shown: theme(glass.id, text, version) }), new Map(), 'c', PLAIN_BOX, false, { shape: 'cookie-12' }).free.tile;
  for (const text of ['::part(tile) { color: #123456 }', '::part(tile-icon kind-light) { rotate: 3deg }']) {
    expect([text, freed(text)]).toEqual([text, KIND_STATES.map((name) => name.slice('kind-'.length)).filter((kind) => kind !== 'camera')]);
  }
  for (const text of ['::part(tile-icon) { rotate: 3deg }', '::part(camera-frame) { margin: 8px }', '::part(tile-backdrop kind-camera) { color: #123456 } ::part(tile-icon kind-light) { rotate: 3deg }']) expect([text, freed(text)]).toEqual([text, 'all']);
  // what version 1 has draws no inside, which a camera knows by itself
  expect(freed('::part(tile) { color: #123456 }', 1)).toBe('all');
});

test('a kind whose words do not fit the shape is remembered under that shape', () => {
  const [cookie, pill] = [{ shape: 'cookie-12' as const }, { shape: 'pill' as const }];
  const { cssKey } = boxOf(NO_CSS, new Map(), 'c', PLAIN_BOX, false, cookie);
  const key = `${cssKey} compact light 1x1`;
  const found = new Map([[key, { kind: 'light', found: 'outside' as const }]]);
  expect(boxOf(NO_CSS, found, 'c', PLAIN_BOX, false, cookie).fell).toEqual(new Set([key]));
  expect(boxOf(NO_CSS, found, 'c', PLAIN_BOX, false, pill).fell.size).toBe(0);
});

test('whether anything keeps moving, on the dashboard or on the rest screen: only that is to stand still at night and in an alarm', () => {
  const moves = (text: string, version = 2, calm = false) => { const file = theme(glass.id, `@keyframes turn { to { rotate: 1turn } } @keyframes glow { to { color: #fff } } ${text}`, version); return ownCss({ ...later, shown: file, resting: file, calm }).moves; };
  expect(NO_CSS.moves).toBe(false);
  expect(moves('::part(tile-icon) { rotate: 3deg; filter: blur(1px) }')).toBe(false);
  expect(moves('::part(tile-icon) { animation: turn 4s infinite }')).toBe(true);
  expect(moves('::part(tile-icon) { animation: turn 4s infinite }', 2, true)).toBe(true);
  expect(moves('::part(rest-clock) { animation: turn 4s infinite }')).toBe(true);
  // what is over soon goes on: at night, too, something that comes in has to come
  expect(moves('::part(tile-head) { animation: glow 1s both } ::part(tile-icon) { animation: turn 5s }')).toBe(false);
  // what version 1 moves follows nothing, as before
  expect(moves('::part(tile) { animation: glow 4s infinite }', 1)).toBe(false);
});

// ----- the files of the house in it, from version 2 on -----

describe('CSS that names a file', () => {
  const HOME = 'http://192.0.2.1:8790';
  beforeEach(() => { vi.stubGlobal('document', { baseURI: `${HOME}/dashboard/index.html#board` }); });
  afterEach(() => { vi.unstubAllGlobals(); });

  const id = 't-0000000000000005';
  const sunny = theme(id, '::part(section-backdrop) { background-image: url("asset:zonnestraal") } ::part(rest-backdrop) { background-image: url("asset:avond") }', 2);
  const show = (files: ReturnType<typeof fakeFiles> | null, file = sunny, more: Partial<Parameters<typeof ownCss>[0]> = {}) => (
    ownCss({ ...base, shown: file, resting: file, cssFrom: { [id]: 'house' }, here: () => true, ...(files ? { files: createFileLookup(files) } : {}), ...more }));
  const urls = (css: ReturnType<typeof ownCss>) => [...`${css.dashboard}${css.rest}`.matchAll(/url\("([^"]*)"\)/g)].map((match) => match[1]);

  test('it says which file lies at which address, only of those that are shown', () => {
    const files = fakeFiles([{ name: 'zonnestraal', id: '0a' }]);
    expect(show(files).pictures).toEqual([{ name: 'zonnestraal', address: `${HOME}/api/file/0a` }]);
    expect(show(null).pictures).toEqual([]);
    expect(show(files, sunny, { off: true }).pictures).toEqual([]);
  });

  test('its address is written out in full, on the dashboard and on the rest screen', () => {
    const files = fakeFiles([{ name: 'zonnestraal', id: '0a' }, { name: 'nacht', aliases: ['avond'], id: '0b' }]);
    expect(show(files)).toMatchObject({
      dashboard: `mh-app::part(section-backdrop free){background-image:url("${HOME}/api/file/0a")}`,
      rest: `mh-app::part(rest-backdrop free){background-image:url("${HOME}/api/file/0b")}`,
    });
  });

  test('an icon is a picture as well; letters are not', () => {
    const files = fakeFiles([{ name: 'zonnestraal', kind: 'icon', id: '0a' }, { name: 'avond', kind: 'font', id: '0b' }]);
    expect(urls(show(files))).toEqual([`${HOME}/api/file/0a`]);
    // an icon has no small version: it is whole on a tile too
    const tile = theme(id, '::part(tile-icon) { mask-image: url("asset:zonnestraal") }', 2);
    expect(urls(show(files, tile))).toEqual([`${HOME}/api/file/0a`]);
  });

  test('a photo that comes in later is there the next time, and one that went away is gone; what stays the same is read once', () => {
    const read = vi.mocked(sanitize.sanitizeCss);
    const files = fakeFiles([{ name: 'avond', id: '0b' }]);
    read.mockClear();
    expect(urls(show(files))).toEqual([`${HOME}/api/file/0b`]);
    show(files);
    expect(read).toHaveBeenCalledTimes(1);
    files.put([{ name: 'avond', id: '0b' }, { name: 'zonnestraal', id: '0a' }]);
    expect(urls(show(files))).toEqual([`${HOME}/api/file/0a`, `${HOME}/api/file/0b`]);
    // another file in the library says nothing of this CSS
    files.put([{ name: 'avond', id: '0b' }, { name: 'zonnestraal', id: '0a' }, { name: 'strand' }]);
    show(files);
    expect(read).toHaveBeenCalledTimes(2);
    files.put([{ name: 'zonnestraal', id: '0c' }]);
    expect(urls(show(files))).toEqual([`${HOME}/api/file/0c`]);
  });

  test('in the list, and its contents not here yet: nothing is written until they are', () => {
    const files = fakeFiles([{ name: 'zonnestraal', id: '0a' }]);
    files.address.mockReturnValue(null);
    const waiting = show(files);
    expect([waiting.dashboard, waiting.version]).toEqual(['', 2]);
    files.address.mockReturnValue(`blob:${HOME}/6f1c`);
    const there = show(files);
    expect(urls(there)).toEqual([`blob:${HOME}/6f1c`]);
    // what was measured without the photo says nothing of the dashboard with it
    expect(there.key).not.toBe(waiting.key);
  });

  test('the key hangs on the number of the file and not on its address: after a reload nothing is measured anew', () => {
    const files = fakeFiles([{ name: 'zonnestraal', id: '0a' }]);
    const keyAt = (address: string): string => { files.address.mockReturnValue(address); const { key, dashboard } = show(files); expect(dashboard).toContain(address); return key; };
    const key = keyAt(`blob:${HOME}/6f1c`);
    expect(keyAt(`blob:${HOME}/9d2e`)).toBe(key);
    // new contents under the same name are another photo
    files.put([{ name: 'zonnestraal', id: '0c' }]);
    expect(keyAt(`blob:${HOME}/a0b1`)).not.toBe(key);
    files.put([]);
    expect(show(files).key).not.toBe(key);
    expect(key).toMatch(/^[a-z0-9]{4,16}$/);
  });

  test('CSS that names no file has the key it always had, with files on the page or without', () => {
    const key = textHash(`h2 ${glass.id}\u0000${glass.css!.text}`);
    const files = fakeFiles([{ name: 'zonnestraal' }]);
    expect([ownCss(later).key, ownCss({ ...later, files: createFileLookup(files) }).key]).toEqual([key, key]);
    expect(files.address).not.toHaveBeenCalled();
  });

  test('a letter has the name it has on the page, whoever put it in the files; one that is not there is left out until it is', () => {
    const read = vi.mocked(sanitize.sanitizeCss);
    const retro = theme(id, '::part(hero-title) { font-family: "asset:retro", serif } ::part(rest-clock) { font-family: "asset:oud" }', 2);
    const files = fakeFiles([{ name: 'retro', kind: 'photo' }]);
    const before = show(files, retro);
    expect([before.dashboard, before.rest, show(null, retro).dashboard]).toEqual(['', '', '']);
    files.put([{ name: 'retro', kind: 'font', id: '0a' }, { name: 'nieuw', aliases: ['oud'], kind: 'font', id: '0b' }]);
    const there = show(files, retro);
    // by the name that the CSS says: that is the one it is asked for by, and is loaded under
    expect([there.dashboard, there.rest, there.pictures]).toEqual(['mh-app::part(hero-title){font-family:"own-retro",serif}', 'mh-app::part(rest-clock){font-family:"own-oud",var(--font-family)}', []]);
    read.mockClear();
    files.put([{ name: 'retro', kind: 'font', id: '0a' }, { name: 'nieuw', aliases: ['oud'], kind: 'font', id: '0b' }, { name: 'strand' }]);
    expect([show(files, retro).key, read.mock.calls.length]).toEqual([there.key, 0]);
    // other contents under the same name are other letters: what was measured with those of before says nothing of them
    files.put([{ name: 'retro', kind: 'font', id: '0c' }, { name: 'nieuw', aliases: ['oud'], kind: 'font', id: '0b' }]);
    const other = show(files, retro);
    expect([other.dashboard === there.dashboard, new Set([before.key, there.key, other.key]).size]).toEqual([true, 3]);
    expect(show(files, retro, { cssFrom: { [id]: 'other' } }).dashboard).toBe('');
    expect(show(files, retro, { cssFrom: { [id]: 'other' }, allowed: () => true }).dashboard).toBe(there.dashboard);
  });

  test('on a tile it is the small version, and a file that may not lie on a tile is left out there', () => {
    const everywhere = theme(id, '::part(tile-backdrop), ::part(tile-icon), ::part(hero-backdrop) { background-image: url("asset:zonnestraal") } ::part(tile-name) { mask-image: url("asset:zonnestraal") }', 2);
    const plain = show(fakeFiles([{ name: 'zonnestraal', id: '0a' }]), everywhere);
    expect(urls(plain)).toEqual([`${HOME}/api/file/0a?size=small`, `${HOME}/api/file/0a?size=small`, `${HOME}/api/file/0a`, `${HOME}/api/file/0a?size=small`]);
    const red = show(fakeFiles([{ name: 'zonnestraal', id: '0a', noTile: true }]), everywhere);
    expect(red.dashboard).toBe(`mh-app::part(hero-backdrop free){background-image:url("${HOME}/api/file/0a")}`);
    expect([red.free.tile, red.key === plain.key]).toEqual([[], false]);
  });

  test('a mask is only written once its picture came in on this page: until then, and when it never does, the name of a tile can be read', () => {
    const files = fakeFiles([{ name: 'zonnestraal', id: '0a' }]);
    const cut = theme(id, '::part(tile-backdrop) { background-image: url("asset:zonnestraal") } ::part(tile-name) { color: #fff; mask-image: url("asset:zonnestraal") } ::part(hero-title) { mask-image: url("asset:zonnestraal") }', 2);
    const come = new Set<string>();
    const here = vi.fn((address: string) => come.has(address));
    const name = 'mh-app::part(tile-name){color:#fff}';
    const waiting = show(files, cut, { here });
    expect(waiting.dashboard).toBe(`mh-app::part(tile-backdrop free){background-image:url("${HOME}/api/file/0a?size=small")}\n${name}`);
    // only of what cuts it is asked, by the address it would get
    expect(new Set(here.mock.calls.map(([address]) => address))).toEqual(new Set([`${HOME}/api/file/0a?size=small`, `${HOME}/api/file/0a`]));
    expect(show(files, cut, { here })).toEqual(waiting);
    come.add(`${HOME}/api/file/0a?size=small`);
    const there = show(files, cut, { here });
    expect([there.dashboard.includes(`mh-app::part(tile-name free){mask-image:url("${HOME}/api/file/0a?size=small")}`), there.dashboard.includes('hero-title')]).toEqual([true, false]);
    // what was measured without the mask says nothing of the tile with it
    expect(there.key).not.toBe(waiting.key);
    // nobody says so: it is not there
    const { here: _never, ...silent } = { ...base, shown: cut, resting: cut, cssFrom: { [id]: 'house' as const }, files: createFileLookup(files), here };
    expect(ownCss(silent).dashboard).toBe(waiting.dashboard);
  });

  test('only a file of this very page is written: no address that leads elsewhere', () => {
    const files = fakeFiles([{ name: 'zonnestraal', id: '0a' }]);
    for (const address of ['https://example.com/a.png', '//example.com/a.png', 'http://192.0.2.1/a.png', 'data:image/png;base64,AAAA', 'javascript:alert(1)', 'http://', 'asset:zonnestraal']) {
      files.address.mockReturnValue(address);
      expect([address, show(files).dashboard]).toEqual([address, '']);
    }
    files.address.mockReturnValue('./photos/a.webp');
    expect(urls(show(files))).toEqual([`${HOME}/dashboard/photos/a.webp`]);
  });

  test('with #veilig there is not one address, and nothing is asked for; nor for someone else’s CSS that was not allowed', () => {
    const files = fakeFiles([{ name: 'zonnestraal' }, { name: 'avond' }]);
    expect(show(files, sunny, { off: true })).toEqual(NO_CSS);
    expect(show(null)).toMatchObject({ dashboard: '', rest: '' });
    expect(show(files, sunny, { cssFrom: {} })).toMatchObject({ dashboard: '', rest: '' });
    const waiting = theme(id, '@keyframes s { to { mask-image: url("asset:zonnestraal") } } ::part(tile-icon) { animation: s 2s; color: #fff }', 2);
    const { key } = show(files, waiting, { cssFrom: {} });
    expect(files.address).not.toHaveBeenCalled();
    // another file changes nothing of what is drawn
    files.put([]);
    expect(show(files, waiting, { cssFrom: {} }).key).toBe(key);
    files.put([{ name: 'zonnestraal' }, { name: 'avond' }]);
    expect(urls(show(files, sunny, { cssFrom: {}, allowed: () => true }))).toHaveLength(2);
  });
});

test('whether it reaches the bars with what everybody needs in them: what is drawn on them or behind them does, a tile does not', () => {
  const reaches = (text: string, version = 2): boolean => reachesBars(ownCss({ ...base, shown: theme(house.id, text, version) }));
  for (const text of ['::part(rail) { background: #000 }', '::part(rail-item) { color: #fff }', '::part(rail-item active) { color: #fff }', '::part(nav-bar) { background: #000 }', '::part(nav-item) { color: #000 }',
    '::part(page) { color: #fff }', '::part(tile) { color: #fff } ::part(page) { background: #000 }', '@media (max-width: 600px) { ::part(page) { background: #000 } }']) expect(reaches(text), text).toBe(true);
  expect(reaches('::part(page)::before { content: ""; background: #000 } ::part(page-backdrop) { background: #000 }')).toBe(true);
  // what a device that draws sparingly leaves out counts as well
  expect(reachesBars({ version: 2, dashboard: '', effects: { dashboard: 'mh-app::part(nav-bar){backdrop-filter:blur(9px)}' } })).toBe(true);
  for (const text of ['::part(tile) { color: #fff }', '::part(tile on) { background: #ff0 } ::part(section) { color: #ff0 } ::part(header) { color: #ff0 }', '::part(rest) { color: #f00 }']) expect(reaches(text), text).toBe(false);
  // CSS of version 1 keeps the look it always had, with that ground
  expect([reaches('::part(tile) { color: #fff }', 1), reaches('::part(rest) { color: #f00 }', 1)]).toEqual([true, false]);
  expect(reachesBars(NO_CSS)).toBe(false);
});
