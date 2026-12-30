// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { photoSeeds } from '../../../src/files/photo-seeds';
import { createNoFiles, type FileSource } from '../../../src/files/source';
import type { NewFile, StoredFile } from '../../../src/files/types';
import type { HubLayout } from '../../../src/layout/types';
import { FILES_KEY } from '../../../src/storage/file-store';
import { createLooksStore } from '../../../src/storage/looks-store';
import type { ThemeFile } from '../../../src/theme/look';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import { browserFiles, ownFilesLeft } from '../../../src/ui/app/browser-files';
import type { UiContext } from '../../../src/ui/app/context';
import type { Controller } from '../../../src/ui/app/controller';
import { pickFile, type PickFileDetail } from '../../../src/ui/panels/pick-file';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import { defaultWall, type WallSettings } from '../../../src/wall/settings';
import { pickedValue } from '../../../src/widgets/picked';
import { loadApp, windowsSeen, type SeenWindow } from '../../helpers/app';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { pngOf } from '../../helpers/file-bytes';
import { changing, fakeFiles } from '../../helpers/files';
import { filesBrowser } from '../../helpers/memory-files';
import { ownSection, tileLayout } from '../../helpers/layout';
import { key } from '../../helpers/mount';
import { backdrop, EVERY_PHOTO, withEveryPhoto } from '../../helpers/photos';
import '../../helpers/quick-style';

// The files of the house on a page: where they come from, how every tile hears that something changed, and asking for one.

vi.mock('../../../src/files/photo-seeds', () => ({ photoSeeds: vi.fn(async () => ['#d68571', '#533a7e']) }));

/** Opened before and closed again: what these tests ask of them, they ask of a closed window. */
const SEEN: readonly SeenWindow[] = ['mh-theme-panel', 'mh-files-panel', 'mh-settings-panel', 'mh-device-panel'];
beforeAll(loadApp, 60_000);
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  window.localStorage.clear();
});
afterEach(() => { document.body.replaceChildren(); document.adoptedStyleSheets = []; window.location.hash = ''; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const settle = async (app: MhApp) => { for (let i = 0; i < 5; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };

type Drawn = HTMLElement & { ctx: UiContext; render(): unknown };
/** How often the app, the dashboard and a tile are drawn from now on. */
function draws(app: MhApp) {
  const parts = [app as unknown as Drawn, app.shadowRoot!.querySelector<Drawn>('mh-dashboard')!, deepAll(app, '[data-tile-id]')[0] as Drawn];
  const spies = parts.map((part) => vi.spyOn(part, 'render'));
  return () => spies.map((spy) => spy.mock.calls.length);
}

async function launch(files?: FileSource, more: Partial<AppEnvironment> = {}, wall?: WallSettings, layout?: HubLayout) {
  const hub = fakeHub();
  const configStore = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  if (wall) configStore.stored().wall = wall;
  if (layout) configStore.stored().layouts = { [HOMEY_ID]: layout };
  const app = document.createElement('mh-app') as MhApp;
  windowsSeen(app, ...SEEN);
  app.environment = {
    configStore, createRealClient: () => hub, createDemoClient: () => hub,
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'], ...(files ? { files } : {}), ...more,
  };
  document.body.append(app);
  await settle(app);
  const inside = app as unknown as { ctx: UiContext; controller: Controller; draftLook: ThemeFile | null; mayRest(): boolean; beginRest(): void };
  const [dashboard, panel, window] = [() => app.shadowRoot!.querySelector<Drawn>('mh-dashboard')!, () => app.shadowRoot!.querySelector('mh-theme-panel')!, () => app.shadowRoot!.querySelector('mh-files-panel')!];
  const send = async (selector: string, type: string, detail: unknown = null) => { app.shadowRoot!.querySelector(selector)!.dispatchEvent(new CustomEvent(type, { detail })); await settle(app); };
  return {
    app, hub, inside, dashboard, panel, send, files: window, ctx: () => inside.ctx,
    cards: () => deepAll(window(), '.card .name').map((name) => name.textContent!),
    theme: () => send('mh-dashboard', 'navigate', { to: 'theme' }),
    open: async (detail: { start: string }) => { app.dispatchEvent(new CustomEvent('open-files', { detail })); await settle(app); },
  };
}

describe('what a page has', () => {
  test('every page has files to ask for; without a source there are none', async () => {
    const s = await launch();
    const files = s.ctx().files!;
    expect([files.source.where, files.source.why(), files.version()]).toEqual(['none', 'none', 0]);
    expect(files.find('asset:avondmeer', 'photo')).toBeNull();
    expect(s.dashboard().ctx).toBe(s.ctx());
  });

  test('with a source every tile finds what is in it, by its name and by a name of before', async () => {
    const source = fakeFiles([{ name: 'avondmeer', aliases: ['meer'] }, { name: 'maan', kind: 'icon' }]);
    const s = await launch(source);
    const { files } = s.dashboard().ctx;
    expect(files!.source).toBe(source);
    const { id } = source.view().files[0]!;
    expect(files!.find('asset:meer', 'photo')?.address('small')).toBe(`/api/file/${id}?size=small`);
    expect(files!.find('asset:maan', 'photo')).toBeNull();
    expect(files!.find('asset:maan', 'icon')?.info.name).toBe('maan');
  });

  test('the page of a browser takes the files of the hub it is paired with, and those of the browser itself without a pairing', async () => {
    const source = fakeFiles([]);
    const from = { storage: window.localStorage, homeyId: HOMEY_ID };
    expect(browserFiles({ ...from, synced: { files: source } })).toBe(source);
    expect(browserFiles({ ...from, synced: {} }).where).toBe('none');
    const { browserEnvironment } = await import('../../../src/ui/app/app');
    for (const files of [browserFiles(from), browserEnvironment().files!]) {
      expect(files.where).toBe('browser');
      files.stop();
    }
  });
});

describe('something changed', () => {
  test('every tile gets something new to look at, and everything is drawn once', async () => {
    const source = fakeFiles([]);
    const s = await launch(source);
    const [ctx, drawn] = [s.ctx(), draws(s.app)];
    const { version } = ctx.files!;
    const before = version();
    source.put([{ name: 'avondmeer' }]);
    await settle(s.app);
    expect(version()).not.toBe(before);
    expect(s.ctx()).not.toBe(ctx);
    expect({ ...s.ctx() }).toEqual({ ...ctx });
    expect(s.dashboard().ctx).toBe(s.ctx());
    expect(s.ctx().files!.find('asset:avondmeer', 'photo')).not.toBeNull();
    expect(drawn()).toEqual([1, 1, 1]);
    // a photo that was on its way is there now: the list is as it was, and what it answers is not
    const now = version();
    source.say({});
    source.say({});
    await settle(s.app);
    expect(version()).not.toBe(now);
    expect(drawn()).toEqual([2, 2, 2]);
  });

  test('the theme panel gets the files as well, and hears of each change', async () => {
    const source = fakeFiles([]);
    const s = await launch(source);
    const panel = s.app.shadowRoot!.querySelector('mh-theme-panel')!;
    const before = panel.files!;
    expect(before.source).toBe(source);
    source.put([{ name: 'avondmeer' }]);
    await settle(s.app);
    expect(panel.files).not.toBe(before);
    expect(panel.files!.source.view().files.map(({ name }) => name)).toEqual(['avondmeer']);
  });

  test('a house without files that hears there are none draws no tile anew for it; a window that is open hears it, and so does one that opens later', async () => {
    const source = fakeFiles([]);
    source.say({ why: 'wait' });
    const s = await launch(source);
    const [ctx, drawn, panel] = [s.ctx(), draws(s.app), s.panel()];
    const [version, given] = [ctx.files!.version(), panel.files!];
    source.say({ why: null });
    await settle(s.app);
    expect(drawn()[2]).toBe(0);
    expect(s.ctx()).toBe(ctx);
    expect(ctx.files!.version()).not.toBe(version);
    expect(panel.files).toBe(ctx.files);
    expect(panel.files).not.toBe(given);
    // a window gets what it says of the files with everything else, so then all of it is new
    await s.theme();
    const open = s.ctx();
    source.say({ why: 'update' });
    await settle(s.app);
    expect(s.ctx()).not.toBe(open);
    expect(drawn()[2]).toBe(1);
    // the first one that comes, and the last one that goes
    await s.send('mh-theme-panel', 'close');
    for (const files of [[{ name: 'avondmeer' }], []]) {
      const now = s.ctx();
      source.put(files);
      await settle(s.app);
      expect(s.ctx()).not.toBe(now);
    }
  });

  test('files that nobody shows ask for nothing, and draw nothing more than a page without them', async () => {
    const counted: unknown[] = [];
    for (const source of [undefined, createNoFiles(), fakeFiles([{ name: 'avondmeer' }])]) {
      const s = await launch(source);
      const [ctx, drawn] = [s.ctx(), draws(s.app)];
      s.hub.emit({ type: 'capability', deviceId: 'device-13', capabilityId: 'measure_temperature', value: 21.5, at: null });
      await settle(s.app);
      s.app.requestUpdate();
      await settle(s.app);
      expect(s.ctx()).toBe(ctx);
      counted.push(drawn());
      s.app.remove();
      if (source && 'heard' in source) for (const asked of [source.address, source.bytes, source.light, source.add, source.change]) expect(asked).not.toHaveBeenCalled();
    }
    expect(counted[1]).toEqual(counted[0]);
    expect(counted[2]).toEqual(counted[0]);
  });
});

test('with #veilig after the address nothing is found and no contents are read; the library itself is still there', async () => {
  window.location.hash = '#veilig';
  const source = fakeFiles([{ name: 'avondmeer' }]);
  const s = await launch(source);
  const files = s.ctx().files!;
  expect([files.find('asset:avondmeer', 'photo'), files.find('avondmeer', 'photo')]).toEqual([null, null]);
  source.put([{ name: 'avondmeer' }, { name: 'strand' }]);
  await settle(s.app);
  expect(s.ctx().files!.find('asset:strand', 'photo')).toBeNull();
  for (const asked of [source.address, source.bytes, source.light]) expect(asked).not.toHaveBeenCalled();
  expect(files.source.view().files).toHaveLength(2);
});

test('with #veilig after the address no photo is on the page, whatever the dashboards and the theme name, no letter is loaded, and a file can still be thrown away', async () => {
  const Letter = vi.fn(function letter() { return { load: async () => {} }; });
  vi.stubGlobal('FontFace', Letter);
  const ground = document as unknown as { fonts?: unknown };
  ground.fonts = { add: () => {}, delete: () => {}, dispatchEvent: () => true, addEventListener: () => {}, removeEventListener: () => {} };
  const written: string[] = [];
  vi.spyOn(CSSStyleSheet.prototype, 'replaceSync').mockImplementation((text) => { written.push(text); });
  const ours: ThemeFile = {
    format: 2, id: 't-00000000000000e1', name: 'Van ons', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0',
    values: { both: { 'page-photo': 'asset:strand', 'font-family': 'asset:retro' } }, css: { version: 2, text: '::part(section-backdrop) { background-image: url("asset:strand") }' },
  };
  const layout = withEveryPhoto();
  const everything = EVERY_PHOTO.map((ref) => ({ name: ref.replace('asset:', '') }));
  const drawn = (app: MhApp): number => deepAll(app, 'mh-photo').length;
  const page = async (hash: string) => {
    written.length = 0;
    window.location.hash = hash;
    const source = fakeFiles([...everything, { name: 'retro', kind: 'font' }]);
    const s = await launch(source, { looksStore: createLooksStore(window.localStorage) }, undefined, layout);
    await s.send('mh-theme-panel', 'look-save', { file: ours, poor: 0, cssFrom: 'house' });
    await s.send('mh-dashboard', 'navigate', { to: 'board:d-1' });
    return { ...s, source };
  };
  // the same page has them all without it
  const plain = await page('');
  expect([drawn(plain.app) > 0, written.some((text) => text.includes('/api/file/')), Letter.mock.calls.length]).toEqual([true, true, 1]);
  plain.app.remove();
  Letter.mockClear();

  const s = await page('#veilig');
  expect([drawn(s.app), written.filter((text) => /asset|api\/file/.test(text)), Letter.mock.calls]).toEqual([0, [], []]);
  await s.open({ start: 'list' });
  // in the window itself they are to be seen, and otherwise nobody knows which one goes
  deepAll(s.files(), '.card')[0]!.click();
  await settle(s.app);
  const press = async (root: Element, label: string) => { deepAll(root as HTMLElement, 'mh-button').find((one) => one.textContent!.trim() === label)!.click(); await settle(s.app); };
  await press(s.files(), 'Weggooien');
  const sure = deepAll(s.files(), 'mh-button').filter((one) => one.textContent!.trim() === 'Weggooien').at(-1);
  if (s.source.change.mock.calls.length === 0) { sure!.click(); await settle(s.app); }
  expect(s.source.change.mock.calls).toEqual([[[{ do: 'remove', name: 'avondmeer' }]]]);
  delete ground.fonts;
});

describe('the example house', () => {
  const pixel = (): NewFile => ({ name: 'nieuw', kind: 'photo', whole: pngOf(8, 8) });
  /** A page without a hub, with these files, and a way into the example house and out of it. */
  async function open(source: FileSource, more: Partial<AppEnvironment> = {}) {
    const configStore = memoryConfig();
    const s = await launch(source, { configStore, looksStore: createLooksStore(window.localStorage), ...more });
    const enter = async () => { await s.send('mh-connect-screen', 'demo', { which: 'house' }); windowsSeen(s.app, ...SEEN); await settle(s.app); };
    const names = () => s.ctx().files!.source.view().files.map(({ name }) => name);
    return { ...s, configStore, enter, names, leave: () => s.send('mh-settings-panel', 'leave-demo') };
  }

  test('shows what this page has, and what is added there is gone when somebody leaves it', async () => {
    const source = changing(fakeFiles([{ name: 'strand' }]));
    const s = await open(source);
    expect(s.ctx().files!.source).toBe(source);
    const before = s.ctx().files!.version();
    await s.enter();
    const { source: demo, find, version } = s.ctx().files!;
    expect([demo.demo, s.names(), version() !== before, find('strand', 'photo') !== null]).toEqual([true, ['strand'], true, true]);
    await demo.add(pixel());
    await demo.change([{ do: 'remove', name: 'strand' }]);
    await vi.waitFor(() => expect(s.dashboard().ctx.files!.find('nieuw', 'photo')).not.toBeNull());
    expect(s.names()).toEqual(['nieuw']);
    // the files of the page itself change meanwhile: that is for later
    source.put([{ name: 'strand' }, { name: 'duin' }]);
    await settle(s.app);
    expect([s.names(), s.dashboard().ctx.files!.source.demo]).toEqual([['nieuw'], true]);
    await s.leave();
    expect([s.ctx().files!.source === source, s.names(), s.ctx().files!.find('nieuw', 'photo'), source.add.mock.calls, source.change.mock.calls]).toEqual([true, ['strand', 'duin'], null, [], []]);
    source.put([{ name: 'kade' }]);
    await settle(s.app);
    expect([s.names(), s.ctx().files!.find('kade', 'photo') !== null]).toEqual([['kade'], true]);
    await s.enter();
    expect(s.names()).toEqual(['kade']);
  });

  test('everything can be done with them there, and the browser keeps nothing of it', async () => {
    const s = await open(createNoFiles());
    const kept = () => JSON.stringify([s.configStore.stored().layouts, Object.entries(window.localStorage).filter(([key]) => !key.includes('device'))]);
    const looks = () => createLooksStore(window.localStorage).load().own;
    const before = [kept(), looks()];
    await s.enter();
    await s.ctx().files!.source.add(pixel());
    await settle(s.app);
    await s.theme();
    await s.open({ start: 'photo' });
    expect([s.cards(), deepText(s.files())]).toEqual([['nieuw'], expect.stringContaining('is weg als je het voorbeeldhuis verlaat')]);
    deepAll(s.files(), '.card')[0]!.click();
    await settle(s.app);
    deepAll(s.files(), 'mh-file-colours mh-button').concat(deepAll(s.files(), 'mh-button')).find((one) => one.textContent!.trim() === 'Nieuw thema met deze foto')!.click();
    await settle(s.app);
    expect(s.app.state.look.themes.at(-1)).toMatchObject({ name: 'Nieuw' });
    s.inside.controller.edit({ type: 'set-backdrop', dashboardId: s.app.state.boardId, backdrop: backdrop('nieuw') });
    await settle(s.app);
    expect(deepAll(s.dashboard(), 'mh-photo').length).toBeGreaterThan(0);
    await s.leave();
    expect([kept(), looks()]).toEqual(before);
    await s.enter();
    expect([s.names(), s.app.state.look.themes.some(({ name }) => name === 'Nieuw'), deepAll(s.dashboard(), 'mh-photo').length]).toEqual([[], false, 0]);
  });

  test('a widget placed there keeps the name of its file, also when the library of this page knows nothing of that', async () => {
    const s = await open(fakeFiles([{ name: 'strand' }, { name: 'zee' }]));
    await s.enter();
    const { source } = s.ctx().files!;
    const tile = tileLayout({ kind: 'widget', id: 'w-1', widget: 'own:frame', settings: { photo: pickedValue('asset', 'asset:strand') }, size: 'single' });
    s.inside.controller.edit({ type: 'add-section', dashboardId: s.app.state.boardId, section: ownSection('own:a', [tile]), index: 0 });
    expect(await source.change([{ do: 'remove', name: 'strand' }])).toBeNull();
    expect(await source.change([{ do: 'rename', name: 'zee', to: 'strand' }])).toEqual({ no: 'name' });
  });

  test('a look at it from a page that is paired says nothing of files from before that', async () => {
    const left = vi.fn(async () => true);
    const s = await open(fakeFiles([]), { filesLeft: left });
    await s.enter();
    await s.open({ start: 'list' });
    expect([s.files().leftHere === left, left.mock.calls]).toEqual([true, []]);
  });
});

test('whether a browser still has files of its own is only looked for where there ever were any', async () => {
  const { storage, tab, state } = filesBrowser();
  expect([await ownFilesLeft(tab().own), state.opens]).toEqual([false, 0]);
  const { own } = tab();
  const list = (files: StoredFile[]) => own.change(() => ({ result: true, list: { version: 1, revision: 1, files, trash: [] } }));
  await list([{ id: '0'.repeat(32), name: 'strand', aliases: [], kind: 'photo', type: 'image/webp', bytes: 1, small: 0, light: false, added: '2026-01-01T00:00:00.000Z', hash: '0'.repeat(64), seal: '', by: '', from: 'house' }]);
  expect(await ownFilesLeft(tab().own)).toBe(true);
  // all of them were thrown away: the note that there were some stays
  await list([]);
  expect([storage.getItem(FILES_KEY), await ownFilesLeft(tab().own)]).toEqual(['own', false]);
  expect(await ownFilesLeft({ ...tab().own, read: async () => { throw new Error('no'); } })).toBe(false);
});

describe('own CSS that names a file', () => {
  const sunny: ThemeFile = { format: 2, id: 't-00000000000000d1', name: 'Sunny', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0', css: { version: 2, text: '::part(section-backdrop) { background-image: url("asset:zonnestraal") } ::part(section-title) { scale: 2 }' } };
  /** What is on the document of own CSS, a page with this theme and these files. */
  async function sheetsWith(source: FileSource, file = sunny, more: Partial<AppEnvironment> = {}) {
    const written = new Map<CSSStyleSheet, string>();
    vi.spyOn(CSSStyleSheet.prototype, 'replaceSync').mockImplementation(function put(this: CSSStyleSheet, text: string) { written.set(this, text); });
    const s = await launch(source, { looksStore: createLooksStore(window.localStorage), ...more });
    s.app.shadowRoot!.querySelector('mh-theme-panel')!.dispatchEvent(new CustomEvent('look-save', { detail: { file, poor: 0, cssFrom: 'house' } }));
    await settle(s.app);
    return { ...s, sheet: () => document.adoptedStyleSheets.map((own) => written.get(own) ?? '').join('') };
  }

  test('a photo that comes in later goes onto the document, one with other contents takes its place, and one that is thrown away is gone', async () => {
    const source = fakeFiles([]);
    const s = await sheetsWith(source);
    const title = 'mh-app::part(section-title free){scale:2}';
    expect(s.sheet()).toBe(title);
    const key = s.ctx().box!.cssKey;
    for (const id of ['0a', '0b']) {
      source.put([{ name: 'zonnestraal', id }]);
      await settle(s.app);
      expect(s.sheet()).toBe(`mh-app::part(section-backdrop free){background-image:url("${window.location.origin}/api/file/${id}")}\n${title}`);
    }
    // what is measured of the inside of a tile is measured of what is drawn now
    expect(s.ctx().box!.cssKey).not.toBe(key);
    source.put([]);
    await settle(s.app);
    expect([s.sheet(), s.ctx().box!.cssKey]).toEqual([title, key]);
  });

  test('a picture that cuts the name of a tile waits until it came in: a hub that does not answer never leaves the tile without a name', async () => {
    const images: { onload?: () => void; onerror?: () => void; src?: string }[] = [];
    vi.stubGlobal('Image', class { constructor() { images.push(this); } });
    const cut: ThemeFile = { ...sunny, css: { version: 2, text: '::part(tile-name) { scale: 2; mask-image: url("asset:zonnestraal") }' } };
    const waits: (() => void)[] = [];
    const s = await sheetsWith(fakeFiles([{ name: 'zonnestraal', id: '0a' }]), cut, { setTimeout: (fn, ms) => (ms === 5_000 ? waits.push(fn) : setTimeout(fn, ms)) });
    const [plain, address] = ['mh-app::part(tile-name free){scale:2}', `${window.location.origin}/api/file/0a?size=small`];
    expect([s.sheet(), images.map(({ src }) => src)]).toEqual([plain, [address]]);
    images[0]!.onerror!();
    await settle(s.app);
    expect([s.sheet(), images.length, waits.length]).toEqual([plain, 1, 1]);
    // the hub is back
    waits[0]!();
    images[1]!.onload!();
    await settle(s.app);
    expect(s.sheet()).toBe(`mh-app::part(tile-name free){scale:2;mask-image:url("${address}")}`);
    expect(images.map(({ src }) => src)).toEqual([address, address]);
  });

  test('with #veilig after the address there is not one address of a file in it', async () => {
    window.location.hash = '#veilig';
    const source = fakeFiles([{ name: 'zonnestraal' }]);
    const s = await sheetsWith(source);
    expect(s.sheet()).toBe('');
    expect(source.address).not.toHaveBeenCalled();
  });
});

describe('asking for a file', () => {
  test('a page without a window to choose in answers at once that nothing was chosen', async () => {
    // a wall tablet that is locked has no windows to change anything in
    const s = await launch(fakeFiles([{ name: 'avondmeer' }]), {}, { ...defaultWall(), kiosk: true });
    for (const from of [s.app, s.dashboard(), deepAll(s.app, '[data-tile-id]')[0] as HTMLElement]) expect(await pickFile(from, 'photo')).toBeNull();
    expect(s.files().request).toBeNull();
  });

  test('on a page with a dashboard the window opens with only that kind, and a tap on one is the answer', async () => {
    const s = await launch(fakeFiles([{ name: 'avondmeer' }, { name: 'maan', kind: 'icon' }]));
    for (const from of [s.app, s.dashboard(), deepAll(s.app, '[data-tile-id]')[0] as HTMLElement]) {
      const picked = pickFile(from, 'photo');
      await settle(s.app);
      expect([s.files().request?.kind, s.cards()]).toEqual(['photo', ['avondmeer']]);
      deepAll(s.files(), '.card')[0]!.click();
      expect(await picked).toBe('asset:avondmeer');
      await settle(s.app);
      expect(s.files().request).toBeNull();
    }
  });

  test('one for own CSS is chosen in the window over the editor, and typing goes on behind it once that window is closed', async () => {
    const s = await launch(fakeFiles([{ name: 'zon', kind: 'icon' }, { name: 'avondmeer' }]));
    await s.theme();
    const button = (text: string) => deepAll(s.panel(), 'mh-button').find((one) => one.textContent!.trim() === text)!;
    for (const text of ['Alle waarden', 'Eigen CSS', 'Invoegen uit Bestanden']) {
      button(text).focus();
      button(text).click();
      await settle(s.app);
    }
    expect([s.files().request?.kind, s.cards()]).toEqual(['picture', ['zon', 'avondmeer']]);
    deepAll(s.files(), '.card')[0]!.click();
    await settle(s.app);
    await new Promise((done) => { requestAnimationFrame(done); });
    const area = deep(s.panel(), 'textarea') as HTMLTextAreaElement;
    expect([s.files().request, area.value, deepActiveElement()]).toEqual([null, 'url("asset:zon")', area]);
  });

  test('Escape, the cross and going back are no choice', async () => {
    const s = await launch(fakeFiles([{ name: 'avondmeer' }]));
    await s.theme();
    const sheet = () => deep(s.files(), 'mh-sheet');
    for (const away of [
      () => key(deep(sheet(), '.panel'), 'Escape'),
      () => { deepAll(sheet(), 'mh-button').find((one) => (one as HTMLElement & { label: string }).label === 'Sluiten')!.click(); },
      () => { deepAll(sheet(), 'mh-button').find((one) => (one as HTMLElement & { label: string }).label === 'Terug')!.click(); },
    ]) {
      const picked = pickFile(s.panel(), 'photo');
      await settle(s.app);
      away();
      expect(await picked).toBeNull();
      await settle(s.app);
      // what lies under it stays
      expect([s.files().request, s.app.panel]).toEqual([null, 'theme']);
    }
  });

  test.each<[string, (s: Awaited<ReturnType<typeof launch>>) => unknown]>([
    ['the window under it closes', (s) => s.send('mh-theme-panel', 'close')],
    ['somebody asks for another file', (s) => { void pickFile(s.app, 'icon'); }],
    ['the library is opened', (s) => s.app.dispatchEvent(new CustomEvent('open-files', { detail: { start: 'tidy' } }))],
    ['the tablet is locked', (s) => s.inside.controller.setWall({ ...defaultWall(), kiosk: true })],
    ['the rest screen comes', (s) => { s.inside.beginRest(); }],
    ['the hub is left', (s) => s.inside.controller.disconnect()],
    ['the page goes', (s) => { s.app.remove(); }],
  ])('when %s, that is an answer as well, and the only one', async (_what, go) => {
    const s = await launch(fakeFiles([{ name: 'avondmeer' }]));
    await s.theme();
    const answers: (string | null)[] = [];
    const event = new CustomEvent<PickFileDetail>('pick-file', { detail: { kind: 'photo', done: (ref) => { answers.push(ref); } }, bubbles: true, composed: true, cancelable: true });
    s.panel().dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await settle(s.app);
    expect(answers).toEqual([]);
    await go(s);
    await settle(s.app);
    expect(answers).toEqual([null]);
    s.app.remove();
    expect(answers).toEqual([null]);
  });

  test('what it is for goes along to the window', async () => {
    const s = await launch(fakeFiles([{ name: 'avondmeer' }]));
    await s.theme();
    void pickFile(s.panel(), 'icon', 'ground');
    await settle(s.app);
    expect(s.app.filesOpen).toMatchObject({ kind: 'icon', use: 'ground' });
  });

  test('so does what is on no page, or on one where nobody hears of it', async () => {
    const button = document.createElement('button');
    expect(await pickFile(button, 'icon')).toBeNull();
    document.body.append(button);
    expect(await pickFile(button, 'icon')).toBeNull();
  });

  test('who opens a window for it says so, and what is chosen there comes back; only the first answer counts', async () => {
    const button = document.createElement('button');
    document.body.append(button);
    const asked: PickFileDetail[] = [];
    document.body.addEventListener('pick-file', (event) => {
      event.preventDefault();
      asked.push((event as CustomEvent<PickFileDetail>).detail);
    }, { once: true });
    const picked = pickFile(button, 'picture');
    let settled = false;
    void picked.then(() => { settled = true; });
    await new Promise((done) => { setTimeout(done, 0); });
    expect([settled, asked.map(({ kind }) => kind)]).toEqual([false, ['picture']]);
    asked[0]!.done('asset:avondmeer');
    asked[0]!.done(null);
    expect(await picked).toBe('asset:avondmeer');
  });
});

describe('the window with the files', () => {
  const LAKE: ThemeFile = { format: 2, id: 't-00000000000000e1', name: 'Meer', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0', css: { version: 2, text: '::part(tile) { background: url("asset:avondmeer") }' } };
  /** A page that keeps its own themes. */
  const launched = (source: FileSource) => launch(source, { looksStore: createLooksStore(window.localStorage) });

  test('it opens from the theme panel and lies over it, and going back or closing leaves that as it was', async () => {
    const s = await launched(fakeFiles([{ name: 'avondmeer' }]));
    await s.theme();
    deepAll(s.panel(), '.files-open')[0]!.click();
    await settle(s.app);
    expect(s.files()).toMatchObject({ request: { kind: null, start: 'list' }, under: true });
    // over everything else that is drawn, so after it
    const drawn = [...s.app.shadowRoot!.children];
    expect(drawn.indexOf(s.files())).toBeGreaterThan(Math.max(...['mh-theme-panel', 'mh-settings-panel', 'mh-device-panel'].map((name) => drawn.indexOf(s.app.shadowRoot!.querySelector(name)!))));
    await s.send('mh-files-panel', 'close', { ref: null });
    expect([s.files().request, s.app.panel, s.panel().open]).toEqual([null, 'theme', true]);
  });

  test('a theme that somebody is trying out in all its values is still there after it, also on the dashboard', async () => {
    const s = await launched(fakeFiles([{ name: 'avondmeer' }]));
    await s.theme();
    deepAll(s.panel(), 'mh-button').find((one) => one.textContent!.trim() === 'Alle waarden')!.click();
    await settle(s.app);
    const values = deep(s.panel(), 'mh-all-values') as HTMLElement & { file: ThemeFile };
    const halfway = { ...values.file, values: { both: { 'tile-radius': '3px' } } };
    await s.send('mh-theme-panel', 'look-preview', { file: halfway, cssFrom: 'house' });
    const shown = () => document.documentElement.style.getPropertyValue('--tile-radius');
    expect([s.inside.draftLook, shown()]).toEqual([halfway, '3px']);
    deepAll(s.panel(), '.files-open')[0]!.click();
    await settle(s.app);
    expect([s.files().request !== null, s.inside.draftLook, shown()]).toEqual([true, halfway, '3px']);
    key(deep(s.files(), '.panel'), 'Escape');
    await settle(s.app);
    expect([s.files().request, s.panel().open, deep(s.panel(), 'mh-all-values'), s.inside.draftLook, shown()]).toEqual([null, true, values, halfway, '3px']);
  });

  test('what is being tried out counts as a use, and so do the themes and the widgets of this page', async () => {
    const source = fakeFiles([{ name: 'avondmeer' }, { name: 'strand' }, { name: 'zee' }]);
    const s = await launched(source);
    await s.send('mh-theme-panel', 'look-save', { file: LAKE, poor: 0, cssFrom: 'house' });
    await s.theme();
    await s.send('mh-theme-panel', 'look-preview', { file: { ...LAKE, id: 't-00000000000000f9', name: 'Probeersel', css: { version: 2, text: '::part(tile) { background: url("asset:strand") }' } }, cssFrom: 'house' });
    await s.open({ start: 'list' });
    expect(deepAll(s.files(), '.card').map((card) => card.getAttribute('aria-label'))).toEqual(['avondmeer, foto, in thema Meer', 'strand, foto, in thema Probeersel', 'zee, foto, niet in gebruik']);
    // nothing of it is looked for again as long as it is the same
    const { found } = s.files();
    s.app.requestUpdate();
    await settle(s.app);
    expect(s.files().found).toBe(found);
  });

  test('another window can open it to tidy up', async () => {
    const s = await launched(fakeFiles([{ name: 'avondmeer' }]));
    await s.open({ start: 'tidy' });
    expect(s.files()).toMatchObject({ request: { kind: null, start: 'tidy' }, under: false });
    // and something that says something else opens nothing
    await s.send('mh-files-panel', 'close', { ref: null });
    s.app.dispatchEvent(new CustomEvent('open-files', { detail: { start: 'elsewhere' } }));
    s.app.dispatchEvent(new CustomEvent('open-files'));
    await settle(s.app);
    expect(s.files().request?.start).toBe('list');
  });

  test('it hears of each change in the files, and is always drawn in the plain look', async () => {
    const source = fakeFiles([]);
    const s = await launched(source);
    await s.open({ start: 'list' });
    source.put([{ name: 'avondmeer' }]);
    await settle(s.app);
    expect(s.cards()).toEqual(['avondmeer']);
    await s.send('mh-theme-panel', 'look-save', { file: { ...LAKE, values: { both: { 'sheet-radius': '1px' } } }, poor: 0, cssFrom: 'house' });
    expect(document.documentElement.style.getPropertyValue('--sheet-radius')).toBe('1px');
    expect(s.files().style.getPropertyValue('--sheet-radius')).not.toBe('1px');
    expect(s.files().style.getPropertyValue('--sheet-radius')).not.toBe('');
  });

  test('a new name goes into every theme of the house that has the old one, with where its CSS comes from, and no other theme is chosen', async () => {
    const source = changing(fakeFiles([{ name: 'avondmeer' }]));
    const s = await launched(source);
    const [other, plain] = [{ ...LAKE, id: 't-00000000000000e2', name: 'Van Noor' }, { ...LAKE, id: 't-00000000000000e3', name: 'Zonder', css: { version: 2, text: '::part(tile) { color: red }' } }];
    await s.send('mh-theme-panel', 'look-save', { file: LAKE, poor: 0, cssFrom: 'house' });
    await s.send('mh-theme-panel', 'look-save', { file: other, poor: 0, cssFrom: 'other', takenIn: true });
    await s.send('mh-theme-panel', 'look-save', { file: plain, poor: 0, cssFrom: 'house' });
    const chosen = () => s.app.state.look.device.theme;
    expect(chosen()).toBe(plain.id);
    await s.open({ start: 'list' });
    deepAll(s.files(), '.card')[0]!.click();
    await settle(s.app);
    await source.change([{ do: 'rename', name: 'avondmeer', to: 'meer' }]);
    await settle(s.app);
    deepAll(s.files(), 'mh-button').find((one) => one.textContent!.trim() === 'Overal de nieuwe naam gebruiken')!.click();
    await settle(s.app);
    const { themes, cssFrom, takenIn } = s.app.state.look;
    const css = (id: string) => themes.find((file) => file.id === id)!.css!.text;
    expect([css(LAKE.id), css(other.id), css(plain.id)]).toEqual(['::part(tile) { background: url("asset:meer") }', other.css!.text, plain.css.text]);
    expect([cssFrom, takenIn, chosen()]).toEqual([{ [LAKE.id]: 'house', [other.id]: 'other', [plain.id]: 'house' }, [other.id], plain.id]);
    expect(deepAll(s.files(), 'mh-file-page')[0]!.shadowRoot!.textContent).toContain('Bijgewerkt: Meer');
  });

  test('a theme that goes takes the files along that somebody ticked, and says when that did not work', async () => {
    const source = changing(fakeFiles([{ name: 'avondmeer' }, { name: 'strand' }]));
    const s = await launched(source);
    await s.send('mh-theme-panel', 'look-save', { file: LAKE, poor: 0, cssFrom: 'house' });
    await s.theme();
    expect(s.panel().used!()).toEqual([{ ref: 'avondmeer', use: { what: 'theme', id: LAKE.id, name: 'Meer', how: ['files.how.css'] } }]);
    await s.send('mh-theme-panel', 'look-remove', { id: LAKE.id, files: ['avondmeer'] });
    expect([s.app.state.look.themes.some(({ id }) => id === LAKE.id), source.view().files.map(({ name }) => name), source.view().trash.map(({ name }) => name)]).toEqual([false, ['strand'], ['avondmeer']]);
    const bar = () => deepAll(s.app, 'mh-snackbar').map((one) => one.shadowRoot!.textContent!.replace(/\s+/g, ' ').trim()).join('');
    expect(bar()).toContain('avondmeer weggegooid');
    // of many only the first are named
    source.put(['zee', 'bos', 'duin', 'kust', 'strand'].map((name) => ({ name })));
    await s.send('mh-theme-panel', 'look-save', { file: LAKE, poor: 0, cssFrom: 'house' });
    await s.send('mh-theme-panel', 'look-remove', { id: LAKE.id, files: ['zee', 'bos', 'duin', 'kust'] });
    expect(bar()).toContain('zee, bos, en nog 2 weggegooid');
    await s.send('mh-theme-panel', 'look-save', { file: LAKE, poor: 0, cssFrom: 'house' });
    source.change.mockResolvedValue({ no: 'busy' });
    await s.send('mh-theme-panel', 'look-remove', { id: LAKE.id, files: ['strand'] });
    expect(bar()).toContain('De Homey is nog bezig. Probeer het zo nog eens.');
    // without a tick nothing is asked of the files
    source.change.mockClear();
    await s.send('mh-theme-panel', 'look-remove', { id: LAKE.id });
    expect(source.change).not.toHaveBeenCalled();
  });

  test('with #veilig after the address there are no examples', async () => {
    window.location.hash = '#veilig';
    const s = await launched(fakeFiles([{ name: 'avondmeer' }]));
    await s.open({ start: 'list' });
    expect([s.files().safe, s.cards(), deepAll(s.files(), 'mh-file-thumb').map((thumb) => (thumb as HTMLElement & { off: boolean }).off)]).toEqual([true, ['avondmeer'], [true]]);
  });

  test('the rest screen waits for files that are being added, and hears when that is done', async () => {
    const s = await launched(fakeFiles([{ name: 'avondmeer' }]));
    expect(s.inside.mayRest()).toBe(true);
    await s.open({ start: 'list' });
    expect(s.inside.mayRest()).toBe(true);
    const adding = deep(s.files(), 'mh-files-adding');
    const busy = vi.spyOn(adding as HTMLElement & { busy: boolean }, 'busy', 'get').mockReturnValue(true);
    expect(s.inside.mayRest()).toBe(false);
    busy.mockReturnValue(false);
    const drawn = draws(s.app);
    adding.dispatchEvent(new CustomEvent('files-added', { detail: { refs: [], asked: 1, failed: 0, no: null } }));
    await settle(s.app);
    expect([s.inside.mayRest(), drawn()[0]]).toEqual([true, 1]);
  });
});

describe('a theme out of a photo', () => {
  const OURS: ThemeFile = { format: 2, id: 't-00000000000000c1', name: 'Van ons', maker: '', base: 'rustig', seed: '#112233', userSeed: false, knobs: { roundness: 'square' }, app: '1.9.0', css: { version: 2, text: '::part(tile) { color: red }' } };
  async function photographed(theme: ThemeFile | null = null) {
    const s = await launch(fakeFiles([{ name: 'avondmeer' }, { name: 'strand' }]), { looksStore: createLooksStore(window.localStorage) });
    if (theme) await s.send('mh-theme-panel', 'look-save', { file: theme, poor: 0, cssFrom: 'other', takenIn: true });
    await s.theme();
    const page = () => deepAll(s.files(), 'mh-file-page')[0];
    const colours = () => deepAll(s.files(), 'mh-file-colours')[0];
    const button = (label: string) => deepAll(s.files(), 'mh-button').find((one) => ((one as HTMLElement & { label: string }).label || one.textContent!.trim()) === label)!;
    const press = async (one: HTMLElement) => { one.click(); await settle(s.app); };
    return {
      ...s, page, colours, press, button, choose: async (at: number) => press(deepAll(colours()!, 'mh-seed-picker')[0]!.shadowRoot!.querySelectorAll<HTMLElement>('[role="radio"]')[at]!),
      /** All that the look of the page is made of. */
      drawn: () => JSON.stringify([document.documentElement.getAttribute('style'), s.app.getAttribute('style'), s.ctx().box?.cssKey, s.inside.draftLook]),
      primary: () => document.documentElement.style.getPropertyValue('--c-primary'),
      fromPhoto: async () => { await press(deepAll(s.panel(), '.from-photo')[0]!); await press(deepAll(s.files(), '.card')[0]!); },
    };
  }

  test('from the theme panel it takes five taps: the button, the photo, a colour, the photo behind the page or not, and the new theme', async () => {
    const s = await photographed();
    const before = s.primary();
    await s.press(deepAll(s.panel(), '.from-photo')[0]!);
    expect([s.files().request, s.cards()]).toEqual([expect.objectContaining({ kind: null, start: 'photo' }), ['avondmeer', 'strand']]);
    await s.press(deepAll(s.files(), '.card')[0]!);
    expect([s.primary(), s.inside.draftLook]).toEqual([before, null]);
    await s.choose(1);
    expect(s.primary()).not.toBe(before);
    const tried = s.primary();
    await s.press(deep(deepAll(s.colours()!, 'mh-switch')[0]!, '[role="switch"]'));
    await s.press(s.button('Nieuw thema met deze foto'));
    const { themes, device } = s.app.state.look;
    expect([themes.at(-1), device.theme, s.inside.draftLook, s.primary()]).toEqual([expect.objectContaining({ name: 'Avondmeer', seed: '#533a7e', userSeed: false }), themes.at(-1)!.id, null, tried]);
    // the window is where it was, and says so
    expect(s.page()!.shadowRoot!.querySelector('mh-file-colours')!.shadowRoot!.textContent).toContain('Thema Avondmeer gemaakt');
  });

  test.each<[string, (s: Awaited<ReturnType<typeof photographed>>) => unknown]>([
    ['going back to the list', (s) => s.press(s.button('Terug'))],
    ['closing the window', (s) => s.press(s.button('Sluiten'))],
    ['throwing the photo away somewhere else', async (s) => { (s.ctx().files!.source as ReturnType<typeof fakeFiles>).put([{ name: 'strand' }]); await settle(s.app); }],
    ['the window that goes from under it', (s) => s.send('mh-theme-panel', 'close')],
    ['the rest screen', (s) => { s.inside.beginRest(); }],
  ])('%s gives the dashboard back precisely as it was', async (_what, leave) => {
    const s = await photographed(OURS);
    const before = s.drawn();
    await s.fromPhoto();
    expect(s.drawn()).toBe(before);
    await s.choose(0);
    const tried = s.drawn();
    expect([tried === before, s.inside.draftLook]).toEqual([false, expect.objectContaining({ base: 'rustig', seed: '#d68571', knobs: { roundness: 'square' } })]);
    expect(s.inside.draftLook).not.toHaveProperty('css');
    await leave(s);
    await settle(s.app);
    expect([s.drawn(), s.inside.draftLook]).toEqual([before, null]);
  });

  test('neither the window nor the theme panel dims what is tried out', async () => {
    const s = await photographed();
    await s.fromPhoto();
    const clear = () => [s.files(), s.panel()].map((panel) => panel.hasAttribute('trying'));
    expect(clear()).toEqual([false, false]);
    await s.choose(0);
    expect(clear()).toEqual([true, true]);
    for (const panel of [s.files(), s.panel()]) {
      const text = ((panel.constructor as unknown as { styles: { cssText: string }[] }).styles).map((sheet) => sheet.cssText).join('\n').replace(/\s+/g, ' ');
      expect(text).toContain(':host([trying]) mh-sheet { --scrim: transparent; }');
    }
    await s.press(s.button('Terug'));
    expect(clear()).toEqual([false, false]);
  });

  test('over a theme that is only half made it is not there, and that one stays, also when something is tried out over it', async () => {
    const s = await photographed();
    const half = { ...OURS, id: 't-00000000000000c9', values: { both: { 'tile-radius': '3px' } } };
    await s.send('mh-theme-panel', 'look-preview', { file: half, cssFrom: 'other' });
    const before = s.drawn();
    await s.open({ start: 'list' });
    await s.press(deepAll(s.files(), '.card')[0]!);
    expect([s.page() !== undefined, s.colours(), s.drawn()]).toEqual([true, undefined, before]);
    const inside = s.app as unknown as { draftCssFrom: string };
    await s.send('mh-files-panel', 'look-preview', { file: { ...OURS, id: 't-00000000000000c8' }, cssFrom: 'house' });
    expect([s.inside.draftLook!.id, inside.draftCssFrom]).toEqual(['t-00000000000000c8', 'house']);
    await s.send('mh-files-panel', 'look-preview', { file: null });
    expect([s.inside.draftLook, inside.draftCssFrom, s.drawn()]).toEqual([half, 'other', before]);
    // opened again without one it is there
    await s.send('mh-files-panel', 'close', { ref: null });
    await s.send('mh-theme-panel', 'look-preview', { file: null });
    await s.open({ start: 'list' });
    await s.press(deepAll(s.files(), '.card')[0]!);
    expect(s.colours()).toBeDefined();
  });

  test('it is not where something is chosen, nor with #veilig after the address', async () => {
    const s = await photographed();
    void pickFile(s.app, 'photo');
    await settle(s.app);
    expect([s.files().request?.kind, s.colours()]).toEqual(['photo', undefined]);
    window.location.hash = '#veilig';
    const safe = await photographed();
    await safe.open({ start: 'list' });
    await safe.press(deepAll(safe.files(), '.card')[0]!);
    expect([safe.page() !== undefined, safe.colours()]).toEqual([true, undefined]);
  });

  test('a photo that is only tried out is not in use', async () => {
    const s = await photographed();
    await s.fromPhoto();
    await s.choose(0);
    expect([s.inside.draftLook!.values, s.files().found]).toEqual([{ both: { 'page-photo': 'asset:avondmeer' } }, []]);
    await s.press(s.button('Nieuw thema met deze foto'));
    expect(s.files().found!.map(({ ref, use }) => [ref, use.name])).toEqual([['avondmeer', 'Avondmeer']]);
  });

  test('only the colour goes into the open theme itself where that keeps its own, with where its CSS comes from', async () => {
    const s = await photographed(OURS);
    await s.fromPhoto();
    await s.choose(1);
    await s.press(s.button('Alleen de kleur in dit thema'));
    const { themes, cssFrom, takenIn, device } = s.app.state.look;
    expect([themes.at(-1), themes.length, cssFrom, takenIn, device.theme]).toEqual([{ ...OURS, seed: '#533a7e' }, 5, { [OURS.id]: 'other' }, [OURS.id], OURS.id]);
    expect(s.inside.draftLook).toBeNull();
  });

  test('and into the choice of this device where it does not', async () => {
    const s = await photographed({ ...OURS, userSeed: true });
    await s.fromPhoto();
    await s.choose(1);
    await s.press(s.button('Alleen de kleur in dit thema'));
    const { themes, device } = s.app.state.look;
    expect([themes.at(-1)!.seed, device.seed]).toEqual(['#112233', '#533a7e']);
    expect(photoSeeds).toHaveBeenCalled();
  });
});
