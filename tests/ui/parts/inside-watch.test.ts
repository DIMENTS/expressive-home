// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { InsideFound } from '../../../src/ui/model/inside-check';
import { setPhotoGround } from '../../../src/ui/model/photo-ground';
import { InsideWatch, type Measurable } from '../../../src/ui/parts/inside-watch';
import { watchConditions } from '../../../src/ui/parts/own-conditions';

let frames: Map<number, FrameRequestCallback>;
let observers: { told: ResizeObserverCallback; seen: Set<Element> }[];
beforeEach(() => {
  frames = new Map();
  observers = [];
  let last = 0;
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => { last += 1; frames.set(last, run); return last; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
  vi.stubGlobal('ResizeObserver', class {
    private own: { told: ResizeObserverCallback; seen: Set<Element> };
    constructor(told: ResizeObserverCallback) { this.own = { told, seen: new Set() }; observers.push(this.own); }
    observe(target: Element) { this.own.seen.add(target); }
    unobserve(target: Element) { this.own.seen.delete(target); }
    disconnect() { this.own.seen.clear(); }
  });
});
afterEach(() => {
  for (const { watch } of made.splice(0)) watch.stop();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('style');
  setPhotoGround(PAGE, null);
});
const PAGE = {};

/** The next picture on the screen. */
const frame = (): void => { const now = [...frames.values()]; frames.clear(); for (const run of now) run(0); };
const resized = (target: Element): void => { for (const { told, seen } of observers) if (seen.has(target)) told([], {} as ResizeObserver); };
const said = async (): Promise<void> => { for (let turn = 0; turn < 5; turn += 1) await Promise.resolve(); };

interface Fake { width: number; height: number; shown?: number }
const sized = (size: Fake): HTMLElement => {
  const element = document.createElement('div');
  element.getBoundingClientRect = () => ({ left: 0, top: 0, width: size.shown ?? size.width, height: size.height }) as DOMRect;
  Object.defineProperty(element, 'offsetWidth', { get: () => Math.round(size.width) });
  Object.defineProperty(element, 'offsetHeight', { get: () => Math.round(size.height) });
  return element;
};

const made: { watch: InsideWatch }[] = [];
/** A box in a section of its own, or in one that is there already, in which measuring finds what the test says. */
function boxed(report: Measurable['report'], section = document.createElement('section')) {
  const size: Fake = { width: 240, height: 112 };
  const place: Fake = { width: 216, height: 28 };
  const look = { controls: 'ok' as InsideFound, texts: 'ok' as InsideFound, moving: [] as Animation[], times: 0 };
  if (!section.shadowRoot) section.attachShadow({ mode: 'open' });
  const host = document.createElement('div');
  host.attachShadow({ mode: 'open' });
  section.shadowRoot!.append(host);
  if (!section.isConnected) document.body.append(section);
  const [box, controls] = [sized(size), sized(place)];
  host.shadowRoot!.append(box, controls);
  const own: Measurable = {
    box, place: controls, strip: null, key: 'text comfortable light 2x1', kind: 'light', state: 'on', report,
    measure: { controls: () => { look.times += 1; return look.controls; }, texts: () => look.texts, moving: () => look.moving },
  };
  const watch = new InsideWatch();
  const one = { watch, own, size, place, look, section, box, controls };
  made.push(one);
  return one;
}

test('it is measured in the picture after it was drawn, and once told', () => {
  const report = vi.fn();
  const one = boxed(report);
  one.watch.follow(one.own);
  expect([one.look.times, frames.size]).toEqual([0, 1]);
  frame();
  expect(report.mock.calls).toEqual([['text comfortable light 2x1', 'light', 'ok']]);
  // drawn again as it was
  one.watch.follow({ ...one.own });
  resized(one.box);
  frame();
  expect([one.look.times, report.mock.calls.length]).toEqual([1, 1]);
});

/** Words of this width in a place of this size, whatever of them can be seen there. */
function worded(said: string, wide: number, { width = 160, height = 36 } = {}): HTMLElement {
  const element = sized({ width, height });
  element.textContent = said;
  Object.defineProperty(element, 'scrollWidth', { value: wide, configurable: true });
  return element;
}

test('where its words have to fit in a shape, one like it with a line more is measured as well', () => {
  const report = vi.fn();
  const words = (height: number): HTMLElement[] => [sized({ width: 160, height })];
  const first = boxed(report);
  first.watch.follow({ ...first.own, words: words(36) });
  frame();
  const times = [36, 52].map((height) => {
    const one = boxed(report, first.section);
    one.watch.follow({ ...one.own, words: words(height) });
    frame();
    return one.look.times;
  });
  expect(times).toEqual([0, 1]);
});

test('and so is one with wider words in as much room, but none whose words are as wide', () => {
  const report = vi.fn();
  const first = boxed(report);
  first.watch.follow({ ...first.own, words: [worded('21,4', 60)] });
  frame();
  const times = ([['22,8', 60], ['12.345', 190]] as const).map(([said, wide]) => {
    const one = boxed(report, first.section);
    one.look.controls = wide > 160 ? 'outside' : 'ok';
    one.watch.follow({ ...one.own, words: [worded(said, wide)] });
    frame();
    return one.look.times;
  });
  expect(times).toEqual([0, 1]);
  expect(report.mock.calls.map(([, , found]) => found as InsideFound)).toEqual(['ok', 'outside']);
});

test('words that grow in the same place are measured anew, and so they are once their letters came in', () => {
  const fonts = new EventTarget();
  Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
  const report = vi.fn();
  const one = boxed(report);
  const words = { said: '9,8', wide: 60 };
  const element = worded('', 0);
  Object.defineProperties(element, { textContent: { get: () => words.said }, scrollWidth: { get: () => words.wide } });
  const own = { ...one.own, words: [element] };
  one.watch.follow(own);
  frame();
  // drawn again with the same words
  one.watch.follow({ ...own });
  expect([one.look.times, frames.size]).toEqual([1, 0]);
  Object.assign(words, { said: '1.234.568', wide: 230 });
  one.watch.follow({ ...own });
  frame();
  expect(one.look.times).toBe(2);
  words.wide = 260;
  fonts.dispatchEvent(new Event('loadingdone'));
  frame();
  expect(one.look.times).toBe(3);
  one.watch.stop();
  fonts.dispatchEvent(new Event('loadingdone'));
  expect(frames.size).toBe(0);
  Reflect.deleteProperty(document, 'fonts');
});

test('in a shape nothing is measured with other letters in the place of those that are on their way', () => {
  const fonts = Object.assign(new EventTarget(), { status: 'loading' });
  Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
  const report = vi.fn();
  const [one, plain] = [boxed(report), boxed(report)];
  // too wide in the letters that are shown meanwhile, and not in its own
  one.look.controls = 'outside';
  one.watch.follow({ ...one.own, words: [worded('Woonkamer', 190)] });
  frame();
  expect([one.look.times, report.mock.calls.length]).toEqual([0, 0]);
  Object.assign(one.look, { controls: 'ok' });
  fonts.status = 'loaded';
  fonts.dispatchEvent(new Event('loadingdone'));
  frame();
  expect(report.mock.calls.map(([, , found]) => found as InsideFound)).toEqual(['ok']);
  // where no words have to fit it does not matter
  fonts.status = 'loading';
  plain.watch.follow({ ...plain.own, key: 'another' });
  frame();
  expect(plain.look.times).toBe(1);
  for (const { watch } of [one, plain]) watch.stop();
  Reflect.deleteProperty(document, 'fonts');
});

test('another one like it is not measured again; in another state, of another size or in another section it is', () => {
  const report = vi.fn();
  const first = boxed(report);
  first.watch.follow(first.own);
  frame();
  const same = boxed(report, first.section);
  same.watch.follow(same.own);
  frame();
  expect(same.look.times).toBe(0);
  same.watch.follow({ ...same.own, state: 'off' });
  frame();
  expect(same.look.times).toBe(1);
  same.size.width = 180;
  resized(same.box);
  frame();
  expect(same.look.times).toBe(2);
  same.place.height = 60;
  resized(same.controls);
  frame();
  expect(same.look.times).toBe(3);
  const beside = boxed(report);
  beside.watch.follow(beside.own);
  frame();
  expect(beside.look.times).toBe(1);
  // all of it fine, so told once
  expect(report).toHaveBeenCalledTimes(1);
});

test('what is worse is told again under the same key, what is as bad or better is not', () => {
  const report = vi.fn();
  const one = boxed(report);
  const found: InsideFound[] = [];
  for (const [state, texts, controls] of [['a', 'low', 'ok'], ['b', 'ok', 'ok'], ['c', 'low', 'ok'], ['d', 'ok', 'outside'], ['e', 'unreadable', 'ok']] as const) {
    Object.assign(one.look, { texts, controls });
    one.watch.follow({ ...one.own, state });
    frame();
    found.push(...report.mock.calls.splice(0).map(([, , own]) => own as InsideFound));
  }
  expect(found).toEqual(['low', 'outside']);
});

test('each page hears what was measured for it', () => {
  const [one, other] = [vi.fn(), vi.fn()];
  for (const report of [one, other]) {
    const box = boxed(report);
    box.watch.follow(box.own);
    frame();
  }
  expect([one.mock.calls.length, other.mock.calls.length]).toEqual([1, 1]);
});

test('in other colours it is measured again, and told again for those', async () => {
  const report = vi.fn();
  const one = boxed(report);
  one.watch.follow(one.own);
  frame();
  one.look.texts = 'low';
  document.documentElement.style.setProperty('scroll-padding-top', '40px');
  await said();
  expect(frames.size).toBe(0);
  document.documentElement.style.setProperty('--page-bg', '#101010');
  await said();
  frame();
  expect(report.mock.calls.map(([, , found]) => found as InsideFound)).toEqual(['ok', 'low']);
  document.documentElement.style.setProperty('--page-bg', '#fafafa');
  await said();
  frame();
  expect(report).toHaveBeenCalledTimes(3);
  // the colour of its section is another one as well
  one.section.setAttribute('data-own-seed', '#a6422a');
  await said();
  frame();
  expect(one.look.times).toBe(4);
});

test('when a photo comes under it, becomes another one or goes, and once it is known how light that is, it is measured again', () => {
  const report = vi.fn();
  const one = boxed(report);
  one.watch.follow(one.own);
  frame();
  const times = one.look.times;
  /** What one finds of it now, and how often it was measured for that. */
  const after = (what: string | null, texts: InsideFound): unknown[] => {
    const before = one.look.times;
    report.mockClear();
    one.look.texts = texts;
    setPhotoGround(PAGE, what);
    frame();
    return [one.look.times - before, report.mock.calls.map(([, , found]) => found)];
  };
  expect([times, report.mock.calls]).toEqual([1, [[one.own.key, one.own.kind, 'ok']]]);
  expect(after('a1 40', 'ok')).toEqual([1, ['ok']]);
  expect(after('a1 40 light', 'unreadable')).toEqual([1, ['unreadable']]);
  expect(after('a1 40 light', 'unreadable')).toEqual([0, []]);
  // another veil, and none at all: what was found on the photo says nothing of that
  expect(after('a1 80 light', 'ok')).toEqual([1, ['ok']]);
  expect(after(null, 'ok')).toEqual([1, ['ok']]);
  // once stopped it hears no more of it, and what came meanwhile is new to who begins after that
  one.watch.stop();
  expect(after('b2 40 light', 'unreadable')).toEqual([0, []]);
  one.watch.follow(one.own);
  frame();
  expect(report.mock.calls.map(([, , found]) => found)).toEqual(['unreadable']);
});

test('once a condition of own CSS holds, or holds no longer, it is measured again', () => {
  const lists = new Map<string, { matches: boolean; heard: Set<() => void> }>();
  vi.stubGlobal('matchMedia', (query: string) => {
    if (!lists.has(query)) lists.set(query, { matches: false, heard: new Set() });
    const list = lists.get(query)!;
    return { get matches() { return list.matches; }, addEventListener: (_kind: string, run: () => void) => { list.heard.add(run); }, removeEventListener: (_kind: string, run: () => void) => { list.heard.delete(run); } };
  });
  const turns = (query: string, matches: boolean): void => { const list = lists.get(query)!; list.matches = matches; for (const run of list.heard) run(); };
  const heard = (): number => [...lists.values()].reduce((all, list) => all + list.heard.size, 0);
  watchConditions(['mh-app::part(tile){color:red}\n@media (max-height:850px){mh-app::part(tile){color:red}}\n@container own-tile (min-width:200px){mh-app::part(tile){color:red}}', '@media (prefers-reduced-motion:no-preference){@media (max-height:850px){mh-app::part(tile){color:red}}}']);
  expect([...lists.keys()].sort()).toEqual(['(max-height:850px)', '(prefers-reduced-motion:no-preference)']);
  const report = vi.fn();
  const one = boxed(report);
  one.watch.follow(one.own);
  frame();
  expect(one.look.times).toBe(1);
  one.look.controls = 'outside';
  turns('(max-height:850px)', true);
  expect(frames.size).toBe(1);
  frame();
  expect(report.mock.calls.map(([, , found]) => found as InsideFound)).toEqual(['ok', 'outside']);
  // back to what was measured before
  turns('(max-height:850px)', false);
  frame();
  expect(one.look.times).toBe(2);
  // another CSS has conditions of its own, and none without
  watchConditions(['@media (prefers-color-scheme:dark){mh-app::part(tile){color:red}}']);
  expect([heard(), lists.get('(max-height:850px)')!.heard.size]).toEqual([1, 0]);
  turns('(prefers-color-scheme:dark)', true);
  frame();
  expect(one.look.times).toBe(3);
  one.watch.stop();
  turns('(prefers-color-scheme:dark)', false);
  expect(frames.size).toBe(0);
  watchConditions(['mh-app::part(tile){color:red}']);
  expect(heard()).toBe(0);
});

test('where own CSS says something of what is pointed at, pressed or has the focus, it is measured again once it is', () => {
  const report = vi.fn();
  const one = boxed(report);
  const now = new Set<string>();
  one.box.matches = ((selector: string) => now.has(selector)) as Element['matches'];
  const turns = (event: string, ...states: string[]): void => {
    now.clear();
    for (const state of states) now.add(state);
    one.box.dispatchEvent(new Event(event, { bubbles: true }));
    frame();
  };
  watchConditions(['mh-app::part(tile):hover{padding-bottom:64px}\nmh-app::part(tile kind-guard):active::before{color:red}']);
  one.look.texts = 'low';
  one.watch.follow(one.own);
  frame();
  // letters are judged as the tile stands there by itself
  one.look.texts = 'unreadable';
  turns('pointerenter', ':hover');
  expect([one.look.times, report.mock.calls.map(([, , found]) => found as InsideFound)]).toEqual([2, ['low']]);
  one.look.controls = 'outside';
  turns('pointerdown', ':hover', ':active');
  expect([one.look.times, report.mock.calls.map(([, , found]) => found as InsideFound)]).toEqual([3, ['low', 'outside']]);
  // as it was measured before
  turns('pointerup', ':hover');
  turns('pointerleave');
  expect(one.look.times).toBe(3);
  // of the focus this CSS says nothing
  turns('focusin', ':focus-visible');
  expect(one.look.times).toBe(3);
  // drawn on another box it is that one
  const other = boxed(vi.fn(), one.section);
  one.watch.follow({ ...one.own, box: other.box });
  frame();
  one.box.dispatchEvent(new Event('pointerenter'));
  expect(frames.size).toBe(0);
  other.box.dispatchEvent(new Event('pointerenter'));
  expect(frames.size).toBe(1);
  one.watch.stop();
  other.box.dispatchEvent(new Event('pointerenter'));
  expect(frames.size).toBe(0);
});

test('without such a rule nobody looks whether something is pointed at', () => {
  const one = boxed(vi.fn());
  watchConditions(['mh-app::part(tile){color:red}']);
  one.watch.follow(one.own);
  frame();
  one.box.dispatchEvent(new Event('pointerenter'));
  one.box.dispatchEvent(new Event('focusin'));
  expect([one.look.times, frames.size]).toEqual([1, 0]);
});

test('nothing is measured without a size; it is as soon as it has one, however large it is shown', () => {
  const one = boxed(vi.fn());
  Object.assign(one.size, { width: 0, shown: 0 });
  one.watch.follow(one.own);
  frame();
  expect([one.look.times, frames.size]).toEqual([0, 0]);
  // pressed, or in a window that still grows
  Object.assign(one.size, { width: 240, shown: 232.8 });
  resized(one.box);
  frame();
  expect([one.look.times, frames.size]).toEqual([1, 0]);
  // and as large as it is it is no other one
  delete one.size.shown;
  resized(one.box);
  frame();
  expect(one.look.times).toBe(1);
});

test('text is measured when what moves stands still; a control in the wrong place is told at once', async () => {
  const report = vi.fn();
  const one = boxed(report);
  let done = (): void => {};
  one.look.moving = [{ finished: new Promise<void>((resolve) => { done = resolve; }) } as unknown as Animation];
  one.watch.follow(one.own);
  frame();
  expect(report).not.toHaveBeenCalled();
  one.look.moving = [];
  one.look.texts = 'low';
  done();
  await said();
  frame();
  expect(report.mock.calls.map(([, , found]) => found as InsideFound)).toEqual(['low']);
  one.look.moving = [{ finished: new Promise<void>(() => {}) } as unknown as Animation];
  one.look.controls = 'small';
  one.watch.follow({ ...one.own, state: 'off' });
  frame();
  expect(report.mock.lastCall).toEqual(['text comfortable light 2x1', 'light', 'small']);
});

test('once stopped nothing is left: no size is watched, no picture is waited for, and colours are heard no more', async () => {
  const report = vi.fn();
  const one = boxed(report);
  let done = (): void => {};
  one.look.moving = [{ finished: new Promise<void>((resolve) => { done = resolve; }) } as unknown as Animation];
  one.watch.follow(one.own);
  expect(observers.flatMap(({ seen }) => [...seen])).toEqual([one.box, one.controls]);
  frame();
  one.watch.stop();
  one.watch.stop();
  done();
  document.documentElement.style.setProperty('--page-bg', '#202020');
  await said();
  expect([observers.flatMap(({ seen }) => [...seen]), frames.size]).toEqual([[], 0]);
  one.look.moving = [];
  one.watch.follow(one.own);
  expect(frames.size).toBe(1);
  one.watch.stop();
  expect(frames.size).toBe(0);
  expect(report).not.toHaveBeenCalled();
});
