// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createPopupHistory, loadMark, LOST_MS, UNWIND_MS, type HistoryWindow, type PopupHistory } from '../../../src/ui/app/popup-history';
import { fakeHistory, mark } from '../../helpers/fake-history';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const running: PopupHistory[] = [];
afterEach(() => { for (const one of running.splice(0)) one.dispose(); });

function open(window: HistoryWindow, load = 'now') {
  const back = vi.fn<(count: number) => void>();
  const history = createPopupHistory({ window, load, onBack: back, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as number) });
  running.push(history);
  return { history, back };
}
/** Whether a promise is done, once everything that can happen by itself has happened. */
async function isDone(promise: Promise<void>): Promise<boolean> {
  let done = false;
  void promise.then(() => { done = true; });
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
  return done;
}

// ----- a step -----

test('a step keeps what was there and says of which load it is and how deep', () => {
  const browser = fakeHistory({ of: 'someone else' });
  const { history, back } = open(browser.window);
  expect(history.steps).toBe(0);
  history.push();
  history.push();
  expect(history.steps).toBe(2);
  expect(browser.entries).toEqual([{ of: 'someone else' }, { of: 'someone else', ...mark('now', 1) }, { of: 'someone else', ...mark('now', 2) }]);
  expect(back).not.toHaveBeenCalled();
});

test('a step does not change the address', () => {
  const browser = fakeHistory();
  open(browser.window).history.push();
  // only the title that no browser uses, and no address
  expect(browser.given).toEqual([['']]);
});

test('without a step nothing is done with the history', async () => {
  const browser = fakeHistory({ of: 'someone else' });
  const { history } = open(browser.window);
  expect(await isDone(history.unwind())).toBe(true);
  expect(await isDone(history.unwind(2))).toBe(true);
  expect(browser.entries).toEqual([{ of: 'someone else' }]);
  expect(browser.went).toEqual([]);
});

// ----- someone goes back -----

test('going back tells that one step is gone', () => {
  const browser = fakeHistory();
  const { history, back } = open(browser.window);
  history.push();
  history.push();
  browser.pressed(-1);
  expect(back.mock.calls).toEqual([[1]]);
  expect(history.steps).toBe(1);
  browser.pressed(-1);
  expect(back.mock.calls).toEqual([[1], [1]]);
  expect(history.steps).toBe(0);
  expect(browser.went).toEqual([]);
});

test('going back twice in a row tells of every step, also when the browser takes them together', () => {
  const browser = fakeHistory();
  const { history, back } = open(browser.window);
  for (let step = 0; step < 4; step += 1) history.push();
  browser.press(-1);
  browser.press(-1);
  browser.landAll();
  expect(back.mock.calls).toEqual([[1], [1]]);
  browser.pressed(-2);
  expect(back.mock.calls).toEqual([[1], [1], [2]]);
  expect(history.steps).toBe(0);
});

test('a long press on back that jumps over every step tells of all of them', () => {
  const browser = fakeHistory('before', null);
  const { history, back } = open(browser.window);
  history.push();
  history.push();
  browser.pressed(-3);
  expect(back.mock.calls).toEqual([[2]]);
  expect(history.steps).toBe(0);
  expect(browser.went).toEqual([]);
});

test('after going back a new step counts on from there', () => {
  const browser = fakeHistory();
  const { history, back } = open(browser.window);
  history.push();
  history.push();
  browser.pressed(-1);
  history.push();
  expect(browser.entries).toEqual([null, mark('now', 1), mark('now', 2)]);
  browser.pressed(-2);
  expect(back.mock.calls).toEqual([[1], [2]]);
});

test('what is asked while it tells of a step is done after it', async () => {
  const browser = fakeHistory();
  const { history, back } = open(browser.window);
  for (let step = 0; step < 3; step += 1) history.push();
  let done: Promise<void> | undefined;
  back.mockImplementation(() => { done = history.unwind(); });
  browser.pressed(-1);
  expect(browser.went).toEqual([-2]);
  expect(await isDone(done!)).toBe(true);
  expect(browser.at).toBe(0);
  expect(back).toHaveBeenCalledTimes(1);
});

// ----- the page takes steps away itself -----

test('steps the page takes away itself are told to nobody, and it is ready once the browser is', async () => {
  const browser = fakeHistory();
  const { history, back } = open(browser.window);
  for (let step = 0; step < 3; step += 1) history.push();
  const one = history.unwind(1);
  expect(history.steps).toBe(2);
  expect(browser.went).toEqual([-1]);
  expect(await isDone(one)).toBe(false);
  browser.landAll();
  expect(await isDone(one)).toBe(true);
  const rest = history.unwind();
  expect(history.steps).toBe(0);
  expect(browser.went).toEqual([-1, -2]);
  expect(await isDone(rest)).toBe(false);
  browser.landAll();
  expect(await isDone(rest)).toBe(true);
  expect(browser.at).toBe(0);
  expect(back).not.toHaveBeenCalled();
});

test('it never goes back further than its own steps', async () => {
  const browser = fakeHistory('before', null);
  const { history } = open(browser.window);
  history.push();
  const done = history.unwind(5);
  browser.landAll();
  expect(await isDone(done)).toBe(true);
  expect(browser.went).toEqual([-1]);
  expect(browser.at).toBe(1);
});

test('steps taken away while the browser is still busy go in their own turn', async () => {
  const browser = fakeHistory();
  const { history, back } = open(browser.window);
  for (let step = 0; step < 3; step += 1) history.push();
  const first = history.unwind(1);
  const second = history.unwind(1);
  // one at a time: a browser can forget the first when it is asked again
  expect(browser.went).toEqual([-1]);
  browser.land();
  expect(await isDone(second)).toBe(false);
  browser.landAll();
  expect(await isDone(first)).toBe(true);
  expect(await isDone(second)).toBe(true);
  expect(browser.at).toBe(1);
  expect(history.steps).toBe(1);
  expect(back).not.toHaveBeenCalled();
});

test('a step that is asked for while the browser goes back is put down after that', async () => {
  const browser = fakeHistory();
  const { history, back } = open(browser.window);
  history.push();
  const done = history.unwind();
  history.push();
  expect(history.steps).toBe(1);
  expect(browser.entries).toHaveLength(2);
  browser.landAll();
  expect(await isDone(done)).toBe(true);
  expect(browser.entries).toEqual([null, mark('now', 1)]);
  expect(browser.at).toBe(1);
  expect(back).not.toHaveBeenCalled();
  browser.pressed(-1);
  expect(back.mock.calls).toEqual([[1]]);
});

test('someone who goes back while the page takes a step away loses only what is under it', async () => {
  const browser = fakeHistory();
  const { history, back } = open(browser.window);
  for (let step = 0; step < 3; step += 1) history.push();
  const done = history.unwind(1);
  browser.press(-1);
  browser.land();
  expect(back).not.toHaveBeenCalled();
  browser.land();
  expect(await isDone(done)).toBe(true);
  expect(back.mock.calls).toEqual([[1]]);
  expect(history.steps).toBe(1);
});

test('someone who went back just before the page takes steps away never leaves the page by it', async () => {
  const browser = fakeHistory('before', null);
  const { history, back } = open(browser.window);
  for (let step = 0; step < 3; step += 1) history.push();
  browser.press(-1);
  const done = history.unwind(2);
  browser.land();
  // not where it asked to be: that is still to come
  expect(await isDone(done)).toBe(false);
  browser.landAll();
  expect(await isDone(done)).toBe(true);
  expect(browser.went).toEqual([-2]);
  expect(browser.at).toBe(1);
  expect(back.mock.calls).toEqual([[1]]);
  expect(history.steps).toBe(0);
});

// ----- the browser does not answer, or refuses -----

test('without an answer it goes on after a while', async () => {
  const browser = fakeHistory();
  const { history, back } = open(browser.window);
  history.push();
  const done = history.unwind();
  browser.forget();
  vi.advanceTimersByTime(UNWIND_MS - 1);
  expect(await isDone(done)).toBe(false);
  vi.advanceTimersByTime(1);
  expect(await isDone(done)).toBe(true);
  // from then on everything works without steps
  history.push();
  expect(history.steps).toBe(1);
  expect(browser.entries).toHaveLength(2);
  expect(await isDone(history.unwind())).toBe(true);
  expect(browser.went).toEqual([-1]);
  expect(back).not.toHaveBeenCalled();
});

test('an answer that comes too late closes nothing, and what was opened meanwhile gets its step', async () => {
  const browser = fakeHistory();
  const { history, back } = open(browser.window);
  history.push();
  history.push();
  const done = history.unwind();
  vi.advanceTimersByTime(UNWIND_MS);
  expect(await isDone(done)).toBe(true);
  history.push();
  browser.landAll();
  expect(back).not.toHaveBeenCalled();
  expect(history.steps).toBe(1);
  expect(browser.entries).toEqual([null, mark('now', 1)]);
  browser.pressed(-1);
  expect(back.mock.calls).toEqual([[1]]);
});

test('what was taken away while the answer was too late goes when it comes', async () => {
  const browser = fakeHistory('before', null);
  const { history, back } = open(browser.window);
  for (let step = 0; step < 3; step += 1) history.push();
  void history.unwind(1);
  vi.advanceTimersByTime(UNWIND_MS);
  // asked now it would go too far once the first one comes
  expect(await isDone(history.unwind())).toBe(true);
  expect(browser.went).toEqual([-1]);
  browser.landAll();
  expect(browser.went).toEqual([-1, -2]);
  expect(browser.at).toBe(1);
  expect(back).not.toHaveBeenCalled();
});

test('a step of a frame on the page that lay over its own is gone back over too, after a while', async () => {
  const browser = fakeHistory('before', null);
  const { history, back } = open(browser.window);
  history.push();
  browser.frameWent();
  const done = history.unwind();
  browser.landAll();
  vi.advanceTimersByTime(UNWIND_MS);
  expect(await isDone(done)).toBe(true);
  // where the browser is now nobody can see: it may also still have to go, and then once more would leave the page
  expect([browser.at, browser.went]).toEqual([2, [-1]]);
  vi.advanceTimersByTime(LOST_MS);
  browser.landAll();
  expect([browser.at, browser.went]).toEqual([1, [-1, -1]]);
  expect(back).not.toHaveBeenCalled();
  // and going back closes what is opened after it the first time
  history.push();
  browser.pressed(-1);
  expect(back.mock.calls).toEqual([[1]]);
  expect(browser.at).toBe(1);
});

test('what was opened in that while gets its step, and going back closes it', async () => {
  const browser = fakeHistory('before', null);
  const { history, back } = open(browser.window);
  history.push();
  browser.frameWent();
  void history.unwind();
  browser.landAll();
  vi.advanceTimersByTime(UNWIND_MS);
  history.push();
  vi.advanceTimersByTime(LOST_MS);
  browser.landAll();
  expect(browser.entries).toEqual(['before', null, mark('now', 1)]);
  expect([browser.at, history.steps]).toEqual([2, 1]);
  expect(back).not.toHaveBeenCalled();
  browser.pressed(-1);
  expect(back.mock.calls).toEqual([[1]]);
});

test('a browser that comes in that while after all is not asked again, and one that never comes only once more', async () => {
  const late = fakeHistory('before', null);
  const { history } = open(late.window);
  history.push();
  void history.unwind();
  vi.advanceTimersByTime(UNWIND_MS + LOST_MS - 1);
  late.landAll();
  vi.advanceTimersByTime(2 * LOST_MS);
  expect([late.at, late.went]).toEqual([1, [-1]]);
  const never = fakeHistory('before', null);
  const refused = open(never.window);
  refused.history.push();
  void refused.history.unwind();
  vi.advanceTimersByTime(10 * (UNWIND_MS + LOST_MS));
  expect(never.went).toEqual([-1, -1]);
  // put away it asks for nothing any more
  const gone = fakeHistory('before', null);
  const last = open(gone.window);
  last.history.push();
  void last.history.unwind();
  vi.advanceTimersByTime(UNWIND_MS);
  last.history.dispose();
  vi.advanceTimersByTime(LOST_MS);
  expect(gone.went).toEqual([-1]);
});

test('a window that may not go back at all goes on after a while too', async () => {
  const browser = fakeHistory();
  const { history } = open(browser.window);
  history.push();
  browser.window.history.go = () => { throw new DOMException('not active', 'SecurityError'); };
  const done = history.unwind();
  vi.advanceTimersByTime(UNWIND_MS);
  expect(await isDone(done)).toBe(true);
});

test('everything works without a step where the browser allows no more of them', async () => {
  for (const push of [() => { throw new DOMException('too often', 'SecurityError'); }, () => undefined]) {
    const browser = fakeHistory('before', null);
    const { history, back } = open(browser.window);
    browser.push = push;
    history.push();
    expect(history.steps).toBe(1);
    expect(await isDone(history.unwind())).toBe(true);
    expect(history.steps).toBe(0);
    expect(browser.went).toEqual([]);

    // one with a step under one without: both are gone when someone goes back
    browser.push = null;
    history.push();
    browser.push = push;
    history.push();
    expect(history.steps).toBe(2);
    browser.pressed(-1);
    expect(back.mock.calls).toEqual([[2]]);
    expect(history.steps).toBe(0);

    // and taken away by the page itself, only the one that is there
    browser.push = null;
    history.push();
    browser.push = push;
    history.push();
    const done = history.unwind();
    browser.landAll();
    expect(await isDone(done)).toBe(true);
    expect(browser.went).toEqual([-1]);
    expect(browser.at).toBe(1);
    history.dispose();
  }
});

test('once the browser takes steps again the ones that are missing come too', () => {
  for (const push of [() => { throw new DOMException('too often', 'SecurityError'); }, () => undefined]) {
    const browser = fakeHistory();
    const { history, back } = open(browser.window);
    history.push();
    browser.push = push;
    history.push();
    browser.push = null;
    history.push();
    expect(browser.entries).toEqual([null, mark('now', 1), mark('now', 2), mark('now', 3)]);
    browser.pressed(-1);
    browser.pressed(-1);
    expect(back.mock.calls).toEqual([[1], [1]]);
    history.dispose();
  }
});

// ----- forward, and steps of an earlier load -----

test('going forward to a step that is closed opens nothing and goes back', async () => {
  const browser = fakeHistory();
  const { history, back } = open(browser.window);
  history.push();
  history.push();
  history.push();
  browser.pressed(-2);
  back.mockClear();
  browser.pressed(1);
  expect(browser.went).toEqual([-1]);
  expect(browser.at).toBe(1);
  expect(history.steps).toBe(1);
  browser.pressed(2);
  expect(browser.went).toEqual([-1, -2]);
  expect(browser.at).toBe(1);
  expect(back).not.toHaveBeenCalled();
});

test('a page loaded on a step of an earlier time goes back the whole way at once, so back always does something', async () => {
  const browser = fakeHistory('before', { of: 'someone else' }, mark('earlier', 1), mark('earlier', 2));
  const { history, back } = open(browser.window);
  expect(history.steps).toBe(0);
  expect(browser.went).toEqual([-2]);
  browser.landAll();
  expect(browser.state).toEqual({ of: 'someone else' });
  expect(back).not.toHaveBeenCalled();
  browser.pressed(-1);
  expect(browser.state).toBe('before');
  expect(back).not.toHaveBeenCalled();
});

test('a step that is asked for before that is done waits for it', async () => {
  const browser = fakeHistory(null, mark('earlier', 1), mark('earlier', 2));
  const { history, back } = open(browser.window);
  history.push();
  expect(history.steps).toBe(1);
  expect(browser.entries).toHaveLength(3);
  browser.landAll();
  expect(browser.entries).toEqual([null, mark('now', 1)]);
  expect(back).not.toHaveBeenCalled();
});

test('coming back to a step of an earlier time goes back the whole way too', () => {
  const browser = fakeHistory(null, mark('earlier', 1), mark('earlier', 2));
  const { history, back } = open(browser.window);
  browser.landAll();
  browser.pressed(2);
  expect(browser.went).toEqual([-2, -2]);
  expect(browser.at).toBe(0);
  expect(back).not.toHaveBeenCalled();
  expect(history.steps).toBe(0);
});

test('a step of an earlier time closes what is open, whatever its number is', () => {
  // the address was changed by hand in between
  const browser = fakeHistory(null, mark('earlier', 1), 'by hand');
  const { history, back } = open(browser.window);
  history.push();
  browser.pressed(-2);
  expect(back.mock.calls).toEqual([[1]]);
  expect(history.steps).toBe(0);
  expect(browser.went).toEqual([-1]);
  expect(browser.at).toBe(0);
});

// ----- what is not its own -----

test('a step of someone else stays whole and is not gone back from', () => {
  const browser = fakeHistory({ page: 1 }, { page: 2 });
  const { history, back } = open(browser.window);
  expect(browser.went).toEqual([]);
  browser.pressed(-1);
  browser.pressed(1);
  expect(browser.entries).toEqual([{ page: 1 }, { page: 2 }]);
  expect(browser.went).toEqual([]);
  expect(back).not.toHaveBeenCalled();
  history.push();
  void history.unwind();
  browser.landAll();
  expect(browser.state).toEqual({ page: 2 });
});

test('what only looks like a step is none', () => {
  for (const state of ['text', 7, { mhPopup: null }, { mhPopup: 'now' }, { mhPopup: { load: 'x' } }, { mhPopup: { load: 'x', step: '1' } }, { mhPopup: { load: 'x', step: 0 } }, { mhPopup: { load: 'x', step: 1.5 } }, { mhPopup: { load: 3, step: 1 } }]) {
    const browser = fakeHistory(state);
    open(browser.window);
    expect(browser.went).toEqual([]);
  }
});

// ----- where the page is scrolled -----

test('someone who goes back finds the page where it is by then, not where it was when the step was put down', () => {
  const browser = fakeHistory();
  const { history } = open(browser.window);
  browser.y = 900;
  history.push();
  history.push();
  browser.y = 1200;
  browser.pressed(-1);
  expect(browser.y).toBe(1200);
  browser.pressed(-1);
  expect(browser.y).toBe(1200);
});

test('a page that goes to its top as its steps go, or once they are gone, stays there', async () => {
  for (const then of ['at once', 'after'] as const) {
    const browser = fakeHistory();
    const { history } = open(browser.window);
    browser.y = 900;
    history.push();
    history.push();
    const done = history.unwind();
    if (then === 'at once') browser.y = 0;
    else void done.then(() => { browser.y = 0; });
    browser.landAll();
    expect(await isDone(done)).toBe(true);
    vi.advanceTimersByTime(UNWIND_MS);
    expect([then, browser.y]).toEqual([then, 0]);
  }
});

test('only what lies under a step is left alone, so a page that is loaded anew comes back at its height', () => {
  const browser = fakeHistory('before', null);
  const { history } = open(browser.window);
  expect(vi.getTimerCount()).toBe(0);
  history.push();
  history.push();
  vi.advanceTimersByTime(UNWIND_MS);
  expect(browser.restores).toEqual(['auto', 'manual', 'manual', 'auto']);
  void history.unwind(1);
  browser.landAll();
  // it only looks once everyone knows of the step
  expect(browser.window.history.scrollRestoration).toBe('manual');
  vi.advanceTimersByTime(UNWIND_MS);
  expect(browser.restores.slice(0, 3)).toEqual(['auto', 'manual', 'auto']);
  void history.unwind();
  browser.landAll();
  expect(browser.window.history.scrollRestoration).toBe('manual');
  vi.advanceTimersByTime(UNWIND_MS);
  expect(browser.restores.slice(0, 2)).toEqual(['auto', 'auto']);
  expect(vi.getTimerCount()).toBe(0);
});

test('a step put down shortly after another one went still leaves the page where it is', () => {
  const browser = fakeHistory();
  const { history } = open(browser.window);
  history.push();
  browser.pressed(-1);
  vi.advanceTimersByTime(UNWIND_MS / 2);
  history.push();
  vi.advanceTimersByTime(UNWIND_MS);
  browser.y = 700;
  browser.pressed(-1);
  expect(browser.y).toBe(700);
  vi.advanceTimersByTime(UNWIND_MS);
  expect(browser.window.history.scrollRestoration).toBe('auto');
});

test('what an earlier load left to the page goes back to the browser too', () => {
  const onStep = fakeHistory(null, mark('earlier', 1));
  onStep.leftTo('manual', 'manual');
  open(onStep.window);
  onStep.landAll();
  const onPage = fakeHistory(null);
  onPage.leftTo('manual');
  open(onPage.window);
  vi.advanceTimersByTime(UNWIND_MS);
  expect([onStep, onPage].map((browser) => browser.window.history.scrollRestoration)).toEqual(['auto', 'auto']);
});

test('where the browser allows no steps it still puts the page back at its height', async () => {
  const browser = fakeHistory();
  const { history } = open(browser.window);
  browser.push = () => { throw new DOMException('too often', 'SecurityError'); };
  history.push();
  expect(await isDone(history.unwind())).toBe(true);
  vi.advanceTimersByTime(UNWIND_MS);
  expect(browser.window.history.scrollRestoration).toBe('auto');
});

test('put away it leaves the height of the page to the browser at once', () => {
  const browser = fakeHistory();
  const { history } = open(browser.window);
  history.push();
  browser.pressed(-1);
  history.dispose();
  expect(browser.window.history.scrollRestoration).toBe('auto');
  expect(vi.getTimerCount()).toBe(0);
});

// ----- the end -----

test('put away it hears nothing any more, and nobody waits for it', async () => {
  const browser = fakeHistory();
  const { history, back } = open(browser.window);
  history.push();
  history.push();
  const done = history.unwind(1);
  expect(browser.listening).toBe(1);
  history.dispose();
  expect(browser.listening).toBe(0);
  expect(await isDone(done)).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
  browser.landAll();
  browser.pressed(-1);
  expect(back).not.toHaveBeenCalled();
});

test('every load has a mark of its own', () => {
  const marks = [loadMark(1_000), loadMark(1_000), loadMark(2_000)];
  expect(new Set(marks).size).toBe(3);
  for (const one of marks) expect(one).toMatch(/^[0-9a-z]+-[0-9a-z]+$/);
});

// ----- the history of a window -----

test('it works with the history of a window itself', async () => {
  window.history.replaceState({ of: 'someone else' }, '');
  const address = window.location.href;
  const load = loadMark(0);
  const { history, back } = open(window, load);
  history.push();
  history.push();
  expect(window.history.state).toEqual({ of: 'someone else', ...mark(load, 2) });
  expect(window.location.href).toBe(address);
  window.history.back();
  expect(back.mock.calls).toEqual([[1]]);
  history.push();
  history.push();
  const done = history.unwind();
  expect(await isDone(done)).toBe(true);
  expect(window.history.state).toEqual({ of: 'someone else' });
  expect(back).toHaveBeenCalledTimes(1);
  // forward opens nothing
  window.history.forward();
  expect(window.history.state).toEqual({ of: 'someone else' });
  expect(back).toHaveBeenCalledTimes(1);
  expect(history.steps).toBe(0);
});
