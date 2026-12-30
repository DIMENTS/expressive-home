// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AGAIN_MS, BETWEEN_MS, BUSY_MS, fetchQuietly, fetchWindows, FIRST_MS, TIMES, type FetchDeps } from '../../../src/ui/app/fetch-windows';
import { WINDOW_TAGS } from '../../../src/ui/app/windows';

// The files of the windows come one after the other once the dashboard is there, and never while somebody is busy.

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); });
afterEach(() => { document.head.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

function quiet(names = ['a.js', 'b.js', 'c.js']) {
  const now = { visible: true, touched: false, busy: false, over: false };
  const asked: string[] = [];
  let answer: { yes(): void; no(): void } | null = null;
  const deps: FetchDeps = {
    names, busy: () => now.busy, over: () => now.over,
    page: { setTimeout: (run, ms) => setTimeout(run, ms), clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>), idle: (run) => { let off = false; queueMicrotask(() => { if (!off) run(); }); return () => { off = true; }; }, visible: () => now.visible, touched: () => now.touched },
    fetch: (name) => { asked.push(name); return new Promise((yes, no) => { answer = { yes, no: () => no(new Error(name)) }; }); },
  };
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  return { now, asked, stop: fetchQuietly(deps), wait, comes: async () => { answer!.yes(); await wait(0); }, fails: async () => { answer!.no(); await wait(0); } };
}

test('they come in their order, the next only once the one before is there', async () => {
  const s = quiet();
  await s.wait(FIRST_MS - 1);
  expect(s.asked).toEqual([]);
  await s.wait(1);
  expect(s.asked).toEqual(['a.js']);
  await s.wait(BETWEEN_MS * 10);
  expect(s.asked).toEqual(['a.js']);
  await s.comes();
  await s.wait(BETWEEN_MS - 1);
  expect(s.asked).toEqual(['a.js']);
  await s.wait(1);
  expect(s.asked).toEqual(['a.js', 'b.js']);
  await s.comes();
  await s.wait(BETWEEN_MS);
  await s.comes();
  await s.wait(BETWEEN_MS * 100);
  expect(s.asked).toEqual(['a.js', 'b.js', 'c.js']);
});

test.each(['touched', 'busy', 'not visible'] as const)('while the page is %s it waits', async (what) => {
  const s = quiet();
  const [key, busy] = what === 'not visible' ? ['visible', false] as const : [what, true] as const;
  s.now[key] = busy;
  await s.wait(FIRST_MS + BUSY_MS * 5);
  expect(s.asked).toEqual([]);
  s.now[key] = !busy;
  await s.wait(BUSY_MS);
  expect(s.asked).toEqual(['a.js']);
});

test('one that does not come is asked for again, later every time, and at last no more', async () => {
  const s = quiet();
  await s.wait(FIRST_MS);
  for (let time = 1; time < TIMES; time += 1) {
    await s.fails();
    await s.wait(AGAIN_MS * 2 ** (time - 1) - 1);
    expect(s.asked).toHaveLength(time);
    await s.wait(1);
    expect(s.asked).toEqual(Array.from({ length: time + 1 }, () => 'a.js'));
  }
  await s.fails();
  await s.wait(AGAIN_MS * 1000);
  expect(s.asked).toHaveLength(TIMES);
});

test('nothing is asked once there is a newer version, or once it is stopped', async () => {
  const old = quiet();
  old.now.over = true;
  await old.wait(FIRST_MS * 10);
  const stopped = quiet();
  await stopped.wait(FIRST_MS);
  stopped.stop();
  await stopped.comes();
  await stopped.wait(FIRST_MS * 10);
  expect([old.asked, stopped.asked]).toEqual([[], ['a.js']]);
});

describe('on the page', () => {
  const say = (names: string): void => { const meta = document.createElement('meta'); meta.name = 'window-scripts'; meta.content = names; document.head.append(meta); };
  const links = () => [...document.head.querySelectorAll('link')];
  const reads = (does: boolean): void => {
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      const element = create(tag);
      if (tag === 'link') Object.defineProperty(element, 'relList', { value: { supports: (rel: string) => does && rel === 'modulepreload' } });
      return element;
    }) as typeof document.createElement);
  };
  const start = () => {
    const load = vi.fn(async (_tag: string) => {});
    const stop = fetchWindows(window as Window & typeof globalThis, { scripts: { isThere: () => false, load }, busy: () => false, over: () => false });
    return { load, stop };
  };

  test('the browser fetches and reads them, and nothing of them runs', async () => {
    say('./assets/one.js ./assets/two.js');
    reads(true);
    const { load, stop } = start();
    await vi.advanceTimersByTimeAsync(FIRST_MS * 2);
    expect(links().map((link) => [link.rel, link.getAttribute('href')])).toEqual([['modulepreload', './assets/one.js']]);
    links()[0]!.dispatchEvent(new Event('load'));
    await vi.advanceTimersByTimeAsync(FIRST_MS);
    expect(links().map((link) => link.getAttribute('href'))).toEqual(['./assets/one.js', './assets/two.js']);
    expect(load).not.toHaveBeenCalled();
    stop();
  });

  test('a browser that cannot do so has them one by one all the same', async () => {
    say('./assets/one.js');
    reads(false);
    const { load, stop } = start();
    await vi.advanceTimersByTimeAsync(FIRST_MS + WINDOW_TAGS.length * 5000);
    expect([load.mock.calls.map(([tag]) => tag), links()]).toEqual([[...WINDOW_TAGS], []]);
    stop();
  });

  test('nothing comes where the page does not say what they are called, or where data is to be saved', async () => {
    reads(true);
    start();
    await vi.advanceTimersByTimeAsync(FIRST_MS * 10);
    expect(links()).toEqual([]);
    say('./assets/one.js');
    vi.stubGlobal('navigator', Object.create(navigator, { connection: { value: { saveData: true } } }));
    start();
    await vi.advanceTimersByTimeAsync(FIRST_MS * 10);
    expect(links()).toEqual([]);
  });
});
