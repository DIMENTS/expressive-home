// @vitest-environment happy-dom
import { evenColumns } from '../../../src/ui/parts/card-choice';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { SeenFile } from '../../../src/files/types';
import { t as dutch } from '../../../src/i18n';
import { LETTER_STACKS } from '../../../src/theme/letters';
import { SHAPE_NAMES, shapeText, tileShapeText } from '../../../src/theme/shapes';
import { springCurve } from '../../../src/theme/spring';
import { ICONS } from '../../../src/ui/icons/icons';
import { loadSet, SET_COUNTS } from '../../../src/ui/icons/sets/index';
import type { SetDrawings } from '../../../src/ui/icons/sets/types';
import { ownShapeAddress } from '../../../src/ui/own-shape';
import type { MhButton } from '../../../src/ui/parts/button';
import type { ChoiceBase } from '../../../src/ui/parts/choice-group';
import type { MhIcon } from '../../../src/ui/parts/icon';
import { curvePoints } from '../../../src/ui/parts/motion-cards';
import type { MhSlider } from '../../../src/ui/parts/slider';
import '../../../src/ui/parts/icon-set-cards';
import '../../../src/ui/parts/letter-cards';
import '../../../src/ui/parts/shape-picker';
import { fakeFiles, filesContext } from '../../helpers/files';
import { fakeSight } from '../../helpers/sight';

vi.mock('../../../src/ui/icons/sets/index', async (actual) => ({ ...await actual<object>(), loadSet: vi.fn() }));

/** Sets as the test lets them come in; the page asks for each of them once. */
const sets: { set: string; comes(): void; fails(): void }[] = [];

beforeEach(() => {
  // nothing says what is in sight, so all of it is
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.mocked(loadSet).mockImplementation((set) => new Promise<SetDrawings>((done, fail) => {
    sets.push({ set, comes: () => done({ box: '0 0 24 24', line: true, icons: {} }), fails: () => fail(new Error('not there')) });
  }));
});
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.useRealTimers(); });

type Cards = 'mh-letter-cards' | 'mh-icon-set-cards' | 'mh-shape-picker' | 'mh-motion-cards';
async function cards<Tag extends Cards>(tag: Tag, set: Partial<HTMLElementTagNameMap[Tag]> = {}): Promise<HTMLElementTagNameMap[Tag]> {
  const element = document.createElement(tag);
  Object.assign(element, { label: 'Kies', ...set });
  document.body.append(element);
  await settle(element);
  return element;
}
async function settle(element: ChoiceBase): Promise<void> {
  for (let i = 0; i < 4; i += 1) {
    await Promise.resolve();
    await element.updateComplete;
  }
}
const find = <T extends HTMLElement>(element: HTMLElement, selector: string): T => element.shadowRoot!.querySelector<T>(selector)!;
const all = <T extends HTMLElement>(element: HTMLElement, selector: string): T[] => [...element.shadowRoot!.querySelectorAll<T>(selector)];
const radios = (element: HTMLElement): HTMLElement[] => all(element, '[role="radio"]');
const card = (element: HTMLElement, id: string): HTMLElement => find(element, `[data-id="${id}"]`);
const names = (element: HTMLElement): (string | null)[] => radios(element).map((radio) => radio.getAttribute('aria-label'));
const press = (on: HTMLElement, key: string): boolean => on.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true }));
/** What it tells, in order. */
function heard(element: HTMLElement, type: string): unknown[] {
  const told: unknown[] = [];
  element.addEventListener(type, (event) => { told.push((event as CustomEvent).detail); });
  return told;
}

describe.each([
  ['mh-letter-cards', 'mono', 'sans', 'narrow'],
  ['mh-icon-set-cards', 'lucide', 'material', 'tabler'],
  ['mh-shape-picker', 'pill', 'round', 'flower'],
  ['mh-motion-cards', 'calm', 'springy', 'spring'],
] as const)('%s is one group to choose from', (tag, chosen, first, last) => {
  test('with a name, one stop for Tab, and the chosen card says that it is', async () => {
    const element = await cards(tag, { value: chosen });
    expect(find(element, '[role="radiogroup"]').getAttribute('aria-label')).toBe('Kies');
    expect(radios(element).filter((radio) => radio.tabIndex === 0)).toEqual([card(element, chosen)]);
    expect(radios(element).filter((radio) => radio.getAttribute('aria-checked') === 'true')).toEqual([card(element, chosen)]);
    expect(names(element).every(Boolean)).toBe(true);
  });

  test('the arrows, Home and End move and choose, and the focus goes along', async () => {
    const element = await cards(tag, { value: chosen });
    const told = heard(element, 'change');
    card(element, chosen).focus();
    expect(press(card(element, chosen), 'End')).toBe(false);
    await settle(element);
    expect(element.shadowRoot!.activeElement).toBe(card(element, last));
    press(card(element, last), 'Home');
    await settle(element);
    expect(element.shadowRoot!.activeElement).toBe(card(element, first));
    press(card(element, first), 'ArrowRight');
    await settle(element);
    const second = radios(element)[1]!;
    expect(element.shadowRoot!.activeElement).toBe(second);
    press(second, 'ArrowLeft');
    card(element, chosen).click();
    expect(told).toEqual([last, first, second.dataset['id'], first, chosen].map((value) => ({ value })));
  });
});

test.each([[9, 3, 3], [10, 3, 2], [4, 3, 2], [6, 5, 3], [6, 6, 6], [7, 3, 2], [5, 4, 3], [14, 6, 5], [3, 8, 3], [5, 2, 2], [4, 1, 1]])('%i cards where %i fit beside each other are laid in rows of %i', (count, most, columns) => {
  expect(evenColumns(count, most)).toBe(columns);
});

describe('the letters', () => {
  const RETRO = { name: 'retro-letter', kind: 'font' } satisfies Partial<SeenFile>;
  /** A browser that can load every font but a broken one, and says what is on the page. */
  function fonts() {
    const page = new Set<{ family: string }>();
    vi.stubGlobal('FontFace', class {
      constructor(readonly family: string, readonly bytes: Uint8Array) {}
      load() { return new TextDecoder().decode(this.bytes) === 'broken' ? Promise.reject(new Error('no font')) : Promise.resolve(this); }
    });
    Object.defineProperty(document, 'fonts', { configurable: true, value: page });
    return () => [...page].map(({ family }) => family);
  }
  afterEach(() => { document.body.replaceChildren(); Reflect.deleteProperty(document, 'fonts'); });
  const letterOf = (element: HTMLElement, id: string): string => card(element, id).querySelector<HTMLElement>('.sample')!.style.getPropertyValue('--_letter');

  test('each card has the sample in its own letter, with its name and who made it', async () => {
    const element = await cards('mh-letter-cards', { value: 'mono' });
    expect(names(element)).toEqual([
      'Google Sans, zoals nu', 'Systeem, zoals nu', 'Schreef, zoals nu', 'Klassiek, Fraunces', 'Vaste breedte, JetBrains Mono', 'Strak, Outfit',
      'Extra leesbaar, Atkinson Hyperlegible Next', 'Rond, Nunito', 'Smal, Oswald',
    ]);
    expect(card(element, 'mono').querySelector('.sample')!.textContent).toBe('Avond 21° ë €');
    expect(card(element, 'mono').querySelector('.sample')!.getAttribute('aria-hidden')).toBe('true');
    expect(card(element, 'mono').querySelector('.title')!.textContent).toBe('Vaste breedte');
    expect(card(element, 'mono').querySelector('.note')!.textContent).toBe('JetBrains Mono');
    for (const [id, stack] of Object.entries(LETTER_STACKS)) expect([id, letterOf(element, id)]).toEqual([id, stack]);
  });

  test('a card that is not in sight asks for nothing, and once it was seen it keeps its letter', async () => {
    const onPage = fonts();
    const { watched, tell } = fakeSight();
    const window_ = undefined as unknown as Element;
    const source = fakeFiles([RETRO]);
    const element = await cards('mh-letter-cards', { value: 'sans', own: ['asset:retro-letter'], files: filesContext(source) });
    expect(watched(window_)).toHaveLength(10);
    expect(Object.keys(LETTER_STACKS).map((id) => letterOf(element, id)).filter(Boolean)).toEqual([]);
    expect(source.bytes).not.toHaveBeenCalled();
    tell(window_, card(element, 'mono'), 0.5);
    await settle(element);
    expect(letterOf(element, 'mono')).toBe(LETTER_STACKS.mono);
    expect(letterOf(element, 'narrow')).toBe('');
    expect(source.bytes).not.toHaveBeenCalled();
    tell(window_, card(element, 'asset:retro-letter'), 0.5);
    await settle(element);
    await vi.waitFor(() => expect(onPage()).toEqual(['own-retro-letter']));
    expect(letterOf(element, 'asset:retro-letter')).toContain('own-retro-letter');
    expect(watched(window_)).toHaveLength(8);
    element.remove();
    expect(onPage()).toEqual([]);
    expect(watched(window_)).toEqual([]);
  });

  test('a letter of the house has the name of its file and where it is from, and says when it cannot be shown', async () => {
    fonts();
    const source = fakeFiles([RETRO, { name: 'stuk', kind: 'font' }], { stuk: new TextEncoder().encode('broken') });
    const element = await cards('mh-letter-cards', {
      value: 'asset:retro-letter', own: ['asset:retro-letter', 'asset:stuk', 'asset:weg'], files: filesContext(source), behind: 'Google Sans',
    });
    await vi.waitFor(() => expect(names(element).slice(9)).toEqual([
      'retro-letter, uit Bestanden', 'stuk, Dit lettertype kon niet geladen worden', 'weg, weg staat niet in Bestanden. Je ziet nu Google Sans.',
    ]));
    expect(card(element, 'asset:stuk').textContent).toContain('Dit lettertype kon niet geladen worden');
  });

  test('of more than the page can hold the chosen one is there with the last ones seen, and none of the others is called broken', async () => {
    const onPage = fonts();
    const { tell } = fakeSight();
    const window_ = undefined as unknown as Element;
    const own = ['a', 'b', 'c', 'd', 'e'].map((name) => `asset:${name}`);
    const files = filesContext(fakeFiles(own.map((ref) => ({ name: ref.slice(6), kind: 'font' }))));
    const element = await cards('mh-letter-cards', { value: 'asset:e', own, files });
    const shown = async (letters: string[]): Promise<void> => {
      await vi.waitFor(() => expect(onPage().sort()).toEqual(letters.map((name) => `own-${name}`)));
      await settle(element);
      expect(names(element).slice(9)).toEqual(['a', 'b', 'c', 'd', 'e'].map((name) => `${name}, uit Bestanden`));
    };
    for (const ref of own) {
      tell(window_, card(element, ref), 0.5);
      await settle(element);
    }
    await shown(['b', 'c', 'd', 'e']);
    element.value = 'asset:a';
    await settle(element);
    await shown(['a', 'c', 'd', 'e']);
  });

  test('one that is not there takes no place of one that is, and still says so', async () => {
    const onPage = fonts();
    const there = ['a', 'b', 'c', 'd'];
    const files = filesContext(fakeFiles(there.map((name) => ({ name, kind: 'font' }))));
    const element = await cards('mh-letter-cards', { value: 'asset:weg', own: [...there, 'weg'].map((name) => `asset:${name}`), files, behind: 'Google Sans' });
    await vi.waitFor(() => expect(onPage().sort()).toEqual(there.map((name) => `own-${name}`)));
    expect(names(element).slice(9)).toEqual([...there.map((name) => `${name}, uit Bestanden`), 'weg, weg staat niet in Bestanden. Je ziet nu Google Sans.']);
  });

  test('another one of the house is asked for beside the group, only where there are files', async () => {
    const element = await cards('mh-letter-cards', { value: 'sans' });
    expect(find(element, '.pick-own')).toBeNull();
    element.files = filesContext(fakeFiles([RETRO]));
    await settle(element);
    const told = heard(element, 'pick-own');
    const button = find<MhButton>(element, '.pick-own');
    expect(button.textContent).toBe('Uit Bestanden…');
    expect(button.closest('[role="radiogroup"]')).toBeNull();
    button.click();
    expect(told).toHaveLength(1);
  });

  test('for headings they are small, without a sample, and begin with that of the text', async () => {
    const element = await cards('mh-letter-cards', { value: 'same', same: true, compact: true });
    expect(names(element)).toHaveLength(10);
    expect(names(element)[0]).toBe('Zelfde als tekst');
    expect(card(element, 'mono').getAttribute('aria-label')).toBe('Vaste breedte');
    expect(find(element, '.sample')).toBeNull();
    expect(card(element, 'same').querySelector('mh-icon')!.getAttribute('name')).toBe('check');
    expect(card(element, 'mono').querySelector('mh-icon')).toBeNull();
  });
});

describe('the sets of icons', () => {
  test('six icons of each set, and how many of ours it has', async () => {
    const element = await cards('mh-icon-set-cards', { value: 'material' });
    const drawn = (id: string) => [...card(element, id).querySelectorAll<MhIcon>('mh-icon')];
    for (const id of ['material', 'phosphor', 'lucide', 'tabler']) {
      expect(drawn(id).map(({ name }) => name)).toEqual(['lightbulb', 'mode_fan', 'thermostat', 'lock', 'local_laundry_service', 'power']);
      expect(new Set(drawn(id).map(({ set }) => set))).toEqual(new Set([id]));
    }
    expect(names(element)).toEqual(['Material, zoals nu', 'Phosphor, Bezig met laden', 'Lucide, Bezig met laden', 'Tabler, Bezig met laden']);
    sets.find(({ set }) => set === 'phosphor')!.comes();
    sets.find(({ set }) => set === 'lucide')!.fails();
    await vi.waitFor(() => expect(names(element)).toEqual([
      'Material, zoals nu', `Phosphor, ${SET_COUNTS.phosphor} van ${Object.keys(ICONS).length}`, 'Lucide, Deze iconen konden niet geladen worden. Je ziet Material.', 'Tabler, Bezig met laden',
    ]));
  });
});

describe('the shapes', () => {
  const shapeOf = (element: HTMLElement, id: string): string => card(element, id).querySelector<HTMLElement>('.shape')!.style.getPropertyValue('--_shape');
  const more = (element: HTMLElement): MhButton => find<MhButton>(element, '.more');

  test('six for a tile, in the proportions of one, and all of them when asked', async () => {
    const element = await cards('mh-shape-picker', { value: 'round' });
    expect(names(element)).toEqual(['Afgerond', 'Hoekig', 'Pil', 'Koekje', 'Klaver', 'Bloem']);
    expect(shapeOf(element, 'pill')).toBe(tileShapeText('pill'));
    expect(shapeOf(element, 'cookie-12')).toBe(shapeText('cookie-12'));
    expect(shapeOf(element, 'round')).toBe('');
    expect(find(element, '.group').classList.contains('icons')).toBe(false);
    expect([more(element).textContent, more(element).expanded]).toEqual(['Alle vormen', 'false']);
    more(element).click();
    await settle(element);
    expect(more(element).expanded).toBe('true');
    expect(radios(element).map(({ dataset }) => dataset['id'])).toEqual(['round', 'square-corners', 'pill', 'cookie-12', 'clover-4', 'flower',
      ...SHAPE_NAMES.filter((name) => !['pill', 'cookie-12', 'clover-4', 'flower'].includes(name))]);
    more(element).click();
    await settle(element);
    expect(radios(element)).toHaveLength(6);
  });

  test('for an icon they are square, a pill too, and without those that are about corners', async () => {
    const element = await cards('mh-shape-picker', { value: 'circle', icon: true });
    expect(names(element)).toEqual(['Cirkel', 'Koekje', 'Pil', 'Klaver', 'Bloem', 'Vierkant']);
    expect(find(element, '.group').classList.contains('icons')).toBe(true);
    expect(shapeOf(element, 'pill')).toBe(shapeText('pill'));
    more(element).click();
    await settle(element);
    expect(radios(element)).toHaveLength(SHAPE_NAMES.length);
  });

  test('one that is not among the six stands beside them, and stays when another is chosen', async () => {
    const element = await cards('mh-shape-picker', { value: 'heart' });
    expect(names(element)).toEqual(['Afgerond', 'Hoekig', 'Pil', 'Koekje', 'Klaver', 'Bloem', 'Hart']);
    card(element, 'pill').click();
    await settle(element);
    expect(names(element)).toContain('Hart');
  });

  test('a shape of the house is cut out of its drawing, and another one is asked for beside the group', async () => {
    const svg = '<svg viewBox="0 0 10 10"><path d="M0 0h10v10z"/></svg>';
    const source = fakeFiles([{ name: 'ster', kind: 'icon' }], { ster: new TextEncoder().encode(svg) });
    const element = await cards('mh-shape-picker', { value: 'asset:ster', own: ['asset:ster'], files: filesContext(source) });
    const own = card(element, 'asset:ster');
    expect(own.getAttribute('aria-label')).toBe('ster, uit Bestanden');
    expect(own.getAttribute('aria-checked')).toBe('true');
    await vi.waitFor(() => expect(own.querySelector<HTMLElement>('.shape')!.style.getPropertyValue('--_mask')).toBe(`url("${ownShapeAddress(svg)}")`));
    const told = heard(element, 'pick-own');
    expect(find(element, '.pick-own').textContent).toContain('Eigen vorm');
    find(element, '.pick-own').click();
    expect(told).toHaveLength(1);
    element.files = undefined;
    await settle(element);
    expect(find(element, '.pick-own')).toBeNull();
  });
});

describe('the movements', () => {
  const graph = (element: HTMLElement, id: string): [number, number][] =>
    card(element, id).querySelector('polyline')!.getAttribute('points')!.trim().split(' ').map((point) => point.split(',').map(Number) as [number, number]);

  test('the points of a curve lie at the time they say, not at even distances', () => {
    expect(curvePoints('linear(0,.5 10%,1)')).toEqual([[0, 0], [0.1, 0.5], [1, 1]]);
    expect(curvePoints('linear(0, 0.5, 1.2 80%, 1)')).toEqual([[0, 0], [0.4, 0.5], [0.8, 1.2], [1, 1]]);
    const plain = curvePoints('cubic-bezier(.38,1.21,.22,1)');
    expect(plain[0]).toEqual([0, 0]);
    expect(plain.at(-1)).toEqual([1, 1]);
    expect(Math.max(...plain.map(([, at]) => at))).toBeGreaterThan(1.01);
    expect(plain.every(([time], i) => i === 0 || time > plain[i - 1]![0])).toBe(true);
    // halfway its time this one is where it is with even steps as well
    const even = curvePoints('cubic-bezier(.25,.25,.75,.75)');
    for (const [time, at] of even) expect(at).toBeCloseTo(time, 5);
  });

  test('each has the line of its own curve, and that of a spring follows its two sliders', async () => {
    vi.stubGlobal('CSS', { ...CSS, escape: CSS.escape, supports: () => true });
    const element = await cards('mh-motion-cards', { value: 'springy', bounce: 60, damping: 40 });
    expect(names(element)).toEqual(['Veerkrachtig, zoals nu', 'Rustig, zonder doorschieten', 'Geen, meteen', 'Eigen veer, veerkracht en demping']);
    // up is less in a drawing, and the end lies at the dashed line
    const end = Number(card(element, 'calm').querySelector('line')!.getAttribute('y1'));
    expect(Math.min(...graph(element, 'springy').map(([, y]) => y))).toBeLessThan(end);
    expect(Math.min(...graph(element, 'calm').map(([, y]) => y))).toBeCloseTo(end, 5);
    expect(graph(element, 'none')).toHaveLength(3);
    const spring = graph(element, 'spring');
    expect(spring).toHaveLength(curvePoints(springCurve(60, 40).curve).length);
    Object.assign(element, { bounce: 100, damping: 0 });
    await settle(element);
    expect(Math.min(...graph(element, 'spring').map(([, y]) => y))).toBeLessThan(Math.min(...spring.map(([, y]) => y)));
    for (const id of ['springy', 'calm', 'none', 'spring']) for (const [, y] of graph(element, id)) expect(y).toBeGreaterThanOrEqual(0);
  });

  test('only with a spring of your own there are two sliders, in steps of five', async () => {
    const element = await cards('mh-motion-cards', { value: 'calm', bounce: 60, damping: 40 });
    expect(all(element, 'mh-slider')).toEqual([]);
    element.value = 'spring';
    await settle(element);
    const [bounce, damping] = all<MhSlider>(element, 'mh-slider');
    expect([bounce!, damping!].map((slider) => [slider.label, slider.fraction, slider.step, slider.valueText])).toEqual([['Veerkracht', 0.6, 0.05, '60 procent'], ['Demping', 0.4, 0.05, '40 procent']]);
    const [dragged, told] = [heard(element, 'spring-slide'), heard(element, 'spring')];
    const outside = heard(document.body, 'slide');
    bounce!.dispatchEvent(new CustomEvent('slide', { detail: { fraction: 0.7 }, bubbles: true, composed: true }));
    await settle(element);
    expect(dragged).toEqual([{ bounce: 70, damping: 40 }]);
    expect(bounce!.valueText).toBe('70 procent');
    damping!.dispatchEvent(new CustomEvent('commit', { detail: { fraction: 0.05 }, bubbles: true, composed: true }));
    expect(told).toEqual([{ bounce: 70, damping: 5 }]);
    expect(outside).toEqual([]);
  });

  test('a ball shows the movement once each time it is asked, over and back', async () => {
    const element = await cards('mh-motion-cards', { value: 'calm' });
    const run = find(element, '.run');
    expect(run.style.getPropertyValue('--_move')).toBe('350ms cubic-bezier(.34,.8,.34,1)');
    expect(run.classList.contains('over')).toBe(false);
    expect(find(element, '.try').textContent).toContain('Bekijk de beweging');
    find(element, '.try').click();
    await settle(element);
    expect(run.classList.contains('over')).toBe(true);
    find(element, '.try').click();
    await settle(element);
    expect(run.classList.contains('over')).toBe(false);
    element.value = 'none';
    await settle(element);
    expect(run.style.getPropertyValue('--_move')).toBe('0ms');
  });

  test('where less movement is asked for it says why nothing moves, as soon as that changes', async () => {
    let tell = (): void => {};
    const query = { matches: true, addEventListener: (_: string, run: () => void) => { tell = run; }, removeEventListener: vi.fn() };
    vi.stubGlobal('matchMedia', () => query);
    const element = await cards('mh-motion-cards', { value: 'calm' });
    expect(find(element, '.try')).toBeNull();
    expect(find(element, 'mh-note').textContent).toBe(dutch('style.motionStill'));
    query.matches = false;
    tell();
    await settle(element);
    expect(find(element, '.try')).not.toBeNull();
    element.remove();
    expect(query.removeEventListener).toHaveBeenCalled();
  });
});
