import { nothing, type TemplateResult } from 'lit';
import { over, type Rgba } from '../../theme/legible';
import type { MhBackdrop } from '../backdrop';
import type { Room } from '../../theme/shapes';
import { checkControls, checkText, fitsIn, outlineOf, touchBox, worstOf, type Box, type InsideFound } from '../model/inside-check';
import { pictureLight, spotsOf } from '../model/photo-ground';
import { themePixels } from '../theme-pixels';

// What stands where and in which colours in an inside that own CSS draws, read from the page as it is shown. What to make of
// that is up to `inside-check`; what cannot be told from the page is no fault.

/** Letters of an inside, with the same ones of the plain drawing that is there unseen. A value never makes a place plain. */
export interface Lettered { text: Element; plain: Element | null; value?: boolean }

// ----- what is touched -----

const SLIDER = 'mh-slider';
const DIAL = 'mh-dial';
const HOLD = 'mh-hold-button';
const CHOICE = 'mh-choice-group';
const CONTROLS = ['button', SLIDER, DIAL, HOLD, 'mh-stepper', CHOICE, 'mh-switch'] as const;
const CONTROL_TAG = new RegExp(`<(?:mh-)?(${CONTROLS.map((name) => name.replace('mh-', '')).join('|')})[\\s>]`, 'g');

/** What is touched in the place of the controls, in its order; of what holds buttons, choices or a switch of its own those. */
export function controlsIn(place: Element): Element[] {
  return [...place.querySelectorAll(CONTROLS.join())].flatMap((element) => (
    ['button', SLIDER, DIAL].includes(element.localName) ? [element] : [...(element.shadowRoot?.querySelectorAll('button, [role="radio"], [role="switch"]') ?? [])]));
}

/** The kinds of controls in what is going to be drawn, in its order: known before any of it is on the page. */
export function controlsNamed(drawn: unknown): string {
  const names: string[] = [];
  const read = (part: unknown): void => {
    if (Array.isArray(part)) { part.forEach(read); return; }
    if (part === nothing || typeof part !== 'object' || part === null || !('strings' in part)) return;
    const { strings, values } = part as TemplateResult;
    strings.forEach((text, at) => {
      for (const [, name] of text.matchAll(CONTROL_TAG)) names.push(name!);
      read(values[at]);
    });
  };
  read(drawn);
  return names.join(' ');
}

const boxOf = (element: Element): Box => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
};

/** What is dragged along its width, or says in words what it does: the area it is touched in makes that no wider. */
const needsWidth = (control: Element): boolean => control.localName === SLIDER || [HOLD, CHOICE].includes((control.getRootNode() as Partial<ShadowRoot>).host?.localName ?? '');

/** How much larger or smaller all of it is shown than it is: pressed, or in a window that still opens. */
function shownBy(box: HTMLElement): number {
  const [shown, own] = [boxOf(box).width, box.offsetWidth];
  return own > 0 && Math.abs(shown - own) > 1 ? shown / own : 1;
}

/** Where elements stand in a box, counted from its corner, and how large they are there: however large all of it is shown. */
export function placesIn(box: HTMLElement, elements: readonly Element[]): Box[] {
  const [by, from] = [shownBy(box), boxOf(box)];
  return elements.map(boxOf).map(({ left, top, width, height }) => ({ left: (left - from.left) / by, top: (top - from.top) / by, width: width / by, height: height / by }));
}

type Touched = {
  box: HTMLElement; strip: Element | null; controls: readonly Element[]; plain: readonly Element[];
  /** Whether a control has the invisible area around it (`.hit`), which is touched too. */
  grows?: (control: Element) => boolean;
};

/**
 * Whether what is touched can be, held against the plain drawing of the same: `plain` has the same controls in the same
 * order. What the dashboard says itself lies over both, so that is a fault only of what own CSS put there.
 */
export function measureControls({ box, strip, controls, plain, grows = () => true }: Touched): InsideFound {
  const min = themePixels('target-min');
  const by = shownBy(box);
  const place = (element: Element): Box => {
    const { left, top, width, height } = boxOf(element);
    return { left: left / by, top: top / by, width: width / by, height: height / by };
  };
  const touched = (elements: readonly Element[]): Box[] => elements.map((element) => (grows(element) ? touchBox(place(element), min, needsWidth(element) ? 'height' : 'both') : place(element)));
  const [within, said] = [place(box), strip && place(strip)];
  return checkControls(within, touched(controls), said, min, { box: within, controls: touched(plain), strip: said });
}

// ----- what lies under what the dashboard says itself -----

/** By how much of a pixel what stands at an edge can be past it. */
const ROUNDED = 0.5;

/** The words in an element that can be seen: not the room that is kept free in it for something else. */
function* wordsIn(text: Element): Generator<Text> {
  const reader = text.ownerDocument.createTreeWalker(text, NodeFilter.SHOW_TEXT);
  while (reader.nextNode()) {
    const words = reader.currentNode as Text;
    if (words.data.trim() !== '' && getComputedStyle(words.parentElement!).visibility !== 'hidden') yield words;
  }
}

/** Whether not every word of a text is there in one piece: cut off, or one of them is broken over two lines. */
export function brokenWords(text: HTMLElement): boolean {
  if (text.scrollWidth > text.clientWidth + 1 || text.scrollHeight > text.clientHeight + 1) return true;
  const range = text.ownerDocument.createRange();
  return [...wordsIn(text)].some((words) => [...words.data.matchAll(/\S+/g)].some(({ 0: word, index }) => {
    range.setStart(words, index);
    range.setEnd(words, index + word.length);
    return range.getClientRects().length > 1;
  }));
}

/** Whether own CSS turns a text: the box around it is higher then than it is itself, and does not tell where its lines end. */
export const isTurned = (text: HTMLElement): boolean => Math.abs(boxOf(text).height / shownBy(text) - text.offsetHeight) > 1;

/**
 * Whether not all of a text is there: it goes on past the end of its line, where dots stand for the rest, or on a line that is
 * not drawn. Letters stand out of a line that own CSS makes low: they are there all the same. Of a text that is turned only a
 * whole pixel too much is seen.
 */
export function cutOff(text: HTMLElement): boolean {
  const turned = isTurned(text);
  const { fontSize, lineHeight, paddingRight } = getComputedStyle(text);
  const words = text.ownerDocument.createRange();
  words.selectNodeContents(text);
  const by = shownBy(text);
  const lines = [...words.getClientRects()];
  const under = turned ? Number.parseFloat(fontSize) / 2 : Math.max(0, (lines[0]?.height ?? 0) / by - (Number.parseFloat(lineHeight) || Infinity)) / 2;
  if (text.scrollWidth > text.clientWidth || text.scrollHeight > text.clientHeight + under + 1) return true;
  const { left, width } = boxOf(text);
  const end = left + width - (Number.parseFloat(paddingRight) || 0) * by;
  // the dots are there already for less than a pixel too much
  return !turned && lines.some(({ right }) => right > end + 0.05);
}

/** The lines of a text as far as they are drawn; where not a word of it fits where it stands, that place. */
function linesOf(text: Element): Box[] {
  const holder = text.parentElement;
  const [own, around] = [boxOf(text), holder && /clip|hidden/.test(getComputedStyle(holder).overflow) ? [boxOf(holder)] : []];
  const drawn = ({ left, top, width, height }: Box, cuts: readonly Box[]): Box[] => {
    const middle = top + height / 2;
    if (cuts.some((cut) => middle < cut.top || middle > cut.top + cut.height)) return [];
    const [start, end] = [Math.max(left, ...cuts.map((cut) => cut.left)), Math.min(left + width, ...cuts.map((cut) => cut.left + cut.width))];
    return end > start ? [{ left: start, top, width: end - start, height }] : [];
  };
  const range = text.ownerDocument.createRange();
  const all = [...wordsIn(text)].flatMap((words) => {
    range.selectNodeContents(words);
    return [...range.getClientRects()];
  });
  const lines = all.flatMap((line) => drawn(line, [own, ...around]));
  return lines.length > 0 || all.length === 0 ? lines : drawn(own, around);
}

/** How wide each line of a text is, as it is laid out. */
export const widthsOf = (text: HTMLElement): number[] => linesOf(text).map(({ width }) => width / shownBy(text));

/** How much room the words of an element take, also those that are not seen, and how wide each of their lines is: what is the same here fits in the same place, or does not. */
export const roomTaken = (text: HTMLElement): string => [text.scrollWidth, text.scrollHeight, ...widthsOf(text).map(Math.round)].join(' ');

/**
 * How many lines of these texts lie under something. They may touch it: a line is only as high as its letters are, without the
 * room above and below them. Where they are to fit in a box with it that room counts as well, and so does a line that comes out of the box.
 */
export function linesUnder(over: Element, texts: readonly Element[], box?: Element): number {
  const { left, top, width, height } = boxOf(over);
  const around = box && boxOf(box);
  const [above, high] = around ? [0, 1] : [1 / 4, 1 / 2];
  return texts.flatMap(linesOf).filter((line) => (
    meets({ ...line, top: line.top + line.height * above, height: line.height * high }, { left: left + 1, top, width: width - 2, height })
      || (around !== undefined && (line.top < around.top || line.top + line.height > around.top + around.height)))).length;
}

/** Whether something lies over one of these controls. */
export const liesOver = (over: Element, controls: readonly Element[]): boolean => controls.map(boxOf).some((control) => control.width > 0 && meets(control, boxOf(over)));

/** Whether something comes out of the box on any side, but for what a browser rounds off. */
export function sticksOut(box: Element, own: Element): boolean {
  const [around, { left, top, width, height }] = [boxOf(box), boxOf(own)];
  return Math.max(around.left - left, around.top - top, left + width - around.left - around.width, top + height - around.top - around.height) > ROUNDED;
}

/** How far from the bottom of the box something reaches up. */
export const reachesUp = (box: HTMLElement, own: Element): number => (boxOf(box).top + boxOf(box).height - boxOf(own).top) / shownBy(box);

// ----- what fits in the shape a tile is cut to -----

interface InShape {
  /** What has that shape; and the room in it, as how much to stay away from each side in percents, for a drawing of which no more is known. */
  backdrop: Element; room: Room;
  texts: readonly Lettered[];
  /** The words the dashboard says itself. */
  said: HTMLElement | null;
  controls: readonly Element[];
  /** What nobody touches but has a ground of its own as well, such as a bar, or a cell with words on it. */
  grounds: readonly Element[];
}
/** The room around the letters of a line, above as well as below them, of how high it is. */
const AROUND_LETTERS = 1 / 6;
/** How round the corners of a control or of a ground are at least, of its short side. */
const CORNERS = 1 / 4;

/** A name has to be there for at least this much of it, or for as much of that as the plain tile has. */
const LEAST_OF_NAME = 0.55;
const wholeOf = (text: Element): number => (text.scrollWidth > 0 ? Math.min(1, text.clientWidth / text.scrollWidth) : 1);

/**
 * Whether too much of a text is left out: anything of a value, which cells have in letters of their own, and much of anything
 * else. What a tile says besides a real state always is as many whole pieces as there is room for.
 */
function isLost({ text, plain, value }: Lettered): boolean {
  if (text.matches('.besides')) return false;
  if (!value) return wholeOf(text) < LEAST_OF_NAME * (plain ? wholeOf(plain) : 1);
  const own = [...text.querySelectorAll<HTMLElement>('b')];
  if (own.length > 0) return own.some(brokenWords);
  return cutOff(text as HTMLElement) && !(plain && cutOff(plain as HTMLElement));
}

/**
 * Whether all of an inside lies within the shape its tile is cut to: the letters of its words and what is touched, neither of
 * them over the other, with all of its value and of what the dashboard says itself. A name or a state can end in dots there.
 */
export function measureShape({ backdrop, room, texts, said, controls, grounds }: InShape): InsideFound {
  const { left, top, width, height } = boxOf(backdrop);
  const style = getComputedStyle(backdrop);
  const masked = isSet(style.maskImage) || isSet(style.webkitMaskImage);
  const outline = masked ? outlineOf(`polygon(${[[room[0], room[1]], [100 - room[2], room[1]], [100 - room[2], 100 - room[3]], [room[0], 100 - room[3]]].map(([x, y]) => `${x}% ${y}%`).join()})`, width, height)
    : outlineOf(style.clipPath, width, height);
  if (!outline) return 'ok';
  const fits = (own: Box): boolean => fitsIn(outline, { ...own, left: own.left - left, top: own.top - top });
  // with words on it its edge is seen against that of the tile: it stays clear of that, with the corners it has itself
  const clear = (cell: Element): boolean => {
    const own = boxOf(cell);
    if (own.width <= 0 || own.height <= 0) return true;
    const apart = themePixels('space-4');
    const [wide, high] = [own.width + 2 * apart, own.height + 2 * apart];
    const round = Math.min((Number.parseFloat(getComputedStyle(cell).borderTopLeftRadius) || 0) * shownBy(cell as HTMLElement) + apart, wide / 2, high / 2);
    // of a round corner its two ends and its middle
    return [[0, round], [round, 0], [round * (1 - Math.SQRT1_2), round * (1 - Math.SQRT1_2)]].every(([x, y]) => (
      fits({ left: own.left - apart + x!, top: own.top - apart + y!, width: wide - 2 * x!, height: high - 2 * y! })));
  };
  const lines = [...texts.map(({ text }) => text), ...(said ? [said] : [])].flatMap(linesOf);
  const solid = [...controls, ...grounds].map(boxOf).filter((own) => own.width > 0 && own.height > 0);
  const whole = lines.every((line) => fits({ ...line, top: line.top + line.height * AROUND_LETTERS, height: line.height * (1 - 2 * AROUND_LETTERS) }))
    && solid.every((own) => {
      const round = Math.min(own.width, own.height) * CORNERS;
      return fits({ ...own, left: own.left + round, width: own.width - 2 * round }) && fits({ ...own, top: own.top + round, height: own.height - 2 * round });
    });
  const cells = [...grounds].filter((own) => own.matches('.cell')).every(clear);
  const words = texts.map(({ text }) => text);
  const over = [...controls, ...(said ? [said] : [])].some((own) => linesUnder(own, words) > 0);
  return whole && cells && !over && !(said && brokenWords(said)) && !texts.some(isLost) ? 'ok' : 'outside';
}

// ----- what is read -----

const CLEAR: Rgba = { r: 0, g: 0, b: 0, a: 0 };
/** The colours in a value as the browser says it: none of them holds another. */
const COLOURS = /(?:rgba?|color|hsla?|hwb|lab|lch|oklab|oklch)\([^()]*\)/g;

let pen: CanvasRenderingContext2D | null | undefined;
/** A colour of any other space, as the screen shows it. */
function painted(colour: string): Rgba | null {
  pen ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  if (!pen) return null;
  pen.clearRect(0, 0, 1, 1);
  pen.fillStyle = colour;
  pen.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0, a = 0] = [...pen.getImageData(0, 0, 1, 1).data].map((channel) => channel / 255);
  return { r, g, b, a };
}

/** A colour as the browser says it once it has worked it out; null for what is none. */
export function shownColour(value: string): Rgba | null {
  if (value === '') return null;
  const own = /^(rgba?|color)\((?:srgb )?([-\d.e,/\s]|none)+\)$/.exec(value);
  if (!own) return painted(value);
  const [r = 0, g = 0, b = 0, a = 1] = value.slice(value.indexOf('(') + 1, -1).replace('srgb', '').split(/[\s,/]+/).filter(Boolean).map((part) => (part === 'none' ? 0 : Number(part)));
  const most = own[1] === 'color' ? 1 : 255;
  return { r: r / most, g: g / most, b: b / most, a };
}

/**
 * What lies beneath a text: the colours it can have there, `null` when that cannot be told; not `sure` when it may lie
 * elsewhere. `every`: a photo that the text moves over, so that each of its colours comes beneath it at some time.
 */
interface Layer { colours: readonly Rgba[] | null; sure: boolean; every?: boolean }

const isSet = (value: string | undefined): boolean => value !== undefined && value !== '' && value !== 'none' && value !== 'normal';
/** What makes other colours of what is drawn than it says of itself. */
const bends = (style: CSSStyleDeclaration): boolean => /brightness|contrast|saturate|grayscale|sepia|invert|hue-rotate|url/.test(`${style.filter ?? ''}`);
const faded = (colour: Rgba, by: number): Rgba => ({ ...colour, a: colour.a * by });

/** What stands between the commas of a value, but for those within brackets. */
const listed = (value: string): string[] => (value.match(/(?:[^,(]|\((?:[^()]|\([^()]*\))*\))+/g) ?? []).map((part) => part.trim());
/** The colours that run into each other in a gradient; null when one of them cannot be told. */
function stopsOf(image: string): Rgba[] | null {
  const stops = (image.match(COLOURS) ?? []).map(shownColour);
  return stops.length === 0 || stops.includes(null) ? null : (stops as Rgba[]);
}

/** The pictures an element is painted with and what is beneath those; null when one of them is no file of the house, for that can be anything. */
function picturesOn(style: CSSStyleDeclaration, ground: Rgba, opacity: number, { sure, every }: Omit<Layer, 'colours'>): Layer[] | null {
  const [images, sizes, repeats] = [listed(style.backgroundImage), listed(style.backgroundSize ?? ''), listed(style.backgroundRepeat ?? '')];
  // faded together they are not what each of them is by itself
  if (opacity < 1 && (images.length > 1 || ground.a > 0)) return null;
  const all = images.map((image, at): Layer | null => {
    const address = /^url\("([^"]*)"\)$/.exec(image)?.[1];
    const light = address === undefined ? null : pictureLight(address);
    const colours = address === undefined ? stopsOf(image) : light && spotsOf(light);
    const reaches = !(repeats[at % repeats.length] ?? '').includes('no-repeat') || sizes[at % sizes.length] === 'cover';
    return colours && { colours: colours.map((colour) => faded(colour, opacity)), sure: sure && reaches, every: every === true && light !== null };
  });
  return all.includes(null) ? null : [...(all as Layer[]), { colours: [faded(ground, opacity)], sure }];
}

/** What an element is painted with, from the top down. */
function paintOf(style: CSSStyleDeclaration, opacity: number, how: Omit<Layer, 'colours'>): Layer[] {
  const { sure } = how;
  const untold: Layer[] = [{ colours: null, sure }];
  const ground = shownColour(style.backgroundColor) ?? CLEAR;
  const image = style.backgroundImage;
  if (bends(style)) return untold;
  if (!isSet(image)) return [{ colours: [faded(ground, opacity)], sure }];
  if (image.includes('image-set(')) return untold;
  if (image.includes('url(')) return picturesOn(style, ground, opacity, how) ?? untold;
  const stops = stopsOf(image);
  if (!stops) return untold;
  // where it is not repeated it may not reach
  const all = [...stops.map((stop) => over(stop, ground)), ...(style.backgroundRepeat?.includes('no-repeat') ? [ground] : [])];
  return [{ colours: all.map((colour) => faded(colour, opacity)), sure }];
}

const covers = (outer: Box, own: Box): boolean => outer.left <= own.left + 1 && outer.top <= own.top + 1
  && outer.left + outer.width >= own.left + own.width - 1 && outer.top + outer.height >= own.top + own.height - 1;
const meets = (one: Box, other: Box): boolean => one.left < other.left + other.width && other.left < one.left + one.width && one.top < other.top + other.height && other.top < one.top + one.height;

/** What holds an element, out of its shadow tree as well. */
const holderOf = (element: Element): Element | null => element.assignedSlot ?? element.parentElement ?? ((element.getRootNode() as Partial<ShadowRoot>).host ?? null);
/** An element and what it is in, up to and without another one, or up to the page. */
function upFrom(element: Element, end: Element | null = null): Element[] {
  const chain: Element[] = [];
  for (let at: Element | null = element; at && at !== end; at = holderOf(at)) chain.push(at);
  return chain;
}

/** The layer the dashboard puts under everything of a box, for own CSS. */
const BACKDROP = '[part*="-backdrop"]';
const backdropsIn = (place: ParentNode): Element[] => [...place.children].filter((child) => child.matches(BACKDROP));
/**
 * What lies under everything of the page, or of a section. It may have a photo, with a veil over that. `inBox`: in the box
 * of the section that holds it, so over the colour of that; else what holds it lies over it.
 */
const UNDER_ALL = 'mh-backdrop';
type Below = { root: ShadowRoot; photo: readonly Rgba[] | null; veils: readonly Element[]; inBox: boolean };
const below = (holder: Element): Below[] => [...holder.children].flatMap((child) => {
  if (child.localName !== UNDER_ALL || !child.shadowRoot) return [];
  const { photoGrounds, section = null } = child as Partial<MhBackdrop>;
  return [{ root: child.shadowRoot, photo: photoGrounds?.call(child as MhBackdrop) ?? null, veils: [...child.shadowRoot.querySelectorAll('.veil')], inBox: section !== null }];
});

const isCut = (style: CSSStyleDeclaration): boolean => isSet(style.clipPath) || isSet(style.maskImage);
const isMoved = ({ transform, translate, rotate, scale }: CSSStyleDeclaration): boolean => [transform, translate, rotate, scale].some(isSet);
const px = (length: string | undefined): number => parseFloat(length ?? '');

/** Whether what is drawn before or after an element, at a place of its own in that, lies under all of a text. */
function reaches(element: Element, style: CSSStyleDeclaration, text: Box): boolean {
  if (style.position !== 'absolute' || isCut(style) || isMoved(style)) return false;
  const { left, top } = boxOf(element);
  return covers({ left: left + px(style.left) + (px(style.marginLeft) || 0), top: top + px(style.top) + (px(style.marginTop) || 0), width: px(style.width), height: px(style.height) }, text);
}

/** What own CSS draws before and after an element, the upper one first. Only of a backdrop it is sure that it lies under the letters. */
function besideOf(element: Element, opacity: number, text: Box, every = false): Layer[] {
  const level = (style: CSSStyleDeclaration): number => px(style.zIndex) || 0;
  return ['::after', '::before'].map((which) => getComputedStyle(element, which))
    .filter((style) => isSet(style.content) && style.display !== 'none' && style.visibility !== 'hidden')
    .sort((one, other) => level(other) - level(one))
    .flatMap((style) => paintOf(style, opacity * Number(style.opacity || 1), { sure: element.matches(BACKDROP) && reaches(element, style, text), every }));
}

/** An element of the inside with what is drawn before and behind it, from the top down. */
function layersOf(element: Element, box: Element, text: Box, sure: boolean): Layer[] {
  const opacity = upFrom(element, box).reduce((all, own) => all * Number(getComputedStyle(own).opacity || 1), 1);
  const style = getComputedStyle(element);
  return [...besideOf(element, opacity, text), ...paintOf(style, opacity, { sure: sure && !isCut(style) && covers(boxOf(element), text) })];
}

/** What stays where it is while what is on it moves: that is on any place of it, also one that is not in view now. */
const STAYS = '[part~="page-backdrop"], [part~="popup-backdrop"]';

/**
 * What lies under the whole box: the box itself, and everything it is in down to the page. The box has its place in what is
 * around it, but another one like it has another, so of a photo there every spot counts.
 */
function layersUnder(box: Element): Layer[] {
  const place = boxOf(box);
  const own = (element: Element): Layer[] => paintOf(getComputedStyle(element), 1, { sure: true, every: element !== box });
  const ground = (element: Element): Layer[] => (flickers(element) ? [{ colours: null, sure: false }] : [...besideOf(element, 1, element.matches(STAYS) ? boxOf(element) : place, true), ...own(element)]);
  const beneath = ({ root, photo, veils }: Below): Layer[] => {
    const pictured = photo === null || photo.length > 0;
    return [...(pictured ? veils.map(veilOf) : []), ...backdropsIn(root).flatMap(ground), ...(pictured ? [{ colours: photo, sure: true, every: true }] : [])];
  };
  return upFrom(box).flatMap((element) => {
    const under = below(element);
    const [inIt, behind] = [true, false].map((inBox) => under.filter((one) => one.inBox === inBox).flatMap(beneath)) as [Layer[], Layer[]];
    return [...(element === box ? [] : backdropsIn(element).flatMap(ground)), ...inIt, ...own(element), ...behind];
  });
}

/**
 * A veil is one colour, that of all in it together, and that is seen through as far as the veil is. Where the colour of the page
 * or of the section runs from one into another, it counts here as it does without a photo: by the best of them.
 */
function veilOf(veil: Element): Layer {
  const planes = [...veil.children].reverse().concat(veil).flatMap((plane) => paintOf(getComputedStyle(plane), 1, { sure: true, every: true }));
  const opacity = Number(getComputedStyle(veil).opacity || 1);
  return { colours: groundsOf(planes)?.flat().map((colour) => faded(colour, opacity)) ?? null, sure: true, every: planes.some(({ every }) => every) };
}

/** Whether nothing of what lies behind a box is seen in it: by a colour of its own, or by what own CSS draws under everything in it. Of a picture that cannot be told. */
export function hasGround(box: Element): boolean {
  for (const own of [...backdropsIn(box), box]) {
    const style = getComputedStyle(own);
    const painted = paintOf(style, Number(style.opacity || 1), { sure: !isCut(style) });
    if (style.backgroundImage?.includes('url(') || painted.some(({ colours }) => !colours)) return false;
    if (painted.some(({ colours, sure }) => sure && colours!.every(({ a }) => a === 1))) return true;
  }
  return false;
}

const MOST_GROUNDS = 256;
/** Every colour that layers can show together, given from the top down, for each spot of the photos in them apart; null when that cannot be told. */
function groundsOf(layers: readonly Layer[]): Rgba[][] | null {
  const solid = layers.findIndex(({ colours, sure }) => sure && colours !== null && colours.every(({ a }) => a === 1));
  const on = (grounds: readonly Rgba[], can: readonly Rgba[]): Rgba[] =>
    [...new Map(grounds.flatMap((under) => can.map((colour) => over(colour, under))).map((colour) => [Object.values(colour).join(), colour])).values()];
  let spots = [[CLEAR]];
  for (const { colours, sure, every } of layers.slice(0, solid < 0 ? undefined : solid + 1).reverse()) {
    if (!colours) return null;
    const can = sure ? colours : [CLEAR, ...colours];
    spots = every ? can.flatMap((colour) => spots.map((grounds) => on(grounds, [colour]))) : spots.map((grounds) => on(grounds, can));
    if (spots.reduce((all, grounds) => all + grounds.length, 0) > MOST_GROUNDS) return null;
  }
  return spots;
}

/** What never ends of its motion changes its colours: then they are not to be told. */
const flickers = (element: Element): boolean => motionOf(element).some((animation) => endOf(animation) === Infinity
  && animation.effect instanceof Object && (animation.effect as KeyframeEffect).getKeyframes().some((frame) => Object.keys(frame).some((name) => /color|opacity|background|filter|visibility/i.test(name))));
/** Of a backdrop also that of what is drawn before and after it: there is nothing else in it. */
const motionOf = (element: Element): Animation[] => (typeof element.getAnimations === 'function' ? element.getAnimations({ subtree: element.matches(BACKDROP) }) : []).filter(({ playState }) => playState !== 'finished');
const endOf = ({ effect }: Animation): unknown => effect?.getComputedTiming().endTime;

type Texts = { box: Element; inside: Element; texts: readonly Lettered[] };

/** What is still on its way to how it stays: letters that come in, a colour that turns into another. */
export function unfinished({ box, inside, texts }: Texts): Animation[] {
  const all = new Set([...texts.flatMap(({ text }) => upFrom(text)), ...backdropsIn(inside), ...upFrom(box).flatMap((own) => [...(own === box ? [] : backdropsIn(own)), ...below(own).flatMap(({ root, veils }) => [...backdropsIn(root), ...veils.flatMap((veil) => [veil, ...veil.children])])])]);
  return [...all].flatMap(motionOf).filter((animation) => endOf(animation) !== Infinity);
}

/** The best of what a text can be on: where it lies exactly is not to be told, so only what is wrong everywhere is. */
const bestOf = (found: readonly InsideFound[]): InsideFound => (['ok', 'low'] as const).find((own) => found.includes(own)) ?? 'unreadable';

/**
 * Whether the letters of an inside can be read on what lies beneath them, down to the page. What the plain drawing has just as
 * well is no fault of own CSS, and drawing it that way would mend nothing.
 */
export function measureTexts({ box, inside, texts, house }: Texts & { house: boolean }): InsideFound {
  if (texts.length === 0) return 'ok';
  const root = parseFloat(getComputedStyle(box.ownerDocument.documentElement).fontSize) || 16;
  const under = layersUnder(box);
  const backdrops = backdropsIn(inside);
  const parts = [...inside.querySelectorAll('[part]')];
  const read = (text: Element, value: boolean, others: readonly Element[]): InsideFound => {
    const place = boxOf(text);
    const chain = upFrom(text, box);
    const style = getComputedStyle(text);
    const colour = shownColour(style.color);
    const behind = others.filter((own) => backdrops.includes(own));
    if (!colour || [...chain, ...behind].some((own) => bends(getComputedStyle(own))) || [...upFrom(text), ...behind].some(flickers)) return 'ok';
    const opacity = chain.reduce((all, own) => all * Number(getComputedStyle(own).opacity || 1), 1);
    const around = (isSet(style.textShadow) ? style.textShadow.match(COLOURS) ?? [] : []).map(shownColour).filter((own) => own !== null);
    const beside = others.filter((own) => !chain.includes(own) && !text.contains(own) && meets(boxOf(own), place)).sort((one, other) => Number(backdrops.includes(one)) - Number(backdrops.includes(other)));
    const grounds = groundsOf([
      { colours: around, sure: false },
      ...chain.filter((own) => own !== inside).flatMap((own) => layersOf(own, box, place, true)),
      ...beside.flatMap((own) => layersOf(own, box, place, backdrops.includes(own))),
      ...(chain.includes(inside) ? layersOf(inside, box, place, true) : []),
      ...under,
    ]);
    const em = (parseFloat(style.fontSize) || root) / root;
    return grounds === null ? 'ok' : worstOf(grounds.map((spot) => bestOf(spot.map((ground) => checkText({ colour: faded(colour, opacity), em, value }, [ground], house)))));
  };
  return worstOf(texts.map(({ text, plain, value = false }) => {
    const { width, height } = boxOf(text);
    if (width <= 0 || height <= 0) return 'ok';
    const found = read(text, value, parts);
    if (found === 'ok' || !plain) return found;
    const before = read(plain, value, []);
    return worstOf([before, found]) === before ? 'ok' : found;
  }));
}
