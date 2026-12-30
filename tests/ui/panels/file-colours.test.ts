// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { photoSeeds } from '../../../src/files/photo-seeds';
import type { SeenFile } from '../../../src/files/types';
import { DEFAULT_HOUSE, type DeviceLook } from '../../../src/theme/choose';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import { lightMapOf, lightText, ratioUnder, shownVeil } from '../../../src/theme/photo-light';
import { layerOf, pairsOn } from '../../../src/theme/photo-pairs';
import { styleOf } from '../../../src/theme/styles';
import type { Mode } from '../../../src/theme/types';
import { poorList } from '../../../src/ui/model/all-values';
import { coloursOn, veilUnder } from '../../../src/ui/model/backdrop-view';
import type { MhFileColours } from '../../../src/ui/panels/file-colours';
import '../../../src/ui/panels/file-colours';
import type { LookChoose, PanelLook } from '../../../src/ui/panels/theme-panel';
import type { MhSwitch } from '../../../src/ui/parts/switch';
import type { MhVeilSlider } from '../../../src/ui/parts/veil-slider';
import { deep, deepAll, renderedText } from '../../helpers/deep';
import { fakeFiles, filesContext } from '../../helpers/files';
import { drawn, eveningLake, plain, whiteBeach, type Picture } from '../../helpers/light-photos';
import { mount, record } from '../../helpers/mount';

// A theme out of a photo: its colour, the photo behind the page under a veil, and what is tried out of it on the dashboard.

vi.mock('../../../src/files/photo-seeds', () => ({ photoSeeds: vi.fn() }));

const SEEDS = ['#533a7e', '#7c4565', '#d68571', '#dfae61'];
beforeEach(() => { vi.mocked(photoSeeds).mockReset().mockResolvedValue(SEEDS); });
afterEach(() => { document.body.replaceChildren(); });

const mapOf = (picture: Picture) => { const { pixels, width, height } = drawn(picture); return lightMapOf(pixels, width, height); };
const LAKE = mapOf(eveningLake);
const device: DeviceLook = { followStyle: true, followMode: true, theme: 'rustig', seed: null, mode: 'auto', fromBefore: false, helder: false, ignoreBoards: false };
const theme = (more: Partial<ThemeFile> = {}): ThemeFile => ({ format: 2, id: 't-aaaaaaaaaaaaaaaa', name: 'Van ons', maker: '', base: 'uitbundig', seed: '#112233', userSeed: true, knobs: { roundness: 'square' }, app: '1.8.1', ...more });
const lookOf = (open: ThemeFile | null = null, more: Partial<PanelLook> = {}): PanelLook =>
  ({ role: 'edit', device, house: { ...DEFAULT_HOUSE, theme: open?.id ?? 'rustig', seed: '#3a5ba9' }, themes: [...BUILT_IN, ...(open ? [open] : [])], ...more });

interface Way { look?: PanelLook; mode?: Mode; file?: Partial<SeenFile>; light?: Parameters<typeof lightText>[0] }
async function open({ look = lookOf(), mode = 'light', file = {}, light = LAKE }: Way = {}) {
  const source = fakeFiles([{ name: 'avondmeer', ...file }], {}, { [file.name ?? 'avondmeer']: lightText(light) });
  const element = await mount<MhFileColours>('mh-file-colours', { files: filesContext(source), file: source.view().files[0], look, mode });
  const settled = async () => { for (let turn = 0; turn < 6; turn += 1) { await new Promise((next) => { setTimeout(next); }); await element.updateComplete; } };
  await settled();
  const previews = record<{ file: ThemeFile | null; cssFrom?: string }>(document, 'look-preview');
  const button = (label: string) => deepAll(element, 'mh-button').find((one) => one.textContent!.trim() === label) as (HTMLElement & { disabled: boolean }) | undefined;
  const press = async (label: string) => { button(label)!.click(); await settled(); };
  const slide = async (type: 'slide' | 'commit' | 'auto', value?: number) => { deep(element, 'mh-veil-slider').dispatchEvent(new CustomEvent(type, { detail: { value }, bubbles: true, composed: true })); await settled(); };
  return {
    element, source, settled, previews, button, press, slide, saved: record<{ file: ThemeFile; poor: number; cssFrom?: string; takenIn?: boolean }>(document, 'look-save'),
    chosen: record<LookChoose>(document, 'look-choose'), recoloured: record<{ file: ThemeFile }>(document, 'look-recolour'),
    options: () => deepAll(element, '[role="radio"]'), pick: async (at: number) => { deepAll(element, '[role="radio"]')[at]!.click(); await settled(); },
    behind: () => deepAll(element, 'mh-switch')[0] as MhSwitch | undefined, slider: () => deepAll(element, 'mh-veil-slider')[0] as MhVeilSlider | undefined,
    turn: async (on: boolean) => { deep(element, 'mh-switch').dispatchEvent(new CustomEvent('change', { detail: { checked: on }, bubbles: true, composed: true })); await settled(); },
    says: () => renderedText(element).replace(/\s+/g, ' ').trim(), tone: (which: Mode) => element.shadowRoot!.querySelector<HTMLElement>(`[data-mode="${which}"]`),
  };
}
const last = <T>(list: readonly T[]): T => list.at(-1)!;

describe('what a photo offers', () => {
  test('four colours, the best chosen, and what light and dark become with it; the dashboard stays as it is', async () => {
    const s = await open();
    expect(s.says()).toContain('Kleur uit deze foto');
    expect(s.options().map((option) => [option.getAttribute('aria-label'), option.getAttribute('aria-checked')])).toEqual(SEEDS.map((seed, at) => [seed, String(at === 0)]));
    for (const mode of ['light', 'dark'] as const) {
      const tokens = coloursOn(styleOf(BUILT_IN[0]!), SEEDS[0]!, mode);
      expect(['--c-primary', '--c-primary-container', '--c-secondary-container', '--c-tertiary-container', '--c-surface'].map((name) => s.tone(mode)!.style.getPropertyValue(name)))
        .toEqual(['--c-primary', '--c-primary-container', '--c-secondary-container', '--c-tertiary-container', '--c-surface'].map((name) => tokens[name]));
    }
    expect([s.tone('light')!.textContent!.trim(), s.tone('dark')!.textContent!.trim()]).toEqual(['Licht', 'Donker']);
    await s.pick(2);
    expect(s.tone('dark')!.style.getPropertyValue('--c-primary')).toBe(coloursOn(styleOf(BUILT_IN[0]!), SEEDS[2]!, 'dark')['--c-primary']);
    expect([s.previews.length, vi.mocked(photoSeeds).mock.calls.length]).toEqual([1, 1]);
  });

  test('a grey photo has no colour to give, and can still lie behind the page', async () => {
    vi.mocked(photoSeeds).mockResolvedValue([]);
    const s = await open({ light: mapOf(plain('#808080')) });
    expect([s.says().includes('Deze foto heeft geen kleur die als basiskleur past.'), s.options(), s.tone('light'), s.button('Alleen de kleur in dit thema')]).toEqual([true, [], null, undefined]);
    await s.press('Nieuw thema met deze foto');
    // the colour is that of the house, as with a built-in style
    expect(s.saved[0]!.file).toMatchObject({ seed: null, userSeed: true, values: { both: { 'page-photo': 'asset:avondmeer' } } });
    await s.turn(false);
    expect(s.button('Nieuw thema met deze foto')!.disabled).toBe(true);
  });

  test('a photo that cannot be read now says nothing of its colours, and is asked again when something changes', async () => {
    vi.mocked(photoSeeds).mockResolvedValue(null);
    const s = await open();
    expect([s.options(), s.says().includes('geen kleur'), s.behind() !== undefined]).toEqual([[], false, true]);
    // and why there are none to choose from stands under the heading
    const why = 'De kleuren van deze foto zijn nu niet te lezen.';
    expect(s.says()).toContain(`Kleur uit deze foto ${why}`);
    vi.mocked(photoSeeds).mockResolvedValue(SEEDS);
    s.element.files = filesContext(s.source);
    await s.settled();
    expect([s.options().length, s.says().includes(why)]).toEqual([4, false]);
  });

  test('while its colours are read there is nothing to make of it yet', async () => {
    let give!: (seeds: string[]) => void;
    vi.mocked(photoSeeds).mockReturnValue(new Promise((done) => { give = done; }));
    const s = await open();
    expect([s.button('Nieuw thema met deze foto')!.disabled, s.options(), s.says().includes('De foto wordt gemeten…')]).toEqual([true, [], true]);
    give(SEEDS);
    await s.settled();
    expect([s.button('Nieuw thema met deze foto')!.disabled, s.options().length]).toEqual([false, 4]);
  });
});

describe('the photo behind the page', () => {
  test('the veil stands where it is drawn, by day and by night, measured in the colours of the new theme', async () => {
    for (const mode of ['light', 'dark'] as const) {
      const s = await open({ mode });
      expect([s.behind()!.label, s.behind()!.checked]).toEqual(['Ook als achtergrond', true]);
      const least = (seed: string) => Object.fromEntries((['light', 'dark'] as const).map((one) => [one, veilUnder(LAKE, coloursOn(styleOf(BUILT_IN[0]!), seed, one), 'page')]));
      expect([s.slider()!.value, s.slider()!.mode, s.slider()!.least]).toEqual([null, mode, least(SEEDS[0]!)]);
      await s.pick(3);
      expect(s.slider()!.least).toEqual(least(SEEDS[3]!));
      document.body.replaceChildren();
    }
  });

  test('how well the text reads is said of text alone, never better than it is', async () => {
    const s = await open();
    const tokens = coloursOn(styleOf(BUILT_IN[0]!), SEEDS[0]!, 'light');
    const ratio = (veil: number) => Math.floor(ratioUnder(LAKE, tokens, pairsOn('page', tokens).filter(({ min }) => min === 4.5), layerOf('page'), veil) * 10) / 10;
    const said = (veil: number) => `Met een sluier; gemeten op de slechtste plek achter de tekst: ${ratio(veil).toFixed(1).replace('.', ',')} : 1`;
    const own = shownVeil(undefined, veilUnder(LAKE, tokens, 'page'));
    expect(ratio(own)).toBeGreaterThanOrEqual(4.5);
    expect(s.says()).toContain(said(own));
    await s.slide('slide', 10);
    expect(s.says()).toContain(said(10));
  });

  test('switched off there is no veil, and the theme gets no photo', async () => {
    const s = await open();
    await s.turn(false);
    expect([s.slider(), last(s.previews).file!.values]).toEqual([undefined, undefined]);
    await s.turn(true);
    expect(last(s.previews).file!.values).toEqual({ both: { 'page-photo': 'asset:avondmeer' } });
  });

  test('nothing is measured again while the veil is dragged', async () => {
    const s = await open();
    const before = s.slider()!.least;
    for (const value of [10, 20, 30]) await s.slide('slide', value);
    expect(s.slider()!.least).toBe(before);
    expect(s.source.light).toHaveBeenCalledTimes(1);
  });
});

describe('trying it out', () => {
  test('a colour, the switch and the veil are shown on the dashboard at once, as the new theme will be', async () => {
    const s = await open({ look: lookOf(theme({ userSeed: true, css: { version: 2, text: 'x' }, values: { both: { 'page-bg': '#fff' } } })) });
    await s.pick(1);
    expect(last(s.previews)).toEqual({ cssFrom: 'house', file: {
      format: 2, id: expect.stringMatching(/^t-[0-9a-z]{16}$/), name: 'Avondmeer', maker: '', base: 'uitbundig', seed: SEEDS[1], userSeed: false, knobs: { roundness: 'square' }, app: expect.any(String), values: { both: { 'page-photo': 'asset:avondmeer' } },
    } });
    await s.slide('slide', 40);
    await s.slide('commit', 40);
    expect(last(s.previews).file!.values).toEqual({ both: { 'page-photo': 'asset:avondmeer', 'page-veil': '40%' } });
    // the end of a drag is where the last step was
    expect(s.previews).toHaveLength(2);
    await s.slide('auto');
    expect(last(s.previews).file!.values).toEqual({ both: { 'page-photo': 'asset:avondmeer' } });
    expect(new Set(s.previews.map(({ file }) => file!.id)).size).toBe(1);
    // the one that is chosen can be shown as well
    await s.pick(1);
    expect(s.previews).toHaveLength(4);
  });

  test('with another name the same is tried out, and other contents begin anew', async () => {
    const s = await open();
    await s.pick(1);
    s.element.file = { ...s.element.file, name: 'meer' };
    await s.settled();
    expect(last(s.previews).file).toMatchObject({ name: 'Meer', values: { both: { 'page-photo': 'asset:meer' } } });
    s.element.file = { ...s.element.file, id: 'f'.repeat(32) };
    await s.settled();
    expect([last(s.previews).file, s.options()[0]!.getAttribute('aria-checked')]).toEqual([null, 'true']);
  });
});

describe('a new theme', () => {
  test('starts from the open one, with only the photo of its own, and leaves that as it is', async () => {
    const base = theme({ css: { version: 2, text: '::part(tile) { color: red }' }, values: { both: { 'page-bg': '#fff', 'page-photo': 'asset:strand' }, dark: { 'page-veil': '20%' } } });
    const before = structuredClone(base);
    const s = await open({ look: lookOf(base) });
    await s.pick(2);
    await s.press('Nieuw thema met deze foto');
    expect(s.saved).toEqual([{ cssFrom: 'house', takenIn: false, poor: 0, file: {
      format: 2, id: expect.stringMatching(/^t-[0-9a-z]{16}$/), name: 'Avondmeer', maker: '', base: 'uitbundig', seed: SEEDS[2], userSeed: false, knobs: { roundness: 'square' }, app: expect.any(String), values: { both: { 'page-photo': 'asset:avondmeer' } },
    } }]);
    expect([s.saved[0]!.file.id === base.id, base]).toEqual([false, before]);
    expect([last(s.previews).file, s.says().includes('Thema Avondmeer gemaakt')]).toEqual([null, true]);
    // the next one is another theme
    await s.press('Nieuw thema met deze foto');
    expect(s.saved[1]!.file.id).not.toBe(s.saved[0]!.file.id);
  });

  test('is called after the file, as somebody would write it', async () => {
    for (const [name, called] of [['img-2041', 'Img 2041'], ['zonsondergang-op-zee', 'Zonsondergang op zee']]) {
      const s = await open({ file: { name: name! } });
      await s.press('Nieuw thema met deze foto');
      expect(last(s.saved).file.name).toBe(called);
      document.body.replaceChildren();
    }
  });

  test('gets the first number that is free where a theme has that name already, also one that comes with the app', async () => {
    const called = (name: string, id: string) => theme({ id: `t-${id.repeat(16)}`, name });
    const s = await open();
    await s.press('Nieuw thema met deze foto');
    const [first] = s.saved.map(({ file }) => file);
    s.element.look = lookOf(null, { themes: [...BUILT_IN, first!] });
    await s.settled();
    await s.press('Nieuw thema met deze foto');
    expect([last(s.saved).file.name, s.says().includes('Thema Avondmeer 2 gemaakt')]).toEqual(['Avondmeer 2', true]);
    s.element.look = lookOf(null, { themes: [...BUILT_IN, first!, last(s.saved).file, called('Avondmeer 4', 'b')] });
    await s.settled();
    await s.press('Nieuw thema met deze foto');
    expect(last(s.saved).file.name).toBe('Avondmeer 3');
    document.body.replaceChildren();
    const glass = await open({ file: { name: 'glas' } });
    await glass.press('Nieuw thema met deze foto');
    expect(last(glass.saved).file.name).toBe('Glas 2');
  });

  test('has a veil of its own only when somebody moved it, and says how many places that makes hard to read', async () => {
    const s = await open();
    await s.slide('slide', 3);
    await s.press('Nieuw thema met deze foto');
    expect(s.saved[0]).toMatchObject({ poor: 1, file: { values: { both: { 'page-veil': '3%' } } } });
  });

  test('never makes text hard to read while nobody moved the veil', async () => {
    for (const picture of [eveningLake, whiteBeach]) {
      for (const base of ['rustig', 'uitbundig'] as const) {
        const map = mapOf(picture);
        const s = await open({ light: map, look: lookOf(null, { house: { ...DEFAULT_HOUSE, theme: base } }) });
        for (const at of SEEDS.keys()) {
          await s.pick(at);
          await s.press('Nieuw thema met deze foto');
          expect([base, last(s.saved).poor, poorList(last(s.saved).file, SEEDS[at]!, () => map)]).toEqual([base, 0, []]);
        }
        document.body.replaceChildren();
      }
    }
  });

  test('without the photo it is a theme with only a colour', async () => {
    const s = await open();
    await s.turn(false);
    await s.press('Nieuw thema met deze foto');
    const { values, format, seed, userSeed } = s.saved[0]!.file;
    expect([values, format, seed, userSeed]).toEqual([undefined, 1, SEEDS[0], false]);
  });

  test('with as many themes as there may be it says so, and the focus stays somewhere', async () => {
    const fifty = Array.from({ length: 50 }, (_, at) => theme({ id: `t-${String(at).padStart(16, '0')}` }));
    const s = await open({ look: lookOf(null, { themes: [...BUILT_IN, ...fifty.slice(1)] }) });
    s.button('Nieuw thema met deze foto')!.focus();
    s.element.look = lookOf(null, { themes: [...BUILT_IN, ...fifty] });
    await s.settled();
    expect([s.button('Nieuw thema met deze foto'), s.says().includes('Er zijn al 50 thema’s. Verwijder er eerst een.')]).toEqual([undefined, true]);
    expect(s.element.shadowRoot!.activeElement).not.toBeNull();
    expect(s.button('Alleen de kleur in dit thema')).toBeDefined();
  });
});

describe('only the colour', () => {
  test('goes where the choices of the theme panel go: to the house, or to this device', async () => {
    const s = await open({ look: lookOf(theme()) });
    await s.pick(3);
    await s.press('Alleen de kleur in dit thema');
    expect([s.chosen, s.recoloured, s.saved]).toEqual([[{ target: 'house', seed: SEEDS[3] }], [], []]);
    expect([last(s.previews).file, s.says().includes('De kleur staat nu in dit thema')]).toEqual([null, true]);
    document.body.replaceChildren();
    const own = await open({ look: lookOf(null, { role: 'own', house: null }) });
    await own.press('Alleen de kleur in dit thema');
    expect(last(own.chosen)).toEqual({ target: 'device', seed: SEEDS[0] });
  });

  test('a theme that keeps its own colour gets it itself, with all the rest as it was', async () => {
    const base = theme({ userSeed: false, css: { version: 2, text: '::part(tile) { color: red }' } });
    const s = await open({ look: lookOf(base) });
    await s.pick(1);
    await s.press('Alleen de kleur in dit thema');
    expect([s.recoloured, s.chosen, s.saved]).toEqual([[{ file: { ...base, seed: SEEDS[1] } }], [], []]);
  });
});
