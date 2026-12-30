// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import { againFrom, keepAgain, servedPage, typesIn } from '../../../src/ui/app/start-again';

// What a page that stayed open knows of the version that is at its address now, and what it keeps when it is loaded anew.

afterEach(() => { document.head.replaceChildren(); document.body.replaceChildren(); window.sessionStorage.clear(); });

const page = (start: string, windows: string): string => `<!doctype html><html><head><script type="module" crossorigin src="./assets/${start}.js"></script><meta name="window-scripts" content="${windows}"></head></html>`;
const NOW = page('start-1', './assets/a-1.js ./assets/b-1.js');
const open = (html: string): Document => {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  Object.defineProperty(doc, 'location', { value: { pathname: '/app/x/' } });
  return doc;
};
const answers = (text: string, status = 200) => vi.fn(async () => new Response(text, { status }));

test('the same names are the same version, another name of any file is a newer one', async () => {
  const fetch = answers(NOW);
  expect(await servedPage(open(NOW), fetch)).toBe('same');
  expect(fetch.mock.calls[0]).toMatchObject(['/app/x/', { cache: 'no-store' }]);
  expect(await servedPage(open(NOW), answers(page('start-2', './assets/a-1.js ./assets/b-1.js')))).toBe('newer');
  expect(await servedPage(open(NOW), answers(page('start-1', './assets/a-1.js ./assets/b-2.js')))).toBe('newer');
});

test('no answer, or another answer than a page, says nothing of a version', async () => {
  expect(await servedPage(open(NOW), vi.fn(async () => { throw new TypeError('offline'); }))).toBe('unreachable');
  expect(await servedPage(open(NOW), answers('', 502))).toBe('unreachable');
});

test('what somebody asked for is kept over the loading, counts once, and not after a minute', () => {
  const storage = window.sessionStorage;
  const again = { at: 1000, board: 'd-2', panel: 'settings' as const, device: null, widget: { window: 'mh-list-panel' as const, tile: 'l', done: true } };
  keepAgain(storage, again);
  expect(againFrom(storage, 2000)).toEqual(again);
  expect(againFrom(storage, 2000)).toBeNull();
  keepAgain(storage, again);
  expect(againFrom(storage, 1000 + 61_000)).toBeNull();
  for (const widget of ['{"window":"mh-files-panel","tile":"l"}', '{"window":"mh-list-panel"}', '"mh-list-panel"', 'null']) {
    storage.setItem('dashboard.window', `{"at":1000,"panel":"files","board":4,"widget":${widget}}`);
    expect(againFrom(storage, 2000)).toEqual({ at: 1000, board: null, panel: null, device: null, widget: null });
  }
  storage.setItem('dashboard.window', '{broken');
  expect(againFrom(storage, 2000)).toBeNull();
});

test('somebody types where a field has something in it, however deep', () => {
  const host = document.createElement('div');
  const inner = document.createElement('div');
  host.attachShadow({ mode: 'open' }).append(inner);
  document.body.append(host);
  const input = document.createElement('input');
  inner.attachShadow({ mode: 'open' }).append(input);
  expect([typesIn(null), typesIn(host)]).toEqual([false, false]);
  input.value = 'melk';
  expect(typesIn(host)).toBe(true);
  // a slider always has a value
  input.type = 'range';
  expect(typesIn(host)).toBe(false);
});
