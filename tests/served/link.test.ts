import { beforeEach, expect, test, vi } from 'vitest';
import { createLink, REQUEST_MS, type EventStream, type LinkEvents } from '../../src/served/link';

// What the live stream of the hub says of files, of what widgets keep and of templates, and how long a request may take.

beforeEach(() => { vi.useFakeTimers(); return () => { vi.useRealTimers(); }; });

const TYPES = ['open', 'lost', 'hub', 'layouts', 'looks', 'widgets', 'files', 'store', 'templates', 'night', 'build', 'role', 'access', 'unpaired', 'app-event', 'app-gap', 'wall', 'name'] as const satisfies readonly (keyof LinkEvents)[];

function setup() {
  const streams: { send(type: string, data?: unknown): void }[] = [];
  const aborted: boolean[] = [];
  const link = createLink({
    fetch: (_path, init) => new Promise((_done, fail) => {
      const at = aborted.push(false) - 1;
      init!.signal!.addEventListener('abort', () => { aborted[at] = true; fail(new Error('aborted')); });
    }),
    openStream: (): EventStream => {
      const on = new Map<string, (event: { data?: string }) => void>();
      streams.push({ send(type, data) { on.get(type)?.({ data: JSON.stringify(data ?? {}) }); } });
      return { readyState: 1, addEventListener: (type, listener) => { on.set(type, listener); }, close: () => {} };
    },
    setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>), now: () => Date.now(),
  });
  const heard: [string, unknown][] = [];
  for (const type of TYPES) link.on(type, (value) => heard.push([type, value]));
  link.hold();
  return { link, aborted, heard, send: (type: string, data?: unknown) => { streams[0]!.send(type, data); } };
}

test('the greeting tells how far the files and what widgets keep are, only of a hub that has them', () => {
  const s = setup();
  s.send('hello', { revision: 3, role: 'edit', files: 7, stores: 0 });
  expect(s.heard).toEqual([['open', { revision: 3, role: 'edit', looks: null, files: 7, stores: 0 }]]);
  const before = setup();
  before.send('hello', { revision: 3, role: 'edit' });
  before.send('hello', { revision: 3, role: 'edit', files: '7', stores: null });
  // the second greeting says how long it was quiet before it; apart from that they are the same
  expect(before.heard).toEqual([['open', { revision: 3, role: 'edit', looks: null }], ['open', { revision: 3, role: 'edit', looks: null, gap: 0 }]]);
});

test('the greeting tells which start of the app it is, when the hub says so', () => {
  const s = setup();
  s.send('hello', { revision: 3, role: 'edit', files: 7, boot: 'a1b2' });
  s.send('hello', { revision: 3, role: 'edit', files: 7, boot: 12 });
  expect(s.heard.map(([, value]) => (value as { boot?: string }).boot)).toEqual(['a1b2', undefined]);
});

test('files that changed, and which of what widgets keep did, are passed on', () => {
  const s = setup();
  s.send('files', { revision: 8 });
  s.send('store', { id: '0123456789abcdef0123456789abcdef', revision: 21, now: 5 });
  // without an id it can be any of them
  s.send('store', { revision: 22 });
  expect(s.heard).toEqual([['files', { revision: 8 }], ['store', { id: '0123456789abcdef0123456789abcdef', revision: 21 }], ['store', { id: null, revision: 22 }]]);
});

test('the templates of the house: how far they are in the greeting, only of a hub that has them, and every change', () => {
  const s = setup();
  s.send('hello', { revision: 3, role: 'edit', templates: 0 });
  s.send('templates', { revision: 12 });
  expect(s.heard).toEqual([['open', { revision: 3, role: 'edit', looks: null, templates: 0 }], ['templates', { revision: 12 }]]);
  const before = setup();
  before.send('hello', { revision: 3, role: 'edit', templates: 'x' });
  expect(before.heard).toEqual([['open', { revision: 3, role: 'edit', looks: null }]]);
});

test('news this page does not know does nothing', () => {
  const s = setup();
  s.send('later-thing', { revision: 1 });
  expect(s.heard).toEqual([]);
});

test('a request may be given a time of its own; it is given up after that, and otherwise after the usual one', async () => {
  const s = setup();
  const own = s.link.request('POST', 'api/files', { name: 'avondmeer' }, 60_000).catch((error: Error) => error.message);
  const usual = s.link.request('GET', 'api/files').catch((error: Error) => error.message);
  vi.advanceTimersByTime(REQUEST_MS - 1);
  expect(s.aborted).toEqual([false, false]);
  vi.advanceTimersByTime(1);
  expect(s.aborted).toEqual([false, true]);
  vi.advanceTimersByTime(60_000 - REQUEST_MS - 1);
  expect(s.aborted).toEqual([false, true]);
  vi.advanceTimersByTime(1);
  expect(s.aborted).toEqual([true, true]);
  expect([await own, await usual]).toEqual(['aborted', 'aborted']);
});
