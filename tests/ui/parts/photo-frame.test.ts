// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { FRAME_AHEAD_MS, MhPhotoFrame, type FramedPhoto, type FramedSlide } from '../../../src/ui/parts/photo-frame';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import type { MhPhoto } from '../../../src/ui/parts/photo';

/** Every photo the browser was asked to decode, oldest first; the test says when each is there. */
let asked: { src: string; done(ok?: boolean): Promise<void> }[] = [];
/** The fades that run now, by what fades; the test says when they end. */
let fades = new Map<Element, () => void>();
let still = false;

const START = new Date(2026, 10, 24, 14, 40).getTime();
const EVERY = 5 * 60_000;
const turn = async (): Promise<void> => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); };

beforeEach(() => {
  asked = [];
  fades = new Map();
  still = false;
  vi.useFakeTimers({ now: START, toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.spyOn(HTMLImageElement.prototype, 'decode').mockImplementation(function (this: HTMLImageElement) {
    return new Promise<void>((resolve, reject) => {
      asked.push({ src: this.getAttribute('src')!, done: async (ok = true) => { if (ok) resolve(); else reject(new DOMException('', 'EncodingError')); await turn(); } });
    });
  });
  // a layer fades from the moment it is shown, unless somebody asked for less motion
  Object.defineProperty(Element.prototype, 'getAnimations', {
    configurable: true,
    value(this: Element) { return still ? [] : [{ finished: new Promise<void>((resolve) => { fades.set(this, resolve); }) }]; },
  });
});
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  delete (Element.prototype as { getAnimations?: unknown }).getAnimations;
});

const photo = (src: string | null, more: Partial<FramedPhoto> = {}): FramedPhoto => ({ id: `id of ${src}`, src, width: 1920, height: 1200, fit: 'cover', ...more });
const slide = (...srcs: (string | null)[]): FramedSlide => ({ key: srcs.join(' '), photos: srcs.map((src) => photo(src)) });
const [LAKE, BEACH, WOODS] = [slide('lake'), slide('beach'), slide('woods')];

async function show(props: Partial<MhPhotoFrame> = {}) {
  const frame = document.createElement('mh-photo-frame');
  const heard: string[][] = [];
  const all = (selector: string) => [...frame.shadowRoot!.querySelectorAll<HTMLElement>(selector)];
  /** What the browser has or gets now, per layer. */
  const held = (layer: Element) => [...layer.querySelectorAll<MhPhoto>('mh-photo')].map((one) => one.shadowRoot!.querySelector('img')!.getAttribute('src'));
  const layers = () => all('.layer').map((layer) => [layer.classList.contains('on') ? 'on' : 'coming', ...held(layer)]);
  frame.addEventListener('slide-shown', () => heard.push(layers().filter(([on]) => on === 'on').map(([, ...srcs]) => srcs.join('+'))));
  Object.assign(frame, { slide: LAKE, next: BEACH, until: START + EVERY, ...props });
  document.body.append(frame);
  await turn();
  const change = async (next: Partial<MhPhotoFrame>): Promise<void> => { Object.assign(frame, next); await turn(); };
  const wait = async (ms: number): Promise<void> => { await vi.advanceTimersByTimeAsync(ms); await turn(); };
  const faded = async (): Promise<void> => { for (const end of fades.values()) end(); fades.clear(); await turn(); };
  return { frame, heard, all, layers, change, wait, faded };
}
const css = MhPhotoFrame.styles.map((part) => part.cssText).join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');

test('the next photo is asked for and decoded half a minute before its turn, and not earlier', async () => {
  expect(FRAME_AHEAD_MS).toBe(30_000);
  const s = await show();
  await asked[0]!.done();
  expect([s.layers(), asked.map(({ src }) => src)]).toEqual([[['on', 'lake']], ['lake']]);
  await s.wait(EVERY - 30_001);
  expect(asked.map(({ src }) => src)).toEqual(['lake']);
  await s.wait(1);
  expect([s.layers(), asked.map(({ src }) => src)]).toEqual([[['on', 'lake'], ['coming', 'beach']], ['lake', 'beach']]);
  // it is there before its turn, and nobody sees it yet
  await asked[1]!.done();
  expect([s.layers()[1], s.heard]).toEqual([['coming', 'beach'], [['lake']]]);
});

test('at its turn it fades in over the one before; after that there is one photo left', async () => {
  const s = await show();
  await asked[0]!.done();
  await s.wait(EVERY - 30_000);
  await asked[1]!.done();
  await s.change({ slide: BEACH, next: WOODS, until: START + 2 * EVERY });
  expect(s.layers()).toEqual([['on', 'lake'], ['on', 'beach']]);
  await s.faded();
  expect(s.layers()).toEqual([['on', 'beach']]);
  // told when it begins to be seen, and when it is the only one
  expect(s.heard).toEqual([['lake'], ['lake', 'beach'], ['beach']]);
  // it was not asked for a second time
  expect(asked.map(({ src }) => src)).toEqual(['lake', 'beach']);
  expect(css).toMatch(/\.layer \{[^}]*opacity: 0;/);
  expect(css).toMatch(/\.layer\.on \{ opacity: 1; transition: opacity var\(--frame-crossfade\); \}/);
});

test('one that is not there yet at its turn is waited for: until then the one before stays', async () => {
  const s = await show();
  await asked[0]!.done();
  await s.change({ slide: BEACH, next: WOODS });
  expect(s.layers()).toEqual([['on', 'lake'], ['coming', 'beach']]);
  await asked[1]!.done();
  expect(s.layers()).toEqual([['on', 'lake'], ['on', 'beach']]);
  // and when the one after that comes while it still fades, that one is what is left
  await s.change({ slide: WOODS, next: LAKE });
  await asked[2]!.done();
  await s.faded();
  expect(s.layers()).toEqual([['on', 'woods']]);
});

test('one that came when the next was already due has kept it waiting, and no longer: the next is fetched as soon as it is all there', async () => {
  const s = await show();
  await s.wait(EVERY - 20_000);
  expect(asked.map(({ src }) => src)).toEqual(['lake']);
  await asked[0]!.done();
  expect(s.layers()).toEqual([['on', 'lake']]);
  await s.faded();
  expect([s.layers(), s.heard]).toEqual([[['on', 'lake'], ['coming', 'beach']], [['lake']]]);
});

test('with less motion the next one is there at once, and the one before gone', async () => {
  still = true;
  const s = await show();
  await asked[0]!.done();
  await s.change({ slide: BEACH, next: WOODS });
  await asked[1]!.done();
  expect(s.layers()).toEqual([['on', 'beach']]);
  expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ \*, \*::before, \*::after \{ transition: none !important;/);
});

test('a browser that cannot say what fades keeps no photo too many', async () => {
  delete (Element.prototype as { getAnimations?: unknown }).getAnimations;
  const s = await show();
  await asked[0]!.done();
  await s.change({ slide: BEACH, next: WOODS });
  await asked[1]!.done();
  expect(s.layers()).toEqual([['on', 'beach']]);
});

test('two photos beside each other come one after the other, and are seen together', async () => {
  const pair = slide('boy', 'girl');
  const s = await show({ next: pair });
  await asked[0]!.done();
  await s.wait(EVERY - 30_000);
  expect(s.layers()).toEqual([['on', 'lake'], ['coming', 'boy', null]]);
  await asked[1]!.done();
  expect(s.layers()).toEqual([['on', 'lake'], ['coming', 'boy', 'girl']]);
  await s.change({ slide: pair, next: BEACH, until: START + 2 * EVERY });
  expect(s.layers()[1]![0]).toBe('coming');
  await asked[2]!.done();
  expect(s.layers()[1]).toEqual(['on', 'boy', 'girl']);
  expect(s.all('.layer.two > mh-photo')).toHaveLength(2);
  // each has half of the screen, along its longest side
  expect(css).toMatch(/\.two > mh-photo \{ right: 50%; \}/);
  expect(css).toMatch(/\.two > mh-photo:last-child \{ right: 0; left: 50%; \}/);
  expect(css).toMatch(/@media \(orientation: portrait\) \{ \.two > mh-photo \{ right: 0; bottom: 50%; \} \.two > mh-photo:last-child \{ bottom: 0; left: 0; top: 50%; \} \}/);
});

test('every photo is always in view, in the way that was asked, and nobody hears it', async () => {
  const s = await show({ slide: { key: 'a', photos: [photo('a', { fit: 'contain' })] } });
  const own = s.all('mh-photo')[0] as MhPhoto;
  expect([own.eager, own.fit, own.focusPoint]).toEqual([true, 'contain', [50, 50]]);
  expect(s.frame.shadowRoot!.querySelectorAll('[part], [exportparts]')).toHaveLength(0);
  expect(css).toMatch(/\.layer \{[^}]*background: var\(--frame-bg\);/);
});

test('a photo that does not come leaves the one before, and is tried again when it is given anew', async () => {
  const s = await show();
  await asked[0]!.done();
  await s.change({ slide: BEACH, next: WOODS });
  await asked[1]!.done(false);
  expect([s.layers(), s.heard]).toEqual([[['on', 'lake']], [['lake']]]);
  await s.change({ until: START + 1 });
  expect(asked.map(({ src }) => src).filter((src) => src === 'beach')).toHaveLength(1);
  await s.change({ slide: { ...BEACH } });
  await asked.at(-1)!.done();
  expect(s.layers().at(-1)).toEqual(['on', 'beach']);
  // the same goes for one the house cannot give now
  await s.faded();
  await s.change({ slide: slide(null), next: null });
  expect(s.layers()).toEqual([['on', 'beach']]);
});

test('one that did not come is asked for again half a minute later: what stood in its way can be over', async () => {
  const s = await show();
  await asked[0]!.done(false);
  expect([s.layers(), asked.length]).toEqual([[], 1]);
  await s.wait(29_999);
  expect(asked.length).toBe(1);
  await s.wait(1);
  expect(asked.map(({ src }) => src)).toEqual(['lake', 'lake']);
  await asked[1]!.done();
  expect([s.layers(), s.heard]).toEqual([[['on', 'lake']], [['lake']]]);
});

test('of two the one that comes is shown', async () => {
  const s = await show({ slide: slide('boy', 'girl') });
  await asked[0]!.done(false);
  await asked[1]!.done();
  expect(s.heard).toEqual([['boy+girl']]);
});

test('the same slide given anew loads nothing', async () => {
  const s = await show();
  await asked[0]!.done();
  const before = s.all('mh-photo')[0];
  await s.change({ slide: { key: 'lake', photos: [photo('lake')] } });
  expect([s.all('mh-photo')[0], asked.length]).toEqual([before, 1]);
});

test('one photo moves along and never shows an edge', async () => {
  const s = await show({ next: null, shift: { x: 1, y: -1 } });
  expect([s.frame.style.getPropertyValue('--_x'), s.frame.style.getPropertyValue('--_y')]).toEqual(['1', '-1']);
  await s.change({ shift: null });
  expect([s.frame.style.getPropertyValue('--_x'), s.frame.style.getPropertyValue('--_y')]).toEqual(['0', '0']);
  // as much larger than the screen on every side as it can move
  expect(css).toMatch(/\.photos \{ position: absolute; inset: calc\(-1 \* var\(--rest-shift\)\); transform: translate\(calc\(var\(--_x\) \* var\(--rest-shift\)\), calc\(var\(--_y\) \* var\(--rest-shift\)\)\); \}/);
  expect(css).toMatch(/:host \{[^}]*overflow: clip;/);
});

test('dimmed it stands still under a veil: no clock, and what was fetched ahead goes', async () => {
  const s = await show();
  await asked[0]!.done();
  await s.wait(EVERY - 30_000);
  expect(s.layers()).toHaveLength(2);
  await s.change({ dimmed: true, next: null });
  expect([s.layers(), vi.getTimerCount(), s.frame.hasAttribute('dimmed')]).toEqual([[['on', 'lake']], 0, true]);
  expect(css).toMatch(/\.veil \{[^}]*background: var\(--frame-shade\); opacity: 0;/);
  expect(css).toMatch(/:host\(\[dimmed\]\) \.veil \{ opacity: var\(--frame-alarm-veil\); \}/);
});

test('taken off the page it has no clock left and holds no photo; back on it, it goes on', async () => {
  const s = await show();
  await asked[0]!.done();
  expect(vi.getTimerCount()).toBe(1);
  s.frame.remove();
  await turn();
  expect([vi.getTimerCount(), s.layers()]).toEqual([0, [['on', null]]]);
  document.body.append(s.frame);
  await turn();
  expect([vi.getTimerCount(), s.layers()]).toEqual([1, [['on', 'lake']]]);
});

test('while nobody can see the page nothing is fetched, and it goes on where it is when somebody can', async () => {
  const s = await show();
  await asked[0]!.done();
  const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  document.dispatchEvent(new Event('visibilitychange'));
  await turn();
  expect(vi.getTimerCount()).toBe(0);
  await s.change({ slide: BEACH, next: WOODS, until: START + 2 * EVERY });
  expect([s.layers(), asked.length]).toEqual([[['on', 'lake']], 1]);
  seen.mockReturnValue('visible');
  document.dispatchEvent(new Event('visibilitychange'));
  await turn();
  expect([s.layers(), vi.getTimerCount()]).toEqual([[['on', 'lake'], ['coming', 'beach']], 1]);
});

test('it tells which part of which photo lies under a place on the screen', async () => {
  const boxes: Record<string, [number, number, number, number]> = { wide: [0, 0, 1000, 500], boy: [0, 0, 500, 500], girl: [500, 0, 500, 500] };
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const [x, y, width, height] = boxes[(this as unknown as MhPhoto).src ?? ''] ?? [0, 0, 0, 0];
    return new DOMRect(x, y, width, height);
  });
  const wide = { key: 'wide', photos: [photo('wide', { width: 1000, height: 1000 })] };
  const s = await show({ slide: wide, next: null });
  /** Of all the slides that are seen there. */
  const under = (place: DOMRect) => s.frame.shown(place).flatMap(({ spots }) => spots);
  await asked[0]!.done();
  // cut above and below: what is seen of it is its middle half
  expect(under(new DOMRect(250, 0, 250, 250))).toEqual([{ photo: wide.photos[0], area: { x: .25, y: .25, width: .25, height: .25 } }]);
  // two photos of 500 high and 250 wide, each in the middle of its half
  const pair = { key: 'pair', photos: [photo('boy', { width: 250, height: 500, fit: 'contain' }), photo('girl', { width: 250, height: 500, fit: 'contain' })] };
  await s.change({ slide: pair });
  await asked[1]!.done();
  await asked[2]!.done();
  // while they fade, what goes counts as well
  expect(under(new DOMRect(250, 0, 500, 100)).map(({ photo: of }) => of.src)).toEqual(['wide', 'boy', 'girl']);
  await s.faded();
  expect(under(new DOMRect(250, 0, 500, 100))).toEqual([
    { photo: pair.photos[0], area: { x: .5, y: 0, width: .5, height: .2 } }, { photo: pair.photos[1], area: { x: 0, y: 0, width: .5, height: .2 } },
  ]);
  // beside both, on the black
  expect(under(new DOMRect(400, 0, 200, 100))).toEqual([]);
});

test('it tells which slides are seen at a place, the newest last, and whether black shows beside the photos there', async () => {
  const boxes: Record<string, [number, number, number, number]> = { wide: [0, 0, 1000, 500], boy: [0, 0, 500, 500], girl: [500, 0, 500, 500] };
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return new DOMRect(...boxes[(this as unknown as MhPhoto).src ?? ''] ?? [0, 0, 0, 0]);
  });
  const said = (x: number, width: number) => s.frame.shown(new DOMRect(x, 0, width, 100)).map(({ slide: { key }, spots, whole }) => [key, spots.map(({ photo: { src } }) => src), whole]);
  const wide = { key: 'wide', photos: [photo('wide', { width: 1000, height: 1000 })] };
  const s = await show({ slide: wide, next: null });
  // one that is still coming is not seen yet
  expect(said(0, 100)).toEqual([]);
  await asked[0]!.done();
  expect(said(0, 100)).toEqual([['wide', ['wide'], true]]);
  // as wide as its half, and only half as wide as that
  const pair = { key: 'pair', photos: [photo('boy', { width: 500, height: 500, fit: 'contain' }), photo('girl', { width: 250, height: 500, fit: 'contain' })] };
  await s.change({ slide: pair });
  await asked[1]!.done();
  expect(said(0, 100)).toEqual([['wide', ['wide'], true]]);
  await asked[2]!.done();
  expect(said(0, 100)).toEqual([['wide', ['wide'], true], ['pair', ['boy'], true]]);
  await s.faded();
  expect([said(0, 100), said(640, 200), said(450, 100), said(560, 100), said(510, 50)]).toEqual([
    [['pair', ['boy'], true]], [['pair', ['girl'], true]], [['pair', ['boy'], false]], [['pair', ['girl'], false]], [['pair', [], false]],
  ]);
});

test('one that moves tells of a place as if it stood still: what lies there does not change', async () => {
  const step = Number.parseFloat(rustigExpressive.system['rest-shift']!);
  const at = { x: 0, y: 0 };
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) { return new DOMRect(at.x * step, at.y * step, 1000, 500); });
  const wide = { key: 'wide', photos: [photo('wide', { width: 1000, height: 500 })] };
  const s = await show({ slide: wide, next: null, shift: { x: 0, y: 0 } });
  await asked[0]!.done();
  const said = () => s.frame.shown(new DOMRect(100, 100, 200, 100));
  const before = said();
  expect(before[0]!.spots[0]!.area.x).toBeCloseTo(.1, 9);
  Object.assign(at, { x: 1, y: -1 });
  await s.change({ shift: { x: 1, y: -1 } });
  expect(said()).toEqual(before);
});

test('a photo stands where it was put, in the middle when nothing is said, and what lies under a place is worked out from there', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 1000, 500));
  const slim = { key: 'slim', photos: [photo('slim', { width: 250, height: 500, fit: 'contain', focus: [10, 50] })] };
  const s = await show({ slide: slim, next: null });
  await asked[0]!.done();
  const placed = () => s.all('.on mh-photo').map((one) => (one as MhPhoto).focusPoint);
  expect(placed()).toEqual([[10, 50]]);
  const whole = (x: number) => s.frame.shown(new DOMRect(x, 0, 100, 100)).map((one) => one.whole);
  expect([whole(80), whole(220), whole(60), whole(230)]).toEqual([[true], [true], [false], [false]]);
  // and how far that photo goes, without the black beside it
  const box = (x: number) => s.frame.shown(new DOMRect(x, 0, 100, 100)).map(({ box: { left, top, width, height } }) => [left, top, width, height]);
  expect([box(80), box(600)]).toEqual([[[75, 0, 250, 500]], [[0, 0, 0, 0]]]);
  // the same slide can be put elsewhere, as when the screen is turned
  await s.change({ slide: { key: 'slim', photos: [photo('slim', { width: 250, height: 500, fit: 'contain' })] } });
  expect([placed(), whole(80), whole(400)]).toEqual([[[50, 50]], [false], [true]]);
});

test('it tells when the photos that are seen come to stand elsewhere, once that can be asked', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 1000, 500));
  const at = (x: number): FramedSlide => ({ key: 'slim', photos: [photo('slim', { width: 250, height: 500, fit: 'contain', focus: [x, 50] })] });
  const s = await show({ slide: at(10), next: null });
  await asked[0]!.done();
  await s.faded();
  const left: number[] = [];
  s.frame.addEventListener('slide-shown', () => { left.push(s.frame.shown(new DOMRect(0, 0, 1000, 500))[0]!.box.left); });
  const other = at(20);
  await s.change({ slide: other });
  expect(left).toEqual([150]);
  // the same one says nothing new, and neither does one that moves along
  await s.change({ slide: other, until: 5 });
  await s.change({ shift: { x: 1, y: 0 } });
  expect(left).toEqual([150]);
});

test('where a photo did not come it is black', async () => {
  const boxes: Record<string, [number, number, number, number]> = { boy: [0, 0, 500, 500], girl: [500, 0, 500, 500] };
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return new DOMRect(...boxes[(this as unknown as MhPhoto).src ?? ''] ?? [0, 0, 0, 0]);
  });
  const s = await show({ slide: { key: 'pair', photos: ['boy', 'girl'].map((src) => photo(src, { width: 500, height: 500, fit: 'contain' })) }, next: null });
  await asked[0]!.done();
  await asked[1]!.done(false);
  expect([100, 600].map((x) => s.frame.shown(new DOMRect(x, 0, 100, 100)).map(({ whole }) => whole))).toEqual([[true], [false]]);
});

test('before anything of it is drawn it cannot say what lies there', () => {
  expect(document.createElement('mh-photo-frame').shown(new DOMRect(0, 0, 10, 10))).toEqual([]);
});
