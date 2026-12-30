// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { NO_ROOM } from '../../../src/dashboard/types';
import type { FileSource } from '../../../src/files/source';
import { usesOf } from '../../../src/files/uses';
import { toSnapshot } from '../../../src/homey/map';
import type { LayoutEdit } from '../../../src/layout/edit';
import { writeLayoutFile } from '../../../src/layout/file';
import { photosIn } from '../../../src/layout/photos';
import { OVERVIEW_ID, roomBoardId, ROOMS_ID, type HubLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import { createDefaultConfig } from '../../../src/storage/config';
import { createLooksStore } from '../../../src/storage/looks-store';
import { BUILT_IN, type ThemeFile, type ThemeValues } from '../../../src/theme/look';
import { lightMapOf, lightText, type LightMap } from '../../../src/theme/photo-light';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import { overPhoto, styleOf } from '../../../src/theme/styles';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import { REBUILD_QUIET_MS, type AppState } from '../../../src/ui/app/controller';
import { coloursOn, veilUnder } from '../../../src/ui/model/backdrop-view';
import { photoGround } from '../../../src/ui/model/photo-ground';
import type { MhBackdropPanel } from '../../../src/ui/panels/backdrop-panel';
import type { MhFilesAdding } from '../../../src/ui/panels/files-adding';
import type { MhFilesPanel } from '../../../src/ui/panels/files-panel';
import type { MhSettingsPanel } from '../../../src/ui/panels/settings-panel';
import type { MhThemePanel } from '../../../src/ui/panels/theme-panel';
import type { MhWallPanel } from '../../../src/ui/panels/wall-panel';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { MhDashboard } from '../../../src/ui/screens/dashboard-screen';
import type { MhRoomCard } from '../../../src/ui/screens/room-card';
import type { MhRooms } from '../../../src/ui/screens/rooms-screen';
import { defaultWall, type WallSettings } from '../../../src/wall/settings';
import { loadApp, windowsSeen, type SeenWindow } from '../../helpers/app';
import { deepAll, deepText, renderedText } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { changing, fakeFiles } from '../../helpers/files';
import { board, hubLayout, overview, ownSection, sensorTile } from '../../helpers/layout';
import { drawn, eveningLake, whiteBeach, type Picture } from '../../helpers/light-photos';
import { album, backdrop, roomPhoto } from '../../helpers/photos';
import '../../helpers/quick-style';
import '../../helpers/shadow-focus';

// The photos somebody chooses on a dashboard, in the whole app: from the windows they are chosen in to what lies behind the page.

/** What the browser says of the screen: the window is as narrow as a phone, and a finger is the main pointer. */
const sees = { narrow: false, finger: false };
const listeners = new Set<() => void>();
/** Opened before and closed again: what these tests ask of them, they ask of a closed window. */
const SEEN: readonly SeenWindow[] = ['mh-theme-panel', 'mh-backdrop-panel', 'mh-files-panel', 'mh-board-look-panel', 'mh-settings-panel', 'mh-tile-panel', 'mh-wall-panel'];
beforeAll(loadApp, 60_000);
beforeEach(() => {
  Object.assign(sees, { narrow: false, finger: false });
  listeners.clear();
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    get matches() { return query === '(width < 600px)' ? sees.narrow : query === '(pointer: coarse)' && sees.finger; },
    addEventListener: (_type: string, listener: () => void) => { if (query === '(width < 600px)') listeners.add(listener); },
    removeEventListener: (_type: string, listener: () => void) => { listeners.delete(listener); },
  }));
  vi.stubGlobal('scrollTo', vi.fn());
  // a photo is on its way until the test says what came of it
  vi.spyOn(HTMLImageElement.prototype, 'decode').mockReturnValue(new Promise(() => {}));
  window.localStorage.clear();
});
afterEach(() => { document.body.replaceChildren(); document.adoptedStyleSheets = []; window.location.hash = ''; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const settle = async (app: MhApp) => { for (let i = 0; i < 6; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };
const mapOf = (picture: Picture): LightMap => { const { pixels, width, height } = drawn(picture); return lightMapOf(pixels, width, height); };
const LAKE = mapOf(eveningLake);
const LIGHT = { avondmeer: lightText(LAKE), strand: lightText(mapOf(whiteBeach)), tuin: lightText(LAKE) };
const photos = () => fakeFiles([{ name: 'avondmeer' }, { name: 'strand' }, { name: 'tuin' }], {}, LIGHT);
const theme = (id: string, values: ThemeValues, more: Partial<ThemeFile> = {}): ThemeFile => ({ format: 2, id: `t-00000000000000${id}`, name: id, maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0', values, ...more });

const house = (more: Partial<HubLayout> = {}): HubLayout => hubLayout([
  overview(null),
  board('d-1', [ownSection('own:a', [sensorTile('t-1', 'garden-outside')], { name: 'Verlichting' }), ownSection('own:b')], { name: 'Woonkamer' }),
  board('d-2', [ownSection('own:c')], { name: 'Boven' }),
], more);

interface Options { layout?: HubLayout; files?: FileSource; themes?: ThemeFile[]; role?: 'use' | 'edit'; wall?: Partial<WallSettings>; to?: string; more?: Record<string, HubLayout> }

async function launch({ layout = house(), files = photos(), themes = [], role, wall, to = 'd-1', more = {} }: Options = {}) {
  const hub = fakeHub({ ...toSnapshot(houseRaw('nl')), homeyId: HOMEY_ID, scopes: ['homey'] });
  const configStore = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  configStore.stored().layouts = { ...more, [HOMEY_ID]: layout };
  if (wall) configStore.stored().wall = { ...defaultWall(), ...wall };
  const app = document.createElement('mh-app') as MhApp;
  windowsSeen(app, ...SEEN);
  app.environment = {
    configStore, createRealClient: () => hub, createDemoClient: () => hub, looksStore: createLooksStore(window.localStorage),
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms === REBUILD_QUIET_MS ? 0 : ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'], files,
    ...(role ? { served: {
      pair: async () => 'ok', mayArrange: () => role !== 'use', knownRole: () => role, onConflict: () => {}, onUnsaved: () => {}, onNight: () => {}, onNewBuild: () => {},
      settled: () => true, reload: () => {}, scanned: () => null, onScanned: () => {}, kind: () => 'phone', canViewCameras: () => true, onCameras: () => () => {},
      wall: { set: () => {}, onAction: () => {}, tryOff: async () => null, onName: () => {} },
    } as AppEnvironment['served'] } : {}),
  };
  document.body.append(app);
  await settle(app);
  const inside = app as unknown as { state: AppState; controller: { edit(edit: LayoutEdit): boolean; setBoardTheme(id: string, theme: string | null): void; setEditing(on: boolean): void; setRoomsOpen(as: 'page' | 'popup'): void }; beginRest(): void };
  const one = <E extends HTMLElement>(selector: string) => app.shadowRoot!.querySelector<E>(selector)!;
  const say = async (selector: string, type: string, detail: unknown = null): Promise<void> => {
    one(selector).dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
    await settle(app);
  };
  for (const file of themes) await say('mh-theme-panel', 'look-save', { file, poor: 0, cssFrom: 'house' });
  const dashboard = () => one<MhDashboard>('mh-dashboard');
  const sheet = () => one<MhBackdropPanel>('mh-backdrop-panel');
  const press = async (root: Element, label: string): Promise<void> => {
    (deepAll(root, 'mh-button').find((button) => button.textContent!.trim() === label || (button as HTMLElement & { label?: string }).label === label) as HTMLElement).click();
    await settle(app);
  };
  const result = {
    app, hub, files, one, say, dashboard, sheet, press, inside, photo: () => dashboard().photo,
    layout: () => inside.state.layout, boards: () => inside.state.layout.dashboards, own: (id: string) => inside.state.layout.dashboards.find((d) => d.id === id)?.backdrop,
    open: (id: string) => say('mh-dashboard', 'navigate', { to: `board:${id}` }),
    edit: async (change: LayoutEdit) => { inside.controller.edit(change); await settle(app); },
    arrange: async (on: boolean) => { inside.controller.setEditing(on); await settle(app); },
    /** The window for the photo behind the dashboard that is open, or behind one of its sections. */
    ask: (sectionId?: string) => say('mh-dashboard', 'open-backdrop', sectionId === undefined ? { kind: 'board' } : { kind: 'section', sectionId }),
    change: (detail: object) => say('mh-backdrop-panel', 'backdrop-change', { scope: 'board', ...detail }),
    /** One of the photos of the house, out of the window with the files. */
    pick: async (ref: string | null) => { await say('mh-files-panel', 'close', { ref }); },
    message: () => deepText(one('mh-snackbar')).replace(/\s+/g, ' '),
    turn: async (narrow: boolean) => { sees.narrow = narrow; for (const listener of [...listeners]) listener(); await settle(app); },
  };
  if (to !== OVERVIEW_ID) await result.open(to);
  return result;
}
type App = Awaited<ReturnType<typeof launch>>;
const about = (s: App) => s.sheet().subject;
const opened = (s: App) => [s.app.panel, s.app.boardLook, about(s) !== null];

describe('the photo behind a dashboard', () => {
  test('it is chosen from the look of the dashboard: the photo, its veil, what stays in view and the phone are in the layout, and the theme stays as it is', async () => {
    const s = await launch({ themes: [theme('a1', { both: { 'page-veil': '20%' } })] });
    const before = JSON.stringify([s.inside.state.look, { ...window.localStorage }]);
    await s.say('mh-dashboard', 'board-action', { id: 'look' });
    expect(opened(s)).toEqual(['none', true, false]);
    await s.press(s.one('mh-board-look-panel'), 'Achtergrond wijzigen');
    // one page at a time
    expect([opened(s), about(s), s.sheet().backdrop, s.sheet().scope]).toEqual([['none', false, true], { kind: 'board', name: 'Woonkamer' }, null, 'board']);
    await s.press(s.sheet(), 'Foto kiezen');
    await s.pick('asset:avondmeer');
    expect([s.own('d-1'), s.photo(), about(s) !== null]).toEqual([backdrop('avondmeer'), { file: 'asset:avondmeer', focus: [50, 50], from: 'layout' }, true]);
    for (const veil of [40, 60, 70]) await s.change({ backdrop: backdrop('avondmeer', { veil }), typing: 'veil' });
    await s.change({ backdrop: backdrop('avondmeer', { veil: 70, focus: [10, 90] }), typing: 'focus' });
    await s.change({ backdrop: backdrop('avondmeer', { veil: 70, focus: [10, 90], phone: false }) });
    expect([s.own('d-1'), s.photo()]).toEqual([backdrop('avondmeer', { veil: 70, focus: [10, 90], phone: false }), { file: 'asset:avondmeer', focus: [10, 90], veil: 70, from: 'layout' }]);
    expect(JSON.stringify([s.inside.state.look, { ...window.localStorage }])).toBe(before);
    // the switch, the point and the whole way of the slider are a step each
    for (const was of [backdrop('avondmeer', { veil: 70, focus: [10, 90] }), backdrop('avondmeer', { veil: 70 }), backdrop('avondmeer'), undefined]) {
      await s.say('mh-dashboard', 'undo');
      expect(s.own('d-1')).toEqual(was);
    }
  });

  test('the look of the dashboard says which photo there is, and its button goes on with that one', async () => {
    const s = await launch({ layout: house({ backdrop: backdrop('strand') }) });
    expect(s.one<HTMLElement & { backdrop: string | null }>('mh-board-look-panel').backdrop).toBe('asset:strand');
    await s.ask();
    expect([s.sheet().backdrop, s.sheet().scope, s.sheet().house]).toEqual([backdrop('strand'), 'all', backdrop('strand')]);
  });

  test('in a window that became narrow the look of the dashboard still says which one, without the way there', async () => {
    const s = await launch({ layout: house({ backdrop: backdrop('strand') }) });
    await s.say('mh-dashboard', 'board-action', { id: 'look' });
    const ways = () => deepAll(s.one('mh-board-look-panel'), 'mh-button').filter((button) => (button as HTMLElement & { label?: string }).label === 'Achtergrond wijzigen').length;
    expect(ways()).toBe(1);
    await s.turn(true);
    expect([s.app.boardLook, renderedText(s.one('mh-board-look-panel')).includes('strand'), ways()]).toEqual([true, true, 0]);
    await s.turn(false);
    expect(ways()).toBe(1);
  });

  test('an Overzicht that fills itself goes on doing that', async () => {
    const s = await launch({ to: OVERVIEW_ID });
    await s.ask();
    await s.change({ backdrop: backdrop('avondmeer') });
    expect([s.own(OVERVIEW_ID), s.boards()[0]!.sections]).toEqual([backdrop('avondmeer'), null]);
  });

  test('one for all of them takes the place of its own, is behind the others and Kamers, and back gives the house what it had', async () => {
    const s = await launch({ layout: house({ backdrop: backdrop('strand') }) });
    await s.edit({ type: 'set-backdrop', dashboardId: 'd-1', backdrop: backdrop('avondmeer') });
    await s.ask();
    expect([s.sheet().scope, s.sheet().house]).toEqual(['board', backdrop('strand')]);
    await s.change({ backdrop: backdrop('avondmeer'), scope: 'all' });
    expect([s.own('d-1'), s.layout().backdrop, s.sheet().scope]).toEqual([undefined, backdrop('avondmeer'), 'all']);
    await s.change({ backdrop: backdrop('avondmeer'), scope: 'board', house: backdrop('strand') });
    expect([s.own('d-1'), s.layout().backdrop, s.sheet().scope]).toEqual([backdrop('avondmeer'), backdrop('strand'), 'board']);
    for (const id of ['d-2', ROOMS_ID]) {
      await s.open(id);
      expect(s.photo()?.file).toBe('asset:strand');
    }
  });

  test('a photo that is taken away is said to be, and Ongedaan maken puts it back as it was', async () => {
    const own = backdrop('avondmeer', { veil: 55, focus: [10, 90] });
    const s = await launch({ layout: house({ backdrop: backdrop('strand') }) });
    await s.edit({ type: 'set-backdrop', dashboardId: 'd-1', backdrop: own });
    await s.ask();
    await s.press(s.sheet(), 'Foto weghalen');
    expect([s.own('d-1'), s.message().includes('Foto weggehaald.'), s.photo()?.file]).toEqual([undefined, true, 'asset:strand']);
    await s.press(s.one('mh-snackbar'), 'Ongedaan maken');
    expect([s.own('d-1'), s.photo()?.file]).toEqual([own, 'asset:avondmeer']);
    // nothing that goes on is told as that
    await s.edit({ type: 'set-backdrop', dashboardId: 'd-1', backdrop: null });
    await s.change({ backdrop: null, scope: 'all' });
    expect([s.layout().backdrop, s.message().includes('Foto weggehaald.')]).toEqual([undefined, true]);
  });

  test('it can be put back from the window as well, for as long as that is the last that was done', async () => {
    const own = backdrop('avondmeer', { veil: 55, focus: [10, 90] });
    const s = await launch();
    const back = () => deepAll(s.sheet(), 'mh-button').some((button) => button.textContent!.trim() === 'Ongedaan maken');
    await s.edit({ type: 'set-backdrop', dashboardId: 'd-1', backdrop: own });
    await s.ask();
    expect(back()).toBe(false);
    await s.press(s.sheet(), 'Foto weghalen');
    expect([s.own('d-1'), back()]).toEqual([undefined, true]);
    await s.press(s.sheet(), 'Ongedaan maken');
    expect([s.own('d-1'), back(), about(s) !== null, s.one<HTMLElement & { open: boolean }>('mh-snackbar').open]).toEqual([own, false, true, false]);
    // the focus stays in the window
    expect((deepActiveElement()!.getRootNode() as ShadowRoot).host.textContent!.trim()).toBe('Andere');
    // something else came after it, or it is another window by now
    await s.press(s.sheet(), 'Foto weghalen');
    await s.edit({ type: 'set-tile', dashboardId: 'd-1', tileId: 't-1', patch: { photo: 'asset:tuin' } });
    expect(back()).toBe(false);
    await s.edit({ type: 'set-backdrop', dashboardId: 'd-1', backdrop: own });
    await s.press(s.sheet(), 'Foto weghalen');
    await s.arrange(true);
    expect(back()).toBe(true);
    await s.ask('own:a');
    expect([about(s), back()]).toEqual([{ kind: 'section', name: 'Verlichting' }, false]);
  });

  test('also where the photo of all dashboards took its place in the window', async () => {
    const own = backdrop('avondmeer', { veil: 55 });
    const s = await launch({ layout: house({ backdrop: backdrop('strand') }) });
    const back = () => deepAll(s.sheet(), 'mh-button').filter((button) => button.textContent!.trim() === 'Ongedaan maken').length;
    await s.edit({ type: 'set-backdrop', dashboardId: 'd-1', backdrop: own });
    await s.ask();
    expect(back()).toBe(0);
    await s.press(s.sheet(), 'Foto weghalen');
    expect([s.own('d-1'), s.sheet().scope, back()]).toEqual([undefined, 'all', 1]);
    await s.press(s.sheet(), 'Ongedaan maken');
    expect([s.own('d-1'), s.layout().backdrop, s.sheet().scope, back()]).toEqual([own, backdrop('strand'), 'board', 0]);
    expect((deepActiveElement()!.getRootNode() as ShadowRoot).host.textContent!.trim()).toBe('Andere');
  });

  test('a photo the house does not have, or not for a phone, leaves the place to the one after it, and to that of the theme', async () => {
    const files = photos();
    const s = await launch({ files, layout: house({ backdrop: backdrop('strand', { phone: false }) }), themes: [theme('b2', { both: { 'page-photo': 'asset:tuin' } })] });
    await s.edit({ type: 'set-backdrop', dashboardId: 'd-1', backdrop: backdrop('weg') });
    expect(s.photo()).toEqual({ file: 'asset:strand', focus: [50, 50], from: 'layout' });
    await s.turn(true);
    expect(s.photo()).toEqual({ file: 'asset:tuin', focus: [50, 50], from: 'theme' });
    await s.turn(false);
    files.put([{ name: 'tuin' }]);
    await settle(s.app);
    expect(s.photo()?.from).toBe('theme');
  });

  test('with the safe look there is no photo at all', async () => {
    window.location.hash = '#veilig';
    const s = await launch({ layout: house({ backdrop: backdrop('strand') }), themes: [theme('b2', { both: { 'page-photo': 'asset:tuin' } })] });
    await s.edit({ type: 'set-backdrop', dashboardId: 'd-1', backdrop: backdrop('avondmeer') });
    await s.edit({ type: 'set-section-backdrop', dashboardId: 'd-1', sectionId: 'own:a', backdrop: backdrop('tuin') });
    expect([s.photo(), deepAll(s.app, 'mh-backdrop'), deepAll(s.app, 'mh-photo')]).toEqual([null, [], []]);
  });
});

describe('what is measured', () => {
  // as a style is drawn over a photo, which Glass is in another way
  const weakest = (file: ThemeFile, mode: 'light' | 'dark', under: 'page' | 'section', seed: string | null = null) => veilUnder(LAKE, coloursOn(overPhoto(styleOf(file)), rustigExpressive.color.defaultSeed, mode, seed), under);
  const glas = BUILT_IN.find(({ id }) => id === 'glas')!;
  const rustig = BUILT_IN.find(({ id }) => id === 'rustig')!;

  test('in light and in dark where both can come, and in the theme of this dashboard itself', async () => {
    const s = await launch();
    await s.edit({ type: 'set-backdrop', dashboardId: 'd-1', backdrop: backdrop('avondmeer') });
    await s.ask();
    expect(s.sheet().measured).toEqual({ light: weakest(rustig, 'light', 'page'), dark: weakest(rustig, 'dark', 'page') });
    s.inside.controller.setBoardTheme('d-1', 'glas');
    await settle(s.app);
    expect(s.sheet().measured).toEqual({ light: weakest(glas, 'light', 'page'), dark: weakest(glas, 'dark', 'page') });
    expect(s.sheet().measured).not.toEqual({ light: weakest(rustig, 'light', 'page'), dark: weakest(rustig, 'dark', 'page') });
    await s.say('mh-theme-panel', 'look-choose', { target: 'device', mode: 'dark' });
    expect([s.sheet().measured, s.sheet().mode]).toEqual([{ dark: weakest(glas, 'dark', 'page') }, 'dark']);
  });

  test('behind a section in the colours of that section', async () => {
    const s = await launch();
    await s.arrange(true);
    await s.say('mh-dashboard', 'section-seed', { sectionId: 'own:a', seed: '#a6422a' });
    await s.ask('own:a');
    await s.change({ backdrop: backdrop('avondmeer') });
    expect(s.sheet().measured).toEqual({ light: weakest(rustig, 'light', 'section', '#a6422a'), dark: weakest(rustig, 'dark', 'section', '#a6422a') });
  });

  test('a tile that was made plain on a veil that is too weak is free again once the veil is measured, and once the photo is gone', async () => {
    const clear = theme('d4', {}, { css: { version: 2, text: '::part(tile-backdrop kind-light) { background: #11223344 }' } });
    const s = await launch({ themes: [clear] });
    await s.ask();
    await s.change({ backdrop: backdrop('avondmeer', { veil: 5 }) });
    const box = () => s.dashboard().ctx.box!;
    const cannotRead = async (): Promise<void> => {
      box().report(`${box().cssKey} comfortable light 2x1`, 'light', 'unreadable');
      await new Promise((next) => requestAnimationFrame(next));
      await settle(s.app);
    };
    expect([photoGround() === '', box().free.tile, box().fell.size]).toEqual([false, ['light'], 0]);
    await cannotRead();
    expect(box().fell.size).toBe(1);
    await s.press(s.sheet(), 'Leesbaar maken');
    expect([s.own('d-1'), box().fell.size]).toEqual([backdrop('avondmeer'), 0]);
    await s.change({ backdrop: backdrop('avondmeer', { veil: 5 }) });
    expect(box().fell.size).toBe(1);
    await s.press(s.sheet(), 'Foto weghalen');
    expect([photoGround(), box().fell.size]).toEqual(['', 0]);
  });
});

describe('the photo behind a section', () => {
  test('it comes from the menu of the section, and is in the layout of that section', async () => {
    const s = await launch();
    await s.arrange(true);
    await s.ask('own:a');
    expect([about(s), s.sheet().scope]).toEqual([{ kind: 'section', name: 'Verlichting' }, 'board']);
    await s.press(s.sheet(), 'Foto kiezen');
    await s.pick('asset:tuin');
    const section = () => s.boards()[1]!.sections!.find(({ id }) => id === 'own:a')!;
    expect([section().backdrop, s.sheet().backdrop, s.own('d-1')]).toEqual([backdrop('tuin'), backdrop('tuin'), undefined]);
    await s.press(s.sheet(), 'Foto weghalen');
    expect([section().backdrop, s.message().includes('Foto weggehaald.')]).toEqual([undefined, true]);
    await s.press(s.one('mh-snackbar'), 'Ongedaan maken');
    expect(section().backdrop).toEqual(backdrop('tuin'));
  });
});

describe('the window goes with what it is about', () => {
  test('with the dashboard, with the section, and when arranging stops while it is about a section', async () => {
    const s = await launch();
    await s.ask();
    await s.open('d-2');
    expect(about(s)).toBeNull();
    await s.ask();
    await s.edit({ type: 'remove-dashboard', dashboardId: 'd-2' });
    expect(about(s)).toBeNull();
    await s.open('d-1');
    expect(about(s)).toBeNull();
    await s.arrange(true);
    await s.ask('own:a');
    expect(about(s)).not.toBeNull();
    await s.edit({ type: 'remove-section', dashboardId: 'd-1', sectionId: 'own:a' });
    expect(about(s)).toBeNull();
    await s.ask('own:b');
    await s.arrange(false);
    expect(about(s)).toBeNull();
    // that of a dashboard has nothing to do with arranging
    await s.arrange(true);
    await s.ask();
    await s.arrange(false);
    expect(about(s)).toMatchObject({ kind: 'board' });
  });

  test('another window takes its place, and it goes when nobody is there any more', async () => {
    const s = await launch();
    await s.ask();
    await s.say('mh-dashboard', 'navigate', { to: 'settings' });
    expect(opened(s)).toEqual(['settings', false, false]);
    await s.ask();
    expect(opened(s)).toEqual(['none', false, true]);
    s.inside.beginRest();
    await settle(s.app);
    expect(opened(s)).toEqual(['none', false, false]);
  });

  test('a photo that is still being chosen for it is asked for no longer', async () => {
    const s = await launch();
    await s.ask();
    await s.press(s.sheet(), 'Foto kiezen');
    expect(s.app.filesOpen).not.toBeNull();
    await s.edit({ type: 'remove-dashboard', dashboardId: 'd-1' });
    expect([about(s), s.app.filesOpen]).toEqual([null, null]);
  });

  test('it is hidden in a narrow window, and there is none for who may only use the house', async () => {
    const s = await launch();
    await s.ask();
    expect(s.sheet().hidden).toBe(false);
    await s.turn(true);
    expect([s.sheet().hidden, about(s) !== null]).toEqual([true, true]);
    s.app.remove();
    const use = await launch({ role: 'use' });
    await use.ask();
    expect(about(use)).toBeNull();
  });
});

describe('the line in the window of the theme', () => {
  const LINE = 'Achtergrondfoto van Woonkamer: sluier te zwak';
  const panel = (s: App) => s.one<MhThemePanel>('mh-theme-panel');
  const told = (s: App) => renderedText(panel(s)).includes(LINE);
  const openTheme = (s: App) => s.say('mh-dashboard', 'navigate', { to: 'theme' });

  test('it is there for a veil somebody chose that is too weak, on the dashboard that is open, and leads to that photo', async () => {
    const s = await launch();
    await s.edit({ type: 'set-backdrop', dashboardId: 'd-1', backdrop: backdrop('avondmeer') });
    await openTheme(s);
    expect(told(s)).toBe(false);
    await s.edit({ type: 'set-backdrop', dashboardId: 'd-1', backdrop: backdrop('avondmeer', { veil: 5 }) });
    expect(told(s)).toBe(true);
    await s.press(panel(s), 'Naar de achtergrond');
    expect([opened(s), about(s)]).toEqual([['none', false, true], { kind: 'board', name: 'Woonkamer' }]);
    await s.open('d-2');
    await openTheme(s);
    expect(told(s)).toBe(false);
  });

  test('it is about the theme that is being tried', async () => {
    const least = (file: ThemeFile) => Math.max(...(['light', 'dark'] as const).map((mode) => veilUnder(LAKE, coloursOn(overPhoto(styleOf(file)), rustigExpressive.color.defaultSeed, mode), 'page') ?? 91));
    const [rustig, glas] = ['rustig', 'glas'].map((id) => BUILT_IN.find((file) => file.id === id)!) as [ThemeFile, ThemeFile];
    const [easy, hard] = least(rustig) < least(glas) ? [rustig, glas] : [glas, rustig];
    const s = await launch();
    await s.say('mh-theme-panel', 'look-choose', { target: 'device', theme: easy.id });
    await s.edit({ type: 'set-backdrop', dashboardId: 'd-1', backdrop: backdrop('avondmeer', { veil: least(easy) }) });
    await openTheme(s);
    expect(told(s)).toBe(false);
    await s.say('mh-theme-panel', 'look-preview', { file: { ...hard, id: 't-00000000000000ff' }, cssFrom: 'house' });
    expect(told(s)).toBe(true);
    await s.say('mh-theme-panel', 'look-preview', { file: null });
    expect(told(s)).toBe(false);
  });

  test('in a narrow window it is said without the way there, which only a wide one has', async () => {
    const s = await launch();
    await s.edit({ type: 'set-backdrop', dashboardId: 'd-1', backdrop: backdrop('avondmeer', { veil: 5 }) });
    await s.turn(true);
    await openTheme(s);
    expect([told(s), renderedText(panel(s)).includes('Naar de achtergrond')]).toEqual([true, false]);
  });
});

describe('the photo of a room', () => {
  const LIVING = 'living';
  const TABLE = roomPhoto('tuin', { focus: [30, 70] });
  const withRooms = (roomPhotos: HubLayout['roomPhotos'] = { [LIVING]: TABLE }, more: Partial<HubLayout> = {}) => house({ roomPhotos, ...more });
  const settings = (s: App) => s.one<MhSettingsPanel>('mh-settings-panel');
  const card = (s: App) => deepAll(s.app, 'mh-room-card').find((one) => (one as MhRoomCard).room.id === LIVING) as MhRoomCard;
  const rooms = (s: App) => deepAll(s.app, 'mh-rooms')[0] as MhRooms;
  const drawnOn = (s: App) => deepAll(s.app, 'mh-room-card').flatMap((one) => (deepAll(one, 'mh-photo').length > 0 ? [(one as MhRoomCard).room.id] : []));
  /** The way there: the settings, and a tap on the room. */
  const choose = async (s: App) => {
    await s.say('mh-dashboard', 'navigate', { to: 'settings' });
    await s.say('mh-settings-panel', 'room-photo', { roomId: LIVING });
  };

  test('choosing a room opens the screen with the rooms with the window over it, with her card in view; closing it goes back to the card', async () => {
    const shown: unknown[] = [];
    vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(function (this: HTMLElement, how) { shown.push([(this as MhRoomCard).room?.id, how]); });
    const s = await launch({ layout: withRooms() });
    await choose(s);
    expect([s.app.state.boardId, opened(s), about(s)]).toEqual([ROOMS_ID, ['none', false, true], expect.objectContaining({ kind: 'room', name: 'Woonkamer', popup: false })]);
    expect([shown, s.sheet().photo, drawnOn(s)]).toEqual([[[LIVING, { block: 'nearest' }]], TABLE, [LIVING]]);
    // the cards make room for the window for as long as it is there
    expect(rooms(s).beside).toBe(true);
    await s.say('mh-backdrop-panel', 'close');
    expect(rooms(s).beside).toBe(false);
    await vi.waitFor(() => { expect(deepActiveElement()?.getRootNode()).toBe(card(s).shadowRoot); });
    expect(about(s)).toBeNull();
  });

  test('her card has the photo that is chosen, with what is measured for it, also when a light goes on', async () => {
    const s = await launch({ layout: withRooms({}) });
    await choose(s);
    await s.press(s.sheet(), 'Foto kiezen');
    await s.pick('asset:avondmeer');
    expect([s.layout().roomPhotos, drawnOn(s)]).toEqual([{ [LIVING]: roomPhoto('avondmeer') }, [LIVING]]);
    const least = (under: 'card' | 'card-lit') => veilUnder(LAKE, coloursOn(styleOf(BUILT_IN[0]!), rustigExpressive.color.defaultSeed, 'light', null), under);
    expect([card(s).lit, s.sheet().measured.light]).toEqual([true, least('card-lit')]);
    for (const { id } of Object.values(toSnapshot(houseRaw('nl')).devices).filter((device) => device.zoneId === LIVING && device.capabilities['onoff'])) {
      s.hub.emit({ type: 'capability', deviceId: id, capabilityId: 'onoff', value: false, at: null });
    }
    await settle(s.app);
    expect([card(s).lit, s.sheet().measured.light]).toEqual([false, least('card')]);
    // what stays in view is one step while it is moved
    for (const at of [10, 20, 30]) await s.say('mh-backdrop-panel', 'room-photo-change', { photo: roomPhoto('avondmeer', { focus: [at, at] }), typing: 'focus' });
    await s.say('mh-dashboard', 'undo');
    expect(s.layout().roomPhotos).toEqual({ [LIVING]: roomPhoto('avondmeer') });
  });

  test('her card in Glass is measured as the page that it lies on is drawn: with a photo behind that, or without one', async () => {
    const s = await launch({ layout: withRooms({ [LIVING]: roomPhoto('avondmeer') }) });
    await s.say('mh-theme-panel', 'look-choose', { target: 'device', theme: 'glas' });
    await choose(s);
    const glas = styleOf(BUILT_IN.find(({ id }) => id === 'glas')!);
    const least = (style: typeof glas) => veilUnder(LAKE, coloursOn(style, rustigExpressive.color.defaultSeed, 'light', null), 'card-lit');
    expect(least(overPhoto(glas))).not.toBe(least(glas));
    expect([s.photo(), card(s).lit, s.sheet().measured.light]).toEqual([null, true, least(glas)]);
    await s.edit({ type: 'set-backdrop', dashboardId: 'overview', backdrop: null, all: backdrop('strand') });
    await settle(s.app);
    expect([s.photo()?.file, s.sheet().measured.light]).toEqual(['asset:strand', least(overPhoto(glas))]);
  });

  test('it lies behind the page of the room, and once that is switched off the one of all dashboards does', async () => {
    const s = await launch({ layout: withRooms(undefined, { backdrop: backdrop('strand') }) });
    await choose(s);
    expect(s.photo()?.file).toBe('asset:strand');
    await s.open(roomBoardId(LIVING));
    expect(s.photo()).toEqual({ file: 'asset:tuin', focus: [30, 70], from: 'layout' });
    await choose(s);
    (deepAll(s.sheet(), 'mh-switch')[0] as HTMLElement).dispatchEvent(new CustomEvent('change', { detail: { checked: false }, bubbles: true, composed: true }));
    await settle(s.app);
    expect(s.layout().roomPhotos).toEqual({ [LIVING]: { ...TABLE, page: false } });
    await s.open(roomBoardId(LIVING));
    expect([about(s), s.photo()]).toEqual([null, { file: 'asset:strand', focus: [50, 50], from: 'layout' }]);
  });

  test('an app that was taken away no longer listens to the lamps of the room', async () => {
    const s = await launch({ layout: withRooms() });
    await choose(s);
    const { id } = Object.values(toSnapshot(houseRaw('nl')).devices).find((device) => device.zoneId === LIVING && device.capabilities['onoff'])!;
    s.app.remove();
    const asked = vi.spyOn(s.app, 'requestUpdate');
    s.hub.emit({ type: 'capability', deviceId: id, capabilityId: 'onoff', value: false, at: null });
    await settle(s.app);
    expect(asked).not.toHaveBeenCalled();
  });

  test('Weghalen in the window is told, and Ongedaan maken puts the photo back with its place', async () => {
    const s = await launch({ layout: withRooms() });
    await choose(s);
    await s.press(s.sheet(), 'Weghalen');
    expect([s.layout().roomPhotos, s.message().includes('Foto weggehaald.'), drawnOn(s), s.app.state.editing]).toEqual([undefined, true, [], false]);
    await s.press(s.one('mh-snackbar'), 'Ongedaan maken');
    expect([s.layout().roomPhotos, drawnOn(s), about(s) !== null]).toEqual([{ [LIVING]: TABLE }, [LIVING], true]);
  });

  test('and so does the window itself, which stays open', async () => {
    const s = await launch({ layout: withRooms() });
    await choose(s);
    await s.press(s.sheet(), 'Weghalen');
    await s.press(s.sheet(), 'Ongedaan maken');
    expect([s.layout().roomPhotos, drawnOn(s), about(s) !== null]).toEqual([{ [LIVING]: TABLE }, [LIVING], true]);
  });

  test('so is that of a room that is gone, in the settings, which stay open', async () => {
    const s = await launch({ layout: withRooms({ [LIVING]: TABLE, 'z-gone': TABLE }) });
    await s.say('mh-dashboard', 'navigate', { to: 'settings' });
    expect([settings(s).rooms!.find(({ id }) => id === LIVING), settings(s).rooms!.some(({ id }) => id === 'z-gone' || id === NO_ROOM)]).toEqual([{ id: LIVING, name: 'Woonkamer', card: true }, false]);
    await s.press(settings(s), 'Weghalen');
    expect([s.layout().roomPhotos, s.message().includes('Foto weggehaald.'), s.app.panel]).toEqual([{ [LIVING]: TABLE }, true, 'settings']);
    await s.press(s.one('mh-snackbar'), 'Ongedaan maken');
    expect(s.layout().roomPhotos).toEqual({ [LIVING]: TABLE, 'z-gone': TABLE });
    // the rows stay where they are while the settings slide away
    await s.say('mh-settings-panel', 'close');
    expect([s.app.panel, settings(s).rooms?.some(({ id }) => id === LIVING)]).toEqual(['none', true]);
  });

  test('who may only use the house sees the photos, and has no way to choose one', async () => {
    const s = await launch({ layout: withRooms(), role: 'use', to: ROOMS_ID });
    expect(drawnOn(s)).toEqual([LIVING]);
    await s.say('mh-dashboard', 'navigate', { to: 'settings' });
    expect(settings(s).shadowRoot!.querySelector('mh-fold-row.room-photos')).toBeNull();
    await s.say('mh-settings-panel', 'room-photo', { roomId: LIVING });
    await s.say('mh-settings-panel', 'room-photo-remove', { roomId: LIVING });
    expect([about(s), s.layout().roomPhotos]).toEqual([null, { [LIVING]: TABLE }]);
  });

  test('on a phone it works as well, and stays when the window is turned', async () => {
    sees.narrow = true;
    const shown: unknown[] = [];
    vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(function (this: HTMLElement, how) { shown.push([(this as MhRoomCard).room?.id, how]); });
    const s = await launch({ layout: withRooms() });
    await choose(s);
    // the window comes from below: her card stands above it
    expect([shown.filter((one) => (one as unknown[])[0] !== undefined), rooms(s).beside]).toEqual([[[LIVING, { block: 'start' }]], true]);
    expect([about(s) !== null, s.sheet().hidden, s.dashboard().overlaid]).toEqual([true, false, true]);
    await s.turn(false);
    await s.turn(true);
    expect([about(s) !== null, s.sheet().hidden, s.dashboard().overlaid]).toEqual([true, false, true]);
  });

  test('the window goes with the room, with the screen of the rooms, and says how a room opens now', async () => {
    const s = await launch({ layout: withRooms() });
    await choose(s);
    s.inside.controller.setRoomsOpen('popup');
    await settle(s.app);
    expect(about(s)).toMatchObject({ kind: 'room', popup: true });
    await s.open('d-1');
    expect(about(s)).toBeNull();
    await choose(s);
    s.hub.emit({ type: 'structure', zones: {}, flows: [] });
    await settle(s.app);
    expect(about(s)).toBeNull();
  });
});

test('a tile can have a photo in place of its icon, chosen from the files of the house', async () => {
  const s = await launch();
  await s.arrange(true);
  await s.say('mh-dashboard', 'open-tile', { tileId: 't-1' });
  const panel = s.one('mh-tile-panel');
  const face = deepAll(panel, 'mh-choice-group').find((group) => group.classList.contains('face')) as (HTMLElement & { options: { label: string }[] }) | undefined;
  expect(face?.options.map(({ label }) => label)).toEqual(['Icoon', 'Foto', 'Uit Bestanden']);
  panel.dispatchEvent(new CustomEvent('set-tile', { detail: { patch: { photo: 'asset:tuin' } }, bubbles: true, composed: true }));
  await settle(s.app);
  expect(s.boards()[1]!.sections![0]!.tiles[0]).toMatchObject({ photo: 'asset:tuin' });
});

describe('the albums of the house', () => {
  const withAlbums = (): HubLayout => house({ albums: [album('a-zomer', 'Zomer', 'avondmeer', 'strand'), album('a-leeg', '')] });
  const wall = (s: App) => s.one<MhWallPanel>('mh-wall-panel');
  const albums = (s: App) => s.layout().albums!.map(({ name, photos: files }) => [name, ...files.map((file) => file.replace('asset:', ''))]);
  /** The window of the wall tablet, on its page with the albums. */
  async function open(options: Options = {}) {
    const s = await launch({ layout: withAlbums(), wall: { on: true }, ...options });
    await s.say('mh-settings-panel', 'open-wall');
    await s.press(wall(s), 'Albums bekijken');
    return s;
  }

  test('they come with the files, also while the window is closed, and only somebody who may arrange can change them', async () => {
    const source = photos();
    const s = await launch({ layout: withAlbums(), wall: { on: true }, files: source });
    expect([wall(s).open, wall(s).albums, wall(s).files, wall(s).mayAlbums, wall(s).safe]).toEqual([false, withAlbums().albums, s.dashboard().ctx.files, true, false]);
    const { files } = wall(s);
    source.say({});
    await settle(s.app);
    expect(wall(s).files).not.toBe(files);
    s.app.remove();
    expect(wall(await launch({ layout: withAlbums(), wall: { on: true }, role: 'use' })).mayAlbums).toBe(false);
    document.body.replaceChildren();
    // without albums it is not another list each time something else changes
    const plain = await launch();
    const none = wall(plain).albums;
    await plain.edit({ type: 'set-backdrop', dashboardId: 'd-1', backdrop: backdrop('strand') });
    expect([none, wall(plain).albums === none]).toEqual([[], true]);
  });

  test('a name is one step to undo, and a photo that is taken out comes back in its place', async () => {
    const s = await open();
    const [summer] = s.layout().albums!;
    for (const name of ['V', 'Va', 'Vakantie']) await s.say('mh-wall-panel', 'set-album', { album: { ...summer!, name }, typing: 'name' });
    expect([albums(s)[0], s.message()]).toEqual([['Vakantie', 'avondmeer', 'strand'], '']);
    await s.say('mh-wall-panel', 'set-album', { album: { ...summer!, name: 'Vakantie', photos: ['asset:strand'] }, out: true });
    expect([albums(s)[0], s.message()]).toEqual([['Vakantie', 'strand'], expect.stringContaining('Foto uit het album gehaald.')]);
    await s.press(s.one('mh-snackbar'), 'Ongedaan maken');
    expect(albums(s)[0]).toEqual(['Vakantie', 'avondmeer', 'strand']);
    await s.say('mh-dashboard', 'undo');
    expect(albums(s)[0]).toEqual(['Zomer', 'avondmeer', 'strand']);
  });

  test('where photos are added it is known what is in use, for a name that no file has any more', async () => {
    const s = await launch({ layout: house({ albums: [album('a-zomer', 'Zomer', 'weg'), album('a-leeg', '')] }), wall: { on: true } });
    expect(wall(s).found).toBeNull();
    await s.say('mh-settings-panel', 'open-wall');
    await s.press(wall(s), 'Albums bekijken');
    wall(s).shadowRoot!.querySelector('mh-album-part')!.dispatchEvent(new CustomEvent('add-photos', { detail: { id: 'a-leeg' } }));
    await settle(s.app);
    const [adding] = deepAll(wall(s), 'mh-files-adding') as MhFilesAdding[];
    expect(adding!.found!.map(({ ref, use }) => [ref, use.name])).toEqual([['asset:weg', 'album Zomer']]);
  });

  test('a photo that comes in when the window is closed goes into the album', async () => {
    const s = await open();
    await s.say('mh-wall-panel', 'close');
    await s.say('mh-wall-panel', 'set-album', { album: album('a-zomer', 'Zomer', 'avondmeer', 'strand', 'tuin') });
    expect([s.app.panel, albums(s)[0]]).toEqual(['none', ['Zomer', 'avondmeer', 'strand', 'tuin']]);
  });

  test('one is only thrown away after a yes, with its photos still in the files; somebody goes on in the window, and it can come back', async () => {
    const s = await open();
    const rows = () => deepAll(wall(s), 'mh-album-part mh-fold-row, mh-fold-row').filter((row) => (row as HTMLElement & { icon: string }).icon === 'photo_library');
    rows()[0]!.dispatchEvent(new CustomEvent('toggle', { detail: { open: true }, bubbles: true, composed: true }));
    await settle(s.app);
    const question = () => { const dialog = s.one<HTMLElement & { open: boolean; heading: string }>('mh-dialog.confirm'); return dialog.open ? [dialog.heading, renderedText(dialog).replace(/\s+/g, ' ').trim()] : null; };
    await s.press(wall(s), 'Album weggooien');
    expect(question()).toEqual(['Album Zomer weggooien?', expect.stringContaining('De 2 foto’s blijven in Bestanden.')]);
    await s.press(s.one('mh-dialog.confirm'), 'Annuleren');
    expect([question(), albums(s).length]).toEqual([null, 2]);
    await s.press(wall(s), 'Album weggooien');
    await s.press(s.one('mh-dialog.confirm'), 'Album weggooien');
    await settle(s.app);
    expect([question(), albums(s), s.files.view().files.length]).toEqual([null, [['']], 3]);
    expect(s.message()).toContain('Album Zomer is weggegooid.');
    // the button that had the focus went with the album
    const active = deepActiveElement(document)!;
    expect((active.getRootNode() as ShadowRoot).host?.textContent?.trim()).toBe('Nieuw album');
    await s.press(s.one('mh-snackbar'), 'Ongedaan maken');
    expect(albums(s)).toEqual([['Zomer', 'avondmeer', 'strand'], ['']]);
  });

  test.each([
    ['an empty one', 'a-leeg', ['Album Nieuw album weggooien?', 'Dit album is leeg.']], ['one with a single photo', 'a-een', ['Album Winter weggooien?', 'De foto blijft in Bestanden.']],
  ])('the question speaks of %s as it is', async (_what, id, [heading, text]) => {
    const s = await open({ layout: house({ albums: [album('a-leeg', ''), album('a-een', 'Winter', 'strand')] }) });
    await s.say('mh-wall-panel', 'remove-album', { id });
    const dialog = s.one<HTMLElement & { heading: string }>('mh-dialog.confirm');
    expect([dialog.heading, renderedText(dialog)]).toEqual([heading, expect.stringContaining(text!)]);
  });

  test('to make room the window with the files opens over it, and what was open stays', async () => {
    const s = await open();
    await s.say('mh-wall-panel', 'open-files', { start: 'tidy' });
    expect(s.one<MhFilesPanel>('mh-files-panel')).toMatchObject({ request: { kind: null, start: 'tidy' }, under: true });
    await s.pick(null);
    expect([s.app.panel, wall(s).open, deepText(wall(s))]).toEqual(['wall', true, expect.stringContaining('Nieuw album')]);
  });
});

describe('the photo of a tile', () => {
  const TILE = { dashboardId: 'd-1', tileId: 't-1' };
  const onTile = (s: App) => s.boards()[1]!.sections![0]!.tiles[0]!;
  async function open() {
    const s = await launch();
    await s.edit({ type: 'set-tile', ...TILE, patch: { photo: 'asset:tuin' } });
    await s.arrange(true);
    await s.say('mh-dashboard', 'open-tile', { tileId: 't-1' });
    return s;
  }

  test('that is taken away is said, and Ongedaan maken puts it back', async () => {
    const s = await open();
    await s.say('mh-tile-panel', 'set-tile', { patch: { photo: null } });
    expect([onTile(s).photo, s.message()]).toEqual([undefined, expect.stringContaining('Foto weggehaald.')]);
    await s.press(s.one('mh-snackbar'), 'Ongedaan maken');
    expect(onTile(s).photo).toBe('asset:tuin');
  });

  test('another photo or an icon in its place says nothing, nor does a tile that had none', async () => {
    const s = await open();
    await s.say('mh-tile-panel', 'set-tile', { patch: { photo: 'asset:strand' } });
    await s.say('mh-tile-panel', 'set-tile', { patch: { icon: 'yard' } });
    expect([onTile(s).photo, onTile(s).icon, s.message()]).toEqual([undefined, 'yard', '']);
    await s.say('mh-tile-panel', 'set-tile', { patch: { photo: null } });
    expect(s.message()).toBe('');
  });
});

describe('a file with a layout', () => {
  const fileOf = (layout: HubLayout): string => writeLayoutFile({ layout, theme: createDefaultConfig().theme, sectionSeeds: {}, homeyId: HOMEY_ID }, new Date());
  const take = async (s: App, layout: HubLayout): Promise<string> => {
    await s.say('mh-settings-panel', 'import', { name: 'huis.json', text: fileOf(layout) });
    await s.press(s.one('mh-dialog.confirm'), 'Inladen');
    return s.message();
  };

  test('says how many photos are not in the files, each once, after what became of the tiles', async () => {
    const s = await launch();
    const layout = house({ backdrop: backdrop('duinen'), albums: [album('a-1', 'Zomer', 'zee', 'kade', 'duinen', 'strand')] });
    expect(await take(s, layout)).toContain('Indeling ingeladen. 3 foto’s ontbreken in Bestanden.');
    s.app.remove();
    layout.dashboards[1]!.sections![0]!.tiles.push(sensorTile('t-9', 'not-here'));
    layout.albums = [album('a-1', 'Zomer', 'strand')];
    expect(await take(await launch(), layout)).toContain('dat apparaat kent deze Homey niet. 1 foto ontbreekt in Bestanden.');
  });

  test('and nothing of them when they are all there, by a name of before too, or when this page does not know what there is', async () => {
    const layout = house({ backdrop: backdrop('meer'), albums: [album('a-1', 'Zomer', 'strand')] });
    const there = await launch({ files: fakeFiles([{ name: 'avondmeer', aliases: ['meer'] }, { name: 'strand' }]) });
    expect(await take(there, layout)).not.toContain('Bestanden');
    there.app.remove();
    const unknown = fakeFiles([]);
    unknown.say({ why: 'wait' });
    expect(await take(await launch({ files: unknown }), layout)).not.toContain('Bestanden');
    document.body.replaceChildren();
    window.location.hash = '#veilig';
    // in the safe look a photo is not shown, but it is there
    expect(await take(await launch({ files: fakeFiles([{ name: 'meer' }, { name: 'strand' }]) }), layout)).not.toContain('Bestanden');
  });
});

describe('where a photo is used', () => {
  const cards = (s: App) => deepAll(s.one('mh-files-panel'), '.card').map((card) => card.getAttribute('aria-label'));
  const inUse = (): HubLayout => {
    const layout = house({ backdrop: backdrop('strand'), roomPhotos: { garden: roomPhoto('tuin') } });
    layout.dashboards[1]!.sections![0]!.tiles[0]!.photo = 'asset:avondmeer';
    return layout;
  };

  test('every place on the dashboards is named in the window with the files, with what it is called there', async () => {
    const s = await launch({ layout: inUse() });
    await s.edit({ type: 'set-section-backdrop', dashboardId: 'd-1', sectionId: 'own:a', backdrop: backdrop('avondmeer') });
    await s.say('mh-dashboard', 'open-files', { start: 'list' });
    const { found } = s.one<MhFilesPanel>('mh-files-panel');
    const garden = toSnapshot(houseRaw('nl')).zones['garden']!.name;
    expect(found!.map(({ ref, use }) => [ref, use.name])).toEqual(expect.arrayContaining([
      ['asset:avondmeer', 'achtergrond van sectie Verlichting'], ['asset:avondmeer', expect.stringMatching(/ op Woonkamer$/)], ['asset:strand', 'achtergrond van alle dashboards'], ['asset:tuin', `kamer ${garden}`],
    ]));
    expect(cards(s)).toEqual(['avondmeer, foto, achtergrond van sectie Verlichting, en nog 1', 'strand, foto, achtergrond van alle dashboards', `tuin, foto, kamer ${garden}`]);
  });

  test('a page with only a key counts the layouts of every hub it knows: the files of the browser are one library', async () => {
    const files = photos();
    const s = await launch({ files, more: { '22222222-2222-4222-8222-222222222222': house({ albums: [album('a-1', 'Zomer', 'tuin')] }) } });
    await s.say('mh-dashboard', 'open-files', { start: 'list' });
    // at home there is one hub, with files of its own
    expect(cards(s)[2]).toBe('tuin, foto, niet in gebruik');
    await s.pick(null);
    files.say({ where: 'browser' });
    await s.say('mh-dashboard', 'open-files', { start: 'list' });
    expect(cards(s)[2]).toBe('tuin, foto, album Zomer');
  });

  test('a theme that goes does not offer to take along what a dashboard still shows', async () => {
    const s = await launch({ layout: inUse(), themes: [theme('a1', { both: { 'page-photo': 'asset:strand' } })] });
    const used = usesOf(s.files.view().files, s.one<MhThemePanel>('mh-theme-panel').used!()).byName.get('strand')!;
    expect(used.map(({ what }) => what)).toEqual(['theme', 'all']);
  });

  test('the new name goes into every place at once, in one step to undo, and says where', async () => {
    const files = changing(fakeFiles([{ name: 'avondmeer', aliases: ['meer', 'water'] }, { name: 'strand' }]));
    const layout = house({ backdrop: backdrop('meer'), albums: [album('a-1', 'Zomer', 'water', 'strand')] });
    layout.dashboards[1]!.sections![0]!.tiles[0]!.photo = 'asset:avondmeer';
    const s = await launch({ layout, files });
    await s.say('mh-dashboard', 'open-files', { start: 'list' });
    deepAll(s.one('mh-files-panel'), '.card')[0]!.click();
    await settle(s.app);
    await s.press(s.one('mh-files-panel'), 'Overal de nieuwe naam gebruiken');
    const refs = () => photosIn(s.layout()).map(({ file }) => file);
    expect(refs()).toEqual(['asset:avondmeer', 'asset:avondmeer', 'asset:avondmeer', 'asset:strand']);
    expect(deepText(s.one('mh-files-panel')).replace(/\s+/g, ' ')).toContain('Bijgewerkt: Achtergrond van alle dashboards, Album Zomer');
    expect(deepAll(s.one('mh-files-panel'), 'mh-button').some((one) => one.textContent!.includes('Overal'))).toBe(false);
    await s.say('mh-dashboard', 'undo');
    expect(refs()).toEqual(['asset:avondmeer', 'asset:meer', 'asset:water', 'asset:strand']);
  });
});

describe('what this screen is', () => {
  test('a tablet on the wall, a phone, or neither; the same object for as long as nothing of it changes', async () => {
    const s = await launch();
    const { ctx } = s.dashboard();
    expect(ctx.screen).toEqual({ wall: false, phone: false });
    await s.open('d-2');
    expect(s.dashboard().ctx.screen).toBe(ctx.screen);
    await s.turn(true);
    expect(s.dashboard().ctx.screen).toEqual({ wall: false, phone: true });
    s.app.remove();
    sees.narrow = false;
    const wall = await launch({ wall: { on: true } });
    expect(wall.dashboard().ctx.screen).toEqual({ wall: true, phone: false });
  });

  test('a phone that is held sideways is still one', async () => {
    Object.assign(sees, { finger: true });
    vi.stubGlobal('screen', { width: 390, height: 844 });
    const s = await launch({ layout: house({ backdrop: backdrop('strand', { phone: false }) }) });
    expect([s.dashboard().ctx.screen, s.photo()]).toEqual([{ wall: false, phone: true }, null]);
  });
});
