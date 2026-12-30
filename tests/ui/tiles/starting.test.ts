// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

// Which widgets were starting when a page hung: also for the next browser that opens the dashboard.

type Starting = typeof import('../../../src/ui/tiles/starting');
let heard = new AbortController();
for (const target of [window, document]) {
  const listen = target.addEventListener.bind(target) as (type: string, told: () => void, options?: object) => void;
  target.addEventListener = ((type: string, told: () => void) => listen(type, told, { signal: heard.signal })) as typeof target.addEventListener;
}
/** The page as another one that is opened; without the storage of the tab it is a browser that was started anew. */
async function opened(sameTab: boolean): Promise<Starting> {
  if (!sameTab) window.sessionStorage.clear();
  // nothing of the page before hears anything any more
  heard.abort();
  heard = new AbortController();
  vi.resetModules();
  return import('../../../src/ui/tiles/starting');
}
beforeEach(() => { vi.useFakeTimers({ now: 1_000_000 }); window.sessionStorage.clear(); window.localStorage.clear(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

/** What a page that hangs does: nothing any more. */
const hang = async (ms: number): Promise<void> => { vi.clearAllTimers(); await vi.advanceTimersByTimeAsync(ms); };

test('a mark that is still there in the same tab is of a page that hung', async () => {
  const page = await opened(true);
  page.starting.add('face:ring');
  await hang(1000);
  const next = await opened(true);
  expect(next.starting.left('face:ring')).toBe(true);
  // tried again it runs: what this tab wrote for others before is of no page that hung after that
  next.starting.add('face:ring');
  next.starting.remove('face:ring');
  expect((await opened(true)).starting.has('face:ring')).toBe(false);
});

test('and so it is for a browser that is started anew, once nothing was heard of that page for a while', async () => {
  const page = await opened(false);
  page.starting.add('face:ring');
  await vi.advanceTimersByTimeAsync(60_000);
  // the other page still runs: what starts there hung nothing
  const beside = await opened(false);
  expect(beside.starting.left('face:ring')).toBe(false);
  await hang(30_000);
  const next = await opened(false);
  expect(next.starting.left('face:ring')).toBe(true);
});

test('it stays so until it is tried again, however often the page is opened', async () => {
  const page = await opened(false);
  page.starting.add('face:ring');
  await hang(30_000);
  for (let time = 0; time < 3; time += 1) {
    const next = await opened(false);
    expect([time, next.starting.left('face:ring')]).toEqual([time, true]);
    window.dispatchEvent(new Event('pagehide'));
  }
  const last = await opened(false);
  last.starting.add('face:ring');
  expect(last.starting.left('face:ring')).toBe(false);
  last.starting.remove('face:ring');
  window.dispatchEvent(new Event('pagehide'));
  expect((await opened(false)).starting.left('face:ring')).toBe(false);
  expect(window.localStorage.length).toBe(0);
});

test('a page that is left, or that nobody looks at, hung nothing', async () => {
  const page = await opened(false);
  page.starting.add('t-1');
  window.dispatchEvent(new Event('pagehide'));
  vi.clearAllTimers();
  await vi.advanceTimersByTimeAsync(60_000);
  expect((await opened(false)).starting.has('t-1')).toBe(false);

  const hidden = await opened(false);
  hidden.starting.add('t-1');
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  // its clock hardly runs then
  await hang(60_000);
  expect((await opened(false)).starting.has('t-1')).toBe(false);
});

test('without a storage there is no mark, and nothing breaks', async () => {
  const page = await opened(false);
  for (const storage of ['sessionStorage', 'localStorage'] as const) vi.spyOn(window, storage, 'get').mockImplementation(() => { throw new Error('closed'); });
  page.starting.add('t-1');
  expect(page.starting.has('t-1')).toBe(false);
});
