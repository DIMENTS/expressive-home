// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { DeviceTileSpec } from '../../../src/dashboard/types';
import type { SeenFile } from '../../../src/files/types';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import { withPicks, type PickChange, type ShapePick } from '../../../src/theme/picks';
import { shapeRoom, tileShapeText } from '../../../src/theme/shapes';
import { styleOf } from '../../../src/theme/styles';
import { applySectionTheme, applyThemeTo } from '../../../src/ui/apply-theme';
import type { FilesContext } from '../../../src/ui/app/context';
import { createStylePicks, type StylePicks } from '../../../src/ui/app/style-picks';
import { drawingOf, iconSetState } from '../../../src/ui/icons/active';
import { tileIcon } from '../../../src/ui/model/tile-icon';
import { boxOf, NO_CSS, PLAIN_BOX } from '../../../src/ui/own-css';
import { ownShapeAddress } from '../../../src/ui/own-shape';
import { cap, device } from '../../helpers/build';
import { fakeFiles, filesContext } from '../../helpers/files';
import '../../helpers/quick-style';
import { fakeContext } from '../../helpers/ui-context';

// What a page does with what its theme chose of letters, icons and shapes, without an app around it.

/** How this browser draws a picture on a canvas: how much of every row is filled, in percent; null when it cannot. */
let filled: number | null = null;
vi.mock('../../../src/files/svg-clean', async (original) => ({
  ...await original<typeof import('../../../src/files/svg-clean')>(),
  drawIcon: vi.fn(async (_address: string, side: number) => {
    if (filled === null) throw new Error('not drawn here');
    return { width: side, height: side, data: Uint8ClampedArray.from({ length: side * side * 4 }, (_, at) => (at % 4 === 3 && ((at >> 2) % side) < (side * filled!) / 100 ? 255 : 0)) };
  }),
}));

/** Fonts as a browser makes them, and the page they stand on. */
class Face {
  constructor(public family: string, readonly bytes: Uint8Array) {}
  load(): Promise<Face> { return Promise.resolve(this); }
}
class Fonts extends EventTarget {
  readonly there = new Set<Face>();
  add(face: Face): void { this.there.add(face); }
  delete(face: Face): void { this.there.delete(face); }
}
let fonts: Fonts;
const onPage = (): string[] => [...fonts.there].map(({ family }) => family).sort();

const RUSTIG = BUILT_IN[0]!;
const svg = (shape: string): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${shape}</svg>`;
const DRAWN = { ster: svg('<path d="M0 0h10v10z"/>'), blad: svg('<circle cx="5" cy="5" r="5"/>'), tegel: svg('<rect width="10" height="10"/>'), nieuw: svg('<rect width="10" height="8"/>') };
const ALL: Partial<SeenFile>[] = [
  { name: 'retro', kind: 'font' }, { name: 'uithangbord', kind: 'font' }, { name: 'kap', kind: 'icon' }, ...Object.keys(DRAWN).map((name) => ({ name, kind: 'icon' as const })),
];
const bytes = Object.fromEntries(Object.entries(DRAWN).map(([name, text]) => [name, new TextEncoder().encode(text)]));

let made = 0;
function theme(change: PickChange = {}, own: Record<string, string> = {}): ThemeFile {
  made += 1;
  const file: ThemeFile = { ...RUSTIG, id: `t-${String(made).padStart(16, '0')}` };
  return withPicks(Object.keys(own).length > 0 ? { ...file, values: { both: own } } : file, change);
}
const LETTERS = { 'font-family': 'asset:retro', 'font-display': 'asset:uithangbord' };
/** Everything there is to choose. */
const whole = (tileShape: ShapePick = { file: 'asset:tegel', room: [10, 11, 12, 13] }): ThemeFile => theme({
  icons: 'lucide', tileShape, iconOff: { file: 'asset:ster' }, iconOn: { file: 'asset:blad' }, iconFile: { icon: 'lightbulb', ref: { file: 'asset:kap', colours: true } },
  motion: 'calm',
}, LETTERS);

const root = document.documentElement;
const later = (): Promise<void> => new Promise((done) => { setTimeout(done); });
const pageValue = (name: string): string => root.style.getPropertyValue(name);

let running: StylePicks | null = null;
/** A page with these files, and all that it hears. */
function page(files: Partial<SeenFile>[] = ALL) {
  const source = fakeFiles(files, bytes);
  let context: FilesContext | undefined = filesContext(source);
  const changed = vi.fn();
  const fitted = vi.fn();
  fonts.addEventListener('loadingdone', fitted);
  const picks = createStylePicks({ document, files: () => context, changed });
  running = picks;
  return {
    source, changed, fitted, picks,
    /** As the app does: once, and once more when something came in. */
    async show(file: ThemeFile | null) {
      picks.show(file);
      if (file) applyThemeTo(root, { seed: '#3b6939', mode: 'light', density: 'comfortable' }, false, styleOf(file));
      await later();
      return picks.show(file);
    },
    from(next: FilesContext | undefined): void { context = next; },
  };
}
const address = (name: keyof typeof DRAWN): string => ownShapeAddress(DRAWN[name]);
const keyOf = (shape: ShapePick | null): string => boxOf(NO_CSS, new Map(), 'c', PLAIN_BOX, false, shape).cssKey;

beforeEach(() => {
  filled = null;
  fonts = new Fonts();
  vi.stubGlobal('FontFace', Face);
  Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
});
afterEach(() => {
  running?.stop();
  running = null;
  root.removeAttribute('style');
  Reflect.deleteProperty(document, 'fonts');
  vi.unstubAllGlobals();
});

describe('a theme with everything chosen', () => {
  test('has its letters, its set of icons, its shapes and its own icons on the page', async () => {
    const { show } = page();
    const { style, shape } = await show(whole());
    expect(onPage()).toEqual(['own-retro', 'own-uithangbord']);
    await vi.waitFor(() => expect(iconSetState('lucide')).toBe('ready'));
    expect(drawingOf('lightbulb').line).toBe(true);
    expect(style).toEqual({
      iconFiles: { lightbulb: { file: 'asset:kap', colours: true } }, ownLetters: true,
      shape: { room: [10, 11, 12, 13], mask: address('tegel') }, iconShape: { off: address('ster'), on: address('blad') }, iconChosen: true,
    });
    expect(shape).toMatchObject({ file: 'asset:tegel', room: [10, 11, 12, 13] });
    expect([pageValue('--shape-tile'), pageValue('--shape-tile-mask')]).toEqual(['', `url("${address('tegel')}")`]);
  });

  test('an ordinary shape is said by its name, and only a drawing behind an icon goes to the tiles', async () => {
    const { show } = page();
    const { style, shape } = await show(theme({ tileShape: { shape: 'cookie-12' }, iconOff: { shape: 'flower' }, iconOn: { file: 'asset:blad' } }));
    expect(style).toEqual({ iconFiles: {}, shape: { name: 'cookie-12', room: shapeRoom('cookie-12'), mask: null }, iconShape: { off: null, on: address('blad') }, iconChosen: true, ownLetters: false });
    expect(shape).toMatchObject({ shape: 'cookie-12' });
    expect([pageValue('--shape-tile'), pageValue('--shape-tile-mask')]).toEqual([tileShapeText('cookie-12'), '']);
    expect((await show(theme({ iconOff: { shape: 'flower' } }))).style).toEqual({ iconFiles: {}, shape: null, iconChosen: true, ownLetters: false });
    expect((await show(theme({ tileShape: { shape: 'cookie-12' } }))).style.iconChosen).toBeUndefined();
  });

  test('a drawing of somebody else behind an icon is told as one, also when only that changed', async () => {
    const { from, picks, show } = page();
    const file = theme({ iconOff: { file: 'asset:ster' }, iconOn: { file: 'asset:blad' } });
    const mine = (await show(file)).style;
    expect(mine.iconOther).toBeUndefined();
    const drawn = { off: address('ster'), on: address('blad') };
    for (const mark of [{ from: 'package' as const }, { other: true as const }]) {
      from(filesContext(fakeFiles(ALL.map((one) => (one.name === 'ster' ? { ...one, ...mark } : one)), bytes)));
      expect((await show(file)).style).toMatchObject({ iconShape: drawn, iconOther: { off: true, on: false } });
    }
    expect(picks.show(file).style).toBe(picks.show(file).style);
  });

  test('nothing of it is left once the page is Rustig again', async () => {
    const { source, show } = page();
    const plain = await show(RUSTIG);
    expect(plain).toEqual({ style: { iconFiles: {}, shape: null, ownLetters: false }, shape: null });
    const [values, sheets] = [root.style.cssText, document.adoptedStyleSheets?.length];
    await show(whole());
    expect(root.style.cssText).not.toBe(values);
    expect(source.heard()).toBeGreaterThan(1);
    expect(await show(RUSTIG)).toEqual(plain);
    expect([root.style.cssText, document.adoptedStyleSheets?.length, onPage()]).toEqual([values, sheets, []]);
    // the context of the files itself listens
    expect(source.heard()).toBe(1);
    expect(drawingOf('lightbulb')).toBe(drawingOf('lightbulb', 'material'));
  });

  test('a section with a colour of its own keeps the same letters, shapes and movement', () => {
    const section = document.createElement('section');
    applySectionTheme(section, '#3a5ba9', 'light', styleOf(whole({ shape: 'pill' })));
    expect(Array.from({ length: section.style.length }, (_, at) => section.style.item(at)).filter((name) => /^--(?:font|shape|motion|easing|duration)-/.test(name))).toEqual([]);
  });
});

describe('what tiles hear of it', () => {
  test('nothing new while nothing changed, whoever made the theme anew', async () => {
    const { show, picks, changed } = page();
    const file = whole();
    const { style } = await show(file);
    const told = changed.mock.calls.length;
    expect(picks.show(file).style).toBe(style);
    expect(picks.show(JSON.parse(JSON.stringify(file)) as ThemeFile).style).toBe(style);
    await later();
    expect(changed.mock.calls.length).toBe(told);
  });

  test('another set of icons is nothing new: the icons follow by themselves', async () => {
    const { show } = page();
    const file = theme({ icons: 'lucide', tileShape: { shape: 'flower' } });
    const before = await show(file);
    const after = await show(withPicks(file, { icons: 'tabler' }));
    expect(after.style).toBe(before.style);
    expect(keyOf(after.shape)).toBe(keyOf(before.shape));
  });

  test('the shape stays the same object when something else changes, and is another one for another shape', async () => {
    const { show } = page();
    const file = theme({ tileShape: { file: 'asset:tegel', room: [1, 2, 3, 4] } });
    const { style } = await show(file);
    const icons = (await show(withPicks(file, { iconFile: { icon: 'lock', ref: { file: 'asset:kap', colours: false } } }))).style;
    expect(icons).not.toBe(style);
    expect(icons.shape).toBe(style.shape);
    expect((await show(withPicks(file, { tileShape: { shape: 'pill' } }))).style.shape).not.toBe(style.shape);
  });

  test('each dashboard, the rest screen and what is tried out have what their own theme chose, and going back asks for nothing again', async () => {
    const { source, show, picks } = page();
    const [board, rest] = [whole(), theme({ tileShape: { file: 'asset:ster', room: [5, 5, 5, 5] } })];
    const first = await show(board);
    expect((await show(rest)).style).toMatchObject({ iconFiles: {}, shape: { mask: address('ster') }, ownLetters: false });
    expect(onPage()).toEqual([]);
    expect((await show(withPicks(rest, { tileShape: { shape: 'gem' } }))).style.shape?.name).toBe('gem');
    const asked = source.bytes.mock.calls.length;
    // at once, not after the contents came another time
    expect(picks.show(board).style).toEqual(first.style);
    expect(source.bytes.mock.calls.slice(asked).map(([id]) => source.view().files.find((file) => file.id === id)!.kind)).toEqual(['font', 'font']);
  });
});

describe('the safe page, high contrast and a page that is not paired', () => {
  test('have nothing of a theme, whatever was there', async () => {
    const { source, show } = page();
    await show(whole());
    const { style, shape } = await show(null);
    expect([style, shape]).toEqual([{ iconFiles: {}, shape: null, ownLetters: false, plain: true }, null]);
    expect([onPage(), pageValue('--shape-tile'), pageValue('--shape-tile-mask'), source.heard()]).toEqual([[], '', '', 1]);
    expect(drawingOf('lightbulb')).toBe(drawingOf('lightbulb', 'material'));
  });

  test('also an icon that was chosen for one tile is the ordinary one there', async () => {
    const { source, show } = page();
    const lamp = device({ id: 'l', name: 'Plafond', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: true })] });
    const spec: DeviceTileSpec = { kind: 'light', id: 'l:light', deviceId: 'l', size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim', iconFile: { file: 'asset:kap' } };
    const iconWith = async (file: ThemeFile | null) => tileIcon({ spec, device: lamp, name: 'lightbulb', danger: false, ctx: { ...fakeContext([lamp]).ctx, files: filesContext(source), style: (await show(file)).style } });
    expect((await iconWith(RUSTIG)).file).not.toBeNull();
    expect(await iconWith(null)).toEqual({ name: 'lightbulb', file: null, kept: false });
  });

  test('what was still on its way is let go of', async () => {
    const { source, show, picks, changed } = page();
    let comes!: (own: Uint8Array) => void;
    source.bytes.mockImplementation(() => new Promise((done) => { comes = done; }));
    const file = theme({ tileShape: { file: 'asset:tegel', room: [1, 1, 1, 1] } });
    await show(file);
    picks.show(null);
    source.bytes.mockResolvedValue(null);
    comes(bytes['tegel']!);
    await later();
    expect(changed).not.toHaveBeenCalled();
    expect(picks.show(file).style.shape).toBeNull();
  });
});

describe('the files behind it', () => {
  const tile = (name: string): ThemeFile => theme({ tileShape: { file: `asset:${name}`, room: [1, 2, 3, 4] } });

  test('one that is not there, or not here yet, leaves tiles and icons as they are, and comes as soon as it is', async () => {
    const { source, show, picks, changed } = page([]);
    const file = whole();
    expect((await show(file)).style).toMatchObject({ shape: null, ownLetters: true });
    expect((await show(file)).style.iconShape).toBeUndefined();
    expect([pageValue('--shape-tile-mask'), onPage()]).toEqual(['', []]);
    source.bytes.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    source.put(ALL);
    picks.show(file);
    await later();
    const asked = source.bytes.mock.calls.length;
    expect((await show(file)).style.shape).toBeNull();
    // it is not asked for over and over: the files say when that has a chance
    expect(source.bytes.mock.calls.length).toBe(asked);
    changed.mockClear();
    source.put(ALL);
    expect(picks.show(file).style.shape).toBeNull();
    await later();
    expect(changed).toHaveBeenCalled();
    expect(picks.show(file).style).toMatchObject({ shape: { mask: address('tegel') }, iconShape: { off: address('ster'), on: address('blad') } });
    expect(onPage()).toEqual(['own-retro', 'own-uithangbord']);
  });

  test('one that is thrown away or lost goes off the page', async () => {
    const { source, show, picks } = page();
    const file = whole();
    await show(file);
    source.put(ALL.map((own) => (own.name === 'ster' ? { ...own, lost: 'missing' as const } : own)).filter(({ name }) => name !== 'tegel' && name !== 'retro'));
    expect(picks.show(file)).toMatchObject({ style: { shape: null, iconShape: { off: null, on: address('blad') } }, shape: null });
    expect([pageValue('--shape-tile-mask'), onPage()]).toEqual(['', ['own-uithangbord']]);
  });

  test('another one behind the same name takes its place when it is in, and until then the old one stays', async () => {
    const { source, show, picks, changed } = page();
    const file = tile('tegel');
    await show(file);
    const { id } = source.view().files.find(({ name }) => name === 'nieuw')!;
    changed.mockClear();
    source.put([{ name: 'tegel', kind: 'icon', id }]);
    expect(picks.show(file).style.shape?.mask).toBe(address('tegel'));
    await later();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(picks.show(file).style.shape?.mask).toBe(address('nieuw'));
    expect(pageValue('--shape-tile-mask')).toBe(`url("${address('nieuw')}")`);
  });

  test('contents that are asked for while older ones are on their way are asked for once', async () => {
    const { source, show, picks } = page();
    const ends: ((own: Uint8Array | null) => void)[] = [];
    source.bytes.mockImplementation(() => new Promise((done) => { ends.push(done); }));
    const file = tile('tegel');
    await show(file);
    source.put([{ name: 'tegel', kind: 'icon', id: source.view().files.find(({ name }) => name === 'nieuw')!.id }]);
    picks.show(file);
    // the older ones are gone by now
    ends[0]!(null);
    await later();
    source.put(source.view().files);
    picks.show(file);
    expect(ends).toHaveLength(2);
    ends[1]!(bytes['nieuw']!);
    await later();
    expect(picks.show(file).style.shape?.mask).toBe(address('nieuw'));
  });

  test('one that got another name is still found under the one it had', async () => {
    const { source, show, picks } = page();
    const file = tile('tegel');
    const { style } = await show(file);
    source.put([{ name: 'vlak', aliases: ['tegel'], kind: 'icon', id: source.view().files.find(({ name }) => name === 'tegel')!.id }]);
    const asked = source.bytes.mock.calls.length;
    expect(picks.show(file).style).toBe(style);
    expect(source.bytes.mock.calls.length).toBe(asked);
  });

  test('those of another house, such as the example house, come from there', async () => {
    const { source, show, from, picks } = page();
    const file = theme({ tileShape: { file: 'asset:tegel', room: [1, 2, 3, 4] } }, { 'font-family': 'asset:retro' });
    await show(file);
    const demo = fakeFiles([{ name: 'tegel', kind: 'icon' }], { tegel: bytes['blad']! });
    from(filesContext(demo));
    expect(picks.show(file).style.shape).toBeNull();
    expect(onPage()).toEqual([]);
    expect((await show(file)).style.shape?.mask).toBe(address('blad'));
    expect([source.heard(), demo.heard()]).toEqual([1, 2]);
    from(undefined);
    expect((await show(file)).style.shape).toBeNull();
  });
});

describe('the room in a drawing', () => {
  const file = theme({ tileShape: { file: 'asset:tegel', room: [1, 2, 3, 4] } });

  test('is that of the drawing which is there now, also when the theme was made with another one', async () => {
    filled = 75;
    const { show } = page();
    const { style, shape } = await show(file);
    expect(style.shape?.room).toEqual([0, 0, 25, 0]);
    expect(shape).toMatchObject({ file: 'asset:tegel', room: [0, 0, 25, 0] });
  });

  test('a drawing with too little of it cuts no tile, for the words would stand beside it', async () => {
    filled = 30;
    const { show } = page();
    expect(await show(file)).toMatchObject({ style: { shape: null }, shape: null });
    expect(pageValue('--shape-tile-mask')).toBe('');
  });

  test('where this browser cannot draw it, what the theme says of it counts; without that there is none', async () => {
    const { show } = page();
    expect((await show(file)).style.shape?.room).toEqual([1, 2, 3, 4]);
    expect((await show(theme({ tileShape: { file: 'asset:ster' } }))).style.shape).toBeNull();
  });
});

describe('words have to fit again when their letters are others', () => {
  const cookie = (change: PickChange = {}, own: Record<string, string> = {}): ThemeFile => theme({ tileShape: { shape: 'cookie-12' }, ...change }, own);

  test('what did not fit in a shape with one letter is not remembered of another one', async () => {
    const { show } = page();
    const key = async (file: ThemeFile): Promise<string> => keyOf((await show(file)).shape);
    const keys = [await key(cookie()), await key(cookie({ letter: 'mono' })), await key(cookie({ display: 'narrow' })), await key({ ...cookie(), knobs: { weight: 800 } }), await key(cookie({}, { 'type-label-l-size': '18px' })), await key(cookie({}, LETTERS))];
    expect(new Set(keys).size).toBe(keys.length);
    // the same letters in another colour, with other icons, or in another theme are measured as they were
    expect(await key(cookie({ icons: 'tabler' }, { 'tile-bg': '#ffffff' }))).toBe(keys[0]);
  });

  test('neither is what was measured before a letter of the house came in, or with another one behind its name', async () => {
    const { source, picks } = page();
    const file = cookie({}, { 'font-family': 'asset:retro' });
    const waiting = keyOf(picks.show(file).shape);
    await later();
    const there = keyOf(picks.show(file).shape);
    expect(there).not.toBe(waiting);
    source.put([{ name: 'retro', kind: 'font', id: 'f'.repeat(32) }]);
    await later();
    expect(keyOf(picks.show(file).shape)).not.toBe(there);
  });

  test('while another one is on its way behind its name, what is measured is still of the one on the page', async () => {
    const { source, picks } = page();
    const file = cookie({}, { 'font-family': 'asset:retro' });
    const key = (): string => keyOf(picks.show(file).shape);
    key();
    await later();
    const before = key();
    const { id } = source.view().files.find(({ name }) => name === 'retro')!;
    const old = [...fonts.there];
    let comes!: (own: Uint8Array) => void;
    source.bytes.mockImplementationOnce(() => new Promise((done) => { comes = done; }));
    source.put([{ name: 'retro', kind: 'font', id: 'f'.repeat(32) }]);
    await later();
    expect([...fonts.there]).toEqual(old);
    expect(key()).toBe(before);
    comes(new Uint8Array(1));
    await later();
    expect([...fonts.there]).not.toEqual(old);
    expect(key()).not.toBe(before);
    // the first one again: what was found of that holds again
    source.put([{ name: 'retro', kind: 'font', id }]);
    expect(key()).not.toBe(before);
    await later();
    expect(key()).toBe(before);
  });

  test('all that fits words hears of it, as it does of letters that the browser loads itself', async () => {
    const { source, show, picks, fitted } = page();
    await show(RUSTIG);
    await show(withPicks(RUSTIG, { icons: 'lucide', iconFile: { icon: 'lock', ref: { file: 'asset:kap', colours: false } } }));
    expect(fitted).not.toHaveBeenCalled();
    // once the page has the values of the theme, and not before
    const mono = theme({ letter: 'mono' });
    picks.show(mono);
    expect(fitted).not.toHaveBeenCalled();
    await later();
    expect(fitted).toHaveBeenCalledTimes(1);
    await show(mono);
    expect(fitted).toHaveBeenCalledTimes(1);
    // one of the house: when the theme comes, and when the letter does
    await show(theme({}, { 'font-family': 'asset:retro' }));
    expect(fitted.mock.calls.length).toBeGreaterThanOrEqual(3);
    fitted.mockClear();
    source.put([{ name: 'retro', kind: 'font', id: 'f'.repeat(32) }]);
    await later();
    expect(fitted).toHaveBeenCalledTimes(1);
    // high contrast has letters of its own, and leaves those of the theme again
    await show(null);
    await show(null);
    expect(fitted).toHaveBeenCalledTimes(2);
    await show(mono);
    expect(fitted).toHaveBeenCalledTimes(3);
  });
});

test('once it is stopped the page is as it was, and nothing is loaded any more', async () => {
  const { source, show, picks, changed } = page();
  const file = whole();
  await show(file);
  picks.stop();
  expect([onPage(), pageValue('--shape-tile-mask'), source.heard()]).toEqual([[], '', 1]);
  expect(drawingOf('lightbulb')).toBe(drawingOf('lightbulb', 'material'));
  const asked = source.bytes.mock.calls.length;
  changed.mockClear();
  source.put(ALL);
  expect((await show(file)).style).toEqual({ iconFiles: {}, shape: null, ownLetters: false, plain: true });
  expect([source.bytes.mock.calls.length, onPage(), pageValue('--shape-tile-mask'), changed.mock.calls.length]).toEqual([asked, [], '', 0]);
  // what another page put there stays
  const next = page();
  await next.show(theme({ tileShape: { shape: 'gem' } }));
  picks.show(file);
  expect(pageValue('--shape-tile')).toBe(tileShapeText('gem'));
});
