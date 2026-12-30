import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { PopupTarget } from '../../../src/dashboard/types';
import { createPopupHistory, UNWIND_MS } from '../../../src/ui/app/popup-history';
import { createPopups, createPopupViews, type Popups } from '../../../src/ui/app/popups';
import { MAX_POPUPS, popupKey } from '../../../src/ui/model/popup-view';
import { t } from '../../../src/i18n';
import { snapshot } from '../../helpers/build';
import { fakeHistory } from '../../helpers/fake-history';
import { board, hubLayout, overview, ownSection } from '../../helpers/layout';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const A: PopupTarget = { boardId: 'd-1', sectionId: 'own:a' };
const B: PopupTarget = { boardId: 'd-2' };
const C: PopupTarget = { zoneId: 'z-1' };
const D: PopupTarget = { boardId: 'd-1' };

/** A page with the real steps in a browser that answers later; `windows` is what lies over it, the highest last. */
function setup() {
  const browser = fakeHistory('before', null);
  const gone = new Set<string>();
  const windows: string[] = [];
  const happened: string[] = [];
  let popups: Popups;
  const history = createPopupHistory({ window: browser.window, load: 'now', onBack: (count) => popups.wentBack(count), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as number) });
  popups = createPopups({
    history,
    exists: (target) => !gone.has(popupKey(target)),
    changed: () => { happened.push(`popups ${popups.stack.length}`); },
    closeOverlay: () => { happened.push(`closed ${windows.pop()}`); },
  });
  return {
    browser, history, popups, happened, windows,
    lose: (target: PopupTarget) => { gone.add(popupKey(target)); },
    /** What the page does after every change: it says how many windows there are. */
    drawn: (...names: string[]) => { windows.splice(0, windows.length, ...names); popups.overlays(windows.length); },
    /** How many steps of its own the browser is above the page. */
    deep: () => browser.at - 1,
  };
}
async function turn(): Promise<void> { for (let step = 0; step < 6; step += 1) await Promise.resolve(); }
async function isDone(promise: Promise<void>): Promise<boolean> {
  let done = false;
  void promise.then(() => { done = true; });
  await turn();
  return done;
}

// ----- opening -----

test('three pop-ups can be on top of each other, each with a step', () => {
  const { popups, happened, deep } = setup();
  expect(popups.isOpen).toBe(false);
  expect(popups.stack).toEqual([]);
  expect([A, B, C].map((target) => popups.open(target))).toEqual(['open', 'open', 'open']);
  expect(popups.stack).toEqual([A, B, C]);
  expect(popups.stack).toHaveLength(MAX_POPUPS);
  expect(popups.isOpen).toBe(true);
  expect(deep()).toBe(3);
  expect(happened).toEqual(['popups 1', 'popups 2', 'popups 3']);
});

test('a fourth does not open and changes nothing', () => {
  const { popups, happened, browser, deep } = setup();
  for (const target of [A, B, C]) popups.open(target);
  happened.length = 0;
  const before = popups.stack;
  expect(popups.open(D)).toBe('full');
  expect(popups.stack).toBe(before);
  expect(happened).toEqual([]);
  expect(deep()).toBe(3);
  expect(browser.went).toEqual([]);
});

test('one that is open already is gone back to', async () => {
  const { popups, happened, browser, deep } = setup();
  popups.open(A);
  popups.open(B);
  // the same section, asked for by a tap that says more than where it leads
  expect(popups.open({ do: 'popup', ...A } as PopupTarget)).toBe('back');
  expect(popups.stack).toEqual([A]);
  browser.landAll();
  await turn();
  expect(deep()).toBe(1);
  expect(browser.went).toEqual([-1]);
  expect(happened).toEqual(['popups 1', 'popups 2', 'popups 1']);
});

test('the one on top is there already', () => {
  const { popups, happened, browser, deep } = setup();
  popups.open(A);
  expect(popups.open(A)).toBe('back');
  expect(popups.stack).toEqual([A]);
  expect(happened).toEqual(['popups 1']);
  expect(browser.went).toEqual([]);
  expect(deep()).toBe(1);
});

test('one that is full goes back to one of its own too', () => {
  const { popups } = setup();
  for (const target of [A, B, C]) popups.open(target);
  expect(popups.open(A)).toBe('back');
  expect(popups.stack).toEqual([A]);
});

test('one that no longer exists does not open', () => {
  const { popups, happened, deep, lose } = setup();
  lose(B);
  expect(popups.open(B)).toBe('gone');
  popups.open(A);
  expect(popups.open(B)).toBe('gone');
  expect(popups.stack).toEqual([A]);
  expect(happened).toEqual(['popups 1']);
  expect(deep()).toBe(1);
});

// ----- someone goes back -----

test('going back closes the window on top first, and then the highest pop-up', () => {
  const { popups, happened, browser, drawn, windows, deep } = setup();
  popups.open(A);
  popups.open(B);
  drawn('device', 'question');
  expect(deep()).toBe(4);
  happened.length = 0;
  browser.pressed(-1);
  popups.overlays(windows.length);
  expect(happened).toEqual(['closed question']);
  browser.pressed(-1);
  popups.overlays(windows.length);
  expect(happened).toEqual(['closed question', 'closed device']);
  expect(popups.stack).toEqual([A, B]);
  browser.pressed(-1);
  expect(popups.stack).toEqual([A]);
  browser.pressed(-1);
  expect(popups.stack).toEqual([]);
  expect(popups.isOpen).toBe(false);
  expect(happened).toEqual(['closed question', 'closed device', 'popups 1', 'popups 0']);
  expect(browser.went).toEqual([]);
  // then the page of before
  browser.pressed(-1);
  expect(browser.state).toBe('before');
});

test('going back over everything at once closes everything', () => {
  const { popups, happened, browser, drawn } = setup();
  popups.open(A);
  popups.open(B);
  drawn('device');
  happened.length = 0;
  browser.pressed(-3);
  expect(happened).toEqual(['closed device', 'popups 0']);
  expect(popups.stack).toEqual([]);
});

test('a window that stays when someone goes back has its step again', () => {
  const { popups, browser, drawn, deep } = setup();
  popups.open(A);
  drawn('device');
  browser.pressed(-1);
  expect(deep()).toBe(1);
  // what it asked was not answered, so it is still there
  drawn('device');
  expect(deep()).toBe(2);
  expect(popups.stack).toEqual([A]);
});

// ----- windows over it -----

test('a window has a step only while a pop-up is open', () => {
  const { popups, drawn, browser, deep } = setup();
  drawn('device');
  expect(deep()).toBe(0);
  drawn();
  popups.open(A);
  drawn('device');
  expect(deep()).toBe(2);
  // drawn again with the same windows: nothing more
  drawn('device');
  expect(deep()).toBe(2);
  expect(browser.went).toEqual([]);
});

test('a window that is closed in another way takes its step along, and the pop-up stays', async () => {
  const { popups, drawn, browser, happened, deep } = setup();
  popups.open(A);
  drawn('device', 'question');
  drawn();
  expect(browser.went).toEqual([-2]);
  browser.landAll();
  await turn();
  expect(deep()).toBe(1);
  expect(popups.stack).toEqual([A]);
  expect(happened).toEqual(['popups 1']);
  browser.pressed(-1);
  expect(popups.stack).toEqual([]);
});

// ----- the arrow, and closing -----

test('the arrow goes one pop-up back', async () => {
  const { popups, browser, happened, deep } = setup();
  popups.open(A);
  popups.open(B);
  const done = popups.back();
  expect(popups.stack).toEqual([A]);
  expect(happened.at(-1)).toBe('popups 1');
  expect(await isDone(done)).toBe(false);
  browser.landAll();
  expect(await isDone(done)).toBe(true);
  expect(deep()).toBe(1);
  void popups.back();
  browser.landAll();
  await turn();
  expect(popups.stack).toEqual([]);
  expect(deep()).toBe(0);
  // there is nothing to go back from any more
  expect(await isDone(popups.back())).toBe(true);
  expect(browser.went).toEqual([-1, -1]);
});

test('closing takes everything off the screen at once, and is done once the steps are gone', async () => {
  const { popups, browser, happened, drawn, deep } = setup();
  popups.open(A);
  popups.open(B);
  drawn('device');
  const done = popups.closeAll();
  expect(popups.stack).toEqual([]);
  expect(popups.isOpen).toBe(false);
  expect(happened.at(-1)).toBe('popups 0');
  expect(browser.went).toEqual([-3]);
  expect(await isDone(done)).toBe(false);
  // asked for again meanwhile: the same wait
  const again = popups.closeAll();
  expect(await isDone(again)).toBe(false);
  browser.landAll();
  expect(await isDone(done)).toBe(true);
  expect(await isDone(again)).toBe(true);
  expect(browser.went).toEqual([-3]);
  expect(deep()).toBe(0);
  // the window is still there, as without a pop-up: without a step
  drawn('device');
  expect(deep()).toBe(0);
});

test('a pop-up that opens after closing one with a window over it has its own steps', async () => {
  const { popups, browser, deep } = setup();
  popups.open(A);
  popups.overlays(1);
  void popups.closeAll();
  browser.landAll();
  await turn();
  popups.open(B);
  popups.overlays(1);
  expect(deep()).toBe(2);
});

test('closing goes on when the browser does not answer', async () => {
  const { popups, browser } = setup();
  popups.open(A);
  const done = popups.closeAll();
  browser.forget();
  vi.advanceTimersByTime(UNWIND_MS);
  expect(await isDone(done)).toBe(true);
  expect(popups.open(B)).toBe('open');
  expect(popups.stack).toEqual([B]);
  expect(await isDone(popups.closeAll())).toBe(true);
});

test('closing without a pop-up does nothing with the history', async () => {
  const { popups, browser, happened, drawn } = setup();
  drawn('device');
  expect(await isDone(popups.closeAll())).toBe(true);
  expect(browser.went).toEqual([]);
  expect(browser.entries).toEqual(['before', null]);
  expect(happened).toEqual([]);
});

// ----- opening while the steps are being taken away -----

test('one that is asked for while the steps go waits until they are gone', async () => {
  const { popups, browser, happened, deep } = setup();
  popups.open(A);
  popups.open(B);
  void popups.closeAll();
  happened.length = 0;
  expect(popups.open(C)).toBe('open');
  await turn();
  expect(popups.stack).toEqual([]);
  expect(popups.isOpen).toBe(false);
  expect(happened).toEqual([]);
  browser.landAll();
  await turn();
  expect(popups.stack).toEqual([C]);
  expect(happened).toEqual(['popups 1']);
  expect(deep()).toBe(1);
  browser.pressed(-1);
  expect(popups.stack).toEqual([]);
});

test('the last one that is asked for meanwhile is the one that opens', async () => {
  const { popups, browser, deep } = setup();
  popups.open(A);
  popups.open(B);
  void popups.back();
  popups.open(C);
  popups.open(D);
  browser.landAll();
  await turn();
  expect(popups.stack).toEqual([A, D]);
  expect(deep()).toBe(2);
});

test('one that waits does not open any more after closing, going back or the end', async () => {
  for (const stop of [
    (popups: Popups) => { void popups.closeAll(); },
    (popups: Popups) => { void popups.back(); },
    (popups: Popups) => { popups.wentBack(1); },
    (popups: Popups) => { popups.open(A); },
    (popups: Popups) => { popups.dispose(); },
  ]) {
    const { popups, browser } = setup();
    popups.open(A);
    popups.open(B);
    void popups.back();
    popups.open(C);
    stop(popups);
    browser.landAll();
    await turn();
    expect(popups.stack).not.toContain(C);
  }
  // also when nothing is on the screen any more
  const { popups, browser } = setup();
  popups.open(A);
  void popups.closeAll();
  popups.open(C);
  void popups.closeAll();
  browser.landAll();
  await turn();
  expect(popups.stack).toEqual([]);
  expect(browser.at).toBe(1);
});

test('one that waits and is gone by then does not open', async () => {
  const { popups, browser, lose } = setup();
  popups.open(A);
  void popups.closeAll();
  popups.open(B);
  lose(B);
  browser.landAll();
  await turn();
  expect(popups.stack).toEqual([]);
  expect(popups.isOpen).toBe(false);
});

// ----- the layout changes -----

test('what disappears from the layout closes, with everything on top of it', async () => {
  const { popups, browser, happened, lose, drawn, deep } = setup();
  for (const target of [A, B, C]) popups.open(target);
  happened.length = 0;
  popups.refresh();
  expect(popups.stack).toEqual([A, B, C]);
  expect(happened).toEqual([]);
  lose(B);
  popups.refresh();
  expect(popups.stack).toEqual([A]);
  expect(happened).toEqual(['popups 1']);
  browser.landAll();
  await turn();
  expect(deep()).toBe(1);
  drawn('device');
  lose(A);
  popups.refresh();
  expect(popups.stack).toEqual([]);
  browser.landAll();
  await turn();
  expect(deep()).toBe(0);
});

// ----- everything through each other -----

// ----- what comes after them -----

test('without a pop-up what comes next is done at once', () => {
  const { popups, browser } = setup();
  const next = vi.fn();
  popups.after(next);
  expect(next).toHaveBeenCalledTimes(1);
  expect(browser.went).toEqual([]);
});

test('with one it is off the screen at once, and what comes next waits for the browser', async () => {
  const { popups, browser, happened } = setup();
  popups.open(A);
  popups.open(B);
  popups.after(() => { happened.push('next'); });
  await turn();
  expect(popups.isOpen).toBe(false);
  expect(happened).toEqual(['popups 1', 'popups 2', 'popups 0']);
  browser.landAll();
  await turn();
  expect(happened.at(-1)).toBe('next');
});

test('while one is still going it waits too, so what is asked for happens in turn; one that waited to open does not', async () => {
  const { popups, browser, happened } = setup();
  popups.open(A);
  void popups.closeAll();
  popups.open(B);
  popups.after(() => { happened.push('first'); });
  popups.after(() => { happened.push('second'); });
  await turn();
  expect(happened).toEqual(['popups 1', 'popups 0']);
  browser.landAll();
  await turn();
  expect(happened.slice(2)).toEqual(['first', 'second']);
  expect(popups.isOpen).toBe(false);
  popups.after(() => { happened.push('third'); });
  expect(happened.at(-1)).toBe('third');
});

test('a browser that never answers does not keep it waiting', async () => {
  const { popups } = setup();
  popups.open(A);
  const next = vi.fn();
  popups.after(next);
  await vi.advanceTimersByTimeAsync(UNWIND_MS);
  expect(next).toHaveBeenCalledTimes(1);
});

// ----- what they show -----

test('what a pop-up shows is worked out once, until the layout, the language or the hub is another', () => {
  const here = { layout: hubLayout([overview([ownSection('own:a')]), board('d-2', [ownSection('own:b')], { name: 'Buiten' })]), dashboard: null, t };
  const read = vi.fn(() => snapshot([]));
  const views = createPopupViews(() => here, read);
  const target: PopupTarget = { boardId: 'd-2', sectionId: 'own:b' };
  const found = views.find(target);
  expect([found?.name, found?.under]).toEqual(['own:b', 'Buiten']);
  // the same object, or it is drawn anew
  expect(views.find({ ...target })).toBe(found);
  expect(views.find({ boardId: 'gone' })).toBeNull();
  expect(views.find({ boardId: 'gone' })).toBeNull();
  expect(read).toHaveBeenCalledTimes(2);
  here.layout = { ...here.layout };
  expect(views.find(target)).not.toBe(found);
  expect(read).toHaveBeenCalledTimes(3);
  // another device or room: whoever hears of it says so
  views.clear();
  views.find(target);
  expect(read).toHaveBeenCalledTimes(4);
});

test('before the hub said what it has there is nothing to show, and that is not remembered', () => {
  let has: ReturnType<typeof snapshot> | null = null;
  const views = createPopupViews(() => ({ layout: hubLayout([board('d-2', [])]), dashboard: null, t }), () => has);
  expect(views.find({ boardId: 'd-2' })).toBeNull();
  has = snapshot([]);
  expect(views.find({ boardId: 'd-2' })?.kind).toBe('board');
});

test('whatever happens in whatever order, there is a step for all that is open, and never more', async () => {
  let seed = 7;
  const random = (below: number): number => { seed = (seed * 48271) % 2147483647; return seed % below; };
  for (let round = 0; round < 60; round += 1) {
    const { popups, browser, drawn, windows, history, deep } = setup();
    for (let step = 0; step < 40; step += 1) {
      switch (random(8)) {
        case 0: case 1: case 2: popups.open([A, B, C, D][random(4)]!); break;
        case 3: void popups.back(); break;
        case 4: void popups.closeAll(); break;
        case 5: if (popups.stack.length > 0) drawn(...['device', 'question', 'number'].slice(0, random(4))); break;
        // a person goes back once the browser stands still
        case 6: browser.landAll(); await turn(); if (deep() > 0) browser.pressed(-1); break;
        default: browser.land(); await turn();
      }
      if (popups.stack.length === 0) windows.length = 0;
      popups.overlays(windows.length);
      expect(browser.left).toBe(false);
      expect(browser.at).toBeGreaterThan(0);
    }
    browser.landAll();
    await turn();
    popups.overlays(windows.length);
    browser.landAll();
    await turn();
    const open = popups.stack.length + (popups.stack.length > 0 ? windows.length : 0);
    expect(history.steps).toBe(open);
    expect(deep()).toBe(open);
  }
});
