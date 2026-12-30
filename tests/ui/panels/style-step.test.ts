// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { SeenFile } from '../../../src/files/types';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import { LETTER_STACKS } from '../../../src/theme/letters';
import { lightMapOf, lightText } from '../../../src/theme/photo-light';
import { picksOf, withPicks } from '../../../src/theme/picks';
import type { Room } from '../../../src/theme/shapes';
import { computeLook, styleOf } from '../../../src/theme/styles';
import { ownShapeAddress, readRoom } from '../../../src/ui/own-shape';
import type { MhButton } from '../../../src/ui/parts/button';
import type { ChoiceBase } from '../../../src/ui/parts/choice-group';
import type { MhLetterCards } from '../../../src/ui/parts/letter-cards';
import type { MhMotionCards } from '../../../src/ui/parts/motion-cards';
import type { MhShapePicker } from '../../../src/ui/parts/shape-picker';
import type { PickFileDetail } from '../../../src/ui/panels/pick-file';
import '../../../src/ui/panels/style-step';
import type { MhStyleStep } from '../../../src/ui/panels/style-step';
import type { LookPreview, LookSave } from '../../../src/ui/panels/theme-panel';
import type { IconInUse } from '../../../src/ui/model/icons-in-use';
import { fakeFiles, filesContext } from '../../helpers/files';
import { drawn, eveningLake } from '../../helpers/light-photos';
import { key, mount, record } from '../../helpers/mount';

vi.mock('../../../src/ui/own-shape', async (actual) => ({ ...await actual<object>(), readRoom: vi.fn() }));
vi.mock('../../../src/ui/icons/sets/index', async (actual) => ({ ...await actual<object>(), loadSet: () => new Promise(() => {}) }));

const RUSTIG = BUILT_IN[0]!;
const MINE: ThemeFile = { format: 2, id: 't-mijnthema0001', name: 'Mijn thema', maker: 'Iemand', base: 'glas', seed: '#3b6939', userSeed: false, knobs: { weight: 700 }, app: '1.8.1', values: { both: { 'tile-gap': '4px' } } };
const EMPTY: ThemeFile = { ...MINE, id: 't-leeg00000001', base: 'leeg', knobs: {}, values: {} };
const SVG = '<svg viewBox="0 0 10 10"><path d="M0 0h10v10z"/></svg>';
const FILES: Partial<SeenFile>[] = [{ name: 'retro-letter', kind: 'font' }, { name: 'ster', kind: 'icon' }, { name: 'dun', kind: 'icon' }];
const SVG_BYTES = new TextEncoder().encode(SVG);

let previews: LookPreview[];
let frames: FrameRequestCallback[];
beforeEach(() => {
  frames = [];
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', (at: number) => { frames[at - 1] = () => {}; });
  vi.mocked(readRoom).mockResolvedValue([10, 12, 10, 14]);
  previews = record<LookPreview>(document.body, 'look-preview');
});
afterEach(() => {
  document.body.replaceChildren();
  // a listener on the body would hear the next test as well
  document.body.replaceWith(document.createElement('body'));
  vi.unstubAllGlobals();
});

async function settle(element: MhStyleStep): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
    await element.updateComplete;
  }
}
async function step(base: ThemeFile = RUSTIG, more: Partial<MhStyleStep> = {}): Promise<MhStyleStep> {
  const files = filesContext(fakeFiles(FILES, { ster: SVG_BYTES, dun: SVG_BYTES }));
  const element = await mount<MhStyleStep>('mh-style-step', { base, startName: 'Rustig', seed: '#3a5ba9', files, ...more });
  await settle(element);
  return element;
}
const find = <T extends HTMLElement>(element: MhStyleStep, selector: string): T => element.shadowRoot!.querySelector<T>(selector)!;
const text = (element: MhStyleStep): string => element.shadowRoot!.textContent!.replace(/\s+/g, ' ');
const now = (): ThemeFile => previews.at(-1)!.file!;
/** Chooses in one of the parts, as a tap or a key there does. */
async function choose(element: MhStyleStep, part: string, value: string): Promise<void> {
  const group = find<ChoiceBase>(element, part);
  group.value = value;
  group.dispatchEvent(new CustomEvent('change', { detail: { value }, bubbles: true, composed: true }));
  await settle(element);
}
/** Answers the window that asks for a file of the house. */
function answers(ref: string | null): string[] {
  const kinds: string[] = [];
  document.body.addEventListener('pick-file', (event) => {
    const { kind, done } = (event as CustomEvent<PickFileDetail>).detail;
    event.preventDefault();
    kinds.push(kind);
    done(ref);
  }, { once: true });
  return kinds;
}
async function pick(element: MhStyleStep, part: string, ref: string | null): Promise<string[]> {
  const kinds = answers(ref);
  find(element, part).dispatchEvent(new CustomEvent('pick-own', { bubbles: true, composed: true }));
  await settle(element);
  return kinds;
}
const undo = async (element: MhStyleStep): Promise<void> => { find(element, '.undo').click(); await settle(element); };

describe('a try-out of the theme that was chosen', () => {
  test('it shows a copy of it at once, without a name and with an id of its own', async () => {
    const element = await step(MINE, { cssFrom: 'other', startName: 'Mijn thema' });
    expect(previews).toHaveLength(1);
    expect(previews[0]!.cssFrom).toBe('other');
    const { id, name, maker, app, ...rest } = now();
    const { id: base, name: _n, maker: _m, app: _a, ...same } = MINE;
    expect(id).not.toBe(base);
    expect([name, maker, app]).toEqual(['', '', __APP_VERSION__]);
    expect(rest).toEqual(same);
    expect(text(element)).toContain('Begint bij Mijn thema.');
    expect(find<HTMLInputElement>(element, 'mh-text-field').value).toBe('');
  });

  test('throwing it away puts the dashboard back and says that it is done', async () => {
    const element = await step();
    const closed = record(document.body, 'style-close');
    await choose(element, '.text', 'mono');
    find(element, '.discard').click();
    expect(now()).toBeNull();
    expect(closed).toHaveLength(1);
    element.remove();
    expect(previews.filter(({ file }) => file === null)).toHaveLength(1);
  });

  test('going back or closing the window takes it off the page, and that puts the dashboard back as well', async () => {
    const holder = document.createElement('div');
    document.body.append(holder);
    const element = await step();
    holder.append(element);
    await settle(element);
    await choose(element, '.text', 'mono');
    element.remove();
    expect(previews.at(-1)).toEqual({ file: null });
    // opened again it begins anew
    holder.append(element);
    await settle(element);
    expect(picksOf(now()).letter).toBeNull();
  });

  test('whatever it stood in goes with it: all that was around it still hears that it is over, once', async () => {
    const window_ = document.createElement('div');
    const page = document.createElement('div');
    window_.attachShadow({ mode: 'open' }).append(page);
    document.body.append(window_);
    const [byPage, byWindow] = [record<LookPreview>(page, 'look-preview'), record<LookPreview>(window_, 'look-preview')];
    const element = await step();
    page.append(element);
    await settle(element);
    for (const seen of [byPage, byWindow, previews]) seen.length = 0;
    page.remove();
    expect([byPage, byWindow, previews]).toEqual([[{ file: null }], [{ file: null }], [{ file: null }]]);
  });

  test('who listens on the step itself hears that it is over too, taken away alone or with what it stood in', async () => {
    for (const whole of [false, true]) {
      const page = document.createElement('div');
      document.body.append(page);
      const element = await step();
      page.append(element);
      await settle(element);
      const heard = record<LookPreview>(element, 'look-preview');
      previews.length = 0;
      (whole ? page : element).remove();
      expect([heard, previews]).toEqual([[{ file: null }], [{ file: null }]]);
    }
  });

  test('keeping it reports the theme with its name, where its CSS is from and whether it is of someone else', async () => {
    const css = { version: 2, text: '::part(tile) { color: red; }' };
    const element = await step({ ...MINE, css }, { cssFrom: 'other', takenIn: true });
    const saved = record<LookSave>(document.body, 'look-save');
    const closed = record(document.body, 'style-close');
    await choose(element, '.icons', 'lucide');
    find(element, 'mh-text-field').dispatchEvent(new CustomEvent('input', { detail: { value: '  Avond  ' }, bubbles: true, composed: true }));
    await settle(element);
    find(element, '.save').click();
    expect(saved).toEqual([{ file: { ...now_(saved), name: 'Avond' }, poor: expect.any(Number), cssFrom: 'other', takenIn: true }]);
    expect(saved[0]!.file.css).toEqual(css);
    expect(picksOf(saved[0]!.file).icons).toBe('lucide');
    expect([previews.at(-1), closed.length]).toEqual([{ file: null }, 1]);
  });
  const now_ = (saved: LookSave[]): ThemeFile => saved[0]!.file;

  test('without a name it gets the usual one', async () => {
    const element = await step();
    const saved = record<LookSave>(document.body, 'look-save');
    find(element, '.save').click();
    expect(saved[0]!.file.name).toBe('Mijn thema');
  });

  test('with as many themes as there may be it says so, and there is no button to keep it', async () => {
    const element = await step(RUSTIG, { full: true });
    expect(text(element)).toContain('Er zijn al 50 thema’s. Verwijder er eerst een.');
    expect(find(element, '.save')).toBeNull();
  });

  test('a device that may only use sees nothing, and tries nothing', async () => {
    const element = await step(RUSTIG, { useOnly: true });
    expect(element.shadowRoot!.querySelector('*:not(style)')).toBeNull();
    element.remove();
    expect(previews).toEqual([]);
  });
});

describe('the letter of the text', () => {
  test('the three that were there set the knob, and take another choice away', async () => {
    const element = await step({ ...MINE, values: { both: { 'pick-letter': 'mono', 'tile-gap': '4px' }, dark: { 'font-family': 'asset:retro-letter' } } });
    await choose(element, '.text', 'serif');
    expect(now().knobs).toEqual({ weight: 700, letter: 'serif' });
    expect(now().values).toEqual({ both: { 'tile-gap': '4px' } });
    expect(find<MhLetterCards>(element, '.text').value).toBe('serif');
  });

  test('the six are a choice of their own', async () => {
    const element = await step({ ...MINE, values: { both: { 'font-family': 'asset:retro-letter' } } });
    expect(find<MhLetterCards>(element, '.text').value).toBe('asset:retro-letter');
    await choose(element, '.text', 'narrow');
    expect(now().values).toEqual({ both: { 'pick-letter': 'narrow' } });
    expect(computeLook(styleOf(now()), { seed: '#3a5ba9', mode: 'dark', density: 'comfortable' }, false)['--font-family']).toBe(LETTER_STACKS.narrow);
  });

  test('one of the house stands in the theme as its file, with Google Sans behind it', async () => {
    const element = await step(withPicks({ ...MINE, knobs: { letter: 'serif' } }, { letter: 'mono' }));
    expect(await pick(element, '.text', 'asset:retro-letter')).toEqual(['font']);
    expect(now().values).toEqual({ both: { 'tile-gap': '4px', 'font-family': 'asset:retro-letter' } });
    const tokens = computeLook(styleOf(now()), { seed: '#3a5ba9', mode: 'light', density: 'comfortable' }, false);
    expect(tokens['--font-family']).toContain('own-retro-letter');
    expect(tokens['--font-family-safe']).toBe(LETTER_STACKS.sans);
    const cards = find<MhLetterCards>(element, '.text');
    expect([cards.value, cards.own, cards.behind]).toEqual(['asset:retro-letter', ['asset:retro-letter'], 'Google Sans']);
    // it stays to go back to
    await choose(element, '.text', 'sans');
    expect([cards.value, cards.own]).toEqual(['sans', ['asset:retro-letter']]);
    await choose(element, '.text', 'asset:retro-letter');
    expect(now().values!.both!['font-family']).toBe('asset:retro-letter');
  });

  test('nothing chosen in Bestanden changes nothing', async () => {
    const element = await step();
    await pick(element, '.text', null);
    expect(previews).toHaveLength(1);
  });

  test('the empty base has no knobs, so there they are kept in another way', async () => {
    const element = await step(EMPTY);
    expect(find<MhLetterCards>(element, '.text').value).toBe('system');
    for (const letter of ['sans', 'serif', 'system'] as const) {
      await choose(element, '.text', letter);
      expect(computeLook(styleOf(now()), { seed: '#3a5ba9', mode: 'light', density: 'comfortable' }, false)['--font-family']).toBe(LETTER_STACKS[letter]);
      expect(find<MhLetterCards>(element, '.text').value).toBe(letter);
    }
  });
});

describe('the letter of headings', () => {
  test('that of the text, any that come with the app, or one of the house', async () => {
    const element = await step();
    const cards = find<MhLetterCards>(element, '.display');
    expect([cards.value, cards.same, cards.compact]).toEqual(['same', true, true]);
    await choose(element, '.display', 'narrow');
    expect(now().values).toEqual({ both: { 'pick-display': 'narrow' } });
    expect(await pick(element, '.display', 'asset:retro-letter')).toEqual(['font']);
    expect(now().values).toEqual({ both: { 'font-display': 'asset:retro-letter' } });
    expect([cards.value, find<MhLetterCards>(element, '.text').own]).toEqual(['asset:retro-letter', ['asset:retro-letter']]);
    await choose(element, '.display', 'same');
    expect(now().values).toBeUndefined();
    expect(now().format).toBe(1);
  });
});

describe('the icons', () => {
  test('a set, and Material takes the choice away', async () => {
    const element = await step();
    expect(find<ChoiceBase>(element, '.icons').value).toBe('material');
    await choose(element, '.icons', 'tabler');
    expect(picksOf(now()).icons).toBe('tabler');
    await choose(element, '.icons', 'material');
    expect(now().values).toBeUndefined();
  });
});

describe('the shape of tiles', () => {
  test('round and square set the knob and take the shape away; another shape leaves the knob', async () => {
    const element = await step(MINE);
    const picker = find<MhShapePicker>(element, '.tile');
    expect(picker.value).toBe('round');
    await choose(element, '.tile', 'square-corners');
    expect([now().knobs.roundness, picker.value]).toEqual(['square', 'square-corners']);
    await choose(element, '.tile', 'pill');
    expect([now().knobs.roundness, now().values!.both!['pick-tile-shape'], picker.value]).toEqual(['square', 'pill', 'pill']);
    await choose(element, '.tile', 'square-corners');
    expect([now().knobs.roundness, now().values]).toEqual(['square', MINE.values]);
    await choose(element, '.tile', 'round');
    expect([now().knobs.roundness, picker.value]).toEqual(['round', 'round']);
  });

  test('coming back from a shape to round corners keeps how round they were', async () => {
    const element = await step(withPicks({ ...MINE, knobs: { roundness: 'very-round' } }, { tileShape: { shape: 'flower' } }));
    await choose(element, '.tile', 'round');
    expect(now().knobs).toEqual({ roundness: 'very-round' });
  });

  test('the empty base is square, and can be round too', async () => {
    const element = await step(EMPTY);
    const [picker, radius] = [find<MhShapePicker>(element, '.tile'), () => computeLook(styleOf(now()), { seed: '#3a5ba9', mode: 'light', density: 'comfortable' }, false)['--shape-lg']];
    expect([picker.value, radius()]).toEqual(['square-corners', '0px']);
    await choose(element, '.tile', 'round');
    expect([picker.value, radius()]).toEqual(['round', '16px']);
    await choose(element, '.tile', 'square-corners');
    expect([picker.value, radius()]).toEqual(['square-corners', '0px']);
  });

  test('a drawing of the house is measured as it will be drawn, and kept with its room', async () => {
    const element = await step();
    expect(await pick(element, '.tile', 'asset:ster')).toEqual(['icon']);
    expect(readRoom).toHaveBeenLastCalledWith(ownShapeAddress(SVG));
    expect(now().values!.both!['pick-tile-shape']).toBe('asset:ster 10 12 10 14');
    const picker = find<MhShapePicker>(element, '.tile');
    expect([picker.value, picker.own]).toEqual(['asset:ster', ['asset:ster']]);
  });

  test('one with too little room says so, and changes nothing', async () => {
    const element = await step();
    vi.mocked(readRoom).mockResolvedValue(null);
    await pick(element, '.tile', 'asset:dun');
    expect(previews).toHaveLength(1);
    expect(text(element)).toContain('In deze tekening is te weinig ruimte voor de tekst van een tegel.');
    expect(find<MhShapePicker>(element, '.tile').value).toBe('round');
    await choose(element, '.tile', 'pill');
    expect(text(element)).not.toContain('te weinig ruimte');
  });

  test('the picker never keeps showing a drawing that was not taken, however often it is asked for', async () => {
    const element = await step();
    const picker = find<MhShapePicker>(element, '.tile');
    await choose(element, '.tile', 'pill');
    vi.mocked(readRoom).mockResolvedValue(null);
    for (let i = 0; i < 2; i += 1) {
      await choose(element, '.tile', 'asset:dun');
      expect([picker.value, picksOf(now()).tileShape]).toEqual(['pill', { shape: 'pill' }]);
      expect(text(element)).toContain('In deze tekening is te weinig ruimte voor de tekst van een tegel.');
    }
  });

  test('a drawing that is gone, or whose contents do not come, is told as that and not as one without room', async () => {
    const element = await step(withPicks(RUSTIG, { tileShape: { file: 'asset:weg', room: [10, 12, 10, 14] } }));
    const picker = find<MhShapePicker>(element, '.tile');
    await choose(element, '.tile', 'pill');
    for (let i = 0; i < 2; i += 1) {
      await choose(element, '.tile', 'asset:weg');
      expect([picker.value, picksOf(now()).tileShape]).toEqual(['pill', { shape: 'pill' }]);
      expect(text(element)).toContain('Deze tekening staat niet in Bestanden of kon niet gelezen worden.');
      expect(text(element)).not.toContain('te weinig ruimte');
    }
    await choose(element, '.tile', 'round');
    expect(text(element)).not.toContain('Deze tekening');
  });

  test('a measurement that comes in after another shape was chosen does nothing, also when that is the one it had', async () => {
    let done = (_room: Room | null): void => {};
    vi.mocked(readRoom).mockImplementation(() => new Promise((resolve) => { done = resolve; }));
    const element = await step();
    const picker = find<MhShapePicker>(element, '.tile');
    await choose(element, '.tile', 'pill');
    await choose(element, '.tile', 'asset:ster');
    await choose(element, '.tile', 'pill');
    done([0, 0, 0, 0]);
    await settle(element);
    expect([picker.value, picksOf(now()).tileShape]).toEqual(['pill', { shape: 'pill' }]);
    // nor does one that would have been refused say so
    await choose(element, '.tile', 'asset:ster');
    await choose(element, '.tile', 'pill');
    done(null);
    await settle(element);
    expect(text(element)).not.toContain('te weinig ruimte');
    await choose(element, '.tile', 'asset:ster');
    await undo(element);
    done([0, 0, 0, 0]);
    await settle(element);
    expect([picker.value, picksOf(now()).tileShape]).toEqual(['round', null]);
  });

  test('a choice of something else while a drawing is measured does not undo it', async () => {
    let done = (_room: Room | null): void => {};
    vi.mocked(readRoom).mockReturnValue(new Promise((resolve) => { done = resolve; }));
    const element = await step();
    await choose(element, '.tile', 'asset:ster');
    await choose(element, '.icons', 'lucide');
    done([0, 0, 0, 0]);
    await settle(element);
    expect([picksOf(now()).icons, picksOf(now()).tileShape]).toEqual(['lucide', { file: 'asset:ster', room: [0, 0, 0, 0] }]);
  });

  test('a measurement that comes in after the window closed does nothing', async () => {
    let done = (_room: Room | null): void => {};
    vi.mocked(readRoom).mockReturnValue(new Promise((resolve) => { done = resolve; }));
    const element = await step();
    await pick(element, '.tile', 'asset:ster');
    element.remove();
    done([0, 0, 0, 0]);
    await settle(element);
    expect(previews.at(-1)).toEqual({ file: null });
  });

  test('the kinds whose content did not fit are named, only with a shape', async () => {
    const element = await step(RUSTIG, { found: [{ kind: 'climate', found: 'outside' }, { kind: 'climate', found: 'small' }, { kind: 'light', found: 'low' }, { kind: 'cover', found: 'small' }, { kind: 'hero', found: 'small' }] });
    expect(text(element)).not.toContain('hun gewone vorm');
    await choose(element, '.tile', 'heart');
    expect(text(element)).toContain('omdat hun inhoud niet in de vorm past: Klimaat, Zonwering.');
  });
});

describe('the shape of the icon', () => {
  test('off and on each for itself; the one it had is no choice', async () => {
    const element = await step();
    const [off, on] = [find<MhShapePicker>(element, '.icon-off'), find<MhShapePicker>(element, '.icon-on')];
    expect([off.value, on.value, off.icon, on.icon]).toEqual(['circle', 'cookie-12', true, true]);
    await choose(element, '.icon-on', 'heart');
    expect(now().values).toEqual({ both: { 'pick-icon-on': 'heart' } });
    expect(await pick(element, '.icon-off', 'asset:ster')).toEqual(['icon']);
    expect(now().values).toEqual({ both: { 'pick-icon-on': 'heart', 'pick-icon-off': 'asset:ster' } });
    expect(readRoom).not.toHaveBeenCalled();
    await choose(element, '.icon-on', 'cookie-12');
    await choose(element, '.icon-off', 'circle');
    expect(now().values).toBeUndefined();
  });
});

describe('the movement', () => {
  const slides = (element: MhStyleStep, type: 'spring' | 'spring-slide', bounce: number, damping: number): boolean =>
    find(element, '.motion').dispatchEvent(new CustomEvent(type, { detail: { bounce, damping }, bubbles: true, composed: true }));

  test('four, and the springy one is no choice', async () => {
    const element = await step();
    const cards = find<MhMotionCards>(element, '.motion');
    expect(cards.value).toBe('springy');
    await choose(element, '.motion', 'calm');
    expect(picksOf(now()).motion).toBe('calm');
    await choose(element, '.motion', 'spring');
    expect(picksOf(now()).motion).toEqual({ bounce: cards.bounce, damping: cards.damping });
    await choose(element, '.motion', 'springy');
    expect(now().values).toBeUndefined();
  });

  test('while a slider moves the dashboard follows at most once per frame, and all of it is one step', async () => {
    const element = await step();
    await choose(element, '.motion', 'spring');
    const before = previews.length;
    for (const bounce of [65, 70, 75]) slides(element, 'spring-slide', bounce, 40);
    expect([previews.length, frames.length]).toEqual([before, 1]);
    frames[0]!(0);
    expect(previews).toHaveLength(before + 1);
    expect(picksOf(now()).motion).toEqual({ bounce: 75, damping: 40 });
    slides(element, 'spring-slide', 80, 40);
    slides(element, 'spring', 85, 40);
    await settle(element);
    expect(picksOf(now()).motion).toEqual({ bounce: 85, damping: 40 });
    const after = previews.length;
    for (const run of frames.splice(1)) run(0);
    expect(previews).toHaveLength(after);
    await undo(element);
    expect(picksOf(now()).motion).toEqual({ bounce: 60, damping: 40 });
    // the next time it is dragged is another step
    slides(element, 'spring', 5, 5);
    slides(element, 'spring', 10, 5);
    await settle(element);
    await undo(element);
    expect(picksOf(now()).motion).toEqual({ bounce: 5, damping: 5 });
  });

  test('the empty base stands still, and can be made to move', async () => {
    const element = await step(EMPTY);
    const [cards, moves] = [find<MhMotionCards>(element, '.motion'), () => computeLook(styleOf(now()), { seed: '#3a5ba9', mode: 'light', density: 'comfortable' }, false)['--motion-spatial']];
    expect([cards.value, moves()]).toEqual(['none', '0ms']);
    await choose(element, '.motion', 'springy');
    expect([cards.value, moves()]).toEqual(['springy', '500ms cubic-bezier(.38,1.21,.22,1)']);
    await choose(element, '.motion', 'calm');
    expect([cards.value, moves()]).toEqual(['calm', '350ms cubic-bezier(.34,.8,.34,1)']);
  });
});

describe('an own icon for a kind', () => {
  const IN_USE: IconInUse[] = [
    { icon: 'lightbulb', name: 'Lamp licht', count: 4, real: 0 }, { icon: 'lock', name: 'Slot dicht', count: 1, real: 1 }, { icon: 'sensors', name: 'Sensor', count: 3, real: 1 },
  ];
  type Icon = HTMLElement & { name: string; file: { address: string; colours: boolean } | null };
  const filesOf = (files: Partial<SeenFile>[]) => filesContext(fakeFiles(files.map((file) => ({ kind: 'icon', ...file }))));
  const kinds = (element: MhStyleStep) => [...element.shadowRoot!.querySelectorAll<HTMLElement>('.kinds > .kind')];
  const list = (element: MhStyleStep) => [...element.shadowRoot!.querySelectorAll<HTMLElement>('.which button')];
  const notes = (element: MhStyleStep) => [...element.shadowRoot!.querySelectorAll('.kinds mh-note')].map((note) => note.textContent!.trim());
  const words = (of: Element) => of.textContent!.replace(/\s+/g, ' ').trim();
  async function replace(element: MhStyleStep, at: number, ref: string | null): Promise<string[]> {
    if (list(element).length === 0) find(element, '.add-kind').click();
    await settle(element);
    const kind = answers(ref);
    list(element)[at]!.click();
    await answered(element);
    return kind;
  }
  /** The window that was asked something is closed, and the focus went where it goes after that. */
  async function answered(element: MhStyleStep): Promise<void> {
    await settle(element);
    for (const run of frames.splice(0)) run(0);
  }
  const withIcons = (icons: Record<string, string>): ThemeFile => ({ ...MINE, values: { both: Object.fromEntries(Object.entries(icons).map(([icon, value]) => [`icon-file-${icon}`, value])) } });

  test('there is nothing about it until the app knows which icons are in use, or in a house without files', async () => {
    expect(text(await step())).not.toContain('Eigen icoon voor een soort');
    expect(text(await step(RUSTIG, { iconsInUse: IN_USE, files: undefined }))).not.toContain('Eigen icoon voor een soort');
    expect(text(await step(RUSTIG, { iconsInUse: [] }))).not.toContain('Eigen icoon voor een soort');
    expect(text(await step(RUSTIG, { iconsInUse: IN_USE }))).toContain('Eigen icoon voor een soort');
  });

  test('first the icon that is replaced, with how many tiles have it, then a file', async () => {
    const element = await step(RUSTIG, { iconsInUse: IN_USE });
    const add = find<HTMLElement & { expanded: string }>(element, '.add-kind');
    expect([add.textContent, add.expanded, list(element)]).toEqual(['Icoon vervangen', 'false', []]);
    add.click();
    await settle(element);
    expect(add.expanded).toBe('true');
    expect(find(element, '.which').getAttribute('aria-label')).toBe('Welk icoon vervang je?');
    expect(list(element).map(words)).toEqual(['Lamp licht op 4 tegels', 'Slot dicht op 1 tegel', 'Sensor op 3 tegels']);
    expect(await replace(element, 0, 'asset:ster')).toEqual(['icon']);
    expect(picksOf(now()).iconFiles).toEqual({ lightbulb: { file: 'asset:ster', colours: false } });
    // the old one beside the new one, and it cannot be chosen once more
    const [kind] = kinds(element);
    const [old, own] = [...kind!.querySelectorAll<Icon>('.swap mh-icon')].filter(({ name }) => name === 'lightbulb');
    expect([old!.file, own!.file!.colours, own!.file!.address]).toEqual([null, false, expect.stringContaining('/api/file/')]);
    expect(words(kind!)).toContain('Lamp licht');
    expect(words(kind!)).toContain('ster');
    expect(list(element)).toEqual([]);
    expect(element.shadowRoot!.activeElement).toBe(add);
    add.click();
    await settle(element);
    expect(list(element).map(words)).toEqual(['Slot dicht op 1 tegel', 'Sensor op 3 tegels']);
  });

  test('without a file nothing changes, and the list is still there to choose from', async () => {
    const element = await step(RUSTIG, { iconsInUse: IN_USE });
    const count = previews.length;
    await replace(element, 1, null);
    expect([previews.length, list(element).length]).toEqual([count, 3]);
    expect(element.shadowRoot!.activeElement).toBe(list(element)[1]);
  });

  test('its own colours, another file and taking it away are each a step', async () => {
    const element = await step(withIcons({ lightbulb: 'asset:ster' }), { iconsInUse: IN_USE });
    const toggle = find<HTMLElement & { checked: boolean; label: string }>(element, '.kind mh-switch');
    expect([toggle.checked, toggle.label]).toEqual([false, 'Eigen kleuren: Lamp licht']);
    toggle.dispatchEvent(new CustomEvent('change', { detail: { checked: true }, bubbles: true, composed: true }));
    await settle(element);
    expect(picksOf(now()).iconFiles).toEqual({ lightbulb: { file: 'asset:ster', colours: true } });
    const asked = answers('asset:dun');
    find(element, '.kind .other').click();
    await answered(element);
    expect([asked, picksOf(now()).iconFiles]).toEqual([['icon'], { lightbulb: { file: 'asset:dun', colours: true } }]);
    expect(element.shadowRoot!.activeElement).toBe(find(element, '.kind .other'));
    const away = find<MhButton>(element, '.kind .away');
    expect(away.label).toBe('Eigen icoon voor Lamp licht weghalen');
    away.click();
    await settle(element);
    expect([picksOf(now()).iconFiles, kinds(element)]).toEqual([{}, []]);
    expect(element.shadowRoot!.activeElement).toBe(find(element, '.add-kind'));
    for (const file of ['asset:dun', 'asset:ster', 'asset:ster']) {
      await undo(element);
      expect(picksOf(now()).iconFiles['lightbulb']!.file).toBe(file);
    }
  });

  test('where all of its tiles say a real state it has one colour, and none of somebody else', async () => {
    const files = filesOf([{ name: 'ster', from: 'package' }, { name: 'dun' }]);
    const element = await step(RUSTIG, { iconsInUse: IN_USE, files });
    await replace(element, 1, 'asset:ster');
    expect(picksOf(now()).iconFiles).toEqual({});
    expect(notes(element)).toEqual(['ster Dit icoon is van een ander en kan hier niet. Op een slot, garagedeur, alarm en alarmsensor staat alleen een icoon uit dit huis.']);
    expect(find(element, '.kinds mh-note').getAttribute('role')).toBe('alert');
    await replace(element, 1, 'asset:dun');
    expect(notes(element)).toEqual([]);
    expect(picksOf(now()).iconFiles).toEqual({ lock: { file: 'asset:dun', colours: false } });
    expect(find(element, '.kind mh-switch')).toBeNull();
    expect(words(kinds(element)[0]!)).toContain('heeft een icoon altijd één kleur');
    // some do and some do not: then it is a choice, and a lock passes over it by itself
    await replace(element, 1, 'asset:ster');
    expect(picksOf(now()).iconFiles['sensors']).toEqual({ file: 'asset:ster', colours: false });
    expect(find(element, '.kind mh-switch')).not.toBeNull();
  });

  test('one that looks like an alarm: from somebody else not at all, from this house with a warning once it has its colours', async () => {
    const files = filesOf([{ name: 'ster', noTile: true }, { name: 'tulp', colours: ['#ba1a1a'], average: '#ba1a1a' }]);
    const element = await step(RUSTIG, { iconsInUse: IN_USE, files });
    await replace(element, 0, 'asset:ster');
    expect([picksOf(now()).iconFiles, notes(element)]).toEqual([{}, ['ster Dit icoon is van een ander en lijkt op een alarm; het kan niet op een tegel.']]);
    expect(notes(await step(withIcons({ lightbulb: 'asset:tulp' }), { iconsInUse: IN_USE, files }))).toEqual([]);
    expect(notes(await step(withIcons({ lightbulb: 'asset:tulp colours' }), { iconsInUse: IN_USE, files }))).toEqual(['Dit icoon lijkt op een alarm.']);
  });

  test('of a file that is not there it says so, and an icon that no tile shows can still be taken away', async () => {
    const element = await step(withIcons({ lightbulb: 'asset:weg', 'mode-fan': 'asset:ster', 'oven-gen': 'asset:ster' }), { iconsInUse: IN_USE });
    expect(notes(element)).toEqual(['Dit icoon staat niet meer in Bestanden. Je ziet het gewone icoon.']);
    expect(kinds(element).map((kind) => kind.querySelector('.label b')!.textContent)).toEqual(['Lamp licht', 'Ventilator', 'Koken']);
    expect(kinds(element)[2]!.querySelector<MhButton>('.away')!.label).toBe('Eigen icoon voor Koken weghalen');
    kinds(element)[2]!.querySelector<HTMLElement>('.away')!.click();
    await settle(element);
    expect(kinds(element)).toHaveLength(2);
  });

  test('what can be done with one stays together, for beside a long name there is not always room for it', async () => {
    const element = await step(withIcons({ dishwasher: 'asset:ster' }), { iconsInUse: IN_USE });
    const [kind] = kinds(element);
    expect(kind!.querySelector('.label b')!.textContent).toBe('Huishoudelijk apparaat');
    const [other, away] = [kind!.querySelector('.other')!, kind!.querySelector('.away')!];
    expect([other.parentElement === away.parentElement, other.parentElement!.children.length]).toEqual([true, 2]);
  });

  test('the focus stays in the window when nothing is left to replace', async () => {
    const element = await step(withIcons({ 'mode-fan': 'asset:ster', 'oven-gen': 'asset:ster' }), { iconsInUse: [] });
    expect(find(element, '.add-kind')).toBeNull();
    for (const left of ['.kind .other', '.undo']) {
      find(element, '.kind .away').click();
      await settle(element);
      expect(element.shadowRoot!.activeElement).toBe(find(element, left));
    }
  });

  test('sixty of them is as many as there can be', async () => {
    const many = Object.fromEntries(Array.from({ length: 60 }, (_, at) => [`one-${at}`, 'asset:ster']));
    expect(find(await step(withIcons(many), { iconsInUse: IN_USE }), '.add-kind')).toBeNull();
    const { 'one-0': _one, ...less } = many;
    expect(find(await step(withIcons(less), { iconsInUse: IN_USE }), '.add-kind')).not.toBeNull();
  });
});

describe('one choice back', () => {
  test('each time one more, until it is as it began', async () => {
    const element = await step();
    const button = find<MhButton>(element, '.undo');
    expect([button.label, button.disabled]).toEqual(['Laatste keuze ongedaan maken', true]);
    const start = now();
    await choose(element, '.text', 'mono');
    await choose(element, '.tile', 'pill');
    expect(button.disabled).toBe(false);
    await undo(element);
    expect([picksOf(now()).tileShape, picksOf(now()).letter, find<MhShapePicker>(element, '.tile').value]).toEqual([null, 'mono', 'round']);
    await undo(element);
    expect(now()).toBe(start);
    expect(button.disabled).toBe(true);
    // the button is off now, so the keyboard goes on from beside it
    expect(element.shadowRoot!.activeElement).toBe(find(element, '.lead'));
  });

  test('what was tried stays while the files of the house change, and while the theme it began with does', async () => {
    const element = await step();
    await choose(element, '.text', 'mono');
    const [file, count] = [now(), previews.length];
    element.files = filesContext(fakeFiles(FILES));
    element.base = { ...RUSTIG };
    await settle(element);
    expect([previews.length, find<MhLetterCards>(element, '.text').value]).toEqual([count, 'mono']);
    await choose(element, '.icons', 'lucide');
    expect(now()).toEqual(withPicks(file, { icons: 'lucide' }));
  });
});

describe('what is hard to read', () => {
  const POOR: ThemeFile = { ...MINE, values: { light: { 'tile-bg': '#ffffff', 'tile-fg': '#eeeeee' } } };
  test('is counted, and can be mended, which is a step as well', async () => {
    const element = await step(POOR);
    const saved = record<LookSave>(document.body, 'look-save');
    expect(text(element)).toMatch(/Op \d+ plekken is tekst slecht te lezen/);
    find(element, '.fix').click();
    await settle(element);
    expect(text(element)).not.toMatch(/slecht te lezen/);
    expect(element.shadowRoot!.activeElement).toBe(find(element, '.undo'));
    find(element, '.save').click();
    expect(saved[0]!.poor).toBe(0);
  });
  test('a veil over a photo that is too thin says so, and its button is not about a colour', async () => {
    const { pixels, width, height } = drawn(eveningLake);
    const files = filesContext(fakeFiles([{ name: 'avondmeer' }], {}, { avondmeer: lightText(lightMapOf(pixels, width, height)) }));
    const element = await step({ ...RUSTIG, format: 2, values: { both: { 'page-photo': 'asset:avondmeer', 'page-veil': '10%' } } }, { files });
    await vi.waitFor(() => expect(text(element)).toContain('De sluier over de foto is te zwak'));
    expect(find(element, '.fix').textContent).toBe('Leesbaar maken');
    find(element, '.fix').click();
    await settle(element);
    expect(now().values).toEqual({ both: { 'page-photo': 'asset:avondmeer' } });
    expect(find(element, '.fix')).toBeNull();
    expect(find(await step(POOR), '.fix').textContent).toBe('Kleur aanpassen');
  });
  test('nothing is said where all of it can be read', async () => {
    expect(find(await step(), '.fix')).toBeNull();
  });
});

describe('icons that move', () => {
  type Choice = ChoiceBase & { options: { id: string; label: string }[] };
  const living = (element: MhStyleStep) => find<Choice>(element, '.living');
  const HELP = 'Een icoon beweegt zolang het apparaat aan staat, zoals een ventilator die draait. Niet bij een alarm, ’s nachts, bij minder beweging of bij Zuinig tekenen.';
  const SET = 'Met deze iconen draait of pulseert alleen het hele icoon.';

  test('off or on, off unless somebody chose it, between the icons and the shape of tiles, with what it does', async () => {
    const element = await step(RUSTIG, { livingIcons: true });
    expect([...element.shadowRoot!.querySelectorAll('h3')].map((heading) => heading.textContent)).toEqual([
      'Letter voor tekst', 'Letter voor koppen en grote getallen', 'Iconen', 'Levende iconen', 'Vorm van tegels', 'Vorm van het icoon', 'Beweging',
    ]);
    expect([living(element).label, living(element).options.map(({ id, label }) => [id, label]), living(element).value]).toEqual(['Levende iconen', [['off', 'Uit'], ['on', 'Aan']], 'off']);
    expect(text(element)).toContain(HELP);
    expect(living(await step({ ...MINE, values: { both: { 'pick-living': 'on' } } }, { livingIcons: true })).value).toBe('on');
  });

  test('it is one step, shown at once, that can be taken back like every other', async () => {
    const element = await step(MINE, { livingIcons: true });
    const count = previews.length;
    await choose(element, '.living', 'on');
    expect([previews.length, picksOf(now()).living, now().values!.both!['pick-living']]).toEqual([count + 1, true, 'on']);
    await choose(element, '.icons', 'lucide');
    await undo(element);
    expect([picksOf(now()).living, picksOf(now()).icons, living(element).value]).toEqual([true, null, 'on']);
    await undo(element);
    expect([picksOf(now()).living, living(element).value, now().values]).toEqual([false, 'off', MINE.values]);
    await choose(element, '.living', 'on');
    await choose(element, '.living', 'off');
    expect(now().values).toEqual(MINE.values);
  });

  test('with another set of icons it says that only the whole icon moves', async () => {
    const element = await step(RUSTIG, { livingIcons: true });
    expect(text(element)).not.toContain(SET);
    await choose(element, '.icons', 'phosphor');
    expect(text(element)).toContain(SET);
  });

  test('the arrow keys choose, and a reader hears the choices', async () => {
    const element = await step(RUSTIG, { livingIcons: true });
    const group = living(element).shadowRoot!;
    const chosen = () => group.querySelector<HTMLElement>('[aria-checked="true"]')!;
    expect([group.querySelector('[role="radiogroup"]')!.getAttribute('aria-label'), chosen().tabIndex]).toEqual(['Levende iconen', 0]);
    chosen().focus();
    key(chosen(), 'ArrowRight');
    await settle(element);
    expect([picksOf(now()).living, chosen().dataset['id']]).toEqual([true, 'on']);
  });
});

test('at the end it says where a letter of the house never comes, and nothing is said of living icons until the app draws them', async () => {
  const element = await step();
  expect(text(element)).toContain('Een letter uit Bestanden komt nooit in een alarm');
  expect(text(element)).not.toContain('Levende iconen');
  expect([...element.shadowRoot!.querySelectorAll('h3')].map((heading) => heading.textContent)).toEqual([
    'Letter voor tekst', 'Letter voor koppen en grote getallen', 'Iconen', 'Vorm van tegels', 'Vorm van het icoon', 'Beweging',
  ]);
});
