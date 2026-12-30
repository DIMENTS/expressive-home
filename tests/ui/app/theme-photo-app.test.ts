// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { createLooksStore } from '../../../src/storage/looks-store';
import type { ThemeFile, ThemeValues } from '../../../src/theme/look';
import { lightMapOf, lightText } from '../../../src/theme/photo-light';
import type { MhApp } from '../../../src/ui/app/app';
import { photoGround, pictureLight } from '../../../src/ui/model/photo-ground';
import type { MhLookPicker } from '../../../src/ui/parts/look-picker';
import type { MhDashboard } from '../../../src/ui/screens/dashboard-screen';
import { loadApp, windowsSeen, type SeenWindow } from '../../helpers/app';
import { deepAll, deepText } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { fakeFiles } from '../../helpers/files';
import { board, hubLayout, overview, ownSection } from '../../helpers/layout';
import { drawn, eveningLake, whiteBeach, type Picture } from '../../helpers/light-photos';
import '../../helpers/quick-style';

// The photo of a theme in the whole app: which one lies behind which dashboard, and what somebody who chooses a theme sees and is asked.

/** Opened before and closed again: what these tests ask of them, they ask of a closed window. */
const SEEN: readonly SeenWindow[] = ['mh-theme-panel', 'mh-board-look-panel'];
beforeAll(loadApp, 60_000);
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  // a photo is on its way until the test says what came of it
  vi.spyOn(HTMLImageElement.prototype, 'decode').mockReturnValue(new Promise(() => {}));
  window.localStorage.clear();
});
afterEach(() => { document.body.replaceChildren(); document.adoptedStyleSheets = []; window.location.hash = ''; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const settle = async (app: MhApp) => { for (let i = 0; i < 5; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };
const textOf = (picture: Picture): string => { const { pixels, width, height } = drawn(picture); return lightText(lightMapOf(pixels, width, height)); };
const LIGHT = { avondmeer: textOf(eveningLake), strand: textOf(whiteBeach) };
const house = () => fakeFiles([{ name: 'avondmeer' }, { name: 'strand' }], {}, LIGHT);

const theme = (id: string, values: ThemeValues): ThemeFile => ({ format: 2, id: `t-00000000000000${id}`, name: id, maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0', values });
const LAKE = theme('a1', { both: { 'page-photo': 'asset:avondmeer' } });
const BEACH = theme('b2', { both: { 'page-photo': 'asset:strand' }, dark: { 'page-photo': 'asset:avondmeer', 'page-veil': '40%' } });

async function launch(files = house(), themes: ThemeFile[] = [LAKE, BEACH]) {
  const hub = fakeHub();
  const configStore = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  configStore.stored().layouts = { [HOMEY_ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a')])]) };
  const app = document.createElement('mh-app') as MhApp;
  windowsSeen(app, ...SEEN);
  app.environment = {
    configStore, createRealClient: () => hub, createDemoClient: () => hub, looksStore: createLooksStore(window.localStorage),
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'], files,
  };
  document.body.append(app);
  await settle(app);
  const send = async (selector: string, type: string, detail: unknown = null): Promise<void> => {
    app.shadowRoot!.querySelector(selector)!.dispatchEvent(new CustomEvent(type, { detail }));
    await settle(app);
  };
  for (const file of themes) await send('mh-theme-panel', 'look-save', { file, poor: 0, cssFrom: 'house' });
  const dashboard = () => app.shadowRoot!.querySelector<MhDashboard>('mh-dashboard')!;
  return {
    app, send, files, dashboard, photo: () => dashboard().photo,
    choose: (change: object) => send('mh-theme-panel', 'look-choose', { target: 'device', ...change }),
    open: (to: string) => send('mh-dashboard', 'navigate', { to: `board:${to}` }),
  };
}

test('the photo of the theme that is shown lies behind the page, in light and in dark that of each; without one nothing does', async () => {
  const s = await launch();
  expect(s.photo()).toEqual({ file: 'asset:strand', focus: [50, 50], from: 'theme' });
  expect(deepAll(s.app, 'mh-backdrop')).toHaveLength(1);
  await s.choose({ mode: 'dark' });
  expect(s.photo()).toEqual({ file: 'asset:avondmeer', focus: [50, 50], veil: 40, from: 'theme' });
  await s.choose({ theme: LAKE.id });
  expect(s.photo()).toEqual({ file: 'asset:avondmeer', focus: [50, 50], from: 'theme' });
  await s.choose({ theme: 'glas' });
  expect([s.photo(), deepAll(s.app, 'mh-backdrop')]).toEqual([null, []]);
});

test('high contrast and the safe look have no photo', async () => {
  const s = await launch();
  await s.send('mh-theme-panel', 'device-look', { helder: true });
  expect([s.photo(), deepAll(s.app, 'mh-backdrop')]).toEqual([null, []]);
  await s.send('mh-theme-panel', 'device-look', { helder: false });
  expect(s.photo()?.file).toBe('asset:strand');
  s.app.remove();
  window.location.hash = '#veilig';
  const safe = await launch();
  expect([safe.photo(), deepAll(safe.app, 'mh-backdrop'), deepAll(safe.app, 'mh-photo')]).toEqual([null, [], []]);
});

test('a dashboard with a theme of its own has the photo of that one, and never two at a time', async () => {
  const s = await launch();
  (s.app as unknown as { controller: { setBoardTheme(id: string, theme: string): void } }).controller.setBoardTheme('d-1', LAKE.id);
  const seen: (string | undefined)[] = [];
  for (const to of ['d-1', 'overview', 'd-1']) {
    await s.open(to);
    seen.push(s.photo()?.file);
    expect(deepAll(s.app, 'mh-photo')).toHaveLength(1);
  }
  expect(seen).toEqual(['asset:avondmeer', 'asset:strand', 'asset:avondmeer']);
});

test('what is tried out in the theme panel is seen at once, and what was there comes back', async () => {
  const s = await launch();
  await s.send('mh-dashboard', 'navigate', { to: 'theme' });
  await s.send('mh-theme-panel', 'look-preview', { file: { ...LAKE, id: 't-00000000000000c3', values: { both: { 'page-photo': 'asset:avondmeer', 'page-veil': '15%' } } }, cssFrom: 'house' });
  expect(s.photo()).toEqual({ file: 'asset:avondmeer', focus: [50, 50], veil: 15, from: 'theme' });
  await s.send('mh-theme-panel', 'look-preview', { file: null });
  expect(s.photo()).toEqual({ file: 'asset:strand', focus: [50, 50], from: 'theme' });
});

test('the photo is the same object as long as nothing of it changed, so nothing is drawn again for it', async () => {
  const s = await launch();
  const before = s.photo();
  expect(before).not.toBeNull();
  s.app.requestUpdate();
  await settle(s.app);
  expect(s.photo()).toBe(before);
});

test('the cards to choose a theme from have the photos of the themes, for the house and for one dashboard, only while they are seen', async () => {
  const files = house();
  const s = await launch(files);
  // of the theme that is shown only the photo of the page itself was asked for
  const asked = () => new Set(files.address.mock.calls.map(([id, size]) => `${files.view().files.find((file) => file.id === id)!.name} ${size}`));
  expect([[...asked()].sort(), files.light.mock.calls.length, deepAll(s.app, 'mh-backdrop').length]).toEqual([['avondmeer whole', 'strand whole'], 2, 1]);
  await s.send('mh-dashboard', 'navigate', { to: 'theme' });
  const photosIn = (picker: MhLookPicker): (string | null)[] => [...picker.shadowRoot!.querySelectorAll('.preview')].map((card) => card.querySelector('mh-backdrop')?.photo?.src ?? null);
  const small = (name: string): string => s.dashboard().ctx.files!.find(`asset:${name}`, 'photo')!.address('small')!;
  const themes = deepAll(s.app.shadowRoot!.querySelector('mh-theme-panel')!, 'mh-look-picker')[0] as MhLookPicker;
  // the four that are always there, and the sky to begin with
  expect(photosIn(themes)).toEqual([null, null, null, null, null, small('avondmeer'), small('strand')]);
  await s.send('mh-theme-panel', 'close');
  expect(photosIn(themes)).toEqual([null, null, null, null, null, null, null]);
  const own = s.app.shadowRoot!.querySelector('mh-board-look-panel')!;
  Object.assign(own, { open: true, theme: LAKE.id });
  await own.updateComplete;
  await settle(s.app);
  expect(photosIn(deepAll(own, 'mh-look-picker')[0] as MhLookPicker)).toEqual([null, null, null, null, small('avondmeer'), small('strand')]);
});

// ----- what is measured of the texts on it -----

const CLEAR = { version: 2, text: '::part(tile-backdrop kind-light) { background: #11223344 }' };
const KEY = 'comfortable light 2x1';
const boxOf = (s: { dashboard(): MhDashboard }) => s.dashboard().ctx.box!;
/** A light on this dashboard says that nobody can read it; the app hears that in the next picture. */
const cannotRead = async (s: { app: MhApp; dashboard(): MhDashboard }): Promise<void> => {
  const box = boxOf(s);
  box.report(`${box.cssKey} ${KEY}`, 'light', 'unreadable');
  await new Promise((next) => requestAnimationFrame(next));
  await settle(s.app);
};
const plainKinds = (s: { dashboard(): MhDashboard }): number => boxOf(s).fell.size;

test('a kind of tile that cannot be read on a photo is plain there, and nowhere else: not under another veil, without the photo, or on a dashboard without one', async () => {
  const pictured: ThemeFile = { ...theme('d4', { both: { 'page-photo': 'asset:avondmeer', 'page-veil': '5%' } }), css: CLEAR };
  const bare: ThemeFile = { ...theme('e5', {}), css: CLEAR };
  const s = await launch(house(), [bare, pictured]);
  (s.app as unknown as { controller: { setBoardTheme(id: string, theme: string): void } }).controller.setBoardTheme('d-1', bare.id);
  await settle(s.app);
  expect([boxOf(s).free.tile, plainKinds(s)]).toEqual([['light'], 0]);
  await cannotRead(s);
  expect(plainKinds(s)).toBe(1);
  // the dashboard without a photo keeps its own tiles, and the one with it stays plain
  await s.open('d-1');
  expect([boxOf(s).free.tile, plainKinds(s)]).toEqual([['light'], 0]);
  await s.open('overview');
  expect(plainKinds(s)).toBe(1);
  // the same theme in a house that lost the photo, or where nobody knows how light it is
  const { files } = s;
  files.put([{ name: 'strand' }]);
  await settle(s.app);
  expect([s.photo()?.file, deepAll(s.app, 'mh-photo').length, plainKinds(s)]).toEqual(['asset:avondmeer', 0, 0]);
  files.put([{ name: 'avondmeer', id: '000000000000000000000000000000ff' }]);
  await settle(s.app);
  expect([deepAll(s.app, 'mh-photo').length, plainKinds(s)]).toEqual([1, 0]);
  files.put([{ name: 'avondmeer' }, { name: 'strand' }]);
  await settle(s.app);
  expect(plainKinds(s)).toBe(1);
  // the veil is measured again, or the photo goes: the same tiles are free at once
  const change = (values: ThemeValues) => s.send('mh-theme-panel', 'look-save', { file: { ...pictured, values }, poor: 0, cssFrom: 'house' });
  await change({ both: { 'page-photo': 'asset:avondmeer' } });
  expect(plainKinds(s)).toBe(0);
  await change({ both: { 'page-photo': 'asset:avondmeer', 'page-veil': '5%' } });
  expect(plainKinds(s)).toBe(1);
  await change({});
  expect(plainKinds(s)).toBe(0);
});

test('a photo that cannot be shown is not asked for without end where a kind of tile is plain on it, only when there is something new to say of the files', async () => {
  const pictured: ThemeFile = { ...theme('d4', { both: { 'page-photo': 'asset:avondmeer', 'page-veil': '5%' } }), css: CLEAR };
  const s = await launch(house(), [pictured]);
  await cannotRead(s);
  expect(plainKinds(s)).toBe(1);
  s.app.remove();
  let tries = 0;
  // no more than so many can fail, or this would never end
  vi.mocked(HTMLImageElement.prototype.decode).mockImplementation(() => { tries += 1; return tries > 40 ? new Promise(() => {}) : Promise.reject(new Error('no picture')); });
  const again = await launch(house(), []);
  await again.choose({ theme: pictured.id });
  await settle(again.app);
  // once for the page, and once more as the hub comes in
  expect([tries, plainKinds(again), photoGround()]).toEqual([2, 0, '']);
  // another drawing of the page asks for nothing, other files do
  again.app.requestUpdate();
  await settle(again.app);
  expect(tries).toBe(2);
  again.files.say({});
  await settle(again.app);
  expect([tries, plainKinds(again)]).toEqual([3, 0]);
  vi.mocked(HTMLImageElement.prototype.decode).mockResolvedValue(undefined);
  again.files.say({});
  await settle(again.app);
  expect([plainKinds(again), deepAll(again.app, '.veil')[0]!.hasAttribute('hidden')]).toEqual([1, false]);
});

test('after a reload the same photo under the same veil is known at once', async () => {
  const pictured: ThemeFile = { ...theme('d4', { both: { 'page-photo': 'asset:avondmeer', 'page-veil': '5%' } }), css: CLEAR };
  const s = await launch(house(), [pictured]);
  const colours = () => (s.app as unknown as { colours: string }).colours;
  const before = colours();
  await cannotRead(s);
  s.app.remove();
  const again = await launch(house(), []);
  await again.choose({ theme: pictured.id });
  expect([(again.app as unknown as { colours: string }).colours, plainKinds(again)]).toEqual([before, 1]);
});

test('a file that own CSS names lies at an address of which it is known how light it is, for as long as it is named', async () => {
  const own: ThemeFile = { ...theme('f6', {}), css: { version: 2, text: '::part(page-backdrop) { background-image: url("asset:strand") }' } };
  const files = house();
  const s = await launch(files, [LAKE, own]);
  const address = new URL(files.address(files.view().files[1]!.id)!, document.baseURI).href;
  expect(pictureLight(address)).toEqual(lightMapOf(...(() => { const { pixels, width, height } = drawn(whiteBeach); return [pixels, width, height] as const; })()));
  expect(photoGround()).not.toBe('');
  await s.choose({ theme: 'rustig' });
  expect([pictureLight(address), photoGround()]).toEqual([null, '']);
  await s.choose({ theme: own.id });
  expect(photoGround()).not.toBe('');
  s.app.remove();
  expect([pictureLight(address), photoGround()]).toEqual([null, '']);
});

test('a theme without own CSS asks nobody to measure, whatever lies behind it', async () => {
  const s = await launch();
  expect([photoGround() === '', (s.app as unknown as { colours: string }).colours]).toEqual([false, '']);
});

test('the whole house gets a theme whose veil is too weak only after a question, in which that is one place', async () => {
  const weak = theme('c7', { both: { 'page-photo': 'asset:avondmeer', 'page-veil': '5%' } });
  const s = await launch(house(), [LAKE, weak]);
  await s.send('mh-dashboard', 'navigate', { to: 'theme' });
  const asked = () => deepText(s.app.shadowRoot!.querySelector('mh-dialog.confirm')!);
  await s.choose({ target: 'house', theme: LAKE.id });
  expect(asked()).not.toContain('slecht te lezen');
  await s.choose({ target: 'house', theme: weak.id });
  expect(asked()).toContain('Op 1 plek slecht te lezen. Toch voor het hele huis gebruiken?');
});

test('how light a photo is that did not come the first time, is asked for again when something changed in the files', async () => {
  const weak = theme('c7', { both: { 'page-photo': 'asset:avondmeer', 'page-veil': '5%' } });
  const own: ThemeFile = { ...theme('f6', {}), css: { version: 2, text: '::part(page-backdrop) { background-image: url("asset:strand") }' } };
  const files = house();
  files.light.mockRejectedValue(new Error('the hub is away'));
  const s = await launch(files, [weak, own]);
  await s.send('mh-dashboard', 'navigate', { to: 'theme' });
  expect(photoGround()).toBe('');
  const asked = () => deepText(s.app.shadowRoot!.querySelector('mh-dialog.confirm')!);
  files.light.mockReset();
  files.light.mockImplementation(async (id) => LIGHT[files.view().files.find((file) => file.id === id)!.name as keyof typeof LIGHT]);
  files.say({});
  await settle(s.app);
  expect(photoGround()).not.toBe('');
  await s.choose({ target: 'house', theme: weak.id });
  expect(asked()).toContain('Op 1 plek slecht te lezen.');
});
