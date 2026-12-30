// @vitest-environment happy-dom
import { html, nothing, type TemplateResult } from 'lit';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { InsideFound } from '../../../src/ui/model/inside-check';
import { brokenWords, controlsIn, controlsNamed, hasGround, liesOver, linesUnder, measureControls, measureShape, measureTexts, reachesUp, shownColour, sticksOut, unfinished } from '../../../src/ui/parts/inside-measure';
import type { MhBackdrop } from '../../../src/ui/backdrop';
import type { MhPopup } from '../../../src/ui/parts/popup';
import { lightMapOf, type LightMap } from '../../../src/theme/photo-light';
import { setPictures } from '../../../src/ui/model/photo-ground';
import { darkForest, drawn as drawnPhoto, plain, whiteBeach, withStreak, type Picture } from '../../helpers/light-photos';
import '../../../src/ui/backdrop';
import '../../../src/ui/parts/choice-group';
import '../../../src/ui/parts/dial';
import '../../../src/ui/parts/hold-button';
import '../../../src/ui/parts/popup';
import '../../../src/ui/parts/slider';
import '../../../src/ui/parts/stepper';
import '../../../src/ui/parts/switch';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

type Place = [left: number, top: number, width: number, height: number];
/** What stands where, for elements that are laid out nowhere here. */
const places = new WeakMap<Element, Place>();
function lay(): void {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [left, top, width, height] = places.get(this) ?? [0, 0, 0, 0];
    return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
  });
}

/** An element at a place, with what the browser would say its style is, and what is in it. */
function at(place: Place, style: Record<string, string> = {}, ...within: Element[]): HTMLElement {
  const element = document.createElement('div');
  for (const [name, value] of Object.entries(style)) element.style.setProperty(name, value);
  element.append(...within);
  places.set(element, place);
  return element;
}
const named = (part: string, element: HTMLElement): HTMLElement => { element.setAttribute('part', part); return element; };

describe('a colour as the browser says it', () => {
  test('in the two ways it writes one of the screen', () => {
    expect(shownColour('rgb(255, 0, 51)')).toEqual({ r: 1, g: 0, b: 0.2, a: 1 });
    expect(shownColour('rgba(0, 51, 255, 0.5)')).toEqual({ r: 0, g: 0.2, b: 1, a: 0.5 });
    expect(shownColour('color(srgb 0.25 0.5 1)')).toEqual({ r: 0.25, g: 0.5, b: 1, a: 1 });
    expect(shownColour('color(srgb 0.25 none 1 / 0.75)')).toEqual({ r: 0.25, g: 0, b: 1, a: 0.75 });
  });

  test('any other it paints, and looks at that', () => {
    const paint = { fillStyle: '', clearRect: vi.fn(), fillRect: vi.fn(), getImageData: () => ({ data: [51, 102, 255, 255] }) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(paint as unknown as RenderingContext);
    expect(shownColour('oklch(0.7 0.1 250)')).toEqual({ r: 0.2, g: 0.4, b: 1, a: 1 });
    expect(paint.fillStyle).toBe('oklch(0.7 0.1 250)');
  });

  test('nothing is no colour', () => expect(shownColour('')).toBeNull());
});

describe('what lies under what the dashboard says itself', () => {
  const said = at([40, 40, 60, 20]);
  /** A text of these lines, in a box that cuts them off or not. */
  const text = (box: Place, lines: Place[], overflow = 'visible'): Element => {
    const own = at(box);
    at(box, { overflow }, own);
    document.body.append(own.parentElement!);
    return write(own, lines);
  };
  const write = (own: Element, lines: Place[]): Element => {
    own.append('words');
    written.set(own, lines);
    return own;
  };
  const written = new WeakMap<Element, Place[]>();
  const under = (...texts: Element[]): number => {
    lay();
    vi.spyOn(Range.prototype, 'getClientRects').mockImplementation(function (this: Range) {
      const from = this.startContainer;
      const lines = (own: Element): Place[] => written.get(own) ?? [];
      // of an element it tells the boxes in it as well
      const all = from instanceof Element ? [...lines(from), ...[...from.querySelectorAll('*')].flatMap((own) => [places.get(own)!, ...lines(own)])] : lines(from.parentElement!);
      return all.map((place) => new DOMRect(...place)) as unknown as DOMRectList;
    });
    return linesUnder(said, texts);
  };

  test('every line counts, and only as high as its letters are', () => {
    expect(under(text([0, 0, 200, 80], [[0, 10, 90, 20], [0, 30, 90, 20], [0, 50, 90, 20]]))).toBe(2);
    // the room above and below the letters may touch it
    expect(under(text([0, 0, 200, 80], [[0, 24, 90, 20], [0, 56, 90, 20]]))).toBe(0);
    expect(under(text([0, 0, 200, 80], [[0, 40, 41, 20], [99, 40, 40, 20]]))).toBe(0);
    expect(under(text([0, 0, 200, 80], [[0, 40, 50, 20]]), text([0, 0, 200, 80], [[90, 40, 50, 20]]))).toBe(2);
  });

  test('words of which nothing fits where they stand lie there none the less', () => {
    // the first one goes on under what is drawn: beside it there was no room
    expect(under(text([80, 40, 30, 20], [[80, 60, 70, 20]]))).toBe(1);
    expect(under(text([110, 40, 30, 20], [[110, 60, 70, 20]]))).toBe(0);
    // of others the first line is there, and that is what counts
    expect(under(text([80, 20, 60, 20], [[80, 20, 70, 20], [80, 40, 70, 20]]))).toBe(0);
  });

  test('what is cut off is not there', () => {
    expect(under(text([0, 0, 200, 35], [[0, 10, 90, 20], [0, 40, 90, 20]]))).toBe(0);
    expect(under(text([0, 40, 30, 20], [[0, 40, 90, 20]]))).toBe(0);
    const [line, own]: [Place[], Element] = [[[0, 40, 90, 20]], at([0, 40, 90, 20])];
    at([0, 0, 200, 35], { overflow: 'hidden' }, own);
    document.body.append(own.parentElement!);
    expect(under(write(own, line))).toBe(0);
  });

  test('room that is kept free for it is no line of words, nor are words that are not to be seen', () => {
    const own = text([0, 40, 200, 20], [[110, 40, 60, 20]]);
    const room = at([40, 40, 60, 20], { visibility: 'hidden' });
    own.prepend(room);
    expect(under(own)).toBe(0);
    write(room, [[45, 40, 50, 20]]);
    expect(under(own)).toBe(0);
    own.append(write(at([90, 40, 60, 20]), [[90, 40, 60, 20]]));
    expect(under(own)).toBe(1);
  });

  test('where they are to fit in a box with it, whole lines do, and none comes out of that', () => {
    const box = at([0, 0, 200, 80]);
    const own = text([0, -20, 200, 120], [[0, -16, 90, 20], [0, 6, 90, 20], [0, 40, 90, 20], [0, 74, 90, 20]]);
    expect(under(own)).toBe(1);
    expect(linesUnder(said, [own], box)).toBe(3);
    const close = text([0, 0, 200, 80], [[0, 0, 90, 20], [0, 24, 90, 20], [0, 60, 90, 20]]);
    expect(under(close)).toBe(0);
    expect(linesUnder(said, [close], box)).toBe(1);
  });

  test('a control that is there, and how high it stands in a tile, however large that is shown', () => {
    lay();
    expect([[50, 50, 20, 20], [0, 0, 20, 20], [50, 50, 0, 0]].map((place) => liesOver(said, [at(place as Place)]))).toEqual([true, false, false]);
    const tile = at([0, 0, 200, 120]);
    Object.defineProperty(tile, 'offsetWidth', { value: 100 });
    expect(reachesUp(tile, at([10, 80, 50, 20]))).toBe(20);
  });

  describe('in a tile that is cut to a shape', () => {
    /** A diamond, 200 by 100. */
    const cut = { 'clip-path': 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)' };
    const found = ({ texts = [], controls = [], grounds = [], style = cut, words = null, room = [20, 20, 20, 20] }: {
      texts?: { text: Element; value?: boolean; plain?: Element | null }[]; controls?: Element[]; grounds?: Element[]; style?: Record<string, string>; words?: HTMLElement | null; room?: [number, number, number, number];
    }): InsideFound => {
      under();
      const backdrop = at([10, 10, 200, 100], style);
      document.body.append(backdrop);
      return measureShape({ backdrop, room, texts: texts.map((own) => ({ plain: null, ...own })), said: words, controls, grounds });
    };
    const words = (...line: Place): Element => text([0, 0, 220, 120], [line]);

    test('every line of its words lies within that, whatever is around their letters', () => {
      expect(found({ texts: [{ text: words(70, 50, 80, 18) }] })).toBe('ok');
      // only the room above its letters comes out
      expect(found({ texts: [{ text: words(75, 24, 70, 18) }] })).toBe('ok');
      expect(found({ texts: [{ text: words(70, 24, 80, 18) }] })).toBe('outside');
      expect(found({ texts: [{ text: words(20, 30, 40, 18) }] })).toBe('outside');
      // one of two
      expect(found({ texts: [{ text: words(70, 50, 80, 18) }, { text: words(20, 90, 80, 18) }] })).toBe('outside');
    });

    test('and so does what is touched, but for the corners it does not have itself, and over no words', () => {
      expect(found({ controls: [at([60, 40, 100, 40])] })).toBe('ok');
      expect(found({ controls: [at([30, 40, 160, 40])] })).toBe('outside');
      expect(found({ controls: [at([70, 60, 80, 20])], texts: [{ text: words(80, 50, 60, 18) }] })).toBe('outside');
      expect(found({ controls: [at([0, 0, 0, 0])] })).toBe('ok');
      // a cell has words on it
      expect(found({ grounds: [at([60, 40, 100, 40])], texts: [{ text: words(80, 50, 60, 18) }] })).toBe('ok');
      expect(found({ grounds: [at([30, 40, 160, 40])] })).toBe('outside');
    });

    test('a cell keeps a little away from the edge too, as round as it is', () => {
      const cell = (place: Place, radius: number): Element => {
        const own = Object.assign(at(place, { 'border-top-left-radius': `${radius}px` }), { className: 'cell' });
        document.body.append(own);
        return own;
      };
      expect(found({ grounds: [cell([70, 45, 80, 30], 8)] })).toBe('ok');
      // its corners come to the very edge: of a bar that is enough
      expect(found({ grounds: [at([52, 40, 116, 40])] })).toBe('ok');
      expect(found({ grounds: [cell([52, 40, 116, 40], 2)] })).toBe('outside');
      // rounder ones do not
      expect(found({ grounds: [cell([52, 40, 116, 40], 16)] })).toBe('ok');
    });

    test('in a drawing of which only the room is known it lies in that, and of what is cut in another way it is not told', () => {
      const drawing = { 'clip-path': 'none', 'mask-image': 'url("blob:zon")' };
      expect(found({ style: drawing, texts: [{ text: words(52, 50, 110, 18) }] })).toBe('ok');
      expect(found({ style: drawing, texts: [{ text: words(40, 50, 110, 18) }] })).toBe('outside');
      for (const clip of ['none', 'circle(10px)']) expect(found({ style: { 'clip-path': clip }, texts: [{ text: words(20, 30, 40, 18) }] })).toBe('ok');
    });

    test('a value or a real state of which something is left out does not fit, unless the plain tile has no more of it; a name can end in dots', () => {
      const short = (own: Element, wide: number): HTMLElement => {
        for (const [name, value] of Object.entries({ scrollWidth: wide, clientWidth: 60, scrollHeight: 18, clientHeight: 18 })) Object.defineProperty(own, name, { value });
        return own as HTMLElement;
      };
      const line: Place = [80, 50, 40, 18];
      expect(found({ texts: [{ text: short(words(...line), 90) }] })).toBe('ok');
      // a long name in a narrow place too, as long as somewhat more than half of it is there
      expect(found({ texts: [{ text: short(words(...line), 107) }] })).toBe('ok');
      // but not after a few letters, unless the plain tile has no more of it either
      expect(found({ texts: [{ text: short(words(...line), 110) }] })).toBe('outside');
      expect(found({ texts: [{ text: short(words(...line), 110), plain: short(words(...line), 100) }] })).toBe('ok');
      // what is said besides a real state is as much as there is room for
      const besides = short(words(...line), 200);
      besides.className = 'besides';
      expect(found({ texts: [{ text: besides, value: true }] })).toBe('ok');
      expect(found({ texts: [{ text: short(words(...line), 90), value: true }] })).toBe('outside');
      expect(found({ texts: [{ text: short(words(...line), 90), value: true, plain: short(words(...line), 90) }] })).toBe('ok');
      expect(found({ words: short(words(...line), 90) })).toBe('outside');
      expect(found({ words: short(words(...line), 60) })).toBe('ok');
      expect(found({ words: short(words(20, 30, 40, 18), 60) })).toBe('outside');
      // nor does one that lies over a name
      const over = short(words(...line), 60);
      places.set(over, line);
      expect(found({ words: over, texts: [{ text: words(80, 44, 40, 18) }] })).toBe('outside');
      expect(found({ words: over, texts: [{ text: words(80, 32, 40, 18) }] })).toBe('ok');
    });
  });

  test('it is whole in a tile while it comes out on no side; what a browser rounds off is no fault', () => {
    lay();
    const tile = at([10, 20, 200, 60]);
    const places: Place[] = [[10, 20, 200, 60], [40, 30, 60, 20], [40, 19.7, 60, 20], [40, 60.3, 60, 20], [40, 18, 60, 20], [40, -9, 60, 20], [40, 62, 60, 20], [8, 30, 60, 20], [160, 30, 60, 20]];
    expect(places.map((place) => sticksOut(tile, at(place)))).toEqual([false, false, false, false, true, true, true, true, true]);
  });
});

test('words that are cut off, or of which one is in two pieces, are not whole', () => {
  const text = document.createElement('span');
  text.textContent = 'Geen\u00a0gas of rook';
  document.body.append(text);
  const pieces: Record<string, number> = {};
  vi.spyOn(Range.prototype, 'getClientRects').mockImplementation(function (this: Range) {
    return Array.from({ length: pieces[this.toString()] ?? 1 }, () => new DOMRect(0, 0, 10, 10)) as unknown as DOMRectList;
  });
  const size = { scrollWidth: 40, clientWidth: 40, scrollHeight: 32, clientHeight: 32 };
  for (const name of ['scrollWidth', 'clientWidth', 'scrollHeight', 'clientHeight'] as const) Object.defineProperty(text, name, { get: () => size[name] });
  expect(brokenWords(text)).toBe(false);
  pieces['rook'] = 2;
  expect(brokenWords(text)).toBe(true);
  delete pieces['rook'];
  // what a browser rounds off is nothing
  size.scrollHeight = 33;
  expect(brokenWords(text)).toBe(false);
  size.scrollHeight = 48;
  expect(brokenWords(text)).toBe(true);
  Object.assign(size, { scrollHeight: 32, scrollWidth: 50 });
  expect(brokenWords(text)).toBe(true);
});

const lightOf = (picture: Picture): LightMap => { const { pixels, width, height } = drawnPhoto(picture); return lightMapOf(pixels, width, height); };

describe('a ground of its own', () => {
  const box = (style: Record<string, string>, ...within: HTMLElement[]): boolean => {
    const own = at([0, 0, 300, 200], style, ...within);
    document.body.append(own);
    return hasGround(own);
  };
  const backdrop = (style: Record<string, string>): HTMLElement => named('section-backdrop free', at([0, 0, 300, 200], style));

  test('is a colour that nothing is seen through, also in every colour that runs into another', () => {
    expect(box({ 'background-color': 'rgb(250, 240, 230)' })).toBe(true);
    expect(box({ 'background-color': 'rgb(250, 240, 230)', 'background-image': 'linear-gradient(rgba(255, 0, 0, 0.2), rgb(0, 0, 0))' })).toBe(true);
    expect([box({}), box({ 'background-color': 'rgba(0, 0, 0, 0)' }), box({ 'background-color': 'rgba(250, 240, 230, 0.94)' })]).toEqual([false, false, false]);
    expect(box({ 'background-image': 'linear-gradient(rgb(255, 0, 0), rgba(0, 0, 0, 0))' })).toBe(false);
  });

  test('is none where it is a picture, for that can be anything, also of a file of the house of which is known how light it is', () => {
    const beach = 'https://hub.test/api/file/a1';
    setPictures(new Map([[beach, lightOf(whiteBeach)]]), 'a1');
    try {
      for (const image of ['url("data:image/svg+xml,x")', `url("${beach}")`]) {
        expect([box({ 'background-color': 'rgb(250, 240, 230)', 'background-image': image }), box({}, backdrop({ 'background-image': image }))]).toEqual([false, false]);
      }
    } finally { setPictures(new Map(), null); }
  });

  test('is also what own CSS draws under everything in it, whole and not cut out', () => {
    expect(box({}, backdrop({ 'background-color': 'rgb(20, 30, 40)' }))).toBe(true);
    expect(box({}, backdrop({ 'background-color': 'rgb(20, 30, 40)', opacity: '0.5' }))).toBe(false);
    expect(box({}, backdrop({ 'background-color': 'rgb(20, 30, 40)', 'clip-path': 'circle(40%)' }))).toBe(false);
    // a picture over a colour of the box itself
    expect(box({ 'background-color': 'rgb(250, 240, 230)' }, backdrop({ 'background-image': 'url("data:image/svg+xml,x")' }))).toBe(false);
    expect(box({ 'background-color': 'rgb(250, 240, 230)' }, backdrop({ 'background-color': 'rgba(0, 0, 0, 0.1)' }))).toBe(true);
  });
});

describe('controls', () => {
  test('are what is touched, also in what holds buttons of its own', async () => {
    const place = document.createElement('div');
    for (const tag of ['mh-stepper', 'button', 'mh-hold-button', 'mh-slider']) place.append(document.createElement(tag));
    document.body.append(place);
    await Promise.all([...place.children].map((element) => (element as unknown as { updateComplete?: Promise<unknown> }).updateComplete));
    expect(controlsIn(place).map((element) => `${element.localName} ${(element.getRootNode() as ShadowRoot).host?.localName ?? ''}`.trim())).toEqual(['button mh-stepper', 'button mh-stepper', 'button', 'button mh-hold-button', 'mh-slider']);
  });

  test('a dial is one of them, as large as it is, and touched all around it', async () => {
    const place = document.createElement('div');
    place.append(document.createElement('mh-dial'), document.createElement('button'));
    document.body.append(place);
    await (place.firstElementChild as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    expect(controlsIn(place)).toEqual([...place.children]);
    expect(controlsNamed(html`<mh-dial></mh-dial><button></button><mh-slider></mh-slider>`)).toBe('dial button slider');
    lay();
    const dial = (...own: Place): Element => { const element = document.createElement('mh-dial'); places.set(element, own); return element; };
    const found = (moved: Element): InsideFound => measureControls({ box, strip: null, controls: [moved], plain: [dial(12, 12, 84, 84)] });
    expect([found(dial(12, 12, 40, 40)), found(dial(200, 12, 84, 84))]).toEqual(['ok', 'outside']);
  });

  test('a switch is one, and so is each of the choices beside each other, that says in words what it is', async () => {
    const place = document.createElement('div');
    const group = Object.assign(document.createElement('mh-choice-group'), { options: ['Uit', 'Aan'].map((label) => ({ id: label, label })) });
    place.append(group, document.createElement('mh-switch'));
    document.body.append(place);
    for (const own of place.children) await (own as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    const controls = controlsIn(place);
    expect(controls.map((element) => `${element.getAttribute('role')} ${(element.getRootNode() as ShadowRoot).host.localName}`)).toEqual(['radio mh-choice-group', 'radio mh-choice-group', 'switch mh-switch']);
    expect(controlsNamed(html`<mh-switch></mh-switch><mh-choice-group></mh-choice-group><mh-switches></mh-switches>`)).toBe('switch choice-group');
    lay();
    const found = (at: number, own: Place): InsideFound => { places.set(controls[at]!, own); return measureControls({ box, strip: null, controls: [controls[at]!], plain: [] }); };
    // the area around a switch makes it large enough, but a choice that is too narrow stays so
    expect([found(2, [12, 12, 40, 32]), found(0, [12, 12, 40, 32]), found(1, [12, 12, 48, 32])]).toEqual(['ok', 'small', 'ok']);
  });

  test('are known by what they are before they are drawn, in their order', () => {
    const button = (label: string): TemplateResult => html`<button type="button" aria-label=${label}></button>`;
    expect(controlsNamed(html`<div class=${'line'}>${button('one')}${nothing}${[button('two'), html`<mh-stepper></mh-stepper>`]}${null}${html`<mh-hold-button></mh-hold-button>`}</div><mh-slider></mh-slider>`)).toBe('button button stepper hold-button slider');
    expect(controlsNamed(nothing)).toBe('');
    // the words in it make no difference
    expect(controlsNamed(html`${button('one')}`)).toBe(controlsNamed(html`${button('other')}`));
  });

  const box = at([0, 0, 240, 112]);
  const slider = (...place: Place): Element => { const element = document.createElement('mh-slider'); places.set(element, place); return element; };
  const button = (...place: Place): Element => { const element = document.createElement('button'); places.set(element, place); return element; };
  const plain = [slider(12, 72, 216, 28), button(198, 6, 36, 36)];

  test('one without an invisible area around it is touched only where it is drawn', () => {
    lay();
    const own = [button(20, 20, 47, 60)];
    const found = (grows?: (element: Element) => boolean): InsideFound => measureControls({ box, strip: null, controls: own, plain: [button(20, 20, 80, 60)], ...(grows ? { grows } : {}) });
    expect([found(), found(() => true), found(() => false)]).toEqual(['ok', 'ok', 'small']);
  });

  test('where the dashboard has them they are fine, a slider grows in height alone, and what is worse than there is told', () => {
    lay();
    const found = (moved: Element, strip: Element | null = null): InsideFound => measureControls({ box, strip, controls: [moved, plain[1]!], plain });
    expect(found(slider(12, 72, 216, 28))).toBe('ok');
    expect(found(slider(12, 100, 216, 28))).toBe('outside');
    expect(found(slider(12, 72, 40, 28))).toBe('small');
    expect(found(slider(0, 0, 0, 0))).toBe('small');
    expect(found(slider(12, 20, 216, 28))).toBe('over-control');
    expect(found(slider(12, 72, 216, 28), at([12, 40, 60, 20]))).toBe('ok');
    expect(found(slider(12, 60, 216, 28), at([12, 40, 60, 20]))).toBe('over-state');
  });

  test('one that says in words what it does has to be as wide as a finger itself: the area around it holds no words', async () => {
    const holds = async (width: number): Promise<HTMLElement> => {
      const place = document.createElement('div');
      place.append(document.createElement('mh-hold-button'));
      document.body.append(place);
      const button = place.firstElementChild as HTMLElement & { updateComplete: Promise<unknown> };
      await button.updateComplete;
      places.set(button.shadowRoot!.querySelector('button')!, [12, 40, width, 40]);
      return place;
    };
    lay();
    const [usual, narrow, enough] = [await holds(216), await holds(24), await holds(48)].map((place) => controlsIn(place));
    const found = (controls: Element[], own = usual!): InsideFound => measureControls({ box, strip: null, controls, plain: own });
    expect([found(narrow!), found(enough!), found(usual!)]).toEqual(['small', 'ok', 'ok']);
    // where the plain one is no wider that is no fault of own CSS
    expect(found(narrow!, narrow!)).toBe('ok');
    // an icon needs no more than the area
    expect(measureControls({ box, strip: null, controls: [button(20, 40, 24, 40)], plain: [button(20, 40, 80, 40)] })).toBe('ok');
  });

  test('are measured as large as they are, also while all of it is shown smaller or larger, as when it is pressed', () => {
    lay();
    const shown = (by: number, moved: Place): InsideFound => {
      const scaled = (element: HTMLElement, [left, top, width, height]: Place): HTMLElement => { places.set(element, [left * by, top * by, width * by, height * by]); return element; };
      const own = scaled(document.createElement('div'), [0, 0, 240, 112]);
      Object.defineProperty(own, 'offsetWidth', { value: 240 });
      const [finger, copy] = [moved, [60, 40, 100, 48] as Place].map((place) => scaled(document.createElement('button'), place));
      return measureControls({ box: own, strip: null, controls: [finger!], plain: [copy!] });
    };
    for (const by of [1, 0.97, 0.8, 1.1]) {
      expect(shown(by, [192, 64, 48, 48]), String(by)).toBe('ok');
      expect(shown(by, [150, 40, 100, 48]), String(by)).toBe('outside');
    }
  });

  test('what the dashboard says itself over a control that own CSS left alone is no fault of that', () => {
    lay();
    expect(measureControls({ box, strip: at([100, 10, 130, 20]), controls: plain, plain })).toBe('ok');
  });
});

describe('text', () => {
  const [BLACK, WHITE, DARK] = ['rgb(0, 0, 0)', 'rgb(255, 255, 255)', 'rgb(20, 20, 20)'];
  const NAME: Place = [12, 60, 100, 20];
  interface Drawn { name?: Record<string, string>; backdrop?: Record<string, string>; head?: Record<string, string>; box?: Record<string, string>; section?: Record<string, string>; others?: HTMLElement[]; value?: boolean; house?: boolean; plain?: Record<string, string> }

  /** A tile on a section on a page, with a name on its inside and in the unseen plain drawing. */
  function draw({ name = {}, backdrop = {}, head = {}, box: tile = {}, section = {}, others = [], value = false, house = false, plain = {} }: Drawn): { box: HTMLElement; text: HTMLElement; found: () => InsideFound } {
    lay();
    const text = named('tile-name free', at(NAME, { color: BLACK, ...name }));
    const behind = named('tile-backdrop free', at([0, 0, 240, 112], backdrop));
    const inside = named('tile-inside free', at([0, 0, 240, 112], {}, behind, named('tile-head free', at([12, 12, 216, 88], head, text)), ...others));
    const unseen = at(NAME, { color: BLACK, ...plain });
    const box = at([0, 0, 240, 112], { 'background-color': WHITE, ...tile }, inside, at([0, 0, 0, 0], {}, unseen));
    document.body.append(at([0, 0, 500, 500], { 'background-color': WHITE, ...section }, box));
    return { box, text, found: () => measureTexts({ box, inside, house, texts: [{ text, plain: unseen, value }] }) };
  }
  const found = (drawn: Drawn): InsideFound => draw(drawn).found();

  test('on what own CSS puts behind it', () => {
    expect(found({})).toBe('ok');
    expect(found({ backdrop: { 'background-color': DARK } })).toBe('unreadable');
    expect(found({ backdrop: { 'background-color': DARK }, house: true })).toBe('low');
    expect(found({ backdrop: { 'background-color': DARK }, value: true })).toBe('low');
    expect(found({ backdrop: { 'background-color': DARK }, name: { color: WHITE } })).toBe('ok');
    // what it stands in lies over that
    expect(found({ backdrop: { 'background-color': DARK }, head: { 'background-color': WHITE } })).toBe('ok');
    expect(found({ head: { 'background-color': DARK } })).toBe('unreadable');
  });

  test('through what can be seen through, down to the section and the page', () => {
    const clear = { 'background-color': 'rgba(0, 0, 0, 0)' };
    expect(found({ box: clear, backdrop: { 'background-color': 'rgba(255, 255, 255, 0.2)' }, name: { color: WHITE }, section: { 'background-color': DARK } })).toBe('ok');
    expect(found({ box: clear, backdrop: { 'background-color': 'rgba(255, 255, 255, 0.9)' }, name: { color: WHITE }, plain: { color: WHITE }, section: { 'background-color': DARK } })).toBe('unreadable');
    // what is faded is seen through as well
    expect(found({ backdrop: { 'background-color': DARK, opacity: '0.1' } })).toBe('ok');
    expect(found({ name: { opacity: '0.1' } })).toBe('unreadable');
    expect(found({ head: { opacity: '0.1' } })).toBe('unreadable');
  });

  test('a layer the dashboard puts under everything of a section counts as well', () => {
    const { box, found: now } = draw({ box: { 'background-color': 'rgba(0, 0, 0, 0)' }, name: { color: WHITE } });
    expect(now()).toBe('unreadable');
    box.before(named('section-backdrop free', at([0, 0, 500, 500], { 'background-color': DARK })));
    expect(now()).toBe('ok');
  });

  test('so does the one behind what is in a window over the page', async () => {
    const { box, found: now } = draw({ box: { 'background-color': 'rgba(0, 0, 0, 0)' }, name: { color: WHITE } });
    const popup = document.createElement('mh-popup') as MhPopup;
    Object.assign(popup, { open: true, backdrop: true });
    popup.append(box);
    document.body.append(popup);
    await popup.updateComplete;
    // a browser says itself in which slot something stands
    Object.defineProperty(box, 'assignedSlot', { value: popup.shadowRoot!.querySelector('.body slot') });
    popup.shadowRoot!.querySelector<HTMLElement>('.panel')!.style.setProperty('background-color', WHITE);
    expect(now()).toBe('unreadable');
    popup.shadowRoot!.querySelector<HTMLElement>('[part~="popup-backdrop"]')!.style.setProperty('background-color', DARK);
    expect(now()).toBe('ok');
  });

  /** What the browser says of what own CSS draws before or behind an element: here nothing does. */
  const drawnWith = (all: Map<Element, Record<string, Record<string, string>>>): void => {
    const real = window.getComputedStyle.bind(window);
    vi.stubGlobal('getComputedStyle', (element: Element, which?: string) => (which ? { content: 'none', ...all.get(element)?.[which] } as unknown as CSSStyleDeclaration : real(element)));
  };
  const CLEAR_BOX = { 'background-color': 'rgba(0, 0, 0, 0)' };
  const GROUND = { content: '""', backgroundColor: DARK };
  /** As large as what it lies in. */
  const WHOLE = { position: 'absolute', left: '0px', top: '0px', width: '500px', height: '500px' };

  test('so does what own CSS paints before or after such a layer', () => {
    for (const which of ['::before', '::after']) {
      const { box, found: now } = draw({ box: CLEAR_BOX, name: { color: WHITE } });
      const under = named('section-backdrop free', at([0, 0, 500, 500]));
      box.before(under);
      drawnWith(new Map());
      expect(now(), which).toBe('unreadable');
      drawnWith(new Map([[under, { [which]: GROUND }]]));
      expect(now(), which).toBe('ok');
      // seen through as far as it is
      drawnWith(new Map([[under, { [which]: { ...GROUND, opacity: '0.1' } }]]));
      expect(now(), which).toBe('unreadable');
      vi.unstubAllGlobals();
      document.body.replaceChildren();
    }
  });

  test('where that covers all of it for sure nothing beneath it counts, and elsewhere it may', () => {
    const { box, found: now } = draw({ box: CLEAR_BOX, name: { color: BLACK }, plain: { color: WHITE } });
    const under = named('section-backdrop free', at([0, 0, 500, 500]));
    box.before(under);
    const on = (more: Record<string, string>): InsideFound => { drawnWith(new Map([[under, { '::before': { ...GROUND, ...more } }]])); return now(); };
    expect(on(WHOLE)).toBe('unreadable');
    expect(on({ ...WHOLE, left: '-20px', top: '-20px', width: '540px', height: '540px' })).toBe('unreadable');
    for (const more of [
      {}, { ...WHOLE, position: 'static' }, { ...WHOLE, width: '80px' }, { ...WHOLE, left: '60px' }, { ...WHOLE, width: 'auto' }, { ...WHOLE, transform: 'matrix(0.1, 0, 0, 0.1, 0, 0)' }, { ...WHOLE, translate: '600px' },
      { ...WHOLE, rotate: '45deg' }, { ...WHOLE, scale: '0.1' }, { ...WHOLE, clipPath: 'circle(10%)' }, { ...WHOLE, maskImage: 'linear-gradient(rgb(0, 0, 0), rgba(0, 0, 0, 0))' }, { ...WHOLE, display: 'none' }, { ...WHOLE, visibility: 'hidden' },
    ]) expect(on(more), JSON.stringify(more)).toBe('ok');
    // and what lies over it lies over it
    drawnWith(new Map([[under, { '::before': { ...GROUND, ...WHOLE }, '::after': { content: '""', backgroundColor: WHITE, ...WHOLE } }]]));
    expect(now()).toBe('ok');
    drawnWith(new Map([[under, { '::before': { ...GROUND, ...WHOLE, zIndex: '1' }, '::after': { content: '""', backgroundColor: WHITE, ...WHOLE } }]]));
    expect(now()).toBe('unreadable');
  });

  test('what own CSS draws under the whole page counts too, below the page itself', async () => {
    const { box, found: now } = draw({ box: CLEAR_BOX, name: { color: WHITE }, section: CLEAR_BOX });
    document.body.style.setProperty('background-color', WHITE);
    try {
      expect(now()).toBe('unreadable');
      const section = box.parentElement!;
      const page = at([0, 0, 500, 500]);
      section.before(page);
      const under = document.createElement('mh-backdrop') as MhBackdrop;
      page.append(under, section);
      await under.updateComplete;
      const layer = under.shadowRoot!.querySelector<HTMLElement>('[part~="page-backdrop"]')!;
      places.set(layer, [0, 0, 500, 500]);
      expect(now()).toBe('unreadable');
      layer.style.setProperty('background-color', DARK);
      expect(now()).toBe('ok');
      // the page lies over it
      page.style.setProperty('background-color', WHITE);
      expect(now()).toBe('unreadable');
      page.style.removeProperty('background-color');
      // painted before or after it, as of any other
      layer.style.removeProperty('background-color');
      drawnWith(new Map([[layer, { '::before': { ...GROUND, ...WHOLE } }]]));
      expect(now()).toBe('ok');
    } finally { document.body.removeAttribute('style'); }
  });

  /** A tile that can be seen through on a page with a photo behind it. */
  async function onPhoto(drawn: Drawn, { light = lightOf(withStreak(darkForest)), veil = 0, free = false }: { light?: LightMap | null; veil?: number; free?: boolean } = {}) {
    const own = draw({ box: CLEAR_BOX, section: CLEAR_BOX, ...drawn });
    const under = document.createElement('mh-backdrop') as MhBackdrop;
    Object.assign(under, { free, veil, photo: { src: '/a.webp', focus: [50, 50], from: 'theme' }, known: { id: 'a1', light } });
    const page = at([0, 0, 500, 500], {}, under, own.box.parentElement!);
    document.body.append(page);
    document.documentElement.style.setProperty('--page-bg', DARK);
    await under.updateComplete;
    // as a browser says it of a plain colour
    under.shadowRoot!.querySelector<HTMLElement>('.veil')!.style.setProperty('background-image', 'none');
    const inside = own.box.firstElementChild!;
    /** Of letters that only this drawing has: there is no plain one to hold them against. */
    const alone = (): InsideFound => measureTexts({ box: own.box, inside, house: false, texts: [{ text: own.text, plain: null }] });
    return { ...own, under, page, inside, alone };
  }

  test('for letters that have no plain ones to be held against, a photo behind the page counts with its lightest and its darkest spot: the page moves over it; the veil lies over that', async () => {
    try {
      const s = await onPhoto({ name: { color: WHITE } });
      expect(s.alone()).toBe('unreadable');
      s.under.veil = 80;
      await s.under.updateComplete;
      expect(s.alone()).toBe('ok');
      // without the streak nothing in it is light
      s.under.veil = 0;
      s.under.known = { id: 'a1', light: lightOf(darkForest) };
      await s.under.updateComplete;
      expect(s.alone()).toBe('ok');
      // what is solid lies over it
      s.under.known = { id: 'a1', light: lightOf(whiteBeach) };
      s.page.style.setProperty('background-color', DARK);
      expect(s.alone()).toBe('ok');
      s.page.style.removeProperty('background-color');
      expect(s.alone()).toBe('unreadable');
      // a photo that did not come is not there, and of one that nobody knows nothing can be said
      s.under.known = { id: 'a1', light: null };
      expect(s.alone()).toBe('ok');
      s.under.known = null;
      document.body.style.setProperty('background-color', WHITE);
      expect(s.alone()).toBe('unreadable');
    } finally { document.body.removeAttribute('style'); document.documentElement.removeAttribute('style'); }
  });

  test('a tile that own CSS did no more to than let the photo through does not fall back, however bad its letters are: the plain ones lie on that same photo', async () => {
    try {
      const s = await onPhoto({ name: { color: WHITE }, plain: { color: WHITE } }, { light: lightOf(whiteBeach), veil: 20 });
      expect([s.alone(), s.found()]).toEqual(['unreadable', 'ok']);
      // so its box is what decides: one that is solid keeps the photo from both
      s.box.style.setProperty('background-color', DARK);
      expect([s.alone(), s.found()]).toEqual(['ok', 'ok']);
    } finally { document.documentElement.removeAttribute('style'); }
  });

  test('letters that own CSS made worse on a photo than the plain ones are, are a fault of that; as bad is none', async () => {
    try {
      const s = await onPhoto({ name: { color: BLACK }, plain: { color: WHITE } }, { veil: 80 });
      expect(s.found()).toBe('unreadable');
      s.under.veil = 0;
      await s.under.updateComplete;
      expect(s.found()).toBe('ok');
    } finally { document.documentElement.removeAttribute('style'); }
  });

  test('what own CSS draws behind the page lies between the photo and its veil', async () => {
    try {
      const s = await onPhoto({ name: { color: WHITE } }, { free: true, light: lightOf(whiteBeach) });
      expect(s.alone()).toBe('unreadable');
      const layer = s.under.shadowRoot!.querySelector<HTMLElement>('[part~="page-backdrop"]')!;
      places.set(layer, [0, 0, 500, 500]);
      layer.style.setProperty('background-color', DARK);
      expect(s.alone()).toBe('ok');
      layer.style.setProperty('background-color', WHITE);
      expect(s.alone()).toBe('unreadable');
      s.under.veil = 80;
      await s.under.updateComplete;
      expect(s.alone()).toBe('ok');
    } finally { document.documentElement.removeAttribute('style'); }
  });

  /** A tile that can be seen through, in a section that can be too, with a photo behind its tiles. */
  async function inSection(drawn: Drawn, { light = lightOf(whiteBeach), veil = 0, page = DARK, ground = 'rgba(20, 20, 20, 0.46)' }: { light?: LightMap | null; veil?: number; page?: string; ground?: string } = {}) {
    const own = draw({ box: CLEAR_BOX, section: { 'background-color': ground }, ...drawn });
    const under = document.createElement('mh-backdrop') as MhBackdrop;
    Object.assign(under, { free: false, section: 'own:a', veil, photo: { src: '/a.webp', focus: [50, 50], from: 'layout' }, known: { id: 'a1', light } });
    own.box.before(under);
    document.documentElement.style.setProperty('--page-bg', page);
    document.documentElement.style.setProperty('--section-bg', ground);
    await under.updateComplete;
    // as a browser says it of a plain colour
    for (const plane of under.shadowRoot!.querySelectorAll<HTMLElement>('.veil, .veil > .own')) plane.style.setProperty('background-image', 'none');
    const inside = own.box.firstElementChild!;
    return { ...own, under, inside, alone: (): InsideFound => measureTexts({ box: own.box, inside, house: false, texts: [{ text: own.text, plain: null }] }) };
  }

  test('letters that own CSS made worse than the plain ones cannot be read on a white spot of a photo behind the section; with a veil that is strong enough they can, and without the photo', async () => {
    try {
      // a section that can be seen through, and one that cannot: the photo lies over the colour of both
      for (const ground of ['rgba(20, 20, 20, 0.46)', DARK]) {
        const s = await inSection({ name: { color: WHITE }, plain: { color: BLACK } }, { ground });
        expect([ground, s.found()]).toEqual([ground, 'unreadable']);
        s.under.veil = 80;
        await s.under.updateComplete;
        expect([ground, s.found()]).toEqual([ground, 'ok']);
        s.under.veil = 0;
        await s.under.updateComplete;
        expect([ground, s.found()]).toEqual([ground, 'unreadable']);
        // of one that nobody knows nothing can be said
        s.under.known = { id: 'a1', light: null };
        expect([ground, s.found()]).toEqual([ground, 'ok']);
        s.under.remove();
        document.body.style.setProperty('background-color', DARK);
        expect([ground, s.found()]).toEqual([ground, 'ok']);
        document.body.replaceChildren();
        document.body.removeAttribute('style');
      }
    } finally { document.body.removeAttribute('style'); document.documentElement.removeAttribute('style'); }
  });

  test('the photo behind a section lies over what is behind the section, and its veil is one colour: that of the section on that of the page', async () => {
    try {
      // dark is what holds the section, and the page: were each of the two faded by itself, that would be seen through the other
      const s = await inSection({ name: { color: 'rgb(110, 110, 110)' } }, { light: lightOf(plain('#ffffff')), ground: WHITE, veil: 50 });
      document.body.style.setProperty('background-color', DARK);
      expect(s.alone()).toBe('ok');
      // a section that can be seen through does let the page through, in that one colour
      s.under.shadowRoot!.querySelector<HTMLElement>('.veil > .own')!.style.setProperty('background-color', 'rgba(255, 255, 255, 0.4)');
      expect(s.alone()).not.toBe('ok');
    } finally { document.body.removeAttribute('style'); document.documentElement.removeAttribute('style'); }
  });

  test('a page that runs from dark to light is no worse beneath a photo and its veil than without: where the text lies on it is not to be told, so only what is wrong on all of it is', async () => {
    const page = 'linear-gradient(rgb(20, 20, 20), rgb(230, 230, 230))';
    try {
      for (const put of [onPhoto, inSection]) {
        const s = await put({ name: { color: WHITE } }, { light: lightOf(darkForest), veil: 80 });
        const veil = s.under.shadowRoot!.querySelector<HTMLElement>('.veil')!;
        veil.style.setProperty('background-image', page);
        // of a section that lets it through as well
        veil.querySelector<HTMLElement>('.own')?.style.setProperty('background-color', 'rgba(20, 20, 20, 0.1)');
        expect([put.name, s.alone()]).toEqual([put.name, 'ok']);
        veil.style.setProperty('background-image', page.replace('20, 20, 20', '200, 200, 200'));
        expect([put.name, s.alone()]).toEqual([put.name, 'unreadable']);
        // of the photo every spot still counts
        veil.style.setProperty('background-image', page);
        s.under.known = { id: 'a1', light: lightOf(withStreak(darkForest)) };
        s.under.veil = 10;
        await s.under.updateComplete;
        expect([put.name, s.alone()]).toEqual([put.name, 'unreadable']);
        s.under.remove();
        document.body.style.setProperty('background-image', page);
        expect([put.name, s.alone()]).toEqual([put.name, 'ok']);
        document.body.replaceChildren();
        document.body.removeAttribute('style');
      }
    } finally { document.body.removeAttribute('style'); document.documentElement.removeAttribute('style'); }
  });

  test('a veil that still becomes another one is waited for', async () => {
    const s = await onPhoto({});
    const going = [{ playState: 'running', effect: { getComputedTiming: () => ({ endTime: 200 }), getKeyframes: () => [{ opacity: '0' }] } }] as unknown as Animation[];
    expect(unfinished({ box: s.box, inside: s.inside, texts: [] })).toEqual([]);
    Object.assign(s.under.shadowRoot!.querySelector('.veil')!, { getAnimations: () => going });
    expect(unfinished({ box: s.box, inside: s.inside, texts: [] })).toEqual(going);
    document.body.replaceChildren();
    // so is the colour of a section that turns into another in the veil of its photo
    const own = await inSection({});
    expect(unfinished({ box: own.box, inside: own.inside, texts: [] })).toEqual([]);
    Object.assign(own.under.shadowRoot!.querySelector('.veil > .own')!, { getAnimations: () => going });
    expect(unfinished({ box: own.box, inside: own.inside, texts: [] })).toEqual(going);
  });

  test('a picture is known by its address when it is a file of the house: what own CSS draws under all of it can be anywhere, in the tile itself it lies where it was put', () => {
    const [beach, forest] = ['https://hub.test/api/file/a1', 'https://hub.test/api/file/b2?size=small'];
    setPictures(new Map([[beach, lightOf(whiteBeach)], [forest, lightOf(withStreak(darkForest))]]), 'a1 b2');
    try {
      const over = (image: string, color = WHITE, more: Record<string, string> = {}): InsideFound => found({ backdrop: { 'background-image': image, ...more }, name: { color } });
      expect([over(`url("${beach}")`), over(`url("${beach}")`, BLACK)]).toEqual(['unreadable', 'ok']);
      // dark but for a streak, which may lie elsewhere
      expect([over(`url("${forest}")`), over(`url("${forest}")`, BLACK)]).toEqual(['ok', 'ok']);
      // a shade over it, and a picture that may not reach
      expect(over(`linear-gradient(rgba(0, 0, 0, 0.8), rgba(0, 0, 0, 0.8)), url("${beach}")`)).toBe('ok');
      expect(over(`url("${beach}")`, WHITE, { 'background-color': DARK, 'background-repeat': 'no-repeat' })).toBe('ok');
      expect(over(`url("${beach}")`, WHITE, { 'background-color': DARK, 'background-repeat': 'no-repeat', 'background-size': 'cover' })).toBe('unreadable');
      // any other picture can be anything
      for (const image of ['url("https://hub.test/api/file/c3")', `url("${beach}"), url("https://elsewhere.test/a.png")`]) expect(over(image)).toBe('ok');
      const { box, inside, text } = (() => { const own = draw({ box: CLEAR_BOX, name: { color: WHITE } }); return { ...own, inside: own.box.firstElementChild! }; })();
      const alone = (): InsideFound => measureTexts({ box, inside, house: false, texts: [{ text, plain: null }] });
      const under = named('section-backdrop free', at([0, 0, 500, 500]));
      box.before(under);
      under.style.setProperty('background-image', `url("${forest}")`);
      expect(alone()).toBe('unreadable');
    } finally { setPictures(new Map(), null); }
    expect(found({ backdrop: { 'background-image': `url("${beach}")` }, name: { color: WHITE } })).toBe('ok');
  });

  test('what stays where it is while the page moves over it is the same under every tile, in view or not', () => {
    for (const name of ['page-backdrop', 'popup-backdrop']) {
      const { box, found: now } = draw({ box: CLEAR_BOX, name: { color: BLACK }, plain: { color: WHITE } });
      const under = named(`${name} free`, at([0, 0, 500, 500]));
      box.before(under);
      const on = (top: number, more: Record<string, string>): InsideFound => {
        places.set(box, [0, top, 240, 112]);
        drawnWith(new Map([[under, { '::before': { ...GROUND, ...more } }]]));
        return now();
      };
      for (const top of [0, 450, 900, -300]) expect([name, top, on(top, WHOLE)]).toEqual([name, top, 'unreadable']);
      // over half of it the tile comes and goes
      for (const top of [0, 450, 900]) expect([name, top, on(top, { ...WHOLE, height: '250px' })]).toEqual([name, top, 'ok']);
      vi.unstubAllGlobals();
      document.body.replaceChildren();
    }
  });

  test('of colours that run into each other the best counts, and of a picture nothing is said', () => {
    const over = (image: string, color = BLACK): InsideFound => found({ backdrop: { 'background-image': image }, name: { color } });
    expect(over('linear-gradient(rgb(20, 20, 20), rgb(40, 40, 40) 50%)')).toBe('unreadable');
    expect(found({ backdrop: { 'background-color': DARK, 'background-image': 'linear-gradient(rgba(0, 0, 0, 0), color(srgb 0.1 0.1 0.1))' } })).toBe('unreadable');
    // drawn once it may not reach the letters
    expect(found({ backdrop: { 'background-image': 'linear-gradient(rgb(20, 20, 20), rgb(40, 40, 40))', 'background-repeat': 'no-repeat' } })).toBe('ok');
    expect(over('linear-gradient(rgb(20, 20, 20), rgb(255, 255, 255))')).toBe('ok');
    expect(over('url("data:image/png;base64,AAAA")')).toBe('ok');
  });

  test('what may or may not lie beneath it takes nothing away', () => {
    const icon = (style: Record<string, string>, place: Place = [0, 40, 80, 80]): HTMLElement => named('tile-icon free', at(place, style));
    // white letters over a large dark icon
    expect(found({ name: { color: WHITE } })).toBe('unreadable');
    expect(found({ name: { color: WHITE }, others: [icon({ 'background-color': DARK })] })).toBe('ok');
    expect(found({ name: { color: WHITE }, others: [icon({ 'background-color': DARK }, [150, 0, 40, 40])] })).toBe('unreadable');
    // a backdrop that is cut to a shape, or does not reach that far
    expect(found({ backdrop: { 'background-color': DARK, 'clip-path': 'circle(20%)' } })).toBe('ok');
    // letters with a dark edge around them
    expect(found({ name: { color: WHITE, 'text-shadow': 'rgb(0, 0, 0) 0px 0px 4px' } })).toBe('ok');
  });

  test('what the plain drawing has just as well is no fault of own CSS', () => {
    const grey = { color: 'rgb(180, 180, 180)' };
    expect(found({ name: grey })).toBe('unreadable');
    expect(found({ name: grey, plain: grey })).toBe('ok');
    expect(found({ name: grey, plain: { color: 'rgb(130, 130, 130)' } })).toBe('unreadable');
  });

  test('letters that are drawn nowhere, or with other colours than they say, are left alone', () => {
    const { text, found: now } = draw({ backdrop: { 'background-color': DARK } });
    places.set(text, [0, 0, 0, 0]);
    expect(now()).toBe('ok');
    expect(found({ backdrop: { 'background-color': DARK }, head: { filter: 'brightness(1.5)' } })).toBe('ok');
    expect(found({ backdrop: { 'background-color': DARK }, head: { filter: 'drop-shadow(rgb(0, 0, 0) 1px 1px 2px)' } })).toBe('unreadable');
  });

  test('what still moves to where it stays is told, and what never stops in its colours cannot be', () => {
    const { box, text, found: now } = draw({ backdrop: { 'background-color': DARK } });
    const motion = (endTime: number, frame: Record<string, string>, playState = 'running'): Animation => ({ playState, effect: { getComputedTiming: () => ({ endTime }), getKeyframes: () => [frame] } }) as unknown as Animation;
    let going: Animation[] = [];
    Object.assign(box, { getAnimations: () => going });
    const measured = { box, inside: box.firstElementChild!, texts: [{ text, plain: null }] };
    expect(unfinished(measured)).toEqual([]);
    going = [motion(200, { backgroundColor: DARK })];
    expect(unfinished(measured)).toEqual(going);
    going = [motion(200, { backgroundColor: DARK }, 'finished')];
    expect(unfinished(measured)).toEqual([]);
    going = [motion(Infinity, { transform: 'none' })];
    expect([unfinished(measured), now()]).toEqual([[], 'unreadable']);
    going = [motion(Infinity, { opacity: '0' })];
    expect([unfinished(measured), now()]).toEqual([[], 'ok']);
    // the same of what lies under all of it, with what is drawn before and after that
    Object.assign(box, { getAnimations: () => [] });
    going = [];
    const under = named('section-backdrop free', at([0, 0, 500, 500]));
    const asked: unknown[] = [];
    Object.assign(under, { getAnimations: (how: unknown) => { asked.push(how); return going; } });
    box.before(under);
    box.style.setProperty('background-color', 'rgba(0, 0, 0, 0)');
    (box.firstElementChild!.firstElementChild as HTMLElement).removeAttribute('style');
    text.style.setProperty('color', WHITE);
    expect([unfinished(measured), now()]).toEqual([[], 'unreadable']);
    going = [motion(200, { opacity: '0' })];
    expect(unfinished(measured)).toEqual(going);
    going = [motion(Infinity, { backgroundColor: DARK })];
    expect([unfinished(measured), now()]).toEqual([[], 'ok']);
    expect(asked.every((how) => (how as { subtree?: boolean } | undefined)?.subtree === true)).toBe(true);
  });
});
