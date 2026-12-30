// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { createMockClient } from '../../../src/mock/mock-client';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import type { ThemeFile } from '../../../src/theme/look';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import { createLooksStore } from '../../../src/storage/looks-store';
import { demoRaw } from '../../../src/ui/app/demo';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import type { BoxContext, UiContext } from '../../../src/ui/app/context';
import { checkKey, type InsideOutcome } from '../../../src/ui/model/inside-check';
import { loadApp, windowsSeen, type SeenWindow } from '../../helpers/app';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import '../../helpers/quick-style';

// What the tiles and the hero of the whole app hear of own CSS: which places are free, and which kinds went back to plain.

/** Opened before and closed again: what these tests ask of them, they ask of a closed window. */
const SEEN: readonly SeenWindow[] = ['mh-theme-panel'];
beforeAll(loadApp, 60_000);
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  window.localStorage.clear();
});
afterEach(() => { document.body.replaceChildren(); document.adoptedStyleSheets = []; window.location.hash = ''; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const settle = async (app: MhApp) => { for (let i = 0; i < 5; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };
async function launch(hub = fakeHub()): Promise<MhApp> {
  const environment: AppEnvironment = {
    configStore: memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' }), createRealClient: () => hub, createDemoClient: () => createMockClient(demoRaw()),
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'], watchStored: () => () => {}, looksStore: createLooksStore(window.localStorage),
  };
  const app = document.createElement('mh-app') as MhApp;
  windowsSeen(app, ...SEEN);
  app.environment = environment;
  document.body.append(app);
  await settle(app);
  return app;
}

const inner = (app: MhApp) => app as unknown as { ctx: UiContext & { box: BoxContext } };
const theme = (id: string, text: string, version = 2): ThemeFile => ({ format: 2, id: `t-00000000000000${id}`, name: id, maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0', css: { version, text } });
const send = async (app: MhApp, selector: string, type: string, detail: unknown) => {
  app.shadowRoot!.querySelector(selector)!.dispatchEvent(new CustomEvent(type, { detail }));
  await settle(app);
};
/** A theme of the house, kept and used on this page. */
const use = (app: MhApp, file: ThemeFile) => send(app, 'mh-theme-panel', 'look-save', { file, poor: 0, cssFrom: 'house' });
/** Which objects the dashboard was given as what every tile gets, from now on. */
function given(app: MhApp): Set<UiContext> {
  const seen = new Set<UiContext>();
  const dashboard = app.shadowRoot!.querySelector('mh-dashboard') as HTMLElement & { ctx: UiContext };
  const own = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(dashboard), 'ctx')!;
  Object.defineProperty(dashboard, 'ctx', { configurable: true, get: () => own.get!.call(dashboard), set: (ctx: UiContext) => { seen.add(ctx); own.set!.call(dashboard, ctx); } });
  return seen;
}
const lamp = theme('c1', '::part(tile-icon kind-light) { rotate: 3deg } ::part(section-title) { scale: 2 }');

test('without own CSS nothing is free, and it stays the same object whatever else changes', async () => {
  const app = await launch();
  const { ctx } = inner(app);
  expect(ctx.box).toMatchObject({ free: NOTHING_FREE, version: 0, cssKey: '', house: false, calm: false, boxes: false });
  expect(ctx.box.fell.size).toBe(0);
  const seen = given(app);
  await send(app, 'mh-theme-panel', 'look-choose', { target: 'device', theme: 'glas' });
  await send(app, 'mh-theme-panel', 'look-choose', { target: 'device', mode: 'dark' });
  await send(app, 'mh-theme-panel', 'look-choose', { target: 'device', seed: '#a6422a' });
  app.requestUpdate();
  await settle(app);
  expect(inner(app).ctx).toBe(ctx);
  expect([...seen].every((own) => own === ctx)).toBe(true);
});

test('a theme with CSS of version 2 frees its places, for every tile at once, and it stays the same object until that changes', async () => {
  const app = await launch();
  const plain = inner(app).ctx;
  const seen = given(app);
  await use(app, lamp);
  const { ctx } = inner(app);
  expect(ctx.box).toMatchObject({ free: { ...NOTHING_FREE, tile: ['light'], section: true }, version: 2, house: true });
  expect(ctx.box.cssKey).not.toBe('');
  expect((app.shadowRoot!.querySelector('mh-dashboard') as HTMLElement & { ctx: UiContext }).ctx).toBe(ctx);
  // the rest of what tiles get is as it was, and they were given it once
  expect({ ...ctx, box: null }).toEqual({ ...plain, box: null });
  expect([...seen].filter((own) => own !== plain)).toEqual([ctx]);
  await send(app, 'mh-theme-panel', 'look-choose', { target: 'device', mode: 'dark' });
  app.requestUpdate();
  await settle(app);
  expect(inner(app).ctx.box).toBe(ctx.box);
  await use(app, { ...lamp, css: { version: 2, text: `${lamp.css!.text} ::part(tile-icon kind-light) { scale: 1.5 }` } });
  expect(inner(app).ctx.box.cssKey).not.toBe(ctx.box.cssKey);
  await send(app, 'mh-theme-panel', 'look-choose', { target: 'device', theme: 'rustig' });
  expect(inner(app).ctx.box).toMatchObject({ free: NOTHING_FREE, version: 0, cssKey: '', house: false });
});

test('CSS of version 1 frees nothing, and another text of it draws nothing again', async () => {
  const app = await launch();
  const file = theme('c2', '::part(tile) { box-shadow: 0 0 4px #33ff33 }', 1);
  await use(app, file);
  const { box } = inner(app).ctx;
  expect(box).toMatchObject({ free: NOTHING_FREE, version: 1 });
  await use(app, { ...file, css: { version: 1, text: '::part(tile) { box-shadow: 0 0 8px #33ff33 }' } });
  expect(inner(app).ctx.box).toBe(box);
});

test('with #veilig after the address, and with Helder on this device, nothing is free', async () => {
  const first = await launch();
  await use(first, lamp);
  await send(first, 'mh-theme-panel', 'device-look', { helder: true });
  expect(inner(first).ctx.box).toMatchObject({ free: NOTHING_FREE, version: 0 });
  await send(first, 'mh-theme-panel', 'device-look', { helder: false });
  expect(inner(first).ctx.box.free.section).toBe(true);
  first.remove();
  window.location.hash = '#veilig';
  const safe = await launch();
  expect(inner(safe).ctx.box).toMatchObject({ free: NOTHING_FREE, version: 0 });
});

/** What is written on the document of own CSS from now on, a text for every sheet. */
function watchSheets(): () => string[] {
  const written = new Map<CSSStyleSheet, string>();
  vi.spyOn(CSSStyleSheet.prototype, 'replaceSync').mockImplementation(function put(this: CSSStyleSheet, text: string) { written.set(this, text); });
  return () => document.adoptedStyleSheets.map((sheet) => written.get(sheet) ?? '');
}

test('filters go onto the document over the rest, and with only those the page knows it has own CSS', async () => {
  const sheets = watchSheets();
  const app = await launch();
  await use(app, theme('c3', '::part(tile-icon) { filter: blur(1px) }'));
  expect(sheets().at(-1)).toBe('mh-app::part(tile-icon free){filter:blur(1px)}');
  expect((app.shadowRoot!.querySelector('mh-dashboard') as HTMLElement & { ownCss: boolean }).ownCss).toBe(true);
});

// ----- what was measured -----

/** Frames that only pass when a test says so. */
function frames(): { waiting(): number; pass(): void } {
  const asked = new Map<number, FrameRequestCallback>();
  let last = 0;
  vi.stubGlobal('requestAnimationFrame', (then: FrameRequestCallback) => { last += 1; asked.set(last, then); return last; });
  vi.stubGlobal('cancelAnimationFrame', (own: number) => { asked.delete(own); });
  return { waiting: () => asked.size, pass: () => { const now = [...asked.values()]; asked.clear(); for (const then of now) then(0); } };
}
const keyOf = (box: BoxContext, kind: string, size = 'single') => checkKey({ css: box.cssKey, density: 'comfortable', kind, size });
const kept = (): string => window.localStorage.getItem('dashboard.inside') ?? '';

test('ten tiles that tell something in one frame are heard as one, and a warning draws nothing plain', async () => {
  const app = await launch();
  await use(app, lamp);
  const frame = frames();
  const { ctx } = inner(app);
  const seen = given(app);
  for (let i = 0; i < 9; i += 1) ctx.box.report(keyOf(ctx.box, 'light', `s${i % 3}`), 'light', 'outside');
  ctx.box.report(keyOf(ctx.box, 'dim'), 'dim', 'low');
  expect(frame.waiting()).toBe(1);
  expect(inner(app).ctx).toBe(ctx);
  frame.pass();
  await settle(app);
  const after = inner(app).ctx;
  expect([...after.box.fell]).toEqual([keyOf(ctx.box, 'light', 's0'), keyOf(ctx.box, 'light', 's1'), keyOf(ctx.box, 'light', 's2')]);
  expect({ ...after.box, fell: null }).toEqual({ ...ctx.box, fell: null });
  expect([...seen].filter((own) => own !== ctx)).toEqual([after]);
  // the warning is remembered all the same
  expect(kept()).toContain('"dim","low"');
});

test('hearing the same again, a warning, or that all is fine, gives the tiles nothing new', async () => {
  const app = await launch();
  await use(app, lamp);
  const frame = frames();
  const { report } = inner(app).ctx.box;
  const [light, dim] = [keyOf(inner(app).ctx.box, 'light'), keyOf(inner(app).ctx.box, 'dim')];
  report(light, 'light', 'small');
  frame.pass();
  await settle(app);
  const { ctx } = inner(app);
  expect(ctx.box.fell.has(light)).toBe(true);
  report(light, 'light', 'small');
  report(light, 'light', 'ok');
  report(dim, 'dim', 'low');
  report(dim, 'dim', 'ok');
  frame.pass();
  await settle(app);
  expect(inner(app).ctx).toBe(ctx);
  expect(ctx.box.report).toBe(report);
});

test('what fell back is known before the first drawing after a new start', async () => {
  const first = await launch();
  await use(first, lamp);
  const frame = frames();
  const { box } = inner(first).ctx;
  box.report(keyOf(box, 'light'), 'light', 'over-state');
  frame.pass();
  first.remove();
  vi.unstubAllGlobals();
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  // what every dashboard is given, from its first drawing on
  const own = Object.getOwnPropertyDescriptor(customElements.get('mh-dashboard')!.prototype, 'ctx')!;
  const given: { dashboard: Element; ctx: UiContext }[] = [];
  Object.defineProperty(customElements.get('mh-dashboard')!.prototype, 'ctx', { ...own, set(this: Element, ctx: UiContext) { given.push({ dashboard: this, ctx }); own.set!.call(this, ctx); } });
  try {
    const again = await launch();
    expect(inner(again).ctx.box.cssKey).toBe(box.cssKey);
    // only its own: a dashboard of before it may still be drawn once more after it left the page
    const seen = given.flatMap(({ dashboard, ctx }) => (dashboard === again.shadowRoot!.querySelector('mh-dashboard') ? [ctx] : []));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((ctx) => ctx.box!.fell.has(keyOf(box, 'light')))).toBe(true);
  } finally {
    Object.defineProperty(customElements.get('mh-dashboard')!.prototype, 'ctx', own);
  }
});

test('other CSS starts with nothing fallen back, and the same CSS finds its own again', async () => {
  const app = await launch();
  await use(app, lamp);
  const frame = frames();
  const { box } = inner(app).ctx;
  box.report(keyOf(box, 'light'), 'light', 'outside');
  frame.pass();
  await settle(app);
  await use(app, { ...lamp, css: { version: 2, text: '::part(tile-icon kind-light) { rotate: 4deg }' } });
  expect(inner(app).ctx.box.fell.size).toBe(0);
  // a tile that measured the CSS of before only now does not reach what is shown
  box.report(keyOf(box, 'dim'), 'dim', 'outside');
  const { ctx } = inner(app);
  frame.pass();
  await settle(app);
  expect(inner(app).ctx).toBe(ctx);
  await use(app, lamp);
  expect([...inner(app).ctx.box.fell]).toEqual([keyOf(box, 'light'), keyOf(box, 'dim')]);
  await send(app, 'mh-theme-panel', 'look-choose', { target: 'device', theme: 'rustig' });
  expect(inner(app).ctx.box.fell.size).toBe(0);
});

test('text that could not be read in some colours is drawn plain in those alone; a control that was too small, in all of them', async () => {
  const app = await launch();
  await use(app, lamp);
  const frame = frames();
  const { box } = inner(app).ctx;
  const [light, dim, sensor] = ['light', 'dim', 'sensor'].map((kind) => keyOf(box, kind)) as [string, string, string];
  const fell = (): string[] => [...inner(app).ctx.box.fell];
  const choose = (choice: object) => send(app, 'mh-theme-panel', 'look-choose', { target: 'device', ...choice });
  box.report(light, 'light', 'unreadable');
  box.report(dim, 'dim', 'small');
  frame.pass();
  await settle(app);
  expect(fell()).toEqual([light, dim]);
  // the CSS, and with it the key of a tile, stays the same
  await choose({ mode: 'dark' });
  expect([inner(app).ctx.box.cssKey, fell()]).toEqual([box.cssKey, [dim]]);
  inner(app).ctx.box.report(sensor, 'sensor', 'unreadable');
  // told in the dark, however soon it turns light again
  await choose({ mode: 'light' });
  frame.pass();
  await settle(app);
  expect(fell()).toEqual([light, dim]);
  await choose({ mode: 'dark' });
  expect(fell()).toEqual([dim, sensor]);
  await choose({ mode: 'light', seed: '#a6422a' });
  expect(fell()).toEqual([dim]);
  await choose({ seed: rustigExpressive.color.defaultSeed });
  expect(fell()).toEqual([light, dim]);
  // mended in the values, or with a knob
  for (const mended of [{ values: { both: { 'tile-fg': '#111111' } } }, { knobs: { contrast: 'highest' as const } }]) {
    await use(app, { ...lamp, ...mended });
    expect([mended, inner(app).ctx.box.cssKey, fell()]).toEqual([mended, box.cssKey, [dim]]);
  }
  await use(app, lamp);
  expect(fell()).toEqual([light, dim]);
  // and the same after a new start
  app.remove();
  vi.unstubAllGlobals();
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  const again = await launch();
  expect([...inner(again).ctx.box.fell]).toEqual([light, dim]);
  await send(again, 'mh-theme-panel', 'look-choose', { target: 'device', mode: 'auto' });
  expect([...inner(again).ctx.box.fell]).toEqual([dim, sensor]);
});

test('a browser that keeps nothing still draws the plain way for as long as the page stays, and a page that left asks for no frame', async () => {
  const put = vi.fn(() => { throw new Error('full'); });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: put, removeItem: () => {} });
  const app = await launch();
  await use(app, lamp);
  const frame = frames();
  const { box } = inner(app).ctx;
  box.report(keyOf(box, 'light'), 'light', 'small');
  frame.pass();
  await settle(app);
  expect(put).toHaveBeenCalledWith('dashboard.inside', expect.any(String));
  expect(inner(app).ctx.box.fell.has(keyOf(box, 'light'))).toBe(true);
  box.report(keyOf(box, 'dim'), 'dim', 'small');
  expect(frame.waiting()).toBe(1);
  app.remove();
  expect(frame.waiting()).toBe(0);
  box.report(keyOf(box, 'hero'), 'hero', 'small');
  expect(frame.waiting()).toBe(0);
});

// ----- while a theme is tried out in the editor -----

/** The theme panel, opened as somebody opens it. */
async function openThemes(app: MhApp) {
  await send(app, 'mh-dashboard', 'navigate', { to: 'theme' });
  return app.shadowRoot!.querySelector('mh-theme-panel')!;
}
type Editor = HTMLElement & { file: ThemeFile; found: readonly InsideOutcome[]; draft: ThemeFile };
const editorOf = (app: MhApp) => app.shadowRoot!.querySelector('mh-theme-panel')!.shadowRoot!.querySelector('mh-all-values') as Editor | null;
async function press(app: MhApp, within: Element, text: string): Promise<void> {
  const button = [...within.shadowRoot!.querySelectorAll<HTMLElement>('mh-button')].find((own) => own.textContent!.trim() === text)!;
  button.click();
  await settle(app);
}
/** The step for own CSS, with the theme the dashboard has, tried out. */
async function openEditor(app: MhApp): Promise<Editor> {
  await press(app, await openThemes(app), 'Alle waarden');
  await press(app, editorOf(app)!, 'Eigen CSS');
  return editorOf(app)!;
}
const switchBoxes = async (app: MhApp, on: boolean): Promise<void> => {
  const own = [...editorOf(app)!.shadowRoot!.querySelectorAll('mh-switch')].find((item) => item.getAttribute('label') === 'Toon de dozen')!;
  own.dispatchEvent(new CustomEvent('change', { detail: { checked: on }, bubbles: true, composed: true }));
  await settle(app);
};
const storedAs = (): string => JSON.stringify(Object.entries({ ...window.localStorage }).sort());

test('a try-out in version 2 draws what only that version may, leaves what is kept alone, and turned down it is letter for letter as before', async () => {
  const sheets = watchSheets();
  const app = await launch();
  await use(app, theme('d1', '::part(tile-icon) { color: #336699; rotate: 3deg }', 1));
  const before = sheets();
  const editor = await openEditor(app);
  const [stored, asked] = [storedAs(), sheets()];
  expect(asked.join()).not.toContain('rotate');
  await press(app, editor, 'Overzetten naar versie 2');
  expect(sheets().join()).toContain('rotate:3deg');
  expect(inner(app).ctx.box.version).toBe(2);
  expect(storedAs()).toBe(stored);
  await press(app, editor, 'Niet overzetten');
  expect(sheets()).toEqual(asked);
  expect(inner(app).ctx.box).toMatchObject({ free: NOTHING_FREE, version: 1, cssKey: '' });
  await press(app, editor, 'Overzetten naar versie 2');
  await press(app, editor, 'Overzetten');
  expect(sheets().join()).toContain('rotate:3deg');
  // and out of it without keeping it
  await send(app, 'mh-theme-panel', 'close', null);
  expect(sheets()).toEqual(before);
  expect(storedAs()).toBe(stored);
});

test('the boxes are shown while the editor asks for it, and never after it closed, however it closed', async () => {
  const hub = fakeHub();
  const app = await launch(hub);
  await use(app, lamp);
  const boxes = (): boolean => inner(app).ctx.box.boxes;
  const kept = inner(app).ctx.box;
  const stored = storedAs();
  await openEditor(app);
  expect(boxes()).toBe(false);
  await switchBoxes(app, true);
  expect(boxes()).toBe(true);
  expect((app.shadowRoot!.querySelector('mh-dashboard') as HTMLElement & { ctx: UiContext }).ctx.box!.boxes).toBe(true);
  // what is typed keeps them
  await send(app, 'mh-theme-panel', 'look-preview', { file: { ...lamp, id: 't-00000000000000d2' }, cssFrom: 'house' });
  expect(boxes()).toBe(true);
  await switchBoxes(app, false);
  expect(boxes()).toBe(false);

  const sheet = app.shadowRoot!.querySelector('mh-theme-panel')!.shadowRoot!.querySelector('mh-sheet')!;
  const ways: Record<string, () => Promise<void>> = {
    'Escape': async () => { sheet.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true })); await settle(app); },
    'back': async () => { sheet.dispatchEvent(new CustomEvent('back', { bubbles: true, composed: true })); await settle(app); },
    'another panel': async () => { await send(app, 'mh-dashboard', 'navigate', { to: 'settings' }); },
    'another dashboard': async () => { await send(app, 'mh-dashboard', 'navigate', { to: 'board:overview' }); },
  };
  for (const [name, close] of Object.entries(ways)) {
    await send(app, 'mh-theme-panel', 'close', null);
    await openEditor(app);
    await switchBoxes(app, true);
    expect(boxes(), name).toBe(true);
    await close();
    expect(boxes(), name).toBe(false);
    // of the CSS that is kept the tiles hear what they heard before
    expect(inner(app).ctx.box, name).toEqual(kept);
  }
  expect(storedAs()).toBe(stored);

  // the panel goes from the page with the whole dashboard, and has no time to say anything
  await openEditor(app);
  await switchBoxes(app, true);
  hub.emit({ type: 'authError' });
  await settle(app);
  expect(app.shadowRoot!.querySelector('mh-theme-panel')).toBeNull();
  await send(app, 'mh-connect-screen', 'connect', { address: HOMEY_ID, apiKey: 'k2' });
  await openEditor(app);
  expect(boxes()).toBe(false);
});

test('what tiles find during a try-out counts for that alone: it is told in the editor with its reason, and kept nowhere', async () => {
  const app = await launch();
  await use(app, lamp);
  const frame = frames();
  const own = inner(app).ctx.box;
  own.report(keyOf(own, 'dim'), 'dim', 'small');
  frame.pass();
  await settle(app);
  const stored = kept();
  expect(stored).toContain('"dim","small"');

  const editor = await openEditor(app);
  // of the CSS that is kept nothing is told: this is another one
  expect(editor.found).toEqual([]);
  const { box } = inner(app).ctx;
  expect([box.cssKey === own.cssKey, box.fell.size]).toEqual([false, 0]);
  box.report(keyOf(box, 'light'), 'light', 'outside');
  box.report(keyOf(box, 'hero'), 'hero', 'low');
  box.report(keyOf(box, 'sensor'), 'sensor', 'ok');
  frame.pass();
  await settle(app);
  expect([...inner(app).ctx.box.fell]).toEqual([keyOf(box, 'light')]);
  expect(editor.found).toEqual([{ kind: 'light', found: 'outside' }, { kind: 'hero', found: 'low' }]);
  expect(editor.shadowRoot!.querySelector('.messages')!.textContent).toMatch(/Lamp.*Blikvanger/s);
  // a warning alone is told as well, though the tiles hear nothing new of it
  const { ctx } = inner(app);
  ctx.box.report(keyOf(box, 'button'), 'button', 'low');
  frame.pass();
  await settle(app);
  expect(inner(app).ctx).toBe(ctx);
  expect(editor.found).toHaveLength(3);
  const told = editor.found;
  app.requestUpdate();
  await settle(app);
  expect(editor.found).toBe(told);

  // of another text only what holds for that one; and of letters only in the colours of now
  const draft = editor.draft;
  const preview = (file: ThemeFile) => send(app, 'mh-theme-panel', 'look-preview', { file, cssFrom: 'house' });
  await preview({ ...draft, css: { version: 2, text: '::part(tile-icon) { rotate: 9deg }' } });
  expect(editor.found).toEqual([]);
  await preview({ ...draft, values: { both: { 'tile-fg': '#111111' } } });
  expect(editor.found).toEqual([{ kind: 'light', found: 'outside' }]);
  await preview(draft);
  expect(editor.found).toEqual(told);

  // what is told as the editor closes is of a try-out that is gone
  box.report(keyOf(box, 'cover'), 'cover', 'outside');
  await send(app, 'mh-theme-panel', 'close', null);
  frame.pass();
  await settle(app);
  expect(kept()).toBe(stored);
  expect([...inner(app).ctx.box.fell]).toEqual([keyOf(own, 'dim')]);
  expect(inner(app).ctx.box.report).toBe(own.report);
  // and the next one begins with nothing
  expect((await openEditor(app)).found).toEqual([]);
});

test('CSS that is kept after a try-out is measured anew, and what is found then is kept', async () => {
  const app = await launch();
  const frame = frames();
  await use(app, lamp);
  const editor = await openEditor(app);
  const tried = inner(app).ctx.box;
  tried.report(keyOf(tried, 'light'), 'light', 'outside');
  frame.pass();
  await settle(app);
  await use(app, { ...editor.draft, name: 'Bewaard' });
  await send(app, 'mh-theme-panel', 'close', null);
  const { box } = inner(app).ctx;
  // the same CSS under the same key; who measured it for the try-out measures it again for this one
  expect(box.cssKey).toBe(tried.cssKey);
  expect(box.report).not.toBe(tried.report);
  expect([box.fell.size, kept()]).toEqual([0, '']);
  box.report(keyOf(box, 'light'), 'light', 'outside');
  frame.pass();
  await settle(app);
  expect([...inner(app).ctx.box.fell]).toEqual([keyOf(box, 'light')]);
  expect(kept()).toContain('"light","outside"');
});

test('without CSS that is measured a try-out gives the tiles nothing new', async () => {
  const app = await launch();
  const { ctx } = inner(app);
  await openEditor(app);
  expect(inner(app).ctx).toBe(ctx);
  await send(app, 'mh-theme-panel', 'close', null);
  expect(inner(app).ctx).toBe(ctx);
});

test('Thema and Instellingen have a ground of their own only while own CSS reaches the bar they stand in', async () => {
  const app = await launch();
  const kept = async (): Promise<boolean> => {
    const dashboard = app.shadowRoot!.querySelector('mh-dashboard') as HTMLElement & { updateComplete: Promise<unknown> };
    await dashboard.updateComplete;
    return dashboard.shadowRoot!.querySelector('mh-rail, mh-nav-bar')!.hasAttribute('own-css');
  };
  await use(app, theme('c4', '::part(tile) { color: #ffffff }'));
  expect(await kept()).toBe(false);
  await use(app, theme('c5', '::part(page) { background: #203040 }'));
  expect(await kept()).toBe(true);
});
